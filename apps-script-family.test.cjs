'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, 'apps-script/Code.gs'), 'utf8');
const TOKEN = 'fixture-secret', FLAG = 'TRIP_FAMILY_RELATION_ENABLED';
const ADMIN = 'U' + '1'.repeat(32), OWNER = 'U' + '2'.repeat(32), OTHER = 'U' + '3'.repeat(32), DEPENDENT = 'U' + '4'.repeat(32);
const A = 'DEP-' + 'a'.repeat(32), B = 'DEP-' + 'b'.repeat(32), C = 'DEP-' + 'c'.repeat(32);
const HEADERS = ['員工ID', '姓名', '路線ID', '驗證識別碼雜湊', '狀態', '房間號碼', '車次', '用餐座位', '部門', '管理權限', '第二天上午選擇'];
const person = (id, name, route, key = '', role = '') => [id, name, route, key, '啟用', '', '', '', '', role, ''];
const bind = (uid, key, status = '已核准') => [uid, key, '2026-12-23 10:00:00', status];

function harness(options = {}) {
  const tables = {
    員工名單: [options.headers || HEADERS, ...(options.employees || [
      person('1', '管理者', 'R02', '', '管理員'), person('2', '主人甲', 'R02'),
      person('', '家屬甲', 'R01-AC', A), person('', '家屬乙', 'R02', B),
      person('3', '主人乙', 'R01-BD'), person('', '他人家屬', 'R01-BD', C)
    ])],
    LINE綁定: [['LINE使用者ID', '員工ID', '綁定時間', '狀態'], ...(options.bindings || [bind(ADMIN, '1'), bind(OWNER, '2'), bind(OTHER, '3'), bind(DEPENDENT, A)])],
    旅遊路線: [['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期', '桌次圖片網址', '旅遊攻略網址', '行程圖片網址'],
      ['R01-AC', '家屬甲路線', '', '', '', 'https://example.com/ac-table.png', '', 'https://example.com/ac.png'],
      ['R01-BD', '其他路線', '', '', '', '', '', 'https://example.com/bd.png'],
      ['R02', '主人路線', '', '', '', 'https://example.com/r02-table.png', '', 'https://example.com/r02.png']],
    每日行程: [['行程ID', '路線ID', '日期', '開始時間', '活動名稱', '集合地點', '公開狀態', '備註'],
      ['EA', 'R01-AC', '2099-01-03', '08:00', '家屬行程', '', '公開', ''],
      ['EO', 'R02', '2099-01-04', '09:00', '主人行程', '', '公開', '']],
    集合提醒: [['提醒ID', '路線ID', '集合日期', '集合時間', '集合地點', '提前分鐘', '發送狀態', '公告ID']],
    乘車安排: [['人員識別碼', '路線ID', '車次', '姓名'], [A, 'R01-AC', '家屬車A', '家屬甲'], [B, 'R02', '家屬車B', '家屬乙'], ['2', 'R02', '主人車', '主人甲'], [C, 'R01-BD', '他人車', '他人家屬']],
    高鐵安排: [['人員識別碼', '路線ID', '高鐵車次', '姓名', '座位號', '高鐵時間', '抵達目的地時間', '車廂', '去回程'],
      [A, 'R01-AC', '803', '家屬甲', '4D', '', '', '4', '去程'], [A, 'R01-AC', '666', '家屬甲', '3E', '', '', '3', '回程']],
    福森號安排: [['人員識別碼', '路線ID', '福森號車次', '姓名'], [A, 'R01-AC', '第1車 1-1', '家屬甲']],
    用餐安排: [['人員識別碼', '路線ID', '桌號', '座位序號', '姓名', '飲食習慣'], [A, 'R01-AC', '8', 'A02', '家屬甲', ''], ['2', 'R02', '1', '', '主人甲', ''], [B, 'R02', '2', '', '家屬乙', '']]
  };
  const state = { tables: structuredClone(tables), properties: { API_SECRET: TOKEN, ...(options.properties || {}) },
    held: false, opens: 0, reads: [], sheetWrites: 0, propertyWrites: [], now: Date.parse('2026-12-23T02:00:00Z'), failSheet: '', lockTimeout: false };
  function locked() { assert.equal(state.held, true, 'property mutations require script lock'); }
  const properties = {
    getProperty: key => state.properties[key] ?? null,
    getProperties() { locked(); return { ...state.properties }; },
    setProperty(key, value) { locked(); state.properties[key] = value; state.propertyWrites.push(['set', key]); },
    deleteProperty(key) { locked(); delete state.properties[key]; state.propertyWrites.push(['delete', key]); }
  };
  const ss = { getSheetByName(name) {
    state.reads.push(name);
    if (state.failSheet === name) throw new Error('private fixture failure');
    if (!state.tables[name]) return null;
    return { getDataRange() { return { getValues: () => structuredClone(state.tables[name]), getFormulas: () => state.tables[name].map(row => row.map(() => '')),
      getDisplayValues: () => state.tables[name].map(row => row.map(v => v == null ? '' : String(v))) }; },
      getRange() { throw new Error('family operations must not write sheet data'); },
      appendRow() { throw new Error('family operations must not change bindings'); } };
  } };
  class Clock extends Date { static now() { return state.now; } }
  const context = { Date: Clock,
    PropertiesService: { getScriptProperties: () => properties },
    SpreadsheetApp: { openById() { state.opens++; return ss; }, flush() { throw new Error('no sheet writes'); } },
    LockService: { getScriptLock: () => ({ tryLock() { if (state.lockTimeout || state.held) return false; state.held = true; if (options.onAcquire) options.onAcquire(state); return true; }, releaseLock() { locked(); state.held = false; } }) },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (type, text) => Array.from(crypto.createHash(type).update(text, 'utf8').digest()) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType() { return this; }, getContent: () => text }) },
    console: { log() { throw new Error('no personal logs'); }, error() { throw new Error('no personal logs'); } }
  };
  vm.createContext(context); vm.runInContext(source, context, { filename: 'Code.gs' });
  function raw(fields) { return JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ token: TOKEN, ...fields }) } }).getContent()); }
  const family = (operation, fields = {}, lineUserId = OWNER) => raw({ action: 'family', operation, lineUserId, ...fields });
  const portal = (topic, lineUserId = OWNER) => raw({ action: 'portal', topic, lineUserId });
  const name = (value, lineUserId = OWNER) => raw({ action: 'portal', name: value, lineUserId });
  return { state, context, ss, raw, family, portal, name, enable: () => family('enable', {}, ADMIN) };
}
function noMemberData(result) {
  assert.equal(result.status === 'approved', false);
  for (const field of ['employee', 'members', 'member', 'familyMemberName']) assert.equal(Object.hasOwn(result, field), false);
  assert.doesNotMatch(JSON.stringify(result), /家屬甲|家屬乙|他人家屬|DEP-|fixture-secret/);
}

