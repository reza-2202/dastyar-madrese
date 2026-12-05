'use strict';
const fs = require('node:fs');
const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi)].map(m => m[2] || '');
const source = scripts.join('\\n');
function assert(ok, message) { if (!ok) throw new Error(message); }

const birthdayStart = source.indexOf('window.loadTeacherBirthdayReminders=async function(){');
const birthdayEnd = source.indexOf('async function dismissStudentBirthdayReminders(){', birthdayStart);
assert(birthdayStart >= 0 && birthdayEnd > birthdayStart, 'Birthday reminder loader was not found.');
const birthday = source.slice(birthdayStart, birthdayEnd);
const pendingAt = birthday.indexOf('sa_birthday_reminders_dismiss');
const checkedAt = birthday.indexOf('alreadyChecked=false');
const listAt = birthday.indexOf('sa_birthday_reminders_list');
assert(pendingAt >= 0 && checkedAt > pendingAt && listAt > checkedAt, 'Queued dismissals must sync before the per-slot list-cache short circuit.');
assert(/if\\(pendingResult\\.error\\)throw pendingResult\\.error/.test(birthday), 'Failed dismissal sync must preserve the pending queue and avoid falsely clearing it.');
assert(/localStorage\\.removeItem\\(pendingKey\\)/.test(birthday), 'Successfully synced dismissal queue is not cleared.');
assert(/if\\(alreadyChecked\\)\\{loadLocal\\(\\);return;\\}/.test(birthday), 'The one-list-fetch-per-time-slot guard is missing.');
assert((birthday.match(/sa_birthday_reminders_list/g) || []).length === 1, 'Birthday list should have only one RPC call site.');

const dismissStart = source.indexOf('async function dismissStudentBirthdayReminders(){');
const dismissEnd = source.indexOf('function checkUpcomingStudentBirthdays(){', dismissStart);
const dismiss = source.slice(dismissStart, dismissEnd);
assert(/DastyarOffline\\.isLocalOnly\\(\\)/.test(dismiss), 'Birthday dismissal must queue while local-only mode is active.');

const realtimeStart = source.indexOf('async function flushDastyarDashboardRealtimeChanges(){');
const realtimeEnd = source.indexOf('// اتصال Realtime مستقل', realtimeStart);
const realtime = source.slice(realtimeStart, realtimeEnd);
const invalidateAt = realtime.indexOf('window.__urgentServerCache.at=0');
const renderAt = realtime.indexOf('await renderTeacherNotices()');
assert(invalidateAt >= 0 && renderAt > invalidateAt, 'Realtime message events must invalidate the teacher message cache before rendering.');
assert(/if\\(dirty\\.sa_messages\\)/.test(realtime), 'Realtime message invalidation is not scoped to message-change events.');

console.log('Birthday and message egress regression checks passed (9 assertions).');
