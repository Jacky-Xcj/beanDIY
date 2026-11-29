package cn.juststudy.beandiy;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 拼豆工坊 REST 接口，挂载在 /api/beandiy/**。
 *
 * <p>它只是 just-study.cn 站点下的一个接口模块：不提供任何页面，也不占用网站主页。
 * 管理后台静态页位于 /beandiy/admin/，小程序调用本模块。</p>
 *
 * <p>权限：读接口公开；管理类写（整份覆盖 / 续时）需要 X-Admin-Key；
 * 用户类写（登记 / 结束）按 IP 限流，保持弱绑定、不收集手机号。</p>
 */
@RestController
@RequestMapping("/api/beandiy")
public class BeandiyController {

    private static final Logger log = LoggerFactory.getLogger(BeandiyController.class);

    private final BeandiyService service;
    private final RateLimiter limiter;

    @Value("${beandiy.admin-key:}")
    private String adminKey;

    public BeandiyController(BeandiyService service, RateLimiter limiter) {
        this.service = service;
        this.limiter = limiter;
    }

    /** 模块探针：管理后台启动时用它确认接口可用，也用于运维巡检。 */
    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("module", "beandiy");
        out.put("storage", "local-json");
        out.put("mode", "server");
        out.put("writable", adminConfigured());
        out.put("ok", true);
        return out;
    }

    // ---------------- 资源读写（兼容原管理后台 GET/PUT 契约） ----------------

    @GetMapping("/stations")
    public Map<String, Object> stations() {
        return envelope(service.readResource("stations"));
    }

    @GetMapping("/sessions")
    public Map<String, Object> sessions() {
        return envelope(service.readResource("sessions"));
    }

    @GetMapping("/settings")
    public Map<String, Object> settings() {
        return envelope(service.readResource("settings"));
    }

    @PutMapping("/stations")
    public Map<String, Object> putStations(@RequestBody JsonNode body, HttpServletRequest req) {
        return adminWrite(req, "stations", body);
    }

    @PutMapping("/sessions")
    public Map<String, Object> putSessions(@RequestBody JsonNode body, HttpServletRequest req) {
        return adminWrite(req, "sessions", body);
    }

    @PutMapping("/settings")
    public Map<String, Object> putSettings(@RequestBody JsonNode body, HttpServletRequest req) {
        return adminWrite(req, "settings", body);
    }

    // ---------------- 业务接口 ----------------

    /** 扫码（code）或按 id 查台位，返回台位 + 进行中的会话。 */
    @GetMapping("/station")
    public Map<String, Object> station(@RequestParam(required = false) String code,
                                       @RequestParam(required = false) Long id) {
        return service.station(code, id);
    }

    @GetMapping("/active")
    public Map<String, Object> active() {
        return service.activeSessions();
    }

    @GetMapping("/session")
    public Map<String, Object> session(@RequestParam long id) {
        return service.session(id);
    }

    /** 用户端登记：无需管理密钥，按 IP 限流。 */
    @PostMapping("/checkin")
    public Map<String, Object> checkIn(@RequestBody JsonNode body, HttpServletRequest req) {
        limiter.check("checkin:" + clientIp(req), 30, 60_000L);
        return service.checkIn(body);
    }

    /** 用户端结束使用。 */
    @PostMapping("/checkout")
    public Map<String, Object> checkOut(@RequestBody JsonNode body, HttpServletRequest req) {
        limiter.check("checkout:" + clientIp(req), 30, 60_000L);
        long id = body == null ? -1 : body.path("sessionId").asLong(-1);
        if (id <= 0) {
            throw new BeandiyException(400, "请提供有效的 sessionId");
        }
        return service.checkOut(id);
    }

    /** 续时：门店经营动作，只允许管理后台调用。 */
    @PostMapping("/extend")
    public Map<String, Object> extend(@RequestBody JsonNode body, HttpServletRequest req) {
        requireAdmin(req);
        limiter.check("extend:" + clientIp(req), 60, 60_000L);
        if (body == null) {
            throw new BeandiyException(400, "请求体不能为空");
        }
        long id = body.path("sessionId").asLong(-1);
        int minutes = body.path("minutes").asInt(0);
        if (id <= 0) {
            throw new BeandiyException(400, "请提供有效的 sessionId");
        }
        return service.extend(id, minutes, body.path("by").asText("admin"),
                body.path("note").asText(""));
    }

    // ---------------- 内部 ----------------

    private Map<String, Object> adminWrite(HttpServletRequest req, String resource, JsonNode body) {
        requireAdmin(req);
        limiter.check("put:" + clientIp(req), 60, 60_000L);
        service.replaceResource(resource, body);
        return Map.of("ok", true);
    }

    private Map<String, Object> envelope(JsonNode data) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("data", data);
        // writable 表示「管理后台能否写入」，由服务端是否配置 Admin Key 决定
        out.put("writable", adminConfigured());
        out.put("mode", "server");
        return out;
    }

    private boolean adminConfigured() {
        return adminKey != null && !adminKey.isBlank();
    }

    private void requireAdmin(HttpServletRequest req) {
        if (!adminConfigured()) {
            throw new BeandiyException(403,
                    "服务端未配置 beandiy.admin-key，管理写操作已禁用（请联系管理员）");
        }
        String provided = req.getHeader("X-Admin-Key");
        if (provided == null || !MessageDigest.isEqual(
                adminKey.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8))) {
            throw new BeandiyException(403, "管理密钥无效（X-Admin-Key）");
        }
    }

    private String clientIp(HttpServletRequest req) {
        String forwarded = req.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return req.getRemoteAddr();
    }

    @ExceptionHandler(BeandiyException.class)
    public ResponseEntity<Map<String, Object>> handleBusiness(BeandiyException e) {
        return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleUnexpected(Exception e) {
        log.error("beandiy 接口异常", e);
        return ResponseEntity.status(500).body(Map.of("error", "服务器内部错误，请查看后端日志"));
    }
}
