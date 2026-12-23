'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, 'apps-script', 'Code.gs'), 'utf8');
const TOKEN = 'fixture-secret';
const UID = index => `U${index.toString(16).padStart(32, '0')}`;
const SELF = UID(1);
const HEADERS = {
  員工名單: ['員工ID', '姓名', '路線ID', '驗證識別碼雜湊', '狀態'],
  LINE綁定: ['LINE使用者ID', '員工ID', '綁定時間', '狀態'],
  旅遊路線: ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期'],
  每日行程: ['行程ID', '路線ID', '日期', '開始時間', '活動名稱', '集合地點', '公開狀態', '備註'],
  集合提醒: ['提醒ID', '路線ID', '集合日期', '集合時間', '集合地點', '提前分鐘', '發送狀態', '公告ID']
};
const employee = (id = '0001', route = 'R01-AC', name = '測試甲', status = '啟用') =>
  [id, name, route, 'HASH_MUST_STAY_PRIVATE', status];
const binding = (line = SELF, id = '0001', status = '已核准') =>
  [line, id, 'ORIGINAL_TIMESTAMP', status];
const reminder = (overrides = {}) => Object.assign(
  ['MEETING-1', 'R01-AC', '2026-11-04', '10:00', '大廳', '10', '待發送', ''], overrides);
const event = (id, route, date, time, title, status = '公開', place = '集合處', note = '') =>
  [id, route, date, time, title, place, status, note];

function harness(options = {}) {
  const state = {
    now: options.now === undefined ? Date.parse('2026-11-04T09:50:00+08:00') : options.now,
    held: false, openCalls: 0, reads: 0, writes: 0, releases: 0, uuid: 0,
    flushes: 0, propertyWrites: 0, events: [],
    tables: {
      員工名單: [options.employeeHeaders || HEADERS.員工名單, ...(options.employees || [employee()])],
      LINE綁定: [HEADERS.LINE綁定, ...(options.bindings || [binding()])],
      旅遊路線: [HEADERS.旅遊路線, ['R01-AC', '模擬甲線', '', '', ''], ['R02', '模擬乙線', '', '', '']],
      每日行程: [HEADERS.每日行程, ...(options.events || [])],
      集合提醒: [HEADERS.集合提醒, ...(options.reminders || [reminder()])]
    },
    properties: { API_SECRET: TOKEN, UNRELATED_SETTING: 'keep', ...(options.properties || {}) }
  };
  state.tables = structuredClone(state.tables);
  const originalTables = structuredClone(state.tables);
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }
  const assertLock = () => assert.equal(state.held, true, 'reminder property/write operation must hold lock');
  const properties = {
    getProperty(key) { return state.properties[key] ?? null; },
    getProperties() { assertLock(); return { ...state.properties }; },
    setProperties(updates, deleteOthers) {
      assertLock();
      assert.equal(deleteOthers, false);
      if (options.propertyThrows) throw new Error('private property failure');
      for (const [key, value] of Object.entries(updates)) {
        assert.ok(key.startsWith('TRIP_REMINDER_V1_'));
        assert.ok(Buffer.byteLength(value, 'utf8') <= 8000, 'bounded per-property byte size');
        state.properties[key] = value;
        state.propertyWrites++;
      }
    },
    deleteProperty(key) { assertLock(); assert.ok(key.startsWith('TRIP_REMINDER_V1_')); delete state.properties[key]; }
  };
  const ss = {
    getSheetByName(name) {
      state.events.push(`sheet:${name}`);
      if (options.missingSheet === name || !state.tables[name]) return null;
      return {
        getLastRow() { return state.tables[name].length; },
        getDataRange() {
          return { getValues() { return state.tables[name].map(row => [...row]); },
            getFormulas() { return state.tables[name].map(row => row.map(() => '')); }, getDisplayValues() {
            state.reads++;
            state.events.push(`read:${name}:${state.held}`);
            return state.tables[name].map(row => row.map(value =>
              Object.prototype.toString.call(value) === '[object Date]' ? '11/5' : value == null ? '' : String(value)));
          } };
        },
        appendRow(row) {
          assertLock();
          if (options.writeThrows) throw new Error('private write failure');
          state.tables[name].push([...row]); state.writes++;
        },
        getRange(row, column, height = 1, width = 1) {
          return { setValues(values) {
            assertLock(); assert.equal(values.length, height);
            if (options.writeThrows) throw new Error('private write failure');
            values.forEach((cells, i) => {
              assert.equal(cells.length, width);
              while (state.tables[name].length < row + i) state.tables[name].push([]);
              cells.forEach((v, j) => { state.tables[name][row - 1 + i][column - 1 + j] = v; });
            }); state.writes++;
          }, setValue(value) {
            assertLock();
            if (options.writeThrows) throw new Error('private write failure');
            state.tables[name][row - 1][column - 1] = value; state.writes++;
          } };
        }
      };
    }
  };
  const context = {
    Date: Clock,
    PropertiesService: { getScriptProperties() { return properties; } },
    SpreadsheetApp: {
      openById() { state.openCalls++; return ss; },
      flush() { assertLock(); state.flushes++; if (options.flushThrows) throw new Error('private flush failure'); }
    },
    LockService: { getScriptLock() { return {
      tryLock(ms) { assert.equal(ms, 4000); if (options.lockBusy || state.held) return false; state.held = true; return true; },
      releaseLock() { assertLock(); state.held = false; state.releases++; }
    }; } },
    Utilities: {
      formatDate(value, zone, pattern) {
        assert.equal(zone, 'Asia/Taipei'); assert.equal(pattern, 'yyyy-MM-dd');
        const parts = new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(value);
        const part = type => parts.find(p => p.type === type).value;
        return `${part('year')}-${part('month')}-${part('day')}`;
      },
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest(algorithm, text) { return Array.from(crypto.createHash(algorithm).update(text, 'utf8').digest()); },
      getUuid() { state.uuid++; return `00000000-0000-4000-8000-${state.uuid.toString(16).padStart(12, '0')}`; },
      newBlob(text) { return { getBytes() { return Array.from(Buffer.from(text, 'utf8')); } }; }
    },
    ContentService: {
      MimeType: { JSON: 'json' }, createTextOutput(text) { return {
        setMimeType(type) { assert.equal(type, 'json'); return this; }, getContent() { return text; }
      }; }
    },
    console: { log() { throw new Error('must not log fixtures'); }, error() { throw new Error('must not log fixtures'); } }
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'Code.gs' });
  function request(action, fields = {}) {
    const base = ['trip', 'lookup', 'bind'].includes(action) ? { lineUserId: SELF } : {};
    const body = { token: TOKEN, action, ...base, ...fields };
    return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  }
  function ack(batch, fields = {}) {
    return request('ackReminder', { reminderId: batch.reminderId, batchId: batch.batchId, retryKey: batch.retryKey, ...fields });
  }
  return { state, options, originalTables, request, ack, context };
}

