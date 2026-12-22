/* Reliable first-device manager baseline hydration.
 * Downloads the manager's core school tables in bounded, ordered pages.
 * Each completed table is durably staged in IndexedDB before the next table starts.
 * A later login resumes at the first incomplete table. No server/local rows are deleted.
 */
(function(global){
  'use strict';
  if(global.__dastyarManagerPagedHydrationV1)return;
  global.__dastyarManagerPagedHydrationV1=true;
  var STAGE_KEY='dastyar_manager_initial_hydration_v2';
  var PAGE_SIZE=400, MAX_ROWS=200000, PAGE_TIMEOUT=30000;
  var TABLES=[
    ['sa_users','users','حساب‌های کاربری'],
    ['sa_classes','classes','کلاس‌ها'],
    ['sa_students','students','دانش‌آموزان'],
    ['sa_attendance','attendance','حضور و غیاب'],
    ['sa_scores','scores','نمرات'],
    ['sa_competencies','competencies','شایستگی‌ها'],
    ['sa_activities','activities','پرسش و فعالیت‌ها'],
    ['sa_evaluations','evaluations','ارزشیابی‌ها'],
    ['sa_discipline','discipline','انضباط'],
    ['sa_finance','finance','امور مالی'],
    ['sa_student_guidance','student_guidance','راهنمایی دانش‌آموزان']
  ];
  function currentOwner(){
    var u=global.user||{};
    return String(u.id||u.username||'');
  }
  function readStage(){
    try{
      var x=JSON.parse(localStorage.getItem(STAGE_KEY)||'null');
      if(x&&x.version===2&&x.owner===currentOwner()&&x.completed&&typeof x.completed==='object')return x;
    }catch(e){}
    return {version:2,owner:currentOwner(),completed:{},startedAt:Date.now()};
  }
  function writeStage(stage){
    try{localStorage.setItem(STAGE_KEY,JSON.stringify(stage));return true;}
    catch(e){console.warn('ثبت نشانگر ادامه دریافت اولیه ممکن نشد؛ دریافت همچنان ادامه می‌یابد.',e);return false;}
  }
  function statusNode(){
    var page=document.getElementById('page-dashboard');
    if(!page)return null;
    var n=document.getElementById('dastyar-first-device-hydration');
    if(!n){
      n=document.createElement('div');
      n.id='dastyar-first-device-hydration';
      n.style.cssText='margin:10px 0;padding:10px 12px;border:1px solid #93c5fd;border-radius:10px;background:#eff6ff;color:#1e3a8a;font-size:.82rem;line-height:1.9;text-align:center';
      page.insertBefore(n,page.firstChild);
    }
    return n;
  }
  function showStatus(message,isError){
    var n=statusNode();
    if(n){n.textContent=message;n.style.background=isError?'#fff7ed':'#eff6ff';n.style.borderColor=isError?'#fdba74':'#93c5fd';n.style.color=isError?'#9a3412':'#1e3a8a';n.style.display='block';}
  }
  function snapshotPayload(source){
    var out=source&&typeof source==='object'?Object.assign({},source):{};
    out.savedAt=Date.now();
    ['users','classes','students','attendance','scores','competencies','activities','evaluations','discipline','finance','student_guidance','documents','parent_contacts'].forEach(function(k){
      out[k]=Array.isArray(source&&source[k])?source[k]:[];
    });
    return out;
  }
  async function saveStageSnapshot(stage,staged){
    if(!global.DastyarOffline||typeof global.DastyarOffline.saveSnapshot!=='function')throw new Error('ذخیره‌ساز محلی گوشی در دسترس نیست؛ برای جلوگیری از دریافت ناقص، ادامه متوقف شد.');
    var base={};
    try{base=await global.DastyarOffline.loadSnapshot()||{};}catch(e){}
    var merged=snapshotPayload(base);
    Object.keys(staged).forEach(function(k){merged[k]=staged[k];});
    await global.DastyarOffline.saveSnapshot(merged);
    writeStage(stage);
  }
  async function loadStagedSnapshot(stage){
    var snap=null;
    try{if(global.DastyarOffline&&typeof global.DastyarOffline.loadSnapshot==='function')snap=await global.DastyarOffline.loadSnapshot();}catch(e){}
    var staged={};
    if(snap&&typeof snap==='object'){
      TABLES.forEach(function(t){var key=t[1];if(stage.completed[t[0]]&&Array.isArray(snap[key]))staged[key]=snap[key];});
    }
    return staged;
  }
  async function fetchTable(table,label){
    var rows=[],offset=0;
    while(true){
      var query=global.sb.from(table).select('*').order('id',{ascending:true}).range(offset,offset+PAGE_SIZE-1);
      var result=await withTimeout(query,PAGE_TIMEOUT,'مهلت دریافت '+label+' از سرور تمام شد');
      if(!result||result.error||!Array.isArray(result.data)){
        throw new Error('دریافت '+label+' از سرور ناموفق بود: '+String(result&&result.error&&result.error.message||'پاسخ نامعتبر سرور'));
      }
      rows=rows.concat(result.data);
      if(rows.length>MAX_ROWS)throw new Error('تعداد رکوردهای '+label+' از حد ایمنی بیشتر است؛ داده‌ها دست‌نخورده باقی ماندند.');
      if(result.data.length<PAGE_SIZE)break;
      offset+=PAGE_SIZE;
    }
    return rows;
  }
  global.dastyarFetchManagerBaselinePaged=async function(){
    if(!global.user||!(global.user.role==='admin'||global.user.role==='manager'))throw new Error('این دریافت فقط برای مدیر مدرسه مجاز است.');
    if(!global.sb||!navigator.onLine||global.isOffline||(global.DastyarOffline&&global.DastyarOffline.isLocalOnly&&global.DastyarOffline.isLocalOnly())){
      throw new Error('برای دریافت اولیه اطلاعات مدرسه، اتصال آنلاین به سرور لازم است.');
    }
    // A durable complete baseline plus all 11 in-memory core arrays is authoritative.
    // Never re-fetch the core tables merely because this hydration helper is invoked again.
    var hasDurableCompleteMarker=localStorage.getItem('dastyar_full_school_snapshot_valid_v2')==='1';
    var hasAllCoreCacheTables=TABLES.every(function(item){return Array.isArray(cache[item[1]]);});
    if(hasDurableCompleteMarker&&hasAllCoreCacheTables){
      global.__dastyarLocalSnapshotCompleteCore=true;
      global.__dastyarManagerHydrationReady=true;
      return TABLES.map(function(t){return {data:cache[t[1]],error:null};});
    }
    var stage=readStage();
    // A missing/incomplete in-memory cache must re-enter the resumable full bootstrap,
    // even if an old durable marker is present.
    var bootstrap=!hasDurableCompleteMarker||!hasAllCoreCacheTables;
    var staged=bootstrap?await loadStagedSnapshot(stage):{};
    var previous={
      users:Array.isArray(cache.users)?cache.users.slice():[],
      classes:Array.isArray(cache.classes)?cache.classes.slice():[],
      students:Array.isArray(cache.students)?cache.students.slice():[],
      attendance:Array.isArray(cache.attendance)?cache.attendance.slice():[],
      scores:Array.isArray(cache.scores)?cache.scores.slice():[],
      competencies:Array.isArray(cache.competencies)?cache.competencies.slice():[],
      activities:Array.isArray(cache.activities)?cache.activities.slice():[],
      evaluations:Array.isArray(cache.evaluations)?cache.evaluations.slice():[],
      discipline:Array.isArray(cache.discipline)?cache.discipline.slice():[],
      finance:Array.isArray(cache.finance)?cache.finance.slice():[],
      parent_contacts:Array.isArray(cache.parent_contacts)?cache.parent_contacts.slice():[],
      student_guidance:Array.isArray(cache.student_guidance)?cache.student_guidance.slice():[]
    };
    var completed=0;
    for(var i=0;i<TABLES.length;i++){
      var item=TABLES[i],table=item[0],key=item[1],label=item[2];
      if(bootstrap&&stage.completed[table]&&Array.isArray(staged[key])){
        cache[key]=staged[key];
        completed++;
        continue;
      }
      showStatus('دریافت اطلاعات اولیه مدرسه از سرور — '+label+' ('+(i+1)+' از '+TABLES.length+')');
      var rows;
      try{rows=await fetchTable(table,label);}
      catch(tableError){
        showStatus('دریافت '+label+' کامل نشد. اطلاعات بخش‌های قبلاً دریافت‌شده محفوظ است؛ با ورود دوباره، دریافت از آخرین بخش کامل ادامه پیدا می‌کند. جزئیات: '+String(tableError&&tableError.message||tableError),true);
        throw tableError;
      }
      if(table==='sa_classes')rows.sort(function(a,b){return String(a.grade||'').localeCompare(String(b.grade||''),'fa');});
      if(['sa_activities','sa_evaluations','sa_discipline','sa_finance','sa_student_guidance'].indexOf(table)>=0)rows.sort(function(a,b){return String(b.created_at||'').localeCompare(String(a.created_at||''));});
      staged[key]=rows;
      if(bootstrap){
        stage.completed[table]=true;
        try{await saveStageSnapshot(stage,staged);}
        catch(saveError){
          showStatus('دریافت '+label+' انجام شد اما ذخیره امن روی گوشی ناموفق بود. اطلاعات سرور دست‌نخورده است؛ فضای ذخیره‌سازی گوشی را بررسی کنید و دوباره تلاش کنید. جزئیات: '+String(saveError&&saveError.message||saveError),true);
          throw saveError;
        }
      }
      cache[key]=rows;
      completed++;
      showStatus('دریافت شد: '+label+' — '+rows.length+' رکورد. در حال دریافت بخش بعدی…');
    }
    global.__dastyarManagerHydrationPrevious=previous;
    global.__dastyarLastFullReloadServerSuccess=true;
    global.__dastyarDeltaBaselineTablesSuccess=true;
    global.__dastyarAttendanceAuthoritative=true;
    global.__dastyarAttendanceFetchWasRemote=true;
    try{
      if(typeof attendanceBaselineScopeKey==='function'){
        global.__dastyarAttendanceBaselineCache={scope:attendanceBaselineScopeKey(),fetchedAt:Date.now(),accepted:true};
      }
    }catch(e){}
    try{if(typeof dedupeUsers==='function')cache.users=dedupeUsers(cache.users);}catch(e){}
    try{if(typeof dedupeStudents==='function')cache.students=dedupeStudents(cache.students);}catch(e){}
    try{if(typeof applyQaTombstones==='function')cache.activities=applyQaTombstones(cache.activities);}catch(e){}
    if(typeof __dastyarUsersFetchAt!=='undefined')__dastyarUsersFetchAt=Date.now();
    if(typeof __dastyarStudentsFetchAt!=='undefined')__dastyarStudentsFetchAt=Date.now();
    if(bootstrap){
      var finalSnapshot=snapshotPayload(cache);
      try{await global.DastyarOffline.saveSnapshot(finalSnapshot);global.__dastyarLocalSnapshotCompleteCore=true;}
      catch(finalSaveError){
        showStatus('دریافت اطلاعات از سرور کامل شد، اما ثبت نسخه کامل روی گوشی انجام نشد. دریافت‌های قبلی محفوظ‌اند؛ دوباره وارد شوید تا مرحله ذخیره تکرار شود. جزئیات: '+String(finalSaveError&&finalSaveError.message||finalSaveError),true);
        throw finalSaveError;
      }
      localStorage.setItem('dastyar_full_school_snapshot_valid_v2','1');
      try{localStorage.removeItem(STAGE_KEY);}catch(e){}
    }
    showStatus('اطلاعات اصلی مدرسه با موفقیت از سرور دریافت و روی این گوشی ذخیره شد. تعداد بخش‌ها: '+completed+' از '+TABLES.length+'.');
    global.__dastyarManagerHydrationReady=true;
    return TABLES.map(function(t){return {data:cache[t[1]],error:null};});
  };
})(window);
