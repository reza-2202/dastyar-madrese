'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');

assert(html.includes("var studentPhotoSessionToken='',studentPhotoSessionTokenContext='';"), 'sync token must carry a session identity');
assert(html.includes('studentPhotoSessionTokenContext===context'), 'a cached token may only be reused by its issuing user/session');
assert(html.includes('currentStudentPhotoSessionContext()!==issuedFor'), 'late token responses from a previous session must be discarded');
assert(html.includes("studentPhotoSessionToken='';studentPhotoSessionTokenContext='';window.__dastyarManagerBaselineAttempted=false;"), 'logout must invalidate the previous token and manager baseline state');
assert(html.includes("var originalLogin=window.doLogin;\nif(typeof originalLogin==='function')window.doLogin=async function(){\n // هر ورود، حتی با همان نام کاربری، نشست توکن قبلی و وضعیت baseline نشست قبل را بی‌اعتبار می‌کند.\n studentPhotoSessionToken='';studentPhotoSessionTokenContext='';\n if(deltaRetryTimer){clearTimeout(deltaRetryTimer);deltaRetryTimer=null;deltaRetryContextKey='';}\n deltaRetryAttempts=0;\n window.__dastyarManagerBaselineAttempted=false;window.__dastyarDeltaSyncReady=false;window.__dastyarDeltaBaselinePending=false;"), 'a new login must invalidate the previous token, cancel retry timers, and reset manager baseline state');
assert(html.includes('async function applyDeltaPage(events,isCurrent){'), 'delta application must accept a session-current guard');
assert(html.includes("if(isCurrent&&!isCurrent())throw new Error('__DASTYAR_STALE_SESSION__');"), 'late row fetches must not mutate the new session cache');
assert(html.includes('function deltaSessionContextKey(){return currentStudentPhotoSessionContext();}'), 'delta synchronization must use the current session identity');
assert(html.includes("var managerBaselineVersion='session-bound-delta-token-v2-complete-baseline';"), 'manager cache must be reconciled once after the token-scope repair');
assert(html.includes('if(isManager&&(localStorage.getItem(managerBaselineKey)!==managerBaselineVersion||!managerSnapshotComplete)&&!window.__dastyarManagerBaselineAttempted)'), 'manager must run a full baseline before trusting a previously advanced cursor or incomplete local snapshot');
assert(html.includes('setCursor(baselineStartCursor);'), 'manager baseline must resume delta from the pulse captured before the baseline');
assert(html.includes('if(!managerSessionCurrent())return {ok:false,staleSession:true};'), 'manager baseline responses must be ignored after a session change');
assert(html.includes("return CIRCUIT_KEY+'_'+encodeURIComponent(context||'anonymous');"), 'delta circuit breaker state must be isolated by user/session');
assert(html.includes('localStorage.removeItem(deltaCircuitStorageKey())'), 'successful sync must clear only the current session circuit');
const syncStart = html.indexOf('async function syncDelta(){');
const syncEnd = html.indexOf('\nwindow.__dastyarDeltaSyncNow=syncDelta;', syncStart);
assert(syncStart >= 0 && syncEnd > syncStart, 'syncDelta function was not found');
const sync = html.slice(syncStart, syncEnd);
assert(sync.includes('var sessionKey=deltaSessionContextKey();'), 'each delta run must capture its initiating session');
assert(sync.includes('if(deltaPromiseContextKey===sessionKey)return deltaPromise;'), 'same-session delta calls must remain deduplicated');
assert(sync.includes('return previousPromise.catch(function(){return false}).then(function(){return sessionCurrent()?syncDelta():false;});'), 'a new session must not reuse the previous session delta promise');
assert(/if\(!sessionCurrent\(\)\)return false;\s*var response=await fetchAuthorizedDeltaPage\(pendingCursor\);/.test(sync), 'session must be checked before each server page, using the staged cursor');
assert(sync.includes('var applied=await applyDeltaPage(events,sessionCurrent);'), 'rows must be staged/applied under the initiating session guard');
assert(sync.includes('if(!sessionCurrent())return false;\n   pendingCursor=maxSeq;total+=events.length;'), 'each page must advance only the in-memory staged cursor');
assert(sync.includes('cursor=pendingCursor;setCursor(cursor);'), 'the durable cursor must advance only after side-data refresh completes');
assert(sync.indexOf('await refreshDeltaUi(result,sessionCurrent);')<sync.indexOf('cursor=pendingCursor;setCursor(cursor);'), 'side-data refresh must complete before durable cursor advancement');
assert(sync.includes('await refreshDeltaUi(result,sessionCurrent);'), 'UI refresh must be bound to the initiating session');
assert(html.includes('if(!isCurrent||isCurrent())refreshDeltaUi(result,isCurrent)'), 'deferred UI refresh must retain the original session guard');
assert(sync.includes("if(!sessionCurrent()||String(e&&e.message||e)==='__DASTYAR_STALE_SESSION__')return false;"), 'stale-session responses must not open the delta circuit');

