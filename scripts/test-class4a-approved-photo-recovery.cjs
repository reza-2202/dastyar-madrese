'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const edge = fs.readFileSync('supabase/functions/student-photos/index.ts', 'utf8');
const start = html.indexOf('async function migrateLocalStudentPhotosToServer(');
const end = html.indexOf('if(!window.__dastyarStudentPhotoRecoveryEventsInstalled)', start);
assert(start >= 0 && end > start, 'The durable photo queue worker must exist.');
const worker = html.slice(start, end);
function makeHarness({ user, student, record, approvedIds = [], uploadError = null }) {
  const records = [structuredClone(record)];
  const calls = [];
  let persisted = false;
  const sandbox = {
    studentPhotoRecoveryBusy: false, user,
    cache: { students: [structuredClone(student)] },
    localStorage: { getItem(key) { return key === 'dastyar_class4a_photo_recovery_approved_ids_v1' ? JSON.stringify(approvedIds) : null; } },
    readStudentPhotoRecoveryRecords: async () => records.map(x => structuredClone(x)),
    saveStudentPhotoRecoveryRecord: async (id, dataUrl, patch) => {
      const row = records.find(x => String(x.studentId) === String(id));
      Object.assign(row, patch || {}); if (dataUrl) row.dataUrl = dataUrl; return true;
    },
    fetch: async () => ({ ok: true, blob: async () => new Blob(['jpeg'], { type: 'image/jpeg' }) }),
    studentPhotoUpload: async (id, blob, options) => {
      calls.push({ id, onlyIfEmpty: !!(options && options.onlyIfEmpty) });
      if (uploadError) throw uploadError;
      return { photo_path: 'students/' + id + '/sha256.jpg', signed_url: 'https://signed.example/photo' };
    },
    persistLocalSchoolCache: () => true,
    window: { DastyarOffline: { saveSnapshot: async () => { persisted = true; return true; } } },
    withTimeout: async promise => promise, scheduleStudentPhotoRecoveryRetry() {},
    document: { getElementById() { return null; } }, console,
    Date, Map, Set, Object, Array, String, Number, Math, JSON, Blob
  };
  vm.runInNewContext(worker + '; this.runWorker = migrateLocalStudentPhotosToServer;', sandbox);
  return { sandbox, records, calls, get persisted() { return persisted; } };
}
async function run() {
  const baseStudent = { id: 's4a', class_id: 'c4الف', photo_path: '' };
  const legacyRecord = { studentId: 's4a', classId: 'c4الف', source: 'class4a-legacy-recovery', dataUrl: 'data:image/jpeg;base64,AA==', status: 'pending', attempts: 0 };
  const unapproved = makeHarness({ user: { role: 'manager' }, student: baseStudent, record: legacyRecord });
  await unapproved.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(unapproved.calls.length, 0, 'Legacy photos must not upload without explicit manager approval.');
  const unmarkedLegacy = makeHarness({ user: { role: 'manager' }, student: baseStudent, record: { ...legacyRecord, source: undefined } });
  await unmarkedLegacy.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(unmarkedLegacy.calls.length, 0, 'Legacy Class 4-A queue rows created by v140 must also wait for explicit approval.');
  const unmarkedTeacher = makeHarness({ user: { role: 'teacher' }, student: baseStudent, record: { ...legacyRecord, source: undefined }, approvedIds: [] });
  await unmarkedTeacher.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(unmarkedTeacher.calls.length, 1, 'Unmarked offline Class 4-A photo edits on teacher devices must keep syncing after reconnect.');
  assert.equal(unmarkedTeacher.calls[0].onlyIfEmpty, false, 'Teacher offline edits must retain normal photo replacement semantics.');
  const wrongRole = makeHarness({ user: { role: 'teacher' }, student: baseStudent, record: legacyRecord, approvedIds: ['s4a'] });
  await wrongRole.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(wrongRole.calls.length, 0, 'Legacy recovery must not run under a teacher session.');
  const wrongClass = makeHarness({ user: { role: 'manager' }, student: { ...baseStudent, class_id: 'c5الف' }, record: legacyRecord, approvedIds: ['s4a'] });
  await wrongClass.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(wrongClass.calls.length, 0, 'An approved ID outside Class 4-A must never be uploaded.');
  const approved = makeHarness({ user: { role: 'manager' }, student: baseStudent, record: legacyRecord, approvedIds: ['s4a'] });
  await approved.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(approved.calls.length, 1, 'An approved Class 4-A photo should be uploaded.');
  assert.equal(approved.calls[0].onlyIfEmpty, true, 'Legacy recovery must refuse to replace a different server photo.');
  assert.equal(approved.persisted, true, 'The local snapshot must persist before the queue is acknowledged.');
  assert.equal(approved.records[0].status, 'uploaded', 'The queue item should be acknowledged after persistence.');
  assert.ok(approved.records[0].dataUrl, 'The local photo backup must remain after upload.');
  const ordinary = makeHarness({ user: { role: 'teacher' }, student: { id: 'teacher-student', class_id: 'c5الف', photo_path: '' }, record: { studentId: 'teacher-student', source: 'offline-edit', dataUrl: 'data:image/jpeg;base64,AA==', status: 'pending' }, approvedIds: [] });
  await ordinary.sandbox.runWorker({}, {}, new Set(['teacher-student']));
  assert.equal(ordinary.calls.length, 1, 'Ordinary offline photo edits must continue to sync.');
  assert.equal(ordinary.calls[0].onlyIfEmpty, false, 'Ordinary offline edits retain their normal replacement semantics.');
  const conflict = makeHarness({ user: { role: 'manager' }, student: baseStudent, record: legacyRecord, approvedIds: ['s4a'], uploadError: Object.assign(new Error('existing server photo'), { status: 409 }) });
  await conflict.sandbox.runWorker({}, {}, new Set(['s4a']));
  assert.equal(conflict.records[0].status, 'blocked', 'A server-photo conflict must stop without replacing the existing photo.');
  assert.ok(conflict.records[0].dataUrl, 'A blocked recovery must retain the local backup.');
  assert.ok(html.includes('window.dastyarPrepareClass4APhotoRecovery'), 'The manager must have an explicit recovery action.');
  assert.ok(html.includes('window.confirm(') && html.includes('dastyar-class4a-photo-backup-v1'), 'The backup must be exported and confirmed before upload.');
  assert.ok(edge.includes('crypto.subtle.digest("SHA-256", bytes)'), 'The Edge Function must use content-addressed upload paths.');
  assert.ok(edge.includes('crypto.randomUUID()') && edge.includes('upsert: onlyIfEmpty'), 'Ordinary photo uploads must preserve their original unique, non-upsert path while recovery alone is idempotent.');
  assert.ok(edge.includes('only_if_empty') && edge.includes('.is("photo_path", null)') && edge.includes('}, 409)'), 'Legacy recovery must conditionally write an empty server photo path.');
  assert.ok(edge.includes('String(found.data.class_id || "") === "c4الف" && !hasUploadMode'), 'Old cached clients must not auto-upload Class 4-A legacy photos before explicit backup approval is available.');
  assert.ok(html.includes("form.append('only_if_empty',options&&options.onlyIfEmpty?'true':'false')"), 'The new client must explicitly identify ordinary uploads versus protected recovery uploads.');
  console.log('Class 4-A approved photo recovery tests passed.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
