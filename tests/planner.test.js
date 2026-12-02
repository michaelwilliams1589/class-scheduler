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

const degreeSchedule = C.modelFromAOA([C.HEADERS]);
C.addRow(degreeSchedule, {SUBJECT: 'ETDE', COURSE_NUMBER: '1293',
  M: 'M', BEGIN_TIME: '1000', END_TIME: '1100'});
C.addRow(degreeSchedule, {SUBJECT: 'ETDE', COURSE_NUMBER: '1343'});
C.addRow(degreeSchedule, {SUBJECT: 'ETDE', COURSE_NUMBER: '4112', SCHEDULE_DESC: 'Internship'});
const degreeBefore = JSON.stringify(degreeSchedule);
assert.deepEqual(C.degreePlanAudit(degreeSchedule, 'Semester 2 (AAS)').map(course => [course.key, course.status]),
  [['ETDE 1293', 'offered'], ['ETDE 1343', 'needsTime'], ['ETDE 2253', 'missing']]);
assert.equal(C.degreePlanAudit(degreeSchedule, 'Semester 9 (BT)')[0].status, 'offered');
assert.ok(C.degreePlanAudit(null, 'Semester 5 (AAS)').some(course => course.key === 'ETDE 2183' && course.elective));
assert.equal(JSON.stringify(degreeSchedule), degreeBefore);

const trimSchedule = C.modelFromAOA([C.HEADERS]);
const makeMeeting = (crn, first = 'Pat', last = 'Example') => C.addRow(trimSchedule, {
  SUBJECT: 'ETDE', COURSE_NUMBER: '1293', COURSE_REFERENCE_NUMBER: crn,
  PRIMARY_INSTRUCTOR_FIRST_NAME: first, PRIMARY_INSTRUCTOR_LAST_NAME: last,
  M: 'M', BEGIN_TIME: '1000', END_TIME: '1100'
}).row;
makeMeeting('90001');
makeMeeting('90001').locked = true;
makeMeeting('90002');
makeMeeting('90002', 'Carlos', 'Ize');
const removable = makeMeeting('90003');
const trimSettings = {cohortMap: C.DEFAULT_COHORT_MAP, cohortStudents: {'Semester 2 (AAS)': 0}};
const trim = C.planCohortSync(trimSchedule, trimSettings);
assert.deepEqual(trim.remove.map(section => section.id), [removable.id]);
assert.equal(trim.skippedProtected.length, 2);
C.applyCohortSync(trimSchedule, trim, {settings: trimSettings});
assert.equal(trimSchedule.rows.length, 4);
