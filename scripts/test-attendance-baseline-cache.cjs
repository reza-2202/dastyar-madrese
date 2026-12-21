'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const loaderStart = html.indexOf('function attendanceBaselineScopeKey(classIds){');
const loaderEnd = html.indexOf('function teacherScopedSnapshotKey(target){', loaderStart);
assert(loaderStart >= 0 && loaderEnd > loaderStart, 'Attendance baseline cache helpers were not found.');
const loader = html.slice(loaderStart, loaderEnd);
assert(loader.includes('window.__dastyarAttendanceBaselineCache'), 'The session baseline cache metadata is missing.');
assert(loader.includes('Date.now()-Number(baselineMeta.fetchedAt||0)<300000'), 'The five-minute baseline reuse window is missing.');
assert(loader.includes('baselineMeta.scope===baselineScope'), 'Attendance cache must be scoped by role, user, and teacher class IDs.');
assert(loader.includes('return {data:cache.attendance.slice(),error:null,cached:true,baselineCache:true};'), 'A cache hit must return the latest in-memory attendance rows.');
assert(loader.includes("window.__dastyarAttendanceBaselineCache={scope:baselineScope,fetchedAt:Date.now()};"), 'A successful remote baseline must establish the cache timestamp.');
assert(loader.includes("return await useLocalAttendanceSnapshot('نسخه محلی سوابق حضور و غیاب در دسترس نیست.');"), 'Offline mode must use local attendance without a server request.');
assert(html.includes("invalidateAttendanceBaselineCache('session-view-cleared');"), 'Changing/clearing session view must invalidate the previous baseline.');
assert(html.includes("invalidateAttendanceBaselineCache('attendance-approval-updated');"), 'An online attendance approval mutation must force the next baseline refresh.');
assert(!loader.includes('localStorage.removeItem') && !loader.includes('DastyarOffline.clear'), 'The attendance optimization must not remove local data or pending queues.');
console.log('PASS attendance baseline cache scope, freshness, offline safety, and invalidation checks');