test('an unrelated question or unmatched name clears an earlier unused family choice', () => {
  const h = harness(); h.enable();
  assert.equal(h.name('家屬甲').responseType, 'family_topics');
  assert.equal(h.name('請問如何使用').responseType, 'usage_help');
  assert.doesNotMatch(JSON.stringify(h.portal('車次')), /家屬車A|familyMemberName/);
  assert.equal(h.name('家屬甲').responseType, 'family_topics');
  assert.equal(h.name('他人家屬').responseType, 'usage_help');
  assert.doesNotMatch(JSON.stringify(h.portal('車次')), /家屬車A|他人車|familyMemberName/);
});

test('family defaults off and only the exact property value true enables it', () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1']) {
    const h = harness({ properties: value === undefined ? {} : { [FLAG]: value } });
    const before = structuredClone(h.state.tables);
    assert.equal(h.family('list').status, 'family_disabled');
    assert.equal(h.name('家屬甲').responseType, 'usage_help');
    assert.equal(h.portal('行程').imageUrl, 'https://example.com/r02.png');
    assert.deepEqual(h.state.tables, before);
  }
});

test('authentication is required before opening sheets, and family rejects unknown input fields and topics', () => {
  const h = harness();
  assert.equal(h.raw({ token: 'wrong', action: 'family', operation: 'enable', lineUserId: ADMIN }).status, 'unauthorized');
  assert.equal(h.state.opens, 0);
  for (const fields of [{ operation: 'unknown' }, { operation: 'list', access: {} }, { operation: 'enable', enabled: true },
    { operation: 'select', memberKey: '2' }, { operation: 'query', memberKey: A, topic: '管理員' }]) {
    assert.equal(h.raw({ action: 'family', lineUserId: OWNER, ...fields }).status, 'invalid_request');
  }
  assert.equal(h.state.opens, 0);
});

test('only current approved real employee administrators can enable or disable the feature', () => {
  const h = harness();
  for (const uid of [OWNER, OTHER, DEPENDENT, 'U' + '9'.repeat(32)]) noMemberData(h.family('enable', {}, uid));
  assert.deepEqual(h.enable(), { success: true, status: 'ok', enabled: true });
  assert.equal(h.state.properties[FLAG], 'true');
  assert.deepEqual(h.family('disable', {}, ADMIN), { success: true, status: 'ok', enabled: false });
  assert.equal(h.state.properties[FLAG], 'false');
  assert.equal(h.state.held, false);
});

