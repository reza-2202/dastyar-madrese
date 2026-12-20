'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const logout = html.slice(html.indexOf('function doLogout(){'), html.indexOf('\nfunction go(', html.indexOf('function doLogout(){')));
const login = html.slice(html.indexOf('async function doLoginInternal(){'), html.indexOf('\n\nfunction renderTeacherAdminList', html.indexOf('async function doLoginInternal(){')));
const delta = html.slice(html.indexOf('<script id="dastyar-persistent-delta-sync-20261205">'));

assert.match(logout, /__dastyarMarkTeacherBaselineRequired\(user\)/, 'teacher logout must persist a scoped baseline marker');
assert.ok(logout.indexOf('__dastyarMarkTeacherBaselineRequired(user)') < logout.indexOf('user=null'), 'marker must be written before clearing the account');
assert.match(delta, /function tenantScopeValue\(account\)/, 'baseline marker must be tenant-scoped');
assert.match(delta, /marker\.account===baselineAccountKey\(account\)/, 'baseline marker must be account-scoped');
assert.match(delta, /function baselineMarkerStorageKey\(account\)/, 'each teacher account must have an independent logout marker');
assert.match(delta, /localStorage\.setItem\(baselineMarkerStorageKey\(account\)/, 'one teacher logout must not overwrite another teacher marker');
assert.match(delta, /u\.role==='teacher'\?tenantScopeValue\(u\):''/, 'teacher delta cursor must be tenant-scoped without changing manager cursor scope');
assert.match(login, /if\(loginRole==='teacher'&&navigator\.onLine&&!networkFailed&&!loginLocalOnly\)\{/, 'every online teacher login must trigger a full server baseline, regardless of logout marker');
assert.match(login, /await withTimeout\(window\.reloadAll\(\),45000,'teacher-full-server-baseline'\)/, 'teacher re-login must await full baseline');
assert.ok(login.indexOf('await withTimeout(window.reloadAll()') < login.indexOf("if(loginEl) loginEl.classList.add('hidden')"), 'dashboard must remain hidden until baseline succeeds');
assert.match(login, /__dastyarDeltaBaselineTablesSuccess!==true\|\|window\.__dastyarAttendanceFetchWasRemote!==true/, 'baseline must require successful related-table and remote attendance loads');
assert.match(delta, /if\(user\.role==='teacher'&&navigator\.onLine&&!window\.isOffline/, 'every online teacher reload must use a full server baseline');
assert.match(delta, /if\(user\.role==='teacher'&&navigator\.onLine&&!window\.isOffline/, 'forced baseline must run only when online mode is active');
assert.ok(delta.indexOf("if(user.role==='teacher'&&navigator.onLine") < delta.indexOf('if(cursorPresent&&hasLocal)'), 'full server baseline must be checked before incremental-only shortcut');
assert.match(delta, /applyDeltaPage\(events,deltaSessionCurrent\)/, 'delta apply must be session guarded');
assert.match(delta, /if\(!deltaSessionCurrent\(\)\)return false/, 'late delta responses must be ignored');
assert.match(html, /navigator\.onLine&&!window\.__dastyarTeacherForceFullBaseline/, 'offline queue flush must wait until required teacher baseline completes');
assert.match(html, /__dastyarActiveTenantScope=window\.__dastyarTenantScopeValue\?window\.__dastyarTenantScopeValue\(u\):''/, 'active session must be bound to the deployment tenant');
assert.match(sw, /dastyar-shell-v85-20261220-teacher-always-server-baseline/, 'PWA cache must be bumped for the new app shell');
assert.doesNotMatch(logout, /localStorage\.clear|indexedDB\.deleteDatabase|DastyarOffline\.clear/i, 'logout must not clear school data or offline queues');

console.log('Teacher logout full-baseline, tenant/account scope, and stale-delta guards passed.');
