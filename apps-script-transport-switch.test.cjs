'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const fixture = fs.readFileSync(path.join(__dirname, 'apps-script-trip.test.cjs'), 'utf8');
const { harness, employee, binding, UID, SELF, event } = new Function('require', '__dirname',
  fixture.slice(0, fixture.indexOf("\ntest('")) + '\nreturn {harness,employee,binding,UID,SELF,event};')(require, __dirname);
const moment = value => Date.parse(value + '+08:00');
const SETTINGS_HEADERS = ['路線ID', '行程名稱', '切換時間', '說明'];
function setup(options = {}) {
  const h = harness({ now: moment('2027-01-04T23:59:59'),
    employees: [employee('0001', 'R01-AC,R02')], ...options });
  h.state.tables.旅遊路線 = [['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期', '桌次圖片網址'],
    ['R01-AC', '福森號第1梯次', '高鐵', '2027-01-03', '2027-01-04', 'https://example.com/fusen.png'],
    ['R01-BD', '福森號第2梯次', '高鐵', '2027-01-03', '2027-01-04', 'https://example.com/fusen2.png'],
    ['R02', '台中南投', '遊覽車', '2027-01-17', '2027-01-19', 'https://example.com/city.png']];
  h.state.tables.乘車安排 = [['人員識別碼', '路線ID', '車次', '姓名'],
    ['0001', 'R01-AC', '嘉義A車', '測試甲'], ['0001', 'R02', '台中B車', '測試甲']];
  h.state.tables.高鐵安排 = [['人員識別碼', '路線ID', '高鐵車次', '姓名', '座位號', '高鐵時間', '抵達目的地時間'],
    ['0001', 'R01-AC', '0813', '測試甲', '', '08:00', '09:30']];
  h.state.tables.旅遊攻略 = [['路線ID', '標題', '內容或連結', '公開狀態'],
    ['R01-AC', '福森景點', 'https://example.com/fusen-guide', '公開'], ['R02', '台中景點', 'https://example.com/city-guide', '公開']];
  h.state.tables.每日行程.push(event('A', 'R01-AC', '2027-01-03', '08:00', '福森活動'), event('B', 'R02', '2027-01-17', '08:00', '台中活動'));
  if (options.settings) h.state.tables.交通切換設定 = [[...SETTINGS_HEADERS], ...options.settings];
  h.context.Utilities.formatDate = (value, zone, pattern) => {
    assert.equal(zone, 'Asia/Taipei');
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(value);
    const part = type => parts.find(p => p.type === type).value;
    const date = `${part('year')}-${part('month')}-${part('day')}`;
    return pattern === 'yyyy-MM-dd HH:mm:ss' ? `${date} ${part('hour')}:${part('minute')}:${part('second')}` : date;
  };
  h.context.PropertiesService = { getScriptProperties: () => ({
    getProperty: key => h.state.properties[key] ?? null,
    getProperties: () => ({ ...h.state.properties }),
    setProperties(updates, deleteOthers) {
      assert.equal(h.state.held, true); assert.equal(deleteOthers, false);
      Object.keys(updates).forEach(key => assert.match(key, /^TRIP_MENU_SYNC_[0-9a-f]{32}$/));
      Object.assign(h.state.properties, updates); h.state.propertyWrites++;
    }
  }) };
  h.context.LockService = { getScriptLock: () => ({
    tryLock(ms) { assert.ok([1000, 4000].includes(ms)); if (h.state.held || h.options.lockBusy) return false; h.state.held = true; return true; },
    releaseLock() { assert.equal(h.state.held, true); h.state.held = false; h.state.releases++; }
  }) };
  h.portal = topic => h.request('portal', { lineUserId: SELF, topic });
  return h;
}

