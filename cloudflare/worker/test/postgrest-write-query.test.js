import test from "node:test";
import assert from "node:assert/strict";
import { parsePostgrestWriteRequest } from "../src/postgrest-write-query.js";

function request(method, path, body, headers = {}) {
  const init = { method, headers };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://worker.test/rest/v1/" + path, init);
}

test("parses single and bulk inserts with representation preference", () => {
  const single = parsePostgrestWriteRequest(
    request("POST", "sa_class_homework?select=id,class_id,title", { id:"h-1", class_id:"c-1", title:"تمرین" },
      { "Prefer":"return=representation", "Content-Type":"application/json" })
  );
  assert.equal(single.method, "POST");
  assert.equal(single.table, "sa_class_homework");
  assert.equal(single.returnMode, "representation");
  assert.deepEqual(single.returningColumns, ["id","class_id","title"]);
  assert.equal(single.rows.length, 1);

  const bulk = parsePostgrestWriteRequest(
    request("POST", "sa_scores", [{id:"s-1",student_id:"p-1"},{id:"s-2",student_id:"p-2"}])
  );
  assert.equal(bulk.rows.length, 2);
  assert.equal(bulk.returnMode, "minimal");
});

test("accepts only the two conflict targets used by the existing PWA", () => {
  const homework = parsePostgrestWriteRequest(
    request("POST", "sa_homework_tasks?on_conflict=guidance_id",
      {id:"t-1",guidance_id:"g-1",student_id:"s-1",class_id:"c-1"},
      {"Prefer":"resolution=merge-duplicates,return=representation"})
  );
  assert.equal(homework.conflictTarget, "guidance_id");
  assert.equal(homework.resolution, "merge-duplicates");

  const schedule = parsePostgrestWriteRequest(
    request("POST", "sa_weekly_schedules?on_conflict=class_id%2Cowner",
      {id:"w-1",class_id:"c-1",owner:"teacher-1"},
      {"Prefer":"resolution=merge-duplicates"})
  );
  assert.equal(schedule.conflictTarget, "class_id,owner");
  assert.throws(() => parsePostgrestWriteRequest(
    request("POST", "sa_students?on_conflict=class_id", {id:"s-1",class_id:"c-1"},
      {"Prefer":"resolution=merge-duplicates"})
  ), /unsupported_conflict_target/);
});

test("parses filtered updates including the homework active compare condition", () => {
  const parsed = parsePostgrestWriteRequest(
    request("PATCH", "sa_homework_tasks?id=eq.t-1&active=is.true",
      {active:false,completed_at:"2026-12-03T08:00:00Z"},
      {"Prefer":"return=representation"})
  );
  assert.deepEqual(parsed.filters, [
    {column:"id",operator:"eq",value:"t-1"},
    {column:"active",operator:"is",value:"true"}
  ]);
  assert.equal(parsed.returnMode, "representation");
  assert.equal(parsed.rows[0].active, false);
});

test("parses multi-filter and IN deletes while requiring a filter", () => {
  const parsed = parsePostgrestWriteRequest(
    request("DELETE", "sa_attendance?student_id=eq.s-1&class_id=eq.c-1&date=eq.2026-12-03")
  );
  assert.equal(parsed.filters.length, 3);
  const chunked = parsePostgrestWriteRequest(
    request("DELETE", "sa_scores?id=in.(s-1,s-2,s-3)")
  );
  assert.deepEqual(chunked.filters[0].value, ["s-1","s-2","s-3"]);
  assert.throws(() => parsePostgrestWriteRequest(request("DELETE", "sa_students")), /mutation_filter_required/);
  assert.throws(() => parsePostgrestWriteRequest(request("PATCH", "sa_students", {first_name:"x"})), /mutation_filter_required/);
});

test("rejects passwords, unknown columns, and the unresolved custom_fields contract", () => {
  assert.throws(() => parsePostgrestWriteRequest(
    request("PATCH", "sa_users?id=eq.u-1", {password:"secret"})
  ), /unknown_or_forbidden_write_column/);
  assert.throws(() => parsePostgrestWriteRequest(
    request("POST", "sa_students", {id:"s-1",custom_fields:{x:1}})
  ), /unknown_or_forbidden_write_column/);
  assert.throws(() => parsePostgrestWriteRequest(
    request("POST", "sa_students", {id:"s-1",made_up:"x"})
  ), /unknown_or_forbidden_write_column/);
  assert.throws(() => parsePostgrestWriteRequest(
    request("POST", "sa_students?select=id,password", {id:"s-1"})
  ), /unknown_or_forbidden_return_column/);
});

test("rejects malformed or oversized write payloads", () => {
  assert.throws(() => parsePostgrestWriteRequest(request("POST", "sa_students", "{")), /invalid_json/);
  assert.throws(() => parsePostgrestWriteRequest(request("POST", "sa_students", [])), /invalid_write_row_count/);
  assert.throws(() => parsePostgrestWriteRequest(request("POST", "sa_students", {id:""})), /invalid_primary_key/);
  assert.throws(() => parsePostgrestWriteRequest(request("PATCH", "sa_students?id=eq.s-1", {})), /empty_patch/);
  assert.throws(() => parsePostgrestWriteRequest(request("PATCH", "sa_students?id=eq.s-1", [{first_name:"x"}])), /patch_requires_object/);
});

test("fails closed on unsupported methods, tables, preferences and filters", () => {
  assert.throws(() => parsePostgrestWriteRequest(request("PUT", "sa_students", {id:"s-1"})), /unsupported_write_method/);
  assert.throws(() => parsePostgrestWriteRequest(request("POST", "sa_parent_portal_packages", {id:"x"})), /table_not_allowlisted/);
  assert.throws(() => parsePostgrestWriteRequest(
    request("POST", "sa_students", {id:"s-1"}, {"Prefer":"resolution=merge-duplicates"})
  ), /unsupported_prefer/);
  assert.throws(() => parsePostgrestWriteRequest(
    request("PATCH", "sa_students?id=raw.s-1", {first_name:"x"})
  ), /unsupported_filter/);
  assert.throws(() => parsePostgrestWriteRequest(
    request("PATCH", "sa_students?id=eq.s-1&password=eq.secret", {first_name:"x"})
  ), /unknown_or_forbidden_filter_column/);
});

test("parser is pure and never executes or writes data", () => {
  const parsed = parsePostgrestWriteRequest(request("POST", "sa_students", {id:"s-1"}));
  assert.equal("sql" in parsed, false);
  assert.equal("database" in parsed, false);
});