test('administrator authorization is rechecked under lock and lock failure does not change the flag', () => {
  const h = harness({ onAcquire(state) { state.tables.員工名單[1][9] = ''; } });
  assert.equal(h.enable().status, 'forbidden');
  assert.equal(h.state.properties[FLAG], undefined);
  const busy = harness(); busy.state.lockTimeout = true;
  assert.equal(busy.enable().status, 'busy');
  assert.equal(busy.state.propertyWrites.length, 0);
});

test('list returns only adjacent enabled own dependents and a dependent cannot become an owner', () => {
  const h = harness(); h.enable();
  const result = h.family('list');
  assert.deepEqual(result.members, [{ key: A, name: '家屬甲' }, { key: B, name: '家屬乙' }]);
  assert.equal(result.responseType, 'family_list'); assert.equal(result.menuVariant, 'standard');
  assert.equal(Object.hasOwn(result, 'employee'), false);
  noMemberData(h.family('list', {}, DEPENDENT));
  noMemberData(h.family('select', { memberKey: C }));
});

test('an explicit 同行員工ID column overrides adjacency and blanks never fall back', () => {
  const h = harness({ headers: HEADERS.concat(['原註記', '同行員工ID']) });
  h.state.tables.員工名單[3][12] = '';
  h.state.tables.員工名單[4][12] = '3';
  h.state.tables.員工名單[6][12] = '2';
  h.enable();
  assert.deepEqual(h.family('list').members, [{ key: C, name: '他人家屬' }]);
  noMemberData(h.family('select', { memberKey: A }));
});

test('a blank separator or nonempty invalid employee ID terminates legacy adjacency', () => {
  for (const separator of [[], ['INVALID ID', '不明界線']]) {
    const h = harness(); h.state.tables.員工名單.splice(3, 0, separator); h.enable();
    assert.deepEqual(h.family('list').members, []);
    noMemberData(h.family('select', { memberKey: A }));
  }
});

test('duplicate owner IDs, dependent keys and normalized names fail closed', () => {
  for (const mutate of [
    h => h.state.tables.員工名單.push(person('2', '重複主人', 'R02')),
    h => h.state.tables.員工名單.push(person('', '重複家屬鍵', 'R02', A)),
    h => h.state.tables.員工名單.push(person('', '家 屬甲', 'R02', 'DEP-' + 'd'.repeat(32))),
    h => h.state.tables.員工名單[3][3] = '',
    h => h.state.tables.員工名單[3][2] = 'BAD ROUTE'
  ]) {
    const h = harness({ properties: { [FLAG]: 'true' } }); mutate(h); noMemberData(h.family('list'));
  }
});

test('inactive owners and members are never disclosed or selectable', () => {
  const h = harness(); h.enable(); h.state.tables.員工名單[3][4] = '停用';
  assert.deepEqual(h.family('list').members, [{ key: B, name: '家屬乙' }]);
  noMemberData(h.family('select', { memberKey: A }));
  h.state.tables.員工名單[2][4] = '停用'; noMemberData(h.family('list'));
});

test('typing own family name selects one use, and unrelated names keep usage help without changing bindings', () => {
  const h = harness(); h.enable(); const before = structuredClone(h.state.tables.LINE綁定);
  const selected = h.name('家屬甲');
  assert.equal(selected.responseType, 'family_topics'); assert.deepEqual(selected.member, { key: A, name: '家屬甲' });
  assert.deepEqual(selected.familyTopics, ['行程', '遊覽車車次', '高鐵車次', '福森號車次', '桌次']);
  assert.equal(selected.menuVariant, 'standard');
  assert.equal(h.name('他人家屬').responseType, 'usage_help');
  assert.deepEqual(h.state.tables.LINE綁定, before);
});

test('the first ordinary topic uses the selected family member, the second is self, and retyping selects again', () => {
  const h = harness(); h.enable(); h.name('家屬甲');
  const first = h.portal('行程'); assert.equal(first.familyMemberName, '家屬甲');
  assert.equal(first.imageUrl, 'https://example.com/ac.png'); assert.match(first.reply, /家屬行程/); assert.doesNotMatch(first.reply, /主人行程/);
  assert.equal(first.menuVariant, 'standard'); assert.equal(Object.hasOwn(first, 'employee'), false);
  const second = h.portal('桌次'); assert.equal(second.familyMemberName, undefined); assert.match(second.diningReply, /座位為：1/);
  h.name('家屬甲'); const third = h.portal('桌次'); assert.equal(third.familyMemberName, '家屬甲'); assert.match(third.diningReply, /座位為：8/);
  assert.equal(h.portal('行程').familyMemberName, undefined);
});

