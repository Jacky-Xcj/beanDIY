package cn.juststudy.beandiy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 拼豆工坊业务逻辑。
 *
 * <p>原架构把登记 / 结束 / 续时 / 统计全放在浏览器与小程序里，客户端直接覆盖整个 JSON 文件，
 * 既无法保证并发安全也无法校验。这里把状态变更收口到服务端，客户端只发意图。</p>
 */
@Service
public class BeandiyService {

    private static final List<String> RESOURCES = List.of("stations", "sessions", "settings");
    private static final List<String> SETTING_KEYS =
            List.of("price_per_hour", "default_minutes", "reminder_minutes");

    private final BeandiyStore store;
    private final ObjectMapper mapper = new ObjectMapper();

    public BeandiyService(BeandiyStore store) {
        this.store = store;
    }

    /** 兼容原管理后台的 GET 契约：返回某个资源的完整 JSON。 */
    public JsonNode readResource(String name) {
        requireResource(name);
        return store.inTransaction(state -> BeandiyStore.Tx.read(resourceOf(state, name).deepCopy()));
    }

    /** 兼容原管理后台的 PUT 契约：整份覆盖，但由服务端先做字段校验。 */
    public void replaceResource(String name, JsonNode payload) {
        requireResource(name);
        if (payload == null) {
            throw new BeandiyException(400, "请求体不能为空");
        }
        store.inTransaction(state -> {
            switch (name) {
                case "stations" -> {
                    requireArray(payload, "台位数据格式错误（应为数组）");
                    ArrayNode next = (ArrayNode) payload;
                    validateStations(next);
                    state.stations.removeAll();
                    state.stations.addAll(next);
                }
                case "sessions" -> {
                    requireArray(payload, "会话数据格式错误（应为数组）");
                    ArrayNode next = (ArrayNode) payload;
                    validateSessions(next);
                    state.sessions.removeAll();
                    state.sessions.addAll(next);
                }
                case "settings" -> {
                    if (!(payload instanceof ObjectNode obj)) {
                        throw new BeandiyException(400, "营业设置格式错误（应为对象）");
                    }
                    state.settings.removeAll();
                    state.settings.setAll(normalizeSettings(obj));
                }
                default -> throw new BeandiyException(400, "未知资源：" + name);
            }
            return BeandiyStore.Tx.write(Boolean.TRUE);
        });
    }

