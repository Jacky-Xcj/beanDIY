// 顾客扫码结果：查看当前套餐时长余额（服务端计算剩余，本地只做插值）
const api = require('../../utils/api.js');

Page({
  data: {
    loading: true, error: '', code: '',
    station: null, available: false,
    packageName: '', category: '', people: '', customer: '',
    plannedMinutes: 0, startTime: '', endTime: '',
    remainingText: '', overtime: false, progress: 0
  },

  _timer: null,
  _ms: 0, _at: 0, _plannedMs: 0,
  _alerted: false,

  onLoad: function (options) {
    this._code = options.code ? decodeURIComponent(options.code) : '';
    this._seatId = options.seatId ? decodeURIComponent(options.seatId) : '';
    this._id = options.id || 0;
    this.load();
  },
  onShow: function () { if (this.data.available) this.startTimer(); },
  onHide: function () { this.stopTimer(); },
  onUnload: function () { this.stopTimer(); },
  onPullDownRefresh: function () {
    this.load().then(function () { wx.stopPullDownRefresh(); });
  },

  stopTimer: function () {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  },
  startTimer: function () {
    var that = this;
    this.stopTimer();
    this._timer = setInterval(function () {
      var ms = that._ms - (Date.now() - that._at);
      var elapsed = that._plannedMs - ms;
      var progress = that._plannedMs > 0
        ? Math.max(0, Math.min(100, Math.round(elapsed / that._plannedMs * 100))) : 100;
      that.setData({
        remainingText: api.dur(ms), overtime: ms <= 0, progress: progress
      });
      if (ms <= 0 && !that._alerted) {
        that._alerted = true;
        wx.showModal({
          title: '⏰ 时间到',
          content: '当前套餐时长已用完，请联系店员办理续时。',
          showCancel: false
        });
      }
    }, 1000);
  },

  async load() {
    try {
      var d = this._code
        ? await api.publicSession(this._code)
        : (this._seatId
          ? await api.publicSessionBySeatId(this._seatId)
          : await api.publicSessionById(this._id));
      if (!d || !d.available || !d.session) {
        api.setLastSession(null);
        this.stopTimer();
        this.setData({
          loading: false, available: false, station: d.station,
          code: d.station.code, error: ''
        });
        return;
      }
      var s = d.session;
      var o = d.order || {};
      var p = d.package || {};
      this._ms = d.remainingMs || 0;
      this._at = Date.now();
      this._plannedMs = (s.planned_minutes || 0) * 60000;
      this._alerted = false;
      api.setLastSession({ code: d.station.code, stationName: d.station.name });
      this.setData({
        loading: false, available: true, error: '',
        station: d.station, code: d.station.code,
        packageName: p.name || o.packageName || '当前套餐',
        category: o.category || '', people: o.people || '',
        customer: s.nickname || o.customerName || '未填写',
        plannedMinutes: s.planned_minutes || 0,
        startTime: api.fmtTime(s.start_time),
        remainingText: api.dur(this._ms),
        overtime: this._ms <= 0,
        progress: this._plannedMs > 0
          ? Math.max(0, Math.min(100, Math.round((this._plannedMs - this._ms) / this._plannedMs * 100))) : 100
      });
      this.startTimer();
    } catch (e) {
      this.setData({ loading: false, error: e.error || '无法读取该座位信息' });
    }
  },

  refresh: function () { this.load(); },
  goHome: function () { wx.reLaunch({ url: '/pages/index/index' }); }
});
