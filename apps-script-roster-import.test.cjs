'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, 'apps-script', 'Code.gs'), 'utf8');
const TOKEN = 'fixture-secret';
const ADMIN = `U${'1'.repeat(32)}`;
const OTHER = `U${'2'.repeat(32)}`;
const HEADERS = ['員工ID', '姓名', '路線ID', '驗證識別碼雜湊', '狀態', '房間號碼', '車次', '用餐座位', '部門', '管理權限', '第二天上午選擇'];
const BINDING_HEADERS = ['LINE使用者ID', '員工ID', '綁定時間', '狀態'];

function employee(id, name, route = 'R01', options = {}) {
  return [id, name, route, options.hash || `HASH-${id}`, options.status || '啟用', options.room || '',
    options.vehicle || '', options.dining || '', options.department || '原部門', options.role || '', options.morningChoice || ''];
}

function binding(line, id) {
  return [line, id, '2026/11/06 09:00:00', '已核准'];
}

class BlobMock {
  constructor(data, mime, name) {
    this.bytes = Buffer.isBuffer(data) ? Buffer.from(data) :
      Array.isArray(data) ? Buffer.from(data.map(value => value & 255)) : Buffer.from(String(data || ''), 'utf8');
    this.mime = mime || '';
    this.name = name || '';
  }
  getBytes() { return Array.from(this.bytes); }
  getContentType() { return this.mime; }
  getDataAsString() { return this.bytes.toString('utf8'); }
  getName() { return this.name; }
}

function harness(options = {}) {
  const employees = options.employees || [
    employee('0001', '管理者', 'R01', { role: '管理員' }),
    employee('365', '王少甫', 'R02', { room: '306', vehicle: '車1', dining: '桌5', department: '舊部門' })
  ];
  const tables = {
    員工名單: [options.headers || HEADERS, ...employees],
    LINE綁定: [BINDING_HEADERS, ...(options.bindings || [binding(ADMIN, '0001')])]
  };
  const formulas = {
    員工名單: tables.員工名單.map(() => Array(11).fill('')),
    LINE綁定: tables.LINE綁定.map(() => Array(4).fill(''))
  };
  for (const item of options.formulas || []) formulas.員工名單[item.row - 1][item.column - 1] = item.formula;
  const state = { tables: structuredClone(tables), formulas, cache: new Map(), held: false, writes: [], flushes: 0, uuid: 0 };

  function requireLock() { assert.equal(state.held, true, 'write must hold the script lock'); }
  function sheetFor(name) {
    if (!state.tables[name]) return null;
    return {
      getLastRow() { return state.tables[name].length; },
      getDataRange() {
        return {
          getValues() { return state.tables[name].map(row => [...row]); },
          getDisplayValues() { return state.tables[name].map(row => row.map(value => value == null ? '' : String(value))); }
        };
      },
      getRange(row, column, height = 1, width = 1) {
        return {
          getValues() {
            return Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) =>
              state.tables[name][row - 1 + r]?.[column - 1 + c] ?? ''));
          },
          getFormulas() {
            return Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) =>
              state.formulas[name][row - 1 + r]?.[column - 1 + c] || ''));
          },
          setValue(value) { this.setValues([[value]]); },
          setValues(values) {
            requireLock();
            assert.equal(values.length, height);
            values.forEach((cells, r) => {
              assert.equal(cells.length, width);
              cells.forEach((value, c) => {
                const rr = row - 1 + r, cc = column - 1 + c;
                while (state.tables[name].length <= rr) {
                  state.tables[name].push([]);
                  state.formulas[name].push([]);
                }
                while (state.formulas[name][rr].length <= cc) state.formulas[name][rr].push('');
                if (typeof value === 'string' && value.startsWith('=')) state.formulas[name][rr][cc] = value;
                else {
                  state.formulas[name][rr][cc] = '';
                  state.tables[name][rr][cc] = value;
                }
              });
            });
            state.writes.push({ name, row, column, height, width, values: structuredClone(values) });
          }
        };
      }
    };
  }

  const context = {
    Date,
    PropertiesService: { getScriptProperties() { return { getProperty() { return TOKEN; } }; } },
    CacheService: { getScriptCache() { return {
      get(key) { return state.cache.get(key) || null; },
      put(key, value, seconds) { assert.equal(seconds, 600); state.cache.set(key, value); },
      remove(key) { state.cache.delete(key); }
    }; } },
    SpreadsheetApp: {
      openById() { return { getSheetByName: sheetFor }; },
      flush() { requireLock(); state.flushes++; }
    },
    LockService: { getScriptLock() { return {
      tryLock() { if (options.lockBusy || state.held) return false; state.held = true; return true; },
      releaseLock() { requireLock(); state.held = false; }
    }; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest(algorithm, value) { return Array.from(crypto.createHash(algorithm).update(value, 'utf8').digest()); },
      getUuid() { state.uuid++; return `00000000-0000-4000-8000-${state.uuid.toString(16).padStart(12, '0')}`; },
      newBlob(data, mime, name) { return new BlobMock(data, mime, name); },
      base64Decode(value) { return Array.from(Buffer.from(value, 'base64')); },
      unzip(blob) {
        assert.equal(blob.getContentType(), 'application/zip', 'unzip receives a ZIP Blob');
        assert.match(blob.getName(), /\.zip$/i, 'in-memory extraction Blob uses a ZIP name');
        throw new Error('not used');
      },
      formatDate(value) { return value.toISOString().slice(0, 10); }
    },
    ContentService: {
      MimeType: { JSON: 'json' }, createTextOutput(text) { return {
        setMimeType() { return this; }, getContent() { return text; }
      }; }
    },
    console: { log() { throw new Error('must not log data'); }, error() { throw new Error('must not log data'); } }
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'Code.gs' });

  function request(operation, fields = {}, lineUserId = ADMIN) {
    const body = { token: TOKEN, action: 'roomAdmin', lineUserId, operation, ...fields };
    return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  }
  return { state, request, context };
}

