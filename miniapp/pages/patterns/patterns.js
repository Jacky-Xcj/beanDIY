// 顾客版：店铺提供的拼豆图纸与作品（难度、豆色、用量）
const api = require('../../utils/api.js');

Page({
  data: { list: [], loading: true, expanded: 0 },

  onShow: function () { this.load(); },
  onPullDownRefresh: function () {
    this.load().then(function () { wx.stopPullDownRefresh(); });
  },

  async load() {
    try {
      var d = await api.publicPatterns();
      var list = (d || []).map(function (p) {
        var n = Math.max(0, Math.min(5, Number(p.difficulty) || 0));
        return {
          id: p.id,
          name: p.name,
          stars: n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '未设置难度',
          difficultyLabel: p.difficultyLabel || '',
          description: p.description || '',
          imageUrl: p.imageUrl || '',
          category: p.category || '',
          colors: (p.colors || []).map(function (c) {
            return typeof c === 'string' ? c : (c.color || '');
          }),
          beads: (p.beads || []).map(function (b) {
            return { color: b.color || '', count: b.count || 0 };
          })
        };
      });
      this.setData({ list: list, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  toggle: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    this.setData({ expanded: this.data.expanded === id ? 0 : id });
    if (this.data.expanded === id) api.event('view_pattern', { patternId: id });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
