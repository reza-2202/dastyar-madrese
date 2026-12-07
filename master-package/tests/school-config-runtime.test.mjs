import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtimePath = path.resolve(here, '../runtime/school-config-runtime.js');
const runtimeSource = fs.readFileSync(runtimePath, 'utf8');

function loadApi(config) {
  const context = vm.createContext({ URL, DASTYAR_SCHOOL_CONFIG: config });
  vm.runInContext(runtimeSource, context, { filename: 'school-config-runtime.js' });
  return context.DASTYAR_SCHOOL_CONFIG_API;
}

function validConfig() {
  return {
    schemaVersion: 1,
    school: { id: 'school-demo-001', displayName: 'مدرسه آزمایشی', principalDisplayName: '', academicYear: '1405-1406' },
    deployment: { origin: 'https://demo.github.io', basePath: '/school-demo/' },
    backend: { provider: 'supabase', supabaseUrl: 'https://demo-project.supabase.co', publishableKey: 'sb_publishable_demo_key_1234567890' },
    storage: { namespace: 'school-demo-001', preserveLegacyNames: false },
    pwa: { name: 'دستیار مدرسه', shortName: 'دستیار', description: 'سامانه آموزشی آزمایشی', themeColor: '#1565C0' }
  };
}

test('accepts a complete school-specific public configuration', () => {
  const result = loadApi(validConfig()).validate(validConfig());
  assert.equal(result.valid, true, result.errors.join('\n'));
});

test('rejects a school storage namespace that differs from school ID', () => {
  const config = validConfig();
  config.storage.namespace = 'another-school';
  const result = loadApi(config).validate(config);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(x => x.includes('must match school.id')));
});

test('rejects secret/service-role credentials in browser config', () => {
  const config = validConfig();
  config.backend.publishableKey = 'sb_secret_do_not_ship_this_key';
  const result = loadApi(config).validate(config);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(x => x.includes('secret/service-role keys are forbidden')));
});

test('rejects unknown configuration properties', () => {
  const config = validConfig();
  config.school.customerData = true;
  const result = loadApi(config).validate(config);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(x => x.includes('unknown property "customerData"')));
});

test('getConfig fails closed when configuration is absent or invalid', () => {
  const api = loadApi(undefined);
  assert.throws(() => api.getConfig(), /configuration is invalid/);
});
