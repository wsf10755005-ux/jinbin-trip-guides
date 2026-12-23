'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, 'apps-script/Code.gs'), 'utf8');
const TOKEN = 'fixture-secret';
const ADMIN = `U${'1'.repeat(32)}`, USER = `U${'2'.repeat(32)}`, SECOND_ADMIN = `U${'3'.repeat(32)}`;
const HEADERS = ['員工ID', '姓名', '路線ID', '驗證識別碼雜湊', '狀態', '房間號碼', '車次', '用餐座位', '部門', '管理權限', '第二天上午選擇'];
const BINDING_HEADERS = ['LINE使用者ID', '員工ID', '綁定時間', '狀態'];
const ROUTE_HEADERS = ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期', '桌次圖片網址'];
const DINING_HEADERS = ['人員識別碼', '路線ID', '桌號', '座位序號', '姓名', '飲食習慣'];

function employee(id, name, route = 'R01-AC', options = {}) {
  return [id, name, route, options.key || '', options.status || '啟用', options.room || '', options.vehicle || '',
    options.dining || '', options.department || '', options.role || '', ''];
}
const binding = (user, key) => [user, key, '2026/11/12 09:00:00', '已核准'];

class BlobMock {
  constructor(data, mime, name) {
    this.bytes = Buffer.isBuffer(data) ? Buffer.from(data) : Array.isArray(data)
      ? Buffer.from(data.map(value => value & 255)) : Buffer.from(String(data || ''), 'utf8');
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
    employee('0001', '管理者', 'R01-AC', { role: '管理員' }),
    employee('0002', '旅客甲'), employee('0003', '旅客乙'),
    employee('0004', '旅客丙', 'R02'), employee('0005', '旅客丁', 'R01-BD')
  ];
  const tables = {
    員工名單: [HEADERS, ...employees],
    LINE綁定: [BINDING_HEADERS, ...(options.bindings || [binding(ADMIN, '0001'), binding(USER, '0002')])],
    旅遊路線: [ROUTE_HEADERS,
      ['R01', '福森號全體', '高鐵', '', '', ''],
      ['R01-AC', '福森號第1梯次（AC）', '高鐵', '', '', options.image || ''],
      ['R01-BD', '福森號第2梯次（BD）', '高鐵', '', '', ''],
      ['R02', '台中南投', '遊覽車', '', '', '']],
    ...(options.tables || {})
  };
  if (options.dining) tables.用餐安排 = [DINING_HEADERS, ...options.dining];
  const state = { tables: structuredClone(tables), formulas: {}, cache: new Map(), held: false,
    writes: [], creations: [], deletions: [], extensions: [], flushes: 0, uuid: 0, failWrite: false, failOnceSheet: '', failWriteSequence: [] };
  Object.entries(state.tables).forEach(([name, rows]) => state.formulas[name] = rows.map(row => row.map(() => '')));
  const requireLock = () => assert.equal(state.held, true, 'all data mutations hold the script lock');
  function sheetFor(name) {
    if (!state.tables[name]) return null;
    return {
      name,
      getMaxRows() { return 1000 + state.extensions.filter(e => e.name === name).reduce((n, e) => n + e.count, 0); },
      insertRowsAfter(after, count) { requireLock(); state.extensions.push({ name, after, count }); },
      getLastRow() { return state.tables[name].length; },
      getLastColumn() { return Math.max(0, ...state.tables[name].map(row => row.length)); },
      getDataRange() {
        return {
          getValues() { return structuredClone(state.tables[name]); },
          getDisplayValues() { return state.tables[name].map(row => row.map(value => value == null ? '' : String(value))); },
          getFormulas() { return structuredClone(state.formulas[name]); }
        };
      },
      getRange(row, column, height = 1, width = 1) {
        return {
          getValues() { return Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => state.tables[name][row - 1 + r]?.[column - 1 + c] ?? '')); },
          getFormulas() { return Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => state.formulas[name][row - 1 + r]?.[column - 1 + c] || '')); },
          setValues(values) {
            requireLock();
            if (state.failWrite) throw new Error('fixture storage failure');
            if (state.failOnceSheet === name) { state.failOnceSheet = ''; throw new Error('fixture transient write failure'); }
            if (state.failWriteSequence[0] === name) { state.failWriteSequence.shift(); throw new Error('fixture ordered write failure'); }
            assert.equal(values.length, height);
            values.forEach((cells, r) => {
              assert.equal(cells.length, width);
              while (state.tables[name].length <= row - 1 + r) { state.tables[name].push([]); state.formulas[name].push([]); }
              cells.forEach((value, c) => {
                state.tables[name][row - 1 + r][column - 1 + c] = value;
                state.formulas[name][row - 1 + r][column - 1 + c] = typeof value === 'string' && value.startsWith('=') ? value : '';
              });
            });
            state.writes.push({ name, row, column, height, width, values: structuredClone(values) });
          }
        };
      }
    };
  }
  const spreadsheet = {
    getSheetByName: sheetFor,
    insertSheet(name) {
      requireLock(); assert.equal(state.tables[name], undefined);
      state.tables[name] = []; state.formulas[name] = []; state.creations.push(name); return sheetFor(name);
    },
    deleteSheet(sheet) { requireLock(); state.deletions.push(sheet.name); delete state.tables[sheet.name]; delete state.formulas[sheet.name]; }
  };
  const context = {
    Date,
    PropertiesService: { getScriptProperties() { return { getProperty() { return TOKEN; } }; } },
    CacheService: { getScriptCache() { return {
      get(key) { return state.cache.get(key) || null; },
      put(key, value, seconds) { assert.equal(seconds, 600); state.cache.set(key, value); },
      remove(key) { state.cache.delete(key); }
    }; } },
    SpreadsheetApp: { openById() { return spreadsheet; }, flush() { requireLock(); state.flushes++; } },
    LockService: { getScriptLock() { return {
      tryLock(ms) { assert.equal(ms, 4000); if (options.lockBusy || state.held) return false; state.held = true; return true; },
      releaseLock() { requireLock(); state.held = false; }
    }; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest(algorithm, value) { return Array.from(crypto.createHash(algorithm).update(value, 'utf8').digest()); },
      getUuid() { return `00000000-0000-4000-8000-${(++state.uuid).toString(16).padStart(12, '0')}`; },
      newBlob(data, mime, name) { return new BlobMock(data, mime, name); },
      base64Decode(value) { return Array.from(Buffer.from(value, 'base64')); },
      unzip(blob) {
        assert.equal(blob.getContentType(), 'application/zip', 'unzip receives a ZIP Blob');
        assert.match(blob.getName(), /\.zip$/i, 'in-memory extraction Blob uses a ZIP name');
        const central = blob.bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
        const entries = JSON.parse(blob.bytes.subarray(0, central).toString('utf8'));
        return entries.map(entry => new BlobMock(entry.content, 'application/xml', entry.name));
      },
      formatDate(value) { return value.toISOString().slice(0, 10); }
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput(text) { return { setMimeType() { return this; }, getContent() { return text; } }; } },
    console: { log() { throw new Error('must not log personal data'); }, error() { throw new Error('must not log personal data'); } }
  };
  vm.createContext(context); vm.runInContext(source, context, { filename: 'Code.gs' });
  const call = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ token: TOKEN, ...body }) } }).getContent());
  return { state, context, spreadsheet,
    request: (operation, fields = {}, lineUserId = ADMIN) => call({ action: 'roomAdmin', lineUserId, operation, ...fields }),
    portal: (lineUserId = USER, topic = '桌次') => call({ action: 'portal', lineUserId, topic }) };
}