    /** 扫码或按 id 查台位，附带该台位进行中的会话。 */
    public Map<String, Object> station(String code, Long id) {
        if ((code == null || code.isBlank()) && id == null) {
            throw new BeandiyException(400, "请提供 code 或 id");
        }
        return store.inTransaction(state -> {
            ObjectNode station = null;
            if (code != null && !code.isBlank()) {
                for (JsonNode n : state.stations) {
                    if (code.equals(n.path("code").asText())) {
                        station = (ObjectNode) n;
                        break;
                    }
                }
            } else {
                station = findStation(state.stations, id);
            }
            if (station == null) {
                throw new BeandiyException(404,
                        code != null && !code.isBlank() ? "无效的台位二维码" : "台位不存在");
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("station", station.deepCopy());
            ObjectNode active = activeSessionOf(state.sessions, station.path("id").asLong(-1));
            out.put("session", active == null ? null : withTimer(active));
            return BeandiyStore.Tx.read(out);
        });
    }

    /** 进行中的会话（附带服务端计算的剩余时间）。 */
    public Map<String, Object> activeSessions() {
        return store.inTransaction(state -> {
            ArrayNode out = mapper.createArrayNode();
            for (JsonNode s : state.sessions) {
                if ("active".equals(s.path("status").asText())) {
                    out.add(withTimer(s));
                }
            }
            return BeandiyStore.Tx.read(Map.of("sessions", out));
        });
    }

    /** 单个会话详情。 */
    public Map<String, Object> session(long id) {
        return store.inTransaction(state -> {
            ObjectNode s = findSession(state.sessions, id);
            if (s == null) {
                throw new BeandiyException(404, "会话不存在");
            }
            return BeandiyStore.Tx.read(Map.of("session", withTimer(s)));
        });
    }

    /** 扫码登记：创建会话并把台位置为 in_use，两个文件在同一事务内提交。 */
    public Map<String, Object> checkIn(JsonNode body) {
        if (body == null) {
            throw new BeandiyException(400, "请求体不能为空");
        }
        long stationId = body.path("stationId").asLong(-1);
        int minutes = body.path("plannedMinutes").asInt(0);
        if (stationId <= 0) {
            throw new BeandiyException(400, "请选择有效的台位");
        }
        if (minutes <= 0 || minutes > 24 * 60) {
            throw new BeandiyException(400, "请选择有效的计划时长（1~1440 分钟）");
        }
        return store.inTransaction(state -> {
            ObjectNode station = findStation(state.stations, stationId);
            if (station == null) {
                throw new BeandiyException(404, "台位不存在");
            }
            if ("in_use".equals(station.path("status").asText())
                    || activeSessionOf(state.sessions, stationId) != null) {
                throw new BeandiyException(409, "该台位正在使用中");
            }
            ObjectNode session = mapper.createObjectNode();
            session.put("id", nextId(state.sessions));
            session.put("station_id", stationId);
            session.put("station_name", station.path("name").asText(""));
            String nickname = body.path("nickname").asText("");
            if (nickname.isBlank()) {
                session.putNull("nickname");
            } else {
                session.put("nickname", nickname.substring(0, Math.min(nickname.length(), 64)));
            }
            session.putNull("avatar");
            session.put("start_time", now());
            session.putNull("end_time");
            session.put("planned_minutes", minutes);
            session.putNull("actual_minutes");
            session.put("status", "active");
            state.sessions.add(session);
            station.put("status", "in_use");
            return BeandiyStore.Tx.write(Map.of("session", withTimer(session)));
        });
    }

    /** 结束使用：写结束时间与实际时长，并把台位释放。 */
    public Map<String, Object> checkOut(long sessionId) {
        return store.inTransaction(state -> {
            ObjectNode session = completedMutation(state, sessionId);
            ObjectNode station = findStation(state.stations, session.path("station_id").asLong(-1));
            if (station != null) {
                station.put("status", "idle");
            }
            return BeandiyStore.Tx.write(Map.of("session", session.deepCopy()));
        });
    }

    /** 续时（门店经营动作，仅管理后台可调用）：累加计划时长并追加对账明细。 */
    public Map<String, Object> extend(long sessionId, int minutes, String by, String note) {
        if (minutes <= 0 || minutes > 24 * 60) {
            throw new BeandiyException(400, "续时分钟数无效（1~1440）");
        }
        return store.inTransaction(state -> {
            ObjectNode session = findSession(state.sessions, sessionId);
            if (session == null) {
                throw new BeandiyException(404, "会话不存在");
            }
            if (!"active".equals(session.path("status").asText())) {
                throw new BeandiyException(409, "该会话已结束");
            }
            session.put("planned_minutes", session.path("planned_minutes").asInt(0) + minutes);
            ArrayNode extensions = session.withArray("extensions");
            ObjectNode entry = mapper.createObjectNode();
            entry.put("minutes", minutes);
            entry.put("at", now());
            entry.put("by", by == null || by.isBlank() ? "admin" : by);
            entry.put("note", note == null ? "" : note.substring(0, Math.min(note.length(), 200)));
            extensions.add(entry);
            return BeandiyStore.Tx.write(Map.of("session", withTimer(session)));
        });
    }

    // ------------------------------------------------------------------
    // 内部工具
    // ------------------------------------------------------------------

    private ObjectNode completedMutation(BeandiyStore.State state, long sessionId) {
        ObjectNode session = findSession(state.sessions, sessionId);
        if (session == null) {
            throw new BeandiyException(404, "会话不存在");
        }
        if (!"active".equals(session.path("status").asText())) {
            throw new BeandiyException(409, "该会话已结束");
        }
        long start = parseTime(session.path("start_time").asText(""));
        double actual = Math.round((System.currentTimeMillis() - start) / 60000.0 * 10) / 10.0;
        session.put("end_time", now());
        session.put("actual_minutes", Math.max(0.0, actual));
        session.put("status", "completed");
        return session;
    }

    private JsonNode resourceOf(BeandiyStore.State state, String name) {
        return switch (name) {
            case "stations" -> state.stations;
            case "sessions" -> state.sessions;
            case "settings" -> state.settings;
            default -> throw new BeandiyException(400, "未知资源：" + name);
        };
    }

    private void requireResource(String name) {
        if (!RESOURCES.contains(name)) {
            throw new BeandiyException(404, "未知资源：" + name);
        }
    }

    private void requireArray(JsonNode payload, String message) {
        if (!(payload instanceof ArrayNode)) {
            throw new BeandiyException(400, message);
        }
    }

    private void validateStations(ArrayNode arr) {
        for (JsonNode n : arr) {
            if (!n.isObject() || !n.hasNonNull("id") || !n.hasNonNull("name") || !n.hasNonNull("code")) {
                throw new BeandiyException(400, "台位字段缺失（id/name/code）");
            }
        }
    }

    private void validateSessions(ArrayNode arr) {
        for (JsonNode n : arr) {
            if (!n.isObject() || !n.hasNonNull("id") || !n.hasNonNull("station_id")
                    || !n.hasNonNull("status")) {
                throw new BeandiyException(400, "会话字段缺失（id/station_id/status）");
            }
        }
    }

    /** 后台 <input> 可能提交字符串，统一转成数字，避免小程序 parseInt 之前出现类型漂移。 */
    private ObjectNode normalizeSettings(ObjectNode obj) {
        ObjectNode out = mapper.createObjectNode();
        for (String key : SETTING_KEYS) {
            JsonNode v = obj.get(key);
            if (v == null || v.isNull()) {
                continue;
            }
            double d;
            try {
                d = Double.parseDouble(v.asText().trim());
            } catch (NumberFormatException e) {
                throw new BeandiyException(400, key + " 必须是数字");
            }
            if (d < 0 || !Double.isFinite(d)) {
                throw new BeandiyException(400, key + " 必须是非负数字");
            }
            out.put(key, d);
        }
        return out;
    }

    private ObjectNode findStation(ArrayNode stations, long id) {
        for (JsonNode n : stations) {
            if (n.isObject() && n.path("id").asLong(-1) == id) {
                return (ObjectNode) n;
            }
        }
        return null;
    }

    private ObjectNode findSession(ArrayNode sessions, long id) {
        for (JsonNode n : sessions) {
            if (n.isObject() && n.path("id").asLong(-1) == id) {
                return (ObjectNode) n;
            }
        }
        return null;
    }

    private ObjectNode activeSessionOf(ArrayNode sessions, long stationId) {
        for (JsonNode n : sessions) {
            if (n.path("station_id").asLong(-1) == stationId
                    && "active".equals(n.path("status").asText())) {
                return (ObjectNode) n;
            }
        }
        return null;
    }

    private long nextId(ArrayNode arr) {
        long max = 0;
        for (JsonNode n : arr) {
            max = Math.max(max, n.path("id").asLong(0));
        }
        return max + 1;
    }

    /** 给 active 会话补上服务端计算的时间字段，避免依赖客户端本地时钟。 */
    private ObjectNode withTimer(JsonNode src) {
        ObjectNode out = (ObjectNode) src.deepCopy();
        if ("active".equals(out.path("status").asText())) {
            long start = parseTime(out.path("start_time").asText(""));
            long plannedMs = out.path("planned_minutes").asLong(0) * 60000L;
            long elapsed = System.currentTimeMillis() - start;
            long remaining = plannedMs - elapsed;
            out.put("elapsed_ms", Math.max(0L, elapsed));
            out.put("remaining_ms", remaining);
            out.put("overtime", remaining <= 0);
            out.put("expired", remaining <= 0);
        }
        return out;
    }

    private long parseTime(String iso) {
        try {
            return Instant.parse(iso).toEpochMilli();
        } catch (RuntimeException e) {
            return System.currentTimeMillis();
        }
    }

    private String now() {
        return Instant.now().toString();
    }
}
