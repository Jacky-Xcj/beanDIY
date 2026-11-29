#!/usr/bin/env bash
# ==============================================================
# 拼豆工坊（beanDIY）—— 接入 just-study.cn 平台规范的部署脚本
#
# 在 ECS 上以 root 执行：
#   cd /root/beanDIY && bash deploy/deploy-beandiy.sh
#
# 目录规范（详见 C:\appDev\platform\PLATFORM.md）：
#   后端模块   /srv/apps/just-study/            （与主站同一个 Spring Boot 进程内）
#   数据       /srv/apps/just-study/shared/data/beandiy/
#   静态页     /srv/www/beandiy/current/        （releases/<时间戳> + 软链）
#   接口       /api/beandiy/**                  （复用主站 location /api/ 反代）
#
# 幂等：可重复运行，不覆盖已有数据与密钥
# ==============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP=/srv/apps/just-study
DATA="$APP/shared/data/beandiy"
WEB_ROOT=/srv/www/beandiy
ENV_FILE="$APP/conf/app.env"
CONF=/etc/nginx/sites-available/just-study.cn.conf
KIT=/root/deploy-kit
TS="$(date +%Y%m%d%H%M%S)"
WEB="$WEB_ROOT/releases/$TS"

log() { printf '\033[32m[beandiy]\033[0m %s\n' "$*"; }

[[ "${EUID}" -eq 0 ]] || { echo "请用 root 执行（sudo bash $0）"; exit 1; }
[[ -f "$ROOT/admin/index.html" ]] || { echo "找不到 $ROOT/admin/index.html，请在项目根目录运行"; exit 1; }
[[ -d "$APP" ]] || { echo "找不到 $APP，请先按 deploy-kit 完成主站部署"; exit 1; }

# ---------- 1. 数据 ----------
log "初始化数据目录：${DATA}"
mkdir -p "$DATA"
for f in stations.json sessions.json settings.json; do
  if [[ ! -f "$DATA/$f" ]]; then
    cp "$ROOT/deploy/seed/$f" "$DATA/$f"
    echo "  种子导入：$f"
  else
    echo "  保留现有：$f（不覆盖）"
  fi
done
chown -R appuser:appuser "$APP/shared/data"

# ---------- 2. 环境变量 ----------
log "配置后端环境变量：${ENV_FILE}"
mkdir -p "$APP/conf"
touch "$ENV_FILE"
if grep -q '^BEANDIY_DATA_DIR=' "$ENV_FILE"; then
  sed -i "s#^BEANDIY_DATA_DIR=.*#BEANDIY_DATA_DIR=${DATA}#" "$ENV_FILE"
else
  echo "BEANDIY_DATA_DIR=${DATA}" >> "$ENV_FILE"
fi
if ! grep -q '^BEANDIY_ADMIN_KEY=' "$ENV_FILE"; then
  KEY="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  echo "BEANDIY_ADMIN_KEY=${KEY}" >> "$ENV_FILE"
  echo "  已生成新的管理密钥（不打印明文）"
else
  echo "  保留现有管理密钥"
fi
chown appuser:appuser "$ENV_FILE"
chmod 600 "$ENV_FILE"

# ---------- 3. 管理后台静态页（版本化 + 软链）----------
log "发布管理后台：${WEB}"
mkdir -p "$WEB/admin"
cp "$ROOT/admin/index.html" "$ROOT/admin/qrcode.js" "$ROOT/admin/beep.wav" "$WEB/admin/"
chmod 644 "$WEB"/admin/*
chown -R www-data:www-data "$WEB"
chmod -R a+rX "$WEB"

ln -sfn "releases/$TS" "$WEB_ROOT/.current.new"
mv -Tf "$WEB_ROOT/.current.new" "$WEB_ROOT/current"
chown -h www-data:www-data "$WEB_ROOT/current"
echo "  current -> releases/$TS"

# 只保留最近 5 份
if [[ -x /srv/apps/bin/prune-releases.sh ]]; then
  /srv/apps/bin/prune-releases.sh /srv/www/beandiy 5 | tail -n +2
fi

# ---------- 4. Nginx ----------
# Ubuntu 自带 mime.types 没有 wav 映射，提示音会被当成 octet-stream
if ! grep -q 'audio/wav' /etc/nginx/mime.types; then
  python3 - <<'PY'
p = '/etc/nginx/mime.types'
s = open(p, encoding='utf-8').read().rstrip()
assert s.endswith('}'), 'mime.types 结构异常'
open(p, 'w', encoding='utf-8').write(s[:-1] + '    audio/wav                                    wav;\n}\n')
print('  已补齐 audio/wav MIME 映射')
PY
fi

log "检查 Nginx /beandiy/ 子路径配置"
if grep -q 'location \^~ /beandiy/' "$CONF"; then
  echo "  /beandiy/ location 已存在，跳过"
else
  cp "$CONF" "/root/just-study.cn.conf.bak-$(date +%Y%m%d%H%M%S)"
  python3 - "$CONF" "$ROOT/deploy/nginx-location.conf" <<'PY'
import sys
conf, snippet = sys.argv[1], sys.argv[2]
s = open(conf, encoding='utf-8').read()
block = open(snippet, encoding='utf-8').read()
anchor = '    location / {\n'
assert anchor in s, '找不到 location / { 锚点'
open(conf, 'w', encoding='utf-8').write(s.replace(anchor, block + anchor, 1))
print('  已插入 /beandiy/ location')
PY
fi
nginx -t
systemctl reload nginx

# ---------- 5. 后端 ----------
if [[ -f "$KIT/scripts/02-deploy-backend.sh" ]]; then
  log "重新打包并重启 Spring Boot（调用 02-deploy-backend.sh）"
  bash "$KIT/scripts/02-deploy-backend.sh" "$APP/src/backend"
else
  log "未找到部署包脚本，仅重启现有服务"
  systemctl restart just-study
fi

# ---------- 6. 健康检查 ----------
log "等待 /api/beandiy/health 就绪"
ok=0
for _ in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:8080/api/beandiy/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[[ "$ok" -eq 1 ]] || { echo "接口未就绪，请查看 journalctl -u just-study -n 50"; exit 1; }
curl -s http://127.0.0.1:8080/api/beandiy/health; echo

echo
echo "管理后台： https://just-study.cn/beandiy/admin/"
echo "接口探针： https://just-study.cn/api/beandiy/health"
echo "主页：     https://just-study.cn/   （未改动）"
echo "管理密钥： grep '^BEANDIY_ADMIN_KEY=' ${ENV_FILE}"
echo "数据目录： ${DATA}"
