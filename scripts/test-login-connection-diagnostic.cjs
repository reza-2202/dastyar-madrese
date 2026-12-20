'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const loginUi = html.slice(html.indexOf('id="login-conn-status"'), html.indexOf('<div class="demo">', html.indexOf('id="login-conn-status"')));
const diag = html.slice(html.indexOf('/* Safe login diagnostics:'), html.indexOf('async function init(){', html.indexOf('/* Safe login diagnostics:')));
const reportFields = diag.slice(diag.indexOf('var report={'), diag.indexOf('};', diag.indexOf('var report={')));
const login = html.slice(html.indexOf('async function doLogin(){'), html.indexOf('async function doLoginInternal(){', html.indexOf('async function doLogin(){')));
const init = html.slice(html.indexOf('async function init(){'), html.indexOf('function updateOfflineBadgeSafe(){', html.indexOf('async function init(){')));

assert.match(loginUi, /copyDastyarLoginDiagnostic/, 'login screen must expose a diagnostic report action');
assert.match(diag, /loginClicks/, 'diagnostics must record whether the login click handler ran');
assert.match(diag, /probeState/, 'diagnostics must record the server probe state');
assert.match(diag, /lastErrorType/, 'diagnostics must record a safe error type');
assert.doesNotMatch(reportFields, /username|password|studentName|teacherName|access_token|apikey|student_id|teacher_id/i, 'diagnostic report fields must not include credentials, names, or identifiers');
assert.match(login, /loginClicks=\(Number\(diag\.loginClicks\)\|\|0\)\+1/, 'login handler must record each click');
assert.match(login, /updateLoginConnStatus\\(/, 'login click must visibly change the status message');
assert.match(init, /connection-probe-start/, 'startup must mark probe start');
assert.match(init, /connection-probe-success/, 'startup must mark probe success');
assert.match(init, /connection-probe-failed/, 'startup must mark probe failure');
assert.match(html, /try\{setupAllDateDropdowns\(\);\}catch\(dateSetupError\)/, 'date dropdown setup errors must not prevent login initialization');
assert.match(sw, /dastyar-shell-v86-20261220-login-diagnostic/, 'PWA shell cache must be bumped for diagnostic UI');
console.log('Safe login diagnostics, probe-stage tracking, and guarded startup checks passed.');
