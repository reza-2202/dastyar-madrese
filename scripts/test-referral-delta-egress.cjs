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

const teacher = section('async function fetchStudentRefs(id){', '\nfunction renderTeacher(');
assert(teacher.includes("window.__dastyarDeltaSyncReady&&typeof window.__dastyarDeltaSyncNow==='function'"), 'teacher referrals must switch to delta after baseline readiness');
assert(teacher.includes('await window.__dastyarDeltaSyncNow()'), 'teacher referral refresh must apply pending deltas');
assert(teacher.includes('A(C().activities).filter(function(r){return r&&r.type===TYPE&&String(r.student_id)===String(id);})'), 'teacher referrals must render from the student-scoped local activity cache');
assert(teacher.indexOf('await window.__dastyarDeltaSyncNow()') < teacher.indexOf("sb.from('sa_activities')"), 'full referral query must remain only as a pre-delta baseline fallback');

const manager = section('async function fetchManagerRefs(silent){', '\nfunction panelOpen()');
assert(manager.includes("window.__dastyarDeltaSyncReady&&typeof window.__dastyarDeltaSyncNow==='function'"), 'manager referrals must switch to delta after baseline readiness');
assert(manager.includes('await window.__dastyarDeltaSyncNow()'), 'manager referral refresh must apply pending deltas');
assert(manager.includes('A(C().activities).filter(function(r){return r&&r.type===TYPE;})'), 'manager referrals must render from the local activity cache');
assert(manager.indexOf('await window.__dastyarDeltaSyncNow()') < manager.indexOf("sb.from('sa_activities')"), 'full manager referral query must remain only as a pre-delta baseline fallback');

console.log('Referral delta egress regression checks passed (8 assertions).');
