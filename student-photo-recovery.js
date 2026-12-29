(function(){
'use strict';
var CLASS_ID='c4الف',EXPECTED_PHOTOS=17;
function context(){if(typeof window.dastyarGetPhotoRecoveryContext!=='function')throw new Error('زمینهٔ پنل مدیر آماده نیست');return window.dastyarGetPhotoRecoveryContext();}
function show(message,isError){var el=document.getElementById('dastyar-student-photo-recovery-status');if(el){el.textContent=String(message||'');el.style.color=isError?'#b91c1c':'#334155';}}
function approvalKey(user){return 'dastyar_student_photo_recovery_approved_v1_'+encodeURIComponent(String(user.id||user.username||''));}
window.dastyarBackupAndUploadClass4APhotos=async function(){
 try{
  var ctx=context(),user=ctx.user,cache=ctx.cache;
  if(!user||!['admin','manager'].includes(String(user.role||''))){show('این عملیات فقط برای مدیر مجاز است.',true);return;}
  if(!user.id&&!user.username){show('شناسهٔ حساب مدیر معتبر نیست؛ هیچ عکسی ارسال نشد.',true);return;}
  var key=approvalKey(user);
  if(localStorage.getItem(key)==='1'){
   show('نسخهٔ پشتیبان قبلاً تأیید شده است؛ تلاش امن برای تکمیل ارسال آغاز می‌شود.');
   if(typeof window.refreshStudentPhotosFromServer==='function')await window.refreshStudentPhotosFromServer(true,true);
   return;
  }
  var students=Array.isArray(cache&&cache.students)?cache.students:[];
  var classRows=students.filter(function(st){return st&&String(st.class_id||'')===CLASS_ID;});
  var map=typeof window.loadStudentPhotosMap==='function'?window.loadStudentPhotosMap():{};
  var candidates=classRows.filter(function(st){return !String(st.photo_path||'').trim()&&typeof map[String(st.id)]==='string'&&map[String(st.id)].indexOf('data:image/jpeg;base64,')===0;});
  if(candidates.length!==EXPECTED_PHOTOS){show('تعداد عکس‌های آماده با گزارش قبلی (۱۷) برابر نیست؛ برای جلوگیری از ارسال اشتباه هیچ عکسی ارسال نشد. گزارش فنی تازه لازم است.',true);return;}
  var photos=candidates.map(function(st){return {student_id:String(st.id),mime_type:'image/jpeg',data_url:map[String(st.id)]};});
  var backup={format:'dastyar-class4a-photo-backup-v1',created_at:new Date().toISOString(),class_id:CLASS_ID,photo_count:photos.length,photos:photos};
  var blob=new Blob([JSON.stringify(backup)],{type:'application/json'});
  var url=URL.createObjectURL(blob),anchor=document.createElement('a');
  anchor.href=url;anchor.download='dastyar-class4a-photos-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  setTimeout(function(){URL.revokeObjectURL(url);},60000);
  if(!window.confirm('فایل پشتیبان ۱۷ عکس ساخته و دانلود آن آغاز شد. این فایل شامل شناسه‌ها و خود عکس‌هاست. آن را در محل امن ذخیره کرده‌ای و اجازه می‌دهی ارسال آغاز شود؟')){
   show('ارسال آغاز نشد. فایل پشتیبان دانلود شده؛ پس از ذخیرهٔ امن، همین دکمه را دوباره بزن.');
   return;
  }
  localStorage.setItem(key,'1');
  show(navigator.onLine?'پشتیبان تأیید شد؛ ارسال فقط برای عکس‌های فاقد عکس سروری آغاز می‌شود.':'پشتیبان تأیید شد؛ با اتصال دوباره، ارسال امن به‌طور خودکار ادامه می‌یابد.');
  if(typeof window.refreshStudentPhotosFromServer==='function')await window.refreshStudentPhotosFromServer(true,true);
 }catch(error){show('آماده‌سازی متوقف شد؛ عکس‌های اصلی دست‌نخورده‌اند. علت: '+String(error&&error.message||error),true);}
};
})();