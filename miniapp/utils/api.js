// utils/api.js —— 统一请求层
// 顾客端只读 /public/**，管理端走 /admin/** 并自动注入 30 天登录令牌。
// 响应统一解包 {ok,data,module}；401 自动清除管理员身份并退回顾客版。
var BASE = 'https://just-study.cn/api/beandiy';
var ADMIN_KEY = 'beandiy_admin_v1';
var LAST_KEY = 'beandiy_last_session_v1';

function admin() {
  try {
    var a = wx.getStorageSync(ADMIN_KEY);
    if (!a || !a.token || !a.expiresAt || Date.parse(a.expiresAt) <= Date.now()) {
      wx.removeStorageSync(ADMIN_KEY);
      return null;
    }
    return a;
  } catch (e) { return null; }
}

function setAdmin(d) {
  wx.setStorageSync(ADMIN_KEY, {
    token: d.token, expiresAt: d.expiresAt, username: d.username
  });
}

function clearAdmin() {
  try { wx.removeStorageSync(ADMIN_KEY); } catch (e) {}
}

function lastSession() {
  try { return wx.getStorageSync(LAST_KEY) || null; } catch (e) { return null; }
}
function setLastSession(v) {
  try { if (v) wx.setStorageSync(LAST_KEY, v); else wx.removeStorageSync(LAST_KEY); } catch (e) {}
}

function request(method, path, data) {
  return new Promise(function (resolve, reject) {
    var a = admin();
    var header = { 'Content-Type': 'application/json' };
    if (a) header['X-Admin-Token'] = a.token;
    wx.request({
      url: BASE + path,
      method: method,
      data: data || {},
      header: header,
      timeout: 10000,
      success: function (res) {
        var body = res.data || {};
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(body.data !== undefined ? body.data : body);
          return;
        }
        if ((res.statusCode === 401 || res.statusCode === 403) && a) {
          clearAdmin();
          wx.showToast({ title: '登录已失效，请重新登录', icon: 'none' });
          setTimeout(function () { wx.reLaunch({ url: '/pages/index/index' }); }, 900);
        }
        reject({ status: res.statusCode, error: body.error || ('HTTP ' + res.statusCode), data: body });
      },
      fail: function (err) {
        reject({ error: '网络错误，请检查网络或稍后重试', detail: err });
      }
    });
  });
}

/** 解析座位二维码：BEANDIY:STATION:<code> 或 URL 中的 ?code=，也接受纯编码。 */
function parseStationCode(result) {
  var s = String(result || '').trim();
  var m = s.match(/BEANDIY:STATION:([^\s&]+)/);
  if (m) return m[1];
  var u = s.match(/[?&]code=([^&]+)/);
  if (u) { try { return decodeURIComponent(u[1]); } catch (e) { return u[1]; } }
  return s;
}

function dur(ms) {
  var neg = ms < 0;
  var sec = Math.floor(Math.abs(ms) / 1000);
  var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), ss = sec % 60;
  function pad(x) { return x < 10 ? '0' + x : '' + x; }
  return (neg ? '超时 ' : '') + (h ? h + ':' + pad(m) : pad(m)) + ':' + pad(ss);
}

function fmtTime(iso) {
  if (!iso) return '—';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  function p(x) { return x < 10 ? '0' + x : '' + x; }
  return p(d.getHours()) + ':' + p(d.getMinutes());
}

module.exports = {
  BASE: BASE,
  admin: admin,
  setAdmin: setAdmin,
  clearAdmin: clearAdmin,
  lastSession: lastSession,
  setLastSession: setLastSession,
  parseStationCode: parseStationCode,
  dur: dur,
  fmtTime: fmtTime,

  // ---------- 顾客端 ----------
  publicStations: function () { return request('GET', '/public/stations'); },
  publicPatterns: function () { return request('GET', '/public/patterns'); },
  publicLayout: function () { return request('GET', '/public/layout'); },
  publicSessionBySeatId: function (seatId) {
    return request('GET', '/public/session?seatId=' + encodeURIComponent(seatId));
  },
  publicSession: function (code) {
    return request('GET', '/public/session?code=' + encodeURIComponent(code));
  },
  publicSessionById: function (id) {
    return request('GET', '/public/session?id=' + encodeURIComponent(id));
  },
  event: function (type, extra) {
    var body = { type: type };
    if (extra) {
      if (extra.stationId) body.stationId = extra.stationId;
      if (extra.patternId) body.patternId = extra.patternId;
    }
    return request('POST', '/public/events', body).catch(function () { return null; });
  },

  // ---------- 登录 ----------
  login: function (username, password) {
    return request('POST', '/admin/login', { username: username, password: password });
  },

  // ---------- 管理端：报表与订单 ----------
  report: function () { return request('GET', '/admin/report'); },
  orders: function () { return request('GET', '/admin/orders?limit=100'); },
  createOrder: function (body) { return request('POST', '/admin/orders', body); },
  checkoutOrder: function (id) { return request('POST', '/admin/orders/' + id + '/checkout', {}); },
  extendOrder: function (id, body) { return request('POST', '/admin/orders/' + id + '/extend', body); },

  // ---------- 管理端：座位 ----------
  adminStations: function () { return request('GET', '/admin/stations'); },
  saveStation: function (body) { return request('POST', '/admin/stations', body); },
  deleteStation: function (id) { return request('DELETE', '/admin/stations/' + id); },

  // ---------- 管理端：座位点位表（草稿 / 发布 / 历史版本） ----------
  adminLayouts: function () { return request('GET', '/admin/layouts'); },
  adminLayout: function (id) { return request('GET', '/admin/layouts/' + id); },
  currentLayout: function () { return request('GET', '/admin/layouts/current'); },
  createLayout: function (body) { return request('POST', '/admin/layouts', body); },
  saveLayout: function (id, body) { return request('PUT', '/admin/layouts/' + id, body); },
  deleteLayout: function (id) { return request('DELETE', '/admin/layouts/' + id); },
  publishLayout: function (id) {
    return request('POST', '/admin/layouts/' + id + '/publish', {});
  },
  importLayout: function (id) {
    return request('POST', '/admin/layouts/' + id + '/import', {});
  },
  layoutFromStations: function (body) {
    return request('POST', '/admin/layouts/from-stations', body || {});
  },

  // ---------- 管理端：图纸 ----------
  adminPatterns: function () { return request('GET', '/admin/patterns'); },
  savePattern: function (body) { return request('POST', '/admin/patterns', body); },
  deletePattern: function (id) { return request('DELETE', '/admin/patterns/' + id); },

  // ---------- 管理端：套餐与账号 ----------
  adminPackages: function () { return request('GET', '/admin/packages'); },
  savePackage: function (body) { return request('POST', '/admin/packages', body); },
  updatePackage: function (id, body) { return request('PUT', '/admin/packages/' + id, body); },
  deletePackage: function (id) { return request('DELETE', '/admin/packages/' + id); },
  adminUsers: function () { return request('GET', '/admin/users'); },
  createUser: function (body) { return request('POST', '/admin/users', body); },
  changePassword: function (id, password) {
    return request('PUT', '/admin/users/' + id + '/password', { password: password });
  },
  deleteUser: function (id) { return request('DELETE', '/admin/users/' + id); }
};
