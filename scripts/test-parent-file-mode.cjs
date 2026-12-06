'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const index = fs.readFileSync('index.html', 'utf8');
const parents = fs.readFileSync('parents.html', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261206010000_parent_portal_delivery_methods.sql', 'utf8');

function section(source, start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, 'missing section start: ' + start);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, 'missing section end: ' + end);
  return source.slice(a, b);
}

const builder = section(index, 'window.generateParentPortalFile=async function', 'window.downloadParentPortalFile=function');
assert.match(builder, /new Blob\(\[JSON\.stringify\(wrapper\)\]/);
assert.match(builder, /format:'dastyar_parent_portal_file'/);
assert.match(builder, /crypto\.subtle\.encrypt/);
assert.match(builder, /package_id:packageId/);
assert.match(index, /collectParentPortalLocalRows/);
assert.match(index, /DastyarOffline\.pending\(\)/);
assert.match(index, /sa_class_homework_feedback/);
assert.match(builder, /await collectParentPortalLocalRows\(\)/);
assert.match(builder, /localRows\.attendance/);
assert.match(builder, /cache\.attendance/);
assert.match(builder, /cache\.evaluations/);
assert.match(builder, /cache\.scores/);
assert.match(builder, /cache\.competencies/);
assert.match(builder, /cache\.discipline/);
assert.match(builder, /__dastyarHomeworkPackageTasks/);
assert.match(builder, /__dastyarHomeworkPackageFeedback/);
assert.doesNotMatch(builder, /reloadAll\s*\(|sb\.rpc\s*\(|\bfetch\s*\(/, 'file package builder must not use Supabase/network');
assert.match(index, /set_teacher_parent_portal_methods/);
assert.match(index, /parent-method-supabase/);
assert.match(index, /parent-method-file/);
assert.match(index, /آروان یا جایگزین/);\nassert.match(index, /بعداً/);

const loader = section(parents, 'async function loadPackage(){', 'async function doLogin(){');
const fileBranch = section(loader, 'if(filePackageId){', 'var tries=[');
assert.match(fileBranch, /getCachedFilePackage/);
assert.match(fileBranch, /return;/);
assert.doesNotMatch(fileBranch, /rpc\s*\(|fetch\s*\(/, 'file link must not call Supabase or fetch');
assert.match(parents, /indexedDB\.open\(FILE_DB_NAME,1\)/);
assert.match(parents, /dastyar_parent_portal_file/);
assert.match(parents, /saveCachedFilePackage\(wrapper\)/);
assert.match(parents, /btn-load-file/);
assert.match(parents, /loginIdentity=mode==="password_only"\?password:identity/);

assert.match(migration, /allowed_methods text\[\] not null default array\['supabase'\]/);
assert.match(migration, /set_teacher_parent_portal_methods/);
assert.match(migration, /'supabase','file','storage'/);

console.log('Parent file delivery checks passed: local-only package build, file-only parent load, IndexedDB cache, existing login compatibility, and manager-controlled method list.');
