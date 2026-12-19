'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const index = fs.readFileSync('index.html', 'utf8');
const parents = fs.readFileSync('parents.html', 'utf8');
const serviceWorker = fs.readFileSync('sw.js', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261206062137_parent_portal_delivery_methods.sql', 'utf8');
const privilegeMigration = fs.readFileSync('supabase/migrations/20261206070143_restrict_parent_portal_methods_rpc.sql', 'utf8');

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
assert.ok(builder.includes("packageSalt+'|'+mode+'|'+secret"), 'file login index must be keyed by the student password');
assert.ok(builder.includes('blob.size>50*1024*1024'), 'builder must enforce the same maximum size as the importer');
assert.ok(!builder.includes('برای روش فایل رمزگذاری‌شده، ورود باید همراه رمز اختصاصی باشد'), 'file mode must permit all configured login modes');
assert.ok(index.includes('value="code_name"') && index.includes('value="code_name_password"'));
assert.ok(index.includes("mode==='code_name'||mode==='code_name_password'"));
assert.ok(builder.includes('identityOwners'), 'identity-only modes must reject duplicate student identities');

assert.ok(builder.includes('await collectParentPortalLocalRows()'));
assert.ok(builder.includes('localRows.attendance'));
assert.ok(builder.includes('localRows.evaluations'));
assert.ok(builder.includes('localRows.scores'));
assert.ok(builder.includes('localRows.competencies'));
assert.ok(builder.includes('localRows.discipline'));
assert.ok(builder.includes('localRows.homework_tasks'));
assert.ok(builder.includes('localRows.homework_feedback'));
assert.ok(builder.includes('localRows.student_guidance'), 'parent package must include the teacher guidance linked to student records');
assert.ok(index.includes("student_guidance:(cache.student_guidance||[]).slice()"));
assert.ok(index.includes("sa_student_guidance:'student_guidance'"));
assert.ok(parents.includes('p.student_guidance'));
assert.ok(parents.includes('راهکارها و تکالیف اختصاصی معلم'));
assert.ok(!builder.includes('reloadAll('), 'file builder must not reload from server');
assert.ok(!builder.includes('sb.rpc('), 'file builder must not call Supabase RPC');
assert.ok(!builder.includes('fetch('), 'file builder must not fetch network data');
assert.ok(!builder.includes("packageSalt+'|'+mode+'|'+identity"), 'file package must not expose an identity-only lookup hash');

assert.ok(index.includes('DastyarOffline.pending()'));
assert.ok(index.includes('sa_class_homework_feedback'));
assert.ok(index.includes('window.__dastyarHomeworkPackageTasks'));
assert.ok(index.includes('window.__dastyarHomeworkPackageFeedback'));
assert.ok(index.includes('set_teacher_parent_portal_methods'));
assert.ok(index.includes('parent-method-supabase'));
assert.ok(index.includes('parent-method-file'));
assert.ok(index.includes('آروان یا جایگزین'));
const dispatcher = section(index, 'window.generateParentPortalLink=async function', 'window.refreshParentPortalPackageAfterFollowup=async function');
assert.ok(dispatcher.indexOf("if(deliveryMethod==='file')") < dispatcher.indexOf('publish_parent_portal_package'), 'file method must branch before the legacy Supabase publish path');
assert.ok(dispatcher.includes('await reloadAll()'), 'legacy Supabase path must remain unchanged');
const share = section(index, 'window.shareParentPortalFile=async function', 'window.generateParentPortalLink=async function');
assert.ok(share.includes('navigator.share({files:[item.file]'));
assert.ok(share.includes("text:'لینک صفحه ورود والدین: '+item.link"));
assert.ok(share.includes('window.downloadParentPortalFile()'), 'unsupported share sheet must retain file download fallback');
assert.ok(index.includes('بعداً'));

assert.match(serviceWorker, /const CACHE = ['"]dastyar-shell-v\\d+-[^'"]+['"];/, "service worker must use a versioned Dastyar app-shell cache");
const assessmentDetail = section(index, 'function openAssessmentStudentDetail', '// گزارش مستقل ماهانه هر دانش‌آموز');
assert.ok(assessmentDetail.includes('monthlyStudentAssessmentHtml(student,rows,month,cl,\'\',analysis)'), 'overview action must render the selected student report');
assert.ok(assessmentDetail.includes('renderMonthlyStudentGuidance(student,month)'), 'overview report must include the existing teacher guidance');
assert.ok(assessmentDetail.includes('scrollIntoView'), 'overview action must bring the report into view');
assert.ok(assessmentDetail.includes('catch(error)'), 'report action must provide visible error handling');
const parentNavigation = section(serviceWorker, "if (event.request.mode === 'navigate') {", "// Same-origin static assets are also cache-first");
assert.ok(parentNavigation.includes("var isParentPortal = requestUrl.pathname === BASE + 'parents.html';"));
assert.ok(parentNavigation.includes("fetch(event.request, { cache: 'no-store' })"), 'parent portal must fetch the latest deployed HTML before using its offline cache');
assert.ok(parentNavigation.includes("var offlineParentPage = await cache.match(pageKey);"), 'parent portal must retain an offline cache fallback');

const importer = section(parents, 'async function importParentPackageFile(file){', 'async function doLogin(){');
assert.ok(importer.includes('wrapper.format!=="dastyar_parent_portal_file"'));
assert.ok(importer.includes('String(filePackageId||"")'));
assert.ok(importer.includes('await saveCachedFilePackage(cachedWrapper)'));
assert.ok(importer.includes('packageNotExpired(expiry)'));
assert.ok(importer.includes('b64uToBytes(rec.iv)'));
assert.ok(importer.includes('["code_only","name_only","code_name","code_password","name_password","password_only","code_name_password"]'), "file importer must accept every configured login mode");
assert.ok(!importer.includes('fetch('), 'file import must not fetch network data');
assert.ok(!importer.includes('rpc('), 'file import must not call Supabase RPC');

// Exercise the importer with a small browser-independent harness: valid package,
// mismatched link ID, and expired package. This tests behavior, not only source text.
(async function runImporterBehaviorTests(){
async function runImporterCase(wrapper, linkId, isValidExpiry) {
  let saved = null, ready = false;
  const sandbox = {
    filePackageId: linkId,
    pkg: null,
    fileMode: false,
    $: () => ({ innerHTML: '' }),
    packageNotExpired: () => isValidExpiry,
    b64uToBytes: (value) => new Uint8Array(value === 'iv' ? 12 : value === 'salt' ? 16 : 20),
    saveCachedFilePackage: async (value) => { saved = value; return true; },
    showPackageReady: () => { ready = true; },
  };
  vm.runInNewContext(importer + '\nthis.run = importParentPackageFile;', sandbox);
  const file = { size: 100, text: async () => JSON.stringify(wrapper) };
  return { sandbox, invoke: () => sandbox.run(file), get saved(){return saved;}, get ready(){return ready;} };
}
const validWrapper = {
  format: 'dastyar_parent_portal_file', version: 1, package_id: 'pkg-123',
  expires_at: null,
  package: { v: 2, package_id: 'pkg-123', login_mode: 'code_password', package_salt: 'salt',
    records: [{ login_mode: 'code_password', login_hash: 'a'.repeat(64), salt: 'salt', iv: 'iv', data: 'data' }] }
};
const validCase = await runImporterCase(validWrapper, 'pkg-123', true);
await validCase.invoke();
assert.ok(validCase.saved, 'valid file should be saved locally');
assert.equal(validCase.sandbox.pkg.package_id, 'pkg-123');
assert.equal(validCase.sandbox.fileMode, true);
assert.ok(validCase.ready, 'valid file should unlock the login view');
for (const mode of ['code_only','name_only','code_name','code_password','name_password','password_only','code_name_password']) {
  const modeWrapper = JSON.parse(JSON.stringify(validWrapper));
  modeWrapper.package.login_mode = mode;
  modeWrapper.package.records[0].login_mode = mode;
  const modeCase = await runImporterCase(modeWrapper, 'pkg-123', true);
  await modeCase.invoke();
  assert.ok(modeCase.saved, 'file importer should accept login mode: ' + mode);
  assert.equal(modeCase.sandbox.pkg.login_mode, mode);
}
const mismatchCase = await runImporterCase(validWrapper, 'different-id', true);
await assert.rejects(mismatchCase.invoke(), /شناسه فایل/);
assert.equal(mismatchCase.saved, null, 'mismatched file must not be cached');
const expiredCase = await runImporterCase(validWrapper, 'pkg-123', false);
await assert.rejects(expiredCase.invoke(), /اعتبار این فایل/);
assert.equal(expiredCase.saved, null, 'expired file must not be cached');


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
assert.ok(parents.includes('mode==="code_name"||mode==="code_name_password"'));
assert.ok(parents.includes('identity-code') && parents.includes('identity-name'));
assert.ok(parents.includes('mode==="code_name_password"'), 'combined identity plus password mode must require the password');
assert.ok(parents.includes('var loginProof=fileMode?secret:loginIdentity;'), 'file login must verify with the password-bound proof');
assert.ok(parents.includes('if(!rec&&!fileMode)'), 'legacy Supabase login fallback must remain isolated from file mode');

assert.ok(migration.includes("allowed_methods text[] not null default array['supabase']"));
assert.ok(migration.includes('set_teacher_parent_portal_methods'));
assert.ok(migration.includes("'supabase','file','storage'"));
assert.ok(privilegeMigration.includes('revoke all on function public.set_teacher_parent_portal_methods(text,text,text[]) from public;'));
assert.ok(privilegeMigration.includes('grant execute on function public.set_teacher_parent_portal_methods(text,text,text[]) to anon, authenticated;'));

console.log('Parent file delivery checks passed: local-only package build, validated import, mismatch/expiry rejection, IndexedDB cache, existing login compatibility, and manager-controlled method list.');
})().catch(function(error){ console.error(error); process.exitCode = 1; });
