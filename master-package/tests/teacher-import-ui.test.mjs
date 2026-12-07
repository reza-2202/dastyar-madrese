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


test('shows and binds the preview only for an authorized manager on the teacher accounts page', () => {
  function buildSandbox(role) {
    const listeners = {};
    const card = { style: {} };
    const page = { classList: { contains: () => true } };
    const file = { files: [], value: '', addEventListener: (name, fn) => { listeners[name] = fn; } };
    const status = { textContent: '' };
    const output = { innerHTML: '' };
    const elements = {
      'teacher-import-preview-card': card,
      'page-teacheraccounts': page,
      'teacher-import-file': file,
      'teacher-import-preview-status': status,
      'teacher-import-preview-output': output
    };
    const document = { readyState: 'complete', getElementById: id => elements[id] || null };
    const module = { exports: {} };
    const root = {
      document,
      DASTYAR_TEACHER_IMPORT_CONTEXT: () => ({ user: { role }, cache: { classes: [], users: [] } })
    };
    vm.runInNewContext(uiSource, { module, ...root, document });
    return { card, listeners };
  }

  const manager = buildSandbox('manager');
  assert.equal(manager.card.style.display, 'block');
  assert.equal(typeof manager.listeners.change, 'function');

  const teacher = buildSandbox('teacher');
  assert.equal(teacher.card.style.display, 'none');
  assert.equal(teacher.listeners.change, undefined);
});
