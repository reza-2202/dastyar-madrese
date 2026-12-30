'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
function bodyOf(signature) {
  const start = html.indexOf(signature);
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

const snapshotCheck = bodyOf('function hasCompleteManagerSnapshotInMemory()');
assert.match(snapshotCheck, /__dastyarLocalSnapshotCompleteCore!==true/, 'reuse requires an integrity-verified snapshot');
assert.match(snapshotCheck, /manifest\.version!==1/);
assert.match(snapshotCheck, /keys\.every/);
assert.match(snapshotCheck, /cache\[key\]\.length===\(Number\(manifest\.counts\[key\]\)\|\|0\)/, 'all manager table counts must match the integrity manifest');

const clearCache = bodyOf('function clearSessionViewCache()');
assert.match(clearCache, /__dastyarLocalSnapshotCompleteCore=false/, 'role-scoped cache invalidates manager snapshot reuse');

const login = bodyOf('async function doLogin()');
assert.match(login, /if\(!hasCompleteManagerSnapshotInMemory\(\)\)\s*\{\s*clearSessionViewCache\(\);\s*await restoreOfflineSnapshot\(\);/, 'manager still performs isolated durable restore if snapshot is not complete in memory');

const scheduler = bodyOf('function scheduleDastyarNavigationWork(token,pageId,task)');
assert.match(scheduler, /setTimeout\(run,0\)/, 'section rendering must be scheduled immediately after the page paint');

const selects = bodyOf('function fillSelects()');
assert.match(selects, /if\(el\.innerHTML!==nextHtml\)el\.innerHTML=nextHtml/, 'identical class options must not be rebuilt on every icon navigation');

const sw = fs.readFileSync('sw.js', 'utf8');
assert.match(sw, /dastyar-shell-v166-20261230-fixed-attendance-row-compact-report-tables/, 'this stage must preserve the already deployed cache-first startup worker');

console.log('PASS: manager snapshot reuse is integrity-gated; role changes force durable restore; navigation avoids needless idle delay and identical select DOM rebuilds.');
