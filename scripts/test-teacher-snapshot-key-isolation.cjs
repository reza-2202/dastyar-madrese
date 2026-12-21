'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('function teacherScopedSnapshotKey(');
const end = html.indexOf('function clearSessionViewCache()', start);
assert(start >= 0 && end > start, 'teacher snapshot functions must exist');
const source = html.slice(start, end);

function makeContext(initialStorage = {}) {
  const store = new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem(key) { return store.has(String(key)) ? store.get(String(key)) : null; },
    setItem(key, value) { store.set(String(key), String(value)); },
    removeItem(key) { store.delete(String(key)); }
  };
  const context = {
    localStorage,
    user: null,
    cache: {},
    window: {},
    console,
    Date,
    encodeURIComponent
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, store };
}

const teacherA = { id: 'u_c2الف', username: 'teacher-a', role: 'teacher' };
const teacherB = { id: 'u_c2ب', username: 'teacher-b', role: 'teacher' };
{
  const { context, store } = makeContext();
  const keyA = context.teacherScopedSnapshotKey(teacherA);
  const keyB = context.teacherScopedSnapshotKey(teacherB);
  assert.notEqual(keyA, keyB, 'Persian class suffixes must not collapse to one storage key');

  context.user = teacherA;
  context.cache = { classes: [{ id: 'c2الف' }], students: [{ id: 'student-a' }] };
  assert.equal(context.saveTeacherScopedSnapshot(context.cache), true);
  context.user = teacherB;
  context.cache = { classes: [{ id: 'c2ب' }], students: [{ id: 'student-b' }] };
  assert.equal(context.saveTeacherScopedSnapshot(context.cache), true);

  context.cache = {};
  assert.equal(context.restoreTeacherScopedSnapshot(teacherA), true);
  assert.equal(context.cache.classes[0].id, 'c2الف');
  assert.equal(context.cache.students[0].id, 'student-a');
  context.cache = {};
  assert.equal(context.restoreTeacherScopedSnapshot(teacherB), true);
  assert.equal(context.cache.classes[0].id, 'c2ب');
  assert.equal(context.cache.students[0].id, 'student-b');
  assert.equal(store.size, 2, 'each teacher must retain a separate snapshot');
}

{
  const legacyKey = 'dastyar_teacher_snapshot_v1_u_c2_';
  const legacySnapshot = JSON.stringify({
    teacherOwner: 'u_c2ب',
    savedAt: 123,
    classes: [{ id: 'c2ب' }],
    students: [{ id: 'student-b' }]
  });
  const { context, store } = makeContext({ [legacyKey]: legacySnapshot });

  assert.equal(context.restoreTeacherScopedSnapshot(teacherB), true, 'matching legacy snapshot should migrate');
  const newKey = context.teacherScopedSnapshotKey(teacherB);
  assert.ok(store.has(newKey), 'migrated snapshot should be written under the collision-free key');
  assert.equal(store.get(legacyKey), legacySnapshot, 'legacy source must not be deleted');

  context.cache = {};
  assert.equal(context.restoreTeacherScopedSnapshot(teacherA), false, 'another teacher must never claim the legacy collision');
  assert.equal(context.cache.classes.length, 0);
  assert.equal(store.get(legacyKey), legacySnapshot, 'mismatched legacy data must remain untouched');
}

console.log('Teacher snapshot key isolation and owner-checked legacy migration tests passed.');
