'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
function bodyOf(signature, from = 0) {
  const start = html.indexOf(signature, from);
  assert.notEqual(start, -1, 'missing function: ' + signature);
  const open = html.indexOf('{', start);
  let depth = 0, quote = null, escaped = false;
  for (let i = open; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('unclosed function: ' + signature);
}

const remoteFonts = [...html.matchAll(/<link href="https:\/\/(?:fonts\.googleapis\.com|cdn\.jsdelivr\.net\/gh\/rastikerdar)[^"]+" rel="stylesheet"[^>]*>/g)];
assert.equal(remoteFonts.length, 7, 'all seven remote font stylesheets should remain available');
for (const match of remoteFonts) {
  assert.match(match[0], /media="print"/, 'remote fonts must not block first login-screen paint');
  assert.match(match[0], /onload="this\.media='all'"/, 'font stylesheet must activate after it has loaded');
}

const fetchLookup = bodyOf('function fetchDastyarLoginUser(username)');
assert.match(fetchLookup, /eq\('username',username\)/);
assert.match(fetchLookup, /eq\('full_name',username\)/);
assert.match(fetchLookup, /12000,'users'/, 'the existing bounded server lookup timeout must be preserved');
const prefetch = bodyOf('function startDastyarLoginLookupPrefetch(username)');
assert.match(prefetch, /navigator\.onLine/);
assert.match(prefetch, /dastyar_manual_offline/);
assert.match(prefetch, /DastyarOffline\.isLocalOnly\(\)/, 'prefetch must not use a local-only Supabase client');
assert.match(prefetch, /fetchDastyarLoginUser\(username\)\.catch/, 'prefetch errors must be safely captured');
const takeLookup = bodyOf('function takeDastyarLoginUserLookup(username)');
assert.match(takeLookup, /pending\.username===String\(username\|\|''\)\.trim\(\)/);
assert.match(takeLookup, /return pending\.promise/);
const login = bodyOf('async function doLogin()');
assert.match(login, /takeDastyarLoginUserLookup\(username\)/, 'login must use the prefetched result without changing its server validation');

const wrapperAt = html.lastIndexOf('var originalLogin=window.doLogin;');
assert.notEqual(wrapperAt, -1, 'outer login wrapper was not found');
const wrapper = html.slice(wrapperAt, wrapperAt + 1800);
assert.ok(wrapper.indexOf('startDastyarLoginLookupPrefetch(loginUsername)') < wrapper.indexOf('await loadLocalSnapshot()'), 'server lookup must start before awaiting the local snapshot');
assert.ok(wrapper.indexOf('await loadLocalSnapshot()') < wrapper.indexOf('return originalLogin.apply'), 'local snapshot must still be loaded before the login logic proceeds');

const scheduler = bodyOf('function scheduleDastyarNavigationWork(token,pageId,task)');
assert.match(scheduler, /setTimeout\(run,0\)/, 'navigation rendering should run immediately after paint');
assert.doesNotMatch(scheduler, /requestIdleCallback/, 'navigation must not wait for an idle callback');
const go = bodyOf('function go(p)');
assert.equal((go.match(/requestAnimationFrame\(/g) || []).length, 1, 'navigation should use one frame before post-paint work');

const sw = fs.readFileSync('sw.js', 'utf8');
assert.match(sw, /dastyar-shell-v166-20261230-fixed-attendance-row-compact-report-tables/);
console.log('PASS: non-blocking font CSS, overlapped server/local login preparation, and post-paint navigation scheduling.');
