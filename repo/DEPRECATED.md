# 【LEGACY】本目录已停用

> 2026-11-09 起，拼豆工坊已重构为 just-study.cn 站点下的接口模块。
> 本目录（PHP 代理 + GitHub Pages 单文件后台 + `data/*.json`）**不再参与任何运行链路**，
> 仅保留作历史参考与数据迁移来源。

## 为什么停用

- 管理设备浏览器的 localStorage、以及小程序包 `app.js` 里内嵌过 GitHub fine-grained PAT；
  小程序包可被反编译，令牌存在泄露风险。
- 数据仓库为 public，顾客昵称与使用记录可被匿名读取。
- 业务逻辑全在客户端，写入是「整文件覆盖 + sha 乐观锁」，
  `stations` 与 `sessions` 跨文件更新没有事务，并发下可能互相覆盖。
- 小程序与后台都直连 `api.github.com` / `cdn.jsdelivr.net`，国内网络不稳定。

## 现在的对应实现

| 旧 | 新 |
| --- | --- |
| `repo/admin/index.html` | `../admin/index.html`，部署在 `https://just-study.cn/beandiy/admin/` |
| `repo/api/*.php` | `../server/java/cn/juststudy/beandiy/`，接口 `/api/beandiy/**` |
| `repo/data/*.json`（GitHub 仓库） | 服务器 `/srv/apps/just-study/shared/data/beandiy/*.json` |
| 小程序直连 GitHub（PAT-B） | `../miniapp/utils/api.js` 调用同域 REST，无令牌 |
| `docs/混合架构方案.md` | `../ARCHITECTURE.md` |

## 请勿再执行

- 本目录的 `README.md`、`docs/混合架构方案.md`
- 项目根目录的 `上线待办清单.md`、`本地联调验证报告.md`
- 项目根目录的 `dev-server.mjs`

这些文档描述的是 GitHub / PHP 时代的部署流程，照做会连到已经停用的数据通道。
正确流程见项目根目录 `README.md` 与 `deploy/README.md`。

旧版 `data/*.json` 的 5 个台位与营业设置已在部署时迁移到服务器本地数据目录
（营业设置由字符串规范为数字，数值未改动）。
