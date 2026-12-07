'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');
const marker = '<script id="dastyar-academic-year-rollover-v1">';
const start = html.lastIndexOf(marker);
assert.notEqual(start, -1, 'academic year rollover script must exist');
const bodyStart = html.indexOf('>', start) + 1;
const end = html.indexOf('</script>', bodyStart);
assert.notEqual(end, -1, 'academic year rollover script must close');
const code = html.slice(bodyStart, end);
assert.match(code, /function isAdmin\(\)\{return !!\(user&&user\.role==='admin'\);\}/, 'rollover must be admin-only');
assert.match(code, /GRADE_NEXT=\{'اول':'دوم','دوم':'سوم','سوم':'چهارم','چهارم':'پنجم','پنجم':'ششم','ششم':'فارغ‌التحصیلان'\}/, 'grade progression and graduation mapping must be explicit');
assert.match(code, /sb\.from\('sa_classes'\)\.insert\(newRows\)/, 'new year classes must be created separately');
assert.match(code, /sb\.from\('sa_students'\)\.update\(\{class_id:p\.target\.id\}\)\.eq\('class_id',p\.source\.id\)/, 'only student class membership may be changed');
assert.match(code, /serverCount!==list\.length/, 'local roster must match server roster before transfer');
assert.match(code, /consecutiveYears\(source,target\)/, 'only consecutive school years may be rolled over');
assert.match(code, /conflicts=.*sa_students.*sa_classes.*sa_users/s, 'pending student/class/account writes must block rollover');
assert.match(code, /sb\.from\('sa_students'\)\.update\(\{class_id:sc\.sourceId\}\)/, 'student class changes must have a rollback path');
assert.match(code, /sb\.from\('sa_classes'\)\.delete\(\)\.in\('id',ids\)/, 'rollback may delete only newly-created target classes');
assert.doesNotMatch(code, /\.from\('(sa_attendance|sa_scores|sa_competencies|sa_activities|sa_evaluations|sa_discipline|sa_finance|sa_student_guidance)'\)/, 'historical academic records must never be updated or moved');
assert.doesNotMatch(code, /\.from\('sa_classes'\)\.delete\(\)\.eq\('id',p\.source\.id\)/, 'source classes must never be deleted');
assert.match(html, /local\[key\]=clean\(JSON\.parse\(raw\)\)/, 'nested local backup snapshots must be sanitized before export');
console.log('Academic-year rollover and backup secret-sanitization policy checks passed.');