function csvFields(csv, name = '員旅報名確認.csv') {
  const bytes = Buffer.from(csv, 'utf8');
  return { fileName: name, fileSize: bytes.length, fileBase64: bytes.toString('base64') };
}

function actualFormatRows(rows) {
  return [',,,,報名表,,,,', ',,,,,報名,,,',
    '項次,部門,員工編號,眷屬,姓名,"參加\n(A or B)",不參加,頂湖廠搭乘接駁車,備註', ...rows].join('\r\n');
}

test('travel-agency roster maps A/B, imports dependants, skips nonparticipants, then preserves protected columns', () => {
  const h = harness();
  const csv = actualFormatRows([
    '1,保固部,365,,王少甫,A,,,,',
    '2,保固部,777,,新進員工,B,,,,',
    '3,,,1,眷屬甲,A,,,,',
    '4,其他部,888,,未參加者,,1,,,'
  ]);
  const preview = h.request('previewFile', csvFields(csv));
  assert.equal(preview.status, 'preview');
  assert.equal(preview.kind, 'roster');
  assert.deepEqual(preview.counts, { new: 2, updated: 1, unchanged: 0, conflict: 0 });
  assert.match(preview.summary, /略過不參加 1 人/);
  const before = structuredClone(h.state.tables.員工名單[2]);
  const result = h.request('confirm', { importId: preview.importId });
  assert.equal(result.status, 'ok');
  assert.equal(result.kind, 'roster');
  const existing = h.state.tables.員工名單[2];
  assert.equal(existing[2], 'R01');
  assert.equal(existing[8], '保固部');
  assert.equal(existing[3], before[3]);
  assert.equal(existing[5], '306');
  assert.equal(existing[6], '車1');
  assert.equal(existing[7], '桌5');
  assert.equal(existing[9], before[9]);
  assert.deepEqual(h.state.tables.員工名單.find(row => row[0] === '777').slice(0, 11),
    ['777', '新進員工', 'R02', '', '啟用', '', '', '', '保固部', '', '']);
  const dependent = h.state.tables.員工名單.find(row => row[1] === '眷屬甲');
  assert.equal(dependent[0], '');
  assert.match(dependent[3], /^DEP-[0-9a-f]{32}$/);
  assert.equal(dependent[2], 'R01');
  assert.equal(dependent[8], '');
  assert.equal(h.state.tables.員工名單[0][11], '同行員工ID');
  assert.equal(dependent[11], '777');
});

