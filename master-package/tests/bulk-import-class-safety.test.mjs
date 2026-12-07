import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');

test('bulk text import never chooses the first class implicitly', () => {
  const helper = html.match(/function ensureFallbackClass\(\)\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
  assert.match(helper, /return defaultClassId\(\);/);
  assert.doesNotMatch(helper, /classes\[0\]/);
  assert.match(html, /var classId=currentClass\|\|defaultClassId\(\);/);
  assert.match(html, /if\(!classId\) return \{type:'need_class'\};/);
  assert.match(html, /var currentClass=defaultClassId\(\);/);
});

test('bulk class selector remains empty until the manager chooses a default', () => {
  const fill = html.match(/window\.fillBulkClasses=function\(\)\s*\{[\s\S]*?\n\};/)?.[0] ?? '';
  assert.ok(fill, 'bulk class selector initializer exists');
  assert.match(fill, /if\(cur\) sel\.value=cur;/);
  assert.doesNotMatch(fill, /sel\.value=classes\[0\]\.id/);
});