console.log('Session-bound delta synchronization regression checks passed (24 assertions).');

assert(html.includes("function cursorStorageKey(scope){"), 'delta cursors must use a deterministic role/user-scoped storage key');
assert(html.includes("return 'dastyar_sync_cursor_v2_'+(hash>>>0).toString(16);"), 'scoped cursor keys must not expose raw user/session identity');
assert(html.includes("if(raw!==null&&storedScope===scope)"), 'a v2 cursor may only be read when its stored scope matches exactly');
assert(html.includes("legacyScope===scope"), 'legacy cursor migration must require an exact scope match');
assert(html.includes("if(record.source==='legacy-matching-scope')writeScopedCursor(scope,record.value);"), 'a matching legacy cursor must migrate without being discarded');
assert(html.includes("function setCursor(n){writeScopedCursor(cursorScopeValue(),n)}"), 'advancing one role cursor must not overwrite the shared legacy cursor or another role cursor');
assert(html.includes('window.__dastyarGetDeltaCursorDiagnostics'), 'diagnostics must report the active role-scoped cursor');
assert(html.includes('var cursorPresent=!!readCursorRecord(cursorScopeValue());'), 'delta-only startup must require a cursor belonging to the current exact scope');
assert(!html.includes("localStorage.setItem(CURSOR_KEY,String("), 'the legacy shared cursor must never be overwritten by new sessions');
console.log('Role-isolated delta cursor regression checks passed.');

const cursorStart = html.indexOf('function cursorStorageKey(scope){');
const cursorEnd = html.indexOf('\nfunction removeCacheRow(', cursorStart);
assert(cursorStart >= 0 && cursorEnd > cursorStart, 'role-scoped cursor implementation boundaries were not found');
const cursorSource = html.slice(cursorStart, cursorEnd);
const storage = new Map();
const localStorage = {
  getItem(key) { return storage.has(key) ? storage.get(key) : null; },
  setItem(key, value) { storage.set(key, String(value)); },
};
const managerUser = { id: 'manager-1', username: 'manager', role: 'manager', class_ids: [] };
const browser = { user: managerUser };
const cursorContext = { window: browser, user: managerUser, localStorage, Math, Number, String };
vm.runInNewContext(`
  var CURSOR_KEY='dastyar_sync_cursor_v1';
  var CURSOR_SCOPE_KEY='dastyar_sync_cursor_scope_v1';
  function cursorScopeValue(){
    var u=window.user||user||{};
    var classes=Array.isArray(u.class_ids)?u.class_ids.map(String).sort().join(','):'';
    return [String(u.id||u.username||u.full_name||'unknown'),String(u.role||''),classes].join('|');
  }
  ${cursorSource}
  window.cursorApi={cursorScopeValue:cursorScopeValue,cursorScopeMatches:cursorScopeMatches,cursorValue:cursorValue,setCursor:setCursor,diagnostics:window.__dastyarGetDeltaCursorDiagnostics};
`, cursorContext);
const api = browser.cursorApi;
api.setCursor(1200);
assert.equal(api.cursorValue(), 1200, 'manager cursor must be readable in its own scope');
browser.user = cursorContext.user = { id: 'teacher-1', username: 'teacher', role: 'teacher', class_ids: ['class-a'] };
assert.equal(api.cursorScopeMatches(), false, 'teacher must not inherit the manager cursor');
assert.equal(api.cursorValue(), 0, 'missing teacher cursor must fail closed to a fresh baseline');
api.setCursor(2400);
browser.user = cursorContext.user = managerUser;
assert.equal(api.cursorScopeMatches(), true, 'manager cursor must remain available after teacher activity');
assert.equal(api.cursorValue(), 1200, 'teacher cursor writes must not overwrite the manager cursor');
browser.user = cursorContext.user = { id: 'teacher-1', username: 'teacher', role: 'teacher', class_ids: ['class-a'] };
assert.equal(api.cursorValue(), 2400, 'teacher cursor must remain independent');
assert.equal(storage.has('dastyar_sync_cursor_v1'), false, 'new writes must not touch the legacy shared cursor');

storage.clear();
browser.user = cursorContext.user = managerUser;
const managerScope = api.cursorScopeValue();
storage.set('dastyar_sync_cursor_scope_v1', managerScope);
storage.set('dastyar_sync_cursor_v1', '3300');
assert.equal(api.cursorValue(), 3300, 'legacy cursor must migrate when its recorded scope exactly matches');
assert.equal(api.diagnostics().source, 'role-scoped-v2', 'migration must persist the cursor in the new scoped format');
browser.user = cursorContext.user = { id: 'teacher-1', username: 'teacher', role: 'teacher', class_ids: ['class-a'] };
assert.equal(api.cursorScopeMatches(), false, 'a legacy manager cursor must never be reused by a teacher');
console.log('PASS simulated manager → teacher → manager cursor isolation and exact-scope legacy migration.');

