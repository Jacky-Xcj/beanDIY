// 管理员版：图纸与作品展示、难度系数与豆色用量录入
const api = require('../../../utils/api.js');

var DIFF_LABELS = ['未设置', '1 星', '2 星', '3 星', '4 星', '5 星'];

function parseBeads(text) {
  return String(text || '').split('\n').map(function (l) { return l.trim(); })
    .filter(Boolean).map(function (l) {
      var p = l.split(/[,，:：\s]+/);
      return { color: (p[0] || '').trim(), count: Number(p[1]) || 0 };
    }).filter(function (b) { return b.color; });
}
function beadsText(beads) {
  return (beads || []).map(function (b) { return (b.color || '') + ',' + (b.count || 0); }).join('\n');
}

Page({
  data: {
    list: [], loading: true,
    diffLabels: DIFF_LABELS, diffIdx: 3,
    formOpen: false, editingId: 0, name: '', difficultyLabel: '',
    category: '', imageUrl: '', description: '', beadsText: '',
    enabled: true, saving: false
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
      var list = (await api.adminPatterns() || []).map(function (p) {
        var n = Math.max(0, Math.min(5, Number(p.difficulty) || 0));
        return {
          id: p.id, name: p.name, difficulty: n,
          stars: n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '未设置难度',
          difficultyLabel: p.difficultyLabel || '', category: p.category || '',
          description: p.description || '', imageUrl: p.imageUrl || '',
          colors: (p.colors || []).map(function (c) { return typeof c === 'string' ? c : (c.color || ''); }),
          beads: p.beads || [], enabled: p.enabled !== false
        };
      });
      this.setData({ list: list, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  openAdd: function () {
    this.setData({
      formOpen: true, editingId: 0, name: '', diffIdx: 3, difficultyLabel: '',
      category: '', imageUrl: '', description: '', beadsText: '', enabled: true
    });
  },
  openEdit: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var p = this.data.list.find(function (x) { return x.id === id; });
    if (!p) return;
    this.setData({
      formOpen: true, editingId: id, name: p.name, diffIdx: p.difficulty,
      difficultyLabel: p.difficultyLabel, category: p.category,
      imageUrl: p.imageUrl, description: p.description,
      beadsText: beadsText(p.beads), enabled: p.enabled
    });
  },
  closeForm: function () { this.setData({ formOpen: false }); },
  onInput: function (e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },
  onDiffChange: function (e) { this.setData({ diffIdx: Number(e.detail.value) }); },
  onEnabledChange: function (e) { this.setData({ enabled: e.detail.value }); },

  async save() {
    if (this.data.saving) return;
    if (!this.data.name.trim()) { wx.showToast({ title: '请填写图纸名称', icon: 'none' }); return; }
    var beads = parseBeads(this.data.beadsText);
    var body = {
      name: this.data.name.trim(),
      difficulty: this.data.diffIdx,
      difficultyLabel: this.data.difficultyLabel.trim(),
      category: this.data.category.trim(),
      imageUrl: this.data.imageUrl.trim(),
      description: this.data.description.trim(),
      beads: beads,
      colors: beads.map(function (b) { return b.color; }),
      enabled: this.data.enabled
    };
    if (this.data.editingId) body.id = this.data.editingId;
    this.setData({ saving: true });
    try {
      await api.savePattern(body);
      wx.showToast({ title: '已保存', icon: 'success' });
      this.setData({ formOpen: false });
      await this.load();
    } catch (e) {
      wx.showModal({ title: '保存失败', content: e.error || '请重试', showCancel: false });
    } finally { this.setData({ saving: false }); }
  },

  del: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var that = this;
    wx.showModal({
      title: '删除图纸', content: '确认删除？顾客端将不再展示。',
      success: async function (r) {
        if (!r.confirm) return;
        try { await api.deletePattern(id); wx.showToast({ title: '已删除', icon: 'success' }); await that.load(); }
        catch (err) { wx.showToast({ title: err.error || '删除失败', icon: 'none' }); }
      }
    });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
