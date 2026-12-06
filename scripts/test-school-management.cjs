'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const html = fs.readFileSync('school-management.html', 'utf8');
const restoreFunction = fs.readFileSync('supabase/functions/restore-shared-inbox/index.ts', 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .filter(m => !/\bsrc\s*=/i.test(m[1] || '') && (m[2] || '').trim());
assert.equal(scripts.length, 1, 'manager workspace should have one inline application script');
new vm.Script(scripts[0][2], { filename: 'school-management-inline.js' });
new vm.Script(restoreFunction.replace(/^import .*;\s*/m, ''), { filename: 'restore-shared-inbox.js' });

assert.ok(html.includes("format:'dastyar-school-full-backup'"), 'backup must use a versioned school backup format');
assert.ok(html.includes("format:'dastyar-academic-year-plan'"), 'year rollover must export a separate plan');
assert.ok(html.includes("role!=='admin'"), 'only manager role may run backup and restore');
assert.ok(html.includes("if(!navigator.onLine)throw Error"), 'full server backup must refuse offline partial exports');
assert.ok(html.includes('range(from,from+pageSize-1)'), 'server table reads must be paginated');
assert.ok(html.includes("['responses','queue','sync_queue','pending_documents']"), 'local offline queues and pending documents must be included');
assert.ok(html.includes('dastyar_school_document_archive_v1'), 'durable local document archive must be included');
assert.ok(html.includes('restoreLocalPackage'), 'local snapshot and offline queues must be restored');
assert.ok(html.includes('dastyar_pending_attendance_v1'), 'local pending attendance and tombstones should be preserved');
assert.ok(html.includes('restoreUsersPreservingPasswords'), 'existing user profiles should be restored without touching passwords');
assert.ok(html.includes("sb.from('sa_users').update(row).eq('id',id)"), 'user restore must update existing rows only, never create passwordless users');
assert.ok(html.includes('storage_buckets:BUCKETS'), 'storage coverage must be recorded');
assert.ok(html.includes("complete:errors.length===0&&fileErrors.length===0"), 'inaccessible data must mark the backup incomplete');
assert.ok(html.includes('password|passwd|secret|token|authorization|apikey'), 'credentials and tokens must be stripped from exported data');
assert.ok(html.includes('signed.?url'), 'temporary signed file URLs must be stripped from exported data');
assert.ok(html.includes("const SKIP_RESTORE=new Set(['sa_users','sa_parent_portal_packages'])"), 'credential-bearing and token-dependent tables must not be blindly restored');
assert.ok(html.includes("format:'dastyar-academic-year-plan'") && html.includes('applied:false'), 'year plan must remain a preview artifact until archival is implemented');
assert.ok(html.includes('هیچ رکوردی از سرور حذف نمی‌شود'), 'restore must be non-destructive merge');
assert.ok(!/\.from\([^)]*\)\.delete\s*\(/.test(scripts[0][2]), 'restore must not issue table deletes');
assert.ok(!/\.from\([^)]*\)\.delete\s*\(/.test(scripts[0][2]), 'workspace must not issue destructive table deletes');
assert.ok(html.includes('downloadYearPlanBtn'), 'year transfer plan should be downloadable');
assert.ok(html.includes('applyYearBtn'), 'year rollover apply control should exist');
assert.ok(html.includes('teacherSyncAck'), 'year rollover must require teacher offline-sync acknowledgement');
assert.ok(html.includes("sb.rpc('sa_rollover_school_year'"), 'year rollover must call the atomic archive-first RPC');
assert.ok(html.includes('p_teacher_sync_confirmed'), 'rollover RPC must receive teacher-sync acknowledgement');
assert.ok(html.includes('p_backup_complete'), 'rollover RPC must require a complete backup');
assert.ok(html.includes("sb.rpc('sa_list_academic_year_archives'"), 'manager must be able to list prior-year archives');
assert.ok(html.includes('/functions/v1/restore-shared-inbox'), 'shared inbox restore must use the manager-only server endpoint');
assert.ok(restoreFunction.includes('data.role !== "manager"'), 'shared inbox restore endpoint must authenticate the manager token');
assert.ok(restoreFunction.includes('admin.storage.from(BUCKET).upload'), 'shared inbox restore must upload through the private storage service');
assert.ok(restoreFunction.includes('admin.from("sa_shared_inbox_files").insert'), 'shared inbox restore must recreate file metadata');
assert.ok(html.includes('مدیریت پشتیبان و سال تحصیلی مدرسه'), 'workspace page must have its own management title');
assert.ok(!/storage\.from\([^)]*\)\.remove\s*\(/.test(scripts[0][2]), 'workspace must not delete Storage files');

console.log('Manager backup workspace tests passed (syntax, manager gate, paginated export, secret stripping, non-destructive restore, year-plan preview).');
