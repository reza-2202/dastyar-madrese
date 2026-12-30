'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');

function bodyOf(signature) {
  const start = html.indexOf(signature);
  assert.notEqual(start, -1, 'missing ' + signature);
  const open = html.indexOf('{', start);
  let depth = 0, quote = null, escaped = false;
  for (let i = open; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('unclosed ' + signature);
}

const rows = bodyOf('function monthlyAssessmentRowsForStudent(studentId,preparedIndexes)');
assert.match(rows, /studentEvaluations=preparedIndexes&&preparedIndexes\.evaluationsByStudent instanceof Map/);
assert.match(rows, /studentActivities=preparedIndexes&&preparedIndexes\.activitiesByStudent instanceof Map/);
assert.match(rows, /studentEvaluations\.forEach/);
assert.match(rows, /studentActivities\.forEach/);
assert.match(rows, /:\(cache\.evaluations\|\|\[\]\)/);
assert.match(rows, /:\(cache\.activities\|\|\[\]\)/);

const overview = bodyOf('function renderAssessmentOverview()');
assert.match(overview, /selectedStudentIds=new Set\(students\.map/);
assert.match(overview, /evaluationsByStudent:new Map\(\),activitiesByStudent:new Map\(\)/);
assert.match(overview, /\(cache\.evaluations\|\|\[\]\)\.forEach\(function\(record\)\{addStudentIndex/);
assert.match(overview, /\(cache\.activities\|\|\[\]\)\.forEach\(function\(record\)\{addStudentIndex/);
assert.match(overview, /monthlyAssessmentRowsForStudent\(st\.id,preparedIndexes\)/);
assert.match(overview, /host\.innerHTML=html/);

// The original one-argument helper remains the fallback for all other screens and callers.
assert.match(html, /monthlyAssessmentRowsForStudent\([^,()]+\)/);
const sw = fs.readFileSync('sw.js', 'utf8');
assert.match(sw, /dastyar-shell-v166-20261230-fixed-attendance-row-compact-report-tables/);
console.log('PASS: evaluation overview indexes assessment records once per selected class and preserves the original fallback.');
