(function(root){
'use strict';
const C=typeof module==='object'&&module.exports?require('./core.js'):root.Core;
const R=typeof module==='object'&&module.exports?require('./rebalance.js'):root.Rebalance;
function askScheduleDetails(model, q, opts, out) {
 const text = q.toLowerCase().replace(/[’‘]/g, "'");
 const context = opts.askContext || {};
 const dayMatch = text.match(/\b(?:mon(?:days?)?|tue(?:sdays?)?|wed(?:nesdays?)?|thu(?:rsdays?)?|fri(?:days?)?|sat(?:urdays?)?|sun(?:days?)?)\b/);
 const dayCodes = {mon: 'M', tue: 'T', wed: 'W', thu: 'R', fri: 'F', sat: 'S', sun: 'U'};
 const day = dayMatch && dayCodes[dayMatch[0].slice(0, 3)];
 const dayNames = {M: 'Monday', T: 'Tuesday', W: 'Wednesday', R: 'Thursday', F: 'Friday', S: 'Saturday', U: 'Sunday'};
 const followUp = /^(?:what about|how about|and|what if|just|only)\b/.test(text);
 const question = /^(?:please\s+)?(?:show|list|tell|what|when|where|which|who|how|does|is|are|any)\b/.test(text);
 if (/\b(?:do not|don't|never)\s+(?:add|delete|reassign|remove|move|cancel|change|switch|convert)\b/.test(text)) {
  return out('I will leave the schedule as it is. Ask for a timetable, a conflict check, or a preview if you want to compare options.');
 }
 const edit = /\b(?:add|delete|reassign|remove|move|cancel|change|switch|convert|fix|resolve)\b/.test(text);
 if (edit) return null;

 const conflictTypes = [
  ['instructor', /\b(?:instructor|faculty|teacher)\b/],
  ['room', /\b(?:rooms?|classrooms?)\b/],
  ['cohort', /\b(?:cohorts?|students?)\b/],
  ['availability', /\b(?:availability|early starts?)\b/]
 ];
 const conflictType = conflictTypes.find(([, pattern]) => pattern.test(text));
 if ((question && /\b(?:conflicts?|overlaps?|double[- ]book(?:ed|ings?))\b/.test(text)) ||
     (context.kind === 'conflicts' && followUp && (conflictType || day))) {
  const type = conflictType?.[0] || (followUp && context.type) || '';
  const selectedDay = day || (followUp && context.day);
  const byId = new Map(model.rows.map(row => [row.id, row]));
  const warnings = C.findConflicts(model, opts.settings).filter(warning =>
   (!type || warning.type === type) && (!selectedDay || (warning.days || []).includes(selectedDay)));
  const scope = (type ? type + ' ' : '') + 'conflicts' + (selectedDay ? ' on ' + dayNames[selectedDay] : '');
  const names = warning => [...new Set([warning.a, warning.b])].map(id => {
   const row = byId.get(id);
   const section = row && C.sectionSnapshot(model, row);
   return section ? section.course + (section.crn ? ' (CRN ' + section.crn + ')' : ' (section ' + section.id + ')') : 'section ' + id;
  }).join(' and ');
  const details = warnings.slice(0, 8).map(warning => names(warning) + ' — ' + (warning.message || warning.label || warning.type)
   + ((warning.days || []).length ? ' on ' + warning.days.map(d => C.DAY_NAMES[d]).join(', ') : ''));
  return out(warnings.length ? warnings.length + ' ' + scope + ': ' + details.join('; ')
   + (warnings.length > details.length ? '; showing the first ' + details.length : '') + '.'
   : 'I found no ' + scope + '.', { askContext: {kind: 'conflicts', type, day: selectedDay}, count: warnings.length });
 }

 const scheduleQuery = question && /\b(?:schedule|timetable|teaches|teaching|teach|classes|sections|crn|enrollment|enrolled|students)\b/.test(text)
  && !/\b(?:fit|needed|headcount|combine|capacity|workload|teaching load|hours|internship)\b/.test(text);
 const continuing = context.kind === 'sections' && (followUp || context.clarify);
 if (!scheduleQuery && !continuing) return null;

 const instructorHits = C.matchInstructors(q, model, opts.instructors);
 if (instructorHits.length > 1) {
  return out('Which instructor did you mean: ' + instructorHits.map(person => person.label).join(' or ') + '?',
   {askContext: Object.assign({}, context, {kind: 'sections', day: day || context.day, clarify: true})});
 }
 const crnMatch = text.match(/\bcrn\s*#?\s*(\d{4,8})\b/);
 const courseMatch = text.replace(crnMatch?.[0] || '', '').match(/\b([a-z]{2,6})\s*(\d{4}[a-z]?)\b/);
 const titleMatch = !courseMatch && C.matchCourses(q, model).find(hit => hit.score >= 90);
 const enrollment = /\b(?:enrollment|enrolled|how many students)\b/.test(text) || (continuing && context.enrollment);
 const instructor = instructorHits[0] || (continuing && context.instructor) || null;
 const crn = crnMatch ? crnMatch[1] : (continuing && context.crn) || '';
 const course = courseMatch ? C.courseKey(courseMatch[1], courseMatch[2]) : titleMatch?.key || (continuing && context.course) || '';
 if (!instructor && !crn && !course && !(day && scheduleQuery)) return null;
 if (continuing && !day && !instructorHits.length && !crnMatch && !courseMatch && !titleMatch && !enrollment) return null;
 const selectedDay = day || (continuing && context.day);
 const facts = {askContext: {kind: 'sections', instructor, crn, course, day: selectedDay, enrollment}};
 const match = model.rows.filter(row => {
  const meeting = C.meetingOf(model, row);
  return (!instructor || C.instKeysMatch(meeting.instKey, instructor.instKey,
    C.get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), C.get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME')))
   && (!course || C.courseKey(C.get(model, row, 'SUBJECT'), C.get(model, row, 'COURSE_NUMBER')) === course)
   && (!crn || String(C.get(model, row, 'COURSE_REFERENCE_NUMBER')).trim() === crn || row.sourceCrn === crn)
   && (!selectedDay || (meeting.scheduled && meeting.days.includes(selectedDay)));
 }).map(row => C.sectionSnapshot(model, row)).sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.course.localeCompare(b.course));
 const scope = [instructor && instructor.label, course, crn && 'CRN ' + crn, selectedDay && dayNames[selectedDay]].filter(Boolean).join(' · ');
 facts.count = match.length;
 if (!match.length) return out('No matching sections for ' + scope + '.', facts);
 const details = match.slice(0, 10).map(section => {
  const time = section.scheduled ? section.days.map(d => C.DAY_NAMES[d]).join('/') + ' ' + C.fmt12(section.start) + '–' + C.fmt12(section.end) : 'no scheduled meeting time';
  const enrolled = section.actualEnrollment == null ? 'enrollment unavailable' : section.actualEnrollment + ' enrolled';
  const capacity = section.maximumEnrollment == null ? '' : ' / ' + section.maximumEnrollment + ' capacity';
  return [section.course, section.crn ? 'CRN ' + section.crn : section.sourceCrn && 'source CRN ' + section.sourceCrn, section.instructor || 'unassigned', time, section.room,
   enrollment && (enrolled + capacity)].filter(Boolean).join(' · ');
 });
 return out(scope + ': ' + match.length + ' matching meeting ' + (match.length === 1 ? 'row' : 'rows') + '. '
  + details.join('; ') + (match.length > details.length ? '; showing the first ' + details.length : '') + '.', facts);
}

function askRemoval(model, question, opts, out) {
 const text = question.toLowerCase().replace(/[’‘]/g, "'");
 const previous = opts.askContext?.kind === 'remove' ? opts.askContext : null;
 const explicit = /\b(?:delete|remove|drop|take away)\b/.test(text) &&
  (/\b(?:class(?:es)?|sections?|internships?|capstones?|crn)\b/.test(text) || /\b[a-z]{2,6}\s*\d{4}\b/.test(text));
 const selection = text.match(/^\s*(?:(crn|section)\s*#?\s*)?(\d{1,8})[?.!]?\s*$/);
 const anySection = /\b(?:does(?:n't| not) matter (?:which|what)(?: one)?|any one|either one|whichever(?: one)?|you (?:choose|pick))\b/.test(text);
 if (!explicit && !(previous && (selection || anySection))) return null;
 if (/\b(?:don't|do not|never)\s+(?:delete|remove|drop|take away)\b/.test(text)) {
  return out('The schedule will stay as it is.', {localRemoval: true});
 }
 if (/\b(?:reassign|give it to|transfer|from (?:the |an )?instructor)\b/.test(text)) return null;

 const assigned = new Set(model.rows.map(row => {
  const section = C.sectionSnapshot(model, row);
  return (section.last + '|' + section.first).toLowerCase();
 }));
 const findAssigned = value => C.matchInstructors(value, model, opts.instructors).filter(person => assigned.has(person.key));
 const named = findAssigned(text);
 const hits = named.length ? named : findAssigned(text.replace(/\b([a-z]{4,})s\b/g, '$1'));
 const namedCourse = text.match(/\b([a-z]{2,6})\s*(\d{4})\b/);
 const crn = text.match(/\bcrn\s*#?\s*(\d{4,8})\b/)?.[1] ||
  (selection && (selection[1] === 'crn' || (selection[1] == null && selection[2].length >= 5)) ? selection[2] : '');
 const rowId = selection && (selection[1] === 'section' || (!selection[1] && selection[2].length < 4)) ? Number(selection[2]) : null;
 const number = selection && !crn && rowId == null ? selection[2] : '';
 const allRows = model.rows;
 const internship = /\binternships?\b/.test(text);
 const capstone = /\bcapstones?\b/.test(text);
 const scoped = hits.length || namedCourse || crn || internship || capstone;
 const prior = !explicit || !scoped ? previous : null;
 if (!scoped && !prior) {
  return out('Which section should I remove? Reply with its course number or CRN.', {
   localRemoval: true, askContext: {kind: 'remove', rowIds: allRows.map(row => row.id)}
  });
 }
 if (hits.length > 1) return out('Which instructor did you mean: ' + hits.map(person => person.label).join(' or ') + '?',
  {localRemoval: true});
 const candidates = new Map();
 for (const row of allRows) {
  const section = C.sectionSnapshot(model, row);
  const original = section.sourceCrn || section.crn;
  const key = original ? [section.course, C.get(model, row, 'ACADEMIC_PERIOD'), original].join('|') : 'row|' + row.id;
  if (!candidates.has(key)) candidates.set(key, []);
  candidates.get(key).push({row, section});
 }
 const matched = [...candidates.values()].filter(group => {
  if (prior && !group.some(entry => prior.rowIds.includes(entry.row.id))) return false;
  if (rowId != null && !group.some(entry => entry.row.id === rowId)) return false;
  return group.some(({row, section}) => {
   if (hits.length && !hits.some(person => C.instKeysMatch(C.meetingOf(model, row).instKey, person.instKey, section.first, section.last))) return false;
   if (crn && section.crn !== crn && section.sourceCrn !== crn) return false;
   const courseNumber = String(C.get(model, row, 'COURSE_NUMBER'));
   if (number && courseNumber !== number) return false;
   if (namedCourse && namedCourse[1] !== 'crn' && section.course !== C.courseKey(namedCourse[1], namedCourse[2])) return false;
   if (internship && !C.isInternshipRow(model, row)) return false;
   if (capstone && !/\bcapstone\b/i.test(section.title) && courseNumber !== '4112') return false;
   return true;
  });
 });
 const facts = {localRemoval: true, askContext: {kind: 'remove', rowIds: matched.length ?
  matched.flat().map(entry => entry.row.id) : (previous?.rowIds || [])}};
 const label = ({row, section}) => [section.course, section.title, section.instructor,
  section.crn ? 'CRN ' + section.crn : section.sourceCrn ? 'source CRN ' + section.sourceCrn : 'section ' + row.id,
  section.actualEnrollment == null ? '' : section.actualEnrollment + ' enrolled'].filter(Boolean).join(' · ');
 if (!matched.length) return out('I found no matching sections to remove. Check the course number, instructor, or CRN.', facts);
 const removable = matched.filter(group => !group.some(({row}) => row.locked));
 if (matched.length > 1 && !anySection) return out('I found ' + matched.length + ' matching sections. To remove just one, reply with its CRN or section number. ' +
  matched.slice(0, 8).map(group => label(group[0])).join('; ') + '.', facts);
 const group = (anySection ? removable : matched)[0];
 if (!group || group.some(({row}) => row.locked)) return out('The matching section is locked. Unlock it before removing it.', facts);
 const description = label(group[0]);
 const result = out('Review removal of ' + description + (group.length > 1 ? ' and all ' + group.length + ' meeting rows' : '') +
  '. Select Remove this section to confirm. You can undo the removal.', facts);
 result.action = {type: 'remove_whole_section', rowIds: group.map(({row}) => row.id), label: description};
 return result;
}

function askCompoundAssignment(model, question, opts, out) {
 const next = opts.compoundAssignment;
 const parts = next ? null : question.match(/^(.+?)\s+and\s+((?:give|assign|transfer)\b.+)$/i);
 if (!next && (!parts || !/\b(?:give|create|add)\b/i.test(parts[1]))) return null;
 const create = parts && /\b(?:create|add)\b/i.test(parts[1]);
 const facts = {localCompound: true};
 const getCourse = text => C.matchCourses(text, model).find(course => course.score >= 80);
 const getPerson = text => {
  const hits = C.matchInstructors(text, model, opts.instructors);
  if (hits.length) return hits.length === 1 ? hits[0] : null;
  // A one-letter-short first name is safe only when the recipient is unique.
  const fragment = text.match(/\b(?:for|to)\s+([a-z]{4,})[.!?]?$/i)?.[1].toLowerCase();
  if (!fragment) return null;
  const people = [...C.DEFAULT_DEPT_INSTRUCTORS, ...(opts.instructors || []),
   ...model.rows.map(row => C.sectionSnapshot(model, row))];
  const candidates = new Set(people
   .filter(person => person.first?.length === fragment.length + 1 && person.first.toLowerCase().startsWith(fragment))
   .map(person => [person.first, person.last].filter(Boolean).join(' ').toLowerCase()));
  if (candidates.size !== 1) return null;
  const resolved = C.matchInstructors([...candidates][0], model, opts.instructors);
  return resolved.length === 1 ? resolved[0] : null;
 };
 const codeFor = row => C.courseKey(C.get(model, row, 'SUBJECT'), C.get(model, row, 'COURSE_NUMBER'));
 const belongsTo = (row, person) => C.instKeysMatch(C.meetingOf(model, row).instKey, person.instKey,
  C.get(model, row, 'PRIMARY_INSTRUCTOR_FIRST_NAME'), C.get(model, row, 'PRIMARY_INSTRUCTOR_LAST_NAME'));
 const preview = text => C.askSchedule(model, text, {...opts, autoPlace: false, lastAskRowId: null, lastAskSection: null, askHistory: []});

 if (next) {
  const rows = model.rows.filter(row => codeFor(row) === next.course && belongsTo(row, next.from));
  if (!rows.length) return out(next.from.label + ' has no ' + next.course + ' section in the current schedule to give to ' + next.to.label + '.', facts);
  const result = preview('Give one of ' + next.from.label + '’s ' + next.course + ' classes to ' + next.to.label);
  const valid = action => action?.type === 'reassign_section' && rows.some(row => row.id === action.rowId)
   && action.first === next.to.first && action.last === next.to.last;
  if (!valid(result.action)) return out('I couldn’t find an eligible ' + next.course + ' section to move from ' + next.from.label + ' to ' + next.to.label + '.', facts);
  return {...result, autoApply: false, options: result.options.filter(option => valid(option.action)), facts};
 }

 if (!/\b(?:his|her|their)\b/i.test(parts[2])) return null;
 const firstCourse = getCourse(parts[1]), secondCourse = getCourse(parts[2]);
 const firstPerson = getPerson(parts[1]), secondPerson = getPerson(parts[2]);
 if (!firstCourse || !secondCourse || !firstPerson || !secondPerson) {
  return out('I found two changes. Please include the course code and instructor name for each one so I can preview them.', facts);
 }
 facts.nextAssignment = {course: secondCourse.key, from: firstPerson, to: secondPerson};
 const firstRows = model.rows.filter(row => codeFor(row) === firstCourse.key);
 if (!create && firstRows.some(row => belongsTo(row, firstPerson))) {
  return out(firstPerson.label + ' already has a ' + firstCourse.key + ' section. Review the second change when you’re ready.', facts);
 }
 const transferExisting = !create && firstRows.length > 0;
 const result = preview(transferExisting
  ? 'Reassign ' + firstCourse.key + ' to ' + firstPerson.label
  : 'Add ' + firstCourse.key + ' for ' + firstPerson.label);
 const valid = action => action?.first === firstPerson.first && action.last === firstPerson.last &&
  (transferExisting ? action.type === 'reassign_section' && firstRows.some(row => row.id === action.rowId)
   : action.type === 'add_section' && C.courseKey(action.subject, action.number) === firstCourse.key);
 if (!valid(result.action)) return out(result.answer + ' You can still review the second change.', facts);
 return {...result, answer: 'First change: ' + result.answer, autoApply: false,
  options: result.options.filter(option => valid(option.action)), facts};
}

function ask(model,q,opts={}){
 if(!model)return null;
 const s=opts.settings||{}, rules=opts.rules||s.seat||{}, people=opts.instructors||[], rows=model.rows||[], target=Number(rules.target)||15;
 const text=String(q).trim().toLowerCase(), out=(answer,facts={})=>({engine:'offline',intent:'analysis',answer,facts,options:[],action:null,autoApply:false});
 const assignment = askCompoundAssignment(model, String(q).trim(), opts, out);
 if (assignment) return assignment;
 const removal = askRemoval(model, String(q).trim(), opts, out);
 if (removal) return removal;
 const details = askScheduleDetails(model, String(q).trim(), opts, out);
 if (details) return details;
 const totals=C.instructorTotals(model,{rules});
 const label=p=>[p.first,p.last].filter(Boolean).join(' ');
 const hits=C.matchInstructors(q,model,people);
 const load=p=>C.hoursOfTotals(totals,p.first,p.last);
 if(/^(help|what can you do|how do i use this)[?!.]*$/.test(text))return out('Choose a task above or ask: Check schedule health; Show conflicts; Compare faculty workloads; Balance faculty workloads; Compare replacement plans for [full name]; Combine sections with capacity 12; Where can ETDE 2183 fit?; Check seat time; What does Carlos teach on Monday?; Show enrollment for CRN 12345. Review all proposed changes before applying.');
 const balanceRequest = /\b(?:balance|rebalance|optimi[sz]e)\b.*\b(?:workloads?|teaching loads?|current faculty)\b/;
 const targetQuestion = /^(?:(?:what about|how about|try|use|target)\s+)?(\d+(?:\.\d+)?)\s*(?:hours?|h)[?!.]*$/;
 const targetFollowUp = text.match(targetQuestion);
 const priorQuestions = (opts.askHistory || []).filter(turn => turn.role === 'user').map(turn => turn.text.trim().toLowerCase());
 if (priorQuestions[priorQuestions.length - 1] === text) priorQuestions.pop();
 let priorQuestion = priorQuestions.pop() || '';
 while (targetFollowUp && targetQuestion.test(priorQuestion)) {
  priorQuestion = priorQuestions.pop() || '';
 }
 if (balanceRequest.test(text) || (targetFollowUp && balanceRequest.test(priorQuestion))) {
  const number = targetFollowUp || text.match(/(\d+(?:\.\d+)?)\s*(?:hours?|h)\b/);
  const requested = number ? Number(number[1]) : target;
  if (!(requested > 0)) return out('Enter a workload target above zero hours.');
  const plan = R.plan(model, people, '', s, {target: requested, approvedOnly: true});
  const after = C.instructorTotals(plan.model, {rules});
  const loads = people.map(person => {
   const next = C.hoursOfTotals(after, person.first, person.last);
   return label(person) + ': ' + load(person) + ' → ' + next + 'h';
  });
  return out('Target ' + requested + 'h. ' + (plan.changes.length
   ? plan.changes.length + ' meeting rows could be reassigned. '
   : 'No eligible reassignment improved the workload balance. ')
   + loads.join(', ') + '. Open Faculty Rebalance to review and apply a plan.', {target: requested, changes: plan.changes});
 }

 if(/\b(compare replacement plans|faculty departure|instructor leaving)\b/.test(text)){
  if(hits.length!==1)return out('Choose one instructor by full name using the faculty selector above.');
  const from=people.find(p=>label(p).toLowerCase()===label(hits[0]).toLowerCase());if(!from)return out('Choose an assigned instructor.');
  const requested=Number((text.match(/(?:target|around|under)\s+(\d+)\s*(?:hours|h)/)||[])[1])||target;
  const plans=['minimum','balanced'].map(strategy=>{const p=R.plan(model,people,from.key,s,{target:requested,travel:60,strategy,approvedOnly:true});if(!p.ok)return {strategy,ok:false,reason:p.reason};const t=C.instructorTotals(p.model,{rules});return {strategy,ok:true,changes:p.changes.length,warnings:p.warnings.length,loads:people.filter(x=>x.key!==from.key).map(x=>label(x)+': '+C.hoursOfTotals(t,x.first,x.last)+'h')};});
  return out('Target '+requested+'h. '+plans.map(p=>p.strategy+': '+(p.ok?p.changes+' changed meeting rows, '+p.warnings+' remaining warnings; '+p.loads.join(', '):p.reason)).join(' | ')+'. Open the rebalance wizard to review assignments and approve additional qualifications. No changes made.',{plans});
 }

 if(/\b(health|audit|review|diagnose)\b.*\b(schedule|calendar)\b|\bschedule health\b/.test(text)){
  const conflicts = C.findConflicts(model, s);
  const types={};conflicts.forEach(c=>types[c.type]=(types[c.type]||0)+1);
  const seat=C.askSchedule(model,'check seat time',opts);const pending=rows.filter(r=>!C.meetingOf(model,r).scheduled&&!C.isOnlineRow(model,r)&&!C.isInternshipRow(model,r)).length;
  return out(`${rows.length} meeting rows; ${conflicts.length} conflict warnings (${Object.entries(types).map(([k,v])=>k+': '+v).join(', ')||'none'}); ${pending} unscheduled classroom rows. Faculty above ${target} hours: ${Object.values(totals).filter(p=>p.hours>target).map(p=>label(p)+' '+p.hours+'h').join(', ')||'none'}. Seat time: ${seat.answer} Review actual meeting days and room capacities before publishing.`,{types,pending});
 }
 if(/\b(combine|merge|consolidate)\b/.test(text)&&/\b(section|sections|classes|courses)\b/.test(text)){
  const cap=Number((text.match(/\b(?:cap|capacity|limit)\s*(?:of|is|=)?\s*(\d+)/)||[])[1])||12, pairs=[];
  const snaps=rows.filter(r=>!r.locked&&!C.isOnlineRow(model,r)&&!C.isInternshipRow(model,r)&&!C.isEveningMeeting(model,r)&&!C.sectionIsProtectedFromTrim(model,r,s).protected).map(r=>C.sectionSnapshot(model,r));
  for(let i=0;i<snaps.length;i++)for(let j=i+1;j<snaps.length;j++){const a=snaps[i],b=snaps[j];const ra=rows.find(r=>r.id===a.id),rb=rows.find(r=>r.id===b.id);if(String(C.get(model,ra,'CAMPUS_DESC')).trim().toLowerCase()!==String(C.get(model,rb,'CAMPUS_DESC')).trim().toLowerCase())continue;if(a.course!==b.course||!a.scheduled||!b.scheduled||(a.crn&&a.crn===b.crn)||a.actualEnrollment==null||b.actualEnrollment==null||a.actualEnrollment+b.actualEnrollment>cap)continue; pairs.push(`${a.course}: ${a.crn||'row '+a.id} + ${b.crn||'row '+b.id} (${a.actualEnrollment+b.actualEnrollment}/${cap} students)`);}
  return out(pairs.length?'Possible combinations (preview only): '+pairs.slice(0,12).join('; ')+'. Verify campus, room/equipment capacity and student timetable before using Combine Sections.':'No eligible pairs with known enrollment under '+cap+' seats. Missing enrollment is never treated as zero.',{pairs});
 }
 if(/\b(rebalance|redistribute|depart|departure|leaving|leaves|replace)\b/.test(text)&&hits.length===1&&!/\b(crn|section)\b/.test(text)){
  const p=hits[0], from=people.find(x=>x.key===p.key)||people.find(x=>label(x).toLowerCase()===label(p).toLowerCase());if(!from)return out('Select an assigned instructor in Faculty Rebalance.');
  const plan=R.plan(model,people,from.key,s,{target,travel:60,strategy:/minimum|minimal/.test(text)?'minimum':'balanced',approvedOnly:true,approvals:{}});
  if(!plan.ok)return out('No complete assignment found using demonstrated course experience, current times and 60-minute travel allowance. '+plan.reason+' Open Faculty Rebalance to enter approved qualifications or review meeting times.');
  const after=C.instructorTotals(plan.model,{rules});return out('Preview only: '+plan.changes.map(x=>x.course+' '+(x.crn||'')+': '+(people.find(p=>p.key===x.from)?label(people.find(p=>p.key===x.from)):x.from)+' → '+(people.find(p=>p.key===x.to)?label(people.find(p=>p.key===x.to)):x.to)).join('; ')+'. Workloads: '+people.map(p=>label(p)+' '+load(p)+' → '+C.hoursOfTotals(after,p.first,p.last)+'h').join('; ')+'. Remaining warnings: '+plan.warnings.length+'. Open Faculty Rebalance to review and apply. Qualifications require confirmation.',{changes:plan.changes});
 }
 if(/\b(overload|overloaded|underloaded|workload comparison|compare faculty)\b/.test(text)&&! /\b(move|add|assign|remove)\b/.test(text))return out('Teaching load target: '+target+'h. '+people.map(p=>label(p)+': '+load(p)+'h ('+(load(p)>target?'over by '+(load(p)-target):load(p)<target?'under by '+(target-load(p)):'at target')+')').join('; ')+'. Internship responsibility follows Settings.');
 return null;
}
const api={ask};if(typeof module==='object'&&module.exports)module.exports=api;else root.OfflinePlus=api;
})(typeof window==='undefined'?globalThis:window);