async function simulateRollover({selectedIds, failSourceId} = {}) {
  const initialClasses = selectedIds.map((id, i) => ({
    id, label: 'اول ' + (i ? 'ب' : 'الف'), grade: 'اول',
    section: i ? 'ب' : 'الف', teacher_name: 'معلم', teacher_user: 'teacher1'
  }));
  const initialStudents = selectedIds.map((id, i) => ({
    id: 'student-' + i, class_id: id, first_name: 'نام' + i,
    last_name: 'خانوادگی' + i, code: 'code-' + i, father_name: 'پدر',
    birth_date: '۱۳۹۵/۰۱/۰۱', emergency_phone_1: '09120000000'
  }));
  const serverClasses = structuredClone(initialClasses);
  const serverStudents = structuredClone(initialStudents);
  const serverUsers = [{id:'teacher-user-id',username:'teacher1',role:'teacher',class_ids:selectedIds.slice()}];
  const calls = [];
  let idCounter = 0;
  const sb = { from(table) {
    const q = { table, action:'select', filters:[], payload:null };
    q.select = function(){this.action='select';return this;};
    q.eq = function(col,val){this.filters.push({col,val});return this;};
    q.in = function(col,vals){this.filters.push({col,vals});return this;};
    q.insert = function(rows){this.action='insert';this.payload=rows;return this;};
    q.update = function(row){this.action='update';this.payload=row;return this;};
    q.delete = function(){this.action='delete';return this;};
    q.then = function(resolve,reject) {
      const execute = async () => {
        calls.push({table:this.table,action:this.action,payload:this.payload,filters:this.filters});
        const data = this.table==='sa_classes'?serverClasses:this.table==='sa_students'?serverStudents:this.table==='sa_users'?serverUsers:[];
        const matches = row => this.filters.every(f => f.vals ? f.vals.map(String).includes(String(row[f.col])) : String(row[f.col])===String(f.val));
        if(this.action==='select')return {data:data.filter(matches).map(x=>({id:x.id})),error:null};
        if(this.action==='insert'){data.push(...structuredClone(this.payload));return {data:[],error:null};}
        if(this.action==='update'){
          if(this.table==='sa_students' && failSourceId && this.filters.some(f=>f.col==='class_id'&&String(f.val)===String(failSourceId)))return {data:[],error:{message:'simulated update failure'}};
          data.filter(matches).forEach(row=>Object.assign(row,structuredClone(this.payload)));
          return {data:[],error:null};
        }
        if(this.action==='delete'){for(let i=data.length-1;i>=0;i--)if(matches(data[i]))data.splice(i,1);return {data:[],error:null};}
        return {data:[],error:null};
      };
      return execute().then(resolve,reject);
    };
    return q;
  }};
  const local = new Map();
  const statusEl = {textContent:'',style:{}};
  const document = {
    readyState:'loading',
    addEventListener(){},
    getElementById(id) {
      if(id==='dastyar-rollover-source-year')return {value:'۱۴۰۵–۱۴۰۶'};
      if(id==='dastyar-rollover-target-year')return {value:'۱۴۰۶–۱۴۰۷'};
      if(id==='dastyar-year-rollover-status')return statusEl;
      return null;
    },
    querySelectorAll(selector) {return selector==='.dastyar-rollover-source:checked'?selectedIds.map(value=>({value})):[];},
    querySelector() {return {disabled:false};}
  };
  const window = {
    user:{role:'admin',username:'admin'}, isOffline:false,
    crypto:{randomUUID(){return 'test-uuid-'+(++idCounter);}},
    DastyarOffline:{status(){return {pending:Promise.resolve([])};},async saveSnapshot(){}}
  };
  const context = {
    window,document,navigator:{onLine:true},localStorage:{
      getItem(k){return local.has(k)?local.get(k):null;},
      setItem(k,v){local.set(k,String(v));},
      removeItem(k){local.delete(k);}
    },
    user:window.user,cache:{classes:initialClasses,students:structuredClone(initialStudents),users:[{id:'teacher-user-id',username:'teacher1',role:'teacher',class_ids:selectedIds.slice()}],attendance:[{id:'attendance-1',class_id:selectedIds[0]}],scores:[{id:'score-1',class_id:selectedIds[0]}]},
    sb,confirm(){return true;},toast(){},persistLocalSchoolCache(){},
    renderStudents(){},refreshDash(){},renderTeacherAdminList(){},
    crypto:window.crypto,console
  };
  vm.runInNewContext(code,context,{timeout:1000});
  await context.window.dastyarRunAcademicYearRollover();
  return {context,serverClasses,serverStudents,serverUsers,calls,statusEl};
}
(async()=>{
  const ok=await simulateRollover({selectedIds:['old-a']});
  assert.equal(ok.serverStudents[0].class_id,ok.serverClasses.find(c=>c.id!=='old-a').id,'student must move to the new class');
  assert.equal(ok.context.cache.students[0].class_id,ok.serverStudents[0].class_id,'local student cache must match the server');
  assert.equal(ok.serverClasses.some(c=>c.id==='old-a'),true,'source class must remain');
  assert.equal(ok.serverClasses.length,2,'a separate destination class must be created');
  assert.equal(ok.serverClasses[1].label,'دوم الف — سال تحصیلی ۱۴۰۶–۱۴۰۷','destination class must carry next grade and year');
  assert.equal(ok.serverUsers[0].class_ids.includes(ok.serverClasses[1].id),true,'teacher access must include the new class');
  assert.deepEqual(ok.calls.filter(c=>c.table==='sa_students'&&c.action==='update').map(c=>Object.keys(c.payload)),[['class_id']],'only class_id may be updated on students');
  assert.equal(ok.calls.some(c=>['sa_attendance','sa_scores','sa_competencies','sa_activities','sa_evaluations','sa_discipline'].includes(c.table)),false,'historical records must not be queried or changed');
  const rollback=await simulateRollover({selectedIds:['old-a','old-b'],failSourceId:'old-b'});
  assert.deepEqual(rollback.serverStudents.map(s=>s.class_id),['old-a','old-b'],'failed rollover must restore already-moved students');
  assert.deepEqual(rollback.serverClasses.map(c=>c.id),['old-a','old-b'],'failed rollover must remove only newly-created destination classes');
  console.log('Simulated successful and failed rollovers passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});