test('same employee ID appearing in A and B is merged as a dual-route participant', () => {
  const h = harness();
  const csv = actualFormatRows(['1,保固部,365,,王少甫,A,,,,', '2,保固部,365,,王少甫,B,,,,']);
  const preview = h.request('previewFile', csvFields(csv));
  assert.equal(preview.status, 'preview');
  assert.equal(preview.kind, 'roster');
  assert.deepEqual(preview.counts, { new: 0, updated: 1, unchanged: 0, conflict: 0 });
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.equal(h.state.tables.員工名單[2][2], 'R01,R02');
});

test('two supplied Fusen batches import canonically while A/B main schemes remain distinct', () => {
  for (const combo of ['AC', 'BD']) {
    const h = harness();
    const preview = h.request('previewFile', csvFields('員工ID,姓名,參加方案,福森號組合\n777,新進員工,A,' + combo));
    assert.equal(preview.status, 'preview');
    assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
    assert.equal(h.state.tables.員工名單.at(-1)[2], 'R01-' + combo);
    for (const direct of [combo, 'R01-' + combo]) {
      assert.equal(h.context.tripRosterRoute_(direct + '+B'), 'R01-' + combo + ',R02');
    }
  }
});

test('A+B dependant receives a combo supplied on the B row and keeps both memberships', () => {
  const h = harness();
  const preview = h.request('previewFile', csvFields('員工ID,姓名,眷屬,參加方案,福森號組合\n,眷屬乙,1,A,\n,眷屬乙,1,B,BD'));
  assert.equal(preview.status, 'preview');
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  const row = h.state.tables.員工名單.at(-1);
  assert.equal(row[0], ''); assert.match(row[3], /^DEP-/);
  assert.equal(row[2], 'R01-BD,R02');
});

test('Chinese itinerary names resolve to the two Fusen batches and Taichung Nantou', () => {
  const h = harness();
  const first = ['福森號A(第一梯次)', '福森號A（第1梯次）', '福森號第1梯次', '福森號第一梯次',
    '福森號A', '福森號AC', '福勝號A(第一梯次)', '福勝號第１梯次'];
  const second = ['福森號B(第二梯次)', '福森號B（第2梯次）', '福森號第2梯次', '福森號第二梯次',
    '福森號B', '福森號BD', '福勝號B(第二梯次)', '福勝號第２梯次'];
  for (const text of first) assert.equal(h.context.tripRosterRoute_(text), 'R01-AC', text);
  for (const text of second) assert.equal(h.context.tripRosterRoute_(text), 'R01-BD', text);
  for (const text of ['台中南投', '南投台中', '台中南投三天兩夜']) {
    assert.equal(h.context.tripRosterRoute_(text), 'R02', text);
  }
  assert.equal(h.context.tripRosterRoute_('福森號'), 'R01');
  assert.equal(h.context.tripRosterRoute_('福勝號'), 'R01');
  assert.equal(h.context.tripRosterRoute_('福森號A(第一梯次)+台中南投'), 'R01-AC,R02');
  assert.equal(h.context.tripRosterRoute_('南投台中，福森號B（第二梯次）'), 'R01-BD,R02');
  assert.equal(h.context.tripRosterFusenCombo_('福森號A（第一梯次）'), 'AC');
  assert.equal(h.context.tripRosterFusenCombo_('福勝號B（第二梯次）'), 'BD');
});

test('Chinese route names import without a separate combination column and retain the R02 choice', () => {
  const h = harness();
  const preview = h.request('previewFile', csvFields('員工編號,姓名,參加方案,第二天上午選擇\n' +
    '777,新進員工,福勝號A(第一梯次)+台中南投,水蛙頭步道'));
  assert.equal(preview.status, 'preview');
  assert.equal(preview.counts.conflict, 0);
  assert.equal(h.state.writes.length, 0, 'preview must not write employee data');
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  const row = h.state.tables.員工名單.at(-1);
  assert.equal(row[2], 'R01-AC,R02');
  assert.equal(row[10], '水蛙頭步道');
});