function assertNoPersonalData(result) {
  const text = JSON.stringify(result);
  for (const value of [TOKEN, 'HASH_MUST_STAY_PRIVATE', 'ORIGINAL_TIMESTAMP']) assert.ok(!text.includes(value));
  assert.equal(Object.hasOwn(result, 'employee'), false);
}
function assertReleased(h) { assert.equal(h.state.held, false); }
function claimed(h) {
  const result = h.request('claimReminders');
  assert.deepEqual({ success: result.success, status: result.status }, { success: true, status: 'ok' });
  assertReleased(h);
  return result.batches;
}

test('static GET health has deployment build and reads no data', () => {
  const h = harness();
  const result = JSON.parse(h.context.doGet().getContent());
  assert.deepEqual(result, { success: true, status: 'ok', service: 'employee-trip', build: 'fusen-seat-20261222', railFormat: 'car-seat-v1', syncImport: 'itinerary-reminders-v1', familyRelations: 'one-shot-v1' });
  assert.equal(h.state.openCalls, 0);
  assert.equal(h.state.reads, 0);
});

test('unassigned legacy Fusen participant gets only the pending notice for route topics', () => {
  const h = harness({ employees: [employee('0001', 'R01')] });
  const itinerary = h.request('trip');
  assert.equal(itinerary.routeAssignmentPending, true);
  assert.equal(itinerary.reply, '福森號梯次尚未設定，請聯絡旅遊承辦人。');
  assert.equal(Object.hasOwn(itinerary, 'imageUrl'), false);
  h.state.tables.旅遊攻略 = [['路線ID', '標題', '內容或連結', '公開狀態'], ['R01', '過時行程', 'https://example.com/old', '公開']];
  for (const topic of ['桌次', '旅遊攻略']) {
    const result = h.request('portal', { lineUserId: SELF, topic });
    assert.match(result.reply, /福森號梯次尚未設定/);
    assert.equal(JSON.stringify(result).includes('https://example.com/old'), false);
  }
});

test('each assigned Fusen combination sees only its route image, table and guide', () => {
  for (const combo of ['AC', 'BD']) {
    const routeId = 'R01-' + combo;
    const h = harness({ employees: [employee('0001', routeId)] });
    h.state.tables.旅遊路線 = [HEADERS.旅遊路線.concat(['行程圖片網址', '桌次圖片網址']),
      ...['AC', 'BD'].map(value => ['R01-' + value, '福森號 ' + value, '', '', '',
        'https://example.com/' + value + '.png', 'https://example.com/table-' + value + '.png'])];
    h.state.tables.旅遊攻略 = [['路線ID', '標題', '內容或連結', '公開狀態'],
      ...['AC', 'BD'].map(value => ['R01-' + value, value + '攻略', 'https://example.com/' + value, '公開'])];
    assert.equal(h.request('trip').imageUrl, 'https://example.com/' + combo + '.png');
    assert.equal(h.request('portal', { lineUserId: SELF, topic: '桌次' }).imageUrl, 'https://example.com/table-' + combo + '.png');
    const guide = h.request('portal', { lineUserId: SELF, topic: '旅遊攻略' });
    assert.ok(guide.reply.includes(combo + '攻略'));
    for (const other of ['AC', 'BD'].filter(value => value !== combo)) assert.ok(!guide.reply.includes(other + '攻略'));
  }
});

test('mixed unassigned Fusen and R02 returns the R02 image plus a Fusen pending notice', () => {
  const h = harness({ employees: [employee('0001', 'R01,R02')] });
  h.state.tables.旅遊路線 = [HEADERS.旅遊路線.concat(['行程圖片網址']), ['R02', '模擬乙線', '', '', '', 'https://example.com/r02.png']];
  const result = h.request('trip');
  assert.equal(result.routeAssignmentPending, true);
  assert.match(result.pendingRouteReply, /福森號梯次尚未設定/);
  assert.deepEqual(result.imageUrls, ['https://example.com/r02.png']);
});

test('Fusen-wide reminder includes all combinations while subgroup reminder stays scoped', () => {
  const ids = ['R01', 'R01-AC', 'R01-BD', 'R02'];
  for (const scope of ['R01', 'R01-BD']) {
    const h = harness({ employees: ids.map((route, index) => employee(String(index + 1), route)),
      bindings: ids.map((route, index) => binding(UID(index + 1), String(index + 1))),
      reminders: [reminder({ 1: scope })] });
    h.state.tables.旅遊路線 = [HEADERS.旅遊路線, ...ids.map(route => [route, route, '', '', ''])];
    const [batch] = claimed(h);
    assert.deepEqual(batch.to, scope === 'R01' ? [1, 2, 3].map(UID) : [UID(3)]);
  }
});

