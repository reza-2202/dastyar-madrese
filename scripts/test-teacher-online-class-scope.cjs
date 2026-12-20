'use strict';
const fs = require('node:fs');
const html = fs.readFileSync('index.html', 'utf8');
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
const reloadStart = html.indexOf('async function reloadAll(){');
const reloadEnd = html.indexOf('\nfunction setRole(', reloadStart);
assert(reloadStart >= 0 && reloadEnd > reloadStart, 'reloadAll() could not be located');
const reload = html.slice(reloadStart, reloadEnd);
assert(reload.includes("sb.from('sa_classes').select('*').eq('teacher_user',teacherUsername)"), 'online fallback by exact teacher username is missing');
assert(reload.includes("sb.from('sa_classes').select('*').eq('teacher_name',teacherFullName)"), 'online fallback by exact teacher full name is missing');
assert(reload.includes('teacherClassIds=resolvedClassRows.map(function(row){return String(row.id).trim();})'), 'resolved server class IDs are not used for scoped student/data reads');
assert(reload.indexOf('teacherClassIds=resolvedClassRows.map') < reload.indexOf("sb.from('sa_students').select('*').in('class_id',teacherClassIds)"), 'student query runs before teacher class scope is resolved');
assert(reload.includes('classPageConfig') && reload.includes('fillSelects();') && reload.includes('Promise.resolve().then(config.loader)'), 'active teacher class page is not hydrated after delayed online baseline load');
const fillStart = html.indexOf('function fillSelects(){');
const fillEnd = html.indexOf('\nfunction renderAttendanceClassList()', fillStart);
assert(fillStart >= 0 && fillEnd > fillStart, 'fillSelects() could not be located');
const fill = html.slice(fillStart, fillEnd);
assert(fill.includes('const previousValue=String(el.value||\'\')'), 'class selector values are not captured before refresh');
assert(fill.includes('if(previousValue&&Array.from(el.options||[]).some'), 'valid selected class is not preserved on selector refresh');
console.log('Teacher online class-scope recovery regression tests passed.');
