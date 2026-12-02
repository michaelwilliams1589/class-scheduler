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
