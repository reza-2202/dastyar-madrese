import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const previewSource = await readFile(new URL('../runtime/teacher-import-preview.js', import.meta.url), 'utf8');
const uiSource = await readFile(new URL('../runtime/teacher-import-ui.js', import.meta.url), 'utf8');
const previewSandbox = { module: { exports: {} } };
vm.runInNewContext(previewSource, previewSandbox);
const uiSandbox = { module: { exports: {} } };
vm.runInNewContext(uiSource, uiSandbox);
const { previewTeacherImport } = previewSandbox.module.exports;
const { renderPreviewHtml } = uiSandbox.module.exports;

test('renders a useful preview summary and row statuses', () => {
  const result = previewTeacherImport([
    { 'نام': 'مینا', 'نام خانوادگی': 'احمدی', 'کد پرسنلی': 'T-10', 'کلاس': 'اول ب' },
    { 'نام': 'سارا', 'نام خانوادگی': 'محمدی' }
  ], { classes: [{ id: 'class-b', name: 'اول ب' }] });
  const html = renderPreviewHtml(result);
  assert.match(html, /آماده بررسی/);
  assert.match(html, /نیازمند بررسی/);
  assert.match(html, /مینا احمدی/);
  assert.match(html, /کل:/);
});

test('escapes spreadsheet-controlled text before placing it in HTML', () => {
  const result = previewTeacherImport([
    { 'نام': '<img src=x onerror=alert(1)>', 'نام خانوادگی': 'آزمایش' }
  ], { classes: [] });
  const html = renderPreviewHtml(result);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('rejects malformed preview data with a static safe message', () => {
  assert.equal(renderPreviewHtml(null), '<p>پیش‌نمایش معتبر نیست.</p>');
});
