'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');

const deltaStart = html.indexOf('async function refreshDeltaUi(result,isCurrent){');
const deltaEnd = html.indexOf('async function fetchAuthorizedDeltaPage', deltaStart);
assert(deltaStart >= 0 && deltaEnd > deltaStart, 'delta UI refresh function was not found');
const delta = html.slice(deltaStart, deltaEnd);
assert(delta.includes('window.__dastyarHomeworkCenterRefreshPending=true'), 'delta changes must mark homework center as stale');
assert(delta.includes('window.__dastyarClasswideHomeworkRefreshPending=true'), 'delta changes must mark classwide homework as stale');
assert(delta.indexOf("if(pageId==='homework')") < delta.indexOf('await window.dastyarLoadHomeworkCenter(true)'), 'delta path must defer homework reads unless homework page is active');

const flushStart = html.indexOf('async function flushDastyarDashboardRealtimeChanges(){');
const flushEnd = html.indexOf('// اتصال Realtime', flushStart);
assert(flushStart >= 0 && flushEnd > flushStart, 'Realtime refresh function was not found');
const flush = html.slice(flushStart, flushEnd);
const teacherStart = flush.indexOf('if(!isManager){');
const managerStart = flush.indexOf('if(isManager){', teacherStart);
assert(teacherStart >= 0 && managerStart > teacherStart, 'teacher and manager Realtime branches were not found');
const teacher = flush.slice(teacherStart, managerStart);
assert(teacher.includes("if(currentTeacherPageId==='homework')"), 'teacher Realtime must gate homework reads on the active page');
assert(teacher.includes('window.__dastyarHomeworkCenterRefreshPending=true'), 'teacher Realtime must preserve a pending refresh');
assert(teacher.indexOf("if(currentTeacherPageId==='homework')") < teacher.indexOf('await window.dastyarLoadHomeworkCenter(true)'), 'teacher homework query must only run on the homework page');

const manager = flush.slice(managerStart);
assert(manager.includes("else if(pageId==='homework'&&(dirty.sa_homework_tasks"), 'manager Realtime must gate homework refresh by relevant dirty tables and active page');
assert(manager.includes("pageId!=='homework'){\n        window.__dastyarHomeworkCenterRefreshPending=true"), 'manager off-page events must defer, not fetch');
assert(!manager.includes("pageId!=='homework'&&typeof window.dastyarLoadHomeworkCenter"), 'manager must not fetch homework off-page');

const centerStart = html.indexOf('async function loadCenter(force){');
const centerEnd = html.indexOf('function shareText(', centerStart);
const center = html.slice(centerStart, centerEnd);
assert(center.includes('window.__dastyarHomeworkCenterRefreshPending'), 'homework center must honor pending refresh on next open');
assert(center.includes('window.__dastyarHomeworkCenterRefreshPending=false'), 'homework center must clear pending state after successful fetch');

const classwideTarget = html.indexOf('window.dastyarLoadClasswideHomework=function(force)');
const classwideStart = html.lastIndexOf('async function load(force){', classwideTarget);
const classwide = html.slice(classwideStart, classwideTarget);
assert(classwide.includes('!window.__dastyarClasswideHomeworkRefreshPending'), 'classwide cache must be bypassed when refresh is pending');
assert(classwide.includes('window.__dastyarClasswideHomeworkRefreshPending=false'), 'classwide loader must clear pending state after successful fetch');

console.log('Homework off-page refresh deferral regression checks passed.');
