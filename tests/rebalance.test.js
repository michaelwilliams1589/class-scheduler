const assert=require('assert'), C=require('../js/core'), R=require('../js/rebalance');
const people=['Riley','Alice','Bob','Carlos'].map(first=>({first,last:first,key:R.key(first,first)}));
function fixture(){let m=C.modelFromAOA([C.HEADERS]);function row(i,first,course,start,end,campus='Okmulgee'){let r={id:i,v:{}};m.rows.push(r);for(const [k,v] of Object.entries({SUBJECT:'ETDE',COURSE_NUMBER:course,PRIMARY_INSTRUCTOR_FIRST_NAME:first,PRIMARY_INSTRUCTOR_LAST_NAME:first,COURSE_REFERENCE_NUMBER:String(i),BEGIN_TIME:start,END_TIME:end,M:'M',CAMPUS_DESC:campus,MAXIMUM_ENROLLMENT:12,ACTUAL_ENROLLMENT:5}))C.set(m,r,k,v);}row(1,'Riley','2133','0800','0900');row(2,'Alice','2133','1000','1100');row(3,'Bob','2223','0800','0900');return m;}
let m=fixture(), original=JSON.stringify(m), opts={approvedOnly:true}, p=R.plan(m,people,people[0].key,{},opts);assert(p.ok);assert.equal(p.changes[0].to,people[1].key);assert.equal(JSON.stringify(m),original);assert.equal(p.model.rows.length,3);assert.equal(C.get(p.model,p.model.rows[0],'ACTUAL_ENROLLMENT'),5);
assert(!R.plan(m,people.filter(x=>x.first!=='Alice'),people[0].key,{},opts).ok);
let b=R.plan(m,people,people[0].key,{}, {strategy:'balanced'});assert(b.ok);assert(!b.model.rows.some(r=>C.get(b.model,r,'PRIMARY_INSTRUCTOR_FIRST_NAME')==='Riley'));
C.set(m,m.rows[1],'CAMPUS_DESC','Tulsa');C.set(m,m.rows[1],'BEGIN_TIME','0930');assert(!R.plan(m,people,people[0].key,{},opts).ok);assert(R.plan(m,people,people[0].key,{}, {...opts,travel:30}).ok);
console.log('Rebalance tests passed: eligibility, preservation, blocked assignment, balanced mode, travel threshold');


const currentFaculty = fixture();
currentFaculty.nextId = 4;
for (const i of [1, 2, 3]) {
  const row = C.addRow(currentFaculty, {
    SUBJECT: 'ETDE', COURSE_NUMBER: '2133', COURSE_REFERENCE_NUMBER: String(10 + i),
    PRIMARY_INSTRUCTOR_FIRST_NAME: 'Riley', PRIMARY_INSTRUCTOR_LAST_NAME: 'Riley',
    M: 'M', BEGIN_TIME: String(1100 + i * 100), END_TIME: String(1200 + i * 100)
  }).row;
  if (i === 3) row.locked = true;
}
const beforeBalance = JSON.stringify(currentFaculty);
const balance = R.plan(currentFaculty, people, '', {}, { approvedOnly: true, target: 15 });
assert(balance.ok);
assert(balance.changes.length > 0);
assert(balance.changes.every(change => change.to === people[1].key && change.crn !== '13'));
assert.equal(JSON.stringify(currentFaculty), beforeBalance);
console.log('Current-faculty balancing passes with locked sections and qualification checks.');