function csvFields(csv, fileName = '桌次表.csv') {
  const bytes = Buffer.from(csv, 'utf8'); return { fileName, fileSize: bytes.length, fileBase64: bytes.toString('base64') };
}
function xlsxFields(entries) {
  const payload = Buffer.from(JSON.stringify(entries), 'utf8');
  const central = entries.map(entry => {
    const name = Buffer.from(entry.name), record = Buffer.alloc(46 + name.length);
    record.writeUInt32LE(0x02014b50); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6);
    record.writeUInt32LE(Buffer.byteLength(entry.content), 20); record.writeUInt32LE(Buffer.byteLength(entry.content), 24);
    record.writeUInt16LE(name.length, 28); name.copy(record, 46); return record;
  });
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(payload.length, 16);
  const bytes = Buffer.concat([payload, directory, end]);
  return { fileName: '原排版桌次.xlsx', fileSize: bytes.length, fileBase64: bytes.toString('base64') };
}
const xmlCell = (reference, value, style = '') => `<c r="${reference}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t>${value}</t></is></c>`;

function sheetXml(rows, styled = {}) {
  const column = n => { let result = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result; return result; };
  return '<worksheet><sheetData>' + rows.map((row, i) => '<row r="' + (i + 1) + '">' +
    row.map((value, j) => { const reference = column(j) + (i + 1); return xmlCell(reference, value, styled[reference] || ''); }).join('') +
    '</row>').join('') + '</sheetData></worksheet>';
}

