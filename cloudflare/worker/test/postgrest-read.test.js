import test from "node:test";
import assert from "node:assert/strict";
import { parsePostgrestReadRequest } from "../src/postgrest-query.js";
import { buildPostgrestReadQuery, handlePostgrestRead, getTeacherAuthorizationPolicy } from "../src/postgrest-read.js";

const teacher = { role: "teacher", username: "teacher.a", classScope: ["class-1","class-2"] };
const manager = { role: "manager", username: "manager", classScope: [] };

test("teacher reads are always class scoped for student records", () => {
  const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/sa_attendance?select=id,student_id,class_id&status=eq.present&order=date.desc&limit=20");
  const q = buildPostgrestReadQuery(parsed, teacher);
  assert.match(q.sql, /"class_id" IN \(\?,\?\)/);
  assert.match(q.sql, /"status" = \?/);
  assert.deepEqual(q.params, ["class-1","class-2","present",20,0]);
});

test("teacher score and competency reads are scoped through student class ownership", () => {
  for (const table of ["sa_scores","sa_competencies"]) {
    const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/" + table + "?select=id,student_id");
    const q = buildPostgrestReadQuery(parsed, teacher);
    assert.match(q.sql, /SELECT "id" FROM "sa_students" WHERE "class_id" IN/);
  }
});

test("teacher user reads expose only their own profile and never password", () => {
  const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/sa_users");
  const q = buildPostgrestReadQuery(parsed, teacher);
  assert.match(q.sql, /"username" = \?/);
  assert.equal(q.sql.includes('"password"'), false);
  assert.deepEqual(q.params, ["teacher.a",100,0]);
});

test("finance is denied to teachers and managers are not class filtered", () => {
  const parsed = parsePostgrestReadRequest("https://worker.test/rest/v1/sa_finance");
  const teacherQuery = buildPostgrestReadQuery(parsed, teacher);
  assert.match(teacherQuery.sql, /0=1/);
  const managerQuery = buildPostgrestReadQuery(parsed, manager);
  assert.equal(managerQuery.sql.includes("WHERE"), false);
});

test("document and schedule reads include class scope plus teacher ownership", () => {
  const docs = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_documents"), teacher);
  assert.match(docs.sql, /"teacher_username" = \?/);
  const schedules = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_weekly_schedules"), teacher);
  assert.match(schedules.sql, /"owner" = \?/);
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

test("read handler executes only when the resource is enabled and baseline is complete", async () => {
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
  assert.match(executed.sql, /"class_id" IN/);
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
    sa_parent_contacts: "class_scope",
    sa_scores: "student_class",
    sa_student_guidance: "class_scope",
    sa_students: "class_scope",
    sa_users: "self_only",
    sa_weekly_schedules: "owner_or_class",
  };
  for (const [table, policy] of Object.entries(expected)) {
    assert.equal(getTeacherAuthorizationPolicy(table), policy, table);
  }
  assert.equal(getTeacherAuthorizationPolicy("new_unreviewed_table"), "deny");
});

test("teacher with empty class scope can only read own profile and own direct records", () => {
  const noClasses = { role: "teacher", username: "teacher.a", classScope: [] };
  const users = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_users"), noClasses);
  assert.match(users.sql, /"username" = \?/);
  assert.deepEqual(users.params, ["teacher.a", 100, 0]);

  const docs = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_documents"), noClasses);
  assert.match(docs.sql, /"teacher_username" = \?/);
  assert.deepEqual(docs.params, ["teacher.a", 100, 0]);

  const schedules = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_weekly_schedules"), noClasses);
  assert.match(schedules.sql, /"owner" = \?/);
  assert.deepEqual(schedules.params, ["teacher.a", 100, 0]);

  const messages = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_messages"), noClasses);
  assert.match(messages.sql, /"sender_username" = \?/);
  assert.match(messages.sql, /"to_user" = \?/);
  assert.match(messages.sql, /0=1/);
  assert.deepEqual(messages.params, ["teacher.a", "teacher.a", "teacher.a", "teacher.a", 100, 0]);

  const students = buildPostgrestReadQuery(parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students"), noClasses);
  assert.match(students.sql, /0=1/);
});

test("teacher policy denies unknown resources even if a caller fabricates a class_id table", () => {
  const query = buildPostgrestReadQuery({
    table: "sa_future_sensitive_table",
    columns: ["id", "class_id"],
    filters: [],
    order: [],
    limit: 20,
    offset: 0,
  }, teacher);
  assert.match(query.sql, /WHERE \(0=1\)/);
  assert.deepEqual(query.params, [20, 0]);
});

test("teacher cannot widen their class scope through client-supplied filters", () => {
  const parsed = parsePostgrestReadRequest(
    "https://worker.test/rest/v1/sa_students?select=id,class_id&class_id=in.(class-1,class-999)"
  );
  const query = buildPostgrestReadQuery(parsed, teacher);
  assert.match(query.sql, /WHERE \("class_id" IN \(\?,\?\)\) AND \("class_id" IN \(\?,\?\)\)/);
  assert.deepEqual(query.params, ["class-1", "class-2", "class-1", "class-999", 100, 0]);
});

test("invalid roles fail closed instead of receiving manager access", () => {
  assert.throws(() => buildPostgrestReadQuery(
    parsePostgrestReadRequest("https://worker.test/rest/v1/sa_students"),
    { role: "administrator", username: "x", classScope: ["class-1"] }
  ), /invalid_role/);
});
