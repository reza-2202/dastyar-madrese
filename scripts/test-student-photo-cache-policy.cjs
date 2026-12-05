'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('index.html', 'utf8');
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

const photoUiStart = source.indexOf('function updateVisibleStudentPhotoNodes(){');
const photoUiEnd = source.indexOf('function shouldReplaceStudentPhotoUrl', photoUiStart);
const photoUi = source.slice(photoUiStart, photoUiEnd);
assert(photoUi.split('ensureStudentPhotosFromServer(true)').length - 1 === 2, 'Image load failures must request a recovery refresh.');
assert(photoUi.includes("if(img.getAttribute('src')!==src)img.setAttribute('src',src)"), 'Visible images should only receive a changed URL.');
assert(source.includes("refreshStudentPhotosFromServer(false,'changed')"), 'Incremental photo-path changes must request a path-sensitive photo-list refresh.');
assert(source.includes('refreshStudentPhotosFromServer(false,!!force)'), 'The shared photo refresh must preserve the existing forced-recovery path.');
console.log('Student photo cache policy tests passed (9 assertions).');
