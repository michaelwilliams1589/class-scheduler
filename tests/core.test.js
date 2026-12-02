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

t('catalog lookup: credits, lecture/lab split, internships, overrides', () => {
  let i = C.catalogInfo('ETDE', '2113', '');
  assert.strictEqual(i.cr, 3); assert.strictEqual(i.kind, 'lecture+lab'); assert.strictEqual(i.lec, 2); assert.strictEqual(i.lab, 1); assert.strictEqual(i.source, 'catalog');
  i = C.catalogInfo('ETDE', '3223', 'Lecture'); assert.deepStrictEqual([i.cr, i.lec, i.lab, i.kind], [3, 3, 0, 'lecture']);
  i = C.catalogInfo('ETDE', '1343', 'Combined lecture and lab'); assert.deepStrictEqual([i.lec, i.lab], [2, 1]);
  i = C.catalogInfo('ETDE', '4112', 'Internship'); assert.strictEqual(i.kind, 'internship'); assert.strictEqual(i.cr, 12);
  i = C.catalogInfo('DEMO', '1004', 'Lecture'); assert.strictEqual(i.cr, 4); assert.strictEqual(i.source, 'course number');
  i = C.catalogInfo('ETDE', '2113', '', { lec: 1, lab: 2 }); assert.deepStrictEqual([i.cr, i.lec, i.lab, i.source], [3, 1, 2, 'override']);
  assert.strictEqual(C.catalogInfo('X', 'abc', '').cr, null);
});
t('term weeks and face-to-face share', () => {
  assert.strictEqual(C.termWeeks('2027-08-16', '2027-12-03'), 16);
  assert.strictEqual(C.termWeeks('2026-05-26', '2026-07-17'), 8);
  assert.strictEqual(C.termWeeks('', '', 16), 16);
  const r = C.SEAT_DEFAULTS;
  assert.strictEqual(C.f2fShare('Traditional', null, r), 1);
  assert.strictEqual(C.f2fShare('Online', null, r), 0);
  assert.strictEqual(C.f2fShare('Blended', null, r), 0.5);
  assert.strictEqual(C.f2fShare('Online', 25, r), 0.25);
});
t('seat time: weekly / per-meeting / term minutes', () => {
  const lec = C.catalogInfo('ETDE', '3223', 'Lecture');
  let q = C.seatTime(lec, { weeks: 16, days: 2 });
  assert.strictEqual(q.weekly, 150); assert.strictEqual(q.total, 2400); assert.strictEqual(q.perMeeting, 75);
  const tl = C.catalogInfo('ETDE', '2113', 'Combined lecture and lab');
  q = C.seatTime(tl, { weeks: 16, days: 2 });
  assert.strictEqual(q.weekly, 250); assert.strictEqual(q.total, 4000); assert.strictEqual(q.perMeeting, 125);
  q = C.seatTime(tl, { weeks: 8, days: 4 });     // summer: same term minutes in half the weeks
  assert.strictEqual(q.total, 4000); assert.strictEqual(q.weekly, 500); assert.strictEqual(q.perMeeting, 125);
  q = C.seatTime(lec, { weeks: 16, days: 1, share: 0.5 });
  assert.strictEqual(q.weekly, 75); assert.strictEqual(q.total, 1200);
  assert.ok(C.seatTime(lec, { share: 0 }).exempt);
  assert.ok(C.seatTime(C.catalogInfo('ETDE', '2809', ''), {}).exempt);
  q = C.seatTime(lec, { weeks: 16, days: 2, rules: { lecMin: 60 } }); assert.strictEqual(q.weekly, 180);
});
t('seat check and auto end time', () => {
  const q = C.seatTime(C.catalogInfo('ETDE', '3223', 'Lecture'), { weeks: 16, days: 2 });
  assert.strictEqual(C.seatCheck(q, 150).status, 'met');
  assert.strictEqual(C.seatCheck(q, 140).status, 'short');
  const c = C.seatCheck(q, 100); assert.strictEqual(c.status, 'bad'); assert.strictEqual(c.short, 50);
  assert.strictEqual(C.seatCheck(q, 0).status, 'none');
  assert.strictEqual(C.endForSeat(565, 2, 150), 565 + 75);   // 9:25 → 10:40
  assert.strictEqual(C.endForSeat(450, 3, 250), 450 + 85);   // 83.3 → 85 (rounded up to 5)
  assert.strictEqual(C.endForSeat(null, 2, 150), null);
});
t('instructor load hours: % responsibility, lab weight, totals, status', () => {
  const tl = C.catalogInfo('ETDE', '2113', 'Combined lecture and lab');
  assert.strictEqual(C.loadHours(tl, 100), 3); assert.strictEqual(C.loadHours(tl, 50), 1.5); assert.strictEqual(C.loadHours(tl, ''), 3);
  assert.strictEqual(C.loadHours(tl, 100, { labLoad: 2 }), 4);
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (crn, num, sched, first, last, pct) => C.addRow(m, { COURSE_REFERENCE_NUMBER: crn, SUBJECT: 'ETDE', COURSE_NUMBER: num, SCHEDULE_DESC: sched, PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: last, PERCENTAGE_OF_RESPONSIBILITY: pct });
  add('1', '2113', 'Combined lecture and lab', 'Pat', 'Example', 100);
  add('1', '2113', 'Combined lecture and lab', 'Pat', 'Example', 100);   // 2nd meeting, same CRN: counted once
  add('2', '3223', 'Lecture', 'Pat', 'Example', 50);
  add('3', '3223', 'Lecture', 'Sam', 'Sample', 50);
  add('4', '4112', 'Internship', 'Sam', 'Sample', 100);
  const tot = C.instructorTotals(m);
  assert.strictEqual(tot['example|pat'].hours, 4.5); assert.strictEqual(tot['example|pat'].sections, 2);
  assert.strictEqual(tot['sample|sam'].hours, 4.5); // 50% of 3223 (1.5) + ETDE 4112 workload 3h
  assert.strictEqual(tot['sample|sam'].internCount, 1);
  assert.strictEqual(C.formatLoadBreakdown(tot['sample|sam']), 'ETDE 3223 (1.5h), ETDE 4112 (3h intern)');
  const tot3 = C.instructorTotals(m, { rules: { internshipLoadHours: 3 } });
  assert.strictEqual(tot3['sample|sam'].hours, 4.5); // 1.5 + 3 internship load
  assert.ok(C.formatLoadBreakdown(tot3['sample|sam'], { internshipLoadHours: 3 }).includes('1h intern') || C.formatLoadBreakdown(tot3['sample|sam'], { internshipLoadHours: 3 }).includes('3h intern'));
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '4112', 'Internship'), 100), 3);
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '4112'), 50), 1.5);
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '4112'), 100, { internshipLoadHours: 1.5 }), 1.5);
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '4112'), 100, { internshipLoadHours: 0 }), 0);
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '2809'), 100), 3);
  assert.strictEqual(C.loadStatus(12), 'under'); assert.strictEqual(C.loadStatus(15), 'at'); assert.strictEqual(C.loadStatus(16.5), 'over'); assert.strictEqual(C.loadStatus(21), 'overload');
  assert.strictEqual(C.plainHours(tl, C.seatTime(tl, { weeks: 16 })), '3 cr · 2 lec + 1 lab · needs 250 min/wk (~4.2 hrs/wk)');
});

t('internships default to 3 workload hours and can use catalog credits explicitly', () => {
  const intern = C.catalogInfo('ETDE', '4112', 'Internship');
  assert.ok(intern.isInternship);
  assert.strictEqual(intern.cr, 12);
  assert.strictEqual(C.catalogInfo('ETDE', '2809').cr, 9);
  assert.strictEqual(C.loadHours(intern, 100, {internshipLoadHours: null}), 12);
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '2809'), 100, {internshipLoadHours: null}), 9);

  assert.strictEqual(C.loadHours(intern, 100), 3);
  assert.strictEqual(C.loadHours(C.catalogInfo('ETDE', '2809'), 100), 3);
  assert.strictEqual(C.loadHours(intern, 100, { internshipLoadHours: 1 }), 1);
  assert.strictEqual(C.loadHours(intern, 50, { internshipLoadHours: 3 }), 1.5);
  assert.strictEqual(C.loadHours(intern, 100, { internshipLoadHours: 0 }), 0);
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (crn, num, sched, first, last) => C.addRow(m, { COURSE_REFERENCE_NUMBER: crn, SUBJECT: 'ETDE', COURSE_NUMBER: num, SCHEDULE_DESC: sched, PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: last, PERCENTAGE_OF_RESPONSIBILITY: 100 });
  add('101', '1363', 'Lecture', 'Amanda', 'Cullum');
  add('102', '1363', 'Lecture', 'Amanda', 'Cullum');
  add('201', '4112', 'Internship', 'Amanda', 'Cullum');
  add('202', '4112', 'Internship', 'Amanda', 'Cullum');
  add('301', '2113', 'Combined lecture and lab', 'Darrel', 'Cunningham');
  add('302', '2133', 'Lecture', 'Darrel', 'Cunningham');
  add('303', '2223', 'Lecture', 'Darrel', 'Cunningham');
  add('304', '2273', 'Lecture', 'Darrel', 'Cunningham');
  add('401', '2809', 'Internship', 'Darrel', 'Cunningham');
  const tot = C.instructorTotals(m);
  assert.strictEqual(tot['cullum|amanda'].hours, 12); // 6 lecture + two ETDE 4112 at 3h
  assert.strictEqual(tot['cullum|amanda'].internCount, 2);
  assert.strictEqual(C.formatLoadBreakdown(tot['cullum|amanda']), 'ETDE 1363 (3h), ETDE 1363 (3h), ETDE 4112 (3h intern), ETDE 4112 (3h intern)');
  assert.strictEqual(C.formatInternTag(tot['cullum|amanda']), '');
  assert.strictEqual(tot['cunningham|darrel'].hours, 15); // 12 lecture + ETDE 2809 at 3h
  assert.strictEqual(tot['cunningham|darrel'].internCount, 1);
  assert.strictEqual(C.formatLoadBreakdown(tot['cunningham|darrel']), 'ETDE 2113 (3h), ETDE 2133 (3h), ETDE 2223 (3h), ETDE 2273 (3h), ETDE 2809 (3h intern)');
  const tot0 = C.instructorTotals(m, { rules: { internshipLoadHours: 0 } });
  assert.strictEqual(tot0['cullum|amanda'].hours, 6);
  assert.strictEqual(C.formatLoadBreakdown(tot0['cullum|amanda'], { internshipLoadHours: 0 }), 'ETDE 1363 (3h), ETDE 1363 (3h); 2 internships not counted');
  assert.strictEqual(C.formatInternTag(tot0['cullum|amanda'], { internshipLoadHours: 0 }), '2 interns (0h)');
  const tot1 = C.instructorTotals(m, { rules: { internshipLoadHours: 1 } });
  assert.strictEqual(tot1['cullum|amanda'].hours, 8); // 6 + 1 + 1
  assert.strictEqual(tot1['cunningham|darrel'].hours, 13);
  assert.strictEqual(C.formatInternTag(tot1['cullum|amanda'], { internshipLoadHours: 1 }), '');
});

t('official OSUIT internships: ETDE 2809 is 9 cr (AAS Electrical/Electronics) and ETDE 4112 is 12 cr (BT)', () => {
  const i = C.catalogInfo('ETDE', '4112');
  assert.strictEqual(i.cr, 12);
  assert.strictEqual(i.kind, 'internship');
  assert.strictEqual(i.isInternship, true);
  assert.strictEqual(i.title, 'Electrical/Electronics Instrumentation Internship');
  assert.ok(C.seatTime(i, { weeks: 16 }).exempt);
  const i9 = C.catalogInfo('ETDE', '2809');
  assert.strictEqual(i9.cr, 9);
  assert.strictEqual(i9.kind, 'internship');
  assert.strictEqual(i9.isInternship, true);
  assert.strictEqual(i9.title, 'Electrical/Electronics Internship');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 4112'], 'Semester 9 (BT)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2809'], 'AAS Electrical/Electronics');
  assert.ok(C.DEFAULT_COHORTS.indexOf('AAS Electrical/Electronics') >= 0);
  const seeded = C.seedCohortSettings({ cohortMap: { 'ETDE 4112': 'Semester 9 (BT)' }, cohorts: C.DEFAULT_COHORTS.slice(0, 9) });
  assert.strictEqual(seeded.cohortMap['ETDE 2809'], 'AAS Electrical/Electronics');
  assert.ok(seeded.cohorts.indexOf('AAS Electrical/Electronics') >= 0);
});
t('Banner Class Search parser (synthetic DEMO data)', () => {
  const text = [
    'Class search results',
    'Title\tSubject\tCourse Number\tCRN\tHours\tInstructor\tPart of Term\tMeeting Dates Times and Location\tCampus\tEnrollment/Waitlist\tSchedule Type\tAttribute\tLinked Sections\t',
    'Show/hide columns',
    'Intro to Widgets\tDEMO\t2113\t90001\t3\tExample, Pat (Primary)',
    '1\t',
    'SMTWTFS 08:00 AM - 10:15 AM Type: Combined Lecture/Lab Building: School of Engineering Tech Room: 11A Start Date: 05/04/2026 End Date: 08/13/2026',
    'OSUIT-Okmulgee\t3 of 10 seats remain.',
    'Combined lecture and lab\t\t\t',
    'Motors &amp; Controls\tDEMO\t1343\t90002\t3\tSample, Sam (Primary)',
    '1\t',
    'SMTWTFS 06:00 PM - 09:00 PM Type: Lecture Building: Don W Reynolds Technology Cntr Room: 210 Start Date: 05/04/2026 End Date: 08/13/2026',
    'OSUIT-Okmulgee\t',
    'FULL: 0 of 12 seats remain.',
    'Lecture\tEngineering',
    '',
    'Internship Practicum\tDEMO\t4112\t90003\t12\tExample, Pat (Primary)',
    '1\t',
    'SMTWTFS Type: Other Building: Off Campus Room: None Start Date: 05/04/2026 End Date: 08/13/2026',
    'OSUIT-Tulsa\t9 of 21 seats remain.',
    'Internship\tEngineering'
  ].join('\n');
  assert.ok(C.looksLikeBannerSearch(text));
  const p = C.parsePaste(text);
  assert.strictEqual(p.source, 'banner-search');
  assert.strictEqual(p.rows, 3);
  assert.ok(p.smtwtfs);
  assert.ok(/pick MWF\/TR days/.test(p.message));
  const row = (crn) => p.model.rows.find(r => String(C.get(p.model, r, 'COURSE_REFERENCE_NUMBER')) === crn);
  const a = row('90001'), m = C.meetingOf(p.model, a);
  assert.strictEqual(C.courseName(p.model, a), 'DEMO 2113');
  assert.strictEqual(C.get(p.model, a, 'TITLE_SHORT_DESC'), 'Intro to Widgets');
  assert.strictEqual(m.instName, 'Pat Example');
  assert.strictEqual(m.bld, 'SET'); assert.strictEqual(m.room, '11A');
  assert.strictEqual(m.b, 8 * 60); assert.strictEqual(m.e, 10 * 60 + 15);
  assert.deepStrictEqual(m.days, []);
  assert.strictEqual(C.get(p.model, a, 'CAMPUS_DESC'), 'OSUIT-Okmulgee');
  assert.strictEqual(C.get(p.model, a, 'MAXIMUM_ENROLLMENT'), 10);
  assert.strictEqual(C.sectionSnapshot(p.model, a).actualEnrollment, 7);
  assert.strictEqual(C.sectionSnapshot(p.model, a).seatsAvailable, 3);
  assert.strictEqual(C.sectionSnapshot(p.model, row('90002')).actualEnrollment, 12);
  const exported = C.modelToAOA(p.model);
  assert.deepStrictEqual(exported[0], C.HEADERS);
  const cleared = JSON.parse(JSON.stringify(p.model));
  C.clearCrns(cleared);
  const appended = C.appendModel(C.modelFromAOA([C.HEADERS]), cleared);
  const result = require('../js/offline-plus').ask(appended, 'Show enrollment for CRN 90001');
  assert.match(result.answer, /source CRN 90001.*7 enrolled \/ 10 capacity/);
  assert.strictEqual(C.get(appended, appended.rows[0], 'COURSE_REFERENCE_NUMBER'), '');
  assert.strictEqual(C.get(p.model, a, 'SCHEDULE_DESC'), 'Combined lecture and lab');
  assert.strictEqual(C.get(p.model, a, 'START_DATE'), '2026-05-04');
  assert.strictEqual(C.get(p.model, a, 'END_DATE'), '2026-08-13');
  assert.strictEqual(C.get(p.model, a, 'ACADEMIC_PERIOD'), '202640');
  const b = row('90002'), mb = C.meetingOf(p.model, b);
  assert.strictEqual(C.get(p.model, b, 'TITLE_SHORT_DESC'), 'Motors & Controls');
  assert.strictEqual(mb.instName, 'Sam Sample');
  assert.strictEqual(mb.bld, 'REYN'); assert.strictEqual(mb.room, '210');
  assert.strictEqual(mb.b, 18 * 60); assert.strictEqual(mb.e, 21 * 60);
  assert.strictEqual(C.get(p.model, b, 'MAXIMUM_ENROLLMENT'), 12);
  const c = row('90003'), mc = C.meetingOf(p.model, c);
  assert.strictEqual(C.get(p.model, c, 'MAXIMUM_ENROLLMENT'), 21);
  assert.strictEqual(mc.bld, 'Off Campus'); assert.strictEqual(mc.room, 'TBA');
  assert.strictEqual(mc.b, null); assert.strictEqual(C.get(p.model, c, 'CAMPUS_DESC'), 'OSUIT-Tulsa');
  assert.strictEqual(C.get(p.model, c, 'MEETING_TYPE'), 'INT');
  assert.strictEqual(p.credits['DEMO 4112'], 12);
  assert.strictEqual(p.credits['DEMO 2113'], 3);
});

