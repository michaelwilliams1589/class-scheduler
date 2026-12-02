const assert=require('assert'), C=require('../js/core'), O=require('../js/offline-plus');
const m=C.modelFromAOA([C.HEADERS.slice()]); const opts={settings:{},instructors:[{first:'Riley',last:'Patel',key:'patel|riley'}]};
const before=JSON.stringify(m);
assert.match(O.ask(m,'Audit schedule health',opts).answer,/0 conflict warnings/);
assert.match(O.ask(m,'Compare faculty workloads',opts).answer,/under by 15/);
assert.match(O.ask(m,'Combine sections with capacity 12',opts).answer,/No eligible pairs/);
assert.match(O.ask(m,'Rebalance Riley Patel',opts).answer,/No complete assignment/);
assert.equal(O.ask(m,'Where can Fiber Optics fit?',opts),null);
assert.equal(JSON.stringify(m),before);console.log('6 offline assistant checks passed');
assert.match(O.ask(m,'What can you do?',opts).answer,/Choose a task/);
assert.match(O.ask(m,'Compare replacement plans',opts).answer,/Choose one instructor/);
assert.equal(O.ask(m,'Compare replacement plans for Riley Patel',opts).facts.plans.length,2);
assert.match(O.ask(m,'Compare replacement plans for Riley Patel target 12 hours',opts).answer,/Target 12h/);
assert.equal(JSON.stringify(m),before);console.log('5 guided assistant checks passed');

const balanceQuestion = 'Can you balance faculty workloads?';
assert.equal(O.ask(m, balanceQuestion, opts).facts.target, 15);
assert.equal(O.ask(m, 'How about 12 hours?', {
  ...opts, askHistory: [
    {role: 'user', text: balanceQuestion},
    {role: 'assistant', text: 'Target 15h.'},
    {role: 'user', text: 'How about 12 hours?'}
  ]
}).facts.target, 12);
assert.equal(O.ask(m, 'How about 12 hours?', opts), null);
console.log('Offline workload planning and contextual follow-up checks passed.');

const calendar = C.modelFromAOA([[...C.HEADERS, 'ACTUAL_ENROLLMENT']]);
const ada = { PRIMARY_INSTRUCTOR_FIRST_NAME: 'Ada', PRIMARY_INSTRUCTOR_LAST_NAME: 'Example',
  PRIMARY_INSTRUCTOR_ID: 'SYNTHETIC-1', SUBJECT: 'DEMO', BUILDING: 'SET', ROOM: '101',
  BEGIN_TIME: '1000', END_TIME: '1100' };
C.addRow(calendar, {...ada, COURSE_NUMBER: '1001', COURSE_REFERENCE_NUMBER: '12345',
  M: 'M', ACTUAL_ENROLLMENT: 0, MAXIMUM_ENROLLMENT: 12});
C.addRow(calendar, {...ada, COURSE_NUMBER: '1002', COURSE_REFERENCE_NUMBER: '12346', T: 'T'});
C.addRow(calendar, {...ada, COURSE_NUMBER: '1003', COURSE_REFERENCE_NUMBER: '12347', T: 'T'});
const monday = O.ask(calendar, 'What does Ada teach on Monday?');
assert.equal(monday.facts.count, 1);
assert.match(monday.answer, /DEMO 1001/);
const tuesday = O.ask(calendar, 'What about Tuesday?', {askContext: monday.facts.askContext});
assert.equal(tuesday.facts.count, 2);
assert.doesNotMatch(tuesday.answer, /DEMO 1001/);
assert.match(O.ask(calendar, 'Show enrollment for CRN 12345').answer, /0 enrolled \/ 12 capacity/);
assert.match(O.ask(calendar, 'Show enrollment for CRN 12346').answer, /enrollment unavailable/);
const roomConflict = O.ask(calendar, 'Any classroom conflicts on Tuesday?');
assert.equal(roomConflict.facts.count, 1);
assert.match(roomConflict.answer, /12346.*12347/);
assert.equal(O.ask(calendar, 'What about Monday?', {askContext: roomConflict.facts.askContext}).facts.count, 0);
assert.equal(O.ask(calendar, "Don't move Ada's class").action, null);
assert.equal(O.ask(calendar, 'Why is the sky blue?'), null);
console.log('Offline schedule details, real enrollment checks, and scoped conflict follow-ups passed.');

