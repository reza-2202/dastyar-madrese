'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf("var STUDENT_PHOTO_UPLOAD_QUEUE_KEY=");
const end = html.indexOf("async function applyDeltaPage", start);
assert.ok(start >= 0 && end > start, 'durable Class 4-A photo upload queue must exist');
const queueSource = html.slice(start, end);
assert.ok(queueSource.includes("localStorage.getItem('dastyar_student_photos_v1')"), 'original local JPEG map must remain the upload source');
assert.ok(!queueSource.includes('saveStudentPhotoLocal('), 'upload queue must never delete or rewrite the original local photo map');
assert.ok(queueSource.includes("studentPhotoJson('list',{student_ids:"), 'retries must check server state before uploading');
assert.ok(queueSource.includes('studentPhotoUpload(id,blob)'), 'queue must upload the preserved local JPEG');
assert.ok(queueSource.includes("String(st.class_id||'')==='c4الف'"), 'migration must be limited to Class 4-A');
assert.ok(queueSource.includes("['manager','admin'].includes(String(user.role||''))"), 'bulk recovery must be manager/admin only');
assert.ok(queueSource.includes('saveStudentPhotoUploadQueue(queue)'), 'queue state must be persisted');
assert.ok(queueSource.includes('scheduleStudentPhotoUploadRetry'), 'failed uploads must be retried later');
assert.ok(queueSource.includes("addEventListener('online'"), 'network reconnection must resume photo uploads');

function makeContext({ role = 'manager', failUpload = false, failQueueStorage = false } = {}) {
  const values = new Map();
  const originalMap = { s1: 'data:image/jpeg;base64,original-photo-data' };
  values.set('dastyar_student_photos_v1', JSON.stringify(originalMap));
  const student = { id: 's1', class_id: 'c4الف', photo: originalMap.s1, photo_path: '' };
  const calls = { uploads: 0, queueWasSavedBeforeUpload: false };
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (failQueueStorage && key === 'dastyar_student_photo_upload_queue_v1') throw new Error('quota');
      values.set(key, String(value));
    }
  };
  const context = {
    console, Date, Math, JSON, Object, String, Set, Promise, Uint8Array, Blob,
    localStorage,
    navigator: { onLine: true },
    window: { isOffline: false, addEventListener() {} },
    user: { role }, sb: {},
    cache: { students: [student] },
    myStudents: () => [student],
    ensureStudentPhotoSession: async () => 'valid-session',
    studentPhotoJson: async () => ({ photos: [] }),
    studentPhotoUpload: async (id, blob) => {
      calls.uploads++;
      const saved = JSON.parse(localStorage.getItem('dastyar_student_photo_upload_queue_v1') || '{}');
      calls.queueWasSavedBeforeUpload = !!(saved.items && saved.items[id] && saved.items[id].state === 'pending');
      if (failUpload) throw new Error('network');
      return { photo_path: 'students/' + id + '/restored.jpg', signed_url: 'https://storage.example/restored.jpg' };
    },
    fetch: async () => ({
      ok: true,
      blob: async () => new Blob([new Uint8Array([255, 216, 255, 1, 2])], { type: 'image/jpeg' })
    }),
    updateVisibleStudentPhotoNodes() {},
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  vm.runInNewContext(queueSource + '\nthis.testMigrate = migrateClass4ALocalStudentPhotos; this.testLoadQueue = loadStudentPhotoUploadQueue;', context);
  return { context, values, student, calls, originalMap };
}

(async () => {
  const success = makeContext();
  const result = await success.context.testMigrate();
  assert.equal(result, true, 'successful upload should complete the queue');
  assert.equal(success.calls.uploads, 1, 'one matching local photo should upload once');
  assert.equal(success.calls.queueWasSavedBeforeUpload, true, 'durable queue must be saved before any upload begins');
  assert.equal(success.student.photo_path, 'students/s1/restored.jpg', 'successful server response must update the in-memory path');
  assert.equal(success.values.get('dastyar_student_photos_v1'), JSON.stringify(success.originalMap), 'original local photo backup must remain byte-for-byte unchanged');
  assert.equal(success.context.testLoadQueue().items.s1.state, 'completed', 'confirmed upload must be marked completed');

  const failed = makeContext({ failUpload: true });
  const failedResult = await failed.context.testMigrate();
  assert.equal(failedResult, false, 'failed upload must remain incomplete');
  assert.equal(failed.calls.uploads, 1, 'failed upload should be attempted once per run');
  assert.equal(failed.context.testLoadQueue().items.s1.state, 'pending', 'failed upload must remain queued');
  assert.equal(failed.context.testLoadQueue().items.s1.attempts, 1, 'failed upload attempt must be recorded');
  assert.equal(failed.values.get('dastyar_student_photos_v1'), JSON.stringify(failed.originalMap), 'failed upload must preserve original local photo');

  const teacher = makeContext({ role: 'teacher' });
  assert.equal(await teacher.context.testMigrate(), false, 'teacher sessions must not start manager bulk recovery');
  assert.equal(teacher.calls.uploads, 0, 'teacher session must not upload Class 4-A bulk photos');

  const storageFailure = makeContext({ failQueueStorage: true });
  assert.equal(await storageFailure.context.testMigrate(), false, 'queue persistence failure must stop uploads');
  assert.equal(storageFailure.calls.uploads, 0, 'no photo may upload unless the durable queue was saved first');
  console.log('PASS: Class 4-A offline photo backup, durable queue, server upload, and retry safeguards.');
})().catch(error => { console.error(error); process.exitCode = 1; });