t('ETDE 2183 Fiber Optic Fundamentals is 3 credits, lecture+lab', () => {
  const i = C.catalogInfo('ETDE', '2183', 'Combined lecture and lab');
  assert.strictEqual(i.known, true);
  assert.strictEqual(i.title, 'Fiber Optic Fundamentals');
  assert.strictEqual(i.cr, 3);
  assert.strictEqual(i.lec, 2);
  assert.strictEqual(i.lab, 1);
  assert.strictEqual(i.kind, 'lecture+lab');
  assert.strictEqual(C.shortBuilding('Health & Environmental Tech'), 'HET');
  assert.strictEqual(C.shortBuilding('Health and Environmental Technology'), 'HET');
});

t('Banner Class Search: preamble Term line and blended dual meeting rows', () => {
  const text = [
    'Search Results 2 Classes',
    'Term: Spring 2027 Subject: Electrical & Electronics',
    'Search Again',
    'Class search results',
    'Title\tSubject\tCourse Number\tCRN\tHours\tInstructor\tPart of Term\tMeeting Dates Times and Location\tCampus\tEnrollment/Waitlist\tSchedule Type\tAttribute\tLinked Sections\t',
    'Show/hide columns',
    'Fiber Optic Fundamentals\tDEMO\t2183\t91001\t3\tExample, Pat (Primary)',
    '1\t',
    'SMTWTFS 09:15 AM - 11:20 AM Type: Combined Lecture/Lab Building: Don W Reynolds Technology Cntr Room: 210 Start Date: 01/11/2027 End Date: 04/22/2027',
    'SMTWTFS Type: Web/Online Building: Online Room: None Start Date: 01/11/2027 End Date: 04/22/2027',
    'OSUIT-Okmulgee\t5 of 10 seats remain.',
    'Combined lecture and lab\t\t\t',
    'Instrumentation Capstone\tDEMO\t4813\t91002\t3\tSample, Sam (Primary)',
    '1\t',
    'SMTWTFS 08:45 AM - 12:15 PM Type: Combined Lecture/Lab Building: Health &amp; Environmental Tech Room: 140 Start Date: 01/11/2027 End Date: 04/22/2027',
    'OSUIT-Okmulgee\t2 of 8 seats remain.',
    'Combined lecture and lab\t\t\t'
  ].join('\n');
  const p = C.parsePaste(text);
  assert.strictEqual(p.source, 'banner-search');
  assert.strictEqual(p.rows, 2);
  assert.strictEqual(p.term, 'Spring 2027');
  assert.strictEqual(p.model.ext.term, 'Spring 2027');
  assert.strictEqual(p.warnings.length, 0);
  const row = (crn) => p.model.rows.find(r => String(C.get(p.model, r, 'COURSE_REFERENCE_NUMBER')) === crn);
  const a = row('91001'), m = C.meetingOf(p.model, a);
  assert.strictEqual(C.courseName(p.model, a), 'DEMO 2183');
  assert.strictEqual(C.get(p.model, a, 'TITLE_SHORT_DESC'), 'Fiber Optic Fundamentals');
  assert.strictEqual(C.get(p.model, a, 'INSTRUCTION_METHOD_DESC'), 'Blended');
  assert.strictEqual(m.bld, 'REYN');
  assert.strictEqual(m.room, '210');
  assert.strictEqual(m.b, 9 * 60 + 15);
  assert.strictEqual(m.e, 11 * 60 + 20);
  assert.ok(!p.model.rows.some(r => C.get(p.model, r, 'BUILDING') === 'Online'));
  const cap = row('91002'), cm = C.meetingOf(p.model, cap);
  assert.strictEqual(cm.bld, 'HET');
  assert.strictEqual(cm.room, '140');
  assert.strictEqual(C.get(p.model, cap, 'INSTRUCTION_METHOD_DESC'), '');
  assert.strictEqual(C.get(p.model, a, 'ACADEMIC_PERIOD'), '202720');
});

t('snap daytime starts to nearest anchor, leave evening classes alone', () => {
  const anchors = C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT);
  // 8:00 AM (480) is 30 min from 7:30 and 45 from 8:45 → 7:30; 135 min length stays 135
  const d = C.snapTimes(8 * 60, 8 * 60 + 135, anchors);
  assert.strictEqual(d.b, 7 * 60 + 30);
  assert.strictEqual(d.e, 9 * 60 + 45);
  assert.strictEqual(d.e - d.b, 135);
  // 9:30 AM → 9:25 (5 min earlier), 85 min length preserved
  const e = C.snapTimes(9 * 60 + 30, 9 * 60 + 30 + 85, anchors);
  assert.strictEqual(e.b, 9 * 60 + 25);
  assert.strictEqual(e.e, 9 * 60 + 25 + 85);
  assert.ok(C.needsAnchorSnap(8 * 60, anchors));
  assert.ok(!C.needsAnchorSnap(7 * 60 + 30, anchors));
  assert.ok(!C.needsAnchorSnap(18 * 60, anchors)); // 6:00 PM evening — do not snap
  assert.ok(!C.needsAnchorSnap(17 * 60, anchors)); // 5:00 PM cutoff
  // A 6:00–9:00 PM class must be left untouched by a bulk-style filter
  const eve = { b: 18 * 60, e: 21 * 60 };
  if (C.needsAnchorSnap(eve.b, anchors)) { const s = C.snapTimes(eve.b, eve.e, anchors); eve.b = s.b; eve.e = s.e; }
  assert.strictEqual(eve.b, 18 * 60); assert.strictEqual(eve.e, 21 * 60);
});

t('auto-place timed classes: MWF then TR, evening single night, skip internships, snap', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (f) => C.addRow(m, f).row;
  add({ SUBJECT: 'DEMO', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'A', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Pat', PRIMARY_INSTRUCTOR_LAST_NAME: 'Example', BEGIN_TIME: '0800', END_TIME: '0930', BUILDING: 'SET', ROOM: '1' });
  add({ SUBJECT: 'DEMO', COURSE_NUMBER: '2223', TITLE_SHORT_DESC: 'B', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Pat', PRIMARY_INSTRUCTOR_LAST_NAME: 'Example', BEGIN_TIME: '0800', END_TIME: '0930', BUILDING: 'SET', ROOM: '2' });
  add({ SUBJECT: 'DEMO', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Eve', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Sam', PRIMARY_INSTRUCTOR_LAST_NAME: 'Sample', BEGIN_TIME: '1800', END_TIME: '2100', BUILDING: 'SET', ROOM: '3' });
  add({ SUBJECT: 'DEMO', COURSE_NUMBER: '4112', TITLE_SHORT_DESC: 'Intern', SCHEDULE_DESC: 'Internship', MEETING_TYPE: 'INT' });
  const anchors = C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT);
  const r = C.autoPlace(m, { anchors: anchors, snap: true });
  assert.strictEqual(r.placed, 3); assert.strictEqual(r.internships, 1);
  const days = m.rows.map(row => C.meetingOf(m, row).days.join(''));
  assert.deepStrictEqual(days, ['MWF', 'TR', 'M', '']);
  assert.deepStrictEqual(C.meetingOf(m, m.rows[0]).days, ['M', 'W', 'F']);
  assert.strictEqual(C.get(m, m.rows[0], 'F'), 'F');

  const a = C.meetingOf(m, m.rows[0]);
  assert.strictEqual(a.b, 7 * 60 + 30); assert.strictEqual(a.e - a.b, 90); // 8:00-9:30 snapped, duration kept
  assert.strictEqual(C.meetingOf(m, m.rows[2]).b, 18 * 60); // 6:00 PM untouched
  assert.ok(m.rows[0].autoPlaced && m.rows[1].autoPlaced && m.rows[2].autoPlaced && !m.rows[3].autoPlaced);
  assert.strictEqual(C.findConflicts(m).length, 0);
});
t('auto-place blank classes across anchors (MWF/TR, seat-time length)', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  for (let i = 0; i < 4; i++) {
    C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '10' + i + '3', TITLE_SHORT_DESC: 'C' + i, PRIMARY_INSTRUCTOR_FIRST_NAME: 'P' + i, PRIMARY_INSTRUCTOR_LAST_NAME: 'Ex', SCHEDULE_DESC: 'Lecture' });
  }
  C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '4112', TITLE_SHORT_DESC: 'Intern', SCHEDULE_DESC: 'Internship', MEETING_TYPE: 'INT' });
  const r = C.autoPlace(m, { anchors: C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT), blank: true, defaultDuration: 90 });
  assert.strictEqual(r.placed, 4); assert.strictEqual(r.internships, 1); assert.strictEqual(r.blank, 4);
  const placed = m.rows.filter(row => C.meetingOf(m, row).scheduled);
  assert.strictEqual(placed.length, 4);
  const keys = placed.map(row => { const mt = C.meetingOf(m, row); return mt.days.join('') + '@' + mt.b; });
  assert.strictEqual(new Set(keys).size, 4); // all in different slots
  assert.ok(placed.every(row => row.autoPlaced));
  assert.ok(!C.meetingOf(m, m.rows[4]).scheduled);
  assert.strictEqual(C.findConflicts(m).length, 0);
  const pats = placed.map(row => C.meetingOf(m, row).days.join(''));
  assert.ok(pats.every(p => p === 'MWF' || p === 'TR'), 'daytime auto-place should use MWF or TR, got ' + pats.join(','));
  assert.ok(pats.includes('MWF') && pats.includes('TR'), 'should use both MWF and TR');
  const mwfRow = placed.find(row => C.meetingOf(m, row).days.join('') === 'MWF');
  const trRow = placed.find(row => C.meetingOf(m, row).days.join('') === 'TR');
  const mwfM = C.meetingOf(m, mwfRow), trM = C.meetingOf(m, trRow);
  assert.deepStrictEqual(mwfM.days, ['M', 'W', 'F']);
  assert.strictEqual(C.get(m, mwfRow, 'F'), 'F');
  assert.ok(mwfM.e - mwfM.b < trM.e - trM.b, 'MWF per-session time should be shorter than TR');
});

