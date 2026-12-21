'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');

assert(html.includes("var studentPhotoSessionToken='',studentPhotoSessionTokenContext='';"), 'sync token must carry a session identity');
assert(html.includes('studentPhotoSessionTokenContext===context'), 'a cached token may only be reused by its issuing user/session');
assert(html.includes('currentStudentPhotoSessionContext()!==issuedFor'), 'late token responses from a previous session must be discarded');
assert(html.includes("studentPhotoSessionToken='';studentPhotoSessionTokenContext='';}catch(tokenResetError){}"), 'logout must invalidate the previous token');
assert(html.includes("studentPhotoSessionToken='';studentPhotoSessionTokenContext='';\n await loadLocalSnapshot();"), 'a new login must invalidate any previous token before continuing');
assert(html.includes('async function applyDeltaPage(events,isCurrent){'), 'delta application must accept a session-current guard');
assert(html.includes("if(isCurrent&&!isCurrent())throw new Error('__DASTYAR_STALE_SESSION__');"), 'late row fetches must not mutate the new session cache');
assert(html.includes('function deltaSessionContextKey(){return currentStudentPhotoSessionContext();}'), 'delta synchronization must use the current session identity');
const syncStart = html.indexOf('async function syncDelta(){');
const syncEnd = html.indexOf('\nwindow.__dastyarDeltaSyncNow=syncDelta;', syncStart);
assert(syncStart >= 0 && syncEnd > syncStart, 'syncDelta function was not found');
const sync = html.slice(syncStart, syncEnd);
assert(sync.includes('var sessionKey=deltaSessionContextKey();'), 'each delta run must capture its initiating session');
assert(sync.includes('if(deltaPromiseContextKey===sessionKey)return deltaPromise;'), 'same-session delta calls must remain deduplicated');
assert(sync.includes('return previousPromise.catch(function(){return false}).then(function(){return sessionCurrent()?syncDelta():false;});'), 'a new session must not reuse the previous session delta promise');
assert(sync.includes('if(!sessionCurrent())return false;\n   var response=await fetchAuthorizedDeltaPage(cursor);'), 'session must be checked before each server page');
assert(sync.includes('var applied=await applyDeltaPage(events,sessionCurrent);'), 'rows must be staged/applied under the initiating session guard');
assert(sync.includes('if(!sessionCurrent())return false;\n   cursor=maxSeq;setCursor(cursor);'), 'a stale session must not advance the shared cursor');
assert(sync.includes('await refreshDeltaUi(result,sessionCurrent);'), 'UI refresh must be bound to the initiating session');
assert(html.includes('if(!isCurrent||isCurrent())refreshDeltaUi(result,isCurrent)'), 'deferred UI refresh must retain the original session guard');
assert(sync.includes("if(!sessionCurrent()||String(e&&e.message||e)==='__DASTYAR_STALE_SESSION__')return false;"), 'stale-session responses must not open the delta circuit');

console.log('Session-bound delta synchronization regression checks passed (17 assertions).');