test('numbered batch headers and values import scheme A without exposing legacy combination codes', () => {
  for (const header of ['梯次', '福森號梯次']) {
    for (const [value, expected] of [
      ['1', 'R01-AC'], ['2', 'R01-BD'], ['梯次1', 'R01-AC'], ['梯次2', 'R01-BD'],
      ['第1梯次', 'R01-AC'], ['第2梯次', 'R01-BD'], ['第一梯次', 'R01-AC'], ['第二梯次', 'R01-BD'],
      ['第１梯次', 'R01-AC'], ['梯次２', 'R01-BD']
    ]) {
      const h = harness();
      const preview = h.request('previewFile', csvFields('員工編號,姓名,參加方案,' + header + '\n777,新進員工,A,' + value));
      assert.equal(preview.status, 'preview', `${header} ${value}`);
      assert.equal(preview.counts.conflict, 0);
      assert.equal(h.state.writes.length, 0);
      assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
      assert.equal(h.state.tables.員工名單.at(-1)[2], expected);
    }
  }
});

test('A+B uses numbered batch and retains both memberships and the R02 morning choice', () => {
  const h = harness();
  const preview = h.request('previewFile', csvFields('員工編號,姓名,參加方案,梯次,第二天上午選擇\n' +
    '777,新進員工,A+B,2,飯店設施'));
  assert.equal(preview.status, 'preview');
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  const row = h.state.tables.員工名單.at(-1);
  assert.equal(row[2], 'R01-BD,R02');
  assert.equal(row[10], '飯店設施');
});

test('numbered batches reject invalid values, R02-only labels, and contradictory named itineraries', () => {
  for (const [scheme, batch, reason] of [
    ['A', '3', 'invalid_fusen_combo'], ['A', '第一梯次候補', 'invalid_fusen_combo'],
    ['台中南投', '1', 'fusen_combo_not_applicable'], ['B', '2', 'fusen_combo_not_applicable'],
    ['福森號第1梯次', '2', 'conflicting_fusen_combo'], ['福森號第二梯次', '1', 'conflicting_fusen_combo']
  ]) {
    const h = harness();
    const preview = h.request('previewFile', csvFields('員工編號,姓名,參加方案,梯次\n777,新進員工,' + scheme + ',' + batch));
    assert.equal(preview.status, 'no_rows', `${scheme} ${batch}`);
    assert.equal(preview.issues[0].reason, reason);
    assert.equal(h.state.writes.length, 0);
    assert.doesNotMatch(preview.summary, /AC|BD|組合/);
  }
});

test('numbered batch blanks keep unclassified new people pending and preserve existing assignments', () => {
  const h = harness({ employees: [employee('0001', '管理者', 'R01', { role: '管理員' }),
    employee('365', '王少甫', 'R01-BD')] });
  const preview = h.request('previewFile', csvFields('員工編號,姓名,參加方案,梯次\n365,王少甫,A,\n777,新進員工,A,'));
  assert.equal(preview.status, 'preview');
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.equal(h.state.tables.員工名單[2][2], 'R01-BD');
  assert.equal(h.state.tables.員工名單.at(-1)[2], 'R01');
});

test('qualified Chinese batch names support 梯次1 and 梯次2 and keep legacy input compatibility', () => {
  const h = harness();
  assert.equal(h.context.tripRosterRoute_('福森號梯次1'), 'R01-AC');
  assert.equal(h.context.tripRosterRoute_('福勝號梯次２'), 'R01-BD');
  assert.equal(h.context.tripRosterRoute_('福森號A梯次2'), '');
  assert.equal(h.context.tripRosterFusenCombo_(1), 'AC');
  assert.equal(h.context.tripRosterFusenCombo_(2), 'BD');
  assert.equal(h.context.tripRosterFusenCombo_('AC'), 'AC');
  assert.equal(h.context.tripRosterFusenCombo_('BD'), 'BD');
});