t('courseCounts groups unique sections, dedupes same-CRN meetings, and formats the tooltip', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (fields) => C.addRow(m, Object.assign({ SUBJECT: 'ETDE' }, fields)).row;
  add({ COURSE_REFERENCE_NUMBER: '101', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', CAMPUS_DESC: 'OSUIT-Okmulgee', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', M: 'M', W: 'W', BEGIN_TIME: '0730', END_TIME: '0845' });
  add({ COURSE_REFERENCE_NUMBER: '102', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', CAMPUS_DESC: 'OSUIT-Okmulgee', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum' });
  add({ COURSE_REFERENCE_NUMBER: '103', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', CAMPUS_DESC: 'OSUIT-Okmulgee', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Michael', PRIMARY_INSTRUCTOR_LAST_NAME: 'Williams' });
  add({ COURSE_REFERENCE_NUMBER: '104', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', CAMPUS_DESC: 'OSUIT-Tulsa', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Darrel', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cunningham' });
  // second meeting of CRN 101 (Mon lecture already added; this is a Wed lab row) must not count as a 5th class
  add({ COURSE_REFERENCE_NUMBER: '101', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', CAMPUS_DESC: 'OSUIT-Okmulgee', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', W: 'W', BEGIN_TIME: '1000', END_TIME: '1115' });
  add({ COURSE_REFERENCE_NUMBER: '201', COURSE_NUMBER: '1293', TITLE_SHORT_DESC: 'AC/DC Circuits II', CAMPUS_DESC: 'OSUIT-Okmulgee', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Matthew', PRIMARY_INSTRUCTOR_LAST_NAME: 'Williams' });
  add({ COURSE_REFERENCE_NUMBER: '202', COURSE_NUMBER: '1293', TITLE_SHORT_DESC: 'AC/DC Circuits II', CAMPUS_DESC: 'OSUIT-Okmulgee', MAXIMUM_ENROLLMENT: 10, PRIMARY_INSTRUCTOR_FIRST_NAME: 'Matthew', PRIMARY_INSTRUCTOR_LAST_NAME: 'Williams' });
  // untitled / no course code falls back to the title (do not default SUBJECT)
  C.addRow(m, { TITLE_SHORT_DESC: 'Special Topics', CAMPUS_DESC: 'OSUIT-Okmulgee' });
  const out = C.courseCounts(m);
  assert.strictEqual(out.totalCourses, 3);
  assert.strictEqual(out.totalSections, 7); // 4 + 2 + 1, not 8
  const a = out.courses.find(c => c.code === 'ETDE 1293');
  const e = out.courses.find(c => c.code === 'ETDE 1363');
  const tpc = out.courses.find(c => c.key === 'Special Topics');
  assert.ok(a && e && tpc);
  assert.strictEqual(out.courses[0].code, 'ETDE 1293'); // sorted by course code
  assert.strictEqual(a.count, 2); assert.strictEqual(a.scheduled, 0); assert.strictEqual(a.unscheduled, 2);
  assert.strictEqual(e.count, 4); assert.strictEqual(e.scheduled, 1); assert.strictEqual(e.unscheduled, 3);
  assert.strictEqual(e.totalSeats, 40);
  assert.strictEqual(e.campuses['OSUIT-Okmulgee'], 3);
  assert.strictEqual(e.campuses['OSUIT-Tulsa'], 1);
  assert.strictEqual(e.instructors['Amanda Cullum'], 2);
  assert.strictEqual(e.instructors['Michael Williams'], 1);
  assert.strictEqual(e.instructors['Darrel Cunningham'], 1);
  assert.strictEqual(tpc.count, 1);
  const tip = C.formatCourseCountTip(e);
  assert.ok(tip.startsWith('ETDE 1363 Electronic Devices & Standards: 4 sections (3 Okmulgee, 1 Tulsa)'));
  assert.ok(tip.includes('40 max seats'));
  assert.ok(tip.includes('Cullum (2)'));
  assert.ok(tip.includes('Cunningham (1)'));
  assert.ok(tip.includes('Williams (1)'));
  assert.ok(tip.includes('3 unscheduled'));
  const m2 = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m2, { SUBJECT: 'ETDE', COURSE_NUMBER: '2223', TITLE_SHORT_DESC: 'Electrical Power Distribution', COURSE_REFERENCE_NUMBER: '1', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Matthew', PRIMARY_INSTRUCTOR_LAST_NAME: 'Williams', CAMPUS_DESC: 'OSUIT-Okmulgee' });
  C.addRow(m2, { SUBJECT: 'ETDE', COURSE_NUMBER: '2223', TITLE_SHORT_DESC: 'Electrical Power Distribution', COURSE_REFERENCE_NUMBER: '2', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Michael', PRIMARY_INSTRUCTOR_LAST_NAME: 'Williams', CAMPUS_DESC: 'OSUIT-Okmulgee' });
  const tip2 = C.formatCourseCountTip(C.courseCounts(m2).courses[0]);
  assert.ok(tip2.includes('M. Williams (1)'));
  assert.notStrictEqual(tip2.indexOf('M. Williams (1)'), tip2.lastIndexOf('M. Williams (1)'));
});


t('blank CRNs stay unique: instructor load and course counts do not collapse separate sections', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (num, first, last, crn) => C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: num, TITLE_SHORT_DESC: 'Demo', COURSE_REFERENCE_NUMBER: crn, PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: last, PERCENTAGE_OF_RESPONSIBILITY: 100 });
  add('2113', 'Pat', 'Example', '');
  add('2183', 'Pat', 'Example', '');
  add('2113', 'Pat', 'Example', ''); // third blank-CRN section of a different or same course
  const tot = C.instructorTotals(m);
  assert.strictEqual(tot['example|pat'].hours, 9); // 3 + 3 + 3, not collapsed into one
  assert.strictEqual(tot['example|pat'].sections, 3);
  const cc = C.courseCounts(m);
  const a = cc.courses.find(c => c.code === 'ETDE 2113');
  const b = cc.courses.find(c => c.code === 'ETDE 2183');
  assert.strictEqual(a.count, 2);
  assert.strictEqual(b.count, 1);
  assert.strictEqual(cc.totalSections, 3);
});

t('clearCrns blanks every CRN and export leaves the column empty', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2113', COURSE_REFERENCE_NUMBER: '12345' });
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2183', COURSE_REFERENCE_NUMBER: '99999' });
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1293', COURSE_REFERENCE_NUMBER: '' });
  assert.strictEqual(C.clearCrns(m), 2);
  assert.strictEqual(C.clearCrns(m), 0);
  m.rows.forEach(r => assert.strictEqual(C.get(m, r, 'COURSE_REFERENCE_NUMBER'), ''));
  const aoa = C.modelToAOA(m, { timeFormat: 'HHMM', dateFormat: 'MM/DD/YYYY' });
  const ix = aoa[0].indexOf('COURSE_REFERENCE_NUMBER');
  assert.ok(ix >= 0);
  aoa.slice(1).forEach(row => assert.ok(row[ix] == null || row[ix] === '', 'CRN export should be a blank cell, got ' + JSON.stringify(row[ix])));
});

t('calcSeatEnd: MWF is shorter per session than TR; hybrid 50% cuts in-person minutes in half', () => {
  const info = C.catalogInfo('ETDE', '2113', 'Combined lecture and lab');
  assert.strictEqual(info.lec, 2); assert.strictEqual(info.lab, 1); assert.strictEqual(info.cr, 3);
  const start = 9 * 60 + 15; // 9:15
  const fullTR = C.calcSeatEnd(start, 2, info, { weeks: 16, share: 1 });
  assert.strictEqual(fullTR.weekly, 250); // 2*50 + 1*150
  assert.strictEqual(fullTR.perMeeting, 125);
  assert.strictEqual(fullTR.end, start + 125); // 11:20
  const fullMWF = C.calcSeatEnd(start, 3, info, { weeks: 16, share: 1 });
  assert.strictEqual(fullMWF.weekly, 250);
  assert.strictEqual(fullMWF.perMeeting, 84); // ceil(250/3)
  assert.strictEqual(fullMWF.duration, 85); // rounded up to nearest 5 min
  assert.strictEqual(fullMWF.end, start + 85);
  const full1 = C.calcSeatEnd(start, 1, info, { weeks: 16, share: 1 });
  assert.strictEqual(full1.perMeeting, 250);
  assert.strictEqual(full1.end, start + 250);
  const hybTR = C.calcSeatEnd(start, 2, info, { weeks: 16, share: 0.5 });
  assert.strictEqual(hybTR.weekly, 125);
  assert.strictEqual(hybTR.perMeeting, 63); // ceil(125/2)
  assert.strictEqual(hybTR.duration, 65); // rounded up to nearest 5 min
  assert.strictEqual(hybTR.end, start + 65);
  // flipping full-time TR 11:20 down to hybrid 50% shortens the meeting
  assert.ok(hybTR.end < fullTR.end);
  const list = C.catalogList();
  assert.ok(list.some(c => c.key === 'ETDE 2183' && c.title === 'Fiber Optic Fundamentals' && c.cr === 3 && /2L\/1Lab/.test(c.split)));
  assert.strictEqual(C.methodFromShare(100), 'Traditional');
  assert.strictEqual(C.methodFromShare(50), 'Blended');
  assert.strictEqual(C.methodFromShare(0), 'Online');
});


t('variable-credit (0000) override is applied before lecture/lab split so seat time is not 0', () => {
  const none = C.catalogInfo('ETDE', '0000', 'Combined lecture and lab');
  assert.strictEqual(none.variable, true);
  assert.strictEqual(none.cr, 0);
  assert.strictEqual(none.lec, 0);
  assert.strictEqual(none.lab, 0);
  const i = C.catalogInfo('ETDE', '0000', 'Combined lecture and lab', { cr: 3 });
  assert.strictEqual(i.cr, 3);
  assert.strictEqual(i.lec, 2);
  assert.strictEqual(i.lab, 1);
  assert.strictEqual(i.source, 'override');
  const q = C.seatTime(i, { weeks: 16, days: 2 });
  assert.strictEqual(q.weekly, 250);
  assert.ok(q.weekly > 0);
  const lec = C.catalogInfo('DEMO', '0000', 'Lecture', { cr: 4 });
  assert.deepStrictEqual([lec.cr, lec.lec, lec.lab], [4, 4, 0]);
  const q2 = C.seatTime(lec, { weeks: 16, days: 2 });
  assert.strictEqual(q2.weekly, 200);
});

t('end times clamp to 23:59 so they never overflow past 2400', () => {
  assert.strictEqual(C.clampMin(25 * 60), 23 * 60 + 59);
  assert.strictEqual(C.clampMin(-10), 0);
  assert.strictEqual(C.clampMin(22 * 60), 22 * 60);
  // 22:00 start + 180 min would be 25:00 — clamp to 23:59
  assert.strictEqual(C.endForSeat(22 * 60, 1, 180), 23 * 60 + 59);
  assert.strictEqual(C.toHHMM(25 * 60), '2359');
  assert.strictEqual(C.toHHMM(22 * 60 + 180), '2359');
  assert.strictEqual(C.parseTime(C.toHHMM(22 * 60 + 180)), 23 * 60 + 59);
  assert.strictEqual(C.parseTime('2400'), null); // unclamped 2400 would fail parseTime and unschedule
  assert.strictEqual(C.parseTime('2359'), 23 * 60 + 59);
});


function schedWithBusySlots() {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (fields) => {
    const r = C.addRow(m, Object.assign({
      COLLEGE: 'EC', CAMPUS_DESC: 'OSUIT-Okmulgee', SCHEDULE_DESC: 'Combined lecture and lab',
      INSTRUCTION_METHOD_DESC: 'Traditional', PERCENTAGE_OF_RESPONSIBILITY: 100,
      START_DATE: '2027-08-16', END_DATE: '2027-12-03'
    }, fields)).row;
    return r;
  };
  // Amanda Cullum already teaches Intro to PLCs MW 7:30–9:45 in REYN 210
  const plc = C.calcSeatEnd(7 * 60 + 30, 2, C.catalogInfo('ETDE', '2113'), { weeks: 16, share: 1 });
  add({
    SUBJECT: 'ETDE', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Introduction to PLCs',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum',
    BUILDING: 'REYN', ROOM: '210', BEGIN_TIME: '0730', END_TIME: C.toHHMM(plc.end),
    M: 'M', W: 'W'
  });
  // Matthew occupies REYN 210 on TR 1:00 PM, so Fiber at TR 9:15 in REYN 210 stays free.
  const ac = C.calcSeatEnd(13 * 60, 2, C.catalogInfo('ETDE', '1293'), { weeks: 16, share: 1 });
  add({
    SUBJECT: 'ETDE', COURSE_NUMBER: '1293', TITLE_SHORT_DESC: 'AC/DC Circuits II',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Matthew', PRIMARY_INSTRUCTOR_LAST_NAME: 'Williams',
    BUILDING: 'REYN', ROOM: '210', BEGIN_TIME: '1300', END_TIME: C.toHHMM(ac.end),
    T: 'T', R: 'R'
  });
  return m;
}

t('askSchedule: where Fiber Optics fits for Amanda Cullum finds conflict-free slots with calculated end times', () => {
  const m = schedWithBusySlots();
  const res = C.askSchedule(m, 'I need a fiber optic class for amanda cullum, where in her schedule will it fit');
  assert.strictEqual(res.intent, 'place');
  assert.strictEqual(res.autoApply, false);
  assert.ok(res.options.length, 'should list open slots');
  const open = res.options.filter(o => o.conflicts === 0);
  assert.ok(open.length, 'should have at least one zero-conflict option');
  const info = C.catalogInfo('ETDE', '2183');
  const tr = open.find(o => o.days === 'TR' && o.start === 9 * 60 + 15);
  assert.ok(tr, 'TR 9:15 should be open for Amanda in REYN 210');
  const expectEnd = C.calcSeatEnd(9 * 60 + 15, 2, info, { weeks: 16, share: 1 });
  assert.strictEqual(tr.end, expectEnd.end);
  assert.strictEqual(tr.building, 'REYN');
  assert.strictEqual(tr.room, '210');
  assert.ok(/fiber|2183/i.test(res.answer));
  assert.ok(/Amanda/i.test(res.answer));
  // Amanda already teaches MW 7:30 in REYN 210 — MWF (and MW) at that time overlap Mon/Wed
  const clashMWF = res.options.find(o => o.days === 'MWF' && o.start === 7 * 60 + 30 && o.room === '210' && o.conflicts === 0);
  assert.ok(!clashMWF, 'must not offer Amanda a MWF 7:30 slot that overlaps her existing MW class');
  const clashMW = res.options.find(o => o.days === 'MW' && o.start === 7 * 60 + 30 && o.room === '210' && o.conflicts === 0);
  assert.ok(!clashMW, 'must not offer Amanda a slot she is already teaching');
  assert.ok(res.options.every(o => o.days === 'MWF' || o.days === 'TR'), 'default daytime options should be MWF or TR');
});

t('askSchedule: "Add a fiber optic class for amanda cullum" returns autoApply placement with zero conflicts', () => {
  const m = schedWithBusySlots();
  const res = C.askSchedule(m, 'Add a fiber optic class for amanda cullum');
  assert.strictEqual(res.intent, 'place');
  assert.strictEqual(res.autoApply, true);
  assert.ok(res.action);
  assert.strictEqual(res.action.type, 'add_section');
  assert.strictEqual(res.action.subject, 'ETDE');
  assert.strictEqual(res.action.number, '2183');
  assert.strictEqual(res.action.first, 'Amanda');
  assert.strictEqual(res.action.last, 'Cullum');
  assert.strictEqual(res.action.conflicts, 0);
  assert.ok(res.action.end > res.action.begin);
  assert.ok(['MWF', 'TR'].includes(res.action.days), 'preferred days should be MWF or TR, got ' + res.action.days);
});

t('askSchedule: hybrid Fiber Optics for Amanda has a shorter duration than full-time', () => {
  const m = schedWithBusySlots();
  const full = C.askSchedule(m, 'Add a fiber optic class for amanda cullum');
  const hyb = C.askSchedule(m, 'Add a hybrid fiber optic class for amanda cullum');
  assert.strictEqual(hyb.autoApply, true);
  assert.ok(hyb.action);
  assert.strictEqual(hyb.action.share, 0.5);
  assert.strictEqual(hyb.action.method, 'Blended');
  assert.ok(hyb.action.end - hyb.action.begin < full.action.end - full.action.begin, 'hybrid session should be shorter');
  const info = C.catalogInfo('ETDE', '2183');
  const expect = C.calcSeatEnd(hyb.action.begin, hyb.action.days.length, info, { weeks: 16, share: 0.5 });
  assert.strictEqual(hyb.action.end, expect.end);
});

t('askSchedule: instructor hours and room availability queries', () => {
  const m = schedWithBusySlots();
  const hours = C.askSchedule(m, 'How many hours does Amanda Cullum have?');
  assert.strictEqual(hours.intent, 'load');
  assert.strictEqual(hours.facts.hours, 3);
  assert.ok(/Amanda/i.test(hours.answer));
  const under = C.askSchedule(m, 'Who has room under 15 hours?');
  assert.strictEqual(under.intent, 'load');
  assert.ok(under.facts.under.some(p => /Amanda/i.test(p.label)));
  const rooms = C.askSchedule(m, 'What rooms are open TR 9:15?');
  assert.strictEqual(rooms.intent, 'rooms');
  assert.ok(rooms.facts.open.some(r => /REYN\s*210/i.test(r)), 'REYN 210 should be open TR 9:15');
  const busy = C.askSchedule(m, 'What rooms are open MW 7:30?');
  assert.ok(!busy.facts.open.some(r => /REYN\s*210/i.test(r)), 'REYN 210 is busy MW 7:30');
  const cfs = C.askSchedule(m, 'Show conflicts');
  assert.strictEqual(cfs.intent, 'conflicts');
  assert.strictEqual(cfs.facts.count, 0);
});



t('parseAsk and askSchedule prefer MWF/TR, honor explicit MW, and use shorter MWF sessions', () => {
  const fri = C.parseAsk('Add a class Monday, Wednesday, and Friday');
  assert.strictEqual(fri.pattern, 'MWF');
  const mwfWord = C.parseAsk('Add a fiber optic class on MWF');
  assert.strictEqual(mwfWord.pattern, 'MWF');
  const mwOnly = C.parseAsk('Add a class Monday Wednesday');
  assert.strictEqual(mwOnly.pattern, 'MW');
  const mwCode = C.parseAsk('Add a fiber optic class for Amanda on MW');
  assert.strictEqual(mwCode.pattern, 'MW');
  const tr = C.parseAsk('Add a class Tuesday and Thursday');
  assert.strictEqual(tr.pattern, 'TR');

  const m = schedWithBusySlots();
  const def = C.askSchedule(m, 'Add a fiber optic class for amanda cullum');
  assert.ok(['MWF', 'TR'].includes(def.action.days));
  const explicit = C.askSchedule(m, 'Add a fiber optic class for amanda cullum on MW');
  assert.strictEqual(explicit.autoApply, true);
  assert.strictEqual(explicit.action.days, 'MW');
  assert.strictEqual(explicit.action.conflicts, 0);
  const mwf = C.askSchedule(m, 'Add a fiber optic class for amanda cullum on MWF');
  const trAsk = C.askSchedule(m, 'Add a fiber optic class for amanda cullum on TR');
  assert.strictEqual(mwf.action.days, 'MWF');
  assert.strictEqual(trAsk.action.days, 'TR');
  assert.ok(mwf.action.end - mwf.action.begin < trAsk.action.end - trAsk.action.begin, 'MWF per-session time should be shorter than TR');
  assert.strictEqual(mwf.action.conflicts, 0);
  assert.strictEqual(trAsk.action.conflicts, 0);
});


t('convertMwToMwf flips only MW sections to MWF, sets Friday, and can recalc a shorter end time', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (f) => C.addRow(m, Object.assign({ SUBJECT: 'DEMO', COURSE_NUMBER: '1013', TITLE_SHORT_DESC: 'Intro', START_DATE: '2027-01-11', END_DATE: '2027-05-07' }, f)).row;
  const mw = add({ BEGIN_TIME: '0915', END_TIME: '1135' });
  'MW'.split('').forEach(d => C.set(m, mw, d, d));
  const tr = add({ COURSE_NUMBER: '1023', BEGIN_TIME: '0915', END_TIME: '1135' });
  'TR'.split('').forEach(d => C.set(m, tr, d, d));
  const already = add({ COURSE_NUMBER: '1033', BEGIN_TIME: '1010', END_TIME: '1100' });
  'MWF'.split('').forEach(d => C.set(m, already, d, d));
  const blank = add({ COURSE_NUMBER: '1043' });
  assert.strictEqual(C.countMwSections(m), 1);
  assert.ok(C.isMwOnly(m, mw));
  const before = C.meetingOf(m, mw);
  assert.strictEqual(before.e - before.b, 140);
  const r = C.convertMwToMwf(m, { recalcEnd: true });
  assert.strictEqual(r.converted, 1);
  assert.deepStrictEqual(r.ids, [mw.id]);
  assert.deepStrictEqual(C.meetingOf(m, mw).days, ['M', 'W', 'F']);
  assert.strictEqual(C.get(m, mw, 'F'), 'F');
  assert.deepStrictEqual(C.meetingOf(m, tr).days, ['T', 'R']);
  assert.deepStrictEqual(C.meetingOf(m, already).days, ['M', 'W', 'F']);
  assert.deepStrictEqual(C.meetingOf(m, blank).days, []);
  const after = C.meetingOf(m, mw);
  assert.ok(after.e - after.b < before.e - before.b, 'MWF end should be shorter than the original 2-day MW session');
  assert.strictEqual(C.countMwSections(m), 0);
  const again = C.convertMwToMwf(m, { recalcEnd: true });
  assert.strictEqual(again.converted, 0);
});

t('askSchedule: "convert MW to MWF" returns a convert_mw action for MW-only sections', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const row = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '1013', TITLE_SHORT_DESC: 'Intro', BEGIN_TIME: '0730', END_TIME: '0910', START_DATE: '2027-01-11', END_DATE: '2027-05-07' }).row;
  'MW'.split('').forEach(d => C.set(m, row, d, d));
  const parsed = C.parseAsk('convert MW to MWF');
  assert.strictEqual(parsed.intent, 'convert_mw');
  const res = C.askSchedule(m, 'convert MW to MWF');
  assert.strictEqual(res.intent, 'convert_mw');
  assert.strictEqual(res.autoApply, true);
  assert.ok(res.action);
  assert.strictEqual(res.action.type, 'convert_mw');
  assert.strictEqual(res.action.count, 1);
  const empty = C.askSchedule(C.modelFromAOA([C.HEADERS.slice()]), 'convert MW to MWF');
  assert.strictEqual(empty.autoApply, false);
  assert.strictEqual(empty.action.count, 0);
});


t('cohort conflict: two different courses in the same cohort that overlap (different instructors and rooms)', () => {
  const m = mk();
  sched(m, m.rows[0], 'MWF', '0915', '1020', 'DEMO', '101', 'Ann');
  sched(m, m.rows[1], 'MWF', '0915', '1020', 'SET', '200', 'Bob');
  const settings = { cohortMap: { [C.courseKey(C.get(m, m.rows[0], 'SUBJECT'), C.get(m, m.rows[0], 'COURSE_NUMBER'))]: 'Semester 2', [C.courseKey(C.get(m, m.rows[1], 'SUBJECT'), C.get(m, m.rows[1], 'COURSE_NUMBER'))]: 'Semester 2' } };
  const c = C.findConflicts(m, settings);
  assert.ok(c.some(x => x.type === 'cohort'), 'expected a cohort conflict, got ' + JSON.stringify(c));
  assert.ok(!c.some(x => x.type === 'room' || x.type === 'instructor'));
  assert.ok(/Semester 2/.test((c.find(x => x.type === 'cohort') || {}).label));
});

t('no cohort conflict when two sections of the same course overlap', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const a = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '1013', TITLE_SHORT_DESC: 'A1' }).row;
  const b = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '1013', TITLE_SHORT_DESC: 'A2' }).row;
  sched(m, a, 'TR', '0915', '1135', 'DEMO', '101', 'Ann');
  sched(m, b, 'TR', '0915', '1135', 'SET', '200', 'Bob');
  const settings = { cohortMap: { 'DEMO 1013': 'Semester 2' } };
  const c = C.findConflicts(m, settings);
  assert.ok(!c.some(x => x.type === 'cohort'), 'same-course overlap must not be a student conflict');
});

t('smart multi-section check: no hard cohort conflict when another non-overlapping section exists', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const a1 = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '1013', TITLE_SHORT_DESC: 'A1' }).row;
  const a2 = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '1013', TITLE_SHORT_DESC: 'A2' }).row;
  const b = C.addRow(m, { SUBJECT: 'DEMO', COURSE_NUMBER: '2023', TITLE_SHORT_DESC: 'B' }).row;
  sched(m, a1, 'MWF', '0915', '1020', 'DEMO', '101', 'Ann');
  sched(m, a2, 'TR', '0915', '1135', 'DEMO', '102', 'Ann');
  sched(m, b, 'MWF', '0915', '1020', 'SET', '200', 'Bob');
  const settings = { cohortMap: { 'DEMO 1013': 'Semester 2', 'DEMO 2023': 'Semester 2' } };
  const c = C.findConflicts(m, settings);
  assert.ok(!c.some(x => x.type === 'cohort'), 'A2 on TR is a conflict-free way to take both courses');
});

