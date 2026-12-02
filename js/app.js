/* Class Scheduler UI. Vanilla JS, no build step. All data stays in the browser. */
(function () {
  'use strict';
  var C = window.Core;
  var STORE_KEY = 'class_scheduler_state_v1', SET_KEY = 'class_scheduler_settings_v1', PAL_KEY = 'class_scheduler_palette_v1';
  var DEFAULT_SETTINGS = {
    theme: 'auto', colorMode: 'course', showWeekend: false, anchors: C.parseAnchorList(C.DEFAULT_ANCHORS_TEXT), anchorLabel: '9/9/26',
    timeFormat: 'HHMM', dateFormat: 'MM/DD/YYYY', defaultDuration: 90, defaultBuilding: '', zoom: 1.15, snap: 7,
    view: 'whiteboard', dropMode: 'MWF', defaultCampus: 'OSUIT-Okmulgee',
    seat: Object.assign({}, C.SEAT_DEFAULTS), autoEnd: true, clearCrnsOnImport: true, catOverrides: {}, cohortMap: Object.assign({}, C.DEFAULT_COHORT_MAP), cohorts: C.DEFAULT_COHORTS.slice(), cohortsCleared: false, cohortStudents: {}, cohortCap: C.DEFAULT_COHORT_CAP, courseCaps: {}, autoTrimOnCount: true, aiProvider: 'off', aiModel: ''
  };
  var DEFAULT_INSTRUCTORS = ['Amanda Cullum', 'Carlos Ize', 'Matthew Williams', 'Michael Williams', 'Darrel Cunningham'];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // ---------- state ----------
  var model = null;     // {headers,map,rows,nextId,sheetName,fileName}
  var settings = loadSettings();
  var palette = loadPalette();   // hand-added instructor names and rooms (saved in localStorage)
  var ui = { selected: null, view: 'board', armed: null, flashId: null, status: 'unscheduled', q: '', campus: '', subject: '', gRoom: '', gInst: '', gCampus: '', gCohort: '', hInst: '', gCourse: '', instLoadOpen: '', courseOpen: true, wholeCal: false, hideEmpty: false };
  var undoStack = [], redoStack = [], lastCoalesce = { key: null, t: 0 };
  var conflicts = [], conflictIdx = {};
  var dragState = null, lastDown = { t: 0, target: null }, lastPasteSource = '';

  var AI_KEY_STORE = 'class_scheduler_ai_key';
  var AI_META_STORE = 'class_scheduler_ai_meta';
  var AI_MODELS = { gemini: C.DEFAULT_GEMINI_MODEL || 'gemini-3.5-flash-lite', openai: 'gpt-4o-mini', claude: 'claude-sonnet-4-5', grok: 'grok-4-fast' };
  var AI_MODEL_PRESETS = {
    gemini: [
      { v: 'gemini-3.5-flash-lite', l: 'gemini-3.5-flash-lite (default, fast & free-tier friendly)' },
      { v: 'gemini-3.8-flash', l: 'gemini-3.8-flash' }
    ],
    openai: [{ v: 'gpt-4o-mini', l: 'gpt-4o-mini (default)' }],
    claude: [{ v: 'claude-sonnet-4-5', l: 'claude-sonnet-4-5 (default)' }],
    grok: [{ v: 'grok-4-fast', l: 'grok-4-fast (default)' }]
  };
  var aiTestState = { testing: false, error: '' };
  function loadAiKey() { try { return localStorage.getItem(AI_KEY_STORE) || ''; } catch (e) { return ''; } }
  function saveAiKey(k) { try { if (k) localStorage.setItem(AI_KEY_STORE, k); else localStorage.removeItem(AI_KEY_STORE); } catch (e) {} }
  function loadAiMeta() {
    try { return JSON.parse(localStorage.getItem(AI_META_STORE) || 'null'); } catch (e) { return null; }
  }
  function saveAiMeta(meta) {
    try {
      if (meta) localStorage.setItem(AI_META_STORE, JSON.stringify({ provider: meta.provider, model: meta.model || '', verifiedAt: meta.verifiedAt, keyFp: meta.keyFp || '' }));
      else localStorage.removeItem(AI_META_STORE);
    } catch (e) {}
  }
  function clearAiMeta() { saveAiMeta(null); }
  function currentAiModel() {
    var p = settings.aiProvider;
    var raw = (settings.aiModel || '').trim() || AI_MODELS[p] || '';
    var clean = C.sanitizeAiModelName(raw, p);
    return clean || AI_MODELS[p] || '';
  }
  function presetListFor(provider) { return AI_MODEL_PRESETS[provider] || []; }
  function setAiModelUi(name) {
    var p = ($('setAiProvider') && $('setAiProvider').value) || settings.aiProvider || 'off';
    var sel = $('setAiModelPreset'), custom = $('setAiModel'), wrap = $('setAiModelCustomWrap');
    var clean = C.sanitizeAiModelName(name, p) || AI_MODELS[p] || '';
    var presets = presetListFor(p);
    var known = presets.some(function (x) { return x.v === clean; });
    if (custom) custom.value = clean;
    if (sel) sel.value = known ? clean : (clean || p === 'off' ? '__custom__' : (AI_MODELS[p] || '__custom__'));
    if (sel && !known && clean) sel.value = '__custom__';
    if (wrap) wrap.hidden = !(sel && sel.value === '__custom__');
  }
  function fillAiModelControls() {
    var p = ($('setAiProvider') && $('setAiProvider').value) || settings.aiProvider || 'off';
    var sel = $('setAiModelPreset'), custom = $('setAiModel'), wrap = $('setAiModelCustomWrap');
    if (!sel) return;
    var presets = presetListFor(p);
    var html = presets.map(function (x) { return '<option value="' + esc(x.v) + '">' + esc(x.l) + '</option>'; }).join('') +
      '<option value="__custom__">Custom model…</option>';
    if (sel.dataset.sig !== html) { sel.innerHTML = html; sel.dataset.sig = html; }
    sel.disabled = (p === 'off');
    var raw = (settings.aiModel || '').trim() || AI_MODELS[p] || '';
    var clean = C.sanitizeAiModelName(raw, p) || AI_MODELS[p] || '';
    if (raw && !C.isValidAiModelName(raw) && p === 'gemini') {
      settings.aiModel = clean;
      saveSettings();
    }
    setAiModelUi(clean);
    if (wrap && p === 'off') wrap.hidden = true;
  }
  function readAiModelFromUi() {
    var p = ($('setAiProvider') && $('setAiProvider').value) || settings.aiProvider || 'off';
    var sel = $('setAiModelPreset'), custom = $('setAiModel');
    var raw = '';
    if (sel && sel.value && sel.value !== '__custom__') raw = sel.value;
    else raw = (custom && custom.value.trim()) || '';
    var clean = C.sanitizeAiModelName(raw, p) || AI_MODELS[p] || '';
    return clean;
  }
  function currentAiOpts() {
    return { provider: settings.aiProvider || 'off', key: loadAiKey(), model: currentAiModel(), meta: loadAiMeta(), testing: !!aiTestState.testing, error: aiTestState.error || '' };
  }
  function invalidateAiIfChanged(nextProvider, nextModel, nextKey) {
    var meta = loadAiMeta();
    if (!meta) return;
    var p = nextProvider != null ? nextProvider : (settings.aiProvider || 'off');
    var m = nextModel != null ? String(nextModel).trim() : currentAiModel();
    var k = nextKey != null ? nextKey : loadAiKey();
    if (!C.aiMetaValid(meta, p, m || (settings.aiModel || '').trim() || AI_MODELS[p] || '', k)) clearAiMeta();
  }
  function loadSettings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(SET_KEY) || '{}'); } catch (e) {}
    var out = Object.assign({}, DEFAULT_SETTINGS, s);
    if (!Array.isArray(out.anchors) || !out.anchors.length) out.anchors = DEFAULT_SETTINGS.anchors.slice();
    out.seat = Object.assign({}, C.SEAT_DEFAULTS, out.seat || {}); out.catOverrides = out.catOverrides || {};
    var internMig = C.migrateInternCatalogLoad(out);
    out.seat = Object.assign({}, out.seat, internMig.seat || {});
    out._migratedInternCatalog = internMig._migratedInternCatalog;
    var internMigrated = !!internMig.changed;
    out.cohortMap = (out.cohortMap && typeof out.cohortMap === 'object') ? out.cohortMap : {};
    out.cohorts = Array.isArray(out.cohorts) ? out.cohorts : [];
    var wasEmpty = C.isEmptyCohortMap(out.cohortMap) && out.cohortsCleared !== true;
    var seedBefore = JSON.stringify({ c: out.cohorts, m: out.cohortMap });
    var seeded = C.seedCohortSettings(out);
    out.cohorts = seeded.cohorts;
    out.cohortMap = seeded.cohortMap;
    out.cohortsCleared = seeded.cohortsCleared;
    out.cohortStudents = seeded.cohortStudents || {};
    if (seeded._migratedFiberOpticsElective) out._migratedFiberOpticsElective = true;
    if (!(out.cohortCap > 0)) out.cohortCap = C.DEFAULT_COHORT_CAP;
    if (out.autoTrimOnCount == null) out.autoTrimOnCount = true;
    out.courseCaps = (out.courseCaps && typeof out.courseCaps === 'object') ? out.courseCaps : {};
    var rulesSeed = C.seedInstructorRules(out);
    out.instructorRules = rulesSeed.instructorRules;
    var seedChanged = JSON.stringify({ c: out.cohorts, m: out.cohortMap }) !== seedBefore || rulesSeed.changed;
    var geminiMig = C.migrateGeminiModel(out);
    if (geminiMig.changed) {
      out.aiModel = geminiMig.aiModel;
      try { localStorage.removeItem('class_scheduler_ai_meta'); } catch (e) {}
    }
    if (wasEmpty || geminiMig.changed || seedChanged || internMigrated) {
      try { localStorage.setItem(SET_KEY, JSON.stringify(out)); } catch (e) {}
    }
    return out;
  }
  function loadPalette() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem(PAL_KEY) || 'null'); } catch (e) {}
    if (!(p && Array.isArray(p.instructors) && Array.isArray(p.rooms))) p = { instructors: [], rooms: [] };
    if (!p.seeded) {   // the 5 department instructors start in the tray (names only; edit or remove any time)
      DEFAULT_INSTRUCTORS.forEach(function (n) {
        var w = n.split(' '), last = w.pop(), first = w.join(' ');
        if (!p.instructors.some(function (x) { return (x.last + '|' + x.first).toLowerCase() === (last + '|' + first).toLowerCase(); })) p.instructors.push({ first: first, last: last, id: '' });
      });
      p.seeded = true; try { localStorage.setItem(PAL_KEY, JSON.stringify(p)); } catch (e) {}
    }
    return p;
  }
  function savePalette() { try { localStorage.setItem(PAL_KEY, JSON.stringify(palette)); } catch (e) {} }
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
  function rowsOf() { return model ? model.rows : []; }
  function rowById(id) { return model && model.rows.find(function (r) { return r.id === id; }); }
  function g(row, k) { return C.get(model, row, k); }
  function setv(row, k, v) { C.set(model, row, k, v); }
  function mt(row) { return C.meetingOf(model, row); }
  function cname(row) { return C.courseName(model, row); }
  // ---------- catalog hours, seat time, instructor load ----------
  function ext() { if (!model.ext) model.ext = { f2f: {}, cohortMap: {}, cohorts: [] }; if (!model.ext.f2f) model.ext.f2f = {}; if (!model.ext.cohortMap) model.ext.cohortMap = {}; return model.ext; }
  function syncCohortsFromModel() {
    if (!model) return;
    if (model.ext && model.ext.cohortMap && !C.isEmptyCohortMap(model.ext.cohortMap)) {
      settings.cohortMap = Object.assign({}, model.ext.cohortMap);
      if (model.ext.cohorts && model.ext.cohorts.length) settings.cohorts = model.ext.cohorts.slice();
      settings.cohortsCleared = false;
      if (model.ext.cohortStudents && typeof model.ext.cohortStudents === 'object') settings.cohortStudents = Object.assign({}, model.ext.cohortStudents);
      if (model.ext.cohortCap > 0) settings.cohortCap = model.ext.cohortCap;
      if (typeof model.ext.autoTrimOnCount === 'boolean') settings.autoTrimOnCount = model.ext.autoTrimOnCount;
      if (model.ext.courseCaps && typeof model.ext.courseCaps === 'object') settings.courseCaps = Object.assign({}, model.ext.courseCaps);
      if (Array.isArray(model.ext.instructorRules)) settings.instructorRules = model.ext.instructorRules.slice();
      saveSettings();
    } else if (model.ext && model.ext.cohortMap && C.isEmptyCohortMap(model.ext.cohortMap) && settings.cohortsCleared) {
      settings.cohortMap = {};
      saveSettings();
    } else {
      var seeded = C.seedCohortSettings(settings);
      settings.cohorts = seeded.cohorts;
      settings.cohortMap = seeded.cohortMap;
      settings.cohortsCleared = seeded.cohortsCleared;
      ext().cohortMap = Object.assign({}, settings.cohortMap || {});
      ext().cohorts = (settings.cohorts || C.DEFAULT_COHORTS).slice();
      saveSettings();
    }
  }
  function persistCohortSettings() {
    settings.cohortMap = settings.cohortMap || {};
    settings.cohorts = settings.cohorts && settings.cohorts.length ? settings.cohorts : C.DEFAULT_COHORTS.slice();
    if (!C.isEmptyCohortMap(settings.cohortMap)) settings.cohortsCleared = false;
    settings.cohortStudents = C.cohortStudentsMap(settings);
    if (!(settings.cohortCap > 0)) settings.cohortCap = C.DEFAULT_COHORT_CAP;
    if (settings.autoTrimOnCount == null) settings.autoTrimOnCount = true;
    settings.courseCaps = settings.courseCaps || {};
    if (!Array.isArray(settings.instructorRules)) settings.instructorRules = C.seedInstructorRules(settings).instructorRules;
    saveSettings();
    if (model) {
      ext().cohortMap = Object.assign({}, settings.cohortMap);
      ext().cohorts = settings.cohorts.slice();
      ext().cohortStudents = Object.assign({}, settings.cohortStudents);
      ext().cohortCap = settings.cohortCap;
      ext().autoTrimOnCount = settings.autoTrimOnCount !== false;
      ext().courseCaps = Object.assign({}, settings.courseCaps);
      ext().instructorRules = (settings.instructorRules || []).map(function (r) { return { name: r.name, earliestStart: r.earliestStart, protectFromTrim: !!r.protectFromTrim }; });
    }
  }
  function applyOfficialOsuitPlan() {
    settings.cohortsCleared = false;
    settings.cohorts = C.DEFAULT_COHORTS.slice();
    settings.cohortMap = Object.assign({}, C.DEFAULT_COHORT_MAP);
    persistCohortSettings();
  }
  function cohortOf(row) { return model && row ? C.cohortOf(model, row, settings) : ''; }
  function knownCohorts() {
    var names = C.cohortNameList(settings, model), seen = {};
    names.forEach(function (n) { seen[n] = 1; });
    rowsOf().forEach(function (r) { var c = cohortOf(r); if (c && !seen[c]) { names.push(c); seen[c] = 1; } });
    return names;
  }
  function setSectionCohort(row, name, applyAll) {
    var key = courseKeyOf(row), val = String(name || '').trim();
    if (applyAll) {
      if (val) settings.cohortMap[key] = val; else delete settings.cohortMap[key];
      persistCohortSettings();
      model.rows.forEach(function (r) {
        if (courseKeyOf(r) === key) {
          if (Object.prototype.hasOwnProperty.call(r, 'cohort')) delete r.cohort;
        }
      });
    } else {
      row.cohort = val;
    }
  }
  function courseScheduleInfo(subject, number, schedule) {
    var key = C.courseKey(subject, number);
    var ov = Object.assign({}, settings.catOverrides[key] || {});
    if (ov.cr == null && model?.ext?.credits?.[key] != null) ov.cr = model.ext.credits[key];
    return C.catalogInfo(subject, number, schedule, Object.keys(ov).length ? ov : null);
  }
  function infoOf(row) {
    return courseScheduleInfo(g(row, 'SUBJECT'), g(row, 'COURSE_NUMBER'), g(row, 'SCHEDULE_DESC'));
  }
  function crnGroup(row) {
    var crn = String(g(row, 'COURSE_REFERENCE_NUMBER')).trim();
    return crn ? model.rows.filter(function (r) { return String(g(r, 'COURSE_REFERENCE_NUMBER')).trim() === crn; }) : [row];
  }
  /** Everything about a row's seat time: {info, req, weekly (scheduled), chk, weeks, share, days} */
  function seatOf(row) {
    var info = infoOf(row), m = mt(row);
    var f2f = model.ext && model.ext.f2f ? model.ext.f2f[row.id] : null;
    var share = C.f2fShare(g(row, 'INSTRUCTION_METHOD_DESC'), f2f, settings.seat);
    var weeks = C.termWeeks(g(row, 'START_DATE'), g(row, 'END_DATE'), settings.seat.weeks);
    var req = C.seatTime(info, { rules: settings.seat, weeks: weeks, share: share, days: m.days.length });
    var weekly = 0;
    crnGroup(row).forEach(function (r) { var mm = mt(r); if (mm.scheduled) weekly += mm.days.length * (mm.e - mm.b); });
    return { info: info, req: req, weekly: weekly, chk: C.seatCheck(req, weekly), weeks: weeks, share: share, days: m.days.length, f2f: f2f };
  }
  function seatBadge(row, short) {
    var s = seatOf(row), c = s.chk;
    if (c.status === 'exempt') return '<span class="seat ex" title="' + esc(s.req.why) + '">⏱ ' + (short ? 'no seat time' : esc(s.req.why)) + '</span>';
    if (c.status === 'none') return '<span class="seat none">⏱ needs ' + s.req.weekly + ' min/wk</span>';
    if (c.status === 'met') return '<span class="seat ok" title="Required ' + s.req.weekly + ' min/wk over ' + s.weeks + ' weeks">✓ Seat time met: ' + s.weekly + '/' + s.req.weekly + ' min/wk</span>';
    return '<span class="seat ' + c.status + '" title="Scheduled ' + s.weekly + ' of ' + s.req.weekly + ' min/wk">⚠ Short ' + c.short + ' min/wk — needs ' + s.req.weekly + '</span>';
  }
  function seatProblem(row) { var c = seatOf(row).chk; return c.status === 'short' || c.status === 'bad'; }
  function instTotals() { return C.instructorTotals(model, { infoFor: infoOf, rules: settings.seat }); }
  function hoursList() {
    var tot = model ? instTotals() : {};
    return paletteInstructors().map(function (e) {
      var t = tot[e.key] || { hours: 0, sections: 0, crns: [], internCount: 0, items: [] };
      return { key: e.key, first: e.first, last: e.last, hours: t.hours, sections: t.sections, internCount: t.internCount || 0, items: t.items || [], breakdown: C.formatLoadBreakdown(t, settings.seat) };
    });
  }
  function fmtH(h) { return (Math.round(h * 100) / 100).toString(); }
  function loadLabel(h) {
    var r = settings.seat, st = C.loadStatus(h, r);
    return st === 'under' ? fmtH(r.target - h) + ' under' : st === 'at' ? 'at target' : st === 'over' ? '+' + fmtH(h - r.target) + ' over' : 'OVERLOAD +' + fmtH(h - r.target);
  }
  function renderHoursStrip() {
    var el = $('hoursStrip'); if (!el) return;
    var list = hoursList(), r = settings.seat;
    el.innerHTML = '<span class="hs-title" title="Teaching load = credit hours × % responsibility. The provisional internship default is 3 workload hours per section at full responsibility. Target and overload are in Settings.">Instructor hours <small>target ' + r.target + '</small></span>' + list.map(function (e) {
      var st = C.loadStatus(e.hours, r), pct = Math.min(100, r.overload ? 100 * e.hours / r.overload : 0);
      var tip = instLabel(e) + ': ' + fmtH(e.hours) + ' hrs. ' + (e.breakdown ? e.breakdown + '. ' : '') + 'Click to show only their classes.';
      var internLabel = C.formatInternTag(e, settings.seat);
      var internTag = internLabel ? '<span class="hs-intern" title="' + esc(e.breakdown) + '">' + esc(internLabel) + '</span>' : '';
      return '<button type="button" class="hs ' + st + (ui.hInst === e.key ? ' on' : '') + '" data-hinst="' + esc(e.key) + '" title="' + esc(tip) + '">' +
        '<span class="hs-n">' + esc(instLabel(e)) + internTag + '</span><span class="hs-h">' + fmtH(e.hours) + '</span><span class="hs-bar"><i style="width:' + pct + '%"></i></span><span class="hs-s">' + esc(loadLabel(e.hours)) + '</span></button>';
    }).join('') + (ui.hInst ? '<button type="button" class="btn small" data-hinst="">Show all</button>' : '');
  }
  function selectedInstructorKey() {
    if (ui.hInst) return ui.hInst;
    if (!ui.gInst) return '';
    var people = knownInstructors(), i, rows, r;
    for (i = 0; i < people.length; i++) {
      if (people[i].v === ui.gInst) return nameKey(people[i].first, people[i].last);
    }
    if (ui.gInst.indexOf('nm:') === 0) return ui.gInst.slice(3);
    rows = rowsOf();
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (mt(r).instKey === ui.gInst) return nameKey(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME'));
    }
    return '';
  }
  function loadStatusPhrase(h) {
    var r = settings.seat, st = C.loadStatus(h, r), t = fmtH(r.target);
    if (st === 'overload') return { st: st, text: 'Overload (+' + fmtH(h - r.target) + 'h over ' + t + 'h target)' };
    if (st === 'over') return { st: st, text: 'Over target (+' + fmtH(h - r.target) + 'h over ' + t + 'h target)' };
    if (st === 'at') return { st: st, text: 'On target' };
    return { st: st, text: 'Under target (' + fmtH(r.target - h) + 'h under ' + t + 'h target)' };
  }
  function instTagClass(tag) {
    if (tag === 'Internship') return 'intern';
    if (tag === 'Online') return 'online';
    if (tag === 'To place') return 'todo';
    return '';
  }
  function renderInstLoadPanel() {
    var el = $('instLoadPanel'); if (!el) return;
    var key = model ? selectedInstructorKey() : '';
    if (!key) { el.hidden = true; el.innerHTML = ''; ui.instLoadOpen = ''; return; }
    var f2fMap = (model.ext && model.ext.f2f) || null;
    var sum = C.instructorCourseSummary(model, key, { infoFor: infoOf, rules: settings.seat, f2fMap: f2fMap });
    var name = instLabel({ first: sum.first, last: sum.last }) || (hoursList().find(function (x) { return x.key === key; }) ? instLabel(hoursList().find(function (x) { return x.key === key; })) : key);
    var st = loadStatusPhrase(sum.hours);
    var n = sum.sections;
    var head = '<div class="inst-load-h">' +
      '<div class="inst-load-name">' + esc(name) + ' — ' + fmtH(sum.hours) + ' hrs</div>' +
      '<span class="inst-load-status ' + st.st + '">' + esc(st.text) + '</span>' +
      '<span class="inst-load-n">' + n + ' section' + (n === 1 ? '' : 's') + '</span>' +
      '<button type="button" class="btn small" data-il-clear title="Show every instructor again">✕ Show all instructors</button>' +
      '</div>';
    var body;
    if (!sum.courses.length) {
      body = '<div class="il-empty">No classes assigned yet.</div>';
    } else {
      var leaveHint = '<p class="il-hint muted small">If this instructor is leaving last minute, use <b>🔗 Combine</b> on a class to fold it into another section of the same course. You can Undo.</p>';
      body = leaveHint + '<div class="inst-load-courses">' + sum.courses.map(function (c) {
        var open = ui.instLoadOpen === c.key;
        var tags = [];
        if (c.internCount) tags.push('Internship');
        if (c.onlineCount) tags.push('Online');
        if (c.unscheduledCount) tags.push('To place');
        var tagHtml = tags.length ? '<span class="il-tags">' + tags.map(function (t) { return '<span class="il-tag ' + instTagClass(t) + '">' + esc(t) + '</span>'; }).join('') + '</span>' : '';
        var secs = '';
        if (c.count > 1 && open) {
          secs = '<div class="il-secs">' + c.sections.map(function (sec) {
            var stags = (sec.tags || []).map(function (t) { return '<span class="il-tag ' + instTagClass(t) + '">' + esc(t) + '</span>'; }).join('');
            var lab = sec.label + (sec.pct != null && sec.pct !== 100 ? ' · ' + sec.pct + '%' : '') + (sec.hours != null ? ' · ' + fmtH(sec.hours) + 'h' : '');
            return '<div class="il-sec-wrap"><button type="button" class="il-sec' + (ui.selected === sec.id ? ' on' : '') + '" data-il-row="' + sec.id + '" title="Open this section in the Quick Editor">' + esc(lab) + (stags ? ' ' + stags : '') + '</button>' + combinePickerHTML(sec.id, 'this-into') + '</div>';
          }).join('') + '</div>';
        } else if (c.count === 1 && c.sections[0]) {
          secs = combinePickerHTML(c.sections[0].id, 'this-into');
        } else if (c.count > 1 && !open && c.sections[0]) {
          secs = '<div class="il-combine-hint muted small">Open this group to combine a section if the instructor is leaving.</div>';
        }
        return '<div class="il-group">' +
          '<button type="button" class="il-course' + (open ? ' on' : '') + '" data-il-course="' + esc(c.key) + '" title="' + (c.count === 1 ? 'Open this class in the Quick Editor' : 'Show each section') + '">' +
          '<span class="il-line">' + esc(C.formatInstructorCourseLine({ count: c.count, title: c.title, code: c.code, hours: c.hours })) + '</span>' + tagHtml +
          '</button>' + secs +
          '</div>';
      }).join('') + '</div>';
    }
    el.hidden = false;
    el.innerHTML = head + body;
  }
  function openInstSection(id) {
    if (!id) return;
    flashLater(id);
    select(id);
    var card = document.querySelector('.card[data-id="' + id + '"], .blk[data-id="' + id + '"], #sectionList .sec[data-id="' + id + '"]');
    if (card && card.scrollIntoView) card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function renderCourseCounts() {
    var el = $('courseCounts'); if (!el) return;
    var sum = $('countsSummary');
    if (!model || !model.rows.length) {
      el.innerHTML = '<div class="cc-empty">No classes yet.</div>';
      if (sum) sum.textContent = '';
      return;
    }
    var out = C.courseCounts(model);
    if (sum) sum.textContent = out.totalSections ? ('(' + out.totalSections + ' · ' + out.totalCourses + ' course' + (out.totalCourses === 1 ? '' : 's') + ')') : '';
    var tools = ui.gCourse ? '<div class="cc-tools"><button type="button" class="btn small" data-cc="">Show all</button></div>' : '';
    var rows = out.courses.map(function (e) {
      return '<button type="button" class="cc' + (ui.gCourse === e.key ? ' on' : '') + '" data-cc="' + esc(e.key) + '" title="' + esc(C.formatCourseCountTip(e)) + '"><span class="cc-code">' + esc(e.code) + '</span>' +
        (e.title && e.title !== e.code ? '<span class="cc-title-s">· ' + esc(e.title) + '</span>' : '') +
        '<span class="cc-n">' + e.count + '</span></button>';
    }).join('');
    el.innerHTML = tools + (rows || '<div class="cc-empty">No classes yet.</div>');
  }
  function convertMwToMwfClick() {
    if (!model) return;
    var n = C.countMwSections(model);
    if (!n) { toast('No Monday/Wednesday-only sections to convert.'); return; }
    mutate(function () {
      var r = C.convertMwToMwf(model);
      if (settings.autoEnd) {
        (r.ids || []).forEach(function (id) {
          var row = rowById(id);
          if (row && mt(row).b != null) applyCalculatedEnd(row, { force: true });
        });
      }
    });
    toast('Converted ' + n + ' MW section' + (n === 1 ? '' : 's') + ' to MWF (Mon/Wed/Fri)' + (settings.autoEnd ? ' and recalculated end times' : '') + '.', { undo: true });
  }
  function timeRange(m) { return m.b != null ? C.fmt12(m.b) + (m.e != null ? '–' + C.fmt12(m.e) : '') : ''; }
  function dayStr(m) { return m.days.join(''); }
  function snapshot() { return JSON.stringify(model); }

  function earlyCarlosStarts(schedule) {
    var starts = new Map();
    if (!schedule) return starts;
    schedule.rows.forEach(function (row) {
      if (!C.ruleMatchesInstructor(C.DEFAULT_INSTRUCTOR_RULES[0],
        C.get(schedule, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'),
        C.get(schedule, row, 'PRIMARY_INSTRUCTOR_LAST_NAME'))) return;
      var start = C.parseTime(C.get(schedule, row, 'BEGIN_TIME'));
      if (start != null && start < 9 * 60) starts.set(row.id, start);
    });
    return starts;
  }

  /** Mutate the model with undo support. `coalesce` merges rapid edits (typing) into one undo step. */
  function mutate(fn, opts) {
    opts = opts || {};
    var before = snapshot(), earlyStarts = earlyCarlosStarts(model);
    var conflictKey = function (item) { return [item.type, Math.min(item.a, item.b), Math.max(item.a, item.b)].join(':'); };
    var previousConflicts = opts.preventConflicts ? new Set(C.findConflicts(model, settings).map(conflictKey)) : null;
    fn();
    var introducedEarlyStart = Array.from(earlyCarlosStarts(model)).some(function (entry) {
      return !earlyStarts.has(entry[0]) || entry[1] < earlyStarts.get(entry[0]);
    });
    var newConflict = previousConflicts && C.findConflicts(model, settings).some(function (item) {
      return !previousConflicts.has(conflictKey(item));
    });
    if (introducedEarlyStart || newConflict) {
      model = JSON.parse(before);
      refresh({ editor: true });
      toast(introducedEarlyStart ? 'Carlos can only start classes at 9:00 AM or later.' : 'That change would introduce a schedule conflict. Ask for another option.', { err: true });
      return false;
    }
    var now = Date.now();
    if (!(opts.coalesce && lastCoalesce.key === opts.coalesce && now - lastCoalesce.t < 1500)) {
      undoStack.push(before); if (undoStack.length > 80) undoStack.shift();
      redoStack = [];
    }
    lastCoalesce = { key: opts.coalesce || null, t: now };
    saveModel();
    refresh(opts);
    return true;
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
    clearAskChat();
    undoStack = []; redoStack = []; model = m; ui.selected = null; ui.armed = null;
    ui.gRoom = ui.gInst = ui.gCampus = ui.gCohort = ui.hInst = ui.gCourse = ui.instLoadOpen = ui.q = ui.campus = ui.subject = '';
    $('search').value = $('wbSearch').value = $('wbSemester').value = '';
    saveModel(); refresh({ editor: true });
  }

  function toast(msg, o) {
    o = o || {};
    var el = document.createElement('div'); el.className = 'toast' + (o.err ? ' err' : '');
    el.innerHTML = '<span>' + esc(msg) + '</span>';
    if (o.undo) {
      var b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = function () { undo(); el.remove(); }; el.appendChild(b);
    }
    if (o.action && o.action.label && o.action.fn) {
      var a = document.createElement('button'); a.textContent = o.action.label; a.onclick = function () { o.action.fn(); el.remove(); }; el.appendChild(a);
    }
    var wrap = $('toasts'); wrap.appendChild(el); while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild);
    setTimeout(function () { if (el.parentNode) el.remove(); }, o.ms || (o.err ? 7000 : (o.action ? 10000 : 4500)));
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
      case 'cohort': return cohortOf(row) || 'unassigned';
      default: return cname(row);
    }
  }
  function hueOf(row, m) { return hashHue(colorKey(row, m)); }

  // ---------- filtering ----------
  function isOffAnchor(m) { return m.b != null && !C.isAnchor(m.b, settings.anchors); }
  function rowText(row) {
    var m = mt(row);
    return [cname(row), g(row, 'TITLE_SHORT_DESC'), g(row, 'COURSE_REFERENCE_NUMBER'), g(row, 'CAMPUS_DESC'), m.bld, m.room, m.instName, g(row, 'SCHEDULE_DESC'), cohortOf(row)].join(' ').toLowerCase();
  }
  function courseSearchText(value) {
    return String(value || '').trim().toLowerCase()
      .replace(/\bfibre\b/g, 'fiber').replace(/\boptics\b/g, 'optic')
      .replace(/[–—]|\s-\s/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function sidebarRows(status = ui.status) {
    var q = courseSearchText(ui.q);
    return rowsOf().filter(function (r) {
      var m = mt(r);
      if (status === 'unscheduled' && m.scheduled) return false;
      if (status === 'scheduled' && !m.scheduled) return false;
      if (status === 'problem' && !(conflictIdx[r.id] || (m.scheduled && isOffAnchor(m)) || (m.scheduled && seatProblem(r)))) return false;
      if (ui.campus && g(r, 'CAMPUS_DESC') !== ui.campus) return false;
      if (ui.subject && g(r, 'SUBJECT') !== ui.subject) return false;
      if (ui.gCourse && courseKeyOf(r) !== ui.gCourse) return false;
      if (ui.gCohort && cohortOf(r) !== ui.gCohort) return false;
      if (q && !courseSearchText(rowText(r)).includes(q)) return false;
      return true;
    });
  }
  function courseKeyOf(r) {
    var code = (String(g(r, 'SUBJECT') || '').trim().toUpperCase() + ' ' + String(g(r, 'COURSE_NUMBER') || '').trim()).trim();
    return code || String(g(r, 'TITLE_SHORT_DESC') || '').trim() || '(untitled)';
  }
  function gridRows() {
    return rowsOf().filter(function (r) {
      var m = mt(r); if (!m.scheduled) return false;
      if (ui.gRoom && m.roomKey !== ui.gRoom) return false;
      if (ui.gInst && m.instKey !== ui.gInst) return false;
      if (ui.hInst && nameKey(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME')) !== ui.hInst) return false;
      if (ui.gCampus && g(r, 'CAMPUS_DESC') !== ui.gCampus) return false;
      if (ui.gCourse && courseKeyOf(r) !== ui.gCourse) return false;
      if (ui.gCohort && cohortOf(r) !== ui.gCohort) return false;
      return true;
    });
  }
  function uniq(arr) { return Array.from(new Set(arr.filter(function (x) { return x !== '' && x != null; }))).sort(); }

  // ---------- refresh ----------
  function refresh(o) {
    o = o || {};
    if (model) syncCohortsFromModel(); conflicts = model ? C.findConflicts(model, settings) : [];
    conflictIdx = {};
    conflicts.forEach(function (c) { (conflictIdx[c.a] = conflictIdx[c.a] || []).push(c); (conflictIdx[c.b] = conflictIdx[c.b] || []).push(c); });
    var has = !!(model && model.rows.length);
    var whiteboard = ui.view === 'whiteboard';
    document.body.classList.toggle('whiteboard-view', whiteboard);
    $('viewWhiteboard').hidden = !whiteboard;
    if (whiteboard) renderWhiteboard();
    $('welcome').hidden = has || whiteboard;
    $('toolbar').hidden = !has || whiteboard; $('toolbar').dataset.view = ui.view;
    $('viewBoard').hidden = !has || ui.view !== 'board';
    $('viewWeek').hidden = !has || ui.view !== 'week';
    $('viewTable').hidden = !has || ui.view !== 'table';
    $('btnExport').disabled = !has; $('btnPrint').disabled = !has;
    $('btnUndo').disabled = !undoStack.length; $('btnRedo').disabled = !redoStack.length;
    renderHeader(has);
    renderFilters(); renderTrays(); renderHoursStrip(); renderInstLoadPanel(); renderCourseCounts(); renderSnapBar(); renderAutoPlaceBtn();
    applyWholeCal();
    if (has) {
      renderViews(); renderPrintBits();
      if (o.editor) renderEditor(); else updateEditorLive();
    } else {
      $('editor').hidden = true;
    }
    if ($('sizeDrawer') && !$('sizeDrawer').hidden) {
      if (!$('sizeDrawer').contains(document.activeElement)) renderSizeDrawer();
      else updateSizePanels();
    }
  }
  function renderViews() { renderBoard(); renderGrid(); renderTable(); }
  function setWholeCal(on) {
    on = !!on;
    ui.wholeCal = on;
    if (!ui.wholeCal) document.body.classList.remove('hide-empty');
    applyWholeCal();
    renderCourseCounts();
  }
  function applyWholeCal() {
    document.body.classList.toggle('whole-cal', !!ui.wholeCal);
    document.body.classList.toggle('hide-empty', !!(ui.wholeCal && ui.hideEmpty));
    var btn = $('btnWholeCal');
    if (btn) {
      btn.textContent = ui.wholeCal ? '✕ Exit whole calendar' : '⛶ Whole calendar';
      btn.title = ui.wholeCal ? 'Return to the editing layout (Esc also works)' : 'Hide the sidebar and fit the whole week on one screen';
      btn.setAttribute('aria-pressed', ui.wholeCal ? 'true' : 'false');
      btn.classList.toggle('primary', !!ui.wholeCal);
    }
    var wrap = $('hideEmptyWrap');
    if (wrap) wrap.hidden = !ui.wholeCal;
    if ($('hideEmptySlots')) $('hideEmptySlots').checked = !!ui.hideEmpty;
  }

  function renderHeader(has) {
    var b = $('conflictBadge');
    if (!has) { b.hidden = true; $('termLabel').textContent = 'Banner template'; $('progressText').textContent = '0 / 0'; $('progressFill').style.width = '0'; return; }
    b.hidden = false;
    var n = conflicts.length;
    b.className = 'badge-btn ' + (n ? 'bad' : 'ok');
    var instN = conflicts.filter(function (c) { return c.type === 'instructor'; }).length;
    var roomN = conflicts.filter(function (c) { return c.type === 'room'; }).length;
    var cohN = conflicts.filter(function (c) { return c.type === 'cohort'; }).length;
    var avN = conflicts.filter(function (c) { return c.type === 'availability'; }).length;
    var bits = [];
    if (instN) bits.push(instN + ' instructor');
    if (roomN) bits.push(roomN + ' room');
    if (cohN) bits.push(cohN + ' student cohort');
    if (avN) bits.push(avN + ' availability');
    b.textContent = n ? ('⚠ ' + n + ' conflict' + (n > 1 ? 's' : '') + (bits.length ? ' (' + bits.join(', ') + ')' : '')) : '✓ No conflicts';
    b.title = n ? bits.join(' · ') : 'No instructor, room, student-cohort, or availability conflicts';
    var st = C.stats(model);
    var ap = model.rows.length ? C.get(model, model.rows[0], 'ACADEMIC_PERIOD') : '';
    var termName = (model.ext && model.ext.term) || '';
    $('termLabel').textContent = (termName ? termName + ' · ' : (ap ? 'Term ' + ap + ' · ' : '')) + st.scheduled + ' / ' + st.total + ' scheduled' + (model.fileName ? ' · ' + model.fileName : '');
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
    rowsOf().forEach(function (r) { var m = mt(r); if (m.roomKey) map[m.roomKey] = { v: m.roomKey, l: (m.bld ? m.bld + ' ' : '') + m.room, bld: m.bld, room: m.room, n: (map[m.roomKey] ? map[m.roomKey].n : 0) + 1 }; });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.l.localeCompare(b.l, undefined, { numeric: true }); });
  }

  function knownInstructors() {
    var map = {};
    rowsOf().forEach(function (r) {
      var m = mt(r); if (!m.instKey) return;
      var e = map[m.instKey] || { v: m.instKey, l: m.instName, id: String(g(r, 'PRIMARY_INSTRUCTOR_ID')).trim(), first: String(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim(), last: String(g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim(), n: 0 };
      e.n++; map[m.instKey] = e;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.l.localeCompare(b.l); });
  }

  function renderFilters() {
    var rows = rowsOf();
    fillSelect($('fCampus'), uniq(rows.map(function (r) { return g(r, 'CAMPUS_DESC'); })), ui.campus, 'All campuses');
    fillSelect($('fSubject'), uniq(rows.map(function (r) { return g(r, 'SUBJECT'); })), ui.subject, 'All subjects');
    fillSelect($('gRoom'), knownRooms(), ui.gRoom, 'All');
    fillSelect($('gInstructor'), knownInstructors(), ui.gInst, 'All');
    fillSelect($('gCampus'), uniq(rows.map(function (r) { return g(r, 'CAMPUS_DESC'); })), ui.gCampus, 'All');
    if ($('gCohort')) fillSelect($('gCohort'), knownCohorts().map(function (c) { return { v: c, l: c }; }), ui.gCohort, 'All');
    $('btnClearFilters').hidden = !(ui.gRoom || ui.gInst || ui.gCampus || ui.gCohort || ui.hInst || ui.gCourse);
    $('colorMode').value = settings.colorMode; $('showWeekend').checked = settings.showWeekend; $('zoom').value = settings.zoom;
    document.querySelectorAll('#statusSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.status === ui.status); });
    document.querySelectorAll('#viewSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === ui.view); });
    document.querySelectorAll('#modeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === settings.dropMode); });
    var mwBtn = $('btnMwToMwf'), mwN = model ? C.countMwSections(model) : 0;
    if (mwBtn) {
      mwBtn.hidden = !mwN;
      mwBtn.textContent = mwN ? ('Convert ' + mwN + ' MW → MWF') : 'Convert MW → MWF';
    }
  }

  // ---------- sidebar ----------
  function renderSidebar() {
    var rows = sidebarRows(), el = $('sectionList');
    if (!rows.length && courseSearchText(ui.q) && ui.status !== 'all' && sidebarRows('all').length) {
      el.innerHTML = '<div class="empty">Matching classes are on another tab. ' +
        '<button class="btn small" type="button" data-show-matching-classes>Show matching classes in All</button></div>';
      return;
    }
    if (!rows.length) {
      el.innerHTML = '<div class="empty">' + (!rowsOf().length ? 'No classes yet. Type one above (like <b>ETDE 2113 Intro to PLCs</b>) or import your Banner file.' : ui.status === 'unscheduled' && !ui.q && !ui.campus && !ui.subject ? '🎉 Every class is placed.' : 'No classes match.') + '</div>';
      return;
    }
    el.innerHTML = rows.map(function (r) {
      var m = mt(r), cf = conflictIdx[r.id], off = m.scheduled && isOffAnchor(m);
      var cls = 'sec ' + (cf ? 's-bad' : m.scheduled ? 's-done' : 's-todo') + (r.id === ui.selected ? ' selected' : '');
      var pills = [], snapBtn = snapButtonHTML(r, m);
      if (m.scheduled) pills.push('<span class="pill ok">' + esc(dayStr(m)) + ' ' + esc(timeRange(m)) + '</span>');
      else if (m.b != null && m.e != null) {
        pills.push('<span class="pill ok" title="Times are loaded — pick days to place this on the board">' + esc(timeRange(m)) + '</span>');
        pills.push('<span class="place-days">' + ['MWF', 'TR', 'MW', 'M', 'T', 'W', 'R', 'F'].map(function (pat) {
          return '<button type="button" class="act" data-pat="' + pat + '" title="Place on ' + pat + ' at ' + esc(timeRange(m)) + '">' + pat + '</button>';
        }).join('') + '</span>');
      } else pills.push('<span class="pill warn">Not scheduled</span>');
      if (m.bld || m.room) pills.push('<span class="pill">' + esc((m.bld + ' ' + m.room).trim()) + '</span>');
      if (m.instName) pills.push('<span class="pill">' + esc(m.instName) + '</span>');
      if (cf) pills.push('<span class="pill bad">⚠ conflict</span>');
      if (off) pills.push('<span class="pill warn" title="Starts off an anchor time">off-anchor</span>');
      if (snapBtn) pills.push(snapBtn);
      if (m.scheduled && seatProblem(r)) pills.push('<span class="pill bad">⏱ short ' + seatOf(r).chk.short + ' min/wk</span>');
      pills.push('<span class="pill hrs" title="OSUIT catalog hours">' + esc(C.plainHours(infoOf(r))) + '</span>');
      if (r.autoPlaced) pills.push('<span class="pill auto-dot" title="Auto-placed — click MWF/TR or drag to confirm the days">auto</span>');
      if (r.isNew) pills.push('<span class="pill">new</span>');
      var crn = g(r, 'COURSE_REFERENCE_NUMBER');
      return '<div class="' + cls + ' dz' + (ui.flashId === r.id ? ' flash' : '') + '" draggable="true" data-id="' + r.id + '"><div class="t1"><span><span class="grip" aria-hidden="true">⋮⋮</span>' + esc(cname(r)) + '</span><span class="muted small">' + (crn ? 'CRN ' + esc(crn) : '<span class="no-crn">No CRN</span>') + '</span><button type="button" class="icon-btn del" data-del="' + r.id + '" title="Delete this class (you can undo)" aria-label="Delete class">🗑</button></div>' +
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
        var cf = conflictIdx[r.id];
        var cls = 'blk dz' + (r.id === ui.selected ? ' selected' : '') + (cf ? ' conflict' : '') + (isOffAnchor(m) ? ' offanchor' : '') + (ui.flashId === r.id ? ' flash' : '');
        var big = hgt >= 44;
        return '<div class="' + cls + '" draggable="true" data-id="' + r.id + '" data-day="' + d + '" style="--h:' + hueOf(r, m) + ';top:' + top + 'px;height:' + hgt + 'px;left:calc(' + left + '% + 1px);width:calc(' + w + '% - 2px)" title="' + esc(cname(r) + ' · ' + g(r, 'TITLE_SHORT_DESC') + '\n' + dayStr(m) + ' ' + timeRange(m) + '\n' + (m.bld + ' ' + m.room).trim() + '\n' + m.instName + (isOffAnchor(m) ? '\n(starts off an anchor time)' : '')) + '">' +
          '<span class="grip" aria-hidden="true">⋮⋮</span>' + (cf ? '<span class="warn-ico">⚠</span>' : '') + '<b>' + esc(cname(r)) + '</b> ' + (big ? '<span class="bt">' + esc(g(r, 'TITLE_SHORT_DESC')) + '</span>' : '') +
          '<div class="bt">' + esc(timeRange(m)) + (hgt >= 32 ? ' · ' + esc((m.bld + ' ' + m.room).trim()) : '') + '</div>' +
          (big && m.instName ? '<div class="bt">' + esc(m.instName) + '</div>' : '') + '<span class="rt"></span><span class="rz" title="Drag to change the end time"></span></div>';
      }).join('') + '</div>';
    });
    html += '</div>';
    if (!rows.length) html += '<div class="grid-empty">Nothing on the grid yet. Drag a section from the list onto a day, or pick a section and click a time slot.</div>';
    $('gridWrap').innerHTML = html;
    $('gridWrap').dataset.lo = rg.lo; $('gridWrap').dataset.px = px;
  }

  // ---------- table ----------
  function tableHTML(rows, opts) {
    opts = opts || {};
    var delHead = opts.editable ? '<th class="no-print"></th>' : '';
    return '<table class="sched"><thead><tr><th>Course</th><th>Title</th><th>CRN</th><th>Campus</th><th>Type</th><th>Days</th><th>Time</th><th>Room</th><th>Instructor</th><th>Hours</th><th>Seat time</th><th>Dates</th><th>Notes</th>' + delHead + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var m = mt(r), notes = [];
        if (!m.scheduled) notes.push('Not scheduled');
        if (conflictIdx[r.id]) notes.push('⚠ ' + conflictIdx[r.id].map(function (c) { return c.type; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(' + ') + ' conflict');
        if (m.scheduled && isOffAnchor(m)) notes.push('Off-anchor start');
        var del = opts.editable ? '<td class="no-print"><button type="button" class="icon-btn del" data-del="' + r.id + '" title="Delete this class (you can undo)" aria-label="Delete class">🗑</button></td>' : '';
        return '<tr class="row' + (r.id === ui.selected ? ' selected' : '') + '" data-id="' + r.id + '"><td><b>' + esc(cname(r)) + '</b></td><td>' + esc(g(r, 'TITLE_SHORT_DESC')) + '</td><td>' + (g(r, 'COURSE_REFERENCE_NUMBER') ? esc(g(r, 'COURSE_REFERENCE_NUMBER')) : '<span class="no-crn">No CRN</span>') + '</td><td>' + esc(String(g(r, 'CAMPUS_DESC')).replace('OSUIT-', '')) +
          '</td><td>' + esc(g(r, 'MEETING_TYPE')) + '</td><td>' + esc(dayStr(m)) + '</td><td>' + esc(timeRange(m)) + '</td><td>' + esc((m.bld + ' ' + m.room).trim()) + '</td><td>' + esc(m.instName) +
          '</td><td>' + esc(C.plainHours(infoOf(r))) + '</td><td>' + seatBadge(r, true) + '</td><td>' + esc(m.sd ? C.fmtDateShort(m.sd) + (m.ed ? '–' + C.fmtDateShort(m.ed) : '') : '') + '</td><td>' + esc(notes.join('; ')) + '</td>' + del + '</tr>';
      }).join('') + '</tbody></table>';
  }
  function renderTable() {
    var rows = model.rows.slice().filter(function (r) { return !ui.gCourse || courseKeyOf(r) === ui.gCourse; }).sort(function (a, b) { return cname(a).localeCompare(cname(b), undefined, { numeric: true }) || String(g(a, 'COURSE_REFERENCE_NUMBER')).localeCompare(String(g(b, 'COURSE_REFERENCE_NUMBER'))); });
    $('tableWrap').innerHTML = tableHTML(rows, { editable: true });
  }
  function renderPrintBits() {
    var f = [];
    if (ui.gRoom) f.push('Room: ' + ($('gRoom').selectedOptions[0] || {}).text);
    if (ui.gInst) f.push('Instructor: ' + ($('gInstructor').selectedOptions[0] || {}).text);
    if (ui.gCampus) f.push('Campus: ' + ui.gCampus);
    if (ui.gCohort) f.push('Cohort: ' + ui.gCohort);
    if (ui.gCourse) f.push('Course: ' + ui.gCourse);
    var rows = (model && model.rows) ? model.rows.slice() : [];
    var st = model && model.rows ? C.stats(model) : { total: 0, scheduled: 0, conflicts: [] };
    var ap = (rows[0]) ? C.get(model, rows[0], 'ACADEMIC_PERIOD') : '';
    $('printHead').innerHTML = '<h1>Class Schedule' + (ap ? ' — Term ' + esc(ap) : '') + '</h1><p>' + st.scheduled + ' of ' + st.total + ' sections scheduled' + (f.length ? ' · ' + esc(f.join(' · ')) : ' · All rooms and instructors') + ' · Printed ' + new Date().toLocaleDateString() + '</p>';
    rows.sort(function (a, b) { return cname(a).localeCompare(cname(b), undefined, { numeric: true }); });
    $('printTable').innerHTML = '<h2>All sections</h2>' + tableHTML(rows);
  }

  // ---------- print / send-off package ----------
  function termText() {
    if (!model || !model.rows || !model.rows.length) return '';
    var r0 = model.rows[0]; if (!r0) return '';
    var d = String(C.get(model, r0, 'SUB_ACADEMIC_PERIOD_DESC') || '').trim(), ap = String(C.get(model, r0, 'ACADEMIC_PERIOD') || '').trim();
    return settings.prTerm || (ap ? 'Term ' + ap : '') + (d && !/full/i.test(d) ? ' · ' + d : '');
  }
  function openHelp() {
    var d = $('helpDialog'); if (!d) return;
    d.showModal();
    var body = $('helpBody'); if (body) body.scrollTop = 0;
  }
  function printGuide() {
    var src = $('helpBody'), dest = $('helpPrint');
    if (!src || !dest) return;
    dest.innerHTML = '<h1>Class Scheduler How-To Guide</h1><p>A plain-English handbook for the live app at your computer. Everything stays in the browser.</p>' + src.innerHTML;
    dest.hidden = false;
    document.body.classList.add('printing-guide');
    if ($('helpDialog').open) $('helpDialog').close();
    setTimeout(function () { window.print(); }, 50);
  }
  function openPrint() {
    if (!model) return;
    $('prDept').value = settings.prDept || 'Instrumentation & Automation';
    $('prTerm').value = settings.prTerm || termText();
    $('printDialog').showModal();
  }
  function restrictionsOf(r) {
    var mr = String(g(r, 'MAJOR_RESTRICTION')).trim(), mj = String(g(r, 'MAJOR')).trim(), sp = String(g(r, 'SPECIAL_PERMISSION')).trim(), out = [];
    if (mr === 'Y') out.push('Major only' + (mj ? ': ' + mj : '')); if (sp === 'Y') out.push('Permission required');
    return out.join('; ') || '—';
  }
  function buildPrintPack(o) {
    var rows = model.rows.slice().sort(function (a, b) { return cname(a).localeCompare(cname(b), undefined, { numeric: true }) || String(g(a, 'COURSE_REFERENCE_NUMBER')).localeCompare(String(g(b, 'COURSE_REFERENCE_NUMBER'))); });
    var st = C.stats(model), h = '';
    h += '<div class="pp-head"><h1>Complete Course Schedule' + (o.term ? ' — ' + esc(o.term) : '') + '</h1><p><b>' + esc(o.dept) + '</b> · Generated ' + esc(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })) + ' · ' + st.total + ' sections (' + st.scheduled + ' scheduled)' + (conflicts.length ? ' · ⚠ ' + conflicts.length + ' conflict(s)' : '') + '</p></div>';
    if (o.sum) {
      var tot = instTotals(), list = hoursList(), r = settings.seat;
      Object.keys(tot).forEach(function (k) { if (!list.some(function (x) { return x.key === k; })) list.push({ key: k, first: tot[k].first, last: tot[k].last, hours: tot[k].hours, sections: tot[k].sections }); });
      h += '<h2>Instructor workload</h2><table class="pp-tbl"><thead><tr><th>Instructor</th><th>Sections</th><th>Teaching hours</th><th>Target</th><th>Status</th></tr></thead><tbody>' +
        list.map(function (e) { return '<tr><td>' + esc(instLabel(e)) + '</td><td>' + e.sections + '</td><td><b>' + fmtH(e.hours) + '</b></td><td>' + r.target + '</td><td>' + esc(loadLabel(e.hours)) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="pp-note">Teaching hours = catalog credit hours × % responsibility (each CRN counted once). Internship load uses the per-section setting in Settings. The provisional default is 3 hours at full responsibility.</p>';
    }
    if (o.counts) {
      var cc = C.courseCounts(model);
      h += '<h2>Course Section Counts</h2><table class="pp-tbl"><thead><tr><th>Course</th><th>Title</th><th>Sections</th><th>Scheduled</th><th>Campuses</th><th>Instructors</th><th>Max seats</th></tr></thead><tbody>' +
        cc.courses.map(function (e) {
          var camps = Object.keys(e.campuses).sort().map(function (c) { return e.campuses[c] + ' ' + String(c).replace(/^OSUIT[-\s]*/i, ''); }).join(', ');
          var insts = Object.keys(e.instructors).sort(function (a, b) { return a.split(/\s+/).pop().localeCompare(b.split(/\s+/).pop()); }).map(function (n) { return n + ' (' + e.instructors[n] + ')'; }).join(', ');
          return '<tr><td><b>' + esc(e.code) + '</b></td><td>' + esc(e.title) + '</td><td><b>' + e.count + '</b></td><td>' + e.scheduled + ' of ' + e.count + '</td><td>' + esc(camps) + '</td><td>' + esc(insts) + '</td><td>' + (e.totalSeats || '—') + '</td></tr>';
        }).join('') +
        '<tr><td colspan="2"><b>Total</b></td><td><b>' + cc.totalSections + '</b></td><td colspan="4">' + cc.totalCourses + ' course' + (cc.totalCourses === 1 ? '' : 's') + '</td></tr></tbody></table>';
    }
    if (o.table) {
      h += '<h2>Complete schedule</h2><table class="pp-tbl"><thead><tr><th>CRN</th><th>Course</th><th>Title</th><th>Days</th><th>Start–End</th><th>Bldg / Room</th><th>Instructor</th><th>Hours</th><th>Seat time</th><th>Campus</th><th>Max</th><th>Restrictions</th></tr></thead><tbody>' +
        rows.map(function (r) {
          var m = mt(r), i = infoOf(r), s = seatOf(r), c = s.chk;
          var seat = c.status === 'exempt' ? 'n/a' : c.status === 'met' ? '✓ ' + s.weekly + '/' + s.req.weekly : c.status === 'none' ? 'needs ' + s.req.weekly : 'SHORT ' + c.short + ' (' + s.weekly + '/' + s.req.weekly + ')';
          return '<tr><td>' + esc(g(r, 'COURSE_REFERENCE_NUMBER')) + '</td><td><b>' + esc(cname(r)) + '</b></td><td>' + esc(g(r, 'TITLE_SHORT_DESC')) + '</td><td>' + esc(dayStr(m) || 'TBA') + '</td><td>' + esc(m.scheduled ? timeRange(m) : 'TBA') + '</td><td>' + esc((m.bld + ' ' + m.room).trim() || 'TBA') +
            '</td><td>' + esc(m.instName || 'TBA') + '</td><td>' + (i.cr != null ? i.cr : '?') + '</td><td>' + esc(seat) + ' min/wk</td><td>' + esc(String(g(r, 'CAMPUS_DESC')).replace('OSUIT-', '')) + '</td><td>' + esc(g(r, 'MAXIMUM_ENROLLMENT')) + '</td><td>' + esc(restrictionsOf(r)) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    if (o.grid) h += '<h2 class="pp-gridh">Weekly grid</h2>';
    return h;
  }
  function doPrintPack() {
    var o = { dept: $('prDept').value.trim() || 'Instrumentation & Automation', term: $('prTerm').value.trim(), grid: $('prGrid').checked, sum: $('prSum').checked, counts: $('prCounts') ? $('prCounts').checked : true, table: $('prTable').checked };
    settings.prDept = o.dept; settings.prTerm = o.term !== termText() ? o.term : ''; saveSettings();
    $('printPack').innerHTML = buildPrintPack(o);
    document.body.classList.add('printing-pack'); document.body.classList.toggle('pk-grid', o.grid);
    $('printDialog').close();
    renderGrid();
    setTimeout(function () { window.print(); }, 50);
  }
  window.addEventListener('afterprint', function () { document.body.classList.remove('printing-pack'); document.body.classList.remove('pk-grid'); document.body.classList.remove('printing-guide'); var hp = $('helpPrint'); if (hp) { hp.hidden = true; hp.innerHTML = ''; } });

  // ---------- standalone seat time calculator ----------
  function openSeatCalc() {
    $('dlCourses').innerHTML = Object.keys(C.CATALOG).map(function (k) { return '<option value="' + esc(k) + '">' + esc(C.CATALOG[k].t) + '</option>'; }).join('');
    $('seatDialog').showModal(); seatCalc();
  }
  function seatCalc() {
    var w = String($('scCourse').value).trim().split(/\s+/), subj = w[0] || '', num = w[1] || '';
    var ov = $('scCr').value !== '' ? { cr: +$('scCr').value } : null;
    var info = C.catalogInfo(subj, num, $('scType').value, null);
    if (ov) { info = Object.assign({}, info, { cr: ov.cr }); var re = C.catalogInfo(subj, '000' + ov.cr, $('scType').value || (info.kind === 'lecture+lab' ? 'Combined lecture and lab' : info.kind)); info.lec = re.lec; info.lab = re.lab; }
    var days = +$('scDays').value, weeks = Math.max(1, +$('scWeeks').value || 16), share = Math.max(0, Math.min(100, +$('scF2f').value)) / 100;
    var q = C.seatTime(info, { rules: settings.seat, weeks: weeks, share: share, days: days }), start = C.parseHM($('scStart').value), r = settings.seat, out = '';
    out += '<div class="note"><b>' + esc(info.key || 'Course') + '</b>' + (info.title ? ' — ' + esc(info.title) : '') + ': ' + esc(C.plainHours(info)) + '</div>';
    if (q.exempt) out += '<div class="note ok">' + esc(q.why) + '.</div>';
    else {
      var e = C.endForSeat(start, days, q.weekly);
      out += '<div class="note">Lecture ' + info.lec + ' cr × ' + r.lecMin + ' min + Lab ' + info.lab + ' cr × ' + r.labMin + ' min = ' + (info.lec * r.lecMin + info.lab * r.labMin) + ' min/wk over ' + r.weeks + ' weeks = <b>' + Math.round(q.total / Math.max(share, 1e-9)) + ' min</b> for the term' + (share < 1 ? ', × ' + Math.round(share * 100) + '% face-to-face = <b>' + q.total + ' min</b>' : '') + '.</div>';
      out += '<div class="note ok">Over <b>' + weeks + ' weeks</b> that is <b>' + q.weekly + ' min/wk</b> → <b>' + q.perMeeting + ' min per meeting</b> (' + C.fmtDur(q.perMeeting) + ') on ' + days + ' day' + (days > 1 ? 's' : '') + '/wk.' + (e != null ? ' Starting ' + C.fmt12(start) + ', end at <b>' + C.fmt12(e) + '</b>.' : '') + '</div>';
    }
    $('scOut').innerHTML = out;
  }

  // ---------- editor ----------
  var PATTERNS = ['MWF', 'TR', 'MW', 'MTWR', 'M', 'T', 'W', 'R', 'F'];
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


  function sectionChoiceLabel(s) {
    if (!s) return 'Section';
    var when = s.scheduled ? ((s.days || []).join('') + ' ' + C.fmt12(s.start) + (s.end != null ? '–' + C.fmt12(s.end) : '')) : 'Unscheduled';
    return (s.instructor || 'Unassigned') + ' · ' + when + (s.room ? ' · ' + s.room : '') + (s.crn ? ' · CRN ' + s.crn : '');
  }
  function combineInto(keepId, absorbId) {
    if (!model || keepId == null || absorbId == null || +keepId === +absorbId) return;
    keepId = +keepId; absorbId = +absorbId;
    if (!rowById(keepId) || !rowById(absorbId)) return toast('One of those sections is missing.', { err: true });
    var result;
    mutate(function () { result = C.combineSections(model, keepId, absorbId); }, { editor: true });
    if (!result || !result.ok) return toast((result && result.error) || 'Could not combine those sections.', { err: true });
    if (ui.selected === absorbId) select(keepId);
    toast(result.message || 'Sections combined.', { undo: true, ms: 8000 });
  }
  function combinePickerHTML(rowId, mode) {
    var row = rowById(rowId);
    if (!row) return '';
    var others = C.otherSectionsOfCourse(model, row) || [];
    if (!others.length) return '';
    var opts = others.map(function (s) { return '<option value="' + s.id + '">' + esc(sectionChoiceLabel(s)) + '</option>'; }).join('');
    if (mode === 'this-into') {
      return '<div class="il-combine" data-absorb="' + rowId + '">' +
        '<label class="f"><span>🔗 Combine this section into</span><select data-il-keep>' + opts + '</select></label>' +
        '<button type="button" class="btn small" data-il-combine title="Fold this section into the one you picked. You can Undo.">🔗 Combine</button></div>';
    }
    return '<div class="ed-combine">' +
      '<label class="f"><span>🔗 Combine with another section…</span><select id="edCombineAbsorb">' + opts + '</select></label>' +
      '<button type="button" class="btn small" data-act="combine">Combine into this section</button>' +
      '<p class="muted small">The selected section is merged into this one. This section keeps its days, time, room, instructor, and CRN. Enrollment caps and headcounts are added together, and the other instructor’s teaching load is freed. You can Undo.</p></div>';
  }
  function setCohortStudentCount(name, raw, opts) {
    opts = opts || {};
    name = C.canonicalCohortName(name) || String(name || '').trim();
    if (!name) return;
    settings.cohortStudents = settings.cohortStudents || {};
    if (raw === '' || raw == null) delete settings.cohortStudents[name];
    else {
      var n = +raw;
      if (!isFinite(n) || n < 0) return;
      settings.cohortStudents[name] = Math.round(n);
    }
    persistCohortSettings();
    if (opts.trim !== false && settings.autoTrimOnCount !== false && model) applyAutoSyncIfNeeded({ flushed: true });
    if (opts.update !== false) updateSizePanels();
  }
  function commitCohortStudentInputs() {
    var changed = false;
    document.querySelectorAll('[data-cohort-students]').forEach(function (inp) {
      var name = C.canonicalCohortName(inp.getAttribute('data-cohort-students')) || inp.getAttribute('data-cohort-students');
      if (!name) return;
      settings.cohortStudents = settings.cohortStudents || {};
      var raw = inp.value;
      var prev = settings.cohortStudents[name];
      if (raw === '' || raw == null) {
        if (prev != null) { delete settings.cohortStudents[name]; changed = true; }
      } else {
        var n = +raw;
        if (!isFinite(n) || n < 0) return;
        n = Math.round(n);
        if (prev !== n) { settings.cohortStudents[name] = n; changed = true; }
      }
      inp.dataset.applied = inp.value;
    });
    if (changed) persistCohortSettings();
    return changed;
  }
  function cohortSyncPlan() { return model ? C.planCohortSync(model, settings, { anchors: settings.anchors, rules: settings.seat, instructors: paletteInstructors(), strictCohort: true }) : { remove: [], add: [] }; }
  function applyAutoSyncIfNeeded(opts) {
    opts = opts || {};
    if (!model) return;
    if (!opts.flushed) commitCohortStudentInputs();
    var plan = cohortSyncPlan();
    if (!(plan.remove && plan.remove.length) && !(plan.add && plan.add.length)) return;
    applyCohortSyncPlan(plan, { flushed: true });
  }
  function applyCohortSyncPlan(plan, opts) {
    opts = opts || {};
    if (!opts.flushed) commitCohortStudentInputs();
    plan = plan || cohortSyncPlan();
    var nAdd = (plan.add || []).length, nRem = (plan.remove || []).length;
    if (!nAdd && !nRem) return toast('Nothing to sync — the calendar already matches your cohort sizes. Evening, Online, Internship, and protected instructors are left alone.', { ms: 5000 });
    var out;
    mutate(function () { out = C.applyCohortSync(model, plan, { settings: settings }); }, { editor: true });
    var bits = [];
    if (out && out.addedCount) bits.push('added ' + out.addedCount + ' section' + (out.addedCount === 1 ? '' : 's') + ((plan.add || []).filter(function (a) { return a.placed; }).length ? ' to the calendar' : ''));
    if (out && out.removedCount) bits.push('removed ' + out.removedCount + ' extra daytime section' + (out.removedCount === 1 ? '' : 's'));
    var extra = (plan.skippedProtected && plan.skippedProtected.length) ? ' Protected sections were left alone (' + plan.skippedProtected.map(function (p) { return p.label || p.course; }).join(', ') + ').' : '';
    var detail = [];
    (plan.add || []).forEach(function (a) { detail.push(a.label || a.key); });
    (plan.remove || []).forEach(function (r) { detail.push(r.label || r.course); });
    toast((bits.join(' and ') || 'Calendar updated') + (detail.length ? ': ' + detail.join('; ') : '') + '. Instructor hours are up to date.' + extra, { undo: true, ms: 9000 });
    updateSizePanels();
    return out;
  }
  function refreshCalendar(opts) {
    opts = opts || {};
    commitCohortStudentInputs();
    if (opts.sync && model) {
      var plan = cohortSyncPlan();
      if ((plan.add && plan.add.length) || (plan.remove && plan.remove.length)) {
        applyCohortSyncPlan(plan, { flushed: true });
        if (!opts.silent) return;
      }
    }
    refresh({ editor: true });
    if (!opts.silent) toast('Calendar and instructor hours are up to date.', { ms: 3500 });
  }
  function cohortStudentInputsHTML(prefix) {
    prefix = prefix || 'cs';
    var names = knownCohorts();
    var map = C.cohortStudentsMap(settings);
    if (!names.length) return '<p class="muted small">No cohorts yet.</p>';
    return '<div class="cs-students">' + names.map(function (name) {
      var v = map[name] != null ? map[name] : '';
      var id = prefix + '-n-' + name.replace(/[^a-zA-Z0-9]+/g, '-');
      return '<label class="f cs-stu"><span>' + esc(name) + '</span><input type="number" min="0" max="500" inputmode="numeric" id="' + esc(id) + '" data-cohort-students="' + esc(name) + '" value="' + esc(v) + '" placeholder="—"></label>';
    }).join('') + '</div>';
  }
  function bindCohortStudentInputs(root) {
    if (!root) return;
    root.querySelectorAll('[data-cohort-students]').forEach(function (inp) {
      var apply = function () {
        if (inp.dataset.applied === inp.value) return;
        inp.dataset.applied = inp.value;
        setCohortStudentCount(inp.getAttribute('data-cohort-students'), inp.value, { trim: true });
      };
      inp.addEventListener('change', apply);
      inp.addEventListener('blur', apply);
      inp.addEventListener('input', function () {
        if (inp.dataset.applied === inp.value) return;
        delete inp.dataset.applied;
        if (inp._csTimer) clearTimeout(inp._csTimer);
        inp._csTimer = setTimeout(apply, 600);
      });
    });
  }
  function sizeNeedsHTML() {
    if (!model) return '<p class="muted">Load or start a schedule to see how many sections each class needs.</p>';
    var needs = C.cohortSectionNeeds(model, settings);
    var plan = C.planCohortSync(model, settings, { anchors: settings.anchors, rules: settings.seat, instructors: paletteInstructors() });
    var cap = needs.cap || settings.cohortCap || C.DEFAULT_COHORT_CAP;
    var head = '<p class="muted small">Default face-to-face cap is <b>' + cap + '</b> students per section. Online and Internship classes are <b>uncapped</b> (they are never auto-trimmed for headcount). Evening 6:00–9:00 PM classes and protected instructors (Carlos, after 9:00 AM) are also left alone.</p>';
    if (!needs.cohorts || !needs.cohorts.length) {
      head += '<p class="note">Enter a student count for at least one cohort, then you’ll see how many sections each class needs. Example: 20 students ÷ 12 = 2 Motors &amp; Controls sections.</p>';
    }
    var rows = (needs.courses || []).filter(function (c) { return c.sizedCohorts && c.sizedCohorts.length || c.uncapped || c.current; });
    var table = '';
    if (rows.length) {
      table = '<table class="cs-table"><thead><tr><th>Course</th><th>Students / need</th><th>On the board</th><th>Status</th></tr></thead><tbody>' + rows.map(function (c) {
        var st = c.uncapped ? 'uncapped' : c.status;
        var stLab = c.uncapped ? 'Uncapped (Online / Internship)' : (c.status === 'extra' ? (c.extra + ' extra') : (c.status === 'short' ? ('Short ' + c.short) : (c.status === 'unsized' ? 'No headcount yet' : 'OK')));
        var need = c.uncapped ? '1 (uncapped)' : (c.needed ? (c.needed + ' section' + (c.needed === 1 ? '' : 's')) : '—');
        var cur = c.current + ' in person' + (c.evening ? ', ' + c.evening + ' evening' : '') + (c.online ? ', ' + c.online + ' online' : '') + (c.intern ? ', ' + c.intern + ' intern' : '');
        var title = esc(c.key) + (c.title ? ' <span class="muted">' + esc(c.title) + '</span>' : '');
        return '<tr class="cs-' + st + '"><td>' + title + '</td><td>' + need + '</td><td>' + esc(cur) + '</td><td>' + esc(stLab) + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    var preview = '';
    var nAdd = (plan.add || []).length, nRem = (plan.remove || []).length;
    if (nAdd || nRem) {
      preview = '<div class="cs-preview"><h4>Sync preview</h4><p class="muted small">Missing face-to-face sections will be created and placed on the calendar (MWF / TR, after each instructor’s earliest start). Extra latest daytime sections will be removed. Evening, Online, Internship, and protected instructors stay. Instructor hours update immediately. You can Undo.</p>';
      if (nAdd) preview += '<p><b>Add ' + nAdd + ' section' + (nAdd === 1 ? '' : 's') + '</b></p><ul>' + plan.add.map(function (a) { return '<li>' + esc(a.label || a.key) + '</li>'; }).join('') + '</ul>';
      if (nRem) preview += '<p><b>Remove ' + nRem + ' extra daytime section' + (nRem === 1 ? '' : 's') + '</b></p><ul>' + plan.remove.map(function (r) { return '<li>' + esc(r.label || r.course) + '</li>'; }).join('') + '</ul>';
      if (plan.skippedProtected && plan.skippedProtected.length) preview += '<p class="muted small">Left alone: ' + plan.skippedProtected.map(function (p) { return esc(p.label || p.course); }).join(', ') + '</p>';
      preview += '<button type="button" class="btn small primary" id="btnApplyRefresh">🔄 Apply &amp; Refresh Calendar</button></div>';
    } else {
      preview = '<div class="cs-preview"><p>The calendar already matches your cohort sizes (or leftover extras are evening, Online, Internship, or protected).</p>' +
        '<button type="button" class="btn small" id="btnApplyRefresh">🔄 Apply &amp; Refresh Calendar</button></div>';
    }
    return head + table + preview;
  }
  function renderSizeDrawer() {
    var body = $('sizeDrawerBody'); if (!body) return;
    var cap = settings.cohortCap > 0 ? settings.cohortCap : C.DEFAULT_COHORT_CAP;
    var html = '<section><p>Enter how many students are in each cohort. Face-to-face classes default to a cap of <b>12</b>, so 20 students need 2 sections of Motors &amp; Controls and 2 of Hydraulics. <b>Online and Internship classes are uncapped.</b></p>' +
      '<div class="two"><label class="field"><span>Default face-to-face section cap</span><input type="number" id="sizeCap" min="1" max="200" value="' + esc(cap) + '"></label>' +
      '<label class="check" style="align-self:end"><input type="checkbox" id="sizeAutoTrim"' + (settings.autoTrimOnCount !== false ? ' checked' : '') + '> Auto-sync sections when student counts change (add missing and trim extras)</label></div>' +
      '<h3>Students in each cohort</h3>' + cohortStudentInputsHTML('size') +
      '</section><section id="sizeNeeds">' + sizeNeedsHTML() + '</section>';
    body.innerHTML = html;
    bindCohortStudentInputs(body);
    var capInp = $('sizeCap');
    if (capInp) {
      var saveCap = function () {
        var n = +capInp.value;
        if (!isFinite(n) || n < 1) return;
        settings.cohortCap = Math.round(n);
        persistCohortSettings();
        if (settings.autoTrimOnCount !== false && model) applyAutoSyncIfNeeded();
        updateSizePanels();
      };
      capInp.addEventListener('change', saveCap);
      capInp.addEventListener('blur', saveCap);
    }
    if ($('sizeAutoTrim')) $('sizeAutoTrim').onchange = function (e) {
      settings.autoTrimOnCount = e.target.checked;
      persistCohortSettings();
    };
    if ($('btnApplyRefresh')) $('btnApplyRefresh').onclick = function () { refreshCalendar({ sync: true }); };
  }
  function updateSizePanels() {
    var needs = $('sizeNeeds');
    if (needs && $('sizeDrawer') && !$('sizeDrawer').hidden) {
      needs.innerHTML = sizeNeedsHTML();
      if ($('btnApplyRefresh')) $('btnApplyRefresh').onclick = function () { refreshCalendar({ sync: true }); };
    }
    var setBox = $('cohortStudentBox');
    if (setBox && $('settingsDrawer') && !$('settingsDrawer').hidden) renderCohortStudentInputs();
  }
  function renderCohortStudentInputs() {
    var box = $('cohortStudentBox'); if (!box) return;
    box.innerHTML = cohortStudentInputsHTML('set');
    bindCohortStudentInputs(box);
  }
  function renderInstructorRules() {
    var box = $('instructorRulesBox'); if (!box) return;
    var rules = Array.isArray(settings.instructorRules) ? settings.instructorRules : [];
    var html = rules.map(function (r, i) {
      return '<div class="ir-row" data-ir="' + i + '">' +
        '<label class="f"><span>Name</span><input type="text" data-ir-field="name" value="' + esc(r.name || '') + '" placeholder="e.g. Carlos"></label>' +
        '<label class="f"><span>Earliest start</span><input type="time" data-ir-field="earliestStart" value="' + esc((r.earliestStart || '09:00').slice(0, 5)) + '"></label>' +
        '<label class="check"><input type="checkbox" data-ir-field="protectFromTrim"' + (r.protectFromTrim ? ' checked' : '') + '> Protect from auto-trim</label>' +
        '<button type="button" class="btn small danger" data-ir-del="' + i + '" title="Remove this rule">Remove</button></div>';
    }).join('') || '<p class="muted small">No instructor rules yet. Add one if someone can only work after a certain time, or should be protected when auto-trimming extra sections.</p>';
    box.innerHTML = html + '<button type="button" class="btn small" id="btnAddInstRule">Add instructor rule</button>';
    box.querySelectorAll('.ir-row').forEach(function (row) {
      var i = +row.getAttribute('data-ir');
      row.querySelectorAll('[data-ir-field]').forEach(function (inp) {
        var ev = inp.type === 'checkbox' ? 'change' : 'change';
        inp.addEventListener(ev, function () {
          if (!settings.instructorRules[i]) return;
          if (inp.type === 'checkbox') settings.instructorRules[i][inp.getAttribute('data-ir-field')] = inp.checked;
          else settings.instructorRules[i][inp.getAttribute('data-ir-field')] = inp.value.trim();
          persistCohortSettings();
          if (model) refresh();
        });
      });
    });
    box.querySelectorAll('[data-ir-del]').forEach(function (b) {
      b.onclick = function () {
        settings.instructorRules.splice(+b.getAttribute('data-ir-del'), 1);
        persistCohortSettings();
        renderInstructorRules();
        if (model) refresh();
      };
    });
    if ($('btnAddInstRule')) $('btnAddInstRule').onclick = function () {
      settings.instructorRules = settings.instructorRules || [];
      settings.instructorRules.push({ name: '', earliestStart: '09:00', protectFromTrim: true });
      persistCohortSettings();
      renderInstructorRules();
    };
  }
  function openSizeDrawer() {
    closeAsk();
    $('settingsDrawer').hidden = true;
    renderSizeDrawer();
    $('sizeDrawer').hidden = false;
    $('backdrop').hidden = false;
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
    html += '<details class="ed-sec"' + (row.isNew || !g(row, 'COURSE_REFERENCE_NUMBER') ? ' open' : '') + '><summary><b>Class details</b> <span class="muted small">title, CRN, campus, size</span></summary><div class="two" style="margin-top:8px">' +
      '<label class="f">Subject<input type="text" data-field="SUBJECT" value="' + esc(g(row, 'SUBJECT')) + '"></label><label class="f">Course number<input type="text" data-field="COURSE_NUMBER" value="' + esc(g(row, 'COURSE_NUMBER')) + '"></label></div>' +
      '<label class="f" style="margin-top:8px">Title<input type="text" data-field="TITLE_SHORT_DESC" value="' + esc(g(row, 'TITLE_SHORT_DESC')) + '"></label>' +
      '<div class="two" style="margin-top:8px"><label class="f">CRN<input type="text" data-field="COURSE_REFERENCE_NUMBER" value="' + esc(g(row, 'COURSE_REFERENCE_NUMBER')) + '"></label><label class="f">Max enrollment<input type="number" min="0" data-field="MAXIMUM_ENROLLMENT" value="' + esc(g(row, 'MAXIMUM_ENROLLMENT')) + '"></label></div>' +
      '<div class="two" style="margin-top:8px"><label class="f">Campus<input type="text" data-field="CAMPUS_DESC" value="' + esc(g(row, 'CAMPUS_DESC')) + '"></label><label class="f">Term code<input type="text" data-field="ACADEMIC_PERIOD" value="' + esc(g(row, 'ACADEMIC_PERIOD')) + '" placeholder="e.g. 202710"></label></div>' +
      '<label class="f" style="margin-top:8px">Schedule type<input type="text" data-field="SCHEDULE_DESC" value="' + esc(g(row, 'SCHEDULE_DESC')) + '" placeholder="Lecture"></label></details>';

    html += '<div class="ed-sec"><h4>Days</h4><div class="chips">' + PATTERNS.map(function (p) { return '<button class="chip' + (p === dayStr(m) ? ' on' : '') + '" data-pattern="' + p + '">' + p + '</button>'; }).join('') + '<button class="chip off" data-pattern="">None</button></div>' +
      '<div class="daybtns">' + C.DAYS.map(function (d) { return '<button class="daybtn' + (daySet.indexOf(d) >= 0 ? ' on' : '') + (d === 'S' || d === 'U' ? ' wk' : '') + '" data-day="' + d + '" title="' + C.DAY_NAMES[d] + '">' + d + '</button>'; }).join('') + '</div></div>';

    html += '<div class="ed-sec"><h4>Start time</h4><div class="chips">' + anchors.map(function (a) { return '<button class="chip' + (m.b === a ? ' on' : '') + '" data-start="' + a + '">' + C.fmt12(a).replace(' ', '&nbsp;') + '</button>'; }).join('') + '</div>' +
      '<div class="two" style="margin-top:8px"><label class="f">Custom start (e.g. 6:00 PM)<input type="time" data-time="begin" value="' + (m.b != null ? C.toColon(m.b) : '') + '"></label>' +
      '<label class="f">Snap end to anchor<select data-endanchor><option value="">—</option>' + endAnchors.map(function (a) { return '<option value="' + a + '"' + (m.e === a ? ' selected' : '') + '>' + C.fmt12(a) + ' (' + C.fmtDur(a - m.b) + ')</option>'; }).join('') + '</select></label></div></div>';

    html += '<div class="ed-sec"><h4>Length</h4><div class="chips">' + C.DURATION_PRESETS.map(function (p) { return '<button class="chip' + (dur === p.min ? ' on' : '') + '" data-dur="' + p.min + '">' + p.label + '</button>'; }).join('') + '</div>' +
      '<div class="two" style="margin-top:8px"><label class="f">End time<input type="time" data-time="end" value="' + (m.end != null ? C.toColon(m.end) : '') + '"></label>' +
      '<label class="f">Minutes<input type="number" min="5" step="5" data-minutes value="' + (dur || '') + '"></label></div>' +
      '<div class="time-readout">' + (m.scheduled || (m.b != null && m.e != null) ? esc(dayStr(m) || 'no days yet') + ' · ' + esc(timeRange(m)) + ' (' + C.fmtDur(dur) + ')' : '<span class="muted">Pick days and a start time</span>') + '</div>' +
      '<div id="edSnap">' + (C.needsAnchorSnap(m.b, settings.anchors) ? '<div class="note warn">Start is not a 9/9/26 anchor. ' + snapButtonHTML(row, m) + '</div>' : '') + '</div>' +
      '<div id="edOff"></div></div>';

    html += '<div class="ed-sec seat-sec"><h4>Delivery &amp; Seat Time</h4>' + deliveryButtonsHTML(row) + '<div id="edSeat">' + seatPanelHTML(row) + '</div>' + seatInputsHTML(row) + '</div>';
    var cohNow = cohortOf(row), cohNames = knownCohorts();
    html += '<div class="ed-sec"><h4>Student Cohort</h4><p class="muted small">Which semester’s students take this class? Used to check the student timetable, not just the instructor.</p>' +
      '<label class="f">Cohort<select id="edCohort"><option value="">Unassigned</option>' + cohNames.map(function (c) { return '<option value="' + esc(c) + '"' + (c === cohNow ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
      '<label class="radio" style="margin-top:8px"><input type="checkbox" id="edCohortAll" checked> Apply to all sections of ' + esc(courseKeyOf(row) || 'this course') + '</label></div>';
    html += '<div class="ed-sec"><h4>Room</h4><div class="two"><label class="f">Building<input type="text" list="dlBld" data-field="BUILDING" value="' + esc(g(row, 'BUILDING')) + '" placeholder="e.g. CEC"></label>' +
      '<label class="f">Room<input type="text" data-field="ROOM" value="' + esc(g(row, 'ROOM')) + '" placeholder="e.g. 104"></label></div>' +
      '<datalist id="dlBld">' + blds.map(function (b) { return '<option value="' + esc(b) + '">'; }).join('') + '</datalist>' +
      '<div id="roomChips">' + roomChipsHTML(row) + '</div></div>';

    html += '<div class="ed-sec"><h4>Instructor</h4><div id="instChips">' + instChipsHTML(row) + '</div>' +
      '<div class="two"><label class="f">First name<input type="text" data-field="PRIMARY_INSTRUCTOR_FIRST_NAME" value="' + esc(g(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME')) + '"></label>' +
      '<label class="f">Last name<input type="text" data-field="PRIMARY_INSTRUCTOR_LAST_NAME" value="' + esc(g(row, 'PRIMARY_INSTRUCTOR_LAST_NAME')) + '"></label></div>' +
      '<div class="two" style="margin-top:8px"><label class="f">ID<input type="text" data-field="PRIMARY_INSTRUCTOR_ID" value="' + esc(g(row, 'PRIMARY_INSTRUCTOR_ID')) + '"></label>' +
      '<label class="f">% responsibility<input type="number" min="0" max="100" data-field="PERCENTAGE_OF_RESPONSIBILITY" value="' + esc(g(row, 'PERCENTAGE_OF_RESPONSIBILITY')) + '" placeholder="100"></label></div></div>';

    html += combinePickerHTML(row.id, 'into-this');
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
      '<button class="btn small danger" data-act="delete" title="Remove this section from the schedule (you can undo)">🗑 Delete class</button></div>' +
      '<div class="muted small" style="margin-top:6px">Section ' + (idx + 1) + ' of ' + model.rows.length + '</div></div>';
    html += '</div>';
    ed.innerHTML = html;
    updateEditorLive();
  }

  function deliveryButtonsHTML(row) {
    var share = deliveryPctOf(row);
    var opts = [
      { v: 100, l: 'Full-Time (100%)' },
      { v: 75, l: 'Hybrid 75%' },
      { v: 50, l: 'Hybrid 50%' },
      { v: 25, l: 'Hybrid 25%' },
      { v: 0, l: 'Online (0%)' }
    ];
    return '<div class="chips deliv-chips">' + opts.map(function (o) {
      return '<button type="button" class="chip' + (share === o.v ? ' on' : '') + '" data-deliv="' + o.v + '">' + o.l + '</button>';
    }).join('') + '</div>';
  }
  function seatPanelHTML(row) {
    var s = seatOf(row), i = s.info, q = s.req, r = settings.seat, m = mt(row), out = [];
    var src = i.source === 'catalog' ? 'OSUIT catalog' : i.source === 'override' ? 'your override' : i.source === 'course number' ? 'last digit of the course number' : 'unknown';
    out.push('<div class="seat-line"><b>' + esc(cname(row)) + '</b> · ' + (i.cr == null ? 'credit hours unknown' : i.cr + ' credit hour' + (i.cr === 1 ? '' : 's')) + (i.cr != null && i.kind !== 'internship' ? ' (' + i.lec + ' lecture + ' + i.lab + ' lab)' : '') + ' <span class="muted small">from ' + src + '</span></div>');
    var del = s.share >= 1 ? 'Face-to-face (100%)' : s.share <= 0 ? 'Online (0% in class)' : 'Blended — ' + Math.round(s.share * 100) + '% in class';
    out.push('<div class="seat-line">Term: <b>' + s.weeks + ' weeks</b>' + (m.sd && m.ed ? ' <span class="muted small">(' + C.fmtDateShort(m.sd) + '–' + C.fmtDateShort(m.ed) + ')</span>' : ' <span class="muted small">(standard)</span>') + ' · Delivery: <b>' + esc(del) + '</b></div>');
    if (q.exempt) out.push('<div class="note ok">' + esc(q.why) + '. Nothing to check.</div>');
    else {
      var sess = q.perMeeting, rnd = (m.b != null && s.days) ? C.endForSeat(m.b, s.days, q.weekly) : null;
      var rndMin = rnd != null && m.b != null ? rnd - m.b : null;
      out.push('<div class="seat-need">Total hours needed: <b>' + (q.total / 60).toFixed(1) + ' hrs</b> for the term · <b>' + q.weekly + '</b> min/week in person · <b>' + (sess != null ? sess : '—') + '</b> min per session' + (rndMin != null ? ' <span class="muted small">(places as ' + rndMin + ' min, rounded to 5)</span>' : '') + '</div>');
      var f = r.weeks !== s.weeks ? ' × ' + r.weeks + '/' + s.weeks + ' wks' : '';
      var sh = s.share < 1 ? ' × ' + Math.round(s.share * 100) + '%' : '';
      out.push('<table class="seat-tbl"><tr><td>Lecture</td><td>' + i.lec + ' cr × ' + r.lecMin + ' min' + f + sh + '</td><td><b>' + Math.round(q.lecWk) + '</b> min/wk</td></tr>' +
        '<tr><td>Lab</td><td>' + i.lab + ' cr × ' + r.labMin + ' min' + f + sh + '</td><td><b>' + Math.round(q.labWk) + '</b> min/wk</td></tr>' +
        '<tr class="tot"><td>Required</td><td>' + q.total + ' min for the term</td><td><b>' + q.weekly + '</b> min/wk</td></tr>' +
        '<tr><td>Per meeting</td><td>' + (s.days ? s.days + ' day' + (s.days > 1 ? 's' : '') + '/wk' : 'pick days') + '</td><td>' + (q.perMeeting ? '<b>' + q.perMeeting + '</b> min (' + C.fmtDur(q.perMeeting) + ')' : '—') + '</td></tr>' +
        '<tr><td>Scheduled</td><td>' + (s.weekly ? (crnGroup(row).length > 1 ? 'all meetings of this CRN' : s.days + ' × ' + (m.e - m.b) + ' min') : 'not scheduled yet') + '</td><td><b>' + s.weekly + '</b> min/wk</td></tr></table>');
      out.push('<div class="seat-res">' + seatBadge(row) + (m.b != null && s.days && s.chk.status !== 'met' ? ' <button class="btn small primary" data-act="autoend">Apply calculated end time</button>' : m.b != null && s.days && s.chk.diff > 15 ? ' <button class="btn small" data-act="autoend" title="Trim the end time to exactly the required seat time">Apply calculated end time</button>' : m.b != null && s.days ? ' <button class="btn small" data-act="autoend">Apply calculated end time</button>' : '') + '</div>');
    }
    var f1 = String(g(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim(), l1 = String(g(row, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim();
    var lh = C.loadHours(i, g(row, 'PERCENTAGE_OF_RESPONSIBILITY'), r, row.internshipLoadHours), pct = C.isBlank(g(row, 'PERCENTAGE_OF_RESPONSIBILITY')) ? 100 : +g(row, 'PERCENTAGE_OF_RESPONSIBILITY');
    if (f1 || l1) {
      var t = instTotals()[nameKey(f1, l1)], th = t ? t.hours : 0;
      out.push('<div class="seat-line load ' + C.loadStatus(th, r) + '">Load: counts <b>' + fmtH(lh) + ' hrs</b> for ' + esc((f1 + ' ' + l1).trim()) + ' (' + pct + '% responsibility) → total <b>' + fmtH(th) + '</b> of ' + r.target + ' (' + esc(loadLabel(th)) + ')</div>');
    } else out.push('<div class="seat-line muted small">Load: ' + fmtH(lh) + ' hrs once an instructor is assigned.</div>');
    return out.join('');
  }
  function seatInputsHTML(row) {
    var i = infoOf(row), ov = settings.catOverrides[i.key] || {}, f2f = model.ext && model.ext.f2f ? model.ext.f2f[row.id] : null;
    var theoryPct = (i.cr ? Math.round((i.lec / i.cr) * 100) : '');
    var labPct = (i.cr ? Math.round((i.lab / i.cr) * 100) : '');
    return '<details class="seat-adv"><summary class="small">Adjust hours / theory–lab split / custom %</summary><div class="three" style="margin-top:6px">' +
      '<label class="f">Credit hrs<input type="number" min="0" max="12" step="1" data-cat="cr" value="' + esc(ov.cr != null ? ov.cr : '') + '" placeholder="' + esc(i.cr != null && ov.cr == null ? i.cr : '') + '"></label>' +
      '<label class="f">Lecture cr<input type="number" min="0" max="12" step="0.5" data-cat="lec" value="' + esc(ov.lec != null ? ov.lec : '') + '" placeholder="' + esc(ov.lec == null ? i.lec : '') + '"></label>' +
      '<label class="f">Lab cr<input type="number" min="0" max="12" step="0.5" data-cat="lab" value="' + esc(ov.lab != null ? ov.lab : '') + '" placeholder="' + esc(ov.lab == null ? i.lab : '') + '"></label></div>' +
      '<div class="two" style="margin-top:6px"><label class="f">Theory %<input type="number" min="0" max="100" step="1" data-split="theory" value="" placeholder="' + esc(theoryPct) + '"></label>' +
      '<label class="f">Lab %<input type="number" min="0" max="100" step="1" data-split="lab" value="" placeholder="' + esc(labPct) + '"></label></div>' +
      '<div class="two" style="margin-top:6px"><label class="f">Custom % face-to-face (this section)<input type="number" min="0" max="100" step="5" data-seat="f2f" value="' + esc(f2f != null ? f2f : '') + '" placeholder="auto from method"></label><span class="muted small" style="align-self:end">Hour overrides apply to every ' + esc(i.key) + ' section. Leave blank for catalog values. Theory/lab % fills lecture and lab credits.</span></div>' +
      (Object.keys(ov).length ? '<div class="ed-actions"><button class="btn small" data-act="catreset">Reset ' + esc(i.key) + ' to catalog</button></div>' : '') + '</details>';
  }
  /** Update the conflict / anchor notes without rebuilding inputs (keeps typing focus). */
  function updateEditorLive() {
    var row = currentRow(), box = $('edConf'); if (!row || !box) return;
    var cfs = conflictIdx[row.id] || [], parts = [];
    var seen = {};
    cfs.forEach(function (c) {
      var other = c.a === row.id ? c.b : c.a, o = rowById(other); if (!o) return;
      var key = c.type + other; if (seen[key]) return; seen[key] = 1;
      var typ = c.type === 'room' ? 'Room conflict' : c.type === 'cohort' ? ('Cohort conflict (' + C.shortCohort(c.label) + ')') : 'Instructor conflict';
      parts.push('<div class="note bad">⚠ ' + typ + ' (' + esc(c.label) + ', ' + (c.days || []).join('') + ') with <a data-jump="' + other + '">' + esc(cname(o)) + (g(o, 'COURSE_REFERENCE_NUMBER') ? ' · CRN ' + esc(g(o, 'COURSE_REFERENCE_NUMBER')) : '') + '</a></div>');
    });
    var m = mt(row);
    if (!cfs.length && m.scheduled) parts.push('<div class="note ok">✓ No instructor, room, or student-cohort conflicts</div>');
    box.innerHTML = parts.join('');
    var es = $('edSnap');
    if (es) es.innerHTML = C.needsAnchorSnap(m.b, settings.anchors) ? '<div class="note warn">Start is not a 9/9/26 anchor. ' + snapButtonHTML(row, m) + '</div>' : '';
    var off = $('edOff'); if (off) off.innerHTML = (m.scheduled || m.b != null) && isOffAnchor(m) && !C.needsAnchorSnap(m.b, settings.anchors) ? '<div class="note warn">Heads up: ' + C.fmt12(m.b) + ' is not an anchor time. That is fine for evening or special classes.</div>' : '';
    var sp = $('edSeat'); if (sp) sp.innerHTML = seatPanelHTML(row);
    var rc = $('roomChips'), ic = $('instChips'); if (rc) rc.innerHTML = roomChipsHTML(row); if (ic) ic.innerHTML = instChipsHTML(row);
    var tr = document.querySelector('#editor .time-readout');
    if (tr && m.scheduled) tr.textContent = dayStr(m) + ' · ' + timeRange(m) + ' (' + C.fmtDur(durationOf(m)) + ')';
  }

  function select(id, o) {
    o = o || {};
    ui.selected = id; renderSidebar(); renderViews(); renderEditor();
    var el = document.querySelector('#sectionList .sec[data-id="' + id + '"]'); if (el && o.scroll !== false) el.scrollIntoView({ block: 'nearest' });
    if (window.innerWidth <= 820) $('sidebar').classList.remove('open');
  }

  function closeEditor() { ui.selected = null; $('editor').hidden = true; renderSidebar(); renderViews(); }

  function setDays(row, days) { C.DAYS.forEach(function (d) { setv(row, d, days.indexOf(d) >= 0 ? d : ''); }); }
  function setTimes(row, b, e) {
    setv(row, 'BEGIN_TIME', b == null ? '' : C.toHHMM(C.clampMin(b)));
    setv(row, 'END_TIME', e == null ? '' : C.toHHMM(C.clampMin(e)));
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
    var m = mt(row);
    if (C.isEveningStart(start)) {
      var end = C.eveningEndFor(start, (m.b != null && durationOf(m)) ? start + durationOf(m) : C.EVENING_BLOCK_END);
      setTimes(row, start, end); ensureDefaults(row);
      return;
    }
    var dur = durationOf(m) || settings.defaultDuration;
    setTimes(row, start, Math.min(start + dur, 24 * 60 - 1)); ensureDefaults(row);
  }
  /** Set END_TIME from required seat time (lecture/lab, term weeks, delivery %). force=true always applies. */
  function applyCalculatedEnd(row, opts) {
    opts = opts || {};
    if (!opts.force && !settings.autoEnd) return null;
    var m = mt(row);
    if (C.isEveningStart(m.b)) {
      var keep = C.eveningEndFor(m.b, m.e);
      if (keep != null) setv(row, 'END_TIME', C.toHHMM(keep));
      return keep;
    }
    var e = seatEnd(row);
    if (e != null) setv(row, 'END_TIME', C.toHHMM(e));
    return e;
  }
  function deliveryPctOf(row) { return Math.round(seatOf(row).share * 100); }
  function deliveryLabelOf(row) {
    var pct = deliveryPctOf(row);
    if (pct >= 100) return 'Full-Time (100% in-person)';
    if (pct <= 0) return 'Online (0%)';
    return 'Hybrid ' + pct + '% in-person';
  }
  function setDelivery(row, pct) {
    pct = Math.max(0, Math.min(100, Math.round(+pct)));
    if (!isFinite(pct)) pct = 100;
    setv(row, 'INSTRUCTION_METHOD_DESC', C.methodFromShare(pct));
    if (pct >= 100) { if (ext().f2f) delete ext().f2f[row.id]; }
    else ext().f2f[row.id] = pct;
    applyCalculatedEnd(row, { force: true });
  }
  function setCardDelivery(id, pct) {
    var row = rowById(id); if (!row) return;
    mutate(function () { setDelivery(row, pct); }, { editor: ui.selected === id });
    var m = mt(row), s = seatOf(row);
    toast(cname(row) + ' is now ' + deliveryLabelOf(row) + (m.scheduled ? ' · ' + dayStr(m) + ' ' + timeRange(m) : '') + (s.req.exempt ? '' : ' · ' + s.req.weekly + ' min/wk in person'), { undo: true });
    reportConflicts(id);
  }

  function targetDays(day, row, fromDay) {
    if (settings.dropMode && settings.dropMode !== 'single') return settings.dropMode.split('');
    var days = mt(row).days.slice();
    if (!days.length) days = [day];
    else if (fromDay && fromDay !== day && days.indexOf(fromDay) >= 0) days = days.map(function (d) { return d === fromDay ? day : d; });
    else if (days.indexOf(day) < 0) days.push(day);
    return C.DAYS.filter(function (d) { return days.indexOf(d) >= 0; });
  }
  function flashLater(id) { ui.flashId = id; setTimeout(function () { if (ui.flashId === id) ui.flashId = null; }, 2500); }

  /** Put a class on a day/start (honours the Drop mode). `extra` may carry {inst, room} palette entries to assign at the same time. */
  function place(id, day, start, fromDay, extra) {
    var row = rowById(id); if (!row) return;
    var label = '';
    flashLater(id);
    var before = mt(row);
    if (!mutate(function () {
      row.autoPlaced = false;
      setDays(row, targetDays(day, row, fromDay));
      applyStart(row, start);
      if (settings.autoEnd && !C.isEveningStart(mt(row).b) && (!before.scheduled || before.days.length !== mt(row).days.length)) { var se = seatEnd(row); if (se != null) setv(row, 'END_TIME', C.toHHMM(se)); }
      if (extra && extra.inst) applyInstructor(row, extra.inst);
      if (extra && extra.room) applyRoom(row, extra.room);
      var nm = mt(row); label = cname(row) + ' → ' + dayStr(nm) + ' ' + timeRange(nm);
    }, { editor: ui.selected === id })) return;
    toast(label, { undo: true });
    reportConflicts(id);
  }
  function seatEnd(row) { var s = seatOf(row), m = mt(row); if (s.req.exempt || m.b == null || !m.days.length) return null; var others = s.weekly - (m.scheduled ? m.days.length * (m.e - m.b) : 0); return C.endForSeat(m.b, m.days.length, Math.max(0, s.req.weekly - others)); }
  function autoFillEnd(id) {
    var row = rowById(id); if (!row) return;
    var m0 = mt(row);
    if (C.isEveningStart(m0.b)) {
      mutate(function () { setv(row, 'END_TIME', C.toHHMM(C.eveningEndFor(m0.b, m0.e))); ensureDefaults(row); }, { editor: ui.selected === id });
      return toast(cname(row) + ' stays on the evening 6:00–9:00 PM block.');
    }
    var e = seatEnd(row);
    if (e == null) { var s = seatOf(row); return toast(s.req.exempt ? s.req.why : 'Pick days and a start time first.', { err: !s.req.exempt }); }
    mutate(function () { setv(row, 'END_TIME', C.toHHMM(e)); ensureDefaults(row); }, { editor: ui.selected === id });
    var m = mt(row), so = seatOf(row); toast(cname(row) + ' now ends ' + C.fmt12(m.e) + ' — seat time ' + so.weekly + '/' + so.req.weekly + ' min/wk', { undo: true });
    reportConflicts(id);
  }
  function snapButtonHTML(row, m) {
    m = m || mt(row);
    if (!C.needsAnchorSnap(m.b, settings.anchors)) return '';
    var s = C.snapTimes(m.b, m.e, settings.anchors);
    return '<button type="button" class="act snap" data-bact="snap" data-snap="' + row.id + '" title="Move the start to the nearest 9/9/26 anchor and keep the same length. Evening classes are not changed.">&rarr; ' + C.fmt12(s.b) + '</button>';
  }
  function applySnap(row) {
    var m = mt(row);
    if (!C.needsAnchorSnap(m.b, settings.anchors)) return false;
    var s = C.snapTimes(m.b, m.e, settings.anchors);
    setTimes(row, s.b, s.e);
    return true;
  }
  function snapClass(id) {
    var row = rowById(id); if (!row) return;
    var ok = false;
    mutate(function () { ok = applySnap(row); }, { editor: ui.selected === id });
    if (!ok) return toast('This class is already on an anchor, or it starts at 5:00 PM or later.');
    var m = mt(row);
    toast(cname(row) + ' \u2192 ' + C.fmt12(m.b) + '\u2013' + (m.e != null ? C.fmt12(m.e) : '') + ' (kept ' + C.fmtDur(m.e - m.b) + ')', { undo: true });
    reportConflicts(id);
  }
  function snapDaytimeAll() {
    var n = 0;
    mutate(function () { rowsOf().forEach(function (r) { if (applySnap(r)) n++; }); }, { editor: true });
    toast(n ? 'Snapped ' + n + ' daytime class' + (n === 1 ? '' : 'es') + ' to the nearest 9/9/26 anchor. Evening classes were left alone.' : 'No daytime off-anchor starts to snap.', { undo: !!n });
  }
  function offAnchorDaytimeCount() { return rowsOf().filter(function (r) { return C.needsAnchorSnap(mt(r).b, settings.anchors); }).length; }
  function renderSnapBar() {
    var n = model ? offAnchorDaytimeCount() : 0, btn = $('btnSnapAnchors'), bar = $('snapBar');
    if (btn) { btn.hidden = !n; btn.textContent = n ? 'Snap daytime to anchors (' + n + ')' : 'Snap daytime to anchors'; }
    if (bar) {
      bar.hidden = !n;
      if (n) bar.innerHTML = '<div class="note warn">' + n + ' daytime class' + (n === 1 ? ' has a start time that is not' : 'es have start times that are not') + ' a 9/9/26 anchor. <button type="button" class="btn small" data-act="snapall">Snap daytime to anchors</button></div>';
    }
  }
  function placeableCount() {
    return rowsOf().filter(function (r) { return C.placeableTimed(model, r) || C.placeableBlank(model, r); }).length;
  }
  function renderAutoPlaceBtn() {
    var n = model ? placeableCount() : 0, btn = $('btnAutoPlace');
    if (btn) { btn.hidden = !n; btn.textContent = n ? '✨ Auto-place classes (' + n + ')' : '✨ Auto-place classes'; }
  }
  function autoPlaceNow(opts) {
    opts = opts || {};
    if (!model) return;
    var n = placeableCount();
    if (!n && !opts.force) return toast('Every class that can be placed is already on the calendar.');
    var intern = rowsOf().filter(function (r) { return C.isInternshipRow(model, r) && !mt(r).scheduled; }).length;
    var res;
    mutate(function () {
      res = C.autoPlace(model, {
        anchors: settings.anchors,
        snap: !!opts.snap,
        blank: opts.blank !== false,
        defaultDuration: settings.defaultDuration,
        rules: settings.seat,
        settings: settings
      });
    }, { editor: true });
    ui.status = 'all';
    var placed = res ? res.placed : 0;
    var left = intern ? ' (' + intern + ' internship' + (intern === 1 ? '' : 's') + ' left in To place)' : '';
    toast(placed ? ('Placed ' + placed + ' class' + (placed === 1 ? '' : 'es') + ' on the calendar' + left + '. Drag any card or click MWF / TR to adjust.') : 'Nothing new to place.', { undo: !!placed });
  }
  function unschedule(id) {
    var row = rowById(id); if (!row) return;
    mutate(function () { setDays(row, []); setTimes(row, null, null); }, { editor: ui.selected === id });
    toast(cname(row) + ' is back in the Classes tray.', { undo: true });
  }
  function setPattern(id, pat) {
    var row = rowById(id); if (!row) return;
    flashLater(id);
    mutate(function () {
      row.autoPlaced = false;
      setDays(row, pat.split(''));
      if (pat && mt(row).b != null) { ensureDefaults(row); applyCalculatedEnd(row); }
    }, { editor: ui.selected === id });
    var m = mt(row);
    toast(cname(row) + ' → ' + (pat || 'no days') + (m.e != null ? ' ' + timeRange(m) : ''), { undo: true });
    reportConflicts(id);
  }
  function reportConflicts(id, onlyType) {
    var cs = (conflictIdx[id] || []).filter(function (c) { return !onlyType || c.type === onlyType; });
    if (!cs.length) return;
    var c = cs[0], other = rowById(c.a === id ? c.b : c.a);
    toast('⚠ ' + (c.type === 'room' ? 'Room' : 'Instructor') + ' conflict: ' + c.label + ' is also in ' + (other ? cname(other) + ' (' + dayStr(mt(other)) + ' ' + timeRange(mt(other)) + ')' : 'another class'), { err: true });
  }

  // ---------- palette: instructors, rooms, classes ----------
  function nameKey(first, last) { return (String(last || '').trim() + '|' + String(first || '').trim()).toLowerCase(); }
  function roomKeyOf(bld, room) { return (String(bld || '').trim() + '|' + String(room || '').trim()).toUpperCase(); }
  function instLabel(e) { return (e.first + ' ' + e.last).trim(); }
  function roomLabel(e) { return (e.bld + ' ' + e.room).trim(); }
  function paletteInstructors() {
    var map = {};
    palette.instructors.forEach(function (p) { var k = nameKey(p.first, p.last); if (model && (model.departedInstructors || []).includes(k)) return; map[k] = { key: k, first: p.first || '', last: p.last || '', id: p.id || '', n: 0, manual: true }; });
    rowsOf().forEach(function (r) {
      var f = String(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME')).trim(), l = String(g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME')).trim(), id = String(g(r, 'PRIMARY_INSTRUCTOR_ID')).trim();
      if (!f && !l) return;
      var k = nameKey(f, l), e = map[k] || (map[k] = { key: k, first: f, last: l, id: '', n: 0, manual: false });
      if (!e.id && id) e.id = id; e.n++;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return (a.last + a.first).localeCompare(b.last + b.first); });
  }
  function paletteRooms() {
    var map = {};
    palette.rooms.forEach(function (p) { var k = roomKeyOf(p.bld, p.room); map[k] = { key: k, bld: p.bld || '', room: p.room || '', n: 0, manual: true }; });
    rowsOf().forEach(function (r) {
      var b = String(g(r, 'BUILDING')).trim(), rm = String(g(r, 'ROOM')).trim(); if (!rm) return;
      var k = roomKeyOf(b, rm), e = map[k] || (map[k] = { key: k, bld: b, room: rm, n: 0, manual: false }); e.n++;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return roomLabel(a).localeCompare(roomLabel(b), undefined, { numeric: true }); });
  }
  function parseInstructorText(t) {
    var s = String(t).trim(), id = '', m = /\s+([A-Za-z]?\d{6,})$/.exec(s);
    if (m) { id = m[1]; s = s.slice(0, m.index).trim(); }
    var first = '', last = '';
    if (s.indexOf(',') >= 0) { last = s.split(',')[0].trim(); first = s.split(',').slice(1).join(' ').trim(); }
    else { var w = s.split(/\s+/).filter(Boolean); last = w.length > 1 ? w.pop() : (w[0] || ''); first = w.join(' '); if (w.length === 1 && last === w[0]) first = ''; }
    return { first: first, last: last, id: id };
  }
  function parseRoomText(t) {
    var w = String(t).trim().split(/\s+/).filter(Boolean);
    if (!w.length) return null;
    return w.length === 1 ? { bld: settings.defaultBuilding || '', room: w[0] } : { room: w[w.length - 1], bld: w.slice(0, -1).join(' ') };
  }
  function addInstructor(text) {
    if (!String(text).trim()) return;
    var p = parseInstructorText(text); if (!p.first && !p.last) return;
    var k = nameKey(p.first, p.last);
    if (paletteInstructors().some(function (e) { return e.key === k; })) return toast(instLabel(p) + ' is already in the tray.');
    palette.instructors.push(p); savePalette(); renderTrays(); toast('Added ' + instLabel(p) + '. Drag the name onto a class.');
  }
  function addRoom(text) {
    var p = parseRoomText(text); if (!p || !p.room) return;
    var k = roomKeyOf(p.bld, p.room);
    if (paletteRooms().some(function (e) { return e.key === k; })) return toast(roomLabel(p) + ' is already in the tray.');
    palette.rooms.push(p); savePalette(); renderTrays(); toast('Added ' + roomLabel(p) + '. Drag it onto a class.');
  }
  function removePalette(kind, key) {
    if (kind === 'inst') palette.instructors = palette.instructors.filter(function (p) { return nameKey(p.first, p.last) !== key; });
    else palette.rooms = palette.rooms.filter(function (p) { return roomKeyOf(p.bld, p.room) !== key; });
    savePalette(); renderTrays();
  }
  function catalogEntries() {
    var list = C.catalogList().slice(), seen = {};
    list.forEach(function (c) { seen[c.key] = 1; });
    rowsOf().forEach(function (r) {
      var k = C.courseKey(g(r, 'SUBJECT'), g(r, 'COURSE_NUMBER'));
      if (!k || seen[k]) return;
      seen[k] = 1;
      var info = infoOf(r);
      list.push({ key: k, subj: g(r, 'SUBJECT'), num: g(r, 'COURSE_NUMBER'), title: g(r, 'TITLE_SHORT_DESC') || info.title, cr: info.cr, lec: info.lec, lab: info.lab, kind: info.kind, split: C.splitTag(info), custom: true });
    });
    return list;
  }
  function catalogEntry(key) {
    var list = catalogEntries();
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }
  function coursePillHTML(c) {
    var armed = ui.armed && ui.armed.kind === 'course' && ui.armed.key === c.key;
    return '<div class="pill-d course' + (armed ? ' armed' : '') + '" draggable="true" data-kind="course" data-pk="' + esc(c.key) + '" title="Drag onto a time slot to add a new section. The course stays in the palette.">' +
      '<span class="pname">' + esc(c.key) + (c.title ? ' · ' + esc(c.title) : '') + '</span>' +
      (c.split ? '<span class="split">' + esc(c.split) + '</span>' : '') + '</div>';
  }
  function renderCatalogPalette() {
    var box = $('catalogPills'); if (!box) return;
    var q = courseSearchText($('catalogSearch').value);
    var list = catalogEntries().filter(function (c) {
      if (!q) return true;
      return courseSearchText(c.key + ' ' + (c.title || '') + ' ' + (c.split || '')).includes(q);
    });
    var cc = $('catalogCount'); if (cc) cc.textContent = list.length ? '(' + list.length + ')' : '';
    box.innerHTML = list.length ? list.map(coursePillHTML).join('') : '<span class="none">' + (q ? 'No matching courses.' : 'No catalog courses yet.') + '</span>';
  }
  function courseText(c) { return (c.key + (c.title ? ' ' + c.title : '')).trim(); }
  function placedCourseToast(row) {
    var m = mt(row), s = seatOf(row), split = C.splitTag(s.info), del = deliveryLabelOf(row).replace(' in-person', '').replace('Full-Time (100%)', '100% in-person');
    return 'Added ' + cname(row) + (m.scheduled ? ' on ' + dayStr(m) + ' ' + timeRange(m) : '') + (split ? ' (' + split + ', ' + del + ')' : ' (' + del + ')');
  }
  function placeCatalogCourse(key, day, start, extra) {
    var c = catalogEntry(key);
    if (!c) return toast('That course is not in the catalog.', { err: true });
    if (start == null) return openSlotPopover({ kind: 'course', key: key, day: day, start: null, x: extra && extra.x, y: extra && extra.y });
    var id;
    mutate(function () {
      var row = addClassRow(courseText(c));
      id = row.id;
      setDays(row, targetDays(day, row, null));
      applyStart(row, start);
      applyCalculatedEnd(row, { force: !!settings.autoEnd });
      if (extra && extra.inst) applyInstructor(row, extra.inst);
      if (extra && extra.room) applyRoom(row, extra.room);
    }, { editor: false });
    flashLater(id);
    if (ui.status === 'unscheduled' || ui.status === 'problem') {
      ui.status = 'all';
      renderFilters();
      renderSidebar();
    }
    toast(placedCourseToast(rowById(id)), { undo: true });
    reportConflicts(id);
    return id;
  }
  function pillHTML(kind, e, label) {
    var armed = ui.armed && ui.armed.kind === kind && ui.armed.key === e.key;
    return '<div class="pill-d ' + kind + (armed ? ' armed' : '') + '" draggable="true" data-kind="' + kind + '" data-pk="' + esc(e.key) + '" style="--h:' + hashHue(e.key) + '" title="Drag onto a class, or tap then tap a class"><span class="grip" aria-hidden="true">⋮⋮</span><span class="pname">' + esc(label) + '</span><span class="cnt" title="Classes assigned">' + e.n + '</span>' + (kind === 'inst' ? '<span class="hcnt" title="Teaching hours (credit hours × % responsibility)">' + fmtH(e.hours || 0) + 'h</span>' : '') +
      (e.manual ? '<button class="rm" data-kind="' + kind + '" data-rm="' + esc(e.key) + '" title="Remove" aria-label="Remove">×</button>' : '') + '</div>';
  }
  var traysInited = false;
  var trayApplying = false;
  function initTrayToggles(instN, roomN) {
    var inst = $('trayInst'), rooms = $('trayRooms'), cat = $('trayCatalog'), counts = $('trayCounts');
    if (!inst || !rooms) return;
    var pref = {};
    try { pref = JSON.parse(localStorage.getItem('class_scheduler_trays_v1') || '{}'); } catch (e) {}
    if (!traysInited) {
      traysInited = true;
      function save(el, key) {
        if (trayApplying) return;
        el.dataset.userSet = '1';
        var p = {};
        try { p = JSON.parse(localStorage.getItem('class_scheduler_trays_v1') || '{}'); } catch (e) {}
        p[key] = el.open;
        try { localStorage.setItem('class_scheduler_trays_v1', JSON.stringify(p)); } catch (e) {}
      }
      inst.addEventListener('toggle', function () { save(inst, 'inst'); });
      rooms.addEventListener('toggle', function () { save(rooms, 'rooms'); });
      if (cat) cat.addEventListener('toggle', function () { save(cat, 'catalog'); });
      if (counts) counts.addEventListener('toggle', function () { save(counts, 'counts'); });
    }
    trayApplying = true;
    if (!inst.dataset.userSet) inst.open = pref.inst != null ? !!pref.inst : true;
    if (!rooms.dataset.userSet) rooms.open = pref.rooms != null ? !!pref.rooms : (roomN <= 4);
    if (cat && !cat.dataset.userSet) cat.open = pref.catalog != null ? !!pref.catalog : true;
    if (counts && !counts.dataset.userSet) counts.open = pref.counts != null ? !!pref.counts : true;
    // details "toggle" fires asynchronously after setting .open — keep the guard until then
    setTimeout(function () { trayApplying = false; }, 0);
  }
  function renderTrays() {
    var ins = paletteInstructors(), rms = paletteRooms();
    var tot = model ? instTotals() : {}; ins.forEach(function (e) { e.hours = tot[e.key] ? tot[e.key].hours : 0; });
    var ic = document.getElementById('instCount'), rc = document.getElementById('roomCount');
    if (ic) ic.textContent = ins.length ? '(' + ins.length + ')' : '';
    if (rc) rc.textContent = rms.length ? '(' + rms.length + ')' : '';
    initTrayToggles(ins.length, rms.length);
    $('instPills').innerHTML = ins.length ? ins.map(function (e) { return pillHTML('inst', e, instLabel(e)); }).join('') : '<span class="none">No names yet. Add one below.</span>';
    $('roomPills').innerHTML = rms.length ? rms.map(function (e) { return pillHTML('room', e, roomLabel(e)); }).join('') : '<span class="none">No rooms yet. Add one below.</span>';
    renderCatalogPalette();
    renderSidebar();
  }
  function renderArm() {
    var bar = $('armBar'), a = ui.armed;
    document.body.dataset.armed = a ? a.kind : '';
    if (!a) { bar.hidden = true; return; }
    var label = '', hint = 'Tap a class (or an empty slot) to assign ';
    if (a.kind === 'course') {
      var c = catalogEntry(a.key);
      label = c ? (c.key + (c.title ? ' · ' + c.title : '')) : a.key;
      hint = 'Tap an empty time slot to add a new section of ';
    } else {
      var e = a.kind === 'inst' ? paletteInstructors().find(function (x) { return x.key === a.key; }) : paletteRooms().find(function (x) { return x.key === a.key; });
      label = e ? (a.kind === 'inst' ? instLabel(e) : roomLabel(e)) : a.key;
    }
    bar.hidden = false;
    bar.innerHTML = '<span>' + hint + '<b>' + esc(label) + '</b></span><button>Cancel (Esc)</button>';
  }
  function applyInstructor(row, e) {
    var id = e.id;
    if (!id) {
      var o = rowsOf().find(function (r) { return nameKey(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME')) === e.key && String(g(r, 'PRIMARY_INSTRUCTOR_ID')).trim(); });
      if (o) id = String(g(o, 'PRIMARY_INSTRUCTOR_ID')).trim();
    }
    setv(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME', e.first); setv(row, 'PRIMARY_INSTRUCTOR_LAST_NAME', e.last); setv(row, 'PRIMARY_INSTRUCTOR_ID', id || '');
    if (C.isBlank(g(row, 'PERCENTAGE_OF_RESPONSIBILITY'))) setv(row, 'PERCENTAGE_OF_RESPONSIBILITY', 100);
  }
  function applyRoom(row, e) { setv(row, 'BUILDING', e.bld); setv(row, 'ROOM', e.room); }
  function paletteEntry(ds) {
    return ds.kind === 'inst' ? paletteInstructors().find(function (x) { return x.key === ds.key; }) : paletteRooms().find(function (x) { return x.key === ds.key; });
  }
  function assignTo(id, ds) {
    var row = rowById(id), e = paletteEntry(ds); if (!row || !e) return;
    flashLater(id);
    if (!mutate(function () { ds.kind === 'inst' ? applyInstructor(row, e) : applyRoom(row, e); }, { editor: ui.selected === id })) return;
    toast((ds.kind === 'inst' ? '👤 ' + instLabel(e) : '🏫 ' + roomLabel(e)) + ' → ' + cname(row), { undo: true });
    reportConflicts(id, ds.kind === 'inst' ? 'instructor' : 'room');
  }

  function parseClassText(t) {
    var m = /^\s*([A-Za-z]{2,6})[\s\-]*(\d{3,4}[A-Za-z]?)\b\s*(.*)$/.exec(t);
    return m ? { subject: m[1].toUpperCase(), number: m[2], title: m[3].trim() } : { subject: '', number: '', title: String(t).trim() };
  }
  /** Adds a blank class row (creating an empty Banner-shaped model if nothing is loaded yet). Inherits term/campus/dates from the loaded schedule. Call inside mutate(). */
  function addClassRow(text) {
    if (!model) { model = C.modelFromAOA([C.HEADERS.slice()]); model.sheetName = 'Sheet1'; model.fileName = ''; model.nextId = 1; }
    var p = parseClassText(text);
    var info = C.catalogInfo(p.subject, p.number, '');
    var title = p.title || info.title || '';
    var sched = info.kind === 'internship' ? 'Internship' : info.kind === 'lecture+lab' ? 'Combined lecture and lab' : info.kind === 'lab' ? 'Lab' : 'Lecture';
    var res = C.addRow(model, {
      SUBJECT: p.subject, COURSE_NUMBER: p.number, TITLE_SHORT_DESC: title,
      SCHEDULE_DESC: sched, INSTRUCTION_METHOD_DESC: 'Traditional', COURSE_REFERENCE_NUMBER: ''
    });
    if (C.isBlank(g(res.row, 'CAMPUS_DESC')) && settings.defaultCampus) setv(res.row, 'CAMPUS_DESC', settings.defaultCampus);
    if (C.isBlank(g(res.row, 'COLLEGE'))) setv(res.row, 'COLLEGE', 'EC');
    if (C.isBlank(g(res.row, 'STATUS_DESC'))) setv(res.row, 'STATUS_DESC', 'Active');
    if (C.isBlank(g(res.row, 'SUB_ACADEMIC_PERIOD'))) setv(res.row, 'SUB_ACADEMIC_PERIOD', '1');
    if (C.isBlank(g(res.row, 'SUB_ACADEMIC_PERIOD_DESC'))) setv(res.row, 'SUB_ACADEMIC_PERIOD_DESC', 'Full Term');
    return res.row;
  }
  function deleteClass(id) {
    var row = rowById(id); if (!row || !model) return;
    var name = cname(row);
    if (ui.selected === id) ui.selected = null;
    mutate(function () { C.removeRow(model, id); }, { editor: true });
    toast('Deleted ' + name + '.', { undo: true });
  }
  function addClassFlow(text) {
    var id;
    mutate(function () { id = addClassRow(text).id; }, { editor: false });
    if (ui.status === 'scheduled') { ui.status = 'unscheduled'; refresh(); }
    flashLater(id); renderSidebar();
    var el = document.querySelector('#sectionList .sec[data-id="' + id + '"]'); if (el) el.scrollIntoView({ block: 'nearest' });
    toast('Added ' + cname(rowById(id)) + '. Drag it into a time slot.', { undo: true });
    return id;
  }
  function placeNew(text, day, start, extra) {
    var id;
    mutate(function () {
      var row = addClassRow(text); id = row.id;
      setDays(row, targetDays(day, row, null)); applyStart(row, start);
      applyCalculatedEnd(row);
      if (extra && extra.inst) applyInstructor(row, extra.inst); if (extra && extra.room) applyRoom(row, extra.room);
    }, { editor: false });
    flashLater(id); renderViews();
    var nm = mt(rowById(id)); toast('Added ' + cname(rowById(id)) + ' → ' + dayStr(nm) + ' ' + timeRange(nm), { undo: true });
    reportConflicts(id);
  }

  // ---------- slot popover (drop an instructor/room on an empty slot, or a class on Evening/Custom) ----------
  var slotCtx = null;
  function openSlotPopover(ctx) {
    slotCtx = ctx;
    var p = $('slotPop'), title = C.DAY_NAMES[ctx.day] + ' · ' + (ctx.start != null ? C.fmt12(ctx.start) : 'Evening / custom time');
    var chips = '';
    if (ctx.inst) chips += '<span class="pill ok">👤 ' + esc(instLabel(ctx.inst)) + '</span> ';
    if (ctx.room) chips += '<span class="pill ok">🏫 ' + esc(roomLabel(ctx.room)) + '</span>';
    var html = '<h5>' + esc(title) + '</h5>' + (chips ? '<div class="chips">' + chips + '</div>' : '');
    if (ctx.start == null) html += '<label class="f">Start time<input type="time" id="spTime" value="18:00"></label>';
    if (ctx.kind === 'class' || ctx.kind === 'course') {
      html += '<div class="dialog-actions" style="margin-top:8px"><button class="btn small" data-sp="cancel">Cancel</button><button class="btn small primary" data-sp="go">' + (ctx.kind === 'course' ? 'Add section' : 'Place class') + '</button></div>';
    } else {
      var un = rowsOf().filter(function (r) { return !mt(r).scheduled; });
      html += un.length ? '<div class="muted small" style="margin-top:6px">Place an existing class here:</div><div class="splist">' + un.map(function (r) { return '<button class="chip" data-sp-pick="' + r.id + '">' + esc(cname(r)) + ' <span class="muted">' + esc(g(r, 'TITLE_SHORT_DESC')) + '</span></button>'; }).join('') + '</div>' : '';
      html += '<div class="muted small" style="margin-top:6px">Or make a new class:</div><div class="two"><input type="text" id="spNew" placeholder="ETDE 2113 Intro to PLCs" autocomplete="off"><button class="btn small primary" data-sp="new">Add &amp; place</button></div>';
    }
    p.innerHTML = html; p.hidden = false;
    var w = p.offsetWidth, h = p.offsetHeight;
    p.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, (ctx.x || 100) - w / 2)) + 'px';
    p.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, (ctx.y || 100) - 20)) + 'px';
    var inp = $('spNew') || $('spTime'); if (inp) setTimeout(function () { inp.focus(); }, 0);
  }
  function onSlotPopClick(e) {
    var t = e.target && e.target.closest ? e.target.closest('button') : e.target; if (!t || !slotCtx) return;
    var c = slotCtx, start = c.start;
    if (start == null) { start = C.parseHM(($('spTime') || {}).value); if (start == null) return toast('Pick a start time.', { err: true }); }
    var extra = { inst: c.inst, room: c.room };
    if (t.dataset.sp === 'cancel') { $('slotPop').hidden = true; return; }
    if (t.dataset.sp === 'go') {
      $('slotPop').hidden = true;
      if (c.kind === 'course') return placeCatalogCourse(c.key, c.day, start);
      return place(c.classId, c.day, start, c.from || null);
    }
    if (t.dataset.spPick) { $('slotPop').hidden = true; return place(+t.dataset.spPick, c.day, start, null, extra); }
    if (t.dataset.sp === 'new') {
      var txt = ($('spNew') || {}).value || ''; if (!txt.trim()) { toast('Type a class like ETDE 2113 Intro to PLCs.', { err: true }); return; }
      $('slotPop').hidden = true; return placeNew(txt.trim(), c.day, start, extra);
    }
  }

  // ---------- schedule whiteboard ----------
  function switchScheduleView(view) {
    ui.view = settings.view = view;
    if (view === 'whiteboard') {
      ui.selected = null;
      $('editor').hidden = true;
    }
    saveSettings();
    refresh();
  }

  function renderWhiteboard() {
    var groups = new Map();
    var query = courseSearchText($('wbSearch').value);
    var semester = $('wbSemester').value;
    fillSelect($('wbFilterInstructor'), paletteInstructors().map(function (person) {
      return {v: person.key, l: instLabel(person)};
    }), ui.hInst, 'All instructors');
    var semesters = new Set();
    rowsOf().forEach(function (row) {
      var cohort = cohortOf(row) || 'Other courses';
      semesters.add(cohort);
      if (ui.hInst && nameKey(g(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), g(row, 'PRIMARY_INSTRUCTOR_LAST_NAME')) !== ui.hInst) return;
      if ((semester && cohort !== semester) || (query && !courseSearchText(rowText(row)).includes(query))) return;
      if (!groups.has(cohort)) groups.set(cohort, new Map());
      var courses = groups.get(cohort), key = courseKeyOf(row);
      if (!courses.has(key)) courses.set(key, []);
      courses.get(key).push(row);
    });
    var sorted = function (items) {
      return Array.from(items).sort(function (a, b) { return a.localeCompare(b, undefined, {numeric: true}); });
    };
    fillSelect($('wbSemester'), sorted(semesters), semesters.has(semester) ? semester : '', 'All semesters');
    if (!groups.size) {
      $('wbSections').innerHTML = '<p class="empty">' + (rowsOf().length ?
        'No classes match these filters.' : 'Add your first section or use Upload Excel for a Banner or master schedule workbook.') + '</p>';
      return;
    }
    $('wbSections').innerHTML = sorted(groups.keys()).map(function (name) {
      var courses = groups.get(name);
      return '<section class="whiteboard-group"><h2>' + esc(name) + '</h2>' +
        sorted(courses.keys()).map(function (key) {
          var rows = courses.get(key);
          var count = new Set(rows.map(function (row) {
            var crn = g(row, 'COURSE_REFERENCE_NUMBER') || row.sourceCrn;
            return crn ? crn + '|' + g(row, 'ACADEMIC_PERIOD') : 'row|' + row.id;
          })).size;
          return '<div class="whiteboard-course"><div class="whiteboard-course-head"><h3>' + esc(key) +
            ' <span class="muted">' + count + (count === 1 ? ' section' : ' sections') + '</span></h3>' +
            '<button type="button" class="btn small" data-whiteboard-add-course="' + rows[0].id + '">+ Add section</button></div>' +
            rows.map(function (row) {
              var meeting = mt(row);
              var time = C.isOnlineRow(model, row) ? 'Online' : meeting.scheduled ?
                dayStr(meeting) + ' · ' + timeRange(meeting) : C.isInternshipRow(model, row) ? 'Internship' : 'Needs days or time';
              var conflict = conflictIdx[row.id];
              return '<button type="button" class="whiteboard-row' + (conflict ? ' conflict' : '') + '" data-whiteboard-row="' + row.id + '">' +
                '<span>' + esc(g(row, 'TITLE_SHORT_DESC') || cname(row)) + '</span>' +
                '<span>' + esc(time) + (conflict ? '<span class="muted">Schedule conflict</span>' : '') + '</span>' +
                '<span>' + esc(meeting.instName || 'Unassigned') + '<span class="muted">' + esc((meeting.bld + ' ' + meeting.room).trim()) + '</span></span></button>';
            }).join('') + '</div>';
        }).join('') + '</section>';
    }).join('');
  }

  var whiteboardRowId = null;
  var whiteboardInternshipEnrollmentEdited = false;
  function openWhiteboardEdit(row, day, start) {
    if (row && row.locked) return toast('This section is locked.', {err: true});
    whiteboardRowId = row ? row.id : null;
    whiteboardInternshipEnrollmentEdited = false;
    var internship = row && C.isInternshipRow(model, row);
    $('wbInternshipLoadField').hidden = !internship;
    var internshipCourse = internship && internshipCreditCap(row);
    $('wbInternshipCalculator').hidden = !internshipCourse;
    var enrollment = internshipCourse ? (row.internshipWorkloadEnrollment ?? C.sectionSnapshot(model, row).actualEnrollment) : null;
    $('wbInternshipEnrollment').value = enrollment > 0 ? enrollment : '';
    $('wbInternshipLoadStatus').textContent = '';
    $('wbInternshipLoad').value = internship && Number.isFinite(row.internshipLoadHours) ? row.internshipLoadHours : '';
    updateWhiteboardInternshipLoad();
    var meeting = row && mt(row);
    $('wbTitle').textContent = row ? 'Edit ' + cname(row) : 'Add section';
    $('wbCourseField').hidden = Boolean(row);
    fillSelect($('wbCourse'), catalogEntries().map(function (entry) {
      var text = courseText(entry);
      return {v: text, l: text};
    }).concat([{v: 'custom', l: 'Enter a custom course…'}]), '', 'Choose a course');
    $('wbCustomCourse').value = '';
    $('wbCustomCourseField').hidden = true;
    var days = row ? (C.isOnlineRow(model, row) ? 'online' : dayStr(meeting)) : day || '';
    var patterns = Array.from(new Set(['', 'MWF', 'TR', 'MW'].concat(C.DAYS, ['online', days])));
    fillSelect($('wbDays'), patterns.filter(Boolean).map(function (pattern) {
      return {v: pattern, l: pattern === 'online' ? 'Online' : (pattern.length === 1 ? C.DAY_NAMES[pattern] : pattern)};
    }), days, 'Choose days later');
    $('wbStart').value = (row ? meeting.b : start) == null ? '' : C.toHHMM(row ? meeting.b : start).replace(/^(..)/, '$1:');
    $('wbEnd').value = !meeting || meeting.e == null ? '' : C.toHHMM(meeting.e).replace(/^(..)/, '$1:');
    fillSelect($('wbInstructor'), paletteInstructors().map(function (person) {
      return {v: person.key, l: instLabel(person)};
    }), row ? nameKey(g(row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), g(row, 'PRIMARY_INSTRUCTOR_LAST_NAME')) : ui.hInst, 'Unassigned');
    fillSelect($('wbRoom'), paletteRooms().map(function (room) {
      return {v: room.key, l: roomLabel(room)};
    }), meeting ? roomKeyOf(meeting.bld, meeting.room) : '', 'Unassigned');
    $('wbError').hidden = true;
    $('wbPercent').value = row ? Math.round(seatOf(row).share * 100) : 100;
    $('wbAutoEnd').checked = !row;
    fillSelect($('wbAnchor'), settings.anchors.map(function (minute) {
      return {v: String(minute), l: C.fmt12(minute)};
    }), '', 'Custom or choose later');
    updateWhiteboardTimeInputs();
    $('whiteboardEdit').showModal();
  }

  function resolveWhiteboardCourse(course) {
    if (parseClassText(course).subject) return course;
    var query = courseSearchText(course);
    var match = catalogEntries().find(function (entry) {
      return courseSearchText(entry.title) === query || courseSearchText(entry.key) === query;
    });
    if (!match) {
      var candidates = C.matchCourses(course, model).filter(function (entry) { return entry.score >= 90; });
      if (candidates.length === 1) match = catalogEntry(candidates[0].key);
    }
    return match ? courseText(match) : course;
  }

  function whiteboardScheduleDraft() {
    var row = whiteboardRowId == null ? null : rowById(whiteboardRowId);
    var pattern = $('wbDays').value;
    var share = $('wbPercent').value === '' ? null : Number($('wbPercent').value) / 100;
    var online = pattern === 'online' || share === 0;
    var start = online ? null : C.parseHM($('wbStart').value);
    var days = online ? 0 : pattern.length;
    var selectedCourse = $('wbCourse').value;
    var course = row ? '' : resolveWhiteboardCourse(selectedCourse === 'custom' ? $('wbCustomCourse').value.trim() : selectedCourse);
    var parsed = parseClassText(course);
    var info = row ? infoOf(row) : courseScheduleInfo(parsed.subject, parsed.number, '');
    var dates = row ? {START_DATE: g(row, 'START_DATE'), END_DATE: g(row, 'END_DATE')} : C.termDefaults(model);
    var weeks = C.termWeeks(dates.START_DATE, dates.END_DATE, settings.seat.weeks);
    var req = C.seatTime(info, {rules: settings.seat, weeks: weeks, share: online ? 0 : share, days: days});
    var otherMinutes = row ? crnGroup(row).reduce(function (total, meetingRow) {
      var meeting = mt(meetingRow);
      return total + (meetingRow !== row && meeting.scheduled ? meeting.days.length * (meeting.e - meeting.b) : 0);
    }, 0) : 0;
    var remaining = Math.max(0, req.weekly - otherMinutes);
    var calculated = req.exempt ? null : C.endForSeat(start, days, remaining);
    return {row: row, course: course, pattern: pattern, share: share, online: online, start: start,
      days: days, req: req, otherMinutes: otherMinutes, calculated: calculated};
  }

  function updateWhiteboardTimeInputs() {
    var draft = whiteboardScheduleDraft();
    $('wbStart').disabled = $('wbEnd').disabled = $('wbAnchor').disabled = draft.online;
    $('wbPercent').disabled = draft.pattern === 'online';
    $('wbAutoEnd').disabled = draft.online;
    $('wbAnchor').value = settings.anchors.includes(draft.start) ? String(draft.start) : '';
    if ($('wbAutoEnd').checked && !draft.online) {
      $('wbEnd').value = draft.calculated == null ? '' : C.toHHMM(draft.calculated).replace(/^(..)/, '$1:');
    }
    var end = C.parseHM($('wbEnd').value);
    var scheduled = draft.days && draft.start != null && end > draft.start ? draft.days * (end - draft.start) : 0;
    var seat = $('wbSeatTime');
    if (draft.online || draft.req.exempt) {
      seat.textContent = draft.online ? 'Online · no classroom seat time' : draft.req.why;
    } else {
      var check = C.seatCheck(draft.req, scheduled + draft.otherMinutes);
      seat.textContent = draft.req.weekly + ' min/week required' +
        (scheduled ? ' · ' + (end - draft.start) + ' min per meeting' : '') +
        (check.status === 'met' ? ' · Seat time met' : scheduled ? ' · Short ' + check.short + ' min/week' : '');
    }
  }

  function internshipCreditCap(row) {
    if (!row || String(g(row, 'SUBJECT')).trim().toUpperCase() !== 'ETDE') return 0;
    var number = String(g(row, 'COURSE_NUMBER')).trim();
    return number === '2809' ? 9 : number === '4112' ? 12 : 0;
  }

  function calculateWhiteboardInternshipLoad() {
    var cap = internshipCreditCap(rowById(whiteboardRowId));
    if (!cap) return;
    whiteboardInternshipEnrollmentEdited = true;
    var enrollment = $('wbInternshipEnrollment').valueAsNumber;
    if (!Number.isSafeInteger(enrollment) || enrollment < 1) {
      $('wbInternshipLoadStatus').textContent = 'Enter a positive whole number of students to calculate base hours.';
      return;
    }
    $('wbInternshipLoadStatus').textContent = 'Calculated from enrollment. Save to update the instructor total.';
    $('wbInternshipLoad').value = Math.min(Math.ceil(enrollment / 5), cap);
    updateWhiteboardInternshipLoad();
  }

  function updateWhiteboardInternshipLoad() {
    var row = rowById(whiteboardRowId), input = $('wbInternshipLoad');
    var preview = $('wbInternshipLoadPreview');
    if (!row || !C.isInternshipRow(model, row)) return;
    if (!validInternshipLoadInput(input)) {
      preview.textContent = 'Enter valid, nonnegative teaching-load hours.';
      return;
    }
    var instructor = C.sectionSnapshot(model, row).instructor;
    var responsibility = g(row, 'PERCENTAGE_OF_RESPONSIBILITY');
    var percent = C.isBlank(responsibility) || isNaN(+responsibility) ? 100 : +responsibility;
    var info = Object.assign({}, infoOf(row), {isInternship: true});
    var hours = C.loadHours(info, percent, settings.seat, input.valueAsNumber);
    preview.textContent = (instructor || 'Instructor when assigned') + ' receives ' +
      fmtH(hours) + ' teaching-load hours at ' + percent + '% responsibility.';
  }

  function validInternshipLoadInput(input) {
    return !input.validity.badInput && (input.value === '' ||
      (Number.isFinite(input.valueAsNumber) && input.valueAsNumber >= 0 && input.valueAsNumber <= Number.MAX_SAFE_INTEGER / 10000));
  }

  function whiteboardInternshipChange(row) {
    if (!row || !C.isInternshipRow(model, row)) return {};
    var input = $('wbInternshipLoad');
    var hours = input.value === '' ? undefined : input.valueAsNumber;
    var enrollment = $('wbInternshipEnrollment').valueAsNumber;
    if (whiteboardInternshipEnrollmentEdited && (!Number.isSafeInteger(enrollment) || enrollment < 1)) {
      return {error: 'Enter a positive whole number of students or enter teaching-load hours manually.'};
    }
    if (!validInternshipLoadInput(input)) return {error: 'Enter valid, nonnegative teaching-load hours.'};
    var rows = crnGroup(row).filter(function (entry) {
      return g(entry, 'SUBJECT') === g(row, 'SUBJECT') &&
        g(entry, 'COURSE_NUMBER') === g(row, 'COURSE_NUMBER') && g(entry, 'TERM_CODE') === g(row, 'TERM_CODE') &&
        (entry.internshipLoadHours !== hours ||
          (whiteboardInternshipEnrollmentEdited && entry.internshipWorkloadEnrollment !== enrollment));
    });
    if (rows.some(function (entry) { return entry.locked; })) return {error: 'This section is locked.'};
    return {rows: rows, apply: function () {
      rows.forEach(function (entry) {
        if (hours === undefined) delete entry.internshipLoadHours;
        else entry.internshipLoadHours = hours;
        if (whiteboardInternshipEnrollmentEdited) entry.internshipWorkloadEnrollment = enrollment;
      });
    }};
  }

  function saveWhiteboardInternshipLoad() {
    var change = whiteboardInternshipChange(rowById(whiteboardRowId));
    var status = $('wbInternshipLoadStatus');
    if (change.error) { status.textContent = change.error; return; }
    if (!change.rows) return;
    if (change.rows.length && !mutate(change.apply, {editor: true})) return;
    status.textContent = 'Internship hours saved. Faculty totals updated.';
  }

  function saveWhiteboardSection(event) {
    event.preventDefault();
    var draft = whiteboardScheduleDraft();
    var row = draft.row, course = draft.course, pattern = draft.pattern, online = draft.online;
    var start = draft.start;
    var autoEnd = $('wbAutoEnd').checked && !draft.req.exempt && draft.days;
    var end = online ? null : autoEnd ? draft.calculated : C.parseHM($('wbEnd').value);
    function error(message) {
      $('wbError').textContent = message;
      $('wbError').hidden = false;
    }
    if (whiteboardRowId != null && (!row || row.locked)) return error('That section is unavailable or locked.');
    if (!row && !course) return error('Choose a course or enter a course code and title.');
    var internshipChange = whiteboardInternshipChange(row);
    if (internshipChange.error) return error(internshipChange.error);
    if (!online && pattern && start == null) return error('Choose a start time or leave the days unset.');
    if (!online && (draft.share == null || draft.share < 0 || draft.share > 1)) return error('Enter an in-person percentage from 0 to 100.');
    if (!online && $('wbAutoEnd').checked && start != null && draft.days && !draft.req.exempt &&
        (draft.calculated == null || (draft.calculated - start) * draft.days + draft.otherMinutes < draft.req.weekly)) {
      if (draft.calculated == null) return error('Other meetings already meet the requirement. Enter an end time for this meeting manually.');
      return error('This start time is too late to meet the weekly seat-time requirement.');
    }
    if (end != null && (start == null || end <= start)) return error('End time must be after the start time.');
    var instructor = paletteInstructors().find(function (person) { return person.key === $('wbInstructor').value; });
    if (instructor && C.availabilityConflictN(settings, instructor.first, instructor.last, start)) {
      return error(C.availabilityMessage(C.instructorRuleFor(settings, instructor.first, instructor.last)));
    }
    var room = paletteRooms().find(function (entry) { return entry.key === $('wbRoom').value; });
    if (!mutate(function () {
      var target = row || addClassRow(course);
      if (internshipChange.apply) internshipChange.apply();
      var wasOnline = C.isOnlineRow(model, target);
      var percent = online ? 0 : Math.round(draft.share * 100);
      if (Math.round(seatOf(target).share * 100) !== percent) setDelivery(target, percent);
      if (!online || !wasOnline) {
        setDays(target, online ? [] : pattern.split(''));
        if (start != null && end == null) {
          applyStart(target, start);
          applyCalculatedEnd(target, {force: true});
        } else setTimes(target, start, end);
      }
      var currentInstructor = nameKey(g(target, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), g(target, 'PRIMARY_INSTRUCTOR_LAST_NAME'));
      if (instructor && instructor.key !== currentInstructor) applyInstructor(target, instructor);
      if (!instructor && currentInstructor !== nameKey('', '')) {
        applyInstructor(target, {first: '', last: '', id: '', key: ''});
      }
      if (room) applyRoom(target, room);
      else if (!online && $('wbRoom').selectedIndex === 0) applyRoom(target, {bld: '', room: ''});
    }, {editor: true, preventConflicts: true})) return error('This would introduce a schedule conflict. Try another time, instructor, or room.');
    $('whiteboardEdit').close();
  }

  // ---------- anchor slots board ----------
  function renderBoard() {
    var rows = gridRows(), days = gridDays(), anchors = settings.anchors, by = {}, hidden = 0;
    rows.forEach(function (r) {
      var m = mt(r), slot = C.isAnchor(m.b, anchors) ? String(m.b) : 'custom', shown = false;
      m.days.forEach(function (d) { if (days.indexOf(d) < 0) return; shown = true; (by[d + '|' + slot] = by[d + '|' + slot] || []).push({ r: r, m: m }); });
      if (!shown) hidden++;
    });
    function cell(d, slot) {
      var items = (by[d + '|' + slot] || []).sort(function (a, b) { return cname(a.r).localeCompare(cname(b.r), undefined, { numeric: true }); });
      return '<td class="cell" data-day="' + d + '" data-slot="' + slot + '"><div class="cell-in">' + (items.length ? items.map(function (it) { return cardHTML(it.r, it.m, d); }).join('') :
        '<button type="button" class="calendar-quick-add no-print" data-calendar-add aria-label="Add section on ' + C.DAY_NAMES[d] +
        (slot === 'custom' ? ' at a custom time' : ' at ' + C.fmt12(slot)) + '">+</button>') + '</div></td>';
    }
    var html = '<table class="board"><thead><tr><th class="rowh">Start</th>' + days.map(function (d) { return '<th>' + C.DAY_NAMES[d] + '</th>'; }).join('') + '</tr></thead><tbody>';
    anchors.forEach(function (a) {
      var filled = days.some(function (d) { return (by[d + '|' + a] || []).length; });
      html += '<tr class="anchor-row' + (filled ? '' : ' empty-row') + '"><th class="rowh">' + C.fmt12(a) + '</th>' + days.map(function (d) { return cell(d, a); }).join('') + '</tr>';
    });
    var customFilled = days.some(function (d) { return (by[d + '|custom'] || []).length; });
    html += '<tr class="custom-row' + (customFilled ? '' : ' empty-row') + '"><th class="rowh">Evening / Custom<small>any other start time</small></th>' + days.map(function (d) { return cell(d, 'custom'); }).join('') + '</tr></tbody></table>';
    if (!rows.length) {
      var nPlace = placeableCount();
      html += nPlace
        ? '<div class="board-hint board-cta"><p><b>Nothing on the calendar yet.</b> ' + nPlace + ' class' + (nPlace === 1 ? ' is' : 'es are') + ' ready to lay out.</p><button type="button" class="btn primary" data-act="autoplace">✨ Auto-place classes</button><p class="muted small">They will land on MWF / TR (or a single evening night) while avoiding instructor, room, and student-cohort clashes. You can drag anything from there.</p></div>'
        : '<div class="board-hint">Nothing placed yet. Drag a class from the left tray into any slot.</div>';
    }
    if (hidden) html += '<div class="board-hint">' + hidden + ' class' + (hidden > 1 ? 'es are' : ' is') + ' only on Sat/Sun. Turn on Sat / Sun to see ' + (hidden > 1 ? 'them' : 'it') + '.</div>';
    $('boardWrap').innerHTML = html;
  }
  function cardHTML(r, m, day) {
    var cf = conflictIdx[r.id] || [], ci = cf.some(function (c) { return c.type === 'instructor'; }), cr = cf.some(function (c) { return c.type === 'room'; });
    var cc = cf.some(function (c) { return c.type === 'cohort'; });
    var coh = cohortOf(r);
    var cls = 'card dz' + (cf.length ? ' conflict' : '') + (cc ? ' conflict-cohort' : '') + (r.id === ui.selected ? ' selected' : '') + (isOffAnchor(m) ? ' offanchor' : '') + (ui.flashId === r.id ? ' flash' : '');
    var crn = g(r, 'COURSE_REFERENCE_NUMBER'), title = g(r, 'TITLE_SHORT_DESC');
    var dur = m.e - m.b, pat = dayStr(m);
    var cohTip = cc ? ((cf.filter(function (c) { return c.type === 'cohort'; })[0] || {}).message || ('Cohort conflict for ' + coh)) : ('Student cohort: ' + coh);
    return '<div class="' + cls + '" draggable="true" data-id="' + r.id + '" data-day="' + day + '" style="--h:' + hueOf(r, m) + '">' +
      '<div class="c1"><span class="grip" aria-hidden="true">⋮⋮</span><b>' + esc(cname(r)) + '</b>' + (coh ? '<span class="cohort-tag" title="' + esc(cohTip) + '">🎓 ' + esc(C.shortCohort(coh)) + (cc ? ' ⚠' : '') + '</span>' : '') + (crn ? '<span class="crn">' + esc(crn) + '</span>' : '') + (r.autoPlaced ? '<span class="auto-dot" title="Auto-placed — click MWF/TR or drag to confirm the days">auto</span>' : '') + '<button class="x" data-bact="x" title="Unschedule (back to tray)" aria-label="Unschedule">×</button></div>' +
      (title && cname(r) !== title ? '<div class="c2">' + esc(title) + '</div>' : '') +
      '<div class="c3">' + (m.instName ? '<span class="tag' + (ci ? ' bad' : '') + '">👤 ' + esc(m.instName) + (ci ? ' ⚠' : '') + '</span>' : '<span class="tag empty">👤 drop name</span>') +
      ((m.bld || m.room) ? '<span class="tag' + (cr ? ' bad' : '') + '">🏫 ' + esc((m.bld + ' ' + m.room).trim()) + (cr ? ' ⚠' : '') + '</span>' : '<span class="tag empty">🏫 drop room</span>') + '</div>' +
      '<div class="c4"><span class="tm" title="Start – end">' + esc(C.fmt12(m.b)) + ' → ' + esc(C.fmt12(m.e)) + ' <span class="muted">(' + C.fmtDur(dur) + ')</span></span>' +
      '<button class="act' + (pat === 'MWF' ? ' on' : '') + '" data-bact="MWF" title="Meet Mon, Wed + Fri">MWF</button><button class="act' + (pat === 'TR' ? ' on' : '') + '" data-bact="TR" title="Meet Tue + Thu">TR</button>' +
      (infoOf(r).kind === 'internship' ? '' : '<button class="act deliv' + (deliveryPctOf(r) >= 100 ? ' on' : '') + '" data-bact="full" title="Full-Time in-person (100%). Click to set; the end time recalculates.">Full-Time</button><button class="act deliv' + (deliveryPctOf(r) > 0 && deliveryPctOf(r) < 100 ? ' on' : '') + '" data-bact="hybrid" title="Hybrid (' + settings.seat.blendedPct + '% in person by default). Click to set; the end time recalculates.">Hybrid</button>') +
      '<button class="act" data-bact="edit" title="Open the editor">✎</button></div>' +
      '<div class="c5">' + seatBadge(r, true) + (seatProblem(r) ? '<button class="act fix" data-bact="autoend" title="Set the end time so this class meets its required seat time">Auto-fill end</button>' : '') + (snapButtonHTML(r, m) || '') + '<span class="hrs" title="Catalog credit hours">' + esc(C.plainHours(infoOf(r))) + '</span></div></div>';
  }
  function boardAction(btn) {
    var card = btn.closest('.card'); if (!card) return;
    var id = +card.dataset.id, a = btn.dataset.bact;
    if (a === 'x') unschedule(id);
    else if (a === 'edit') select(id);
    else if (a === 'autoend') autoFillEnd(id);
    else if (a === 'snap') snapClass(id);
    else if (a === 'full') setCardDelivery(id, 100);
    else if (a === 'hybrid') setCardDelivery(id, settings.seat.blendedPct);
    else setPattern(id, a);
  }

  // ---------- drag and drop (classes, instructors, rooms) ----------
  function clearHot() { document.querySelectorAll('.hot, .hint-line, .can-drop').forEach(function (n) { n.classList.remove('hot'); n.classList.remove('can-drop'); if (n.classList.contains('hint-line')) n.remove(); }); }
  function endDrag() { dragState = null; delete document.body.dataset.drag; clearHot(); }
  function resolveTarget(e) {
    var el = e.target; if (!el || !el.closest || !dragState) return null;
    var x;
    if (dragState.kind === 'class' || dragState.kind === 'course') {
      if ((x = el.closest('.cell'))) return { type: 'cell', el: x, day: x.dataset.day, slot: x.dataset.slot };
      if ((x = el.closest('.gcol'))) return { type: 'col', el: x, day: x.dataset.day };
      if (dragState.kind === 'class' && dragState.from && (x = el.closest('#classTray'))) return { type: 'tray', el: x };
      return null;
    }
    if ((x = el.closest('.card, .blk, .sec'))) return { type: 'item', el: x, id: +x.dataset.id };
    if ((x = el.closest('.cell'))) return { type: 'cell', el: x, day: x.dataset.day, slot: x.dataset.slot };
    if ((x = el.closest('.gcol'))) return { type: 'col', el: x, day: x.dataset.day };
    return null;
  }
  function handleDrop(ds, t, e) {
    var x = e.clientX, y = e.clientY;
    if (ds.kind === 'course') {
      if (t.type === 'cell') {
        if (t.slot === 'custom') return openSlotPopover({ kind: 'course', key: ds.key, day: t.day, start: null, x: x, y: y });
        return placeCatalogCourse(ds.key, t.day, +t.slot);
      }
      if (t.type === 'col') return placeCatalogCourse(ds.key, t.day, yToMinute(t.el, y, e.shiftKey, 0));
      return;
    }
    if (ds.kind === 'class') {
      if (t.type === 'tray') return unschedule(ds.id);
      if (t.type === 'cell') {
        if (t.slot === 'custom') return openSlotPopover({ kind: 'class', classId: ds.id, from: ds.from, day: t.day, start: null, x: x, y: y });
        return place(ds.id, t.day, +t.slot, ds.from);
      }
      if (t.type === 'col') return place(ds.id, t.day, yToMinute(t.el, y, e.shiftKey, ds.off || 0), ds.from);
      return;
    }
    var entry = paletteEntry(ds); if (!entry) return;
    var extra = ds.kind === 'inst' ? { inst: entry } : { room: entry };
    if (t.type === 'item') return assignTo(t.id, ds);
    if (t.type === 'cell') {
      var cards = t.el.querySelectorAll('.card');
      if (cards.length === 1) return assignTo(+cards[0].dataset.id, ds);
      if (cards.length > 1) return toast('Drop it right on the class card you want.');
      return openSlotPopover(Object.assign({ kind: ds.kind, day: t.day, start: t.slot === 'custom' ? null : +t.slot, x: x, y: y }, extra));
    }
    if (t.type === 'col') return openSlotPopover(Object.assign({ kind: ds.kind, day: t.day, start: yToMinute(t.el, y, e.shiftKey, 0), x: x, y: y }, extra));
  }
  function tryApplyArmed(e) {
    if (!ui.armed) return false;
    var ds = { kind: ui.armed.kind, key: ui.armed.key }, el = e.target, x;
    if (ds.kind !== 'course' && (x = el.closest('.card, .blk, .sec'))) { ui.armed = null; renderTrays(); renderArm(); assignTo(+x.dataset.id, ds); return true; }
    var t = null;
    if ((x = el.closest('.cell'))) t = { type: 'cell', el: x, day: x.dataset.day, slot: x.dataset.slot };
    else if ((x = el.closest('.gcol'))) t = { type: 'col', el: x, day: x.dataset.day };
    if (!t) return false;
    ui.armed = null; renderTrays(); renderArm(); handleDrop(ds, t, e); return true;
  }
  function bindDnD() {
    document.addEventListener('dragstart', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var pill = t.closest('.pill-d'), card = t.closest('.card'), blk = t.closest('.blk'), sec = t.closest('.sec');
      if (pill) dragState = { kind: pill.dataset.kind, key: pill.dataset.pk };
      else if (card) dragState = { kind: 'class', id: +card.dataset.id, from: card.dataset.day, off: 0 };
      else if (blk) { var rc = blk.getBoundingClientRect(); dragState = { kind: 'class', id: +blk.dataset.id, from: blk.dataset.day, off: Math.max(0, (e.clientY - rc.top) / settings.zoom) }; }
      else if (sec) dragState = { kind: 'class', id: +sec.dataset.id, from: null, off: 0 };
      else return;
      try { e.dataTransfer.setData('text/plain', 'class-scheduler'); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
      var kind = dragState.kind, fromGrid = !!dragState.from;
      setTimeout(function () {
        if (!dragState) return;
        document.body.dataset.drag = kind;
        if (kind === 'class' && fromGrid) $('classTray').classList.add('can-drop');
      }, 0);
    });
    document.addEventListener('dragover', function (e) {
      if (!dragState) return;
      var t = resolveTarget(e);
      document.querySelectorAll('.hot, .hint-line').forEach(function (n) { n.classList.remove('hot'); if (n.classList.contains('hint-line')) n.remove(); });
      if (!t) return;
      e.preventDefault(); try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
      t.el.classList.add('hot');
      if (t.type === 'col') showHint(t.el, yToMinute(t.el, e.clientY, e.shiftKey, dragState.kind === 'class' ? (dragState.off || 0) : 0));
    });
    document.addEventListener('drop', function (e) {
      if (!dragState) return;
      var t = resolveTarget(e), ds = dragState;
      endDrag();
      if (!t) return;
      e.preventDefault(); e.stopPropagation();
      handleDrop(ds, t, e);
    });
    document.addEventListener('dragend', endDrag);
  }

  // ---------- timeline: drag the bottom edge to resize ----------
  function startResize(e) {
    var h = e.target.closest && e.target.closest('.rz'); if (!h || e.button > 0) return;
    var blk = h.closest('.blk'), row = rowById(+blk.dataset.id); if (!row) return;
    e.preventDefault(); e.stopPropagation();
    blk.draggable = false; blk.classList.add('resizing');
    var m = mt(row), colTop = blk.parentElement.getBoundingClientRect().top, lo = +$('gridWrap').dataset.lo, px = settings.zoom;
    var endMin = m.e, label = blk.querySelector('.rt');
    function calc(ev) {
      var min = lo + (ev.clientY - colTop) / px;
      var a = ev.shiftKey ? null : C.nearestAnchor(min, settings.anchors, settings.snap);
      var v = (a != null && a >= m.b + 15) ? a : Math.round(min / 5) * 5;
      return Math.max(m.b + 15, Math.min(24 * 60 - 1, v));
    }
    function move(ev) {
      endMin = calc(ev);
      blk.style.height = Math.max(18, (endMin - m.b) * px - 1) + 'px';
      if (label) label.textContent = C.fmt12(endMin) + ' · ' + C.fmtDur(endMin - m.b);
    }
    function up() {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      blk.classList.remove('resizing');
      if (endMin !== m.e) {
        mutate(function () { setv(row, 'END_TIME', C.toHHMM(endMin)); }, { editor: ui.selected === row.id });
        toast(cname(row) + ' now ends ' + C.fmt12(endMin) + ' (' + C.fmtDur(endMin - m.b) + ')', { undo: true });
        reportConflicts(row.id);
      } else renderGrid();
    }
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
    move(e);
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
    $('btnPaste').onclick = $('welcomePaste').onclick = openPaste;
    $('btnDemo').onclick = $('welcomeDemo').onclick = loadDemo;
    $('btnExport').onclick = openExport;
    $('btnPrint').onclick = openPrint;
    if ($('btnHelp')) $('btnHelp').onclick = openHelp;
    if ($('welcomeHelp')) $('welcomeHelp').onclick = openHelp;
    if ($('btnAsk')) $('btnAsk').onclick = function () { openAsk(); };
    if ($('welcomeAsk')) $('welcomeAsk').onclick = function () { openAsk(); };
    if ($('askClose')) $('askClose').onclick = closeAsk;
    if ($('askOpenAiSettings')) $('askOpenAiSettings').onclick = function () {
      if ($('askGeminiSetup').open) { $('askGeminiSetup').open = false; return; }
      showInlineAi();
    };
    $('askGeminiSetup').addEventListener('toggle', function () {
      $('askOpenAiSettings').setAttribute('aria-expanded', String(this.open));
      if (!this.open && this.contains(document.activeElement)) $('askOpenAiSettings').focus();
    });
    if ($('askBadge')) {
      $('askBadge').onclick = function () { if (this.classList.contains('clickable')) showInlineAi(); };
      $('askBadge').addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && this.classList.contains('clickable')) { e.preventDefault(); showInlineAi(); } });
    }
    if ($('askDeparture')) $('askDeparture').onclick = function () {
      var sel = $('askFaculty'), p = paletteInstructors().find(function (x) { return sel && x.key === sel.value; });
      if (!p) { toast('Choose an instructor first.'); return; }
      runAsk('Compare replacement plans for ' + p.first + ' ' + p.last);
    };
    if ($('askRebalanceOpen')) $('askRebalanceOpen').onclick = function () {
      var key = $('askFaculty') && $('askFaculty').value;
      closeAsk();
      openRebalance(key);
    };
    if ($('btnAskCopyExternal')) $('btnAskCopyExternal').onclick = copyAskForExternalAI;
    if ($('askForm')) $('askForm').onsubmit = function (e) { e.preventDefault(); var q = ($('askInput') && $('askInput').value) || ''; runAsk(q); if ($('askInput')) $('askInput').value = ''; };
    if ($('askInput')) $('askInput').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if ($('askForm')) $('askForm').requestSubmit(); } });
    if ($('askChips')) $('askChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ask]'); if (!b) return;
      $('askExamples').open = false;
      runAsk(b.dataset.ask);
      $('askInput').focus();
    });
    if ($('btnAskClear')) $('btnAskClear').onclick = function () { clearAskChat(); toast('Chat cleared.'); };
    if ($('askLog')) $('askLog').addEventListener('click', function (e) {
      var undoBtn = e.target.closest('[data-ask-undo]');
      if (undoBtn) {
        if (undoBtn.closest('.ask-msg')._askUndoSnapshot !== snapshot()) {
          toast('The schedule changed after that edit. Use the calendar Undo button to step back through recent edits.');
          return;
        }
        undo();
        undoBtn.disabled = true;
        return;
      }
      var next = e.target.closest('[data-ask-next-assignment]');
      if (next) {
        var step = next.closest('.ask-msg')._askResult.facts.nextAssignment;
        next.disabled = true;
        runAsk('Give one of ' + step.from.label + '’s ' + step.course + ' classes to ' + step.to.label, step);
        return;
      }
      var applyBtn = e.target.closest('[data-ask-apply]');
      if (applyBtn) {
        var wrap = applyBtn.closest('.ask-msg');
        if (wrap && wrap._askSnapshot !== snapshot()) { toast('Schedule changed. Ask again for a fresh preview.', { err: true }); return; }
        var res = wrap && wrap._askResult;
        if (res && res.action) {
          var applied = applyAskAction(res.action);
          if (applied && applied.confirmHtml) {
            wrap._askUndoSnapshot = snapshot();
            var pill = document.createElement('div');
            pill.className = 'ask-confirm';
            pill.innerHTML = '<span>' + esc(applied.confirmHtml) + '</span><button type="button" class="btn small" data-ask-undo="1">Undo</button>';
            applyBtn.parentNode && applyBtn.parentNode.replaceChild(pill, applyBtn);
          }
        }
        return;
      }
      var b = e.target.closest('[data-ask-place]'); if (!b) return;
      var msg = b.closest('.ask-msg'); if (!msg || !msg._askOptions) return;
      if (msg._askSnapshot !== snapshot()) { toast('Schedule changed. Ask again for a fresh preview.', { err: true }); return; }
      var opt = msg._askOptions[+b.dataset.askPlace]; if (!opt || !opt.action || opt.conflicts || C.askActionConflicts(opt.action)) return;
      applyAskAction(opt.action, { replaceId: msg._askResult.applied && msg._askResult.applied.id });
    });
    if ($('helpClose')) $('helpClose').onclick = function () { if ($('helpDialog').open) $('helpDialog').close(); };
    if ($('helpPrintBtn')) $('helpPrintBtn').onclick = printGuide;
    if ($('helpNav')) $('helpNav').addEventListener('click', function (e) {
      var a = e.target.closest('a'); if (!a) return;
      var id = (a.getAttribute('href') || '').replace('#', '');
      var t = id && document.getElementById(id);
      if (!t) return;
      e.preventDefault();
      t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('prGo').onclick = function (e) { e.preventDefault(); doPrintPack(); };
    $('prExport').onclick = function () { $('printDialog').close(); openExport(); };
    $('btnSeat').onclick = openSeatCalc;
    ['scCourse', 'scType', 'scCr', 'scWeeks', 'scF2f', 'scDays', 'scStart'].forEach(function (id) { $(id).oninput = seatCalc; $(id).onchange = seatCalc; });
    $('hoursStrip').addEventListener('click', function (e) {
      var b = e.target.closest('[data-hinst]'); if (!b) return;
      var k = b.dataset.hinst; ui.hInst = (k && ui.hInst !== k) ? k : '';
      refresh();
      if (ui.hInst && ui.view !== 'whiteboard') { var h = hoursList().find(function (x) { return x.key === k; }); toast('Showing ' + (h ? instLabel(h) : 'this instructor') + '’s classes — the list under Instructor hours includes internships, online, and To-place sections. Click the name again to show all.'); }
    });
    if ($('instLoadPanel')) $('instLoadPanel').addEventListener('click', function (e) {
      var clear = e.target.closest('[data-il-clear]');
      if (clear) { ui.hInst = ''; ui.gInst = ''; ui.instLoadOpen = ''; refresh(); return; }
      var comb = e.target.closest('[data-il-combine]');
      if (comb) {
        var wrap = comb.closest('[data-absorb]');
        var absorb = wrap && wrap.getAttribute('data-absorb');
        var keepSel = wrap && wrap.querySelector('[data-il-keep]');
        var keep = keepSel && keepSel.value;
        if (keep && absorb) combineInto(keep, absorb);
        return;
      }
      var sec = e.target.closest('[data-il-row]');
      if (sec) { openInstSection(+sec.dataset.ilRow); renderInstLoadPanel(); return; }
      var course = e.target.closest('[data-il-course]');
      if (!course) return;
      var ck = course.dataset.ilCourse, sum = C.instructorCourseSummary(model, selectedInstructorKey(), { infoFor: infoOf, rules: settings.seat, f2fMap: (model.ext && model.ext.f2f) || null });
      var g = (sum.courses || []).find(function (c) { return c.key === ck; });
      if (g && g.count === 1 && g.sections[0]) { ui.instLoadOpen = ck; openInstSection(g.sections[0].id); renderInstLoadPanel(); return; }
      ui.instLoadOpen = (ui.instLoadOpen === ck) ? '' : ck;
      renderInstLoadPanel();
    });
    $('courseCounts').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cc]'); if (!b) return;
      var k = b.dataset.cc;
      ui.gCourse = (k && ui.gCourse !== k) ? k : '';
      refresh();
      if (ui.gCourse) toast('Showing only ' + ui.gCourse + '. Click the chip again or Show all to see every class.');
    });
    $('instPills').addEventListener('dblclick', function (e) {
      var pill = e.target.closest('.pill-d.inst'); if (!pill) return;
      var key = pill.dataset.pk, p = palette.instructors.find(function (x) { return nameKey(x.first, x.last) === key; });
      if (!p) return toast('Names that come from the loaded schedule are edited in the class editor.');
      var nv = prompt('Edit instructor name', instLabel(p)); if (nv == null || !nv.trim()) return;
      var q = parseInstructorText(nv); p.first = q.first; p.last = q.last; savePalette(); renderTrays(); renderHoursStrip(); renderInstLoadPanel();
    });
    $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
    var internshipDialog = $('internshipCalcDialog');
    var internshipEnrollment = $('icEnrollment');
    function updateInternshipEstimate() {
      var enrollment = internshipEnrollment.valueAsNumber;
      var result = $('icResult');
      if (!Number.isSafeInteger(enrollment) || enrollment < 1) {
        result.textContent = 'Enter a positive whole number of students. The draft does not specify a load for zero enrollment.';
        return;
      }
      var capacityInput = $('icCapacity');
      var capacity = capacityInput.valueAsNumber;
      var hasCapacity = capacityInput.value !== '' || capacityInput.validity.badInput;
      if (hasCapacity && (!Number.isSafeInteger(capacity) || capacity < 1)) {
        result.textContent = 'Enter a positive whole number for the maximum students per section.';
        return;
      }
      var sections = hasCapacity ? Math.ceil(enrollment / capacity) : 1;
      var smallerSize = Math.floor(enrollment / sections);
      var largerCount = enrollment % sections;
      var groups = [{ count: sections - largerCount, students: smallerSize }];
      if (largerCount) groups.unshift({ count: largerCount, students: smallerSize + 1 });

      var cap = Number($('icCourse').value);
      var base = groups.reduce(function (total, group) {
        group.hours = Math.min(Math.ceil(group.students / 5), cap);
        return total + group.count * group.hours;
      }, 0);
      var siteVisit = Number($('icSiteVisit').checked);
      var excessSelected = $('icExcess').checked;
      var excess = Number(excessSelected && groups[0].students > cap * 5);
      var breakdown = groups.map(function (group) {
        return group.count + ' × ' + group.students + ' students (' + group.hours + ' base hours each)';
      }).join('; ');
      var sectionPlan = hasCapacity
        ? 'Open ' + sections + (sections === 1 ? ' section. ' : ' sections. ') + breakdown + '. '
        : 'One-section estimate. Enter a section limit to get a section recommendation. ';
      result.textContent = sectionPlan + 'Estimated load: ' + (base + siteVisit + excess) +
        ' hours for one instructor at full responsibility (' + base + ' base + ' + siteVisit +
        ' contractual site visit + ' + excess + ' excess enrollment).' +
        (excessSelected && !excess ? ' The excess enrollment rider requires more than ' + (cap * 5) +
          ' students in at least one section for this course.' : '');
    }
    internshipDialog.addEventListener('input', updateInternshipEstimate);
    $('btnInternshipCalc').onclick = function () {
      updateInternshipEstimate();
      internshipDialog.showModal();
      internshipEnrollment.focus();
    };
    $('btnSettings').onclick = function () { openSettings(); };
    if ($('btnCohortSizes')) $('btnCohortSizes').onclick = openSizeDrawer;
    if ($('btnCohortSizesBar')) $('btnCohortSizesBar').onclick = openSizeDrawer;
    if ($('btnRefreshCal')) $('btnRefreshCal').onclick = function () { refreshCalendar({ sync: true }); };
    if ($('btnRefreshCalBar')) $('btnRefreshCalBar').onclick = function () { refreshCalendar({ sync: true }); };
    $('btnTheme').onclick = function () {
      var dark = document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      settings.theme = dark ? 'light' : 'dark'; saveSettings(); applyTheme();
    };
    $('btnSidebar').onclick = function () { $('sidebar').classList.toggle('open'); };
    $('conflictBadge').onclick = function (e) { e.stopPropagation(); toggleConflictPop(); };
    document.addEventListener('click', function (e) { var p = $('conflictPop'); if (!p.hidden && !p.contains(e.target)) p.hidden = true; });

    // sidebar: filters, class list, palette
    $('search').oninput = function (e) { ui.q = e.target.value; renderSidebar(); };
    $('fCampus').onchange = function (e) { ui.campus = e.target.value; renderSidebar(); };
    $('fSubject').onchange = function (e) { ui.subject = e.target.value; renderSidebar(); };
    $('statusSeg').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; ui.status = b.dataset.status; refresh(); };
    $('sectionList').onclick = function (e) {
      if (e.target.closest('[data-show-matching-classes]')) {
        $('statusSeg').querySelector('[data-status="all"]').click();
        return;
      }
      var del = e.target.closest('[data-del]');
      if (del) { e.preventDefault(); e.stopPropagation(); deleteClass(+del.dataset.del); return; }
      var snap = e.target.closest('[data-snap]');
      if (snap) { e.preventDefault(); e.stopPropagation(); snapClass(+snap.dataset.snap); return; }
      var pat = e.target.closest('[data-pat]');
      if (pat) { e.preventDefault(); e.stopPropagation(); setPattern(+pat.closest('.sec').dataset.id, pat.dataset.pat); return; }
      if (tryApplyArmed(e)) return;
      var s = e.target.closest('.sec'); if (s) select(+s.dataset.id, { scroll: false });
    };
    $('sectionList').addEventListener('mousedown', function (e) { if (e.target.closest('[data-del], [data-pat], [data-snap], .act')) e.stopPropagation(); });
    if ($('snapBar')) $('snapBar').addEventListener('click', function (e) { if (e.target.closest('[data-act="snapall"]')) snapDaytimeAll(); });
    if ($('btnSnapAnchors')) $('btnSnapAnchors').onclick = snapDaytimeAll;
    if ($('btnAutoPlace')) $('btnAutoPlace').onclick = function () { autoPlaceNow({ blank: true, snap: false }); };
    $('boardWrap').addEventListener('click', function (e) {
      var ap = e.target.closest('[data-act="autoplace"]');
      if (ap) { e.preventDefault(); e.stopPropagation(); autoPlaceNow({ blank: true, snap: false }); }
    });
    if ($('catalogSearch')) $('catalogSearch').oninput = function () { renderCatalogPalette(); };
    if ($('catalogPills')) $('catalogPills').addEventListener('click', function (e) {
      var pill = e.target.closest('.pill-d.course'); if (!pill) return;
      var same = ui.armed && ui.armed.kind === 'course' && ui.armed.key === pill.dataset.pk;
      ui.armed = same ? null : { kind: 'course', key: pill.dataset.pk };
      renderTrays(); renderArm();
      if (ui.armed && window.innerWidth <= 820) $('sidebar').classList.remove('open');
    });
    $('formInst').onsubmit = function (e) { e.preventDefault(); addInstructor($('addInst').value); $('addInst').value = ''; };
    $('formRoom').onsubmit = function (e) { e.preventDefault(); addRoom($('addRoom').value); $('addRoom').value = ''; };
    $('formClass').onsubmit = function (e) { e.preventDefault(); var v = $('addClass').value.trim(); if (!v) return; addClassFlow(v); $('addClass').value = ''; $('addClass').focus(); };
    ['instPills', 'roomPills'].forEach(function (id) {
      $(id).addEventListener('click', function (e) {
        var rm = e.target.closest('[data-rm]');
        if (rm) { removePalette(rm.dataset.kind, rm.dataset.rm); return; }
        var pill = e.target.closest('.pill-d'); if (!pill) return;
        var same = ui.armed && ui.armed.kind === pill.dataset.kind && ui.armed.key === pill.dataset.pk;
        ui.armed = same ? null : { kind: pill.dataset.kind, key: pill.dataset.pk };
        renderTrays(); renderArm();
        if (ui.armed && window.innerWidth <= 820) $('sidebar').classList.remove('open');
      });
    });
    $('armBar').onclick = function (e) { if (e.target.closest('button')) { ui.armed = null; renderTrays(); renderArm(); } };

    // toolbar
    $('viewSeg').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; ui.view = b.dataset.view; settings.view = ui.view; saveSettings(); refresh(); };
    if ($('btnWholeCal')) $('btnWholeCal').onclick = function () { setWholeCal(!ui.wholeCal); };
    if ($('hideEmptySlots')) $('hideEmptySlots').onchange = function (e) { ui.hideEmpty = e.target.checked; applyWholeCal(); };
    $('modeSeg').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; settings.dropMode = b.dataset.mode; saveSettings(); renderFilters(); };
    if ($('btnMwToMwf')) $('btnMwToMwf').onclick = convertMwToMwfClick;
    $('gRoom').onchange = function (e) { ui.gRoom = e.target.value; refresh(); };
    $('gInstructor').onchange = function (e) { ui.gInst = e.target.value; refresh(); };
    $('gCampus').onchange = function (e) { ui.gCampus = e.target.value; refresh(); };
    if ($('gCohort')) $('gCohort').onchange = function (e) { ui.gCohort = e.target.value; refresh(); };
    $('btnClearFilters').onclick = function () { ui.gRoom = ui.gInst = ui.gCampus = ui.gCohort = ui.hInst = ui.gCourse = ''; refresh(); };
    $('colorMode').onchange = function (e) { settings.colorMode = e.target.value; saveSettings(); renderViews(); };
    $('showWeekend').onchange = function (e) { settings.showWeekend = e.target.checked; saveSettings(); renderViews(); };
    $('zoom').oninput = function (e) { settings.zoom = +e.target.value; saveSettings(); renderGrid(); };

    $('btnWhiteboard').onclick = function () { switchScheduleView('whiteboard'); };
    $('wbCalendar').onclick = function () { switchScheduleView('board'); };
    $('wbMoreTools').onclick = function () {
      this.setAttribute('aria-expanded', String(document.body.classList.toggle('whiteboard-more')));
    };
    $('wbInternshipEnrollment').oninput = calculateWhiteboardInternshipLoad;
    $('wbInternshipLoad').oninput = function () {
      var enrollment = $('wbInternshipEnrollment').valueAsNumber;
      if (!Number.isSafeInteger(enrollment) || enrollment < 1) whiteboardInternshipEnrollmentEdited = false;
      $('wbInternshipLoadStatus').textContent = '';
      updateWhiteboardInternshipLoad();
    };
    $('wbCalculateInternshipLoad').onclick = calculateWhiteboardInternshipLoad;
    $('wbSaveInternshipLoad').onclick = saveWhiteboardInternshipLoad;
    $('wbSearch').oninput = renderWhiteboard;
    $('wbSemester').onchange = renderWhiteboard;
    $('wbFilterInstructor').onchange = function () { ui.hInst = this.value; refresh(); };
    $('wbUploadExcel').onclick = function () { $('wbExcelInput').click(); };
    $('wbExcelInput').onchange = function () {
      var file = this.files[0];
      this.value = '';
      if (file) importWhiteboardWorkbook(file);
    };
    $('wbExcelCancel').onclick = function () { $('wbExcelDialog').close(); };
    $('wbAdd').onclick = function () { openWhiteboardEdit(); };
    $('wbCancel').onclick = function () { $('whiteboardEdit').close(); };
    $('wbDays').onchange = function () {
      if (this.value === 'online') $('wbPercent').value = 0;
      else if ($('wbPercent').value === '0') $('wbPercent').value = 100;
      $('wbAutoEnd').checked = true;
      updateWhiteboardTimeInputs();
    };
    $('wbPercent').oninput = function () {
      if (this.value && +this.value > 0 && $('wbDays').value === 'online') $('wbDays').value = '';
      $('wbAutoEnd').checked = true;
      updateWhiteboardTimeInputs();
    };
    $('wbAnchor').onchange = function () {
      if (!this.value) { $('wbStart').focus(); return; }
      $('wbStart').value = C.toHHMM(+this.value).replace(/^(..)/, '$1:');
      $('wbAutoEnd').checked = true;
      updateWhiteboardTimeInputs();
    };
    $('wbStart').oninput = $('wbCustomCourse').oninput = updateWhiteboardTimeInputs;
    $('wbCourse').onchange = function () {
      $('wbCustomCourseField').hidden = this.value !== 'custom';
      if (this.value === 'custom') $('wbCustomCourse').focus();
      updateWhiteboardTimeInputs();
    };
    $('wbAutoEnd').onchange = updateWhiteboardTimeInputs;
    $('wbEnd').oninput = function () {
      $('wbAutoEnd').checked = false;
      updateWhiteboardTimeInputs();
    };
    $('wbForm').onsubmit = saveWhiteboardSection;
    $('wbSections').onclick = function (event) {
      var section = event.target.closest('[data-whiteboard-row]');
      if (section) openWhiteboardEdit(rowById(+section.dataset.whiteboardRow));
      var add = event.target.closest('[data-whiteboard-add-course]');
      if (add) {
        var example = rowById(+add.dataset.whiteboardAddCourse);
        if (!example) return;
        openWhiteboardEdit();
        var code = C.courseKey(g(example, 'SUBJECT'), g(example, 'COURSE_NUMBER'));
        var entry = catalogEntry(code);
        var course = entry ? courseText(entry) : [code, g(example, 'TITLE_SHORT_DESC')].filter(Boolean).join(' ');
        $('wbCourse').value = course;
        if (!$('wbCourse').value) {
          $('wbCourse').value = 'custom';
          $('wbCustomCourse').value = course;
        }
        $('wbCourse').onchange();
      }
    };

    // anchor-slot board
    var bw = $('boardWrap');
    bw.addEventListener('click', function (e) {
      if (tryApplyArmed(e)) return;
      var act = e.target.closest('[data-bact]');
      if (act) { boardAction(act); return; }
      var card = e.target.closest('.card'); if (card) { select(+card.dataset.id); return; }
      var cell = e.target.closest('.cell'); if (!cell) return;
      if (e.target.closest('[data-calendar-add]')) {
        openWhiteboardEdit(null, cell.dataset.day, cell.dataset.slot === 'custom' ? null : +cell.dataset.slot);
        return;
      }
      var sel = ui.selected && rowById(ui.selected);
      if (sel && !mt(sel).scheduled) {
        if (cell.dataset.slot === 'custom') openSlotPopover({ kind: 'class', classId: sel.id, day: cell.dataset.day, start: null, x: e.clientX, y: e.clientY });
        else place(sel.id, cell.dataset.day, +cell.dataset.slot, null);
      }
    });

    // timeline grid
    var gw = $('gridWrap');
    gw.addEventListener('click', function (e) {
      if (e.target.closest('.rz')) return;
      if (tryApplyArmed(e)) return;
      var b = e.target.closest('.blk');
      if (b) { select(+b.dataset.id); return; }
      var col = e.target.closest('.gcol'); if (!col) return;
      if (!ui.selected) { toast('Pick a class first (click one in the list or on the grid), then click a time slot.'); return; }
      place(ui.selected, col.dataset.day, yToMinute(col, e.clientY, e.shiftKey, 0), null);
    });
    gw.addEventListener('mousemove', function (e) {
      var col = e.target.closest('.gcol'); gw.querySelectorAll('.hint-line').forEach(function (n) { n.remove(); });
      if (!col || e.target.closest('.blk') || !ui.selected || dragState) return;
      showHint(col, yToMinute(col, e.clientY, e.shiftKey, 0));
    });
    gw.addEventListener('mouseleave', function () { gw.querySelectorAll('.hint-line').forEach(function (n) { n.remove(); }); });
    gw.addEventListener('pointerdown', startResize);

    bindDnD();
    $('slotPop').addEventListener('click', onSlotPopClick);
    $('slotPop').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.id === 'spNew') { e.preventDefault(); onSlotPopClick({ target: document.querySelector('#slotPop [data-sp="new"]') }); } });
    document.addEventListener('mousedown', function (e) { var p = $('slotPop'); if (!p.hidden && !p.contains(e.target)) p.hidden = true; }, true);

    $('tableWrap').onclick = function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { e.preventDefault(); e.stopPropagation(); deleteClass(+del.dataset.del); return; }
      var r = e.target.closest('tr.row'); if (r) select(+r.dataset.id);
    };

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
      else if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); openAsk(); }
      else if (e.key === 'Escape') {
        if (!$('slotPop').hidden) $('slotPop').hidden = true;
        else if (ui.armed) { ui.armed = null; renderTrays(); renderArm(); }
        else if ($('askDrawer') && !$('askDrawer').hidden) closeAsk();
        else if ($('sizeDrawer') && !$('sizeDrawer').hidden) { $('sizeDrawer').hidden = true; $('backdrop').hidden = true; }
        else if (!$('settingsDrawer').hidden) { $('settingsDrawer').hidden = true; $('backdrop').hidden = true; }
        else if (!$('conflictPop').hidden) $('conflictPop').hidden = true;
        else if (ui.selected) closeEditor();
        else if (ui.wholeCal) setWholeCal(false);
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
    window.addEventListener('beforeunload', function () { saveModel(); savePalette(); });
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
    if (ds.pattern !== undefined) return mutate(function () { row.autoPlaced = false; setDays(row, ds.pattern.split('')); if (ds.pattern && mt(row).b != null) { ensureDefaults(row); applyCalculatedEnd(row); } }, { editor: true });
    if (ds.deliv !== undefined) return mutate(function () { setDelivery(row, +ds.deliv); }, { editor: true });
    if (ds.day) return mutate(function () { row.autoPlaced = false; var days = mt(row).days.slice(), i = days.indexOf(ds.day); if (i >= 0) days.splice(i, 1); else days.push(ds.day); setDays(row, days); }, { editor: true });
    if (ds.start) return mutate(function () { row.autoPlaced = false; applyStart(row, +ds.start); applyCalculatedEnd(row); }, { editor: true });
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
    if (ds.act === 'combine') {
      var sel = $('edCombineAbsorb');
      if (!sel || !sel.value) return toast('Pick another section of this course to merge into this one.', { err: true });
      return combineInto(row.id, +sel.value);
    }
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
    if (ds.act === 'delete') return deleteClass(row.id);
    if (ds.act === 'autoend') return autoFillEnd(row.id);
    if (ds.act === 'snap' || ds.bact === 'snap') return snapClass(row.id);
    if (ds.act === 'catreset') { delete settings.catOverrides[infoOf(row).key]; saveSettings(); refresh({ editor: true }); return toast('Back to catalog hours.'); }
  }
  function onEditorInput(e) {
    var row = currentRow(), t = e.target; if (!row) return;
    if (t.dataset.field) {
      var f = t.dataset.field, v = t.value;
      if (f === 'PERCENTAGE_OF_RESPONSIBILITY' || f === 'MAXIMUM_ENROLLMENT') v = v === '' ? '' : Number(v);
      mutate(function () { setv(row, f, v); }, { coalesce: 'f:' + row.id + f });
    }
  }
  /** True when this change event was triggered by the user pressing a button inside the editor (don't rebuild the DOM under their click). */
  function pointerPending() { return Date.now() - lastDown.t < 600 && lastDown.target && lastDown.target.closest && lastDown.target.closest('#editor button, #editor a'); }
  function onEditorChange(e) {
    var row = currentRow(), t = e.target; if (!row) return;
    if (t.id === 'edCohort' || t.id === 'edCohortAll') {
      var sel = $('edCohort'), all = $('edCohortAll');
      return mutate(function () { setSectionCohort(row, sel ? sel.value : '', !!(all && all.checked)); }, { editor: true });
    }
    if (t.dataset.split) {
      var info = infoOf(row), key = info.key, cr = (settings.catOverrides[key] && settings.catOverrides[key].cr != null) ? settings.catOverrides[key].cr : info.cr;
      if (cr == null) return toast('Set credit hours first, then use the theory / lab percentages.', { err: true });
      var pct = t.value === '' ? null : Math.max(0, Math.min(100, +t.value));
      var ov = Object.assign({}, settings.catOverrides[key] || {});
      if (pct == null) { delete ov.lec; delete ov.lab; }
      else {
        var theory = t.dataset.split === 'theory' ? pct : 100 - pct;
        ov.lec = Math.round(cr * theory / 100 * 2) / 2;
        ov.lab = Math.round((cr - ov.lec) * 2) / 2;
      }
      if (Object.keys(ov).length) settings.catOverrides[key] = ov; else delete settings.catOverrides[key];
      saveSettings();
      if (settings.autoEnd && mt(row).b != null && mt(row).days.length) mutate(function () { applyCalculatedEnd(row); }, { editor: !pointerPending() });
      else refresh({ editor: !pointerPending() });
      return;
    }
    if (t.dataset.cat) {
      var key = infoOf(row).key, ov = Object.assign({}, settings.catOverrides[key] || {});
      if (t.value === '') delete ov[t.dataset.cat]; else ov[t.dataset.cat] = Math.max(0, +t.value);
      if (Object.keys(ov).length) settings.catOverrides[key] = ov; else delete settings.catOverrides[key];
      saveSettings();
      if (settings.autoEnd && mt(row).b != null && mt(row).days.length) mutate(function () { applyCalculatedEnd(row); }, { editor: !pointerPending() });
      else refresh({ editor: !pointerPending() });
      return;
    }
    if (t.dataset.seat === 'f2f') {
      var val = t.value === '' ? null : Math.max(0, Math.min(100, +t.value));
      return mutate(function () {
        if (val == null) { if (ext().f2f) delete ext().f2f[row.id]; }
        else {
          ext().f2f[row.id] = val;
          setv(row, 'INSTRUCTION_METHOD_DESC', C.methodFromShare(val));
        }
        applyCalculatedEnd(row);
      }, { editor: !pointerPending() });
    }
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
      var min = t.value ? C.parseHM(t.value) : null;
      return mutate(function () {
        var m = mt(row);
        if (t.dataset.time === 'begin') { if (min == null) setTimes(row, null, null); else { var d = durationOf(m) || settings.defaultDuration; setTimes(row, min, Math.min(min + d, 24 * 60 - 1)); ensureDefaults(row); } }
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
    if (!conflicts.length) html += '<h5>Conflicts</h5><div class="item">✓ No instructor, room, student-cohort, or availability conflicts.</div>';
    else {
      function typLabel(c) {
        if (c.type === 'room') return '🏫 Room';
        if (c.type === 'cohort') return '🎓 Student cohort';
        if (c.type === 'availability') return '⏰ Availability';
        return '👤 Instructor';
      }
      html += '<h5>Conflicts (' + conflicts.length + ')</h5>' + conflicts.map(function (c, i) {
        var a = rowById(c.a), b = rowById(c.b);
        var msg = (c.type === 'cohort' || c.type === 'availability') ? (c.message || (c.type === 'cohort' ? ('🎓 Cohort conflict: ' + C.shortCohort(c.label) + ' students also have ' + cname(b)) : '')) : '';
        if (c.type === 'availability' && a) {
          return '<div class="item" data-c="' + i + '"><b>' + typLabel(c) + ': ' + esc(c.label) + '</b> <span class="muted small">' + (c.days || []).join('') + '</span><br>' + (msg ? esc(msg) + '<br>' : '') + esc(cname(a)) + ' (' + esc(timeRange(mt(a))) + ')</div>';
        }
        return '<div class="item" data-c="' + i + '"><b>' + typLabel(c) + ': ' + esc(c.label) + '</b> <span class="muted small">' + (c.days || []).join('') + '</span><br>' + (msg ? esc(msg) + '<br>' : '') + esc(cname(a)) + ' (' + esc(timeRange(mt(a))) + ') ↔ ' + esc(cname(b)) + ' (' + esc(timeRange(mt(b))) + ')</div>';
      }).join('');
    }
    if (offs.length) html += '<h5>Starts off an anchor time (' + offs.length + ')</h5>' + offs.map(function (r) { return '<div class="item" data-r="' + r.id + '">' + esc(cname(r)) + ' <span class="muted small">' + esc(dayStr(mt(r)) + ' ' + timeRange(mt(r))) + '</span></div>'; }).join('');
    p.innerHTML = html; p.hidden = false;
    p.onclick = function (e) {
      var it = e.target.closest('.item'); if (!it) return;
      if (it.dataset.c != null) { var c = conflicts[+it.dataset.c]; if (ui.view === 'table') ui.view = 'board'; ui.gRoom = ui.gInst = ui.gCampus = ''; p.hidden = true; select(c.a); refresh({ editor: true }); }
      else if (it.dataset.r) { p.hidden = true; select(+it.dataset.r); }
    };
  }


  // ---------- import / export ----------
  function countTulsaRows() {
    if (!model) return 0;
    return model.rows.filter(function (r) { return C.isTulsaRow(model, r); }).length;
  }
  function updateTulsaSettingsBtn() {
    var n = countTulsaRows(), btn = $('btnRemoveTulsa');
    if (!btn) return;
    btn.disabled = !n;
    btn.textContent = n ? ('Remove ' + n + ' Tulsa class' + (n === 1 ? '' : 'es') + ' from this schedule') : 'Remove Tulsa classes from this schedule';
  }
  function removeLoadedTulsaClasses() {
    if (!model) return;
    var n = countTulsaRows();
    if (!n) return toast('There are no Tulsa classes on this schedule.');
    mutate(function () { C.stripTulsaRows(model); }, { editor: true });
    updateTulsaSettingsBtn();
    toast('Removed ' + n + ' Tulsa class' + (n === 1 ? '' : 'es') + '.', { undo: true });
  }
    function needLib() { if (typeof XLSX === 'undefined') { toast('The Excel library did not load. Check your connection and reload.', { err: true }); return true; } return false; }
  function importToastNotes(m, fileName, extra) {
    extra = extra || {};
    var bits = [];
    bits.push('Imported ' + m.rows.length + ' section' + (m.rows.length === 1 ? '' : 's') + (fileName ? ' from ' + fileName : '') + '.');
    if (extra.skippedTulsa) bits.push('skipped ' + extra.skippedTulsa + ' Tulsa class' + (extra.skippedTulsa === 1 ? '' : 'es'));
    if (extra.skippedInstructor) bits.push('skipped ' + extra.skippedInstructor + ' section(s) assigned to Tadd Schowengerdt');
    if (extra.assignedDays) bits.push('Days weren\'t in the file — assigned MWF/TR to avoid overlaps');
    if (extra.cleared) bits.push('CRN numbers were cleared for a new schedule');
    if (m.warnings && m.warnings.length) bits.push(m.warnings.length + ' column(s) added');
    var note = bits[0];
    if (bits.length > 1) note = 'Imported ' + m.rows.length + ' section' + (m.rows.length === 1 ? '' : 's') + (fileName ? ' from ' + fileName : '') + ' · ' + bits.slice(1).join(' · ') + '.';
    return note;
  }
  function prepareImportedModel(m, opts) {
    opts = opts || {};
    var skippedTulsa = opts.skippedTulsa || 0;
    var exclusions = C.excludeImportedRows(m);
    skippedTulsa += exclusions.skippedTulsa;
    var kept = null, cleared = 0;
    if (opts.clearCrns !== false && settings.clearCrnsOnImport !== false) {
      kept = m.rows.map(function (r) { return C.get(m, r, 'COURSE_REFERENCE_NUMBER'); });
      cleared = C.clearCrns(m);
    } else if (opts.clearCrns === true) {
      kept = m.rows.map(function (r) { return C.get(m, r, 'COURSE_REFERENCE_NUMBER'); });
      cleared = C.clearCrns(m);
    }
    var days = { assigned: 0, internships: 0 };
    if (opts.autoPlace !== false) {
      days = C.assignImportedDays(m, { anchors: settings.anchors, rules: settings.seat, settings: settings });
    }
    return { skippedTulsa: skippedTulsa, skippedInstructor: exclusions.skippedInstructor, cleared: cleared, kept: kept, assignedDays: days.assigned, internships: days.internships };
  }
  function adoptImportedModel(m, fileName, prep) {
    if (!m.rows.length) { toast(importToastNotes(m, fileName, prep), { err: true }); return false; }
    if (model && model.rows.length && !confirm('Replace the schedule you are working on with "' + fileName + '"? (You can undo this.)')) return false;
    var prev = model ? snapshot() : null;
    setModel(m);
    if (prev) undoStack.push(prev);
    if (prep && prep.assignedDays) ui.status = 'all';
    refresh();
    var note = importToastNotes(m, fileName, prep);
    if (prep && prep.cleared) {
      var kept = prep.kept;
      toast(note, {
        undo: true,
        ms: 12000,
        action: {
          label: 'Keep CRNs',
          fn: function () {
            if (!model || !kept) return;
            mutate(function () {
              model.rows.forEach(function (r, i) { if (kept[i]) C.set(model, r, 'COURSE_REFERENCE_NUMBER', kept[i]); });
            }, { editor: true });
            toast('CRN numbers restored.', { undo: true });
          }
        }
      });
    } else {
      toast(note, { undo: true });
    }
    return true;
  }
  function importTextSchedule(text, fileName) {
    var p = C.parsePaste(text, { ignoreTulsa: false });
    if (p.error || !p.model || !p.model.rows.length) return { error: (p && p.error) || 'No data rows were found.' };
    p.model.fileName = fileName || (p.source === 'master-schedule' ? 'master teaching schedule' : fileName);
    p.model.sheetName = 'Sheet1';
    var prep = prepareImportedModel(p.model, { skippedTulsa: p.skippedTulsa || 0, autoPlace: true });
    adoptImportedModel(p.model, fileName || 'the paste', prep);
    return p;
  }
  function worksheetRows(workbook, name) {
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], {header: 1, raw: true, defval: '', blankrows: false});
  }

  async function importWhiteboardWorkbook(file) {
    if (needLib()) return;
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Choose an Excel .xlsx or .xls workbook.');
      var workbook = XLSX.read(await file.arrayBuffer(), {type: 'array', raw: true, cellDates: false});
      var sheets = workbook.SheetNames.map(function (name) {
        var rows = worksheetRows(workbook, name);
        var master = C.looksLikeMasterScheduleAOA(rows);
        var header = C.bannerHeaderIndex(rows);
        return {name: name, rows: rows, master: master, supported: master || (header >= 0 && header < rows.length - 1)};
      }).filter(function (sheet) { return sheet.supported; });
      if (!sheets.length) throw new Error('No Banner or master schedule worksheet found. A Banner sheet needs a header with Subject and Course Number, or Course Reference Number, followed by class rows.');
      function load(sheet) {
        var parsed = sheet.master ? C.parseMasterScheduleFromAOA(sheet.rows, {ignoreTulsa: false}) : null;
        var imported = parsed ? parsed.model : C.modelFromAOA(sheet.rows);
        if (!imported || !imported.rows.length) {
          toast('That worksheet contains no class rows.', {err: true});
          return;
        }
        imported.sheetName = sheet.name;
        imported.fileName = file.name;
        var prep = prepareImportedModel(imported, {clearCrns: false, autoPlace: false});
        if (adoptImportedModel(imported, file.name, prep) && ui.view !== 'whiteboard') switchScheduleView('whiteboard');
      }
      if (sheets.length === 1) return load(sheets[0]);
      var dialog = $('wbExcelDialog');
      fillSelect($('wbExcelSheet'), sheets.map(function (sheet, index) {
        return {v: String(index), l: sheet.name};
      }), '0', 'Choose worksheet');
      $('wbExcelSheet').required = true;
      $('wbExcelForm').onsubmit = function (event) {
        event.preventDefault();
        var sheet = sheets[$('wbExcelSheet').value];
        if (!sheet) return;
        dialog.close();
        load(sheet);
      };
      dialog.showModal();
    } catch (error) {
      toast('Excel upload failed: ' + error.message, {err: true});
    }
  }

  function importFile(file) {
    var name = (file && file.name) || 'file';
    var isText = /\.(txt|tsv|csv)$/i.test(name) || (file && /text\/|csv/.test(file.type || ''));
    if (isText && !/\.(xlsx|xls)$/i.test(name)) {
      var tr = new FileReader();
      tr.onerror = function () { toast('Could not read that file.', { err: true }); };
      tr.onload = function () {
        try {
          var text = String(tr.result || '');
          var p = C.parsePaste(text, { ignoreTulsa: false });
          if (p.error || !p.model || !p.model.rows.length) throw new Error(p.error || 'No data rows were found.');
          p.model.fileName = name;
          p.model.sheetName = 'Sheet1';
          var prep = prepareImportedModel(p.model, { skippedTulsa: p.skippedTulsa || 0, autoPlace: true });
          adoptImportedModel(p.model, name, prep);
        } catch (err) { console.error(err); toast('Import failed: ' + err.message, { err: true }); }
      };
      tr.readAsText(file);
      return;
    }
    if (needLib()) return;
    var reader = new FileReader();
    reader.onerror = function () { toast('Could not read that file.', { err: true }); };
    reader.onload = function () {
      try {
        var wb = XLSX.read(reader.result, { type: 'array', raw: true, cellDates: false });
        var best = null;
        wb.SheetNames.forEach(function (n) {
          var aoa = worksheetRows(wb, n);
          var score = aoa.slice(0, 15).reduce(function (s, r) { return s + (r || []).filter(function (c) { return /^(COURSE_REFERENCE_NUMBER|SUBJECT|COURSE_NUMBER|BEGIN_TIME|END_TIME|ROOM|CRN|TIME|ENROLLED|COURSE)$/i.test(String(c).trim()); }).length; }, 0);
          if (!best || score > best.score) best = { n: n, aoa: aoa, score: score };
        });
        if (!best || !best.aoa.length) throw new Error('That file looks empty.');
        var parsed = null, m;
        if (C.looksLikeMasterScheduleAOA(best.aoa)) {
          parsed = C.parseMasterScheduleFromAOA(best.aoa, { ignoreTulsa: false });
          if (parsed.error || !parsed.model) throw new Error(parsed.error || 'No data rows were found under the header row.');
          m = parsed.model;
        } else {
          m = C.modelFromAOA(best.aoa);
          if (!m.rows.length) throw new Error('No data rows were found under the header row.');
        }
        m.sheetName = best.n; m.fileName = name;
        var prep = prepareImportedModel(m, { skippedTulsa: parsed && parsed.skippedTulsa || 0, autoPlace: true });
        adoptImportedModel(m, name, prep);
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

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? res() : rej(new Error('copy failed')); } catch (err) { rej(err); }
      document.body.removeChild(ta);
    });
  }
  function pastePreview() {
    var box = $('pastePreview'), go = $('pasteGo'), text = $('pasteText').value, p = C.parsePaste(text, { ignoreTulsa: false });
    if (!text.trim()) { box.innerHTML = '<div class="note muted">Waiting for a paste…</div>'; go.disabled = true; return; }
    if (p.error) { box.innerHTML = '<div class="note bad">' + esc(p.error) + '</div>'; go.disabled = true; return; }
    var exclusions = C.excludeImportedRows(p.model);
    p.rows = p.model.rows.length;
    p.skippedTulsa = (p.skippedTulsa || 0) + exclusions.skippedTulsa;
    var bits;
    if (p.source === 'banner-search' && p.message) {
      bits = ['<div class="note ok">' + esc(p.message) + '</div>'];
    } else if (p.source === 'master-schedule') {
      bits = ['<div class="note ok">Detected a <b>master teaching schedule</b> with <b>' + p.rows + '</b> section' + (p.rows === 1 ? '' : 's') +
        '. Meeting days were not in the file — Auto-place will assign <b>MWF</b> or <b>TR</b> (and a single evening night) to avoid overlaps, keeping the imported times.</div>'];
    } else {
      bits = ['<div class="note ok">Detected <b>' + p.rows + '</b> section' + (p.rows === 1 ? '' : 's') + ', <b>' + p.cols + '</b> column' + (p.cols === 1 ? '' : 's') +
        (p.hasHeader ? ' (header row found)' : ' (no header row — using the 34-column Banner order)') +
        (p.delim === '\t' ? '' : ' · read as CSV') + '</div>'];
    }
    if (p.skippedTulsa || exclusions.skippedInstructor) bits.push('<div class="note warn">' + esc(importToastNotes(p.model, '', { skippedTulsa: p.skippedTulsa, skippedInstructor: exclusions.skippedInstructor })) + '</div>');
    var canSnap = p.source === 'banner-search' || (p.model && p.model.rows.some(function (r) { return C.needsAnchorSnap(C.meetingOf(p.model, r).b, settings.anchors); }));
    var canPlace = p.model && p.model.rows.some(function (r) { return C.placeableTimed(p.model, r) || C.placeableBlank(p.model, r); });
    var snapBox = $('pasteSnapBox'), autoBox = $('pasteAutoBox');
    if (snapBox) snapBox.hidden = !canSnap;
    if (autoBox) autoBox.hidden = !canPlace;
    if (p.source === 'banner-search' && lastPasteSource !== 'banner-search') {
      if ($('pasteSnap')) $('pasteSnap').checked = true;
      if ($('pasteAuto')) $('pasteAuto').checked = true;
    }
    lastPasteSource = p.source || '';
    if (canPlace && p.source === 'banner-search') bits.push('<div class="note">With both boxes checked, timed classes will snap to 9/9/26 anchors and appear on the calendar right away (evening classes stay at 6:00 PM; internships stay in To place).</div>');
    var names = p.model.rows.slice(0, 4).map(function (r) { return C.courseName(p.model, r); }).filter(Boolean);
    if (names.length) bits.push('<div class="muted small">Including ' + esc(names.join(', ')) + (p.rows > 4 ? '…' : '') + '</div>');
    var mode = (document.querySelector('input[name=pasteMode]:checked') || {}).value || 'replace';
    var cur = model && model.rows.length;
    if (mode === 'append' && cur) bits.push('<div class="note">Will add them to your current ' + cur + ' section' + (cur === 1 ? '' : 's') + ' (total ' + (cur + p.rows) + ').</div>');
    else if (cur) bits.push('<div class="note warn">This will replace your current ' + cur + ' section' + (cur === 1 ? '' : 's') + '. Switch to Append if you want to keep them.</div>');
    p.warnings.forEach(function (w) { bits.push('<div class="note warn">' + esc(w) + '</div>'); });
    box.innerHTML = bits.join('');
    go.disabled = !p.rows;
  }
  function openPaste() {
    lastPasteSource = '';
    $('pasteText').value = '';
    document.querySelector('input[name=pasteMode][value="replace"]').checked = true;
    pastePreview();
    $('pasteDialog').showModal();
    setTimeout(function () { $('pasteText').focus(); }, 0);
  }
  function applyPaste() {
    var p = C.parsePaste($('pasteText').value, { ignoreTulsa: false });
    if (p.error || !p.model) return toast(p.error || 'Nothing to import.', { err: true });
    var exclusions = C.excludeImportedRows(p.model);
    p.skippedTulsa = (p.skippedTulsa || 0) + exclusions.skippedTulsa;
    if (!p.model.rows.length) return toast(importToastNotes(p.model, '', { skippedTulsa: p.skippedTulsa, skippedInstructor: exclusions.skippedInstructor }), { err: true });
    var mode = (document.querySelector('input[name=pasteMode]:checked') || {}).value || 'replace';
    var doSnap = $('pasteSnap') && $('pasteSnap').checked, snapped = 0;
    if (doSnap) {
      p.model.rows.forEach(function (r) {
        var m = C.meetingOf(p.model, r);
        if (!C.needsAnchorSnap(m.b, settings.anchors)) return;
        var s = C.snapTimes(m.b, m.e, settings.anchors);
        C.set(p.model, r, 'BEGIN_TIME', C.toHHMM(s.b));
        if (s.e != null) C.set(p.model, r, 'END_TIME', C.toHHMM(s.e));
        snapped++;
      });
    }
    var doAuto = $('pasteAuto') && $('pasteAuto').checked, placed = 0, intern = 0, assignedDays = 0;
    if (doAuto) {
      var ar = C.assignImportedDays(p.model, { anchors: settings.anchors, rules: settings.seat, settings: settings });
      placed = ar.placed; intern = ar.internships; assignedDays = ar.assigned;
    }
    var doClearCrns = $('pasteClearCrns') && $('pasteClearCrns').checked, cleared = 0;
    if (doClearCrns) cleared = C.clearCrns(p.model);
    var crnNote = cleared ? ' · cleared ' + cleared + ' CRN' + (cleared === 1 ? '' : 's') + ' for a new schedule' : '';
    p.model.sheetName = (model && model.sheetName) || 'Sheet1';
    var from = p.source === 'banner-search' ? 'Banner Class Search' : (p.source === 'master-schedule' ? 'the master teaching schedule' : 'the paste');
    var snapNote = snapped ? ' · snapped ' + snapped + ' daytime start' + (snapped === 1 ? '' : 's') + ' to the nearest anchor' : '';
    var tulsaNote = p.skippedTulsa ? ' · skipped ' + p.skippedTulsa + ' Tulsa class' + (p.skippedTulsa === 1 ? '' : 'es') : '';
    if (exclusions.skippedInstructor) tulsaNote += ' · skipped ' + exclusions.skippedInstructor + ' section(s) assigned to Tadd Schowengerdt';
    var daysNote = assignedDays ? ' · Days weren\'t in the file — assigned MWF/TR to avoid overlaps' : '';
    var placeNote = placed ? ('Placed ' + placed + ' class' + (placed === 1 ? '' : 'es') + ' on the calendar' + (intern ? ' (' + intern + ' internship' + (intern === 1 ? '' : 's') + ' left in To place)' : '') + daysNote + tulsaNote + '. Drag any card or click MWF / TR to adjust.') : '';
    if (mode === 'append' && model && model.rows.length) {
      mutate(function () {
        C.appendModel(model, p.model);
        if (p.model.ext) {
          model.ext = model.ext || {};
          if (p.model.ext.credits) model.ext.credits = Object.assign({}, model.ext.credits || {}, p.model.ext.credits);
          if (p.model.ext.term && !model.ext.term) model.ext.term = p.model.ext.term;
        }
        if (doAuto) C.assignImportedDays(model, { anchors: settings.anchors, rules: settings.seat, settings: settings });
      }, { editor: true });
      ui.status = placed ? 'all' : ui.status;
      toast(placeNote || ('Added ' + p.model.rows.length + ' section' + (p.model.rows.length === 1 ? '' : 's') + ' from ' + from + snapNote + tulsaNote + crnNote + '. Total is now ' + model.rows.length + '.'), { undo: true });
    } else {
      var prev = model ? snapshot() : JSON.stringify(null);
      p.model.fileName = p.source === 'banner-search' ? 'pasted from Banner Class Search' : (p.source === 'master-schedule' ? 'pasted master teaching schedule' : 'pasted from Excel');
      setModel(p.model);
      undoStack.push(prev);
      if (placed) ui.status = 'all';
      refresh();
      toast((placeNote || ('Imported ' + p.model.rows.length + ' section' + (p.model.rows.length === 1 ? '' : 's') + ' from ' + from + snapNote + tulsaNote + '.' + (p.smtwtfs ? ' Pick MWF/TR on each card to place it.' : ''))) + crnNote, { undo: true });
    }
  }
  function copyForExcel() {
    if (!model) return toast('Nothing to copy yet.', { err: true });
    var tf = (document.querySelector('input[name=exTimeFmt]:checked') || {}).value || settings.timeFormat || 'HHMM';
    var df = ($('exDateFmt') && $('exDateFmt').value) || settings.dateFormat || 'MM/DD/YYYY';
    copyText(C.modelToTSV(model, { timeFormat: tf, dateFormat: df })).then(function () {
      toast('Copied ' + model.rows.length + ' sections as a tab-separated table. Paste it into Excel with Ctrl+V.');
    }).catch(function () { toast('Could not copy to the clipboard. Try the .xlsx download instead.', { err: true }); });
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
  var aiHome = null, aiNext = null;
  function restoreAiSection() {
    var sec = $('aiAssistantSection');
    if (sec && aiHome) aiHome.insertBefore(sec, aiNext);
  }
  function showInlineAi() {
    if ($('askDrawer') && $('askDrawer').hidden) openAsk();
    var details = $('askGeminiSetup');
    if (details) {
      details.open = true;
      $('askExamples').open = false;
      details.scrollTop = 0;
      details.querySelector('summary').focus({ preventScroll: true });
    }
  }
  function closeAsk() {
    var d = $('askDrawer'); if (d) d.hidden = true;
    $('askGeminiSetup').open = false;
    document.body.classList.remove('ask-open');
    restoreAiSection();
  }
  function refreshAskBadge() {
    var b = $('askBadge'), info = C.aiConnectionState(currentAiOpts());
    if (!b) return;
    b.className = 'ask-badge ' + info.cls + (info.clickable ? ' clickable' : '');
    b.textContent = info.askLabel;
    b.title = info.clickable ? 'Open AI Settings to Test & Connect' : '';
    if (info.clickable) { b.setAttribute('role', 'button'); b.tabIndex = 0; }
    else { b.setAttribute('role', 'status'); b.removeAttribute('tabindex'); }
  }
  function updateAiKeyLink() {
    var a = $('aiKeyLink'), note = $('aiKeyLinkNote'), wrap = $('aiKeyLinkWrap'), guide = $('aiSetupGuide');
    var p = ($('setAiProvider') && $('setAiProvider').value) || settings.aiProvider || 'off';
    if (guide) guide.hidden = !(p === 'off' || p === 'gemini');
    if (wrap) wrap.hidden = !C.aiKeyPage(p) || p === 'gemini';
    if (!a) return;
    var page = C.aiKeyPage(p) || C.aiKeyPage('gemini');
    a.href = page.url;
    a.textContent = page.button;
    if (note) {
      if (page.note) { note.hidden = false; note.textContent = '(' + page.note + ')'; }
      else { note.hidden = true; note.textContent = ''; }
    }
  }
  function renderAiStatus() {
    var el = $('aiStatus'), btnOff = $('btnAiDisconnect');
    var info = C.aiConnectionState(currentAiOpts());
    if (el) {
      el.className = 'ai-status ' + info.cls;
      el.textContent = info.settingsLabel;
    }
    if (btnOff) btnOff.hidden = !loadAiKey();
    updateAiKeyLink();
    refreshAskBadge();
  }
  function openAsk(prefill) {
    closeDrawers();
    if (ui.selected) closeEditor();
    var d = $('askDrawer'); if (!d) return;
    d.hidden = false;
    if ($('askFaculty')) {
      $('askFaculty').innerHTML = '<option value="">Choose instructor</option>' + paletteInstructors().filter(function (p) { return p.n; }).map(function (p) {
        return '<option value="' + esc(p.key) + '">' + esc(instLabel(p)) + '</option>';
      }).join('');
    }
    var sec = $('aiAssistantSection'), mount = $('askAiMount');
    if (sec && mount) {
      if (!aiHome) { aiHome = sec.parentNode; aiNext = sec.nextSibling; }
      mount.appendChild(sec);
      if ($('setAiProvider')) $('setAiProvider').value = settings.aiProvider || 'off';
      if (typeof fillAiModelControls === 'function') fillAiModelControls();
      if ($('setAiKey')) $('setAiKey').value = loadAiKey();
      renderAiStatus();
    }
    document.body.classList.add('ask-open');
    refreshAskBadge();
    if (prefill && $('askInput')) $('askInput').value = prefill;
    setTimeout(function () { if ($('askInput')) $('askInput').focus(); }, 0);
  }
  function closeDrawers() { $('settingsDrawer').hidden = true; if ($('sizeDrawer')) $('sizeDrawer').hidden = true; $('backdrop').hidden = true; closeAsk(); }

  function askLog() { return $('askLog'); }
  function appendAskMsg(role, html) {
    var log = askLog(); if (!log) return null;
    var el = document.createElement('div');
    el.className = 'ask-msg ' + role;
    el.innerHTML = html;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function sanitizeAskAction(a) {
    if (!a || typeof a !== 'object') return null;
    var type = a.type;
    if (['add_section', 'toggle_hybrid', 'delete_section', 'update_section', 'move_section', 'reassign_section', 'convert_mw', 'filter_cohort', 'assign_cohort'].indexOf(type) < 0) return null;
    if (type === 'convert_mw') return { type: 'convert_mw', count: +a.count || 0 };
    if (type === 'filter_cohort') return { type: 'filter_cohort', cohort: String(a.cohort || '').trim() };
    if (type === 'assign_cohort') return { type: 'assign_cohort', course: String(a.course || '').trim(), cohort: String(a.cohort || '').trim(), subject: a.subject || '', number: a.number || '' };
    if (type === 'add_section') {
      var subj = String(a.subject || '').toUpperCase().trim(), num = String(a.number || a.num || '').trim();
      if (!num && a.course) {
        var p = String(a.course).match(/([A-Za-z]{2,5})\s*(\d{4})/);
        if (p) { subj = p[1].toUpperCase(); num = p[2]; }
      }
      var days = String(a.days || '').toUpperCase().replace(/[^MTWRFSU]/g, '');
      var begin = a.begin != null && a.begin !== '' ? +a.begin : C.parseTime(a.beginHHMM || a.start);
      var end = a.end != null && a.end !== '' ? +a.end : C.parseTime(a.endHHMM || a.endTime);
      var share = a.share != null ? +a.share : 1;
      if (!subj || !num || !days || begin == null || !isFinite(begin)) return null;
      if (end == null || !isFinite(end) || end <= begin) {
        var se = C.calcSeatEnd(begin, days.length, C.catalogInfo(subj, num), { weeks: settings.seat.weeks, share: share, rules: settings.seat });
        end = se.end;
      }
      begin = C.clampMin(begin); end = C.clampMin(end);
      if (begin == null || end == null || end <= begin) return null;
      var first = String(a.first || '').trim(), last = String(a.last || '').trim();
      if ((!first || !last) && a.instructor) {
        var w = String(a.instructor).trim().split(/\s+/); last = w.pop(); first = w.join(' ');
      }
      return {
        type: 'add_section', subject: subj, number: num, title: String(a.title || ''),
        first: first, last: last, days: days, begin: begin, end: end,
        beginHHMM: C.toHHMM(begin), endHHMM: C.toHHMM(end),
        building: String(a.building || a.bld || '').trim(), room: String(a.room || '').trim(),
        share: share, method: C.methodFromShare(Math.round(share * 100)), conflicts: a.conflicts || 0,
        loadBefore: a.loadBefore, loadAfter: a.loadAfter
      };
    }
    if (type === 'toggle_hybrid') {
      return { type: 'toggle_hybrid', rowId: a.rowId != null ? +a.rowId : null, share: a.share != null ? +a.share : 0.5, course: a.course || a.subject, first: a.first, last: a.last, label: a.label };
    }
    if (type === 'delete_section') {
      return { type: 'delete_section', rowId: a.rowId != null ? +a.rowId : null, course: a.course, first: a.first, last: a.last, label: a.label };
    }
    if (type === 'reassign_section' || type === 'move_section' || type === 'update_section') {
      var daysU = a.days != null ? String(a.days).toUpperCase().replace(/[^MTWRFSU]/g, '') : '';
      var beginU = a.begin != null && a.begin !== '' ? +a.begin : C.parseTime(a.beginHHMM || a.start);
      var endU = a.end != null && a.end !== '' ? +a.end : C.parseTime(a.endHHMM || a.endTime);
      var firstU = String(a.first || '').trim(), lastU = String(a.last || '').trim();
      if ((!firstU || !lastU) && a.instructor) {
        var wu = String(a.instructor).trim().split(/\s+/); lastU = wu.pop(); firstU = wu.join(' ');
      }
      return {
        type: type, rowId: a.rowId != null ? +a.rowId : null,
        course: a.course || '', subject: a.subject || '', number: a.number || '', label: a.label || a.course || '',
        first: a.first != null || a.instructor ? firstU : undefined, last: a.last != null || a.instructor ? lastU : undefined, fromFirst: a.fromFirst, fromLast: a.fromLast, fromLabel: a.fromLabel,
        days: daysU, begin: beginU, end: endU,
        beginHHMM: beginU != null && isFinite(beginU) ? C.toHHMM(beginU) : (a.beginHHMM || ''),
        endHHMM: endU != null && isFinite(endU) ? C.toHHMM(endU) : (a.endHHMM || ''),
        building: String(a.building || a.bld || '').trim(), room: String(a.room || '').trim(),
        share: a.share != null ? +a.share : undefined, method: a.method || '',
        moved: !!a.moved, conflicts: a.conflicts || 0,
        loadFromBefore: a.loadFromBefore, loadFromAfter: a.loadFromAfter,
        loadToBefore: a.loadToBefore, loadToAfter: a.loadToAfter
      };
    }
    return null;
  }
  function findAskSection(action) {
    if (!model || !action) return null;
    if (action.rowId != null) return rowById(action.rowId);
    if ((lastAskRowId != null) && rowById(lastAskRowId) && !action.course && !action.first && !action.last) return rowById(lastAskRowId);
    var want = action.course ? String(action.course).toUpperCase().replace(/\s+/g, ' ') : '';
    var hits = model.rows.filter(function (r) {
      var k = C.courseKey(g(r, 'SUBJECT'), g(r, 'COURSE_NUMBER'));
      if (want && k !== want && want.indexOf(k) < 0 && k.indexOf(want) < 0) return false;
      if (action.first || action.last) {
        var f = String(g(r, 'PRIMARY_INSTRUCTOR_FIRST_NAME') || '').trim(), l = String(g(r, 'PRIMARY_INSTRUCTOR_LAST_NAME') || '').trim();
        if (action.last && l.toLowerCase() !== String(action.last).toLowerCase()) return false;
        if (action.first && f.toLowerCase() !== String(action.first).toLowerCase()) return false;
      }
      return true;
    });
    return hits.length === 1 ? hits[0] : null;
  }
  var lastAskRowId = null;
  var askHistory = [];
  var askContext = null;
  function rememberAskTurn(role, text) {
    askHistory.push({ role: role, text: String(text || '').slice(0, 800) });
    if (askHistory.length > 10) askHistory = askHistory.slice(-10);
  }
  function lastAskSectionForPrompt() {
    if (!model || lastAskRowId == null) return null;
    var row = rowById(lastAskRowId);
    return row ? C.askSectionSnapshot(model, row, settings) : null;
  }
  function noteAskRow(id) {
    if (id == null || id === true || id === false) return;
    var n = +id;
    if (!isFinite(n)) return;
    lastAskRowId = n;
  }
  function hoursSnapshot() { return model ? C.instructorTotals(model, { rules: settings.seat }) : {}; }
  function clearAskChat() {
    askHistory = [];
    askContext = null;
    lastAskRowId = null;
    var log = askLog();
    if (log) log.innerHTML = '';
  }
  function applyAskAction(action, o) {
    o = o || {};
    if (C.askActionConflicts(action)) return null;
    if (action.type === 'remove_whole_section') {
      var rows = action.rowIds.map(rowById);
      if (!rows.length || rows.some(function (row) { return !row || row.locked; })) return null;
      if (!mutate(function () {
        rows.forEach(function (row) { C.removeRow(model, row.id); });
        if (action.rowIds.includes(ui.selected)) ui.selected = null;
      }, {editor: true})) return null;
      askContext = null;
      if (action.rowIds.includes(lastAskRowId)) lastAskRowId = null;
      return {confirmHtml: 'Removed ' + action.label + '.'};
    }
    action = sanitizeAskAction(action);
    if (!action) return null;
    var before = hoursSnapshot();
    var appliedId = null, ok = false, toastMsg = '';
    if (action.type === 'add_section') {
      if (!mutate(function () {
        if (o.replaceId && rowById(o.replaceId)) C.removeRow(model, o.replaceId);
        var row = addClassRow((action.subject + ' ' + action.number + (action.title ? ' ' + action.title : '')).trim());
        appliedId = row.id;
        setDays(row, action.days.split(''));
        setTimes(row, action.begin, action.end);
        if (action.first || action.last) applyInstructor(row, { first: action.first, last: action.last, id: '', key: (action.last + '|' + action.first).toLowerCase() });
        if (action.building || action.room) applyRoom(row, { bld: action.building, room: action.room });
        if (action.share != null && action.share < 1) setDelivery(row, Math.round(action.share * 100));
        else applyCalculatedEnd(row);
      }, { editor: true, preventConflicts: true })) return null;
      flashLater(appliedId);
      if (ui.status === 'unscheduled' || ui.status === 'problem') {
        ui.status = 'all';
        renderFilters();
        renderSidebar();
      }
      toastMsg = (action.subject + ' ' + action.number) + ' → ' + action.days + ' ' + C.fmt12(action.begin) + '–' + C.fmt12(action.end) + ((action.building || action.room) ? ' in ' + ((action.building || '') + ' ' + (action.room || '')).trim() : '');
      reportConflicts(appliedId);
      ok = true;
    } else if (action.type === 'toggle_hybrid') {
      var rowH = findAskSection(action);
      if (!rowH || rowH.locked) { toast('I could not find that section to change.', { err: true }); return null; }
      if (!mutate(function () {
        setDelivery(rowH, Math.round(action.share * 100));
      }, {editor: true, preventConflicts: true})) return null;
      appliedId = rowH.id;
      ok = true;
    } else if (action.type === 'delete_section') {
      var rowD = findAskSection(action);
      if (!rowD) { toast('I could not find that section to remove.', { err: true }); return null; }
      if (rowD.locked || C.sectionIsProtectedFromTrim(model, rowD, settings).protected) {
        toast('That section is protected from removal.', {err: true});
        return null;
      }
      appliedId = rowD.id;
      deleteClass(rowD.id);
      ok = true;
    } else if (action.type === 'reassign_section' || action.type === 'move_section' || action.type === 'update_section') {
      var rowU = findAskSection(action);
      if (!rowU || rowU.locked) { toast('I could not find that section to update.', { err: true }); return null; }
      appliedId = rowU.id;
      if (!mutate(function () {
        var applied = C.applyScheduleAction(model, Object.assign({}, action, { rowId: rowU.id }), { settings: settings, rules: settings.seat });
        if (!applied || !applied.ok) { ok = false; return; }
        ok = true;
        var row = rowById(rowU.id);
        if (row && action.type === 'reassign_section' && (action.first || action.last)) {
          applyInstructor(row, { first: action.first || '', last: action.last || '', id: '', key: ((action.last || '') + '|' + (action.first || '')).toLowerCase() });
        }
      }, { editor: true, preventConflicts: true })) return null;
      if (!ok) { toast('I could not update that section.', { err: true }); return null; }
      flashLater(appliedId);
      if (ui.status === 'unscheduled') ui.status = 'all';
      var who = ((action.first || '') + ' ' + (action.last || '')).trim();
      toastMsg = (action.type === 'reassign_section' ? ('Reassigned ' + (action.label || cname(rowById(appliedId))) + (who ? ' → ' + who : '')) : ('Moved ' + (action.label || cname(rowById(appliedId)))));
      reportConflicts(appliedId);
    } else if (action.type === 'convert_mw') {
      convertMwToMwfClick();
      ok = true;
    } else if (action.type === 'filter_cohort') {
      ui.gCohort = action.cohort || '';
      refresh({ editor: true });
      toast(ui.gCohort ? ('Showing the ' + ui.gCohort + ' student timetable.') : 'Showing all cohorts.');
      return { id: true, type: action.type, confirmHtml: '' };
    } else if (action.type === 'assign_cohort') {
      var key = action.course, coh = action.cohort;
      if (!key || !coh) { toast('I could not tell which course or cohort to assign.', { err: true }); return null; }
      mutate(function () {
        if (coh) settings.cohortMap[key] = coh; else delete settings.cohortMap[key];
        persistCohortSettings();
        (model.rows || []).forEach(function (r) {
          if (courseKeyOf(r) === key && Object.prototype.hasOwnProperty.call(r, 'cohort')) delete r.cohort;
        });
      }, { editor: true });
      toast('Assigned ' + key + ' to ' + coh + '.', { undo: true });
      return { id: true, type: action.type, confirmHtml: '✅ Assigned ' + key + ' to ' + coh };
    } else {
      return null;
    }
    if (ok) {
      if (action.type === 'delete_section') {
        if (lastAskRowId === appliedId) lastAskRowId = null;
      } else if (appliedId != null && appliedId !== true) {
        noteAskRow(appliedId);
      }
      var hoursText = C.formatHoursDelta(before, hoursSnapshot());
      var confirmHtml = C.formatAskActionConfirm(Object.assign({}, action, { label: action.label || (appliedId && rowById(appliedId) ? cname(rowById(appliedId)) : '') }), hoursText);
      if (toastMsg) toast(toastMsg + (hoursText ? ' · ' + hoursText : ''), { undo: true });
      // mutate/delete/setCardDelivery already saved and re-rendered hours, load panel, counts, and conflicts
      return { id: appliedId, type: action.type, confirmHtml: confirmHtml, hoursText: hoursText };
    }
    return null;
  }

  function optionButtonsHTML(options, verb) {
    if (!options || !options.length) return '';
    return '<div class="ask-opts">' + options.slice(0, 5).map(function (opt, i) {
      var label = C.formatSlot(opt);
      var extra = opt.share < 1 ? ' · Hybrid ' + Math.round(opt.share * 100) + '%' : '';
      var btn = (verb || 'Place it here');
      return '<div class="ask-opt"><span>' + esc(label + extra) + (opt.conflicts ? ' ⚠ ' + opt.conflicts + ' conflict' + (opt.conflicts === 1 ? '' : 's') : '') + '</span><button type="button" class="btn small primary" data-ask-place="' + i + '"' + (opt.conflicts || !opt.action ? ' disabled' : '') + '>' + esc(btn) + '</button></div>';
    }).join('') + '</div>';
  }
  function renderAskResult(res, autoOn) {
    var html = '<div>' + esc(res.answer || 'I am not sure how to help with that.') + '</div>';
    var opts = res.options || [];
    var applied = !!(res.applied && res.applied.confirmHtml);
    if (applied) {
      html += '<div class="ask-confirm"><span>' + esc(res.applied.confirmHtml) + '</span><button type="button" class="btn small" data-ask-undo="1">Undo</button></div>';
      if (res.action.type === 'add_section') opts = opts.slice(1);
      if (opts.length) html += optionButtonsHTML(opts, 'Swap to this slot');
    } else if (res.action?.type === 'remove_whole_section') {
      html += '<div class="ask-opts"><button type="button" class="btn small primary" data-ask-apply="1">Remove this section</button></div>';
    } else if (res.action && C.isCalendarAskAction(res.action) && C.askActionConflicts(res.action) === 0) {
      var verb = res.action.type === 'delete_section' ? '✅ Remove & Refresh Calendar' : (res.action.type === 'add_section' ? '✅ Add & Refresh Calendar' : (res.action.type === 'reassign_section' ? '✅ Reassign & Refresh Calendar' : '✅ Apply & Refresh Calendar'));
      html += '<div class="ask-opts"><button type="button" class="btn small primary" data-ask-apply="1">' + verb + '</button></div>';
      if (opts.length) html += optionButtonsHTML(opts, res.intent === 'place' ? 'Place it here' : 'Swap to this slot');
    } else if (opts.length) {
      html += optionButtonsHTML(opts, res.intent === 'place' ? 'Place it here' : 'Swap to this slot');
    }
    if (res.facts?.nextAssignment) {
      html += '<div class="ask-opts"><button type="button" class="btn small" data-ask-next-assignment>Review second change</button></div>';
    }
    if (res.aiError) html += '<div class="muted small" style="margin-top:6px">AI unavailable: ' + esc(res.aiError) + ' Used the Offline Smart Engine instead.</div>';
    var el = appendAskMsg('bot', html);
    if (el) {
      el._askOptions = opts;
      el._askResult = res;
      el._askSnapshot = snapshot();
      if (applied) el._askUndoSnapshot = el._askSnapshot;
    }
    return el;
  }
  function parseAiResponse(text, offline) {
    var extracted = C.extractSchedulerAction(text);
    var action = sanitizeAskAction(extracted.action);
    var answer = extracted.text || (offline && offline.answer) || '';
    return {
      engine: 'ai', intent: (offline && offline.intent) || (action && action.type) || 'place',
      autoApply: !!(action && C.isCalendarAskAction(action) && C.askActionConflicts(action) === 0),
      answer: answer, action: action, options: (offline && offline.options) || [],
      facts: offline && offline.facts
    };
  }
  function checkAiHttp(res) {
    return res.text().then(function (text) {
      var j = null;
      try { j = text ? JSON.parse(text) : {}; } catch (e) { j = { message: text }; }
      if (!res.ok) {
        var msg = (j && j.error && (j.error.message || j.error.status || j.error)) || (j && j.message) || ('HTTP ' + res.status);
        var err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
        err.status = res.status;
        throw err;
      }
      return j;
    });
  }
  function geminiGenerateContent(key, modelName, text, maxOutputTokens) {
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelName) + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: text }] }], generationConfig: { temperature: 0, maxOutputTokens: maxOutputTokens || 5 } })
    }).then(checkAiHttp);
  }
  function withGeminiModelFallback(key, modelName, run) {
    modelName = C.sanitizeAiModelName(modelName, 'gemini') || C.DEFAULT_GEMINI_MODEL;
    return run(modelName).catch(function (err) {
      var suggested = C.extractSuggestedAiModel(err, modelName);
      if (suggested && suggested !== modelName && C.isValidAiModelName(suggested)) {
        return run(suggested).catch(function (err2) {
          var e = new Error(C.explainAiError(err, 'gemini') + ' Google suggested ' + suggested + ', but that model also failed' + (err2 && err2.message ? ' (' + err2.message + ')' : '') + '.');
          e.status = err2.status || err.status;
          e.suggestedModel = suggested;
          throw e;
        });
      }
      var alt = C.geminiBusyFallbackModel(modelName);
      if (C.isTransientAiError(err) && alt && alt !== modelName) {
        return run(alt).catch(function (err2) {
          var e3 = new Error(C.explainAiError(err, 'gemini') + ' Also tried ' + alt + '. Switch Model to gemini-3.5-flash-lite or gemini-3.8-flash and try Test & Connect again.');
          e3.status = err2.status || err.status;
          e3.suggestedModel = alt;
          throw e3;
        });
      }
      if (C.isDeprecatedModelError(err)) {
        var msg = suggested
          ? ('This Gemini model is no longer available. Try ' + suggested + ' in the Model list, then click Test & Connect again.')
          : C.explainAiError(err, 'gemini');
        var e2 = new Error(msg);
        e2.status = err.status;
        e2.suggestedModel = suggested || '';
        throw e2;
      }
      throw err;
    });
  }
  function pingAiProvider(provider, key, modelName) {

    var req;
    if (provider === 'gemini') {
      req = withGeminiModelFallback(key, modelName, function (name) {
        return geminiGenerateContent(key, name, 'Reply OK', 5).then(function () { return { model: name }; });
      });
    } else if (provider === 'claude') {
      req = fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: modelName, max_tokens: 8, messages: [{ role: 'user', content: 'Reply with the single word OK.' }] })
      }).then(checkAiHttp).then(function () { return { model: modelName }; });
    } else if (provider === 'openai') {
      req = fetch('https://api.openai.com/v1/models/' + encodeURIComponent(modelName), {
        method: 'GET', headers: { Authorization: 'Bearer ' + key }
      }).then(checkAiHttp).then(function (j) { return { model: (j && j.id) || modelName }; });
    } else {
      req = fetch('https://api.x.ai/v1/models', {
        method: 'GET', headers: { Authorization: 'Bearer ' + key }
      }).then(checkAiHttp).then(function (j) {
        var ids = ((j && j.data) || []).map(function (m) { return m.id; });
        if (ids.length && modelName && ids.indexOf(modelName) < 0) {
          var err = new Error('model_not_found'); err.status = 404; throw err;
        }
        return { model: modelName };
      });
    }
    return req;
  }
  function testAiConnection() {
    var provider = ($('setAiProvider') && $('setAiProvider').value) || settings.aiProvider || 'off';
    var key = ($('setAiKey') && $('setAiKey').value.trim()) || '';
    var typedModel = readAiModelFromUi();
    var modelName = typedModel || AI_MODELS[provider] || '';
    if (!provider || provider === 'off') return toast('Pick a provider first — Google Gemini has a free key.', { err: true });
    if (!key) return toast('Paste an API key first, then click Test & Connect.', { err: true });
    saveAiKey(key);
    settings.aiProvider = provider;
    settings.aiModel = typedModel;
    saveSettings();
    aiTestState = { testing: true, error: '' };
    renderAiStatus();
    pingAiProvider(provider, key, modelName).then(function (info) {
      var used = (info && info.model) || modelName;
      if (used && settings.aiModel !== used) {
        settings.aiModel = used;
        setAiModelUi(used);
        saveSettings();
      }
      saveAiMeta({ provider: provider, model: used, verifiedAt: Date.now(), keyFp: C.aiKeyFingerprint(key) });
      aiTestState = { testing: false, error: '' };
      renderAiStatus();
      toast('Connected to ' + C.aiProviderLabel(provider) + (used ? ' (' + used + ')' : '') + '.');
    }).catch(function (err) {
      clearAiMeta();
      aiTestState = { testing: false, error: C.explainAiError(err, provider) };
      renderAiStatus();
    });
  }
  function disconnectAi() {
    saveAiKey('');
    clearAiMeta();
    if ($('setAiKey')) $('setAiKey').value = '';
    aiTestState = { testing: false, error: '' };
    renderAiStatus();
    toast('Disconnected. The Offline Smart Engine is active — no sign-in needed.');
  }
  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      try {
        if (!document.execCommand('copy')) throw new Error('copy failed');
        resolve();
      } catch (e) { reject(e); }
      finally { document.body.removeChild(ta); }
    });
  }
  function copyAskForExternalAI() {
    var q = ($('askInput') && $('askInput').value.trim()) || '';
    var summary = C.scheduleSummaryForAI(model, { anchors: settings.anchors, rules: settings.seat, settings: settings });
    var text = C.formatAskPromptForExternalAI(q, summary, { askHistory: askHistory.slice(), lastAskSection: lastAskSectionForPrompt() });
    copyTextToClipboard(text).then(function () {
      toast(q ? 'Copied your question and a schedule summary (no CRNs or IDs). Paste it into ChatGPT, Grok, Claude, or Gemini.' : 'Copied a ready-to-paste prompt and a schedule summary (no CRNs or IDs). Paste it into any AI chat.');
    }).catch(function () {
      toast('Could not copy automatically. Select the text in a new note and paste it yourself.', { err: true });
    });
  }
  function callAskAI(question, offline) {
    var provider = settings.aiProvider, key = loadAiKey(), modelName = currentAiModel();
    if (!provider || provider === 'off' || !key) return Promise.resolve(null);
    var summary = C.scheduleSummaryForAI(model, { anchors: settings.anchors, rules: settings.seat, settings: settings });
    var packed = C.formatAskPromptForExternalAI(question, summary, { askHistory: askHistory.slice(), lastAskSection: lastAskSectionForPrompt() });
    var system = packed;
    var user = (offline && offline.answer ? ('Offline engine suggestion: ' + offline.answer) : 'Please answer the question using the schedule and conversation context above.');
    var req;
    if (provider === 'gemini') {
      req = withGeminiModelFallback(key, modelName, function (name) {
        return geminiGenerateContent(key, name, system + '\n\n' + user, 1024).then(function (j) {
          var parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
          return { model: name, text: parts.map(function (x) { return x.text || ''; }).join('') };
        });
      }).then(function (out) {
        if (out && out.model && out.model !== modelName) {
          settings.aiModel = out.model;
          saveSettings();
          setAiModelUi(out.model);
        }
        return out && out.text || '';
      });
    } else if (provider === 'claude') {
      req = fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: modelName, max_tokens: 1024, system: system, messages: [{ role: 'user', content: user }] })
      }).then(checkAiHttp).then(function (j) { return (j.content || []).map(function (c) { return c.text || ''; }).join(''); });
    } else {
      var url = provider === 'grok' ? 'https://api.x.ai/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions';
      req = fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({ model: modelName, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
      }).then(checkAiHttp).then(function (j) { return (((j.choices || [])[0] || {}).message || {}).content || ''; });
    }
    return req.then(function (text) { return parseAiResponse(text, offline); });
  }
  function runAsk(question, compoundAssignment) {
    question = String(question || '').trim();
    if (!question) return;
    appendAskMsg('user', esc(question));
    rememberAskTurn('user', question);
    if (!model || !model.rows.length) { appendAskMsg('bot', 'Import or paste a schedule first. Then choose a task above.'); return; }
    var autoOn = !$('askAutoPlace') || $('askAutoPlace').checked;
    var askSnapshot = snapshot();
    var askOpts = {
      anchors: settings.anchors, rules: settings.seat, autoPlace: autoOn, settings: settings,
      instructors: paletteInstructors(), askHistory: askHistory.slice(), lastAskRowId: lastAskRowId,
      lastAskSection: lastAskSectionForPrompt(), askContext: askContext, compoundAssignment: compoundAssignment
    };
    var offline = (typeof OfflinePlus !== 'undefined' && OfflinePlus.ask && OfflinePlus.ask(model, question, askOpts)) || C.askSchedule(model, question, askOpts);
    var finish = function (res) {
      var ai = (res && res.engine === 'ai') ? res : (res && res !== offline ? res : null);
      res = C.mergeAskResult(offline, ai, { autoPlace: autoOn }) || res || offline;
      if (snapshot() !== askSnapshot) { appendAskMsg('bot', 'Schedule changed while preparing this answer. Please ask again.'); return; }
      if (res && !res.facts?.localCompound && res.action && C.isCalendarAskAction(res.action) && C.askActionConflicts(res.action) === 0 && (res.action.type === 'filter_cohort' || (autoOn && res.action.type === 'add_section' &&
          C.parseAsk(question, settings, model).autoApply && res.engine === 'offline'))) {
        res.autoApply = true;
        res.applied = applyAskAction(res.action);
      }
      askContext = res.facts && res.facts.askContext || null;
      rememberAskTurn('assistant', (res && res.answer) || '');
      renderAskResult(res, autoOn);
    };
    var cloudOk = !$('askUseCloud') || $('askUseCloud').checked;
    var canAI = cloudOk && settings.aiProvider && settings.aiProvider !== 'off' && loadAiKey();
    var localReady = !!(offline && offline.autoApply && C.isCalendarAskAction(offline.action) && C.askActionConflicts(offline.action) === 0);
    if (!canAI || localReady || offline?.facts?.localRemoval || offline?.facts?.localCompound) return finish(offline);
    var pending = appendAskMsg('bot', '<span class="muted">Asking your AI provider…</span>');
    callAskAI(question, offline).then(function (ai) {
      if (pending && pending.parentNode) pending.parentNode.removeChild(pending);
      finish(ai || offline);
    }).catch(function (err) {
      if (pending && pending.parentNode) pending.parentNode.removeChild(pending);
      offline = Object.assign({}, offline, { aiError: err && err.message ? err.message : String(err) });
      finish(offline);
    });
  }
  function fmtAnchorsText(list) { return list.map(C.fmt12).join(', '); }
  function openSettings() {
    closeAsk();
    if ($('sizeDrawer')) $('sizeDrawer').hidden = true;
    $('anchorText').value = fmtAnchorsText(settings.anchors); $('anchorLabel').value = settings.anchorLabel;
    var sr = settings.seat; $('setWeeks').value = sr.weeks; $('setLecMin').value = sr.lecMin; $('setLabMin').value = sr.labMin; $('setBlended').value = sr.blendedPct; $('setLabLoad').value = sr.labLoad; $('setInternLoad').value = (sr.internshipLoadHours != null && sr.internshipLoadHours !== '') ? sr.internshipLoadHours : ''; $('setTarget').value = sr.target; $('setOverload').value = sr.overload; $('setAutoEnd').checked = !!settings.autoEnd; if ($('setClearCrns')) $('setClearCrns').checked = settings.clearCrnsOnImport !== false; updateTulsaSettingsBtn();
    if ($('setCohortCap')) $('setCohortCap').value = settings.cohortCap > 0 ? settings.cohortCap : C.DEFAULT_COHORT_CAP;
    if ($('setAutoTrim')) $('setAutoTrim').checked = settings.autoTrimOnCount !== false;
    renderCohortStudentInputs();
    renderInstructorRules();
    previewAnchors(); $('setDuration').value = settings.defaultDuration; $('setBuilding').value = settings.defaultBuilding; $('setCampus').value = settings.defaultCampus || ''; $('setSnap').value = settings.snap;
    document.querySelectorAll('input[name=setTimeFmt]').forEach(function (r) { r.checked = r.value === settings.timeFormat; });
    $('setDateFmt').value = settings.dateFormat; $('setTheme').value = settings.theme;
    if ($('setAiProvider')) $('setAiProvider').value = settings.aiProvider || 'off';
    fillAiModelControls();
    if ($('setAiKey')) $('setAiKey').value = loadAiKey();
    renderAiStatus();
    renderCohortSettings();
    $('settingsDrawer').hidden = false; $('backdrop').hidden = false;
  }
  function cohortCourseList() {
    var map = {}, list = [];
    function add(key, title, src) {
      key = String(key || '').trim(); if (!key) return;
      if (!map[key]) map[key] = { key: key, title: title || '', sources: {} };
      if (title && !map[key].title) map[key].title = title;
      if (src) map[key].sources[src] = 1;
    }
    if (model) model.rows.forEach(function (r) { add(courseKeyOf(r), g(r, 'TITLE_SHORT_DESC'), 'schedule'); });
    C.catalogList().forEach(function (c) { add(c.key, c.title, 'catalog'); });
    Object.keys(settings.cohortMap || {}).forEach(function (k) { add(k, '', 'map'); });
    return Object.keys(map).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }).map(function (k) { return map[k]; });
  }
  function renderCohortSettings() {
    renderCohortStudentInputs();
    if ($('setCohortCap')) $('setCohortCap').value = settings.cohortCap > 0 ? settings.cohortCap : C.DEFAULT_COHORT_CAP;
    if ($('setAutoTrim')) $('setAutoTrim').checked = settings.autoTrimOnCount !== false;
    var box = $('cohortTable'); if (!box) return;
    var names = knownCohorts();
    var rows = cohortCourseList();
    var assigned = rows.filter(function (r) { return settings.cohortMap && settings.cohortMap[r.key]; }).length;
    if ($('cohortHint')) $('cohortHint').textContent = assigned + ' of ' + rows.length + ' courses assigned. Use the dropdowns to map the 3–4 classes each semester’s students take together.';
    if (!rows.length) { box.innerHTML = '<p class="muted small" style="padding:8px">Load a schedule or use the course catalog to assign cohorts.</p>'; return; }
    box.innerHTML = '<table><thead><tr><th>Course</th><th>Title</th><th>Cohort</th></tr></thead><tbody>' + rows.map(function (r) {
      var cur = (settings.cohortMap && settings.cohortMap[r.key]) || '';
      var opts = '<option value=""' + (!cur ? ' selected' : '') + '>Unassigned</option>' + names.map(function (n) { return '<option value="' + esc(n) + '"' + (n === cur ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('');
      return '<tr><td><b>' + esc(r.key) + '</b></td><td>' + esc(r.title || '') + '</td><td><select data-cmap="' + esc(r.key) + '">' + opts + '</select></td></tr>';
    }).join('') + '</tbody></table>';
    box.querySelectorAll('select[data-cmap]').forEach(function (sel) {
      sel.onchange = function () {
        var key = sel.getAttribute('data-cmap'), val = sel.value;
        if (model) {
          mutate(function () {
            if (val) settings.cohortMap[key] = val; else delete settings.cohortMap[key];
            persistCohortSettings();
            model.rows.forEach(function (r) {
              if (courseKeyOf(r) === key && Object.prototype.hasOwnProperty.call(r, 'cohort')) delete r.cohort;
            });
          }, { editor: true });
        } else {
          if (val) settings.cohortMap[key] = val; else delete settings.cohortMap[key];
          persistCohortSettings();
        }
        renderCohortSettings();
        if (model) refresh({ editor: true });
      };
    });
  }
  function previewAnchors() {
    var l = C.parseAnchorList($('anchorText').value);
    $('anchorPreview').innerHTML = l.length ? l.map(function (a) { return '<span class="chip">' + C.fmt12(a) + '</span>'; }).join('') : '<span class="muted small">No valid times yet.</span>';
  }
  function clearAllCrns() {
    if (!model) return toast('No schedule loaded.');
    var n = 0;
    mutate(function () { n = C.clearCrns(model); }, { editor: true });
    toast(n ? ('Cleared ' + n + ' CRN' + (n === 1 ? '' : 's') + '. You can Undo, or fill them in later in Banner.') : 'No CRN numbers to clear.', { undo: !!n });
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
    [['setWeeks', 'weeks'], ['setLecMin', 'lecMin'], ['setLabMin', 'labMin'], ['setBlended', 'blendedPct'], ['setLabLoad', 'labLoad'], ['setTarget', 'target'], ['setOverload', 'overload']].forEach(function (p) {
      $(p[0]).onchange = function (e) { var v = parseFloat(e.target.value); if (isNaN(v) || v < 0) { e.target.value = settings.seat[p[1]]; return; } settings.seat[p[1]] = v; saveSettings(); refresh({ editor: true }); };
    });
    if ($('setInternLoad')) $('setInternLoad').onchange = function (e) {
      var raw = String(e.target.value || '').trim();
      if (raw === '') { settings.seat.internshipLoadHours = null; saveSettings(); refresh({ editor: true }); return; }
      var v = parseFloat(raw);
      if (isNaN(v) || v < 0) { e.target.value = (settings.seat.internshipLoadHours != null && settings.seat.internshipLoadHours !== '') ? settings.seat.internshipLoadHours : ''; return; }
      settings.seat.internshipLoadHours = v;
      saveSettings(); refresh({ editor: true });
    };
    $('setAutoEnd').onchange = function (e) { settings.autoEnd = e.target.checked; saveSettings(); };
    if ($('setClearCrns')) $('setClearCrns').onchange = function (e) { settings.clearCrnsOnImport = e.target.checked; saveSettings(); };
    if ($('btnRemoveTulsa')) $('btnRemoveTulsa').onclick = function () { removeLoadedTulsaClasses(); };
    if ($('btnClearCrns')) $('btnClearCrns').onclick = clearAllCrns;
    if ($('setCohortCap')) $('setCohortCap').addEventListener('change', function (e) {
      var n = +e.target.value;
      if (!isFinite(n) || n < 1) return;
      settings.cohortCap = Math.round(n);
      persistCohortSettings();
      if (settings.autoTrimOnCount !== false && model) applyAutoSyncIfNeeded();
      updateSizePanels();
    });
    if ($('setAutoTrim')) $('setAutoTrim').onchange = function (e) { settings.autoTrimOnCount = e.target.checked; persistCohortSettings(); };
    if ($('btnAddCohort')) $('btnAddCohort').onclick = function () {
      var inp = $('newCohortName'), name = inp ? inp.value.trim() : '';
      if (!name) return toast('Type a cohort name first, such as “Summer Cohort”.', { err: true });
      settings.cohorts = knownCohorts();
      if (settings.cohorts.indexOf(name) < 0) settings.cohorts.push(name);
      persistCohortSettings();
      if (inp) inp.value = '';
      renderCohortSettings();
      toast('Added cohort “' + name + '”.');
    };
    if ($('newCohortName')) $('newCohortName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if ($('btnAddCohort')) $('btnAddCohort').click(); } });
    if ($('btnAutoCohort')) $('btnAutoCohort').onclick = function () {
      var keys = cohortCourseList().map(function (r) { return r.key; });
      var out = C.autoGroupCohorts(keys, settings.cohortMap || {});
      if (!out.added) return toast('Nothing to auto-group — every listed course already has a cohort, or the number is not 1xxx–4xxx.');
      if (model) {
        mutate(function () { settings.cohortMap = out.map; persistCohortSettings(); }, { editor: true });
      } else { settings.cohortMap = out.map; persistCohortSettings(); }
      renderCohortSettings();
      if (model) refresh({ editor: true });
      toast('Starter grouping applied to ' + out.added + ' unassigned course' + (out.added === 1 ? '' : 's') + '. Edit any row — this is not an official OSUIT mapping.', { undo: !!model });
    };
    if ($('btnClearCohorts')) $('btnClearCohorts').onclick = function () {
      if (model) mutate(function () { settings.cohortMap = {}; settings.cohortsCleared = true; persistCohortSettings(); }, { editor: true });
      else { settings.cohortMap = {}; settings.cohortsCleared = true; persistCohortSettings(); }
      renderCohortSettings();
      if (model) refresh({ editor: true });
      toast('Cleared all course-to-cohort mappings. Click “Reset to OSUIT 2026–27 degree plan” to load them again.', { undo: !!model });
    };
    if ($('btnResetOsuitCohorts')) $('btnResetOsuitCohorts').onclick = function () {
      if (model) mutate(function () { applyOfficialOsuitPlan(); }, { editor: true });
      else applyOfficialOsuitPlan();
      renderCohortSettings();
      if (model) refresh({ editor: true });
      toast('Loaded the official 2026–27 OSUIT Instrumentation degree-plan cohorts (AAS Semesters 1–5, BT Semesters 6–9). You can still edit any course.', { undo: !!model });
    };
    $('btnSeatReset').onclick = function () { settings.seat = Object.assign({}, C.SEAT_DEFAULTS); saveSettings(); openSettings(); refresh({ editor: true }); toast('Seat-time rules reset.'); };
    $('setDuration').onchange = function (e) { settings.defaultDuration = Math.max(10, +e.target.value || 90); saveSettings(); };
    $('setBuilding').onchange = function (e) { settings.defaultBuilding = e.target.value.trim(); saveSettings(); };
    $('setCampus').onchange = function (e) { settings.defaultCampus = e.target.value.trim(); saveSettings(); };
    $('setSnap').onchange = function (e) { settings.snap = Math.max(0, Math.min(30, +e.target.value || 0)); saveSettings(); };
    document.querySelectorAll('input[name=setTimeFmt]').forEach(function (r) { r.onchange = function () { settings.timeFormat = r.value; saveSettings(); }; });
    $('setDateFmt').onchange = function (e) { settings.dateFormat = e.target.value; saveSettings(); };
    $('setTheme').onchange = function (e) { settings.theme = e.target.value; saveSettings(); applyTheme(); };
    if ($('setAiProvider')) $('setAiProvider').onchange = function (e) {
      settings.aiProvider = e.target.value || 'off';
      settings.aiModel = AI_MODELS[settings.aiProvider] || '';
      fillAiModelControls();
      clearAiMeta();
      aiTestState = { testing: false, error: '' };
      saveSettings();
      renderAiStatus();
    };
    function commitAiModelFromUi() {
      settings.aiModel = readAiModelFromUi();
      setAiModelUi(settings.aiModel);
      clearAiMeta();
      aiTestState = { testing: false, error: '' };
      saveSettings();
      renderAiStatus();
    }
    if ($('setAiModelPreset')) $('setAiModelPreset').onchange = function () {
      var wrap = $('setAiModelCustomWrap');
      if (wrap) wrap.hidden = $('setAiModelPreset').value !== '__custom__';
      if ($('setAiModelPreset').value === '__custom__') {
        if ($('setAiModel')) { $('setAiModel').value = ''; $('setAiModel').focus(); }
        return;
      }
      commitAiModelFromUi();
    };
    if ($('setAiModel')) $('setAiModel').onchange = function () { commitAiModelFromUi(); };
    if ($('setAiKey')) {
      $('setAiKey').onchange = function (e) {
        var k = e.target.value.trim();
        saveAiKey(k);
        clearAiMeta();
        aiTestState = { testing: false, error: '' };
        renderAiStatus();
      };
      $('setAiKey').addEventListener('input', function () {
        if ($('btnAiDisconnect')) $('btnAiDisconnect').hidden = !((($('setAiKey') && $('setAiKey').value) || '').trim() || loadAiKey());
      });
    }
    if ($('btnAiTest')) $('btnAiTest').onclick = testAiConnection;
    if ($('btnAiDisconnect')) $('btnAiDisconnect').onclick = disconnectAi;
    $('btnBackup').onclick = function () {
      var safeSettings = Object.assign({}, settings);
      delete safeSettings.apiKey; delete safeSettings.aiKey; delete safeSettings.aiApiKey; delete safeSettings.aiMeta; delete safeSettings.aiVerified;
      var blob = new Blob([JSON.stringify({ app: 'class-scheduler', version: 2, exportedAt: new Date().toISOString(), model: model, settings: safeSettings, palette: palette }, null, 1)], { type: 'application/json' });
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
          settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
          delete settings.apiKey; delete settings.aiKey; delete settings.aiApiKey; delete settings.aiMeta; delete settings.aiVerified;
          var seededRest = C.seedCohortSettings(settings);
          settings.cohorts = seededRest.cohorts; settings.cohortMap = seededRest.cohortMap; settings.cohortsCleared = seededRest.cohortsCleared;
          settings.cohortStudents = seededRest.cohortStudents || settings.cohortStudents || {};
          if (seededRest._migratedFiberOpticsElective) settings._migratedFiberOpticsElective = true;
          if (!(settings.cohortCap > 0)) settings.cohortCap = C.DEFAULT_COHORT_CAP;
          if (settings.autoTrimOnCount == null) settings.autoTrimOnCount = true;
          settings.instructorRules = C.seedInstructorRules(settings).instructorRules;
          var geminiMig = C.migrateGeminiModel(settings);
          if (geminiMig.changed) {
            settings.aiModel = geminiMig.aiModel;
            if (geminiMig.clearMeta) clearAiMeta();
          }
          saveSettings(); applyTheme();
          if (d.palette && Array.isArray(d.palette.instructors) && Array.isArray(d.palette.rooms)) { palette = d.palette; savePalette(); }
          ui.view = settings.view || 'board'; setModel(d.model); renderAiStatus(); toast('Backup restored.'); closeDrawers();
        } catch (err) { toast('Restore failed: ' + err.message, { err: true }); }
      };
      rd.readAsText(f);
    };
    function armDangerBtn(btn, armedText, action) {
      if (!btn) return;
      var orig = btn.textContent, timer = null;
      btn.onclick = function () {
        if (btn.dataset.armed === '1') {
          clearTimeout(timer); btn.dataset.armed = ''; btn.textContent = orig;
          action(); return;
        }
        btn.dataset.armed = '1'; btn.textContent = armedText;
        clearTimeout(timer);
        timer = setTimeout(function () { btn.dataset.armed = ''; btn.textContent = orig; }, 5000);
      };
    }
    armDangerBtn($('btnClearSchedule'), 'Click again to clear times & rooms', function () {
      if (!model) { toast('No schedule loaded.'); return; }
      mutate(function () { model.rows.forEach(function (r) { setDays(r, []); setTimes(r, null, null); setv(r, 'BUILDING', ''); setv(r, 'ROOM', ''); }); }, { editor: true });
      closeDrawers(); toast('All scheduling cleared.', { undo: true });
    });
    armDangerBtn($('btnClearData'), 'Click again to remove all classes', function () {
      undoStack = []; redoStack = []; model = null; ui.selected = null; ui.armed = null;
      localStorage.removeItem(STORE_KEY);
      closeDrawers(); refresh({ editor: true }); toast('All classes removed.');
    });
    armDangerBtn($('btnResetAll'), 'Click again to reset everything', function () {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('class_scheduler_') === 0) localStorage.removeItem(k); });
      undoStack = []; redoStack = []; model = null; ui.selected = null; ui.armed = null;
      ui.gRoom = ui.gInst = ui.gCampus = ui.gCohort = ui.hInst = ui.gCourse = ui.campus = ui.subject = ui.q = '';
      ui.status = 'unscheduled'; ui.wholeCal = false; ui.hideEmpty = false;
      if ($('search')) $('search').value = '';
      if ($('catalogSearch')) $('catalogSearch').value = '';
      if ($('fCampus')) $('fCampus').value = '';
      if ($('fSubject')) $('fSubject').value = '';
      settings = loadSettings(); palette = loadPalette();
      applyTheme(); ui.view = settings.view || 'board';
      clearAskChat();
      closeDrawers(); refresh({ editor: true }); toast('Everything reset.');
    });
    $('exportForm').addEventListener('submit', function (e) { if (e.submitter && e.submitter.value === 'go') doExport(); });
    $('exCopy').onclick = function (e) { e.preventDefault(); copyForExcel(); };
    $('pasteText').addEventListener('input', pastePreview);
    document.querySelectorAll('input[name=pasteMode]').forEach(function (r) { r.addEventListener('change', pastePreview); });
    $('pasteForm').addEventListener('submit', function (e) { if (e.submitter && e.submitter.value === 'go') applyPaste(); });
  }


  function openRebalance(preferred) {
    if (!model || !model.rows.length) { toast('Load a schedule first.'); return; }
    var people = paletteInstructors(), dlg = $('rebalanceDialog'), original = snapshot(), plan = null;
    if (!dlg) { toast('Rebalance dialog is missing. Reload the page.'); return; }
    $('rbFrom').innerHTML = '<option value="">Balance current faculty</option>' + people.filter(function (p) { return p.n; }).map(function (p) {
      return '<option value="' + esc(p.key) + '">' + esc(instLabel(p)) + '</option>';
    }).join('');
    if (typeof preferred === 'string' && people.some(function (p) { return p.key === preferred && p.n; })) $('rbFrom').value = preferred;
    $('rbApproved').checked = true; $('rbApprovals').value = '';
    var grid = $('rbApprovalGrid'); grid.innerHTML = '';
    var courses = Array.from(new Set(model.rows.map(function (r) { return C.courseName(model, r); }))).sort();
    people.forEach(function (p) {
      var line = document.createElement('label'); line.textContent = instLabel(p) + ' ';
      var sel = document.createElement('select'); sel.multiple = true; sel.size = 3; sel.dataset.faculty = p.key;
      courses.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; sel.appendChild(o); });
      line.appendChild(sel); grid.appendChild(line);
      sel.onchange = function () {
        var a = {};
        grid.querySelectorAll('select').forEach(function (x) { a[x.dataset.faculty] = Array.from(x.selectedOptions).map(function (o) { return o.value; }); });
        $('rbApprovals').value = JSON.stringify(a);
        preview();
      };
    });
    $('rbTarget').value = settings.seat.target;
    function preview() {
      plan = null; $('rbApply').disabled = true;
      var target = Number($('rbTarget').value), travel = Number($('rbTravel').value);
      if (!(target > 0) || !Number.isFinite(travel) || travel < 0) { $('rbResult').textContent = 'Enter valid target and travel minutes.'; return; }
      var approvals = {};
      try {
        var raw = $('rbApprovals').value.trim();
        if (raw) approvals = JSON.parse(raw);
        if (!approvals || typeof approvals !== 'object' || Array.isArray(approvals) || Object.values(approvals).some(function (v) { return !Array.isArray(v) || v.some(function (x) { return typeof x !== 'string'; }); })) throw new Error();
      } catch (e) { $('rbResult').textContent = 'Approvals must be a JSON object mapping last|first to arrays of course codes.'; return; }
      $('rbStrategy').disabled = !$('rbFrom').value;
      var result = Rebalance.plan(JSON.parse(original), people, $('rbFrom').value, settings, { target: target, travel: travel, strategy: $('rbStrategy').value, approvedOnly: $('rbApproved').checked, approvals: approvals });
      if (!result.ok) { $('rbResult').textContent = result.reason; return; }
      plan = result.model;
      var before = C.instructorTotals(JSON.parse(original), { rules: settings.seat }), after = C.instructorTotals(plan, { rules: settings.seat });
      function label(k) { var p = people.find(function (x) { return x.key === k; }); return p ? instLabel(p) : k; }
      $('rbResult').innerHTML = '<p>Assignments only. No sections, times, rooms or enrollments changed.</p>' + result.changes.map(function (x) {
        return '<p>' + esc(x.course) + ' ' + esc(x.crn) + ' · ' + esc(label(x.from)) + ' → ' + esc(label(x.to)) + '</p>';
      }).join('') + '<hr>' + people.map(function (p) {
        if (p.key === $('rbFrom').value) return '';
        var hours = C.hoursOfTotals(after, p.first, p.last);
        return '<p>' + esc(instLabel(p)) + ': ' + fmtH(C.hoursOfTotals(before, p.first, p.last)) + ' → ' + fmtH(hours) + ' h' +
          (Math.abs(hours - target) > 0.01 ? ' (' + fmtH(Math.abs(hours - target)) + ' h ' + (hours < target ? 'below' : 'above') + ' target)' : ' (at target)') + '</p>';
      }).join('') + '<p>Remaining calendar warnings: ' + result.warnings.length + '.</p>' + result.warnings.map(function (w) {
        return '<p>' + esc(w.type) + ' · rows ' + esc(w.a) + ' / ' + esc(w.b) + ' · ' + esc(w.label || '') + '</p>';
      }).join('') + (result.limited ? '<p>Search limit reached; best found plan shown.</p>' : '') + '<p>Verify qualifications, actual meeting days and travel. Use Combine Sections separately after checking capacity.</p>';
      $('rbApply').disabled = !result.changes.length;
    }
    ['rbFrom', 'rbTarget', 'rbTravel', 'rbStrategy', 'rbApproved', 'rbApprovals'].forEach(function (id) { $(id).oninput = preview; });
    $('rbPreview').onclick = preview;
    $('rbApply').onclick = function () {
      if (!plan || snapshot() !== original) { toast('Schedule changed; reopen preview.'); return; }
      var from = $('rbFrom').value;
      if (!mutate(function () {
        model = plan;
        if (from) model.departedInstructors = Array.from(new Set((model.departedInstructors || []).concat(from)));
      }, { editor: true })) return;
      dlg.close();
      toast('Faculty assignments updated.', { undo: true });
    };
    preview();
    dlg.showModal();
  }
  function openDegreePlan() {
    var dialog = $('degreePlanDialog'), select = $('degreeSemester');
    select.innerHTML = '<option value="">All Instrumentation &amp; Automation semesters</option>' +
      C.DEFAULT_COHORTS.map(function (semester) {
        return '<option value="' + esc(semester) + '">' + esc(semester) + '</option>';
      }).join('');
    function render(audit) {
      var courses = C.degreePlanAudit(model, select.value);
      if (!select.value) courses = courses.filter(function (course) { return /^(Semester )/.test(course.semester); });
      var missing = courses.filter(function (course) { return course.status === 'missing'; }).length;
      var needsTime = courses.filter(function (course) { return course.status === 'needsTime'; }).length;
      var audited = audit && model && model.rows.length;
      $('degreeAuditSummary').textContent = !audit ? 'Choose a semester to check its courses against your schedule.' :
        !audited ? 'Load a schedule before checking course coverage.' :
        (select.value ? '' : 'Checking the full sequence. Some courses may belong in another term. ') +
        missing + ' missing · ' + needsTime + ' need a meeting time · ' + (courses.length - missing - needsTime) + ' offered';
      var statuses = {missing: 'Missing', needsTime: 'Needs meeting time', offered: 'Offered'};
      $('degreePlanResults').innerHTML = '<table><thead><tr><th scope="col">Semester</th><th scope="col">Course</th>' +
        (audited ? '<th scope="col">Schedule status</th>' : '') + '</tr></thead><tbody>' +
        courses.map(function (course) {
          return '<tr><td>' + esc(course.semester) + '</td><th scope="row">' + esc(course.key) +
            '<br><span class="muted">' + esc(course.title) + (course.elective ? ' (technical elective)' : '') + '</span></th>' +
            (audited ? '<td>' + statuses[course.status] + '</td>' : '') + '</tr>';
        }).join('') + '</tbody></table>';
    }
    select.onchange = function () { render(false); };
    $('degreeAudit').onclick = function () { render(true); };
    render(false);
    dialog.showModal();
  }

  function openPlanner() {
    var d = document.createElement('dialog');
    d.style.cssText = 'width:min(850px,94vw);max-height:88vh;overflow:auto;padding:24px';
    d.innerHTML = '<h2>Smart planning center</h2><p>1. Import a schedule or try fictional demo data. 2. Review faculty and cohort settings. 3. Preview a plan. 4. Export a backup to share with colleagues.</p><div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" id="plImport">Import</button><button type="button" id="plDemo">Demo</button><button type="button" id="plSettings">Settings</button><button type="button" id="plFaculty">Faculty departure</button><button type="button" id="plBackup">Share backup</button><button type="button" id="plRestore">Open backup</button></div><h3>Schedule health</h3><pre id="plHealth" style="white-space:pre-wrap"></pre><button type="button" id="plGenerate">Compare three timetable plans</button> <label>Travel minutes <input id="plTravel" type="number" min="0" value="60" style="width:75px"></label><p>Plans preserve instructors, rooms, enrollment, evening classes and protected faculty. Only unresolved or conflicting daytime rows are considered. Verify actual meeting days and seat time before publishing.</p><div id="plResults"></div><h3>Compare another semester</h3><input id="plCompare" type="file" accept=".json"><pre id="plDiff" style="white-space:pre-wrap"></pre><button type="button" id="plClose">Close</button>';
    document.body.appendChild(d);
    d.addEventListener('close', function () { d.remove(); });
    function q(id) { return d.querySelector('#' + id); }
    function jump(id) { d.close(); if ($(id)) $(id).click(); }
    [['plImport', 'btnImport'], ['plDemo', 'btnDemo'], ['plSettings', 'btnSettings'], ['plFaculty', 'btnRebalance'], ['plBackup', 'btnBackup'], ['plRestore', 'btnRestore']].forEach(function (pair) {
      q(pair[0]).onclick = function () { jump(pair[1]); };
    });
    q('plClose').onclick = function () { d.close(); };
    var original = snapshot(), config = JSON.stringify(settings);
    if (model) {
      var h = Planner.health(model, settings);
      q('plHealth').textContent = h.sections + ' sections | ' + h.warnings.length + ' warnings | ' + h.pending + ' unscheduled classroom rows | ' + h.missingRooms + ' missing rooms\n' + h.loads.map(function (person) { return person.first + ' ' + person.last + ': ' + person.hours + ' hours'; }).join('\n');
    } else q('plHealth').textContent = 'Import a schedule to begin.';
    q('plGenerate').disabled = !model;
    q('plGenerate').onclick = function () {
      var travel = Number(q('plTravel').value);
      if (!Number.isFinite(travel) || travel < 0) return;
      var out = q('plResults');
      out.replaceChildren();
      Planner.plans(model, settings, travel).forEach(function (plan) {
        var card = document.createElement('section');
        card.style.cssText = 'border:1px solid #888;padding:12px;margin:10px 0';
        var title = document.createElement('h3'); title.textContent = plan.name; card.append(title);
        var detail = document.createElement('p'); detail.textContent = plan.changes.length + ' changes; ' + plan.health.warnings.length + ' remaining warnings; ' + plan.health.pending + ' unscheduled.'; card.append(detail);
        var list = document.createElement('pre'); list.style.whiteSpace = 'pre-wrap';
        list.textContent = plan.changes.map(function (c) {
          return c.course + ' #' + c.id + ': ' + c.before.days.join('') + ' ' + (c.before.b == null ? 'unscheduled' : C.fmt12(c.before.b)) + ' → ' + c.after.days.join('') + ' ' + C.fmt12(c.after.b) + '–' + C.fmt12(c.after.e);
        }).join('\n');
        card.append(list);
        var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Apply this plan'; btn.disabled = !plan.changes.length;
        btn.onclick = function () {
          if (snapshot() !== original || JSON.stringify(settings) !== config) { toast('Schedule or settings changed; reopen planner.'); return; }
          if (!confirm('Apply these ' + plan.changes.length + ' meeting changes?')) return;
          if (!mutate(function () { model = plan.model; }, { editor: true })) return;
          d.close();
          toast('Plan applied.', { undo: true });
        };
        card.append(btn);
        out.append(card);
      });
    };
    q('plCompare').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      f.text().then(function (txt) {
        var data = JSON.parse(txt);
        if (!model || data.app !== 'class-scheduler' || !data.model || !Array.isArray(data.model.rows)) throw new Error();
        q('plDiff').textContent = Planner.compare(data.model, model).map(function (x) { return x.course + ': ' + x.before + ' → ' + x.after + ' sections'; }).join('\n');
      }).catch(function () {
        q('plDiff').textContent = 'Select a valid Class Scheduler backup and load a current schedule first.';
      });
    };
    d.showModal();
  }

  // ---------- init ----------
  function init() {
    applyTheme(); ui.view = 'whiteboard';
    if (typeof XLSX === 'undefined') $('libWarn').hidden = false;
    model = loadModel();
    if (model) { var mx = 0; model.rows.forEach(function (r) { mx = Math.max(mx, r.id); }); model.nextId = Math.max(model.nextId || 0, mx + 1); }
    bind(); $('btnDegreePlan').onclick = openDegreePlan; if ($('btnPlanner')) $('btnPlanner').onclick = openPlanner; if ($('btnRebalance')) $('btnRebalance').onclick = openRebalance; refresh({ editor: true }); refreshAskBadge();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  }
  window.addEventListener('load', function () { if (typeof XLSX === 'undefined') $('libWarn').hidden = false; });
  init();
})();
