'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi)].map(m => m[2] || '');
const source = scripts.join('\\n');
function assert(ok, message) { if (!ok) throw new Error(message); }

const helperMatch = source.match(/function shouldReplaceStudentPhotoUrl\\(student,remote,forceRefresh,forceStudentId\\)\\{[\\s\\S]*?\\n\\}/);
assert(helperMatch, 'Student photo URL reuse policy helper is missing.');
const sandbox = {};
vm.runInNewContext(helperMatch[0] + '; this.shouldReplaceStudentPhotoUrl = shouldReplaceStudentPhotoUrl;', sandbox);
const shouldReplace = sandbox.shouldReplaceStudentPhotoUrl;
const student = { id: 's1', photo: 'https://storage.example/photo?token=old', photo_path: 's1/photo.jpg' };
const samePath = { signed_url: 'https://storage.example/photo?token=new', photo_path: 's1/photo.jpg' };
assert(shouldReplace(student, samePath, false, '') === false, 'A new signed URL for the same photo object must not trigger a binary image re-download.');
assert(shouldReplace(student, { ...samePath, photo_path: 's1/photo-v2.jpg' }, false, '') === true, 'A changed storage path must replace the cached photo URL.');
assert(shouldReplace({ ...student, photo: '' }, samePath, false, '') === true, 'A missing cached photo URL must be hydrated.');
assert(shouldReplace(student, samePath, true, 's1') === true, 'A failed image must be able to renew its own signed URL.');
assert(shouldReplace(student, samePath, true, 's2') === false, 'Renewing one failed image must not invalidate every other student photo.');
assert(shouldReplace(student, samePath, true, '') === false, 'A broad refresh must not replace unchanged photo URLs.');

const photoUiStart = source.indexOf('function updateVisibleStudentPhotoNodes(){');
const photoUiEnd = source.indexOf('function shouldReplaceStudentPhotoUrl', photoUiStart);
const photoUi = source.slice(photoUiStart, photoUiEnd);
assert((photoUi.match(/ensureStudentPhotosFromServer\\(true,id\\)/g) || []).length === 2, 'Image load failures must request renewal for only the affected student.');
assert(/if\\(img\\.getAttribute\\('src'\\)!==src\\)img\\.setAttribute\\('src',src\\)/.test(photoUi), 'Visible images should only receive a changed URL.');
assert(/refreshStudentPhotosFromServer\\(false,true\\)/.test(source), 'Incremental photo-path changes must request a focused photo-list refresh.');
assert(/refreshStudentPhotosFromServer\\(false,!!force,targetId\\)/.test(source), 'Targeted renewal must pass the affected student ID through the shared request.');
console.log('Student photo cache policy tests passed (10 assertions).');
