// 小程序数据访问层契约测试（Node 直接跑，无需微信开发者工具）
//   node tests/api-contract.cjs
//
// 校验：所有请求都指向 just-study.cn 的 /api/beandiy/**、
// 方法签名与返回结构与三个页面保持一致、错误对象带 error 字段。

const assert = require('node:assert/strict');
const path = require('node:path');

const API_BASE = 'https://just-study.cn/api/beandiy';
const STATIC_BASE = 'https://just-study.cn/beandiy/admin';
let calls = [];
let responder = () => ({ statusCode: 200, data: {} });

global.getApp = () => ({ globalData: { apiBase: API_BASE, staticBase: STATIC_BASE } });
global.wx = {
  request(opt) {
    calls.push(opt);
    const res = responder(opt);
    if (res.networkError) {
      opt.fail && opt.fail({ errMsg: 'request:fail' });
    } else {
      opt.success && opt.success({ statusCode: res.statusCode, data: res.data });
    }
  }
};

const api = require(path.join(__dirname, '..', 'miniapp', 'utils', 'api.js'));

function respond(fn) { responder = fn; }
function lastCall() { return calls[calls.length - 1]; }

(async () => {
  let passed = 0;
  const check = (name, fn) => { fn(); passed++; console.log('  ✓ ' + name); };

  respond((opt) => ({ statusCode: 200, data: { data: [{ id: 1, name: 'A1', code: 'C1', status: 'idle' }], writable: true, mode: 'server' } }));
  const stations = await api.getStations();
  check('getStations 返回台位数组', () => assert.equal(stations.stations.length, 1));
  check('getStations 走 GET /stations', () => assert.equal(lastCall().url, API_BASE + '/stations'));

  respond((opt) => ({ statusCode: 200, data: { station: { id: 1 }, session: null } }));
  await api.getStationByCode('BEANDIY-STATION-01');
  check('getStationByCode 正确编码 code', () =>
    assert.equal(lastCall().url, API_BASE + '/station?code=BEANDIY-STATION-01'));

  await api.getStation(7);
  check('getStation 按 id 查询', () => assert.equal(lastCall().url, API_BASE + '/station?id=7'));

  respond((opt) => ({ statusCode: 200, data: { session: { id: 3, status: 'active' } } }));
  const checkedIn = await api.checkIn({ stationId: 1, nickname: '小明', avatar: null, plannedMinutes: 60 });
  check('checkIn 走 POST /checkin', () => {
    assert.equal(lastCall().method, 'POST');
    assert.equal(lastCall().url, API_BASE + '/checkin');
  });
  check('checkIn 透传业务参数', () => {
    assert.equal(lastCall().data.stationId, 1);
    assert.equal(lastCall().data.plannedMinutes, 60);
    assert.equal(lastCall().data.nickname, '小明');
  });
  check('checkIn 返回 session', () => assert.equal(checkedIn.session.id, 3));

  await api.checkOut(3);
  check('checkOut 提交 sessionId', () => {
    assert.equal(lastCall().url, API_BASE + '/checkout');
    assert.equal(lastCall().data.sessionId, 3);
  });

  respond((opt) => ({ statusCode: 200, data: { sessions: [{ id: 3, remaining_ms: 1000 }] } }));
  const active = await api.getActiveSessions();
  check('getActiveSessions 返回服务端计时的会话', () =>
    assert.equal(active.sessions[0].remaining_ms, 1000));

  respond((opt) => ({ statusCode: 200, data: { data: { default_minutes: 60, reminder_minutes: 0 } } }));
  const settings = await api.getSettings();
  check('getSettings 返回 settings 对象', () => assert.equal(settings.settings.default_minutes, 60));

  respond(() => ({ statusCode: 500, data: {} }));
  const degraded = await api.getSettings();
  check('getSettings 后端异常不阻断登记', () => assert.deepEqual(degraded.settings, {}));

  respond(() => ({ statusCode: 409, data: { error: '该台位正在使用中' } }));
  let err = null;
  try { await api.checkIn({ stationId: 1, plannedMinutes: 60 }); } catch (e) { err = e; }
  check('业务错误对象带 error 字段（页面用 e.error）', () =>
    assert.equal(err && err.error, '该台位正在使用中'));

  respond(() => ({ networkError: true }));
  err = null;
  try { await api.getStations(); } catch (e) { err = e; }
  check('网络失败给出可展示的错误文案', () =>
    assert.match(err && err.error, /网络错误/));

  check('cdnBase 指向同域静态资源', () => assert.equal(api.cdnBase(), STATIC_BASE));
  check('computeTimer 仍可本地计算', () => {
    const t = api.computeTimer({
      start_time: new Date(Date.now() - 60000).toISOString(),
      planned_minutes: 60,
      end_time: null
    });
    assert.ok(t.remainingMs > 0 && t.remainingMs <= 3600000);
  });
  check('encodeJson 保留 4 空格 + 结尾换行', () =>
    assert.equal(api.encodeJson({ a: 1 }), '{\n    "a": 1\n}\n'));

  // 全链路域名校验：绝不能再出现 GitHub / PAT
  const fs = require('node:fs');
  const source = fs.readFileSync(path.join(__dirname, '..', 'miniapp', 'utils', 'api.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'miniapp', 'app.js'), 'utf8');
  check('api.js 不含 GitHub / PAT / base64 依赖', () => {
    assert.ok(!/api\.github\.com|github_pat_|TextEncoder|encoding\.js/.test(source));
  });
  check('app.js 不含任何令牌', () => {
    assert.ok(!/github_pat_|githubToken/.test(appJs));
  });

  console.log('\n通过 ' + passed + ' 项断言');
})().catch((e) => { console.error('FAIL:', e); process.exit(1); });
