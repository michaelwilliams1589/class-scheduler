// Run with: node tests/core.test.js  (no dependencies, synthetic data only)
const assert = require('assert');
const C = require('../js/core.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('parseTime formats', () => {
  assert.strictEqual(C.parseTime('0730'), 450); assert.strictEqual(C.parseTime('730'), 450);
  assert.strictEqual(C.parseTime('7:30'), 450); assert.strictEqual(C.parseTime('7:30 AM'), 450);
  assert.strictEqual(C.parseTime('1:00'), 13 * 60); assert.strictEqual(C.parseTime('12:20'), 12 * 60 + 20);
  assert.strictEqual(C.parseTime('4:15 PM'), 16 * 60 + 15); assert.strictEqual(C.parseTime('1510'), 15 * 60 + 10);
  assert.strictEqual(C.parseTime('18:00'), 1080); assert.strictEqual(C.parseTime('12:00 AM'), 0);
  assert.strictEqual(C.parseTime(''), null); assert.strictEqual(C.parseTime('abc'), null); assert.strictEqual(C.parseTime('25:00'), null);
  assert.strictEqual(C.parseTime(0.5), 720);
});
t('parseHM is exact 24h', () => {
  assert.strictEqual(C.parseHM('06:00'), 360); assert.strictEqual(C.parseHM('18:00'), 1080); assert.strictEqual(C.parseHM('01:30'), 90);
  assert.strictEqual(C.parseHM(''), null); assert.strictEqual(C.parseHM('25:00'), null);
});
t('course name falls back to title', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]); const row = { id: 1, v: {} }; C.HEADERS.forEach(h => row.v[h] = '');
  C.set(m, row, 'TITLE_SHORT_DESC', 'Intro to PLCs'); assert.strictEqual(C.courseName(m, row), 'Intro to PLCs');
  C.set(m, row, 'SUBJECT', 'ETDE'); C.set(m, row, 'COURSE_NUMBER', '2113'); assert.strictEqual(C.courseName(m, row), 'ETDE 2113');
});
t('time formatting', () => {
  assert.strictEqual(C.toHHMM(450), '0730'); assert.strictEqual(C.toColon(450), '07:30'); assert.strictEqual(C.toHHMM(15 * 60 + 10), '1510');
  assert.strictEqual(C.fmt12(13 * 60 + 45), '1:45 PM'); assert.strictEqual(C.fmt12(0), '12:00 AM');
});
t('default anchors dedupe to 16', () => {
  const a = C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT + ', 12:20, 12:20');
  assert.strictEqual(a.length, 16); assert.strictEqual(a[0], 450); assert.strictEqual(a[15], 16 * 60 + 15);
  assert.deepStrictEqual(C.parseAnchorList('7:30, 8:45, 9:15, 9:25, 9:55, 10:00, 10:55, 11:15, 12:20, 12:20, 12:30, 12:45, 1:00, 1:45, 2:30, 3:00, 4:15'), a);
});
t('dates', () => {
  assert.strictEqual(C.parseDate('01/11/2027'), '2027-01-11'); assert.strictEqual(C.parseDate('11-JAN-2027'), '2027-01-11');
  assert.strictEqual(C.parseDate('2027-01-11'), '2027-01-11'); assert.strictEqual(C.parseDate(46398), '2027-01-11');
  assert.strictEqual(C.parseDate('13/45/2027'), null);
  assert.strictEqual(C.formatDateOut('2027-01-11', 'MM/DD/YYYY'), '01/11/2027'); assert.strictEqual(C.formatDateOut('2027-01-11', 'DD-MON-YYYY'), '11-JAN-2027');
});
const mk = () => {
  const aoa = [C.HEADERS.slice()];
  for (let i = 0; i < 3; i++) { const l = C.HEADERS.map(() => ''); l[3] = 'DEMO'; l[4] = '10' + i + '3'; l[2] = '9000' + i; l[7] = 'OSUIT-Okmulgee'; aoa.push(l); }
  return C.modelFromAOA(aoa);
};
const sched = (m, r, days, b, e, bld, room, inst) => {
  days.split('').forEach(d => C.set(m, r, d, d)); C.set(m, r, 'BEGIN_TIME', b); C.set(m, r, 'END_TIME', e);
  C.set(m, r, 'BUILDING', bld); C.set(m, r, 'ROOM', room); C.set(m, r, 'PRIMARY_INSTRUCTOR_LAST_NAME', inst);
};
t('room + instructor conflicts', () => {
  const m = mk();
  sched(m, m.rows[0], 'MW', '0845', '0955', 'DEMO', '101', 'Ann');
  sched(m, m.rows[1], 'WF', '0925', '1035', 'DEMO', '101', 'Bob');       // room clash on W
  sched(m, m.rows[2], 'TR', '0845', '0955', 'DEMO', '102', 'Ann');       // different days: no clash
  let c = C.findConflicts(m); assert.strictEqual(c.length, 1); assert.strictEqual(c[0].type, 'room'); assert.deepStrictEqual(c[0].days, ['W']);
  sched(m, m.rows[2], 'MW', '0900', '1000', 'DEMO', '102', 'Ann');       // instructor clash
  c = C.findConflicts(m); assert.ok(c.some(x => x.type === 'instructor'));
});
t('back-to-back is not a conflict', () => {
  const m = mk(); sched(m, m.rows[0], 'MW', '0845', '0955', 'DEMO', '101', 'Ann'); sched(m, m.rows[1], 'MW', '0955', '1105', 'DEMO', '101', 'Ann');
  assert.strictEqual(C.findConflicts(m).length, 0);
});
t('non-overlapping date ranges are not a conflict', () => {
  const m = mk(); sched(m, m.rows[0], 'MW', '0845', '0955', 'DEMO', '101', 'Ann'); sched(m, m.rows[1], 'MW', '0845', '0955', 'DEMO', '101', 'Ann');
  C.set(m, m.rows[0], 'START_DATE', '2027-01-11'); C.set(m, m.rows[0], 'END_DATE', '2027-03-01'); C.set(m, m.rows[1], 'START_DATE', '2027-03-08'); C.set(m, m.rows[1], 'END_DATE', '2027-05-07');
  assert.strictEqual(C.findConflicts(m).length, 0);
});
t('export keeps 34 columns in order, Banner formats', () => {
  const m = mk(); sched(m, m.rows[0], 'MW', '0730', '1510', 'DEMO', '101', 'Ann'); C.set(m, m.rows[0], 'START_DATE', '2027-01-11');
  const out = C.modelToAOA(m, {}), h = out[0], r = out[1];
  assert.deepStrictEqual(h, C.HEADERS); assert.strictEqual(out.length, 4);
  assert.strictEqual(r[h.indexOf('BEGIN_TIME')], '0730'); assert.strictEqual(r[h.indexOf('END_TIME')], '1510');
  assert.strictEqual(r[h.indexOf('M')], 'M'); assert.strictEqual(r[h.indexOf('R')], null); assert.strictEqual(r[h.indexOf('START_DATE')], '01/11/2027');
  assert.strictEqual(C.modelToAOA(m, { timeFormat: 'HH:MM' })[1][h.indexOf('BEGIN_TIME')], '07:30');
});
function row34(overrides) {
  const l = C.HEADERS.map(() => '');
  l[0] = 'EC'; l[1] = '202640'; l[2] = '90001'; l[3] = 'DEMO'; l[4] = '1013'; l[5] = 'Intro to Widgets';
  l[6] = 'Active'; l[7] = 'OSUIT-Okmulgee'; l[8] = 'Lecture'; l[9] = 'Traditional'; l[10] = '1'; l[11] = 'Full Term'; l[12] = 10;
  Object.keys(overrides || {}).forEach(k => { const i = C.HEADERS.indexOf(k); if (i >= 0) l[i] = overrides[k]; });
  return l;
}
function tsvOf(aoa) {
  return aoa.map(r => r.map(c => {
    const s = c == null ? '' : String(c);
    return /[\t\n\r"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join('\t')).join('\n');
}

t('TSV paste with header maps by name and preserves order', () => {
  const aoa = [C.HEADERS.slice(), row34({ BEGIN_TIME: '0845', END_TIME: '0955', M: 'M', W: 'W', START_DATE: '05/26/2026', TITLE_SHORT_DESC: 'Intro, "quoted"' }), row34({ COURSE_REFERENCE_NUMBER: '90002', COURSE_NUMBER: '1023' })];
  const p = C.parsePaste(tsvOf(aoa));
  assert.strictEqual(p.error, null); assert.strictEqual(p.hasHeader, true); assert.strictEqual(p.rows, 2); assert.strictEqual(p.cols, 34);
  assert.deepStrictEqual(p.model.headers, C.HEADERS);
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'BEGIN_TIME'), '0845');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'START_DATE'), '2026-05-26');
  assert.strictEqual(C.courseName(p.model, p.model.rows[0]), 'DEMO 1013');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'TITLE_SHORT_DESC'), 'Intro, "quoted"');
  // header-only extra column should still work if we shuffle two data columns in the header
  const shuffled = C.HEADERS.slice();
  const iSub = shuffled.indexOf('SUBJECT'), iTitle = shuffled.indexOf('TITLE_SHORT_DESC');
  const tmp = shuffled[iSub]; shuffled[iSub] = shuffled[iTitle]; shuffled[iTitle] = tmp;
  const line = row34(); const sline = line.slice(); sline[iSub] = line[iTitle]; sline[iTitle] = line[iSub];
  const p2 = C.parsePaste(tsvOf([shuffled, sline]));
  assert.strictEqual(C.get(p2.model, p2.model.rows[0], 'SUBJECT'), 'DEMO');
  assert.strictEqual(C.get(p2.model, p2.model.rows[0], 'TITLE_SHORT_DESC'), 'Intro to Widgets');
});

