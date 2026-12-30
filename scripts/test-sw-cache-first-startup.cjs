'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const sw = fs.readFileSync('sw.js', 'utf8');
assert.match(sw, /dastyar-shell-v166-20261230-fixed-attendance-row-compact-report-tables/, 'service worker cache version must be bumped');
assert.match(sw, /if \(isAppShell\)\s*\{[\s\S]*?var cachedAppShell = await cache\.match\(pageKey\) \|\| await cache\.match\(BASE\);/, 'app shell must check the local cache first');
assert.match(sw, /if \(cachedAppShell\)\s*\{[\s\S]*?event\.waitUntil\([\s\S]*?fetch\(event\.request, \{ cache: 'no-store' \}\)[\s\S]*?return cachedAppShell;/, 'cached app shell must be returned while network refresh runs in the background');
assert.match(sw, /First launch on a device with no cached shell still needs one successful fetch/, 'first-time devices must still fetch the shell');
assert.match(sw, /if \(isParentPortal\)\s*\{[\s\S]*?fetch\(event\.request, \{ cache: 'no-store' \}\)/, 'parent portal must retain its independent network-first behavior');
assert.match(sw, /The main app shell remains cache-first for instant\/offline startup/, 'document the cache-first app-shell policy');
assert.match(sw, /if \(!appShell\) throw new Error\('Canonical app shell was not cached; keeping the previous worker active\.'/, 'new worker must not activate without a valid cached app shell');

const appShellStart = sw.indexOf('if (isAppShell) {');
const appShellEnd = sw.indexOf('if (isParentPortal) {', appShellStart);
assert.ok(appShellStart >= 0 && appShellEnd > appShellStart, 'app shell and parent portal branches must remain separate');
const appShellBranch = sw.slice(appShellStart, appShellEnd);
assert.ok(appShellBranch.indexOf('return cachedAppShell;') < appShellBranch.indexOf('var firstAppShell = await fetch'), 'cached startup must return before any awaited network fallback');

console.log('PASS: cached app-shell startup is cache-first; network refresh is background-only; first-time and parent-portal behavior remain intact.');