test('contradictory Chinese batch labels, unknown suffixes, and explicit combo conflicts are rejected', () => {
  const h = harness();
  for (const text of ['福森號A(第二梯次)', '福森號B(第一梯次)', '福森號AC第2梯次',
    '福勝號BD第一梯次', '福森號AD', '福森號BC', '福森號C', '福森號第三梯次',
    '福森號第1梯次候補', '台中南投候補', '台中南投福森號A', '福森號A+福森號B']) {
    assert.equal(h.context.tripRosterRoute_(text), '', text);
  }
  for (const text of ['福森號A(第二梯次)', '台中南投', '福森號', '第一梯次候補']) {
    assert.equal(h.context.tripRosterFusenCombo_(text), null, text);
  }
  for (const rows of ['777,新進員工,福森號第一梯次,BD',
    '777,新進員工,福森號B(第二梯次),AC', '777,新進員工,台中南投,AC',
    '777,新進員工,福勝號A(第二梯次),']) {
    const run = harness();
    const preview = run.request('previewFile', csvFields('員工編號,姓名,參加方案,福森號組合\n' + rows));
    assert.equal(preview.status, 'no_rows', rows);
    assert.equal(preview.issueCount, 1, rows);
    assert.equal(run.state.writes.length, 0, rows);
  }
});

test('a later unclassified A roster preserves an already assigned Fusen combination', () => {
  const h = harness({ employees: [employee('0001', '管理者', 'R01', { role: '管理員' }),
    employee('365', '王少甫', 'R01-BD', { department: '保固部' })] });
  const preview = h.request('previewFile', csvFields('員工ID,姓名,參加方案,部門\n365,王少甫,A,保固部'));
  assert.equal(preview.status, 'no_rows');
  assert.equal(preview.counts.unchanged, 1);
  assert.equal(h.state.tables.員工名單[2][2], 'R01-BD');
});

test('invalid or conflicting Fusen assignments fail preview instead of choosing a route', () => {
  for (const rows of [
    '777,新進員工,A,AB',
    '777,新進員工,A,AD',
    '777,新進員工,A,BC',
    '777,新進員工,R01-AD,',
    '777,新進員工,R01-BC,',
    '777,新進員工,A,AB\n777,新進員工,B,',
    '777,新進員工,B,AC',
    '777,新進員工,A,AC\n777,新進員工,B,BD',
    '777,新進員工,R01-AC,BD',
    '777,新進員工,AC+BD,'
  ]) {
    const h = harness();
    const preview = h.request('previewFile', csvFields('員工ID,姓名,參加方案,福森號組合\n' + rows));
    assert.equal(preview.status, 'no_rows');
    assert.ok(preview.issueCount > 0);
    assert.equal(h.state.writes.length, 0);
  }
});

test('R02 morning choice imports for employees and dual-route dependants', () => {
  const h = harness();
  const csv = '部門,員工編號,眷屬,姓名,參加方案,第二天10:00前選擇\n' +
    '保固部,365,,王少甫,B,飯店設施\n' +
    ',,1,眷屬乙,A,\n' +
    ',,1,眷屬乙,B,水蛙頭步道';
  const preview = h.request('previewFile', csvFields(csv));
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.counts, { new: 1, updated: 1, unchanged: 0, conflict: 0 });
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.equal(h.state.tables.員工名單[2][10], '飯店設施');
  const dependent = h.state.tables.員工名單.find(row => row[1] === '眷屬乙');
  assert.equal(dependent[2], 'R01,R02');
  assert.equal(dependent[10], '水蛙頭步道');
  assert.equal(dependent[0], '');
  assert.equal(dependent[8], '');
});

test('invalid, R01-only, or conflicting morning choices are rejected without guessing', () => {
  for (const csv of [
    '員工編號,姓名,參加方案,第二天上午選擇\n777,新進員工,B,自由活動',
    '員工編號,姓名,參加方案,第二天上午選擇\n777,新進員工,A,飯店設施',
    '員工編號,姓名,參加方案,第二天上午選擇\n777,新進員工,A,飯店設施\n777,新進員工,B,水蛙頭步道'
  ]) {
    const h = harness();
    const preview = h.request('previewFile', csvFields(csv));
    assert.equal(preview.status, 'no_rows');
    assert.equal(preview.counts.conflict, 1);
    assert.equal(h.state.writes.length, 0);
  }
});