test('unsupported Fusen combinations are rejected by lookups and absent from reminder routing', () => {
  for (const route of ['R01-AD', 'R01-BC', 'R01-AC,R01-BD']) {
    const h = harness({ employees: [employee('0001', route)] });
    assert.equal(h.request('lookup').status, 'bind_rejected');
    assert.equal(h.request('trip').status, 'bind_rejected');
    assert.deepEqual(claimed(h), []);
  }
  const h = harness();
  h.state.tables.旅遊路線.push(['R01-AD', '舊草稿', '', '', ''], ['R01-BC', '舊草稿', '', '', '']);
  const result = h.request('adminReminders', { operation: 'list' });
  assert.ok(result.routes.every(route => !['R01-AD', 'R01-BC'].includes(route.id)));
});

const ADMIN_SUBMISSION = '11111111-2222-4333-8444-555555555555';
function adminCreate(h, fields = {}) {
  return h.request('adminReminders', { operation: 'create', submissionId: ADMIN_SUBMISSION,
    routeIds: ['R01-AC'], date: '2026-11-04', time: '10:30', placeName: '集合大廳', mapUrl: 'https://share.google/test', ...fields });
}
function adminItem(h) { return h.request('adminReminders', { operation: 'list' }).reminders[0]; }

test('admin API still requires the private backend secret', () => {
  const h = harness({ reminders: [] });
  const r = h.request('adminReminders', { operation: 'list', token: 'wrong' });
  assert.equal(r.status, 'unauthorized'); assert.equal(h.state.openCalls, 0);
});

test('admin creates both routes atomically with ISO dates and a fixed ten-minute lead', () => {
  const h = harness({ reminders: [] });
  const r = adminCreate(h, { routeIds: ['R01-AC', 'R02'] });
  assert.equal(r.status, 'ok'); assert.equal(r.saved.length, 2); assert.equal(h.state.writes, 1);
  for (const row of h.state.tables.集合提醒.slice(1)) {
    assert.equal(row[2], '2026-11-04'); assert.equal(row[3], '10:30'); assert.equal(row[4], '集合大廳\nhttps://share.google/test');
    assert.equal(row[5], '10'); assert.equal(row[6], '待發送');
  }
  for (const name of ['員工名單', 'LINE綁定', '每日行程']) assert.deepEqual(h.state.tables[name], h.originalTables[name]);
  assertReleased(h);
});

test('retrying the same admin submission never creates another notification', () => {
  const h = harness({ reminders: [] }); adminCreate(h); const writes = h.state.writes;
  h.state.now = Date.parse('2026-11-04T10:25:00+08:00');
  assert.equal(adminCreate(h).status, 'ok'); assert.equal(h.state.writes, writes); assert.equal(h.state.tables.集合提醒.length, 2);
  assert.equal(adminCreate(h, { placeName: '不同地點' }).status, 'conflict');
});

test('a second submission at the same route and time is rejected before writing', () => {
  const h = harness({ reminders: [] }); adminCreate(h);
  assert.equal(adminCreate(h, { submissionId: '22222222-2222-4333-8444-555555555555' }).status, 'duplicate');
  assert.equal(h.state.tables.集合提醒.length, 2);
});

test('admin snapshot contains route counts but no employee identifiers or secrets', () => {
  const h = harness({ reminders: [reminder({ 3: '10:30' })] }); const r = h.request('adminReminders', { operation: 'list' });
  assert.equal(r.status, 'ok'); assert.equal(r.timezone, 'Asia/Taipei'); assert.equal(r.routes[0].recipientCount, 1);
  assert.equal(r.reminders[0].canEdit, true); assertNoPersonalData(r);
  assert.ok(!JSON.stringify(r).includes(SELF)); assert.ok(!JSON.stringify(r).includes('測試甲'));
});

test('admin update rejects stale revisions and leaves the newer data intact', () => {
  const h = harness({ reminders: [reminder({ 3: '10:30' })] }); const item = adminItem(h);
  h.state.tables.集合提醒[1][4] = '其他管理員的新地點';
  assert.equal(h.request('adminReminders', { operation: 'cancel', id: item.id, rowNumber: item.rowNumber, version: item.version }).status, 'conflict');
  assert.equal(h.state.writes, 0); assert.equal(h.state.tables.集合提醒[1][4], '其他管理員的新地點');
});

test('admin cancellation prevents future reminder claims', () => {
  const h = harness({ reminders: [reminder({ 3: '10:30' })] }); const item = adminItem(h);
  assert.equal(h.request('adminReminders', { operation: 'cancel', id: item.id, rowNumber: item.rowNumber, version: item.version }).status, 'ok');
  h.state.now = Date.parse('2026-11-04T10:20:00+08:00'); assert.deepEqual(claimed(h), []);
});

test('admin cannot edit or cancel a reminder already in its send window', () => {
  const h = harness(); const item = adminItem(h); assert.equal(item.canCancel, false);
  assert.equal(h.request('adminReminders', { operation: 'cancel', id: item.id, rowNumber: item.rowNumber, version: item.version }).status, 'locked');
  assert.equal(h.state.writes, 0);
});

test('admin can update legacy blank IDs without overwriting extra columns', () => {
  const row = reminder({ 0: '', 3: '10:30', 6: '' }); row.push('保留額外欄位');
  const h = harness({ reminders: [row] }); const item = adminItem(h);
  const r = h.request('adminReminders', { operation: 'update', id: '', rowNumber: item.rowNumber, version: item.version,
    routeIds: ['R02'], date: '2026-11-04', time: '11:00', placeName: '新地點', mapUrl: '' });
  assert.equal(r.status, 'ok'); assert.match(h.state.tables.集合提醒[1][0], /^ADMIN-/);
  assert.equal(h.state.tables.集合提醒[1][1], 'R02'); assert.equal(h.state.tables.集合提醒[1][8], '保留額外欄位');
});

