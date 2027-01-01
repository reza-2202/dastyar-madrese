'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const moduleSource = fs.readFileSync('student-details-excel-export.js', 'utf8');

assert.equal((html.match(/onclick="exportStudentDetailsExcel\\(/g) || []).length, 2,
  'Only the student list and manager student-data page should expose the new export action.');
assert.match(html, /onclick="exportStudentDetailsExcel\\('students'\\)"/,
  'The student list should export the currently available student scope.');
assert.match(html, /onclick="exportStudentDetailsExcel\\('admin'\\)"/,
  'The manager data tools page should export the full manager student list.');
assert.match(html, /onclick="printStudentList\\('full'\\)"/, 'The existing print action must remain.');
assert.match(html, /onclick="downloadStudentRosterWord\\('full'\\)"/, 'The existing Word action must remain.');
assert.match(html, /<script defer src="student-details-excel-export.js"><\\/script>/,
  'The isolated export module should load as a deferred script.');

assert.match(sw, /dastyar-shell-v172-20270101-student-details-excel/,
  'The service-worker shell cache must be versioned for the new module.');
assert.match(sw, /BASE \\+ 'student-details-excel-export\\.js'/,
  'The new module should be included in the app-shell precache.');

for (const required of [
  'global.exportStudentDetailsExcel',
  'new ExcelJS.Workbook()',
  'sheet.autoFilter',
  'sheet.dataValidations.add',
  "rightToLeft: true",
  "state: 'frozen'",
  "CUSTOM_COLUMN_COUNT = 20",
  "'مدیریت ستون‌ها'!B",
  'شیعه',
  'اهل سنت',
  'تحصیلات پدر',
  'تحصیلات مادر',
  'شغل پدر',
  'شغل مادر',
  'وضعیت مالی',
  'نام سرپرست دانش‌آموز',
  'نسبت سرپرست',
  'workbook.xlsx.writeBuffer()'
]) {
  assert.ok(moduleSource.includes(required), 'Excel export module must include: ' + required);
}

assert.doesNotMatch(moduleSource, /MutationObserver|reloadAll\\s*\\(|localStorage|indexedDB|supabase|fetch\\s*\\(/i,
  'The export module must not install global observers, refresh data, access storage, or call the backend.');
assert.match(moduleSource, /global\\.myStudents\\(\\)/,
  'Teacher exports must use the existing authorized class scope.');
assert.match(moduleSource, /studentDataAdmin\\(\\)/,
  'The manager data export must retain the existing manager-only authorization guard.');

console.log('PASS: student details export is isolated, read-only, scoped, filterable, RTL, frozen, styled and includes dropdowns plus editable custom columns.');
