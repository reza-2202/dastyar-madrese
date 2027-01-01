'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const moduleSource = fs.readFileSync('student-details-excel-export.js', 'utf8');

assert.equal(html.split('onclick="exportStudentDetailsExcel(').length - 1, 2,
  'Only the student list and manager student-data page should expose the new export action.');
assert.ok(html.includes('onclick="exportStudentDetailsExcel(\'students\')"'),
  'The student list should export the currently available student scope.');
assert.ok(html.includes('onclick="exportStudentDetailsExcel(\'admin\')"'),
  'The manager data tools page should export the full manager student list.');
assert.ok(html.includes('onclick="printStudentList(\'full\')"'), 'The existing print action must remain.');
assert.ok(html.includes('onclick="downloadStudentRosterWord(\'full\')"'), 'The existing Word action must remain.');
assert.ok(html.includes('<script defer src="student-details-excel-export.js"></script>'),
  'The isolated export module should load as a deferred script.');

assert.ok(sw.includes('dastyar-shell-v172-20270101-student-details-excel'),
  'The service-worker shell cache must be versioned for the new module.');
assert.ok(sw.includes("BASE + 'student-details-excel-export.js'"),
  'The new module should be included in the app-shell precache.');

for (const required of [
  'global.exportStudentDetailsExcel',
  'new ExcelJS.Workbook()',
  'sheet.autoFilter',
  'sheet.dataValidations.add',
  'rightToLeft: true',
  "state: 'frozen'",
  'CUSTOM_COLUMN_COUNT = 20',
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

for (const forbidden of ['MutationObserver', 'reloadAll(', 'localStorage', 'indexedDB', 'supabase', 'fetch(']) {
  assert.ok(!moduleSource.includes(forbidden), 'Export module must not contain: ' + forbidden);
}
assert.ok(moduleSource.includes('global.myStudents()'),
  'Teacher exports must use the existing authorized class scope.');
assert.ok(moduleSource.includes('global.studentDataAdmin()'),
  'The manager data export must retain the existing manager-only authorization guard.');

console.log('PASS: student details export is isolated, read-only, scoped, filterable, RTL, frozen, styled and includes dropdowns plus editable custom columns.');
