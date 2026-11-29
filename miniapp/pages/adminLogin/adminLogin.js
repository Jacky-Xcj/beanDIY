// 隐藏的管理员登录入口；成功后本地保存 30 天身份并进入管理员版
const api = require('../../utils/api.js');

Page({
  data: { username: '', password: '', error: '', loading: false },

  onInput: function (e) {
    this.setData({ [e.currentTarget.dataset.key]: e.detail.value, error: '' });
  },

  async submit() {
    if (this.data.loading) return;
    if (!this.data.username || !this.data.password) {
      this.setData({ error: '请输入登录名和密码' });
      return;
    }
    this.setData({ loading: true, error: '' });
    try {
      var d = await api.login(this.data.username.trim(), this.data.password);
      api.setAdmin(d);
      wx.showToast({ title: '登录成功', icon: 'success' });
      setTimeout(function () {
        wx.reLaunch({ url: '/pages/admin/home/home' });
      }, 500);
    } catch (e) {
      this.setData({ error: e.error || '登录失败，请重试' });
    } finally {
      this.setData({ loading: false });
    }
  },

  back: function () { wx.navigateBack(); }
});
