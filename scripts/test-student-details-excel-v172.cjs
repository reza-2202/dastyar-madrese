'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const moduleSource = fs.readFileSync('student-details-excel-export.js', 'utf8');

assert.equal(html.split('onclick="exportStudentDetailsExcel(').length - 1, 2,
  'Only the student list and manager student-data page should expose the new export action.');
for (const expected of [
  "onclick=\"exportStudentDetailsExcel('students')\"",
  "onclick=\"exportStudentDetailsExcel('admin')\"",
  "onclick=\"printStudentList('full')\"",
  "onclick=\"downloadStudentRosterWord('full')\"",
  '<script defer src="student-details-excel-export.js"></script>'
]) assert.ok(html.includes(expected), 'Missing existing/new UI action: ' + expected);

assert.ok(sw.includes('dastyar-shell-v173-20270101-remove-global-word-panel'));
assert.ok(sw.includes("BASE + 'student-details-excel-export.js'"));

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
]) assert.ok(moduleSource.includes(required), 'Missing Excel feature: ' + required);

for (const forbidden of ['MutationObserver', 'reloadAll(', 'localStorage', 'indexedDB', 'supabase', 'fetch(']) {
  assert.ok(!moduleSource.includes(forbidden), 'Export module must not contain: ' + forbidden);
}
assert.ok(moduleSource.includes('global.myStudents()'), 'Teacher exports must use the existing authorized class scope.');
assert.ok(moduleSource.includes('global.studentDataAdmin()'), 'Manager export must retain its existing admin-only guard.');

console.log('PASS: student details export is isolated, read-only, scoped, filterable, RTL, frozen, styled and includes dropdowns plus editable custom columns.');
