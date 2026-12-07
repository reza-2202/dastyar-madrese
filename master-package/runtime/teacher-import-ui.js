/**
 * Manager-only, read-only Excel preview UI for teacher onboarding.
 * It intentionally has no account-creation, database-write, or network code.
 */
(function(root){
 'use strict';
 if(root.DASTYAR_TEACHER_IMPORT_UI)return;
 function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function getContext(){try{return typeof root.DASTYAR_TEACHER_IMPORT_CONTEXT==='function'?root.DASTYAR_TEACHER_IMPORT_CONTEXT():{user:root.user,cache:root.cache};}catch(e){return {user:null,cache:null};}}
 function renderPreviewHtml(result,classes){
  if(!result||!Array.isArray(result.rows))return '<p>پیش‌نمایش معتبر نیست.</p>';
  var summary=result.summary||{};
  var html='<div style="display:flex;gap:7px;flex-wrap:wrap;margin:8px 0">'+
   '<span>کل: <b>'+Number(summary.total||0)+'</b></span>'+
   '<span>آماده بررسی: <b>'+Number(summary.ready||0)+'</b></span>'+
   '<span>نیازمند بررسی: <b>'+Number(summary.needsReview||0)+'</b></span>'+
   '<span>تکراری احتمالی: <b>'+Number(summary.duplicate||0)+'</b></span>'+
   '<span>نامعتبر: <b>'+Number(summary.invalid||0)+'</b></span></div>';
  html+='<div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:.78rem"><thead><tr>'+
   ['ردیف','نام و نام خانوادگی','نام کاربری/کد پرسنلی','نقش','کلاس‌های تطبیق‌یافته','وضعیت','توضیحات'].map(function(x){return '<th style="padding:7px;border:1px solid #dbeafe;background:#eff6ff;text-align:right;white-space:nowrap">'+x+'</th>';}).join('')+
   '</tr></thead><tbody>';
  var classNames={};(Array.isArray(classes)?classes:[]).forEach(function(c){if(c&&c.id!=null)classNames[String(c.id)]=String(c.label||c.name||c.id);});
  result.rows.forEach(function(row){
   var notes=(row.errors||[]).concat(row.warnings||[]).join(' ');
   var statusLabel={ready:'آماده بررسی',needs_review:'نیازمند بررسی',duplicate:'تکراری احتمالی',invalid:'نامعتبر'}[row.status]||'نامشخص';
   html+='<tr><td style="padding:7px;border:1px solid #e2e8f0">'+Number(row.rowNumber||0)+'</td>'+
    '<td style="padding:7px;border:1px solid #e2e8f0">'+esc((row.firstName||'')+' '+(row.lastName||''))+'</td>'+
    '<td style="padding:7px;border:1px solid #e2e8f0" dir="ltr">'+esc(row.employeeId||'—')+'</td>'+
    '<td style="padding:7px;border:1px solid #e2e8f0">'+esc(row.role||'معلم')+'</td>'+
    '<td style="padding:7px;border:1px solid #e2e8f0">'+esc((row.classIds||[]).map(function(id){return classNames[String(id)]||String(id);}).join('، ')||'تعیین نشده')+'</td>'+
    '<td style="padding:7px;border:1px solid #e2e8f0">'+statusLabel+'</td>'+
    '<td style="padding:7px;border:1px solid #e2e8f0">'+esc(notes||'—')+'</td></tr>';
  });
  return html+'</tbody></table></div>';
 }
 function mount(){
  var card=root.document&&document.getElementById('teacher-import-preview-card');
  if(!card)return;
  var context=getContext(),activeUser=context.user,activeCache=context.cache;
  var allowed=!!(activeUser&&(activeUser.role==='admin'||activeUser.role==='manager'));
  var page=document.getElementById('page-teacheraccounts');
  var active=!!(page&&page.classList.contains('on'));
  card.style.display=allowed&&active?'block':'none';
  if(!allowed||!active)return;
  var file=document.getElementById('teacher-import-file');
  var status=document.getElementById('teacher-import-preview-status');
  var output=document.getElementById('teacher-import-preview-output');
  if(!file||file.__dastyarBound)return;
  file.__dastyarBound=true;
  file.addEventListener('change',async function(){
   if(status)status.textContent='';
   if(output)output.innerHTML='';
   if(!file.files||!file.files[0])return;
   var context=getContext(),activeUser=context.user,activeCache=context.cache;
   if(!activeUser||(activeUser.role!=='admin'&&activeUser.role!=='manager')){if(status)status.textContent='فقط مدیر مجاز به پیش‌نمایش فایل معلمان است.';return;}
   var selected=file.files[0],name=String(selected.name||'').toLowerCase();
   if(!/\.(xlsx|xls|csv)$/.test(name)){if(status)status.textContent='فقط فایل Excel یا CSV پشتیبانی می‌شود.';file.value='';return;}
   if(selected.size>10*1024*1024){if(status)status.textContent='حجم فایل باید کمتر از ۱۰ مگابایت باشد.';file.value='';return;}
   if(!root.XLSX||!root.DASTYAR_TEACHER_IMPORT_PREVIEW){if(status)status.textContent='کتابخانه Excel یا موتور پیش‌نمایش بارگذاری نشده است.';return;}
   try{
    if(status)status.textContent='در حال خواندن فایل روی همین دستگاه…';
    var buffer=await selected.arrayBuffer();
    var workbook=root.XLSX.read(buffer,{type:'array',cellDates:false});
    if(!workbook.SheetNames||!workbook.SheetNames.length)throw new Error('هیچ برگه‌ای در فایل پیدا نشد.');
    var sheetName=workbook.SheetNames[0],sheet=workbook.Sheets[sheetName];
    var rows=root.XLSX.utils.sheet_to_json(sheet,{defval:'',raw:false});
    if(!rows.length)throw new Error('برگهٔ اول فایل ردیف داده‌ای ندارد.');
    var classes=Array.isArray(activeCache&&activeCache.classes)?activeCache.classes:[];
    var existing=Array.isArray(activeCache&&activeCache.users)?activeCache.users.filter(function(u){return u&&u.role==='teacher';}).map(function(u){return {employeeId:u.employee_id||u.employeeId||'',phone:u.phone||u.mobile||''};}):[];
    var result=root.DASTYAR_TEACHER_IMPORT_PREVIEW.previewTeacherImport(rows,{classes:classes,existingTeachers:existing});
    if(output)output.innerHTML=renderPreviewHtml(result,classes);
    if(status)status.textContent='پیش‌نمایش برگهٔ «'+sheetName+'» آماده شد. این عملیات فقط‌خواندنی بود؛ هیچ اطلاعاتی ذخیره یا ارسال نشد.';
   }catch(error){if(status)status.textContent='خواندن فایل ناموفق بود: '+String(error&&error.message||error);}
  });
 }
 var api=Object.freeze({mount:mount,renderPreviewHtml:renderPreviewHtml});
 root.DASTYAR_TEACHER_IMPORT_UI=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 if(root.document){
  var oldGo=root.go;
  if(typeof oldGo==='function'&&!oldGo.__dastyarTeacherImportHook){
   var wrappedGo=function(){var result=oldGo.apply(this,arguments);mount();return result;};
   wrappedGo.__dastyarTeacherImportHook=true;root.go=wrappedGo;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
 }
})(typeof globalThis!=='undefined'?globalThis:this);