t('askSchedule avoids cohort conflicts when placing a class for an instructor', () => {
  const m = schedWithBusySlots();
  // Amanda already teaches MW 7:30 in REYN 210. Put a Semester 4 course on the likely Fiber slot (TR 9:15) with a different instructor/room.
  const blocker = C.addRow(m, {
    SUBJECT: 'DEMO', COURSE_NUMBER: '2213', TITLE_SHORT_DESC: 'Cohort Blocker',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Pat', PRIMARY_INSTRUCTOR_LAST_NAME: 'Example',
    BUILDING: 'SET', ROOM: '11A', BEGIN_TIME: '0915', END_TIME: '1135',
    START_DATE: '2027-08-16', END_DATE: '2027-12-03'
  }).row;
  'TR'.split('').forEach(d => C.set(m, blocker, d, d));
  const settings = { cohortMap: { 'ETDE 2183': 'Semester 4', 'DEMO 2213': 'Semester 4' } };
  const res = C.askSchedule(m, 'Add a fiber optic class for amanda cullum', { settings, autoPlace: true });
  assert.ok(res.action, res.answer);
  assert.strictEqual(res.action.conflicts, 0);
  // Must not pick TR 9:15, which has no other Fiber section and overlaps the Semester 4 blocker.
  const start = res.action.begin;
  const days = res.action.days;
  const overlapsBlocker = days.indexOf('T') >= 0 || days.indexOf('R') >= 0 ? (start < (11 * 60 + 35) && (9 * 60 + 15) < (res.action.end || start + 1)) : false;
  // If days are TR (or include T/R) and times overlap 9:15–11:35, that's a failure.
  if ((days === 'TR' || days === 'T' || days === 'R' || /[TR]/.test(days)) && start < 11 * 60 + 35 && res.action.end > 9 * 60 + 15) {
    assert.fail('placed Fiber on a slot that overlaps the Semester 4 blocker: ' + days + ' ' + start + '–' + res.action.end);
  }
  assert.ok(/student/i.test(res.answer) || /Semester 4/i.test(res.answer) || /cohort/i.test(res.answer), res.answer);
});

t('autoCohortForNumber and parseAsk cohort intents', () => {
  assert.strictEqual(C.autoCohortForNumber('1293'), 'Semester 1 (AAS)');
  assert.strictEqual(C.autoCohortForNumber('2183'), 'Semester 3 (AAS)');
  assert.strictEqual(C.autoCohortForNumber('3103'), 'Semester 6 (BT)');
  const grouped = C.autoGroupCohorts(['ETDE 1293', 'ETDE 2183'], { 'ETDE 1293': 'Semester 2 (AAS)' });
  assert.strictEqual(grouped.map['ETDE 1293'], 'Semester 2 (AAS)'); // existing mapping kept
  assert.strictEqual(grouped.map['ETDE 2183'], 'Semester 3 (AAS)');
  const show = C.parseAsk('Show Semester 2 schedule');
  assert.strictEqual(show.intent, 'show_cohort');
  assert.strictEqual(show.cohort, 'Semester 2 (AAS)');
  const asg = C.parseAsk('Assign ETDE 2183 to Semester 3');
  assert.strictEqual(asg.intent, 'assign_cohort');
  assert.strictEqual(asg.cohort, 'Semester 3 (AAS)');
  const res = C.askSchedule(C.modelFromAOA([C.HEADERS.slice()]), 'Assign ETDE 2183 to Semester 3');
  assert.strictEqual(res.intent, 'assign_cohort');
  assert.strictEqual(res.action.type, 'assign_cohort');
  assert.strictEqual(res.action.course, 'ETDE 2183');
  assert.strictEqual(res.action.cohort, 'Semester 3 (AAS)');
});

t('Banner export still has exactly 34 columns when rows carry a cohort override', () => {
  const m = mk();
  sched(m, m.rows[0], 'MWF', '0915', '1020', 'DEMO', '101', 'Ann');
  m.rows[0].cohort = 'Semester 2';
  const out = C.modelToAOA(m, {});
  assert.strictEqual(out[0].length, 34);
  assert.deepStrictEqual(out[0], C.HEADERS);
  assert.ok(out[1].length === 34);
});


t('official 2026–27 OSUIT cohort defaults: ETDE 1293 + ETDE 1343 share Semester 2 (AAS) and conflict when overlapping', () => {
  assert.strictEqual(C.DEFAULT_COHORTS.length, 10);
  assert.strictEqual(C.DEFAULT_COHORTS[0], 'Semester 1 (AAS)');
  assert.strictEqual(C.DEFAULT_COHORTS[8], 'Semester 9 (BT)');
  assert.strictEqual(C.DEFAULT_COHORTS[9], 'AAS Electrical/Electronics');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 1293'], 'Semester 2 (AAS)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 1343'], 'Semester 2 (AAS)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2253'], 'Semester 2 (AAS)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDG 1143'], 'Semester 3 (AAS)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2113'], 'Semester 4 (AAS)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 4112'], 'Semester 9 (BT)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2809'], 'AAS Electrical/Electronics');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2183'], 'Semester 5 (AAS)', 'Fiber Optic Fundamentals is the AAS technical elective in Semester 5');
  assert.ok(C.CATALOG['ETDG 1143'], 'ETDG 1143 is in the catalog');
  assert.strictEqual(C.CATALOG['ETDG 1143'].t, 'Introduction to Design/Drafting');
  const seeded = C.seedCohortSettings({ cohortMap: {}, cohorts: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'] });
  assert.strictEqual(seeded.cohortMap['ETDE 1293'], 'Semester 2 (AAS)');
  assert.ok(seeded.cohorts.indexOf('Semester 9 (BT)') >= 0);
  const cleared = C.seedCohortSettings({ cohortMap: {}, cohortsCleared: true });
  assert.ok(C.isEmptyCohortMap(cleared.cohortMap));

  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const a = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1293', TITLE_SHORT_DESC: 'AC/DC Circuits II' }).row;
  const b = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls' }).row;
  sched(m, a, 'MWF', '0915', '1020', 'REYN', '210', 'Ann');
  sched(m, b, 'MWF', '0915', '1020', 'SET', '11A', 'Bob');
  const c = C.findConflicts(m, { cohortMap: C.DEFAULT_COHORT_MAP, cohorts: C.DEFAULT_COHORTS });
  assert.ok(c.some(x => x.type === 'cohort' && /Semester 2 \(AAS\)/.test(x.label)), 'expected Semester 2 (AAS) student conflict, got ' + JSON.stringify(c));
  assert.ok(!c.some(x => x.type === 'room' || x.type === 'instructor'));
  assert.strictEqual(C.cohortOf(m, a, { cohortMap: C.DEFAULT_COHORT_MAP }), 'Semester 2 (AAS)');
  assert.strictEqual(C.shortCohort('Semester 2 (AAS)'), 'Sem 2');
  assert.strictEqual(C.officialCohortName(7), 'Semester 7 (BT)');
});


t('AI connection state, provider key pages, error messages, and Copy for any AI prompt', () => {
  assert.strictEqual(C.aiProviderLabel('gemini'), 'Google Gemini');
  assert.strictEqual(C.aiKeyPage('gemini').url, 'https://aistudio.google.com/app/apikey');
  assert.strictEqual(C.aiKeyPage('openai').url, 'https://platform.openai.com/api-keys');
  assert.strictEqual(C.aiKeyPage('claude').url, 'https://console.anthropic.com/settings/keys');
  assert.strictEqual(C.aiKeyPage('grok').url, 'https://console.x.ai/');
  assert.ok(/Google AI Studio API Keys/.test(C.aiKeyPage('gemini').button));
  assert.ok(C.aiKeyPage('gemini').note);

  const off = C.aiConnectionState({ provider: 'off', key: '' });
  assert.strictEqual(off.state, 'offline');
  assert.strictEqual(off.settingsLabel, 'Offline Smart Engine active (no sign-in needed)');
  assert.strictEqual(off.askLabel, 'Offline Smart Engine');

  const saved = C.aiConnectionState({ provider: 'gemini', key: 'sk-test-key', model: 'gemini-2.0-flash' });
  assert.strictEqual(saved.state, 'saved');
  assert.ok(/Test & Connect/.test(saved.settingsLabel));
  assert.strictEqual(saved.askLabel, 'Key saved: Google Gemini (click to test)');
  assert.strictEqual(saved.clickable, true);

  const testing = C.aiConnectionState({ provider: 'openai', key: 'sk-test', model: 'gpt-4o-mini', testing: true });
  assert.strictEqual(testing.state, 'testing');
  assert.ok(/Testing connection to OpenAI/.test(testing.settingsLabel));

  const key = 'sk-live-example';
  const meta = { provider: 'gemini', model: 'gemini-2.0-flash', verifiedAt: 1700000000000, keyFp: C.aiKeyFingerprint(key) };
  const ok = C.aiConnectionState({ provider: 'gemini', key, model: 'gemini-2.0-flash', meta });
  assert.strictEqual(ok.state, 'connected');
  assert.strictEqual(ok.settingsLabel, '✓ Connected to Google Gemini (gemini-2.0-flash)');
  assert.strictEqual(ok.askLabel, '✓ Connected: Google Gemini');

  const changedKey = C.aiConnectionState({ provider: 'gemini', key: 'sk-other', model: 'gemini-2.0-flash', meta });
  assert.strictEqual(changedKey.state, 'saved');
  const changedProv = C.aiConnectionState({ provider: 'openai', key, model: 'gpt-4o-mini', meta });
  assert.strictEqual(changedProv.state, 'saved');
  const changedModel = C.aiConnectionState({ provider: 'gemini', key, model: 'gemini-1.5-pro', meta });
  assert.strictEqual(changedModel.state, 'saved');

  assert.ok(/rejected/.test(C.explainAiError({ status: 401, message: 'API_KEY_INVALID' }, 'gemini')));
  assert.ok(/model name was not found/.test(C.explainAiError({ status: 404, message: 'model_not_found' }, 'openai')));
  assert.ok(/quota or needs billing/.test(C.explainAiError({ status: 429, message: 'insufficient_quota' }, 'openai')));
  assert.ok(/CORS/.test(C.explainAiError({ name: 'TypeError', message: 'Failed to fetch' }, 'claude')));
  assert.ok(/Anthropic Claude/.test(C.explainAiError({ name: 'TypeError', message: 'Failed to fetch' }, 'claude')));
  assert.ok(/temporary server problem/.test(C.explainAiError({ status: 503, message: 'UNAVAILABLE' }, 'openai')));
  const busy = C.explainAiError({ status: 500, message: 'Internal error' }, 'gemini');
  assert.ok(/temporary server problem/.test(busy));
  assert.ok(/gemini-3.5-flash-lite/.test(busy) && /gemini-3.8-flash/.test(busy));
  assert.ok(/Model name is not valid/.test(C.explainAiError({ status: 400, message: 'GenerateContentRequest.model: unexpected model name format' }, 'gemini')));
  assert.ok(C.isTransientAiError({ status: 503, message: 'UNAVAILABLE' }));
  assert.ok(!C.isTransientAiError({ status: 401, message: 'API_KEY_INVALID' }));

  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const row = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2183', TITLE_SHORT_DESC: 'Fiber Optic Fundamentals', COURSE_REFERENCE_NUMBER: 'SECRETCRN99', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum' }).row;
  const summary = C.scheduleSummaryForAI(m, {});
  const packed = JSON.stringify(summary);
  assert.ok(!/SECRETCRN99/.test(packed), 'schedule summary must not include CRNs');
  const prompt = C.formatAskPromptForExternalAI('Where can Fiber Optics fit for Amanda Cullum?', summary);
  assert.ok(prompt.indexOf('Where can Fiber Optics fit for Amanda Cullum?') >= 0);
  assert.ok(/no CRNs or employee IDs/.test(prompt));
  assert.ok(!/SECRETCRN99/.test(prompt));
  const ready = C.formatAskPromptForExternalAI('', summary);
  assert.ok(ready.indexOf(C.DEFAULT_EXTERNAL_AI_QUESTION) >= 0);
  const fp1 = C.aiKeyFingerprint('abc');
  const fp2 = C.aiKeyFingerprint('abcd');
  assert.ok(fp1 && fp1 !== fp2);
  assert.strictEqual(C.aiKeyFingerprint('abc'), fp1);
});


t('Gemini default migrates off gemini-2.0-flash and parses the suggested replacement model', () => {
  assert.strictEqual(C.DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.ok(C.GEMINI_PRESET_MODELS.indexOf('gemini-3.5-flash-lite') >= 0);
  assert.ok(C.GEMINI_PRESET_MODELS.indexOf('gemini-3.8-flash') >= 0);
  const msg = 'This model models/gemini-2.0-flash is no longer available. Please update your code to use models/gemini-3.8-flash for the latest features and improvements.';
  assert.strictEqual(C.extractSuggestedAiModel(msg, 'gemini-2.0-flash'), 'gemini-3.8-flash');
  assert.strictEqual(C.extractSuggestedAiModel({ status: 404, message: msg }, 'gemini-2.0-flash'), 'gemini-3.8-flash');
  assert.ok(C.isDeprecatedModelError({ status: 400, message: msg }));
  const a = C.migrateGeminiModel({ aiProvider: 'gemini', aiModel: 'gemini-2.0-flash' });
  assert.strictEqual(a.changed, true);
  assert.strictEqual(a.aiModel, 'gemini-3.5-flash-lite');
  assert.strictEqual(a.clearMeta, true);
  const empty = C.migrateGeminiModel({ aiProvider: 'gemini', aiModel: '' });
  assert.strictEqual(empty.changed, true);
  assert.strictEqual(empty.aiModel, 'gemini-3.5-flash-lite');
  const already = C.migrateGeminiModel({ aiProvider: 'gemini', aiModel: 'gemini-3.5-flash-lite' });
  assert.strictEqual(already.changed, false);
  const keep38 = C.migrateGeminiModel({ aiProvider: 'gemini', aiModel: 'gemini-3.8-flash' });
  assert.strictEqual(keep38.changed, false);
  assert.strictEqual(keep38.aiModel, 'gemini-3.8-flash');
  const other = C.migrateGeminiModel({ aiProvider: 'openai', aiModel: 'gemini-2.0-flash' });
  assert.strictEqual(other.changed, false);
  const custom = C.migrateGeminiModel({ aiProvider: 'gemini', aiModel: 'gemini-1.5-pro' });
  assert.strictEqual(custom.changed, false);
  const junk = C.migrateGeminiModel({ aiProvider: 'gemini', aiModel: 'Gemini API Key' });
  assert.strictEqual(junk.changed, true);
  assert.strictEqual(junk.aiModel, 'gemini-3.5-flash-lite');
  assert.strictEqual(junk.clearMeta, true);
  const junkOff = C.migrateGeminiModel({ aiProvider: 'off', aiModel: 'Gemini API Key' });
  assert.strictEqual(junkOff.changed, true);
  assert.strictEqual(junkOff.aiModel, 'gemini-3.5-flash-lite');
  assert.ok(!C.isValidAiModelName('Gemini API Key'));
  assert.ok(!C.isValidAiModelName('gemini 3.5 flash'));
  assert.ok(C.isValidAiModelName('gemini-3.5-flash-lite'));
  assert.strictEqual(C.sanitizeAiModelName('Gemini API Key', 'gemini'), 'gemini-3.5-flash-lite');
  assert.strictEqual(C.sanitizeAiModelName('  models/gemini-3.8-flash  ', 'gemini'), 'gemini-3.8-flash');
  assert.strictEqual(C.geminiBusyFallbackModel('gemini-3.8-flash'), 'gemini-3.5-flash-lite');
  assert.strictEqual(C.geminiBusyFallbackModel('gemini-3.5-flash-lite'), 'gemini-3.8-flash');
});

t('askSchedule distinguishes provisional internship load and catalog credits', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const intern = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '4112', TITLE_SHORT_DESC: 'Instrumentation Internship', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum' }).row;
  const intern2 = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2809', TITLE_SHORT_DESC: 'Electrical/Electronic Internship', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Carlos', PRIMARY_INSTRUCTOR_LAST_NAME: 'Ize' }).row;
  const lect = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2183', TITLE_SHORT_DESC: 'Fiber Optic Fundamentals', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum' }).row;
  const parsed = C.parseAsk('are the intern classes not counted in the hours toward the instructors');
  assert.strictEqual(parsed.intent, 'intern_load');
  const def = C.askSchedule(m, 'are the intern classes not counted in the hours toward the instructors');
  assert.strictEqual(def.intent, 'intern_load');
  assert.strictEqual(def.facts.usesCatalogInternLoad, false);
  assert.strictEqual(def.facts.internshipLoadHours, 3);
  assert.ok(/9 credit hours/.test(def.answer) && /12 credit hours/.test(def.answer));
  assert.ok(/3 teaching-load hours/.test(def.answer));
  const res = C.askSchedule(m, 'are the intern classes not counted in the hours toward the instructors', { rules: { internshipLoadHours: 0 } });
  assert.strictEqual(res.intent, 'intern_load');
  assert.strictEqual(res.facts.internshipLoadHours, 0);
  assert.strictEqual(res.facts.internLoadHours, 0);
  assert.strictEqual(res.facts.usesCatalogInternLoad, false);
  assert.strictEqual(res.facts.count, 2);
  assert.ok(/set to 0/.test(res.answer) && /not counted/.test(res.answer));
  assert.ok(/9 credit hours/.test(res.answer) && /12 credit hours/.test(res.answer));
  assert.ok(/AAS Electrical\/Electronics/.test(res.answer));
  assert.ok(/Instrumentation & Automation Option has no required internship/.test(res.answer));
  assert.ok(/ETDE 4112/.test(res.answer) && /ETDE 2809/.test(res.answer));
  assert.ok(/Settings/.test(res.answer) && /Internship load hours/.test(res.answer));
  assert.strictEqual(res.facts.etde2809Credits, 9);
  assert.strictEqual(res.facts.etde4112Credits, 12);
  assert.strictEqual(res.facts.instrumentationAasHasInternship, false);
  assert.ok(!/ETDE 2183/.test(res.answer));
  const res2 = C.askSchedule(m, 'do internships count toward teaching load hours?', { rules: { internshipLoadHours: 3 } });
  assert.strictEqual(res2.facts.internshipLoadHours, 3);
  assert.ok(/3/.test(res2.answer));
  assert.ok(/3 teaching-load hours/.test(res2.answer));
});


