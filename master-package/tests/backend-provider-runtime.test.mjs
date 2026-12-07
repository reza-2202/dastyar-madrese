import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.resolve(here, '../runtime/backend-provider-runtime.js'), 'utf8');
const config = {
  backend: {
    provider: 'supabase',
    supabaseUrl: 'https://demo-project.supabase.co',
    publishableKey: 'sb_publishable_demo_key_1234567890'
  }
};

function load(fetchImpl) {
  const context = vm.createContext({ URL, Headers, fetch: fetchImpl });
  vm.runInContext(source, context);
  return context.DASTYAR_BACKEND_API;
}

test('creates the Supabase client through the provider boundary', () => {
  const api = load(async () => new Response(''));
  const calls = [];
  const sdk = { createClient: (...args) => { calls.push(args); return { client: true }; } };
  const options = { auth: { persistSession: false } };
  const result = api.createClient(config, sdk, options);
  assert.deepEqual(result, { client: true });
  assert.equal(calls[0][0], config.backend.supabaseUrl);
  assert.equal(calls[0][1], config.backend.publishableKey);
  assert.equal(calls[0][2], options);
});

test('sends REST requests through the configured provider and adds public headers', async () => {
  let captured;
  const api = load(async (url, init) => {
    captured = { url, init };
    return new Response('[]', { status: 200 });
  });
  const response = await api.rest(config, 'rpc/get_parent_portal_package', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(response.status, 200);
  assert.equal(captured.url, 'https://demo-project.supabase.co/rest/v1/rpc/get_parent_portal_package');
  assert.equal(captured.init.headers.get('apikey'), config.backend.publishableKey);
  assert.equal(captured.init.headers.get('Authorization'), 'Bearer ' + config.backend.publishableKey);
});

test('rejects absolute URLs and path traversal in REST calls', () => {
  const api = load(async () => new Response(''));
  assert.throws(() => api.rest(config, 'https://other.example/rest/v1/sa_students'), /relative path/);
  assert.throws(() => api.rest(config, '../auth/v1/token'), /traverse parent paths/);
  assert.throws(() => api.rest(config, '%2e%2e/auth/v1/token'), /traverse parent paths/);
  assert.throws(() => api.rest(config, 'rpc%2f..%2fauth/v1/token'), /traverse parent paths/);
  assert.throws(() => api.rest(config, 'rpc/%ZZ'), /invalid percent encoding/);
  assert.throws(() => api.rest(config, 'rpc%5c..%5cauth/v1/token'), /traverse parent paths/);
});

test('rejects unknown providers and missing Supabase SDK', () => {
  const api = load(async () => new Response(''));
  assert.throws(() => api.createClient({ backend: { ...config.backend, provider: 'other' } }, {}, {}), /Unsupported backend provider/);
  assert.throws(() => api.createClient(config, null, {}), /client library is unavailable/);
});