test('only transport and its menu switch at midnight after the final Fusen day; enrolments and all other queries stay combined', () => {
  const h = setup(), stored = structuredClone(h.state.tables.員工名單);
  const ss = h.context.SpreadsheetApp.openById('fixture');
  assert.deepEqual(Array.from(h.context.tripActiveTransportRouteIds_(ss, ['R01-AC', 'R02'])), ['R01-AC']);
  assert.equal(h.request('lookup').menuVariant, 'fusen');
  assert.equal(h.portal('車次').reply, '您抵達嘉義的遊覽車車次為：嘉義A車');
  assert.doesNotMatch(h.portal('遊覽車車次').reply, /台中B車/);
  assert.equal(h.portal('高鐵車次').reply, '測試甲\n高鐵車次為：0813班次');
  h.state.now = moment('2027-01-05T00:00:00');
  assert.deepEqual(Array.from(h.context.tripActiveTransportRouteIds_(ss, ['R01-AC', 'R02'])), ['R02']);
  const lookup = h.request('lookup');
  assert.equal(lookup.menuVariant, 'standard'); assert.equal(lookup.employee.routeId, 'R01-AC,R02');
  assert.deepEqual(lookup.employee.routeIds, ['R01-AC', 'R02']);
  assert.equal(h.portal('車次').reply, '您的行程車次為：台中B車');
  assert.equal(h.portal('高鐵車次').reply, '本行程未安排高鐵車次。');
  assert.match(h.portal('行程').reply, /福森活動/); assert.match(h.portal('行程').reply, /台中活動/);
  assert.deepEqual(h.portal('桌次').imageUrls, ['https://example.com/fusen.png', 'https://example.com/city.png']);
  assert.match(h.portal('旅遊攻略').reply, /福森景點/); assert.match(h.portal('旅遊攻略').reply, /台中景點/);
  const bound = h.request('portal', { lineUserId: SELF, name: '測試甲' });
  assert.equal(bound.menuVariant, 'standard'); assert.doesNotMatch(bound.reply, /高鐵車次/);
  assert.deepEqual(h.state.tables.員工名單, stored);
});

test('Fusen-only enrolments retain historical transport regardless of the date', () => {
  const h = setup({ employees: [employee('0001', 'R01-AC')], now: moment('2027-02-01T00:00:00') });
  assert.equal(h.request('lookup').menuVariant, 'fusen'); assert.match(h.portal('高鐵車次').reply, /0813/);
  assert.match(h.portal('車次').reply, /嘉義A車/);
});

test('explicit end timestamps switch at the exact Taiwan instant while native midnight dates keep the full final day', () => {
  for (const end of ['2027-01-04 18:30', '2027-01-04T18:30:00+08:00', new Date('2027-01-04T18:30:00+08:00')]) {
    const h = setup({ now: moment('2027-01-04T18:29:59') }); h.state.tables.旅遊路線[1][4] = end;
    assert.equal(h.request('lookup').menuVariant, 'fusen');
    h.state.now += 1000; assert.equal(h.request('lookup').menuVariant, 'standard');
  }
  const h = setup(); h.state.tables.旅遊路線[1][4] = new Date('2027-01-04T00:00:00+08:00');
  assert.equal(h.request('lookup').menuVariant, 'fusen');
  h.state.now = moment('2027-01-05T00:00:00'); assert.equal(h.request('lookup').menuVariant, 'standard');
});

test('missing, duplicate or malformed end dates preserve Fusen rather than silently normalizing dates', () => {
  for (const end of ['', '2027-02-30', '2027-01-0418:30', '2027-01-04 24:00', '2027-01-04T18:30:00Z']) {
    const h = setup({ now: moment('2027-03-01T00:00:00') }); h.state.tables.旅遊路線[1][4] = end;
    assert.equal(h.request('lookup').menuVariant, 'fusen');
  }
  const h = setup({ now: moment('2027-03-01T00:00:00') }); h.state.tables.旅遊路線.push([...h.state.tables.旅遊路線[1]]);
  assert.equal(h.request('lookup').menuVariant, 'fusen');
});

test('the manual setting can be moved into the past and future for repeat testing without changing enrolments', () => {
  const h = setup({ settings: [['R01-AC', '福森號第1梯次', '2027-01-04 12:00', '']] });
  assert.equal(h.request('lookup').menuVariant, 'standard');
  h.state.tables.交通切換設定[1][2] = '2027-01-06 12:00'; assert.equal(h.request('lookup').menuVariant, 'fusen');
  h.state.tables.交通切換設定[1][2] = ''; assert.equal(h.request('lookup').menuVariant, 'fusen');
  h.state.now = moment('2027-01-05T00:00:00'); assert.equal(h.request('lookup').menuVariant, 'standard');
  assert.equal(h.state.tables.員工名單[1][2], 'R01-AC,R02');
});

test('nonempty invalid, date-only, duplicate and malformed-header settings preserve Fusen even after the fallback date', () => {
  for (const value of ['壞掉的時間', '2027-01-05', '2027-02-29 12:00']) {
    const h = setup({ now: moment('2027-03-01T00:00:00'), settings: [['R01-AC', '福森號第1梯次', value, '']] });
    assert.equal(h.request('lookup').menuVariant, 'fusen');
  }
  const h = setup({ now: moment('2027-03-01T00:00:00'), settings: [
    ['R01-AC', '福森號第1梯次', '2027-01-05 00:00', ''], ['R01-AC', '福森號第1梯次', '', '']] });
  assert.equal(h.request('lookup').menuVariant, 'fusen'); h.state.tables.交通切換設定[0][2] = '不正確的欄位';
  assert.equal(h.request('lookup').menuVariant, 'fusen');
});

