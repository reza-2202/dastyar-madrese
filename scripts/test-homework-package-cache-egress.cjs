'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const helperStart = html.indexOf('function syncHomeworkPackageCacheFromState(classId){');
const saveStart = html.indexOf('window.dastyarSaveHomeworkFeedback=async function(taskId){');
const saveEnd = html.indexOf('\nwindow.dastyarCompleteHomeworkTask=', saveStart);
assert(helperStart >= 0 && saveStart > helperStart && saveEnd > saveStart, 'homework package cache helper or feedback saver was not found');

const helper = html.slice(helperStart, saveStart);
assert(helper.includes('Date.now()-state.loadedAt>30000'), 'stale homework state must not be used for package generation');
assert(helper.includes('Array.isArray(state.tasks)'), 'task rows must come from the loaded local homework state');
assert(helper.includes('Array.isArray(state.feedback)'), 'feedback rows must come from the loaded local homework state');
assert(helper.includes('String(x.class_id)===classKey'), 'only rows from the requested class may enter the package cache');
assert(helper.includes('window.__dastyarHomeworkPackageTasks'), 'task package cache must be populated');
assert(helper.includes('window.__dastyarHomeworkPackageFeedback'), 'feedback package cache must be populated');

const save = html.slice(saveStart, saveEnd);
assert(save.includes('var packageCacheFresh=!!(state.loadedAt&&Date.now()-state.loadedAt<=30000)'), 'feedback save must capture cache freshness before mutation');
assert(save.includes('if(packageCacheFresh)state.loadedAt=Date.now()'), 'fresh local state must remain fresh after the new feedback is added');
assert(save.includes('if(!syncHomeworkPackageCacheFromState(task.class_id))await loadPackageRows(task.class_id,true)'), 'full homework reads must remain only as a stale-cache fallback');
assert(save.indexOf('syncHomeworkPackageCacheFromState(task.class_id)') < save.indexOf('window.refreshParentPortalPackageAfterFollowup(task.class_id)'), 'parent package refresh must use the updated local cache');

console.log('Homework package cache egress regression checks passed (10 assertions).');
