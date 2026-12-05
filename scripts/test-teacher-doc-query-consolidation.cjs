'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');

function extract(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert(start >= 0 && end > start, 'Could not isolate ' + startMarker);
  return html.slice(start, end);
}

const helperSource = extract('function buildTeacherDocumentOrFilter(', '\nasync function fetchTeacherScopedDocuments');
const buildFilter = vm.runInNewContext(helperSource + '\nbuildTeacherDocumentOrFilter');
const values = buildFilter(['c1ب', 'c,2'], ['teacher-1'], ['نام "معلم"\\ب']);
assert.equal(values.clauses.length, 3, 'class, username, and teacher-name scopes must all be retained');
assert.deepEqual(values.clauses.map(x => x.col), ['class_id', 'teacher_username', 'teacher_name']);
assert(values.expression.startsWith('(') && values.expression.endsWith(')'), 'PostgREST OR expression must be parenthesized');
assert(values.expression.includes('class_id.in.("c1ب","c,2")'), 'class IDs must remain quoted, including commas');
assert(values.expression.includes('teacher_username.in.("teacher-1")'), 'username scope must be included');
assert(values.expression.includes('teacher_name.in.("نام \\"معلم\\"\\\\ب")'), 'quotes and backslashes must be escaped');

const fetchSource = extract('async function fetchTeacherScopedDocuments(){', '\nasync function refreshDashboardDocumentCache');
assert(fetchSource.includes('buildTeacherDocumentOrFilter(classIds,usernames,names)'), 'all three teacher scope sources must feed the combined filter');
assert.equal((fetchSource.match(/\.from\('sa_documents'\)/g) || []).length, 1, 'teacher document hydration must issue one scoped query per page');
assert(fetchSource.includes('.or(filter.expression,{localClauses:filter.clauses})'), 'combined filter must preserve local-cache matching');
assert(fetchSource.includes('.range(page*pageSize,(page+1)*pageSize-1)'), 'large results must remain paginated');
assert(fetchSource.includes('page<90'), 'combined query must preserve the previous maximum union capacity of 18000 rows');
assert(!fetchSource.includes('Promise.all') && !fetchSource.includes('factories'), 'parallel duplicate table queries must be removed');

const buildQuerySource = extract('function buildQuery(filters){', '\n  function clone(');
const buildQuery = vm.runInNewContext(buildQuerySource + '\nbuildQuery');
assert.equal(buildQuery([{type:'or',val:values.expression}]), '?or=' + encodeURIComponent(values.expression), 'OR filter must be encoded as one PostgREST query parameter');

const rowMatchesSource = extract('function rowMatches(row,filters){', '\n  function overlayPending(');
const rowMatches = vm.runInNewContext(rowMatchesSource + '\nrowMatches');
assert(rowMatches({class_id:'c1ب',teacher_username:'other'}, [{type:'or',clauses:values.clauses}]), 'local overlay must match an allowed class');
assert(rowMatches({class_id:'other',teacher_username:'teacher-1'}, [{type:'or',clauses:values.clauses}]), 'local overlay must match teacher username');
assert(rowMatches({class_id:'other',teacher_name:'نام "معلم"\\ب'}, [{type:'or',clauses:values.clauses}]), 'local overlay must match teacher name');
assert(!rowMatches({class_id:'other',teacher_username:'other',teacher_name:'other'}, [{type:'or',clauses:values.clauses}]), 'local overlay must reject rows outside all three scopes');

const clientStart = html.indexOf('api.or=function(expression,options)');
assert(clientStart >= 0, 'offline-first REST client must support the combined OR filter');
console.log('Teacher document query consolidation regression checks passed (14 assertions).');