t('TSV paste without header uses the 34-column Banner order', () => {
  const p = C.parsePaste(tsvOf([row34({ BEGIN_TIME: '0730', END_TIME: '0845', F: 'F' })]));
  assert.strictEqual(p.error, null); assert.strictEqual(p.hasHeader, false); assert.strictEqual(p.rows, 1); assert.strictEqual(p.cols, 34);
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'ACADEMIC_PERIOD'), '202640');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'BEGIN_TIME'), '0730');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'F'), 'F');
});

t('CSV paste handles quoted commas', () => {
  const header = C.HEADERS.join(',');
  const line = C.HEADERS.map((h, i) => i === 5 ? '"Widgets, Advanced"' : (row34()[i] == null ? '' : String(row34()[i]))).join(',');
  const p = C.parsePaste(header + '\n' + line);
  assert.strictEqual(p.error, null); assert.strictEqual(p.hasHeader, true);
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'TITLE_SHORT_DESC'), 'Widgets, Advanced');
});

t('Copy-to-TSV export round-trips through parsePaste', () => {
  const m = mk();
  sched(m, m.rows[0], 'MW', '0730', '1510', 'DEMO', '101', 'Ann');
  C.set(m, m.rows[0], 'START_DATE', '2026-05-26');
  const tsv = C.modelToTSV(m, {});
  assert.ok(tsv.indexOf('COURSE_REFERENCE_NUMBER') === 0 || tsv.split('\t')[0] === 'COLLEGE');
  assert.ok(tsv.indexOf('\t') > 0);
  const p = C.parsePaste(tsv);
  assert.strictEqual(p.rows, 3); assert.strictEqual(p.cols, 34); assert.ok(p.hasHeader);
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'BEGIN_TIME'), '0730');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'END_TIME'), '1510');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'M'), 'M');
  assert.strictEqual(C.get(p.model, p.model.rows[0], 'START_DATE'), '2026-05-26');
  assert.strictEqual(C.formatDateOut(C.get(p.model, p.model.rows[0], 'START_DATE'), 'MM/DD/YYYY'), '05/26/2026');
});

