import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('manifest.webmanifest', 'utf8'));
const sw = await readFile('sw.js', 'utf8');

assert.equal(manifest.display, 'standalone', 'PWA must launch standalone');
assert.equal(manifest.scope, 'https://reza-2202.github.io/dastyar-madrese/', 'PWA scope must remain the school URL');
assert.equal(manifest.id, 'https://reza-2202.github.io/dastyar-madrese/', 'PWA identity must remain stable');
assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'), '192px icon is required');
assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'), '512px icon is required');
assert.ok(sw.includes("k.indexOf('dastyar-shell-') === 0 && k !== CACHE"), 'activation may delete only old app-shell caches');
assert.ok(!sw.includes("keys.filter(function (k) { return k !== CACHE; })"), 'activation must not delete unrelated origin caches');
assert.ok(sw.includes("cache: 'default'"), 'navigation refresh must not force no-cache');
assert.ok(sw.includes("return cached || caches.match(BASE);"), 'cached app shell must be preferred for launch');
assert.ok(sw.includes("self.clients.claim()"), 'service worker must claim controlled clients');

console.log('PWA manifest and service-worker guardrails passed.');
