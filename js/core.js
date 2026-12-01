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
  function toHHMM(min) { return pad2(Math.floor(min / 60)) + pad2(min % 60); }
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
  /** Parse pasted Excel/CSV text into a Banner model. Does not mutate anything. */
  function parsePaste(text) {
    var parsed = parseDelimited(text), aoa = parsed.rows;
    if (!aoa.length) return { error: 'Nothing to import. Paste rows from Excel first.', rows: 0, cols: 0, hasHeader: false, delim: parsed.delim, warnings: [], aoa: [], model: null };
    var hasHeader = looksLikeHeader(aoa[0]);
    if (!hasHeader) aoa = [HEADERS.slice()].concat(aoa);
    var model = modelFromAOA(aoa);
    return {
      error: model.rows.length ? null : 'No data rows were found.',
      rows: model.rows.length, cols: model.headers.length, hasHeader: hasHeader, delim: parsed.delim,
      warnings: model.warnings.slice(), aoa: aoa, model: model
    };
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

  var Core = {
    HEADERS: HEADERS, DAYS: DAYS, DAY_NAMES: DAY_NAMES, DEFAULT_ANCHORS_TEXT: DEFAULT_ANCHORS_TEXT, DURATION_PRESETS: DURATION_PRESETS,
    norm: norm, buildMap: buildMap, parseTime: parseTime, parseHM: parseHM, toHHMM: toHHMM, toColon: toColon, fmt12: fmt12, fmtDur: fmtDur, formatTimeOut: formatTimeOut,
    parseAnchorList: parseAnchorList, parseDate: parseDate, formatDateOut: formatDateOut, fmtDateShort: fmtDateShort,
    modelFromAOA: modelFromAOA, normalizeRow: normalizeRow, get: get, set: set, meetingOf: meetingOf, courseName: courseName,
    findConflicts: findConflicts, overlaps: overlaps, isAnchor: isAnchor, nearestAnchor: nearestAnchor, modelToAOA: modelToAOA, stats: stats, isBlank: isBlank,
    parseDelimited: parseDelimited, looksLikeHeader: looksLikeHeader, parsePaste: parsePaste, modelToTSV: modelToTSV,
    appendModel: appendModel, termDefaults: termDefaults, addRow: addRow, removeRow: removeRow
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core; else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
