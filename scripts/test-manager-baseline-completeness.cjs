'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const helper = fs.readFileSync('manager-first-device-hydration.js', 'utf8');

assert(html.includes("var managerBaselineVersion='session-bound-delta-token-v2-complete-baseline';"),
  'existing manager devices must run one new complete baseline after the previous partial-baseline policy');
assert(html.includes("localStorage.getItem('dastyar_full_school_snapshot_valid_v2')!=='1'"),
  'login must not treat a legacy v1 snapshot marker as proof of a complete school snapshot');
assert(!html.includes('dastyar_full_school_snapshot_valid_v1'),
  'legacy v1 snapshot marker must no longer authorize manager local-only startup');
assert(html.includes('results.length===11&&results.every(function(r){return !!(r&&!r.error&&Array.isArray(r.data));})'),
  'manager snapshot validity must require every core table to be fetched successfully');
assert(html.includes('window.__dastyarDeltaBaselineTablesSuccess===true'),
  'manager snapshot validity must require all baseline table checks');
assert(html.includes("if(fullManagerSnapshotSaved){try{localStorage.setItem('dastyar_full_school_snapshot_valid_v2','1');}catch(e){}window.__dastyarLocalSnapshotCompleteCore=true;}"),
  'complete marker and in-memory completeness state must follow durable snapshot save');
assert(html.includes("if(fullManagerSnapshotSaved){try{localStorage.setItem('dastyar_full_school_snapshot_valid_v2','1');}catch(e){}window.__dastyarLocalSnapshotCompleteCore=true;}"),
  'manager completeness state must be updated only after the authoritative full snapshot is durably saved');

assert(helper.includes("var STAGE_KEY='dastyar_manager_initial_hydration_v2';"),
  'new baseline must use a fresh staging generation');
assert(helper.includes("x.version===2&&x.owner===currentOwner()"),
  'resumable staging must reject stale generation metadata');
assert(helper.includes("var bootstrap=localStorage.getItem('dastyar_full_school_snapshot_valid_v2')!=='1';"),
  'legacy marker must force one complete paged bootstrap');
assert(helper.includes("var out=source&&typeof source==='object'?Object.assign({},source):{};"),
  'staged snapshot updates must preserve unrelated cached datasets');
assert(helper.indexOf('await global.DastyarOffline.saveSnapshot(finalSnapshot)') <
       helper.indexOf("localStorage.setItem('dastyar_full_school_snapshot_valid_v2','1')"),
  'complete marker must follow final durable snapshot write');

const coreKeys = ['users','classes','students','attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance'];
assert(html.includes('window.__dastyarLocalSnapshotCompleteCore=managerCoreSnapshotKeys.every(function(k){return Array.isArray(snap&&snap[k]);});'),
  'a manager snapshot missing any core table must not be trusted for delta-only startup');
assert(html.includes("var managerSnapshotComplete=!!(window.__dastyarLocalSnapshotCompleteCore===true&&localStorage.getItem('dastyar_full_school_snapshot_valid_v2')==='1');"),
  'manager local startup must require both all core snapshot arrays and the durable-complete marker');
assert(html.includes('localStorage.getItem(managerBaselineKey)!==managerBaselineVersion||!managerSnapshotComplete'),
  'an incomplete local snapshot must trigger a full manager baseline even when the baseline version key exists');
assert(html.includes('Number(window.__dastyarManagerBaselineRetryCount||0)<1'),
  'a transient manager baseline failure must receive at most one automatic retry per page session');
assert(html.includes('window.__dastyarManagerBaselineRetryPending=true;') && html.includes('},15000);'),
  'a transient baseline failure must retry after a short cooldown without requiring site-data deletion');
assert(html.includes('baselineQuotaFailure') && html.includes('if(!navigator.onLine){window.__dastyarManagerBaselineAttempted=false;}'),
  'automatic baseline retry must avoid quota/rate-limit failures and allow a later online reconnect retry');
assert(html.includes('bootstrap=20261223-self-recovery-v126'),
  'manager hydration helper must use a fresh cache-busting version');
assert(helper.includes('await global.DastyarOffline.saveSnapshot(finalSnapshot);global.__dastyarLocalSnapshotCompleteCore=true;'),
  'the in-memory complete flag must be set only after the final IndexedDB snapshot write resolves');
assert(coreKeys.length === 11, 'test must cover all 11 manager core tables');
for (const table of ['sa_users','sa_classes','sa_students','sa_attendance','sa_scores','sa_competencies','sa_activities','sa_evaluations','sa_discipline','sa_finance','sa_student_guidance']) {
  assert(helper.includes("['"+table+"'"), 'first-device baseline must include '+table);
}

const sw = fs.readFileSync('sw.js', 'utf8');
assert(sw.includes('dastyar-shell-v128-20261223-manager-attendance-delta-authoritative'),
  'service worker must publish the new shell version');

assert(html.includes('__dastyarRecordNetworkRead') && html.includes('__dastyarNetworkReadTrace'), 'read-only request tracing must capture actual REST table requests in memory');
assert(html.includes("phase:String(global.__dastyarLoadTracePhase||'background')"), 'request trace must identify manager baseline, delta, local, and background phases');
assert(html.includes('ردیابی درخواست‌های شبکه در ۱۰ دقیقه اخیر') && html.includes('آخرین ۲۰ درخواست'), 'manager diagnostic must expose recent request metadata');
assert(html.includes("prefix=endpointUrl.pathname.replace(/\\/$/,'')+'/rest/v1/'"), 'trace must be restricted to Supabase REST table endpoints');
assert(html.includes('dastyarBuildLocalDiagnosticReport') && html.includes('dastyarCopyLocalDiagnosticReport'),
  'manager must have an on-device local diagnostic report and copy action');
assert(html.includes('var pending=await Promise.resolve(q&&q.pending);queueCount=Array.isArray(pending)?pending.length:null;'),
  'diagnostic must await the existing read-only queue inspection before reporting its count');
assert(html.includes('window.__dastyarLocalSnapshotCompleteCore===true') &&
       html.includes('dastyar_sync_cursor_scope_v1') &&
       html.includes('dastyar_full_school_snapshot_valid_v2'),
  'diagnostic must report core snapshot, durable baseline marker, and scoped delta cursor status');
console.log('PASS complete manager baseline marker, resumable v2 staging, snapshot field preservation, and all 11 core tables');
