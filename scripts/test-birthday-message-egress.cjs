'use strict';
const fs = require('node:fs');
const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map(m => m[2] || '');
const source = scripts.join('\n');
function assert(ok, message) { if (!ok) throw new Error(message); }

const birthdayStart = source.indexOf('window.loadTeacherBirthdayReminders=async function(){');
const birthdayEnd = source.indexOf('async function dismissStudentBirthdayReminders(){', birthdayStart);
assert(birthdayStart >= 0 && birthdayEnd > birthdayStart, 'Birthday reminder loader was not found.');
const birthday = source.slice(birthdayStart, birthdayEnd);
const pendingAt = birthday.indexOf('sa_birthday_reminders_dismiss');
const checkedAt = birthday.indexOf('alreadyChecked=false');
const listAt = birthday.indexOf('sa_birthday_reminders_list');
assert(pendingAt >= 0 && checkedAt > pendingAt && listAt > checkedAt, 'Queued dismissals must sync before the per-slot list-cache short circuit.');
assert(/if\(pendingResult\.error\)throw pendingResult\.error/.test(birthday), 'Failed dismissal sync must preserve the pending queue and avoid falsely clearing it.');
assert(/localStorage\.removeItem\(pendingKey\)/.test(birthday), 'Successfully synced dismissal queue is not cleared.');
assert(/cacheDateKey='dastyar_birth_reminders_cache_date_'\+encodeURIComponent\(username\)/.test(birthday), 'Birthday cache freshness must be tracked per teacher.');
assert(/cacheFetchedToday=localStorage\.getItem\(cacheDateKey\)===tehranDateKey/.test(birthday), 'A missing or stale local cache must not count as a successful daily fetch.');
assert(/if\(cacheFetchedToday&&\(!afterGenerationWindow\|\|alreadyChecked\)\)\{loadLocal\(\);return;\}/.test(birthday), 'The same-day cache guard must prevent repeated pre-07:05 reads and permit the post-generation refresh.');
assert(/dailyFailureKey=dailyCheckKey\+':server402'/.test(birthday), 'A same-day quota failure key must be isolated per teacher.');
assert(/if\(failedForToday\)\{loadLocal\(\);return;\}/.test(birthday), 'A 402 failure must not trigger repeated list/dismiss requests on every dashboard open that day.');
assert(/afterGenerationWindow&&\(birthdayErrorStatus===402/.test(birthday) && /localStorage\.setItem\(dailyFailureKey,tehranDateKey\)/.test(birthday), 'Only post-generation quota/resource-limit failures must activate the daily retry guard.');
assert(/if\(afterGenerationWindow\)\{try\{localStorage\.setItem\(dailyCheckKey,tehranDateKey\)/.test(birthday), 'A pre-generation read must not suppress the post-generation refresh.');
assert(/localStorage\.removeItem\(dailyFailureKey\)/.test(birthday), 'A successful post-generation list fetch must clear the prior failure marker.');

assert(/afterGenerationWindow=tehranClock\.hour>7\|\|\(tehranClock\.hour===7&&tehranClock\.minute>=5\)/.test(birthday), 'The post-generation daily refresh must begin at 07:05 Tehran.');
assert(!/if\(tehranClock\.hour<7\|\|\(tehranClock\.hour===7&&tehranClock\.minute<5\)\)\{loadLocal\(\);return;\}/.test(birthday), 'Previously generated reminders must remain fetchable before 07:05.');
assert(/scheduleNextBirthdayReminderRun\(tehranClock\)/.test(birthday), 'An open teacher dashboard must schedule its single 07:00 refresh.');
assert((birthday.match(/sa_birthday_reminders_list/g) || []).length === 1, 'Birthday list should have only one RPC call site.');

const clockStart = source.indexOf('function birthdayReminderTehranClock(){');
const clockEnd = source.indexOf('window.__dastyarBirthdayReminderRecords=', clockStart);
const clock = source.slice(clockStart, clockEnd);
assert(/timeZone:'Asia\/Tehran'/.test(clock), 'Birthday schedule must use Tehran local time.');
assert(/clock\.hour===7&&clock\.minute>=5/.test(clock), 'Birthday timer must stop scheduling after 07:00.');
const migration = fs.readFileSync('supabase/migrations/20261205150114_birthday_reminders_once_daily.sql', 'utf8');
assert(migration.includes("cron.alter_job(1, '30 3 * * *'"), 'Database cron must run only once at 03:30 UTC (07:00 Tehran).');
assert(!migration.includes('UPDATE cron.job'), 'Cron migration must use the supported pg_cron API.');
assert(migration.includes('v_jobs <> 1'), 'Cron migration must fail safely unless exactly one expected job exists.');
const rollback = fs.readFileSync('supabase/rollback/20261205150114_birthday_reminders_once_daily.sql', 'utf8');
assert(rollback.includes("cron.alter_job(1, '30 3,14,19 * * *'"), 'Rollback must restore the previous three-run schedule.');

const dismissStart = source.indexOf('async function dismissStudentBirthdayReminders(){');
const dismissEnd = source.indexOf('function checkUpcomingStudentBirthdays(){', dismissStart);
const dismiss = source.slice(dismissStart, dismissEnd);
assert(/DastyarOffline\.isLocalOnly\(\)/.test(dismiss), 'Birthday dismissal must queue while local-only mode is active.');

const realtimeStart = source.indexOf('async function flushDastyarDashboardRealtimeChanges(){');
const realtimeEnd = source.indexOf('// اتصال Realtime مستقل', realtimeStart);
const realtime = source.slice(realtimeStart, realtimeEnd);
const invalidateAt = realtime.indexOf('window.__urgentServerCache.at=0');
const renderAt = realtime.indexOf('await renderTeacherNotices()');
assert(invalidateAt >= 0 && renderAt > invalidateAt, 'Realtime message events must invalidate the teacher message cache before rendering.');
assert(/if\(dirty\.sa_messages\)/.test(realtime), 'Realtime message invalidation is not scoped to message-change events.');

console.log('Birthday and message egress regression checks passed.');
