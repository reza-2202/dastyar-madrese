'use strict';
const fs = require('node:fs');
const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map(match => match[2] || '');
const source = scripts.find(block => block.includes('async function exportOfflineTeacherPack') && block.includes('async function uploadSchoolDocument'));
if (!source) throw new Error('Offline export and document upload code was not found.');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error('Could not isolate source section: ' + startMarker);
  return source.slice(start, end);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const upload = section('async function uploadSchoolDocument(){', '\n\nvar __dastyarDocumentsRealtimeChannel');
const insert = section('async function insertDocumentWithSchemaFallback(initialRow){', 'function safeSchoolStorageFileName');
const pendingSync = section('async function syncPendingSchoolDocuments(){', "window.addEventListener('online',function(){setTimeout(async function(){");
const exporter = section('async function exportOfflineTeacherPack(mode){', 'function mergeById');
const importer = section('async function importOfflineTeacherPack(ev){', '/* دریافت مستقیم بسته آفلاین از Android Share Target');

assert(/if\(isAppOfflineNow\(\)\)storageError=/.test(upload), 'Document upload does not preserve local-only mode before cloud upload.');
assert(!/DastyarOffline\.setLocalOnly\(false\)/.test(upload), 'Document upload still clears local-only mode.');
assert(!/window\.isOffline\s*=\s*false/.test(upload), 'Document upload still forces the app online.');
assert(/activateDocumentLocalOnlyOnServerFailure/.test(insert), 'Metadata insert does not activate local-only mode after quota/server failure.');
assert(/isAppOfflineNow\(\)\)return \{ok:false,error:lastError/.test(insert), 'Metadata insert retries the fallback client after local-only mode is activated.');
assert(!/DastyarOffline\.setLocalOnly\(false\)/.test(insert), 'Metadata insert still clears local-only mode.');
assert(/isAppOfflineNow\(\)/.test(pendingSync), 'Pending document sync does not pause while local-only mode is active.');
assert(/pauseForServer\|\|!\[408,425,429,500,502,503,504\]/.test(source), 'Storage upload retries are not stopped after a server restriction.');
assert(!/hasPendingLocalDocument/.test(exporter), 'Offline export still uses the incomplete in-memory cache as its early gate.');
assert(/pending_documents:pendingDocs/.test(exporter), 'Offline export does not include pending document files.');
assert(/persistPendingSchoolDocumentLocally/.test(upload), 'Pending file is not persisted and read-back verified before it is reported.');
assert(/نسخه محلی فایل برای انتقال آماده نیست/.test(source), 'Local document persistence helper validation is missing.');
assert(/sync_status==='pending_upload'\|\|\(!row.file_url&&row.local_archive_data_url\)/.test(exporter), 'Export does not recover archived local files with stale pending flags.');
assert(/local_archive_data_url/.test(exporter), 'Offline export does not require the locally archived file bytes.');
assert(/pendingDocs\.length/.test(exporter), 'Offline export does not report included document files.');
assert(/dastyarDocumentArchive\.put\(doc\)/.test(importer) && /local_only_import=true/.test(importer), 'Manager import does not persist documents as local-only files.');
assert(/هیچ اطلاعاتی به سرور ارسال نشد/.test(importer), 'Manager import local-only guarantee is missing.');

console.log('Offline document local-first regression checks passed (18 assertions).');
