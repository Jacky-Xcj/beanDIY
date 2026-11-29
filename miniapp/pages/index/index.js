// 顾客版首页：店铺介绍 + 扫码入口 → 座位数量（带颜色文字说明）→ 影院式座位点位图 → 座位详情
const api = require('../../utils/api.js');

// 点位固定为正方形，宽度不随列数压缩；列数多时在带边框的座位表区域内左右拖动查看
const CELL_SIZE = 44;

Page({
  data: {
    stations: [], displayStations: [], idleCount: 0, busyCount: 0,
    loading: true, showAll: false,
    lastCard: null, remainingText: '', lastOvertime: false,
    layoutPublished: false, layoutName: '', layoutVersion: 0,
    gridRows: [], cellSize: 40, gridCols: 0,
    mapIdle: 0, mapBusy: 0, mapTotal: 0
  },

  _timer: null,
  _lastMs: 0,
  _lastAt: 0,

  onShow: function () {
    this.load();
    api.event('open');
  },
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
      if (!that.data.lastCard) return;
      var ms = that._lastMs - (Date.now() - that._lastAt);
      that.setData({ remainingText: api.dur(ms), lastOvertime: ms <= 0 });
    }, 1000);
  },

  async load() {
    await Promise.all([this.loadStations(), this.loadLayout()]);
    await this.loadLastCard();
  },

  async loadStations() {
    try {
      var list = await api.publicStations();
      var stations = (list || []).map(function (s) {
        var busy = s.status === 'in_use';
        var rem = s.remainingMs || 0;
        return {
          id: s.id, name: s.name, code: s.code, status: s.status,
          idle: !busy,
          tag: busy ? (s.overtime ? '已超时' : '使用中') : '空闲',
          tagClass: busy ? (s.overtime ? 'over' : 'busy') : 'idle',
          cardClass: busy ? (s.overtime ? 'over' : 'busy') : '',
          remainingText: busy ? api.dur(rem) : '',
          customer: (s.session && s.session.nickname) || ''
        };
      });
      var idle = stations.filter(function (s) { return s.idle; });
      this.setData({
        stations: stations, idleCount: idle.length, busyCount: stations.length - idle.length,
        displayStations: this.data.showAll ? stations : idle, loading: false
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  /** 当前发布版座位表：按横纵点位渲染；未发布时只显示提示，不生成演示网格。 */
  async loadLayout() {
    try {
      var d = await api.publicLayout();
      if (!d || !d.published || !d.layout) {
        this.setData({
          layoutPublished: false, layoutName: '', layoutVersion: 0,
          gridRows: [], gridCols: 0, mapIdle: 0, mapBusy: 0, mapTotal: 0
        });
        return;
      }
      var L = d.layout;
      var cols = L.cols || 0, rows = L.rows || 0;
      var map = {};
      (L.cells || []).forEach(function (c) { map[c.x + ',' + c.y] = c; });
      var gridRows = [], idle = 0, busy = 0;
      for (var y = 0; y < rows; y++) {
        var line = [];
        for (var x = 0; x < cols; x++) {
          var c = map[x + ',' + y];
          var cls = 'blank', name = '', seatId = '', stationId = 0, used = false;
          if (c && c.type === 'decor') cls = 'decor';
          else if (c && c.type === 'seat') {
            used = c.status === 'in_use';
            cls = used ? 'used' : 'idle';
            name = c.name || '';
            seatId = c.seatId || '';
            stationId = c.stationId || 0;
            if (used) busy++; else idle++;
          }
          line.push({
            x: x, y: y, cls: cls, short: name.slice(0, 2), name: name,
            seatId: seatId, stationId: stationId, used: used
          });
        }
        gridRows.push({ no: ('0' + (y + 1)).slice(-2), cells: line });
      }
      this.setData({
        layoutPublished: true,
        layoutName: L.name || '店铺座位表',
        layoutVersion: L.version || 0,
        gridRows: gridRows, gridCols: cols, cellSize: CELL_SIZE,
        mapIdle: idle, mapBusy: busy, mapTotal: idle + busy
      });
    } catch (e) {
      this.setData({ layoutPublished: false, gridRows: [] });
    }
  },

  /** 本机最近扫码过的座位：首页持续显示套餐剩余时长提示。 */
  async loadLastCard() {
    var last = api.lastSession();
    if (!last || !last.code) { this.setData({ lastCard: null }); return; }
    try {
      var d = await api.publicSession(last.code);
      if (!d || !d.available || !d.session) {
        api.setLastSession(null);
        this.setData({ lastCard: null });
        this.stopTimer();
        return;
      }
      this._lastMs = d.remainingMs || 0;
      this._lastAt = Date.now();
      var pkg = d.package || {};
      this.setData({
        lastCard: {
          code: last.code,
          stationName: d.station.name,
          packageName: pkg.name || (d.order && d.order.packageName) || '当前套餐',
          plannedMinutes: (d.session.planned_minutes || 0),
          startTime: api.fmtTime(d.session.start_time)
        },
        remainingText: api.dur(this._lastMs),
        lastOvertime: this._lastMs <= 0
      });
      this.startTimer();
    } catch (e) {
      // 网络异常时保留上一次的卡片，不打扰顾客
    }
  },

  refreshMap: function () {
    this.loadLayout();
    wx.showToast({ title: '座位图已刷新', icon: 'none' });
  },

  toggleAll: function () {
    var showAll = !this.data.showAll;
    this.setData({
      showAll: showAll,
      displayStations: showAll ? this.data.stations
        : this.data.stations.filter(function (s) { return s.idle; })
    });
  },

  onScan: function () {
    var that = this;
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode'],
      success: function (res) {
        var code = api.parseStationCode(res.result);
        var id = that.stationIdOf(code);
        api.event('scan', { stationId: id });
        wx.navigateTo({ url: '/pages/session/session?code=' + encodeURIComponent(code) });
      },
      fail: function () {
        wx.showToast({ title: '已取消扫码', icon: 'none' });
      }
    });
  },

  /** 点击座位点位：空闲给开单提示；使用中按 seatId 跳到剩余时长页。 */
  onCellTap: function (e) {
    var ds = e.currentTarget.dataset;
    if (ds.cls === 'decor' || ds.cls === 'blank') return;
    if (!ds.used) {
      wx.showModal({
        title: '座位空闲',
        content: '绿色点位表示该座位当前空闲，请让店员在管理端选择套餐后为您开单。',
        showCancel: false
      });
      return;
    }
    if (ds.stationId) {
      api.event('view_station', { stationId: Number(ds.stationId) });
      wx.navigateTo({ url: '/pages/session/session?id=' + ds.stationId });
    }
  },

  stationIdOf: function (code) {
    var hit = this.data.stations.find(function (s) { return s.code === code; });
    return hit ? hit.id : 0;
  },

  onStationTap: function (e) {
    var id = e.currentTarget.dataset.id;
    var code = e.currentTarget.dataset.code;
    var s = this.data.stations.find(function (x) { return x.id === id; });
    if (!s) return;
    if (s.idle) {
      wx.showModal({
        title: '座位空闲',
        content: '该座位当前空闲，请让店员在管理端选择套餐后为您开单。',
        showCancel: false
      });
      return;
    }
    wx.navigateTo({ url: '/pages/session/session?code=' + encodeURIComponent(code) });
  },

  goLast: function () {
    if (!this.data.lastCard) return;
    wx.navigateTo({ url: '/pages/session/session?code=' + encodeURIComponent(this.data.lastCard.code) });
  },

  go: function (e) {
    wx.reLaunch({ url: e.currentTarget.dataset.url });
  }
});
