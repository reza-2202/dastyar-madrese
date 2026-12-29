'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

assert.match(html, /id="rp-student-search"/, 'The report page must provide a student search input.');
assert.match(html, /id="rp-student-select"/, 'The report page must use a dropdown to select one student at a time.');
assert.match(html, /تعداد درس‌های این کارنامه/, 'The selected student form must show the real lesson count.');
assert.match(html, /function selectAllReportPrint\(checked\)/, 'Bulk select/deselect for report printing must exist.');
assert.match(html, /onclick="printReports\(\)"/, 'The selected report cards must be printable from the bulk-selection panel.');
assert.match(html, /rp-print-student-check/, 'Individual print selection must remain available.');
assert.match(html, /function restoreReportCompSelection\(\)/, 'Teacher competency selection must be restored.');
assert.match(html, /function refreshReportScoreEditor\(\)/, 'Changing competency selection must refresh the open editor without discarding entered values.');
assert.match(html, /dastyar_report_comp_selection_v1_/, 'Teacher competency selection must persist locally per account.');
assert.match(html, /const selectedComps=getSelectedReportComps\(\)/, 'The score form must use the teacher-selected competencies only.');
assert.match(html, /selectedComps\.forEach\(function\(c\)/, 'Only selected competencies may be written from the editor.');
assert.match(html, /String\(x\.student_id\)!==sid\|\|!selectedCompSet\.has\(String\(x\.name\|\|''\)\)/,
  'Saving a score must preserve previously stored competencies that the teacher did not select.');
assert.match(html, /renderReportStudentsList\(sid\);openScore\(sid\)/,
  'After saving, the same student form must remain available so the teacher can continue without scrolling.');
assert.match(html, /await DastyarOffline\.saveSnapshot\(JSON\.parse\(JSON\.stringify\(cache\)\)\)/,
  'The existing local snapshot persistence path must remain in the score save flow.');
assert.match(html, /sb\.from\('sa_scores'\)\.upsert\(manualRows\)/,
  'The existing score upsert path must remain.');
assert.match(html, /sb\.from\('sa_competencies'\)\.upsert\(compRows\)/,
  'The existing competency upsert path must remain.');
assert.match(sw, /dastyar-shell-v143-20261229-mobile-report-card-flow/,
  'The service-worker shell cache must be versioned so phones can receive the new report UI.');
assert.match(sw, /dastyar-student-photos-v1/,
  'The persistent student photo cache must remain unchanged.');

console.log('PASS: mobile report-card picker, lesson count, selected competencies, safe preservation, and bulk print controls.');