test('blank morning choice in a later roster preserves the existing R02 choice', () => {
  const h = harness({ employees: [
    employee('0001', '管理者', 'R01', { role: '管理員' }),
    employee('365', '王少甫', 'R02', { department: '保固部', morningChoice: '飯店設施' })
  ] });
  const preview = h.request('previewFile', csvFields('員工編號,姓名,參加方案,部門,第二天上午選擇\n365,王少甫,B,保固部,'));
  assert.equal(preview.status, 'no_rows');
  assert.equal(preview.counts.unchanged, 1);
  assert.equal(h.state.tables.員工名單[2][10], '飯店設施');
});

test('ID/name mismatches and a new ID reusing an existing name are rejected', () => {
  const h = harness();
  const csv = actualFormatRows(['1,保固部,365,,別人,A,,,,', '2,保固部,999,,王少甫,B,,,,']);
  const preview = h.request('previewFile', csvFields(csv));
  assert.equal(preview.status, 'no_rows');
  assert.deepEqual(new Set(preview.issues.map(issue => issue.reason)),
    new Set(['identity_mismatch', 'name_exists_with_different_id']));
  assert.equal(h.state.writes.length, 0);
});

test('participant import activates existing employee and preserves blank optional fields', () => {
  const h = harness({ employees: [
    employee('0001', '管理者', 'R01', { role: '管理員' }),
    employee('365', '王少甫', 'R01', { status: '停用', room: '306', vehicle: '車1', dining: '桌5', department: '保固部' })
  ] });
  const preview = h.request('previewFile', csvFields(actualFormatRows(['1,,365,,王少甫,B,,,,'])));
  assert.equal(preview.counts.updated, 1);
  h.request('confirm', { importId: preview.importId });
  assert.deepEqual(h.state.tables.員工名單[2],
    ['365', '王少甫', 'R02', 'HASH-365', '啟用', '306', '車1', '桌5', '保固部', '', '']);
});

test('direct database columns can be imported without accepting unrelated registration columns', () => {
  const h = harness();
  const csv = '員工編號,姓名,參加方案,部門,狀態,房間號碼,車次,用餐座位,特殊需求\n' +
    '777,新進員工,A,新部門,啟用,501,第一車,第8桌,不要匯入';
  const preview = h.request('previewFile', csvFields(csv));
  assert.equal(preview.counts.new, 1);
  h.request('confirm', { importId: preview.importId });
  assert.deepEqual(h.state.tables.員工名單.at(-1),
    ['777', '新進員工', 'R01', '', '啟用', '501', '第一車', '第8桌', '新部門', '', '']);
});

test('bare seat columns are not mistaken for dining assignments', () => {
  const h = harness();
  const csv = '員工編號,姓名,參加方案,部門,座位\n777,新進員工,A,新部門,7A';
  const preview = h.request('previewFile', csvFields(csv));
  assert.equal(preview.counts.new, 1);
  h.request('confirm', { importId: preview.importId });
  assert.deepEqual(h.state.tables.員工名單.at(-1),
    ['777', '新進員工', 'R01', '', '啟用', '', '', '', '新部門', '', '']);
});

test('confirmation writes only changed existing rows, not the full employee table', () => {
  const h = harness({ employees: [
    employee('0001', '管理者', 'R01', { role: '管理員' }),
    employee('111', '未修改員工', 'R01', { room: '401', department: '原部門' }),
    employee('365', '王少甫', 'R02', { room: '306', department: '舊部門' })
  ] });
  const untouched = structuredClone(h.state.tables.員工名單[2]);
  const preview = h.request('previewFile', csvFields(actualFormatRows(['1,保固部,365,,王少甫,A,,,,'])));
  assert.equal(preview.counts.updated, 1);
  h.request('confirm', { importId: preview.importId });
  assert.deepEqual(h.state.tables.員工名單[2], untouched);
  assert.deepEqual(h.state.writes.map(write => [write.row, write.height, write.column, write.width]),
    [[4, 1, 3, 2], [4, 1, 5, 5], [4, 1, 11, 1]]);
});

