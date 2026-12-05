'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');

assert(html.includes('var originalEnsureUsers=window.ensureUsersFromServer;'), 'original user loader must be preserved as initial-baseline fallback');
const wrapperStart=html.indexOf("if(typeof originalEnsureUsers==='function')window.ensureUsersFromServer=async function(){");
assert(wrapperStart>=0, 'delta-aware user loader wrapper must be installed');
const wrapper=html.slice(wrapperStart,html.indexOf('};',wrapperStart)+2);
assert(wrapper.includes('window.__dastyarDeltaBaselinePending||circuitOpen||serverLocalOnly'), 'user reads must pause during baseline/server restrictions');
assert(wrapper.includes('window.__dastyarDeltaSyncReady'), 'ready users must use Delta Sync');
assert(wrapper.includes('window.__dastyarDeltaSyncNow()'), 'user updates must use the authorized change feed');
assert(wrapper.includes('return originalEnsureUsers.apply(this,arguments)'), 'first baseline fallback must remain available');

assert(!html.includes('if(!cursorPresent&&hasLocal&&window.__dastyarIsDeltaCircuitOpen'), 'circuit guard must also protect devices without a local snapshot');
assert(html.includes('if(!cursorPresent&&window.__dastyarIsDeltaCircuitOpen&&window.__dastyarIsDeltaCircuitOpen())return {ok:false,local:hasLocal,baselineDeferred:true,circuitOpen:true};'), 'a known 402 circuit must defer repeated full baseline attempts without discarding local state');

console.log('User delta and baseline circuit egress checks passed (8 assertions).');
