'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('async function buildUnifiedMonthlySummaries(){');
const end = html.indexOf('window.buildClosedMonthQaEvaluations=buildUnifiedMonthlySummaries;', start);
assert(start >= 0 && end > start, 'monthly summary function boundaries were not found');
const fn = html.slice(start, end);

assert(fn.includes("var canPublishMonthlySummaries=!!(typeof user!=='undefined'&&user&&(user.role==='admin'||user.role==='manager'));"),
  'only manager/admin may publish shared monthly summaries');
assert(fn.includes('if(upserts.length&&db&&canPublishMonthlySummaries){'),
  'monthly summary upserts must be restricted to manager/admin');
assert(fn.includes('if(deletes.length&&db&&canPublishMonthlySummaries){'),
  'monthly summary deletes must be restricted to manager/admin');
assert(fn.includes('if(upserts.length||deletes.length){'),
  'local derived-summary cache update must remain enabled for teachers');
assert(fn.indexOf('await syncDailyQaEvaluations()') < fn.indexOf('var canPublishMonthlySummaries='),
  'daily teacher Q&A evaluation sync must remain independent and unchanged');
assert(fn.includes('c.evaluations=next;'),
  'local monthly summaries must still be applied to the active scoped cache');
assert(fn.includes('await DastyarOffline.saveSnapshot'),
  'local snapshot persistence must remain available for the derived cache');

console.log('PASS: teacher-scoped sessions cannot publish/delete school-wide monthly summaries; local summaries and daily Q&A sync remain enabled.');
