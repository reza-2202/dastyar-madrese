import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const parents = fs.readFileSync(new URL('../../parents.html', import.meta.url), 'utf8');

function assertConfigBootstrap(html, label) {
  const configAt = html.indexOf('<script src="./school-config.js"></script>');
  const runtimeAt = html.indexOf('<script src="./master-package/runtime/school-config-runtime.js"></script>');
  const backendAt = html.indexOf('<script src="./master-package/runtime/backend-provider-runtime.js"></script>');
  assert.ok(configAt >= 0, label + ' must load generated school config');
  assert.ok(runtimeAt > configAt, label + ' must load validator after config');
  assert.ok(backendAt > runtimeAt, label + ' must load backend provider adapter after config validation runtime');
  const appScriptAt = html.indexOf('<script', backendAt + 1);
  assert.ok(appScriptAt > backendAt, label + ' must continue with application scripts after backend adapter');
}

test('main application bootstraps generated school config before application code', () => {
  assertConfigBootstrap(app, 'main app');
  assert.match(app, /const SB_URL = DASTYAR_CONFIG\.backend\.supabaseUrl;/);
  assert.match(app, /const SB_KEY = DASTYAR_CONFIG\.backend\.publishableKey;/);
  assert.match(app, /DASTYAR_BACKEND_API\.createClient\(DASTYAR_CONFIG,SB/);
  assert.match(app, /const PRINCIPAL = DASTYAR_CONFIG\.school\.principalDisplayName/);
});

test('parent portal uses the same school backend config', () => {
  assertConfigBootstrap(parents, 'parent portal');
  assert.match(parents, /DASTYAR_BACKEND_API\.rest\(DASTYAR_CONFIG/);
  assert.doesNotMatch(parents, /ulaxykeiusmihfvuxnxy\.supabase\.co|SB_URL\s*=/i);
});

test('school-one Supabase project and key are not hard-coded in either page', () => {
  for (const [label, html] of [['main app', app], ['parent portal', parents]]) {
    assert.doesNotMatch(html, /ulaxykeiusmihfvuxnxy\.supabase\.co/i, label);
    assert.doesNotMatch(html, /sb_publishable_7T0rFOE6BDPqyym3CjSRKQ_DwOV_TN0/, label);
  }
});

test('service worker uses generated school configuration and school-scoped cache cleanup', () => {
  const worker = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.match(worker, /importScripts\('\.\/school-config\.js', '\.\/master-package\/runtime\/school-config-runtime\.js'\)/);
  assert.match(worker, /CACHE_PREFIX = 'dastyar-shell-' \+ SCHOOL_ID \+ '-'/);
  assert.match(worker, /key\.indexOf\(CACHE_PREFIX\) === 0/);
  assert.doesNotMatch(worker, /key\.indexOf\('dastyar-shell-'\) === 0/);
  assert.match(worker, /BASE = DASTYAR_CONFIG\.deployment\.basePath/);
});

test('deployment metadata generator is present and derives URLs from school config', () => {
  const generator = fs.readFileSync(new URL('../tools/generate-deployment-metadata.mjs', import.meta.url), 'utf8');
  assert.match(generator, /config\.deployment\.basePath/);
  assert.match(generator, /config\.pwa\.name/);
  assert.match(generator, /config\.school\.id/);
  assert.match(generator, /config\.deployment\.mode/);
  assert.match(generator, /DASTYAR_SCHOOL_CONFIG_API\.validate/);
  assert.match(generator, /manifest\.webmanifest/);
  assert.match(generator, /version\.json/);
});

test('school config generator validates public environment and writes no service-role value', () => {
  const generator = fs.readFileSync(new URL('../tools/generate-school-config.mjs', import.meta.url), 'utf8');
  assert.match(generator, /DASTYAR_DEPLOYMENT_MODE/);
  assert.match(generator, /DASTYAR_SCHOOL_ID/);
  assert.match(generator, /DASTYAR_SCHOOL_CONFIG_API\.validate/);
  assert.match(generator, /SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(generator, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(generator, /--force/);
});

test('school config example is valid JavaScript and exposes config to window or worker globals', () => {
  const source = fs.readFileSync(new URL('../config/school-config.example.js', import.meta.url), 'utf8');
  const sandbox = {};
  vm.runInNewContext(source, sandbox, { timeout: 1000 });
  assert.equal(sandbox.DASTYAR_SCHOOL_CONFIG.schemaVersion, 1);
  assert.equal(sandbox.DASTYAR_SCHOOL_CONFIG.storage.namespace, sandbox.DASTYAR_SCHOOL_CONFIG.school.id);
});

test('master app contains no bundled student rosters or default demo credentials', () => {
  const rosterNames = ['THIRD_A_STUDENTS','THIRD_B_STUDENTS','CLASS4B_STUDENTS','FIRST_A_STUDENTS','SECOND_B_STUDENTS','SECOND_A_STUDENTS','FIFTH_A_STUDENTS','FOURTH_A_STUDENTS','FOURTH_B_STUDENTS','FIFTH_B_STUDENTS','SIXTH_A_STUDENTS','SIXTH_B_STUDENTS'];
  for (const name of rosterNames) assert.match(app, new RegExp('const ' + name + ' = \\[\\s*\\]'));
  assert.doesNotMatch(app, /Admin@1404|password\s*:\s*['"]1234['"]/);
  assert.doesNotMatch(app, /purgeNonBaselineStudents|dastyar-baseline-4b1-students-lock/);
  const seedStart = app.indexOf('async function seedIfEmpty(){');
  const seedEnd = app.indexOf('function normalizeFa', seedStart);
  const seed = app.slice(seedStart, seedEnd);
  assert.doesNotMatch(seed, /sa_users|sa_students|password\s*:/i);
});

function checkInlineScripts(html, label) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match, count = 0;
  while ((match = re.exec(html))) {
    const attrs = match[1] || '';
    if (/\bsrc\s*=/.test(attrs)) continue;
    if (/\btype\s*=\s*["'](?:application\/json|importmap)/i.test(attrs)) continue;
    new vm.Script(match[2], { filename: label + ' inline script #' + (++count) });
  }
  return count;
}
test('main and parent pages have syntactically valid inline JavaScript', () => {
  assert.ok(checkInlineScripts(app, 'index.html') > 0);
  assert.ok(checkInlineScripts(parents, 'parents.html') > 0);
  const worker = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  new vm.Script(worker, { filename: 'sw.js' });
  const runtime = fs.readFileSync(new URL('../runtime/school-config-runtime.js', import.meta.url), 'utf8');
  new vm.Script(runtime, { filename: 'school-config-runtime.js' });
});

test('main app school and principal branding comes only from generated config', () => {
  assert.doesNotMatch(app, /دبستان شهید فتح‌الله فلاح‌پور|سید حسین نورایی انور|مدرسه شهید فتح‌الله|پژمان سامانی‌پور/);
  assert.match(app, /window\.DASTYAR_SCHOOL_NAME = window\.DASTYAR_CONFIG\.school\.displayName/);
  assert.match(app, /window\.DASTYAR_PRINCIPAL_NAME = window\.DASTYAR_CONFIG\.school\.principalDisplayName/);
  assert.match(app, /data-dastyar-school-name/);
});

test('school academic year and next-year rollover defaults are configuration-driven', () => {
  assert.doesNotMatch(app, /۱۴۰۵–۱۴۰۶|۱۴۰۶–۱۴۰۷/);
  assert.match(app, /window\.DASTYAR_ACADEMIC_YEAR\s*=/);
  assert.match(app, /SOURCE_YEAR_DEFAULT=window\.DASTYAR_ACADEMIC_YEAR/);
  assert.match(app, /TARGET_YEAR_DEFAULT=window\.DASTYAR_NEXT_ACADEMIC_YEAR/);
});

test('school academic year is normalized and the next year is calculated from config', () => {
  assert.match(app, /academicLatin\.match\(\/\^\(\\d\{4\}\)-\(\\d\{4\}\)\$\//);
  assert.match(app, /window\.DASTYAR_NEXT_ACADEMIC_YEAR=academicMatch/);
  assert.doesNotMatch(app, /۱۴۰۵–۱۴۰۶|۱۴۰۶–۱۴۰۷/);
});

test('parent portal branding is school-config driven', () => {
  assert.doesNotMatch(parents, /دبستان شهید فتح‌الله فلاح‌پور/);
  assert.match(parents, /DASTYAR_CONFIG\.school\.displayName/);
  assert.match(parents, /esc\(DASTYAR_CONFIG\.school\.displayName\)/);
});

test('main and parent pages do not retain school-one branding or deployment identifiers', () => {
  for (const text of ['دبستان شهید فتح‌الله فلاح‌پور','سید حسین نورایی انور','مدرسه شهید فتح الله فلاح‌پور','مدرسه شهید فتح الله فلاح پور','پژمان سامانی‌پور','reza-2202.github.io/dastyar-madrese','ulaxykeiusmihfvuxnxy.supabase.co']) {
    assert.doesNotMatch(app + parents, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('main and parent pages do not retain school-one branding or deployment identifiers', () => {
  for (const text of ['دبستان شهید فتح‌الله فلاح‌پور','سید حسین نورایی انور','مدرسه شهید فتح الله فلاح‌پور','پژمان سامانی‌پور','reza-2202.github.io/dastyar-madrese','ulaxykeiusmihfvuxnxy.supabase.co']) {
    assert.equal((app + parents).includes(text), false, 'residual fixed value: ' + text);
  }
});
