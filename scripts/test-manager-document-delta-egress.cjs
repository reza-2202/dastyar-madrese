'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');

function section(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert(start >= 0 && end > start, 'Could not isolate ' + startMarker);
  return html.slice(start, end);
}

const delta = section('<script id="dastyar-persistent-delta-sync-20261205">', '</script>');
const tableMap = section('var TABLES={', '\nfunction readJson');
assert(tableMap.includes("sa_documents:{key:'documents',pk:'id'}"), 'manager documents must be part of the persistent delta table map');

const apply = section('async function applyDeltaPage(events,isCurrent){', '\nvar deltaUiTimer=null;');
assert(apply.includes("var cfg=TABLES[table]"), 'delta apply must resolve document table metadata');
assert(apply.includes("var ids=items.filter(function(x){return x.op!=='DELETE'}).map(function(x){return x.id})"), 'delta fetch must include only changed non-delete document IDs');
assert(apply.includes('for(var off=0;off<ids.length;off+=100)'), 'document delta reads must remain batched');
assert(apply.includes("sb.from(table).select('*').in(cfg.pk,batch)"), 'delta reads must fetch only the changed document IDs, never the full table');
assert(apply.includes("table==='sa_documents'&&String(row.file_name||'').indexOf('__DASTYAR_DELETED__:')===0"), 'server tombstones must remove deleted documents from the local cache');
assert(apply.includes("if(table==='sa_documents'&&String(row.file_name||'').indexOf('__DASTYAR_DELETED__:')===0)"), 'document tombstone handling must remain explicit');

const refreshWrapper = section("if(typeof window.refreshDashboardDocumentCache==='function')window.refreshDashboardDocumentCache=async function(){", "if(typeof window.refreshDashboardEvaluationDisciplineCache==='function')");
assert(refreshWrapper.includes("window.__dastyarLocalSnapshotHasDocuments&&window.__dastyarHasScopedDeltaCursor&&window.__dastyarHasScopedDeltaCursor()&&localStorage.getItem('dastyar_delta_docs_hydrated_v1')==='1'"), 'valid manager local snapshot and cursor must bypass full document hydration');
assert(refreshWrapper.includes("window.__dastyarDeltaSyncReady&&localStorage.getItem('dastyar_delta_docs_hydrated_v1')==='1'"), 'ready manager delta sync must replace full document refresh');
assert(refreshWrapper.includes('await syncDelta();return (cache.documents||[]).length'), 'manager refresh must apply deltas and return the local document count');
assert(refreshWrapper.includes('if(window.__dastyarIsDeltaCircuitOpen&&window.__dastyarIsDeltaCircuitOpen())return (cache.documents||[]).length'), 'open delta circuit must preserve local documents rather than trigger a full-table retry');
assert(refreshWrapper.includes('return originalDocsRefresh.apply(this,arguments)'), 'full document hydration must remain available as a safe first-baseline fallback');

const loader = section('async function loadSchoolDocuments(){', '\nfunction schoolMessagesCacheKey(){');
assert(loader.includes("window.__dastyarDeltaBaselinePending ||"), 'document list must stay local while the first baseline is in progress');
assert(loader.includes("(window.__dastyarDeltaSyncReady&&localStorage.getItem('dastyar_delta_docs_hydrated_v1')==='1')"), 'manager document list must use local data after delta becomes ready');
assert(loader.includes("(window.__dastyarLocalSnapshotHasDocuments&&window.__dastyarHasScopedDeltaCursor&&window.__dastyarHasScopedDeltaCursor()&&localStorage.getItem('dastyar_delta_docs_hydrated_v1')==='1')"), 'manager document list must use a restored snapshot with a valid delta cursor');
assert(loader.includes("else{\n        var allRows=[], from=0, pageSize=200"), 'full manager document fetch must remain as the baseline path for a device without a valid local baseline');
assert(loader.includes('data=(cache.documents||[]).slice();serverLoaded=true;'), 'local-first manager list must render the cached records without another REST read');

const realtime = section('async function flushDastyarDashboardRealtimeChanges(){', '// اتصال Realtime');
assert(realtime.includes('if(dirty.sa_documents){'), 'manager document Realtime event must be handled');
assert(realtime.includes('await refreshDashboardDocumentCache();'), 'manager document Realtime must go through the delta-aware refresh wrapper');
assert(realtime.includes("if(activePage&&activePage.id==='page-documents'&&typeof loadSchoolDocuments==='function')await loadSchoolDocuments();"), 'open manager document page must re-render after the local delta is applied');

const sync = section('async function syncDelta(){', '\nwindow.__dastyarDeltaSyncNow=syncDelta;');
assert(sync.includes('var applied=await applyDeltaPage(events,sessionCurrent)'), 'delta page must be applied only while the initiating session remains current');
assert(sync.includes('pendingCursor=maxSeq;'), 'delta page cursor must be staged after successful page application');
assert(sync.includes('var response=await fetchAuthorizedDeltaPage(pendingCursor)'), 'manager delta refresh must use the authorized incremental endpoint from the staged page cursor');
assert(sync.indexOf('await refreshDeltaUi(result,sessionCurrent)') < sync.indexOf('cursor=pendingCursor;setCursor(cursor);'), 'durable cursor must wait until delta side-table refresh completes');

const reload = section("if(typeof originalReload==='function')window.reloadAll=async function(){", '\nvar originalPurge=');
assert(reload.includes("var managerBaselineVersion='session-bound-delta-token-v2-complete-baseline';"), 'manager must run one full baseline after the token-scope repair');
assert(reload.includes('setCursor(managerBaselineStartCursor);'), 'manager baseline must anchor the cursor to the pulse read before the baseline');
assert(reload.indexOf('if(isManager&&localStorage.getItem(managerBaselineKey)!==managerBaselineVersion') < reload.indexOf('if(cursorPresent&&hasLocal){'), 'manager baseline reconciliation must run before the delta-only fast path');
assert(reload.includes('if(cursorPresent&&hasLocal){'), 'manager with a valid snapshot and cursor must take the delta path');
assert(reload.includes('var ok=await syncDelta();'), 'manager reconnect must fetch only changes after the saved cursor');
assert(reload.includes('if(typeof originalDocsRefresh===\'function\')await originalDocsRefresh();'), 'full document hydration must remain only in the initial baseline branches');
assert(reload.includes('setCursor(baselineStartCursor);'), 'initial baseline must initialize the delta cursor to the pre-baseline pulse only after the baseline tables succeed');

console.log('Manager document delta-first egress regression checks passed (23 assertions).');
