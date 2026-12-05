'use strict';
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map(match => match[2] || '');
const client = scripts.find(source => source.includes('Supabase-compatible REST client'));
if (!client) throw new Error('Offline REST client script was not found.');

const start = client.indexOf('function queueRowMatchesFilters');
const end = client.indexOf('function getResponse', start);
if (start < 0 || end < 0) throw new Error('Queue cancellation helpers were not found.');
const helperSource = client.slice(start, end);

let queue = [];
let tombstones = [];
const cache = { scores: [] };
const sandbox = {
  cache,
  Date,
  Set,
  Map,
  Promise,
  console,
  allQueue: async () => queue.slice().sort((a, b) => a.createdAt - b.createdAt || a.qid - b.qid),
  removeQueue: async item => { queue = queue.filter(row => row.qid !== item.qid); },
  updateQueue: async item => { const index = queue.findIndex(row => row.qid === item.qid); if (index >= 0) queue[index] = item; },
  addLocalImportTombstone: (table, id) => tombstones.push(table + '|' + id),
  buildQuery: filters => '?' + filters.map(filter => filter.col + '=' + filter.type + '.' + (Array.isArray(filter.val) ? filter.val.join(',') : filter.val)).join('&')
};
vm.runInNewContext(helperSource + '\nthis.__queueTests = { cancelQueuedInsertForDelete, skipLocalImportedPatch };', sandbox);
const { cancelQueuedInsertForDelete, skipLocalImportedPatch } = sandbox.__queueTests;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function reset(rows) {
  queue = rows || [];
  tombstones = [];
  cache.scores = [];
}
function item(qid, method, payload, filters, createdAt) {
  return { qid, _queueStore: 'queue', table: 'sa_scores', method, payload, filters: filters || [], url: 'https://example.test/sa_scores', createdAt };
}

(async () => {
  reset([item(1, 'POST', { id: 'A', student_id: 'S1' }, [], 1)]);
  let filters = [{ type: 'eq', col: 'id', val: 'A' }];
  let cancelled = await cancelQueuedInsertForDelete('sa_scores', filters);
  assert(cancelled && queue.length === 0, 'single offline INSERT + DELETE was not cancelled');

  reset([item(2, 'POST', [{ id: 'A' }, { id: 'B' }], [], 2)]);
  filters = [{ type: 'eq', col: 'id', val: 'A' }];
  cancelled = await cancelQueuedInsertForDelete('sa_scores', filters);
  assert(cancelled && queue.length === 1 && queue[0].payload.length === 1 && queue[0].payload[0].id === 'B', 'partial batch cancellation removed the wrong rows');

  reset([item(3, 'POST', [{ id: 'A' }, { id: 'B' }], [], 3)]);
  filters = [{ type: 'in', col: 'id', val: ['A', 'C'] }];
  cancelled = await cancelQueuedInsertForDelete('sa_scores', filters);
  assert(!cancelled && filters[0].val.length === 1 && filters[0].val[0] === 'C' && queue[0].payload.length === 1, 'mixed local/server IDs were not separated safely');

  reset([
    item(4, 'POST', { id: 'A' }, [], 4),
    item(5, 'PATCH', { score: 10 }, [{ type: 'eq', col: 'id', val: 'A' }], 5)
  ]);
  filters = [{ type: 'eq', col: 'id', val: 'A' }];
  cancelled = await cancelQueuedInsertForDelete('sa_scores', filters);
  assert(cancelled && queue.length === 0, 'PATCH after a pending INSERT was not removed');

  reset([
    item(6, 'PATCH', { score: 8 }, [{ type: 'eq', col: 'id', val: 'A' }], 6),
    item(7, 'POST', { id: 'A' }, [], 7)
  ]);
  filters = [{ type: 'eq', col: 'id', val: 'A' }];
  cancelled = await cancelQueuedInsertForDelete('sa_scores', filters);
  assert(cancelled && queue.length === 1 && queue[0].method === 'PATCH', 'a PATCH before the INSERT was incorrectly removed');

  reset([]);
  cache.scores = [{ id: 'LOCAL', _local_import: true }];
  filters = [{ type: 'eq', col: 'id', val: 'LOCAL' }];
  assert(skipLocalImportedPatch('sa_scores', filters), 'local-only imported PATCH was not blocked');

  reset([]);
  cache.scores = [{ id: 'LOCAL', _local_import: true }];
  filters = [{ type: 'eq', col: 'id', val: 'LOCAL' }];
  cancelled = await cancelQueuedInsertForDelete('sa_scores', filters);
  assert(cancelled && tombstones.includes('sa_scores|LOCAL'), 'local-only imported DELETE was not tombstoned');

  console.log('Offline queue regression tests passed (7 cases).');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
