'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('async function refreshDeltaUi(result,isCurrent){');
const end = html.indexOf('async function fetchAuthorizedDeltaPage(after){', start);
assert(start >= 0 && end > start, 'refreshDeltaUi boundaries were not found');
const source = html.slice(start, end);

async function run(role, tables, pageId) {
  const calls = [];
  const offline = { saveSnapshot: async () => calls.push('snapshot') };
  const sandbox = {
    DastyarOffline: offline,
    user: { role },
    cache: {},
    console,
    Date,
    JSON,
    window: {
      __dastyarFastNavigation: false,
      __dastyarLastScrollAt: 0,
      DastyarOffline: offline
    },
    document: { querySelector: () => pageId ? { id: 'page-' + pageId } : null },
    persistLocalSchoolCache: () => calls.push('persist'),
    refreshDash: () => calls.push('dashboard'),
    buildClosedMonthQaEvaluations: async () => calls.push('monthly'),
    syncQaReportCardAverages: async () => calls.push('report-card'),
    loadEvals: async () => calls.push('evaluation-view')
  };
  vm.runInNewContext(source + '\nthis.__run = refreshDeltaUi;', sandbox);
  await sandbox.__run({ changed: true, tables, special: {} });
  return calls;
}

(async () => {
  let calls = await run('manager', ['sa_activities'], 'evaluation');
  assert(calls.includes('monthly'), 'manager delta must rebuild monthly evaluation summaries');
  assert(calls.includes('report-card'), 'manager delta must rebuild report-card averages');
  assert(calls.indexOf('monthly') < calls.indexOf('report-card'), 'monthly summaries must be processed before report-card averages');
  assert(calls.indexOf('report-card') < calls.indexOf('evaluation-view'), 'evaluation UI must render after derived data is refreshed');
  assert(calls.filter(x => x === 'dashboard').length >= 2, 'dashboard must refresh after derived values change');
  assert(!calls.includes('reloadAll'), 'delta recalculation must not trigger a full-table reload');

  calls = await run('manager', ['sa_attendance'], '');
  assert(!calls.includes('monthly') && !calls.includes('report-card'), 'unrelated table deltas must not trigger assessment recalculation');

  calls = await run('teacher', ['sa_activities'], '');
  assert(!calls.includes('monthly') && !calls.includes('report-card'), 'teacher delta reception must not duplicate the manager-side recalculation path');

  console.log('Delta assessment recalculation regression tests passed (3 scenarios).');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
