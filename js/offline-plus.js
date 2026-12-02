(function(root){
'use strict';
const C=typeof module==='object'&&module.exports?require('./core.js'):root.Core;
const R=typeof module==='object'&&module.exports?require('./rebalance.js'):root.Rebalance;
function ask(model,q,opts={}){
 if(!model)return null;
 const s=opts.settings||{}, rules=opts.rules||s.seat||{}, people=opts.instructors||[], rows=model.rows||[], target=Number(rules.target)||15;
 const text=String(q).trim().toLowerCase(), out=(answer,facts={})=>({engine:'offline',intent:'analysis',answer,facts,options:[],action:null,autoApply:false});
 const totals=C.instructorTotals(model,{rules}), conflicts=C.findConflicts(model,s);
 const label=p=>[p.first,p.last].filter(Boolean).join(' ');
 const hits=C.matchInstructors(q,model,people);
 const load=p=>C.hoursOfTotals(totals,p.first,p.last);
 if(/^(help|what can you do|how do i use this)[?!.]*$/.test(text))return out('Choose a task above or ask: Check schedule health; Show conflicts; Compare faculty workloads; Balance faculty workloads; Compare replacement plans for [full name]; Combine sections with capacity 12; Where can ETDE 2183 fit?; Check seat time. Review all proposed changes before applying.');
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
  const types={};conflicts.forEach(c=>types[c.type]=(types[c.type]||0)+1);
  const seat=C.askSchedule(model,'check seat time',opts);const pending=rows.filter(r=>!C.meetingOf(model,r).scheduled&&!C.isOnlineRow(model,r)&&!C.isInternshipRow(model,r)).length;
  return out(`${rows.length} meeting rows; ${conflicts.length} conflict warnings (${Object.entries(types).map(([k,v])=>k+': '+v).join(', ')||'none'}); ${pending} unscheduled classroom rows. Faculty above ${target} hours: ${Object.values(totals).filter(p=>p.hours>target).map(p=>label(p)+' '+p.hours+'h').join(', ')||'none'}. Seat time: ${seat.answer} Review actual meeting days and room capacities before publishing.`,{types,pending});
 }
 if(/\b(combine|merge|consolidate)\b/.test(text)&&/\b(section|sections|classes|courses)\b/.test(text)){
  const cap=Number((text.match(/\b(?:cap|capacity|limit)\s*(?:of|is|=)?\s*(\d+)/)||[])[1])||12, pairs=[];
  const snaps=rows.filter(r=>!C.isOnlineRow(model,r)&&!C.isInternshipRow(model,r)&&!C.isEveningMeeting(model,r)&&!C.sectionIsProtectedFromTrim(model,r,s).protected).map(r=>C.sectionSnapshot(model,r));
  for(let i=0;i<snaps.length;i++)for(let j=i+1;j<snaps.length;j++){const a=snaps[i],b=snaps[j];const ra=rows.find(r=>r.id===a.id),rb=rows.find(r=>r.id===b.id);if(String(C.get(model,ra,'CAMPUS_DESC')).trim().toLowerCase()!==String(C.get(model,rb,'CAMPUS_DESC')).trim().toLowerCase())continue;if(a.course!==b.course||!a.scheduled||!b.scheduled||(a.crn&&a.crn===b.crn)||a.actualEnrollment==null||b.actualEnrollment==null||a.actualEnrollment+b.actualEnrollment>cap)continue; pairs.push(`${a.course}: ${a.crn||'row '+a.id} + ${b.crn||'row '+b.id} (${a.actualEnrollment+b.actualEnrollment}/${cap} students)`);}
  return out(pairs.length?'Possible combinations (preview only): '+pairs.slice(0,12).join('; ')+'. Verify campus, room/equipment capacity and student timetable before using Combine Sections.':'No eligible pairs with known enrollment under '+cap+' seats. Missing enrollment is never treated as zero.',{pairs});
 }
 if(/\b(rebalance|redistribute|depart|departure|leaving|leaves|replace|remove)\b/.test(text)&&hits.length===1&&!/\b(crn|section)\b/.test(text)){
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
