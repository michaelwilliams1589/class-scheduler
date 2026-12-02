import assert from 'node:assert/strict';
const [debugEndpoint, ...editions] = process.argv.slice(2);
assert.ok(debugEndpoint && editions.length, 'Pass a Chromium debugging endpoint and one or more app URLs.');
const tabs = await (await fetch(new URL('/json/list', debugEndpoint))).json();
const tab = tabs.find(candidate => candidate.type === 'page' && candidate.url === 'about:blank');
assert.ok(tab, 'Start test Chromium with an about:blank tab and a temporary profile.');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const requests = new Map();
ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data);
  if (!msg.id) return;
  const request = requests.get(msg.id);
  requests.delete(msg.id);
  if (msg.error) request.reject(msg.error);
  else request.resolve(msg.result);
};
function command(method, params = {}) {
  const next = ++id;
  return new Promise((resolve, reject) => {
    requests.set(next, {resolve, reject});
    ws.send(JSON.stringify({id: next, method, params}));
  });
}
async function evaluate(expression) {
  const result = await command('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
  assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function loaded(method, params) {
  const event = new Promise(resolve => {
    function receive({data}) {
      if (JSON.parse(data).method !== 'Page.loadEventFired') return;
      ws.removeEventListener('message', receive);
      resolve();
    }
    ws.addEventListener('message', receive);
  });
  const result = await command(method, params);
  assert.equal(result.errorText, undefined);
  await event;
}
const click = id => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
const current = "JSON.parse(localStorage.getItem('class_scheduler_state_v1'))";
const courseNumbers = current + ".rows.map(row=>row.v.COURSE_NUMBER)";
try {
  await command('Page.enable');
  await command('Network.enable');
  await command('Network.setBlockedURLs', {urls: ['https://*']});
  await command('Emulation.setDeviceMetricsOverride', {width: 768,height: 1024,deviceScaleFactor: 1,mobile: true});
  await command('Emulation.setTouchEmulationEnabled', {enabled: true});
  for (const url of editions) {
    await loaded('Page.navigate', {url});
    assert.match(await evaluate("document.querySelector('.ver-tag').textContent"), /v33/);
    assert.equal(await evaluate('XLSX.version'), '0.20.3');
    assert.equal(await evaluate("document.querySelector('#viewWhiteboard').hidden"), false);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('#btnAsk')).display"), 'none');
    await click('wbMoreTools');
    assert.notEqual(await evaluate("getComputedStyle(document.querySelector('#btnAsk')).display"), 'none');
    const scheduleBeforeEstimate = await evaluate(current);
    await click('btnInternshipCalc');
    const estimate = "document.querySelector('#icResult').textContent";
    assert.match(await evaluate(estimate), /positive whole number/);
    async function setEstimateInput(id, value) {
      await evaluate(`{ const input = document.getElementById(${JSON.stringify(id)});
        input[typeof ${JSON.stringify(value)} === 'boolean' ? 'checked' : 'value'] = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('input', {bubbles: true})); }`);
    }
    await setEstimateInput('icEnrollment', '12');
    assert.match(await evaluate(estimate), /Estimated load: 3 hours/);
    await setEstimateInput('icExcess', true);
    await setEstimateInput('icSiteVisit', true);
    await setEstimateInput('icEnrollment', '45');
    assert.match(await evaluate(estimate), /Estimated load: 10 hours.*more than 45/);
    await setEstimateInput('icEnrollment', '46');
    assert.match(await evaluate(estimate), /Estimated load: 11 hours/);
    await setEstimateInput('icCourse', '12');
    assert.match(await evaluate(estimate), /Estimated load: 11 hours.*more than 60/);
    await setEstimateInput('icEnrollment', '61');
    assert.match(await evaluate(estimate), /Estimated load: 14 hours/);
    await setEstimateInput('icCapacity', '25');
    assert.match(await evaluate(estimate), /Open 3 sections.*1 × 21 students.*2 × 20 students.*Estimated load: 14 hours.*13 base/);
    await setEstimateInput('icSiteVisit', false);
    await setEstimateInput('icEnrollment', '50');
    assert.match(await evaluate(estimate), /Open 2 sections.*2 × 25 students.*Estimated load: 10 hours/);
    await setEstimateInput('icCapacity', '0');
    assert.match(await evaluate(estimate), /maximum students per section/);
    await setEstimateInput('icCapacity', '');
    await setEstimateInput('icEnrollment', '0');
    assert.match(await evaluate(estimate), /positive whole number/);
    await setEstimateInput('icEnrollment', '4.5');
    assert.match(await evaluate(estimate), /positive whole number/);
    await evaluate("document.querySelector('#internshipCalcDialog button').click()");
    assert.equal(await evaluate("document.querySelector('#internshipCalcDialog').open"), false);
    assert.deepEqual(await evaluate(current), scheduleBeforeEstimate);
    await click('wbMoreTools');
    await click('wbCalendar');
    const beforePaste = await evaluate(current + '?.fileName');
    await click('welcomePaste');
    await evaluate(`window.rows = [
      ['SUBJECT','COURSE_NUMBER','CAMPUS_DESC','PRIMARY_INSTRUCTOR_FIRST_NAME','PRIMARY_INSTRUCTOR_LAST_NAME','BEGIN_TIME','END_TIME','M'],
      ['DEMO','1001','Tulsa','Pat','Example','1000','1050','M'],
      ['DEMO','1002','Okmulgee','Tadd','Schowengerdt','1000','1050','M'],
      ['DEMO','1003','Okmulgee','Pat','Example','1000','1050','M']];
      const box = document.querySelector('#pasteText');
      box.value = rows.map(row=>row.join('\\t')).join('\\n');
      box.dispatchEvent(new Event('input')); undefined`);
    assert.match(await evaluate("document.querySelector('#pastePreview').textContent"), /skipped 1 Tulsa.*Tadd Schowengerdt/);
    await click('pasteGo');
    assert.deepEqual(await evaluate(courseNumbers), ['1003']);
    await click('btnUndo');
    assert.equal(await evaluate(current + '?.fileName'), beforePaste);
    await evaluate(`rows[3][1] = '1004'; rows[3][5] = '0845'; rows[3][6] = '0935';
      const workbook = XLSX.utils.book_new();
      const columns = rows[0];
      const full = [Core.HEADERS, ...rows.slice(1).map(row => Core.HEADERS.map(header => row[columns.indexOf(header)] || ''))];
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(full), 'Schedule');
      window.confirm = () => true;
      const upload = new DataTransfer();
      upload.items.add(new File([XLSX.write(workbook,{type:'array',bookType:'xlsx'})], 'fixture.xlsx'));
      const input = document.querySelector('#fileInput');
      input.files = upload.files;
      input.dispatchEvent(new Event('change')); undefined`);
    await evaluate(`new Promise((resolve,reject)=>{
      let attempts = 50;
      const timer = setInterval(()=>{
        if (JSON.parse(localStorage.getItem('class_scheduler_state_v1'))?.fileName === 'fixture.xlsx') { clearInterval(timer); resolve(); }
        else if (!--attempts) { clearInterval(timer); reject(new Error('File import timed out')); }
      }, 50);
    })`);
    assert.deepEqual(await evaluate(courseNumbers), ['1004']);
    await evaluate(`{
      const carlos = [...document.querySelectorAll('#instPills .pill-d')].find(node => node.textContent.includes('Carlos'));
      const card = document.querySelector('[draggable=true][data-id]');
      carlos.click();
      card.click();
    }`);
    assert.match(await evaluate("document.querySelector('#toasts').textContent"), /Carlos can only start/);
    assert.equal(await evaluate(current + '.rows[0].v.PRIMARY_INSTRUCTOR_FIRST_NAME'), 'Pat');
    await evaluate(`{
      const card = document.querySelector('.cell [draggable=true][data-id]');
      const target = document.querySelector('.cell[data-day="M"][data-slot="555"]');
      const dataTransfer = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', {bubbles: true, dataTransfer}));
      target.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer}));
    }`);
    assert.equal(await evaluate(current + '.rows[0].v.BEGIN_TIME'), '0915');
    await click('btnExport');
    assert.equal(await evaluate("document.querySelector('#exportDialog').open"), true);
    await evaluate("window.exported = null; XLSX.writeFile = (workbook) => { exported = workbook; }; undefined");
    await click('exGo');
    assert.deepEqual(await evaluate("XLSX.utils.sheet_to_json(exported.Sheets[exported.SheetNames[0]],{header:1})[0].slice(0,5)"), ['COLLEGE','ACADEMIC_PERIOD','COURSE_REFERENCE_NUMBER','SUBJECT','COURSE_NUMBER']);
    await command('Emulation.setDeviceMetricsOverride', {width: 375, height: 420, deviceScaleFactor: 1, mobile: true});
    await click('btnAsk');
    const visible = `(() => {
      const input = document.querySelector('#askInput');
      const rect = input.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight &&
        document.elementFromPoint(rect.left + 10, rect.top + 10) === input;
    })()`;
    assert.equal(await evaluate(visible), true);
    assert.equal(await evaluate("document.querySelector('#askExamples').open"), false);
    await evaluate("document.querySelector('#askInput').focus()");
    await command('Input.insertText', {text: 'What does Pat teach on Monday?'});
    await click('askSend');
    assert.match(await evaluate("document.querySelector('#askLog .ask-msg:last-child').textContent"), /Pat Example.*Monday/);
    await command('Input.insertText', {text: 'What about Tuesday?'});
    await command('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    await command('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    assert.match(await evaluate("document.querySelector('#askLog .ask-msg:last-child').textContent"), /Tuesday/);
    await click('askOpenAiSettings');
    assert.equal(await evaluate("document.querySelector('#askGeminiSetup').open"), true);
    const link = await evaluate("document.querySelector('#askAiMount .ai-setup a').href");
    assert.equal(link, 'https://aistudio.google.com/app/apikey');
    assert.equal(await evaluate(visible), true);
    assert.equal(await evaluate("new Promise(resolve => setTimeout(() => resolve(document.querySelector('#askOpenAiSettings').getAttribute('aria-expanded')), 30))"), 'true');
    await click('askOpenAiSettings');
    assert.equal(await evaluate("document.querySelector('#askGeminiSetup').open"), false);
    await command('Emulation.setDeviceMetricsOverride', {width: 768, height: 1024, deviceScaleFactor: 1, mobile: true});
    const beforePreview = await evaluate(current + '.rows.length');
    await evaluate("document.querySelector('#askInput').value = 'Add a Circuits I class'; document.querySelector('#askForm').requestSubmit()");
    assert.equal(await evaluate(current + '.rows.length'), beforePreview);
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-apply]').click()");
    assert.equal(await evaluate(current + '.rows.length'), beforePreview + 1);
    for (const question of ['When can Carlos work?', 'can you give it to Matthew']) {
      await evaluate(`document.querySelector('#askInput').value = ${JSON.stringify(question)}; document.querySelector('#askForm').requestSubmit()`);
    }
    assert.equal(await evaluate(current + ".rows.some(row=>row.v.PRIMARY_INSTRUCTOR_FIRST_NAME==='Matthew')"), false);
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-apply]').click()");
    for (const question of ['What does Pat teach on Monday?', 'What about Tuesday?']) {
      await evaluate(`document.querySelector('#askInput').value = ${JSON.stringify(question)}; document.querySelector('#askForm').requestSubmit()`);
    }
    assert.match(await evaluate("document.querySelector('#askLog .ask-msg:last-child').textContent"), /Tuesday/);
    assert.equal(await evaluate("document.querySelector('#askUseCloud').checked"), false);
    for (const question of ['Can you balance faculty workloads?', 'How about 12 hours?']) {
      await evaluate(`document.querySelector('#askInput').value = ${JSON.stringify(question)}; document.querySelector('#askForm').requestSubmit()`);
    }
    const log = await evaluate("document.querySelector('#askLog').textContent");
    assert.match(log, /9:00 AM/);
    assert.match(log, /Matthew/);
    assert.match(log, /Target 12h/);
    assert.equal(await evaluate(current + ".rows.some(row=>row.v.PRIMARY_INSTRUCTOR_FIRST_NAME==='Matthew')"), true);
    const beforeSwap = await evaluate(current + '.rows.length');
    await evaluate("document.querySelector('#askAutoPlace').checked = true; document.querySelector('#askInput').value = 'Add a Fiber Optics class'; document.querySelector('#askForm').requestSubmit()");
    assert.equal(await evaluate(current + '.rows.length'), beforeSwap + 1);
    const selected = await evaluate("document.querySelector('#askLog .ask-msg:last-child')._askOptions[0].action");
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-place]').click()");
    assert.equal(await evaluate(current + '.rows.length'), beforeSwap + 1);
    assert.equal(await evaluate(current + '.rows.at(-1).v.BEGIN_TIME'), selected.beginHHMM);
    await loaded('Page.reload', {ignoreCache: true});
    assert.equal(await evaluate("document.querySelector('#viewWhiteboard').hidden"), false);
    await click('wbCalendar');
    assert.ok((await evaluate(courseNumbers)).includes('1004'));
    await click('btnRebalance');
    assert.equal(await evaluate("document.querySelector('#rbFrom').value"), '');
    assert.match(await evaluate("document.querySelector('#rbResult').textContent"), /target/);
    await evaluate(`{
      const schedule = ${current};
      for (const crn of ['90001', '90001', '90002']) {
        Core.addRow(schedule, {SUBJECT: 'ETDE', COURSE_NUMBER: '4112', COURSE_REFERENCE_NUMBER: crn,
          PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum',
          TITLE_SHORT_DESC: 'Synthetic Internship', SCHEDULE_DESC: 'Internship'});
      }
      schedule.rows = schedule.rows.filter(row => row.v.COURSE_NUMBER !== '2183');
      Core.addRow(schedule, {SUBJECT: 'ETDE', COURSE_NUMBER: '1363', TITLE_SHORT_DESC: 'Electronic Devices & Standards',
        PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum',
        M: 'M', BEGIN_TIME: '1030', END_TIME: '1130'});
      window.addEventListener('beforeunload', event => {
        event.stopImmediatePropagation();
        localStorage.setItem('class_scheduler_state_v1', JSON.stringify(schedule));
      }, {capture: true, once: true});
    }`);
    await loaded('Page.reload', {ignoreCache: true});
    assert.equal(await evaluate("document.querySelector('#viewWhiteboard').hidden"), false);
    await click('wbCalendar');
    await click('btnAsk');
    await evaluate("document.querySelector('#statusSeg [data-status=unscheduled]').click()");
    await evaluate("const search = document.querySelector('#search'); search.value = 'Fiber Optics'; search.dispatchEvent(new Event('input'))");
    await evaluate("const catalog = document.querySelector('#catalogSearch'); catalog.value = 'Fibre Optics'; catalog.dispatchEvent(new Event('input'))");
    assert.equal(await evaluate("Boolean(document.querySelector('#catalogPills [data-pk=\"ETDE 2183\"]'))"), true);
    const compoundQuestion = 'I need create one fiber optic class for amand and give one of her electronic devices and standards classes to darrel';
    const beforeCompound = await evaluate(current);
    await evaluate(`document.querySelector('#askInput').value = ${JSON.stringify(compoundQuestion)}; document.querySelector('#askForm').requestSubmit()`);
    assert.deepEqual(await evaluate(current), beforeCompound);
    assert.match(await evaluate("document.querySelector('#askLog .ask-msg:last-child').textContent"), /First change:.*2183.*Amanda/);
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-apply]').click()");
    assert.equal(await evaluate(current + ".rows.find(row => row.v.COURSE_NUMBER === '2183').v.PRIMARY_INSTRUCTOR_FIRST_NAME"), 'Amanda');
    assert.equal(await evaluate("document.querySelector('#statusSeg .on').dataset.status"), 'all');
    assert.match(await evaluate("document.querySelector('#sectionList').textContent"), /ETDE 2183.*Fiber Optic Fundamentals/);
    await evaluate("document.querySelector('#statusSeg [data-status=unscheduled]').click()");
    await evaluate("const labelSearch = document.querySelector('#search'); labelSearch.value = 'ETDE 2183 — Fiber Optic Fundamentals'; labelSearch.dispatchEvent(new Event('input'))");
    assert.equal(await evaluate("Boolean(document.querySelector('[data-show-matching-classes]'))"), true);
    await evaluate("document.querySelector('[data-show-matching-classes]').click()");
    assert.match(await evaluate("document.querySelector('#sectionList').textContent"), /ETDE 2183.*Fiber Optic Fundamentals/);

    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-next-assignment]').click()");
    assert.equal(await evaluate(current + ".rows.find(row => row.v.COURSE_NUMBER === '1363').v.PRIMARY_INSTRUCTOR_FIRST_NAME"), 'Amanda');
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-apply]').click()");
    assert.equal(await evaluate(current + ".rows.find(row => row.v.COURSE_NUMBER === '1363').v.PRIMARY_INSTRUCTOR_FIRST_NAME"), 'Darrel');
    const countBeforeRemoval = await evaluate(current + '.rows.length');
    for (const question of ['I need to take away one of Amandas internship classes',
      'I just need to delete one whole class', 'delete one of Amandas capstone classes', '4112', '90001']) {
      await evaluate(`document.querySelector('#askInput').value = ${JSON.stringify(question)}; document.querySelector('#askForm').requestSubmit()`);
    }
    assert.equal(await evaluate(current + '.rows.length'), countBeforeRemoval);
    assert.equal(await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-apply]').textContent"), 'Remove this section');
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-apply]').click()");
    assert.equal(await evaluate(current + '.rows.length'), countBeforeRemoval - 2);
    assert.equal(await evaluate(current + ".rows.filter(row => row.v.COURSE_REFERENCE_NUMBER === '90002').length"), 1);
    await evaluate("document.querySelector('#askLog .ask-msg:last-child [data-ask-undo]').click()");
    assert.equal(await evaluate(current + '.rows.length'), countBeforeRemoval);
    const scheduleBeforeAudit = await evaluate(current);
    await click('askClose');
    await click('btnDegreePlan');
    assert.equal(await evaluate("document.querySelector('#degreePlanDialog').open"), true);
    assert.match(await evaluate("document.querySelector('#degreePlanResults').textContent"), /ETDE 2183.*technical elective/);
    await evaluate("const semester = document.querySelector('#degreeSemester'); semester.value = 'Semester 2 (AAS)'; semester.dispatchEvent(new Event('change'))");
    await click('degreeAudit');
    assert.match(await evaluate("document.querySelector('#degreeAuditSummary').textContent"), /3 missing/);
    assert.doesNotMatch(await evaluate("document.querySelector('#degreePlanResults').textContent"), /ETDE 4112/);
    assert.deepEqual(await evaluate(current), scheduleBeforeAudit);
    await evaluate("document.querySelector('#degreePlanDialog').close()");
    await command('Emulation.setDeviceMetricsOverride', {width: 375, height: 500, deviceScaleFactor: 1, mobile: true});
    await click('btnSidebar');
    assert.equal(await evaluate(`(async () => {
      const sidebar = document.querySelector('#sidebar');
      const trays = [...sidebar.querySelectorAll('details')];
      for (const tray of trays) tray.open = true;
      document.querySelector('#statusSeg [data-status="all"]').click();
      await new Promise(resolve => setTimeout(resolve, 250));
      const list = document.querySelector('#sectionList');
      const card = list.lastElementChild;
      if (!card || sidebar.scrollHeight <= sidebar.clientHeight) return false;
      sidebar.scrollTop = sidebar.scrollHeight;
      const cardBox = card.getBoundingClientRect();
      const sidebarBox = sidebar.getBoundingClientRect();
      return trays.every(tray => tray.scrollHeight <= tray.clientHeight + 1) &&
        list.scrollHeight <= list.clientHeight + 1 &&
        cardBox.top >= sidebarBox.top && cardBox.bottom <= sidebarBox.bottom;
    })()`), true);
    await click('btnWhiteboard');
    assert.equal(await evaluate("document.querySelector('#viewWhiteboard').hidden"), false);
    assert.match(await evaluate("document.querySelector('#wbSections').textContent"), /Semester 5.*Fiber Optic/);
    await evaluate("document.querySelector('#hoursStrip [data-hinst=\"cullum|amanda\"]').click()");
    assert.equal(await evaluate("document.querySelector('#wbFilterInstructor').value"), 'cullum|amanda');
    assert.match(await evaluate("document.querySelector('#wbSections').textContent"), /Amanda Cullum/);
    assert.doesNotMatch(await evaluate("document.querySelector('#wbSections').textContent"), /Darrel Cunningham|Carlos Ize/);
    await evaluate("const filter = document.querySelector('#wbFilterInstructor'); filter.value = ''; filter.dispatchEvent(new Event('change'))");
    assert.match(await evaluate("document.querySelector('#wbSections').textContent"), /Darrel Cunningham/);

    await evaluate("const wbSearch = document.querySelector('#wbSearch'); wbSearch.value = 'Fiber Optics'; wbSearch.dispatchEvent(new Event('input'))");
    assert.match(await evaluate("document.querySelector('#wbSections').textContent"), /ETDE 2183.*1 section/);
    assert.doesNotMatch(await evaluate("document.querySelector('#wbSections').textContent"), /ETDE 1363/);
    await evaluate("document.querySelector('[data-whiteboard-add-course]').click()");
    assert.match(await evaluate("document.querySelector('#wbCourse').value"), /^ETDE 2183/);
    await click('wbCancel');
    await evaluate("document.querySelector('#wbSearch').value = ''; document.querySelector('#wbSearch').dispatchEvent(new Event('input'))");

    await click('wbAdd');
    assert.equal(await evaluate("document.querySelector('#wbCourse').tagName"), 'SELECT');
    assert.ok(await evaluate("document.querySelector('#whiteboardEdit').scrollHeight > document.querySelector('#whiteboardEdit').clientHeight"));

    await evaluate(`{
      document.querySelector('#wbCourse').value = 'ETDE 2183 Fiber Optic Fundamentals';
      document.querySelector('#wbDays').value = 'M';
      document.querySelector('#wbStart').value = '08:00';
      document.querySelector('#wbInstructor').value = 'ize|carlos';
      document.querySelector('#wbForm').requestSubmit();
    }`);
    assert.match(await evaluate("document.querySelector('#wbError').textContent"), /9:00 AM/);
    assert.equal(await evaluate("document.querySelector('#whiteboardEdit').open"), true);
    await evaluate("document.querySelector('#wbInstructor').value = ''");
    await evaluate(`{
      const days = document.querySelector('#wbDays');
      days.value = 'MWF';
      days.dispatchEvent(new Event('change'));
      const anchors = document.querySelector('#wbAnchor');
      anchors.selectedIndex = 1;
      anchors.dispatchEvent(new Event('change'));
    }`);
    const fullEnd = await evaluate("document.querySelector('#wbEnd').value");
    assert.match(fullEnd, /^\d\d:\d\d$/);
    assert.match(await evaluate("document.querySelector('#wbSeatTime').textContent"), /Seat time met/);
    await evaluate(`{
      const percent = document.querySelector('#wbPercent');
      percent.value = '50';
      percent.dispatchEvent(new Event('input'));
    }`);
    assert.ok(await evaluate("document.querySelector('#wbEnd').value") < fullEnd);
    assert.match(await evaluate("document.querySelector('#wbSeatTime').textContent"), /Seat time met/);

    await evaluate(`{
      const course = document.querySelector('#wbCourse');
      course.value = 'custom';
      course.dispatchEvent(new Event('change'));
      document.querySelector('#wbCustomCourse').value = 'DEMO 7773 Whiteboard fixture';
      document.querySelector('#wbDays').value = 'M';
      document.querySelector('#wbStart').value = '17:10';
      document.querySelector('#wbEnd').value = '18:00';
      document.querySelector('#wbEnd').dispatchEvent(new Event('input'));
      document.querySelector('#wbForm').requestSubmit();
    }`);
    assert.equal(await evaluate("document.querySelector('#whiteboardEdit').open"), false);
    assert.equal(await evaluate(current + ".ext.f2f[JSON.parse(localStorage.getItem('class_scheduler_state_v1')).rows.find(row => row.v.COURSE_NUMBER === '7773').id]"), 50);
    const whiteboardId = await evaluate(current + ".rows.find(row => row.v.COURSE_NUMBER === '7773').id");
    await evaluate(`document.querySelector('[data-whiteboard-row="${whiteboardId}"]').click()`);
    await evaluate("document.querySelector('#wbDays').value = 'T'; document.querySelector('#wbForm').requestSubmit()");
    assert.equal(await evaluate(current + ".rows.find(row => row.v.COURSE_NUMBER === '7773').v.T"), 'T');
    await click('wbCalendar');
    assert.equal(await evaluate(`Boolean(document.querySelector('#boardWrap [data-id="${whiteboardId}"]'))`), true);
    await evaluate("document.querySelector('#boardWrap [data-calendar-add]').click()");
    assert.equal(await evaluate("document.querySelector('#whiteboardEdit').open"), true);
    assert.ok(await evaluate("document.querySelector('#wbDays').value"));
    assert.match(await evaluate("document.querySelector('#wbStart').value"), /^\d\d:\d\d$/);
    await click('wbCancel');
    await click('btnWhiteboard');
    const previousWorkbook = await evaluate(current);
    await evaluate(`{
      const book = XLSX.utils.book_new();
      const row = (code, title, crn) => Core.HEADERS.map(header => ({
        SUBJECT: code === '4112' ? 'ETDE' : 'DEMO', COURSE_NUMBER: code, TITLE_SHORT_DESC: title,
        PRIMARY_INSTRUCTOR_FIRST_NAME: code === '4112' ? 'Pat' : '',
        PRIMARY_INSTRUCTOR_LAST_NAME: code === '4112' ? 'Example' : '',
        PERCENTAGE_OF_RESPONSIBILITY: code === '4112' ? '50' : '',
        COURSE_REFERENCE_NUMBER: crn, M: 'M', BEGIN_TIME: '1000', END_TIME: '1050'
      })[header] || '');
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Notes'], ['Planning draft']]), 'Notes');
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([Core.HEADERS, row('8103', 'First sheet', '90011')]), 'First term');
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([Core.HEADERS, row('8203', 'Second sheet', '90012'), row('4112', 'Internship', '90013')]), 'Second term');
      const transfer = new DataTransfer();
      transfer.items.add(new File([XLSX.write(book, {type: 'array', bookType: 'xlsx'})], 'whiteboard-fixture.xlsx'));
      const input = document.querySelector('#wbExcelInput');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change'));
    }`);
    await evaluate(`new Promise((resolve, reject) => {
      let attempts = 50;
      const timer = setInterval(() => {
        if (document.querySelector('#wbExcelDialog').open) { clearInterval(timer); resolve(); }
        else if (!--attempts) { clearInterval(timer); reject(new Error('Worksheet chooser timed out')); }
      }, 25);
    })`);
    assert.deepEqual(await evaluate("[...document.querySelector('#wbExcelSheet').options].map(option => option.textContent)"),
      ['Choose worksheet', 'First term', 'Second term']);
    await evaluate("window.confirm = () => true; document.querySelector('#wbExcelSheet').value = '1'; document.querySelector('#wbExcelForm').requestSubmit()");
    assert.equal(await evaluate(current + '.sheetName'), 'Second term');
    assert.equal(await evaluate(current + '.rows.length'), 2);
    assert.match(await evaluate("document.querySelector('#wbSections').textContent"), /8203.*4112|4112.*8203/);
    const internshipBefore = await evaluate(current + ".rows[1]");
    await evaluate(`document.querySelector('[data-whiteboard-row="${internshipBefore.id}"]').click()`);
    assert.equal(await evaluate("document.querySelector('#wbInternshipLoadField').hidden"), false);
    assert.match(await evaluate("document.querySelector('#hoursStrip').textContent"), /Pat Example\s*1.5/);
    await evaluate(`{
      const input = document.querySelector('#wbInternshipEnrollment');
      input.value = '21';
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }`);
    assert.equal(await evaluate("document.querySelector('#wbInternshipLoad').value"), '5');
    assert.match(await evaluate("document.querySelector('#wbInternshipLoadPreview').textContent"), /Pat Example receives 2.5 teaching-load hours at 50%/);
    assert.deepEqual(await evaluate(current + ".rows[1]"), internshipBefore);
    await evaluate("document.querySelector('#wbForm').requestSubmit()");
    assert.equal(await evaluate("document.querySelector('#whiteboardEdit').open"), false);
    assert.equal(await evaluate(current + ".rows[1].internshipLoadHours"), 5);
    assert.equal(await evaluate(current + ".rows[1].internshipWorkloadEnrollment"), 21);
    assert.equal(await evaluate("Core.instructorTotals(" + current + ")['example|pat'].hours"), 2.5);
    assert.match(await evaluate("document.querySelector('#hoursStrip').textContent"), /Pat Example\s*2.5/);
    await evaluate(`document.querySelector('[data-whiteboard-row="${internshipBefore.id}"]').click()`);
    assert.equal(await evaluate("document.querySelector('#wbInternshipEnrollment').value"), '21');
    await click('wbCancel');
    assert.equal(await evaluate(current + '.rows[0].v.COURSE_REFERENCE_NUMBER'), '90012');
    await click('btnUndo');
    assert.deepEqual(await evaluate(current + ".rows[1]"), internshipBefore);
    await click('btnRedo');
    assert.equal(await evaluate(current + ".rows[1].internshipLoadHours"), 5);
    await click('btnUndo');
    await click('btnUndo');
    assert.deepEqual(await evaluate(current), previousWorkbook);
    console.log('Passed tablet-sized Chromium checks for ' + url + ': paste, undo, drag/drop, Carlos availability, Excel import/export, offline Ask follow-up, setup link, reload, rebalance.');
  }
} finally {
  ws.close();
}
