'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const reset = html.slice(html.indexOf('function resetTeacherSessionMemory(){'), html.indexOf('\nfunction doLogout(){'));
const logout = html.slice(html.indexOf('function doLogout(){'), html.indexOf('\nfunction go(', html.indexOf('function doLogout(){')));
const login = html.slice(html.indexOf('async function doLoginInternal(){'), html.indexOf('\n\nfunction renderTeacherAdminList', html.indexOf('async function doLoginInternal(){')));
const reload = html.slice(html.indexOf('async function reloadAll(){'), html.indexOf('\nfunction setRole(', html.indexOf('async function reloadAll(){')));

assert.match(reset, /\['classes','students','attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance','parent_contacts'\]/, 'logout must reset teacher-scoped in-memory collections');
assert.match(reset, /cache\[key\]=\[\]/, 'logout must empty stale in-memory collections');
assert.doesNotMatch(reset, /localStorage\.(?:clear|removeItem)|indexedDB\.deleteDatabase|DastyarOffline\.clear/i, 'memory reset must not delete persisted snapshots or offline queues');
assert.match(logout, /if\(user&&user\.role==='teacher'\)resetTeacherSessionMemory\(\)/, 'teacher logout must reset the previous teacher memory');
assert.ok(logout.indexOf('resetTeacherSessionMemory()') < logout.indexOf('user=null'), 'memory reset must happen before clearing the active user');

assert.match(login, /eq\('teacher_user',teacherLoginName\)/, 'login must resolve classes by the teacher account identity');
assert.match(login, /eq\('teacher_name',teacherLoginFullName\)/, 'login must also resolve legacy class ownership by teacher name');
assert.ok(login.indexOf('identityResults=identityQueries.length?await Promise.all(identityQueries):[]') < login.indexOf("in('id',declaredClassIds)"), 'identity-owned classes must take precedence over possibly stale class_ids');
assert.match(login, /return !hasOwner\|\|\(!!normalizedLogin&&owner===normalizedLogin\)\|\|\(!!normalizedFullName&&ownerName===normalizedFullName\)/, 'class_ids fallback must reject classes owned by another teacher');
assert.match(login, /u\.class_ids=verifiedClassIds/, 'the active account must adopt only server-verified class IDs');
assert.match(login, /if\(loginRole==='teacher'&&navigator\.onLine&&!networkFailed&&!loginLocalOnly\)\{/, 'every online teacher login must require a fresh server baseline, not only a logout marker');
assert.doesNotMatch(login, /__dastyarTeacherBaselineRequiredFor&&window\.__dastyarTeacherBaselineRequiredFor\(u\)\)\{/, 'baseline must not depend on a prior same-account logout marker');

assert.match(reload, /eq\('teacher_user',teacherUsername\)/, 'full reload must re-check class ownership by account');
assert.match(reload, /eq\('teacher_name',teacherFullName\)/, 'full reload must support legacy teacher-name ownership');
assert.match(reload, /user\.class_ids=teacherClassIds\.slice\(\)/, 'full reload must synchronize the active account to the verified class scope');
const localMerge = html.slice(html.indexOf('function mergeLocalSchoolCacheIntoMemory(){'), html.indexOf('\nvar LOCAL_IMPORT_TOMBSTONE_KEY'));
assert.match(localMerge, /teacherServerView=!!\(window\.user&&window\.user\.role==='teacher'/, 'online teacher merge must use server-authoritative mode');
assert.match(localMerge, /if\(teacherServerView&&\(!pending\|\|!belongsToTeacher\(r,name\)\)\)return/, 'old snapshot rows must not be reintroduced into a teacher server baseline');
assert.match(localMerge, /teacherClassIds\.has\(String\(item&&item\.class_id\|\|''\)\)/, 'offline attendance queue rows must remain restricted to the active teacher classes');
assert.match(sw, /dastyar-shell-v85-20261220-teacher-always-server-baseline/, 'PWA shell cache must be bumped');
console.log('Teacher context isolation, account-owned class resolution, and non-destructive logout checks passed.');
