import test from "node:test";
import assert from "node:assert/strict";
import { parsePostgrestReadRequest } from "../src/postgrest-query.js";
test("parses select, filters, ordering and pagination", () => {
 const q=parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?select=id,first_name,class_id&class_id=eq.class-1&order=first_name.asc&limit=50&offset=10");
 assert.equal(q.table,"sa_students"); assert.deepEqual(q.columns,["id","first_name","class_id"]);
 assert.deepEqual(q.filters,[{column:"class_id",operator:"eq",value:"class-1"}]);
 assert.deepEqual(q.order,[{column:"first_name",direction:"asc",nulls:"nullslast"}]); assert.equal(q.limit,50); assert.equal(q.offset,10);
});
test("supports scalar operators and preserves values as data", () => {
 const q=parsePostgrestReadRequest("https://worker.test/rest/v1/sa_attendance?status=eq.present&date=gte.2026-01-01&notes=ilike.*late*&approved=is.false");
 assert.deepEqual(q.filters.map(x=>x.operator),["eq","gte","ilike","is"]); assert.equal(q.filters[2].value,"*late*");
});
test("supports bounded IN filters", () => {
 const q=parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?id=in.(id-1,id-2,id-3)"); assert.deepEqual(q.filters[0].value,["id-1","id-2","id-3"]);
});
test("accepts every table in the audited PWA data contract", () => {
 const tables = [
  "sa_users","sa_classes","sa_students","sa_attendance","sa_scores","sa_competencies",
  "sa_activities","sa_evaluations","sa_discipline","sa_finance","sa_student_guidance",
  "sa_parent_contacts","sa_documents","sa_homework_tasks","sa_homework_feedback",
  "sa_class_homework","sa_class_homework_feedback","sa_weekly_schedules","sa_messages",
  "sa_achievements","sa_parent_portal_packages","sa_teacher_parent_link_permission"
 ];
 for (const table of tables) {
  assert.equal(parsePostgrestReadRequest("https://worker.test/rest/v1/"+table).table, table);
 }
});
test("rejects tables outside the school PWA allowlist", () => { assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/auth_users"),/table_not_allowlisted/); });
test("rejects nested selects and unsafe identifiers", () => {
 assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?select=id,(password)"),/unsupported_select_expression/);
 assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?x%3Bdrop%20table=eq.a"),/invalid_filter_column/);
});
test("rejects unknown operators and malformed IN syntax", () => {
 assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?id=raw.foo"),/unsupported_filter/);
 assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?id=in.id-1,id-2"),/invalid_in_filter/);
});
test("bounds pagination", () => {
 assert.equal(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students").limit,100);
 for(const q of ["limit=-1","limit=1.5","limit=501"]) assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?"+q),/invalid_pagination/);
});
test("rejects malformed order clauses", () => {
 assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?order=id.sideways"),/invalid_order/);
 assert.throws(()=>parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?order=id.asc.nullsrandom"),/invalid_order/);
});
test("parser is pure and does not execute queries", () => { const q=parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students?id=eq.1"); assert.equal("sql" in q,false); });
