import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('function fetchSharedGet(requestUrl,options){');
const end = html.indexOf('\n    function table(name){', start);
assert.ok(start >= 0 && end > start, 'shared GET helper must exist');

const source = html.slice(start, end);
const calls = [];
const sandbox = {
  fetch: (url, options) => {
    calls.push({ url, method: String(options && options.method || 'GET').toUpperCase() });
    return Promise.resolve({
      request: url,
      clone() { return { request: this.request, cloneId: Symbol('clone') }; }
    });
  }
};
vm.runInNewContext('var inFlightGetRequests=Object.create(null);\\n' + source + '\\nglobalThis.sharedGet=fetchSharedGet;', sandbox);

const firstPair = await Promise.all([
  sandbox.sharedGet('/rest/v1/sa_students?select=id', { method: 'GET' }),
  sandbox.sharedGet('/rest/v1/sa_students?select=id', { method: 'GET' })
]);
assert.equal(calls.length, 1, 'identical concurrent GETs must share one network request');
assert.notEqual(firstPair[0], firstPair[1], 'each caller must receive its own response clone');
assert.equal(firstPair[0].request, firstPair[1].request);

await sandbox.sharedGet('/rest/v1/sa_students?select=id', { method: 'GET' });
assert.equal(calls.length, 2, 'a later GET must reach the server again, not use stale data');

await Promise.all([
  sandbox.sharedGet('/rest/v1/sa_students?select=id', { method: 'GET' }),
  sandbox.sharedGet('/rest/v1/sa_students?select=id&limit=1', { method: 'GET' })
]);
assert.equal(calls.length, 4, 'different URLs must not be coalesced');

await sandbox.sharedGet('/rest/v1/sa_students?id=eq.1', { method: 'DELETE' });
assert.equal(calls.length, 5, 'writes must bypass GET coalescing');
assert.equal(calls.at(-1).method, 'DELETE');

console.log('Concurrent GET coalescing tests passed.');
