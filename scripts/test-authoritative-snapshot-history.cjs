'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('function mergeLocalSchoolCacheIntoMemory(){');
const end = html.indexOf('\nvar LOCAL_IMPORT_TOMBSTONE_KEY', start);
assert(start >= 0 && end > start, 'The local snapshot merge function was not found.');
const source = html.slice(start, end);
const cache = {
  attendance: [{ id: 'attendance-server' }],
  activities: [{ id: 'activity-server', type: 'qa' }],
  evaluations: [{ id: 'evaluation-server', recorded_by: 'teacher' }],
  scores: [], competencies: [], discipline: [], finance: [], documents: [],
  students: [], parent_contacts: []
};
const snapshot = {
  attendance: [{ id: 'attendance-stale' }, { id: 'attendance-pending', _savedAt: 10 }],
  activities: [
    { id: 'activity-stale', type: 'qa' },
    { id: 'activity-pending', type: 'qa', _offline: true },
    { id: 'activity-imported', type: 'exam', _local_import: true }
  ],
  evaluations: [
    { id: 'evaluation-stale', recorded_by: 'خلاصه خودکار پرسش‌وپاسخ' },
    { id: 'evaluation-pending', _offline: true },
    { id: 'evaluation-imported', local_only_import: true }
  ]
};
const storage = { getItem(key) { return key === 'dastyar_school_snapshot_v1' ? JSON.stringify(snapshot) : null; } };
const sandbox = {
  cache, localStorage: storage, applyLocalImportTombstones() {},
  Map, Set, Object, Array, String, JSON, console: { warn() {} }
};
vm.runInNewContext(source + '\nmergeLocalSchoolCacheIntoMemory();', sandbox);
const ids = key => new Set(cache[key].map(row => String(row.id)));
for (const [table, stale] of [
  ['attendance', 'attendance-stale'],
  ['activities', 'activity-stale'],
  ['evaluations', 'evaluation-stale']
]) assert(!ids(table).has(stale), stale + ' must not be resurrected from an old snapshot.');
for (const [table, pending] of [
  ['attendance', 'attendance-pending'],
  ['activities', 'activity-pending'],
  ['activities', 'activity-imported'],
  ['evaluations', 'evaluation-pending'],
  ['evaluations', 'evaluation-imported']
]) assert(ids(table).has(pending), pending + ' must be preserved from a pending/imported snapshot.');
for (const [table, server] of [
  ['attendance', 'attendance-server'],
  ['activities', 'activity-server'],
  ['evaluations', 'evaluation-server']
]) assert(ids(table).has(server), server + ' server row must remain present.');
assert.deepEqual(Object.keys(storage).sort(), ['getItem'], 'The merge must not mutate or clear local storage.');

// Class-2B server-first mode is per table: a successful server table rejects
// stale snapshot baseline rows, while a failed table keeps its local fallback.
const perTableCache = {
  attendance: [], scores: [{ id: 'score-server' }], competencies: [{ id: 'competency-server' }],
  activities: [], evaluations: [], discipline: [], finance: [], documents: [],
  students: [], parent_contacts: []
};
const perTableSnapshot = {
  scores: [{ id: 'score-stale' }, { id: 'score-pending', _offline: true }],
  competencies: [{ id: 'competency-local-fallback' }]
};
const perTableSandbox = {
  cache: perTableCache,
  localStorage: { getItem(key) { return key === 'dastyar_school_snapshot_v1' ? JSON.stringify(perTableSnapshot) : null; } },
  applyLocalImportTombstones() {},
  Map, Set, Object, Array, String, JSON, console: { warn() {} }
};
vm.runInNewContext(source + '\\nmergeLocalSchoolCacheIntoMemory({ scores: true, competencies: false });', perTableSandbox);
const scoreIds = new Set(perTableCache.scores.map(row => String(row.id)));
const competencyIds = new Set(perTableCache.competencies.map(row => String(row.id)));
assert(!scoreIds.has('score-stale'), 'A successful server table must not be overwritten by a stale snapshot baseline.');
assert(scoreIds.has('score-server'), 'The successful server row must remain present.');
assert(scoreIds.has('score-pending'), 'Explicit offline rows must remain eligible even when server fetch succeeds.');
assert(competencyIds.has('competency-server'), 'Existing server rows must remain present when another table is using fallback.');
assert(competencyIds.has('competency-local-fallback'), 'A failed server table must retain its local snapshot fallback.');
console.log('PASS authoritative history merge and per-table class-2B server-first fallback checks');
