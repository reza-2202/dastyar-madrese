'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('index.html', 'utf8');
const edgeSource = fs.readFileSync('supabase/functions/student-photos/index.ts', 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }

const helperStart = source.indexOf('function studentPhotoSignedUrlExpiresSoon(');
const helperEnd = source.indexOf(String.fromCharCode(10) + 'async function refreshStudentPhotosFromServer', helperStart);
assert(helperStart >= 0 && helperEnd > helperStart, 'Student photo URL reuse and expiry policy helpers are missing.');
const sandbox = {
  Date, URL,
  location: { href: 'https://reza-2202.github.io/dastyar-madrese/' },
  atob: value => Buffer.from(value, 'base64').toString('binary'),
  window: { addEventListener() {}, __dastyarStudentPhotoRecoveryEventsInstalled: false },
  document: { addEventListener() {} }
};
vm.runInNewContext(source.slice(helperStart, helperEnd) + '; this.shouldReplaceStudentPhotoUrl = shouldReplaceStudentPhotoUrl; this.studentPhotoUrlNeedsRefresh = studentPhotoUrlNeedsRefresh;', sandbox);
const shouldReplace = sandbox.shouldReplaceStudentPhotoUrl;
const jwt = exp => 'header.' + Buffer.from(JSON.stringify({ exp })).toString('base64url') + '.signature';
const student = { id: 's1', photo: 'https://storage.example/photo?token=opaque-old', photo_path: 'students/s1/photo.jpg', photo_signed_at: Date.now() };
const samePath = { signed_url: 'https://storage.example/photo?token=opaque-new', photo_path: 'students/s1/photo.jpg' };
assert(shouldReplace(student, samePath, false) === false, 'A new signed URL for the same photo object must not trigger a binary image re-download.');
assert(shouldReplace(student, { ...samePath, photo_path: 's1/photo-v2.jpg' }, false) === true, 'A changed storage path must replace the cached photo URL.');
assert(shouldReplace({ ...student, photo: '' }, samePath, false) === true, 'A missing cached photo URL must be hydrated.');
assert(shouldReplace(student, samePath, true) === true, 'A failed image must be able to renew its signed URL.');
assert(shouldReplace(student, samePath, 'changed') === false, 'A path-change refresh must not invalidate unchanged photo URLs.');
assert(shouldReplace({ ...student, photo: 'https://storage.example/photo?token=' + jwt(Math.floor(Date.now()/1000)-10) }, samePath, false) === true,
  'An expired signed URL must be renewed even when the photo storage path is unchanged.');
assert(shouldReplace({ ...student, photo: 'https://storage.example/photo?token=' + jwt(Math.floor(Date.now()/1000)+3600), photo_signed_at: Date.now() }, samePath, false) === false,
  'A fresh signed URL for the same photo object must not be needlessly replaced.');
assert(sandbox.studentPhotoUrlNeedsRefresh({ photo_path:'students/s1/photo.jpg', photo:'https://storage.example/photo?token=opaque-old' }) === true,
  'Legacy snapshots without signed URL issue time must renew the URL once.');
assert(source.includes('studentPhotoUrlNeedsRefresh(st)') && source.includes('expiredPhotoInScope'),
  'Expired or legacy signed URLs must bypass photo-list cooldown and request renewal.');
const sw = fs.readFileSync('sw.js', 'utf8');
assert(sw.includes("const STUDENT_PHOTO_CACHE = 'dastyar-student-photos-v1';"), 'student photo binaries must have a dedicated persistent cache');
assert(sw.includes('studentPhotoCacheKeyFromRequest(requestUrl)'), 'signed photo requests must map to a stable local cache key');
assert(sw.includes('await photoCache.match(studentPhotoKey)'), 'the service worker must check the local photo cache before network');
assert(sw.includes('await photoCache.put(studentPhotoKey, networkPhoto.clone())'), 'the first successful photo response must be persisted locally');
assert(sw.includes("data.type !== 'DASTYAR_PURGE_STUDENT_PHOTO'"), 'photo replacement and deletion must support local cache cleanup');
assert(shouldReplace(student, samePath, false, true) === true, 'A targeted changed student must receive a fresh signed URL even after its cached photo_path was updated.');

