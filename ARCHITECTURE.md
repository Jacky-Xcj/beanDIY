# 拼豆工坊 · 架构说明与运维手册

> 状态：2026-11-09 已上线。本文只描述实际落地的实现，不描述规划中的功能。

## 1. 重构前后对照

| 维度 | 旧架构 | 现在 |
| --- | --- | --- |
| 主页 | GitHub Pages 上的管理后台是主要入口 | `https://just-study.cn/` 是即学网首页；后台只在 `/beandiy/admin/` 子路径 |
| 数据库 | 公开 GitHub 仓库里的 `repo/data/*.json` | ECS 本地 `/srv/apps/just-study/shared/data/beandiy/*.json`（appuser 所有） |
| 后端 | 无服务器（浏览器直连 GitHub）/ 可选 PHP 代理 | Spring Boot 3.3.5 的 `cn.juststudy.beandiy` 模块，与站点同一进程 |
| 接口 | GitHub Contents API（GET/PUT base64 + sha 乐观锁） | `/api/beandiy/**` REST，复用 Nginx 既有 `/api/` 反代 |
| 业务逻辑 | 全在管理后台与小程序里，客户端覆盖整个 JSON 文件 | 服务端：登记 / 结束 / 续时 / 计时计算 / 字段校验 |
| 凭据 | 管理设备 localStorage 的 PAT-B、小程序包内嵌 PAT-B、服务器 PAT-A | 只有服务端 `BEANDIY_ADMIN_KEY`；客户端零令牌 |
| 并发 | sha 乐观锁 + 一次重试，跨文件无事务 | 单进程事务锁 + 临时文件原子替换，多文件同事务提交 |
| 外部依赖 | `api.github.com`、`cdn.jsdelivr.net` | 无（二维码库与提示音均已本地化） |
| 写权限 | 谁有令牌谁能写 | 管理写需 `X-Admin-Key`；用户写按 IP 限流 |

## 2. 组件

| 文件 | 职责 |
| --- | --- |
| `BeandiyController.java` | REST 路由、Admin Key 校验、限流入口、统一异常响应 |
| `BeandiyService.java` | 台位 / 会话 / 设置业务规则、服务端计时、字段校验与设置规范化 |
| `BeandiyStore.java` | 本地 JSON 读写、事务锁、原子替换与失败回滚、4 空格 + LF 序列化 |
| `RateLimiter.java` | 内存滑动窗口限流（重启即清空） |
| `BeandiyException.java` | 带 HTTP 状态码的业务异常 |
| `admin/index.html` | 管理后台单页：概览、台位、使用中、历史、CSV、二维码、营业设置 |
| `miniapp/utils/api.js` | 小程序数据层，方法签名与页面保持一致 |

**主类要求**：`DemoApplication` 必须用
`@SpringBootApplication(scanBasePackages = "cn.juststudy")`。
原主类在 `cn.juststudy.demo` 包下，默认扫描不到 `cn.juststudy.beandiy` —— 本次部署时已修复。

## 3. 接口契约

### 资源读写（兼容旧后台）

```
GET /api/beandiy/{stations|sessions|settings}
→ { "data": <数组或对象>, "writable": true, "mode": "server" }

PUT /api/beandiy/{stations|sessions|settings}
   Header: X-Admin-Key: <密钥>
   Body:   整份数组 / 对象
→ { "ok": true }        // 失败：{ "error": "..." }
```

`writable` 反映服务端是否配置了 `BEANDIY_ADMIN_KEY`，后台据此显示「✓ 接口就绪」或「🔒 接口只读」。
`mode` 恒为 `server`（旧值 `direct` / `local` / `github` 已废弃）。

### 业务接口

| 端点 | 请求 | 响应要点 |
| --- | --- | --- |
| `GET /health` | — | `{module, storage:"local-json", mode, writable, ok}` |
| `GET /station?code=BEANDIY-STATION-01` | — | `{station, session}`，session 为 null 表示空闲 |
| `GET /station?id=1` | — | 同上 |
| `GET /active` | — | `{sessions:[...]}`，每条带 `remaining_ms / elapsed_ms / overtime / expired` |
| `GET /session?id=1` | — | `{session}`，active 会话带服务端计时字段 |
| `POST /checkin` | `{stationId, nickname, avatar, plannedMinutes}` | `{session}`；台位占用时 409 |
| `POST /checkout` | `{sessionId}` | `{session}`；写 `end_time / actual_minutes / status` 并释放台位 |
| `POST /extend` | `{sessionId, minutes, by?, note?}` + Admin Key | `{session}`；累加 `planned_minutes`，追加 `extensions` |

### 数据模型（字段与旧版一致）

