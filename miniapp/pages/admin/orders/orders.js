// 管理员版：选定套餐 → 绑定顾客与座位 → 自动生成时长；并管理订单
const api = require('../../../utils/api.js');

Page({
  data: {
    packages: [], packageNames: [], packageIdx: 0,
    stations: [], stationNames: [], stationIdx: 0,
    customer: '', amount: '', note: '',
    active: [], history: [],
    loading: true, submitting: false
  },

  onShow: function () {
    if (!api.admin()) { wx.reLaunch({ url: '/pages/index/index' }); return; }
    this.load();
  },
  onPullDownRefresh: function () {
    this.load().then(function () { wx.stopPullDownRefresh(); });
  },

  async load() {
    try {
      var res = await Promise.all([api.adminPackages(), api.adminStations(), api.orders()]);
      var enabled = (res[0] || []).filter(function (p) { return p.enabled; });
      var idle = (res[1] || []).filter(function (s) { return s.status !== 'in_use'; });
      var all = res[2] || [];
      var active = all.filter(function (o) { return o.status === 'active'; }).map(function (o) {
        o.remainingText = api.dur(o.remaining_ms || 0);
        o.amountText = o.amount == null ? '未录入' : '¥' + Number(o.amount).toFixed(2);
        return o;
      });
      var history = all.filter(function (o) { return o.status !== 'active'; })
        .slice(0, 20).map(function (o) {
          o.amountText = o.amount == null ? '未录入' : '¥' + Number(o.amount).toFixed(2);
          o.startText = api.fmtTime(o.startTime);
          return o;
        });
      this.setData({
        loading: false,
        packages: enabled,
        packageNames: enabled.map(function (p) { return p.name + ' · ' + p.minutes + ' 分钟'; }),
        packageIdx: 0,
        stations: idle,
        stationNames: idle.map(function (s) { return s.name; }),
        stationIdx: 0,
        active: active, history: history
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  onPackageChange: function (e) { this.setData({ packageIdx: Number(e.detail.value) }); },
  onStationChange: function (e) { this.setData({ stationIdx: Number(e.detail.value) }); },
  onInput: function (e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },

  async submit() {
    if (this.data.submitting) return;
    var pkg = this.data.packages[this.data.packageIdx];
    var st = this.data.stations[this.data.stationIdx];
    if (!pkg || !st) {
      wx.showToast({ title: '请先配置套餐与空闲座位', icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    try {
      await api.createOrder({
        packageId: pkg.id,
        stationId: st.id,
        customerName: this.data.customer.trim(),
        amount: this.data.amount.trim() === '' ? null : Number(this.data.amount),
        note: this.data.note.trim()
      });
      wx.showToast({ title: '开单成功', icon: 'success' });
      this.setData({ customer: '', amount: '', note: '' });
      await this.load();
    } catch (e) {
      wx.showModal({ title: '开单失败', content: e.error || '请重试', showCancel: false });
    } finally {
      this.setData({ submitting: false });
    }
  },

  checkout: function (e) {
    var id = e.currentTarget.dataset.id;
    var that = this;
    wx.showModal({
      title: '结束订单', content: '确认结束并释放座位？',
      success: async function (r) {
        if (!r.confirm) return;
        try { await api.checkoutOrder(id); wx.showToast({ title: '已结束', icon: 'success' }); await that.load(); }
        catch (err) { wx.showToast({ title: err.error || '操作失败', icon: 'none' }); }
      }
    });
  },

  extend: function (e) {
    var id = e.currentTarget.dataset.id;
    var that = this;
    wx.showModal({
      title: '续时', content: '30', editable: true,
      placeholderText: '续时分钟数（1~1440）',
      success: async function (r) {
        if (!r.confirm) return;
        var m = Number(r.content);
        if (!isFinite(m) || m <= 0 || m > 1440) {
          wx.showToast({ title: '请输入 1~1440 的分钟数', icon: 'none' });
          return;
        }
        try { await api.extendOrder(id, { minutes: m }); wx.showToast({ title: '已续时', icon: 'success' }); await that.load(); }
        catch (err) { wx.showToast({ title: err.error || '操作失败', icon: 'none' }); }
      }
    });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
