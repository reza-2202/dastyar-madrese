'use strict';
const fs=require('fs');
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
function must(condition,message){if(!condition)throw new Error(message);}
const reportStart=html.indexOf('function buildReport(sid){');
const reportEnd=html.indexOf('function printOne(id)',reportStart);
const report=html.slice(reportStart,reportEnd);
must(sw.includes("dastyar-shell-v159-20261230-readable-assessment-signatures"),'Service worker shell cache must be bumped to v148.');
must(html.includes('id="report-card-print-v147"')&&html.includes('id="report-card-print-v148"')&&html.includes('id="report-card-fit-v152"'),'Both base and v148 print-only report-card styles must exist.');
must(html.includes('width:22%!important')&&html.includes('width:8%!important')&&html.includes('width:50%!important')&&html.includes('width:20%!important'),'Subject table must reserve a wider descriptive assessment column and a distinct chart column.');
must(report.includes('studentSubjectProgressData(sid,subs)'),'Report card must reuse the per-student chart data function.');
must(report.includes('report-row-chart')&&report.includes('نمودار پیشرفت تحصیلی</th>'),'Each subject row must show its own progress chart in a dedicated column.');
must(report.includes('report-competency-table')&&report.includes('competencyRows.map')&&report.includes('selectedReportComps.indexOf'),'Only teacher-selected general competencies may be rendered from student records.');
must(report.includes('حاضر ')&&report.includes('غایب غیرموجه ')&&report.includes('غایب موجه ')&&report.includes('تأخیر '),'Attendance summary must include present, unexcused, excused and late counts.');
must(report.includes('امضای معلم:')&&report.includes('امضای مدیر:'),'Both teacher and manager signature areas must remain at the bottom.');
must(report.includes('کارنامه تحصیلی هشدار')&&report.includes('report-school-name'),'The report title and readable school name must be present.');
must(report.includes('report-info-grid')&&report.includes('نام و نام خانوادگی:')&&report.includes('کد ملی / دانش‌آموزی:')&&report.includes('نام پدر:')&&report.includes('تاریخ تولد:')&&report.includes('تاریخ صدور:'),'Student identity must be displayed in a six-cell, two-row details grid.');
must(html.includes('nth-child(1)')&&html.includes('nth-child(2)')&&html.includes('nth-child(3)')&&html.includes('text-align:right!important')&&html.includes('text-align:center!important')&&html.includes('text-align:left!important'),'Identity cells must use the requested right/center/left alignment.');
must(report.includes('escHtml(today())')&&report.includes('تاریخ صدور:')&&report.includes('تاریخ تولد:'),'Issue date and birth date must appear as separate identity fields.');
must(html.includes('flex:0 0 48.5%'),'Two report cards must retain the existing half-page layout.');
must(html.includes('flex:0 0 49.5%')&&html.includes('#print-area .a4>.rc>.rc-inner')&&html.includes("'transform','scale('+scale.toFixed(4)+')'"),'Each card must scale its complete inner content to its own half-page rather than clipping overflow.');
must(html.includes('#print-area .a4>.rc .rc-body{display:block!important;min-height:0!important;height:auto!important;overflow:visible!important}'),'Report body must remain visible so attendance and competency sections are not hidden below the subject table.');
must(html.includes('function printReports()')&&html.includes('for(let i=0;i<ids.length;i+=2)'),'Print must continue pairing two students per A4 page.');
must(html.includes('const studentData=studentSubjectProgressData(sid,subs)'),'Existing student chart must share the same data calculation as the report card.');
must(html.includes('function saveScores('),'Existing score-save path must remain present.');
must(html.includes('report-level-excellent')&&html.includes('report-level-good')&&html.includes('report-level-acceptable')&&html.includes('report-level-needs'),'Descriptive levels must have distinct readable print colors.');
must(html.includes("excellent:'خیلی خوب'")&&html.includes("acceptable:'قابل قبول'")&&html.includes("needs:'نیاز به تلاش'"),'Descriptive levels must use full Persian phrases with spaces.');
must(html.includes('font-size:6.7pt!important')&&html.includes('font-size:6.6pt!important')&&html.includes('width:50%!important'),'Descriptive assessment text and column must use the recovered space for improved legibility.');
must(html.includes('.rs>div:after')&&html.includes('display:inline!important')&&html.includes('margin:0!important;padding:0!important'),'Signature area must be reduced by placing signature guides inline and removing excess vertical spacing while retaining both signature labels.');
must(html.includes('.rh h2{font-size:10.2pt!important')&&html.includes('.rh p{font-size:10.2pt!important'),'School name and academic year must match the 10.2pt report title.');
console.log('PASS: v152 corrected header and signature spacing, selected competencies, school header and identity alignment, complete report-card sections, adaptive two-per-A4 layout, per-subject chart, compact identity grid, and no-data-write safeguards.');

must(html.includes('id="report-card-print-v155-levels-signatures"'),'v155 print rules must enlarge descriptive level labels.');
 must(html.includes('id="report-card-signature-reserve-v157"'),'v157 print rules must reserve a dedicated one-centimeter signature area.');
must(html.includes('font-size:7.6pt!important')&&html.includes('white-space:nowrap!important'),'Descriptive level labels must be larger and remain on one line inside their table cells.');
must(html.includes('flex:0 0 10mm!important')&&html.includes('height:10mm!important')&&html.includes('min-height:10mm!important')&&html.includes('overflow:visible!important'),'Teacher and manager signature row must reserve a full one-centimeter height and must not clip its text.');
 must(html.includes('bottom:1mm!important')&&html.includes('border-bottom:.35px dotted'),'Each signature must have a visible writing guide inside its reserved area.');
must(html.includes('flex:1 1 0!important')&&html.includes('height:auto!important'),'Subject table must use only the available body height after reserving the signature row.');

must(html.includes('class="rs-name"')&&html.includes('report-card-signature-names-v158'),'Teacher and manager names must appear inline beside their signature labels.');
must(html.includes('font-size:7.2pt!important')&&html.includes('content:none!important'),'Signer names must be enlarged on the same line and the extra dotted line below must be removed.');

must(html.includes('id="report-card-readable-assessment-signatures-v160"'),'v160 print typography override must be present inside the document body.');
must(html.includes('tbody td:nth-child(3)')&&html.includes('font-size:8.2pt!important')&&html.includes('font-size:8.8pt!important'),'Descriptive text and level badges in the actual third subject-table column must be visibly enlarged.');
must(html.includes('font-size:9.2pt!important')&&html.includes('flex:0 0 10mm!important')&&html.includes('height:10mm!important'),'Teacher and manager labels and full names must be enlarged while preserving the 10 mm signature row.');
must(!/report-card-readable-assessment-signatures-v160[\\s\\S]*?\\.ri\\.report-info-grid/.test(html),'Student identity styles must not be changed by the v160 override.');