test('admin blocks past, too-soon, unknown-route and unsafe-place submissions', () => {
  for (const [fields, status] of [[{time:'10:00'}, 'too_soon'], [{date:'2026-02-30'}, 'invalid_time'],
    [{routeIds:['UNKNOWN']}, 'invalid_route'], [{placeName:'=IMPORTXML("url")'}, 'invalid_place'],
    [{mapUrl:'http://example.com'}, 'invalid_place'], [{mapUrl:'https://name:password@example.com/a'}, 'invalid_place'],
    [{placeName:'',mapUrl:''}, 'invalid_place'], [{placeName:'a'.repeat(201)}, 'invalid_place']]) {
    const h = harness({ reminders: [] }); assert.equal(adminCreate(h, fields).status, status); assert.equal(h.state.writes, 0);
  }
});

test('trip name enrolls and immediately returns only own published route itinerary', () => {
  const h = harness({ bindings: [], events: [
    event('E1', 'R01-AC', '2026-11-04', '11:00', '參觀', '公開', '入口', '攜帶雨具'),
    event('E2', 'R02', '2026-11-04', '12:00', '另一團私人行程'),
    event('E3', 'R01-AC', '2026-11-04', '09:00', '草稿內容', '草稿'),
    event('E4', 'R01-AC', '2026-11-04', '10:30', '早場')
  ] });
  const result = h.request('trip', { name: ' 測試甲 ' });
  assert.equal(result.status, 'approved');
  assert.match(result.reply, /模擬甲線/);
  assert.match(result.reply, /入口/);
  assert.match(result.reply, /攜帶雨具/);
  assert.ok(result.reply.indexOf('早場') < result.reply.indexOf('參觀'));
  assert.ok(!result.reply.includes('另一團'));
  assert.ok(!result.reply.includes('草稿內容'));
  assert.ok(!result.reply.includes('0001'));
  assertNoPersonalData(result);
  assert.equal(h.state.tables.LINE綁定.length, 2);
  assert.equal(h.state.tables.LINE綁定[1][3], '已核准');
});

test('trip publishes ordinary blank status and explicit 公開, hiding other explicit statuses', () => {
  const h = harness({ events: [
    event('E1', 'R01-AC', '2026-11-04', '11:00', '不可見', '已公開'),
    event('E2', 'R01-AC', '2026-11-04', '12:00', '一般行程', ''),
    event('E3', 'R01-AC', '2026-11-04', '13:00', '明確公開', '公開'),
    event('E4', 'R01-AC', '2026-11-04', '14:00', '私人草稿', '草稿'),
    event('E5', 'R01-AC', '2026-11-04', '15:00', '私人備用', '不公開')
  ] });
  const result = h.request('trip');
  assert.match(result.reply, /一般行程/);
  assert.match(result.reply, /明確公開/);
  assert.ok(!result.reply.includes('不可見'));
  assert.ok(!result.reply.includes('私人草稿'));
  assert.ok(!result.reply.includes('私人備用'));
});

test('trip empty itinerary is honest and does not invent activities', () => {
  const h = harness({ reminders: [] });
  const result = h.request('trip');
  assert.match(result.reply, /行程尚未填入/);
  assert.ok(!result.reply.includes('下一次集合'));
  assertNoPersonalData(result);
});

test('R02 itinerary exposes only the allowlisted admin-recorded morning choice', () => {
  const headers = ['員工ID', '姓名', '路線ID', '驗證識別碼雜湊', '狀態', '房間號碼', '車次', '用餐座位', '部門', '管理權限', '第二天上午選擇'];
  const selected = harness({ employeeHeaders: headers,
    employees: [['0001', '測試甲', 'R02', 'PRIVATE', '啟用', '', '', '', '', '', '水蛙頭步道']] });
  const result = selected.request('trip');
  assert.equal(result.status, 'approved');
  assert.equal(result.r02MorningChoiceStatus, 'set');
  assert.equal(result.r02MorningChoice, '水蛙頭步道');

  const missing = harness({ employeeHeaders: headers,
    employees: [['0001', '測試甲', 'R02', 'PRIVATE', '啟用', '', '', '', '', '', '']] });
  const missingResult = missing.request('trip');
  assert.equal(missingResult.r02MorningChoiceStatus, 'missing');
  assert.equal(Object.hasOwn(missingResult, 'r02MorningChoice'), false);

  const r01 = harness({ employeeHeaders: headers,
    employees: [['0001', '測試甲', 'R01-AC', 'PRIVATE', '啟用', '', '', '', '', '', '飯店設施']] });
  const r01Result = r01.request('trip');
  assert.equal(Object.hasOwn(r01Result, 'r02MorningChoiceStatus'), false);
});

test('dual-route participant receives reminders for each included route', () => {
  const h = harness({ employees: [employee('0001', 'R01-AC,R02')],
    reminders: [reminder({ 1: 'R02' })] });
  const batches = claimed(h);
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].to, [SELF]);
});

test('trip no longer exposes room numbers and leaves stored room values intact', () => {
  const h = harness({ employees: [employee(), employee('0002', 'R01-AC', '測試乙')],
    bindings: [binding(), binding(UID(2), '0002')] });
  h.state.tables.員工名單[0][5] = '房間號碼';
  h.state.tables.員工名單[1][5] = '0301';
  h.state.tables.員工名單[2][5] = '1208';
  const self = h.request('trip');
  assert.doesNotMatch(self.reply, /房間號碼|0301|1208/);
  const other = h.request('trip', { lineUserId: UID(2) });
  assert.doesNotMatch(other.reply, /房間號碼|0301|1208/);
  assert.equal(h.state.tables.員工名單[1][5], '0301');
  assert.equal(h.state.tables.員工名單[2][5], '1208');
  h.state.tables.員工名單[1][2] = 'R01-AC,R02';
  assert.doesNotMatch(h.request('trip').reply, /房間號碼|0301|1208/);
  assertNoPersonalData(self);
});

