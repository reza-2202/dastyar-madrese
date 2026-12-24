'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const match=html.match(/function mergeLocalStudentSnapshotRows\([\s\S]*?\n\}/);
assert.ok(match,'student snapshot merge helper must exist');
const merge=vm.runInNewContext('('+match[0]+')');
const current=[
 {id:'student-1',class_id:'c2ب',first_name:'Server Name'},
 {id:'student-2',class_id:'c1الف',first_name:'Second'}
];
const local=[
 {id:'student-1',class_id:'c1الف',first_name:'Offline edit',_offline:true},
 {id:'deleted-student',class_id:'c1الف',first_name:'Stale local row'},
 {id:'pending-student',class_id:'c1الف',first_name:'Pending local row',_offline:true}
];
const merged=merge(current,local);
const one=merged.find(x=>x.id==='student-1');
assert.equal(one.class_id,'c2ب','stale local snapshot must never move an existing server student into another class');
assert.equal(one.first_name,'Offline edit','non-class pending offline edits should remain available');
assert.equal(merged.some(x=>x.id==='deleted-student'),false,'unmarked stale local students must not be reintroduced');
assert.equal(merged.some(x=>x.id==='pending-student'),true,'pending offline-created students must remain available');
assert.ok(html.includes("String(s.class_id).trim()===String(cf).trim()"),'student roster class filter must compare normalized class IDs');
assert.ok(sw.includes("if (isAppShell)"),'app shell must serve the cached shell before waiting for network');
assert.ok(sw.includes("event.waitUntil(") && sw.includes("fetch(event.request, { cache: 'no-store' })") && sw.includes("return cachedAppShell;"),'cached app shell must refresh in the background without blocking startup');
assert.ok(sw.includes("if (isParentPortal)"),'parent portal must retain its independent network-first refresh');
console.log('Class roster snapshot isolation and app-shell refresh regression tests passed.');
