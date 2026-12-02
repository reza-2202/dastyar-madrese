import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('manifest.webmanifest', 'utf8'));
const sw = await readFile('sw.js', 'utf8');
const app = await readFile('index.html', 'utf8');

assert.equal(manifest.display, 'standalone', 'PWA must launch standalone');
assert.equal(manifest.scope, 'https://reza-2202.github.io/dastyar-madrese/', 'PWA scope must remain the school URL');
assert.equal(manifest.id, 'https://reza-2202.github.io/dastyar-madrese/', 'PWA identity must remain stable');
assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'), '192px icon is required');
assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'), '512px icon is required');
assert.ok(sw.includes("k.indexOf('dastyar-shell-') === 0 && k !== CACHE"), 'activation may delete only old app-shell caches');
assert.ok(!sw.includes("keys.filter(function (k) { return k !== CACHE; })"), 'activation must not delete unrelated origin caches');
assert.ok(sw.includes("cache: 'default'"), 'navigation refresh must not force no-cache');
assert.ok(sw.includes("dastyar-shell-v55-20261201-quota-speed"), 'isolated cache version must be bumped for controlled asset refresh');
assert.ok(sw.includes("Date.now() - lastRefresh < 300000"), 'background shell checks must be throttled to five minutes');
assert.ok(sw.includes("caches.match(e.request).then(function (cached)"), 'same-origin static assets must be cache-first');
assert.ok(sw.includes("if (cached) return cached;"), 'cached static assets must not trigger repeat network requests');
assert.ok(sw.includes("Cache-first static assets"), 'static asset cache policy must be documented in the worker');
assert.ok(sw.includes("return cached || caches.match(BASE);"), 'cached app shell must be preferred for launch');
assert.ok(sw.includes("self.clients.claim()"), 'service worker must claim controlled clients');

const emptyQueueGuard = app.indexOf("var queuedBeforeProbe=await allQueue();");
const serverProbe = app.indexOf("var probe=await Promise.race([liveClient.from('sa_users')");
assert.ok(emptyQueueGuard >= 0 && emptyQueueGuard < serverProbe, 'offline sync must inspect its local queue before probing Supabase');
assert.ok(app.includes("if(!queuedBeforeProbe.length)return;"), 'offline sync must skip Supabase when there are no queued writes');
assert.ok(app.includes("setInterval(refreshDastyarActiveSection,180000)"), 'full active-section fallback polling must be limited to every three minutes');
assert.ok(app.includes("window.addEventListener('focus',refreshDastyarActiveSection)"), 'focus refresh must remain available for prompt foreground updates');
assert.ok(app.includes("channel.subscribe(function(status,error)"), 'Realtime subscription must remain enabled for immediate updates');

assert.ok(app.includes('async function queryHomework(classIds)'), 'homework query must accept an explicit class scope');
assert.ok(app.includes("tasksQuery=tasksQuery.in('class_id',classFilter)"), 'teacher homework tasks must be filtered by assigned classes on the server');
assert.ok(app.includes("feedbackQuery=feedbackQuery.in('class_id',classFilter)"), 'teacher homework feedback must be filtered by assigned classes on the server');
assert.ok(app.includes("queryHomework(u.role==='teacher'?cls.map(function(c){return String(c.id);}):null)"), 'homework loader must pass the teacher class scope');

console.log('PWA manifest and service-worker guardrails passed.');
