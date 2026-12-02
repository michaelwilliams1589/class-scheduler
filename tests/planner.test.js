const assert = require('node:assert/strict');
const C = require('../js/core');
const Planner = require('../js/planner');

const model = C.modelFromAOA([C.HEADERS]);
function add(first, course, start, end) {
  return C.addRow(model, {
    SUBJECT: 'ETDE', COURSE_NUMBER: course, PRIMARY_INSTRUCTOR_FIRST_NAME: first,
    PRIMARY_INSTRUCTOR_LAST_NAME: 'Example', BUILDING: 'SET', ROOM: '10',
    M: 'M', BEGIN_TIME: start, END_TIME: end
  }).row;
}
const carlos = add('Carlos', '2113', '0800', '0850');
add('Pat', '1293', '1000', '1050');
add('Pat', '1343', '1000', '1050');
const settings = { anchors: [540, 600, 660, 720], cohortMap: C.DEFAULT_COHORT_MAP };
assert.deepEqual(new Set(Planner.health(model, settings).warnings.map(w => w.type)),
  new Set(['availability', 'instructor', 'room', 'cohort']));
const before = JSON.stringify(model);
for (const plan of Planner.plans(model, settings)) {
  assert.equal(plan.health.warnings.length, 0);
  assert.ok(C.meetingOf(plan.model, plan.model.rows.find(row => row.id === carlos.id)).b >= 540);
}
assert.equal(JSON.stringify(model), before);
