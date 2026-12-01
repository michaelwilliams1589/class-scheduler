/* Class Scheduler UI. Vanilla JS, no build step. All data stays in the browser. */
(function () {
  'use strict';
  var C = window.Core;
  var STORE_KEY = 'class_scheduler_state_v1', SET_KEY = 'class_scheduler_settings_v1';
  var DEFAULT_SETTINGS = {
    theme: 'auto', colorMode: 'course', showWeekend: false, anchors: C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT), anchorLabel: '9/9/26',
    timeFormat: 'HHMM', dateFormat: 'MM/DD/YYYY', defaultDuration: 90, defaultBuilding: '', zoom: 1.15, snap: 7
  };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // ---------- state ----------
  var model = null;     // {headers,map,rows,nextId,sheetName,fileName}
  var settings = loadSettings();
  var ui = { selected: null, view: 'week', status: 'unscheduled', q: '', campus: '', subject: '', gRoom: '', gInst: '', gCampus: '' };
  var undoStack = [], redoStack = [], lastCoalesce = { key: null, t: 0 };
  var conflicts = [], conflictIdx = {};
  var dragState = null, lastDown = { t: 0, target: null };

  function loadSettings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(SET_KEY) || '{}'); } catch (e) {}
    var out = Object.assign({}, DEFAULT_SETTINGS, s);
    if (!Array.isArray(out.anchors) || !out.anchors.length) out.anchors = DEFAULT_SETTINGS.anchors.slice();
    return out;
  }
  function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) {} }
  function saveModel() {
    try {
      if (model) localStorage.setItem(STORE_KEY, JSON.stringify(model)); else localStorage.removeItem(STORE_KEY);
    } catch (e) { toast('Could not auto-save (browser storage is full or blocked). Export a backup.', { err: true }); }
  }
  function loadModel() {
    try {
      var m = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (m && m.headers && m.rows && m.map) return m;
    } catch (e) {}
    return null;
  }

  // ---------- helpers ----------
  function rowById(id) { return model && model.rows.find(function (r) { return r.id === id; }); }
  function g(row, k) { return C.get(model, row, k); }
  function setv(row, k, v) { C.set(model, row, k, v); }
  function mt(row) { return C.meetingOf(model, row); }
  function cname(row) { return C.courseName(model, row); }
  function timeRange(m) { return m.b != null ? C.fmt12(m.b) + (m.e != null ? '–' + C.fmt12(m.e) : '') : ''; }
  function dayStr(m) { return m.days.join(''); }
  function snapshot() { return JSON.stringify(model); }

  /** Mutate the model with undo support. `coalesce` merges rapid edits (typing) into one undo step. */
  function mutate(fn, opts) {
    opts = opts || {};
    var now = Date.now();
    if (!(opts.coalesce && lastCoalesce.key === opts.coalesce && now - lastCoalesce.t < 1500)) {
      undoStack.push(snapshot()); if (undoStack.length > 80) undoStack.shift();
      redoStack = [];
    }
    lastCoalesce = { key: opts.coalesce || null, t: now };
    fn();
    saveModel();
    refresh(opts);
  }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshot()); model = JSON.parse(undoStack.pop()); lastCoalesce = { key: null, t: 0 };
    if (ui.selected && !rowById(ui.selected)) ui.selected = null;
    saveModel(); refresh({ editor: true });
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot()); model = JSON.parse(redoStack.pop()); lastCoalesce = { key: null, t: 0 };
    if (ui.selected && !rowById(ui.selected)) ui.selected = null;
    saveModel(); refresh({ editor: true });
  }
  function setModel(m) {
    undoStack = []; redoStack = []; model = m; ui.selected = null;
    ui.gRoom = ui.gInst = ui.gCampus = ui.q = ui.campus = ui.subject = '';
    $('search').value = '';
    saveModel(); refresh({ editor: true });
  }

  function toast(msg, o) {
    o = o || {};
    var el = document.createElement('div'); el.className = 'toast' + (o.err ? ' err' : '');
    el.innerHTML = '<span>' + esc(msg) + '</span>';
    if (o.undo) {
      var b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = function () { undo(); el.remove(); }; el.appendChild(b);
    }
    $('toasts').appendChild(el);
    setTimeout(function () { el.remove(); }, o.err ? 7000 : 4500);
  }

  // ---------- color ----------
  function hashHue(str) {
    var h = 0; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return (h * 137.508) % 360 | 0;
  }
  function colorKey(row, m) {
    switch (settings.colorMode) {
      case 'room': return m.roomKey || 'none';
      case 'instructor': return m.instKey || 'none';
      case 'campus': return String(g(row, 'CAMPUS_DESC'));
      default: return cname(row);
    }
  }
  function hueOf(row, m) { return hashHue(colorKey(row, m)); }

  // ---------- filtering ----------
  function isOffAnchor(m) { return m.b != null && !C.isAnchor(m.b, settings.anchors); }
  function rowText(row) {
    var m = mt(row);
    return [cname(row), g(row, 'TITLE_SHORT_DESC'), g(row, 'COURSE_REFERENCE_NUMBER'), g(row, 'CAMPUS_DESC'), m.bld, m.room, m.instName, g(row, 'SCHEDULE_DESC')].join(' ').toLowerCase();
  }
  function sidebarRows() {
    var q = ui.q.trim().toLowerCase();
    return model.rows.filter(function (r) {
      var m = mt(r);
      if (ui.status === 'unscheduled' && m.scheduled) return false;
      if (ui.status === 'scheduled' && !m.scheduled) return false;
      if (ui.status === 'problem' && !(conflictIdx[r.id] || (m.scheduled && isOffAnchor(m)))) return false;
      if (ui.campus && g(r, 'CAMPUS_DESC') !== ui.campus) return false;
      if (ui.subject && g(r, 'SUBJECT') !== ui.subject) return false;
      if (q && rowText(r).indexOf(q) < 0) return false;
      return true;
    });
  }
  function gridRows() {
    return model.rows.filter(function (r) {
      var m = mt(r); if (!m.scheduled) return false;
      if (ui.gRoom && m.roomKey !== ui.gRoom) return false;
      if (ui.gInst && m.instKey !== ui.gInst) return false;
      if (ui.gCampus && g(r, 'CAMPUS_DESC') !== ui.gCampus) return false;
      return true;
    });
  }
  function uniq(arr) { return Array.from(new Set(arr.filter(function (x) { return x !== '' && x != null; }))).sort(); }

  // ---------- refresh ----------
  function refresh(o) {
    o = o || {};
    conflicts = C.findConflicts(model || { rows: [] });
    conflictIdx = {};
    conflicts.forEach(function (c) { (conflictIdx[c.a] = conflictIdx[c.a] || []).push(c); (conflictIdx[c.b] = conflictIdx[c.b] || []).push(c); });
    var has = !!(model && model.rows.length);
    $('welcome').hidden = has;
    $('toolbar').hidden = !has;
    $('viewWeek').hidden = !has || ui.view !== 'week';
    $('viewTable').hidden = !has || ui.view !== 'table';
    $('btnExport').disabled = !has; $('btnPrint').disabled = !has;
    $('btnUndo').disabled = !undoStack.length; $('btnRedo').disabled = !redoStack.length;
    $('app').classList.toggle('no-data', !has);
    renderHeader(has);
    if (has) {
      renderFilters(); renderSidebar(); renderGrid(); renderTable(); renderPrintBits();
      if (o.editor) renderEditor(); else updateEditorLive();
    } else {
      $('editor').hidden = true;
    }
  }

  function renderHeader(has) {
    var b = $('conflictBadge');
    if (!has) { b.hidden = true; $('termLabel').textContent = 'Banner template'; return; }
    b.hidden = false;
    var n = conflicts.length;
    b.className = 'badge-btn ' + (n ? 'bad' : 'ok');
    b.textContent = n ? '⚠ ' + n + ' conflict' + (n > 1 ? 's' : '') : '✓ No conflicts';
    var st = C.stats(model);
    var ap = model.rows.length ? C.get(model, model.rows[0], 'ACADEMIC_PERIOD') : '';
    $('termLabel').textContent = (ap ? 'Term ' + ap + ' · ' : '') + st.scheduled + ' / ' + st.total + ' scheduled' + (model.fileName ? ' · ' + model.fileName : '');
    $('progressText').textContent = st.scheduled + ' / ' + st.total;
    var f = $('progressFill'); f.style.width = (st.total ? 100 * st.scheduled / st.total : 0) + '%'; f.classList.toggle('done', st.total > 0 && st.scheduled === st.total);
  }

  function fillSelect(sel, opts, cur, allLabel) {
    var html = '<option value="">' + esc(allLabel) + '</option>' + opts.map(function (o) {
      var v = typeof o === 'string' ? o : o.v, l = typeof o === 'string' ? o : o.l; return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
    if (sel.dataset.sig !== html) { sel.innerHTML = html; sel.dataset.sig = html; }
    sel.value = cur;
  }
  function knownRooms() {
    var map = {};
    model.rows.forEach(function (r) { var m = mt(r); if (m.roomKey) map[m.roomKey] = { v: m.roomKey, l: (m.bld ? m.bld + ' ' : '') + m.room, bld: m.bld, room: m.room, n: (map[m.roomKey] ? map[m.roomKey].n : 0) + 1 }; });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.l.localeCompare(b.l, undefined, { numeric: true }); });
  }
  function knownInstructors() {
    var map = {};
    model.rows.forEach(function (r) {
      var m = mt(r); if (!m.instKey) return;
      var e = map[m.instKey] || { v: m.instKey, l: m.instName, id: String(g(r, 'PRIMARY_INSTRUCTOR_ID')).trim(), first: String(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim(), last: String(g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim(), n: 0 };
      e.n++; map[m.instKey] = e;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.l.localeCompare(b.l); });
  }
  function renderFilters() {
    fillSelect($('fCampus'), uniq(model.rows.map(function (r) { return g(r, 'CAMPUS_DESC'); })), ui.campus, 'All campuses');
    fillSelect($('fSubject'), uniq(model.rows.map(function (r) { return g(r, 'SUBJECT'); })), ui.subject, 'All subjects');
    fillSelect($('gRoom'), knownRooms(), ui.gRoom, 'All');
    fillSelect($('gInstructor'), knownInstructors(), ui.gInst, 'All');
    fillSelect($('gCampus'), uniq(model.rows.map(function (r) { return g(r, 'CAMPUS_DESC'); })), ui.gCampus, 'All');
    $('btnClearFilters').hidden = !(ui.gRoom || ui.gInst || ui.gCampus);
    $('colorMode').value = settings.colorMode; $('showWeekend').checked = settings.showWeekend; $('zoom').value = settings.zoom;
    document.querySelectorAll('#statusSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.status === ui.status); });
    document.querySelectorAll('#viewSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === ui.view); });
  }

  // ---------- sidebar ----------
  function renderSidebar() {
    var rows = sidebarRows(), el = $('sectionList');
    if (!rows.length) {
      el.innerHTML = '<div class="empty">' + (ui.status === 'unscheduled' && !ui.q && !ui.campus && !ui.subject ? '🎉 Every section is scheduled.' : 'No sections match.') + '</div>';
      return;
    }
    el.innerHTML = rows.map(function (r) {
      var m = mt(r), cf = conflictIdx[r.id], off = m.scheduled && isOffAnchor(m);
      var cls = 'sec ' + (cf ? 's-bad' : m.scheduled ? 's-done' : 's-todo') + (r.id === ui.selected ? ' selected' : '');
      var pills = [];
      if (m.scheduled) pills.push('<span class="pill ok">' + esc(dayStr(m)) + ' ' + esc(timeRange(m)) + '</span>');
      else pills.push('<span class="pill warn">Not scheduled</span>');
      if (m.bld || m.room) pills.push('<span class="pill">' + esc((m.bld + ' ' + m.room).trim()) + '</span>');
      if (m.instName) pills.push('<span class="pill">' + esc(m.instName) + '</span>');
      if (cf) pills.push('<span class="pill bad">⚠ conflict</span>');
      if (off) pills.push('<span class="pill warn" title="Starts off an anchor time">off-anchor</span>');
      if (r.isNew) pills.push('<span class="pill">new</span>');
      var crn = g(r, 'COURSE_REFERENCE_NUMBER');
      return '<div class="' + cls + '" draggable="true" data-id="' + r.id + '"><div class="t1"><span>' + esc(cname(r)) + '</span><span class="muted small">' + (crn ? 'CRN ' + esc(crn) : '') + '</span></div>' +
        '<div class="t2">' + esc(g(r, 'TITLE_SHORT_DESC')) + ' · ' + esc(String(g(r, 'CAMPUS_DESC')).replace('OSUIT-', '')) + '</div><div class="t3">' + pills.join('') + '</div></div>';
    }).join('');
  }

  // ---------- grid ----------
  function gridDays() { return settings.showWeekend ? C.DAYS : C.DAYS.slice(0, 5); }
  function gridRange(rows) {
    var lo = 6 * 60 + 30, hi = 18 * 60;
    rows.forEach(function (r) { var m = mt(r); if (m.b < lo) lo = Math.floor((m.b - 15) / 60) * 60; if (m.e > hi) hi = Math.ceil((m.e + 15) / 60) * 60; });
    // keep anchors in view
    return { lo: Math.max(0, lo), hi: Math.min(24 * 60, hi) };
  }
  function layoutDay(items) {
    items.sort(function (a, b) { return a.m.b - b.m.b || b.m.e - a.m.e; });
    var clusters = [], cur = null;
    items.forEach(function (it) {
      if (!cur || it.m.b >= cur.end) { cur = { items: [], end: 0 }; clusters.push(cur); }
      cur.items.push(it); cur.end = Math.max(cur.end, it.m.e);
    });
    clusters.forEach(function (cl) {
      var lanes = [];
      cl.items.forEach(function (it) {
        var i = 0; while (lanes[i] != null && lanes[i] > it.m.b) i++;
        lanes[i] = it.m.e; it.lane = i;
      });
      cl.items.forEach(function (it) { it.lanes = lanes.length; });
    });
    return items;
  }

  function renderGrid() {
    var rows = gridRows(), days = gridDays(), px = settings.zoom, rg = gridRange(rows);
    var H = (rg.hi - rg.lo) * px, axisW = 122;
    var cols = axisW + 'px repeat(' + days.length + ', minmax(110px, 1fr))';
    var html = '<div class="ghead" style="grid-template-columns:' + cols + '"><div class="gh-time">Time</div>' + days.map(function (d) { return '<div>' + C.DAY_NAMES[d] + '</div>'; }).join('') + '</div>';
    html += '<div class="gbody" style="grid-template-columns:' + cols + ';height:' + H + 'px">';
    // axis
    var ax = '';
    for (var h = Math.ceil(rg.lo / 60); h * 60 <= rg.hi; h++) ax += '<span class="hr" style="top:' + ((h * 60 - rg.lo) * px) + 'px">' + C.fmt12(h * 60).replace(':00', '') + '</span>';
    var lastY = -99, lane = 0;
    settings.anchors.forEach(function (a) {
      if (a < rg.lo || a > rg.hi) return;
      var y = (a - rg.lo) * px; lane = (y - lastY < 11) ? (lane + 1) % 2 : 0; lastY = y;
      ax += '<span class="an" style="top:' + y + 'px;left:' + (lane ? 84 : 46) + 'px" title="Anchor ' + C.fmt12(a) + '">' + C.fmt12(a).replace(' AM', 'a').replace(' PM', 'p') + '</span>';
    });
    html += '<div class="gaxis">' + ax + '</div>';
    html += '<div class="glines" style="left:' + axisW + 'px">';
    for (h = Math.ceil(rg.lo / 60); h * 60 <= rg.hi; h++) html += '<div class="hl" style="top:' + ((h * 60 - rg.lo) * px) + 'px"></div>';
    settings.anchors.forEach(function (a) { if (a >= rg.lo && a <= rg.hi) html += '<div class="al" style="top:' + ((a - rg.lo) * px) + 'px"></div>'; });
    html += '</div>';
    days.forEach(function (d) {
      var items = rows.map(function (r) { return { r: r, m: mt(r) }; }).filter(function (x) { return x.m.days.indexOf(d) >= 0; });
      layoutDay(items);
      html += '<div class="gcol" data-day="' + d + '">' + items.map(function (it) {
        var m = it.m, r = it.r, top = (m.b - rg.lo) * px, hgt = Math.max(18, (m.e - m.b) * px - 1);
        var w = 100 / it.lanes, left = it.lane * w;
        var cf = conflictIdx[r.id], dim = ui.selected && ui.selected !== r.id && false;
        var cls = 'blk' + (r.id === ui.selected ? ' selected' : '') + (cf ? ' conflict' : '') + (isOffAnchor(m) ? ' offanchor' : '') + (dim ? ' dim' : '');
        var big = hgt >= 44;
        return '<div class="' + cls + '" draggable="true" data-id="' + r.id + '" data-day="' + d + '" style="--h:' + hueOf(r, m) + ';top:' + top + 'px;height:' + hgt + 'px;left:calc(' + left + '% + 1px);width:calc(' + w + '% - 2px)" title="' + esc(cname(r) + ' · ' + g(r, 'TITLE_SHORT_DESC') + '\n' + dayStr(m) + ' ' + timeRange(m) + '\n' + (m.bld + ' ' + m.room).trim() + '\n' + m.instName + (isOffAnchor(m) ? '\n(starts off an anchor time)' : '')) + '">' +
          (cf ? '<span class="warn-ico">⚠</span>' : '') + '<b>' + esc(cname(r)) + '</b> ' + (big ? '<span class="bt">' + esc(g(r, 'TITLE_SHORT_DESC')) + '</span>' : '') +
          '<div class="bt">' + esc(timeRange(m)) + (hgt >= 32 ? ' · ' + esc((m.bld + ' ' + m.room).trim()) : '') + '</div>' +
          (big && m.instName ? '<div class="bt">' + esc(m.instName) + '</div>' : '') + '</div>';
      }).join('') + '</div>';
    });
    html += '</div>';
    if (!rows.length) html += '<div class="grid-empty">Nothing on the grid yet. Drag a section from the list onto a day, or pick a section and click a time slot.</div>';
    $('gridWrap').innerHTML = html;
    $('gridWrap').dataset.lo = rg.lo; $('gridWrap').dataset.px = px;
  }

  // ---------- table ----------
  function tableHTML(rows) {
    return '<table class="sched"><thead><tr><th>Course</th><th>Title</th><th>CRN</th><th>Campus</th><th>Type</th><th>Days</th><th>Time</th><th>Room</th><th>Instructor</th><th>Dates</th><th>Notes</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var m = mt(r), notes = [];
        if (!m.scheduled) notes.push('Not scheduled');
        if (conflictIdx[r.id]) notes.push('⚠ ' + conflictIdx[r.id].map(function (c) { return c.type; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(' + ') + ' conflict');
        if (m.scheduled && isOffAnchor(m)) notes.push('Off-anchor start');
        return '<tr class="row' + (r.id === ui.selected ? ' selected' : '') + '" data-id="' + r.id + '"><td><b>' + esc(cname(r)) + '</b></td><td>' + esc(g(r, 'TITLE_SHORT_DESC')) + '</td><td>' + esc(g(r, 'COURSE_REFERENCE_NUMBER')) + '</td><td>' + esc(String(g(r, 'CAMPUS_DESC')).replace('OSUIT-', '')) +
          '</td><td>' + esc(g(r, 'MEETING_TYPE')) + '</td><td>' + esc(dayStr(m)) + '</td><td>' + esc(timeRange(m)) + '</td><td>' + esc((m.bld + ' ' + m.room).trim()) + '</td><td>' + esc(m.instName) +
          '</td><td>' + esc(m.sd ? C.fmtDateShort(m.sd) + (m.ed ? '–' + C.fmtDateShort(m.ed) : '') : '') + '</td><td>' + esc(notes.join('; ')) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function renderTable() {
    var rows = model.rows.slice().sort(function (a, b) { return cname(a).localeCompare(cname(b), undefined, { numeric: true }) || String(g(a, 'COURSE_REFERENCE_NUMBER')).localeCompare(String(g(b, 'COURSE_REFERENCE_NUMBER'))); });
    $('tableWrap').innerHTML = tableHTML(rows);
  }
  function renderPrintBits() {
    var f = [];
    if (ui.gRoom) f.push('Room: ' + ($('gRoom').selectedOptions[0] || {}).text);
    if (ui.gInst) f.push('Instructor: ' + ($('gInstructor').selectedOptions[0] || {}).text);
    if (ui.gCampus) f.push('Campus: ' + ui.gCampus);
    var st = C.stats(model), ap = C.get(model, model.rows[0], 'ACADEMIC_PERIOD');
    $('printHead').innerHTML = '<h1>Class Schedule' + (ap ? ' — Term ' + esc(ap) : '') + '</h1><p>' + st.scheduled + ' of ' + st.total + ' sections scheduled' + (f.length ? ' · ' + esc(f.join(' · ')) : ' · All rooms and instructors') + ' · Printed ' + new Date().toLocaleDateString() + '</p>';
    var rows = model.rows.slice().sort(function (a, b) { return cname(a).localeCompare(cname(b), undefined, { numeric: true }); });
    $('printTable').innerHTML = '<h2>All sections</h2>' + tableHTML(rows);
  }

  // ---------- editor ----------
  var PATTERNS = ['MW', 'TR', 'MWF', 'MTWR', 'M', 'T', 'W', 'R', 'F'];
  function durationOf(m) { return m.b != null && m.e != null && m.e > m.b ? m.e - m.b : null; }
  function currentRow() { return ui.selected ? rowById(ui.selected) : null; }

  function candidate(row, over) {
    var m = mt(row), c = Object.assign({}, m, over || {});
    return c;
  }
  function busyWith(row, key, value) {
    // would assigning this room/instructor clash at this section's current time?
    var m = mt(row); if (!m.scheduled) return false;
    return model.rows.some(function (o) {
      if (o.id === row.id) return false;
      var om = mt(o); if (!om.scheduled) return false;
      return (om[key] === value) && C.overlaps(m, om);
    });
  }

  function roomChipsHTML(row) {
    var m = mt(row), rooms = knownRooms();
    if (!rooms.length) return '';
    return '<div class="muted small" style="margin:8px 0 4px">Rooms in use <span>(red = busy at this time)</span></div><div class="chips">' + rooms.map(function (rm) {
      var on = m.roomKey === rm.v, busy = !on && busyWith(row, 'roomKey', rm.v);
      return '<button class="chip' + (on ? ' on' : '') + (busy ? ' busy' : '') + '" data-room="' + esc(rm.v) + '" title="' + (busy ? 'Busy at this time' : '') + '">' + esc(rm.l) + '</button>';
    }).join('') + '</div>';
  }
  function instChipsHTML(row) {
    var m = mt(row), insts = knownInstructors();
    if (!insts.length) return '';
    return '<div class="chips" style="margin-bottom:8px">' + insts.map(function (i) {
      var on = m.instKey === i.v, busy = !on && busyWith(row, 'instKey', i.v);
      return '<button class="chip' + (on ? ' on' : '') + (busy ? ' busy' : '') + '" data-inst="' + esc(i.v) + '" title="' + (busy ? 'Teaching another section at this time' : '') + '">' + esc(i.l) + '</button>';
    }).join('') + '<button class="chip off" data-inst="">Clear</button></div>';
  }

  function renderEditor() {
    var ed = $('editor'), row = currentRow();
    if (!row) { ed.hidden = true; ed.innerHTML = ''; return; }
    ed.hidden = false;
    var m = mt(row), dur = durationOf(m), anchors = settings.anchors;
    var daySet = m.days;
    var idx = model.rows.indexOf(row);
    var ms = ['CLAS', 'LAB', 'INT', 'EXAM', 'SEM', 'ONLN'].concat(uniq(model.rows.map(function (r) { return String(g(r, 'MEETING_TYPE')).trim(); }))).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var blds = uniq(model.rows.map(function (r) { return String(g(r, 'BUILDING')).trim(); }));
    var endAnchors = m.b != null ? anchors.filter(function (a) { return a - m.b >= 20 && a - m.b <= 360; }) : [];
    var html = '';
    html += '<div class="ed-head"><div class="ed-title"><div><h2>' + esc(cname(row)) + ' <span class="muted" style="font-weight:400">' + esc(g(row, 'TITLE_SHORT_DESC')) + '</span></h2>' +
      '<div class="ed-sub">CRN ' + esc(g(row, 'COURSE_REFERENCE_NUMBER') || '—') + ' · ' + esc(g(row, 'CAMPUS_DESC')) + ' · ' + esc(g(row, 'SCHEDULE_DESC')) + (g(row, 'INSTRUCTION_METHOD_DESC') ? ' · ' + esc(g(row, 'INSTRUCTION_METHOD_DESC')) : '') + (row.isNew ? ' · new row' : '') + '</div></div>' +
      '<div class="ed-nav"><button class="icon-btn" data-act="prev" title="Previous section" aria-label="Previous">↑</button><button class="icon-btn" data-act="next" title="Next section" aria-label="Next">↓</button><button class="icon-btn" data-act="close" title="Close (Esc)" aria-label="Close">✕</button></div></div>' +
      '<div id="edConf"></div></div><div class="ed-body">';

    html += '<div class="ed-sec"><h4>Days</h4><div class="chips">' + PATTERNS.map(function (p) { return '<button class="chip' + (p === dayStr(m) ? ' on' : '') + '" data-pattern="' + p + '">' + p + '</button>'; }).join('') + '<button class="chip off" data-pattern="">None</button></div>' +
      '<div class="daybtns">' + C.DAYS.map(function (d) { return '<button class="daybtn' + (daySet.indexOf(d) >= 0 ? ' on' : '') + (d === 'S' || d === 'U' ? ' wk' : '') + '" data-day="' + d + '" title="' + C.DAY_NAMES[d] + '">' + d + '</button>'; }).join('') + '</div></div>';

    html += '<div class="ed-sec"><h4>Start time</h4><div class="chips">' + anchors.map(function (a) { return '<button class="chip' + (m.b === a ? ' on' : '') + '" data-start="' + a + '">' + C.fmt12(a).replace(' ', '&nbsp;') + '</button>'; }).join('') + '</div>' +
      '<div class="two" style="margin-top:8px"><label class="f">Custom start (e.g. 6:00 PM)<input type="time" data-time="begin" value="' + (m.b != null ? C.toColon(m.b) : '') + '"></label>' +
      '<label class="f">Snap end to anchor<select data-endanchor><option value="">—</option>' + endAnchors.map(function (a) { return '<option value="' + a + '"' + (m.e === a ? ' selected' : '') + '>' + C.fmt12(a) + ' (' + C.fmtDur(a - m.b) + ')</option>'; }).join('') + '</select></label></div></div>';

    html += '<div class="ed-sec"><h4>Length</h4><div class="chips">' + C.DURATION_PRESETS.map(function (p) { return '<button class="chip' + (dur === p.min ? ' on' : '') + '" data-dur="' + p.min + '">' + p.label + '</button>'; }).join('') + '</div>' +
      '<div class="two" style="margin-top:8px"><label class="f">End time<input type="time" data-time="end" value="' + (m.end != null ? C.toColon(m.end) : '') + '"></label>' +
      '<label class="f">Minutes<input type="number" min="5" step="5" data-minutes value="' + (dur || '') + '"></label></div>' +
      '<div class="time-readout">' + (m.scheduled ? esc(dayStr(m)) + ' · ' + esc(timeRange(m)) + ' (' + C.fmtDur(dur) + ')' : '<span class="muted">Pick days and a start time</span>') + '</div>' +
      '<div id="edOff"></div></div>';

    html += '<div class="ed-sec"><h4>Room</h4><div class="two"><label class="f">Building<input type="text" list="dlBld" data-field="BUILDING" value="' + esc(g(row, 'BUILDING')) + '" placeholder="e.g. CEC"></label>' +
      '<label class="f">Room<input type="text" data-field="ROOM" value="' + esc(g(row, 'ROOM')) + '" placeholder="e.g. 104"></label></div>' +
      '<datalist id="dlBld">' + blds.map(function (b) { return '<option value="' + esc(b) + '">'; }).join('') + '</datalist>' +
      '<div id="roomChips">' + roomChipsHTML(row) + '</div></div>';

    html += '<div class="ed-sec"><h4>Instructor</h4><div id="instChips">' + instChipsHTML(row) + '</div>' +
      '<div class="two"><label class="f">First name<input type="text" data-field="PRIMARY_INSTRUCTOR_FIRST_NAME" value="' + esc(g(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME')) + '"></label>' +
      '<label class="f">Last name<input type="text" data-field="PRIMARY_INSTRUCTOR_LAST_NAME" value="' + esc(g(row, 'PRIMARY_INSTRUCTOR_LAST_NAME')) + '"></label></div>' +
      '<div class="two" style="margin-top:8px"><label class="f">ID<input type="text" data-field="PRIMARY_INSTRUCTOR_ID" value="' + esc(g(row, 'PRIMARY_INSTRUCTOR_ID')) + '"></label>' +
      '<label class="f">% responsibility<input type="number" min="0" max="100" data-field="PERCENTAGE_OF_RESPONSIBILITY" value="' + esc(g(row, 'PERCENTAGE_OF_RESPONSIBILITY')) + '" placeholder="100"></label></div></div>';

    html += '<div class="ed-sec"><h4>Meeting &amp; term dates</h4><div class="two"><label class="f">Meeting type<input type="text" list="dlMt" data-field="MEETING_TYPE" value="' + esc(g(row, 'MEETING_TYPE')) + '" placeholder="CLAS"></label>' +
      '<datalist id="dlMt">' + ms.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist><span></span></div>' +
      '<div class="two" style="margin-top:8px"><label class="f">Start date<input type="date" data-date="START_DATE" value="' + esc(/^\d{4}-/.test(g(row, 'START_DATE')) ? g(row, 'START_DATE') : '') + '"></label>' +
      '<label class="f">End date<input type="date" data-date="END_DATE" value="' + esc(/^\d{4}-/.test(g(row, 'END_DATE')) ? g(row, 'END_DATE') : '') + '"></label></div>' +
      '<div class="ed-actions"><button class="btn small" data-act="copydates">Copy these dates to all sections</button></div></div>';

    html += '<div class="ed-sec"><h4>Enrollment restrictions</h4><div class="three"><label class="f">Major restriction?<select data-field="MAJOR_RESTRICTION">' +
      ['', 'Y', 'N'].map(function (o) { return '<option value="' + o + '"' + (String(g(row, 'MAJOR_RESTRICTION')).trim() === o ? ' selected' : '') + '>' + (o || '—') + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Which major?<input type="text" data-field="MAJOR" value="' + esc(String(g(row, 'MAJOR')).trim()) + '"></label>' +
      '<label class="f">Permission needed?<select data-field="SPECIAL_PERMISSION">' + ['', 'Y', 'N'].map(function (o) { return '<option value="' + o + '"' + (String(g(row, 'SPECIAL_PERMISSION')).trim() === o ? ' selected' : '') + '>' + (o || '—') + '</option>'; }).join('') + '</select></label></div></div>';

    html += '<div class="ed-sec"><h4>Actions</h4><div class="ed-actions"><button class="btn small" data-act="clear">Clear time &amp; room</button>' +
      '<button class="btn small" data-act="dup">Duplicate to new section</button><button class="btn small" data-act="dupmeet" title="Same CRN, e.g. a lab meeting">Add 2nd meeting (same CRN)</button>' +
      (row.isNew ? '<button class="btn small danger" data-act="delete">Delete this row</button>' : '') + '</div>' +
      '<div class="muted small" style="margin-top:6px">Section ' + (idx + 1) + ' of ' + model.rows.length + '</div></div>';
    html += '</div>';
    ed.innerHTML = html;
    updateEditorLive();
  }

  /** Update the conflict / anchor notes without rebuilding inputs (keeps typing focus). */
  function updateEditorLive() {
    var row = currentRow(), box = $('edConf'); if (!row || !box) return;
    var cfs = conflictIdx[row.id] || [], parts = [];
    var seen = {};
    cfs.forEach(function (c) {
      var other = c.a === row.id ? c.b : c.a, o = rowById(other); if (!o) return;
      var key = c.type + other; if (seen[key]) return; seen[key] = 1;
      parts.push('<div class="note bad">⚠ ' + (c.type === 'room' ? 'Room conflict' : 'Instructor conflict') + ' (' + esc(c.label) + ', ' + c.days.join('') + ') with <a data-jump="' + other + '">' + esc(cname(o)) + (g(o, 'COURSE_REFERENCE_NUMBER') ? ' · CRN ' + esc(g(o, 'COURSE_REFERENCE_NUMBER')) : '') + '</a></div>');
    });
    var m = mt(row);
    if (!cfs.length && m.scheduled) parts.push('<div class="note ok">✓ No room or instructor conflicts</div>');
    box.innerHTML = parts.join('');
    var off = $('edOff'); if (off) off.innerHTML = (m.scheduled || m.b != null) && isOffAnchor(m) ? '<div class="note warn">Heads up: ' + C.fmt12(m.b) + ' is not an anchor time. That is fine for evening or special classes.</div>' : '';
    var rc = $('roomChips'), ic = $('instChips'); if (rc) rc.innerHTML = roomChipsHTML(row); if (ic) ic.innerHTML = instChipsHTML(row);
    var tr = document.querySelector('#editor .time-readout');
    if (tr && m.scheduled) tr.textContent = dayStr(m) + ' · ' + timeRange(m) + ' (' + C.fmtDur(durationOf(m)) + ')';
  }

  function select(id, o) {
    o = o || {};
    ui.selected = id; renderSidebar(); renderGrid(); renderTable(); renderEditor();
    var el = document.querySelector('#sectionList .sec[data-id="' + id + '"]'); if (el && o.scroll !== false) el.scrollIntoView({ block: 'nearest' });
    if (window.innerWidth <= 820) $('sidebar').classList.remove('open');
  }
  function closeEditor() { ui.selected = null; $('editor').hidden = true; renderSidebar(); renderGrid(); renderTable(); }

  // Edit helpers --------------------------------------------------------
  function setDays(row, days) { C.DAYS.forEach(function (d) { setv(row, d, days.indexOf(d) >= 0 ? d : ''); }); }
  function setTimes(row, b, e) {
    setv(row, 'BEGIN_TIME', b == null ? '' : C.toHHMM(b));
    setv(row, 'END_TIME', e == null ? '' : C.toHHMM(e));
  }
  function ensureDefaults(row) {
    if (C.isBlank(g(row, 'MEETING_TYPE'))) setv(row, 'MEETING_TYPE', 'CLAS');
    if (C.isBlank(g(row, 'BUILDING')) && settings.defaultBuilding) setv(row, 'BUILDING', settings.defaultBuilding);
    // reuse term dates from other sections if empty
    if (C.isBlank(g(row, 'START_DATE')) || C.isBlank(g(row, 'END_DATE'))) {
      var src = model.rows.find(function (r) { return /^\d{4}-/.test(g(r, 'START_DATE')) && /^\d{4}-/.test(g(r, 'END_DATE')); });
      if (src) { if (C.isBlank(g(row, 'START_DATE'))) setv(row, 'START_DATE', g(src, 'START_DATE')); if (C.isBlank(g(row, 'END_DATE'))) setv(row, 'END_DATE', g(src, 'END_DATE')); }
    }
  }
  function applyStart(row, start) {
    var m = mt(row), dur = durationOf(m) || settings.defaultDuration;
    setTimes(row, start, Math.min(start + dur, 24 * 60 - 1)); ensureDefaults(row);
  }

  function place(id, day, start, fromDay) {
    var row = rowById(id); if (!row) return;
    var label = '';
    mutate(function () {
      var m = mt(row), days = m.days.slice();
      if (!days.length) days = [day];
      else if (fromDay && fromDay !== day && days.indexOf(fromDay) >= 0) days = days.map(function (d) { return d === fromDay ? day : d; }).filter(function (d, i, a) { return a.indexOf(d) === i; });
      else if (days.indexOf(day) < 0) days.push(day);
      setDays(row, C.DAYS.filter(function (d) { return days.indexOf(d) >= 0; }));
      applyStart(row, start);
      var nm = mt(row); label = cname(row) + ' → ' + dayStr(nm) + ' ' + timeRange(nm);
    }, { editor: ui.selected === id });
    toast(label, { undo: true });
    var after = conflictIdx[id]; if (after && after.length) toast('⚠ That placement creates a ' + after[0].type + ' conflict.', { err: true });
  }

  function yToMinute(col, clientY, shift, offsetMin) {
    var rect = col.getBoundingClientRect(), wrap = $('gridWrap'), lo = +wrap.dataset.lo, px = +wrap.dataset.px;
    var min = lo + (clientY - rect.top) / px - (offsetMin || 0);
    if (!shift) { var a = C.nearestAnchor(min, settings.anchors, settings.snap); if (a != null) return a; }
    return Math.max(0, Math.min(24 * 60 - 5, Math.round(min / 5) * 5));
  }

  // ---------- events ----------
  function bind() {
    $('btnImport').onclick = $('welcomeImport').onclick = function () { $('fileInput').click(); };
    $('fileInput').onchange = function (e) { var f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; };
    $('btnDemo').onclick = $('welcomeDemo').onclick = loadDemo;
    $('btnExport').onclick = openExport;
    $('btnPrint').onclick = function () { ui.view === 'table' && false; renderPrintBits(); window.print(); };
    $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
    $('btnSettings').onclick = function () { openSettings(); };
    $('btnTheme').onclick = function () {
      var dark = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      settings.theme = dark ? 'light' : 'dark'; saveSettings(); applyTheme();
    };
    $('btnSidebar').onclick = function () { $('sidebar').classList.toggle('open'); };
    $('conflictBadge').onclick = function (e) { e.stopPropagation(); toggleConflictPop(); };
    document.addEventListener('click', function (e) { var p = $('conflictPop'); if (!p.hidden && !p.contains(e.target)) p.hidden = true; });

    // sidebar
    $('search').oninput = function (e) { ui.q = e.target.value; renderSidebar(); };
    $('fCampus').onchange = function (e) { ui.campus = e.target.value; renderSidebar(); };
    $('fSubject').onchange = function (e) { ui.subject = e.target.value; renderSidebar(); };
    $('statusSeg').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; ui.status = b.dataset.status; refresh(); };
    $('sectionList').onclick = function (e) { var s = e.target.closest('.sec'); if (s) select(+s.dataset.id, { scroll: false }); };
    $('sectionList').addEventListener('dragstart', function (e) {
      var s = e.target.closest('.sec'); if (!s) return;
      dragState = { id: +s.dataset.id, from: null, off: 0 }; e.dataTransfer.setData('text/plain', s.dataset.id); e.dataTransfer.effectAllowed = 'move';
    });

    // toolbar
    $('viewSeg').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; ui.view = b.dataset.view; refresh(); };
    $('gRoom').onchange = function (e) { ui.gRoom = e.target.value; refresh(); };
    $('gInstructor').onchange = function (e) { ui.gInst = e.target.value; refresh(); };
    $('gCampus').onchange = function (e) { ui.gCampus = e.target.value; refresh(); };
    $('btnClearFilters').onclick = function () { ui.gRoom = ui.gInst = ui.gCampus = ''; refresh(); };
    $('colorMode').onchange = function (e) { settings.colorMode = e.target.value; saveSettings(); renderGrid(); };
    $('showWeekend').onchange = function (e) { settings.showWeekend = e.target.checked; saveSettings(); renderGrid(); };
    $('zoom').oninput = function (e) { settings.zoom = +e.target.value; saveSettings(); renderGrid(); };

    // grid
    var gw = $('gridWrap');
    gw.addEventListener('click', function (e) {
      var b = e.target.closest('.blk');
      if (b) { select(+b.dataset.id); return; }
      var col = e.target.closest('.gcol'); if (!col) return;
      if (!ui.selected) { toast('Pick a section first (click one in the list or on the grid), then click a time slot.'); return; }
      place(ui.selected, col.dataset.day, yToMinute(col, e.clientY, e.shiftKey, 0), null);
    });
    gw.addEventListener('mousemove', function (e) {
      var col = e.target.closest('.gcol'); gw.querySelectorAll('.hint-line').forEach(function (n) { n.remove(); });
      if (!col || e.target.closest('.blk') || !ui.selected) return;
      showHint(col, yToMinute(col, e.clientY, e.shiftKey, 0));
    });
    gw.addEventListener('mouseleave', function () { gw.querySelectorAll('.hint-line').forEach(function (n) { n.remove(); }); });
    gw.addEventListener('dragstart', function (e) {
      var b = e.target.closest('.blk'); if (!b) return;
      var rect = b.getBoundingClientRect(), px = settings.zoom;
      dragState = { id: +b.dataset.id, from: b.dataset.day, off: Math.max(0, (e.clientY - rect.top) / px) };
      e.dataTransfer.setData('text/plain', b.dataset.id); e.dataTransfer.effectAllowed = 'move';
    });
    gw.addEventListener('dragover', function (e) {
      var col = e.target.closest('.gcol'); if (!col || !dragState) return;
      e.preventDefault();
      gw.querySelectorAll('.gcol.drop-hot').forEach(function (n) { n.classList.remove('drop-hot'); }); col.classList.add('drop-hot');
      gw.querySelectorAll('.hint-line').forEach(function (n) { n.remove(); });
      showHint(col, yToMinute(col, e.clientY, e.shiftKey, dragState.off));
    });
    gw.addEventListener('dragleave', function (e) { if (!gw.contains(e.relatedTarget)) { gw.querySelectorAll('.gcol.drop-hot, .hint-line').forEach(function (n) { n.classList.remove('drop-hot'); if (n.classList.contains('hint-line')) n.remove(); }); } });
    gw.addEventListener('drop', function (e) {
      var col = e.target.closest('.gcol'); if (!col || !dragState) return;
      e.preventDefault();
      var ds = dragState; dragState = null;
      place(ds.id, col.dataset.day, yToMinute(col, e.clientY, e.shiftKey, ds.off), ds.from);
    });
    document.addEventListener('dragend', function () { dragState = null; document.querySelectorAll('.drop-hot, .hint-line').forEach(function (n) { n.classList.remove('drop-hot'); if (n.classList.contains('hint-line')) n.remove(); }); });

    $('tableWrap').onclick = function (e) { var r = e.target.closest('tr.row'); if (r) select(+r.dataset.id); };

    // editor (delegated)
    var ed = $('editor');
    document.addEventListener('mousedown', function (e) { lastDown = { t: Date.now(), target: e.target }; }, true);
    ed.addEventListener('click', onEditorClick);
    ed.addEventListener('input', onEditorInput);
    ed.addEventListener('change', onEditorChange);

    // settings, export, backup
    bindSettings();
    // global
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); }
      else if (e.key === 'Escape') {
        if (!$('settingsDrawer').hidden) closeDrawers();
        else if (!$('conflictPop').hidden) $('conflictPop').hidden = true;
        else if (ui.selected) closeEditor();
      }
    });
    // file drag & drop anywhere
    var depth = 0;
    window.addEventListener('dragenter', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { depth++; $('fileOverlay').hidden = false; } });
    window.addEventListener('dragleave', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { depth = Math.max(0, depth - 1); if (!depth) $('fileOverlay').hidden = true; } });
    window.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) e.preventDefault(); });
    window.addEventListener('drop', function (e) {
      depth = 0; $('fileOverlay').hidden = true;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { e.preventDefault(); importFile(e.dataTransfer.files[0]); }
    });
    window.addEventListener('beforeunload', function () { saveModel(); });
  }

  function showHint(col, min) {
    var wrap = $('gridWrap'), lo = +wrap.dataset.lo, px = +wrap.dataset.px;
    var d = document.createElement('div'); d.className = 'hint-line'; d.style.top = ((min - lo) * px) + 'px';
    d.innerHTML = '<span>' + C.fmt12(min) + (C.isAnchor(min, settings.anchors) ? ' ⚓' : '') + '</span>'; col.appendChild(d);
  }

  function onEditorClick(e) {
    var row = currentRow(); if (!row) return;
    var t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.jump) { select(+t.dataset.jump); return; }
    var ds = t.dataset;
    if (ds.act === 'close') return closeEditor();
    if (ds.act === 'prev' || ds.act === 'next') {
      var list = sidebarRows(); if (!list.some(function (r) { return r.id === row.id; })) list = model.rows;
      var i = list.findIndex(function (r) { return r.id === row.id; }), n = list[(i + (ds.act === 'next' ? 1 : -1) + list.length) % list.length];
      return select(n.id);
    }
    if (ds.pattern !== undefined) return mutate(function () { setDays(row, ds.pattern.split('')); if (ds.pattern && mt(row).b != null) ensureDefaults(row); }, { editor: true });
    if (ds.day) return mutate(function () { var days = mt(row).days.slice(), i = days.indexOf(ds.day); if (i >= 0) days.splice(i, 1); else days.push(ds.day); setDays(row, days); }, { editor: true });
    if (ds.start) return mutate(function () { applyStart(row, +ds.start); }, { editor: true });
    if (ds.dur) return mutate(function () {
      var m = mt(row), b = m.b != null ? m.b : (settings.anchors[0] || 450);
      setTimes(row, b, b + +ds.dur); ensureDefaults(row);
    }, { editor: true });
    if (ds.room !== undefined) return mutate(function () {
      var rm = knownRooms().find(function (r) { return r.v === ds.room; }); if (rm) { setv(row, 'BUILDING', rm.bld); setv(row, 'ROOM', rm.room); }
    }, { editor: true });
    if (ds.inst !== undefined) return mutate(function () {
      var i = knownInstructors().find(function (x) { return x.v === ds.inst; });
      setv(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME', i ? i.first : ''); setv(row, 'PRIMARY_INSTRUCTOR_LAST_NAME', i ? i.last : ''); setv(row, 'PRIMARY_INSTRUCTOR_ID', i ? i.id : '');
      setv(row, 'PERCENTAGE_OF_RESPONSIBILITY', i ? (C.isBlank(g(row, 'PERCENTAGE_OF_RESPONSIBILITY')) ? 100 : g(row, 'PERCENTAGE_OF_RESPONSIBILITY')) : '');
    }, { editor: true });
    if (ds.act === 'clear') return mutate(function () { setDays(row, []); setTimes(row, null, null); setv(row, 'BUILDING', ''); setv(row, 'ROOM', ''); }, { editor: true });
    if (ds.act === 'copydates') {
      var sd = g(row, 'START_DATE'), ed = g(row, 'END_DATE');
      if (!/^\d{4}-/.test(sd) || !/^\d{4}-/.test(ed)) return toast('Set both a start and an end date first.', { err: true });
      return mutate(function () { model.rows.forEach(function (r) { setv(r, 'START_DATE', sd); setv(r, 'END_DATE', ed); }); }, { editor: true }), toast('Term dates copied to all ' + model.rows.length + ' sections.', { undo: true });
    }
    if (ds.act === 'dup' || ds.act === 'dupmeet') {
      var nid;
      mutate(function () {
        nid = model.nextId++;
        var copy = { id: nid, isNew: true, v: JSON.parse(JSON.stringify(row.v)) };
        if (ds.act === 'dup') setv(copy, 'COURSE_REFERENCE_NUMBER', '');
        else { setDays(copy, []); setTimes(copy, null, null); setv(copy, 'MEETING_TYPE', 'LAB'); setv(copy, 'BUILDING', ''); setv(copy, 'ROOM', ''); }
        model.rows.splice(model.rows.indexOf(row) + 1, 0, copy);
      });
      ui.status = ui.status === 'scheduled' ? 'all' : ui.status;
      select(nid); return toast(ds.act === 'dup' ? 'Duplicated. Set its times, then fill in the CRN in Banner.' : 'Added a second meeting row for the same CRN.', { undo: true });
    }
    if (ds.act === 'delete') { if (!confirm('Delete this added row?')) return; mutate(function () { model.rows.splice(model.rows.indexOf(row), 1); }); ui.selected = null; return refresh({ editor: true }); }
  }
  function onEditorInput(e) {
    var row = currentRow(), t = e.target; if (!row) return;
    if (t.dataset.field) {
      var f = t.dataset.field, v = t.value;
      if (f === 'PERCENTAGE_OF_RESPONSIBILITY') v = v === '' ? '' : Number(v);
      mutate(function () { setv(row, f, v); }, { coalesce: 'f:' + row.id + f });
    }
  }
  /** True when this change event was triggered by the user pressing a button inside the editor (don't rebuild the DOM under their click). */
  function pointerPending() { return Date.now() - lastDown.t < 600 && lastDown.target && lastDown.target.closest && lastDown.target.closest('#editor button, #editor a'); }
  function onEditorChange(e) {
    var row = currentRow(), t = e.target; if (!row) return;
    if (t.dataset.field) {
      if (t.tagName === 'SELECT') mutate(function () { setv(row, t.dataset.field, t.value); }, { coalesce: 'f:' + row.id + t.dataset.field });
      else if (/^PRIMARY_INSTRUCTOR_(FIRST|LAST)_NAME$|^PRIMARY_INSTRUCTOR_ID$/.test(t.dataset.field) && C.isBlank(g(row, 'PERCENTAGE_OF_RESPONSIBILITY'))) {
        mutate(function () { setv(row, 'PERCENTAGE_OF_RESPONSIBILITY', 100); });
        var pc = document.querySelector('#editor [data-field=PERCENTAGE_OF_RESPONSIBILITY]'); if (pc) pc.value = 100;
      }
      return;
    }
    if (t.dataset.date) { var v = t.value; return mutate(function () { setv(row, t.dataset.date, v); }, { editor: !pointerPending() }); }
    if (t.dataset.time) {
      var min = t.value ? C.parseTime(t.value) : null;
      return mutate(function () {
        var m = mt(row);
        if (t.dataset.time === 'begin') { if (min == null) setTimes(row, null, null); else { var d = durationOf(m) || settings.defaultDuration; setTimes(row, min, min + d); ensureDefaults(row); } }
        else { if (min != null && m.b != null && min > m.b) setv(row, 'END_TIME', C.toHHMM(min)); else if (min != null && m.b == null) toast('Pick a start time first.', { err: true }); else toast('End time must be after the start time.', { err: true }); }
      }, { editor: !pointerPending() });
    }
    if (t.dataset.minutes !== undefined) {
      var mins = parseInt(t.value, 10);
      return mutate(function () { var m = mt(row); if (m.b != null && mins >= 5) setv(row, 'END_TIME', C.toHHMM(Math.min(m.b + mins, 24 * 60 - 1))); }, { editor: !pointerPending() });
    }
    if (t.dataset.endanchor !== undefined) {
      if (!t.value) return;
      return mutate(function () { setv(row, 'END_TIME', C.toHHMM(+t.value)); }, { editor: !pointerPending() });
    }
  }

  // ---------- conflicts popover ----------
  function toggleConflictPop() {
    var p = $('conflictPop');
    if (!p.hidden) { p.hidden = true; return; }
    var offs = model.rows.filter(function (r) { var m = mt(r); return m.scheduled && isOffAnchor(m); });
    var html = '';
    if (!conflicts.length) html += '<h5>Conflicts</h5><div class="item">✓ No room or instructor conflicts.</div>';
    else {
      html += '<h5>Conflicts (' + conflicts.length + ')</h5>' + conflicts.map(function (c, i) {
        var a = rowById(c.a), b = rowById(c.b);
        return '<div class="item" data-c="' + i + '"><b>' + (c.type === 'room' ? '🏫 Room' : '👤 Instructor') + ': ' + esc(c.label) + '</b> <span class="muted small">' + c.days.join('') + '</span><br>' + esc(cname(a)) + ' (' + esc(timeRange(mt(a))) + ') ↔ ' + esc(cname(b)) + ' (' + esc(timeRange(mt(b))) + ')</div>';
      }).join('');
    }
    if (offs.length) html += '<h5>Starts off an anchor time (' + offs.length + ')</h5>' + offs.map(function (r) { return '<div class="item" data-r="' + r.id + '">' + esc(cname(r)) + ' <span class="muted small">' + esc(dayStr(mt(r)) + ' ' + timeRange(mt(r))) + '</span></div>'; }).join('');
    p.innerHTML = html; p.hidden = false;
    p.onclick = function (e) {
      var it = e.target.closest('.item'); if (!it) return;
      if (it.dataset.c != null) { var c = conflicts[+it.dataset.c]; ui.view = 'week'; ui.gRoom = ui.gInst = ui.gCampus = ''; p.hidden = true; select(c.a); refresh({ editor: true }); }
      else if (it.dataset.r) { p.hidden = true; select(+it.dataset.r); }
    };
  }

  // ---------- import / export ----------
  function needLib() { if (typeof XLSX === 'undefined') { toast('The Excel library did not load. Check your connection and reload.', { err: true }); return true; } return false; }
  function importFile(file) {
    if (needLib()) return;
    var reader = new FileReader();
    reader.onerror = function () { toast('Could not read that file.', { err: true }); };
    reader.onload = function () {
      try {
        var wb = XLSX.read(reader.result, { type: 'array', raw: true, cellDates: false });
        var best = null;
        wb.SheetNames.forEach(function (n) {
          var aoa = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false });
          var score = aoa.slice(0, 15).reduce(function (s, r) { return s + (r || []).filter(function (c) { return /^(COURSE_REFERENCE_NUMBER|SUBJECT|COURSE_NUMBER|BEGIN_TIME|END_TIME|ROOM)$/i.test(String(c).trim()); }).length; }, 0);
          if (!best || score > best.score) best = { n: n, aoa: aoa, score: score };
        });
        if (!best || !best.aoa.length) throw new Error('That file looks empty.');
        var m = C.modelFromAOA(best.aoa);
        if (!m.rows.length) throw new Error('No data rows were found under the header row.');
        m.sheetName = best.n; m.fileName = file.name;
        if (model && model.rows.length && !confirm('Replace the schedule you are working on with "' + file.name + '"? (You can undo this.)')) return;
        var prev = model ? snapshot() : null;
        setModel(m);
        if (prev) undoStack.push(prev);
        refresh();
        toast('Imported ' + m.rows.length + ' sections from ' + file.name + '.' + (m.warnings.length ? ' ' + m.warnings.length + ' column(s) added.' : ''));
        if (best.score < 3) toast('This does not look like a Banner schedule template. Check the columns.', { err: true });
      } catch (err) { console.error(err); toast('Import failed: ' + err.message, { err: true }); }
    };
    reader.readAsArrayBuffer(file);
  }
  function loadDemo() {
    if (model && model.rows.length && !confirm('Replace your current schedule with the demo data? (You can undo this.)')) return;
    var prev = model ? snapshot() : null;
    var m = C.modelFromAOA(window.DemoData.build()); m.sheetName = 'Sheet1'; m.fileName = 'demo (fake data)';
    setModel(m); if (prev) { undoStack.push(prev); refresh(); }
    toast('Demo loaded: all fake courses. Drag sections onto the grid to try it.');
  }

  function openExport() {
    var st = C.stats(model), un = st.total - st.scheduled, parts = [];
    parts.push('<div class="note ok">' + st.total + ' sections · ' + st.scheduled + ' scheduled</div>');
    if (un) parts.push('<div class="note warn">' + un + ' section' + (un > 1 ? 's are' : ' is') + ' not scheduled yet. They will export with blank times.</div>');
    if (st.conflicts.length) parts.push('<div class="note bad">⚠ ' + st.conflicts.length + ' unresolved conflict' + (st.conflicts.length > 1 ? 's' : '') + '.</div>');
    $('exportSummary').innerHTML = parts.join('');
    document.querySelectorAll('input[name=exTimeFmt]').forEach(function (r) { r.checked = r.value === settings.timeFormat; });
    $('exDateFmt').value = settings.dateFormat;
    var base = (model.fileName || 'Banner_Schedule').replace(/\.(xlsx|xls|csv)$/i, '').replace(/ \(fake data\)/, '');
    $('exFileName').value = (/_scheduled$/.test(base) ? base : base + '_scheduled') + '.xlsx';
    $('exportDialog').showModal();
  }
  function doExport() {
    if (needLib()) return;
    var tf = (document.querySelector('input[name=exTimeFmt]:checked') || {}).value || 'HHMM', df = $('exDateFmt').value;
    settings.timeFormat = tf; settings.dateFormat = df; saveSettings();
    var aoa = C.modelToAOA(model, { timeFormat: tf, dateFormat: df });
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = model.headers.map(function (h, c) {
      var w = Math.min(46, Math.max(8, h.length + 2)); aoa.slice(1, 40).forEach(function (r) { var s = r[c] == null ? '' : String(r[c]); if (s.length + 2 > w) w = Math.min(46, s.length + 2); }); return { wch: Math.min(w, 34) };
    });
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: model.headers.length - 1 } }) };
    var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, model.sheetName || 'Sheet1');
    var name = $('exFileName').value.trim() || 'Banner_Schedule.xlsx'; if (!/\.xlsx$/i.test(name)) name += '.xlsx';
    XLSX.writeFile(wb, name);
    toast('Exported ' + name);
  }

  // ---------- settings ----------
  function applyTheme() {
    document.documentElement.dataset.theme = settings.theme;
    var dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    $('btnTheme').textContent = dark ? '☀' : '☾';
  }
  function closeDrawers() { $('settingsDrawer').hidden = true; $('backdrop').hidden = true; }
  function fmtAnchorsText(list) { return list.map(C.fmt12).join(', '); }
  function openSettings() {
    $('anchorText').value = fmtAnchorsText(settings.anchors); $('anchorLabel').value = settings.anchorLabel;
    previewAnchors(); $('setDuration').value = settings.defaultDuration; $('setBuilding').value = settings.defaultBuilding; $('setSnap').value = settings.snap;
    document.querySelectorAll('input[name=setTimeFmt]').forEach(function (r) { r.checked = r.value === settings.timeFormat; });
    $('setDateFmt').value = settings.dateFormat; $('setTheme').value = settings.theme;
    $('settingsDrawer').hidden = false; $('backdrop').hidden = false;
  }
  function previewAnchors() {
    var l = C.parseAnchorList($('anchorText').value);
    $('anchorPreview').innerHTML = l.length ? l.map(function (a) { return '<span class="chip">' + C.fmt12(a) + '</span>'; }).join('') : '<span class="muted small">No valid times yet.</span>';
  }
  function bindSettings() {
    $('backdrop').onclick = closeDrawers;
    document.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = closeDrawers; });
    $('anchorText').oninput = previewAnchors;
    $('btnAnchorApply').onclick = function () {
      var l = C.parseAnchorList($('anchorText').value); if (!l.length) return toast('Enter at least one valid time.', { err: true });
      settings.anchors = l; settings.anchorLabel = $('anchorLabel').value.trim(); saveSettings(); $('anchorText').value = fmtAnchorsText(l); previewAnchors();
      if (model) refresh({ editor: true }); toast('Anchor times saved (' + l.length + ').');
    };
    $('btnAnchorReset').onclick = function () {
      settings.anchors = C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT); settings.anchorLabel = '9/9/26'; saveSettings(); openSettings();
      if (model) refresh({ editor: true }); toast('Anchors reset to the 9/9/26 list.');
    };
    $('setDuration').onchange = function (e) { settings.defaultDuration = Math.max(10, +e.target.value || 90); saveSettings(); };
    $('setBuilding').onchange = function (e) { settings.defaultBuilding = e.target.value.trim(); saveSettings(); };
    $('setSnap').onchange = function (e) { settings.snap = Math.max(0, Math.min(30, +e.target.value || 0)); saveSettings(); };
    document.querySelectorAll('input[name=setTimeFmt]').forEach(function (r) { r.onchange = function () { settings.timeFormat = r.value; saveSettings(); }; });
    $('setDateFmt').onchange = function (e) { settings.dateFormat = e.target.value; saveSettings(); };
    $('setTheme').onchange = function (e) { settings.theme = e.target.value; saveSettings(); applyTheme(); };
    $('btnBackup').onclick = function () {
      var blob = new Blob([JSON.stringify({ app: 'class-scheduler', version: 1, exportedAt: new Date().toISOString(), model: model, settings: settings }, null, 1)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'class-scheduler-backup-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    };
    $('btnRestore').onclick = function () { $('restoreInput').click(); };
    $('restoreInput').onchange = function (e) {
      var f = e.target.files[0]; e.target.value = ''; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var d = JSON.parse(rd.result);
          if (d.app !== 'class-scheduler' || !d.model || !d.model.rows || !d.model.headers || !d.model.map) throw new Error('Not a Class Scheduler backup.');
          if (model && !confirm('Replace your current work with this backup?')) return;
          settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {}); saveSettings(); applyTheme(); setModel(d.model); toast('Backup restored.'); closeDrawers();
        } catch (err) { toast('Restore failed: ' + err.message, { err: true }); }
      };
      rd.readAsText(f);
    };
    $('btnClearSchedule').onclick = function () {
      if (!model || !confirm('Clear days, times, building and room from every section?')) return;
      mutate(function () { model.rows.forEach(function (r) { setDays(r, []); setTimes(r, null, null); setv(r, 'BUILDING', ''); setv(r, 'ROOM', ''); }); }, { editor: true });
      closeDrawers(); toast('All scheduling cleared.', { undo: true });
    };
    $('btnClearData').onclick = function () {
      if (!model || !confirm('Remove the loaded schedule from this browser? Export a backup first if you need it.')) return;
      undoStack = []; redoStack = []; model = null; ui.selected = null; saveModel(); closeDrawers(); refresh({ editor: true });
    };
    $('btnResetAll').onclick = function () {
      if (!confirm('Reset everything (schedule data AND settings) on this device?')) return;
      localStorage.removeItem(STORE_KEY); localStorage.removeItem(SET_KEY); location.reload();
    };
    $('exportForm').addEventListener('submit', function (e) { if (e.submitter && e.submitter.value === 'go') doExport(); });
  }

  // ---------- init ----------
  function init() {
    applyTheme();
    if (typeof XLSX === 'undefined') $('libWarn').hidden = false;
    model = loadModel();
    if (model) { var mx = 0; model.rows.forEach(function (r) { mx = Math.max(mx, r.id); }); model.nextId = Math.max(model.nextId || 0, mx + 1); }
    bind(); refresh({ editor: true });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  }
  window.addEventListener('load', function () { if (typeof XLSX === 'undefined') $('libWarn').hidden = false; });
  init();
})();
