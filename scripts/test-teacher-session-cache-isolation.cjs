'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function __dastyarIsolateTeacherCacheForSession(){');
const end=html.indexOf('\nvar originalReloadForTeacherScope',start);
if(start<0||end<0)throw new Error('Teacher cache isolation helper was not found');
const helper=html.slice(start,end);
function fixture(role,classes){
 const cache={
  classes:[{id:'A',label:'Class A'},{id:'B',label:'Class B'}],
  students:[{id:'sa',class_id:'A'},{id:'sb',class_id:'B'}],
  attendance:[{id:'aa',class_id:'A',student_id:'sa'},{id:'ab',class_id:'B',student_id:'sb'}],
  scores:[{id:'xa',student_id:'sa'},{id:'xb',student_id:'sb'}],
  competencies:[{id:'ca',student_id:'sa'},{id:'cb',student_id:'sb'}],
  activities:[{id:'qa',class_id:'A'},{id:'qb',class_id:'B'}],
  evaluations:[{id:'ea',class_id:'A'},{id:'eb',class_id:'B'}],
  discipline:[{id:'da',class_id:'A'},{id:'db',class_id:'B'}],
  finance:[{id:'fa',class_id:'A'},{id:'fb',class_id:'B'}],
  student_guidance:[{id:'ga',student_id:'sa'},{id:'gb',student_id:'sb'}],
  parent_contacts:[{id:'pa',class_id:'A'},{id:'pb',class_id:'B'}],
  achievements:[{id:'ha',student_id:'sa'},{id:'hb',student_id:'sb'}],
  weekly_schedules:[{id:'wa',class_id:'A'},{id:'wb',class_id:'B'}],
  documents:[{id:'doca',class_id:'A'},{id:'docb',class_id:'B'},{id:'doct',teacher_username:'teacher-b'}]
 };
 const user={id:'u-b',username:'teacher-b',full_name:'Teacher B',role,class_ids:classes};
 const window={};
 return {cache,user,window};
}
const c=fixture('teacher',['B']);
const context=vm.createContext(c);
vm.runInContext(helper+';__dastyarIsolateTeacherCacheForSession();',context);
if(c.cache.classes.length!==1||c.cache.classes[0].id!=='B')throw new Error('Previous teacher class leaked');
if(c.cache.students.length!==1||c.cache.students[0].id!=='sb')throw new Error('Previous teacher students leaked');
for(const key of ['attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance','parent_contacts','achievements','weekly_schedules']){
 if(c.cache[key].some(row=>row.class_id==='A'||row.student_id==='sa'))throw new Error('Previous teacher data leaked in '+key);
}
if(c.cache.documents.some(row=>row.id==='doca'))throw new Error('Previous teacher documents leaked');
if(!c.cache.documents.some(row=>row.id==='docb'))throw new Error('Current class document was dropped');
if(!c.cache.documents.some(row=>row.id==='doct'))throw new Error('Current teacher document was dropped');
const m=fixture('admin',[]);
const before=JSON.stringify(m.cache);
vm.runInNewContext(helper+';__dastyarIsolateTeacherCacheForSession();',vm.createContext(m));
if(JSON.stringify(m.cache)!==before)throw new Error('Manager cache was unexpectedly modified');
console.log('Teacher A→B cache isolation and manager non-interference passed.');
