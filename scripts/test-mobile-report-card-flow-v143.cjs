'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

assert.match(html, /id="rp-student-search"/, 'The report page must provide a student search input.');
assert.match(html, /id="rp-student-select"/, 'The report page must use a dropdown to select one student at a time.');
assert.match(html, /تعداد درس‌های این کارنامه/, 'The selected student form must show the real lesson count.');
assert.match(html, /function selectAllReportPrint\(checked\)/, 'Bulk select/deselect for report printing must exist.');
assert.match(html, /onclick="printSelectedReports\(\)"/, 'The selected report cards must be printable from the bulk-selection panel.');
assert.match(html, /rp-print-student-check/, 'Individual print selection must remain available.');
assert.match(html, /function restoreReportCompSelection\(studentId\)/, 'Teacher competency selection must be restored.');
assert.match(html, /function refreshReportScoreEditor\(\)/, 'Changing competency selection must refresh the open editor without discarding entered values.');
assert.match(html, /dastyar_report_comp_selection_v1_/, 'Teacher competency selection must persist locally per account.');
assert.match(html, /const selectedComps=getSelectedReportComps\(sid\)/, 'The score form must use the teacher selection or this student’s synced competencies.');
assert.match(html, /selectedComps\.forEach\(function\(c\)/, 'Only selected competencies may be written from the editor.');
assert.match(html, /شایستگی‌های قبلاً ثبت‌شده و همگام‌شده همان دانش‌آموز/, 'Previously synced competencies must be auto-selected when no teacher preference exists.');
assert.match(html, /شایستگی‌های انتخاب‌نشده و موارد انتخاب‌شده‌ای که خالی مانده‌اند دست‌نخورده حفظ می‌شوند/, 'Unselected and blank competency records must be preserved.');
assert.match(html, /const selectedReportComps=\(typeof getSelectedReportComps==='function'\?getSelectedReportComps\(sid\):\[\]\)/, 'Printed report cards must read the teacher selected competencies.');
assert.match(html, /selectedReportComps\.indexOf\(String\(x\.name\|\|''\)\.trim\(\)\)>=0/, 'Printed report cards must include only selected competency names, never all six.');
assert.match(html, /function printSelectedReports\(\)/, 'Bulk printing must require at least one explicitly selected student.');
assert.match(html, /renderReportStudentsList\(sid\);openScore\(sid\)/,
  'After saving, the same student form must remain available so the teacher can continue without scrolling.');
assert.match(html, /await DastyarOffline\.saveSnapshot\(JSON\.parse\(JSON\.stringify\(cache\)\)\)/,
  'The existing local snapshot persistence path must remain in the score save flow.');
assert.match(html, /sb\.from\('sa_scores'\)\.upsert\(manualRows\)/,
  'The existing score upsert path must remain.');
assert.match(html, /sb\.from\('sa_competencies'\)\.upsert\(compRows\)/,
  'The existing competency upsert path must remain.');
const saveStart = html.indexOf('async function saveScores(){');
const saveEnd = html.indexOf('function buildReport(sid){', saveStart);
assert.ok(saveStart >= 0 && saveEnd > saveStart, 'The report-card save function must be present.');
const saveBody = html.slice(saveStart, saveEnd);
assert.match(saveBody, /if\(raw===''&&!level\)continue/, 'An untouched blank field must not delete an existing grade.');
assert.match(saveBody, /!manualSubjects\.has\(String\(x\.subject\|\|''\)\)/, 'Grades for subjects not edited must remain in local cache.');
assert.match(saveBody, /replacedRows=oldRows\.filter\(function\(row\).*manualSubjects/, 'Only old rows for explicitly edited subjects may be removed from the server.');
assert.doesNotMatch(saveBody, /from\('sa_competencies'\)\.delete\(/, 'Saving report cards must never delete prior competency rows.');
assert.match(saveBody, /if\(compRows\.length\)\{const up2=await sb\.from\('sa_competencies'\)\.upsert\(compRows\)/, 'Competencies must be updated by upsert only.');
assert.match(sw, /dastyar-shell-v166-20261230-fixed-attendance-row-compact-report-tables/,
  'The service-worker shell cache must be versioned so phones can receive the new report UI.');
assert.match(sw, /dastyar-student-photos-v1/,
  'The persistent student photo cache must remain unchanged.');

console.log('PASS: mobile report-card picker, lesson count, selected competencies, safe preservation, and bulk print controls.');
