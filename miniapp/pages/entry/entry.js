// 启动分流：有效期内直接进入管理员版，其余进入顾客版
const api = require('../../utils/api.js');

Page({
  onLoad: function () {
    if (api.admin()) {
      wx.reLaunch({ url: '/pages/admin/home/home' });
    } else {
      wx.reLaunch({ url: '/pages/index/index' });
    }
  }
});
