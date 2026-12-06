'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const index = fs.readFileSync('index.html', 'utf8');
const parents = fs.readFileSync('parents.html', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261206062137_parent_portal_delivery_methods.sql', 'utf8');

function section(source, start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, 'missing section start: ' + start);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, 'missing section end: ' + end);
  return source.slice(a, b);
}

const builder = section(index, 'window.generateParentPortalFile=async function', 'window.downloadParentPortalFile=function');
assert.ok(builder.includes('new Blob([JSON.stringify(wrapper)]'));
assert.ok(builder.includes("format:'dastyar_parent_portal_file'"));
assert.ok(builder.includes('crypto.subtle.encrypt'));
assert.ok(builder.includes('package_id:packageId'));
assert.ok(builder.includes("mode==='code_only'||mode==='name_only'"));

assert.ok(builder.includes('await collectParentPortalLocalRows()'));
assert.ok(builder.includes('localRows.attendance'));
assert.ok(builder.includes('localRows.evaluations'));
assert.ok(builder.includes('localRows.scores'));
assert.ok(builder.includes('localRows.competencies'));
assert.ok(builder.includes('localRows.discipline'));
assert.ok(builder.includes('localRows.homework_tasks'));
assert.ok(builder.includes('localRows.homework_feedback'));
assert.ok(!builder.includes('reloadAll('), 'file builder must not reload from server');
assert.ok(!builder.includes('sb.rpc('), 'file builder must not call Supabase RPC');
assert.ok(!builder.includes('fetch('), 'file builder must not fetch network data');

assert.ok(index.includes('DastyarOffline.pending()'));
assert.ok(index.includes('sa_class_homework_feedback'));
assert.ok(index.includes('window.__dastyarHomeworkPackageTasks'));
assert.ok(index.includes('window.__dastyarHomeworkPackageFeedback'));
assert.ok(index.includes('set_teacher_parent_portal_methods'));
assert.ok(index.includes('parent-method-supabase'));
assert.ok(index.includes('parent-method-file'));
assert.ok(index.includes('آروان یا جایگزین'));
assert.ok(index.includes('بعداً'));

const importer = section(parents, 'async function importParentPackageFile(file){', 'async function doLogin(){');
assert.ok(importer.includes('wrapper.format!=="dastyar_parent_portal_file"'));
assert.ok(importer.includes('String(filePackageId||"")'));
assert.ok(importer.includes('await saveCachedFilePackage(cachedWrapper)'));
assert.ok(importer.includes('packageNotExpired(expiry)'));
assert.ok(importer.includes('b64uToBytes(rec.iv)'));
assert.ok(!importer.includes('fetch('), 'file import must not fetch network data');
assert.ok(!importer.includes('rpc('), 'file import must not call Supabase RPC');

const loader = section(parents, 'async function loadPackage(){', 'async function doLogin(){');
const fileBranch = section(loader, 'if(filePackageId){', 'var tries=[');
assert.ok(fileBranch.includes('getCachedFilePackage'));
assert.ok(fileBranch.includes('return;'));
assert.ok(!fileBranch.includes('rpc('), 'file link must not call Supabase RPC');
assert.ok(!fileBranch.includes('fetch('), 'file link must not fetch network data');
assert.ok(parents.includes('indexedDB.open(FILE_DB_NAME,1)'));
assert.ok(parents.includes('dastyar_parent_portal_file'));
assert.ok(parents.includes('saveCachedFilePackage(wrapper)'));
assert.ok(parents.includes('navigator.serviceWorker.register("./sw.js"'));

assert.ok(parents.includes('btn-load-file'));
assert.ok(parents.includes('loginIdentity=mode==="password_only"?password:identity'));

assert.ok(migration.includes("allowed_methods text[] not null default array['supabase']"));
assert.ok(migration.includes('set_teacher_parent_portal_methods'));
assert.ok(migration.includes("'supabase','file','storage'"));

console.log('Parent file delivery checks passed: local-only package build, queued local records, file-only parent load, IndexedDB cache, existing login compatibility, and manager-controlled method list.');
