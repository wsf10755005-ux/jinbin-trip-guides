'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
function fixture(file, names) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const context = { require, __dirname, Buffer, structuredClone, console };
  vm.createContext(context);
  vm.runInContext(source.slice(0, source.indexOf('\ntest(')) + '\nglobalThis.fixture = {' + names + '};', context);
  return context.fixture;
}
const roster = fixture('apps-script-roster-import.test.cjs', 'harness,employee,csvFields,actualFormatRows');
const workbook = fixture('apps-script-workbook-import.test.cjs', 'harness,employee,workbookFile,onlyAdmin');
const depKey = name => 'DEP-' + crypto.createHash('sha256').update('dependent|' + name).digest('hex').slice(0, 32);
const dependant = (name, route = 'R01-AC') => {
  const row = roster.employee('', name, route, { hash: depKey(name) }); row[8] = ''; return row;
};
const admin = () => roster.employee('0001', '管理者', 'R01-AC', { role: '管理員' });
function importCsv(h, csv) {
  const preview = h.request('previewFile', roster.csvFields(csv));
  assert.equal(preview.status, 'preview', JSON.stringify(preview));
  assert.equal(h.request('confirm', { importId: preview.importId }).status, 'ok');
  return preview;
}
const get = (h, name) => h.state.tables.員工名單.find(row => row[1] === name);

test('a blank-ID family is inferred from source order and remains attached to its owner after a tail append', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('349', '張德安', 'R01-AC'), dependant('舊家屬甲'),
    roster.employee('655', '孟祥瑞', 'R01-AC'), dependant('舊家屬乙')] });
  const bindings = structuredClone(h.state.tables.LINE綁定);
  importCsv(h, '員工ID,姓名,路線ID\n349,張德安,R01-AC\n,楊岱霓,R01-AC');
  assert.equal(h.state.tables.員工名單[0][11], '同行員工ID');
  assert.equal(get(h, '舊家屬甲')[11], '349');
  assert.equal(get(h, '舊家屬乙')[11], '655');
  assert.equal(get(h, '楊岱霓')[11], '349');
  assert.equal(h.state.tables.員工名單.at(-1)[1], '楊岱霓');
  assert.equal(get(h, '楊岱霓')[0], '');
  assert.deepEqual(h.state.tables.LINE綁定, bindings);
});

test('multiple companions belong to one employee and a later group starts with its own ID', () => {
  const h = roster.harness();
  importCsv(h, '員工ID,姓名,路線ID\n57,李進松,R01-AC\n,李哲言,R01-AC\n,李哲昀,R01-AC\n655,孟祥瑞,R01-AC\n,蔡雅惠,R01-AC');
  assert.equal(get(h, '李哲言')[11], '57');
  assert.equal(get(h, '李哲昀')[11], '57');
  assert.equal(get(h, '蔡雅惠')[11], '655');
});

test('a repeated source roster does not move the appended family, duplicate a column, or lose the saved owner', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('57', '主人甲', 'R01-AC'),
    roster.employee('655', '最後員工', 'R01-AC')] });
  const csv = '員工ID,姓名,路線ID\n57,主人甲,R01-AC\n,家屬甲,R01-AC';
  const first = importCsv(h, csv);
  assert.match(first.summary, /同行家屬關係：1 人/);
  const before = structuredClone(h.state.tables.員工名單), writes = h.state.writes.length;
  const again = h.request('previewFile', roster.csvFields(csv));
  assert.equal(again.status, 'no_rows'); assert.equal(again.canConfirm, undefined);
  assert.equal(JSON.stringify(h.state.tables.員工名單), JSON.stringify(before)); assert.equal(h.state.writes.length, writes);
  assert.equal(get(h, '家屬甲')[11], '57');
  assert.equal(h.state.tables.員工名單[0].filter(value => value === '同行員工ID').length, 1);
});

