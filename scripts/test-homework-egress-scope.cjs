'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const queryStart = html.indexOf('async function queryHomework(classIds){');
const queryEnd = html.indexOf('function studentName(', queryStart);
assert(queryStart >= 0 && queryEnd > queryStart, 'scoped queryHomework function was not found');
const query = html.slice(queryStart, queryEnd);

const scopedFilterCount = (query.match(/\.in\('class_id',scopedClassIds\)/g) || []).length;
assert.equal(scopedFilterCount, 2, 'both homework tasks and feedback must be filtered by class_id');
assert(query.includes('if(!scopedClassIds.length)'), 'empty class scope must not fall back to an unfiltered full-table query');
assert(query.includes('state.tasks=[];state.feedback=[]'), 'empty scope must not leave unscoped rows visible');

const loadStart = html.indexOf('async function loadCenter(force){');
const loadEnd = html.indexOf('function shareText(', loadStart);
assert(loadStart >= 0 && loadEnd > loadStart, 'loadCenter function was not found');
const load = html.slice(loadStart, loadEnd);
assert(load.includes('var classIds=cls.filter('), 'loadCenter must derive class scope from classesForUser()');
assert(load.includes('await queryHomework(classIds)'), 'loadCenter must pass the allowed class IDs to the query');
assert(!load.includes('await queryHomework()'), 'unscoped homework query call must not remain');

console.log('Homework egress-scope regression checks passed.');
