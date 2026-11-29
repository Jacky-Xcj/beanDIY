// 拼豆工坊小程序：顾客版 / 管理员版
// 所有业务数据来自 https://just-study.cn/api/beandiy/**；客户端不保存任何演示数据。
// 管理员身份由服务端签发 30 天令牌，本地只缓存令牌与过期时间。
App({
  globalData: {
    apiBase: 'https://just-study.cn/api/beandiy'
  },
  onLaunch: function () {
    // 分流逻辑在 pages/entry/entry 完成，便于覆盖「冷启动 / 有效期内再进入」两种场景
  }
});
