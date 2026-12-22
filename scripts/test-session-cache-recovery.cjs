'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
function has(fragment,message){assert.ok(html.includes(fragment),message);}
has("function teacherScopedSnapshotKey(target)","per-teacher snapshot key is missing");
has("function saveTeacherScopedSnapshot(snapshot)","per-teacher snapshot writer is missing");
has("function restoreTeacherScopedSnapshot(target)","per-teacher snapshot restore is missing");
has("if(String(key)==='dastyar_school_snapshot_v1'&&window.user&&window.user.role==='teacher')","teacher writes to the canonical localStorage snapshot are not isolated");
has("if(window.user&&window.user.role==='teacher'){\n          saveTeacherScopedSnapshot(snapshot);","teacher IndexedDB snapshot writes are not isolated");
has("if(typeof user!=='undefined'&&user&&user.role==='teacher'){saveTeacherScopedSnapshot(cache);return;}","teacher persistence still overwrites the school snapshot");
has("if(!(typeof user!=='undefined'&&user&&user.role==='teacher'))try{localStorage.setItem('dastyar_school_snapshot_v1'","attendance flush still overwrites the school snapshot for teachers");
has("restoreTeacherScopedSnapshot(user);","teacher baseline failure can retain a previous teacher's view");
has("const prev=previous[name]||[];","per-table fallback no longer uses the active session's own snapshot");
has("var fullManagerBaselineComplete=!!(!teacherScope&&window.__dastyarLastFullReloadServerSuccess===true&&window.__dastyarDeltaBaselineTablesSuccess===true&&window.__dastyarAttendanceFetchWasRemote===true&&results.length===11&&results.every(function(r){return !!(r&&!r.error&&Array.isArray(r.data));}))","teacher-scoped data can still replace the canonical school snapshot");
has("else if(user.role==='admin'&&localStorage.getItem('dastyar_full_school_snapshot_valid_v2')!=='1')clearSessionViewCache();","manager login does not fail closed when a verified full-school snapshot is unavailable");
console.log('Teacher/manager snapshot isolation assertions passed.');
