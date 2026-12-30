'use strict';
const fs=require('fs');
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
function must(condition,message){if(!condition)throw new Error(message);}
must(sw.includes("dastyar-shell-v147-20261230-report-card-a4-chart"),'Service worker shell cache must be bumped to v147.');
must(html.includes('id="report-card-print-v147"'),'Print-only report-card overrides must exist.');
must(html.includes('width:24%')&&html.includes('width:15%')&&html.includes('width:61%'),'Subject table columns must give descriptive levels the widest column.');
must(html.includes('studentSubjectProgressData(sid,subs)'),'Report card must reuse the per-student chart data function.');
must(html.includes('progressBlock+examBlock+compBlockPrint'),'Progress chart must be included in the existing report-card body.');
must(html.includes('report-mini-grid'),'Compact per-student progress chart markup must be present.');
must(html.includes('grid-template-columns:repeat(4,minmax(0,1fr))'),'Mini chart must fit in a compact four-column grid.');
must(html.includes('flex:0 0 48.5%'),'Two report cards must retain the existing half-page layout.');
must(html.includes('.a4>.rc{position:relative;flex:0 0 48.5%;height:48.5%;min-height:0;max-height:none!important;overflow:visible!important'),'Report cards must not clip overflow text.');
must(html.includes('.a4 .rc-body{flex:1 0 auto;min-height:0;overflow:visible!important}'),'Report body must not hide table rows or text.');
must(html.includes('function printReports()')&&html.includes('for(let i=0;i<ids.length;i+=2)'),'Print must continue pairing two students per A4 page.');
must(html.includes('const studentData=studentSubjectProgressData(sid,subs)'),'Existing student chart must share the same data calculation as the report card.');
must(html.includes('function saveScores('),'Existing score-save path must remain present.');
console.log('PASS: v147 report-card layout, shared student chart data, two-per-A4 structure, and no-clipping guards.');
