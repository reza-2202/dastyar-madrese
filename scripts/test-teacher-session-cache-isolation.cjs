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
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k,v) { store.set(String(k),String(v)); }
  };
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
      for (const key of ['classes','students','attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance','documents','parent_contacts']) context.cache[key] = [];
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
  const { context, store, teacher } = makeContext();
  const completeSnapshot = {
    users: [{ id: 'manager', role: 'admin' }, teacher],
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
    student_guidance: []
  };
  store.set('dastyar_full_school_snapshot_valid_v2', '1');
  store.set('dastyar_school_snapshot_v1', JSON.stringify(completeSnapshot));

  // Poison the live cache with a different class. The fallback must ignore it
  // and read only the validated durable manager snapshot.
  context.cache.classes = [{ id: 'stale-live-class' }];
  context.cache.students = [{ id: 'stale-live-student', class_id: 'stale-live-class' }];
  const fallback = context.captureTeacherSessionFallback(teacher);
  assert.ok(fallback, 'a complete, explicitly validated durable snapshot should be eligible for fallback');
  assert.equal(fallback.classes.some(x => x.id === 'stale-live-class'), false,
    'fallback must never capture live cache rows from the previous session');
  assert.equal(context.restoreTeacherSessionSnapshot(teacher, fallback), true,
    'missing per-teacher snapshot must preserve the verified durable baseline after class scoping');
  assert.deepEqual(Array.from(context.cache.classes, x => x.id), ['c2ب']);
  assert.deepEqual(Array.from(context.cache.students, x => x.id), ['student-b']);
  assert.deepEqual(Array.from(context.cache.attendance, x => x.id), ['attendance-b']);
  assert.deepEqual(Array.from(context.cache.scores, x => x.id), ['score-b']);
  assert.deepEqual(Array.from(context.cache.users, x => x.id), ['u_c2ب']);
  assert.equal(context.window.__dastyarTeacherUsingScopedFallback, true);
}

{
  const { context, teacher } = makeContext();
  context.cache.classes = [{ id: 'c2ب' }];
  context.cache.students = [{ id: 'stale-student', class_id: 'c2ب' }];
  assert.equal(context.captureTeacherSessionFallback(teacher), null,
    'an unverified or missing durable school snapshot must never fall back to the live previous-session cache');
}

const loginStart = html.indexOf('async function doLogin(){');
const loginEnd = html.indexOf('\nfunction renderTeacherAdminList()', loginStart);
const login = html.slice(loginStart, loginEnd);
assert(login.includes('var teacherFallback=captureTeacherSessionFallback(user);') &&
  login.includes('restoreTeacherSessionSnapshot(user,teacherFallback);'),
  'Teacher login must use only a verified durable school snapshot as fallback, never the live previous-session cache.');
const reloadStart = html.indexOf('async function reloadAll(');
const reloadEnd = html.indexOf('\nfunction setRole(', reloadStart);
const reload = html.slice(reloadStart, reloadEnd);
assert(reloadStart >= 0 && reloadEnd > reloadStart, 'reloadAll must exist');
assert(!reload.includes('if(secondBServerFirst||!teacherScope)'),
  'server-authoritative merge must not be restricted to class 2B');
assert(reload.includes('serverAuthoritativeTables[name]=!!(result&&!result.error&&Array.isArray(result.data));'),
  'every successful teacher table response must be marked server-authoritative');
assert(html.includes('cache.students=mergeLocalStudentSnapshotRows(cache.students,snap.students);'),
  'only explicitly pending local student rows may be restored after a successful server baseline');
assert(source.includes('function restoreTeacherSessionSnapshot(target,fallback){'),
  'Teacher session restore must support a class-scoped local fallback.');

const teacherReloadStart = html.indexOf('async function reloadAll(forceBaseline){');
const teacherReloadEnd = html.indexOf('\nfunction setRole(', teacherReloadStart);
const teacherReload = html.slice(teacherReloadStart, teacherReloadEnd);
assert(teacherReloadStart >= 0 && teacherReloadEnd > teacherReloadStart, 'teacher reload path must exist');
assert(!teacherReload.includes('secondBServerFirst'),
  'per-table timeout protection must not be restricted to class 2B; class 5B and every other teacher class must use it');
assert(teacherReload.includes('return withTimeout(promise,ms,label).catch(function(error){'),
  'each teacher table request must convert its own timeout/error into an isolated result so one slow table cannot abort all class data');
assert(teacherReload.includes('مهلت دریافت اطلاعات کلاس معلم از سرور تمام شد'),
  'teacher timeout messages must not incorrectly identify every class as class 2B');

console.log('Teacher session cache isolation tests passed.');
