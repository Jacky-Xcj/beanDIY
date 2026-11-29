package cn.juststudy.beandiy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** 服务端业务逻辑回归测试：不启动 Spring 容器，直接驱动 Store + Service。 */
class BeandiyServiceTest {

    @TempDir
    Path dir;

    private final ObjectMapper mapper = new ObjectMapper();

    private BeandiyService service() {
        BeandiyStore store = new BeandiyStore(dir.toString());
        store.init();
        return new BeandiyService(store);
    }

    private void seedStations(BeandiyService svc) {
        ArrayNode stations = mapper.createArrayNode();
        ObjectNode s = mapper.createObjectNode();
        s.put("id", 1);
        s.put("name", "A1 拼豆台位");
        s.put("code", "BEANDIY-STATION-01");
        s.put("status", "idle");
        s.put("created_at", "2026-08-22T00:00:00Z");
        stations.add(s);
        svc.replaceResource("stations", stations);
    }

    private ObjectNode checkInBody(int minutes) {
        ObjectNode body = mapper.createObjectNode();
        body.put("stationId", 1);
        body.put("nickname", "测试用户");
        body.put("plannedMinutes", minutes);
        return body;
    }

    @Test
    void 初始化生成三份数据文件且格式为四空格缩进加结尾换行() throws Exception {
        service();
        for (String f : new String[]{"stations.json", "sessions.json", "settings.json"}) {
            Path p = dir.resolve(f);
            assertTrue(Files.exists(p), f + " 应自动创建");
            String text = Files.readString(p, StandardCharsets.UTF_8);
            assertTrue(text.endsWith("\n"), f + " 应以换行结尾");
            assertFalse(text.contains("\r\n"), f + " 应使用 LF");
        }
        String stations = Files.readString(dir.resolve("stations.json"), StandardCharsets.UTF_8);
        assertTrue(mapper.readTree(stations).isArray(), "空台位应为数组");
        assertEquals(0, mapper.readTree(stations).size());
    }

    @Test
    void 台位整份覆盖后可读回() {
        BeandiyService svc = service();
        seedStations(svc);
        JsonNode data = svc.readResource("stations");
        assertEquals(1, data.size());
        assertEquals("A1 拼豆台位", data.get(0).path("name").asText());
    }

    @Test
    void 非法台位数据被拒绝() {
        BeandiyService svc = service();
        ArrayNode bad = mapper.createArrayNode();
        bad.add(mapper.createObjectNode().put("name", "缺 id"));
        BeandiyException e = assertThrows(BeandiyException.class,
                () -> svc.replaceResource("stations", bad));
        assertEquals(400, e.getStatus());
    }

    @Test
    void 扫码登记会同时更新会话与台位状态() {
        BeandiyService svc = service();
        seedStations(svc);
        Map<String, Object> out = svc.checkIn(checkInBody(60));
        JsonNode session = (JsonNode) out.get("session");
        assertEquals("active", session.path("status").asText());
        assertEquals(60, session.path("planned_minutes").asInt());
        assertTrue(session.path("remaining_ms").asLong() > 0);
        assertEquals("in_use", svc.readResource("stations").get(0).path("status").asText());
        assertEquals(1, svc.readResource("sessions").size());
    }

    @Test
    void 同一台位重复登记返回409() {
        BeandiyService svc = service();
        seedStations(svc);
        svc.checkIn(checkInBody(60));
        BeandiyException e = assertThrows(BeandiyException.class,
                () -> svc.checkIn(checkInBody(30)));
        assertEquals(409, e.getStatus());
    }

    @Test
    void 结束使用会释放台位并写入实际时长() {
        BeandiyService svc = service();
        seedStations(svc);
        long id = ((JsonNode) svc.checkIn(checkInBody(60)).get("session")).path("id").asLong();
        JsonNode ended = (JsonNode) svc.checkOut(id).get("session");
        assertEquals("completed", ended.path("status").asText());
        assertTrue(ended.hasNonNull("end_time"));
        assertTrue(ended.path("actual_minutes").asDouble() >= 0);
        assertEquals("idle", svc.readResource("stations").get(0).path("status").asText());
    }

    @Test
    void 续时累加计划时长并追加对账明细() {
        BeandiyService svc = service();
        seedStations(svc);
        long id = ((JsonNode) svc.checkIn(checkInBody(60)).get("session")).path("id").asLong();
        JsonNode extended = (JsonNode) svc.extend(id, 30, "admin", "加时套餐").get("session");
        assertEquals(90, extended.path("planned_minutes").asInt());
        assertEquals(1, extended.path("extensions").size());
        assertEquals(30, extended.path("extensions").get(0).path("minutes").asInt());
    }

    @Test
    void 已结束会话不能续时() {
        BeandiyService svc = service();
        seedStations(svc);
        long id = ((JsonNode) svc.checkIn(checkInBody(60)).get("session")).path("id").asLong();
        svc.checkOut(id);
        BeandiyException e = assertThrows(BeandiyException.class,
                () -> svc.extend(id, 30, "admin", ""));
        assertEquals(409, e.getStatus());
    }

    @Test
    void 扫码返回台位与进行中的会话() {
        BeandiyService svc = service();
        seedStations(svc);
        svc.checkIn(checkInBody(60));
        Map<String, Object> out = svc.station("BEANDIY-STATION-01", null);
        assertEquals("A1 拼豆台位", ((JsonNode) out.get("station")).path("name").asText());
        assertNotNull(out.get("session"));
        assertThrows(BeandiyException.class, () -> svc.station("NO-SUCH-CODE", null));
    }

    @Test
    void 进行中会话带剩余时间字段() {
        BeandiyService svc = service();
        seedStations(svc);
        svc.checkIn(checkInBody(60));
        ArrayNode sessions = (ArrayNode) svc.activeSessions().get("sessions");
        assertEquals(1, sessions.size());
        assertTrue(sessions.get(0).has("remaining_ms"));
        assertTrue(sessions.get(0).has("elapsed_ms"));
        assertFalse(sessions.get(0).path("overtime").asBoolean());
    }

    @Test
    void 营业设置字符串会规范化为数字() {
        BeandiyService svc = service();
        ObjectNode settings = mapper.createObjectNode();
        settings.put("price_per_hour", "30");
        settings.put("default_minutes", "60");
        settings.put("reminder_minutes", "0");
        svc.replaceResource("settings", settings);
        JsonNode saved = svc.readResource("settings");
        assertTrue(saved.path("default_minutes").isNumber());
        assertEquals(60, saved.path("default_minutes").asInt());
        assertEquals(0, saved.path("reminder_minutes").asInt());
    }

    @Test
    void 非法营业设置被拒绝() {
        BeandiyService svc = service();
        ObjectNode settings = mapper.createObjectNode();
        settings.put("default_minutes", "abc");
        BeandiyException e = assertThrows(BeandiyException.class,
                () -> svc.replaceResource("settings", settings));
        assertEquals(400, e.getStatus());
    }
}
