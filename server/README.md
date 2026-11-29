# server/ · Spring Boot 接口模块源码

这里是拼豆工坊后端模块的**权威源码副本**，包名 `cn.juststudy.beandiy`。
它不是独立工程：没有 pom、没有启动类，要放进 just-study.cn 现有的 Spring Boot 工程一起打包。

## 接入现有后端

```bash
# 把模块源码同步到部署工程
cp -r server/java/cn/juststudy/beandiy \
      <deploy-kit>/backend-demo/src/main/java/cn/juststudy/
cp -r server/test/java/cn/juststudy/beandiy \
      <deploy-kit>/backend-demo/src/test/java/cn/juststudy/
```

**主类必须扩大扫描范围**（否则模块不会被装载，接口全部 404）：

```java
@SpringBootApplication(scanBasePackages = "cn.juststudy")
public class DemoApplication { ... }
```

配置（`application.yml` / `application-prod.yml`）：

```yaml
beandiy:
  data-dir: ${BEANDIY_DATA_DIR:/srv/apps/just-study/shared/data/beandiy}
  admin-key: ${BEANDIY_ADMIN_KEY:}
```

`BEANDIY_*` 由 systemd 的 `EnvironmentFile=/srv/apps/just-study/conf/app.env` 提供。

## 文件

| 文件 | 职责 |
| --- | --- |
| `BeandiyController.java` | `/api/beandiy/**` 路由、Admin Key、限流、统一异常 |
| `BeandiyService.java` | 台位 / 会话 / 设置业务规则、服务端计时 |
| `BeandiyStore.java` | 本地 JSON 事务、原子写、序列化格式 |
| `RateLimiter.java` | 内存滑动窗口限流 |
| `BeandiyException.java` | 带状态码的业务异常 |
| `test/.../BeandiyServiceTest.java` | 12 项 JUnit 单元测试 |

## 测试

在合并后的 Spring Boot 工程里执行：

```bash
mvn test
# → Tests run: 12, Failures: 0, Errors: 0
```

测试用 `@TempDir` 建临时数据目录，直接驱动 `BeandiyStore` + `BeandiyService`，
不启动 Spring 容器，也不触碰线上数据。

## 依赖

只用 `spring-boot-starter-web` 自带的 Jackson 与 Servlet API，
没有引入数据库、Redis 或任何第三方库。Java 17。
