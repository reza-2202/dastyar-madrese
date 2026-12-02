import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('var __dastyarAttendanceFullFetchPromise=null;');
const end = html.indexOf('\nasync function reloadAll(', start);
assert.ok(start >= 0 && end > start, 'attendance single-flight wrapper must exist');

const fullFetchStart = html.indexOf('async function fetchAllAttendanceRowsUnshared()');
const fullFetchEnd = html.indexOf('var __dastyarAttendanceFullFetchPromise=null;', fullFetchStart);
assert.ok(fullFetchStart >= 0 && fullFetchEnd > fullFetchStart, 'full attendance fetch implementation must exist');
assert.ok(!html.slice(fullFetchStart, fullFetchEnd).includes('count=exact'), 'full attendance pagination must not request an unused exact count');

const source = html.slice(start, end);
let calls = 0;
const sandbox = {
  fetchAllAttendanceRowsUnshared() {
    calls++;
    return new Promise((resolve) => setTimeout(() => resolve({ data: [] }), 10));
  }
};
vm.runInNewContext(source + '\nglobalThis.fetchAllAttendanceRows=fetchAllAttendanceRows;', sandbox);

const pair = await Promise.all([
  sandbox.fetchAllAttendanceRows(),
  sandbox.fetchAllAttendanceRows()
]);
assert.equal(calls, 1, 'concurrent full attendance downloads must share one request chain');
assert.equal(pair[0], pair[1], 'concurrent callers must await the same attendance result');
await sandbox.fetchAllAttendanceRows();
assert.equal(calls, 2, 'a later refresh must still fetch fresh attendance data');

console.log('Full attendance fetch single-flight tests passed.');
