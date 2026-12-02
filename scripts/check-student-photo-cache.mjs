import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const helpersStart = html.indexOf('// عکس‌های دریافتی از سرور به‌صورت Blob در IndexedDB نگهداری می‌شوند');
const sessionStart = html.indexOf('var studentPhotoSessionToken=', helpersStart);
assert.ok(helpersStart >= 0 && sessionStart > helpersStart, 'IndexedDB photo cache helpers must exist');
const helpers = html.slice(helpersStart, sessionStart);
new vm.Script(helpers, { filename: 'student-photo-cache-helpers.js' });

const refreshStart = html.indexOf('async function refreshStudentPhotosFromServer(');
const refreshEnd = html.indexOf('var studentPhotoRefreshPromise=', refreshStart);
assert.ok(refreshStart >= 0 && refreshEnd > refreshStart, 'student photo refresh function must exist');
new vm.Script(html.slice(refreshStart, refreshEnd), { filename: 'student-photo-refresh.js' });

assert.match(helpers, /indexedDB\.open\(STUDENT_PHOTO_DB_NAME,1\)/);
assert.match(helpers, /photoPath!==String\(photoPath\|\|''\)/);
assert.match(helpers, /fetch\(signedUrl/);
assert.match(helpers, /await response\.blob\(\)/);
assert.match(helpers, /STUDENT_PHOTO_MAX_BYTES=256\*1024/);
assert.match(helpers, /while\(rows\.length>=400\)/);
assert.match(helpers, /owner:owner/);
assert.match(helpers, /studentPhotoHydrationGeneration/);
assert.match(helpers, /studentPhotoHydrationKey/);
assert.match(html, /studentPhotoSessionOwner/);
assert.ok(helpers.includes("!/^image\\//i.test(blob.type)"), 'server photo MIME validation must accept image/* types');
assert.match(helpers, /owner!==studentPhotoOwnerKey\(\)/);
assert.match(helpers, /STUDENT_PHOTO_MAX_BYTES=256\*1024/);
assert.match(html, /await deleteStudentPhotoRecord\(studentId,owner\)/);
assert.match(html, /await putStudentPhotoRecord\(studentId,blob,st\.photo_path,owner\)/);
assert.match(html, /hydrateStudentPhotosFromIndexedDB\(\)/);
assert.match(html, /function resetStudentPhotoSessionState\(\)/);
assert.match(html, /studentPhotoSessionToken='',studentPhotoSessionOwner=''/);
assert.match(html, /resetStudentPhotoSessionState\(\)/);
assert.match(html, /allowed\.has\(String\(s\.id\)\)/);
assert.match(refreshStart >= 0 ? html.slice(refreshStart, refreshEnd) : '', /getCachedStudentPhotoUrl\(sid,remotePath,owner\)/);
console.log('Student photo IndexedDB cache guardrails passed.');
