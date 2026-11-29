package cn.juststudy.beandiy;

import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** 轻量内存限流：按「IP + 操作」计数，避免公开写接口被刷。重启即清空，不引入额外依赖。 */
@Component
public class RateLimiter {

    private final Map<String, ArrayDeque<Long>> buckets = new ConcurrentHashMap<>();

    public synchronized void check(String key, int max, long windowMs) {
        long now = System.currentTimeMillis();
        ArrayDeque<Long> hits = buckets.computeIfAbsent(key, k -> new ArrayDeque<>());
        while (!hits.isEmpty() && hits.peekFirst() < now - windowMs) {
            hits.pollFirst();
        }
        if (hits.size() >= max) {
            throw new BeandiyException(429, "请求过于频繁，请稍后再试");
        }
        hits.addLast(now);
        // 防止长期运行后桶无限增长
        if (buckets.size() > 4096) {
            buckets.entrySet().removeIf(e -> e.getValue().isEmpty()
                    || e.getValue().peekLast() < now - windowMs);
        }
    }
}
