// 管理员版首页：经营报表（与网页版同一数据源，只聚合真实记录）
const api = require('../../../utils/api.js');

function bars(map) {
  var entries = Object.keys(map || {}).map(function (k) {
    return { label: k, value: Number(map[k]) || 0 };
  }).filter(function (e) { return e.value > 0; })
    .sort(function (a, b) { return b.value - a.value; });
  var max = entries.length ? Math.max.apply(null, entries.map(function (e) { return e.value; })) : 1;
  return entries.map(function (e) {
    e.width = Math.max(2, Math.round(e.value / max * 100));
    return e;
  });
}

Page({
  data: {
    loading: true, report: null,
    categoryBars: [], peopleBars: [], packageBars: [], typeBars: [], dayBars: [],
    todayRevenueText: '未录入', monthRevenueText: '未录入', allRevenueText: '未录入'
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
      var d = await api.report();
      this.setData({
        loading: false, report: d,
        categoryBars: bars(d.today.byCategory),
        peopleBars: bars(d.today.byPeople),
        packageBars: bars(d.today.byPackage),
        typeBars: bars(d.usage.byType),
        dayBars: bars(d.usage.byDay),
        todayRevenueText: d.today.revenueRecorded > 0 ? '¥' + Number(d.today.revenue).toFixed(2) : '未录入',
        monthRevenueText: Number(d.month.revenue) > 0 ? '¥' + Number(d.month.revenue).toFixed(2) : '未录入',
        allRevenueText: d.all.revenueRecorded > 0 ? '¥' + Number(d.all.revenue).toFixed(2) : '未录入'
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  refresh: function () { this.load(); },
  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
