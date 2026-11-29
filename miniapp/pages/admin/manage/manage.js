// 管理员版：套餐管理、账号管理、退出管理员身份
const api = require('../../../utils/api.js');

Page({
  data: {
    packages: [], users: [], loading: true, adminName: '',
    pkgOpen: false, pkgId: 0, pkgName: '', pkgCategory: '', pkgPeople: '',
    pkgMinutes: '', pkgPrice: '', pkgEnabled: true, pkgPreset: false,
    userOpen: false, username: '', password: '', displayName: '', saving: false
  },

  onShow: function () {
    var a = api.admin();
    if (!a) { wx.reLaunch({ url: '/pages/index/index' }); return; }
    this.setData({ adminName: a.username });
    this.load();
  },
  onPullDownRefresh: function () {
    this.load().then(function () { wx.stopPullDownRefresh(); });
  },

  async load() {
    try {
      var res = await Promise.all([api.adminPackages(), api.adminUsers()]);
      this.setData({
        packages: (res[0] || []).map(function (p) {
          p.priceText = p.price == null ? '未录入' : '¥' + Number(p.price).toFixed(2);
          return p;
        }),
        users: res[1] || [],
        loading: false
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  // ---------- 套餐 ----------
  openPkgAdd: function () {
    this.setData({
      pkgOpen: true, pkgId: 0, pkgName: '', pkgCategory: '自定义', pkgPeople: '单人',
      pkgMinutes: '', pkgPrice: '', pkgEnabled: true, pkgPreset: false
    });
  },
  openPkgEdit: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var p = this.data.packages.find(function (x) { return x.id === id; });
    if (!p) return;
    this.setData({
      pkgOpen: true, pkgId: id, pkgName: p.name, pkgCategory: p.category, pkgPeople: p.people,
      pkgMinutes: String(p.minutes), pkgPrice: p.price == null ? '' : String(p.price),
      pkgEnabled: p.enabled !== false, pkgPreset: !!p.preset
    });
  },
  closePkg: function () { this.setData({ pkgOpen: false }); },
  onPkgInput: function (e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },
  onPkgEnabled: function (e) { this.setData({ pkgEnabled: e.detail.value }); },

  async savePkg() {
    if (this.data.saving) return;
    var minutes = Number(this.data.pkgMinutes);
    if (!this.data.pkgName.trim() || !isFinite(minutes) || minutes <= 0 || minutes > 1440) {
      wx.showToast({ title: '请填写名称与 1~1440 分钟时长', icon: 'none' });
      return;
    }
    var body = {
      name: this.data.pkgName.trim(),
      category: this.data.pkgCategory || '未分类',
      people: this.data.pkgPeople || '未标注',
      minutes: minutes,
      price: this.data.pkgPrice.trim() === '' ? null : Number(this.data.pkgPrice),
      enabled: this.data.pkgEnabled,
      preset: this.data.pkgPreset,
      note: this.data.pkgPreset ? '系统预置的默认建议时长，请按门店实际修改' : ''
    };
    this.setData({ saving: true });
    try {
      if (this.data.pkgId) await api.updatePackage(this.data.pkgId, body);
      else await api.savePackage(body);
      wx.showToast({ title: '已保存', icon: 'success' });
      this.setData({ pkgOpen: false });
      await this.load();
    } catch (e) {
      wx.showModal({ title: '保存失败', content: e.error || '请重试', showCancel: false });
    } finally { this.setData({ saving: false }); }
  },

  delPkg: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var that = this;
    wx.showModal({
      title: '删除套餐', content: '已有订单会保留下单时的套餐名称快照，确认删除？',
      success: async function (r) {
        if (!r.confirm) return;
        try { await api.deletePackage(id); wx.showToast({ title: '已删除', icon: 'success' }); await that.load(); }
        catch (err) { wx.showToast({ title: err.error || '删除失败', icon: 'none' }); }
      }
    });
  },

  // ---------- 账号 ----------
  openUserAdd: function () {
    this.setData({ userOpen: true, username: '', password: '', displayName: '' });
  },
  closeUser: function () { this.setData({ userOpen: false }); },
  onUserInput: function (e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },

  async saveUser() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    try {
      await api.createUser({
        username: this.data.username.trim(),
        password: this.data.password,
        displayName: this.data.displayName.trim()
      });
      wx.showToast({ title: '账号已创建', icon: 'success' });
      this.setData({ userOpen: false });
      await this.load();
    } catch (e) {
      wx.showModal({ title: '创建失败', content: e.error || '请重试', showCancel: false });
    } finally { this.setData({ saving: false }); }
  },

  pwdUser: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    wx.showModal({
      title: '修改密码', content: '', editable: true,
      placeholderText: '输入 6~120 位新密码',
      success: async function (r) {
        if (!r.confirm) return;
        try { await api.changePassword(id, r.content || ''); wx.showToast({ title: '已修改', icon: 'success' }); }
        catch (err) { wx.showToast({ title: err.error || '修改失败', icon: 'none' }); }
      }
    });
  },

  delUser: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var that = this;
    wx.showModal({
      title: '删除账号', content: '系统要求至少保留一个管理员账号，确认删除？',
      success: async function (r) {
        if (!r.confirm) return;
        try { await api.deleteUser(id); wx.showToast({ title: '已删除', icon: 'success' }); await that.load(); }
        catch (err) { wx.showToast({ title: err.error || '删除失败', icon: 'none' }); }
      }
    });
  },

  logout: function () {
    wx.showModal({
      title: '退出管理员', content: '退出后本机将回到顾客版，需要重新输入账号密码。',
      success: function (r) {
        if (!r.confirm) return;
        api.clearAdmin();
        wx.reLaunch({ url: '/pages/index/index' });
      }
    });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
