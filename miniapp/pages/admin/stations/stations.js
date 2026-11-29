// 管理员版：座位增删改（二维码仍由网页端生成并打印，移动端展示编码）
const api = require('../../../utils/api.js');

Page({
  data: {
    list: [], loading: true,
    formOpen: false, editingId: 0, name: '', note: '', saving: false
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
      var list = (await api.adminStations() || []).map(function (s) {
        return {
          id: s.id, name: s.name, code: s.code, note: s.note || '',
          busy: s.status === 'in_use',
          tag: s.status === 'in_use' ? '使用中' : '空闲',
          tagClass: s.status === 'in_use' ? 'busy' : 'idle'
        };
      });
      this.setData({ list: list, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  openAdd: function () {
    this.setData({ formOpen: true, editingId: 0, name: '', note: '' });
  },
  openEdit: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var s = this.data.list.find(function (x) { return x.id === id; });
    if (!s) return;
    this.setData({ formOpen: true, editingId: id, name: s.name, note: s.note });
  },
  closeForm: function () { this.setData({ formOpen: false }); },
  onInput: function (e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },

  async save() {
    if (this.data.saving) return;
    if (!this.data.name.trim()) { wx.showToast({ title: '请填写座位名称', icon: 'none' }); return; }
    this.setData({ saving: true });
    try {
      var body = { name: this.data.name.trim(), note: this.data.note.trim() };
      if (this.data.editingId) body.id = this.data.editingId;
      await api.saveStation(body);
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
      title: '删除座位', content: '使用中或有进行中订单的座位不能删除，确认继续？',
      success: async function (r) {
        if (!r.confirm) return;
        try { await api.deleteStation(id); wx.showToast({ title: '已删除', icon: 'success' }); await that.load(); }
        catch (err) { wx.showToast({ title: err.error || '删除失败', icon: 'none' }); }
      }
    });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
