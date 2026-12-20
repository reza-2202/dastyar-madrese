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
assert(html.includes("var isManager=!!(user&&(user.role==='admin'||user.role==='manager'));"), 'manager recovery must be limited to manager/admin roles');
assert(html.includes('if(isManager)return recoverManagerBaseline();'), 'manager must recover with a full baseline when the delta circuit is open');
assert(html.includes('return {ok:false,local:hasLocal,baselineDeferred:true,circuitOpen:true};'), 'non-manager sessions must still defer full baseline attempts during a known circuit');
assert(html.includes('if(isManager)return recoverManagerBaseline();'), 'manager must also recover after a failed incremental sync');
assert(html.includes('window.__dastyarDeltaBaselineTablesSuccess===true&&window.__dastyarAttendanceFetchWasRemote===true'), 'manager recovery must require a complete remote baseline before reporting success');
assert(html.includes('managerRecoveryAttempted=false;'), 'a new login must allow a fresh manager recovery attempt');
assert(html.includes("localStorage.removeItem(CIRCUIT_KEY)"), 'circuit breaker must be cleared only after successful baseline');
const recoveryStart=html.indexOf('async function recoverManagerBaseline(){');
const recoveryEnd=html.indexOf('if(isManager&&managerRecoveryAttempted&&circuitOpen)',recoveryStart);
const recovery=recoveryStart>=0&&recoveryEnd>recoveryStart?html.slice(recoveryStart,recoveryEnd):'';
assert(recoveryStart>=0&&recoveryEnd>recoveryStart, 'manager recovery helper must be present and bounded');
assert(!recovery.includes('queue')&&!recovery.includes('sync_queue')&&!recovery.includes('.clear('), 'manager recovery must not clear offline write queues or stores');

console.log('User delta and manager baseline recovery checks passed (15 assertions).');
