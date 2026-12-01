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

  /** All room + instructor conflicts among scheduled rows. */
  function findConflicts(model) {
    var ms = model.rows.map(function (r) { return { row: r, m: meetingOf(model, r) }; }).filter(function (x) { return x.m.scheduled; });
    var out = [];
    for (var i = 0; i < ms.length; i++) {
      for (var j = i + 1; j < ms.length; j++) {
        var a = ms[i].m, b = ms[j].m;
        if (!(a.b < b.e && b.b < a.e)) continue;
        if (!a.days.some(function (d) { return b.days.indexOf(d) >= 0; })) continue;
        if (!datesOverlap(a, b)) continue;
        var shared = a.days.filter(function (d) { return b.days.indexOf(d) >= 0; });
        if (a.roomKey && a.roomKey === b.roomKey) out.push({ type: 'room', a: ms[i].row.id, b: ms[j].row.id, days: shared, label: 'Room ' + (a.bld ? a.bld + ' ' : '') + a.room });
        if (a.instKey && a.instKey === b.instKey) out.push({ type: 'instructor', a: ms[i].row.id, b: ms[j].row.id, days: shared, label: a.instName });
      }
    }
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
  /** Parse pasted Excel/CSV text, or Banner Class Search plain text, into a Banner model. Does not mutate anything. */
  function parsePaste(text) {
    if (looksLikeBannerSearch(text)) return parseBannerSearch(text);
    var parsed = parseDelimited(text), aoa = parsed.rows;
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
  var EVENING_START = 17 * 60; // 5:00 PM — evening classes are never auto-snapped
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
      var campus = '', maxEnr = '';
      if (i < lines.length && /^(OSUIT-|OSU[\s-])/i.test(lines[i].trim())) {
        var campParts = lines[i].split('\t'), seatLine = '';
        campus = campParts[0].trim();
        seatLine = (campParts.slice(1).join('\t') || '').trim();
        i++;
        if (!seatLine && i < lines.length && /seats remain/i.test(lines[i])) { seatLine = lines[i].trim(); i++; }
        var sm = /(\d+)\s+of\s+(\d+)\s+seats/i.exec(seatLine);
        if (sm) maxEnr = +sm[2];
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
          campus: campus, maxEnr: maxEnr, sched: sched, attr: attr, mtg: mtg, method: method,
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
      addRow(model, fields);
    });
    model.rows.forEach(function (r) { r.isNew = false; });
    model.ext = model.ext || {};
    model.ext.credits = credits;
    if (termName) model.ext.term = termName;
    var n = recs.length;
    var msg = 'Detected ' + n + ' Banner Class Search section' + (n === 1 ? '' : 's') +
      (termName ? ' (' + termName + ')' : '') +
      ' (times, rooms, instructors & dates loaded; pick MW/TR days on each card since Banner plain-text doesn\'t include highlighted days).';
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
    'ETDE 2273': { t: 'Electronic Control Devices' }, 'ETDE 2809': { t: 'Electrical/Electronic Internship', intern: 1 },
    'ETDE 3143': { t: 'PLC Applications' }, 'ETDE 3213': { t: 'Project Management & Engineering Economics' },
    'ETDE 3223': { t: 'Industrial Networks' }, 'ETDE 3233': { t: 'Liquid & Gas Flow Measurement' },
    'ETDE 3313': { t: 'Heat Transfer & Fluid Mechanics' }, 'ETDE 3513': { t: 'Programming for Instrumentation' },
    'ETDE 4112': { t: 'Electrical/Electronics Instrumentation Internship', intern: 1, cr: 12 }, 'ETDE 4133': { t: 'Process Measurement & Control' },
    'ETDE 4313': { t: 'Process Management' }, 'ETDE 4813': { t: 'Instrumentation Capstone' },
    'ETDG 1143': { t: 'Introduction to Design/Drafting' }
  };
  /** Seat-time and load rules. Defaults follow the OSU credit-hour rule (1 lecture credit = 50 min/wk for 16 weeks;
   *  1 lab credit = 3 contact hrs of 50 min). All values are editable in Settings. */
  var SEAT_DEFAULTS = { weeks: 16, lecMin: 50, labMin: 150, blendedPct: 50, labLoad: 1, internshipLoadHours: 0, target: 15, overload: 18 };
  function courseKey(subj, num) { return (String(subj || '').trim().toUpperCase() + ' ' + String(num || '').trim()).trim(); }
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
  /** Teaching load for a section: credits × (% responsibility / 100); lab credits weighted by rules.labLoad.
   *  Internships count as rules.internshipLoadHours (default 0), not the student credit hours (9 or 12). */
  function loadHours(info, pct, rules) {
    var r = Object.assign({}, SEAT_DEFAULTS, rules || {});
    var intern = !!(info && (info.kind === 'internship' || info.isInternship));
    if (!info || (info.cr == null && !intern)) return 0;
    var p = (pct === '' || pct == null || isNaN(+pct)) ? 100 : +pct;
    if (intern) {
      var ih = r.internshipLoadHours != null ? +r.internshipLoadHours : 0;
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
      if (!s) s = '';
      var internBit = ((r.internshipLoadHours || 0) === 0)
        ? (n + ' internship' + (n === 1 ? '' : 's') + ' not counted')
        : internParts.join(', ');
      s = s ? (s + '; ' + internBit) : internBit;
    }
    return s || 'No sections';
  }


  function daysOf(pat) { return String(pat || '').split('').filter(function (d) { return DAYS.indexOf(d) >= 0; }); }
  function applyDays(model, row, pat) {
    var days = daysOf(pat);
    DAYS.forEach(function (d) { set(model, row, d, days.indexOf(d) >= 0 ? d : ''); });
  }
  function isInternshipRow(model, row) {
    var sched = String(get(model, row, 'SCHEDULE_DESC') || ''), mt = String(get(model, row, 'MEETING_TYPE') || '');
    var info = catalogInfo(get(model, row, 'SUBJECT'), get(model, row, 'COURSE_NUMBER'), sched);
    return info.kind === 'internship' || /^INT$/i.test(mt) || /intern/i.test(sched);
  }
  /** Room + instructor conflicts if `row` used `days` (string or array) and optional b/e (else the row's times). */
  function placementConflicts(model, row, days, b, e) {
    var base = meetingOf(model, row);
    var cand = { days: typeof days === 'string' ? daysOf(days) : (days || []).slice(), b: b != null ? b : base.b, e: e != null ? e : base.e, sd: base.sd, ed: base.ed, roomKey: base.roomKey, instKey: base.instKey };
    if (cand.b == null || cand.e == null || !cand.days.length) return 0;
    var n = 0;
    (model.rows || []).forEach(function (other) {
      if (other === row || other.id === row.id) return;
      var m = meetingOf(model, other);
      if (!m.scheduled) return;
      if (!overlaps(cand, m)) return;
      if (cand.roomKey && cand.roomKey === m.roomKey) n++;
      if (cand.instKey && cand.instKey === m.instKey) n++;
    });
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
  function pickPattern(model, row, pats) {
    var best = pats[0], bestN = 1e9, i, n;
    for (i = 0; i < pats.length; i++) {
      n = placementConflicts(model, row, pats[i]);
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
   * opts: { anchors, snap, blank, defaultDuration, rules }
   *  - timed classes (have start/end, no days): daytime → MW then TR; evening → M,T,W,R.
   *  - if opts.blank, also spread classes with no times across daytime anchors (MW/TR, seat-time length).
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
      var pat = (m.b >= EVENING_START) ? pickPattern(model, row, ['M', 'T', 'W', 'R']) : pickPattern(model, row, ['MW', 'TR']);
      applyDays(model, row, pat);
      row.autoPlaced = true;
      placed++;
    });
    if (opts.blank) {
      var todo = (model.rows || []).filter(function (row) { return placeableBlank(model, row); });
      var patterns = ['MW', 'TR'];
      todo.forEach(function (row, ci) {
        var dur = durationFor(model, row, 2, opts), i, k, a, pat, e, conf, occ, found = null, best = null, bestSc = 1e9, sc;
        if (!dayAnchors.length) return;
        var list = [];
        for (k = 0; k < dayAnchors.length; k++) {
          a = dayAnchors[(Math.floor(ci / 2) + k) % dayAnchors.length];
          list.push({ a: a, pat: patterns[ci % 2] });
          list.push({ a: a, pat: patterns[(ci + 1) % 2] });
        }
        for (i = 0; i < list.length; i++) {
          a = list[i].a; pat = list[i].pat; e = Math.min(a + dur, 24 * 60 - 1);
          conf = placementConflicts(model, row, pat, a, e);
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


  var Core = {
    HEADERS: HEADERS, DAYS: DAYS, DAY_NAMES: DAY_NAMES, DEFAULT_ANCHORS_TEXT: DEFAULT_ANCHORS_TEXT, DURATION_PRESETS: DURATION_PRESETS,
    norm: norm, buildMap: buildMap, parseTime: parseTime, parseHM: parseHM, toHHMM: toHHMM, clampMin: clampMin, toColon: toColon, fmt12: fmt12, fmtDur: fmtDur, formatTimeOut: formatTimeOut,
    parseAnchorList: parseAnchorList, parseDate: parseDate, formatDateOut: formatDateOut, fmtDateShort: fmtDateShort,
    modelFromAOA: modelFromAOA, normalizeRow: normalizeRow, get: get, set: set, meetingOf: meetingOf, courseName: courseName,
    findConflicts: findConflicts, overlaps: overlaps, isAnchor: isAnchor, nearestAnchor: nearestAnchor, modelToAOA: modelToAOA, stats: stats, isBlank: isBlank,
    parseDelimited: parseDelimited, looksLikeHeader: looksLikeHeader, parsePaste: parsePaste, modelToTSV: modelToTSV,
    looksLikeBannerSearch: looksLikeBannerSearch, parseBannerSearch: parseBannerSearch, shortBuilding: shortBuilding, decodeHtml: decodeHtml,
    EVENING_START: EVENING_START, needsAnchorSnap: needsAnchorSnap, snapTimes: snapTimes,
    appendModel: appendModel, termDefaults: termDefaults, addRow: addRow, removeRow: removeRow,
    CATALOG: CATALOG, SEAT_DEFAULTS: SEAT_DEFAULTS, courseKey: courseKey, catalogInfo: catalogInfo, termWeeks: termWeeks, f2fShare: f2fShare, catalogList: catalogList, splitTag: splitTag, methodFromShare: methodFromShare, calcSeatEnd: calcSeatEnd, clearCrns: clearCrns,
    seatTime: seatTime, seatCheck: seatCheck, endForSeat: endForSeat, loadHours: loadHours, loadStatus: loadStatus, plainHours: plainHours, instructorTotals: instructorTotals, formatLoadBreakdown: formatLoadBreakdown, courseCounts: courseCounts, formatCourseCountTip: formatCourseCountTip,
    daysOf: daysOf, applyDays: applyDays, isInternshipRow: isInternshipRow, placementConflicts: placementConflicts,
    slotOccupancy: slotOccupancy, pickPattern: pickPattern, placeableBlank: placeableBlank, placeableTimed: placeableTimed,
    durationFor: durationFor, autoPlace: autoPlace
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core; else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