```json
// stations.json
{ "id": 1, "name": "A1 拼豆台位", "code": "BEANDIY-STATION-01",
  "status": "idle|in_use", "created_at": "ISO 时间" }

// sessions.json
{ "id": 1, "station_id": 1, "station_name": "A1 拼豆台位",
  "nickname": "微信昵称", "avatar": null,
  "start_time": "ISO 时间", "end_time": null,
  "planned_minutes": 60, "actual_minutes": null, "status": "active|completed",
  "extensions": [ { "minutes": 30, "at": "ISO", "by": "admin", "note": "" } ] }

// settings.json
{ "price_per_hour": 30, "default_minutes": 60, "reminder_minutes": 10 }
```

`default_minutes` 由登记页消费，`reminder_minutes` 由计时页消费（0 = 不提醒）；
服务端在 `PUT /settings` 时把字符串统一规范为数字。

## 4. 安全与并发

- 管理密钥用 `MessageDigest.isEqual` 常量时间比较，只在服务端 `app.env`（权限 600）。
- 未配置密钥时，管理写直接 403，后台进入只读模式并给出明确提示。
- 用户端登记 / 结束按 `X-Forwarded-For` 的客户端 IP 限流（30 次/分钟），
  管理写 60 次/分钟、续时 60 次/分钟；超限返回 429。
- `checkIn` 同时检查 `station.status` 与现有 active 会话，避免重复占用。
- `BeandiyStore.inTransaction()` 用可重入锁包住「读三份 → 改 → 写三份」；
  写盘时先写 `.tmp` 再 `ATOMIC_MOVE`，失败时用事务前字节尽力回滚。
- 所有用户输入在管理后台渲染前仍经 `esc()` 转义（XSS 防护沿用旧实现）。

## 5. Nginx

`/api/beandiy/**` 无需新规则，沿用：

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:8080/api/;
    ...
}
```

本次新增（见 `deploy/nginx-location.conf`）：

```nginx
location = /beandiy { return 301 /beandiy/admin/; }

location ^~ /beandiy/ {
    alias /srv/www/beandiy/current/;
    index index.html;
    add_header Cache-Control "no-cache, must-revalidate";
}
```

`^~` 保证不会被 `^/assets/` 之类的正则 location 抢先匹配。
另在 `/etc/nginx/mime.types` 补了 `audio/wav wav;`（Ubuntu 默认没有，提示音会被当成 octet-stream）。

## 6. 配置项

`/srv/apps/just-study/conf/app.env`（systemd `EnvironmentFile`）：

```
BEANDIY_DATA_DIR=/srv/apps/just-study/shared/data/beandiy
BEANDIY_ADMIN_KEY=<部署时随机生成，48 位十六进制>
```

Spring 通过 relaxed binding 映射到 `beandiy.data-dir` / `beandiy.admin-key`。
修改密钥后执行 `systemctl restart just-study` 生效。

## 7. 运维命令

```bash
# 服务与日志
ssh just-study 'systemctl status nginx just-study'
ssh just-study 'journalctl -u just-study -f'

# 接口巡检
curl -s https://just-study.cn/api/beandiy/health
curl -s https://just-study.cn/api/beandiy/active

# 查看 / 取回管理密钥（不在文档里保存明文）
ssh just-study "grep '^BEANDIY_ADMIN_KEY=' /srv/apps/just-study/conf/app.env"

# 数据文件（改之前先备份）
ssh just-study 'ls -la /srv/apps/just-study/shared/data/beandiy/'

# 重新部署（幂等）
ssh just-study 'cd /root/beanDIY && bash deploy/deploy-beandiy.sh'
```

## 8. 回滚

- 后端 jar：`/srv/apps/just-study/releases/` 保留最近 5 份，用 `02-deploy-backend.sh` 发布前的备份可直接换回并 `systemctl restart just-study`。
- Nginx：站点配置在改动前已由脚本备份到 `/root/just-study.cn.conf.bak-*`（若按 deploy-kit 流程），
  去掉 `/beandiy/` location 后 `nginx -t && systemctl reload nginx` 即可。
- 数据：部署脚本不会覆盖已有 JSON；本次端到端验证的备份在 `/root/beandiy-verify-backup-*`。

## 9. 已知边界（当前实现的取舍）

1. 数据是**单机本地文件**，没有数据库、没有自动异地备份；需要备份请自行加 cron 同步到 OSS/RDS。
2. 小程序页面内的倒计时仍是页面 `setInterval`（本次只替换了数据层，没有改页面计时逻辑）；
   切走页面或退出小程序后，到点不会响铃。服务端虽已返回权威 `remaining_ms`，但尚未接入订阅消息 / 服务端定时提醒。
3. 用户端登记 / 结束没有登录态，靠限流与弱绑定（仅昵称）；若被恶意刷量，需要再加验证码或微信凭证校验。
4. Admin Key 保存在管理设备浏览器 localStorage，公用电脑用完要点「清除密钥」。
5. 限流是进程内内存计数，重启即清空，多实例部署时各自独立。
6. 旧 `repo/` 目录仍在仓库里（public），其中的 `data/*.json` 是旧版演示数据；
   真实业务数据现在只在服务器上。
