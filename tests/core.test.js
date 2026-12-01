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
console.log(n + ' tests passed');