const photoUiStart = source.indexOf('function updateVisibleStudentPhotoNodes(){');
const photoUiEnd = source.indexOf('function shouldReplaceStudentPhotoUrl', photoUiStart);
const photoUi = source.slice(photoUiStart, photoUiEnd);
assert(photoUi.split('ensureStudentPhotosFromServer(true,id)').length - 1 === 2, 'Image load failures must request a recovery refresh.');
assert(photoUi.includes("if(img.getAttribute('src')!==src)img.setAttribute('src',src)"), 'Visible images should only receive a changed URL.');
assert(!photoUi.includes("if(studentPage&&!studentPage.classList.contains('on'))return"),
  'Photo DOM reconciliation must also update a hidden student page so navigation timing cannot strand blank placeholders.');
assert(photoUi.includes("var cards=box.querySelectorAll('details.student-details[data-student-id]')"),
  'Photo reconciliation must inspect the student list even when that page is not currently visible.');
const studentListStart = source.indexOf('function renderStudents(){');
const studentListEnd = source.indexOf('async function saveStudentContacts', studentListStart);
assert(studentListStart >= 0 && studentListEnd > studentListStart, 'Student list renderer must exist.');
const studentList = source.slice(studentListStart, studentListEnd);
assert(studentList.split("ensureStudentPhotosFromServer(true,\\''+safe(s.id)+'\\')").length - 1 === 2,
  'Student-list image failures must renew only the affected student photo URL, not request every student photo.');

assert(source.includes('refreshStudentPhotosFromServer(false,false,changedPhotoIds.slice(photoOffset,photoOffset+500))'), 'Incremental photo-path changes must request only the changed student photo IDs.');
assert(source.includes("studentPhotoJson('list',targeted?{student_ids:targetIds}:{})"), 'Photo refresh must send targeted IDs to the Edge Function when available.');
assert(!source.includes('!!forceRefresh,forceStudentId'), 'Photo refresh must not reference the previously undefined forceStudentId variable.');
assert(source.includes('refreshStudentPhotosFromServer(false,!!force,targetId?[targetId]:null)'), 'Image failure recovery must refresh only the affected student.');
assert(edgeSource.includes('body.student_ids'), 'Photo Edge Function must accept an optional list of changed student IDs.');
assert(edgeSource.includes('query = query.in("id", requestedIds)'), 'Targeted photo list must filter by student IDs at the database request.');
assert(edgeSource.includes('MAX_TARGETED_STUDENTS = 500'), 'Targeted photo requests must have a bounded ID list.');
const auditStart = source.indexOf('window.dastyarBuildLocalDiagnosticReport=async function(){');
const auditEnd = source.indexOf('window.dastyarCopyLocalDiagnosticReport=async function(){', auditStart);
assert(auditStart >= 0 && auditEnd > auditStart, 'The manager local diagnostic report must exist.');
const audit = source.slice(auditStart, auditEnd);
assert(audit.includes("loadStudentPhotosMap()") && audit.includes("String(st.class_id||'')==='c4الف'"), 'The report must inspect the local photo map and class 4-A students.');
assert(audit.includes('class4ALocalWithoutServerPath') && audit.includes('class4AWithServerPath'), 'The report must distinguish local photos lacking a server path from students with a server path.');
assert(!audit.includes('studentPhotoUpload(') && !audit.includes('studentPhotoJson(') && !audit.includes('fetch('), 'The photo audit must never upload photos or make network requests.');
assert(!audit.includes('localStorage.setItem(') && !audit.includes('localStorage.removeItem(') && !audit.includes('saveStudentPhotoLocal('), 'The photo audit must not change or delete local photo data.');
assert(audit.includes('بدون نمایش شناسه یا محتوای عکس'), 'The photo audit must not expose student identifiers or photo contents.');

const recoveryStart = source.indexOf('async function migrateLocalStudentPhotosToServer(');
const recoveryEnd = source.indexOf('if(!window.__dastyarStudentPhotoRecoveryEventsInstalled)', recoveryStart);
assert(source.includes("dastyar_student_photo_recovery_v1") && source.includes("createObjectStore('photos',{keyPath:'studentId'})"),
  'Offline photo uploads must have a separate durable IndexedDB backup store.');
assert(recoveryStart >= 0 && recoveryEnd > recoveryStart, 'Durable local photo recovery worker must exist.');
const recovery = source.slice(recoveryStart, recoveryEnd);
assert(recovery.includes("String(st.class_id||'')!=='c4الف'"), 'Legacy auto-recovery must be restricted to the verified Class 4-A photos.');
assert(recovery.indexOf('await saveStudentPhotoRecoveryRecord') < recovery.indexOf('await studentPhotoUpload'),
  'A durable local backup must commit before any photo upload.');