t('append pasted rows and delete + undo (snapshot restore)', () => {
  const a = mk(), b = C.parsePaste(tsvOf([C.HEADERS.slice(), row34({ COURSE_REFERENCE_NUMBER: '90099', COURSE_NUMBER: '9993', TITLE_SHORT_DESC: 'Extra' })]));
  C.appendModel(a, b.model);
  assert.strictEqual(a.rows.length, 4);
  assert.strictEqual(C.get(a, a.rows[3], 'COURSE_REFERENCE_NUMBER'), '90099');
  const snap = JSON.stringify(a);
  const gone = a.rows[1].id;
  assert.ok(C.removeRow(a, gone));
  assert.strictEqual(a.rows.length, 3);
  assert.ok(!a.rows.some(r => r.id === gone));
  const restored = JSON.parse(snap);
  assert.strictEqual(restored.rows.length, 4);
  assert.ok(restored.rows.some(r => r.id === gone));
  assert.ok(!C.removeRow(a, 99999));
});

t('new class inherits term defaults from the loaded schedule', () => {
  const m = mk();
  C.set(m, m.rows[0], 'COLLEGE', 'EC');
  C.set(m, m.rows[0], 'ACADEMIC_PERIOD', '202640');
  C.set(m, m.rows[0], 'CAMPUS_DESC', 'OSUIT-Okmulgee');
  C.set(m, m.rows[0], 'SUB_ACADEMIC_PERIOD', '1');
  C.set(m, m.rows[0], 'SUB_ACADEMIC_PERIOD_DESC', 'Full Term');
  C.set(m, m.rows[0], 'START_DATE', '2026-05-26');
  C.set(m, m.rows[0], 'END_DATE', '2026-07-31');
  const d = C.termDefaults(m);
  assert.strictEqual(d.ACADEMIC_PERIOD, '202640');
  assert.strictEqual(d.CAMPUS_DESC, 'OSUIT-Okmulgee');
  assert.strictEqual(d.START_DATE, '2026-05-26');
  assert.strictEqual(d.END_DATE, '2026-07-31');
  const res = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Intro to PLCs' });
  assert.strictEqual(m.rows.length, 4);
  ['COLLEGE', 'ACADEMIC_PERIOD', 'CAMPUS_DESC', 'SUB_ACADEMIC_PERIOD', 'SUB_ACADEMIC_PERIOD_DESC', 'START_DATE', 'END_DATE'].forEach(k => {
    assert.strictEqual(C.get(m, res.row, k), d[k], k);
  });
  assert.strictEqual(C.courseName(m, res.row), 'DEMO 2113');
});

console.log(n + ' tests passed');
