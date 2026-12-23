'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');

const usersStart = html.indexOf('async function ensureUsersFromServer(force){');
const usersEnd = html.indexOf('\nfunction myClasses()', usersStart);
assert(usersStart >= 0 && usersEnd > usersStart, 'force-aware users refresh function was not found');
const users = html.slice(usersStart, usersEnd);
assert(users.includes('if(!force&&__dastyarUsersFetchAt'), 'normal calls must retain the users cache TTL while forced refresh bypasses it');
assert(users.includes("sb.from('sa_users').select('*').limit(500)"), 'user refresh must remain scoped to the users table');
assert(users.includes('r.data.length'), 'an unexpected empty server response must not erase the local user cache');
assert(users.includes("var requestEpoch=__dastyarSessionEpoch;") &&
       users.includes("return requestEpoch===__dastyarSessionEpoch&&requestUserId===String(user&&(user.id||user.username)||'');") &&
       users.includes("if(!requestStillCurrent())return (cache.users||[]).length;"),
  'a users-directory request started in a previous session must not mutate a later role cache');
assert(users.includes("if(user&&(user.role==='admin'||user.role==='manager')){") &&
       users.includes("if(typeof persistLocalSchoolCache==='function')persistLocalSchoolCache();"),
  'only an active manager session may persist the school snapshot after a users refresh');
assert(!users.includes('DastyarOffline.saveSnapshot'),
  'users-only refresh must not bypass the role-aware snapshot persistence path');

const flushStart = html.indexOf('async function flushDastyarDashboardRealtimeChanges(){');
const flushEnd = html.indexOf('// اتصال Realtime', flushStart);
assert(flushStart >= 0 && flushEnd > flushStart, 'manager Realtime refresh function was not found');
const flush = html.slice(flushStart, flushEnd);
const managerStart = flush.indexOf('if(isManager){');
const teacherStart = flush.indexOf('if(!isManager){');
assert(managerStart > teacherStart, 'manager Realtime branch was not found');
const manager = flush.slice(managerStart);
const refLine = manager.match(/var requiresFullReferenceRefresh=([^;]+);/);
assert(refLine, 'manager reference refresh policy was not found');
assert(refLine[1].includes("sa_parent_contacts"), 'parent contacts must retain the full-reference fallback');
assert(!refLine[1].includes('sa_users')&&!refLine[1].includes('sa_classes')&&!refLine[1].includes('sa_weekly_schedules'), 'users/classes/schedules must not trigger full reloadAll');
assert(manager.includes('await ensureUsersFromServer(true)'), 'user events must refresh only the users table');
assert(manager.includes("k!=='sa_users'&&k!=='sa_weekly_schedules'"), 'user/schedule events must be excluded from generic full-section fetch');
assert(manager.includes('await loadWeeklySchedules(true)'), 'schedule events must refresh only the schedule dataset');
assert(!manager.includes("k!=='sa_classes'"), 'class events must remain in the scoped table refresh list');
assert(html.includes("allowedRefreshTables=['sa_attendance','sa_scores','sa_competencies','sa_activities','sa_evaluations','sa_discipline','sa_finance','sa_student_guidance','sa_students','sa_classes']"), 'existing refresh helper must support scoped class refresh');
assert(manager.includes("if((dirty.sa_users||dirty.sa_classes)&&typeof renderTeacherAdminList==='function')renderTeacherAdminList()"), 'manager teacher list must rerender after user/class changes');
assert(manager.includes("if((dirty.sa_users||dirty.sa_classes)&&typeof fillTeacherSelect==='function')fillTeacherSelect()"), 'teacher selector must rerender after user/class changes');

console.log('Manager reference-refresh regression checks passed.');
