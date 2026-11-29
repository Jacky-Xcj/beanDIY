# 部署说明 · beanDIY 接入 just-study.cn

## 前置条件

ECS 已按 `deploy-kit` 完成初始化并在线：

- Java 17 / Maven / Nginx 1.24 / HTTPS 证书
- `just-study.service`（systemd，appuser 运行，监听 127.0.0.1:8080）
- `/root/deploy-kit/scripts/02-deploy-backend.sh` 可用
- `/etc/nginx/sites-available/just-study.cn.conf` 为当前站点配置
- SSH 别名 `just-study` 已配好免密

## 一键部署

```bash
# 本机（Git Bash）
cd /c/appDev/beanDIY
tar czf /tmp/beanDIY.tar.gz admin deploy server tests miniapp
scp /tmp/beanDIY.tar.gz just-study:/root/

# ECS（root）
mkdir -p /root/beanDIY && tar xzf /root/beanDIY.tar.gz -C /root/beanDIY
chmod +x /root/beanDIY/deploy/deploy-beandiy.sh
cd /root/beanDIY && bash deploy/deploy-beandiy.sh
```

## 脚本做了什么（全部幂等）

1. 建 `/srv/apps/just-study/shared/data/beandiy/`，仅在文件不存在时导入 `deploy/seed/*.json`；
   已有数据一律保留，属主设为 `appuser`。
2. 往 `/srv/apps/just-study/conf/app.env` 追加 `BEANDIY_DATA_DIR` 与
   随机生成的 `BEANDIY_ADMIN_KEY`（已存在则不重新生成），文件权限 600。
3. 把 `admin/index.html`、`qrcode.js`、`beep.wav` 发布到
   `/srv/www/beandiy/releases/<时间戳>/admin/`，再原子切换 `current` 软链
   （回滚只需把软链指回旧目录），默认保留最近 5 份。
4. 补齐 `/etc/nginx/mime.types` 的 `audio/wav` 映射；给站点配置插入
   `/beandiy/` location（改前备份到 `/root/just-study.cn.conf.bak-*`），
   `nginx -t` 通过后 reload。
5. 调用 `02-deploy-backend.sh` 重新打包并重启后端，轮询 `/api/beandiy/health` 直到就绪。

## 部署后验证

```bash
curl -s https://just-study.cn/api/beandiy/health
curl -s https://just-study.cn/api/beandiy/stations
curl -s -o /dev/null -w '%{http_code}\n' https://just-study.cn/beandiy/admin/
curl -s -o /dev/null -w '%{http_code}\n' https://just-study.cn/
```

主页 `/` 必须仍是即学网首页（标题与备案号不变），`/api/hello` 不受影响。

## 管理密钥

```bash
ssh just-study "grep '^BEANDIY_ADMIN_KEY=' /srv/apps/just-study/conf/app.env"
```

首次打开 `https://just-study.cn/beandiy/admin/` 点「⚙ 管理密钥」填入。
修改服务端密钥后：`systemctl restart just-study`，并在后台点「清除密钥」后重新填写。

## 常见故障

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `/api/beandiy/health` 404，但 `/api/hello` 正常 | 主类只扫描了 `cn.juststudy.demo` | `DemoApplication` 加 `scanBasePackages = "cn.juststudy"` 后重新打包 |
| 后台显示「🔒 接口只读」 | 服务端未配置 `BEANDIY_ADMIN_KEY` | 检查 `app.env` 并重启服务 |
| 写操作 403 | 浏览器里的密钥与服务端不一致 | 后台「⚙ 管理密钥」清除后重填 |
| `/beandiy/admin/` 返回即学网首页 | Nginx location 未插入或未 reload | 检查 `nginx -T` 是否含 `location ^~ /beandiy/` |
| `beep.wav` 被当成 octet-stream | mime.types 缺 wav | 脚本已幂等补齐，`nginx -t && systemctl reload nginx` |

## 数据备份与恢复

```bash
# 备份
ssh just-study 'tar czf /root/beandiy-data-$(date +%F).tgz -C /srv/apps/just-study/shared/data/beandiy data'

# 恢复（先停服务再解压，避免写入竞争）
ssh just-study 'systemctl stop just-study && tar xzf /root/beandiy-data-XXXX.tgz -C /srv/apps/just-study/shared/data/beandiy && chown -R appuser:appuser /srv/apps/just-study/shared/data/beandiy && systemctl start just-study'
```