test('family actual bus, rail seats, Fusen seats and dining use member routes and not owner data', () => {
  const h = harness(); h.enable();
  for (const [topic, pattern] of [['遊覽車車次', /家屬車A/], ['高鐵車次', /去程803班次 \/ 第4車廂 \/ 座位4D\n回程666班次 \/ 第3車廂 \/ 座位3E/],
    ['福森號車次', /第1車 1-1/], ['桌次', /座位為：8/]]) {
    h.name('家屬甲'); const result = h.portal(topic); assert.equal(result.familyMemberName, '家屬甲');
    assert.match(result.reply || result.diningReply, pattern); assert.doesNotMatch(result.reply || result.diningReply, /主人車|他人車/);
    assert.equal(Object.hasOwn(result, 'employee'), false);
  }
  const narrow = h.name('家屬乙'); assert.deepEqual(narrow.familyTopics, ['行程', '遊覽車車次', '桌次']);
  assert.equal(h.portal('車次').reply, '您的行程車次為：家屬車B');
});

test('two LINE users have isolated selections and only one atomic consumer can take each selection', () => {
  const h = harness(); h.enable(); h.name('家屬甲'); h.name('他人家屬', OTHER);
  const first = h.context.tripFamilyTake_(OWNER); const second = h.context.tripFamilyTake_(OWNER);
  assert.equal(first.selection.memberKey, A); assert.equal(second, null);
  assert.equal(h.portal('遊覽車車次', OTHER).familyMemberName, '他人家屬');
  assert.equal(h.portal('遊覽車車次').familyMemberName, undefined);
  assert.equal(h.state.held, false);
});

test('expired selections are consumed, new names replace prior selections, and no public query works without pending', () => {
  const h = harness(); h.enable(); h.name('家屬甲'); h.state.now += 5 * 60000;
  noMemberData(h.portal('行程')); assert.equal(h.portal('行程').familyMemberName, undefined);
  h.name('家屬甲'); h.name('家屬乙'); assert.equal(h.portal('車次').familyMemberName, '家屬乙');
  noMemberData(h.family('query', { memberKey: A, topic: '行程' }));
  h.name('家屬甲'); noMemberData(h.family('query', { memberKey: C, topic: '行程' }));
  assert.equal(h.portal('行程').familyMemberName, undefined);
});

test('disabling removes every pending selection and old query buttons cannot revive it after re-enabling', () => {
  const h = harness(); h.enable(); h.name('家屬甲'); h.name('他人家屬', OTHER);
  assert.equal(h.family('disable', {}, ADMIN).enabled, false);
  assert.equal(Object.keys(h.state.properties).filter(key => key.startsWith('TRIP_FAMILY_PENDING_')).length, 0);
  noMemberData(h.family('select', { memberKey: A }));
  assert.equal(h.portal('行程').familyMemberName, undefined);
  h.enable(); noMemberData(h.family('query', { memberKey: A, topic: '行程' }));
});

test('relationship, active status and owner binding are revalidated after selection', () => {
  for (const mutate of [
    h => h.state.tables.員工名單[3][4] = '停用',
    h => h.state.tables.員工名單.splice(3, 0, person('9', '新界線', 'R02')),
    h => h.state.tables.LINE綁定[2][2] = 'changed-binding-time',
    h => h.state.tables.LINE綁定[2][3] = '已撤銷'
  ]) {
    const h = harness(); h.enable(); h.name('家屬甲'); mutate(h); noMemberData(h.portal('行程'));
    assert.equal(Object.keys(h.state.properties).filter(key => key.startsWith('TRIP_FAMILY_PENDING_')).length, 0);
  }
});

test('rendering failure consumes the selection before any next self query and never changes bindings', () => {
  const h = harness(); h.enable(); h.name('家屬甲'); const before = structuredClone(h.state.tables.LINE綁定);
  h.state.failSheet = '高鐵安排'; assert.equal(h.portal('高鐵車次').status, 'api_error');
  h.state.failSheet = ''; assert.equal(h.portal('行程').familyMemberName, undefined);
  assert.deepEqual(h.state.tables.LINE綁定, before); assert.equal(h.state.sheetWrites, 0);
});

test('health exposes the one-shot feature marker without private data', () => {
  const h = harness(); const result = JSON.parse(h.context.doGet().getContent());
  assert.equal(result.familyRelations, 'one-shot-v1'); assert.equal(h.state.opens, 0);
});
