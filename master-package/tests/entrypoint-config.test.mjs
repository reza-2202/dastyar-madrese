import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const parents = fs.readFileSync(new URL('../../parents.html', import.meta.url), 'utf8');

function assertConfigBootstrap(html, label) {
  const configAt = html.indexOf('<script src="./school-config.js"></script>');
  const runtimeAt = html.indexOf('<script src="./master-package/runtime/school-config-runtime.js"></script>');
  assert.ok(configAt >= 0, label + ' must load generated school config');
  assert.ok(runtimeAt > configAt, label + ' must load validator after config');
  const appScriptAt = html.indexOf('<script', runtimeAt + 1);
  assert.ok(appScriptAt > runtimeAt, label + ' must continue with application scripts after config');
}

test('main application bootstraps generated school config before application code', () => {
  assertConfigBootstrap(app, 'main app');
  assert.match(app, /const SB_URL = DASTYAR_CONFIG\.backend\.supabaseUrl;/);
  assert.match(app, /const SB_KEY = DASTYAR_CONFIG\.backend\.publishableKey;/);
  assert.match(app, /const PRINCIPAL = DASTYAR_CONFIG\.school\.principalDisplayName/);
});

test('parent portal uses the same school backend config', () => {
  assertConfigBootstrap(parents, 'parent portal');
  assert.match(parents, /var SB_URL=DASTYAR_CONFIG\.backend\.supabaseUrl;/);
  assert.match(parents, /var SB_KEY=DASTYAR_CONFIG\.backend\.publishableKey;/);
});

test('school-one Supabase project and key are not hard-coded in either page', () => {
  for (const [label, html] of [['main app', app], ['parent portal', parents]]) {
    assert.doesNotMatch(html, /ulaxykeiusmihfvuxnxy\.supabase\.co/i, label);
    assert.doesNotMatch(html, /sb_publishable_7T0rFOE6BDPqyym3CjSRKQ_DwOV_TN0/, label);
  }
});
