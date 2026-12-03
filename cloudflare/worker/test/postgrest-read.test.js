import test from "node:test";
import assert from "node:assert/strict";
import { parsePostgrestReadRequest } from "../src/postgrest-query.js";
import {
  buildPostgrestReadQuery, handlePostgrestRead, getTeacherAuthorizationPolicy,
  normalizePostgrestRows,
} from "../src/postgrest-read.js";

const teacher = { role: "teacher", username: "teacher.a", classScope: ["class-1","class-2"] };
const manager = { role: "manager", username: "manager", classScope: [] };

test("teacher reads are always class scoped for student records in the replicated row store", () => {
  const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/sa_attendance?select=id,student_id,class_id&status=eq.present&order=date.desc&limit=20");
  const q = buildPostgrestReadQuery(parsed, teacher);
  assert.match(q.sql, /FROM school_rows r/);
  assert.match(q.sql, /r\.table_name = \?/);
  assert.match(q.sql, /r\.is_deleted = 0/);
  assert.match(q.sql, /json_extract\(r\.row_json, '\$\.class_id'\) IN \(\?,\?\)/);
  assert.match(q.sql, /json_extract\(r\.row_json, '\$\.status'\) = \?/);
  assert.deepEqual(q.params, ["sa_attendance","class-1","class-2","present",20,0]);
});

test("teacher score and competency reads are scoped through replicated student rows", () => {
  for (const table of ["sa_scores","sa_competencies"]) {
    const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/" + table + "?select=id,student_id");
    const q = buildPostgrestReadQuery(parsed, teacher);
    assert.match(q.sql, /FROM school_rows r/);
    assert.match(q.sql, /SELECT json_extract\(s\.row_json, '\$\.id'\) FROM school_rows s/);
    assert.match(q.sql, /s\.table_name='sa_students' AND s\.is_deleted=0/);
  }
});

test("teacher user reads expose only their own profile and never password", () => {
  const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/sa_users");
  const q = buildPostgrestReadQuery(parsed, teacher);
  assert.match(q.sql, /json_extract\(r\.row_json, '\$\.username'\) = \?/);
  assert.equal(q.sql.includes("password"), false);
  assert.deepEqual(q.params, ["sa_users","teacher.a",100,0]);
});

test("finance is denied to teachers and managers are not class filtered", () => {
  const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/sa_finance");
  const teacherQuery = buildPostgrestReadQuery(parsed, teacher);
  assert.match(teacherQuery.sql, /0=1/);
  const managerQuery = buildPostgrestReadQuery(parsed, manager);
  assert.match(managerQuery.sql, /FROM school_rows r WHERE r\.table_name = \? AND r\.is_deleted = 0/);
  assert.equal(managerQuery.sql.includes("WHERE 0=1"), false);
  assert.deepEqual(managerQuery.params, ["sa_finance",100,0]);
});

test("document and schedule reads include class scope plus teacher ownership", () => {
  const docs = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_documents"), teacher);
  assert.match(docs.sql, /json_extract\(r\.row_json, '\$\.teacher_username'\) = \?/);
  const schedules = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_weekly_schedules"), teacher);
  assert.match(schedules.sql, /json_extract\(r\.row_json, '\$\.owner'\) = \?/);
});

test("message scope safely reads replicated JSON arrays", () => {
  const q = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_messages"), teacher);
  assert.match(q.sql, /json_each\(CASE WHEN json_valid\(json_extract\(r\.row_json, '\$\.class_ids'\)\)/);
  assert.match(q.sql, /json_extract\(r\.row_json, '\$\.recipient_usernames'\)/);
  assert.deepEqual(q.params.slice(0, 7), ["sa_messages","teacher.a","teacher.a","teacher.a","teacher.a","class-1","class-2"]);
});

test("JSON and boolean values are restored to Supabase-compatible response types", () => {
  const rows = normalizePostgrestRows("sa_messages", [{
    id: "m1", recipient_usernames: "[\"teacher.a\"]", class_ids: "[\"class-1\"]",
    class_labels: "[\"اول\"]", read_by: "[]", share_enabled: 1,
  }]);
  assert.deepEqual(rows[0].recipient_usernames, ["teacher.a"]);
  assert.deepEqual(rows[0].class_ids, ["class-1"]);
  assert.deepEqual(rows[0].class_labels, ["اول"]);
  assert.deepEqual(rows[0].read_by, []);
  assert.equal(rows[0].share_enabled, true);
  assert.equal(normalizePostgrestRows("sa_attendance", [{ notice_approved: 0 }])[0].notice_approved, false);
});

test("read handler refuses to serve data before promotion and verified baseline", async () => {
  const DB = { prepare(sql) { return { bind() { return this; }, async first() {
    return sql.includes("school_migration_state")
      ? { authority_mode: "standby", baseline_complete: 0 }
      : { enabled: 1 };
  }, async all() { throw new Error("must not query data before readiness"); } }; } };
  const response = await handlePostgrestRead(
    new Request("https://worker.test/rest/v1/sa_students"), { DB }, manager,
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "standby_api_not_promoted_or_baseline_incomplete");
});

test("read handler refuses disabled API registry entries", async () => {
  const DB = { prepare(sql) { return { bind() { return this; }, async first() {
    return sql.includes("school_migration_state")
      ? { authority_mode: "backup_active", baseline_complete: 1 }
      : { enabled: 0 };
  }, async all() { throw new Error("must not query disabled resource"); } }; } };
  const response = await handlePostgrestRead(
    new Request("https://worker.test/rest/v1/sa_students"), { DB }, manager,
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "api_resource_disabled");
});

test("read handler executes against the replicated row store only after all gates pass", async () => {
  let executed = null;
  const DB = { prepare(sql) { return { sql, args: [], bind(...args) { this.args=args; return this; },
    async first() { return this.sql.includes("school_migration_state")
      ? { authority_mode: "backup_active", baseline_complete: 1 } : { enabled: 1 }; },
    async all() { executed = { sql:this.sql, params:this.args }; return { results:[{id:"s1"}] }; } }; } };
  const response = await handlePostgrestRead(
    new Request("https://worker.test/rest/v1/sa_students?select=id,first_name&class_id=eq.class-1"),
    { DB }, teacher,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{id:"s1"}]);
  assert.match(executed.sql, /FROM school_rows r/);
  assert.deepEqual(executed.params, ["sa_students","class-1","class-2","class-1",100,0]);
});