test('owner inference resets per worksheet, after blank rows and after invalid or stopped employees', () => {
  const h = roster.harness(), c = h.context;
  const parsed = c.tripRosterCandidatesFromTables_([
    [['員工ID', '姓名', '路線ID', '眷屬', '狀態'], ['57', '主人甲', 'R01-AC', '', ''], ['', '家屬甲', 'R01-AC', '', ''],
      ['', '', '', '', ''], ['', '獨立家屬', 'R01-AC', '1', ''], ['bad!', '壞員編', 'R01-AC', '', ''], ['', '壞列後家屬', 'R01-AC', '1', ''],
      ['655', '停用主人', 'R01-AC', '', '停用'], ['', '停用後家屬', 'R01-AC', '1', '']],
    [['員工ID', '姓名', '路線ID', '眷屬'], ['', '另一頁家屬', 'R01-AC', '1']]
  ]);
  assert.equal(parsed.candidates.find(row => row.name === '家屬甲').ownerEmployeeId, '57');
  for (const name of ['獨立家屬', '壞列後家屬', '停用後家屬', '另一頁家屬']) {
    assert.equal(parsed.candidates.find(row => row.name === name).ownerEmployeeId, '');
  }
  assert.ok(parsed.issues.some(row => row.reason === 'invalid_employee_id'));
});

test('a family row at the top without an explicit marker or owner is rejected rather than guessed', () => {
  const h = roster.harness();
  const parsed = h.context.tripRosterCandidatesFromTables_([[['員工ID', '姓名', '路線ID'], ['', '孤兒列', 'R01-AC']]]);
  assert.equal(parsed.candidates.length, 0);
  assert.equal(parsed.issues[0].reason, 'missing_employee_id');
});

test('one companion with two different owners is rejected before any roster mutation', () => {
  const h = roster.harness();
  const parsed = h.context.tripRosterCandidatesFromTables_([
    [['員工ID', '姓名', '路線ID'], ['57', '主人甲', 'R01-AC'], ['', '同一家屬', 'R01-AC']],
    [['員工ID', '姓名', '路線ID'], ['655', '主人乙', 'R02'], ['', '同一家屬', 'R02']]
  ]);
  assert.ok(parsed.issues.some(row => row.reason === 'conflicting_file_data'));
  assert.equal(parsed.candidates.filter(row => row.name === '同一家屬').length, 0);
  assert.equal(h.state.writes.length, 0);
});

test('an explicit corrected relationship can update only ownership while keeping identities and row order', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('57', '主人甲', 'R01-AC'),
    roster.employee('655', '主人乙', 'R01-AC'), dependant('家屬甲')] });
  h.state.tables.員工名單[0].push('同行員工ID');
  h.state.tables.員工名單.forEach((row, index) => { if (index) row[11] = row[1] === '家屬甲' ? '655' : ''; });
  const before = structuredClone(h.state.tables.員工名單), bindingBefore = structuredClone(h.state.tables.LINE綁定);
  const p = importCsv(h, '員工ID,姓名,路線ID,眷屬,同行員工ID\n,家屬甲,R01-AC,1,57');
  assert.equal(p.updatedCount, 1);
  assert.equal(get(h, '家屬甲')[11], '57');
  h.state.tables.員工名單.forEach((row, index) => assert.deepEqual(row.slice(0, 11), before[index].slice(0, 11)));
  assert.deepEqual(h.state.tables.LINE綁定, bindingBefore);
});

test('owner IDs match the stable zero-padded employee key and invalid owners block confirmation', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('00057', '主人甲', 'R01-AC')] });
  importCsv(h, '員工ID,姓名,路線ID\n57,主人甲,R01-AC\n,家屬甲,R01-AC');
  assert.equal(get(h, '家屬甲')[11], '00057');
  for (const owner of ['999', 'DEP-abc', 'bad!']) {
    const x = roster.harness();
    const p = x.request('previewFile', roster.csvFields('員工ID,姓名,路線ID,眷屬,同行員工ID\n,家屬甲,R01-AC,1,' + owner));
    assert.notEqual(p.canConfirm, true);
    assert.equal(x.state.writes.length, 0);
  }
});

