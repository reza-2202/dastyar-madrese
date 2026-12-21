'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const reloadStart = html.indexOf('async function reloadAll(){');
const reloadEnd = html.indexOf('\nfunction setRole(', reloadStart);
assert(reloadStart >= 0 && reloadEnd > reloadStart, 'reloadAll was not found.');
const reload = html.slice(reloadStart, reloadEnd);
assert(reload.includes('Promise.resolve(flushPendingAttendanceToServer())'), 'Attendance queue delivery must still start.');
assert(!reload.includes('await flushPendingAttendanceToServer()'), 'The manager baseline must not wait for attendance queue delivery before repainting.');
assert(reload.includes('صف محلی حفظ می‌شود'), 'Queue failures must explicitly preserve local pending writes.');

const navStart = html.indexOf('function scheduleDastyarNavigationWork(token,pageId,task){');
const navEnd = html.indexOf('\nfunction go(p){', navStart);
assert(navStart >= 0 && navEnd > navStart, 'Navigation idle scheduler was not found.');
const scheduler = html.slice(navStart, navEnd);
assert(scheduler.includes('token!==window.__dastyarNavPaintToken'), 'Stale navigation work must be discarded.');
assert(scheduler.includes("active.id!=='page-'+pageId"), 'Navigation work must only run for the currently visible page.');
assert(scheduler.includes('requestIdleCallback(run,{timeout:350})'), 'Page rendering should be deferred until idle with a bounded timeout.');

const goStart = html.indexOf('function go(p){', navEnd);
const goEnd = html.indexOf('\nvar __dastyarLiveSyncTimer', goStart);
const go = html.slice(goStart, goEnd);
for (const page of ['dashboard','teacherreport','parentcontact','monthlyreport','teacheraccounts','teacherperformance','studentdata','students','studentfile','attendance','finance','discipline','activity','evaluation','absentees','charts','documents','chat','weekly','parentmeet','report']) {
  const branchAt = go.indexOf("if(p==='" + page + "')");
  assert(branchAt >= 0, 'Navigation branch is missing for ' + page + '.');
  const nextBranch = go.indexOf("\\n  if(p===", branchAt + 1);
  const branchText = go.slice(branchAt, nextBranch >= 0 ? nextBranch : go.length);
  assert(branchText.includes('scheduleDastyarNavigationWork(navPaintToken,p,function()'), 'Navigation work is not deferred for ' + page + '.');
}
assert(go.includes("scheduleDastyarNavigationWork(navPaintToken,p,function(){fillSelects();renderStudents();});"), 'Student page render must be deferred.');
assert(go.includes("scheduleDastyarNavigationWork(navPaintToken,p,function(){fillSelects();loadAttendance(true);});"), 'Attendance page render must be deferred.');

const loginMarker = 'try{if(typeof refreshDash===\'function\')refreshDash();}catch(e){}';
const loginAt = html.indexOf(loginMarker, html.indexOf('async function doLogin()'));
assert(loginAt >= 0, 'Login must repaint from the completed role-scoped baseline before secondary work.');
const laterSecondary = html.indexOf("if(typeof buildClosedMonthQaEvaluations==='function')", loginAt);
assert(laterSecondary > loginAt, 'Secondary assessment reconciliation must run after the first dashboard repaint.');

const managerPaint = html.indexOf('// The full manager baseline is now authoritative. Refresh the visible dashboard before optional document/delta follow-ups.');
const managerDocs = html.indexOf("if(typeof originalDocsRefresh==='function')", managerPaint);
assert(managerPaint >= 0 && managerDocs > managerPaint, 'Manager dashboard must repaint before optional document and delta follow-ups.');

console.log('PASS role-switch repaint ordering, non-blocking attendance delivery, and cancellable idle navigation checks');
