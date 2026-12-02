(function(root){
'use strict';
const C=typeof module==='object'&&module.exports?require('./core.js'):root.Core;
const clone=x=>JSON.parse(JSON.stringify(x));
const key=(f,l)=>(String(l||'').trim()+'|'+String(f||'').trim()).toLowerCase();
const who=(m,r)=>key(C.get(m,r,'PRIMARY_INSTRUCTOR_FIRST_NAME'),C.get(m,r,'PRIMARY_INSTRUCTOR_LAST_NAME'));
function plan(model,people,from,settings,opts={}){
 const target=Number(opts.target)||15, travel=Number(opts.travel??60), balanced=!from||opts.strategy==='balanced', m=clone(model), candidates=people.filter(p=>p.key!==from), original=new Map(model.rows.map(r=>[r.id,who(model,r)]));
 const groups=new Map(); for(const r of m.rows){const crn=String(C.get(m,r,'COURSE_REFERENCE_NUMBER')||'').trim();const k=crn?who(m,r)+'#'+crn:'row'+r.id;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
 const departing=from?[...groups.values()].filter(g=>who(m,g[0])===from):[]; const movable=[...groups.values()].filter(g=>who(m,g[0])!==from&&!g.some(r=>r.locked||C.isInternshipRow(m,r)||C.isOnlineRow(m,r)||C.isEveningMeeting(m,r)||C.sectionIsProtectedFromTrim(m,r,settings).protected));
 const experience=new Map(candidates.map(p=>[p.key,new Set(model.rows.filter(r=>who(model,r)===p.key).map(r=>C.courseName(model,r)))]));
 function assign(g,p){for(const r of g){C.set(m,r,'PRIMARY_INSTRUCTOR_FIRST_NAME',p.first);C.set(m,r,'PRIMARY_INSTRUCTOR_LAST_NAME',p.last);C.set(m,r,'PRIMARY_INSTRUCTOR_ID',p.id||'');}}
 function allowed(g,p){return g.every(r=>{const course=C.courseName(m,r);if(opts.approvedOnly&&!experience.get(p.key).has(course)&&!(opts.approvals||{})[p.key]?.includes(course))return false;const a=C.meetingOf(m,r);if(C.availabilityConflictN(settings,p.first,p.last,a.b))return false;if(!a.scheduled)return true;return !m.rows.some(s=>{if(g.includes(s)||who(m,s)!==p.key)return false;const b=C.meetingOf(m,s);if(!b.scheduled||!a.days.some(d=>b.days.includes(d))||(a.sd&&a.ed&&b.sd&&b.ed&&(a.ed<b.sd||b.ed<a.sd)))return false;if(C.overlaps(a,b))return true;const ca=String(C.get(m,r,'CAMPUS_DESC')).toLowerCase(),cb=String(C.get(m,s,'CAMPUS_DESC')).toLowerCase();return /tulsa/.test(ca)!==/tulsa/.test(cb)&&/okmulgee|tulsa/.test(ca)&&/okmulgee|tulsa/.test(cb)&&Math.max(a.b-b.e,b.b-a.e)<travel;});});}
 function score(){const totals=C.instructorTotals(m,{rules:settings.seat});return candidates.reduce((s,p)=>s+Math.pow(C.hoursOfTotals(totals,p.first,p.last)-target,2),0)+m.rows.reduce((s,r)=>{const k=who(m,r);return s+(k!==original.get(r.id)?(balanced?1:0)+(experience.get(k)?.has(C.courseName(m,r))?0:4):0);},0);}
 let best=null,bestScore=Infinity,nodes=0;const limit=20000;
 function search(i){if(++nodes>limit)return;if(i===departing.length){const s=score();if(s<bestScore){bestScore=s;best=clone(m);}return;}const g=departing[i],saved=g.map(r=>({...r.v}));for(const p of candidates){if(!allowed(g,p))continue;assign(g,p);search(i+1);g.forEach((r,j)=>{r.v={...saved[j]};});}}
 if(departing.length)search(0);else if(!from)best=clone(m);if(!best)return {ok:false,nodes,limited:nodes>limit,reason:'No complete eligible assignment found. Check meeting days, approved courses and travel constraints.'};
 if(balanced){m.rows=best.rows;for(let pass=0;pass<3;pass++){let improved=false;for(const oldGroup of movable){const g=oldGroup.map(r=>m.rows.find(x=>x.id===r.id));const old=candidates.find(p=>p.key===who(m,g[0]));if(!old)continue;let chosen=old,base=score();const saved=g.map(r=>({...r.v}));for(const p of candidates){if(p.key===old.key||!allowed(g,p))continue;assign(g,p);const s=score();if(s<base){base=s;chosen=p;}g.forEach((r,j)=>{r.v={...saved[j]};});}if(chosen!==old){assign(g,chosen);improved=true;}}if(!improved)break;}best=clone(m);}
 const changes=best.rows.filter(r=>who(best,r)!==original.get(r.id)).map(r=>({id:r.id,course:C.courseName(best,r),crn:C.get(best,r,'COURSE_REFERENCE_NUMBER'),from:original.get(r.id),to:who(best,r)}));
 return {ok:true,model:best,changes,nodes,limited:nodes>limit,warnings:C.findConflicts(best,settings)};
}
const api={plan,key};if(typeof module==='object'&&module.exports)module.exports=api;else root.Rebalance=api;
})(typeof window==='undefined'?globalThis:window);
