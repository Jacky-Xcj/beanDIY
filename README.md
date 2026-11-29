# 拼豆工坊（BeanDIY）· 重构版

> **当前版本（2026-11-30）：v3 登录版 + 影院式座位点位表。以下 2026-11-09 的重构说明仅作历史记录。**
>
> | 内容 | 权威位置 | 说明 |
> | --- | --- | --- |
> | Java 后端 | `unified/`（`cn.juststudy.beandiy`，13 个类，`3.0.0`） | `/api/beandiy/admin/**` 登录鉴权 + `/api/beandiy/public/**` 顾客只读；9 份 local-json 数据（新增 `layouts.json`） |
> | 管理网页 | `C:\appDev\platform\web\beandiy\admin\` | 登录版，七个 tab（含「座位点位」）、报表为默认首页；线上 `/beandiy/admin/` |
> | 小程序 | `miniapp/` | 顾客版（介绍栏扫码 → 彩色统计 → 点位图 → 座位详情）/ 管理员版六个 tab（含「点位」），`pages/entry/entry` 分流 |
> | 接口与发布规范 | `C:\appDev\platform\MODULE-SPEC.md`「变更记录 2026-11-30（二）」 | 含座位表对象、版本 / 草稿 / 发布 / 导入语义与完整端点 |
> | 复验脚本 | `C:\appDev\platform\scripts\verify-beandiy*.py` / `.cjs` | 115 项（含隔离沙箱）/ 35 项 / 21 项全通过，生产数据零改动 |
>
> 用户已发布自测座位表「测试版本」v1（12×10、9 个座位点位），顾客端首页已显示影院式座位图；
> 正式摆位仍由用户按门店实际调整，服务端不会生成演示网格。
>
> 首页顶部只用微信原生导航栏（颜色 / 标题在 `app.json` 与页面 `.json`）；空白点位显示类名
> 统一为 `blank`（原名 `empty` 会命中全局「暂无数据」样式被撑长），点位固定 44rpx 正方形；
> 座位表区域为与其他内容区同宽、带边框、可左右拖动的 `scroll-view`。详见
> `C:\appDev\platform\MODULE-SPEC.md`「变更记录 2026-11-30（三）」。
>
> `admin/`、`repo/`、`server/`、`tests/`、`legacy/` 与 `*.zip` 均是旧版或归档产物，
> 不再对应线上契约；旧小程序页面已移到 `legacy/miniapp-pages-v2/`。

> 2026-11-09 重构完成并上线。
> 原架构是「GitHub 仓库即数据库 + 微信小程序直连 + 单文件管理后台」，现在改造成
> **just-study.cn 站点下的一个接口模块**：只在 `/api/beandiy/**` 提供服务，
> **不作为网站主页** —— `https://just-study.cn/` 仍然是即学网首页，未改动。

## 已上线入口

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| 网站主页 | `https://just-study.cn/` | 即学网 Vue3 首页（备案号 粤ICP备2026155328号），本次未改动 |
| 接口模块 | `https://just-study.cn/api/beandiy/health` | Spring Boot REST，返回模块状态 |
| 管理后台 | `https://just-study.cn/beandiy/admin/` | 静态单文件后台，子路径，不是主页 |
| 小程序 | `https://just-study.cn/api/beandiy` | 微信用户端请求基址 |

## 请求链路

```
微信小程序 ─┐
            ├── HTTPS ──> Nginx (just-study.cn:443)
管理后台 ───┘                 │
                             ├── /                 → Vue3 即学网首页（主页）
                             ├── /beandiy/admin/   → 静态管理后台（子路径）
                             └── /api/             → 127.0.0.1:8080（现有反代，复用）
                                                      ├── /api/hello       站点原有
                                                      └── /api/beandiy/**  本模块
                                                            └── /srv/apps/just-study/shared/data/beandiy/*.json
```

`/api/beandiy/**` 复用站点原有的 `location /api/` 反代，没有新增 API 代理规则；
Nginx 只新增了 `/beandiy/` 静态子路径。后端仍是同一个 Spring Boot 进程、同一个 systemd 服务。

## 目录结构

```
beanDIY/
├── README.md                  本文件
├── ARCHITECTURE.md            新旧架构对照、接口与数据模型、运维手册
├── admin/                     管理后台（重构版，部署到 /beandiy/admin/）
│   ├── index.html             单文件页面，数据层只走 /api/beandiy
│   ├── qrcode.js              本地二维码库（原 cdn.jsdelivr.net 依赖已移除）
│   └── beep.wav               到时提示音（同域静态资源）
├── server/                    Spring Boot 接口模块源码
│   ├── java/cn/juststudy/beandiy/   Controller / Service / Store / 限流 / 异常
│   └── test/...               JUnit 单元测试
├── miniapp/                   微信小程序（改造后不再内嵌令牌；按原约定不入库）
├── tests/api-contract.cjs     小程序数据层契约测试（Node 直接跑）
├── deploy/
│   ├── deploy-beandiy.sh      幂等部署脚本
│   ├── nginx-location.conf    Nginx /beandiy/ 片段
│   └── seed/                  首次部署的种子数据（来自旧 repo/data）
├── repo/                      【LEGACY】旧版，已停用，见 repo/DEPRECATED.md
└── dev-server.mjs             【LEGACY】本地 Node 代理，已停用
```

`server/java` 是模块源码的权威副本；部署时同步到
`deploy-kit/backend-demo/src/main/java/cn/juststudy/beandiy/` 一起打包。

## REST 接口

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/beandiy/health` | 公开 | 模块探针（storage / writable / mode） |
| GET | `/api/beandiy/stations` `/sessions` `/settings` | 公开 | 返回 `{ data, writable, mode }`，兼容旧后台契约 |
| PUT | 同上三个 | `X-Admin-Key` | 整份覆盖，服务端先做字段校验 |
| GET | `/api/beandiy/station?code=` 或 `?id=` | 公开 | 台位 + 该台位进行中的会话 |
| GET | `/api/beandiy/active` | 公开 | 进行中会话，带服务端计算的 `remaining_ms` |
| GET | `/api/beandiy/session?id=` | 公开 | 会话详情 |
| POST | `/api/beandiy/checkin` | 公开 + IP 限流 | 扫码登记，同时更新会话与台位状态 |
| POST | `/api/beandiy/checkout` | 公开 + IP 限流 | 结束使用，释放台位 |
| POST | `/api/beandiy/extend` | `X-Admin-Key` | 续时，追加 `extensions` 对账明细 |

错误统一返回 `{ "error": "..." }` 与对应 HTTP 状态码（400 / 403 / 404 / 409 / 429 / 500）。

## 权限与数据

- **Admin Key**：服务端 `BEANDIY_ADMIN_KEY`（在 `/srv/apps/just-study/conf/app.env`），
  管理类写操作需在请求头带 `X-Admin-Key`。管理后台首次打开点「⚙ 管理密钥」填入，
  只存本机浏览器 localStorage；小程序与页面源码里都没有任何令牌。
- **用户端写**（登记 / 结束）不需要密钥，按 IP 每分钟限流 30 次，仍是「只记昵称、不收集手机号」的弱绑定。
- **数据**：`/srv/apps/just-study/shared/data/beandiy/{stations,sessions,settings}.json`，属主 `appuser`。
  服务端用单进程事务锁 + 临时文件原子替换提交，`sessions` 与 `stations` 在同一次事务内更新；
  序列化保持 4 空格 / LF / 结尾换行。数据不再出现在任何 Git 仓库里。
- **迁移**：初始 5 个台位与营业设置来自旧 `repo/data/*.json`；
  旧 `settings.json` 的三个值是字符串，迁移时规范为数字，**数值未改动**（60 / 30 / 10）。

## 测试

```bash
# 后端：在包含本模块的 Spring Boot 工程里跑（12 项）
mvn test

# 小程序数据层：Node 直接跑（18 项）
node tests/api-contract.cjs
```

旧版那 206 项断言是针对 GitHub mock、PHP 代理与「浏览器直连」模式的，随旧架构一起废弃。
本次还做了线上端到端验证：登记 → 同台位重复登记返回 409 → 管理续时 → 结束 → 台位释放，
并已把测试数据恢复为迁移后的初始状态。

## 部署

前置：ECS 已按 `deploy-kit` 初始化（Java 17 / Maven / Nginx / HTTPS / systemd 均就绪）。

```bash
# 本机
cd C:/appDev/beanDIY
tar czf /tmp/beanDIY.tar.gz admin deploy server tests miniapp
scp /tmp/beanDIY.tar.gz just-study:/root/

# ECS（root）
mkdir -p /root/beanDIY && tar xzf /root/beanDIY.tar.gz -C /root/beanDIY
cd /root/beanDIY && bash deploy/deploy-beandiy.sh
```

脚本幂等：不覆盖已有数据、不重复生成密钥、不重复插入 Nginx 配置；
会重新打包并重启 `just-study.service`。详见 `deploy/README.md`。

> 接入现有 Spring Boot 工程时，主类需要把组件扫描范围扩到 `cn.juststudy`
> （`@SpringBootApplication(scanBasePackages = "cn.juststudy")`），否则 `beandiy` 包不会被装载。

## 还需要你手动完成

1. **微信公众平台**：开发管理 → 开发设置 → 服务器域名，把 `https://just-study.cn`
   同时加入 `request 合法域名` 与 `downloadFile 合法域名`（小程序请求与提示音）。
2. **吊销旧 PAT-B**：旧版 `miniapp/app.js` 曾明文内嵌一把 GitHub fine-grained PAT。
   本次重构已把它从源码中删除，但令牌本身可能仍然有效 —— 请到
   GitHub → Settings → Developer settings → Personal access tokens 吊销它。
3. **取管理密钥**（不会打印在文档/对话里）：
   `ssh just-study "grep '^BEANDIY_ADMIN_KEY=' /srv/apps/just-study/conf/app.env"`
4. **小程序上传 / 提审**：微信开发者工具导入 `miniapp/`，上传后按流程提审发布。
5. **公安备案**：站点开通后 30 日内完成（即学网站点既有待办）。

## 与旧版的关系

- `repo/`（PHP 代理 + GitHub Pages 后台 + `data/*.json`）与 `dev-server.mjs` 全部**保留但停用**，
  不参与任何运行链路，见 `repo/DEPRECATED.md`。
- `.gitignore` 已放行 `admin/`、`server/`、`deploy/`、`tests/` 与新文档；
  `miniapp/` 仍按项目原约定不入库。改造后小程序已不含令牌，如需入库可自行加白名单。
- 旧文档 `上线待办清单.md`、`本地联调验证报告.md` 描述的是旧架构，仅作历史记录，不要再照着执行。
