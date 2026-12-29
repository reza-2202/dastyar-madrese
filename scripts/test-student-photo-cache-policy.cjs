'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('index.html', 'utf8');
const recoverySource = fs.readFileSync('student-photo-recovery.js', 'utf8');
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
assert(recovery.includes('serverMap[id]&&serverMap[id].photo_path'), 'Retry must reconcile the server list before uploading to prevent duplicate uploads after a lost response.');
assert(recovery.includes("status:'uploaded'") && recovery.includes("status:permanent?'blocked':'pending'"),
  'Photo recovery must persist acknowledged and retryable states.');
assert(recovery.includes('nextAttemptAt') && recovery.includes('Math.min(60000*Math.pow'), 'Failed uploads must use persisted exponential retry backoff.');
assert(source.includes('await queueStudentPhotoRecovery(studentId,dataUrl)') && source.includes("window.addEventListener('online'"),
  'New offline photo edits must enter the durable queue and retry when connectivity returns.');
assert(source.includes("status:'uploaded',photoPath:result.photo_path") && source.includes('if(dataUrl)next.dataUrl=String(dataUrl)'),
  'A successful upload must retain the local backup and record the confirmed server path.');

assert(recoverySource.includes('dastyar-class4a-photo-backup-v1') && recoverySource.includes('window.confirm('),
  'Class 4-A recovery must export an external photo backup and require explicit confirmation before starting upload.');
assert(recoverySource.indexOf('window.confirm(') < recoverySource.indexOf("localStorage.setItem(key,'1')"),
  'Recovery approval must not be recorded before the external backup confirmation.');
assert(recoverySource.includes("EXPECTED_PHOTOS=17") && recoverySource.includes("CLASS_ID='c4الف'"),
  'The recovery tool must be limited to the 17 verified Class 4-A photos.');
assert(!recoverySource.includes('studentPhotoUpload(') && !recoverySource.includes('fetch(SB_URL'),
  'The backup UI must not upload directly; it must hand off to the existing durable retry worker.');
assert(source.includes('function isClass4APhotoRecoveryApproved()') && source.includes('if(!isClass4APhotoRecoveryApproved())return false'),
  'The existing photo migration worker must remain gated until manager backup approval.');
assert(source.includes('var migrated=0;') && source.includes('if(migrateLocal&&!targeted)'),
  'The existing durable offline photo migration path must remain intact.');
assert(source.includes('recoveryClass4A:true') && source.includes('record.recoveryClass4A?{onlyIfEmpty:true}:undefined'),
  'Only the explicitly backed-up Class 4-A recovery records may use the null-only upload guard.');
assert(source.includes('studentPhotoUpload(studentId,blob)'),
  'Ordinary manual photo uploads must retain their pre-existing behavior.');
assert(edgeSource.includes('form.get("only_if_empty")') && edgeSource.includes('crypto.subtle.digest("SHA-256", bytes)'),
  'Recovery uploads must use a stable content-addressed path for retry idempotency.');
assert(edgeSource.includes('.is("photo_path", null).select("id").maybeSingle()'),
  'Recovery must use an atomic null-only database update to avoid replacing a concurrently added photo.');
assert(edgeSource.includes('crypto.randomUUID()') && edgeSource.includes('upsert: onlyIfEmpty'),
  'Ordinary uploads must retain their original unique-path behavior while recovery alone uses idempotent upsert.');

console.log('Student photo cache policy tests passed (persistent binary cache, URL renewal, targeted delta and local cleanup).');