test('trip omits room labels whether the column is present or missing', () => {
  for (const withHeader of [false, true]) {
    const h = harness();
    if (withHeader) h.state.tables.員工名單[0][5] = '房間號碼';
    assert.doesNotMatch(h.request('trip').reply, /房間號碼/);
  }
});

test('trip never interprets an arbitrary F column as room number', () => {
  const h = harness();
  h.state.tables.員工名單[0][5] = '私人備註';
  h.state.tables.員工名單[1][5] = 'DO_NOT_EXPOSE_PRIVATE_COLUMN';
  const result = h.request('trip');
  assert.doesNotMatch(result.reply, /房間號碼/);
  assert.ok(!result.reply.includes('DO_NOT_EXPOSE_PRIVATE_COLUMN'));
});

test('legacy lookup employee shape stays unchanged even when room column exists', () => {
  const h = harness();
  h.state.tables.員工名單[0][5] = '房間號碼';
  h.state.tables.員工名單[1][5] = '0301';
  assert.deepEqual(h.request('lookup'), { success: true, status: 'approved', menuVariant: 'fusen',
    employee: { id: '0001', name: '測試甲', routeId: 'R01-AC' } });
});

test('route-wide reminders never contain personal room data', () => {
  const h = harness();
  h.state.tables.員工名單[0][5] = '房間號碼';
  h.state.tables.員工名單[1][5] = '0301';
  const [batch] = claimed(h);
  assert.ok(batch);
  assert.ok(!batch.text.includes('0301'));
  assert.ok(!batch.text.includes('房間'));
});

test('trip shows own vehicle and dining seat strings and never another employee details', () => {
  const h = harness({ employees: [employee(), employee('0002', 'R01-AC', '測試乙')],
    bindings: [binding(), binding(UID(2), '0002')] });
  h.state.tables.員工名單[0].push('房間號碼', '車次', '用餐座位');
  h.state.tables.員工名單[1].push('0301', '0103', 'A02-06');
  h.state.tables.員工名單[2].push('1208', '9908', 'B09-99');
  const self = h.request('trip');
  assert.doesNotMatch(self.reply, /房間號碼|0301/);
  assert.match(self.reply, /車次：0103/);
  assert.match(self.reply, /用餐座位：A02-06/);
  assert.ok(!/1208|9908|B09-99/.test(self.reply));
  const other = h.request('trip', { lineUserId: UID(2) });
  assert.match(other.reply, /車次：9908/);
  assert.match(other.reply, /用餐座位：B09-99/);
  assert.ok(!/0301|0103|A02-06/.test(other.reply));
  assertNoPersonalData(self);
});

test('missing or blank vehicle and dining seat display 尚未安排', () => {
  for (const withHeaders of [false, true]) {
    const h = harness();
    if (withHeaders) h.state.tables.員工名單[0].push('房間號碼', '車次', '用餐座位');
    const result = h.request('trip');
    assert.match(result.reply, /車次：尚未安排/);
    assert.match(result.reply, /用餐座位：尚未安排/);
  }
});

test('wrong G or H headers cannot disclose arbitrary employee fields', () => {
  for (const wrongIndex of [6, 7]) {
    const h = harness();
    h.state.tables.員工名單[0].push('房間號碼', '車次', '用餐座位');
    h.state.tables.員工名單[1].push('0301', '0103', 'A02-06');
    h.state.tables.員工名單[0][wrongIndex] = '私人欄位';
    h.state.tables.員工名單[1][wrongIndex] = 'DO_NOT_EXPOSE_WRONG_HEADER';
    const result = h.request('trip');
    assert.ok(!result.reply.includes('DO_NOT_EXPOSE_WRONG_HEADER'));
    assert.match(result.reply, wrongIndex === 6 ? /車次：尚未安排/ : /用餐座位：尚未安排/);
    assert.match(result.reply, wrongIndex === 6 ? /用餐座位：A02-06/ : /車次：0103/);
  }
});

test('legacy lookup still returns exactly three employee fields with all detail columns present', () => {
  const h = harness();
  h.state.tables.員工名單[0].push('房間號碼', '車次', '用餐座位');
  h.state.tables.員工名單[1].push('0301', '0103', 'A02-06');
  assert.deepEqual(h.request('lookup'), { success: true, status: 'approved', menuVariant: 'fusen',
    employee: { id: '0001', name: '測試甲', routeId: 'R01-AC' } });
});

test('route-wide reminders exclude room, vehicle and dining seat values', () => {
  const h = harness();
  h.state.tables.員工名單[0].push('房間號碼', '車次', '用餐座位');
  h.state.tables.員工名單[1].push('0301', '0103', 'A02-06');
  const [batch] = claimed(h);
  assert.ok(batch);
  assert.ok(!/0301|0103|A02-06|房間號碼|車次|用餐座位/.test(batch.text));
});

test('trip pending lookup discloses nothing until full name upgrades same row', () => {
  const h = harness({ bindings: [binding(SELF, '0001', '待審核')] });
  assert.deepEqual(h.request('trip'), { success: true, status: 'pending' });
  assert.equal(h.request('trip', { name: '測試甲' }).status, 'approved');
  assert.equal(h.state.tables.LINE綁定.length, 2);
  assert.equal(h.state.tables.LINE綁定[1][2], 'ORIGINAL_TIMESTAMP');
});