t('formatInternTag is hidden when internships count catalog hours and never uses a plus sign', () => {
  const counted = { internCount: 2, items: [{ course: 'ETDE 2809', hours: 9, intern: true }, { course: 'ETDE 4112', hours: 12, intern: true }, { course: 'ETDE 1363', hours: 3, intern: false }] };
  assert.strictEqual(C.formatInternTag(counted), '');
  assert.strictEqual(C.internLoadHoursOf(counted), 21);
  const excluded = { internCount: 2, items: [{ course: 'ETDE 2809', hours: 0, intern: true }, { course: 'ETDE 4112', hours: 0, intern: true }] };
  assert.strictEqual(C.formatInternTag(excluded, { internshipLoadHours: 0 }), '2 interns (0h)');
  assert.ok(!/\+/.test(C.formatInternTag(excluded, { internshipLoadHours: 0 })));
  assert.strictEqual(C.formatInternTag({ internCount: 1, items: [{ course: 'ETDE 4112', hours: 0, intern: true }] }, { internshipLoadHours: 0 }), '1 intern (0h)');
  assert.strictEqual(C.formatInternTag({ internCount: 0, items: [] }, { internshipLoadHours: 0 }), '');
  const mig = C.migrateInternCatalogLoad({ seat: { internshipLoadHours: 0 } });
  assert.strictEqual(mig.seat.internshipLoadHours, null);
  assert.strictEqual(mig._migratedInternCatalog, true);
  const again = C.migrateInternCatalogLoad({ seat: { internshipLoadHours: 0 }, _migratedInternCatalog: true });
  assert.strictEqual(again.seat.internshipLoadHours, 0);
  assert.strictEqual(again.changed, false);
  const custom = C.migrateInternCatalogLoad({ seat: { internshipLoadHours: 2 } });
  assert.strictEqual(custom.seat.internshipLoadHours, 2);
});


t('evening classes stay 6:00–9:00 PM and are not converted MW→MWF', () => {
  assert.strictEqual(C.EVENING_BLOCK_START, 18 * 60);
  assert.strictEqual(C.EVENING_BLOCK_END, 21 * 60);
  assert.ok(C.isEveningStart(18 * 60));
  assert.ok(!C.isEveningStart(16 * 60 + 15));
  assert.strictEqual(C.eveningEndFor(18 * 60, 22 * 60), 21 * 60);
  assert.strictEqual(C.eveningEndFor(18 * 60, 21 * 60), 21 * 60);

  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (f) => C.addRow(m, Object.assign({ SUBJECT: 'ETDE', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Intro to PLCs' }, f)).row;
  const eve = add({ COURSE_NUMBER: '2133', BEGIN_TIME: '1800', END_TIME: '2100' });
  'MW'.split('').forEach(d => C.set(m, eve, d, d));
  const day = add({ COURSE_NUMBER: '1293', BEGIN_TIME: '0915', END_TIME: '1135' });
  'MW'.split('').forEach(d => C.set(m, day, d, d));
  assert.ok(C.isEveningMeeting(m, eve));
  assert.ok(!C.isEveningMeeting(m, day));
  assert.ok(C.isMwOnly(m, eve) && C.isMwOnly(m, day));
  assert.strictEqual(C.countMwSections(m), 1);
  const r = C.convertMwToMwf(m, { recalcEnd: true });
  assert.strictEqual(r.converted, 1);
  assert.deepStrictEqual(r.ids, [day.id]);
  assert.deepStrictEqual(C.meetingOf(m, eve).days, ['M', 'W']);
  assert.strictEqual(C.meetingOf(m, eve).b, 18 * 60);
  assert.strictEqual(C.meetingOf(m, eve).e, 21 * 60);
  assert.deepStrictEqual(C.meetingOf(m, day).days, ['M', 'W', 'F']);

  const m2 = C.modelFromAOA([C.HEADERS.slice()]);
  const timed = C.addRow(m2, { SUBJECT: 'ETDE', COURSE_NUMBER: '2223', BEGIN_TIME: '1800', END_TIME: '2100' }).row;
  C.autoPlace(m2, { snap: true });
  const ev = C.meetingOf(m2, timed);
  assert.strictEqual(ev.b, 18 * 60);
  assert.strictEqual(ev.e, 21 * 60);
  assert.ok(['M', 'T', 'W', 'R'].indexOf(ev.days.join('')) >= 0);
});


t('instructorCourseSummary groups classes, internships, online, and unscheduled hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (f) => C.addRow(m, Object.assign({
    SUBJECT: 'ETDE',
    CAMPUS_DESC: 'OSUIT-Okmulgee',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda',
    PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum',
    PERCENTAGE_OF_RESPONSIBILITY: 100
  }, f)).row;

  const c1 = add({ COURSE_REFERENCE_NUMBER: '101', COURSE_NUMBER: '1283', TITLE_SHORT_DESC: 'AC/DC Circuits I', SCHEDULE_DESC: 'Lecture', BEGIN_TIME: '0915', END_TIME: '1135', M: 'M', W: 'W', F: 'F' });
  const c2 = add({ COURSE_REFERENCE_NUMBER: '102', COURSE_NUMBER: '1283', TITLE_SHORT_DESC: 'AC/DC Circuits I', SCHEDULE_DESC: 'Lecture', BEGIN_TIME: '0915', END_TIME: '1135', T: 'T', R: 'R' });
  const i1 = add({ COURSE_REFERENCE_NUMBER: '201', COURSE_NUMBER: '4112', TITLE_SHORT_DESC: 'Electrical/Electronics Instrumentation Internship', SCHEDULE_DESC: 'Internship' });
  const i2 = add({ COURSE_REFERENCE_NUMBER: '202', COURSE_NUMBER: '4112', TITLE_SHORT_DESC: 'Electrical/Electronics Instrumentation Internship', SCHEDULE_DESC: 'Internship' });
  const onl = add({ COURSE_REFERENCE_NUMBER: '301', COURSE_NUMBER: '3223', TITLE_SHORT_DESC: 'Industrial Networks', SCHEDULE_DESC: 'Lecture', INSTRUCTION_METHOD_DESC: 'Online', CAMPUS_DESC: 'OSUIT-Online', ROOM: 'Web' });
  const half = add({ COURSE_REFERENCE_NUMBER: '401', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', SCHEDULE_DESC: 'Lecture', BEGIN_TIME: '1300', END_TIME: '1420', M: 'M', W: 'W', F: 'F', PERCENTAGE_OF_RESPONSIBILITY: 50 });
  // Second meeting of Circuits I CRN 101 must not double-count hours
  C.addRow(m, { COURSE_REFERENCE_NUMBER: '101', SUBJECT: 'ETDE', COURSE_NUMBER: '1283', TITLE_SHORT_DESC: 'AC/DC Circuits I', SCHEDULE_DESC: 'Lecture', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', PERCENTAGE_OF_RESPONSIBILITY: 100, BEGIN_TIME: '1800', END_TIME: '2100', T: 'T' });
  // Someone else's class is ignored
  C.addRow(m, { COURSE_REFERENCE_NUMBER: '999', SUBJECT: 'ETDE', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Introduction to PLCs', SCHEDULE_DESC: 'Combined lecture and lab', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Darrel', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cunningham', PERCENTAGE_OF_RESPONSIBILITY: 100, BEGIN_TIME: '0915', END_TIME: '1135', M: 'M', W: 'W', F: 'F' });

  const tot = C.instructorTotals(m);
  const sum = C.instructorCourseSummary(m, 'cullum|amanda');
  assert.strictEqual(sum.hours, tot['cullum|amanda'].hours);
  // 2×1283 @ 3h + 2×4112 @ 3h + 3223 online @ 3h + 1363 @ 1.5h = 16.5
  assert.strictEqual(sum.hours, 16.5);
  assert.strictEqual(sum.sections, 6);
  assert.strictEqual(sum.internCount, 2);
  assert.strictEqual(sum.onlineCount, 1);
  assert.strictEqual(sum.unscheduledCount, 3); // two internships + online (no days/times)
  assert.strictEqual(sum.courses.length, 4);

  const circuits = sum.courses.find((c) => c.key === 'ETDE 1283');
  assert.ok(circuits);
  assert.strictEqual(circuits.count, 2);
  assert.strictEqual(circuits.hours, 6);
  assert.strictEqual(circuits.scheduledCount, 2);
  assert.strictEqual(C.formatInstructorCourseLine(circuits), '2 × AC/DC Circuits I (ETDE 1283) — 6 hrs');
  assert.deepStrictEqual(circuits.sections.map((s) => s.id).sort(), [c1.id, c2.id].sort());

  const interns = sum.courses.find((c) => c.key === 'ETDE 4112');
  assert.ok(interns);
  assert.strictEqual(interns.count, 2);
  assert.strictEqual(interns.hours, 6);
  assert.strictEqual(interns.internCount, 2);
  assert.strictEqual(interns.unscheduledCount, 2);
  assert.ok(interns.sections.every((s) => s.intern && !s.scheduled && s.tags.indexOf('Internship') >= 0 && s.tags.indexOf('To place') >= 0));
  assert.strictEqual(C.formatInstructorCourseLine(interns), '2 × Electrical/Electronics Instrumentation Internship (ETDE 4112) — 6 hrs (Internship · To place)');

  const online = sum.courses.find((c) => c.key === 'ETDE 3223');
  assert.ok(online);
  assert.strictEqual(online.count, 1);
  assert.strictEqual(online.hours, 3);
  assert.strictEqual(online.onlineCount, 1);
  assert.ok(C.isOnlineRow(m, onl));
  assert.ok(online.sections[0].online);
  assert.ok(online.sections[0].tags.indexOf('Online') >= 0);
  assert.ok(online.sections[0].tags.indexOf('To place') >= 0);
  assert.ok(C.formatInstructorCourseLine(online).includes('Industrial Networks (ETDE 3223) — 3 hrs'));
  assert.ok(C.formatInstructorCourseLine(online).includes('Online'));

  const devices = sum.courses.find((c) => c.key === 'ETDE 1363');
  assert.strictEqual(devices.hours, 1.5);
  assert.strictEqual(devices.sections[0].pct, 50);
  assert.strictEqual(C.formatInstructorCourseLine(devices), '1 × Electronic Devices & Standards (ETDE 1363) — 1.5 hrs');

  // Online via campus / internet / 0% delivery also counts into hours
  const m2 = C.modelFromAOA([C.HEADERS.slice()]);
  const camp = C.addRow(m2, { SUBJECT: 'ETDE', COURSE_NUMBER: '3213', TITLE_SHORT_DESC: 'Project Management & Engineering Economics', SCHEDULE_DESC: 'Lecture', CAMPUS_DESC: 'Online', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', PERCENTAGE_OF_RESPONSIBILITY: 100 }).row;
  const net = C.addRow(m2, { SUBJECT: 'ETDE', COURSE_NUMBER: '3513', TITLE_SHORT_DESC: 'Programming for Instrumentation', SCHEDULE_DESC: 'Lecture', INSTRUCTION_METHOD_DESC: 'Internet', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', PERCENTAGE_OF_RESPONSIBILITY: 100 }).row;
  const zero = C.addRow(m2, { SUBJECT: 'ETDE', COURSE_NUMBER: '4133', TITLE_SHORT_DESC: 'Process Measurement & Control', SCHEDULE_DESC: 'Lecture', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', PERCENTAGE_OF_RESPONSIBILITY: 100 }).row;
  m2.ext = m2.ext || {}; m2.ext.f2f = {}; m2.ext.f2f[zero.id] = 0;
  assert.ok(C.isOnlineRow(m2, camp));
  assert.ok(C.isOnlineRow(m2, net));
  assert.ok(C.isOnlineRow(m2, zero));
  const sum2 = C.instructorCourseSummary(m2, 'cullum|amanda');
  assert.strictEqual(sum2.hours, C.instructorTotals(m2)['cullum|amanda'].hours);
  assert.strictEqual(sum2.hours, 9);
  assert.strictEqual(sum2.onlineCount, 3);
  assert.ok(sum2.courses.every((c) => c.onlineCount === 1));
  assert.ok(C.formatInstructorCourseLine(sum2.courses[0]).includes('Online'));

  // Hybrid is not treated as Online
  const m3 = C.modelFromAOA([C.HEADERS.slice()]);
  const hyb = C.addRow(m3, { SUBJECT: 'ETDE', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Introduction to PLCs', SCHEDULE_DESC: 'Combined lecture and lab', INSTRUCTION_METHOD_DESC: 'Blended / Hybrid', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum', PERCENTAGE_OF_RESPONSIBILITY: 100, BEGIN_TIME: '0915', END_TIME: '1135', M: 'M', W: 'W', F: 'F' }).row;
  assert.ok(!C.isOnlineRow(m3, hyb));
  const sum3 = C.instructorCourseSummary(m3, 'cullum|amanda');
  assert.strictEqual(sum3.onlineCount, 0);
  assert.strictEqual(sum3.hours, 3);
  assert.strictEqual(sum3.hours, C.instructorTotals(m3)['cullum|amanda'].hours);
});


t('sectionsNeeded: 20/12=2, 25/12=3, 12/12=1', () => {
  assert.strictEqual(C.sectionsNeeded(20, 12), 2);
  assert.strictEqual(C.sectionsNeeded(25, 12), 3);
  assert.strictEqual(C.sectionsNeeded(12, 12), 1);
  assert.strictEqual(C.sectionsNeeded(0, 12), 0);
  assert.strictEqual(C.sectionsNeeded(1, 12), 1);
  assert.strictEqual(C.DEFAULT_COHORT_CAP, 12);
});

t('cohortSectionNeeds: 20 students need 2 face-to-face sections at cap 12', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (crn, start, end, first) => {
    const r = C.addRow(m, {
      SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
      COURSE_REFERENCE_NUMBER: crn, MAXIMUM_ENROLLMENT: 12,
      PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: '',
      PERCENTAGE_OF_RESPONSIBILITY: 100, BEGIN_TIME: start, END_TIME: end, M: 'M', W: 'W', F: 'F'
    }).row;
    return r;
  };
  add('1001', '0915', '1135', 'Amanda');
  add('1002', '1300', '1520', 'Darrel');
  add('1003', '1530', '1750', 'Matthew');
  const settings = {
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 20 },
    cohortCap: 12
  };
  const needs = C.cohortSectionNeeds(m, settings);
  const c = needs.courses.find(x => x.key === 'ETDE 1343');
  assert.ok(c);
  assert.strictEqual(c.needed, 2);
  assert.strictEqual(c.current, 3);
  assert.strictEqual(c.extra, 1);
  assert.strictEqual(c.short, 0);
  assert.strictEqual(c.uncapped, false);
  assert.strictEqual(c.status, 'extra');
});

t('cohortSectionNeeds: 25 students need 3 sections; 12 students need 1', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2253', TITLE_SHORT_DESC: 'Hydraulics & Pneumatics', M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0915', END_TIME: '1135' });
  const a = C.cohortSectionNeeds(m, { cohortMap: { 'ETDE 2253': 'Semester 2 (AAS)' }, cohortStudents: { 'Semester 2 (AAS)': 25 }, cohortCap: 12 });
  assert.strictEqual(a.courses.find(x => x.key === 'ETDE 2253').needed, 3);
  assert.strictEqual(a.courses.find(x => x.key === 'ETDE 2253').short, 2);
  const b = C.cohortSectionNeeds(m, { cohortMap: { 'ETDE 2253': 'Semester 2 (AAS)' }, cohortStudents: { 'Semester 2 (AAS)': 12 }, cohortCap: 12 });
  assert.strictEqual(b.courses.find(x => x.key === 'ETDE 2253').needed, 1);
  assert.strictEqual(b.courses.find(x => x.key === 'ETDE 2253').status, 'ok');
});

t('online and internship courses are uncapped and are never auto-trimmed for headcount', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const on = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2133', TITLE_SHORT_DESC: 'Instrumentation', INSTRUCTION_METHOD_DESC: 'Online', CAMPUS_DESC: 'Online', SCHEDULE_DESC: 'Web', ROOM: 'ONLINE', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PERCENTAGE_OF_RESPONSIBILITY: 100 }).row;
  const intern = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2809', TITLE_SHORT_DESC: 'Electrical/Electronics Internship', INSTRUCTION_METHOD_DESC: 'Online', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Darrel', PERCENTAGE_OF_RESPONSIBILITY: 100 }).row;
  assert.ok(C.isOnlineRow(m, on));
  assert.ok(C.isInternshipRow(m, intern));
  const settings = {
    cohortMap: { 'ETDE 2133': 'Semester 5 (AAS)', 'ETDE 2809': 'AAS Electrical/Electronics' },
    cohortStudents: { 'Semester 5 (AAS)': 20, 'AAS Electrical/Electronics': 20 },
    cohortCap: 12,
    instructorRules: []
  };
  const needs = C.cohortSectionNeeds(m, settings);
  const online = needs.courses.find(x => x.key === 'ETDE 2133');
  const internC = needs.courses.find(x => x.key === 'ETDE 2809');
  assert.ok(online.uncapped); assert.strictEqual(online.needed, 1); assert.strictEqual(online.extra, 0);
  assert.ok(internC.uncapped); assert.strictEqual(internC.needed, 1); assert.strictEqual(internC.extra, 0);
  const plan = C.planCohortTrim(m, settings);
  assert.strictEqual(plan.remove.length, 0);
  assert.ok(!plan.remove.some(r => r.id === on.id || r.id === intern.id));
});

t('planCohortTrim removes the latest daytime section first (3:30 before 1:00 before 9:00) and never evening or Carlos', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (crn, start, end, first, days) => C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    COURSE_REFERENCE_NUMBER: crn, PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, BEGIN_TIME: start, END_TIME: end,
    M: days.indexOf('M') >= 0 ? 'M' : '', W: days.indexOf('W') >= 0 ? 'W' : '', F: days.indexOf('F') >= 0 ? 'F' : '',
    T: days.indexOf('T') >= 0 ? 'T' : '', R: days.indexOf('R') >= 0 ? 'R' : ''
  }).row;
  const early = add('2001', '0915', '1135', 'Amanda', 'MWF');
  const mid = add('2002', '1300', '1520', 'Darrel', 'MWF');
  const late = add('2003', '1530', '1750', 'Matthew', 'MWF');
  const eve = add('2004', '1800', '2100', 'Matthew', 'M');
  const carlos = add('2005', '1010', '1230', 'Carlos', 'MWF');
  const settings = {
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 20 }, // need 2 in-person sections
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }]
  };
  // 3 daytime + evening + Carlos = 5 in-person, need 2, extra 3. Eligible daytime: late, mid, early.
  const needs = C.cohortSectionNeeds(m, settings);
  const c = needs.courses.find(x => x.key === 'ETDE 1343');
  assert.strictEqual(c.needed, 2);
  assert.strictEqual(c.current, 5);
  assert.strictEqual(c.evening, 1);
  assert.strictEqual(c.extra, 3);
  const plan = C.planCohortTrim(m, settings);
  const removedIds = plan.remove.map(r => r.id);
  assert.deepStrictEqual(removedIds, [late.id, mid.id, early.id], 'trim latest first: 3:30, then 1:00, then 9:15, got ' + JSON.stringify(plan.remove.map(r => r.label)));
  assert.ok(removedIds.indexOf(eve.id) < 0, 'evening 6:00–9:00 PM must never be trimmed');
  assert.ok(removedIds.indexOf(carlos.id) < 0, 'Carlos must never be auto-trimmed');
  // Need 2, will keep evening + Carlos after trimming all 3 eligible daytime sections.
  const settingsOne = Object.assign({}, settings, { cohortStudents: { 'Semester 2 (AAS)': 12 } });
  const planOne = C.planCohortTrim(m, settingsOne);
  assert.ok(planOne.skippedProtected.some(p => p.id === carlos.id || /carlos|instructor|evening/i.test(p.reason + ' ' + (p.label || ''))), 'leftover extras should list protected sections');
  assert.ok(planOne.remove.indexOf && planOne.remove.every(r => r.id !== eve.id && r.id !== carlos.id));
  // 20 students / need 2: only trim the two latest daytime (3:30 and 1:00), keep 9:15 + evening + Carlos
  const planKeepEarly = C.planCohortTrim(m, Object.assign({}, settings, { cohortStudents: { 'Semester 2 (AAS)': 36 } }));
  // 36 students need 3; current 5, extra 2 → remove 3:30 and 1:00, keep 9:15, evening, Carlos
  assert.deepStrictEqual(planKeepEarly.remove.map(r => r.id), [late.id, mid.id]);
  const applied = C.applyCohortTrim(m, planKeepEarly);
  assert.strictEqual(applied.removed, 2);
  assert.ok(m.rows.every(r => r.id !== late.id && r.id !== mid.id));
  assert.ok(m.rows.some(r => r.id === eve.id));
  assert.ok(m.rows.some(r => r.id === carlos.id));
  assert.ok(m.rows.some(r => r.id === early.id));
});