test("every PWA table has an explicit teacher authorization classification", () => {
  const expected = {
    sa_activities: "class_scope",
    sa_attendance: "class_scope",
    sa_class_homework: "class_scope",
    sa_class_homework_feedback: "class_scope",
    sa_classes: "class_scope",
    sa_competencies: "student_class",
    sa_discipline: "class_scope",
    sa_documents: "owner_or_class",
    sa_evaluations: "class_scope",
    sa_finance: "manager_only",
    sa_homework_feedback: "class_scope",
    sa_homework_tasks: "class_scope",
    sa_messages: "message_participant_or_class",
    sa_scores: "student_class",
    sa_student_guidance: "class_scope",
    sa_students: "class_scope",
    sa_users: "self_only",
    sa_weekly_schedules: "owner_or_class",
  };
  for (const [table, policy] of Object.entries(expected)) {
    assert.equal(getTeacherAuthorizationPolicy(table), policy, table);
  }
  assert.equal(getTeacherAuthorizationPolicy("sa_parent_contacts"), "deny");
  assert.equal(getTeacherAuthorizationPolicy("new_unreviewed_table"), "deny");
});

test("teacher with empty class scope can only read own profile and own direct records", () => {
  const noClasses = { role: "teacher", username: "teacher.a", classScope: [] };
  const users = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_users"), noClasses);
  assert.match(users.sql, /json_extract\(r\.row_json, '\$\.username'\) = \?/);
  assert.deepEqual(users.params, ["sa_users","teacher.a",100,0]);

  const docs = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_documents"), noClasses);
  assert.match(docs.sql, /json_extract\(r\.row_json, '\$\.teacher_username'\) = \?/);
  assert.deepEqual(docs.params, ["sa_documents","teacher.a",100,0]);

  const schedules = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_weekly_schedules"), noClasses);
  assert.match(schedules.sql, /json_extract\(r\.row_json, '\$\.owner'\) = \?/);
  assert.deepEqual(schedules.params, ["sa_weekly_schedules","teacher.a",100,0]);

  const messages = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_messages"), noClasses);
  assert.match(messages.sql, /json_extract\(r\.row_json, '\$\.sender_username'\) = \?/);
  assert.match(messages.sql, /json_extract\(r\.row_json, '\$\.to_user'\) = \?/);
  assert.match(messages.sql, /0=1/);
  assert.deepEqual(messages.params, ["sa_messages","teacher.a","teacher.a","teacher.a","teacher.a",100,0]);

  const students = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students"), noClasses);
  assert.match(students.sql, /0=1/);
});

test("teacher cannot widen their class scope through client-supplied filters", () => {
  const parsed = parsePostgrestReadRequest(
    "https://worker.test/rest/v1/sa_students?select=id,class_id&class_id=in.(class-1,class-999)"
  );
  const query = buildPostgrestReadQuery(parsed, teacher);
  assert.match(query.sql, /json_extract\(r\.row_json, '\$\.class_id'\) IN \(\?,\?\)/);
  assert.deepEqual(query.params, ["sa_students","class-1","class-2","class-1","class-999",100,0]);
});

test("invalid roles fail closed instead of receiving manager access", () => {
  assert.throws(() => buildPostgrestReadQuery(
    parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students"),
    { role: "administrator", username: "x", classScope: ["class-1"] }
  ), /invalid_role/);
});
