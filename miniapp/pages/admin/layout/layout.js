// 管理员版：座位点位表编辑（横纵网格 → 点位种类 → 暂存草稿 / 发布 / 导入历史版本）
const api = require('../../../utils/api.js');

// 点位固定正方形，不随列数压缩；列数多时在带边框的座位表区域内左右拖动
const CELL_SIZE = 44;

Page({
  data: {
    list: [], hasPublished: false, currentName: '', currentVersion: 0,
    id: 0, name: '', cols: 8, rows: 6,
    gridRows: [], cellSize: CELL_SIZE, readOnly: false, dirty: false,
    selected: null, selX: 0, selY: 0, selType: 'empty', selName: '',
    loading: true, saving: false
  },

  _cells: {},

  onShow: function () {
    var a = api.admin();
    if (!a) { wx.reLaunch({ url: '/pages/index/index' }); return; }
    this.load();
  },
  onPullDownRefresh: function () {
    this.load().then(function () { wx.stopPullDownRefresh(); });
  },

  async load() {
    try {
      var res = await api.adminLayouts();
      var items = res.items || [];
      var cur = items.find(function (l) { return l.status === 'published'; });
      this.setData({
        list: items, hasPublished: !!res.hasPublished,
        currentName: cur ? cur.name : '', currentVersion: cur ? cur.version : 0
      });
      var drafts = items.filter(function (l) { return l.status === 'draft'; });
      if (!this.data.id && drafts.length) await this.loadDetail(drafts[0].id);
      else if (this.data.id && !this.data.dirty) {
        var found = items.find(function (l) { return String(l.id) === String(this.data.id); }, this);
        if (found) await this.loadDetail(this.data.id);
        else if (drafts.length) await this.loadDetail(drafts[0].id);
        else this.resetLocal();
      }
      this.setData({ loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.error || '加载失败', icon: 'none' });
    }
  },

  async loadDetail(id) {
    var d = await api.adminLayout(id);
    this._cells = {};
    (d.cells || []).forEach(function (c) {
      this._cells[c.x + ',' + c.y] = {
        x: c.x, y: c.y, type: c.type, name: c.name || '',
        status: c.status || 'idle', seatId: c.seatId || ''
      };
    }, this);
    this.setData({
      id: d.id, name: d.name || '', cols: d.cols || 8, rows: d.rows || 6,
      readOnly: d.status !== 'draft', dirty: false, selected: null
    });
    this.buildGrid();
  },

  resetLocal: function () {
    this._cells = {};
    this.setData({
      id: 0, name: '', cols: 8, rows: 6, readOnly: false,
      dirty: false, selected: null, selType: 'empty', selName: ''
    });
    this.buildGrid();
  },

  buildGrid: function () {
    var cols = this.data.cols, rows = this.data.rows;
    var gridRows = [];
    for (var y = 0; y < rows; y++) {
      var line = [];
      for (var x = 0; x < cols; x++) {
        var c = this._cells[x + ',' + y];
        var cls = 'blank', short = '';
        if (c && c.type === 'decor') cls = 'decor';
        else if (c && c.type === 'seat') {
          cls = c.status === 'in_use' ? 'used' : 'idle';
          short = (c.name || '').slice(0, 2);
        }
        line.push({ x: x, y: y, cls: cls, short: short });
      }
      gridRows.push({ no: ('0' + (y + 1)).slice(-2), cells: line });
    }
    this.setData({ gridRows: gridRows, cellSize: CELL_SIZE });
  },

  cellsPayload: function () {
    var out = [];
    var keys = Object.keys(this._cells);
    for (var i = 0; i < keys.length; i++) {
      var c = this._cells[keys[i]];
      var o = { x: c.x, y: c.y, type: c.type, name: c.name || '', status: 'idle' };
      if (c.seatId) o.seatId = c.seatId;
      out.push(o);
    }
    return out;
  },

  // ---------- 表单 ----------
  onField: function (e) {
    this.setData({ [e.currentTarget.dataset.key]: e.detail.value });
  },
  onCols: function (e) {
    this.setData({ cols: Math.max(1, Math.min(30, Number(e.detail.value) || 1)) });
  },
  onRows: function (e) {
    this.setData({ rows: Math.max(1, Math.min(30, Number(e.detail.value) || 1)) });
  },

  generate: function () {
    var cols = this.data.cols, rows = this.data.rows;
    var keys = Object.keys(this._cells);
    for (var i = 0; i < keys.length; i++) {
      var c = this._cells[keys[i]];
      if (c.x >= cols || c.y >= rows) delete this._cells[keys[i]];
    }
    this.setData({ dirty: true, selected: null });
    this.buildGrid();
    wx.showToast({ title: '已生成 ' + cols + '×' + rows, icon: 'none' });
  },

  // ---------- 点位编辑 ----------
  onCellTap: function (e) {
    var x = Number(e.currentTarget.dataset.x), y = Number(e.currentTarget.dataset.y);
    var c = this._cells[x + ',' + y] || { type: 'empty', name: '' };
    this.setData({
      selected: x + ',' + y, selX: x, selY: y,
      selType: c.type || 'empty', selName: c.name || ''
    });
  },
  chooseType: function (e) {
    this.setData({ selType: e.currentTarget.dataset.type });
  },
  onSelName: function (e) { this.setData({ selName: e.detail.value }); },
  cancelSel: function () { this.setData({ selected: null }); },

  applyCell: function () {
    var that = this;
    if (!this.data.selected) return;
    var x = this.data.selX, y = this.data.selY, type = this.data.selType;
    var name = (this.data.selName || '').trim();
    if (type === 'seat' && !name) {
      wx.showToast({ title: '请填写座位名称', icon: 'none' });
      return;
    }
    delete this._cells[x + ',' + y];
    if (type !== 'empty') {
      this._cells[x + ',' + y] = {
        x: x, y: y, type: type,
        name: type === 'seat' ? name : '', status: 'idle'
      };
    }
    this.setData({ dirty: true, selected: null }, function () { that.buildGrid(); });
  },

  // ---------- 草稿 / 发布 / 历史 ----------
  async save() {
    var name = (this.data.name || '').trim();
    if (!name) { wx.showToast({ title: '请填写座位表名称', icon: 'none' }); return false; }
    if (this.data.readOnly) {
      wx.showToast({ title: '已发布版本只读，请先导入', icon: 'none' });
      return false;
    }
    var body = { name: name, cols: this.data.cols, rows: this.data.rows, cells: this.cellsPayload() };
    this.setData({ saving: true });
    try {
      if (this.data.id) await api.saveLayout(this.data.id, body);
      else {
        var d = await api.createLayout(body);
        this.setData({ id: d.id });
      }
      this.setData({ dirty: false });
      return true;
    } finally { this.setData({ saving: false }); }
  },

  async saveTap() {
    var that = this;
    try {
      if (await this.save()) {
        wx.showToast({ title: '草稿已暂存' });
        that.load();
      }
    } catch (e) { wx.showToast({ title: e.error || '暂存失败', icon: 'none' }); }
  },

  async publish(id) {
    var that = this;
    var target = id || this.data.id;
    if (!id) {
      if (this.data.readOnly) {
        wx.showToast({ title: '当前版本已发布，请先导入', icon: 'none' });
        return;
      }
      if (!await this.save()) return;
      target = this.data.id;
    } else {
      await this.loadDetail(target);
      target = this.data.id;
    }
    if (!target) return;
    var ok = await new Promise(function (resolve) {
      wx.showModal({
        title: '发布座位表',
        content: '发布后顾客端首页立即显示新版座位图，并重新生成全部座位 ID（同名台位沿用原二维码）。有进行中订单时不能发布。',
        success: function (r) { resolve(!!r.confirm); },
        fail: function () { resolve(false); }
      });
    });
    if (!ok) return;
    try {
      await api.publishLayout(target);
      wx.showToast({ title: '已发布' });
      this.setData({ dirty: false });
      await that.loadDetail(target);
      await that.load();
    } catch (e) {
      wx.showToast({ title: e.error || '发布失败', icon: 'none' });
    }
  },

  publishTap: function () { this.publish(0); },
  publishItem: function (e) { this.publish(Number(e.currentTarget.dataset.id)); },

  async importItem(e) {
    var that = this;
    var id = Number(e.currentTarget.dataset.id);
    if (!id) {
      wx.showToast({ title: '请先选择座位表', icon: 'none' });
      return;
    }
    try {
      var d = await api.importLayout(id);
      that.setData({ dirty: false });
      await that.loadDetail(d.id);
      await that.load();
      wx.showToast({ title: '已导入为新草稿' });
    } catch (err) { wx.showToast({ title: err.error || '导入失败', icon: 'none' }); }
  },

  importCurrent: function () {
    if (!this.data.id) {
      wx.showToast({ title: '请先暂存或选择座位表', icon: 'none' });
      return;
    }
    this.importItem({ currentTarget: { dataset: { id: this.data.id } } });
  },

  editItem: function (e) {
    var that = this;
    var id = Number(e.currentTarget.dataset.id);
    this.setData({ dirty: false });
    this.loadDetail(id).then(function () { that.load(); })
      .catch(function (err) { wx.showToast({ title: err.error || '读取失败', icon: 'none' }); });
  },

  async deleteItem(e) {
    var that = this;
    var id = Number(e.currentTarget.dataset.id);
    var ok = await new Promise(function (resolve) {
      wx.showModal({
        title: '删除草稿', content: '已发布与历史版本不会被删除。',
        success: function (r) { resolve(!!r.confirm); },
        fail: function () { resolve(false); }
      });
    });
    if (!ok) return;
    try {
      await api.deleteLayout(id);
      if (String(this.data.id) === String(id)) this.resetLocal();
      await that.load();
      wx.showToast({ title: '已删除' });
    } catch (err) { wx.showToast({ title: err.error || '删除失败', icon: 'none' }); }
  },

  async fromStations() {
    var that = this;
    try {
      var d = await api.layoutFromStations({
        name: '现有座位整理稿', cols: this.data.cols, rows: this.data.rows
      });
      that.setData({ dirty: false });
      await that.loadDetail(d.id);
      await that.load();
      wx.showToast({ title: '已按现有台位生成草稿' });
    } catch (e) { wx.showToast({ title: e.error || '生成失败', icon: 'none' }); }
  },

  newDraft: function () { this.resetLocal(); },
  deleteCurrent: function (e) {
    if (!this.data.id) {
      wx.showToast({ title: '没有可删除的草稿', icon: 'none' });
      return;
    }
    this.deleteItem({ currentTarget: { dataset: { id: this.data.id } } });
  },

  go: function (e) { wx.reLaunch({ url: e.currentTarget.dataset.url }); }
});