test('trip unbound or unknown name returns no route details', () => {
  const h = harness({ bindings: [] });
  assert.deepEqual(h.request('trip'), { success: true, status: 'unbound' });
  assert.deepEqual(h.request('trip', { name: '不存在' }), { success: true, status: 'name_not_found' });
  assert.deepEqual(h.state.tables, h.originalTables);
});

test('trip missing or ambiguous route fails safely', () => {
  for (const scenario of ['missing', 'duplicate']) {
    const h = harness();
    if (scenario === 'missing') h.state.tables.旅遊路線.splice(1, 1);
    else h.state.tables.旅遊路線.push(['R01-AC', '重複', '', '', '']);
    assert.deepEqual(h.request('trip'), { success: true, status: 'route_missing' });
  }
});

test('trip shows only next future own-route configured meeting', () => {
  const h = harness({ reminders: [
    reminder({ 1: 'R02', 3: '09:51', 4: '別團地點' }),
    reminder({ 3: '09:40', 4: '過去地點' }),
    reminder({ 3: '09:55', 4: '本人集合處' }),
    reminder({ 3: '09:54', 4: '取消地點', 6: '取消' })
  ] });
  const result = h.request('trip');
  assert.match(result.reply, /09:55/);
  assert.match(result.reply, /本人集合處/);
  assert.ok(!/別團地點|過去地點|取消地點/.test(result.reply));
});

test('long trip message stays within LINE text limit', () => {
  const h = harness({ events: Array.from({ length: 100 }, (_, index) =>
    event(`E${index}`, 'R01-AC', '2026-11-04', '11:00', '活動'.repeat(100), '公開', '入口', '備註'.repeat(150))) });
  const result = h.request('trip');
  assert.ok(result.reply.length <= 4500);
  assert.match(result.reply, /其餘行程請洽/);
});

test('all new actions require token before any spreadsheet access', () => {
  for (const action of ['trip', 'claimReminders', 'ackReminder']) {
    const h = harness();
    assert.deepEqual(h.request(action, { token: 'wrong' }), { success: false, status: 'unauthorized' });
    assert.equal(h.state.openCalls, 0);
    assert.equal(h.state.writes, 0);
  }
});

