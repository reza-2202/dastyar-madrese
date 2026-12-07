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
    deployment: { mode: 'dedicated', origin: 'https://demo.github.io', basePath: '/school-demo/' },
    backend: { provider: 'supabase', supabaseUrl: 'https://demo-project.supabase.co', publishableKey: 'sb_publishable_demo_key_1234567890' },
    storage: { namespace: 'school-demo-001', preserveLegacyNames: false },
    pwa: { name: 'دستیار مدرسه', shortName: 'دستیار', description: 'سامانه آموزشی آزمایشی', themeColor: '#1565C0' }
  };
}

test('school activation installs the provider fetch router after validating school identity', () => {
  const config = validConfig();
  let received = null;
  const context = vm.createContext({
    URL,
    DASTYAR_SCHOOL_CONFIG: config,
    DASTYAR_BACKEND_API: {
      installFetchRouter(value) { received = value; }
    }
  });
  vm.runInContext(runtimeSource, context, { filename: 'school-config-runtime.js' });
  context.DASTYAR_SCHOOL_CONFIG_API.activate();
  assert.equal(received.school.id, 'school-demo-001');
  assert.equal(received.backend.supabaseUrl, 'https://demo-project.supabase.co');
});

test('accepts a complete school-specific public configuration', () => {
  const result = loadApi(validConfig()).validate(validConfig());
  assert.equal(result.valid, true, result.errors.join('\n'));
});

