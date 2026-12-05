'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('async function refreshAchievementViews(){');
const end = html.indexOf("window.addEventListener('online'", start);
assert(start >= 0 && end > start, 'achievement refresh function was not found');
const fn = html.slice(start, end);
const deltaCheck = fn.indexOf('window.__dastyarDeltaSyncReady');
const fullListRead = fn.indexOf('await load()');
assert(deltaCheck >= 0, 'achievement refresh must detect incremental-sync readiness');
assert(fn.includes('await window.__dastyarDeltaSyncNow()'), 'ready delta sync must be used for periodic achievement refresh');
assert(deltaCheck < fullListRead, 'delta check must run before any full achievements-list read');
assert(fn.includes('return;'), 'delta path must return without falling through to full list fetch');
assert(fullListRead > deltaCheck, 'full list fetch must remain available as pre-delta fallback');

console.log('Achievement delta-first refresh regression checks passed.');
