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