test('confirmation is stale when an existing row changes or a new ID appears after preview', () => {
  const update = harness();
  const p1 = update.request('previewFile', csvFields(actualFormatRows(['1,保固部,365,,王少甫,A,,,'])));
  update.state.tables.員工名單[2][8] = '其他人剛修改';
  assert.equal(update.request('confirm', { importId: p1.importId }).status, 'stale');
  assert.equal(update.state.writes.length, 0);

  const addition = harness();
  const p2 = addition.request('previewFile', csvFields(actualFormatRows(['1,保固部,777,,新進員工,B,,,'])));
  addition.state.tables.員工名單.push(employee('777', '另一人'));
  addition.state.formulas.員工名單.push(Array(11).fill(''));
  assert.equal(addition.request('confirm', { importId: p2.importId }).status, 'stale');
  assert.equal(addition.state.writes.length, 0);
});

test('roster preview remains bound to the creating administrator and cancel is specific', () => {
  const h = harness({
    employees: [employee('0001', '管理者一', 'R01', { role: '管理員' }),
      employee('0002', '管理者二', 'R01', { role: '管理員' })],
    bindings: [binding(ADMIN, '0001'), binding(OTHER, '0002')]
  });
  const preview = h.request('previewFile', csvFields(actualFormatRows(['1,保固部,777,,新進員工,B,,,'])));
  assert.equal(h.request('confirm', { importId: preview.importId }, OTHER).status, 'expired');
  const cancelled = h.request('cancel', { importId: preview.importId });
  assert.equal(cancelled.kind, 'roster');
  assert.match(cancelled.summary, /員工名單沒有寫入/);
  assert.equal(h.state.writes.length, 0);
});

test('a formula in a field that would change blocks that employee only', () => {
  const h = harness({ formulas: [{ row: 3, column: 3, formula: '=IF(A3="","",C3)' }] });
  const preview = h.request('previewFile', csvFields(actualFormatRows([
    '1,保固部,365,,王少甫,A,,,,', '2,保固部,777,,新進員工,B,,,,'
  ])));
  assert.equal(preview.counts.new, 1);
  assert.equal(preview.counts.updated, 0);
  assert.equal(preview.counts.conflict, 1);
  assert.equal(preview.issues[0].reason, 'protected_formula');
});

test('zero padding changes update the exact same employee while keeping the binding key and admin role', () => {
  for (const [existingId, incomingId] of [['365', '0365'], ['0365', '365']]) {
    const h = harness({ employees: [employee('0001', '管理者', 'R01', { role: '管理員' }),
      employee(existingId, '測試旅客', 'R02', { role: '管理員', department: '原部門' })],
      bindings: [binding(ADMIN, '0001'), binding(OTHER, existingId)] });
    const beforeBindings = structuredClone(h.state.tables.LINE綁定);
    const p = h.request('previewFile', csvFields('員工編號,姓名,參加方案,部門\n' + incomingId + ',測試旅客,B,新部門'));
    assert.equal(p.status, 'preview'); assert.equal(p.counts.new, 0); assert.equal(p.counts.updated, 1); assert.equal(p.issueCount, 0);
    assert.equal(h.request('confirm', { importId: p.importId }).status, 'ok');
    assert.equal(h.state.tables.員工名單.length, 3); assert.equal(h.state.tables.員工名單[2][0], existingId);
    assert.equal(h.state.tables.員工名單[2][8], '新部門'); assert.equal(h.state.tables.員工名單[2][9], '管理員');
    assert.deepEqual(h.state.tables.LINE綁定, beforeBindings);
  }
});

test('a genuinely different ID cannot replace an employee by name alone, and a new name never changes the old record', () => {
  for (const [incomingId, incomingName] of [['366', '測試旅客'], ['0365', '另一旅客'], ['A365', '測試旅客']]) {
    const h = harness({ employees: [employee('0001', '管理者', 'R01', { role: '管理員' }), employee('365', '測試旅客', 'R02')] });
    const p = h.request('previewFile', csvFields('員工編號,姓名,參加方案\n' + incomingId + ',' + incomingName + ',B'));
    if (incomingName === '測試旅客') { assert.equal(p.status, 'no_rows'); assert.equal(p.issueCount, 1); }
    assert.equal(h.state.tables.員工名單[2][0], '365'); assert.equal(h.state.tables.員工名單[2][1], '測試旅客');
    assert.equal(h.state.writes.length, 0);
  }
});

