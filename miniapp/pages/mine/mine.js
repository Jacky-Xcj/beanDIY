// 顾客版「我的」：当前套餐时间提示 + 设置里的隐藏管理员登录入口
const api = require('../../utils/api.js');

Page({
  data: {
    lastCard: null, remainingText: '', showAdminEntry: false,
    tapCount: 0, hasAdmin: false, version: 'v3.0.0'
  },

  _timer: null, _ms: 0, _at: 0,

  onShow: function () {
    this.setData({ hasAdmin: !!api.admin(), tapCount: 0 });
    this.loadLastCard();
  },
  onHide: function () { this.stopTimer(); },
  onUnload: function () { this.stopTimer(); },
  stopTimer: function () {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  },

  async loadLastCard() {
    var last = api.lastSession();
    if (!last || !last.code) { this.setData({ lastCard: null }); return; }
    try {
      var d = await api.publicSession(last.code);
      if (!d || !d.available) {
        api.setLastSession(null);
        this.setData({ lastCard: null });
        return;
      }
      this._ms = d.remainingMs || 0;
      this._at = Date.now();
      this.setData({
        lastCard: {
          code: last.code, stationName: d.station.name,
          packageName: (d.package && d.package.name) || (d.order && d.order.packageName) || '当前套餐',
          plannedMinutes: d.session.planned_minutes || 0,
          startTime: api.fmtTime(d.session.start_time)
        },
        remainingText: api.dur(this._ms)
      });
      var that = this;
      this.stopTimer();
      this._timer = setInterval(function () {
        that.setData({ remainingText: api.dur(that._ms - (Date.now() - that._at)) });
      }, 1000);
    } catch (e) { /* 保留上次数据 */ }
  },

  /** 隐藏入口：连续点击版本号 5 次后出现管理员登录。 */
  tapVersion: function () {
    var n = this.data.tapCount + 1;
    if (n >= 5) {
      this.setData({ showAdminEntry: true, tapCount: 0 });
      wx.showToast({ title: '管理员入口已显示', icon: 'none' });
    } else {
      this.setData({ tapCount: n });
    }
  },

  goAdminLogin: function () {
    wx.navigateTo({ url: '/pages/adminLogin/adminLogin' });
  },
  switchAdmin: function () {
    wx.reLaunch({ url: '/pages/admin/home/home' });
  },
  openSession: function () {
    if (!this.data.lastCard) return;
    wx.navigateTo({ url: '/pages/session/session?code=' + encodeURIComponent(this.data.lastCard.code) });
  },
  clearLocal: function () {
    var that = this;
    wx.showModal({
      title: '清除本地记录',
      content: '将清除本机保存的套餐时间提示，不影响店内订单数据。',
      success: function (r) {
        if (!r.confirm) return;
        api.setLastSession(null);
        that.setData({ lastCard: null });
        wx.showToast({ title: '已清除', icon: 'success' });
      }
    });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
