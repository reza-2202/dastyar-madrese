import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtimePath = path.resolve(here, '../runtime/backend-provider-runtime.js');
const source = fs.readFileSync(runtimePath, 'utf8');

function load(fetchImpl = async () => ({ ok: true })) {
  const calls = [];
  const context = vm.createContext({
    URL,
    Headers,
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return fetchImpl(url, init);
    }
  });
  vm.runInContext(source, context, { filename: 'backend-provider-runtime.js' });
  return { api: context.DASTYAR_BACKEND_API, calls, context };
}

function config(provider = 'supabase') {
  return { school: { id: 'school-demo-001' }, backend: {
    provider,
    supabaseUrl: 'https://school-demo.supabase.co',
    publishableKey: 'sb_publishable_example_key_1234567890'
  } };
}

test('registers Supabase and exposes all supported provider surfaces', () => {
  const { api } = load();
  assert.deepEqual(Array.from(api.providers()), ['supabase']);
  assert.equal(typeof api.rest, 'function');
  assert.equal(typeof api.storage, 'function');
  assert.equal(typeof api.functions, 'function');
});

test('creates the Supabase SDK client only from configured public credentials', () => {
  const { api } = load();
  let received;
  const sdk = { createClient: (...args) => (received = args, { ready: true }) };
  assert.equal(api.createClient(config(), sdk, { auth: { persistSession: false } }).ready, true);
  assert.equal(received[0], 'https://school-demo.supabase.co');
  assert.equal(received[1], 'sb_publishable_example_key_1234567890');
  assert.deepEqual(received[2], { auth: { persistSession: false } });
  assert.throws(() => api.createClient(config(), null), /JavaScript client library is unavailable/);
});

test('routes REST, Storage and Edge Function calls through their own service prefixes', async () => {
  const { api, calls } = load();
  await api.rest(config(), 'sa_students?select=id', { method: 'GET' });
  await api.storage(config(), 'object/school-files/report.pdf', { method: 'GET' });
  await api.functions(config(), 'award-certificate', { method: 'POST', body: '{}' });
  assert.match(calls[0].url, /^https:\/\/school-demo\.supabase\.co\/rest\/v1\/sa_students\?select=id$/);
  assert.match(calls[1].url, /^https:\/\/school-demo\.supabase\.co\/storage\/v1\/object\/school-files\/report\.pdf$/);
  assert.match(calls[2].url, /^https:\/\/school-demo\.supabase\.co\/functions\/v1\/award-certificate$/);
  for (const call of calls) {
    assert.equal(call.init.headers.get('apikey'), config().backend.publishableKey);
    assert.equal(call.init.headers.get('Authorization'), 'Bearer ' + config().backend.publishableKey);
  }
});

test('preserves caller authorization and request headers', async () => {
  const { api, calls } = load();
  await api.rest(config(), 'sa_students', {
    method: 'PATCH',
    headers: { Authorization: 'Bearer user-session-token', 'Content-Type': 'application/json' },
    body: '{"active":true}'
  });
  assert.equal(calls[0].init.headers.get('Authorization'), 'Bearer user-session-token');
  assert.equal(calls[0].init.headers.get('Content-Type'), 'application/json');
  assert.equal(calls[0].init.method, 'PATCH');
});

test('rejects absolute URLs, fragments and traversal paths while permitting PostgREST query strings', async () => {
  const { api } = load();
  for (const path of [
    'https://attacker.example/steal',
    '../admin',
    'folder/../admin',
    '%2e%2e/admin',
    'folder/%2e%2e/admin',
    'folder%2f..%2fadmin',
    'sa_students#fragment',
    'folder\\\\..\\\\admin'
  ]) {
    assert.throws(() => api.rest(config(), path), /relative path|traversal|encoding/i, path);
  }
  assert.doesNotThrow(() => api.rest(config(), 'sa_students?select=id'));
});

test('routes legacy direct REST, Storage and Function fetches through the provider adapter', async () => {
  const { api, calls, context } = load();
  const router = api.installFetchRouter(config());
  assert.equal(typeof router, 'function');
  assert.equal(api.installFetchRouter(config()), router, 'router installation must be idempotent');

  await context.fetch('https://school-demo.supabase.co/rest/v1/sa_students?select=id', {
    method: 'GET', headers: { Accept: 'application/json' }
  });
  await context.fetch('https://school-demo.supabase.co/storage/v1/object/teacher-documents/report.pdf?download=1', {
    method: 'GET'
  });
  await context.fetch('https://school-demo.supabase.co/functions/v1/award-certificate?mode=share', {
    method: 'POST', body: '{}'
  });
  await context.fetch('https://cdn.example.org/library/chart.js', { method: 'GET' });

  assert.match(calls[0].url, /^https:\/\/school-demo\.supabase\.co\/rest\/v1\/sa_students\?select=id$/);
  assert.match(calls[1].url, /^https:\/\/school-demo\.supabase\.co\/storage\/v1\/object\/teacher-documents\/report\.pdf\?download=1$/);
  assert.match(calls[2].url, /^https:\/\/school-demo\.supabase\.co\/functions\/v1\/award-certificate\?mode=share$/);
  assert.equal(calls[3].url, 'https://cdn.example.org/library/chart.js');
  assert.equal(calls[0].init.headers.get('apikey'), config().backend.publishableKey,
    'backend-origin requests must pass through the configured adapter');
  assert.equal(Boolean(calls[3].init && calls[3].init.headers &&
    new Headers(calls[3].init.headers).has('apikey')), false,
    'unrelated origins must bypass backend routing');
});

test('backend fetch router refuses to be rebound to another school', () => {
  const { api } = load();
  api.installFetchRouter(config());
  const other = config();
  other.school.id = 'school-demo-002';
  assert.throws(() => api.installFetchRouter(other), /already bound to another school or backend/);
});

test('rejects missing and unknown providers', () => {
  const { api } = load();
  assert.throws(() => api.rest({}, 'sa_students'), /provider is missing/);
  assert.throws(() => api.rest(config('unknown'), 'sa_students'), /Unsupported backend provider/);
});

test('requires a complete adapter contract and prevents provider replacement', () => {
  const { api } = load();
  assert.throws(() => api.register('other', { createClient() {}, rest() {} }), /must implement/);
  const adapter = {
    createClient: () => 'client',
    request: (_backend, service) => service
  };
  api.register('custom-db', adapter);
  assert.equal(api.createClient(config('custom-db')), 'client');
  assert.equal(api.rest(config('custom-db'), 'x'), 'rest');
  assert.equal(api.storage(config('custom-db'), 'x'), 'storage');
  assert.equal(api.functions(config('custom-db'), 'x'), 'functions');
  assert.throws(() => api.register('custom-db', adapter), /already registered/);
});