t('seedInstructorRules only seeds when instructorRules is not yet an array', () => {
  const a = {};
  const seeded = C.seedInstructorRules(a);
  assert.ok(seeded.changed);
  assert.ok(Array.isArray(seeded.instructorRules) && seeded.instructorRules.length === 1);
  assert.strictEqual(seeded.instructorRules[0].name, 'Carlos');
  assert.strictEqual(seeded.instructorRules[0].earliestStart, '09:00');
  assert.strictEqual(seeded.instructorRules[0].protectFromTrim, true);
  const cleared = C.seedInstructorRules({ instructorRules: [] });
  assert.strictEqual(cleared.changed, false);
  assert.deepStrictEqual(cleared.instructorRules, []);
  const custom = { instructorRules: [{ name: 'Pat', earliestStart: '10:00', protectFromTrim: false }] };
  const kept = C.seedInstructorRules(custom);
  assert.strictEqual(kept.changed, false);
  assert.strictEqual(kept.instructorRules.length, 1);
  assert.strictEqual(kept.instructorRules[0].name, 'Pat');
});

t('Carlos cannot be placed before 9:00 AM and a manual earlier start is flagged', () => {
  const settings = { instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }] };
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const row = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Intro to PLCs',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Carlos', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0730', END_TIME: '0915'
  }).row;
  const conf = C.findConflicts(m, settings).filter(c => c.type === 'availability');
  assert.strictEqual(conf.length, 1);
  assert.ok(/Carlos can only work after 9:00 AM/.test(conf[0].message));
  // A already-placed 7:30 stays put (conflicts will flag it). Auto-place must not *suggest* or land a new start before 9:00.
  const row2 = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1373', TITLE_SHORT_DESC: 'Digital Systems',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Carlos', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100
  }).row;
  C.autoPlace(m, { settings: settings, blank: true });
  const m2 = C.meetingOf(m, row2);
  assert.ok(m2.scheduled, 'blank auto-place should still find a slot at or after 9:00 AM');
  assert.ok(m2.b >= 9 * 60, 'auto-place must not pick a start before 9:00, got ' + m2.b);
  const fits = C.findPlacements(m, { first: 'Carlos', last: '', subj: 'ETDE', num: '2113', settings: settings });
  assert.ok(Array.isArray(fits) && fits.length, 'expected placements at or after 9:00');
  fits.forEach(f => {
    const start = f.b != null ? f.b : f.start;
    if (start != null) assert.ok(start >= 9 * 60, 'findPlacements suggested ' + start);
  });
});

t('combineSections: same-course merge sums cap/enrollment, frees instructor hours, keeps survivor schedule', () => {
  const headers = C.HEADERS.concat(['ACTUAL_ENROLLMENT', 'SEATS_AVAILABLE']);
  const m = C.modelFromAOA([headers]);
  const keep = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    COURSE_REFERENCE_NUMBER: '3001', MAXIMUM_ENROLLMENT: 12, ACTUAL_ENROLLMENT: 10, SEATS_AVAILABLE: 2,
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, BUILDING: 'CEC', ROOM: '101',
    M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0915', END_TIME: '1135'
  }).row;
  const absorb = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    COURSE_REFERENCE_NUMBER: '3002', MAXIMUM_ENROLLMENT: 12, ACTUAL_ENROLLMENT: 8, SEATS_AVAILABLE: 4,
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Darrel', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, BUILDING: 'CEC', ROOM: '202',
    M: 'M', W: 'W', F: 'F', BEGIN_TIME: '1530', END_TIME: '1750'
  }).row;
  const before = C.instructorTotals(m);
  assert.ok(before['|amanda'] && before['|amanda'].hours === 3);
  assert.ok(before['|darrel'] && before['|darrel'].hours === 3);
  const out = C.combineSections(m, keep.id, absorb.id);
  assert.ok(out.ok, out.error);
  assert.strictEqual(out.sameCourse, true);
  assert.strictEqual(out.maximumEnrollment, 24);
  assert.strictEqual(out.actualEnrollment, 18);
  assert.strictEqual(out.seatsAvailable, 6);
  assert.strictEqual(C.get(m, keep, 'MAXIMUM_ENROLLMENT'), 24);
  assert.strictEqual(C.get(m, keep, 'ACTUAL_ENROLLMENT'), 18);
  assert.strictEqual(C.get(m, keep, 'SEATS_AVAILABLE'), 6);
  assert.strictEqual(C.get(m, keep, 'COURSE_REFERENCE_NUMBER'), '3001');
  assert.strictEqual(C.get(m, keep, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Amanda');
  assert.strictEqual(C.get(m, keep, 'BEGIN_TIME'), '0915');
  assert.strictEqual(C.get(m, keep, 'ROOM'), '101');
  assert.ok(!m.rows.some(r => r.id === absorb.id), 'absorbed section must be removed');
  const after = C.instructorTotals(m);
  assert.strictEqual(after['|amanda'].hours, 3);
  assert.ok(!after['|darrel'] || after['|darrel'].hours === 0, 'Darrel’s teaching load is freed');
  assert.ok(/Combined/.test(out.message));
  assert.strictEqual(C.combineSections(m, keep.id, keep.id).ok, false);
});

t('parseAsk and askSchedule understand cohort size and Carlos availability', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls', M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0915', END_TIME: '1135', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PERCENTAGE_OF_RESPONSIBILITY: 100 });
  const settings = {
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 20 },
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }]
  };
  assert.strictEqual(C.parseAsk('How many sections do we need for 20 students?').intent, 'cohort_size');
  assert.strictEqual(C.parseAsk('Can Carlos work before 9?').intent, 'availability');
  const size = C.askSchedule(m, 'How many sections are needed with 20 students in Semester 2?', { settings: settings });
  assert.strictEqual(size.intent, 'cohort_size');
  assert.ok(/2 section/.test(size.answer), size.answer);
  const avail = C.askSchedule(m, 'When can Carlos work?', { settings: settings });
  assert.strictEqual(avail.intent, 'availability');
  assert.ok(/Carlos can only work after 9:00 AM/.test(avail.answer), avail.answer);
});

t('object-form cohort entries migrate into the cohortStudents map', () => {
  const seeded = C.seedCohortSettings({
    cohorts: [{ name: 'Semester 2 (AAS)', students: 20 }, 'Semester 3 (AAS)'],
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' }
  });
  assert.ok(seeded.cohorts.indexOf('Semester 2 (AAS)') >= 0);
  assert.strictEqual(seeded.cohortStudents['Semester 2 (AAS)'], 20);
  assert.ok(!seeded.cohorts.some(c => c && typeof c === 'object'));
});


t('syncCohortSections: raising headcount 20 → 30 adds a 3rd section, places it, and increases instructor hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (crn, start, end, first) => C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    COURSE_REFERENCE_NUMBER: crn, MAXIMUM_ENROLLMENT: 12,
    PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, BUILDING: 'CEC', ROOM: '101',
    M: 'M', W: 'W', F: 'F', BEGIN_TIME: start, END_TIME: end
  }).row;
  add('4001', '0915', '1135', 'Amanda');
  add('4002', '1300', '1520', 'Darrel');
  C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '2113', TITLE_SHORT_DESC: 'Intro to PLCs',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Carlos', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '1010', END_TIME: '1230'
  });
  const settings = {
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 30 },
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }],
    seat: { target: 15, overload: 18 }
  };
  const beforeNeeds = C.cohortSectionNeeds(m, settings);
  const c0 = beforeNeeds.courses.find(x => x.key === 'ETDE 1343');
  assert.strictEqual(c0.needed, 3);
  assert.strictEqual(c0.current, 2);
  assert.strictEqual(c0.short, 1);
  const hoursBefore = C.instructorTotals(m);
  const totalBefore = Object.keys(hoursBefore).reduce((s, k) => s + hoursBefore[k].hours, 0);
  const out = C.syncCohortSections(m, settings);
  assert.strictEqual(out.addedCount, 1);
  assert.strictEqual(out.removedCount, 0);
  const added = out.added[0];
  const row = m.rows.find(r => r.id === added.id);
  assert.ok(row);
  assert.strictEqual(C.get(m, row, 'COURSE_REFERENCE_NUMBER'), '');
  assert.strictEqual(C.get(m, row, 'SUBJECT'), 'ETDE');
  assert.strictEqual(C.get(m, row, 'COURSE_NUMBER'), '1343');
  const meet = C.meetingOf(m, row);
  assert.ok(meet.scheduled, 'new section should be placed on the calendar');
  assert.ok(meet.b >= 9 * 60, 'Carlos (or anyone with a 9:00 AM rule) must not start before 9:00, got ' + meet.b);
  assert.ok(meet.days.join('') === 'MWF' || meet.days.join('') === 'TR');
  const hoursAfter = C.instructorTotals(m);
  const totalAfter = Object.keys(hoursAfter).reduce((s, k) => s + hoursAfter[k].hours, 0);
  assert.ok(totalAfter > totalBefore, 'instructor hours should increase, ' + totalBefore + ' → ' + totalAfter);
  const afterNeeds = C.cohortSectionNeeds(m, settings);
  assert.strictEqual(afterNeeds.courses.find(x => x.key === 'ETDE 1343').current, 3);
  assert.strictEqual(afterNeeds.courses.find(x => x.key === 'ETDE 1343').short, 0);
});

t('syncCohortSections: lowering headcount 30 → 20 trims the latest unprotected daytime section and decreases hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (crn, start, end, first) => C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    COURSE_REFERENCE_NUMBER: crn, PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: start, END_TIME: end
  }).row;
  const early = add('5001', '0915', '1135', 'Amanda');
  const mid = add('5002', '1300', '1520', 'Darrel');
  const late = add('5003', '1530', '1750', 'Matthew');
  const settings = {
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 20 },
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }]
  };
  const hoursBefore = C.instructorTotals(m);
  assert.ok(hoursBefore['|matthew'] && hoursBefore['|matthew'].hours === 3);
  const out = C.syncCohortSections(m, settings);
  assert.ok(out.removedCount >= 1);
  assert.ok(!m.rows.some(r => r.id === late.id), 'latest 3:30 PM section should be trimmed');
  assert.ok(m.rows.some(r => r.id === early.id) && m.rows.some(r => r.id === mid.id));
  const hoursAfter = C.instructorTotals(m);
  assert.ok(!hoursAfter['|matthew'] || hoursAfter['|matthew'].hours === 0, 'Matthew’s hours decrease after the trim');
  const after = C.cohortSectionNeeds(m, settings).courses.find(x => x.key === 'ETDE 1343');
  assert.strictEqual(after.current, 2);
  assert.strictEqual(after.extra, 0);
});

t('askSchedule: "add a Circuits I class" / "add ETDE 2113" places the section and increases instructor hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0915', END_TIME: '1135'
  });
  const settings = { instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }] };
  assert.strictEqual(C.parseAsk('add a Circuits I class').intent, 'place');
  assert.strictEqual(C.parseAsk('schedule another PLC class').intent, 'place');
  const before = C.instructorTotals(m);
  const res = C.askSchedule(m, 'add a Circuits I class', { settings, autoPlace: true, instructors: [{ first: 'Amanda', last: '' }] });
  assert.strictEqual(res.intent, 'place');
  assert.ok(res.autoApply);
  assert.ok(res.action && res.action.type === 'add_section');
  assert.strictEqual(res.action.subject, 'ETDE');
  assert.strictEqual(String(res.action.number), '1283');
  assert.ok(!res.action.conflicts);
  const applied = C.applyScheduleAction(m, res.action, { settings });
  assert.ok(applied.ok);
  const meet = C.meetingOf(m, applied.row);
  assert.ok(meet.scheduled);
  const after = C.instructorTotals(m);
  const sum = obj => Object.keys(obj).reduce((s, k) => s + obj[k].hours, 0);
  assert.ok(sum(after) > sum(before), 'hours should increase after adding Circuits I');

  const beforePlc = sum(C.instructorTotals(m));
  const plc = C.askSchedule(m, 'add ETDE 2113', { settings, autoPlace: true, instructors: [{ first: 'Amanda', last: '' }] });
  assert.ok(plc.action && plc.action.type === 'add_section');
  assert.strictEqual(String(plc.action.number), '2113');
  assert.ok(C.applyScheduleAction(m, plc.action, { settings }).ok);
  assert.ok(sum(C.instructorTotals(m)) > beforePlc);
});

t('mergeAskResult applies the local add-class action even when an external AI provider is active', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '2253', TITLE_SHORT_DESC: 'Hydraulics & Pneumatics',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Darrel', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0915', END_TIME: '1135'
  });
  const settings = { instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }] };
  const offline = C.askSchedule(m, 'I want to add a Circuits I class', { settings, autoPlace: true, instructors: [{ first: 'Darrel', last: '' }] });
  assert.ok(offline.action && offline.action.type === 'add_section');
  const aiOnlyText = { engine: 'ai', intent: 'place', autoApply: false, answer: 'Sure, I can add a Circuits I class for you.', action: null, options: [] };
  const merged = C.mergeAskResult(offline, aiOnlyText, { autoPlace: true });
  assert.ok(merged.autoApply, 'connected AI should still auto-apply the local calendar action');
  assert.ok(merged.action && merged.action.type === 'add_section');
  assert.strictEqual(String(merged.action.number), '1283');
  const before = Object.keys(C.instructorTotals(m)).reduce((s, k) => s + C.instructorTotals(m)[k].hours, 0);
  assert.ok(C.applyScheduleAction(m, merged.action, { settings }).ok);
  const after = Object.keys(C.instructorTotals(m)).reduce((s, k) => s + C.instructorTotals(m)[k].hours, 0);
  assert.ok(after > before);

  // Auto-place off: action is ready but autoApply follows the flag only when offline didn't already auto-apply from "add"
  const offlineAdd = C.askSchedule(m, 'add ETDE 2113', { settings, autoPlace: false, instructors: [{ first: 'Darrel', last: '' }] });
  // "add" still sets autoApply in parseAsk; merge with autoPlace false should still keep a usable action
  const mergedOff = C.mergeAskResult(offlineAdd, { engine: 'ai', answer: 'Here is a suggestion.', action: null }, { autoPlace: false });
  assert.ok(mergedOff.action && mergedOff.action.type === 'add_section');
});

t('askSchedule drop/remove skips protected evening and Carlos sections', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const eve = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Matthew', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', BEGIN_TIME: '1800', END_TIME: '2100'
  }).row;
  const day = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '1530', END_TIME: '1750'
  }).row;
  const settings = { instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }] };
  const res = C.askSchedule(m, 'drop a section of Motors and Controls', { settings, autoPlace: true });
  assert.strictEqual(res.intent, 'delete');
  assert.ok(res.action && res.action.type === 'delete_section');
  assert.strictEqual(res.action.rowId, day.id);
  assert.ok(C.applyScheduleAction(m, res.action, { settings }).ok);
  assert.ok(!m.rows.some(r => r.id === day.id));
  assert.ok(m.rows.some(r => r.id === eve.id), 'evening section stays');
});


t('canonicalCohortName and courseKey normalize aliases used in real Banner files', () => {
  assert.strictEqual(C.canonicalCohortName('Semester 2'), 'Semester 2 (AAS)');
  assert.strictEqual(C.canonicalCohortName('Sem 2'), 'Semester 2 (AAS)');
  assert.strictEqual(C.canonicalCohortName('semester 2 (aas)'), 'Semester 2 (AAS)');
  assert.strictEqual(C.canonicalCohortName('Semester 9 (BT)'), 'Semester 9 (BT)');
  assert.strictEqual(C.courseKey('ETDE', '1293.0'), 'ETDE 1293');
  assert.strictEqual(C.courseKey('ETDE1293', ''), 'ETDE 1293');
  assert.strictEqual(C.courseKey('ETDE  1293', ''), 'ETDE 1293');
});

