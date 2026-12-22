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
const advanceAt = sync.indexOf('cursor=maxSeq;setCursor(cursor);');
assert(applyAt >= 0 && persistAt > applyAt, 'delta cache must be durably saved after applying rows');
assert(advanceAt > persistAt, 'delta cursor must advance only after durable snapshot completion');
assert(sync.includes("throw new Error('ذخیره‌ساز پایدار محلی در دسترس نیست')"), 'missing durable storage must fail closed');
assert(sync.includes('نشانگر همگام‌سازی جلو نرفت'), 'failed persistence must clearly retain the cursor');

assert(sql.includes('CREATE OR REPLACE FUNCTION public.capture_sa_sync_change()'), 'trigger function replacement is missing');
assert(sql.includes("WHEN TG_OP = 'UPDATE' THEN jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW))"), 'UPDATE must journal both OLD and NEW row scopes');
assert(sql.includes("WHEN TG_OP = 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))"), 'DELETE must retain OLD row scope');
assert(sql.includes("IF TG_OP = 'UPDATE' AND to_jsonb(OLD) IS NOT DISTINCT FROM to_jsonb(NEW) THEN"), 'no-op updates must not create change journal entries');
assert(sql.includes('v_scope_class_ids'), 'class scope must be derived from row metadata');
assert(sql.includes('scope_class_ids'), 'scope must be persisted in the journal');
assert(sql.includes('PERFORM pg_advisory_xact_lock(731927, 20261205)'), 'commit-ordered journal lock must remain intact');

const sw = fs.readFileSync('sw.js', 'utf8');
assert(sw.includes('dastyar-shell-v112-20261223-monthly-summary-role-isolation'), 'service worker cache version was not bumped');
console.log('PASS durable delta cursor ordering, old/new class-scope migration, and shell cache version checks');
