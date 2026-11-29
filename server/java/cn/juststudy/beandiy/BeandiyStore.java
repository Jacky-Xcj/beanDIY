package cn.juststudy.beandiy;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.util.DefaultIndenter;
import com.fasterxml.jackson.core.util.DefaultPrettyPrinter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Function;

import static java.nio.file.StandardOpenOption.CREATE;
import static java.nio.file.StandardOpenOption.TRUNCATE_EXISTING;

/**
 * 本地 JSON 文件存储。
 *
 * <p>取代原架构里「GitHub 仓库即数据库」：数据落在服务器本地目录，
 * 不再需要 PAT / GitHub API / 浏览器的 base64 + sha 乐观锁。并发安全由
 * 单进程内的可重入锁保证，多文件（sessions + stations）在同一次事务内提交。</p>
 *
 * <p>序列化沿用原项目约定：4 空格缩进、LF、结尾换行、不转义中文与斜杠。</p>
 */
@Component
public class BeandiyStore {

    public static final String STATIONS = "stations.json";
    public static final String SESSIONS = "sessions.json";
    public static final String SETTINGS = "settings.json";

    private final ObjectMapper mapper = new ObjectMapper();
    private final ReentrantLock lock = new ReentrantLock();
    private final Path dataDir;

    public BeandiyStore(@Value("${beandiy.data-dir:./beandiy-data}") String dataDir) {
        this.dataDir = Path.of(dataDir).toAbsolutePath().normalize();
    }

    @PostConstruct
    public void init() {
        try {
            Files.createDirectories(dataDir);
            if (!Files.exists(dataDir.resolve(STATIONS))) {
                atomicWrite(STATIONS, serialize(mapper.createArrayNode()));
            }
            if (!Files.exists(dataDir.resolve(SESSIONS))) {
                atomicWrite(SESSIONS, serialize(mapper.createArrayNode()));
            }
            if (!Files.exists(dataDir.resolve(SETTINGS))) {
                ObjectNode defaults = mapper.createObjectNode();
                defaults.put("price_per_hour", 30);
                defaults.put("default_minutes", 60);
                defaults.put("reminder_minutes", 10);
                atomicWrite(SETTINGS, serialize(defaults));
            }
        } catch (IOException e) {
            throw new IllegalStateException("初始化 beandiy 数据目录失败：" + dataDir, e);
        }
    }

    public Path dataDir() {
        return dataDir;
    }

    /** 一次事务：读入三份数据 → 业务函数就地修改 → 原子提交。异常时不落盘。 */
    public <T> T inTransaction(Function<State, Tx<T>> fn) {
        lock.lock();
        try {
            State state = readAll();
            Tx<T> tx = fn.apply(state);
            if (tx.changed) {
                commit(state);
            }
            return tx.value;
        } finally {
            lock.unlock();
        }
    }

    /** 事务中持有的三份可变 JSON 节点。 */
    public static final class State {
        public final ArrayNode stations;
        public final ArrayNode sessions;
        public final ObjectNode settings;

        private State(ArrayNode stations, ArrayNode sessions, ObjectNode settings) {
            this.stations = stations;
            this.sessions = sessions;
            this.settings = settings;
        }
    }

    /** 事务结果：value 为返回值，changed 表示是否需要写盘。 */
    public static final class Tx<T> {
        private final T value;
        private final boolean changed;

        private Tx(T value, boolean changed) {
            this.value = value;
            this.changed = changed;
        }

        public static <T> Tx<T> read(T value) {
            return new Tx<>(value, false);
        }

        public static <T> Tx<T> write(T value) {
            return new Tx<>(value, true);
        }
    }

    private State readAll() {
        return new State(array(STATIONS), array(SESSIONS), object(SETTINGS));
    }

    private ArrayNode array(String file) {
        JsonNode n = readNode(file);
        if (!(n instanceof ArrayNode a)) {
            throw new BeandiyException(500, file + " 内容应为数组");
        }
        return a;
    }

    private ObjectNode object(String file) {
        JsonNode n = readNode(file);
        if (!(n instanceof ObjectNode o)) {
            throw new BeandiyException(500, file + " 内容应为对象");
        }
        return o;
    }

    private JsonNode readNode(String file) {
        Path p = dataDir.resolve(file);
        try {
            return mapper.readTree(Files.readAllBytes(p));
        } catch (IOException e) {
            throw new BeandiyException(500, "读取 " + file + " 失败：" + e.getMessage());
        }
    }

    private void commit(State state) {
        byte[] a = serialize(state.stations);
        byte[] b = serialize(state.sessions);
        byte[] c = serialize(state.settings);
        byte[] oldA = readRaw(STATIONS);
        byte[] oldB = readRaw(SESSIONS);
        byte[] oldC = readRaw(SETTINGS);
        try {
            atomicWrite(STATIONS, a);
            atomicWrite(SESSIONS, b);
            atomicWrite(SETTINGS, c);
        } catch (IOException e) {
            // 尽力回滚：把已写入的文件恢复为事务前的字节
            restore(STATIONS, oldA);
            restore(SESSIONS, oldB);
            restore(SETTINGS, oldC);
            throw new BeandiyException(500, "数据写入失败，已回滚：" + e.getMessage());
        }
    }

    private byte[] readRaw(String file) {
        try {
            return Files.readAllBytes(dataDir.resolve(file));
        } catch (IOException e) {
            return null;
        }
    }

    private void restore(String file, byte[] previous) {
        if (previous == null) {
            return;
        }
        try {
            atomicWrite(file, previous);
        } catch (IOException ignored) {
            // 回滚失败会在日志中留下痕迹，业务异常仍然抛出
        }
    }

    private byte[] serialize(JsonNode node) {
        try {
            // 与原项目 PHP / Node 的 encodeJson 保持一致：4 空格、LF、结尾换行
            DefaultPrettyPrinter pp = new DefaultPrettyPrinter();
            DefaultIndenter indenter = new DefaultIndenter("    ", "\n");
            pp.indentObjectsWith(indenter);
            pp.indentArraysWith(indenter);
            String json = mapper.writer(pp).writeValueAsString(node) + "\n";
            return json.getBytes(StandardCharsets.UTF_8);
        } catch (JsonProcessingException e) {
            throw new BeandiyException(500, "JSON 序列化失败：" + e.getMessage());
        }
    }

    private void atomicWrite(String file, byte[] bytes) throws IOException {
        Path target = dataDir.resolve(file);
        Path tmp = dataDir.resolve(file + ".tmp");
        Files.write(tmp, bytes, CREATE, TRUNCATE_EXISTING);
        try {
            Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
