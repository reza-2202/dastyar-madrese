'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');

const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');
const moduleSource = fs.readFileSync('student-details-excel-export.js', 'utf8');

assert.equal(html.split('onclick="exportStudentDetailsExcel(').length - 1, 2,
  'Only the student list and manager student-data page should expose the new export action.');
assert.ok(html.includes('onclick="exportStudentDetailsExcel(\\'students\\')"'));
assert.ok(html.includes('onclick="exportStudentDetailsExcel(\\'admin\\')"'));
assert.ok(html.includes('onclick="printStudentList(\\'full\\')"'), 'Existing print action must remain.');
assert.ok(html.includes('onclick="downloadStudentRosterWord(\\'full\\')"'), 'Existing Word action must remain.');
assert.ok(html.includes('<script defer src="student-details-excel-export.js"></script>'));
assert.ok(sw.includes('dastyar-shell-v172-20270101-student-details-excel'));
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

global.window = global;
global.ExcelJS = ExcelJS;
global.cache = {
  classes: [{ id: 'c1', label: 'اول الف' }, { id: 'c2', label: 'دوم ب' }],
  students: [
    { id: 's1', class_id: 'c1', first_name: 'علی', last_name: 'رضایی', code: '001', father_job: 'کارمند', father_education: 'دیپلم', religion: 'شیعه', low_income: true, father_phone: '09120000001', guardian_phone: '09120000002', password: 'must-not-export', photo: 'data:image/png;base64,hidden' },
    { id: 's2', class_id: 'c2', first_name: 'سارا', last_name: 'محمدی', code: '002', mother_job: 'معلم', mother_education: 'کارشناسی', religion: 'اهل سنت', low_income: false }
  ]
};
global.user = { role: 'admin' };
global.studentDataAdmin = () => true;
global.myStudents = () => [global.cache.students[0]];
global.sortStudentsByLastName = list => list.slice();
global.toast = () => {};
global.document = { getElementById: () => null };
let downloaded = null;
global.downloadExcelBlob = (blob, filename) => { downloaded = { blob, filename }; };

require('../student-details-excel-export.js');

function findColumn(sheet, title) {
  for (let column = 1; column <= sheet.columnCount; column++) {
    const value = sheet.getCell(1, column).value;
    if (value === title) return column;
  }
  return 0;
}

(async () => {
  await global.exportStudentDetailsExcel('admin');
  assert.ok(downloaded && downloaded.blob, 'Admin export should produce a downloadable XLSX blob.');
  assert.match(downloaded.filename, /\\.xlsx$/i);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await downloaded.blob.arrayBuffer()));
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['اطلاعات دانش‌آموزان', 'مدیریت ستون‌ها', 'راهنمای فایل']);

  const main = workbook.getWorksheet('اطلاعات دانش‌آموزان');
  const manager = workbook.getWorksheet('مدیریت ستون‌ها');
  assert.equal(main.getRow(2).getCell(1).value, 'اول الف');
  assert.equal(main.getRow(3).getCell(1).value, 'دوم ب');
  assert.ok(main.autoFilter, 'Student sheet must have column filters.');
  assert.equal(main.views[0].rightToLeft, true, 'Student sheet must be RTL.');
  assert.equal(main.views[0].state, 'frozen', 'Student sheet must freeze the header and leading columns.');
  assert.equal(main.getRow(1).getCell(1).fill.fgColor.argb, 'FF174A7E');
  assert.equal(main.getRow(2).getCell(1).fill.fgColor.argb, 'FFEAF3FF');
  assert.equal(main.getRow(3).getCell(1).fill.fgColor.argb, 'FFFFFFFF');

  const religionCol = findColumn(main, 'مذهب');
  const fatherEducationCol = findColumn(main, 'تحصیلات پدر');
  const motherEducationCol = findColumn(main, 'تحصیلات مادر');
  const fatherJobCol = findColumn(main, 'شغل پدر');
  const motherJobCol = findColumn(main, 'شغل مادر');
  const financialCol = findColumn(main, 'وضعیت مالی');
  const guardianNameCol = findColumn(main, 'نام سرپرست دانش‌آموز');
  const guardianRelationCol = findColumn(main, 'نسبت سرپرست');
  const lowIncomeCol = findColumn(main, 'وضعیت کم‌برخوردار');
  assert.ok([religionCol, fatherEducationCol, motherEducationCol, fatherJobCol, motherJobCol, financialCol, guardianNameCol, guardianRelationCol, lowIncomeCol].every(Boolean),
    'All requested student and supplemental columns must exist.');
  assert.equal(main.getRow(2).getCell(religionCol).value, 'شیعه');
  assert.equal(main.getRow(2).getCell(fatherEducationCol).value, 'دیپلم');
  assert.equal(main.getRow(2).getCell(fatherJobCol).value, 'کارمند');
  assert.equal(main.getRow(2).getCell(lowIncomeCol).value, 'بله');
  assert.equal(main.getRow(2).getCell(financialCol).value, '');
  assert.equal(main.getRow(2).getCell(guardianNameCol).value, '');

  const validationModel = main.dataValidations.model;
  assert.ok(validationModel && Object.keys(validationModel).length >= 8,
    'Dropdown validations should be embedded in the XLSX for the requested fields.');
  const customHeader = main.getRow(1).getCell(main.columnCount - 19).value;
  assert.equal(customHeader.formula, "'مدیریت ستون‌ها'!B2",
    'The first custom header should be linked to the manager sheet.');
  assert.equal(manager.getCell('B2').value, 'ستون سفارشی ۱');
  assert.equal(manager.getCell('B21').value, 'ستون سفارشی ۲۰');
  assert.equal(main.columnCount, findColumn(main, 'ستون سفارشی ۲۰'),
    'All 20 editable custom columns should be present.');
  assert.equal(findColumn(main, 'password'), 0, 'Authentication fields must not be exported.');
  assert.equal(findColumn(main, 'id'), 0, 'Internal record IDs must not be exported.');

  downloaded = null;
  global.user = { role: 'teacher' };
  await global.exportStudentDetailsExcel('students');
  assert.ok(downloaded && downloaded.blob, 'Teacher export should remain available for the teacher class scope.');
  const teacherWorkbook = new ExcelJS.Workbook();
  await teacherWorkbook.xlsx.load(Buffer.from(await downloaded.blob.arrayBuffer()));
  assert.equal(teacherWorkbook.getWorksheet('اطلاعات دانش‌آموزان').rowCount, 2,
    'Teacher export must contain only the authorized myStudents() list.');

  downloaded = null;
  global.studentDataAdmin = () => false;
  await global.exportStudentDetailsExcel('admin');
  assert.equal(downloaded, null, 'The manager data-tools export must preserve its existing admin-only guard.');

  console.log('PASS: generated XLSX workbook includes the expected sheets, filters, freeze panes, RTL styling, alternating rows, dropdowns, custom columns and access scoping.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