const internships = C.modelFromAOA([C.HEADERS]);
const internship = (crn, first = 'Amanda', course = '4112') => C.addRow(internships, {
  SUBJECT: 'ETDE', COURSE_NUMBER: course, COURSE_REFERENCE_NUMBER: crn,
  PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: 'Example',
  TITLE_SHORT_DESC: 'Instrumentation Internship', SCHEDULE_DESC: 'Internship'
}).row;
const firstInternship = internship('90001');
const secondMeeting = internship('90001');
internship('90002');
internship('90003', 'Pat');
const originalInternships = JSON.stringify(internships);
let removal = O.ask(internships, 'I need to take away one of Amandas internship classes');
assert.match(removal.answer, /2 matching sections/);
assert.equal(removal.action, null);
removal = O.ask(internships, 'I just need to delete one whole class', {askContext: removal.facts.askContext});
assert.match(removal.answer, /2 matching sections/);
removal = O.ask(internships, 'delete one of Amandas capstone classes', {askContext: removal.facts.askContext});
removal = O.ask(internships, '4112', {askContext: removal.facts.askContext});
assert.match(removal.answer, /90001.*90002/);
assert.doesNotMatch(removal.answer, /90003/);
removal = O.ask(internships, '90001', {askContext: removal.facts.askContext});
assert.deepEqual(removal.action.rowIds, [firstInternship.id, secondMeeting.id]);
assert.equal(removal.autoApply, false);
assert.equal(JSON.stringify(internships), originalInternships);
secondMeeting.locked = true;
assert.equal(O.ask(internships, 'Delete CRN 90001').action, null);
console.log('Whole-section removal conversation and locked meeting checks passed.');

const choices = O.ask(internships, 'please remove one of Amandas ETDE 4112 classes');
const removalContext = {askContext: choices.facts.askContext};
const delegated = O.ask(internships, 'does not matter which one', removalContext);
assert.deepEqual(delegated.action.rowIds, [internships.rows[2].id]);
assert.equal(delegated.autoApply, false);
const bareSection = O.ask(internships, String(internships.rows[2].id), removalContext);
assert.deepEqual(bareSection.action.rowIds, [internships.rows[2].id]);
assert.deepEqual(O.ask(internships, 'please remove one of Amandas ETDE 4112 classes, does not matter which one').action.rowIds, [internships.rows[2].id]);
const fiber = C.askSchedule(C.modelFromAOA([C.HEADERS]), 'I need to add a fiber optic class to amandas schedule for the tech elective', {autoPlace: false});
assert.equal(fiber.action?.first, 'Amanda');
assert.equal(fiber.action?.number, '2183');
console.log('Delegated removal, bare section numbers and possessive instructor requests passed.');

const swapSchedule = C.modelFromAOA([C.HEADERS]);
const devices = C.addRow(swapSchedule, {SUBJECT: 'ETDE', COURSE_NUMBER: '1363',
  PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum',
  M: 'M', BEGIN_TIME: '1000', END_TIME: '1100'}).row;
const compoundQuestion = 'I need to give Amanda one Fiber Optic class and Give Carlos one of her Electronic Devices and Standard classes';
const initialSwap = JSON.stringify(swapSchedule);
const firstChange = O.ask(swapSchedule, compoundQuestion);
assert.equal(firstChange.action?.type, 'add_section');
assert.equal(firstChange.action.number, '2183');
assert.equal(firstChange.action.first, 'Amanda');
assert.equal(firstChange.autoApply, false);
const transfer = {compoundAssignment: firstChange.facts.nextAssignment};
const secondChange = O.ask(swapSchedule, '', transfer);
assert.equal(secondChange.action?.type, 'reassign_section');
assert.equal(secondChange.action.rowId, devices.id);
assert.equal(secondChange.action.first, 'Carlos');
assert.equal(secondChange.autoApply, false);
assert.equal(JSON.stringify(swapSchedule), initialSwap);
C.set(swapSchedule, devices, 'BEGIN_TIME', '0800');
C.set(swapSchedule, devices, 'END_TIME', '0900');
const earlyTransfer = O.ask(swapSchedule, '', transfer);
assert.ok(!earlyTransfer.action || C.askActionConflicts(earlyTransfer.action) ||
  earlyTransfer.action.begin >= 540);
assert.ok((earlyTransfer.options || []).every(option => option.action.begin >= 540));
C.removeRow(swapSchedule, devices.id);
assert.match(O.ask(swapSchedule, '', transfer).answer, /has no ETDE 1363 section/);
console.log('Compound schedule request previews both named assignments in order.');

const createAndTransfer = C.modelFromAOA([C.HEADERS]);
const newSource = C.addRow(createAndTransfer, {SUBJECT: 'ETDE', COURSE_NUMBER: '1363',
  PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum',
  M: 'M', BEGIN_TIME: '1000', END_TIME: '1100'}).row;
C.addRow(createAndTransfer, {SUBJECT: 'ETDE', COURSE_NUMBER: '2183',
  PRIMARY_INSTRUCTOR_FIRST_NAME: 'Amanda', PRIMARY_INSTRUCTOR_LAST_NAME: 'Cullum'});
const reportedRequest = 'I need create one fiber optic class for amand and give one of her electronic devices and standards classes to darrel';
const creation = O.ask(createAndTransfer, reportedRequest);
assert.equal(creation.action?.type, 'add_section');
assert.equal(creation.action.first, 'Amanda');
assert.equal(creation.action.number, '2183');
const darrelTransfer = O.ask(createAndTransfer, '', {compoundAssignment: creation.facts.nextAssignment});
assert.equal(darrelTransfer.action?.rowId, newSource.id);
assert.equal(darrelTransfer.action.first, 'Darrel');
assert.equal(darrelTransfer.autoApply, false);
assert.equal(O.ask(createAndTransfer, reportedRequest, {
  instructors: [{first: 'Amanda', last: 'Example'}]
}).action, null);