function workbookFile(options = {}) {
  const roster = options.rosterRows || [
    ['new01', '新旅客甲', 'A+B', '1'], ['new02', '新旅客乙', 'A', '2'], ['new03', '新旅客丙', 'B', '']
  ];
  const sheets = [
    { name: '報名表', rows: [options.rosterHeaders || ['員工編號', '姓名', '參加方案', '梯次'], ...roster] },
    { name: '阿里山行程車次', rows: [['梯次', '福森號梯次1', '福森號梯次2'],
      ['人數', '1-1車', '2-1車'], ['1', options.fusenCarName || '新旅客甲', '新旅客乙']] },
    { name: '阿里山行程桌次', rows: [['日期', '1/4 午餐', '1/3 午餐'],
      ['桌次', '1', '1'], ['1', options.fusenDiningName || '新旅客甲', '新旅客乙']] },
    { name: options.citySheetName || '台中南投行程車次、午餐桌次', rows: [
      ['車次', '第一車', '備註', '第二車', '備註', '', '桌次', '1', '2'],
      ['人數', '第一車', '備註', '第二車', '備註', '', '人數', '1', '2'],
      ['1', '新旅客甲', '中途上車', '新旅客丙', '', '', '1', '新旅客丙', '新旅客甲']
    ], styled: { I3: '1' } }
  ];
  if (options.railSheetRows) sheets.push({ name: options.railSheetName || '高鐵車次', rows: options.railSheetRows });
  if (options.noRoster) sheets.shift();
  const entries = sheets.map((sheet, i) => ({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', content: sheetXml(sheet.rows, sheet.styled) }));
  entries.push({ name: 'xl/workbook.xml', content: '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheets.map((sheet, i) => '<sheet name="' + sheet.name + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' });
  entries.push({ name: 'xl/_rels/workbook.xml.rels', content: '<Relationships>' + sheets.map((_, i) =>
    '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>' });
  entries.push({ name: 'xl/styles.xml', content: '<styleSheet><fonts count="2"><font><color rgb="FF000000"/></font><font><color rgb="FF008000"/></font></fonts>' +
    '<fills count="1"><fill><patternFill patternType="none"/></fill></fills><cellXfs count="2"><xf fontId="0" fillId="0"/><xf fontId="1" fillId="0" applyFont="1"/></cellXfs></styleSheet>' });
  return xlsxFields(entries);
}

const onlyAdmin = () => [employee('0001', '管理者', 'R01-AC', { role: '管理員' })];
const existingRoster = () => [...onlyAdmin(), employee('new01', '新旅客甲', 'R01-AC,R02'),
  employee('new02', '新旅客乙', 'R01-BD'), employee('new03', '新旅客丙', 'R02')];
const contentRows = rows => rows.filter(row => row.some(Boolean));

test('a Taichung-only worksheet name assigns a dual-route participant to the city trip without ambiguity', () => {
  const h = harness({ employees: onlyAdmin() });
  const preview = h.request('previewFile', workbookFile({ citySheetName: '台中午餐桌次' }));
  assert.equal(preview.kind, 'workbook'); assert.equal(preview.status, 'preview'); assert.equal(preview.issueCount, 0);
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.equal(h.state.tables.用餐安排.filter(r => r[0] === 'new01' && r[1] === 'R02').length, 1);
  assert.equal(h.state.tables.用餐安排.filter(r => r[0] === 'new01' && r[1] === 'R01-AC').length, 1);
});

test('a metadata workbook previews every route without writes and one confirmation commits roster, dining and vehicles', () => {
  const h = harness({ employees: onlyAdmin() }), preview = h.request('previewFile', workbookFile());
  assert.equal(preview.status, 'preview'); assert.equal(preview.kind, 'workbook'); assert.equal(preview.canConfirm, true);
  assert.equal(h.state.writes.length, 0); assert.equal(h.state.creations.length, 0);
  assert.equal(h.state.tables.員工名單.length, 2); assert.equal(h.state.tables.用餐安排, undefined); assert.equal(h.state.tables.乘車安排, undefined);
  const result = h.request('confirm', { importId: preview.importId });
  assert.equal(result.status, 'ok'); assert.equal(result.kind, 'workbook');
  assert.equal(h.state.tables.員工名單.length, 5);
  assert.equal(h.state.tables.員工名單.find(row => row[0] === 'new01')[2], 'R01-AC,R02');
  assert.equal(h.state.tables.員工名單.filter(row => row[1] === '新旅客甲').length, 1);
  assert.deepEqual(contentRows(h.state.tables.用餐安排).slice(1).map(row => row.slice(0, 4)).sort(), [
    ['new01', 'R01-AC', '1', '1'], ['new01', 'R02', '2', '1'], ['new02', 'R01-BD', '1', '1'], ['new03', 'R02', '1', '1']
  ].sort());
  assert.equal(h.state.tables.用餐安排.find(row => row[0] === 'new01' && row[1] === 'R02')[5], '素食');
  assert.equal(h.state.tables.用餐安排.find(row => row[0] === 'new01' && row[1] === 'R01-AC')[5], '');
  assert.deepEqual(contentRows(h.state.tables.乘車安排).slice(1).map(row => row.slice(0, 3)).sort(), [
    ['new01', 'R01-AC', '1-1車'], ['new01', 'R02', '第一車'], ['new02', 'R01-BD', '2-1車'], ['new03', 'R02', '第二車']
  ].sort());
  const written = h.state.writes.length;
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.equal(h.state.writes.length, written); assert.equal(h.state.cache.size, 1);
});

test('unchanged roster still gives one workbook preview and repeated import does not duplicate any people or assignments', () => {
  const h = harness({ employees: existingRoster() }), file = workbookFile();
  for (let i = 0; i < 2; i++) {
    const preview = h.request('previewFile', file);
    assert.equal(preview.kind, 'workbook'); assert.equal(preview.status, 'preview');
    assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
    assert.equal(h.state.tables.員工名單.length, 5);
    assert.equal(contentRows(h.state.tables.用餐安排).length, 5); assert.equal(contentRows(h.state.tables.乘車安排).length, 5);
  }
});

test('workbook metadata with only auxiliary sheets also imports all three routes without selecting one', () => {
  const h = harness({ employees: existingRoster() }), preview = h.request('previewFile', workbookFile({ noRoster: true }));
  assert.equal(preview.kind, 'workbook'); assert.equal(preview.status, 'preview'); assert.equal(h.state.writes.length, 0);
  const before = structuredClone(h.state.tables.員工名單);
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.deepEqual(h.state.tables.員工名單, before);
  assert.equal(contentRows(h.state.tables.用餐安排).length, 5); assert.equal(contentRows(h.state.tables.乘車安排).length, 5);
});

test('canceling one workbook preview leaves all three live tables untouched and invalidates its confirmation', () => {
  const h = harness({ employees: onlyAdmin() }), before = structuredClone(h.state.tables);
  const preview = h.request('previewFile', workbookFile()), canceled = h.request('cancel', { importId: preview.importId });
  assert.equal(canceled.status, 'ok'); assert.equal(h.state.writes.length, 0); assert.equal(h.state.creations.length, 0);
  assert.deepEqual(h.state.tables, before); assert.equal(h.state.cache.size, 0);
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'expired');
});

test('a workbook import stays bound to its administrator and expiration, and rechecks administrator privileges', () => {
  const employees = [...onlyAdmin(), employee('admin2', '另一管理者', 'R02', { role: '管理員' })];
  const h = harness({ employees, bindings: [binding(ADMIN, '0001'), binding(SECOND_ADMIN, 'admin2')] });
  const preview = h.request('previewFile', workbookFile());
  assert.equal(h.request('confirm', { importId: preview.importId }, SECOND_ADMIN).status, 'expired'); assert.equal(h.state.writes.length, 0);
  assert.equal(h.request('cancel', { importId: preview.importId }, SECOND_ADMIN).status, 'expired'); assert.equal(h.state.writes.length, 0);
  h.state.tables.員工名單[1][9] = '';
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'forbidden'); assert.equal(h.state.writes.length, 0);
  const expired = harness({ employees: onlyAdmin() }), p = expired.request('previewFile', workbookFile());
  const key = 'TRIP_ROOM_IMPORT_V1_' + p.importId, cached = JSON.parse(expired.state.cache.get(key)); cached.expiresAt = Date.now() - 1;
  expired.state.cache.set(key, JSON.stringify(cached));
  assert.equal(expired.request('confirm', { importId: p.importId }).status, 'expired'); assert.equal(expired.state.writes.length, 0);
});

test('changes to existing people, seating, vehicle plans or route configuration make the entire workbook stale before any write', () => {
  const mutations = [
    h => h.state.tables.員工名單[2][5] = '外部房號',
    h => h.state.tables.用餐安排[1][2] = '外部桌號',
    h => h.state.tables.乘車安排[1][2] = '外部車次',
    h => h.state.tables.旅遊路線.splice(2, 1)
  ];
  for (const mutate of mutations) {
    const h = harness({ employees: existingRoster(), dining: [['new01', 'R01-AC', '舊桌', '1', '新旅客甲', '']],
      tables: { 乘車安排: [['人員識別碼', '路線ID', '車次', '姓名'], ['new01', 'R01-AC', '舊車', '新旅客甲']] } });
    const preview = h.request('previewFile', workbookFile()); assert.equal(preview.status, 'preview');
    mutate(h); const before = structuredClone(h.state.tables);
    assert.equal(h.request('confirm', { importId: preview.importId }).status, 'stale');
    assert.equal(h.state.writes.length, 0); assert.deepEqual(h.state.tables, before);
  }
});

test('unknown names, conflicting roster identities and duplicate names block all workbook writes instead of guessing', () => {
  const cases = [
    { options: { employees: onlyAdmin() }, file: workbookFile({ fusenDiningName: '不存在的旅客' }) },
    { options: { employees: onlyAdmin() }, file: workbookFile({ fusenCarName: '不存在的旅客' }) },
    { options: { employees: [...onlyAdmin(), employee('old01', '新旅客甲')] }, file: workbookFile() },
    { options: { employees: [...onlyAdmin(), employee('old01', '同名旅客', 'R01-AC'), employee('old02', '同名旅客', 'R02')] },
      file: workbookFile({ fusenDiningName: '同名旅客' }) },
    { options: { employees: onlyAdmin() }, file: workbookFile({ rosterRows: [['new01', '新旅客甲', 'A+B', '1'], ['錯誤員編!', '新旅客乙', 'A', '2'], ['new03', '新旅客丙', 'B', '']] }) }
  ];
  for (const { options, file } of cases) {
    const h = harness(options), before = structuredClone(h.state.tables), result = h.request('previewFile', file);
    assert.equal(result.kind, 'workbook'); assert.equal(result.status, 'ok'); assert.equal(result.canConfirm, false);
    assert.ok(result.issueCount > 0); assert.equal(result.importId, undefined);
    assert.equal(h.state.cache.size, 0); assert.equal(h.state.writes.length, 0); assert.deepEqual(h.state.tables, before);
  }
});

test('a transient later-table failure restores all earlier data and removes newly created plan tables', () => {
  const h = harness({ employees: onlyAdmin() }), before = structuredClone(h.state.tables);
  const preview = h.request('previewFile', workbookFile()); assert.equal(preview.status, 'preview');
  h.state.failOnceSheet = '乘車安排';
  const result = h.request('confirm', { importId: preview.importId });
  assert.equal(result.status, 'ok'); assert.equal(result.kind, 'workbook'); assert.equal(result.canConfirm, false);
  assert.equal(result.importFailed, true); assert.equal(result.restored, true); assert.match(result.summary, /匯入未完成.*已回復/);
  assert.equal(h.state.tables.用餐安排, undefined); assert.equal(h.state.tables.乘車安排, undefined);
  assert.deepEqual(contentRows(h.state.tables.員工名單), contentRows(before.員工名單));
  assert.ok(h.state.tables.員工名單.slice(before.員工名單.length).every(row => row.every(value => value === '')));
  assert.ok(h.state.formulas.員工名單.slice(before.員工名單.length).every(row => row.every(value => value === '')));
  assert.equal(h.state.cache.size, 0);
});

test('workbook roster writes preserve existing admin rights and unrelated extra columns and formulas', () => {
  const h = harness({ employees: onlyAdmin() });
  h.state.tables.員工名單[0].push('承辦備註', '計算欄'); h.state.formulas.員工名單[0].push('', '');
  h.state.tables.員工名單[1].push('保留這個備註', 2); h.state.formulas.員工名單[1].push('', '=1+1');
  const preview = h.request('previewFile', workbookFile()); assert.equal(preview.status, 'preview');
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  assert.equal(h.state.tables.員工名單[0][11], '承辦備註'); assert.equal(h.state.tables.員工名單[0][12], '計算欄');
  assert.equal(h.state.tables.員工名單[1][9], '管理員'); assert.equal(h.state.tables.員工名單[1][11], '保留這個備註');
  assert.equal(h.state.formulas.員工名單[1][12], '=1+1');
});

test('a later-table failure restores existing seating and vehicle plans as well as the employee data', () => {
  const h = harness({ employees: onlyAdmin(), dining: [['0001', 'R01-AC', '原桌', '1', '管理者', '']],
    tables: { 乘車安排: [['人員識別碼', '路線ID', '車次', '姓名'], ['0001', 'R01-AC', '原車', '管理者']] } });
  const before = structuredClone(h.state.tables), preview = h.request('previewFile', workbookFile());
  assert.equal(preview.status, 'preview'); h.state.failOnceSheet = '乘車安排';
  const result = h.request('confirm', { importId: preview.importId });
  assert.equal(result.status, 'ok'); assert.equal(result.importFailed, true); assert.equal(result.restored, true);
  assert.equal(result.canConfirm, false); assert.match(result.summary, /匯入未完成.*已回復/);
  for (const name of ['員工名單', '用餐安排', '乘車安排']) {
    assert.deepEqual(contentRows(h.state.tables[name]), contentRows(before[name]));
    assert.ok(h.state.tables[name].slice(before[name].length).every(row => row.every(value => value === '')));
    assert.ok(h.state.formulas[name].slice(before[name].length).every(row => row.every(value => value === '')));
  }
});

test('a failed restore warns that some data needs manual review and discards the confirmation payload', () => {
  const h = harness({ employees: onlyAdmin() }), preview = h.request('previewFile', workbookFile());
  assert.equal(preview.status, 'preview'); h.state.failWriteSequence = ['乘車安排', '員工名單'];
  const result = h.request('confirm', { importId: preview.importId });
  assert.equal(result.status, 'ok'); assert.equal(result.kind, 'workbook'); assert.equal(result.canConfirm, false);
  assert.equal(result.importFailed, true); assert.equal(result.restored, false);
  assert.match(result.summary, /匯入未完成/); assert.match(result.summary, /部分資料無法自動回復/); assert.match(result.summary, /聯絡管理人員核對/);
  assert.equal(h.state.tables.用餐安排, undefined); assert.equal(h.state.tables.乘車安排, undefined);
  // This deliberately failed employee rollback leaves real differences in
  // the mock; the response must never claim that the import succeeded.
  assert.ok(h.state.tables.員工名單.some(row => row[0] === 'new01'));
  assert.equal(h.state.cache.size, 0); assert.equal(h.request('confirm', { importId: preview.importId }).status, 'expired');
});

test('a changed cached workbook payload is rejected before it writes any live data', () => {
  for (const field of ['roster', 'dining', 'vehicle', 'diningRoutes', 'vehicleRoutes']) {
    const h = harness({ employees: onlyAdmin() }), preview = h.request('previewFile', workbookFile());
    assert.equal(preview.status, 'preview');
    const key = 'TRIP_ROOM_IMPORT_V1_' + preview.importId, saved = JSON.parse(h.state.cache.get(key));
    if (field === 'roster') saved.metadata.roster[0][5][0] = '修改過的名字';
    else if (field === 'dining' || field === 'vehicle') saved.metadata[field][0][0] = '錯誤的人員鍵';
    else saved.metadata[field].pop();
    h.state.cache.set(key, JSON.stringify(saved)); const before = structuredClone(h.state.tables);
    assert.equal(h.request('confirm', { importId: preview.importId }).status, 'invalid_request');
    assert.equal(h.state.writes.length, 0); assert.equal(h.state.creations.length, 0); assert.deepEqual(h.state.tables, before);
  }
});
