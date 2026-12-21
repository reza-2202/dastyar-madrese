'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');

const start = html.indexOf('function teacherAssignedClassIds(target){');
const end = html.indexOf('\nfunction myClasses(){', start);
assert(start >= 0 && end > start, 'teacherAssignedClassIds helper must exist');
const helperSource = html.slice(start, end);
const getIds = vm.runInNewContext(helperSource + '\nteacherAssignedClassIds;', {});
assert.deepEqual(Array.from(getIds({class_id:'c2ب'})), ['c2ب'],
  'legacy single class_id must resolve to its assigned class');
assert.deepEqual(Array.from(getIds({class_ids:['c2الف','c2ب']})), ['c2الف','c2ب'],
  'modern class_ids arrays must remain supported');
assert.deepEqual(Array.from(getIds({class_ids:'["c2ب"]',class_id:'c2ب'})), ['c2ب'],
  'JSON-string class_ids and duplicate singular id must normalize safely');
assert.deepEqual(Array.from(getIds({class_id:'c2ب,c2الف'})), ['c2ب','c2الف'],
  'legacy comma-separated assignments must remain explicitly scoped');

const myClassesStart = html.indexOf('function myClasses(){');
const myClassesEnd = html.indexOf('\nfunction myStudents(){', myClassesStart);
assert(html.slice(myClassesStart,myClassesEnd).includes('teacherAssignedClassIds(user)'),
  'class list must use normalized teacher assignment');
const ensureStart = html.indexOf('async function ensureStudentsFromServer(){');
const ensureEnd = html.indexOf('function studentMatchKey(', ensureStart);
assert(html.slice(ensureStart,ensureEnd).includes('classIds=teacherAssignedClassIds(user)'),
  'student fetch must use normalized teacher assignment');
const reloadStart = html.indexOf('async function reloadAll(){');
const reloadEnd = html.indexOf('\nfunction setRole(', reloadStart);
assert(html.slice(reloadStart,reloadEnd).includes('teacherClassIds=teacherAssignedClassIds(user)'),
  'full teacher baseline must use normalized teacher assignment');
console.log('Teacher single-class and multi-class assignment scope tests passed.');
