'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sql = fs.readFileSync('supabase/migrations/20261223190000_preserve_old_and_new_delta_class_scope.sql', 'utf8');
const syncStart = html.indexOf('async function syncDelta(){');
const syncEnd = html.indexOf('\nwindow.__dastyarDeltaSyncNow=syncDelta;', syncStart);
assert(syncStart >= 0 && syncEnd > syncStart, 'syncDelta function boundaries were not found');
const sync = html.slice(syncStart, syncEnd);

const applyAt = sync.indexOf('var applied=await applyDeltaPage(events,sessionCurrent)');
const persistAt = sync.indexOf('await withTimeout(window.DastyarOffline.saveSnapshot(JSON.parse(JSON.stringify(cache)))');
const refreshAt = sync.indexOf('await refreshDeltaUi(result,sessionCurrent)');
const advanceAt = sync.indexOf('cursor=pendingCursor;setCursor(cursor);');
assert(applyAt >= 0 && persistAt > applyAt, 'delta cache must be durably saved after applying rows');
assert(sync.includes('pendingCursor=maxSeq;'), 'page cursor must be staged without acknowledging it early');
assert(sync.includes('fetchAuthorizedDeltaPage(pendingCursor)'), 'subsequent pages must continue from the staged cursor without acknowledging it durably');
assert(sync.includes('Math.max(m,Number(e.seq)||0)},pendingCursor)'), 'each page must advance from the prior staged cursor');
assert(refreshAt >= 0 && advanceAt > refreshAt, 'delta cursor must advance only after durable side-table refreshes complete');
assert(sync.includes("throw new Error('ذخیره‌ساز پایدار محلی در دسترس نیست')"), 'missing durable storage must fail closed');
assert(sync.includes('persistLocalSchoolCache()===false') && sync.includes('durableSave===false'), 'a blocked snapshot integrity write must retain the Delta cursor for safe retry');
assert(sync.includes('نشانگر همگام‌سازی جلو نرفت'), 'failed persistence must clearly retain the cursor');
assert(html.includes('scheduleDastyarDeltaRetry(Number(window.__dastyarDeltaCircuitOpenUntil)'), 'manager delta circuit must schedule a safe retry after the cooldown');
assert(html.includes('window.__dastyarLastDeltaSyncErrorAt=Date.now()'), 'delta failures must record a diagnostic timestamp');
assert(html.includes('مدار محافظ Delta در حال حاضر:'), 'read-only diagnostic must expose circuit state');
assert(html.includes('زمان مجاز شدن تلاش بعدی:'), 'read-only diagnostic must expose the retry time');
assert(html.includes('آخرین خطای Delta در این نشست:'), 'read-only diagnostic must expose the sanitized failure reason');

assert(sql.includes('CREATE OR REPLACE FUNCTION public.capture_sa_sync_change()'), 'trigger function replacement is missing');
assert(sql.includes("WHEN TG_OP = 'UPDATE' THEN jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW))"), 'UPDATE must journal both OLD and NEW row scopes');
assert(sql.includes("WHEN TG_OP = 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))"), 'DELETE must retain OLD row scope');
assert(sql.includes("IF TG_OP = 'UPDATE' AND to_jsonb(OLD) IS NOT DISTINCT FROM to_jsonb(NEW) THEN"), 'no-op updates must not create change journal entries');
assert(sql.includes('v_scope_class_ids'), 'class scope must be derived from row metadata');
assert(sql.includes('scope_class_ids'), 'scope must be persisted in the journal');
assert(sql.includes('PERFORM pg_advisory_xact_lock(731927, 20261205)'), 'commit-ordered journal lock must remain intact');

const sw = fs.readFileSync('sw.js', 'utf8');
assert(sw.includes('dastyar-shell-v166-20261230-fixed-attendance-row-compact-report-tables'), 'service worker cache version was not bumped');

const refreshStart = html.indexOf('async function refreshDeltaUi(result,isCurrent){');
const refreshEnd = html.indexOf('\nasync function fetchAuthorizedDeltaPage(after){', refreshStart);
assert(refreshStart >= 0 && refreshEnd > refreshStart, 'delta UI/side-table refresh boundaries were not found');
const refresh = html.slice(refreshStart, refreshEnd);
for (const required of ['await loadWeeklySchedules(true)', 'await window.dastyarLoadHomeworkCenter(true)', 'await window.dastyarLoadClasswideHomework(true)', "await loadSchoolMessages('event')", 'await window.refreshStudentAchievements()', 'await refreshSharedInboxPanels()', 'await refreshStudentPhotosFromServer(false,false,changedPhotoIds.slice(photoOffset,photoOffset+500))']) {
  assert(refresh.includes(required), 'side-table refresh must be awaited before cursor acknowledgement: ' + required);
}
assert(!/await loadWeeklySchedules\(true\)\}catch/.test(refresh), 'weekly schedule refresh must not swallow failures');

console.log('PASS durable delta cursor and side-table ordering, old/new class-scope migration, and shell cache version checks');
