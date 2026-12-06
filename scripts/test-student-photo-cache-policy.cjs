'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('index.html', 'utf8');
const edgeSource = fs.readFileSync('supabase/functions/student-photos/index.ts', 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }

const helperStart = source.indexOf('function shouldReplaceStudentPhotoUrl(');
const helperEnd = source.indexOf(String.fromCharCode(10) + '}', helperStart) + 2;
assert(helperStart >= 0 && helperEnd > helperStart, 'Student photo URL reuse policy helper is missing.');
const sandbox = {};
vm.runInNewContext(source.slice(helperStart, helperEnd) + '; this.shouldReplaceStudentPhotoUrl = shouldReplaceStudentPhotoUrl;', sandbox);
const shouldReplace = sandbox.shouldReplaceStudentPhotoUrl;
const student = { id: 's1', photo: 'https://storage.example/photo?token=old', photo_path: 's1/photo.jpg' };
const samePath = { signed_url: 'https://storage.example/photo?token=new', photo_path: 's1/photo.jpg' };
assert(shouldReplace(student, samePath, false) === false, 'A new signed URL for the same photo object must not trigger a binary image re-download.');
assert(shouldReplace(student, { ...samePath, photo_path: 's1/photo-v2.jpg' }, false) === true, 'A changed storage path must replace the cached photo URL.');
assert(shouldReplace({ ...student, photo: '' }, samePath, false) === true, 'A missing cached photo URL must be hydrated.');
assert(shouldReplace(student, samePath, true) === true, 'A failed image must be able to renew its signed URL.');
assert(shouldReplace(student, samePath, 'changed') === false, 'A path-change refresh must not invalidate unchanged photo URLs.');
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
console.log('Student photo cache policy tests passed (12 assertions).');
