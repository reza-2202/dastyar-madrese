import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const source = await readFile(new URL('../runtime/teacher-import-preview.js', import.meta.url), 'utf8');
const sandbox = { module: { exports: {} } };
vm.runInNewContext(source, sandbox);
const { previewTeacherImport } = sandbox.module.exports;

const classes = [
  { id: 'class-a', name: 'اول الف', code: '1-A' },
  { id: 'class-b', name: 'اول ب', code: '1-B' }
];

test('maps Persian headers and explicit class names without creating accounts', () => {
  const result = previewTeacherImport([
    { 'نام': 'مینا', 'نام خانوادگی': 'احمدی', 'کد پرسنلی': 'T-10', 'کلاس': 'اول ب', 'درس': 'ریاضی، علوم' }
  ], { classes });
  assert.equal(result.summary.ready, 1);
  assert.deepEqual(result.rows[0].classIds, ['class-b']);
  assert.deepEqual(result.rows[0].subjects, ['ریاضی', 'علوم']);
  assert.equal(result.canCreateAccounts, false);
  assert.equal(result.writesPerformed, 0);
});

test('maps English headers and known roles', () => {
  const result = previewTeacherImport([
    { 'First Name': 'Sara', 'Last Name': 'Smith', 'Employee ID': 'E-2', Role: 'principal', Classes: '1-A' }
  ], { classes });
  assert.equal(result.rows[0].status, 'ready');
  assert.equal(result.rows[0].role, 'principal');
  assert.deepEqual(result.rows[0].classIds, ['class-a']);
});

test('rejects rows with password or secret columns', () => {
  const result = previewTeacherImport([
    { 'نام': 'علی', 'نام خانوادگی': 'رضایی', 'رمز عبور': '12345678' }
  ], { classes });
  assert.equal(result.summary.invalid, 1);
  assert.match(result.rows[0].errors.join(' '), /اطلاعات محرمانه/);
});

test('does not silently assign a missing or unknown class', () => {
  const missing = previewTeacherImport([
    { 'نام': 'علی', 'نام خانوادگی': 'رضایی' }
  ], { classes });
  assert.equal(missing.rows[0].status, 'needs_review');
  assert.deepEqual(missing.rows[0].classIds, []);

  const unknown = previewTeacherImport([
    { 'نام': 'علی', 'نام خانوادگی': 'رضایی', 'کلاس': 'کلاس ناشناخته' }
  ], { classes });
  assert.equal(unknown.rows[0].status, 'invalid');
  assert.match(unknown.rows[0].errors.join(' '), /پیدا نشد/);
});

test('detects duplicates in the input file and against existing teachers', () => {
  const result = previewTeacherImport([
    { 'نام': 'مینا', 'نام خانوادگی': 'احمدی', 'کد پرسنلی': 'T-10' },
    { 'نام': 'سارا', 'نام خانوادگی': 'محمدی', 'کد پرسنلی': 'T-10' },
    { 'نام': 'رضا', 'نام خانوادگی': 'کریمی', 'شماره تماس': '09120000000' }
  ], { classes, existingTeachers: [{ employeeId: 'T-10' }, { phone: '09120000000' }] });
  assert.equal(result.summary.duplicate, 2);
  assert.equal(result.rows[1].status, 'duplicate');
  assert.equal(result.rows[2].status, 'duplicate');
});

test('invalid input shape fails closed and never reports writes', () => {
  const result = previewTeacherImport('not rows', { classes });
  assert.equal(result.summary.invalid, 1);
  assert.equal(result.writesPerformed, 0);
  assert.equal(result.canCreateAccounts, false);
});