assert(recovery.includes('serverMap&&serverMap[id]&&serverMap[id].photo_path'), 'Retry must reconcile a confirmed server path before uploading again after a lost response.');
assert(recovery.includes("status:'uploaded'") && recovery.includes("status:permanent?'blocked':'pending'"),
  'Photo recovery must persist acknowledged and retryable states.');
assert(recovery.includes('nextAttemptAt') && recovery.includes('Math.min(60000*Math.pow'), 'Failed uploads must use persisted exponential retry backoff.');
assert(source.includes('await queueStudentPhotoRecovery(studentId,dataUrl)') && source.includes("window.addEventListener('online'"),
  'New offline photo edits must enter the durable queue and retry when connectivity returns.');
assert(recovery.includes("status:'pending-persist',source:recordSource,photoPath:result.photo_path") && recovery.includes("status:'uploaded',lastError:''") && source.includes('if(dataUrl)next.dataUrl=String(dataUrl)'),
  'A successful upload must retain its backup, persist the local snapshot, and only then acknowledge the queue.');



const migrationStart = source.indexOf('async function migrateLocalStudentPhotosToServer(');
const migrationEnd = source.indexOf('if(!window.__dastyarStudentPhotoRecoveryEventsInstalled)', migrationStart);
assert(migrationStart >= 0 && migrationEnd > migrationStart, 'Durable photo migration worker must exist.');
const migration = source.slice(migrationStart, migrationEnd);
assert(migration.includes('dastyar_class4a_photo_recovery_approved_ids_v1') && migration.includes("recordSource==='class4a-legacy-recovery'"),
  'Legacy Class 4-A recovery must be gated by the exact manager-approved student ID list.');
assert(migration.includes("String(st.class_id||'')!=='c4الف'"),
  'Legacy recovery must be restricted to Class 4-A.');
assert(migration.includes("onlyIfEmpty:isLegacy"), 'Legacy recovery must never overwrite a different existing server photo.');
assert(source.includes('error.status=res.status'), 'The upload helper must preserve HTTP conflict status for safe blocking.');
assert(migration.includes("status:'pending-persist'") && migration.includes("status:'uploaded'"),
  'A queue item may be acknowledged only after the local snapshot has been persisted.');
assert(migration.indexOf('await window.DastyarOffline.saveSnapshot') < migration.indexOf("status:'uploaded'"),
  'The durable queue must not be marked uploaded before IndexedDB snapshot persistence.');
assert(source.includes('window.dastyarPrepareClass4APhotoRecovery') && source.includes('dastyar-class4a-photo-backup-v1'),
  'The manager recovery workflow must export an independent photo backup.');
assert(source.includes('classRows.length!==21||localRows.length!==19||candidates.length!==17||withServerPath.length!==2'),
  'The recovery workflow must stop if the current phone data no longer matches the audited 21/19/17/2 counts.');
assert(source.includes('window.confirm(') && source.includes('dastyar_class4a_photo_recovery_approved_ids_v1'),
  'No legacy upload may begin before explicit confirmation of the exported backup.');
assert(source.includes("source:'offline-edit'"), 'New ordinary offline photo edits must continue using the durable queue.');
assert(edgeSource.includes('crypto.subtle.digest("SHA-256", bytes)') && edgeSource.includes('upsert: onlyIfEmpty'),
  'Photo upload paths must be content-addressed for idempotent retries.');
assert(edgeSource.includes('only_if_empty') && edgeSource.includes('.is("photo_path", null)') && edgeSource.includes('}, 409)'),
  'Legacy recovery uploads must conditionally set only an empty server photo path.');
assert(edgeSource.includes('crypto.randomUUID()') && edgeSource.includes('upsert: onlyIfEmpty'),
  'Ordinary photo edits must keep unique non-upsert uploads; only protected recovery uses stable upsert paths.');
assert(edgeSource.includes('if (onlyIfEmpty) {') && edgeSource.includes('if (old && old !== path)'),
  'Only protected recovery uploads may use a content-addressed path and refuse an existing different server photo.');

console.log('Student photo cache and recovery policy tests passed.');