test('an unchanged legacy roster can migrate relationships alone without changing existing participant columns', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('57', '主人甲', 'R01-AC'), dependant('家屬甲')] });
  const before = structuredClone(h.state.tables.員工名單);
  const p = importCsv(h, '員工ID,姓名,路線ID\n57,主人甲,R01-AC\n,家屬甲,R01-AC');
  assert.equal(p.updatedCount, 0); assert.equal(p.newCount, 0);
  assert.equal(get(h, '家屬甲')[11], '57');
  h.state.tables.員工名單.forEach((row, index) => assert.deepEqual(row.slice(0, 11), before[index].slice(0, 11)));
});

test('a formula in an existing ownership cell blocks a relation change before writes', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('57', '主人甲', 'R01-AC'),
    roster.employee('655', '主人乙', 'R01-AC'), dependant('家屬甲')] });
  h.state.tables.員工名單[0].push('同行員工ID');
  get(h, '家屬甲')[11] = '655'; h.state.formulas.員工名單[4][11] = '=655';
  const p = h.request('previewFile', roster.csvFields('員工ID,姓名,路線ID,眷屬,同行員工ID\n,家屬甲,R01-AC,1,57'));
  assert.notEqual(p.canConfirm, true); assert.equal(h.state.writes.length, 0);
  assert.match(p.summary, /公式/);
});

test('extra notes and formulas survive relation-column creation at the actual end of the roster', () => {
  const h = roster.harness({ employees: [admin(), roster.employee('57', '主人甲', 'R01-AC'), dependant('舊家屬')] });
  h.state.tables.員工名單[0].push('承辦備註');
  h.state.tables.員工名單[1][11] = '保留';
  h.state.formulas.員工名單[1][11] = '="保留"';
  importCsv(h, '員工ID,姓名,路線ID\n57,主人甲,R01-AC\n,新家屬,R01-AC');
  assert.equal(h.state.tables.員工名單[0][11], '承辦備註');
  assert.equal(h.state.tables.員工名單[0][12], '同行員工ID');
  assert.equal(h.state.formulas.員工名單[1][11], '="保留"');
  assert.equal(get(h, '舊家屬')[12], '57');
  assert.equal(get(h, '新家屬')[12], '57');
});

test('atomic workbook rollback restores a new relation column together with its original roster', () => {
  const h = workbook.harness({ employees: workbook.onlyAdmin() });
  const before = structuredClone(h.state.tables);
  const file = workbook.workbookFile({ rosterRows: [
    ['new01', '新旅客甲', 'A+B', '1'], ['', '新旅客乙', 'A', '2'], ['new03', '新旅客丙', 'B', '']
  ] });
  const p = h.request('previewFile', file);
  assert.equal(p.status, 'preview', JSON.stringify(p));
  h.state.failOnceSheet = '乘車安排';
  const r = h.request('confirm', { importId: p.importId });
  assert.equal(r.importFailed, true); assert.equal(r.restored, true);
  for (const [name, rows] of Object.entries(before)) {
    const actual = h.state.tables[name];
    rows.forEach((row, index) => assert.deepEqual(actual[index].slice(0, row.length), row));
    assert.ok(actual.slice(rows.length).every(row => row.every(value => value === '')));
  }
  assert.ok(!h.state.tables.員工名單[0].includes('同行員工ID'));
});

test('an auxiliary-only workbook leaves a legacy family roster and its schema untouched', () => {
  const h = workbook.harness({ employees: [...workbook.onlyAdmin(), workbook.employee('new01', '新旅客甲', 'R01-AC,R02'),
    workbook.employee('new02', '新旅客乙', 'R01-BD'), workbook.employee('new03', '新旅客丙', 'R02'),
    workbook.employee('', '既有家屬', 'R01-AC', { key: depKey('既有家屬') })] });
  const before = structuredClone(h.state.tables.員工名單);
  const p = h.request('previewFile', workbook.workbookFile({ noRoster: true }));
  assert.equal(p.status, 'preview', JSON.stringify(p));
  assert.equal(h.request('confirm', { importId: p.importId }).status, 'ok');
  assert.deepEqual(h.state.tables.員工名單, before);
  assert.equal(h.state.writes.filter(write => write.name === '員工名單').length, 0);
});