t('ETDE 2183 Fiber Optic Fundamentals is the AAS technical elective in Semester 5', () => {
  const info = C.catalogInfo('ETDE', '2183');
  assert.strictEqual(info.title, 'Fiber Optic Fundamentals');
  assert.strictEqual(info.cr, 3);
  assert.strictEqual(info.lec, 2);
  assert.strictEqual(info.lab, 1);
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2183'], 'Semester 5 (AAS)');
  const seeded = C.seedCohortSettings({
    cohorts: C.DEFAULT_COHORTS.slice(),
    cohortMap: { 'ETDE 2133': 'Semester 5 (AAS)', 'ETDE 2273': 'Semester 5 (AAS)', 'ETDE 4112': 'Semester 9 (BT)' },
    _migratedFiberOpticsElective: undefined
  });
  assert.strictEqual(seeded.cohortMap['ETDE 2183'], 'Semester 5 (AAS)');
  assert.strictEqual(seeded._migratedFiberOpticsElective, true);
  // After the one-time migration, a later clear of just that row is not re-forced if the flag is already set and the user removed it? 
  // The flag is set after adding. A second seed with the flag and no mapping should not re-add if we honored a deliberate blank.
  const kept = C.seedCohortSettings({
    cohorts: C.DEFAULT_COHORTS.slice(),
    cohortMap: { 'ETDE 2133': 'Semester 5 (AAS)' },
    _migratedFiberOpticsElective: true,
    cohortsCleared: false
  });
  assert.ok(!kept.cohortMap['ETDE 2183'], 'do not re-insert after the one-time migration if the user removed it');
});

t('syncCohortSections actually removes extra daytime ETDE 1293/1343 sections from model.rows and updates hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = (subj, num, title, crn, start, end, first, days) => C.addRow(m, {
    SUBJECT: subj, COURSE_NUMBER: num, TITLE_SHORT_DESC: title, COURSE_REFERENCE_NUMBER: crn,
    PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100,
    M: days.indexOf('M') >= 0 ? 'M' : '', W: days.indexOf('W') >= 0 ? 'W' : '', F: days.indexOf('F') >= 0 ? 'F' : '',
    T: days.indexOf('T') >= 0 ? 'T' : '', R: days.indexOf('R') >= 0 ? 'R' : '',
    BEGIN_TIME: start, END_TIME: end, BUILDING: 'CEC', ROOM: '101'
  }).row;
  // Excel-like course number "1293.0" plus a glued subject should still count as ETDE 1293
  const cEarly = add('ETDE', '1293.0', 'AC/DC Circuits II', '6101', '0730', '0910', 'Amanda', 'MWF');
  const cLate = add('ETDE', '1293', 'AC/DC Circuits II', '6102', '1530', '1710', 'Darrel', 'MWF');
  const cEve = add('ETDE', '1293', 'AC/DC Circuits II', '6103', '1800', '2100', 'Matthew', 'M');
  const mEarly = add('ETDE', '1343', 'Motors & Controls', '6201', '0730', '0910', 'Amanda', 'MWF');
  const mLate = add('ETDE', '1343', 'Motors & Controls', '6202', '1300', '1440', 'Darrel', 'MWF');
  const mCarlos = add('ETDE', '1343', 'Motors & Controls', '6203', '1010', '1150', 'Carlos', 'MWF');
  const hoursBefore = C.instructorTotals(m);
  assert.ok((hoursBefore['|darrel'] && hoursBefore['|darrel'].hours) >= 3);
  // Headcount stored under the short name "Semester 2" must still apply to official Semester 2 (AAS) courses
  const settings = {
    cohortMap: { 'ETDE 1293': 'Semester 2 (AAS)', 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2': 12 }, // need 1 in-person section of each
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }]
  };
  const needs = C.cohortSectionNeeds(m, settings);
  const cii = needs.courses.find(x => x.key === 'ETDE 1293');
  const mot = needs.courses.find(x => x.key === 'ETDE 1343');
  assert.ok(cii && mot, 'courses must be recognized despite 1293.0 / Semester 2 alias');
  assert.strictEqual(cii.needed, 1);
  assert.ok(cii.current >= 3 && cii.extra >= 1);
  assert.strictEqual(mot.needed, 1);
  const out = C.syncCohortSections(m, settings);
  assert.ok(out.removedCount >= 2, 'extra daytime sections must actually be deleted, removed=' + out.removedCount);
  // Latest unprotected daytime sections go first
  assert.ok(!m.rows.some(r => r.id === cLate.id), 'later Circuits II 3:30 must leave model.rows');
  assert.ok(!m.rows.some(r => r.id === mLate.id), 'later Motors 1:00 must leave model.rows');
  // Evening and Carlos stay
  assert.ok(m.rows.some(r => r.id === cEve.id), 'evening Circuits II stays');
  assert.ok(m.rows.some(r => r.id === mCarlos.id), 'Carlos’s Motors section stays');
  // Calendar scheduled rows no longer include the trimmed classes
  const scheduledIds = m.rows.filter(r => C.meetingOf(m, r).scheduled).map(r => r.id);
  assert.ok(scheduledIds.indexOf(cLate.id) < 0 && scheduledIds.indexOf(mLate.id) < 0);
  const hoursAfter = C.instructorTotals(m);
  assert.ok(!hoursAfter['|darrel'] || hoursAfter['|darrel'].hours < hoursBefore['|darrel'].hours, 'Darrel’s hours decrease after the trim');
  // 7:30 cards may remain if they were kept as the earliest needed daytime sections, plus evening/Carlos
});

t('entering 0 students trims unprotected daytime sections for that cohort', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const a = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0730', END_TIME: '0910' }).row;
  const eve = C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1343', TITLE_SHORT_DESC: 'Motors & Controls', PRIMARY_INSTRUCTOR_FIRST_NAME: 'Matthew', PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', BEGIN_TIME: '1800', END_TIME: '2100' }).row;
  const settings = {
    cohortMap: { 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 0 },
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }]
  };
  const needs = C.cohortSectionNeeds(m, settings);
  const c = needs.courses.find(x => x.key === 'ETDE 1343');
  assert.strictEqual(c.needed, 0);
  assert.ok(c.extra >= 1);
  const out = C.syncCohortSections(m, settings);
  assert.ok(!m.rows.some(r => r.id === a.id), 'daytime section removed when student count is 0');
  assert.ok(m.rows.some(r => r.id === eve.id), 'evening section is still protected');
  assert.ok(out.removedCount >= 1);
});

t('cohort auto-add does not stack a new Sem 2 section on top of another Sem 2 class at 7:30 AM', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '1293', TITLE_SHORT_DESC: 'AC/DC Circuits II',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '0730', END_TIME: '0910',
    BUILDING: 'CEC', ROOM: '101'
  });
  // Motors is short: 20 students need 2, none exist yet
  const settings = {
    cohortMap: { 'ETDE 1293': 'Semester 2 (AAS)', 'ETDE 1343': 'Semester 2 (AAS)' },
    cohortStudents: { 'Semester 2 (AAS)': 20 },
    cohortCap: 12,
    instructorRules: [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }]
  };
  const out = C.syncCohortSections(m, settings, { strictCohort: true });
  assert.ok(out.addedCount >= 1, 'missing Motors sections should be added');
  const motors = m.rows.filter(r => C.courseKey(C.get(m, r, 'SUBJECT'), C.get(m, r, 'COURSE_NUMBER')) === 'ETDE 1343');
  assert.ok(motors.length >= 1);
  motors.forEach(r => {
    const meet = C.meetingOf(m, r);
    if (!meet.scheduled) return;
    const on730MWF = meet.b === 7 * 60 + 30 && meet.days.join('') === 'MWF';
    assert.ok(!on730MWF, 'new Motors section must not be stacked on the Sem 2 Circuits II 7:30 AM MWF slot');
  });
});


t('parseAsk understands give/move/remove follow-ups and does not break cohort assign', () => {
  assert.strictEqual(C.parseAsk('can you give it to matthew').intent, 'reassign');
  assert.ok(C.parseAsk('can you give it to matthew').itRef);
  assert.strictEqual(C.parseAsk('give ETDE 2183 to Matthew').intent, 'reassign');
  assert.strictEqual(C.parseAsk("give one of Amanda's classes to Matthew").intent, 'reassign');
  assert.strictEqual(C.parseAsk('switch that to Darrel').intent, 'reassign');
  const fit = C.parseAsk('which ever one will fit his schedule');
  assert.strictEqual(fit.intent, 'reassign');
  assert.ok(fit.fitBest);
  assert.strictEqual(C.parseAsk('move it to TR').intent, 'move');
  assert.ok(C.parseAsk('move it to TR').itRef);
  assert.strictEqual(C.parseAsk('move it to 10:00 AM').intent, 'move');
  assert.strictEqual(C.parseAsk('put it in SET 007').intent, 'move');
  assert.strictEqual(C.parseAsk('remove it').intent, 'delete');
  assert.strictEqual(C.parseAsk('Assign ETDE 2183 to Semester 3').intent, 'assign_cohort');
  assert.strictEqual(C.parseAsk('add a Fiber Optics class for Amanda').intent, 'place');
});

t('askSchedule follow-up "can you give it to matthew" reassigns lastAskRowId and updates hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const add = C.askSchedule(m, 'add a Fiber Optics class for Amanda', { autoPlace: true, instructors: [{ first: 'Amanda', last: '' }, { first: 'Matthew', last: '' }] });
  assert.ok(add.action && add.action.type === 'add_section');
  const placed = C.applyScheduleAction(m, add.action);
  assert.ok(placed.ok && placed.id != null);
  const before = C.instructorTotals(m);
  const amandaBefore = C.hoursOfTotals(before, 'Amanda', '') + C.hoursOfTotals(before, 'Amanda', 'Cullum');
  assert.ok(amandaBefore >= 3, 'Amanda should have the new class hours, got ' + amandaBefore);
  const res = C.askSchedule(m, 'can you give it to matthew', {
    autoPlace: true, lastAskRowId: placed.id,
    instructors: [{ first: 'Amanda', last: '' }, { first: 'Matthew', last: '' }]
  });
  assert.strictEqual(res.intent, 'reassign');
  assert.ok(res.action && res.action.type === 'reassign_section');
  assert.strictEqual(res.action.rowId, placed.id);
  assert.ok(/^matthew$/i.test(res.action.first));
  assert.ok(res.autoApply);
  const out = C.applyScheduleAction(m, res.action);
  assert.ok(out.ok);
  const after = C.instructorTotals(m);
  const amandaAfter = C.hoursOfTotals(after, 'Amanda', '') + C.hoursOfTotals(after, 'Amanda', 'Cullum');
  const matthewAfter = C.hoursOfTotals(after, 'Matthew', '') + C.hoursOfTotals(after, 'Matthew', 'Williams');
  const matthewBefore = C.hoursOfTotals(before, 'Matthew', '') + C.hoursOfTotals(before, 'Matthew', 'Williams');
  assert.ok(amandaAfter < amandaBefore, 'Amanda hours should go down: ' + amandaBefore + ' → ' + amandaAfter);
  assert.ok(matthewAfter > matthewBefore, 'Matthew hours should go up: ' + matthewBefore + ' → ' + matthewAfter);
  const inst = (C.get(m, out.row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '');
  assert.ok(/^matthew$/i.test(inst));
  const delta = C.formatHoursDelta(before, after);
  assert.ok(/Amanda/.test(delta) && /Matthew/.test(delta));
});