test('claimReminders needs no user ID and begins exactly ten minutes before Taiwan meeting', () => {
  const h = harness();
  const [batch] = claimed(h);
  assert.ok(batch);
  assert.deepEqual(batch.to, [SELF]);
  assert.match(batch.text, /2026-11-04 10:00/);
  assert.match(batch.text, /大廳/);
  assert.match(batch.text, /模擬甲線/);
  assert.match(batch.retryKey, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assertNoPersonalData({ text: batch.text });
  assert.equal(h.state.tables.集合提醒[1][6], '待發送');
});

test('reminder does not claim before ten-minute start or at/after meeting instant', () => {
  for (const now of [Date.parse('2026-11-04T09:49:59.999+08:00'), Date.parse('2026-11-04T10:00:00+08:00'), Date.parse('2026-11-05T10:00:00+08:00')]) {
    const h = harness({ now });
    assert.deepEqual(claimed(h), []);
    assert.equal(h.state.propertyWrites, 0);
    assert.equal(h.state.writes, 0);
  }
});

test('a late retry inside the configured window remains eligible', () => {
  const h = harness({ now: Date.parse('2026-11-04T09:59:59+08:00') });
  assert.equal(claimed(h).length, 1);
});

test('lease blocks overlap and expiry returns byte-identical recipients/text/retry key', () => {
  const h = harness();
  const first = claimed(h);
  h.state.now += 119999;
  assert.deepEqual(claimed(h), []);
  h.state.now++;
  assert.deepEqual(claimed(h), first);
  assert.equal(h.state.uuid, 1);
});

test('ack is idempotent and marks sheet sent only after accepted delivery acknowledgement', () => {
  const h = harness();
  const [batch] = claimed(h);
  assert.deepEqual(h.ack(batch), { success: true, status: 'ok' });
  assert.equal(h.state.tables.集合提醒[1][6], '已發送');
  const writes = h.state.writes;
  assert.deepEqual(h.ack(batch), { success: true, status: 'ok' });
  assert.equal(h.state.writes, writes);
  assert.deepEqual(claimed(h), []);
});

test('forged acknowledgement cannot mark a reminder sent', () => {
  const h = harness();
  const [batch] = claimed(h);
  for (const fields of [{ reminderId: 'wrong' }, { retryKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, { batchId: `${'0'.repeat(32)}-0` }]) {
    assert.equal(h.ack(batch, fields).status, 'invalid_request');
    assert.equal(h.state.tables.集合提醒[1][6], '待發送');
  }
  assertReleased(h);
});

test('300 staff creates three <=100 batches; unrelated route excluded and all acks required', () => {
  const employees = Array.from({ length: 300 }, (_, index) => employee(`E${index}`, 'R01-AC', `測試${index}`));
  employees.push(employee('OTHER', 'R02', '別團'));
  const bindings = employees.map((row, index) => binding(UID(index + 1), row[0]));
  const h = harness({ employees, bindings });
  const batches = claimed(h);
  assert.equal(batches.length, 3);
  assert.deepEqual(batches.map(batch => batch.to.length), [100, 100, 100]);
  const all = batches.flatMap(batch => batch.to);
  assert.equal(new Set(all).size, 300);
  assert.ok(!all.includes(UID(301)));
  batches.forEach(batch => { assertNoPersonalData({ text: batch.text }); assert.ok(batch.text.length < 4999); });
  assert.equal(h.ack(batches[0]).status, 'ok');
  assert.equal(h.ack(batches[1]).status, 'ok');
  assert.equal(h.state.tables.集合提醒[1][6], '待發送');
  assert.equal(h.ack(batches[2]).status, 'ok');
  assert.equal(h.state.tables.集合提醒[1][6], '已發送');
  assert.deepEqual(h.state.tables.員工名單, h.originalTables.員工名單);
});

test('only unique active approved associations receive reminders', () => {
  const h = harness({ employees: [
    employee(), employee('E2'), employee('E3', 'R01-AC', '停用人', '停用'),
    employee('E4'), employee('E4', 'R01-AC', '重複編號'), employee('E5'), employee('E6')
  ], bindings: [
    binding(), binding(UID(2), 'E2', '待審核'), binding(UID(3), 'E3'), binding(UID(4), 'E4'),
    binding(UID(5), 'E5'), binding(UID(6), 'E5'), binding(UID(7), 'E6'), binding(UID(7), 'E6')
  ] });
  assert.deepEqual(claimed(h)[0].to, [SELF]);
});

test('no recipients stays retryable and later eligible binding can be claimed', () => {
  const h = harness({ bindings: [] });
  assert.deepEqual(claimed(h), []);
  assert.equal(h.state.propertyWrites, 0);
  assert.equal(h.state.tables.集合提醒[1][6], '待發送');
  h.state.tables.LINE綁定.push(binding());
  assert.equal(claimed(h).length, 1);
});

test('blank reminder IDs derive stable generated identity', () => {
  const h = harness({ reminders: [reminder({ 0: '' })] });
  const [first] = claimed(h);
  assert.match(first.reminderId, /^M-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.equal(h.state.tables.集合提醒[1][0], first.reminderId);
  h.state.now += 120000;
  assert.deepEqual(claimed(h), [first]);
});

test('edited meeting time creates a new generation even if old sent marker remains', () => {
  const h = harness();
  const [first] = claimed(h);
  h.ack(first);
  h.state.tables.集合提醒[1][3] = '10:03';
  h.state.now = Date.parse('2026-11-04T09:53:00+08:00');
  const [second] = claimed(h);
  assert.notEqual(second.batchId, first.batchId);
  assert.notEqual(second.retryKey, first.retryKey);
  assert.match(second.text, /10:03/);
});

test('old generation ack cannot mark changed meeting row sent', () => {
  const h = harness();
  const [batch] = claimed(h);
  h.state.tables.集合提醒[1][3] = '10:03';
  assert.equal(h.ack(batch).status, 'ok');
  assert.equal(h.state.tables.集合提醒[1][6], '待發送');
});

test('Taiwan date rollover is independent of execution timezone', () => {
  const h = harness({ now: Date.parse('2026-11-03T15:55:00Z'), reminders: [reminder({ 2: '2026-11-04', 3: '00:05' })] });
  assert.equal(claimed(h).length, 1);
});

test('invalid calendar dates and clocks are skipped without guesses', () => {
  for (const overrides of [{ 2: '2026-02-30' }, { 2: 'not-date' }, { 3: '25:00' }, { 3: '10:60' }, { 4: '' }]) {
    const h = harness({ reminders: [reminder(overrides)] });
    assert.deepEqual(claimed(h), []);
  }
});

test('native sheet date displayed as M/D still claims the correct meeting year', () => {
  const h = harness({ now: Date.parse('2026-11-05T11:00:00+08:00'), reminders: [reminder({2: new Date('2026-11-05T00:00:00+08:00'), 3: '11:07'})] });
  const [batch] = claimed(h);
  assert.match(batch.text, /2026-11-05 11:07/);
});

test('native hidden year is preserved instead of assuming the current year', () => {
  const h = harness({ now: Date.parse('2026-11-05T11:00:00+08:00'), reminders: [reminder({2: new Date('2027-11-05T00:00:00+08:00'), 3: '11:07'})] });
  assert.deepEqual(claimed(h), []);
});

test('yearless text without a stored native date is not guessed', () => {
  const h = harness({ now: Date.parse('2026-11-05T11:00:00+08:00'), reminders: [reminder({2: '11/5', 3: '11:07'})] });
  assert.deepEqual(claimed(h), []);
});

test('cancelled, disabled, and manually sent reminder rows are not claimed', () => {
  const h = harness({ reminders: ['取消', '停用', '已發送'].map(status => reminder({ 6: status })) });
  assert.deepEqual(claimed(h), []);
});

test('lead is hardcoded ten minutes despite sheet F overrides', () => {
  const h = harness({ reminders: [reminder({ 5: '60' })], now: Date.parse('2026-11-04T09:49:00+08:00') });
  assert.deepEqual(claimed(h), []);
  h.state.now = Date.parse('2026-11-04T09:51:00+08:00');
  h.state.tables.集合提醒[1][5] = '1';
  assert.equal(claimed(h).length, 1);
});

test('expired batches/manifests are cleaned while live identity marker and API secret stay intact', () => {
  const h = harness();
  const [batch] = claimed(h);
  h.state.now = Date.parse('2026-11-05T10:00:00.001+08:00');
  assert.deepEqual(claimed(h), []);
  assert.equal(h.state.properties.API_SECRET, TOKEN);
  assert.equal(h.state.properties.UNRELATED_SETTING, 'keep');
  const reminderKeys = Object.keys(h.state.properties).filter(key => key.startsWith('TRIP_REMINDER_V1_'));
  assert.equal(reminderKeys.length, 1);
  assert.ok(reminderKeys[0].startsWith('TRIP_REMINDER_V1_R_'));
  assert.equal(h.ack(batch).status, 'invalid_request');
});

test('rescheduling a sent row after manifest TTL still creates a new generation', () => {
  const h = harness();
  const [first] = claimed(h);
  h.ack(first);
  h.state.now = Date.parse('2026-11-07T09:50:00+08:00');
  h.state.tables.集合提醒[1][2] = '2026-11-07';
  const [next] = claimed(h);
  assert.ok(next);
  assert.equal(next.reminderId, first.reminderId);
  assert.notEqual(next.batchId, first.batchId);
  assert.match(next.text, /2026-11-07/);
});

test('reminder row movement preserves generation and ack marks its new coordinate', () => {
  const h = harness();
  const [first] = claimed(h);
  h.state.tables.集合提醒.splice(1, 0, reminder({ 0: 'NOT-DUE', 3: '12:00', 4: '別列' }));
  h.state.now += 120000;
  assert.deepEqual(claimed(h), [first]);
  assert.equal(h.ack(first).status, 'ok');
  assert.equal(h.state.tables.集合提醒[1][6], '待發送');
  assert.equal(h.state.tables.集合提醒[2][6], '已發送');
  assert.deepEqual(claimed(h), []);
});

test('duplicate reminder IDs fail closed before initial claim', () => {
  const h = harness({ reminders: [reminder(), reminder({ 3: '10:01' })] });
  assert.deepEqual(claimed(h), []);
  assert.equal(h.state.propertyWrites, 0);
});

test('a duplicate ID inserted after claim prevents ambiguous sheet completion', () => {
  const h = harness();
  const [batch] = claimed(h);
  h.state.tables.集合提醒.push(reminder({ 3: '10:01' }));
  assert.equal(h.ack(batch).status, 'ok');
  assert.equal(h.state.tables.集合提醒[1][6], '待發送');
  assert.equal(h.state.tables.集合提醒[2][6], '待發送');
});

test('deleting a reminder removes its orphan marker after batch retention', () => {
  const h = harness();
  claimed(h);
  h.state.tables.集合提醒.splice(1, 1);
  h.state.now = Date.parse('2026-11-07T09:50:00+08:00');
  assert.deepEqual(claimed(h), []);
  assert.deepEqual(h.state.properties, { API_SECRET: TOKEN, UNRELATED_SETTING: 'keep' });
});

test('retained lightweight markers do not consume active-job property count capacity', () => {
  const h = harness({ reminders: Array.from({ length: 151 }, (_, index) => reminder({
    0: `SAVED-${index}`, 3: index ? '12:00' : '10:00'
  })) });
  for (let index = 0; index < 150; index++) h.state.properties[`TRIP_REMINDER_V1_R_fixture_${index}`] = JSON.stringify({
    hash: 'prior-generation', reminderId: `SAVED-${index}`
  });
  assert.equal(claimed(h).length, 1);
});

test('unknown or duplicate route definitions never produce recipient batches', () => {
  for (const kind of ['missing', 'duplicate']) {
    const h = harness();
    if (kind === 'missing') h.state.tables.旅遊路線.splice(1, 1);
    else h.state.tables.旅遊路線.push(['R01-AC', '重複路線', '', '', '']);
    assert.deepEqual(claimed(h), []);
  }
});

test('property capacity bound prevents unbounded new jobs', () => {
  const properties = {};
  for (let index = 0; index < 120; index++) properties[`TRIP_REMINDER_V1_fixture_${index}`] = JSON.stringify({ expiresAt: Date.parse('2026-12-01T00:00Z') });
  const h = harness({ properties });
  assert.deepEqual(claimed(h), []);
  assert.equal(h.state.propertyWrites, 0);
});

test('hundred recipients and long Chinese labels remain below per-property byte limit', () => {
  const employees = Array.from({ length: 100 }, (_, index) => employee(`E${index}`));
  const h = harness({ employees, bindings: employees.map((row, index) => binding(UID(index + 1), row[0])),
    reminders: [reminder({ 4: '集合地點'.repeat(200) })] });
  h.state.tables.旅遊路線[1][1] = '旅遊路線'.repeat(200);
  assert.equal(claimed(h).length, 1);
  for (const [key, value] of Object.entries(h.state.properties)) if (key.startsWith('TRIP_REMINDER_V1_')) assert.ok(Buffer.byteLength(value, 'utf8') <= 8000);
});

test('claim and ack lock timeouts do not mutate or claim work', () => {
  const h = harness({ lockBusy: true });
  assert.deepEqual(h.request('claimReminders'), { success: true, status: 'busy' });
  assert.equal(h.state.reads, 0);
  assert.equal(h.state.propertyWrites, 0);
  const normal = harness();
  const [batch] = claimed(normal);
  normal.options.lockBusy = true;
  assert.equal(normal.ack(batch).status, 'busy');
  assert.equal(normal.state.tables.集合提醒[1][6], '待發送');
});

test('claim property failure returns error without an actionable batch list', () => {
  const h = harness({ propertyThrows: true });
  const result = h.request('claimReminders');
  assert.deepEqual(result, { success: false, status: 'api_error' });
  assert.equal(h.state.propertyWrites, 0);
  assertReleased(h);
  assertNoPersonalData(result);
});

for (const failure of ['writeThrows', 'flushThrows']) {
  test(`ack ${failure} fails safely and retry can finish`, () => {
    const h = harness();
    const [batch] = claimed(h);
    h.options[failure] = true;
    assert.deepEqual(h.ack(batch), { success: false, status: 'api_error' });
    assertReleased(h);
    h.options[failure] = false;
    assert.equal(h.ack(batch).status, 'ok');
    assert.equal(h.state.tables.集合提醒[1][6], '已發送');
  });
}

test('meeting instant ends claims even if a previous lease expired without ack', () => {
  const h = harness();
  claimed(h);
  h.state.now = Date.parse('2026-11-04T10:00:00+08:00');
  assert.deepEqual(claimed(h), []);
});

test('all reminder table reads and state mutations occur under script lock', () => {
  const h = harness();
  const [batch] = claimed(h);
  h.ack(batch);
  assert.ok(h.state.events.filter(value => value.startsWith('read:')).every(value => value.endsWith(':true')));
  assertReleased(h);
});
