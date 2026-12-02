/* Class Scheduler core: pure logic (no DOM). Works in the browser (window.Core) and Node (module.exports). */
(function (root) {
  'use strict';

  // The 34 columns of the OSUIT Banner schedule template, in order.
  var HEADERS = [
    'COLLEGE', 'ACADEMIC_PERIOD', 'COURSE_REFERENCE_NUMBER', 'SUBJECT', 'COURSE_NUMBER', 'TITLE_SHORT_DESC',
    'STATUS_DESC', 'CAMPUS_DESC', 'SCHEDULE_DESC', 'INSTRUCTION_METHOD_DESC', 'SUB_ACADEMIC_PERIOD',
    'SUB_ACADEMIC_PERIOD_DESC', 'MAXIMUM_ENROLLMENT', 'MEETING_TYPE', 'START_DATE', 'END_DATE',
    'M', 'T', 'W', 'R', 'F', 'S', 'U', 'BEGIN_TIME', 'END_TIME', 'BUILDING', 'ROOM',
    'PRIMARY_INSTRUCTOR_ID', 'PRIMARY_INSTRUCTOR_FIRST_NAME', 'PRIMARY_INSTRUCTOR_LAST_NAME',
    'PERCENTAGE_OF_RESPONSIBILITY', 'Major Restriction ? (Y or N)', 'If yes, what major?',
    'Special Permission Needed to Enroll?'
  ];
  // Internal key -> default header text (used when a column is missing from an imported file).
  var KEY_DEFAULT_HEADER = {
    MAJOR_RESTRICTION: HEADERS[31], MAJOR: HEADERS[32], SPECIAL_PERMISSION: HEADERS[33]
  };
  var DAYS = ['M', 'T', 'W', 'R', 'F', 'S', 'U'];
  var DAY_NAMES = { M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri', S: 'Sat', U: 'Sun' };
  var DEFAULT_ANCHORS_TEXT = '7:30 AM, 8:45 AM, 9:15 AM, 9:25 AM, 9:55 AM, 10:00 AM, 10:55 AM, 11:15 AM, 12:20 PM, 12:30 PM, 12:45 PM, 1:00 PM, 1:45 PM, 2:30 PM, 3:00 PM, 4:15 PM';
  var DURATION_PRESETS = [
    { min: 50, label: '50 min' }, { min: 75, label: '75 min' }, { min: 90, label: '90 min' },
    { min: 110, label: '110 min' }, { min: 145, label: '2h 25m' }, { min: 180, label: '3h' }
  ];

  function norm(h) { return String(h == null ? '' : h).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }

  /** Map internal keys -> actual header text in the file. */
  function buildMap(headers) {
    var map = {};
    headers.forEach(function (h) {
      var n = norm(h);
      if (n.indexOf('MAJOR_RESTRICTION') === 0) map.MAJOR_RESTRICTION = h;
      else if (n.indexOf('IF_YES') === 0) map.MAJOR = h;
      else if (n.indexOf('SPECIAL_PERMISSION') === 0) map.SPECIAL_PERMISSION = h;
      else if (!(n in map)) map[n] = h;
    });
    return map;
  }

  // ---------- time ----------
  function parseTime(v) {
    if (v == null) return null;
    if (typeof v === 'number') {
      if (v >= 0 && v < 1) return Math.round(v * 1440);
      if (Number.isInteger(v) && v >= 0 && v <= 2359 && v % 100 < 60) return Math.floor(v / 100) * 60 + (v % 100);
      return null;
    }
    var s = String(v).trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return null;
    var m = /^(\d{1,2})(?::?(\d{2}))?([ap])?\.?m?\.?$/.exec(s);
    if (!m) return null;
    var h = parseInt(m[1], 10), mi = m[2] ? parseInt(m[2], 10) : 0, ap = m[3];
    if (mi > 59) return null;
    if (ap) {
      if (h < 1 || h > 12) return null;
      if (h === 12) h = ap === 'p' ? 12 : 0; else if (ap === 'p') h += 12;
    } else {
      var digitsOnly = /^\d+$/.test(s);
      if (digitsOnly && s.length >= 3) { /* literal 24h: 0730, 1530 */ }
      else if (h >= 1 && h <= 6) h += 12;        // "1:00" -> 1 PM
      else if (h === 12) h = 12;                 // "12:20" -> noon hour
    }
    if (h > 23) return null;
    return h * 60 + mi;
  }
  /** Exact 24-hour "HH:MM" (what <input type=time> gives). */
  function parseHM(v) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(v == null ? '' : v).trim());
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    return h > 23 || mi > 59 ? null : h * 60 + mi;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /** Clamp a clock time in minutes to 00:00–23:59 so END_TIME never writes past 2400. */
  function clampMin(min) {
    if (min == null || min === '' || !isFinite(+min)) return min;
    return Math.max(0, Math.min(24 * 60 - 1, Math.round(+min)));
  }
  function toHHMM(min) {
    if (min == null || !isFinite(+min)) return '';
    min = clampMin(min);
    return pad2(Math.floor(min / 60)) + pad2(min % 60);
  }
  function toColon(min) { return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60); }
  function fmt12(min) {
    if (min == null) return '';
    var h = Math.floor(min / 60), m = min % 60, ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + pad2(m) + ' ' + ap;
  }
  function fmtDur(min) {
    var h = Math.floor(min / 60), m = min % 60;
    return (h ? h + 'h ' : '') + (m || !h ? m + 'm' : '').trim();
  }
  function formatTimeOut(min, fmt) { return fmt === 'HH:MM' ? toColon(min) : toHHMM(min); }

  function parseAnchorList(text) {
    var out = {};
    String(text || '').split(/[,;\n]+/).forEach(function (t) {
      var x = parseTime(t); if (x != null) out[x] = 1;
    });
    return Object.keys(out).map(Number).sort(function (a, b) { return a - b; });
  }

  // ---------- dates (internal ISO yyyy-mm-dd) ----------
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  function validISO(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + pad2(m) + '-' + pad2(d);
  }
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : validISO(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === 'number') {
      if (v > 20000 && v < 80000) { var dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); return validISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }
      return null;
    }
    var s = String(v).trim(), m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return validISO(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s))) return validISO(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
    if ((m = /^(\d{1,2})-([A-Za-z]{3})[A-Za-z]*-(\d{2}|\d{4})$/.exec(s))) {
      var mi = MONTHS.indexOf(m[2].toUpperCase()); if (mi < 0) return null;
      return validISO(m[3].length === 2 ? 2000 + +m[3] : +m[3], mi + 1, +m[1]);
    }
    return null;
  }
  function formatDateOut(val, fmt) {
    var iso = /^\d{4}-\d{2}-\d{2}$/.test(val || '') ? val : null;
    if (!iso) return val;
    var y = iso.slice(0, 4), m = iso.slice(5, 7), d = iso.slice(8, 10);
    if (fmt === 'YYYY-MM-DD') return iso;
    if (fmt === 'DD-MON-YYYY') return d + '-' + MONTHS[+m - 1] + '-' + y;
    return m + '/' + d + '/' + y;
  }
  function fmtDateShort(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return iso || '';
    return (+iso.slice(5, 7)) + '/' + (+iso.slice(8, 10)) + '/' + iso.slice(2, 4);
  }

  // ---------- model ----------
  function isBlank(x) { return x == null || String(x).trim() === ''; }

  /** Parse an array-of-arrays (first header row detected) into a model. */
  function modelFromAOA(aoa) {
    var hi = 0;
    for (var i = 0; i < Math.min(aoa.length, 15); i++) {
      var ns = (aoa[i] || []).map(norm);
      if (ns.indexOf('COURSE_REFERENCE_NUMBER') >= 0 || (ns.indexOf('SUBJECT') >= 0 && ns.indexOf('COURSE_NUMBER') >= 0)) { hi = i; break; }
    }
    var headers = (aoa[hi] || []).map(function (h) { return h == null ? '' : String(h); });
    while (headers.length && headers[headers.length - 1] === '') headers.pop();
    var warnings = [];
    var map = buildMap(headers);
    var needed = ['MEETING_TYPE', 'START_DATE', 'END_DATE', 'M', 'T', 'W', 'R', 'F', 'S', 'U', 'BEGIN_TIME', 'END_TIME', 'BUILDING', 'ROOM',
      'PRIMARY_INSTRUCTOR_ID', 'PRIMARY_INSTRUCTOR_FIRST_NAME', 'PRIMARY_INSTRUCTOR_LAST_NAME', 'PERCENTAGE_OF_RESPONSIBILITY',
      'MAJOR_RESTRICTION', 'MAJOR', 'SPECIAL_PERMISSION'];
    needed.forEach(function (k) {
      if (!map[k]) {
        var h = KEY_DEFAULT_HEADER[k] || k;
        headers.push(h); map[k] = h; warnings.push('Column "' + h + '" was missing, so it was added at the end.');
      }
    });
    var rows = [], id = 1;
    for (var r = hi + 1; r < aoa.length; r++) {
      var line = aoa[r] || [];
      var empty = true, v = {};
      headers.forEach(function (h, c) {
        var val = line[c];
        if (val === undefined || val === null) val = '';
        if (typeof val === 'string' && val.trim() !== '') empty = false;
        else if (typeof val !== 'string' && val !== '') empty = false;
        v[h] = val;
      });
      if (empty) continue;
      var row = { id: id++, v: v };
      normalizeRow({ map: map }, row);
      rows.push(row);
    }
    return { headers: headers, map: map, rows: rows, nextId: id, warnings: warnings };
  }

  function normalizeRow(model, row) {
    var map = model.map, v = row.v;
    DAYS.forEach(function (d) { v[map[d]] = isBlank(v[map[d]]) ? '' : d; });
    ['BEGIN_TIME', 'END_TIME'].forEach(function (k) {
      var raw = v[map[k]], t = parseTime(raw);
      v[map[k]] = t != null ? toHHMM(t) : (isBlank(raw) ? '' : String(raw).trim());
    });
    ['START_DATE', 'END_DATE'].forEach(function (k) {
      var raw = v[map[k]], iso = parseDate(raw);
      v[map[k]] = iso || (isBlank(raw) ? '' : raw);
    });
  }

  function get(model, row, key) { var x = row.v[model.map[key]]; return x == null ? '' : x; }
  function set(model, row, key, val) { row.v[model.map[key]] = val; }

  function meetingOf(model, row) {
    var days = DAYS.filter(function (d) { return get(model, row, d) === d; });
    var b = parseTime(get(model, row, 'BEGIN_TIME')), e = parseTime(get(model, row, 'END_TIME'));
    var first = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim();
    var last = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim();
    var iid = String(get(model, row, 'PRIMARY_INSTRUCTOR_ID')).trim();
    var instKey = iid ? 'id:' + iid.toUpperCase() : (last || first ? 'nm:' + (last + '|' + first).toLowerCase() : '');
    var bld = String(get(model, row, 'BUILDING')).trim(), room = String(get(model, row, 'ROOM')).trim();
    var roomKey = (bld || room) && room && !/^(online|tba|web|n\/?a)$/i.test(room) ? (bld + '|' + room).toUpperCase() : '';
    return {
      days: days, b: b, e: (e != null && b != null && e > b) ? e : null, begin: b, end: e,
      bld: bld, room: room, roomKey: roomKey, instKey: instKey,
      instName: (first + ' ' + last).trim() || iid,
      sd: parseDate(get(model, row, 'START_DATE')), ed: parseDate(get(model, row, 'END_DATE')),
      scheduled: days.length > 0 && b != null && e != null && e > b
    };
  }
  function courseName(model, row) {
    return (String(get(model, row, 'SUBJECT')) + ' ' + String(get(model, row, 'COURSE_NUMBER'))).trim() || String(get(model, row, 'TITLE_SHORT_DESC')).trim() || '(untitled)';
  }

  function datesOverlap(a, b) {
    if (a.sd && a.ed && b.sd && b.ed) return a.sd <= b.ed && b.sd <= a.ed;
    return true;
  }

  /** Official 2026–2027 OSUIT Instrumentation & Automation Plan of Study (revised 11/6/26). Semesters 1–5 = AAS; 6–9 = BT. */
  var DEFAULT_COHORTS = [
    'Semester 1 (AAS)', 'Semester 2 (AAS)', 'Semester 3 (AAS)', 'Semester 4 (AAS)', 'Semester 5 (AAS)',
    'Semester 6 (BT)', 'Semester 7 (BT)', 'Semester 8 (BT)', 'Semester 9 (BT)',
    'AAS Electrical/Electronics'
  ];
  var DEFAULT_COHORT_MAP = {
    'ETD 1012': 'Semester 1 (AAS)', 'ETDE 1003': 'Semester 1 (AAS)', 'ETDE 1283': 'Semester 1 (AAS)',
    'ETDE 1293': 'Semester 2 (AAS)', 'ETDE 1343': 'Semester 2 (AAS)', 'ETDE 2253': 'Semester 2 (AAS)',
    'ETDE 1363': 'Semester 3 (AAS)', 'ETDE 2223': 'Semester 3 (AAS)', 'ETDG 1143': 'Semester 3 (AAS)',
    'ETDE 1373': 'Semester 4 (AAS)', 'ETDE 2113': 'Semester 4 (AAS)',
    'ETDE 2133': 'Semester 5 (AAS)', 'ETDE 2273': 'Semester 5 (AAS)', 'ETDE 2183': 'Semester 5 (AAS)',
    'ETDE 3143': 'Semester 6 (BT)', 'ETDE 3223': 'Semester 6 (BT)', 'ETDE 3313': 'Semester 6 (BT)',
    'ETD 2411': 'Semester 7 (BT)', 'ETDE 3213': 'Semester 7 (BT)', 'ETDE 3233': 'Semester 7 (BT)', 'ETDE 3513': 'Semester 7 (BT)',
    'ETDE 4133': 'Semester 8 (BT)', 'ETDE 4313': 'Semester 8 (BT)', 'ETDE 4813': 'Semester 8 (BT)',
    'ETDE 4112': 'Semester 9 (BT)',
    'ETDE 2809': 'AAS Electrical/Electronics'
  };


  /** Compare the department's published course map with the current schedule. */
  function degreePlanAudit(model, semester) {
    var offered = new Map();
    (model && model.rows || []).forEach(function (row) {
      var key = courseKeyOfRow(model, row);
      if (!offered.has(key)) offered.set(key, []);
      offered.get(key).push(row);
    });
    return Object.keys(DEFAULT_COHORT_MAP).filter(function (key) {
      return !semester || DEFAULT_COHORT_MAP[key] === semester;
    }).map(function (key) {
      var parts = key.split(' ');
      var rows = offered.get(key) || [];
      var ready = rows.some(function (row) {
        return meetingOf(model, row).scheduled || isOnlineRow(model, row) || isInternshipRow(model, row);
      });
      return {
        key: key,
        semester: DEFAULT_COHORT_MAP[key],
        title: catalogInfo(parts[0], parts[1]).title,
        elective: key === 'ETDE 2183',
        status: !rows.length ? 'missing' : ready ? 'offered' : 'needsTime'
      };
    });
  }

  function normalizeCohortName(name) { return String(name == null ? '' : name).trim(); }
  /** Map “Semester 2”, “Sem 2”, or “semester 2 (aas)” to the official “Semester 2 (AAS)” name. */
  function canonicalCohortName(name) {
    name = normalizeCohortName(name);
    if (!name) return '';
    var i, official, m;
    for (i = 0; i < DEFAULT_COHORTS.length; i++) {
      if (DEFAULT_COHORTS[i].toLowerCase() === name.toLowerCase()) return DEFAULT_COHORTS[i];
    }
    m = /^(?:sem(?:ester)?s?)\s*([1-9])(?:\s*\((AAS|BT)\))?$/i.exec(name);
    if (m) {
      official = officialCohortName(m[1]);
      if (official) return official;
    }
    return name;
  }

  var DEFAULT_COHORT_CAP = 12;
  var DEFAULT_INSTRUCTOR_RULES = [{ name: 'Carlos', earliestStart: '09:00', protectFromTrim: true }];

  function cohortNameOf(entry) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) return normalizeCohortName(entry.name || entry.label || '');
    return normalizeCohortName(entry);
  }
  function cohortStudentsMap(settings) {
    var map = {}, s = settings || {};
    function put(k, raw) {
      var name = canonicalCohortName(k) || normalizeCohortName(k);
      if (!name) return;
      if (raw === '' || raw == null) return;
      var n = +raw;
      if (!isFinite(n) || n < 0) return;
      if (map[name] == null) map[name] = Math.round(n);
    }
    if (s.cohortStudents && typeof s.cohortStudents === 'object') {
      Object.keys(s.cohortStudents).forEach(function (k) { put(k, s.cohortStudents[k]); });
    }
    (s.cohorts || []).forEach(function (entry) {
      if (!(entry && typeof entry === 'object')) return;
      put(cohortNameOf(entry), entry.students);
    });
    return map;
  }
  function studentsInCohort(settings, name) {
    name = canonicalCohortName(name) || normalizeCohortName(name);
    if (!name) return null;
    var n = cohortStudentsMap(settings)[name];
    return n != null ? n : null;
  }
  function cohortCapOf(settings, courseKey) {
    var cap = settings && settings.cohortCap != null && settings.cohortCap !== '' ? +settings.cohortCap : DEFAULT_COHORT_CAP;
    if (!(cap > 0)) cap = DEFAULT_COHORT_CAP;
    var ov = settings && settings.courseCaps && courseKey ? settings.courseCaps[courseKey] : null;
    if (ov != null && ov !== '' && +ov > 0) return +ov;
    return cap;
  }
  function sectionsNeeded(students, cap) {
    var n = +students, c = +cap;
    if (!(n > 0) || !(c > 0)) return 0;
    return Math.ceil(n / c);
  }
  function seedInstructorRules(s) {
    s = s || {};
    var out = { instructorRules: s.instructorRules, changed: false };
    if (!Array.isArray(s.instructorRules)) {
      out.instructorRules = DEFAULT_INSTRUCTOR_RULES.map(function (r) { return { name: r.name, earliestStart: r.earliestStart, protectFromTrim: r.protectFromTrim }; });
      out.changed = true;
    }
    return out;
  }
  function instructorRulesOf(settings) {
    var list = (settings && Array.isArray(settings.instructorRules)) ? settings.instructorRules : DEFAULT_INSTRUCTOR_RULES;
    return list.map(function (r) {
      return {
        name: String(r && r.name ? r.name : '').trim(),
        earliestStart: String(r && r.earliestStart ? r.earliestStart : '').trim(),
        protectFromTrim: !!(r && r.protectFromTrim)
      };
    }).filter(function (r) { return r.name; });
  }
  function ruleMatchesInstructor(rule, first, last) {
    var want = String(rule && rule.name ? rule.name : '').trim().toLowerCase();
    if (!want) return false;
    var f = String(first || '').trim().toLowerCase();
    var l = String(last || '').trim().toLowerCase();
    var full = (f + ' ' + l).trim();
    if (f === want || l === want || full === want) return true;
    if (want.length < 2) return false;
    return new RegExp('(?:^|\\s)' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\s|$)', 'i').test(full);
  }
  function instructorRuleFor(settings, first, last) {
    var rule = instructorRulesOf(settings).find(function (candidate) {
      return ruleMatchesInstructor(candidate, first, last);
    });
    var carlos = DEFAULT_INSTRUCTOR_RULES[0];
    if (ruleMatchesInstructor(carlos, first, last) && !(earliestStartMin(rule) >= 9 * 60)) {
      return Object.assign({}, rule || carlos, { earliestStart: carlos.earliestStart });
    }
    return rule || null;
  }
  function earliestStartMin(rule) {
    if (!rule || !rule.earliestStart) return null;
    return parseTime(rule.earliestStart);
  }
  function availabilityConflictN(settings, first, last, start) {
    var rule = instructorRuleFor(settings, first, last);
    var min = earliestStartMin(rule);
    if (min == null || start == null) return 0;
    return start < min ? 1 : 0;
  }
  function availabilityMessage(rule) {
    var min = earliestStartMin(rule);
    var who = (rule && rule.name) || 'This instructor';
    if (min == null) return who + ' has an availability rule.';
    return who + ' can only work after ' + fmt12(min);
  }
  function rowInstructorNames(model, row) {
    return {
      first: String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim(),
      last: String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim()
    };
  }
  function sectionIsProtectedFromTrim(model, row, settings, m) {
    if (row.locked) return { protected: true, reason: 'locked section' };
    m = m || meetingOf(model, row);
    if (isInternshipRow(model, row)) return { protected: true, reason: 'internship' };
    if (isOnlineRow(model, row, { rules: (settings && settings.seat) || {} })) return { protected: true, reason: 'online' };
    if (m.b != null && isEveningStart(m.b)) return { protected: true, reason: 'evening' };
    var nm = rowInstructorNames(model, row);
    var rule = instructorRuleFor(settings, nm.first, nm.last);
    if (rule && rule.protectFromTrim) return { protected: true, reason: 'protected instructor (' + rule.name + ')' };
    return { protected: false, reason: '' };
  }
  function uniqueCourseSections(model, settings) {
    var list = [], seen = {};
    (model && model.rows ? model.rows : []).forEach(function (row) {
      var key = courseKeyOfRow(model, row) || '(untitled)';
      var crn = String(get(model, row, 'COURSE_REFERENCE_NUMBER') || '').trim();
      var dedupe = crn ? (key + '#' + crn) : (key + '#row' + row.id);
      if (seen[dedupe]) {
        seen[dedupe].ids.push(row.id);
        var m2 = meetingOf(model, row);
        if (!seen[dedupe].protection.protected) seen[dedupe].protection = sectionIsProtectedFromTrim(model, row, settings, m2);
        if (m2.scheduled && !seen[dedupe].m.scheduled) { seen[dedupe].m = m2; seen[dedupe].row = row; }
        return;
      }
      var m = meetingOf(model, row);
      var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), get(model, row, 'SCHEDULE_DESC'));
      var intern = isInternshipRow(model, row) || !!(info && (info.kind === 'internship' || info.isInternship));
      var online = !intern && isOnlineRow(model, row, { rules: (settings && settings.seat) || {} });
      var title = String(get(model, row, 'TITLE_SHORT_DESC') || '').trim() || (info && info.title) || '';
      var nm = rowInstructorNames(model, row);
      var e = {
        key: key, code: key, title: title, row: row, ids: [row.id], crn: crn, m: m,
        protection: sectionIsProtectedFromTrim(model, row, settings, m),
        intern: intern, online: online, evening: !!(m.b != null && isEveningStart(m.b)),
        scheduled: !!m.scheduled, first: nm.first, last: nm.last,
        instructor: (nm.first + ' ' + nm.last).trim(),
        cohort: canonicalCohortName(cohortOf(model, row, settings)) || cohortOf(model, row, settings)
      };
      seen[dedupe] = e;
      list.push(e);
    });
    return list;
  }
  function courseIsUncapped(secs, info) {
    if (info && (info.kind === 'internship' || info.isInternship)) return true;
    if (!secs || !secs.length) return false;
    return secs.every(function (s) { return s.intern || s.online; });
  }
  /** For each sized cohort and each of its courses, how many sections are needed vs currently scheduled. */
  function cohortSectionNeeds(model, settings, opts) {
    opts = opts || {};
    settings = settings || {};
    var capDefault = cohortCapOf(settings);
    if (opts.cap > 0) capDefault = +opts.cap;
    var studentsMap = opts.cohortStudents || cohortStudentsMap(settings);
    var secs = uniqueCourseSections(model, settings);
    var byCourse = {};
    secs.forEach(function (s) {
      var g = byCourse[s.key];
      if (!g) {
        g = byCourse[s.key] = { key: s.key, code: s.key, title: s.title, sections: [], cohorts: {} };
      }
      if (s.title && s.title.length > (g.title || '').length) g.title = s.title;
      g.sections.push(s);
      if (s.cohort) g.cohorts[canonicalCohortName(s.cohort) || s.cohort] = true;
      var mapped = (settings.cohortMap && (settings.cohortMap[s.key] || settings.cohortMap[courseKey(s.key)])) || '';
      if (mapped) g.cohorts[canonicalCohortName(mapped) || normalizeCohortName(mapped)] = true;
    });
    // Courses in the map but not yet on the schedule still get a need line
    Object.keys(settings.cohortMap || {}).forEach(function (k) {
      var coh = canonicalCohortName(settings.cohortMap[k]) || normalizeCohortName(settings.cohortMap[k]);
      if (!coh || studentsMap[coh] == null) return;
      if (!byCourse[k]) {
        var info0 = catalogInfo.apply(null, k.split(/\s+/).length > 1 ? [k.split(/\s+/)[0], k.split(/\s+/).slice(1).join(' ')] : ['', k]);
        byCourse[k] = { key: k, code: k, title: (info0 && info0.title) || '', sections: [], cohorts: {} };
        byCourse[k].cohorts[coh] = true;
      } else {
        byCourse[k].cohorts[coh] = true;
      }
    });
    var courses = [];
    Object.keys(byCourse).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }).forEach(function (k) {
      var g = byCourse[k];
      var info = catalogInfo.apply(null, k.split(/\s+/).length > 1 ? [k.split(/\s+/)[0], k.split(/\s+/).slice(1).join(' ')] : ['', k]);
      var cap = cohortCapOf(Object.assign({}, settings, opts.cap ? { cohortCap: opts.cap } : {}), k);
      if (opts.cap > 0 && !(settings.courseCaps && settings.courseCaps[k])) cap = +opts.cap;
      var uncapped = courseIsUncapped(g.sections, info);
      var sized = Object.keys(g.cohorts).filter(function (c) { return studentsMap[c] != null; });
      var needed = 0;
      if (uncapped) needed = (g.sections.length || sized.some(function (c) { return studentsMap[c] > 0; })) ? 1 : 0;
      else {
        sized.forEach(function (c) { needed += sectionsNeeded(studentsMap[c], cap); });
      }
      var inPerson = g.sections.filter(function (s) { return !s.intern && !s.online; });
      var current = uncapped ? g.sections.length : inPerson.length;
      var daytime = inPerson.filter(function (s) { return !s.evening; }).length;
      var evening = inPerson.filter(function (s) { return s.evening; }).length;
      var online = g.sections.filter(function (s) { return s.online; }).length;
      var intern = g.sections.filter(function (s) { return s.intern; }).length;
      var extra = (!uncapped && sized.length && current > needed) ? (current - needed) : 0;
      var short = (!uncapped && needed > 0 && current < needed) ? (needed - current) : 0;
      var status = !sized.length && !uncapped ? 'unsized' : uncapped ? 'uncapped' : (extra ? 'extra' : (short ? 'short' : 'ok'));
      courses.push({
        key: k, code: k, title: g.title, cap: cap, uncapped: uncapped, cohorts: Object.keys(g.cohorts),
        sizedCohorts: sized, needed: needed, current: current, daytime: daytime, evening: evening,
        online: online, intern: intern, extra: extra, short: short, status: status, sections: g.sections
      });
    });
    var byCohort = {};
    Object.keys(studentsMap).forEach(function (name) {
      byCohort[name] = { name: name, students: studentsMap[name], cap: capDefault, courses: [] };
    });
    courses.forEach(function (c) {
      (c.sizedCohorts && c.sizedCohorts.length ? c.sizedCohorts : c.cohorts).forEach(function (name) {
        if (!byCohort[name] && studentsMap[name] > 0) byCohort[name] = { name: name, students: studentsMap[name], cap: capDefault, courses: [] };
        if (byCohort[name]) byCohort[name].courses.push(c);
      });
    });
    var cohorts = Object.keys(byCohort).map(function (n) { return byCohort[n]; });
    var extras = 0, shorts = 0;
    courses.forEach(function (c) { extras += c.extra; shorts += c.short; });
    return { cap: capDefault, students: studentsMap, courses: courses, cohorts: cohorts, extras: extras, shorts: shorts };
  }
  function sectionTrimLabel(sec) {
    var m = sec.m || {};
    var when = m.scheduled ? (m.days.join('') + ' ' + fmt12(m.b) + (m.e != null ? '–' + fmt12(m.e) : '')) : 'To place';
    return (sec.code || sec.key || '') + (sec.title ? ' ' + sec.title : '') + ' — ' + when + (sec.instructor ? ' · ' + sec.instructor : '');
  }
  function planCohortTrim(model, settings, opts) {
    opts = opts || {};
    var needs = cohortSectionNeeds(model, settings, opts);
    var remove = [], skippedProtected = [];
    needs.courses.forEach(function (c) {
      if (!c.extra) return;
      var eligible = [], protectedSecs = [];
      c.sections.forEach(function (s) {
        if (s.intern || s.online) {
          protectedSecs.push({ id: s.row.id, ids: s.ids.slice(), course: c.key, title: c.title, reason: s.intern ? 'internship' : 'online', label: sectionTrimLabel(s) });
          return;
        }
        var prot = s.protection;
        if (prot.protected) {
          protectedSecs.push({ id: s.row.id, ids: s.ids.slice(), course: c.key, title: c.title, reason: prot.reason, label: sectionTrimLabel(s) });
          return;
        }
        eligible.push(s);
      });
      eligible.sort(function (a, b) {
        var as = a.m && a.m.b != null ? 1 : 0, bs = b.m && b.m.b != null ? 1 : 0;
        if (as !== bs) return bs - as; // scheduled (with a start) before unscheduled
        if (as) {
          if (b.m.b !== a.m.b) return b.m.b - a.m.b; // latest start first
          var ae = a.m.e != null ? a.m.e : a.m.b, be = b.m.e != null ? b.m.e : b.m.b;
          if (be !== ae) return be - ae;
        }
        return a.row.id - b.row.id;
      });
      var take = c.extra;
      eligible.forEach(function (s) {
        if (take <= 0) return;
        remove.push({
          id: s.row.id, ids: s.ids.slice(), course: c.key, title: c.title,
          start: s.m && s.m.b, end: s.m && s.m.e, days: (s.m && s.m.days) ? s.m.days.slice() : [],
          instructor: s.instructor, label: sectionTrimLabel(s), reason: 'latest daytime'
        });
        take--;
      });
      if (take > 0) {
        protectedSecs.forEach(function (p) { skippedProtected.push(p); });
      }
    });
    return { remove: remove, skippedProtected: skippedProtected, extras: needs.extras, shorts: needs.shorts, needs: needs, removedCount: remove.length };
  }
  function applyCohortTrim(model, plan) {
    plan = plan || {};
    var ids = [], seen = {};
    (plan.remove || []).forEach(function (r) {
      (r.ids && r.ids.length ? r.ids : [r.id]).forEach(function (id) {
        if (seen[id]) return; seen[id] = 1; ids.push(id);
      });
    });
    var n = 0;
    ids.forEach(function (id) { if (removeRow(model, id)) n++; });
    return { removed: n, ids: ids };
  }

  function hasCol(model, key) {
    if (!model) return false;
    if (model.map && model.map[key] != null) return true;
    return (model.headers || []).indexOf(key) >= 0;
  }
  function numOrNull(v) {
    if (v === '' || v == null) return null;
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function sumEnrollmentField(model, keep, absorb, key) {
    if (!hasCol(model, key)) return null;
    var a = numOrNull(get(model, keep, key)), b = numOrNull(get(model, absorb, key));
    if (a == null && b == null) return null;
    var sum = (a || 0) + (b || 0);
    set(model, keep, key, sum);
    return sum;
  }
  function sectionSnapshot(model, row) {
    if (!row) return null;
    var m = meetingOf(model, row), nm = rowInstructorNames(model, row);
    return {
      id: row.id,
      course: courseName(model, row) || courseKeyOfRow(model, row),
      title: String(get(model, row, 'TITLE_SHORT_DESC') || '').trim(),
      instructor: (nm.first + ' ' + nm.last).trim(),
      first: nm.first, last: nm.last,
      days: m.days.slice(), start: m.b, end: m.e,
      room: ((m.bld || '') + ' ' + (m.room || '')).trim(),
      crn: String(get(model, row, 'COURSE_REFERENCE_NUMBER') || '').trim(),
      scheduled: !!m.scheduled,
      maximumEnrollment: numOrNull(hasCol(model, 'MAXIMUM_ENROLLMENT') ? get(model, row, 'MAXIMUM_ENROLLMENT') : null),
      actualEnrollment: numOrNull(get(model, row, 'ACTUAL_ENROLLMENT')) ?? numOrNull(get(model, row, 'ENROLLMENT')) ?? numOrNull(row.enrolled),
      sourceCrn: row.sourceCrn || '',
      seatsAvailable: numOrNull(get(model, row, 'SEATS_AVAILABLE')) ?? numOrNull(row.seatsAvailable)
    };
  }
  /** Merge absorbRowId into keepRowId. Keeps the surviving row's days, times, room, instructor, and CRN; sums enrollment/cap fields; deletes the absorbed section (and extra meetings that share its CRN). */
  function combineSections(model, keepRowId, absorbRowId) {
    if (!model) return { ok: false, error: 'No schedule is loaded.' };
    var keep = (model.rows || []).find(function (r) { return r.id === keepRowId; });
    var absorb = (model.rows || []).find(function (r) { return r.id === absorbRowId; });
    if (!keep || !absorb) return { ok: false, error: 'One of those sections is missing.' };
    if (keep.id === absorb.id) return { ok: false, error: 'Pick two different sections to combine.' };
    var keepKey = courseKeyOfRow(model, keep);
    var absorbKey = courseKeyOfRow(model, absorb);
    var beforeKeep = sectionSnapshot(model, keep);
    var beforeAbsorb = sectionSnapshot(model, absorb);
    var maxEnr = sumEnrollmentField(model, keep, absorb, 'MAXIMUM_ENROLLMENT');
    var actual = sumEnrollmentField(model, keep, absorb, 'ACTUAL_ENROLLMENT');
    if (actual == null) actual = sumEnrollmentField(model, keep, absorb, 'ENROLLMENT');
    var seats = null;
    if (hasCol(model, 'SEATS_AVAILABLE')) {
      if (maxEnr != null && actual != null) {
        seats = Math.max(0, maxEnr - actual);
        set(model, keep, 'SEATS_AVAILABLE', seats);
      } else {
        seats = sumEnrollmentField(model, keep, absorb, 'SEATS_AVAILABLE');
      }
    }
    if (keep.enrolled != null || absorb.enrolled != null) {
      actual = beforeKeep.actualEnrollment == null || beforeAbsorb.actualEnrollment == null
        ? null : beforeKeep.actualEnrollment + beforeAbsorb.actualEnrollment;
      seats = maxEnr == null || actual == null ? null : maxEnr - actual;
      keep.enrolled = actual;
      keep.seatsAvailable = seats;
      ['ACTUAL_ENROLLMENT', 'ENROLLMENT', 'SEATS_AVAILABLE'].forEach(function (key) {
        if (hasCol(model, key)) set(model, keep, key, (key === 'SEATS_AVAILABLE' ? seats : actual) ?? '');
      });
    }
    var absorbCrn = String(get(model, absorb, 'COURSE_REFERENCE_NUMBER') || '').trim();
    var keepCrn = String(get(model, keep, 'COURSE_REFERENCE_NUMBER') || '').trim();
    var ids = [absorb.id];
    if (absorbCrn && absorbCrn !== keepCrn) {
      (model.rows || []).forEach(function (r) {
        if (r.id === absorb.id || r.id === keep.id) return;
        if (String(get(model, r, 'COURSE_REFERENCE_NUMBER') || '').trim() === absorbCrn) ids.push(r.id);
      });
    }
    var removed = 0;
    ids.forEach(function (id) { if (removeRow(model, id)) removed++; });
    var after = sectionSnapshot(model, keep);
    var msg = 'Combined ' + (beforeAbsorb.course || 'section') + (beforeAbsorb.instructor ? ' (' + beforeAbsorb.instructor + ')' : '') +
      ' into the ' + (beforeKeep.instructor ? beforeKeep.instructor + ' ' : '') + (beforeKeep.course || 'section') +
      (beforeKeep.scheduled ? ' (' + beforeKeep.days.join('') + ' ' + fmt12(beforeKeep.start) + ')' : '') +
      '.' + (maxEnr != null ? ' Combined cap is now ' + maxEnr + '.' : '');
    return {
      ok: true, kept: after, absorbed: beforeAbsorb, removed: removed, ids: ids,
      maximumEnrollment: maxEnr, actualEnrollment: actual, seatsAvailable: seats,
      sameCourse: keepKey === absorbKey,
      message: msg
    };
  }
  function otherSectionsOfCourse(model, row) {
    if (!model || !row) return [];
    var key = courseKeyOfRow(model, row), out = [], seen = {};
    (model.rows || []).forEach(function (r) {
      if (r.id === row.id) return;
      if (courseKeyOfRow(model, r) !== key) return;
      var crn = String(get(model, r, 'COURSE_REFERENCE_NUMBER') || '').trim();
      var dedupe = crn ? (key + '#' + crn) : ('row' + r.id);
      if (seen[dedupe]) return;
      seen[dedupe] = 1;
      out.push(sectionSnapshot(model, r));
    });
    return out;
  }



  function cohortNameList(settings, model) {
    var list = [];
    function add(arr) {
      (arr || []).forEach(function (n) {
        n = cohortNameOf(n);
        if (n && list.indexOf(n) < 0) list.push(n);
      });
    }
    add(settings && settings.cohorts);
    add(model && model.ext && model.ext.cohorts);
    add(DEFAULT_COHORTS);
    return list.length ? list : DEFAULT_COHORTS.slice();
  }

  function shortCohort(name) {
    name = normalizeCohortName(name);
    var m = /^semesters?\s*([1-9])\b/i.exec(name);
    if (m) return 'Sem ' + m[1];
    return name;
  }

  function isEmptyCohortMap(map) {
    if (!map || typeof map !== 'object') return true;
    return !Object.keys(map).some(function (k) { return normalizeCohortName(map[k]); });
  }

  function isLegacyCohortList(list) {
    if (!Array.isArray(list) || !list.length) return true;
    var names = list.map(cohortNameOf);
    if (names.some(function (n) { return /\((AAS|BT)\)/i.test(n); })) return false;
    return names.every(function (n) { return /^Semester\s*[1-6]$/i.test(n); }) && names.length <= 6;
  }

  /** Official cohort name for a semester number, e.g. 2 → "Semester 2 (AAS)". */
  function officialCohortName(n) {
    n = String(n || '').trim();
    var i, name;
    for (i = 0; i < DEFAULT_COHORTS.length; i++) {
      name = DEFAULT_COHORTS[i];
      if (new RegExp('^Semester\\s*' + n + '\\b', 'i').test(name)) return name;
    }
    return n ? ('Semester ' + n) : '';
  }

  /** If the map is empty, fill in the official 2026–27 OSUIT degree-plan cohorts (custom names are kept). */
  function seedCohortSettings(s) {
    s = s || {};
    var students = Object.assign({}, s.cohortStudents || {});
    var names = [];
    (Array.isArray(s.cohorts) ? s.cohorts : []).forEach(function (entry) {
      var nm = cohortNameOf(entry);
      if (!nm) return;
      if (names.indexOf(nm) < 0) names.push(nm);
      if (entry && typeof entry === 'object' && entry.students != null && entry.students !== '' && +entry.students > 0 && students[nm] == null) students[nm] = +entry.students;
    });
    var out = { cohorts: names, cohortMap: Object.assign({}, s.cohortMap || {}), cohortStudents: students };
    if (isLegacyCohortList(out.cohorts)) out.cohorts = DEFAULT_COHORTS.slice();
    else DEFAULT_COHORTS.forEach(function (n) { if (out.cohorts.indexOf(n) < 0) out.cohorts.push(n); });
    if (s.cohortsCleared !== true && isEmptyCohortMap(out.cohortMap)) out.cohortMap = Object.assign({}, DEFAULT_COHORT_MAP);
    else if (s.cohortsCleared !== true && !normalizeCohortName(out.cohortMap['ETDE 2809']) && normalizeCohortName(out.cohortMap['ETDE 4112']) === 'Semester 9 (BT)') {
      out.cohortMap['ETDE 2809'] = DEFAULT_COHORT_MAP['ETDE 2809'];
    }
    if (s.cohortsCleared !== true && s._migratedFiberOpticsElective !== true && !normalizeCohortName(out.cohortMap['ETDE 2183'])) {
      out.cohortMap['ETDE 2183'] = DEFAULT_COHORT_MAP['ETDE 2183'];
    }
    out._migratedFiberOpticsElective = true;
    out.cohortsCleared = isEmptyCohortMap(out.cohortMap) ? !!s.cohortsCleared : false;
    return out;
  }

  function resolveCohortSettings(model, settings) {
    settings = settings || {};
    var map = {};
    function putCohort(k, v) {
      var key = courseKey(k) || normalizeCohortName(k);
      var coh = canonicalCohortName(v) || normalizeCohortName(v);
      if (key && coh) map[key] = coh;
    }
    if (settings.cohortMap) Object.keys(settings.cohortMap).forEach(function (k) { putCohort(k, settings.cohortMap[k]); });
    if (model && model.ext && model.ext.cohortMap) Object.keys(model.ext.cohortMap).forEach(function (k) { putCohort(k, model.ext.cohortMap[k]); });
    return { cohortMap: map, cohorts: cohortNameList(settings, model) };
  }

  function courseKeyOfRow(model, row) {
    return courseKey(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER')) || String(get(model, row, 'TITLE_SHORT_DESC') || '').trim();
  }

  /** Effective cohort for a section: per-section override, then course→cohort map. */
  function cohortOf(model, row, settings) {
    if (!row) return '';
    var raw = '';
    if (Object.prototype.hasOwnProperty.call(row, 'cohort')) raw = normalizeCohortName(row.cohort);
    else {
      var ctx = resolveCohortSettings(model, settings);
      raw = normalizeCohortName(ctx.cohortMap[courseKeyOfRow(model, row)] || '');
    }
    return canonicalCohortName(raw) || raw;
  }

  /** 1xxx → Sem 1–2, 2xxx → Sem 3–4, 3xxx → Sem 5, 4xxx+ → Sem 6. Starter only — not official OSUIT mapping. */
  function autoCohortForNumber(num) {
    var n = parseInt(String(num == null ? '' : num).replace(/\D/g, ''), 10);
    if (!isFinite(n) || n < 1000) return '';
    var thou = Math.floor(n / 1000), rem = n % 1000;
    if (thou === 1) return rem < 500 ? 'Semester 1 (AAS)' : 'Semester 2 (AAS)';
    if (thou === 2) return rem < 500 ? 'Semester 3 (AAS)' : 'Semester 4 (AAS)';
    if (thou === 3) return rem < 500 ? 'Semester 6 (BT)' : 'Semester 7 (BT)';
    if (thou >= 4) return rem < 200 ? 'Semester 9 (BT)' : 'Semester 8 (BT)';
    return '';
  }

  function autoGroupCohorts(keys, existingMap) {
    var map = Object.assign({}, existingMap || {}), added = 0;
    (keys || []).forEach(function (k) {
      k = String(k || '').trim();
      if (!k || normalizeCohortName(map[k])) return;
      var parts = k.split(/\s+/), num = parts.length > 1 ? parts[parts.length - 1] : k;
      var coh = autoCohortForNumber(num);
      if (!coh) return;
      map[k] = coh; added++;
    });
    return { map: map, added: added };
  }

  function isOnlineOrTbaRow(model, row) {
    var method = String(get(model, row, 'INSTRUCTION_METHOD_DESC') || '');
    var room = String(get(model, row, 'ROOM') || '').trim();
    if (/online/i.test(method) && !/blend|hybrid/i.test(method)) return true;
    return /^(online|tba|web|n\/?a)$/i.test(room);
  }

  function cohortEligible(model, row) {
    if (!row) return false;
    if (isInternshipRow(model, row) || isOnlineOrTbaRow(model, row)) return false;
    return meetingOf(model, row).scheduled;
  }

  function meetingsOverlap(a, b) { return overlaps(a, b); }

  /** True if a student can take one section from groupA and one from groupB with no time overlap. */
  function canCohortTakeBoth(groupA, groupB) {
    if (!groupA || !groupA.length || !groupB || !groupB.length) return true;
    var i, j;
    for (i = 0; i < groupA.length; i++) {
      for (j = 0; j < groupB.length; j++) {
        if (!meetingsOverlap(groupA[i].m, groupB[j].m)) return true;
      }
    }
    return false;
  }

  function cohortSectionsByCourse(model, settings, extra) {
    var groups = {}; // cohort -> courseKey -> [{row, m, key}]
    function add(row, m, key, coh) {
      if (!coh) return;
      if (!groups[coh]) groups[coh] = {};
      if (!groups[coh][key]) groups[coh][key] = [];
      groups[coh][key].push({ row: row, m: m, key: key });
    }
    (model && model.rows ? model.rows : []).forEach(function (row) {
      if (extra && extra.exceptId != null && row.id === extra.exceptId) return;
      if (!cohortEligible(model, row)) return;
      add(row, meetingOf(model, row), courseKeyOfRow(model, row), cohortOf(model, row, settings));
    });
    if (extra && extra.m && extra.courseKey && extra.cohort) {
      add(extra.row || { id: extra.exceptId }, extra.m, extra.courseKey, extra.cohort);
    }
    return groups;
  }

  function hardCohortCoursePairs(groups) {
    var pairs = []; // {cohort, keyA, keyB, itemsA, itemsB}
    Object.keys(groups).forEach(function (coh) {
      var keys = Object.keys(groups[coh]).sort();
      var i, j;
      for (i = 0; i < keys.length; i++) {
        for (j = i + 1; j < keys.length; j++) {
          var a = groups[coh][keys[i]], b = groups[coh][keys[j]];
          if (canCohortTakeBoth(a, b)) continue;
          pairs.push({ cohort: coh, keyA: keys[i], keyB: keys[j], itemsA: a, itemsB: b });
        }
      }
    });
    return pairs;
  }

  function cohortHardCountForCandidate(model, cand, settings) {
    if (!cand || !cand.cohort || !cand.courseKey) return 0;
    var groups = cohortSectionsByCourse(model, settings, {
      exceptId: cand.exceptId,
      m: { days: cand.days, b: cand.b, e: cand.e, sd: cand.sd, ed: cand.ed },
      courseKey: cand.courseKey,
      cohort: cand.cohort
    });
    var byCoh = groups[cand.cohort] || {};
    var mine = byCoh[cand.courseKey] || [];
    var n = 0;
    Object.keys(byCoh).forEach(function (k) {
      if (k === cand.courseKey) return;
      if (!canCohortTakeBoth(mine, byCoh[k])) n++;
    });
    return n;
  }

  /** All room, instructor, and student-cohort conflicts among scheduled rows. */
  function findConflicts(model, settings) {
    var ms = (model.rows || []).map(function (r) { return { row: r, m: meetingOf(model, r) }; }).filter(function (x) { return x.m.scheduled; });
    var out = [];
    for (var i = 0; i < ms.length; i++) {
      for (var j = i + 1; j < ms.length; j++) {
        var a = ms[i].m, b = ms[j].m;
        if (!(a.b < b.e && b.b < a.e)) continue;
        if (!a.days.some(function (d) { return b.days.indexOf(d) >= 0; })) continue;
        if (!datesOverlap(a, b)) continue;
        var shared = a.days.filter(function (d) { return b.days.indexOf(d) >= 0; });
        if (a.roomKey && a.roomKey === b.roomKey) out.push({ type: 'room', a: ms[i].row.id, b: ms[j].row.id, days: shared, label: 'Room ' + (a.bld ? a.bld + ' ' : '') + a.room });
        if (instKeysMatch(a.instKey, b.instKey)) out.push({ type: 'instructor', a: ms[i].row.id, b: ms[j].row.id, days: shared, label: a.instName });
      }
    }
    var pairs = hardCohortCoursePairs(cohortSectionsByCourse(model, settings));
    pairs.forEach(function (p) {
      p.itemsA.forEach(function (ia) {
        p.itemsB.forEach(function (ib) {
          if (!meetingsOverlap(ia.m, ib.m)) return;
          var shared = ia.m.days.filter(function (d) { return ib.m.days.indexOf(d) >= 0; });
          out.push({
            type: 'cohort', a: ia.row.id, b: ib.row.id, days: shared, label: p.cohort,
            message: '🎓 Cohort conflict: ' + shortCohort(p.cohort) + ' students also have ' + ib.key
          });
        });
      });
    });
    (model.rows || []).forEach(function (row) {
      var m = meetingOf(model, row);
      if (!m.scheduled) return;
      var nm = rowInstructorNames(model, row);
      var rule = instructorRuleFor(settings, nm.first, nm.last);
      if (availabilityConflictN(settings, nm.first, nm.last, m.b)) {
        out.push({
          type: 'availability', a: row.id, b: row.id, days: m.days.slice(), label: rule.name,
          message: availabilityMessage(rule)
        });
      }
    });
    return out;
  }

  /** Would placing `cand` (a meeting-like object) clash with other rows? Used for "busy" chips. */
  function overlaps(a, b) {
    if (a.b == null || a.e == null || b.b == null || b.e == null) return false;
    if (!(a.b < b.e && b.b < a.e)) return false;
    if (!a.days.some(function (d) { return b.days.indexOf(d) >= 0; })) return false;
    return datesOverlap(a, b);
  }

  function isAnchor(min, anchors) { return anchors.indexOf(min) >= 0; }
  function nearestAnchor(min, anchors, tol) {
    var best = null, bd = 1e9;
    anchors.forEach(function (a) { var d = Math.abs(a - min); if (d < bd) { bd = d; best = a; } });
    return best != null && bd <= tol ? best : null;
  }

  // ---------- export ----------
  function toNumberIfNumeric(x) { return typeof x === 'number' ? x : (/^\s*\d+(\.\d+)?\s*$/.test(String(x)) ? Number(x) : x); }

  /** Array-of-arrays for SheetJS: header row + data, original column order, Banner formats. */
  function modelToAOA(model, opts) {
    opts = opts || {};
    var tf = opts.timeFormat || 'HHMM', df = opts.dateFormat || 'MM/DD/YYYY', map = model.map;
    var timeKeys = [map.BEGIN_TIME, map.END_TIME], dateKeys = [map.START_DATE, map.END_DATE], pctKey = map.PERCENTAGE_OF_RESPONSIBILITY;
    var aoa = [model.headers.slice()];
    model.rows.forEach(function (row) {
      aoa.push(model.headers.map(function (h) {
        var x = row.v[h];
        if (x === '' || x == null) return null;
        if (timeKeys.indexOf(h) >= 0) { var t = parseTime(x); return t != null ? formatTimeOut(t, tf) : x; }
        if (dateKeys.indexOf(h) >= 0) return formatDateOut(x, df);
        if (h === pctKey) return toNumberIfNumeric(x);
        return x;
      }));
    });
    return aoa;
  }

  function stats(model) {
    var conflicts = findConflicts(model), total = model.rows.length, sched = 0;
    model.rows.forEach(function (r) { if (meetingOf(model, r).scheduled) sched++; });
    return { total: total, scheduled: sched, conflicts: conflicts };
  }

  // ---------- paste / TSV ----------
  function countDelim(line, delim) {
    var n = 0, q = false, i, c;
    for (i = 0; i < line.length; i++) {
      c = line[i];
      if (c === '"') { if (q && line[i + 1] === '"') { i++; continue; } q = !q; }
      else if (!q && c === delim) n++;
    }
    return n;
  }
  function detectDelim(text) {
    var lines = String(text || '').split(/\r\n|\n|\r/), first = '', i;
    for (i = 0; i < lines.length; i++) { if (lines[i].trim()) { first = lines[i]; break; } }
    if (!first) return '\t';
    var tabs = countDelim(first, '\t'), commas = countDelim(first, ',');
    return tabs > 0 && tabs >= commas ? '\t' : ',';
  }
  /** Parse TSV (Excel paste) or CSV, including quoted fields and quoted newlines. */
  function parseDelimited(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var delim = detectDelim(text), rows = [], row = [], cur = '', q = false, i = 0, c;
    function commitRow() {
      if (row.some(function (x) { return String(x).trim() !== ''; })) rows.push(row);
      row = [];
    }
    while (i < text.length) {
      c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        cur += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === delim) { row.push(cur); cur = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = ''; commitRow(); i++; continue;
      }
      cur += c; i++;
    }
    row.push(cur); commitRow();
    return { rows: rows, delim: delim };
  }
  function looksLikeHeader(row) {
    var ns = (row || []).map(norm);
    return ns.indexOf('COURSE_REFERENCE_NUMBER') >= 0 || (ns.indexOf('SUBJECT') >= 0 && ns.indexOf('COURSE_NUMBER') >= 0);
  }
  function isTulsaText(str) {
    return /\bTulsa\b/i.test(String(str == null ? '' : str));
  }
  function isTulsaRow(model, row, rec) {
    if (rec) {
      return isTulsaText(rec.title) || isTulsaText(rec.course) || isTulsaText(rec.campus) || isTulsaText(rec.building) || isTulsaText(rec.room) || isTulsaText(rec.location);
    }
    if (!model || !row) return false;
    var keys = ['TITLE_SHORT_DESC', 'CAMPUS_DESC', 'BUILDING', 'ROOM', 'SCHEDULE_DESC', 'SUB_ACADEMIC_PERIOD_DESC'];
    for (var i = 0; i < keys.length; i++) {
      if (model.map[keys[i]] && isTulsaText(get(model, row, keys[i]))) return true;
    }
    return false;
  }
  function stripTulsaRows(model) {
    var skipped = 0, kept = [];
    (model && model.rows ? model.rows : []).forEach(function (row) {
      if (isTulsaRow(model, row)) skipped++;
      else kept.push(row);
    });
    if (model) model.rows = kept;
    return skipped;
  }
  function isExcludedInstructor(first, last) {
    var words = ((first || '') + ' ' + (last || '')).toLowerCase().match(/[a-z]+/g) || [];
    return words.indexOf('tadd') !== -1 && words.some(function (word) {
      return /^(?:schowengerdt|schowengert)$/.test(word);
    });
  }
  function excludeImportedRows(model) {
    var counts = { skippedTulsa: 0, skippedInstructor: 0 };
    model.rows = model.rows.filter(function (row) {
      if (isTulsaRow(model, row)) { counts.skippedTulsa++; return false; }
      if (isExcludedInstructor(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'),
        get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME'))) { counts.skippedInstructor++; return false; }
      return true;
    });
    return counts;
  }
  function normCourseTitle(s) {
    return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[–—]/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function stripTulsaFromTitle(title) {
    return String(title || '').replace(/\s*[–—-]\s*Tulsa\b/ig, '').replace(/\s*\(\s*Tulsa\s*\)/ig, '').replace(/\s+Tulsa\s*$/i, '').trim();
  }
  function catalogCourseFromTitle(title) {
    var raw = String(title || '').trim();
    var cleaned = stripTulsaFromTitle(raw);
    var n = normCourseTitle(cleaned);
    if (!n) return null;
    if (/\baas\b/.test(n) && /\bintern/.test(n)) return { key: 'ETDE 2809', subj: 'ETDE', num: '2809', title: (catalogInfo('ETDE', '2809').title || cleaned), info: catalogInfo('ETDE', '2809') };
    if ((/\bbt\b/.test(n) && /\bintern/.test(n)) || /instrumentation internship/.test(n)) return { key: 'ETDE 4112', subj: 'ETDE', num: '4112', title: (catalogInfo('ETDE', '4112').title || cleaned), info: catalogInfo('ETDE', '4112') };
    var i, parts, info, hits = [];
    for (i = 0; i < COURSE_ALIASES.length; i++) {
      if (COURSE_ALIASES[i].re.test(n) || COURSE_ALIASES[i].re.test(cleaned)) {
        parts = COURSE_ALIASES[i].key.split(' ');
        info = catalogInfo(parts[0], parts.slice(1).join(' '));
        return { key: COURSE_ALIASES[i].key, subj: parts[0], num: parts.slice(1).join(' '), title: info.title || cleaned, info: info };
      }
    }
    var list = catalogList();
    for (i = 0; i < list.length; i++) {
      var tn = normCourseTitle(list[i].title);
      if (!tn) continue;
      var score = 0;
      if (tn === n) score = 100;
      else if (n === tn.replace(/\s+and\s+standards\b/, '')) score = 90;
      else if (tn.indexOf(n) === 0 || n.indexOf(tn) === 0) score = 80;
      else if (tn.indexOf(n) >= 0 || n.indexOf(tn) >= 0) score = 60;
      if (score) hits.push({ score: score, item: list[i] });
    }
    hits.sort(function (a, b) { return b.score - a.score; });
    if (hits.length && hits[0].score >= 80) {
      var c = hits[0].item;
      return { key: c.key, subj: c.subj, num: c.num, title: c.title || cleaned, info: catalogInfo(c.subj, c.num) };
    }
    var cm = cleaned.match(/\b([A-Za-z]{2,5})\s*(\d{4})\b/);
    if (cm) {
      info = catalogInfo(cm[1], cm[2]);
      return { key: courseKey(cm[1], cm[2]), subj: cm[1].toUpperCase(), num: cm[2], title: info.title || cleaned, info: info };
    }
    return hits.length ? { key: hits[0].item.key, subj: hits[0].item.subj, num: hits[0].item.num, title: hits[0].item.title || cleaned, info: catalogInfo(hits[0].item.subj, hits[0].item.num) } : null;
  }
  function parseMasterTimeRange(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || /^(off\s*campus|tba|n\/?a|online|—|–|-|—)$/i.test(s)) {
      return { begin: null, end: null, beginHHMM: '', endHHMM: '', offCampus: !s || /off\s*campus|tba|n\/?a|online|^[—–-]$/i.test(s) };
    }
    s = s.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
    var m = s.match(/^(\d{1,2}(?::\d{2})?)\s*([ap]\.?m\.?)?\s*-\s*(\d{1,2}(?::\d{2})?)\s*([ap]\.?m\.?)?$/i);
    if (!m) return { begin: null, end: null, beginHHMM: '', endHHMM: '', offCampus: false };
    var startAp = m[2] ? m[2].charAt(0).toLowerCase() : '';
    var endAp = m[4] ? m[4].charAt(0).toLowerCase() : '';
    if (!startAp && endAp) startAp = endAp;
    if (startAp && !endAp) endAp = startAp;
    var begin = parseTime(m[1] + (startAp ? startAp + 'm' : ''));
    var end = parseTime(m[3] + (endAp ? endAp + 'm' : ''));
    if (begin != null && end != null && begin >= end && startAp && endAp && startAp === endAp) {
      var flip = startAp === 'p' ? 'a' : 'p';
      var flipped = parseTime(m[1] + flip + 'm');
      if (flipped != null && flipped < end) begin = flipped;
    }
    return {
      begin: begin, end: end,
      beginHHMM: begin != null ? toHHMM(begin) : '',
      endHHMM: end != null ? toHHMM(end) : '',
      offCampus: false
    };
  }
  function parseEnrolledPair(s) {
    var m = String(s == null ? '' : s).trim().match(/^(\d+)\s*\/\s*(\d+)\s*$/);
    if (!m) return { enrolled: null, cap: null };
    return { enrolled: +m[1], cap: +m[2] };
  }
  function isMasterHeaderRow(parts) {
    var cells = (parts || []).map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean);
    var joined = cells.join(' ');
    return /\bcourse\b/.test(joined) && /\bcrn\b/.test(joined) && /\btime\b/.test(joined) && /\broom\b/.test(joined);
  }
  function isMasterTitleLine(line) {
    var s = String(line || '').trim();
    if (!s) return true;
    if (/^revised\s+master\s+teaching\s+schedule\b/i.test(s)) return true;
    if (/^total\s*:/i.test(s)) return true;
    return false;
  }
  function splitMasterLine(line) {
    var raw = String(line || '').replace(/\u00a0/g, ' ').trim();
    if (!raw) return [];
    if (/\t/.test(raw)) return raw.split(/\t/).map(function (x) { return x.trim(); });
    var m = raw.match(/^(.*?)[ \t]{2,}(\d{4,6})[ \t]{2,}(.+?)[ \t]{2,}(\S+|—|–|-)[ \t]{2,}(\d+\s*\/\s*\d+)\s*$/);
    if (m) return [m[1].trim(), m[2], m[3].trim(), m[4], m[5]];
    m = raw.match(/^(.*?)\s+(\d{4,6})\s+(\d{1,2}:\d{2}\s*[ap]m?\s*[–—-]\s*\d{1,2}:\d{2}\s*[ap]m?|off\s*campus|tba|online)\s+(\S+|—|–|-)\s+(\d+\s*\/\s*\d+)\s*$/i);
    if (m) return [m[1].trim(), m[2], m[3].trim(), m[4], m[5]];
    return [raw];
  }
  function looksLikeMasterSchedule(text) {
    var t = String(text || '');
    if (/Revised master teaching schedule/i.test(t)) return true;
    if (/\bCourse\s+CRN\s+Time\s+Room\s+Enrolled\b/i.test(t)) return true;
    return t.split(/\r?\n/).some(function (line) { return isMasterHeaderRow(splitMasterLine(line)); });
  }
  function looksLikeMasterScheduleAOA(aoa) {
    var i, row;
    for (i = 0; i < Math.min((aoa || []).length, 40); i++) {
      row = (aoa[i] || []).map(function (c) { return c == null ? '' : String(c); });
      if (isMasterHeaderRow(row)) return true;
      if (/Revised master teaching schedule/i.test(row.join(' '))) return true;
    }
    return false;
  }
  function aoaToMasterText(aoa) {
    return (aoa || []).map(function (row) {
      return (row || []).map(function (c) { return c == null ? '' : String(c).trim(); }).join('\t');
    }).join('\n');
  }
  function emptyMasterRoom(s) {
    return !s || /^(—|–|-|off\s*campus|tba|n\/?a|none)$/i.test(String(s).trim());
  }
  function parseMasterSchedule(text, opts) {
    opts = opts || {};
    var ignoreTulsa = opts.ignoreTulsa !== false;
    var lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    var model = modelFromAOA([HEADERS.slice()]);
    var instructor = { first: '', last: '' }, skippedTulsa = 0, warnings = [], i, line, parts, seenHeader = false;
    function setInstructor(name) {
      instructor = parseBannerInstructor(name);
    }
    for (i = 0; i < lines.length; i++) {
      line = String(lines[i] || '').replace(/\u00a0/g, ' ').trim();
      if (!line || isMasterTitleLine(line)) continue;
      parts = splitMasterLine(line);
      if (isMasterHeaderRow(parts)) { seenHeader = true; continue; }
      var looksRow = parts.length >= 4 && /^\d{4,6}$/.test(String(parts[1] || '').trim());
      if (!looksRow) {
        if (parts.length === 1 || !/^\d{4,6}$/.test(String(parts[1] || ''))) {
          setInstructor(line);
          continue;
        }
      }
      var courseTitle = String(parts[0] || '').trim();
      var crn = String(parts[1] || '').trim();
      var timeRaw = String(parts[2] || '').trim();
      var roomRaw = String(parts[3] || '').trim();
      var enrolledRaw = String(parts[4] || '').trim();
      if (!courseTitle) continue;
      var tulsa = isTulsaText(courseTitle) || isTulsaText(roomRaw) || isTulsaText(timeRaw);
      if (ignoreTulsa && tulsa) { skippedTulsa++; continue; }
      var cat = catalogCourseFromTitle(courseTitle) || {};
      var tm = parseMasterTimeRange(timeRaw);
      var enr = parseEnrolledPair(enrolledRaw);
      var intern = !!(cat.info && (cat.info.kind === 'internship' || cat.info.isInternship || cat.info.intern)) || /intern/i.test(courseTitle) || tm.offCampus;
      var room = emptyMasterRoom(roomRaw) ? '' : roomRaw;
      var bld = intern ? (room ? '' : 'Off Campus') : (room ? 'SET' : '');
      if (intern && !room) room = '';
      var fields = {
        SUBJECT: cat.subj || '',
        COURSE_NUMBER: cat.num || '',
        TITLE_SHORT_DESC: (cat.title || stripTulsaFromTitle(courseTitle)) + (tulsa ? ' – Tulsa' : ''),
        COURSE_REFERENCE_NUMBER: crn,
        PRIMARY_INSTRUCTOR_FIRST_NAME: instructor.first || '',
        PRIMARY_INSTRUCTOR_LAST_NAME: instructor.last || '',
        PERCENTAGE_OF_RESPONSIBILITY: 100,
        BEGIN_TIME: intern && !tm.begin ? '' : (tm.beginHHMM || ''),
        END_TIME: intern && !tm.end ? '' : (tm.endHHMM || ''),
        BUILDING: tulsa ? (bld && bld !== 'SET' ? bld : '') : bld,
        ROOM: intern && !room ? '' : room,
        MAXIMUM_ENROLLMENT: enr.cap != null ? String(enr.cap) : '',
        CAMPUS_DESC: tulsa ? 'Tulsa' : '',
        SCHEDULE_DESC: intern ? 'INT' : '',
        MEETING_TYPE: intern ? 'INT' : '',
        INSTRUCTION_METHOD_DESC: intern ? 'Internship' : ''
      };
      var added = addRow(model, fields);
      if (enr.enrolled != null) added.row.enrolled = enr.enrolled;
      if (intern && !tm.begin) {
        set(model, added.row, 'BEGIN_TIME', '');
        set(model, added.row, 'END_TIME', '');
      }
    }
    if (!model.rows.length && !skippedTulsa) {
      return { error: 'No class rows were found in that master schedule.', rows: 0, cols: 0, hasHeader: seenHeader, warnings: warnings, aoa: [], model: null, source: 'master-schedule', skippedTulsa: 0 };
    }
    return {
      error: null, rows: model.rows.length, cols: HEADERS.length, hasHeader: seenHeader, delim: '\t',
      warnings: warnings, aoa: [], model: model, source: 'master-schedule', skippedTulsa: skippedTulsa, message: null
    };
  }
  function parseMasterScheduleFromAOA(aoa, opts) {
    return parseMasterSchedule(aoaToMasterText(aoa), opts);
  }
  function assignImportedDays(model, opts) {
    opts = opts || {};
    var before = {};
    (model && model.rows ? model.rows : []).forEach(function (row) {
      before[row.id] = meetingOf(model, row).days.join('');
    });
    var ar = autoPlace(model, { anchors: opts.anchors, snap: false, blank: false, rules: opts.rules, settings: opts.settings || opts });
    var assigned = 0, preserved = 0;
    (model.rows || []).forEach(function (row) {
      var now = meetingOf(model, row).days.join('');
      if (!before[row.id] && now) assigned++;
      if (before[row.id] && before[row.id] === now) preserved++;
    });
    return { assigned: assigned, placed: ar.placed, internships: ar.internships, already: ar.already, preserved: preserved };
  }

  /** Parse pasted Excel/CSV text, Banner Class Search, or a Revised master teaching schedule, into a Banner model. Does not mutate anything. */
  function parsePaste(text, opts) {
    opts = opts || {};
    if (looksLikeBannerSearch(text)) return parseBannerSearch(text);
    if (looksLikeMasterSchedule(text)) return parseMasterSchedule(text, opts);
    var parsed = parseDelimited(text), aoa = parsed.rows;
    if (looksLikeMasterScheduleAOA(aoa)) return parseMasterScheduleFromAOA(aoa, opts);
    if (!aoa.length) return { error: 'Nothing to import. Paste rows from Excel first.', rows: 0, cols: 0, hasHeader: false, delim: parsed.delim, warnings: [], aoa: [], model: null };
    var hasHeader = looksLikeHeader(aoa[0]);
    if (!hasHeader) aoa = [HEADERS.slice()].concat(aoa);
    var model = modelFromAOA(aoa);
    return {
      error: model.rows.length ? null : 'No data rows were found.',
      rows: model.rows.length, cols: model.headers.length, hasHeader: hasHeader, delim: parsed.delim,
      warnings: model.warnings.slice(), aoa: aoa, model: model, source: 'excel'
    };
  }

  // ---------- Banner Class Search paste ----------
  var EVENING_START = 17 * 60; // 5:00 PM — not auto-snapped to daytime anchors
  var EVENING_BLOCK_START = 18 * 60; // 6:00 PM — standard evening class start
  var EVENING_BLOCK_END = 21 * 60;   // 9:00 PM — standard evening class end
  function isEveningStart(min) { return min != null && min >= EVENING_BLOCK_START; }
  function isEveningMeeting(model, row) { return isEveningStart(meetingOf(model, row).b); }
  /** Standard 6:00–9:00 PM end, never later than 9:00 PM. */
  function eveningEndFor(start, existingEnd) {
    if (!isEveningStart(start)) return existingEnd;
    if (start === EVENING_BLOCK_START) return EVENING_BLOCK_END;
    var e = existingEnd != null ? existingEnd : EVENING_BLOCK_END;
    if (e > EVENING_BLOCK_END) e = EVENING_BLOCK_END;
    if (e <= start) e = Math.min(start + (EVENING_BLOCK_END - EVENING_BLOCK_START), 24 * 60 - 1);
    return e;
  }
  var BUILDING_CODES = {
    'school of engineering tech': 'SET',
    'school of engineering technology': 'SET',
    'don w reynolds technology cntr': 'REYN',
    'don w reynolds technology center': 'REYN',
    'tulsa main hall': 'TMH',
    'off campus': 'Off Campus',
    'health & environmental tech': 'HET',
    'health and environmental tech': 'HET',
    'health & environmental technology': 'HET',
    'health and environmental technology': 'HET'
  };
  function decodeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
  }
  function shortBuilding(name) {
    var raw = decodeHtml(name).trim(); if (!raw) return '';
    var k = raw.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
    if (BUILDING_CODES[k]) return BUILDING_CODES[k];
    if (/^[A-Z]{2,8}$/.test(raw)) return raw;
    return raw;
  }
  function shortRoom(room) {
    var r = decodeHtml(room).trim();
    if (!r || /^none$/i.test(r)) return 'TBA';
    return r;
  }
  function parseBannerInstructor(s) {
    s = decodeHtml(s).replace(/\s*\((?:Primary|primary)\)\s*$/, '').trim();
    if (!s || /^tba$/i.test(s) || /^staff$/i.test(s)) return { first: '', last: '' };
    if (s.indexOf(',') >= 0) {
      var last = s.split(',')[0].trim(), first = s.split(',').slice(1).join(' ').trim();
      return { first: first, last: last };
    }
    var w = s.split(/\s+/).filter(Boolean);
    return { first: w.slice(0, -1).join(' '), last: w.length ? w[w.length - 1] : '' };
  }
  function inferPeriod(iso) {
    var p = parseDate(iso); if (!p) return '';
    var y = +p.slice(0, 4), m = +p.slice(5, 7);
    if (m >= 5 && m <= 7) return y + '40';           // Summer (matches 202640)
    if (m >= 8) return (y + 1) + '10';               // Fall (Fall 2026 → 202710)
    return y + '20';                                 // Spring
  }
  function looksLikeBannerSearch(text) {
    var t = String(text || '');
    if (/Class search results/i.test(t)) return true;
    if (/Title\s+Subject\s+Course Number\s+CRN\s+Hours\s+Instructor/i.test(t)) return true;
    if (/SMTWTFS\b/.test(t) && /\bType:\s*.+\bBuilding:\s*.+\bStart Date:/i.test(t)) return true;
    return false;
  }
  var MEET_RE = /^SMTWTFS(?:\s+(\d{1,2}:\d{2}\s*[AP]M)\s*[-–]\s*(\d{1,2}:\d{2}\s*[AP]M))?\s*Type:\s*(.*?)\s+Building:\s*(.*?)\s+Room:\s*(.*?)\s+Start Date:\s*(\S+)\s+End Date:\s*(\S+)\s*$/i;
  function isBannerTitleLine(line) {
    var p = line.split('\t');
    if (p.length < 6) return false;
    var subj = p[1].trim(), num = p[2].trim(), crn = p[3].trim();
    return /^[A-Z]{2,5}$/i.test(subj) && /^\d{3,4}[A-Z]?$/i.test(num) && /^\d{4,6}$/.test(crn);
  }
  function parseBannerSearch(text) {
    var raw = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var lines = raw.split('\n').map(function (l) { return decodeHtml(l).replace(/\s+$/, ''); });
    var recs = [], i = 0, warnings = [], credits = {}, termName = '';
    var termLine = /(?:^|\n)\s*Term:\s*([^\n]+)/i.exec(raw);
    if (termLine) termName = termLine[1].replace(/\s+Subject:.*$/i, '').trim();
    function isOnlineMeeting(m) {
      return /web\s*\/?\s*online|^online$/i.test(m.typ || '') || /^online$/i.test(m.bld || '');
    }
    function skipNoise() {
      while (i < lines.length) {
        var L = lines[i].trim();
        if (!L || /^Class search results$/i.test(L) || /^Show\/hide columns$/i.test(L) ||
            /^Title\tSubject\tCourse Number\tCRN/i.test(L) || /^Search Results\b/i.test(L) ||
            /^Search Again$/i.test(L) || /^Term:\s*/i.test(L)) { i++; continue; }
        break;
      }
    }
    while (i < lines.length) {
      skipNoise();
      if (i >= lines.length) break;
      if (!isBannerTitleLine(lines[i])) { i++; continue; }
      var p = lines[i].split('\t');
      var title = p[0].trim(), subj = p[1].trim().toUpperCase(), num = p[2].trim();
      var crn = p[3].trim(), hours = p[4].trim(), inst = parseBannerInstructor(p[5] || '');
      i++;
      var pot = '';
      if (i < lines.length && /^\d+[A-Z]?\t?$/.test(lines[i].trim())) { pot = lines[i].trim().replace(/\t/g, ''); i++; }
      var meetings = [];
      while (i < lines.length && /^SMTWTFS\b/.test(lines[i].trim())) {
        var mm = MEET_RE.exec(lines[i].trim());
        if (mm) {
          meetings.push({ begin: mm[1] ? parseTime(mm[1]) : null, end: mm[2] ? parseTime(mm[2]) : null,
            typ: (mm[3] || '').trim(), bld: shortBuilding(mm[4]), room: shortRoom(mm[5]),
            sd: parseDate(mm[6]), ed: parseDate(mm[7]) });
        } else warnings.push('Could not read a meeting line for CRN ' + crn + '.');
        i++;
      }
      var campus = '', maxEnr = '', enrolled = null, seatsAvailable = null;
      if (i < lines.length && /^(OSUIT-|OSU[\s-])/i.test(lines[i].trim())) {
        var campParts = lines[i].split('\t'), seatLine = '';
        campus = campParts[0].trim();
        seatLine = (campParts.slice(1).join('\t') || '').trim();
        i++;
        if (!seatLine && i < lines.length && /seats? remain/i.test(lines[i])) { seatLine = lines[i].trim(); i++; }
        var sm = /(-?\d+)\s+of\s+(\d+)\s+seats?\b/i.exec(seatLine);
        if (sm) {
          maxEnr = +sm[2];
          if (+sm[1] <= maxEnr) {
            seatsAvailable = +sm[1];
            enrolled = maxEnr - seatsAvailable;
          }
        }
      }
      var sched = '', attr = '';
      if (i < lines.length && !isBannerTitleLine(lines[i]) && !/^SMTWTFS\b/.test(lines[i].trim()) &&
          !/^(OSUIT-|OSU[\s-])/i.test(lines[i].trim()) && !/^FULL:/i.test(lines[i].trim()) &&
          !/^Class search results$/i.test(lines[i].trim()) && !/^Show\/hide columns$/i.test(lines[i].trim())) {
        var sp = lines[i].split('\t');
        sched = (sp[0] || '').trim();
        attr = (sp[1] || '').trim();
        i++;
      }
      if (!meetings.length) meetings.push({ begin: null, end: null, typ: '', bld: '', room: '', sd: '', ed: '' });
      var onlineMs = meetings.filter(isOnlineMeeting), physicalMs = meetings.filter(function (m) { return !isOnlineMeeting(m); });
      var method = '';
      if (physicalMs.length && onlineMs.length) { meetings = physicalMs; method = 'Blended'; }
      else if (!physicalMs.length && onlineMs.length) { method = 'Online'; }
      var hr = hours !== '' && !isNaN(+hours) ? +hours : null;
      if (hr != null) credits[courseKey(subj, num)] = hr;
      var typ0 = (meetings[0].typ || '').toLowerCase();
      var mtg = /intern/.test((sched + ' ' + typ0).toLowerCase()) ? 'INT' : /^lab$/.test(typ0) ? 'LAB' : meetings[0].begin != null ? 'CLAS' : '';
      meetings.forEach(function (m, mi) {
        recs.push({
          title: title, subj: subj, num: num, crn: crn, hours: hr, inst: inst, pot: pot,
          campus: campus, maxEnr: maxEnr, enrolled: enrolled, seatsAvailable: seatsAvailable, sched: sched, attr: attr, mtg: mtg, method: method,
          begin: m.begin, end: m.end, typ: m.typ, bld: m.bld, room: m.room, sd: m.sd, ed: m.ed,
          extraMeeting: mi > 0
        });
      });
    }
    if (!recs.length) {
      return { error: 'No Banner Class Search sections were found in the pasted text.', rows: 0, cols: 0, hasHeader: true, delim: '\t', warnings: warnings, aoa: [], model: null, source: 'banner-search', smtwtfs: true };
    }
    var model = modelFromAOA([HEADERS.slice()]);
    model.sheetName = 'Sheet1';
    recs.forEach(function (r) {
      var fields = {
        TITLE_SHORT_DESC: r.title, SUBJECT: r.subj, COURSE_NUMBER: r.num, COURSE_REFERENCE_NUMBER: r.crn,
        PRIMARY_INSTRUCTOR_FIRST_NAME: r.inst.first, PRIMARY_INSTRUCTOR_LAST_NAME: r.inst.last,
        CAMPUS_DESC: r.campus, MAXIMUM_ENROLLMENT: r.maxEnr === '' ? '' : r.maxEnr,
        SCHEDULE_DESC: r.sched, MEETING_TYPE: r.mtg, INSTRUCTION_METHOD_DESC: r.method || '',
        BUILDING: r.bld, ROOM: r.room,
        BEGIN_TIME: r.begin != null ? toHHMM(r.begin) : '',
        END_TIME: r.end != null ? toHHMM(r.end) : '',
        START_DATE: r.sd || '', END_DATE: r.ed || '',
        SUB_ACADEMIC_PERIOD: r.pot || '',
        SUB_ACADEMIC_PERIOD_DESC: r.pot === '1' ? 'Full Term' : '',
        ACADEMIC_PERIOD: inferPeriod(r.sd),
        STATUS_DESC: 'Active',
        PERCENTAGE_OF_RESPONSIBILITY: (r.inst.first || r.inst.last) ? 100 : ''
      };
      var row = addRow(model, fields).row;
      row.sourceCrn = r.crn;
      if (r.enrolled != null) row.enrolled = r.enrolled;
      if (r.seatsAvailable != null) row.seatsAvailable = r.seatsAvailable;
    });
    model.rows.forEach(function (r) { r.isNew = false; });
    model.ext = model.ext || {};
    model.ext.credits = credits;
    if (termName) model.ext.term = termName;
    var n = recs.length;
    var msg = 'Detected ' + n + ' Banner Class Search section' + (n === 1 ? '' : 's') +
      (termName ? ' (' + termName + ')' : '') +
      ' (times, rooms, instructors & dates loaded; pick MWF/TR days on each card since Banner plain-text doesn\'t include highlighted days).';
    return {
      error: null, rows: n, cols: HEADERS.length, hasHeader: true, delim: '\t',
      warnings: warnings, aoa: modelToAOA(model, { timeFormat: 'HHMM', dateFormat: 'YYYY-MM-DD' }),
      model: model, source: 'banner-search', smtwtfs: true, message: msg, credits: credits, term: termName
    };
  }

  /** True when a start time is before 5:00 PM and is not already an anchor. Evening classes are left alone. */
  function needsAnchorSnap(min, anchors) {
    return min != null && min < EVENING_START && !isAnchor(min, anchors || []);
  }
  /** Move start to the nearest anchor and shift end by the same delta (keeps duration). */
  function snapTimes(b, e, anchors) {
    if (b == null || !anchors || !anchors.length) return { b: b, e: e, delta: 0 };
    var best = anchors[0], bd = Math.abs(anchors[0] - b), i, d;
    for (i = 1; i < anchors.length; i++) { d = Math.abs(anchors[i] - b); if (d < bd) { bd = d; best = anchors[i]; } }
    var delta = best - b, ne = e != null ? e + delta : e;
    if (ne != null) ne = Math.max(best + 1, Math.min(ne, 24 * 60 - 1));
    return { b: best, e: ne, delta: delta };
  }
  function modelToTSV(model, opts) {
    return modelToAOA(model, opts).map(function (row) {
      return row.map(function (cell) {
        var s = cell == null ? '' : String(cell);
        return /[\t\n\r"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join('\t');
    }).join('\r\n');
  }
  /** Append incoming rows onto base, mapping columns by normalized header name. Mutates base and returns it. */
  function appendModel(base, incoming) {
    if (!base) return incoming;
    incoming.headers.forEach(function (h) {
      if (!base.headers.some(function (bh) { return norm(bh) === norm(h); })) base.headers.push(h);
    });
    base.map = buildMap(base.headers);
    incoming.rows.forEach(function (row) {
      var v = {};
      base.headers.forEach(function (h) { v[h] = ''; });
      incoming.headers.forEach(function (h) {
        var target = null;
        base.headers.forEach(function (bh) { if (norm(bh) === norm(h)) target = bh; });
        v[target || h] = row.v[h] == null ? '' : row.v[h];
      });
      var nr = { id: base.nextId++, v: v };
      ['sourceCrn', 'enrolled', 'seatsAvailable'].forEach(function (key) {
        if (row[key] != null) nr[key] = row[key];
      });
      normalizeRow(base, nr);
      base.rows.push(nr);
    });
    return base;
  }
  /** First non-blank term/campus/date values from an existing schedule, used when adding a class by hand. */
  function termDefaults(model) {
    var keys = ['COLLEGE', 'ACADEMIC_PERIOD', 'CAMPUS_DESC', 'SUB_ACADEMIC_PERIOD', 'SUB_ACADEMIC_PERIOD_DESC', 'START_DATE', 'END_DATE', 'STATUS_DESC'], out = {};
    keys.forEach(function (k) {
      out[k] = '';
      if (!model || !model.map || !model.map[k]) return;
      (model.rows || []).some(function (r) {
        var v = get(model, r, k);
        if (!isBlank(v) && String(v).trim() !== '') { out[k] = v; return true; }
        return false;
      });
    });
    return out;
  }
  /** Create a new row on the model, inheriting termDefaults, then applying `fields` (internal keys). */
  function addRow(model, fields) {
    if (!model) { model = modelFromAOA([HEADERS.slice()]); model.sheetName = 'Sheet1'; model.nextId = 1; }
    var defs = termDefaults(model), v = {}, row;
    model.headers.forEach(function (h) { v[h] = ''; });
    row = { id: model.nextId++, isNew: true, v: v };
    Object.keys(defs).forEach(function (k) { if (defs[k] !== '' && model.map[k]) set(model, row, k, defs[k]); });
    if (fields) Object.keys(fields).forEach(function (k) { if (model.map[k]) set(model, row, k, fields[k]); });
    if (isBlank(get(model, row, 'MAJOR_RESTRICTION')) && model.map.MAJOR_RESTRICTION) set(model, row, 'MAJOR_RESTRICTION', ' ');
    if (isBlank(get(model, row, 'MAJOR')) && model.map.MAJOR) set(model, row, 'MAJOR', ' ');
    if (isBlank(get(model, row, 'SPECIAL_PERMISSION')) && model.map.SPECIAL_PERMISSION) set(model, row, 'SPECIAL_PERMISSION', ' ');
    model.rows.push(row);
    return { model: model, row: row };
  }
  function removeRow(model, id) {
    if (!model) return false;
    var i = model.rows.findIndex(function (r) { return r.id === id; });
    if (i < 0) return false;
    model.rows.splice(i, 1);
    return true;
  }

  // ---------- catalog, seat time, workload ----------
  /** OSUIT catalog (public): ETDE Instrumentation & Automation courses. Credits = last digit of the course
   *  number (OSU catalog rule, confirmed 3 cr for program courses in the OSUIT plan of study). "tl" = catalog says Theory/Lab. */
  var CATALOG = {
    'ETD 1012': { t: 'Safety Applications' }, 'ETD 2411': { t: 'Employment Exploration' },
    'ETDE 1003': { t: 'Introduction to Instrumentation Technology' }, 'ETDE 1283': { t: 'AC/DC Circuits I', tl: 1 },
    'ETDE 1293': { t: 'AC/DC Circuits II', tl: 1 }, 'ETDE 1343': { t: 'Motors & Controls', tl: 1 },
    'ETDE 1363': { t: 'Electronic Devices & Standards' }, 'ETDE 1373': { t: 'Digital Systems & Microcontrollers' },
    'ETDE 2113': { t: 'Introduction to PLCs', tl: 1 }, 'ETDE 2133': { t: 'Instrumentation' },
    'ETDE 2183': { t: 'Fiber Optic Fundamentals', tl: 1 },
    'ETDE 2223': { t: 'Electrical Power Distribution' }, 'ETDE 2253': { t: 'Hydraulics & Pneumatics' },
    'ETDE 2273': { t: 'Electronic Control Devices' }, 'ETDE 2809': { t: 'Electrical/Electronics Internship', intern: 1, cr: 9 },
    'ETDE 3143': { t: 'PLC Applications' }, 'ETDE 3213': { t: 'Project Management & Engineering Economics' },
    'ETDE 3223': { t: 'Industrial Networks' }, 'ETDE 3233': { t: 'Liquid & Gas Flow Measurement' },
    'ETDE 3313': { t: 'Heat Transfer & Fluid Mechanics' }, 'ETDE 3513': { t: 'Programming for Instrumentation' },
    'ETDE 4112': { t: 'Electrical/Electronics Instrumentation Internship', intern: 1, cr: 12 }, 'ETDE 4133': { t: 'Process Measurement & Control' },
    'ETDE 4313': { t: 'Process Management' }, 'ETDE 4813': { t: 'Instrumentation Capstone' },
    'ETDG 1143': { t: 'Introduction to Design/Drafting' }
  };
  /** Seat-time and load rules. Defaults follow the OSU credit-hour rule (1 lecture credit = 50 min/wk for 16 weeks;
   *  1 lab credit = 3 contact hrs of 50 min). All values are editable in Settings. */
  var SEAT_DEFAULTS = { weeks: 16, lecMin: 50, labMin: 150, blendedPct: 50, labLoad: 1, internshipLoadHours: null, target: 15, overload: 18 };
  function normalizeCourseNumber(num) {
    num = String(num == null ? '' : num).trim();
    if (/^\d+\.0+$/.test(num)) num = String(parseInt(num, 10));
    return num;
  }
  function courseKey(subj, num) {
    subj = String(subj || '').trim().toUpperCase().replace(/\s+/g, ' ');
    num = normalizeCourseNumber(num);
    var glued;
    if (subj && !num) {
      glued = /^(.*?)\s*(\d{4})$/.exec(subj);
      if (glued) { subj = glued[1].trim(); num = glued[2]; }
    }
    return (subj + (num ? ' ' + num : '')).replace(/\s+/g, ' ').trim();
  }
  /** Catalog info for a course: {key,title,cr,lec,lab,kind,source}. `sched` = SCHEDULE_DESC text; `ov` = {cr,lec,lab} override. */
  function catalogInfo(subj, num, sched, ov) {
    var key = courseKey(subj, num), c = CATALOG[key] || null, n = String(num || '').trim();
    var digit = /^\d{4}$/.test(n) ? +n.charAt(3) : null;
    var cr = (c && c.cr != null) ? c.cr : digit, sd = String(sched || '').toLowerCase(), kind;
    if ((c && c.intern) || /intern|practicum|independent|clinical/.test(sd)) kind = 'internship';
    else if (/lec.*lab|lab.*lec|combined|theory\/lab/.test(sd) || (!sd && c && c.tl)) kind = 'lecture+lab';
    else if (/^lab/.test(sd)) kind = 'lab';
    else kind = 'lecture';
    // Apply credit-hour overrides (e.g. Banner hours for 0000 variable-credit courses) BEFORE the lecture/lab split.
    if (ov && ov.cr != null && ov.cr !== '') cr = +ov.cr;
    var lec = 0, lab = 0;
    if (cr != null && isFinite(cr)) {
      if (kind === 'lecture') lec = cr;
      else if (kind === 'lab') lab = cr;
      else if (kind === 'lecture+lab') { lab = cr >= 2 ? 1 : 0; lec = cr - lab; }
    }
    var src = c ? 'catalog' : (digit != null ? 'course number' : 'unknown');
    if (ov) {
      if (ov.lec != null && ov.lec !== '') lec = +ov.lec;
      if (ov.lab != null && ov.lab !== '') lab = +ov.lab;
      if (ov.lec != null || ov.lab != null || ov.cr != null) src = 'override';
    }
    return { key: key, title: c ? c.t : '', cr: cr, lec: lec, lab: lab, kind: kind, isInternship: kind === 'internship', source: src, known: !!c, variable: digit === 0 };
  }
  function termWeeks(sd, ed, def) {
    var a = parseDate(sd), b = parseDate(ed); def = def || 16;
    if (!a || !b) return def;
    var days = (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5 + 1;
    if (!(days > 0)) return def;
    return Math.max(1, Math.round(days / 7));
  }
  /** Face-to-face share (0..1) from INSTRUCTION_METHOD_DESC, or an explicit percent override. */
  function f2fShare(method, pctOverride, rules) {
    if (pctOverride != null && pctOverride !== '' && !isNaN(+pctOverride)) return Math.max(0, Math.min(100, +pctOverride)) / 100;
    var m = String(method || '').toLowerCase();
    if (/online|internet|web|distance|asynch/.test(m) && !/blend|hybrid/.test(m)) return 0;
    if (/blend|hybrid/.test(m)) return (rules.blendedPct != null ? rules.blendedPct : 50) / 100;
    return 1;
  }
  /** Required seat time. info = catalogInfo(...). Returns {weekly, total, perMeeting, exempt, why, weeks, lecWk, labWk, share}. */
  function seatTime(info, o) {
    o = o || {}; var r = Object.assign({}, SEAT_DEFAULTS, o.rules || {});
    var weeks = o.weeks || r.weeks, share = o.share != null ? o.share : 1, nd = o.days || 0;
    var res = { weeks: weeks, share: share, lecWk: 0, labWk: 0, weekly: 0, total: 0, perMeeting: null, exempt: false, why: '' };
    if (!info || info.cr == null) { res.exempt = true; res.why = 'Unknown credit hours'; return res; }
    if (info.kind === 'internship') { res.exempt = true; res.why = 'Internship — no classroom seat time'; return res; }
    if (share <= 0) { res.exempt = true; res.why = 'Fully online — no classroom seat time'; return res; }
    var termTotal = (info.lec * r.lecMin + info.lab * r.labMin) * r.weeks;  // minutes over the whole term
    res.total = Math.round(termTotal * share);
    res.lecWk = info.lec * r.lecMin * r.weeks / weeks * share;
    res.labWk = info.lab * r.labMin * r.weeks / weeks * share;
    res.weekly = Math.ceil(res.total / weeks);
    if (nd > 0) res.perMeeting = Math.ceil(res.weekly / nd);
    return res;
  }
  /** Compare scheduled minutes against required. scheduledWeekly = days × (end − start). */
  function seatCheck(req, scheduledWeekly) {
    if (req.exempt) return { status: 'exempt', short: 0, diff: 0 };
    if (!scheduledWeekly) return { status: 'none', short: req.weekly, diff: -req.weekly };
    var diff = scheduledWeekly - req.weekly;
    if (diff >= 0) return { status: 'met', short: 0, diff: diff };
    return { status: diff >= -Math.max(10, req.weekly * 0.1) ? 'short' : 'bad', short: -diff, diff: diff };
  }
  /** End time (minutes) that meets `weekly` minutes over `ndays` meetings, rounded up to 5 minutes. */
  function endForSeat(start, ndays, weekly) {
    if (start == null || !ndays || !weekly) return null;
    var per = Math.ceil(weekly / ndays / 5) * 5;
    return clampMin(start + per);
  }
  function usesCatalogInternLoad(rules) {
    var r = rules || {};
    return r.internshipLoadHours == null || r.internshipLoadHours === '';
  }
  function internLoadIsExcluded(rules) {
    return !usesCatalogInternLoad(rules) && +rules.internshipLoadHours === 0;
  }
  /** One-time v20 migration: old default internshipLoadHours 0 → null (use catalog 9/12 cr). */
  function migrateInternCatalogLoad(s) {
    s = s || {};
    var seat = Object.assign({}, s.seat || {});
    var out = { seat: seat, _migratedInternCatalog: s._migratedInternCatalog, changed: false };
    if (out._migratedInternCatalog === true) return out;
    var v = seat.internshipLoadHours;
    if (v === 0 || v === '0') {
      seat.internshipLoadHours = null;
    }
    out._migratedInternCatalog = true;
    out.changed = true;
    return out;
  }
  /** Teaching load for a section: credits × (% responsibility / 100); lab credits weighted by rules.labLoad.
   *  Internships default to catalog credit hours (ETDE 2809 = 9, ETDE 4112 = 12) × % responsibility.
   *  A numeric rules.internshipLoadHours value (including 0) overrides that. */
  function loadHours(info, pct, rules) {
    var r = Object.assign({}, SEAT_DEFAULTS, rules || {});
    var intern = !!(info && (info.kind === 'internship' || info.isInternship));
    if (!info || (info.cr == null && !intern)) return 0;
    var p = (pct === '' || pct == null || isNaN(+pct)) ? 100 : +pct;
    if (intern) {
      var useOverride = r.internshipLoadHours != null && r.internshipLoadHours !== '';
      var ih = useOverride ? +r.internshipLoadHours : (info.cr != null ? +info.cr : 0);
      if (!isFinite(ih)) ih = 0;
      return Math.round(ih * p / 100 * 100) / 100;
    }
    var base = (info.lec + info.lab) === info.cr ? info.lec + info.lab * r.labLoad : info.cr;
    return Math.round(base * p / 100 * 100) / 100;
  }
  function loadStatus(h, rules) {
    var r = Object.assign({}, SEAT_DEFAULTS, rules || {});
    if (h > r.overload) return 'overload';
    if (h > r.target) return 'over';
    if (h === r.target) return 'at';
    return 'under';
  }
  function plainHours(info, req) {
    if (!info || info.cr == null) return 'Credit hours unknown';
    var s = info.cr + ' cr';
    if (info.kind === 'internship') return s + ' · internship (no seat time)';
    s += ' · ' + (info.lec ? info.lec + ' lec' : '') + (info.lec && info.lab ? ' + ' : '') + (info.lab ? info.lab + ' lab' : '');
    if (req && !req.exempt) s += ' · needs ' + req.weekly + ' min/wk (~' + (Math.round(req.weekly / 6) / 10) + ' hrs/wk)';
    return s;
  }
  /** Instructor totals: {key, first, last, hours, sections, crns, internCount, items[]} — counts each CRN once per instructor. */
  function instructorTotals(model, opts) {
    opts = opts || {}; var out = {}, seen = {};
    (model ? model.rows : []).forEach(function (row) {
      var f = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim(), l = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim();
      if (!f && !l) return;
      var k = (l + '|' + f).toLowerCase(), crn = String(get(model, row, 'COURSE_REFERENCE_NUMBER')).trim();
      var dedupe = k + '#' + (crn || 'row' + row.id);
      var e = out[k] || (out[k] = { key: k, first: f, last: l, hours: 0, sections: 0, crns: [], internCount: 0, items: [] });
      if (seen[dedupe]) return; seen[dedupe] = 1;
      var subj = get(model, row, 'SUBJECT'), num = get(model, row, 'COURSE_NUMBER'), sched = get(model, row, 'SCHEDULE_DESC');
      var info = opts.infoFor ? opts.infoFor(row) : catalogInfo(subj, num, sched);
      if (!(info && (info.kind === 'internship' || info.isInternship)) && isInternshipRow(model, row)) {
        info = Object.assign({}, info || {}, { kind: 'internship', isInternship: true });
      }
      var hrs = loadHours(info, get(model, row, 'PERCENTAGE_OF_RESPONSIBILITY'), opts.rules);
      var intern = !!(info && (info.kind === 'internship' || info.isInternship));
      e.hours = Math.round((e.hours + hrs) * 100) / 100;
      e.sections++; if (crn) e.crns.push(crn);
      if (intern) e.internCount++;
      e.items.push({ course: courseName(model, row) || courseKey(subj, num), hours: hrs, intern: intern, crn: crn });
    });
    return out;
  }
  /** Total internship teaching-load hours for an instructorTotals entry (from item.hours). */
  function internLoadHoursOf(e) {
    var h = 0;
    (e && e.items ? e.items : []).forEach(function (it) {
      if (it && it.intern) h += +it.hours || 0;
    });
    return Math.round(h * 100) / 100;
  }
  /** Badge only when internships are explicitly excluded (override 0). Empty when catalog 9h/12h are in the total. Never a leading plus. */
  function formatInternTag(e, rules) {
    var n = (e && e.internCount) || 0;
    if (!n && e && e.items) {
      n = 0;
      e.items.forEach(function (it) { if (it && it.intern) n++; });
    }
    if (!n || !internLoadIsExcluded(rules || {})) return '';
    var h = internLoadHoursOf(e);
    return n + ' intern' + (n === 1 ? '' : 's') + ' (' + (Math.round(h * 100) / 100) + 'h)';
  }
  /** Human-readable load breakdown, e.g. "ETDE 1363 (3h), ETDE 1363 (3h); 2 internships not counted". */
  function formatLoadBreakdown(e, rules) {
    var r = Object.assign({}, SEAT_DEFAULTS, rules || {});
    e = e || {};
    var parts = [], internParts = [];
    (e.items || []).forEach(function (it) {
      var label = String(it.course || '').trim() || 'Section';
      if (it.intern) internParts.push(it.hours ? (label + ' (' + it.hours + 'h intern)') : label);
      else parts.push(label + ' (' + it.hours + 'h)');
    });
    var s = parts.join(', ') || (e.sections && !e.internCount ? 'No hours' : '');
    var n = e.internCount || internParts.length;
    if (n) {
      if (internLoadIsExcluded(r)) {
        var internBit = n + ' internship' + (n === 1 ? '' : 's') + ' not counted';
        s = s ? (s + '; ' + internBit) : internBit;
      } else {
        s = parts.concat(internParts).join(', ');
      }
    }
    return s || 'No sections';
  }

  /** True when a section is offered online (0% face-to-face, or Online/Web/Internet in method, campus, schedule, or room). Hybrids/blended stay in-person unless delivery is explicitly 0%. */
  function isOnlineRow(model, row, opts) {
    opts = opts || {};
    if (!model || !row) return false;
    var method = String(get(model, row, 'INSTRUCTION_METHOD_DESC') || '');
    var campus = String(get(model, row, 'CAMPUS_DESC') || '');
    var sched = String(get(model, row, 'SCHEDULE_DESC') || '');
    var room = String(get(model, row, 'ROOM') || '').trim();
    var f2f = opts.f2f;
    if (f2f == null && opts.deliveryPct != null) f2f = opts.deliveryPct;
    if (f2f == null && model.ext && model.ext.f2f) f2f = model.ext.f2f[row.id];
    if (f2f != null && f2f !== '' && !isNaN(+f2f) && +f2f === 0) return true;
    if (f2fShare(method, f2f, opts.rules || {}) === 0) return true;
    var fields = [method, campus, sched, room];
    if (fields.some(function (t) { return /blend|hybrid/i.test(t); })) return false;
    return fields.some(function (t) { return /\b(online|web|internet)\b/i.test(t); });
  }

  function formatInstructorCourseLine(g) {
    g = g || {};
    var n = g.count || 0;
    var code = String(g.code || '').trim();
    var title = String(g.title || '').trim();
    var name = title && title !== code ? (title + (code ? ' (' + code + ')' : '')) : (code || title || 'Section');
    var hrs = Math.round((+g.hours || 0) * 100) / 100;
    var s = n + ' × ' + name + ' — ' + hrs + ' hr' + (hrs === 1 ? '' : 's');
    var tags = [];
    if (g.internCount) tags.push('Internship');
    if (g.onlineCount) tags.push('Online');
    if (g.unscheduledCount) tags.push('To place');
    if (tags.length) s += ' (' + tags.join(' · ') + ')';
    return s;
  }

  /** Group one instructor's sections (same CRN-dedupe as instructorTotals) by course, including internships, online, and unscheduled / To-place rows. Sum of course.hours equals instructorTotals()[key].hours. */
  function instructorCourseSummary(model, instructorKey, opts) {
    opts = opts || {};
    var key = String(instructorKey || '').trim().toLowerCase();
    var empty = { key: key, first: '', last: '', hours: 0, sections: 0, internCount: 0, onlineCount: 0, unscheduledCount: 0, courses: [] };
    if (!key || !model) return empty;
    var seen = {}, map = {}, list = [], first = '', last = '';
    var hours = 0, sections = 0, internCount = 0, onlineCount = 0, unscheduledCount = 0;
    (model.rows || []).forEach(function (row) {
      var f = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim();
      var l = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim();
      if (!f && !l) return;
      var k = (l + '|' + f).toLowerCase();
      if (k !== key) return;
      if (!first && !last) { first = f; last = l; }
      var crn = String(get(model, row, 'COURSE_REFERENCE_NUMBER')).trim();
      var dedupe = k + '#' + (crn || 'row' + row.id);
      if (seen[dedupe]) return;
      seen[dedupe] = 1;
      var subj = get(model, row, 'SUBJECT'), num = get(model, row, 'COURSE_NUMBER'), sched = get(model, row, 'SCHEDULE_DESC');
      var info = opts.infoFor ? opts.infoFor(row) : catalogInfo(subj, num, sched);
      if (!(info && (info.kind === 'internship' || info.isInternship)) && isInternshipRow(model, row)) {
        info = Object.assign({}, info || {}, { kind: 'internship', isInternship: true });
      }
      var hrs = loadHours(info, get(model, row, 'PERCENTAGE_OF_RESPONSIBILITY'), opts.rules);
      var intern = !!(info && (info.kind === 'internship' || info.isInternship));
      var f2f = (opts.f2fMap && opts.f2fMap[row.id] != null) ? opts.f2fMap[row.id] : undefined;
      var online = isOnlineRow(model, row, { rules: opts.rules, f2f: f2f });
      var m = meetingOf(model, row);
      var scheduled = !!m.scheduled;
      var title = String(get(model, row, 'TITLE_SHORT_DESC') || '').trim() || (info && info.title) || '';
      var code = courseKey(subj, num);
      var ckey = code || title || '(untitled)';
      var pctRaw = get(model, row, 'PERCENTAGE_OF_RESPONSIBILITY');
      var pct = (pctRaw === '' || pctRaw == null || isNaN(+pctRaw)) ? 100 : +pctRaw;
      var loc = (m.bld + ' ' + m.room).trim();
      var label = scheduled ? (m.days.join('') + ' ' + fmt12(m.b) + (m.e != null ? '–' + fmt12(m.e) : '') + (loc ? ' · ' + loc : '')).trim() : 'To place';
      var tags = [];
      if (intern) tags.push('Internship');
      if (online) tags.push('Online');
      if (!scheduled) tags.push('To place');
      var g = map[ckey];
      if (!g) {
        g = map[ckey] = { key: ckey, code: code || ckey, title: title, count: 0, hours: 0, internCount: 0, onlineCount: 0, unscheduledCount: 0, scheduledCount: 0, sections: [] };
        list.push(g);
      }
      if (title && title.length > (g.title || '').length) g.title = title;
      g.count++;
      g.hours = Math.round((g.hours + hrs) * 100) / 100;
      if (intern) g.internCount++;
      if (online) g.onlineCount++;
      if (scheduled) g.scheduledCount++; else g.unscheduledCount++;
      g.sections.push({ id: row.id, crn: crn, hours: hrs, intern: intern, online: online, scheduled: scheduled, days: m.days.slice(), start: m.b, end: m.e, room: loc, pct: pct, label: label, tags: tags });
      hours = Math.round((hours + hrs) * 100) / 100;
      sections++;
      if (intern) internCount++;
      if (online) onlineCount++;
      if (!scheduled) unscheduledCount++;
    });
    list.sort(function (a, b) { return a.code.localeCompare(b.code, undefined, { numeric: true }); });
    return { key: key, first: first, last: last, hours: hours, sections: sections, internCount: internCount, onlineCount: onlineCount, unscheduledCount: unscheduledCount, courses: list };
  }


  function daysOf(pat) { return String(pat || '').split('').filter(function (d) { return DAYS.indexOf(d) >= 0; }); }
  function applyDays(model, row, pat) {
    var days = daysOf(pat);
    DAYS.forEach(function (d) { set(model, row, d, days.indexOf(d) >= 0 ? d : ''); });
  }
  /** Sections whose meeting days are exactly Monday+Wednesday (no Friday). */
  function isMwOnly(model, row) {
    return meetingOf(model, row).days.join('') === 'MW';
  }
  function countMwSections(model) {
    return (model && model.rows ? model.rows : []).filter(function (row) { return isMwOnly(model, row) && !isEveningMeeting(model, row); }).length;
  }
  /** Flip every daytime MW-only section to MWF. Evening 6:00–9:00 PM classes keep their days and times. If opts.recalcEnd, shorten daytime end times for 3 days/wk. */
  function convertMwToMwf(model, opts) {
    opts = opts || {};
    var rules = Object.assign({}, SEAT_DEFAULTS, opts.rules || {});
    var ids = [];
    (model && model.rows ? model.rows : []).forEach(function (row) {
      if (!isMwOnly(model, row) || isEveningMeeting(model, row)) return;
      var m0 = meetingOf(model, row);
      applyDays(model, row, 'MWF');
      if (opts.recalcEnd && m0.b != null) {
        var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), get(model, row, 'SCHEDULE_DESC'));
        var share = f2fShare(get(model, row, 'INSTRUCTION_METHOD_DESC'), null, rules);
        var weeks = termWeeks(get(model, row, 'START_DATE'), get(model, row, 'END_DATE'), rules.weeks);
        var calc = calcSeatEnd(m0.b, 3, info, { weeks: weeks, share: share, rules: rules, sd: get(model, row, 'START_DATE'), ed: get(model, row, 'END_DATE') });
        if (calc && !calc.exempt && calc.end != null) set(model, row, 'END_TIME', toHHMM(calc.end));
      }
      ids.push(row.id);
    });
    return { converted: ids.length, ids: ids };
  }
  function isInternshipRow(model, row) {
    var sched = String(get(model, row, 'SCHEDULE_DESC') || ''), mt = String(get(model, row, 'MEETING_TYPE') || '');
    var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), sched);
    return info.kind === 'internship' || /^INT$/i.test(mt) || /intern/i.test(sched);
  }
  /** Room + instructor + student-cohort conflicts if `row` used `days` (string or array) and optional b/e (else the row's times). */
  function placementConflicts(model, row, days, b, e, settings) {
    var base = meetingOf(model, row);
    var cand = { days: typeof days === 'string' ? daysOf(days) : (days || []).slice(), b: b != null ? b : base.b, e: e != null ? e : base.e, sd: base.sd, ed: base.ed, roomKey: base.roomKey, instKey: base.instKey, exceptId: row && row.id, courseKey: courseKeyOfRow(model, row), cohort: cohortOf(model, row, settings) };
    if (cand.b == null || cand.e == null || !cand.days.length) return 0;
    var n = 0;
    (model.rows || []).forEach(function (other) {
      if (other === row || other.id === row.id) return;
      var m = meetingOf(model, other);
      if (!m.scheduled) return;
      if (!overlaps(cand, m)) return;
      if (cand.roomKey && cand.roomKey === m.roomKey) n++;
      if (instKeysMatch(cand.instKey, m.instKey, cand.first, cand.last)) n++;
    });
    if (cand.cohort && !isInternshipRow(model, row) && !isOnlineOrTbaRow(model, row)) n += cohortHardCountForCandidate(model, cand, settings);
    var nm = rowInstructorNames(model, row);
    n += availabilityConflictN(settings, nm.first, nm.last, cand.b);
    return n;
  }
  function slotOccupancy(model, days, b, e, exceptId) {
    var cand = { days: typeof days === 'string' ? daysOf(days) : (days || []).slice(), b: b, e: e, sd: null, ed: null };
    var n = 0;
    (model.rows || []).forEach(function (other) {
      if (exceptId != null && other.id === exceptId) return;
      var m = meetingOf(model, other);
      if (m.scheduled && overlaps(cand, m)) n++;
    });
    return n;
  }
  function pickPattern(model, row, pats, settings) {
    var best = pats[0], bestN = 1e9, i, n;
    for (i = 0; i < pats.length; i++) {
      n = placementConflicts(model, row, pats[i], null, null, settings);
      if (n === 0) return pats[i];
      if (n < bestN) { bestN = n; best = pats[i]; }
    }
    return best;
  }
  function placeableBlank(model, row) {
    var m = meetingOf(model, row);
    return !m.scheduled && m.b == null && !isInternshipRow(model, row);
  }
  function placeableTimed(model, row) {
    var m = meetingOf(model, row);
    return !m.scheduled && m.b != null && m.e != null && !isInternshipRow(model, row);
  }
  function durationFor(model, row, ndays, opts) {
    opts = opts || {};
    var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), get(model, row, 'SCHEDULE_DESC'));
    var weeks = termWeeks(get(model, row, 'START_DATE'), get(model, row, 'END_DATE'), (opts.rules || SEAT_DEFAULTS).weeks);
    var req = seatTime(info, { rules: opts.rules, weeks: weeks, share: 1, days: ndays || 2 });
    if (req.exempt || !req.perMeeting) return opts.defaultDuration || 90;
    return Math.max(20, Math.ceil(req.perMeeting / 5) * 5);
  }
  /**
   * Conflict-aware auto-placement.
   * opts: { anchors, snap, blank, defaultDuration, rules, settings }
   *  - timed classes (have start/end, no days): daytime → MWF then TR; evening → M,T,W,R.
   *  - if opts.blank, also spread classes with no times across daytime anchors (MWF/TR, seat-time length).
   * Internships / no-time TBA rows are left in the tray. Mutates the model. Returns {placed, internships, blank, already}.
   */
  function autoPlace(model, opts) {
    opts = opts || {};
    var anchors = (opts.anchors && opts.anchors.length) ? opts.anchors : parseAnchorList(DEFAULT_ANCHORS_TEXT);
    var dayAnchors = anchors.filter(function (a) { return a < EVENING_START; });
    var placed = 0, internships = 0, blank = 0, already = 0;
    if (opts.snap) {
      (model.rows || []).forEach(function (row) {
        var m = meetingOf(model, row);
        if (!needsAnchorSnap(m.b, anchors)) return;
        var s = snapTimes(m.b, m.e, anchors);
        set(model, row, 'BEGIN_TIME', toHHMM(s.b));
        if (s.e != null) set(model, row, 'END_TIME', toHHMM(s.e));
      });
    }
    (model.rows || []).forEach(function (row) {
      var m = meetingOf(model, row);
      if (isInternshipRow(model, row) && (m.b == null || m.e == null)) { internships++; return; }
      if (m.scheduled) { already++; return; }
      if (m.b == null || m.e == null) return;
      var nmT = rowInstructorNames(model, row);
      if (availabilityConflictN(opts.settings || opts, nmT.first, nmT.last, m.b)) return;
      var pat = (m.b >= EVENING_START) ? pickPattern(model, row, ['M', 'T', 'W', 'R'], opts.settings || opts) : pickPattern(model, row, ['MWF', 'TR'], opts.settings || opts);
      applyDays(model, row, pat);
      row.autoPlaced = true;
      placed++;
    });
    if (opts.blank) {
      var todo = (model.rows || []).filter(function (row) { return placeableBlank(model, row); });
      var patterns = ['MWF', 'TR'];
      todo.forEach(function (row, ci) {
        var i, k, a, pat, e, conf, occ, found = null, best = null, bestSc = 1e9, sc, dur;
        if (!dayAnchors.length) return;
        var list = [];
        for (k = 0; k < dayAnchors.length; k++) {
          a = dayAnchors[(Math.floor(ci / 2) + k) % dayAnchors.length];
          list.push({ a: a, pat: patterns[ci % 2] });
          list.push({ a: a, pat: patterns[(ci + 1) % 2] });
        }
        var nmB = rowInstructorNames(model, row);
        for (i = 0; i < list.length; i++) {
          a = list[i].a; pat = list[i].pat;
          if (availabilityConflictN(opts.settings || opts, nmB.first, nmB.last, a)) continue;
          dur = durationFor(model, row, daysOf(pat).length, opts);
          e = Math.min(a + dur, 24 * 60 - 1);
          conf = placementConflicts(model, row, pat, a, e, opts.settings || opts);
          occ = slotOccupancy(model, pat, a, e, row.id);
          sc = conf * 1000 + occ * 10 + i;
          if (sc < bestSc) { bestSc = sc; best = { a: a, pat: pat, e: e }; }
          if (conf === 0 && occ === 0 && !found) found = { a: a, pat: pat, e: e };
        }
        var pick = found || best; if (!pick) return;
        applyDays(model, row, pick.pat);
        set(model, row, 'BEGIN_TIME', toHHMM(pick.a));
        set(model, row, 'END_TIME', toHHMM(pick.e));
        row.autoPlaced = true;
        placed++; blank++;
      });
    }
    return { placed: placed, internships: internships, blank: blank, already: already };
  }

  /** Group unique sections by course code (SUBJECT + COURSE_NUMBER, or title if the code is blank).
   *  A second meeting row that shares a non-empty CRN is not counted as a second class.
   *  Returns { courses: [{key, code, title, count, scheduled, unscheduled, totalSeats, campuses, instructors}], totalSections, totalCourses }. */
  function courseCounts(model) {
    var map = {}, list = [], seen = {};
    (model && model.rows ? model.rows : []).forEach(function (row) {
      var subj = String(get(model, row, 'SUBJECT') || '').trim().toUpperCase();
      var num = String(get(model, row, 'COURSE_NUMBER') || '').trim();
      var title = String(get(model, row, 'TITLE_SHORT_DESC') || '').trim();
      var code = (subj + ' ' + num).trim();
      var key = code || title || '(untitled)';
      var crn = String(get(model, row, 'COURSE_REFERENCE_NUMBER') || '').trim();
      var dedupe = crn ? (key + '#' + crn) : (key + '#row' + row.id);
      var e = map[key];
      if (!e) {
        e = map[key] = { key: key, code: code || key, title: title, count: 0, scheduled: 0, unscheduled: 0, totalSeats: 0, campuses: {}, instructors: {} };
        list.push(e);
      }
      if (title && title.length > (e.title || '').length) e.title = title;
      var m = meetingOf(model, row);
      if (seen[dedupe]) {
        if (m.scheduled && seen[dedupe] === 'unscheduled') {
          seen[dedupe] = 'scheduled';
          e.scheduled++;
          e.unscheduled = Math.max(0, e.unscheduled - 1);
        }
        return;
      }
      seen[dedupe] = m.scheduled ? 'scheduled' : 'unscheduled';
      e.count++;
      if (m.scheduled) e.scheduled++; else e.unscheduled++;
      var seats = parseFloat(get(model, row, 'MAXIMUM_ENROLLMENT'));
      if (isFinite(seats) && seats > 0) e.totalSeats += seats;
      var camp = String(get(model, row, 'CAMPUS_DESC') || '').trim();
      if (camp) e.campuses[camp] = (e.campuses[camp] || 0) + 1;
      var first = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim();
      var last = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim();
      var iname = (first + ' ' + last).trim();
      if (iname) e.instructors[iname] = (e.instructors[iname] || 0) + 1;
    });
    list.sort(function (a, b) { return a.code.localeCompare(b.code, undefined, { numeric: true }); });
    var totalSections = 0;
    list.forEach(function (e) { totalSections += e.count; });
    return { courses: list, totalSections: totalSections, totalCourses: list.length };
  }
  function shortCampusName(s) {
    return String(s || '').replace(/^OSUIT[-\s]*/i, '').trim() || String(s || '');
  }
  function shortInstructorLabel(full, allNames) {
    var parts = String(full || '').trim().split(/\s+/);
    var last = parts[parts.length - 1] || '', first = parts[0] || '';
    var same = 0;
    (allNames || []).forEach(function (n) {
      var p = String(n || '').trim().split(/\s+/);
      if ((p[p.length - 1] || '').toLowerCase() === last.toLowerCase()) same++;
    });
    if (same > 1 && first) return first.charAt(0).toUpperCase() + '. ' + last;
    return last || full;
  }
  /** e.g. "ETDE 1363 Electronic Devices & Standards: 4 sections (3 Okmulgee, 1 Tulsa) · 40 max seats · Cullum (2), M. Williams (1), Cunningham (1)" */
  function formatCourseCountTip(e) {
    e = e || {};
    var title = (e.code + (e.title && e.title !== e.code ? ' ' + e.title : '')).trim() || 'Course';
    var campKeys = Object.keys(e.campuses || {}).sort(function (a, b) { return shortCampusName(a).localeCompare(shortCampusName(b)); });
    var campBits = campKeys.map(function (c) { return e.campuses[c] + ' ' + shortCampusName(c); });
    var names = Object.keys(e.instructors || {}).sort(function (a, b) {
      var la = a.split(/\s+/).pop().toLowerCase(), lb = b.split(/\s+/).pop().toLowerCase();
      return la === lb ? a.localeCompare(b) : la.localeCompare(lb);
    });
    var instBits = names.map(function (n) { return shortInstructorLabel(n, names) + ' (' + e.instructors[n] + ')'; });
    var s = title + ': ' + (e.count || 0) + ' section' + (e.count === 1 ? '' : 's');
    if (campBits.length) s += ' (' + campBits.join(', ') + ')';
    if (e.totalSeats) s += ' · ' + e.totalSeats + ' max seats';
    if (instBits.length) s += ' · ' + instBits.join(', ');
    if (e.unscheduled) s += ' · ' + e.unscheduled + ' unscheduled';
    return s;
  }


  /** Built-in catalog as a sortable array of {key,subj,num,title,cr,lec,lab,kind,split}. */
  function splitTag(info) {
    if (!info || info.cr == null) return '';
    if (info.kind === 'internship' || info.isInternship) return info.cr + ' cr · intern';
    var s = info.cr + ' cr';
    if (info.lec || info.lab) s += ' · ' + (info.lec ? info.lec + 'L' : '') + (info.lec && info.lab ? '/' : '') + (info.lab ? info.lab + 'Lab' : '');
    return s;
  }
  function catalogList() {
    return Object.keys(CATALOG).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }).map(function (k) {
      var i = k.indexOf(' '), subj = i < 0 ? k : k.slice(0, i), num = i < 0 ? '' : k.slice(i + 1);
      var info = catalogInfo(subj, num);
      return { key: k, subj: subj, num: num, title: info.title, cr: info.cr, lec: info.lec, lab: info.lab, kind: info.kind, split: splitTag(info) };
    });
  }
  /** INSTRUCTION_METHOD_DESC from a 0–100 face-to-face percent. */
  function methodFromShare(pct) {
    pct = +pct;
    if (!isFinite(pct) || pct <= 0) return 'Online';
    if (pct >= 100) return 'Traditional';
    return 'Blended';
  }
  /** Compute the required end time for a start + days/week + catalog hours + delivery share. */
  function calcSeatEnd(start, ndays, info, opts) {
    opts = opts || {};
    var rules = Object.assign({}, SEAT_DEFAULTS, opts.rules || {});
    var weeks = opts.weeks || (opts.sd || opts.ed ? termWeeks(opts.sd, opts.ed, rules.weeks) : rules.weeks);
    var share = opts.share != null ? opts.share : 1;
    var req = seatTime(info, { rules: rules, weeks: weeks, share: share, days: ndays });
    if (req.exempt || start == null || !ndays) {
      return { end: null, weekly: req.weekly, perMeeting: req.perMeeting, duration: null, exempt: !!req.exempt, why: req.why || '', share: share, weeks: weeks };
    }
    var end = endForSeat(start, ndays, req.weekly);
    return { end: end, weekly: req.weekly, perMeeting: req.perMeeting, duration: end != null ? end - start : null, exempt: false, why: '', share: share, weeks: weeks };
  }
  /** Blank every COURSE_REFERENCE_NUMBER. Returns how many were cleared. Second meetings stay as separate rows (they now have a blank CRN and are distinguished by internal id). */
  function clearCrns(model) {
    var n = 0;
    (model && model.rows ? model.rows : []).forEach(function (row) {
      if (String(get(model, row, 'COURSE_REFERENCE_NUMBER') || '').trim()) {
        set(model, row, 'COURSE_REFERENCE_NUMBER', '');
        n++;
      }
    });
    return n;
  }


  // ---------- Ask Schedule: offline plain-English scheduling assistant ----------
  var DEFAULT_DEPT_INSTRUCTORS = [
    { first: 'Amanda', last: 'Cullum' },
    { first: 'Carlos', last: 'Ize' },
    { first: 'Matthew', last: 'Williams' },
    { first: 'Michael', last: 'Williams' },
    { first: 'Darrel', last: 'Cunningham' }
  ];
  var COURSE_ALIASES = [
    { re: /\bfiber\s*optics?\b|\bfibre\s*optics?\b/, key: 'ETDE 2183' },
    { re: /\baas\b.{0,24}\bintern|\bintern(?:ship)?\b.{0,24}\baas\b/, key: 'ETDE 2809' },
    { re: /\bbt\b.{0,24}\bintern|\binstrumentation internship\b|\bintern(?:ship)?\b.{0,24}\bbt\b/, key: 'ETDE 4112' },
    { re: /\belectronic devices\b/, key: 'ETDE 1363' },
    { re: /\bplc applications\b/, key: 'ETDE 3143' },
    { re: /\bintro(duction)? to plcs?\b|\bplcs?\b/, key: 'ETDE 2113' },
    { re: /\bcapstone\b/, key: 'ETDE 4813' },
    { re: /\bmotors?\b|\bmotors?\s*(and|&)?\s*controls?\b/, key: 'ETDE 1343' },
    { re: /\bac\s*\/?\s*dc(?:\s*circuits?)?\s*ii\b|\bcircuits?\s*ii\b/, key: 'ETDE 1293' },
    { re: /\bac\s*\/?\s*dc(?:\s*circuits?)?\s*i\b|\bac\s*\/?\s*dc\b|\bcircuits?\s*i\b/, key: 'ETDE 1283' },
    { re: /\binternship\b/, key: 'ETDE 4112' },
    { re: /\bhydraulics?\b|\bpneumatics?\b/, key: 'ETDE 2253' },
    { re: /\bdigital systems\b|\bmicrocontrollers?\b/, key: 'ETDE 1373' },
    { re: /\belectronic devices\b/, key: 'ETDE 1363' },
    { re: /\binstrumentation technology\b|\bintro(duction)? to instrumentation\b/, key: 'ETDE 1003' },
    { re: /\bprocess measurement\b/, key: 'ETDE 4133' },
    { re: /\bindustrial networks\b/, key: 'ETDE 3223' },
    { re: /\bproject management\b/, key: 'ETDE 3213' },
    { re: /\bheat transfer\b|\bfluid mechanics\b/, key: 'ETDE 3313' },
    { re: /\bprogramming for instrumentation\b/, key: 'ETDE 3513' },
    { re: /\belectrical power\b/, key: 'ETDE 2223' },
    { re: /\belectronic control\b/, key: 'ETDE 2273' },
    { re: /\bprocess management\b/, key: 'ETDE 4313' },
    { re: /\binstrumentation\b/, key: 'ETDE 2133' }
  ];
  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function askNorm(s) {
    return String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/&/g, ' and ').replace(/[^a-z0-9:%]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function instKeyOf(first, last) {
    first = String(first || '').trim(); last = String(last || '').trim();
    return (last || first) ? 'nm:' + (last + '|' + first).toLowerCase() : '';
  }
  function parseInstKey(k) {
    k = String(k || '');
    if (k.indexOf('nm:') !== 0) return null;
    var parts = k.slice(3).split('|');
    return { last: parts[0] || '', first: parts.slice(1).join('|') || '' };
  }
  /** Same person even when one record has only a first name and another has a last name too (e.g. Matthew vs Matthew Williams). */
  function instKeysMatch(aKey, bKey, aFirst, aLast) {
    if (aKey && bKey && aKey === bKey) return true;
    var a = parseInstKey(aKey);
    if (!a) a = { first: String(aFirst || '').trim().toLowerCase(), last: String(aLast || '').trim().toLowerCase() };
    var b = parseInstKey(bKey);
    if (!a || !b) return false;
    if (a.first && b.first && a.first === b.first && (!a.last || !b.last || a.last === b.last)) return true;
    return false;
  }
  function preferScheduledInstructor(model, inst) {
    if (!inst || !model) return inst;
    var first = askNorm(inst.first), last = askNorm(inst.last), found = null;
    (model.rows || []).forEach(function (row) {
      var n = instructorNameOf(model, row);
      if (!first || askNorm(n.first) !== first) return;
      if (last && n.last && askNorm(n.last) !== last) return;
      if (!found || (n.last && !found.last)) found = n;
    });
    return found || inst;
  }
  function roomKeyOf(bld, room) {
    bld = String(bld || '').trim(); room = String(room || '').trim();
    if (!room || /^(online|tba|web|n\/?a)$/i.test(room)) return '';
    return (bld + '|' + room).toUpperCase();
  }
  function knownInstructors(model, extras) {
    var map = {};
    function add(f, l) {
      f = String(f || '').trim(); l = String(l || '').trim();
      if (!f && !l) return;
      var k = (l + '|' + f).toLowerCase();
      if (!map[k]) map[k] = { key: k, first: f, last: l, instKey: instKeyOf(f, l), label: (f + ' ' + l).trim() };
    }
    DEFAULT_DEPT_INSTRUCTORS.forEach(function (p) { add(p.first, p.last); });
    (extras || []).forEach(function (p) { add(p.first, p.last); });
    (model && model.rows ? model.rows : []).forEach(function (row) {
      add(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME'));
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function matchInstructors(q, model, extras) {
    var nq = askNorm(q), people = knownInstructors(model, extras), hits = [];
    function nameMatches(name) {
      return new RegExp('\\b' + escapeRe(name) + '(?:s)?\\b').test(nq);
    }
    people.forEach(function (p) {
      var full = askNorm(p.label), first = askNorm(p.first), last = askNorm(p.last), score = 0;
      if (full && nq.indexOf(full) >= 0) score = 100;
      else if (first && last && nameMatches(first) && nameMatches(last)) score = 90;
      else if (first && first.length > 2 && nameMatches(first)) score = 70;
      else if (last && last.length > 2 && nameMatches(last)) score = 50;
      if (score) hits.push({ score: score, first: p.first, last: p.last, instKey: p.instKey, label: p.label, key: p.key });
    });
    hits.sort(function (a, b) { return b.score - a.score || a.label.localeCompare(b.label); });
    if (!hits.length) return [];
    return hits.filter(function (h) { return h.score === hits[0].score; });
  }
  function allCourses(model) {
    var list = catalogList().slice(), seen = {};
    list.forEach(function (c) { seen[c.key] = 1; });
    (model && model.rows ? model.rows : []).forEach(function (row) {
      var k = courseKey(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'));
      if (!k || seen[k]) return;
      seen[k] = 1;
      var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), get(model, row, 'SCHEDULE_DESC'));
      list.push({ key: k, subj: get(model, row, 'SUBJECT'), num: get(model, row, 'COURSE_NUMBER'), title: get(model, row, 'TITLE_SHORT_DESC') || info.title, cr: info.cr, lec: info.lec, lab: info.lab, kind: info.kind, split: splitTag(info) });
    });
    return list;
  }
  function matchCourses(q, model) {
    var nq = askNorm(q), hits = [], i;
    for (i = 0; i < COURSE_ALIASES.length; i++) {
      if (COURSE_ALIASES[i].re.test(nq)) {
        var parts = COURSE_ALIASES[i].key.split(' '), info = catalogInfo(parts[0], parts.slice(1).join(' '));
        hits.push({ score: 100, key: COURSE_ALIASES[i].key, subj: parts[0], num: parts.slice(1).join(' '), title: info.title, info: info });
        break;
      }
    }
    var cm = nq.match(/\b([a-z]{2,5})\s*(\d{4})\b/);
    if (cm) {
      var key = courseKey(cm[1], cm[2]), info2 = catalogInfo(cm[1], cm[2]);
      hits.push({ score: 110, key: key, subj: cm[1].toUpperCase(), num: cm[2], title: info2.title, info: info2 });
    }
    allCourses(model).forEach(function (c) {
      var blob = askNorm(c.key + ' ' + (c.title || ''));
      var score = 0;
      if (nq.indexOf(askNorm(c.key)) >= 0) score = 95;
      else if (c.title && nq.indexOf(askNorm(c.title)) >= 0) score = 90;
      else {
        var words = askNorm(c.title).split(' ').filter(function (w) { return w.length > 3; });
        var hit = words.filter(function (w) { return nq.indexOf(w) >= 0; });
        if (words.length && hit.length === words.length) score = 80;
        else if (hit.length >= 2) score = 60;
      }
      if (score) hits.push({ score: score, key: c.key, subj: c.subj, num: c.num, title: c.title, info: catalogInfo(c.subj, c.num) });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    var seen = {}, out = [];
    hits.forEach(function (h) { if (!seen[h.key]) { seen[h.key] = 1; out.push(h); } });
    return out;
  }
  function extractCohortFromQuestion(q, settings, model) {
    q = askNorm(q);
    var best = '', i, name, nl, list = cohortNameList(settings, model);
    for (i = 0; i < list.length; i++) {
      name = list[i];
      nl = askNorm(name);
      if (nl && q.indexOf(nl) >= 0 && nl.length > best.length) best = name;
    }
    if (best) return best;
    var m = q.match(/\bsemesters?\s*([1-9])\b/);
    if (!m) return '';
    for (i = 0; i < list.length; i++) {
      if (new RegExp('^semester\\s*' + m[1] + '\\b').test(askNorm(list[i]))) return list[i];
    }
    return officialCohortName(m[1]);
  }

  function copySectionTemplateFields(model, row) {
    var fields = {}, keys = [
      'COLLEGE', 'ACADEMIC_PERIOD', 'SUBJECT', 'COURSE_NUMBER', 'TITLE_SHORT_DESC', 'STATUS_DESC',
      'CAMPUS_DESC', 'SCHEDULE_DESC', 'INSTRUCTION_METHOD_DESC', 'SUB_ACADEMIC_PERIOD', 'SUB_ACADEMIC_PERIOD_DESC',
      'MAXIMUM_ENROLLMENT', 'MEETING_TYPE', 'START_DATE', 'END_DATE', 'BUILDING',
      'MAJOR_RESTRICTION', 'MAJOR', 'SPECIAL_PERMISSION'
    ];
    keys.forEach(function (k) {
      if (hasCol(model, k)) fields[k] = get(model, row, k);
    });
    fields.COURSE_REFERENCE_NUMBER = '';
    fields.PERCENTAGE_OF_RESPONSIBILITY = 100;
    return fields;
  }
  function templateFieldsForCourse(model, settings, key) {
    var parts = String(key || '').split(/\s+/), subj = parts[0] || '', num = parts.slice(1).join(' ');
    var info = catalogInfo(subj, num);
    var best = null, bestScore = -1;
    (model && model.rows ? model.rows : []).forEach(function (row) {
      if (courseKeyOfRow(model, row) !== key) return;
      var m = meetingOf(model, row);
      var online = isOnlineRow(model, row, { rules: (settings && settings.seat) || {} });
      var intern = isInternshipRow(model, row);
      var score = 0;
      if (m.scheduled) score += 4;
      if (m.b != null && !isEveningStart(m.b)) score += 3;
      if (!online && !intern) score += 2;
      if (score > bestScore) { best = row; bestScore = score; }
    });
    if (best) return { fields: copySectionTemplateFields(model, best), sourceId: best.id, info: info, subj: subj, num: num, title: String(get(model, best, 'TITLE_SHORT_DESC') || (info && info.title) || '').trim() };
    return {
      fields: {
        SUBJECT: subj, COURSE_NUMBER: num, TITLE_SHORT_DESC: (info && info.title) || '',
        COURSE_REFERENCE_NUMBER: '', PERCENTAGE_OF_RESPONSIBILITY: 100
      },
      sourceId: null, info: info, subj: subj, num: num, title: (info && info.title) || ''
    };
  }
  function instructorsOnSchedule(model, extras) {
    var map = {};
    function add(f, l) {
      f = String(f || '').trim(); l = String(l || '').trim();
      if (!f && !l) return;
      var k = (l + '|' + f).toLowerCase();
      if (!map[k]) map[k] = { key: k, first: f, last: l, instKey: instKeyOf(f, l), label: (f + ' ' + l).trim() };
    }
    (model && model.rows ? model.rows : []).forEach(function (row) {
      add(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME'));
    });
    (extras || []).forEach(function (p) { add(p.first, p.last); });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  /** Prefer people who already teach this course, then the lowest teaching hours / most room under target. */
  function rankedInstructorsForCourse(model, settings, courseKey, extras, rules) {
    rules = Object.assign({}, SEAT_DEFAULTS, rules || (settings && settings.seat) || {});
    var teaches = {};
    (model && model.rows ? model.rows : []).forEach(function (row) {
      if (courseKeyOfRow(model, row) !== courseKey) return;
      var f = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim();
      var l = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim();
      if (!f && !l) return;
      var k = (l + '|' + f).toLowerCase();
      teaches[k] = (teaches[k] || 0) + 1;
    });
    var people = instructorsOnSchedule(model, extras);
    if (!people.length) people = knownInstructors(model, extras);
    var tot = instructorTotals(model, { rules: rules });
    var target = rules.target || 15;
    people = people.slice().sort(function (a, b) {
      var ta = teaches[a.key] || 0, tb = teaches[b.key] || 0;
      if (ta !== tb) return tb - ta;
      var ha = (tot[a.key] && tot[a.key].hours) || 0, hb = (tot[b.key] && tot[b.key].hours) || 0;
      if (ha !== hb) return ha - hb;
      var ra = target - ha, rb = target - hb;
      if (ra !== rb) return rb - ra;
      return a.label.localeCompare(b.label);
    });
    return people;
  }
  function bestPlacementForInstructor(model, settings, course, inst, opts) {
    opts = opts || {};
    var placements = findPlacements(model, {
      key: course.key || course.subj + ' ' + course.num, subj: course.subj, num: course.num, info: course.info,
      first: inst.first, last: inst.last, timeOfDay: opts.timeOfDay || '',
      anchors: opts.anchors, rules: opts.rules || (settings && settings.seat) || {},
      settings: settings, cohort: course.cohort || opts.cohort || '', share: 1,
      strictCohort: opts.strictCohort !== false, exceptId: opts.exceptId,
      pattern: opts.pattern || '', start: opts.start, building: opts.building, room: opts.room
    });
    var open = placements.filter(function (p) { return p.conflicts === 0; });
    return (open.length ? open : [])[0] || null;
  }
  function planOneNewSection(model, settings, course, opts) {
    opts = opts || {};
    var rules = Object.assign({}, SEAT_DEFAULTS, opts.rules || (settings && settings.seat) || {});
    var tmpl = templateFieldsForCourse(model, settings, course.key);
    var people = rankedInstructorsForCourse(model, settings, course.key, opts.instructors, rules);
    var i, inst, fit, planned = {
      key: course.key, subj: tmpl.subj, num: tmpl.num, title: tmpl.title || course.title || '',
      fields: tmpl.fields, sourceId: tmpl.sourceId, placed: false, first: '', last: '', instructor: ''
    };
    for (i = 0; i < people.length; i++) {
      inst = people[i];
      fit = bestPlacementForInstructor(model, settings, {
        key: course.key, subj: tmpl.subj, num: tmpl.num, info: tmpl.info, cohort: (course.sizedCohorts && course.sizedCohorts[0]) || (course.cohorts && course.cohorts[0]) || ''
      }, inst, { anchors: opts.anchors, rules: rules });
      if (fit) {
        planned.placed = true;
        planned.first = inst.first; planned.last = inst.last; planned.instructor = inst.label;
        planned.days = fit.days; planned.start = fit.start; planned.end = fit.end;
        planned.beginHHMM = toHHMM(fit.start); planned.endHHMM = toHHMM(fit.end);
        planned.building = fit.building; planned.room = fit.room;
        planned.loadBefore = fit.loadBefore; planned.loadAfter = fit.loadAfter; planned.addLoad = fit.addLoad;
        planned.action = fit.action;
        planned.label = course.key + (planned.title ? ' ' + planned.title : '') + ' · ' + inst.label + ' · ' + formatSlot(fit);
        return planned;
      }
    }
    inst = people[0] || null;
    if (inst) { planned.first = inst.first; planned.last = inst.last; planned.instructor = inst.label; }
    planned.label = course.key + (planned.title ? ' ' + planned.title : '') + (inst ? ' · ' + inst.label : '') + ' (to place)';
    return planned;
  }
  function applyPlannedSection(model, planned) {
    var fields = Object.assign({}, planned.fields || {}, {
      SUBJECT: planned.subj, COURSE_NUMBER: planned.num,
      TITLE_SHORT_DESC: planned.title || (planned.fields && planned.fields.TITLE_SHORT_DESC) || '',
      COURSE_REFERENCE_NUMBER: '',
      PRIMARY_INSTRUCTOR_FIRST_NAME: planned.first || '',
      PRIMARY_INSTRUCTOR_LAST_NAME: planned.last || '',
      PERCENTAGE_OF_RESPONSIBILITY: 100
    });
    if (planned.beginHHMM) fields.BEGIN_TIME = planned.beginHHMM;
    if (planned.endHHMM) fields.END_TIME = planned.endHHMM;
    if (planned.building) fields.BUILDING = planned.building;
    if (planned.room) fields.ROOM = planned.room;
    var res = addRow(model, fields);
    if (planned.days) applyDays(model, res.row, planned.days);
    planned.id = res.row.id;
    return res.row;
  }
  /** Plan both sides: trim extra latest daytime sections and add + place missing face-to-face sections. */
  function planCohortSync(model, settings, opts) {
    opts = opts || {};
    var trim = planCohortTrim(model, settings, opts);
    var clone = model ? JSON.parse(JSON.stringify(model)) : model;
    if (clone) applyCohortTrim(clone, trim);
    var needs = cohortSectionNeeds(clone || model, settings, opts);
    var add = [];
    (needs.courses || []).forEach(function (c) {
      if (!c.short) return;
      var n;
      for (n = 0; n < c.short; n++) {
        var planned = planOneNewSection(clone || model, settings, c, opts);
        add.push(planned);
        if (clone) applyPlannedSection(clone, planned);
      }
    });
    return {
      remove: trim.remove || [], add: add, skippedProtected: trim.skippedProtected || [],
      extras: trim.extras, shorts: needs.shorts, needs: needs,
      addedCount: add.length, removedCount: (trim.remove || []).length
    };
  }
  function applyCohortSync(model, plan, opts) {
    plan = plan || planCohortSync(model, (opts && opts.settings) || {}, opts);
    var trim = applyCohortTrim(model, plan);
    var added = [];
    (plan.add || []).forEach(function (p) {
      var row = applyPlannedSection(model, p);
      added.push({ id: row.id, key: p.key, instructor: p.instructor, placed: !!p.placed, label: p.label, start: p.start, days: p.days });
    });
    return { ok: true, removed: trim.removed, ids: trim.ids, added: added, addedCount: added.length, removedCount: trim.removed, plan: plan };
  }
  function syncCohortSections(model, settings, opts) {
    opts = opts || {};
    var plan = planCohortSync(model, settings, opts);
    var applied = applyCohortSync(model, plan, opts);
    applied.plan = plan;
    return applied;
  }

  function rowByIdOf(model, id) {
    if (!model || id == null) return null;
    var n = +id;
    return (model.rows || []).find(function (r) { return r.id === id || r.id === n; }) || null;
  }
  function instructorNameOf(model, row) {
    var f = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim();
    var l = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim();
    return { first: f, last: l, instKey: instKeyOf(f, l), label: (f + ' ' + l).trim(), key: (l + '|' + f).toLowerCase() };
  }
  function askSectionSnapshot(model, row, settings) {
    if (!row) return null;
    var m = meetingOf(model, row);
    var inst = instructorNameOf(model, row);
    return {
      rowId: row.id,
      course: courseKey(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER')),
      subject: String(get(model, row, 'SUBJECT') || ''),
      number: String(get(model, row, 'COURSE_NUMBER') || ''),
      title: courseName(model, row),
      first: inst.first, last: inst.last, instructor: inst.label, instKey: inst.instKey,
      days: m.days.join(''), begin: m.b, end: m.e,
      startLabel: m.b != null ? fmt12(m.b) : '', endLabel: m.e != null ? fmt12(m.e) : '',
      building: m.bld || '', room: m.room || '',
      scheduled: !!m.scheduled,
      cohort: cohortOf(model, row, settings) || '',
      method: String(get(model, row, 'INSTRUCTION_METHOD_DESC') || '')
    };
  }
  function hoursOfTotals(tot, first, last) {
    var k = (String(last || '').trim() + '|' + String(first || '').trim()).toLowerCase();
    return (tot && tot[k] && tot[k].hours) ? tot[k].hours : 0;
  }
  function formatHoursDelta(before, after) {
    var keys = {}, bits = [];
    Object.keys(before || {}).forEach(function (k) { keys[k] = 1; });
    Object.keys(after || {}).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      var b = (before[k] && before[k].hours) || 0, a = (after[k] && after[k].hours) || 0;
      if (b === a) return;
      var e = after[k] || before[k] || {};
      var name = ((e.first || '') + ' ' + (e.last || '')).trim() || 'Instructor';
      bits.push(name + ' ' + b + 'h→' + a + 'h');
    });
    return bits.join(', ');
  }
  function formatAskActionConfirm(action, hoursText) {
    if (!action) return '';
    var label = action.label || ((action.subject && action.number) ? (action.subject + ' ' + action.number) : (action.course || 'section'));
    var who = ((action.first || '') + ' ' + (action.last || '')).trim();
    var body = '';
    if (action.type === 'reassign_section') body = 'Reassigned ' + label + (who ? ' → ' + who : '');
    else if (action.type === 'move_section' || action.type === 'update_section') body = 'Moved ' + label + (action.days ? ' to ' + action.days : '') + (action.begin != null ? ' ' + fmt12(action.begin) : '');
    else if (action.type === 'add_section') body = 'Added ' + label + (who ? ' for ' + who : '') + (action.days ? ' · ' + action.days : '') + (action.begin != null ? ' ' + fmt12(action.begin) : '');
    else if (action.type === 'delete_section') body = 'Removed ' + label;
    else if (action.type === 'toggle_hybrid') body = 'Updated delivery for ' + label;
    else return hoursText || '';
    return '✅ ' + body + (hoursText ? ' · ' + hoursText : '');
  }
  function extractSchedulerAction(text) {
    var raw = String(text || '');
    var m = raw.match(/```(?:scheduler-action|json)\s*([\s\S]*?)```/i);
    if (!m) {
      m = raw.match(/(\{[\s\S]*"type"\s*:\s*"(?:add_section|toggle_hybrid|delete_section|update_section|move_section|reassign_section|convert_mw|filter_cohort|assign_cohort)"[\s\S]*\})/);
    }
    if (!m) return { action: null, text: raw.trim() };
    var action = null;
    try { action = JSON.parse(m[1]); } catch (err) { action = null; }
    var visible = (raw.slice(0, m.index) + raw.slice(m.index + m[0].length)).replace(/\n{3,}/g, '\n\n').trim();
    return { action: action, text: visible };
  }
  function lastAskRowFromOpts(model, opts) {
    opts = opts || {};
    if (opts.lastAskSection && opts.lastAskSection.rowId != null) {
      var r0 = rowByIdOf(model, opts.lastAskSection.rowId);
      if (r0) return r0;
    }
    if (opts.lastAskRowId != null) return rowByIdOf(model, opts.lastAskRowId);
    return null;
  }
  function instructorsMentionedInHistory(opts, model, extras) {
    var hist = (opts && opts.askHistory) || [];
    var hits = [];
    for (var i = hist.length - 1; i >= 0; i--) {
      hits = matchInstructors(hist[i] && hist[i].text, model, extras);
      if (hits.length) return hits;
    }
    return [];
  }
  function possessiveInstructor(q, model, extras) {
    var nq = askNorm(q), people = knownInstructors(model, extras), hits = [];
    function nameMatches(name) {
      return new RegExp('\\b' + escapeRe(name) + '(?:s)?\\b').test(nq);
    }
    people.forEach(function (p) {
      var first = askNorm(p.first), last = askNorm(p.last), score = 0;
      if (first && first.length > 2 && new RegExp('\\b' + escapeRe(first) + ' s\\b').test(nq)) score = 80;
      else if (last && last.length > 2 && new RegExp('\\b' + escapeRe(last) + ' s\\b').test(nq)) score = 60;
      if (score) hits.push({ score: score, first: p.first, last: p.last, instKey: p.instKey, label: p.label, key: p.key });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    return hits[0] || null;
  }
  function instructorsForReassign(question, model, extras, opts) {
    var q = askNorm(question);
    var toM = q.match(/\bto\s+(.+)$/);
    var toQ = toM ? String(toM[1] || '').replace(/\b(his|her|their)(?: schedule)?\b/g, '').trim() : '';
    var to = toQ ? matchInstructors(toQ, model, extras) : [];
    if (!to.length && (/\b(his|her|their)\b/.test(q) || !toM)) to = instructorsMentionedInHistory(opts, model, extras);
    if (!to.length) to = matchInstructors(q, model, extras);
    var beforeTo = toM ? q.slice(0, toM.index) : q;
    var fromPoss = possessiveInstructor(question, model, extras) || possessiveInstructor(beforeTo, model, extras);
    var from = fromPoss ? [fromPoss] : matchInstructors(beforeTo, model, extras);
    if (to[0]) {
      to[0] = preferScheduledInstructor(model, to[0]);
      from = from.filter(function (p) { return !instKeysMatch(p.instKey, to[0].instKey, p.first, p.last); });
      if (to.length > 1 && !toM) {
        // "give it to matthew" should not treat a second same-score name as the source
        to = [to[0]];
      }
    }
    if (from[0]) from[0] = preferScheduledInstructor(model, from[0]);
    return { to: to[0] || null, from: from[0] || null, toList: to, fromList: from };
  }
  function isReassignAsk(q) {
    q = askNorm(q);
    if (/\b(which\s*ever|whichever|whatever)\b/.test(q) && /\bfit/.test(q)) return true;
    if (/\b(give|hand|reassign|re assign|transfer)\b/.test(q) && /\bto\b/.test(q)) return true;
    if (/\bswitch\b/.test(q) && /\bto\b/.test(q) && !/\bmwf\b/.test(q)) return true;
    if (/\bassign\b/.test(q) && /\bto\b/.test(q) && !/\bsemester\b|\bcohort\b/.test(q)) return true;
    if (/\bone of\b/.test(q) && /\b(class|section|course)/.test(q) && /\bto\b/.test(q)) return true;
    return false;
  }
  function applyMeetingFields(model, row, action) {
    if (!row || !action) return;
    if (action.days) applyDays(model, row, action.days);
    if (action.beginHHMM || action.begin != null) set(model, row, 'BEGIN_TIME', action.beginHHMM || toHHMM(action.begin));
    if (action.endHHMM || action.end != null) set(model, row, 'END_TIME', action.endHHMM || toHHMM(action.end));
    if (action.building != null && String(action.building).trim() !== '') set(model, row, 'BUILDING', action.building);
    if (action.room != null && String(action.room).trim() !== '') set(model, row, 'ROOM', action.room);
    if (action.method) set(model, row, 'INSTRUCTION_METHOD_DESC', action.method);
    if (action.first != null) set(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME', action.first);
    if (action.last != null) set(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME', action.last);
  }
  function candidateSlotConflicts(model, row, inst, settings) {
    var m = meetingOf(model, row);
    if (!m.scheduled) return { n: 0, inst: 0, room: 0, cohort: 0, avail: 0, unscheduled: true };
    var cand = {
      days: m.days.slice(), b: m.b, e: m.e, sd: m.sd, ed: m.ed,
      instKey: inst.instKey, roomKey: m.roomKey, first: inst.first, last: inst.last,
      courseKey: courseKeyOfRow(model, row), cohort: cohortOf(model, row, settings),
      exceptId: row.id
    };
    return slotConflicts(model, cand, settings);
  }
  function isEligibleAutoReassign(model, row, settings) {
    var prot = sectionIsProtectedFromTrim(model, row, settings || {});
    if (row.locked || prot.protected) return false;
    if (isInternshipRow(model, row) || isOnlineOrTbaRow(model, row) || isEveningMeeting(model, row)) return false;
    return true;
  }
  function planReassignForInstructor(model, settings, toInst, opts) {
    opts = opts || {};
    var rules = Object.assign({}, SEAT_DEFAULTS, opts.rules || (settings && settings.seat) || {});
    var lastRow = lastAskRowFromOpts(model, opts);
    var fitBest = !!opts.fitBest;
    var fromInst = opts.fromInst || null;
    var courseKeyStr = opts.courseKey || '';
    var rows = [];
    function addRowCand(row) {
      if (!row || rows.some(function (r) { return r.id === row.id; })) return;
      rows.push(row);
    }
    if (!fitBest && lastRow && !courseKeyStr && !fromInst) addRowCand(lastRow);
    if (courseKeyStr || fromInst) {
      findExistingSections(model, courseKeyStr, fromInst).forEach(addRowCand);
    }
    if (fitBest || (!rows.length && (fromInst || lastRow))) {
      if (lastRow && !fromInst) {
        var owner = instructorNameOf(model, lastRow);
        if (owner.instKey && (!toInst || owner.instKey !== toInst.instKey)) findExistingSections(model, '', owner).forEach(addRowCand);
      }
      if (!rows.length || fitBest) {
        var tot = instructorTotals(model, { rules: rules });
        var target = rules.target || 15;
        var people = knownInstructors(model, opts.instructors);
        var sources = fromInst ? [fromInst] : people.filter(function (p) {
          if (toInst && instKeysMatch(p.instKey, toInst.instKey, p.first, p.last)) return false;
          return tot[p.key] && tot[p.key].hours > target;
        }).sort(function (a, b) { return tot[b.key].hours - tot[a.key].hours; });
        sources.forEach(function (p) { findExistingSections(model, courseKeyStr, p).forEach(addRowCand); });
      }
    }
    if (!rows.length && lastRow) addRowCand(lastRow);
    var scored = [];
    rows.forEach(function (row) {
      if (row.locked) return;
      if (toInst) { var owner = instructorNameOf(model, row); if (instKeysMatch(owner.instKey, toInst.instKey, owner.first, owner.last)) return; }
      if ((fitBest || rows.length > 1) && !isEligibleAutoReassign(model, row, settings) && row !== lastRow) return;
      var same = candidateSlotConflicts(model, row, toInst, settings);
      var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'));
      var entry = { row: row, snap: askSectionSnapshot(model, row, settings), same: same, placement: null, moved: false, conflicts: same.n };
      if (same.n && (opts.autoPlace !== false)) {
        var place = bestPlacementForInstructor(model, settings, {
          key: courseKeyOfRow(model, row),
          subj: get(model, row, 'SUBJECT'),
          num: get(model, row, 'COURSE_NUMBER'),
          info: info,
          cohort: cohortOf(model, row, settings)
        }, toInst, { anchors: opts.anchors, rules: rules, exceptId: row.id });
        if (place && place.conflicts === 0) {
          entry.placement = place;
          entry.moved = true;
          entry.conflicts = 0;
        }
      }
      var preferLast = lastRow && row.id === lastRow.id ? 8 : 0;
      var sameBonus = (!entry.moved && entry.conflicts === 0) ? 20 : 0;
      var moveBonus = (entry.moved && entry.conflicts === 0) ? 10 : 0;
      entry.score = sameBonus + moveBonus + preferLast - (entry.conflicts * 50);
      scored.push(entry);
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    var best = scored.filter(function (e) { return e.conflicts === 0; })[0] || scored[0] || null;
    return { best: best, options: scored, to: toInst };
  }
  function buildReassignAction(model, entry, toInst, settings, rules) {
    var row = entry.row, snap = entry.snap || askSectionSnapshot(model, row, settings);
    var from = instructorNameOf(model, row);
    var days = snap.days, begin = snap.begin, end = snap.end, building = snap.building, room = snap.room;
    if (entry.moved && entry.placement) {
      days = entry.placement.days;
      begin = entry.placement.start;
      end = entry.placement.end;
      building = entry.placement.building;
      room = entry.placement.room;
    }
    var before = instructorTotals(model, { rules: rules });
    var add = loadHours(catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER')), get(model, row, 'PERCENTAGE_OF_RESPONSIBILITY'), rules);
    var fromBefore = hoursOfTotals(before, from.first, from.last);
    var toBefore = hoursOfTotals(before, toInst.first, toInst.last);
    return {
      type: 'reassign_section',
      rowId: row.id,
      course: snap.course, subject: snap.subject, number: snap.number, title: snap.title, label: snap.title || snap.course,
      first: toInst.first, last: toInst.last,
      fromFirst: from.first, fromLast: from.last, fromLabel: from.label,
      days: days, begin: begin, end: end, beginHHMM: begin != null ? toHHMM(begin) : '', endHHMM: end != null ? toHHMM(end) : '',
      building: building || '', room: room || '',
      moved: !!entry.moved, conflicts: entry.conflicts || 0,
      loadFromBefore: fromBefore, loadFromAfter: Math.round((fromBefore - add) * 100) / 100,
      loadToBefore: toBefore, loadToAfter: Math.round((toBefore + add) * 100) / 100
    };
  }

  function isCalendarAskAction(action) {
    return !!(action && /^(add_section|delete_section|toggle_hybrid|convert_mw|assign_cohort|filter_cohort|reassign_section|move_section|update_section)$/.test(action.type));
  }
  function askActionConflicts(action) {
    if (!action) return 1;
    if (action.conflicts == null || action.conflicts === '') return 0;
    return +action.conflicts || 0;
  }
  /** Prefer the Offline Smart Engine's structured calendar action even when an external AI also answered. */
  function mergeAskResult(offline, ai, opts) {
    opts = opts || {};
    var autoOn = opts.autoPlace !== false;
    if (!offline && !ai) return null;
    if (!ai) {
      if (offline && offline.action && askActionConflicts(offline.action) === 0 && (offline.autoApply || autoOn)) offline.autoApply = !!isCalendarAskAction(offline.action);
      return offline;
    }
    var out = Object.assign({}, ai);
    var local = offline && isCalendarAskAction(offline.action) && askActionConflicts(offline.action) === 0;
    if (local) {
      out.action = offline.action;
      out.options = (offline.options && offline.options.length) ? offline.options : (ai.options || []);
      out.intent = offline.intent || ai.intent;
      out.facts = offline.facts || ai.facts;
      out.autoApply = !!(offline.autoApply || autoOn);
      out.localAction = true;
      if (!String(out.answer || '').trim()) out.answer = offline.answer;
    } else if (!isCalendarAskAction(out.action) && offline && offline.action) {
      out.action = offline.action;
      out.options = offline.options || out.options;
      out.intent = offline.intent || out.intent;
      out.autoApply = !!(offline.autoApply || autoOn);
      out.localAction = true;
    }
    if (out.action && (out.action.conflicts == null || out.action.conflicts === '')) out.action.conflicts = 0;
    if (out.action && askActionConflicts(out.action) === 0 && (out.autoApply || autoOn) && isCalendarAskAction(out.action)) out.autoApply = true;
    return out;
  }
  function applyScheduleAction(model, action, opts) {
    opts = opts || {};
    action = action || {};
    if (action.type === 'add_section') {
      var fields = {
        SUBJECT: action.subject, COURSE_NUMBER: action.number, TITLE_SHORT_DESC: action.title || '',
        COURSE_REFERENCE_NUMBER: '', PERCENTAGE_OF_RESPONSIBILITY: 100,
        PRIMARY_INSTRUCTOR_FIRST_NAME: action.first || '', PRIMARY_INSTRUCTOR_LAST_NAME: action.last || '',
        BUILDING: action.building || '', ROOM: action.room || ''
      };
      if (action.beginHHMM) fields.BEGIN_TIME = action.beginHHMM;
      else if (action.begin != null) fields.BEGIN_TIME = toHHMM(action.begin);
      if (action.endHHMM) fields.END_TIME = action.endHHMM;
      else if (action.end != null) fields.END_TIME = toHHMM(action.end);
      var res = addRow(model, fields);
      if (action.days) applyDays(model, res.row, action.days);
      if (action.method) set(model, res.row, 'INSTRUCTION_METHOD_DESC', action.method);
      return { ok: true, type: action.type, id: res.row.id, row: res.row };
    }
    if (action.type === 'delete_section') {
      var id = action.rowId;
      if (id == null) return { ok: false, error: 'No section to remove.' };
      var row = rowByIdOf(model, id);
      if (opts.settings && row) {
        var prot = sectionIsProtectedFromTrim(model, row, opts.settings);
        if (prot.protected) return { ok: false, error: 'That section is protected (' + prot.reason + ') and was not removed.', protected: true };
      }
      var ok = removeRow(model, id);
      return { ok: ok, type: action.type, id: id };
    }
    if (action.type === 'reassign_section' || action.type === 'move_section' || action.type === 'update_section' || action.type === 'toggle_hybrid') {
      var mid = action.rowId;
      if (mid == null) return { ok: false, error: 'No section to update.' };
      var mrow = rowByIdOf(model, mid);
      if (!mrow) return { ok: false, error: 'That section is no longer on the schedule.' };
      if (action.type === 'toggle_hybrid') {
        var share = action.share != null ? +action.share : 0.5;
        set(model, mrow, 'INSTRUCTION_METHOD_DESC', action.method || methodFromShare(Math.round(share * 100)));
        var mt0 = meetingOf(model, mrow);
        if (mt0.b != null && mt0.days.length) {
          var se = calcSeatEnd(mt0.b, mt0.days.length, catalogInfo(get(model, mrow, 'SUBJECT'), get(model, mrow, 'COURSE_NUMBER')), { weeks: (opts.rules && opts.rules.weeks) || SEAT_DEFAULTS.weeks, share: share, rules: opts.rules || SEAT_DEFAULTS });
          if (se && se.end != null) set(model, mrow, 'END_TIME', toHHMM(se.end));
        }
        return { ok: true, type: action.type, id: mrow.id, row: mrow };
      }
      applyMeetingFields(model, mrow, action);
      return { ok: true, type: action.type, id: mrow.id, row: mrow, moved: !!action.moved };
    }
    return { ok: false, error: 'Unsupported action.' };
  }
  function pickDeletableSection(model, rows, settings) {
    var list = (rows || []).slice(), removable = [], protectedRows = [];
    list.forEach(function (row) {
      var prot = sectionIsProtectedFromTrim(model, row, settings || {});
      if (row.locked || prot.protected) protectedRows.push({ row: row, reason: row.locked ? 'locked section' : prot.reason });
      else removable.push(row);
    });
    removable.sort(function (a, b) {
      var ma = meetingOf(model, a), mb = meetingOf(model, b);
      var as = ma.b != null ? 1 : 0, bs = mb.b != null ? 1 : 0;
      if (as !== bs) return bs - as;
      if (as && mb.b !== ma.b) return mb.b - ma.b;
      return (b.id || 0) - (a.id || 0);
    });
    return { row: removable[0] || null, removable: removable, protectedRows: protectedRows };
  }


  function parseAsk(question, settings, model) {
    var raw = String(question || ''), q = askNorm(raw);
    var action = /\b(add|put|place|insert|create)\b/.test(q) || /\bschedule (?:a|an|the|this|it|another|one|more)\b/.test(q) || /\b(drop in)\b/.test(q);
    var change = /\b(make|move|remove|delete|switch|toggle|change|convert|turn)\b/.test(q);
    var findFit = /\b(where|fit|fits|will it fit|can it fit|available|open|when can|slot|suggest)\b/.test(q);
    var hybrid = /\b(hybrid|blended)\b/.test(q);
    var fullTime = /\b(full\s*time|in\s*person|face\s*to\s*face|traditional)\b/.test(q);
    var online = /\bonline\b/.test(q) && !hybrid;
    var pct = null, pm = q.match(/\b(\d{1,3})\s*%/);
    if (pm) pct = Math.max(0, Math.min(100, +pm[1]));
    var share = 1;
    if (online) share = 0;
    else if (hybrid) share = (pct != null ? pct : 50) / 100;
    else if (fullTime) share = 1;
    else if (pct != null && pct < 100) share = pct / 100;
    var pattern = null, timeOfDay = null, start = null;
    if (/\bmwf\b/.test(q) || /mondays?\b[\s,and]*wednesdays?\b[\s,and]*fridays?\b/.test(q)) pattern = 'MWF';
    else if (/\btr\b/.test(q) || /tues?days?\s*(and)?\s*thurs?days?/.test(q)) pattern = 'TR';
    else if (/\bmw\b/.test(q) || (/mondays?\s*(and)?\s*wednesdays?/.test(q) && !/fridays?\b/.test(q))) pattern = 'MW';
    else if (/\bfridays?\b|\b\bfri\b/.test(q)) pattern = 'F';
    else if (/\bthurs?days?\b|\bthu\b|\bthur\b/.test(q)) pattern = 'R';
    else if (/\bwednesdays?\b|\bwed\b/.test(q)) pattern = 'W';
    else if (/\btues?days?\b|\btue\b/.test(q)) pattern = 'T';
    else if (/\bmondays?\b|\bmon\b/.test(q)) pattern = 'M';
    if (/\bevening\b|\bnight\b|\bafter\s*5/.test(q)) timeOfDay = 'evening';
    else if (/\bmorning\b/.test(q)) timeOfDay = 'morning';
    else if (/\bafternoon\b/.test(q)) timeOfDay = 'afternoon';
    var tm = raw.match(/\b(\d{1,2}):(\d{2})\s*([ap]m?)?\b/i) || raw.match(/\b(\d{1,2})\s*([ap]m)\b/i);
    if (tm) {
      if (tm[3] || (tm[2] && /[ap]/i.test(tm[2]))) {
        var h = +tm[1], mi = /^\d{2}$/.test(tm[2]) ? +tm[2] : 0, ap = (tm[3] || tm[2] || '').charAt(0).toLowerCase();
        if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
        start = h * 60 + mi;
      } else start = parseTime(tm[0]);
    }
    var bld = '', room = '';
    var roomRe = /\b(?:(?:in|room)\s+)?([A-Za-z]{2,8})\s*[- ]?\s*(\d+[A-Za-z]?)\b/g, rm;
    while ((rm = roomRe.exec(raw))) {
      if (/^\s*:/.test(raw.slice(rm.index + rm[0].length))) continue; // "TR 9:15" is a time, not a room
      var maybeBld = rm[1].toUpperCase();
      if (/^(MW|TR|MWF|MTWR|MTWF|MON|TUE|WED|THU|FRI|SAT|SUN|AM|PM|FOR)$/.test(maybeBld)) continue;
      bld = maybeBld; room = rm[2].toUpperCase();
    }
    var askedCohort = extractCohortFromQuestion(q, settings, model);
    var itRef = /\b(it|that|this|the (?:class|section|one))\b/.test(q);
    var fitBest = /\b(which\s*ever|whichever|whatever)\b/.test(q) && /\bfit/.test(q);
    var putIt = /\bput\b/.test(q) && itRef && !!(bld || room || pattern || start != null) && !/\b(add|create|insert|schedule)\b/.test(q) && !/\bclass for\b/.test(q);
    var intent = 'unknown';
    if (/\b(convert|change|make|turn|flip|switch)\b/.test(q) && /\bmw\b/.test(q) && /\bmwf\b/.test(q) && !/\badd\b/.test(q) && !/\bclass for\b/.test(q) && !/\bcohort\b|\bsemester\b/.test(q)) intent = 'convert_mw';
    else if ((/\b(assign|set|map)\b/.test(q) || (/\bput\b/.test(q) && /\bto\b/.test(q))) && askedCohort && !/\bclass for\b/.test(q) && !/\bwhere\b|\bfit\b/.test(q)) intent = 'assign_cohort';
    else if (/\b(show|view|see|open|filter)\b/.test(q) && askedCohort && !action && !/\bclass for\b/.test(q)) intent = 'show_cohort';
    else if ((/\bstudent conflicts?\b|\bcohort conflicts?\b|\bstudent schedule\b/.test(q)) && !action) intent = 'conflicts';
    else if (/\bconflicts?\b/.test(q) && !action) intent = 'conflicts';
    else if (/\bseat\s*time\b|\bshort on minutes\b/.test(q)) intent = 'seat';
    else if (/\b(after 9|before 9|earliest start|can only work|availability rule)\b/.test(q) || (/\bcarlos\b/.test(q) && /\b(after|before|9|nine|work|available|availability)\b/.test(q))) intent = 'availability';
    else if (/\b(cohort size|headcount|students in|sections? needed|how many sections|auto-?trim|capped at|\d+\s+students)\b/.test(q) && !findFit) intent = 'cohort_size';
    else if (/\b(summary|overview)\b/.test(q)) intent = 'summary';
    else if (/\bintern(?:ship)?s?\b/.test(q) && /\b(hours?|load|counts?|counted|counting)\b/.test(q)) intent = 'intern_load';
    else if ((/\bhow many hours\b|\bhours does\b|\bteaching load\b|\bwho is over\b|\bwho has room\b|\bunder \d+\s*hours\b|\boverloaded\b|\bover 15\b/.test(q)) && !findFit) intent = 'load';
    else if (/\b(show|list|what('s| is))\b/.test(q) && /\bschedule\b/.test(q) && !/\bfiber|plc|class for\b/.test(q)) intent = 'schedule';
    else if (/\brooms? (are )?open\b|\bwhen is\b.*\bfree\b|\bfree in\b|\bopen(?:\s+at)?\b/.test(q) && !/\bwho has room\b/.test(q)) intent = 'rooms';
    else if ((hybrid || fullTime || online) && change && !action && !/\badd\b/.test(q) && !/\bclass for\b/.test(q)) intent = 'hybrid';
    else if ((/\bmove\b/.test(q) || putIt) && !/\b(add|create|insert)\b/.test(q)) intent = 'move';
    else if (/\b(remove|delete|drop)\b/.test(q) && !/\badd\b/.test(q) && !/\bdrop in\b/.test(q)) intent = 'delete';
    else if (isReassignAsk(q)) intent = 'reassign';
    else if (action || findFit || /\bneed a\b|\bneed an\b|\bclass for\b/.test(q)) intent = 'place';
    var autoApply = !!(action && intent === 'place') || intent === 'hybrid' || intent === 'move' || intent === 'delete' || intent === 'reassign' || intent === 'convert_mw' || intent === 'assign_cohort' || intent === 'show_cohort';
    return {
      raw: raw, q: q, intent: intent, autoApply: autoApply, action: action, findFit: findFit, change: change,
      hybrid: hybrid, fullTime: fullTime, online: online, share: share, pct: pct,
      pattern: pattern, timeOfDay: timeOfDay, start: start, building: bld, room: room, cohort: askedCohort,
      itRef: itRef, fitBest: fitBest
    };
  }
  function cohortOverlapCountForCandidate(model, cand, settings) {
    if (!cand || !cand.cohort || !cand.courseKey) return 0;
    var n = 0;
    (model && model.rows ? model.rows : []).forEach(function (other) {
      if (cand.exceptId != null && other.id === cand.exceptId) return;
      if (courseKeyOfRow(model, other) === cand.courseKey) return;
      if ((canonicalCohortName(cohortOf(model, other, settings)) || cohortOf(model, other, settings)) !== cand.cohort) return;
      if (isInternshipRow(model, other) || isOnlineOrTbaRow(model, other)) return;
      var m = meetingOf(model, other);
      if (!m.scheduled) return;
      if (overlaps(cand, m)) n++;
    });
    return n;
  }
  function slotConflicts(model, cand, settings) {
    var inst = 0, room = 0;
    (model && model.rows ? model.rows : []).forEach(function (other) {
      if (cand.exceptId != null && other.id === cand.exceptId) return;
      var m = meetingOf(model, other);
      if (!m.scheduled || !overlaps(cand, m)) return;
      if (instKeysMatch(cand.instKey, m.instKey, cand.first, cand.last)) inst++;
      if (cand.roomKey && cand.roomKey === m.roomKey) room++;
    });
    var cohort = 0, cohortOverlap = 0;
    if (cand.cohort && cand.courseKey) {
      cohortOverlap = cohortOverlapCountForCandidate(model, cand, settings);
      cohort = (cand.strictCohort || (settings && settings.strictCohort)) ? cohortOverlap : cohortHardCountForCandidate(model, cand, settings);
    }
    var avail = availabilityConflictN(settings, cand.first, cand.last, cand.b);
    return { inst: inst, room: room, cohort: cohort, cohortOverlap: cohortOverlap, avail: avail, n: inst + room + cohort + avail };
  }
  function knownRooms(model) {
    var map = {}, out = [];
    (model && model.rows ? model.rows : []).forEach(function (row) {
      var bld = String(get(model, row, 'BUILDING') || '').trim(), room = String(get(model, row, 'ROOM') || '').trim();
      var k = roomKeyOf(bld, room);
      if (!k || map[k]) return;
      map[k] = 1; out.push({ bld: bld, room: room, key: k });
    });
    return out;
  }
  function preferredRoomsFor(model, courseKeyStr) {
    var counts = {};
    (model && model.rows ? model.rows : []).forEach(function (row) {
      var k = courseKey(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'));
      var bld = String(get(model, row, 'BUILDING') || '').trim(), room = String(get(model, row, 'ROOM') || '').trim();
      var rk = roomKeyOf(bld, room); if (!rk) return;
      var w = (k === courseKeyStr) ? 5 : (/^ETDE\b/i.test(k) ? 1 : 0);
      if (w) counts[rk] = (counts[rk] || 0) + w;
    });
    return counts;
  }
  function loadOf(model, first, last, rules) {
    var k = (String(last || '').trim() + '|' + String(first || '').trim()).toLowerCase();
    var tot = instructorTotals(model, { rules: rules });
    return tot[k] ? tot[k].hours : 0;
  }
  function findPlacements(model, req) {
    req = req || {};
    var anchors = (req.anchors && req.anchors.length) ? req.anchors.slice() : parseAnchorList(DEFAULT_ANCHORS_TEXT);
    var rules = Object.assign({}, SEAT_DEFAULTS, req.rules || {});
    var info = req.info || catalogInfo(req.subj, req.num);
    var sd, ed, src = req.exceptId != null ? rowByIdOf(model, req.exceptId) :
      (model && model.rows || []).find(function (r) { return parseDate(get(model, r, 'START_DATE')) && parseDate(get(model, r, 'END_DATE')); });
    if (src) { sd = get(model, src, 'START_DATE'); ed = get(model, src, 'END_DATE'); }
    var weeks = termWeeks(sd, ed, rules.weeks);
    var share = req.share != null ? req.share : 1;
    var instKey = instKeyOf(req.first, req.last);
    var pats = req.pattern ? [req.pattern] : (req.timeOfDay === 'evening' ? ['M', 'T', 'W', 'R'] : ['MWF', 'TR']);
    var starts = anchors.slice();
    var earliest = earliestStartMin(instructorRuleFor(req.settings || req, req.first, req.last));
    if (req.timeOfDay === 'evening') {
      [EVENING_BLOCK_START].forEach(function (t) { if (starts.indexOf(t) < 0) starts.push(t); });
      starts = starts.filter(function (a) { return a >= EVENING_BLOCK_START; });
    } else if (req.timeOfDay === 'morning') starts = starts.filter(function (a) { return a < 12 * 60; });
    else if (req.timeOfDay === 'afternoon') starts = starts.filter(function (a) { return a >= 12 * 60 && a < EVENING_START; });
    else if (!req.pattern || 'MWTRF'.indexOf(req.pattern) >= 0) starts = starts.filter(function (a) { return a < EVENING_START; });
    if (req.start != null) starts = [req.start];
    if (earliest != null) starts = starts.filter(function (a) { return a >= earliest; });
    starts.sort(function (a, b) { return a - b; });
    var pref = preferredRoomsFor(model, req.key || courseKey(req.subj, req.num));
    var rooms = [];
    if (req.building || req.room) rooms = [{ bld: req.building || '', room: req.room || '', key: roomKeyOf(req.building, req.room) }];
    else {
      var used = knownRooms(model), seen = {};
      Object.keys(pref).sort(function (a, b) { return pref[b] - pref[a]; }).forEach(function (k) {
        var parts = k.split('|'); rooms.push({ bld: parts[0], room: parts[1] || '', key: k }); seen[k] = 1;
      });
      used.forEach(function (r) { if (!seen[r.key]) { rooms.push(r); seen[r.key] = 1; } });
      if (!rooms.length) rooms.push({ bld: '', room: '', key: '' });
    }
    var addLoad = loadHours(info, 100, rules);
    var loadBefore = loadOf(model, req.first, req.last, rules);
    var loadAfter = Math.round((loadBefore + addLoad) * 100) / 100;
    var placeSettings = req.settings || req;
    var placeKey = req.key || courseKey(req.subj, req.num);
    var placeCohort = normalizeCohortName(req.cohort) || normalizeCohortName((resolveCohortSettings(model, placeSettings).cohortMap || {})[placeKey] || '');
    var out = [];
    pats.forEach(function (pat) {
      var days = daysOf(pat), nd = days.length;
      var calc = calcSeatEnd(0, nd, info, { weeks: weeks, share: share, rules: rules, sd: sd, ed: ed });
      if (calc.exempt || !calc.duration) return;
      starts.forEach(function (st) {
        var en = isEveningStart(st) ? eveningEndFor(st, st + calc.duration) : clampMin(st + calc.duration);
        if (en <= st) return;
        rooms.forEach(function (rm) {
          var cand = { days: days, b: st, e: en, instKey: instKey, roomKey: rm.key, sd: parseDate(sd), ed: parseDate(ed), courseKey: placeKey, cohort: placeCohort, first: req.first || '', last: req.last || '', strictCohort: !!req.strictCohort, exceptId: req.exceptId };
          var cf = slotConflicts(model, cand, placeSettings);
          var score = 0;
          if (cf.n) score -= 1000 * cf.n;
          if (cf.cohortOverlap) score -= 80 * cf.cohortOverlap;
          score += (pref[rm.key] || 0) * 12;
          if (pat === 'MWF' || pat === 'TR') score += 20; else if (pat === 'MW') score += 8;
          if (st >= EVENING_START && req.timeOfDay !== 'evening') score -= 40;
          if (req.timeOfDay === 'evening' && st === EVENING_BLOCK_START && en === EVENING_BLOCK_END) score += 25;
          if (st === 9 * 60 + 15 || st === 9 * 60 + 25 || st === 10 * 60) score += 6;
          if (loadAfter > rules.overload) score -= 30; else if (loadAfter > rules.target) score -= 10; else score += 5;
          score -= st / 120;
          out.push({
            days: pat, start: st, end: en, duration: calc.duration, weekly: calc.weekly,
            building: rm.bld, room: rm.room, roomKey: rm.key,
            first: req.first || '', last: req.last || '', instructor: ((req.first || '') + ' ' + (req.last || '')).trim(),
            share: share, conflicts: cf.n, instConflicts: cf.inst, roomConflicts: cf.room, cohortConflicts: cf.cohort || 0, cohort: placeCohort,
            loadBefore: loadBefore, loadAfter: loadAfter, addLoad: addLoad, score: score,
            action: {
              type: 'add_section',
              subject: req.subj, number: req.num, title: (info && info.title) || '',
              first: req.first || '', last: req.last || '',
              days: pat, begin: st, end: en, beginHHMM: toHHMM(st), endHHMM: toHHMM(en),
              building: rm.bld, room: rm.room, share: share, cohort: placeCohort,
              method: methodFromShare(Math.round(share * 100)),
              conflicts: cf.n, loadBefore: loadBefore, loadAfter: loadAfter
            }
          });
        });
      });
    });
    out.sort(function (a, b) { return b.score - a.score || a.start - b.start; });
    var uniq = [], seenS = {};
    out.forEach(function (o) {
      var k = o.days + '|' + o.start + '|' + o.roomKey;
      if (seenS[k]) return; seenS[k] = 1; uniq.push(o);
    });
    return uniq;
  }
  function formatSlot(o) {
    return o.days + ' ' + fmt12(o.start) + '–' + fmt12(o.end) + (o.building || o.room ? ' in ' + (o.building ? o.building + ' ' : '') + (o.room || '') : ' (room unassigned)');
  }
  function findExistingSections(model, courseKeyStr, inst) {
    var out = [];
    (model && model.rows ? model.rows : []).forEach(function (row) {
      var k = courseKey(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'));
      if (courseKeyStr && k !== courseKeyStr) return;
      if (inst) {
        var f = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim();
        var l = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim();
        if (instKeyOf(f, l) !== inst.instKey && (askNorm(f + ' ' + l) !== askNorm(inst.label))) return;
      }
      out.push(row);
    });
    return out;
  }
  function answerLoad(model, parsed, insts, rules) {
    var tot = instructorTotals(model, { rules: rules }), target = (rules && rules.target) || 15, overload = (rules && rules.overload) || 18;
    var people = insts && insts.length === 1 ? insts : knownInstructors(model);
    if (/\bover\b|\boverload/.test(parsed.q)) {
      var over = people.map(function (p) { var e = tot[p.key]; return { label: p.label, hours: e ? e.hours : 0 }; }).filter(function (p) { return p.hours > target; });
      over.sort(function (a, b) { return b.hours - a.hours; });
      if (!over.length) return { answer: 'Nobody is over ' + target + ' teaching hours.', facts: { over: [] } };
      return { answer: over.map(function (p) { return p.label + ' has ' + p.hours + ' hours' + (p.hours > overload ? ' (overload)' : ' (over the ' + target + '-hour target)'); }).join('. ') + '.', facts: { over: over } };
    }
    if (/\bunder\b|\bhas room\b|\broom for\b|\banother class\b/.test(parsed.q)) {
      var under = people.map(function (p) { var e = tot[p.key]; return { label: p.label, hours: e ? e.hours : 0, room: target - (e ? e.hours : 0) }; }).filter(function (p) { return p.hours < target; });
      under.sort(function (a, b) { return a.hours - b.hours; });
      if (!under.length) return { answer: 'Everyone is already at or above the ' + target + '-hour target.', facts: { under: [] } };
      return { answer: under.map(function (p) { return p.label + ' has ' + p.hours + ' hours (' + (Math.round(p.room * 10) / 10) + ' under the ' + target + '-hour target)'; }).join('. ') + '.', facts: { under: under } };
    }
    if (insts && insts.length === 1) {
      var e = tot[insts[0].key], h = e ? e.hours : 0, n = e ? e.sections : 0;
      var br = e ? formatLoadBreakdown(e, rules) : 'no sections assigned';
      return { answer: insts[0].label + ' has ' + h + ' teaching hours' + (n ? ' across ' + n + ' section' + (n === 1 ? '' : 's') : '') + ' (target ' + target + '). ' + br + '.', facts: { hours: h, sections: n } };
    }
    var lines = people.map(function (p) { var e = tot[p.key]; return p.label + ': ' + (e ? e.hours : 0) + 'h'; });
    return { answer: 'Teaching hours (target ' + target + '): ' + lines.join('; ') + '.', facts: { lines: lines } };
  }
  function answerRooms(model, parsed, anchors) {
    var start = parsed.start != null ? parsed.start : null;
    var pat = parsed.pattern || 'TR';
    var days = daysOf(pat);
    var rooms = knownRooms(model);
    if (!rooms.length) return { answer: 'The loaded schedule has no named classrooms to check.', facts: { open: [] } };
    if (parsed.building || parsed.room) {
      var want = roomKeyOf(parsed.building, parsed.room);
      var rm = rooms.filter(function (r) { return r.key === want; });
      var label = (parsed.building ? parsed.building + ' ' : '') + (parsed.room || '');
      if (!rm.length) return { answer: label + ' is missing from the loaded schedule. I cannot verify its availability.', facts: { free: [], room: label } };
      var list = start != null ? [start] : (anchors && anchors.length ? anchors : parseAnchorList(DEFAULT_ANCHORS_TEXT)).filter(function (a) { return a < EVENING_START; });
      var free = [];
      list.forEach(function (st) {
        var en = st + 90;
        var cf = slotConflicts(model, { days: days, b: st, e: en, roomKey: want });
        if (!cf.room) free.push(pat + ' ' + fmt12(st));
      });
      return { answer: free.length ? label + ' is free on ' + pat + ' at: ' + free.join(', ') + '.' : label + ' has no open ' + pat + ' slots in the requested times (using a 90-minute window).', facts: { free: free, room: label } };
    }
    if (start == null) return { answer: 'Tell me a time, for example “What rooms are open TR 9:15?”', facts: {} };
    var open = [];
    rooms.forEach(function (r) {
      var cf = slotConflicts(model, { days: days, b: start, e: start + 90, roomKey: r.key });
      if (!cf.room) open.push((r.bld ? r.bld + ' ' : '') + r.room);
    });
    return { answer: open.length ? 'Rooms open ' + pat + ' ' + fmt12(start) + ' (90-minute window): ' + open.join(', ') + '.' : 'No known rooms are free at ' + pat + ' ' + fmt12(start) + '.', facts: { open: open, start: start, days: pat } };
  }
  function answerSchedule(model, inst) {
    var rows = (model && model.rows ? model.rows : []).filter(function (row) {
      var f = String(get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim();
      var l = String(get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim();
      return instKeyOf(f, l) === inst.instKey;
    });
    if (!rows.length) return { answer: inst.label + ' has no classes on this schedule yet.', facts: { rows: 0 } };
    var bits = rows.map(function (row) {
      var m = meetingOf(model, row);
      return courseName(model, row) + (m.scheduled ? ' ' + daysOf(m.days.join && m.days.join('') ? m.days.join('') : '') : '');
    });
    // fix bits
    bits = rows.map(function (row) {
      var m = meetingOf(model, row), pat = m.days.join('');
      return courseName(model, row) + ' — ' + (m.scheduled ? pat + ' ' + fmt12(m.b) + '–' + fmt12(m.e) : 'not scheduled') + ((m.bld || m.room) ? ' in ' + (m.bld + ' ' + m.room).trim() : '');
    });
    return { answer: inst.label + '’s classes: ' + bits.join('; ') + '.', facts: { count: rows.length } };
  }

  /**
   * Offline Smart Schedule Assistant.
   * opts: { anchors, rules, instructors, autoPlace }
   * Returns { intent, autoApply, answer, options, action, facts, engine: 'offline' }.
   */
  function askSchedule(model, question, opts) {
    opts = opts || {};
    var rules = Object.assign({}, SEAT_DEFAULTS, opts.rules || {});
    var parsed = parseAsk(question, opts.settings || opts, model);
    if (opts.autoPlace === false) parsed.autoApply = false;
    var insts = matchInstructors(question, model, opts.instructors);
    var courses = matchCourses(question, model);
    var course = courses[0] || null;
    var inst = insts.length === 1 ? insts[0] : null;
    var result = { intent: parsed.intent, autoApply: false, answer: '', options: [], action: null, facts: {}, engine: 'offline', parsed: { intent: parsed.intent, share: parsed.share, pattern: parsed.pattern, start: parsed.start } };

    if (parsed.intent === 'convert_mw') {
      var mwN = countMwSections(model);
      result.facts = { count: mwN };
      result.action = { type: 'convert_mw', count: mwN };
      if (mwN) {
        result.autoApply = true;
        result.answer = 'I can convert ' + mwN + ' Monday/Wednesday-only section' + (mwN === 1 ? '' : 's') + ' to MWF (Monday, Wednesday, and Friday) and recalculate the end times.';
      } else {
        result.answer = 'There are no Monday/Wednesday-only (MW) sections on this schedule. Daytime classes already use MWF or TR.';
      }
      return result;
    }

    if (parsed.intent === 'show_cohort') {
      var showC = parsed.cohort || '';
      result.intent = 'show_cohort';
      result.autoApply = !!showC;
      result.action = { type: 'filter_cohort', cohort: showC };
      result.facts = { cohort: showC };
      result.answer = showC ? ('Showing the ' + showC + ' student timetable — only classes in that cohort.') : 'Which cohort? Try “Show Semester 2 schedule.”';
      return result;
    }

    if (parsed.intent === 'assign_cohort') {
      var asC = parsed.cohort || '';
      var asCourse = (courses && courses[0]) || null;
      result.intent = 'assign_cohort';
      result.facts = { cohort: asC, course: asCourse ? asCourse.key : '' };
      if (!asC) { result.answer = 'Which cohort should I assign it to? Try “Assign ETDE 2183 to Semester 3.”'; return result; }
      if (!asCourse) { result.answer = 'Which course? Try “Assign ETDE 2183 to ' + asC + '.”'; return result; }
      result.autoApply = true;
      result.action = { type: 'assign_cohort', course: asCourse.key, subject: asCourse.subj, number: asCourse.num, cohort: asC, title: asCourse.title || '' };
      result.answer = 'I can assign ' + asCourse.key + (asCourse.title ? ' (' + asCourse.title + ')' : '') + ' to ' + asC + ' so we also check the student timetable when placing it.';
      return result;
    }

    if (parsed.intent === 'cohort_size') {
      var set = opts.settings || opts;
      var needs = cohortSectionNeeds(model, set);
      result.intent = 'cohort_size';
      result.facts = { cap: needs.cap, extras: needs.extras, shorts: needs.shorts, cohorts: needs.cohorts, courses: needs.courses.map(function (c) { return { key: c.key, needed: c.needed, current: c.current, extra: c.extra, short: c.short, uncapped: c.uncapped, status: c.status }; }) };
      var bits = [];
      needs.cohorts.forEach(function (coh) {
        var line = coh.name + ' has ' + coh.students + ' student' + (coh.students === 1 ? '' : 's') + ' (cap ' + (coh.cap || needs.cap) + '): ';
        var parts = (coh.courses || []).map(function (c) {
          var name = c.key + (c.title && c.title !== c.key ? ' ' + c.title : '');
          if (c.uncapped) return name + ' is uncapped (Online / Internship)';
          return name + ' needs ' + c.needed + ' section' + (c.needed === 1 ? '' : 's') + ' (' + c.current + ' now' + (c.extra ? ', ' + c.extra + ' extra' : '') + (c.short ? ', short ' + c.short : '') + ')';
        });
        bits.push(line + (parts.length ? parts.join('; ') : 'no mapped classes on the schedule yet'));
      });
      if (!bits.length) {
        result.answer = 'No cohort student counts are set yet. Open Cohort Sizes, enter how many students are in each cohort (default cap ' + needs.cap + ' for face-to-face classes; Online and Internships are uncapped), and I can tell you how many sections you need. For example, 20 students ÷ 12 = 2 sections.';
      } else {
        result.answer = bits.join('. ') + '. Online and Internship classes are uncapped. Use Cohort Sizes or Apply & Refresh Calendar to add any missing face-to-face sections and trim extra latest daytime sections (evening classes and protected instructors such as Carlos are left alone). Instructor hours update right away.';
      }
      return result;
    }

    if (parsed.intent === 'availability') {
      var availRules = instructorRulesOf(opts.settings || opts);
      result.intent = 'availability';
      result.facts = { rules: availRules };
      if (!availRules.length) {
        result.answer = 'No instructor availability rules are set. In Settings you can add a name, an earliest start (for example 9:00 AM), and whether to protect their classes from auto-trim.';
        return result;
      }
      result.answer = availRules.map(function (r) {
        var t = earliestStartMin(r);
        return r.name + (t != null ? ' can only work after ' + fmt12(t) : ' has an availability rule') + (r.protectFromTrim ? ' (classes are protected from auto-trim)' : '');
      }).join('. ') + '. Auto-place and Ask Schedule will not suggest a start before that time.';
      return result;
    }

    if (parsed.intent === 'conflicts') {
      var cfs = model ? findConflicts(model, opts.settings || opts) : [];
      result.answer = cfs.length ? ('There ' + (cfs.length === 1 ? 'is 1 conflict' : 'are ' + cfs.length + ' conflicts') + ': ' + cfs.map(function (c) {
        var a = (model.rows || []).find(function (r) { return r.id === c.a; });
        var b = (model.rows || []).find(function (r) { return r.id === c.b; });
        return (c.type === 'room' ? 'Room' : c.type === 'cohort' ? 'Student cohort' : 'Instructor') + ' (' + c.label + ') — ' + (a ? courseName(model, a) : '?') + ' and ' + (b ? courseName(model, b) : '?') + ' on ' + (c.days || []).join('');
      }).join('; ') + '.') : 'No room or instructor conflicts.';
      result.facts = { count: cfs.length };
      return result;
    }
    if (parsed.intent === 'seat') {
      var issues = [];
      (model && model.rows ? model.rows : []).forEach(function (row) {
        var m = meetingOf(model, row); if (!m.scheduled) return;
        var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), get(model, row, 'SCHEDULE_DESC'));
        var weeks = termWeeks(m.sd, m.ed, rules.weeks);
        var share = f2fShare(get(model, row, 'INSTRUCTION_METHOD_DESC'), (model.ext && model.ext.f2f) ? model.ext.f2f[row.id] : null, rules);
        var req = seatTime(info, { rules: rules, weeks: weeks, share: share, days: m.days.length });
        var weekly = m.days.length * (m.e - m.b);
        var chk = seatCheck(weekly, req);
        if (chk.status === 'short' || chk.status === 'bad') issues.push(courseName(model, row) + ' is short ' + chk.short + ' min/wk');
      });
      result.answer = issues.length ? issues.join('. ') + '.' : 'No seat-time shortages on scheduled classes.';
      result.facts = { issues: issues };
      return result;
    }
    if (parsed.intent === 'summary') {
      var st = model ? stats(model) : { total: 0, scheduled: 0, conflicts: [] };
      var cc = model ? courseCounts(model) : { totalCourses: 0, totalSections: 0 };
      result.answer = (st.total || 0) + ' sections (' + (st.scheduled || 0) + ' scheduled) across ' + (cc.totalCourses || 0) + ' courses. ' +
        ((st.conflicts && st.conflicts.length) ? st.conflicts.length + ' conflict(s).' : 'No conflicts.');
      result.facts = st;
      return result;
    }
    if (parsed.intent === 'intern_load') {
      var ih = rules.internshipLoadHours != null ? +rules.internshipLoadHours : 0;
      if (!isFinite(ih) || ih < 0) ih = 0;
      var internRows = [];
      (model && model.rows ? model.rows : []).forEach(function (row) {
        var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), get(model, row, 'SCHEDULE_DESC'));
        if ((info && (info.kind === 'internship' || info.isInternship)) || isInternshipRow(model, row)) internRows.push({ row: row, info: info, course: courseName(model, row) || courseKey(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER')) });
      });
      var internNames = [];
      internRows.forEach(function (it) {
        var label = it.course || 'Internship';
        if (internNames.indexOf(label) < 0) internNames.push(label);
      });
      var n = internRows.length;
      var catalogBit = 'In the official OSUIT catalog, ETDE 2809 Electrical/Electronics Internship is 9 credit hours for the AAS Electrical/Electronics Option, and ETDE 4112 Electrical/Electronics Instrumentation Internship is 12 credit hours for BT Semester 9. The AAS Instrumentation & Automation Option has no required internship.';
      var countBit = n ? ('This schedule has ' + n + ' internship section' + (n === 1 ? '' : 's') + ' (' + internNames.join(', ') + ').') : 'There are no internship sections on this schedule right now.';
      var useCatalog = usesCatalogInternLoad(rules);
      var hoursBit = useCatalog
        ? 'By default those catalog hours count toward an instructor’s teaching load (ETDE 2809 = 9h, ETDE 4112 = 12h, times % responsibility).'
        : (ih === 0
          ? 'Internship load hours is currently set to 0, so internships are not counted in teaching-load totals.'
          : ('Internship load hours is currently overridden to ' + ih + ' teaching-load hour' + (ih === 1 ? '' : 's') + ' per section — not the 9 or 12 catalog credit hours.'));
      result.intent = 'intern_load';
      result.facts = { internshipLoadHours: useCatalog ? null : ih, internLoadHours: useCatalog ? null : ih, usesCatalogInternLoad: useCatalog, count: n, courses: internNames, etde2809Credits: 9, etde4112Credits: 12, instrumentationAasHasInternship: false };
      result.answer = catalogBit + ' ' + hoursBit + ' ' + countBit + ' You can override this under ⚙ Settings → Seat time & teaching load → Internship load hours (leave blank for catalog hours, or type 0 to exclude them).';
      return result;
    }
    if (parsed.intent === 'load') {
      if (insts.length > 1 && /\bhours does\b|\bhow many hours\b/.test(parsed.q)) {
        result.answer = 'Which instructor did you mean: ' + insts.map(function (p) { return p.label; }).join(' or ') + '?';
        return result;
      }
      var ld = answerLoad(model, parsed, insts.length ? insts : knownInstructors(model), rules);
      result.answer = ld.answer; result.facts = ld.facts;
      return result;
    }
    if (parsed.intent === 'schedule') {
      if (!inst) { result.answer = insts.length > 1 ? ('Which instructor: ' + insts.map(function (p) { return p.label; }).join(' or ') + '?') : 'Tell me whose schedule to show, for example “Show Amanda’s schedule.”'; return result; }
      var sch = answerSchedule(model, inst);
      result.answer = sch.answer; result.facts = sch.facts;
      return result;
    }
    if (parsed.intent === 'rooms') {
      var rm = answerRooms(model, parsed, opts.anchors);
      result.answer = rm.answer; result.facts = rm.facts;
      return result;
    }
    if (parsed.intent === 'reassign') {
      var who = instructorsForReassign(question, model, opts.instructors, opts);
      var toInst = who.to;
      result.intent = 'reassign';
      if (!toInst) {
        result.answer = 'Who should I give it to? Try “give it to Matthew” or “give one of Amanda’s classes to Darrel.”';
        return result;
      }
      var plan = planReassignForInstructor(model, opts.settings || opts, toInst, {
        lastAskRowId: opts.lastAskRowId, lastAskSection: opts.lastAskSection, askHistory: opts.askHistory,
        fromInst: who.from, courseKey: course ? course.key : '', fitBest: !!parsed.fitBest,
        autoPlace: opts.autoPlace !== false, anchors: opts.anchors, rules: rules, instructors: opts.instructors
      });
      if (!plan.best) {
        result.answer = 'I could not find a section to give to ' + toInst.label + '. Name the course, or add a class first.';
        return result;
      }
      if (plan.best.conflicts) {
        var conflictRow = plan.best.row;
        result.autoApply = false;
        result.action = buildReassignAction(model, plan.best, toInst, opts.settings || opts, rules);
        result.action.conflicts = plan.best.conflicts;
        var alts = findPlacements(model, {
          key: courseKeyOfRow(model, conflictRow), subj: get(model, conflictRow, 'SUBJECT'), num: get(model, conflictRow, 'COURSE_NUMBER'),
          info: catalogInfo(get(model, conflictRow, 'SUBJECT'), get(model, conflictRow, 'COURSE_NUMBER')),
          first: toInst.first, last: toInst.last, anchors: opts.anchors, rules: rules,
          settings: opts.settings || opts, exceptId: conflictRow.id, share: 1
        }).filter(function (p) { return p.conflicts === 0; }).slice(0, 5);
        result.options = alts.map(function (slot) {
          return Object.assign({}, slot, { action: Object.assign({}, result.action, {
            days: slot.action.days, begin: slot.action.begin, end: slot.action.end,
            beginHHMM: slot.action.beginHHMM, endHHMM: slot.action.endHHMM,
            building: slot.action.building, room: slot.action.room, moved: true, conflicts: 0
          }) });
        });
        result.answer = courseName(model, conflictRow) + ' overlaps ' + toInst.label + '’s schedule at its current time. I can move it to a free slot — review an available option below.';
        return result;
      }
      result.autoApply = true;
      result.action = buildReassignAction(model, plan.best, toInst, opts.settings || opts, rules);
      var hoursNote = toInst.label + ' ' + result.action.loadToBefore + 'h→' + result.action.loadToAfter + 'h';
      if (result.action.fromLabel) hoursNote = result.action.fromLabel + ' ' + result.action.loadFromBefore + 'h→' + result.action.loadFromAfter + 'h, ' + hoursNote;
      result.facts = { hours: hoursNote, rowId: result.action.rowId, to: toInst.label };
      result.answer = (plan.best.moved
        ? ('I can give ' + result.action.label + ' to ' + toInst.label + ' and move it to ' + formatSlot(plan.best.placement) + ' so it fits (' + hoursNote + ').')
        : ('I can give ' + result.action.label + ' to ' + toInst.label + ' at its current time (' + hoursNote + ').'));
      return result;
    }

    if (parsed.intent === 'hybrid' || parsed.intent === 'move' || parsed.intent === 'delete') {
      var lastRow = lastAskRowFromOpts(model, opts);
      var rows = [];
      if (course || inst) rows = findExistingSections(model, course ? course.key : '', inst);
      if (lastRow && (parsed.itRef || !rows.length) && (!course || courseKeyOfRow(model, lastRow) === (course && course.key))) {
        if (!rows.some(function (r) { return r.id === lastRow.id; })) rows = [lastRow].concat(rows);
        else rows = [lastRow].concat(rows.filter(function (r) { return r.id !== lastRow.id; }));
      }
      if (!rows.length) {
        result.answer = lastRow ? 'Tell me which class to change, or say “it” for the one we just placed.' : 'Tell me which class (and instructor, if you can) to change.';
        return result;
      }
      var row = rows[0], m = meetingOf(model, row);
      if (parsed.intent !== 'delete' && rows.length > 1 && !(parsed.itRef && lastRow && row.id === lastRow.id)) {
        result.answer = 'I found ' + rows.length + ' matching meetings. Name the instructor or select the exact section in the calendar before changing it.';
        return result;
      }
      if (row.locked && parsed.intent !== 'delete') {
        result.answer = 'This section is locked. Review it in the calendar before making changes.';
        return result;
      }
      if (parsed.intent === 'delete') {
        var pick = pickDeletableSection(model, rows, opts.settings || opts);
        if (!pick.row) {
          var why = (pick.protectedRows[0] && pick.protectedRows[0].reason) || 'evening, Online, Internship, or a protected instructor';
          result.answer = 'I found ' + courseName(model, row) + (inst ? ' for ' + inst.label : '') + ', but it is protected (' + why + ') and was not removed.';
          return result;
        }
        row = pick.row;
        result.autoApply = true;
        result.action = { type: 'delete_section', rowId: row.id, label: courseName(model, row), conflicts: 0 };
        result.answer = 'I can remove ' + courseName(model, row) + (inst ? ' for ' + inst.label : '') + '. Instructor hours will update right away.';
        return result;
      }
      if (parsed.intent === 'hybrid') {
        result.autoApply = true;
        result.action = { type: 'toggle_hybrid', rowId: row.id, share: parsed.share, method: methodFromShare(Math.round(parsed.share * 100)), label: courseName(model, row) };
        result.answer = 'I can switch ' + courseName(model, row) + ' to ' + (parsed.share >= 1 ? 'Full-Time (100% in-person)' : parsed.share <= 0 ? 'Online' : ('Hybrid ' + Math.round(parsed.share * 100) + '%')) + ' and recalculate the end time.';
        return result;
      }
      if (!parsed.pattern && parsed.start == null && !parsed.building && !parsed.room) {
        result.answer = 'Say where to move ' + courseName(model, row) + ', for example “Move it to TR 9:15” or “Put it in SET 007.”';
        return result;
      }
      var daysPat = parsed.pattern || m.days.join('');
      var startMin = parsed.start != null ? parsed.start : m.b;
      if (startMin == null) {
        result.answer = 'What start time should I use for ' + courseName(model, row) + '? Try “Move it to 10:00 AM.”';
        return result;
      }
      var infoM = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'));
      var shareM = f2fShare(get(model, row, 'INSTRUCTION_METHOD_DESC'), null, rules);
      var seM = calcSeatEnd(startMin, daysOf(daysPat).length, infoM, { weeks: termWeeks(null, null, rules.weeks), share: shareM, rules: rules });
      var endMin = isEveningStart(startMin) ? eveningEndFor(startMin, startMin + (seM.duration || 180)) : (seM.end != null ? seM.end : startMin + (seM.duration || 90));
      var bldM = parsed.building || m.bld || '', roomM = parsed.room || m.room || '';
      var instM = instructorNameOf(model, row);
      var candM = {
        days: daysOf(daysPat), b: startMin, e: endMin, instKey: instM.instKey, roomKey: roomKeyOf(bldM, roomM),
        first: instM.first, last: instM.last, courseKey: courseKeyOfRow(model, row), cohort: cohortOf(model, row, opts.settings || opts),
        exceptId: row.id, sd: m.sd, ed: m.ed
      };
      var cfM = slotConflicts(model, candM, opts.settings || opts);
      result.action = {
        type: 'move_section', rowId: row.id, course: courseKeyOfRow(model, row), label: courseName(model, row),
        first: instM.first, last: instM.last, days: daysPat, begin: startMin, end: endMin,
        beginHHMM: toHHMM(startMin), endHHMM: toHHMM(endMin), building: bldM, room: roomM,
        share: shareM, conflicts: cfM.n
      };
      if (cfM.n) {
        result.autoApply = false;
        var openM = findPlacements(model, {
          key: courseKeyOfRow(model, row), subj: get(model, row, 'SUBJECT'), num: get(model, row, 'COURSE_NUMBER'),
          info: infoM, first: instM.first, last: instM.last, pattern: daysPat,
          building: bldM, room: roomM, anchors: opts.anchors, rules: rules,
          settings: opts.settings || opts, exceptId: row.id, share: shareM
        }).filter(function (p) { return p.conflicts === 0; }).slice(0, 5);
        result.options = openM.map(function (slot) {
          return Object.assign({}, slot, { action: Object.assign({}, result.action, {
            days: slot.action.days, begin: slot.action.begin, end: slot.action.end,
            beginHHMM: slot.action.beginHHMM, endHHMM: slot.action.endHHMM,
            building: slot.action.building, room: slot.action.room, conflicts: 0
          }) });
        });
        result.answer = 'That time has ' + cfM.n + ' conflict' + (cfM.n === 1 ? '' : 's') + ' for ' + courseName(model, row) + '. Pick a free slot below, or I can leave it where it is.';
        return result;
      }
      result.autoApply = true;
      result.answer = 'I can move ' + courseName(model, row) + ' to ' + daysPat + ' ' + fmt12(startMin) + '–' + fmt12(endMin) + ((bldM || roomM) ? ' in ' + (bldM + ' ' + roomM).trim() : '') + ' (0 conflicts). Instructor hours stay the same unless delivery changes.';
      return result;
    }

    // place / find
    if (!course) {
      var lastForPlace = lastAskRowFromOpts(model, opts);
      if (lastForPlace && (parsed.itRef || parsed.intent === 'place')) {
        var ls = askSectionSnapshot(model, lastForPlace, opts.settings || opts);
        course = { key: ls.course, subj: ls.subject, num: ls.number, title: ls.title, info: catalogInfo(ls.subject, ls.number) };
        if (!inst) inst = instructorNameOf(model, lastForPlace);
      }
    }
    if (!course) {
      result.intent = 'place';
      result.answer = 'Which course? Try “Fiber Optics”, “ETDE 2183”, “PLC”, or another catalog name.';
      return result;
    }
    if (insts.length > 1) {
      result.intent = 'place';
      result.answer = 'Which instructor did you mean: ' + insts.map(function (p) { return p.label; }).join(' or ') + '?';
      return result;
    }
    if (!inst) {
      var ranked = rankedInstructorsForCourse(model, opts.settings || opts, course.key, opts.instructors, rules);
      var ri, rfit;
      for (ri = 0; ri < ranked.length; ri++) {
        rfit = bestPlacementForInstructor(model, opts.settings || opts, { key: course.key, subj: course.subj, num: course.num, info: course.info, cohort: parsed.cohort || '' }, ranked[ri], { anchors: opts.anchors, rules: rules });
        if (rfit) { inst = ranked[ri]; break; }
      }
      if (!inst && ranked[0]) inst = ranked[0];
    }
    var placements = findPlacements(model, {
      key: course.key, subj: course.subj, num: course.num, info: course.info,
      first: inst ? inst.first : '', last: inst ? inst.last : '',
      pattern: parsed.pattern, timeOfDay: parsed.timeOfDay, start: parsed.start,
      building: parsed.building, room: parsed.room, share: parsed.share,
      anchors: opts.anchors, rules: rules, settings: opts.settings || opts, cohort: parsed.cohort || ''
    });
    var open = placements.filter(function (p) { return p.conflicts === 0; });
    var top = (open.length ? open : placements).slice(0, 8);
    result.intent = 'place';
    result.options = top;
    result.facts = { course: course.key, title: course.title, instructor: inst ? inst.label : '', share: parsed.share, open: open.length, loadBefore: top[0] ? top[0].loadBefore : 0, loadAfter: top[0] ? top[0].loadAfter : 0 };
    if (!top.length) {
      result.answer = 'I could not find a time for ' + course.key + (course.title ? ' (' + course.title + ')' : '') + (inst ? ' with ' + inst.label : '') + ' that fits the requested constraints.';
      return result;
    }
    var best = top[0];
    var loadNote = inst ? (', ' + inst.label + ' now at ' + best.loadBefore + ' hrs' + (best.addLoad ? ', would be ' + best.loadAfter + ' hrs' : '')) : '';
    if (best.loadAfter > rules.overload) loadNote += ' — that would exceed the ' + rules.overload + '-hour overload mark';
    else if (best.loadAfter > rules.target) loadNote += ' — that would go over the ' + rules.target + '-hour target';
    if (best.conflicts) {
      result.autoApply = false;
      result.answer = 'Every candidate slot has a conflict. The closest option is ' + formatSlot(best) + ' (' + best.conflicts + ' conflict' + (best.conflicts === 1 ? '' : 's') + (best.cohortConflicts ? ', including ' + best.cohortConflicts + ' ' + (best.cohort || 'student cohort') + ' conflict' + (best.cohortConflicts === 1 ? '' : 's') : '') + loadNote + ').';
      return result;
    }
    result.action = best.action;
    result.autoApply = !!parsed.autoApply;
    if (parsed.autoApply) {
      result.answer = 'Suggested placement for ' + course.key + (course.title ? ' ' + course.title : '') + (inst ? ' for ' + inst.label : '') + ' on ' + formatSlot(best) + ' (0 instructor, room, or ' + (best.cohort ? best.cohort + ' student' : 'student-cohort') + ' conflicts' + loadNote + ').' + (inst && best.addLoad ? ' ' + inst.label + ': ' + best.loadBefore + 'h → ' + best.loadAfter + 'h.' : '');
    } else {
      var alts = top.slice(0, 5).map(function (o, i) { return (i + 1) + '. ' + formatSlot(o) + (o.share < 1 ? ' · Hybrid ' + Math.round(o.share * 100) + '%' : ''); });
      result.answer = 'Best fit for ' + course.key + (course.title ? ' (' + course.title + ')' : '') + (inst ? ' with ' + inst.label : '') + ' is ' + formatSlot(best) + ' (0 instructor, room, or ' + (best.cohort ? best.cohort + ' student' : 'student-cohort') + ' conflicts' + loadNote + '). Other open slots: ' + alts.join('; ') + '.';
    }
    return result;
  }
  function scheduleSummaryForAI(model, opts) {
    opts = opts || {};
    var rules = Object.assign({}, SEAT_DEFAULTS, opts.rules || {});
    var sections = (model && model.rows ? model.rows : []).map(function (row) {
      var m = meetingOf(model, row);
      return {
        course: courseName(model, row),
        title: String(get(model, row, 'TITLE_SHORT_DESC') || ''),
        days: m.days.join(''),
        start: m.b != null ? fmt12(m.b) : '',
        end: m.e != null ? fmt12(m.e) : '',
        room: ((m.bld || '') + ' ' + (m.room || '')).trim(),
        instructor: m.instName || '',
        cohort: cohortOf(model, row, opts.settings || opts) || '',
        method: String(get(model, row, 'INSTRUCTION_METHOD_DESC') || ''),
        scheduled: !!m.scheduled
      };
    });
    var tot = instructorTotals(model, { rules: rules });
    var loads = Object.keys(tot).map(function (k) { return { name: (tot[k].first + ' ' + tot[k].last).trim(), hours: tot[k].hours, sections: tot[k].sections }; });
    var catalog = catalogList().map(function (c) { return { code: c.key, title: c.title, split: c.split }; });
    return { sections: sections, loads: loads, catalog: catalog, anchors: (opts.anchors || parseAnchorList(DEFAULT_ANCHORS_TEXT)).map(fmt12), targetHours: rules.target, overloadHours: rules.overload };
  }



  // ---------- AI connection status (no secrets stored here) ----------
  var AI_PROVIDER_LABELS = { gemini: 'Google Gemini', openai: 'OpenAI', claude: 'Anthropic Claude', grok: 'xAI Grok' };
  var DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
  var LEGACY_GEMINI_MODELS = { 'gemini-2.0-flash': 1, 'models/gemini-2.0-flash': 1 };
  var GEMINI_PRESET_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  function normalizeAiModelName(name) { return String(name || '').trim().replace(/^models\//, ''); }
  /** A usable model id: no spaces or password-manager junk such as "Gemini API Key". */
  function isValidAiModelName(name) {
    var m = normalizeAiModelName(name);
    return !!m && /^[A-Za-z0-9._-]+$/.test(m);
  }
  function sanitizeAiModelName(name, provider) {
    var m = normalizeAiModelName(name);
    if (isValidAiModelName(m)) return m;
    if (provider && provider !== 'off' && provider !== 'gemini') return '';
    return DEFAULT_GEMINI_MODEL;
  }
  function geminiBusyFallbackModel(current) {
    var m = normalizeAiModelName(current) || DEFAULT_GEMINI_MODEL;
    if (m === 'gemini-3.8-flash') return 'gemini-3.5-flash-lite';
    if (m === DEFAULT_GEMINI_MODEL || m === 'gemini-3.5-flash-lite') return 'gemini-3.8-flash';
    return '';
  }
  function isTransientAiError(err) {
    var raw = '', status = 0;
    if (err && typeof err === 'object') {
      raw = String(err.message || err.error || '');
      status = +err.status || +err.statusCode || 0;
    } else {
      raw = String(err || '');
    }
    return status === 500 || status === 503 || status === 502 || status === 504 || /temporarily (?:unavailable|overloaded)|\boverloaded\b|server (?:error|problem)|backend error|internal server error/i.test(raw);
  }
  function extractSuggestedAiModel(err, currentModel) {
    var raw = '';
    if (err && typeof err === 'object') raw = String(err.message || err.error || '');
    else raw = String(err || '');
    var cur = normalizeAiModelName(currentModel);
    var prefer = raw.match(/(?:use|update(?: your code)? to use)\s+models\/([a-zA-Z0-9._-]+)/i);
    if (prefer && prefer[1] && prefer[1] !== cur) return prefer[1];
    var re = /models\/([a-zA-Z0-9._-]+)/g, m, names = [];
    while ((m = re.exec(raw))) {
      if (m[1] && m[1] !== cur && names.indexOf(m[1]) < 0) names.push(m[1]);
    }
    return names[0] || '';
  }
  function isDeprecatedModelError(err) {
    var raw = '';
    if (err && typeof err === 'object') raw = String(err.message || err.error || '');
    else raw = String(err || '');
    var status = (err && typeof err === 'object') ? (+err.status || +err.statusCode || 0) : 0;
    return /no longer available|deprecated|not supported(?: for generateContent)?/i.test(raw) || ((status === 400 || status === 404) && /models\//.test(raw) && /use models\//i.test(raw));
  }
  function migrateGeminiModel(s) {
    s = s || {};
    var out = { aiProvider: s.aiProvider || 'off', aiModel: s.aiModel, changed: false, clearMeta: false };
    var raw = s.aiModel;
    var m = normalizeAiModelName(raw);
    var invalid = String(raw == null ? '' : raw).trim() !== '' && !isValidAiModelName(raw);
    var legacy = !!(LEGACY_GEMINI_MODELS[m] || LEGACY_GEMINI_MODELS[String(raw || '').trim()]);
    var emptyGemini = (s.aiProvider || 'off') === 'gemini' && !m;
    if ((s.aiProvider || 'off') !== 'gemini' && !invalid) return out;
    if (invalid || legacy || emptyGemini) {
      if (m !== DEFAULT_GEMINI_MODEL || String(raw || '').trim() !== DEFAULT_GEMINI_MODEL) {
        out.aiModel = DEFAULT_GEMINI_MODEL;
        out.changed = true;
        out.clearMeta = true;
      }
    }
    return out;
  }

  var AI_KEY_PAGES = {
    gemini: { id: 'gemini', name: 'Google Gemini', url: 'https://aistudio.google.com/app/apikey', button: 'Open Google AI Studio API Keys ↗', note: 'free tier available' },
    openai: { id: 'openai', name: 'OpenAI', url: 'https://platform.openai.com/api-keys', button: 'Open OpenAI API Keys ↗', note: '' },
    claude: { id: 'claude', name: 'Anthropic Claude', url: 'https://console.anthropic.com/settings/keys', button: 'Open Anthropic Claude API Keys ↗', note: '' },
    grok: { id: 'grok', name: 'xAI Grok', url: 'https://console.x.ai/', button: 'Open xAI Grok API Keys ↗', note: '' }
  };
  function aiProviderLabel(p) { return AI_PROVIDER_LABELS[p] || ''; }
  function aiKeyPage(provider) { return AI_KEY_PAGES[provider] || null; }
  function aiKeyFingerprint(k) {
    var s = String(k || ''), h = 5381, i;
    for (i = 0; i < s.length; i++) h = ((h << 5) + h) + s.charCodeAt(i);
    return s ? (s.length + ':' + (h >>> 0).toString(16)) : '';
  }
  function aiMetaValid(meta, provider, model, key) {
    if (!meta || !provider || provider === 'off' || !key) return false;
    if (meta.provider !== provider) return false;
    if (String(meta.model || '') !== String(model || '')) return false;
    if (!meta.keyFp || meta.keyFp !== aiKeyFingerprint(key)) return false;
    return !!meta.verifiedAt;
  }
  function aiConnectionState(opts) {
    opts = opts || {};
    var provider = opts.provider || 'off';
    var key = String(opts.key || '');
    var model = String(opts.model || '').trim();
    var name = aiProviderLabel(provider) || 'the AI provider';
    if (opts.testing && provider && provider !== 'off') {
      var testing = 'Testing connection to ' + name + '…';
      return { state: 'testing', cls: 'testing', label: testing, settingsLabel: testing, askLabel: 'Testing ' + name + '…', clickable: false };
    }
    if (opts.error) {
      return { state: 'error', cls: 'err', label: String(opts.error), settingsLabel: String(opts.error), askLabel: 'Connection failed — click to fix', clickable: true };
    }
    if (!provider || provider === 'off' || !key) {
      var offline = 'Offline Smart Engine active (no sign-in needed)';
      return { state: 'offline', cls: 'offline', label: offline, settingsLabel: offline, askLabel: 'Offline Smart Engine', clickable: false };
    }
    if (aiMetaValid(opts.meta, provider, model, key)) {
      var shown = model || (opts.meta && opts.meta.model) || '';
      var connected = '✓ Connected to ' + name + (shown ? ' (' + shown + ')' : '');
      return { state: 'connected', cls: 'ok', label: connected, settingsLabel: connected, askLabel: '✓ Connected: ' + name, clickable: false, verifiedAt: opts.meta.verifiedAt, provider: provider, model: shown };
    }
    var saved = 'Key saved — click Test & Connect to verify';
    return { state: 'saved', cls: 'saved', label: saved, settingsLabel: saved, askLabel: 'Key saved: ' + name + ' (click to test)', clickable: true };
  }
  function explainAiError(err, provider) {
    var raw = '', status = 0;
    if (err && typeof err === 'object') {
      raw = String(err.message || err.error || '');
      status = +err.status || +err.statusCode || 0;
    } else {
      raw = String(err || '');
    }
    var low = raw.toLowerCase();
    var name = aiProviderLabel(provider) || 'the AI provider';
    if (/failed to fetch|networkerror|load failed|access-control-allow-origin|blocked by cors|\bcors\b/i.test(raw) || (err && err.name === 'TypeError' && /fetch/i.test(raw))) {
      if (provider === 'claude') {
        return 'Couldn’t reach Anthropic Claude from this browser (a CORS block is common). The app already sends the required browser-access header; if this keeps happening, try Google Gemini instead, or check your network.';
      }
      return 'Couldn’t reach ' + name + ' from this browser (network or CORS block). Check your connection, or try Google Gemini.';
    }
    if (status === 401 || status === 403 || /api[_ ]?key|invalid.?key|incorrect api key|unauthorized|permission_denied|forbidden|invalid.?authentication|api_key_invalid/i.test(low)) {
      return 'That API key was rejected by ' + name + '. Double-check you copied the whole key, and that it belongs to this provider.';
    }
    if (status === 404 || /not found|model_not_found|is not found|does not exist|unknown model/i.test(low)) {
      return 'The model name was not found at ' + name + '. Check the Model field (or leave it blank to use the default).';
    }
    if (status === 429 || /quota|rate limit|resource.?exhausted|billing|insufficient_quota|exceeded your current quota/i.test(low)) {
      return name + ' says this key is out of quota or needs billing enabled. Check the provider’s account page, or try again later.';
    }
    if (/unexpected model name|invalid model name|GenerateContentRequest\.model/i.test(raw)) {
      return 'The Model name is not valid (password managers sometimes paste “Gemini API Key” there). Choose gemini-3.5-flash-lite from the Model list and try Test & Connect again.';
    }
    if (status >= 500 || isTransientAiError(err)) {
      if (provider === 'gemini') {
        return 'Google Gemini had a temporary server problem. Try Test & Connect again in a moment, or switch Model to gemini-3.5-flash-lite or gemini-3.8-flash.';
      }
      return name + ' had a temporary server problem. Try Test & Connect again in a moment.';
    }
    var clean = raw.replace(/^Error:\s*/i, '').trim();
    if (clean.length > 180) clean = clean.slice(0, 177) + '…';
    return clean ? ('Couldn’t connect to ' + name + ': ' + clean) : ('Couldn’t connect to ' + name + '.');
  }
  var DEFAULT_EXTERNAL_AI_QUESTION = 'Please review this class schedule and suggest conflict-free placements. Prefer MWF or TR daytime times, and avoid instructor, room, and student-cohort conflicts.';
  function formatAskPromptForExternalAI(question, summary, opts) {
    opts = opts || {};
    var q = String(question || '').trim() || DEFAULT_EXTERNAL_AI_QUESTION;
    var body = (summary && typeof summary === 'string') ? summary : JSON.stringify(summary || {}, null, 2);
    var hist = (opts.askHistory || []).slice(-10).map(function (t) {
      var role = (t && t.role) === 'assistant' ? 'Assistant' : 'User';
      return role + ': ' + String((t && t.text) || '').slice(0, 500);
    }).filter(function (line) { return line.length > 10; });
    var last = opts.lastAskSection || null;
    var lastLine = '';
    if (last && (last.course || last.title || last.rowId != null)) {
      lastLine = (last.course || '') + (last.title && last.title !== last.course ? ' ' + last.title : '') +
        (last.instructor ? ', currently ' + last.instructor : '') +
        (last.days ? ', ' + last.days : '') +
        (last.startLabel ? ' ' + last.startLabel : '') +
        (last.endLabel ? '–' + last.endLabel : '') +
        ((last.building || last.room) ? ' in ' + ((last.building || '') + ' ' + (last.room || '')).trim() : '') +
        (last.rowId != null ? ' (rowId ' + last.rowId + ')' : '');
    }
    var protocol = 'You are helping schedule college classes for an OSUIT Instrumentation & Automation department.\n' +
      'Answer briefly in plain English. Never invent CRNs, employee IDs, internships, or classes that were not discussed.\n' +
      'When the user asks to add, reassign, move, drop/remove, or rebalance a section, also output one fenced scheduler-action JSON block in this exact form:\n\n' +
      '```scheduler-action\n' +
      '{ "type": "reassign_section", "rowId": 12, "first": "Matthew", "last": "Williams" }\n' +
      '```\n\n' +
      'Supported types: add_section, reassign_section, move_section, delete_section, toggle_hybrid, convert_mw, filter_cohort, assign_cohort.\n' +
      'For add_section include subject, number, title, first, last, days (prefer MWF or TR unless the user asked for MW), beginHHMM, endHHMM, building, room, and share (0 to 1).\n' +
      'For reassign_section / move_section / delete_section include rowId when you know it. If the user says "it", "that", or "whichever one fits", use the last acted-on section below and do not ask them to re-specify the course.\n' +
      'Prefer conflict-free MWF or TR daytime anchor times. Avoid instructor, room, and student-cohort conflicts. Honor Carlos’s earliest start of 9:00 AM. Mention before→after teaching hours for affected instructors.\n';
    var extra = '';
    if (hist.length) extra += '\nConversation so far:\n' + hist.join('\n') + '\n';
    if (lastLine) extra += '\nLast acted-on section:\n' + lastLine + '\n';
    return protocol + extra + '\nQuestion:\n' + q + '\n\nSchedule summary (no CRNs or employee IDs):\n' + body;
  }

  var Core = {
    HEADERS: HEADERS, DAYS: DAYS, DAY_NAMES: DAY_NAMES, DEFAULT_ANCHORS_TEXT: DEFAULT_ANCHORS_TEXT, DURATION_PRESETS: DURATION_PRESETS,
    norm: norm, buildMap: buildMap, parseTime: parseTime, parseHM: parseHM, toHHMM: toHHMM, clampMin: clampMin, toColon: toColon, fmt12: fmt12, fmtDur: fmtDur, formatTimeOut: formatTimeOut,
    parseAnchorList: parseAnchorList, parseDate: parseDate, formatDateOut: formatDateOut, fmtDateShort: fmtDateShort,
    modelFromAOA: modelFromAOA, normalizeRow: normalizeRow, get: get, set: set, meetingOf: meetingOf, courseName: courseName,
    degreePlanAudit: degreePlanAudit, DEFAULT_COHORTS: DEFAULT_COHORTS, DEFAULT_COHORT_MAP: DEFAULT_COHORT_MAP, officialCohortName: officialCohortName, isEmptyCohortMap: isEmptyCohortMap, seedCohortSettings: seedCohortSettings, cohortNameList: cohortNameList, cohortNameOf: cohortNameOf, canonicalCohortName: canonicalCohortName, shortCohort: shortCohort, cohortOf: cohortOf, DEFAULT_COHORT_CAP: DEFAULT_COHORT_CAP, DEFAULT_INSTRUCTOR_RULES: DEFAULT_INSTRUCTOR_RULES, cohortStudentsMap: cohortStudentsMap, studentsInCohort: studentsInCohort, cohortCapOf: cohortCapOf, sectionsNeeded: sectionsNeeded, seedInstructorRules: seedInstructorRules, instructorRulesOf: instructorRulesOf, ruleMatchesInstructor: ruleMatchesInstructor, instructorRuleFor: instructorRuleFor, earliestStartMin: earliestStartMin, availabilityConflictN: availabilityConflictN, availabilityMessage: availabilityMessage, sectionIsProtectedFromTrim: sectionIsProtectedFromTrim, uniqueCourseSections: uniqueCourseSections, cohortSectionNeeds: cohortSectionNeeds, planCohortTrim: planCohortTrim, applyCohortTrim: applyCohortTrim, planCohortSync: planCohortSync, applyCohortSync: applyCohortSync, syncCohortSections: syncCohortSections, rankedInstructorsForCourse: rankedInstructorsForCourse, mergeAskResult: mergeAskResult, applyScheduleAction: applyScheduleAction, isCalendarAskAction: isCalendarAskAction, askActionConflicts: askActionConflicts, askSectionSnapshot: askSectionSnapshot, extractSchedulerAction: extractSchedulerAction, formatHoursDelta: formatHoursDelta, hoursOfTotals: hoursOfTotals, instKeysMatch: instKeysMatch, formatAskActionConfirm: formatAskActionConfirm, isReassignAsk: isReassignAsk, instructorsForReassign: instructorsForReassign, planReassignForInstructor: planReassignForInstructor, combineSections: combineSections, otherSectionsOfCourse: otherSectionsOfCourse, sectionSnapshot: sectionSnapshot, autoCohortForNumber: autoCohortForNumber, autoGroupCohorts: autoGroupCohorts, extractCohortFromQuestion: extractCohortFromQuestion, resolveCohortSettings: resolveCohortSettings, canCohortTakeBoth: canCohortTakeBoth, findConflicts: findConflicts, overlaps: overlaps, isAnchor: isAnchor, nearestAnchor: nearestAnchor, modelToAOA: modelToAOA, stats: stats, isBlank: isBlank,
    parseDelimited: parseDelimited, looksLikeHeader: looksLikeHeader, parsePaste: parsePaste, modelToTSV: modelToTSV,
    looksLikeBannerSearch: looksLikeBannerSearch, parseBannerSearch: parseBannerSearch, shortBuilding: shortBuilding, decodeHtml: decodeHtml, isTulsaText: isTulsaText, isTulsaRow: isTulsaRow, stripTulsaRows: stripTulsaRows, excludeImportedRows: excludeImportedRows, looksLikeMasterSchedule: looksLikeMasterSchedule, looksLikeMasterScheduleAOA: looksLikeMasterScheduleAOA, parseMasterSchedule: parseMasterSchedule, parseMasterScheduleFromAOA: parseMasterScheduleFromAOA, parseMasterTimeRange: parseMasterTimeRange, catalogCourseFromTitle: catalogCourseFromTitle, assignImportedDays: assignImportedDays,
    EVENING_START: EVENING_START, EVENING_BLOCK_START: EVENING_BLOCK_START, EVENING_BLOCK_END: EVENING_BLOCK_END, isEveningStart: isEveningStart, isEveningMeeting: isEveningMeeting, eveningEndFor: eveningEndFor, needsAnchorSnap: needsAnchorSnap, snapTimes: snapTimes,
    appendModel: appendModel, termDefaults: termDefaults, addRow: addRow, removeRow: removeRow,
    CATALOG: CATALOG, SEAT_DEFAULTS: SEAT_DEFAULTS, courseKey: courseKey, catalogInfo: catalogInfo, termWeeks: termWeeks, f2fShare: f2fShare, catalogList: catalogList, splitTag: splitTag, methodFromShare: methodFromShare, calcSeatEnd: calcSeatEnd, clearCrns: clearCrns,
    seatTime: seatTime, seatCheck: seatCheck, endForSeat: endForSeat, loadHours: loadHours, loadStatus: loadStatus, plainHours: plainHours, instructorTotals: instructorTotals, formatLoadBreakdown: formatLoadBreakdown, internLoadHoursOf: internLoadHoursOf, formatInternTag: formatInternTag, usesCatalogInternLoad: usesCatalogInternLoad, internLoadIsExcluded: internLoadIsExcluded, migrateInternCatalogLoad: migrateInternCatalogLoad, isOnlineRow: isOnlineRow, instructorCourseSummary: instructorCourseSummary, formatInstructorCourseLine: formatInstructorCourseLine, courseCounts: courseCounts, formatCourseCountTip: formatCourseCountTip, isMwOnly: isMwOnly, countMwSections: countMwSections, convertMwToMwf: convertMwToMwf,
    daysOf: daysOf, applyDays: applyDays, isInternshipRow: isInternshipRow, placementConflicts: placementConflicts,
    slotOccupancy: slotOccupancy, pickPattern: pickPattern, placeableBlank: placeableBlank, placeableTimed: placeableTimed,
    durationFor: durationFor, autoPlace: autoPlace,
    DEFAULT_DEPT_INSTRUCTORS: DEFAULT_DEPT_INSTRUCTORS, parseAsk: parseAsk, matchInstructors: matchInstructors, matchCourses: matchCourses, findPlacements: findPlacements, askSchedule: askSchedule, scheduleSummaryForAI: scheduleSummaryForAI, formatSlot: formatSlot, AI_PROVIDER_LABELS: AI_PROVIDER_LABELS, AI_KEY_PAGES: AI_KEY_PAGES, aiProviderLabel: aiProviderLabel, aiKeyPage: aiKeyPage, aiKeyFingerprint: aiKeyFingerprint, aiMetaValid: aiMetaValid, aiConnectionState: aiConnectionState, explainAiError: explainAiError, formatAskPromptForExternalAI: formatAskPromptForExternalAI, DEFAULT_EXTERNAL_AI_QUESTION: DEFAULT_EXTERNAL_AI_QUESTION, DEFAULT_GEMINI_MODEL: DEFAULT_GEMINI_MODEL, GEMINI_PRESET_MODELS: GEMINI_PRESET_MODELS, extractSuggestedAiModel: extractSuggestedAiModel, isDeprecatedModelError: isDeprecatedModelError, migrateGeminiModel: migrateGeminiModel, normalizeAiModelName: normalizeAiModelName, isValidAiModelName: isValidAiModelName, sanitizeAiModelName: sanitizeAiModelName, geminiBusyFallbackModel: geminiBusyFallbackModel, isTransientAiError: isTransientAiError
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core; else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