test('native manual midnight is an exact switch instant, unlike a date-only route ending', () => {
  const h = setup({ now: moment('2027-01-04T23:59:59'), settings: [
    ['R01-AC', '福森號第1梯次', new Date('2027-01-05T00:00:00+08:00'), '']] });
  assert.equal(h.request('lookup').menuVariant, 'fusen'); h.state.now += 1000;
  assert.equal(h.request('lookup').menuVariant, 'standard');
});

test('protected menu assignments exclude unsafe accounts and expose only menu synchronization data', () => {
  const h = setup({ employees: [employee('0001', 'R01-AC,R02'), employee('0002', 'R02'), employee('0003', 'R01-BD', '停用', '停用'),
    employee('0004', 'R02'), employee('0005', 'R02'), employee('0006', 'R02'), employee('0006', 'R02', '重複編號')],
    bindings: [binding(), binding(UID(2), '0002', '待審核'), binding(UID(3), '0003'), binding(UID(4), '0004'), binding(UID(44), '0004'),
      binding(UID(5), '0005'), binding(UID(5), '0005'), binding(UID(6), '0006'), binding('invalid-line-user', '9999')] });
  const result = h.request('menuAssignments');
  assert.equal(result.status, 'ok'); assert.equal(result.assignments.length, 1);
  assert.deepEqual(Object.keys(result.assignments[0]).sort(), ['lineUserId', 'menuVariant', 'revision']);
  assert.equal(result.assignments[0].lineUserId, SELF); assert.equal(result.assignments[0].menuVariant, 'fusen');
  assert.match(result.assignments[0].revision, /^[0-9a-f]{32}$/);
  assert.doesNotMatch(JSON.stringify(result), /HASH_MUST_STAY_PRIVATE|ORIGINAL_TIMESTAMP|fixture-secret|測試甲/);
  assert.equal(h.request('menuAssignments', { token: 'wrong' }).status, 'unauthorized');
});

test('menu synchronization caps batches, acknowledges only successful entries and requeues a changed transport menu', () => {
  const employees = Array.from({ length: 60 }, (_, i) => employee(`EMP${i}`, 'R01-AC,R02', `人員${i}`));
  const bindings = employees.map((row, i) => binding(UID(i + 1), row[0]));
  const h = setup({ employees, bindings, settings: [['R01-AC', '福森號第1梯次', '2027-01-04 12:00', '']] });
  const reads = h.state.reads;
  const first = h.request('menuAssignments'); assert.equal(first.assignments.length, 50);
  assert.equal(h.state.reads - reads, 4, 'read employee, binding, routes and settings once per batch');
  assert.ok(first.assignments.every(a => a.menuVariant === 'standard'));
  assert.equal(h.request('ackMenuAssignments', { assignments: first.assignments }).acknowledgedCount, 50);
  const remainder = h.request('menuAssignments'); assert.equal(remainder.assignments.length, 10);
  assert.equal(h.request('ackMenuAssignments', { assignments: remainder.assignments }).status, 'ok');
  assert.equal(h.request('menuAssignments').assignments.length, 0);
  h.state.tables.交通切換設定[1][2] = '2027-01-06 12:00';
  const changed = h.request('menuAssignments'); assert.equal(changed.assignments.length, 50);
  assert.ok(changed.assignments.every(a => a.menuVariant === 'fusen'));
  assert.notEqual(changed.assignments[0].revision, first.assignments[0].revision);
  assert.equal(h.state.writes, 0); assert.equal(h.state.propertyWrites, 2);
});

test('invalid or unacknowledged menu updates remain pending and acknowledgements take a short lock without opening Sheets', () => {
  const h = setup(), entry = h.request('menuAssignments').assignments[0];
  assert.equal(h.request('menuAssignments').assignments[0].revision, entry.revision);
  const opens = h.state.openCalls;
  for (const assignments of [[], [entry, entry], [{ lineUserId: SELF }], [{ ...entry, revision: 'bad' }], [{ ...entry, lineUserId: 'bad' }],
    Array.from({ length: 51 }, (_, i) => ({ lineUserId: UID(i + 1), revision: entry.revision }))]) {
    assert.equal(h.request('ackMenuAssignments', { assignments }).status, 'invalid_request');
  }
  assert.equal(h.state.openCalls, opens); assert.equal(h.state.propertyWrites, 0);
  h.options.lockBusy = true; assert.equal(h.request('ackMenuAssignments', { assignments: [entry] }).status, 'busy');
  assert.equal(h.state.propertyWrites, 0); h.options.lockBusy = false;
  assert.equal(h.request('ackMenuAssignments', { assignments: [entry] }).status, 'ok');
  assert.equal(h.state.openCalls, opens); assert.equal(h.state.held, false);
  assert.equal(h.request('menuAssignments').assignments.length, 0);
});