t('whichever one fits / give one of Amanda’s classes to Matthew picks a conflict-free section and updates hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const mk = (subj, num, title, first, start, days) => C.addRow(m, {
    SUBJECT: subj, COURSE_NUMBER: num, TITLE_SHORT_DESC: title,
    PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100,
    M: days.indexOf('M') >= 0 ? 'M' : '', W: days.indexOf('W') >= 0 ? 'W' : '', F: days.indexOf('F') >= 0 ? 'F' : '',
    T: days.indexOf('T') >= 0 ? 'T' : '', R: days.indexOf('R') >= 0 ? 'R' : '',
    BEGIN_TIME: start, END_TIME: start === '0730' ? '0910' : '1150', BUILDING: 'CEC', ROOM: first === 'Matthew' ? '200' : '101'
  }).row;
  const mattBusy = mk('ETDE', '1363', 'Electronic Devices', 'Matthew', '0730', 'MWF');
  const fiber = mk('ETDE', '2183', 'Fiber Optic Fundamentals', 'Amanda', '0730', 'MWF'); // overlaps Matthew
  const circuits = mk('ETDE', '1283', 'AC/DC Circuits I', 'Amanda', '1000', 'MWF'); // free for Matthew
  const before = C.instructorTotals(m);
  const res = C.askSchedule(m, "give one of Amanda's classes to Matthew", {
    autoPlace: true, lastAskRowId: fiber.id,
    instructors: [{ first: 'Amanda', last: '' }, { first: 'Matthew', last: '' }]
  });
  assert.strictEqual(res.intent, 'reassign');
  assert.ok(res.action && res.action.type === 'reassign_section' && res.autoApply, res.answer);
  assert.strictEqual(res.action.conflicts, 0);
  // Should pick the 10:00 Circuits I (same-slot fit) rather than stacking Fiber on Matthew at 7:30
  assert.strictEqual(res.action.rowId, circuits.id);
  const out = C.applyScheduleAction(m, res.action);
  assert.ok(out.ok);
  const after = C.instructorTotals(m);
  const amandaBefore = C.hoursOfTotals(before, 'Amanda', '') + C.hoursOfTotals(before, 'Amanda', 'Cullum');
  const amandaAfter = C.hoursOfTotals(after, 'Amanda', '') + C.hoursOfTotals(after, 'Amanda', 'Cullum');
  const matthewBefore = C.hoursOfTotals(before, 'Matthew', '') + C.hoursOfTotals(before, 'Matthew', 'Williams');
  const matthewAfter = C.hoursOfTotals(after, 'Matthew', '') + C.hoursOfTotals(after, 'Matthew', 'Williams');
  assert.ok(amandaAfter < amandaBefore);
  assert.ok(matthewAfter > matthewBefore);
  assert.strictEqual(C.get(m, circuits, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Matthew');
  assert.strictEqual(C.get(m, fiber, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Amanda');
  assert.strictEqual(C.get(m, mattBusy, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Matthew');

  const resFit = C.askSchedule(m, 'which ever one will fit his schedule', {
    autoPlace: true, lastAskRowId: fiber.id,
    askHistory: [
      { role: 'user', text: 'can you give it to matthew' },
      { role: 'assistant', text: 'Please specify which course you would like to assign to Matthew.' }
    ],
    instructors: [{ first: 'Amanda', last: '' }, { first: 'Matthew', last: '' }]
  });
  // Fiber still on Amanda at 7:30, which conflicts with Matthew; auto-move or skip. Since Circuits was already given,
  // remaining Amanda class is Fiber — should auto-move it to a free slot rather than stack at 7:30.
  assert.strictEqual(resFit.intent, 'reassign');
  if (resFit.action && resFit.action.conflicts === 0) {
    C.applyScheduleAction(m, resFit.action);
    const fiberNow = m.rows.find(r => r.id === fiber.id);
    const meet = C.meetingOf(m, fiberNow);
    const on730 = meet.scheduled && meet.b === 7 * 60 + 30 && /Matthew/i.test(C.get(m, fiberNow, 'PRIMARY_INSTRUCTOR_FIRST_NAME'));
    assert.ok(!on730, 'should not stack Fiber on Matthew’s 7:30 class');
  }
});

t('extractSchedulerAction parses a Gemini scheduler-action block, strips it from visible text, and applyScheduleAction mutates hours', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  const row = C.addRow(m, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '2183', TITLE_SHORT_DESC: 'Fiber Optic Fundamentals',
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: '',
    PERCENTAGE_OF_RESPONSIBILITY: 100, M: 'M', W: 'W', F: 'F', BEGIN_TIME: '1115', END_TIME: '1210',
    BUILDING: 'SET', ROOM: '005'
  }).row;
  const raw = 'Sure, I can give Fiber Optics to Matthew at its current time.\n\n```scheduler-action\n' +
    JSON.stringify({ type: 'reassign_section', rowId: row.id, first: 'Matthew', last: 'Williams', label: 'ETDE 2183 Fiber Optic Fundamentals' }) +
    '\n```\n';
  const ex = C.extractSchedulerAction(raw);
  assert.ok(ex.action && ex.action.type === 'reassign_section');
  assert.strictEqual(ex.action.rowId, row.id);
  assert.ok(!/scheduler-action/.test(ex.text));
  assert.ok(/give Fiber Optics to Matthew/.test(ex.text));
  const before = C.instructorTotals(m);
  const out = C.applyScheduleAction(m, ex.action);
  assert.ok(out.ok);
  assert.strictEqual(C.get(m, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Matthew');
  const after = C.instructorTotals(m);
  assert.ok((C.hoursOfTotals(after, 'Amanda', '') + C.hoursOfTotals(after, 'Amanda', 'Cullum')) <
            (C.hoursOfTotals(before, 'Amanda', '') + C.hoursOfTotals(before, 'Amanda', 'Cullum')));
  assert.ok((C.hoursOfTotals(after, 'Matthew', 'Williams') + C.hoursOfTotals(after, 'Matthew', '')) >
            (C.hoursOfTotals(before, 'Matthew', 'Williams') + C.hoursOfTotals(before, 'Matthew', '')));
  const confirm = C.formatAskActionConfirm(ex.action, C.formatHoursDelta(before, after));
  assert.ok(/^✅/.test(confirm) && /Reassigned/.test(confirm));

  const moved = C.extractSchedulerAction('Moved it.\n```json\n' + JSON.stringify({ type: 'move_section', rowId: row.id, days: 'TR', beginHHMM: '1000', endHHMM: '1140', building: 'SET', room: '007' }) + '\n```');
  assert.strictEqual(moved.action.type, 'move_section');
  const mv = C.applyScheduleAction(m, moved.action);
  assert.ok(mv.ok);
  assert.strictEqual(C.meetingOf(m, row).days.join(''), 'TR');
  assert.strictEqual(C.get(m, row, 'BEGIN_TIME'), '1000');
  assert.strictEqual(C.get(m, row, 'ROOM'), '007');

  const dropped = C.extractSchedulerAction('Removing that section.\n```scheduler-action\n{"type":"delete_section","rowId":' + row.id + '}\n```');
  assert.strictEqual(dropped.action.type, 'delete_section');
  assert.ok(C.applyScheduleAction(m, dropped.action).ok);
  assert.ok(!m.rows.some(r => r.id === row.id));
});

t('formatAskPromptForExternalAI includes conversation history, last acted-on section, and the scheduler-action protocol', () => {
  const prompt = C.formatAskPromptForExternalAI('can you give it to matthew', { sections: [] }, {
    askHistory: [
      { role: 'user', text: 'Add a Fiber Optics class for Amanda' },
      { role: 'assistant', text: 'Placed ETDE 2183 for Amanda on MWF 11:15 AM–12:10 PM in SET 005.' }
    ],
    lastAskSection: { rowId: 12, course: 'ETDE 2183', title: 'Fiber Optic Fundamentals', instructor: 'Amanda', days: 'MWF', startLabel: '11:15 AM', endLabel: '12:10 PM', building: 'SET', room: '005' }
  });
  assert.ok(/scheduler-action/.test(prompt));
  assert.ok(/no CRNs or employee IDs/.test(prompt));
  assert.ok(/can you give it to matthew/.test(prompt));
  assert.ok(/Add a Fiber Optics class for Amanda/.test(prompt));
  assert.ok(/Last acted-on section/.test(prompt) && /ETDE 2183/.test(prompt) && /rowId 12/.test(prompt));
});


t('catalogCourseFromTitle maps official OSUIT short titles, including internships and Fiber Optics', () => {
  const m = (title) => C.catalogCourseFromTitle(title);
  assert.strictEqual(m('Motors & Controls').key, 'ETDE 1343');
  assert.strictEqual(m('Motors and Controls').key, 'ETDE 1343');
  assert.strictEqual(m('Electronic Devices').key, 'ETDE 1363');
  assert.strictEqual(m('Electronic Devices & Standards').info.cr, 3);
  assert.strictEqual(m('PLC Applications').key, 'ETDE 3143');
  assert.strictEqual(m('AC/DC Circuits II').key, 'ETDE 1293');
  assert.strictEqual(m('Circuits II').key, 'ETDE 1293');
  assert.strictEqual(m('Electrical Power Distribution').key, 'ETDE 2223');
  assert.strictEqual(m('Hydraulics & Pneumatics').key, 'ETDE 2253');
  assert.strictEqual(m('Industrial Networks').key, 'ETDE 3223');
  assert.strictEqual(m('Heat Transfer & Fluid Mechanics').key, 'ETDE 3313');
  assert.strictEqual(m('Instrumentation').key, 'ETDE 2133');
  assert.strictEqual(m('Fiber Optics').key, 'ETDE 2183');
  assert.strictEqual(m('Fiber Optic Fundamentals').info.cr, 3);
  assert.strictEqual(m('AAS Internship').key, 'ETDE 2809');
  assert.strictEqual(m('AAS Internship').info.cr, 9);
  assert.strictEqual(m('BT Internship').key, 'ETDE 4112');
  assert.strictEqual(m('BT Internship').info.cr, 12);
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2809'], 'AAS Electrical/Electronics');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 4112'], 'Semester 9 (BT)');
  assert.strictEqual(C.DEFAULT_COHORT_MAP['ETDE 2183'], 'Semester 5 (AAS)');
});

t('parseMasterTimeRange infers AM/PM and preserves evening 6:00–9:00 PM', () => {
  const a = C.parseMasterTimeRange('8:00–10:10 AM');
  assert.strictEqual(a.beginHHMM, '0800'); assert.strictEqual(a.endHHMM, '1010');
  const b = C.parseMasterTimeRange('10:30 AM–12:40 PM');
  assert.strictEqual(b.beginHHMM, '1030'); assert.strictEqual(b.endHHMM, '1240');
  const c = C.parseMasterTimeRange('12:00–2:15 PM');
  assert.strictEqual(c.beginHHMM, '1200'); assert.strictEqual(c.endHHMM, '1415');
  const d = C.parseMasterTimeRange('6:00–9:00 PM');
  assert.strictEqual(d.beginHHMM, '1800'); assert.strictEqual(d.endHHMM, '2100');
  const e = C.parseMasterTimeRange('11:00-12:30 PM');
  assert.strictEqual(e.beginHHMM, '1100'); assert.strictEqual(e.endHHMM, '1230');
  const off = C.parseMasterTimeRange('Off campus');
  assert.ok(off.offCampus && off.begin == null && off.end == null);
  assert.ok(C.isTulsaText('Electronic Devices – Tulsa') && C.isTulsaText('Instrumentation (Tulsa)') && !C.isTulsaText('Motors & Controls'));
});

t('parseMasterSchedule detects instructor blocks, maps catalog hours, parses enrollment, and skips Tulsa classes', () => {
  const text = [
    'Revised master teaching schedule',
    'Alex Rivera',
    '',
    'Course\tCRN\tTime\tRoom\tEnrolled',
    'Motors & Controls\t10001\t8:00–10:10 AM\t009\t6/10',
    'Electronic Devices\t10002\t6:00–9:00 PM\t011\t10/10',
    'PLC Applications\t10003\t8:00–9:50 AM\t11B\t7/7',
    'AAS Internship\t10004\tOff campus\t—\t3/3',
    'BT Internship\t10005\tOff campus\t—\t12/21',
    'Electronic Devices – Tulsa\t10006\t6:00–8:20 PM\t1303\t7/10',
    'AC/DC Circuits II\t10007\t10:30 AM–12:40 PM\t007\t8/10',
    '',
    'Total: 6 sections · 18 credit hours · 43 course enrollments',
    'Jordan Blake',
    'Course\tCRN\tTime\tRoom\tEnrolled',
    'Electrical Power Distribution\t10009\t8:00–9:25 AM\t210\t9/12',
    'Industrial Networks\t10010\t10:00–11:25 AM\t005\t6/10',
    'Heat Transfer & Fluid Mechanics\t10011\t1:00–2:40 PM\t007\t4/8',
    'Instrumentation – Tulsa\t10012\t6:00–8:20 PM\t1322\t7/10',
    'Fiber Optics\t10013\t9:15–10:10 AM\t210\t8/12'
  ].join('\n');
  assert.ok(C.looksLikeMasterSchedule(text));
  const p = C.parsePaste(text);
  assert.strictEqual(p.source, 'master-schedule');
  assert.strictEqual(p.skippedTulsa, 2);
  assert.strictEqual(p.rows, 10);
  assert.ok(!p.model.rows.some(r => /Tulsa/i.test(C.get(p.model, r, 'TITLE_SHORT_DESC'))));
  const byCrn = {};
  p.model.rows.forEach(r => { byCrn[C.get(p.model, r, 'COURSE_REFERENCE_NUMBER')] = r; });
  assert.ok(!byCrn['10006'] && !byCrn['10012']);
  const motors = byCrn['10001'];
  assert.strictEqual(C.courseKey(C.get(p.model, motors, 'SUBJECT'), C.get(p.model, motors, 'COURSE_NUMBER')), 'ETDE 1343');
  assert.strictEqual(C.get(p.model, motors, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Alex');
  assert.strictEqual(C.get(p.model, motors, 'BEGIN_TIME'), '0800');
  assert.strictEqual(C.get(p.model, motors, 'END_TIME'), '1010');
  assert.strictEqual(C.get(p.model, motors, 'ROOM'), '009');
  assert.strictEqual(C.get(p.model, motors, 'MAXIMUM_ENROLLMENT'), '10');
  assert.strictEqual(motors.enrolled, 6);
  const eve = byCrn['10002'];
  assert.strictEqual(C.get(p.model, eve, 'BEGIN_TIME'), '1800');
  assert.strictEqual(C.get(p.model, eve, 'END_TIME'), '2100');
  assert.strictEqual(C.catalogInfo('ETDE', '1363').title, 'Electronic Devices & Standards');
  const aas = byCrn['10004'], bt = byCrn['10005'];
  assert.ok(C.isInternshipRow(p.model, aas) && C.isInternshipRow(p.model, bt));
  assert.strictEqual(C.courseKey(C.get(p.model, aas, 'SUBJECT'), C.get(p.model, aas, 'COURSE_NUMBER')), 'ETDE 2809');
  assert.strictEqual(C.courseKey(C.get(p.model, bt, 'SUBJECT'), C.get(p.model, bt, 'COURSE_NUMBER')), 'ETDE 4112');
  assert.ok(!C.meetingOf(p.model, aas).scheduled && !C.meetingOf(p.model, bt).scheduled);
  assert.strictEqual(C.get(p.model, byCrn['10007'], 'BEGIN_TIME'), '1030');
  assert.strictEqual(C.get(p.model, byCrn['10007'], 'END_TIME'), '1240');
  assert.strictEqual(C.get(p.model, byCrn['10013'], 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Jordan');
  assert.strictEqual(C.courseKey(C.get(p.model, byCrn['10013'], 'SUBJECT'), C.get(p.model, byCrn['10013'], 'COURSE_NUMBER')), 'ETDE 2183');
  const hours = C.instructorTotals(p.model, {});
  // Alex: Motors 3 + Devices 3 + PLC 3 + Circuits II 3 + intern 3 + intern 3 = 18
  const alex = C.hoursOfTotals(hours, 'Alex', 'Rivera');
  assert.strictEqual(alex, 18);
  const jordan = C.hoursOfTotals(hours, 'Jordan', 'Blake');
  assert.strictEqual(jordan, 12); // power 3 + networks 3 + heat 3 + fiber 3

  const kept = C.parsePaste(text, { ignoreTulsa: false });
  assert.strictEqual(kept.skippedTulsa, 0);
  assert.strictEqual(kept.rows, 12);
  assert.ok(kept.model.rows.some(r => /Tulsa/i.test(C.get(kept.model, r, 'TITLE_SHORT_DESC'))));
});

t('assignImportedDays gives overlapping dayless sections MWF vs TR and leaves evening times alone', () => {
  const text = [
    'Revised master teaching schedule',
    'Sam Chen',
    'Course\tCRN\tTime\tRoom\tEnrolled',
    'Motors & Controls\t20001\t8:00–10:10 AM\t009\t6/10',
    'PLC Applications\t20002\t8:00–9:50 AM\t11B\t7/7',
    'Electronic Devices\t20003\t6:00–9:00 PM\t011\t8/10',
    'AAS Internship\t20004\tOff campus\t—\t2/3'
  ].join('\n');
  const p = C.parsePaste(text);
  const days = C.assignImportedDays(p.model, { settings: {} });
  assert.ok(days.assigned >= 3);
  const byCrn = {};
  p.model.rows.forEach(r => { byCrn[C.get(p.model, r, 'COURSE_REFERENCE_NUMBER')] = r; });
  const motors = C.meetingOf(p.model, byCrn['20001']);
  const plc = C.meetingOf(p.model, byCrn['20002']);
  const eve = C.meetingOf(p.model, byCrn['20003']);
  const intern = C.meetingOf(p.model, byCrn['20004']);
  assert.ok(motors.scheduled && plc.scheduled);
  assert.ok(motors.days.join('') !== plc.days.join(''), 'overlapping same-instructor sections must not share a day pattern');
  assert.ok(['MWF', 'TR'].indexOf(motors.days.join('')) >= 0 && ['MWF', 'TR'].indexOf(plc.days.join('')) >= 0);
  assert.strictEqual(motors.b, 8 * 60);
  assert.strictEqual(motors.e, 10 * 60 + 10);
  assert.strictEqual(eve.b, 18 * 60);
  assert.strictEqual(eve.e, 21 * 60);
  assert.ok(eve.days.length === 1, 'evening class uses a single night');
  assert.ok(!intern.scheduled, 'internship stays off the weekly grid');
  const conflicts = C.findConflicts(p.model, {}).filter(c => c.type === 'instructor' || c.type === 'room');
  assert.strictEqual(conflicts.length, 0);
});

t('stripTulsaRows removes Tulsa sections from a Banner-style model and is toggleable', () => {
  const m = C.modelFromAOA([C.HEADERS.slice()]);
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards', COURSE_REFERENCE_NUMBER: '30001', CAMPUS_DESC: 'Okmulgee', BEGIN_TIME: '1800', END_TIME: '2100', M: 'M' });
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices – Tulsa', COURSE_REFERENCE_NUMBER: '30002', CAMPUS_DESC: 'Tulsa', BEGIN_TIME: '1800', END_TIME: '2020', M: 'T' });
  C.addRow(m, { SUBJECT: 'ETDE', COURSE_NUMBER: '2133', TITLE_SHORT_DESC: 'Instrumentation', COURSE_REFERENCE_NUMBER: '30003', CAMPUS_DESC: 'Tulsa', BUILDING: 'TMH', ROOM: '9901' });
  assert.ok(C.isTulsaRow(m, m.rows[1]) && C.isTulsaRow(m, m.rows[2]) && !C.isTulsaRow(m, m.rows[0]));
  const skipped = C.stripTulsaRows(m);
  assert.strictEqual(skipped, 2);
  assert.strictEqual(m.rows.length, 1);
  assert.strictEqual(C.get(m, m.rows[0], 'COURSE_REFERENCE_NUMBER'), '30001');
});

t('multi-space master schedule rows still parse when tabs became spaces', () => {
  const text = [
    'Riley Patel',
    'Course  CRN  Time  Room  Enrolled',
    'Hydraulics & Pneumatics  40001  12:00–2:15 PM  005  5/10',
    'Instrumentation  40002  9:15–10:40 AM  11A  8/12'
  ].join('\n');
  const p = C.parseMasterSchedule(text);
  assert.ok(!p.error && p.rows === 2, p.error);
  const hyd = p.model.rows[0], inst = p.model.rows[1];
  assert.strictEqual(C.courseKey(C.get(p.model, hyd, 'SUBJECT'), C.get(p.model, hyd, 'COURSE_NUMBER')), 'ETDE 2253');
  assert.strictEqual(C.get(p.model, hyd, 'BEGIN_TIME'), '1200');
  assert.strictEqual(C.get(p.model, hyd, 'END_TIME'), '1415');
  assert.strictEqual(hyd.enrolled, 5);
  assert.strictEqual(C.courseKey(C.get(p.model, inst, 'SUBJECT'), C.get(p.model, inst, 'COURSE_NUMBER')), 'ETDE 2133');
  assert.strictEqual(C.get(p.model, inst, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Riley');
});

t('import exclusions match Tulsa and Tadd without mutating the source rows', () => {
  const headers = ['SUBJECT', 'COURSE_NUMBER', 'CAMPUS_DESC', 'PRIMARY_INSTRUCTOR_FIRST_NAME', 'PRIMARY_INSTRUCTOR_LAST_NAME'];
  const rows = [headers, ['DEMO', '1001', 'Tulsa Campus', 'Pat', 'Example'],
    ['DEMO', '1002', 'Okmulgee', 'Tadd A.', 'Schowengerdt'], ['DEMO', '1003', 'Okmulgee', '', 'SCHOWENGERT, TADD'],
    ['DEMO', '1004', 'Okmulgee', 'Pat', 'Schowengerdt'], ['DEMO', '1005', 'Okmulgee', 'Tadd', 'Example']];
  const before = JSON.stringify(rows);
  const model = C.modelFromAOA(rows);
  assert.deepStrictEqual(C.excludeImportedRows(model), { skippedTulsa: 1, skippedInstructor: 2 });
  assert.deepStrictEqual(model.rows.map(row => C.get(model, row, 'COURSE_NUMBER')), ['1004', '1005']);
  assert.strictEqual(JSON.stringify(rows), before);
});

t('Carlos keeps a 9 AM minimum even with missing or earlier settings', () => {
  assert.strictEqual(C.availabilityConflictN({ instructorRules: [] }, 'Carlos', 'Ize', 539), 1);
  const settings = { instructorRules: [{ name: 'Carlos Ize', earliestStart: '08:00' }] };
  assert.strictEqual(C.availabilityConflictN(settings, 'Carlos', 'Ize', 539), 1);
  assert.strictEqual(C.availabilityConflictN(settings, 'Carlos', 'Ize', 540), 0);
});

t('a blocked Ask move offers alternatives that update the original row and preserve enrollment', () => {
  const model = C.modelFromAOA([[...C.HEADERS, 'ACTUAL_ENROLLMENT']]);
  const add = (number, first, start, end) => C.addRow(model, {
    SUBJECT: 'ETDE', COURSE_NUMBER: number, BUILDING: 'SET', ROOM: '101', M: 'M', W: 'W', F: 'F',
    BEGIN_TIME: start, END_TIME: end, PRIMARY_INSTRUCTOR_FIRST_NAME: first, ACTUAL_ENROLLMENT: 7
  }).row;
  const row = add('2113', 'Ada', '0900', '0950');
  add('1293', 'Pat', '1000', '1100');
  const result = C.askSchedule(model, 'Move it to MWF 10:00 AM', {
    lastAskRowId: row.id, anchors: [540, 600, 750], autoPlace: false
  });
  assert.ok(result.action.conflicts);
  assert.ok(result.options.length);
  const alternative = result.options[0].action;
  assert.strictEqual(alternative.type, 'move_section');
  assert.strictEqual(alternative.rowId, row.id);
  assert.ok(C.applyScheduleAction(model, alternative).ok);
  assert.strictEqual(model.rows.length, 2);
  assert.strictEqual(C.get(model, row, 'ACTUAL_ENROLLMENT'), 7);
  assert.strictEqual(C.findConflicts(model, {}).length, 0);
});

t('Ask offers an unassigned room when the schedule has no known rooms', () => {
  const model = C.modelFromAOA([C.HEADERS]);
  const result = C.askSchedule(model, 'Where can Fiber Optics fit?', {autoPlace: false});
  assert.ok(result.options.length);
  assert.strictEqual(result.options[0].room, '');
  assert.strictEqual(result.autoApply, false);
});

console.log(n + ' tests passed');
