'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('function teacherSessionClassIds(target){');
const end = html.indexOf('\nvar LOCAL_IMPORT_TOMBSTONE_KEY', start);
assert(start >= 0 && end > start, 'Teacher cache isolation functions must exist.');
const source = html.slice(start, end);

function makeContext() {
  const store = new Map();
  const localStorage = { getItem(k) { return store.has(k) ? store.get(k) : null; } };
  const teacher = { id: 'u_c2ب', username: 'teacher-b', role: 'teacher', class_id: 'c2ب' };
  const cache = {
    users: [{ id: 'admin', role: 'admin' }, teacher],
    classes: [{ id: 'c2الف' }, { id: 'c2ب' }],
    students: [
      { id: 'old-student', class_id: 'c2الف' },
      { id: 'student-b', class_id: 'c2ب' }
    ],
    attendance: [
      { id: 'old-attendance', class_id: 'c2الف', student_id: 'old-student' },
      { id: 'attendance-b', class_id: 'c2ب', student_id: 'student-b' }
    ],
    scores: [{ id: 'old-score', student_id: 'old-student' }, { id: 'score-b', student_id: 'student-b' }],
    competencies: [], activities: [], evaluations: [], discipline: [], finance: [],
    student_guidance: [], documents: [], parent_contacts: []
  };
  const context = {
    user: teacher, window: {}, cache, localStorage, console,
    Set, Array, String, JSON,
    teacherAssignedClassIds(target) { return target.class_id ? [target.class_id] : []; },
    teacherScopedSnapshotKey(target) { return 'teacher-snapshot-' + target.id; },
    mergeLocalStudentSnapshotRows(current, snapshot) { return (current || []).concat(snapshot || []); },
    restoreTeacherScopedSnapshot() {
      for (const key of ['classes','students','attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance','documents','parent_contacts']) this.cache[key] = [];
      return false;
    },
    applyLocalImportTombstones() {},
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, store, teacher };
}

{
  const { context, store, teacher } = makeContext();
  store.set('dastyar_school_snapshot_v1', JSON.stringify({
    finance: [{ id: 'manager-finance-same-class', class_id: 'c2ب' }]
  }));
  store.set('teacher-snapshot-u_c2ب', JSON.stringify({
    teacherOwner: 'u_c2ب',
    students: [{ id: 'snapshot-student-b', class_id: 'c2ب' }],
    finance: [{ id: 'teacher-finance-b', class_id: 'c2ب' }]
  }));
  store.set('dastyar_pending_attendance_v1', JSON.stringify([
    { class_id: 'c2الف', rows: [{ id: 'queued-old', class_id: 'c2الف', student_id: 'old-student' }] },
    { class_id: 'c2ب', rows: [{ id: 'queued-b', class_id: 'c2ب', student_id: 'student-b' }] }
  ]));

  assert.equal(context.enforceTeacherSessionCacheScope(teacher), true);
  context.mergeLocalSchoolCacheIntoMemory();

  assert.deepEqual(Array.from(context.cache.classes, x => x.id), ['c2ب']);
  assert.ok(Array.from(context.cache.students).every(x => x.class_id === 'c2ب'));
  for (const table of ['attendance', 'scores', 'finance']) {
    assert.ok(Array.from(context.cache[table]).every(x =>
      (x.class_id == null || x.class_id === 'c2ب') &&
      (x.student_id == null || ['student-b', 'snapshot-student-b'].includes(x.student_id))
    ), table + ' must contain only the active teacher class');
  }
  assert.ok(!Array.from(context.cache.finance).some(x => x.id === 'manager-finance-same-class'));
  assert.ok(!Array.from(context.cache.attendance).some(x => x.id === 'queued-old'));
  assert.ok(Array.from(context.cache.attendance).some(x => x.id === 'queued-b'));
  assert.deepEqual(Array.from(context.cache.users, x => x.id), ['u_c2ب']);
}

{
  const { context } = makeContext();
  const unassigned = { id: 'teacher-no-class', role: 'teacher' };
  assert.equal(context.enforceTeacherSessionCacheScope(unassigned), false);
  assert.equal(context.cache.students.length, 0);
  assert.equal(context.cache.attendance.length, 0);
  assert.equal(context.cache.classes.length, 0);
}

{
  const { context, teacher } = makeContext();
  const fallback = {
    classes: [{ id: 'c2الف' }, { id: 'c2ب' }],
    students: [
      { id: 'old-student', class_id: 'c2الف' },
      { id: 'student-b', class_id: 'c2ب' }
    ],
    attendance: [
      { id: 'old-attendance', class_id: 'c2الف', student_id: 'old-student' },
      { id: 'attendance-b', class_id: 'c2ب', student_id: 'student-b' }
    ],
    scores: [{ id: 'old-score', student_id: 'old-student' }, { id: 'score-b', student_id: 'student-b' }],
    competencies: [], activities: [], evaluations: [], discipline: [], finance: [],
    student_guidance: [], documents: [], parent_contacts: []
  };
  assert.equal(context.restoreTeacherSessionSnapshot(teacher, fallback), true,
    'missing per-teacher snapshot must preserve a verified local baseline');
  assert.deepEqual(Array.from(context.cache.classes, x => x.id), ['c2ب']);
  assert.deepEqual(Array.from(context.cache.students, x => x.id), ['student-b']);
  assert.deepEqual(Array.from(context.cache.attendance, x => x.id), ['attendance-b']);
  assert.deepEqual(Array.from(context.cache.scores, x => x.id), ['score-b']);
  assert.deepEqual(Array.from(context.cache.users, x => x.id), ['u_c2ب']);
  assert.equal(context.window.__dastyarTeacherUsingScopedFallback, true);
}

const loginStart = html.indexOf('async function doLogin(){');
const loginEnd = html.indexOf('\nfunction renderTeacherAdminList()', loginStart);
const login = html.slice(loginStart, loginEnd);
assert(login.includes('clearSessionViewCache();\n      cache.documents=[];cache.parent_contacts=[];\n      restoreTeacherScopedSnapshot(user);'),
  'Teacher login must clear the previous role view before restoring its own snapshot.');
assert(login.includes('var teacherFallback=captureTeacherSessionFallback();') &&
  login.includes('restoreTeacherSessionSnapshot(user,teacherFallback);'),
  'Teacher login must preserve and strictly scope the already-loaded offline baseline when its own snapshot is missing.');
assert(source.includes('function restoreTeacherSessionSnapshot(target,fallback){'),
  'Teacher session restore must support a class-scoped local fallback.');

console.log('Teacher session cache isolation tests passed.');
