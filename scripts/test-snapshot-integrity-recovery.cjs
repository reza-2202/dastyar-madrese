'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');

const html=fs.readFileSync('index.html','utf8');
const integrityStart=html.indexOf('function evaluateSnapshotIntegrity(snapshot,manifest){');
assert(integrityStart>=0,'snapshot integrity evaluator missing');
function extractFunction(source,start){
  const open=source.indexOf('{',start);
  let depth=0,quote='',escape=false,lineComment=false,blockComment=false;
  for(let i=open;i<source.length;i++){
    const ch=source[i],next=source[i+1];
    if(lineComment){if(ch==='\n')lineComment=false;continue;}
    if(blockComment){if(ch==='*'&&next==='/'){blockComment=false;i++;}continue;}
    if(quote){if(escape){escape=false;continue;}if(ch==='\\'){escape=true;continue;}if(ch===quote)quote='';continue;}
    if(ch==='/'&&next==='/'){lineComment=true;i++;continue;}
    if(ch==='/'&&next==='*'){blockComment=true;i++;continue;}
    if(ch==='"'||ch==="'"||ch==='`'){quote=ch;continue;}
    if(ch==='{')depth++;
    if(ch==='}'&&--depth===0)return source.slice(start,i+1);
  }
  throw new Error('unterminated function source');
}
const evaluatorSource=extractFunction(html,integrityStart);
const core=['users','classes','students','attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance'];
const operational=['attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance'];
const storage=new Map([['dastyar_full_school_snapshot_valid_v2','1']]);
const ctx={MANAGER_CORE_KEYS:core,OPERATIONAL_KEYS:operational,localStorage:{getItem:k=>storage.get(k)||null}};
vm.createContext(ctx);
vm.runInContext(evaluatorSource+';this.evaluate=evaluateSnapshotIntegrity;',ctx);
const base={users:[{id:'u'}],classes:[{id:'c'}],students:[{id:'s'}]};
core.forEach(k=>{if(!base[k])base[k]=[];});
const legacy=ctx.evaluate(base,null);
assert.equal(legacy.arraysComplete,true);
assert.equal(legacy.suspicious,true);
assert.equal(legacy.reason,'legacy-all-operational-tables-empty','legacy all-empty snapshot must be rejected for manager delta-only startup');

const emptyCounts={};core.forEach(k=>emptyCounts[k]=0);
const legitimateEmpty=ctx.evaluate(base,{version:1,complete:true,counts:emptyCounts});
assert.equal(legitimateEmpty.suspicious,false,'a newly confirmed baseline with legitimately empty tables must remain valid');

const counts={};core.forEach(k=>counts[k]=0);
operational.forEach(k=>counts[k]=25);
const collapsed=ctx.evaluate(base,{version:1,complete:true,counts});
assert.equal(collapsed.suspicious,true);
assert.equal(collapsed.reason,'multi-table-collapse','multi-table content loss must trigger a recovery baseline');

const oneTable={...base,attendance:[{id:'a'}],activities:[{id:'qa'}],evaluations:[{id:'e'}]};
const oneTableCounts={...counts,attendance:25,activities:25,evaluations:25,scores:0,competencies:0,discipline:0,finance:0,student_guidance:0};
oneTable.attendance=[];
const limited=ctx.evaluate(oneTable,{version:1,complete:true,counts:oneTableCounts});
assert.equal(limited.suspicious,false,'one emptied table must not invalidate an otherwise populated snapshot');

const incomplete={...base};delete incomplete.activities;
assert.equal(ctx.evaluate(incomplete,{version:1,complete:true,counts}).arraysComplete,false);

const guardStart=html.indexOf('function dastyarSnapshotCollapseGuard(){');
assert(guardStart>=0,'snapshot persistence collapse guard missing');
const guardSource=extractFunction(html,guardStart);
const guardCtx={
  window:{__dastyarDeltaBaselineTablesSuccess:false,__dastyarAttendanceFetchWasRemote:false},
  localStorage:{getItem:k=>k==='dastyar_full_school_snapshot_valid_v2'?'1':k==='dastyar_school_snapshot_v1'?JSON.stringify(base):k==='dastyar_snapshot_integrity_v1'?JSON.stringify({version:1,complete:true,counts}):null},
  cache:Object.fromEntries(operational.map(k=>[k,[]])),
  JSON
};
vm.createContext(guardCtx);
vm.runInContext(guardSource+';this.guard=dastyarSnapshotCollapseGuard;',guardCtx);
assert.equal(guardCtx.guard(),true,'non-authoritative cache persistence must be blocked after broad table collapse');
guardCtx.window.__dastyarLoadTracePhase='full-baseline';
assert.equal(guardCtx.guard(),false,'an authoritative successful full baseline may legitimately replace empty tables');

assert(html.includes('if(primaryIntegrity.suspicious&&fallbackIntegrity&&!fallbackIntegrity.suspicious)'),
  'older populated local snapshot must be preferred over a newer wholly empty one');
const restoreStart=html.indexOf('async function restoreOfflineSnapshot(){');
const restoreEnd=html.indexOf('function mergeLocalStudentSnapshotRows',restoreStart);
assert(restoreStart>=0&&restoreEnd>restoreStart,'manager offline restore boundaries were not found');
const restore=html.slice(restoreStart,restoreEnd);
assert(restore.includes('window.__dastyarEvaluateSnapshotIntegrity(snap,integrityManifest)') && restore.includes('if(chosenIntegrity.suspicious&&alternateIntegrity&&!alternateIntegrity.suspicious)'),
  'the later login restore must use the same integrity-valid snapshot selection and must not overwrite a recovered local fallback');
assert(html.includes('if(result===false)return result;'),
  'snapshot wrapper must not bypass a blocked base persistence operation');
assert(html.includes('localStorage.getItem(managerBaselineKey)!==managerBaselineVersion||!managerSnapshotComplete'),
  'incomplete snapshot content must force manager baseline recovery');
assert(html.includes('if(typeof dastyarSnapshotCollapseGuard===\'function\'&&dastyarSnapshotCollapseGuard())'),
  'every direct IndexedDB snapshot write must pass through the collapse guard');
assert(html.includes("(window.user.role==='admin'||window.user.role==='manager')&&") && html.includes("dastyarSnapshotCollapseGuard())"),
  'all canonical localStorage snapshot writes must also pass through the collapse guard');
console.log('PASS snapshot integrity detection, safe fallback selection, collapse-write protection, and legitimate empty-baseline handling');
