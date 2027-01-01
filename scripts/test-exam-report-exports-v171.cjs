'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

assert.match(sw, /dastyar-shell-v173-20270101-login-startup-observer-fix/, 'The app shell cache must be bumped for the new exam report UI.');
assert.match(html, /id="ex-report-panel"/, 'Exam reports must be contained inside the registered-exams panel.');
assert.match(html, /id="ex-report-student"/, 'The report must support all students or one selected student.');
assert.match(html, /id="ex-report-from"/, 'The report must support a Jalali start-date filter.');
assert.match(html, /id="ex-report-to"/, 'The report must support a Jalali end-date filter.');
assert.match(html, /onclick="printExamReport\(\)"/, 'A print/PDF action must be available.');
assert.match(html, /onclick="exportExamReportWord\(\)"/, 'A Word export action must be available.');
assert.match(html, /onclick="exportExamReportExcel\(\)"/, 'An Excel export action must be available.');

const dataStart = html.indexOf('function getExamReportData(){');
const dataEnd = html.indexOf('function examReportHtml(data){', dataStart);
assert.ok(dataStart >= 0 && dataEnd > dataStart, 'Exam report data preparation must be isolated.');
const dataBody = html.slice(dataStart, dataEnd);
assert.match(dataBody, /a\.type!=='exam'/, 'The report must include only exam records, never daily Q&A records.');
assert.match(dataBody, /String\(a\.class_id\)!==classId/, 'The report must be restricted to the selected class.');
assert.match(dataBody, /studentId!=='all'/, 'The report must honor the selected student filter.');
assert.match(dataBody, /date<from/, 'The report must honor the start-date filter.');
assert.match(dataBody, /date>to/, 'The report must honor the end-date filter.');
assert.match(dataBody, /guidanceRows\('exam',a\.id\)/, 'Exam-linked teacher guidance and homework must be included when present.');

const htmlStart = html.indexOf('function examReportHtml(data){');
const htmlEnd = html.indexOf('function printExamReport(){', htmlStart);
assert.ok(htmlStart >= 0 && htmlEnd > htmlStart, 'A standalone printable/Word report document must be generated.');
const reportBody = html.slice(htmlStart, htmlEnd);
for (const label of ['نام آزمون','درس','فصل / مباحث','تاریخ','نمره','سطح ارزشیابی','توضیحات','راهکار معلم','تکلیف']) {
  assert.ok(reportBody.includes(label), 'Exam report must include: ' + label);
}
assert.match(reportBody, /A4 landscape/, 'The wide exam report must use landscape A4 layout.');

const printStart = html.indexOf('function printExamReport(){');
const wordStart = html.indexOf('function exportExamReportWord(){', printStart);
const excelStart = html.indexOf('function exportExamReportExcel(){', wordStart);
const nextFunction = html.indexOf('function shareExamRecord(examId){', excelStart);
assert.ok(printStart >= 0 && wordStart > printStart && excelStart > wordStart && nextFunction > excelStart, 'All three exam export actions must exist in the exam-report module.');
assert.match(html.slice(printStart, wordStart), /window\.print\(\)/, 'Print action must invoke the browser print dialog.');
assert.match(html.slice(wordStart, excelStart), /window\.downloadWordHtml\(/, 'Word action must use the existing standard DOCX generator.');
assert.match(html.slice(excelStart, nextFunction), /XLSX\.write\(/, 'Excel action must generate a real XLSX workbook.');
assert.match(html.slice(excelStart, nextFunction), /گزارش-آزمون‌ها/, 'Excel file must have a clear Persian filename.');
assert.match(html, /function fillExamReportStudents\(\)/, 'The report student selector must track the selected exam class.');
console.log('PASS: exam-only reports support class/student/date filters and print, Word and Excel exports without changing daily Q&A exports.');
