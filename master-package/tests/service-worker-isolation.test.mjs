import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const workerSource = fs.readFileSync(path.resolve(here, '../../sw.js'), 'utf8');

function loadWorker(existingCaches = []) {
  const listeners = {};
  const deleted = [];
  const opened = [];
  const cache = { add: () => Promise.resolve(), put: () => Promise.resolve(), match: () => Promise.resolve(undefined) };
  const self = {
    location: { origin: 'https://demo.example.org' },
    DASTYAR_SCHOOL_CONFIG_API: {
      activate: () => ({
        school: { id: 'school-demo-001' },
        deployment: { basePath: '/school-demo/' }
      })
    },
    addEventListener: (name, handler) => { listeners[name] = handler; },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() }
  };
  const context = vm.createContext({
    self,
    URL,
    Promise,
    Response,
    console,
    importScripts: () => {},
    caches: {
      keys: () => Promise.resolve(existingCaches.slice()),
      delete: async (name) => { deleted.push(name); return true; },
      open: async (name) => { opened.push(name); return cache; }
    }
  });
  vm.runInContext(workerSource, context, { filename: 'sw.js' });
  return { listeners, deleted, opened };
}

test('service worker activation deletes only stale caches belonging to the same school', async () => {
  const { listeners, deleted } = loadWorker([
    'dastyar-shell-school-demo-001-v1',
    'dastyar-shell-school-demo-001-v0',
    'dastyar-shell-school-demo-002-v1',
    'workbox-precache-v7'
  ]);
  let activation;
  listeners.activate({ waitUntil: (promise) => { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, ['dastyar-shell-school-demo-001-v0']);
});

test('service worker opens a school-specific cache namespace', async () => {
  const { listeners, opened } = loadWorker();
  let installation;
  listeners.install({ waitUntil: (promise) => { installation = promise; } });
  await installation;
  assert.deepEqual(opened, ['dastyar-shell-school-demo-001-v1']);
});