test('getConfig deeply freezes school identity and backend settings after validation', () => {
  const config = validConfig();
  const api = loadApi(config);
  const loaded = api.getConfig();
  assert.equal(Object.isFrozen(loaded), true);
  for (const section of ['school', 'deployment', 'backend', 'storage', 'pwa']) {
    assert.equal(Object.isFrozen(loaded[section]), true, section + ' must be immutable');
  }
  assert.equal(loaded.school.id, 'school-demo-001');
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

test('activate namespaces localStorage and sessionStorage without clearing another school', () => {
  class StorageMock {
    constructor() { this.data = new Map([['dastyar-other-school--keep', 'yes']]); }
    get length() { return this.data.size; }
    key(i) { return Array.from(this.data.keys())[i] ?? null; }
    getItem(k) { return this.data.has(String(k)) ? this.data.get(String(k)) : null; }
    setItem(k, v) { this.data.set(String(k), String(v)); }
    removeItem(k) { this.data.delete(String(k)); }
    clear() { this.data.clear(); }
  }
  const config = validConfig();
  const local = new StorageMock();
  const session = new StorageMock();
  const context = vm.createContext({
    URL, DASTYAR_SCHOOL_CONFIG: config, localStorage: local, sessionStorage: session
  });
  vm.runInContext(runtimeSource, context);
  context.DASTYAR_SCHOOL_CONFIG_API.activate();

  local.setItem('only-me', 'local-value');
  session.setItem('only-me', 'session-value');
  assert.equal(local.getItem('only-me'), 'local-value');
  assert.equal(session.getItem('only-me'), 'session-value');
  let localNamespaceError = null;
  let sessionNamespaceError = null;
  try { local.getItem('dastyar-other-school--keep'); } catch (error) { localNamespaceError = error; }
  try { session.getItem('dastyar-other-school--keep'); } catch (error) { sessionNamespaceError = error; }
  assert.match(String(localNamespaceError && localNamespaceError.message), /another school/);
  assert.match(String(sessionNamespaceError && sessionNamespaceError.message), /another school/);
  assert.equal(local.length, 1);
  assert.equal(session.length, 1);
  assert.equal(local.key(0), 'only-me');
  assert.equal(session.key(0), 'only-me');

  session.clear();
  assert.equal(session.getItem('only-me'), null);
  assert.equal(session.data.get('dastyar-other-school--keep'), 'yes');
  assert.equal(local.getItem('only-me'), 'local-value');
  local.clear();
  assert.equal(local.getItem('only-me'), null);
  assert.equal(local.data.get('dastyar-other-school--keep'), 'yes');
});

test('a reloaded runtime cannot reuse an IndexedDB namespace for a different school', () => {
  class FactoryMock {
    open(name) { return { name }; }
    deleteDatabase(name) { return { name }; }
  }
  const config = validConfig();
  const context = vm.createContext({ URL, DASTYAR_SCHOOL_CONFIG: config, indexedDB: new FactoryMock() });
  vm.runInContext(runtimeSource, context);
  context.DASTYAR_SCHOOL_CONFIG_API.activate();

  const otherSchool = validConfig();
  otherSchool.school.id = 'school-demo-002';
  otherSchool.storage.namespace = 'school-demo-002';
  context.DASTYAR_SCHOOL_CONFIG = otherSchool;
  vm.runInContext(runtimeSource, context);
  assert.throws(
    () => context.DASTYAR_SCHOOL_CONFIG_API.activate(),
    /IndexedDB namespace is already bound to another school/
  );
});

test('activate namespaces IndexedDB open/delete and filters database enumeration', async () => {
  const calls = [];
  class FactoryMock {
    open(name) { calls.push(['open', name]); return { name }; }
    deleteDatabase(name) { calls.push(['delete', name]); return { name }; }
    databases() { return Promise.resolve([{ name: 'dastyar-school-demo-001--offline' }, { name: 'dastyar-other-school--offline' }]); }
  }
  const context = vm.createContext({ URL, DASTYAR_SCHOOL_CONFIG: validConfig(), indexedDB: new FactoryMock() });
  vm.runInContext(runtimeSource, context);
  context.DASTYAR_SCHOOL_CONFIG_API.activate();
  assert.throws(
    () => context.indexedDB.open('dastyar-other-school--offline'),
    /another school/
  );
  context.indexedDB.open('offline');
  context.indexedDB.deleteDatabase('offline');
  assert.deepEqual(calls, [
    ['open', 'dastyar-school-demo-001--offline'],
    ['delete', 'dastyar-school-demo-001--offline']
  ]);
  const names = await context.indexedDB.databases();
  assert.deepEqual(names.map(x => x.name), ['offline']);
});

test('rejects dot-segment deployment base paths', () => {
  for (const basePath of ['/./', '/../']) {
    const config = validConfig();
    config.deployment.basePath = basePath;
    const result = loadApi(config).validate(config);
    assert.equal(result.valid, false, basePath);
    assert.ok(result.errors.some(x => x.includes('dot segments are not allowed')));
  }
});

test('accepts a domain-root deployment base path', () => {
  const config = validConfig();
  config.deployment.basePath = '/';
  const result = loadApi(config).validate(config);
  assert.equal(result.valid, true, result.errors.join('\n'));
});

test('accepts Persian-digit academic year and rejects nonconsecutive years', () => {
  const good = validConfig();
  good.school.academicYear = '۱۴۰۵–۱۴۰۶';
  assert.equal(loadApi(good).validate(good).valid, true);
  const bad = validConfig();
  bad.school.academicYear = '1405-1407';
  const result = loadApi(bad).validate(bad);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(x => x.includes('two consecutive four-digit years')));
});

test('rejects markup in school branding fields', () => {
  const config = validConfig();
  config.school.displayName = '<img src=x>';
  const result = loadApi(config).validate(config);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(x => x.includes('plain text without markup')));
});

test('activate rejects a config for another origin or base path', () => {
  const config = validConfig();
  const wrongOrigin = vm.createContext({ URL, DASTYAR_SCHOOL_CONFIG: config, location: { origin: 'https://other.example', pathname: '/school-demo/' } });
  vm.runInContext(runtimeSource, wrongOrigin);
  assert.throws(() => wrongOrigin.DASTYAR_SCHOOL_CONFIG_API.activate(), /origin does not match/);
  const wrongPath = vm.createContext({ URL, DASTYAR_SCHOOL_CONFIG: config, location: { origin: 'https://demo.github.io', pathname: '/another-school/' } });
  vm.runInContext(runtimeSource, wrongPath);
  assert.throws(() => wrongPath.DASTYAR_SCHOOL_CONFIG_API.activate(), /outside the configured school deployment base path/);
});


test('accepts each supported deployment mode and rejects unknown modes', () => {
  for (const mode of ['dedicated', 'shared', 'hybrid']) {
    const config = validConfig();
    config.deployment.mode = mode;
    const result = loadApi(config).validate(config);
    assert.equal(result.valid, true, mode + ': ' + result.errors.join('\\n'));
  }
  const invalid = validConfig();
  invalid.deployment.mode = 'multi-writer';
  const result = loadApi(invalid).validate(invalid);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(x => x.includes('deployment.mode')));
});
