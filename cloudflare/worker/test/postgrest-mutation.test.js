import test from "node:test";
import assert from "node:assert/strict";
import { handlePostgrestMutation } from "../src/postgrest-mutation.js";

function envWithState(state = { authority_mode: "standby", baseline_complete: 0 }) {
  const calls = [];
  return {
    calls,
    DB: {
      prepare(sql) {
        const statement = { sql, args: [], bind(...args) { this.args = args; return this; } };
        statement.first = async () => {
          calls.push({ sql, args: statement.args });
          if (sql.includes("school_migration_state")) return state;
          if (sql.includes("school_api_schema_registry")) return { enabled: 1 };
          return null;
        };
        return statement;
      },
      async batch() { throw new Error("must_not_write_in_test"); }
    }
  };
}
const actor = { userId: "teacher-1", username: "teacher", role: "teacher", classScope: ["class-1"] };
const origin = "https://reza-2202.github.io";

test("insert is rejected until backup authority and baseline are explicitly active", async () => {
  const env = envWithState();
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "attendance-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" })
  });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 503);
  assert.match(await result.text(), /standby_api_not_write_authority_or_baseline_incomplete/);
  assert.equal(env.calls.length, 1);
});

test("multi-row mutation does not write when the first row fails source reference validation", async () => {
  const env = envWithState({ authority_mode: "backup_active", baseline_complete: 1 });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify([
      { id: "attendance-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" },
      { id: "attendance-2", student_id: "student-2", class_id: "class-1", date: "2026-12-03", status: "absent" }
    ])
  });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 409);
  assert.match(await result.text(), /student_not_found_or_unassigned/);
  assert.equal(env.calls.some(call => call.batch), false);
});

test("delete without a single exact primary-key filter is rejected", async () => {
  const env = envWithState({ authority_mode: "backup_active", baseline_complete: 1 });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance?class_id=eq.class-1", { method: "DELETE" });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 400);
  assert.match(await result.text(), /delete_requires_primary_key_or_supported_bulk_filter/);
  assert.equal(env.calls.length, 0);
});

test("unsupported resources remain fail-closed instead of bypassing source workflows", async () => {
  const env = envWithState({ authority_mode: "backup_active", baseline_complete: 1 });
  const request = new Request("https://worker.invalid/rest/v1/sa_users", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "user-1", username: "test" })
  });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 501);
  assert.match(await result.text(), /account_credentials_are_managed_by_auth_sync/);
  assert.equal(env.calls.length, 0);
});


function writableEnv(existing = null, rows = {}) {
  const calls = [];
  return {
    calls,
    DB: {
      prepare(sql) {
        const statement = { sql, args: [], bind(...args) { this.args = args; return this; } };
        statement.all = async () => {
          calls.push({ sql, args: statement.args, all: true });
          return { results: rows.bulk || [] };
        };
        statement.first = async () => {
          calls.push({ sql, args: statement.args });
          if (sql.includes("school_mutation_idempotency")) return null;
          if (sql.includes("school_migration_state")) return { authority_mode: "backup_active", baseline_complete: 1, authority_epoch: 7 };
          if (sql.includes("school_api_schema_registry")) return { enabled: 1 };
          if (sql.includes("table_name='sa_students'")) return { row_json: JSON.stringify({ id: "student-1", class_id: "class-1" }), is_deleted: 0 };
          if (sql.includes("table_name='sa_classes'")) return { row_json: JSON.stringify({ id: "class-1" }), is_deleted: 0 };
          if (sql.includes("json_extract(row_json, ?) = ?")) return rows["child:" + statement.args[0]] || null;
          if (sql.includes("FROM school_rows")) return rows[statement.args[0] + ":" + statement.args[1]] || existing;
          return null;
        };
        return statement;
      },
      async batch(statements) {
        calls.push({ batch: statements.length });
        return statements.map(() => ({ meta: { changes: 1 } }));
      }
    }
  };
}
const manager = { userId: "manager-1", username: "manager", role: "manager", classScope: [] };

test("POST inserts one authorized row and returns the committed representation", async () => {
  const env = writableEnv();
  const row = { id: "attendance-post-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" };
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(row)
  });
  const result = await handlePostgrestMutation(request, env, manager, origin);
  assert.equal(result.status, 200);
  const returned = await result.json();
  assert.equal(returned.length, 1);
  const { notice_approved, created_at, ...baseRow } = returned[0];
  assert.deepEqual(baseRow, row);
  assert.equal(notice_approved, false);
  assert.equal(typeof created_at, "string");
  assert.ok(env.calls.some(call => call.batch === 3));
});

test("default primary-key upsert merges the existing row without requiring on_conflict", async () => {
  const original = {
    id: "attendance-upsert-1", student_id: "student-1", class_id: "class-1",
    date: "2026-12-03", status: "present", recorded_by: "manager"
  };
  const env = writableEnv({
    row_json: JSON.stringify(original), row_revision: 5, is_deleted: 0
  });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Prefer": "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify({ id: original.id, status: "absent" })
  });
  const result = await handlePostgrestMutation(request, env, manager, origin);
  assert.equal(result.status, 200, await result.clone().text());
  const rows = await result.json();
  assert.equal(rows[0].id, original.id);
  assert.equal(rows[0].status, "absent");
  assert.equal(rows[0].student_id, original.student_id);
  assert.equal(rows[0].class_id, original.class_id);
  assert.equal(rows[0].recorded_by, original.recorded_by);
  assert.ok(env.calls.some(call => call.batch === 3));
});

test("PATCH updates one row without allowing primary-key changes", async () => {
  const original = { id: "attendance-patch-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" };
  const env = writableEnv({ row_json: JSON.stringify(original), row_revision: 3, is_deleted: 0 });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance?id=eq.attendance-patch-1", {
    method: "PATCH", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify({ status: "absent" })
  });
  const result = await handlePostgrestMutation(request, env, manager, origin);
  assert.equal(result.status, 200);
  const rows = await result.json();
  assert.equal(rows[0].id, original.id);
  assert.equal(rows[0].status, "absent");
});

test("DELETE writes a tombstone and never physically deletes the mirrored row", async () => {
  const original = { id: "attendance-delete-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" };
  const env = writableEnv({ row_json: JSON.stringify(original), row_revision: 4, is_deleted: 0 });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance?id=eq.attendance-delete-1", { method: "DELETE" });
  const result = await handlePostgrestMutation(request, env, manager, origin);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), []);
  assert.ok(env.calls.some(call => call.batch === 3));
});


test("class homework feedback enforces source task FK and CHECK status before commit", async () => {
  const taskId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const rows = {
    ["sa_class_homework:" + taskId]: {
      row_json: JSON.stringify({ id: taskId, class_id: "class-1" }), is_deleted: 0
    }
  };
  const env = writableEnv(null, rows);
  const row = {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    task_id: taskId, class_id: "class-1", student_id: "student-1", status: "done"
  };
  const request = new Request("https://worker.invalid/rest/v1/sa_class_homework_feedback", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(row)
  });
  const result = await handlePostgrestMutation(request, env, manager, origin);
  assert.equal(result.status, 200);
  assert.equal((await result.json())[0].status, "done");
  assert.ok(env.calls.some(call => call.batch === 3));
});

test("homework feedback rejects missing source parent and invalid status", async () => {
  const taskId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const base = {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
    task_id: taskId, class_id: "class-1", student_id: "student-1", status: "finished"
  };
  const env = writableEnv();
  const invalid = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_class_homework_feedback", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(base)
  }), env, manager, origin);
  assert.equal(invalid.status, 400);
  assert.match(await invalid.text(), /source_check_violation:status/);
  const missingParent = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_class_homework_feedback", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...base, status: "done" })
  }), env, manager, origin);
  assert.equal(missingParent.status, 409);
  assert.match(await missingParent.text(), /source_fk_violation:task_id/);
});

test("class homework delete is restricted while feedback rows still reference it", async () => {
  const taskId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const existing = { row_json: JSON.stringify({ id: taskId, class_id: "class-1" }), row_revision: 2, is_deleted: 0 };
  const env = writableEnv(existing, { "child:sa_class_homework_feedback": { row_id: "feedback-1" } });
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_class_homework?id=eq." + taskId, { method: "DELETE" }
  ), env, manager, origin);
  assert.equal(result.status, 409);
  assert.match(await result.text(), /source_fk_restrict:sa_class_homework_feedback/);
  assert.equal(env.calls.some(call => call.batch === 3), false);
});


test("multi-row POST is durably journaled per row with deterministic replay keys", async () => {
  const env = writableEnv();
  const records = [
    { id: "batch-attendance-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" },
    { id: "batch-attendance-2", student_id: "student-1", class_id: "class-1", date: "2026-12-04", status: "absent" }
  ];
  const result = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(records)
  }), env, manager, origin);
  assert.equal(result.status, 200);
  const returned = await result.json();
  assert.equal(returned.length, 2);
  assert.deepEqual(returned.map(row => row.id), records.map(row => row.id));
  assert.equal(env.calls.filter(call => call.batch === 3).length, 2);
  const firstKeys = env.calls.filter(call => call.sql && call.sql.includes("school_mutation_idempotency"))
    .map(call => call.args[1]);
  const replay = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(records)
  }), env, manager, origin);
  assert.equal(replay.status, 200);
  const allKeys = env.calls.filter(call => call.sql && call.sql.includes("school_mutation_idempotency"))
    .map(call => call.args[1]);
  assert.deepEqual(allKeys.slice(2, 4), firstKeys.slice(0, 2));
});

test("bulk attendance deletion by exact class and date enumerates and journals every row", async () => {
  const first = { id: "attendance-bulk-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" };
  const second = { id: "attendance-bulk-2", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "absent" };
  const rows = {
    bulk: [{ row_id: first.id }, { row_id: second.id }],
    ["sa_attendance:" + first.id]: { row_json: JSON.stringify(first), row_revision: 1, is_deleted: 0 },
    ["sa_attendance:" + second.id]: { row_json: JSON.stringify(second), row_revision: 1, is_deleted: 0 }
  };
  const env = writableEnv(null, rows);
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_attendance?class_id=eq.class-1&date=eq.2026-12-03",
    { method: "DELETE" }
  ), env, manager, origin);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), []);
  assert.equal(env.calls.filter(call => call.batch === 3).length, 2);
});


test("manager can create a student only with an existing class reference", async () => {
  const rows = {
    "sa_classes:class-1": { row_json: JSON.stringify({ id: "class-1" }), is_deleted: 0 }
  };
  const env = writableEnv(null, rows);
  const row = { id: "student-new-1", first_name: "علی", last_name: "رضایی", code: "STU-NEW-1", class_id: "class-1" };
  const result = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_students", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(row)
  }), env, manager, origin);
  assert.equal(result.status, 200);
  assert.equal((await result.json())[0].code, row.code);
});

test("teacher cannot create or change class/student master data", async () => {
  const env = writableEnv();
  const result = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_students", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "student-t1", first_name: "Test", last_name: "Teacher", code: "T-1" })
  }), env, actor, origin);
  assert.equal(result.status, 403);
  assert.match(await result.text(), /manager_role_required/);
  assert.equal(env.calls.some(call => call.batch === 3), false);
});

test("class deletion is restricted while students reference that class", async () => {
  const existing = { row_json: JSON.stringify({ id: "class-1", label: "اول الف", grade: "1", section: "الف" }), row_revision: 2, is_deleted: 0 };
  const env = writableEnv(existing, { "child:sa_students": { row_id: "student-1" } });
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_classes?id=eq.class-1", { method: "DELETE" }
  ), env, manager, origin);
  assert.equal(result.status, 409);
  assert.match(await result.text(), /source_fk_restrict:sa_students/);
  assert.equal(env.calls.some(call => call.batch === 3), false);
});


test("student update by its source-unique code resolves one row and uses the same guarded PATCH path", async () => {
  const student = { id: "student-1", first_name: "علی", last_name: "رضایی", code: "STU-001", class_id: "class-1", created_at: "2026-12-01T10:00:00.000Z" };
  const rows = {
    bulk: [{ row_id: student.id }],
    ["sa_students:" + student.id]: { row_json: JSON.stringify(student), row_revision: 3, is_deleted: 0 },
    "sa_classes:class-1": { row_json: JSON.stringify({ id: "class-1" }), is_deleted: 0 }
  };
  const env = writableEnv(null, rows);
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_students?code=eq.STU-001",
    { method: "PATCH", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
      body: JSON.stringify({ last_name: "احمدی" }) }
  ), env, manager, origin);
  assert.equal(result.status, 200, await result.clone().text());
  const returned = await result.json();
  assert.equal(returned.length, 1);
  assert.equal(returned[0].id, student.id);
  assert.equal(returned[0].last_name, "احمدی");
  assert.ok(env.calls.some(call => call.batch === 3));
});


test("teacher finance insert is pending and manager alone can approve or delete it", async () => {
  const row = {
    id: "finance-teacher-1", student_id: "student-1", class_id: "class-1",
    date: "2026-12-03", amount: 125000, topic: "شهریه", notes: "",
    created_by: "teacher", created_role: "teacher", status: "pending",
    approved_by: null, approved_at: null, approval_text: null
  };
  const teacherEnv = writableEnv();
  const inserted = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_finance", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(row)
  }), teacherEnv, actor, origin);
  assert.equal(inserted.status, 200, await inserted.clone().text());
  assert.equal((await inserted.json())[0].status, "pending");
  const existing = { row_json: JSON.stringify(row), row_revision: 1, is_deleted: 0 };
  const teacherUpdate = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_finance?id=eq.finance-teacher-1",
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "approved" }) }
  ), writableEnv(existing), actor, origin);
  assert.equal(teacherUpdate.status, 403);
  assert.match(await teacherUpdate.text(), /finance_update_delete_manager_only/);
  const managerUpdate = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_finance?id=eq.finance-teacher-1",
    { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "approved", approved_by: "مدیر", approved_at: "2026-12-03", approval_text: "تأیید شد" }) }
  ), writableEnv(existing), manager, origin);
  assert.equal(managerUpdate.status, 200, await managerUpdate.clone().text());
});


test("student delete is blocked until the award-certificate cleanup function is reproduced", async () => {
  const env = writableEnv({ row_json: JSON.stringify({
    id: "student-1", first_name: "علی", last_name: "رضایی", code: "STU-001"
  }), row_revision: 1, is_deleted: 0 });
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_students?id=eq.student-1", { method: "DELETE" }
  ), env, manager, origin);
  assert.equal(result.status, 501);
  assert.match(await result.text(), /student_delete_requires_award_certificate_edge_function_parity/);
  assert.equal(env.calls.some(call => call.batch === 3), false);
});


test("source UUID defaults generate deterministic IDs for class homework and feedback inserts", async () => {
  const parentId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const parent = { id: parentId, class_id: "class-1", title: "تمرین", items: ["۱"] };
  const env = writableEnv(null, {
    ["sa_class_homework:" + parentId]: { row_json: JSON.stringify(parent), is_deleted: 0 }
  });
  const homework = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_class_homework", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify({
      class_id: "class-1", class_name: "اول الف", title: "تمرین", items: ["۱"],
      assigned_by: "مدیر", assigned_username: "manager", due_date: "2026-12-04"
    })
  }), env, manager, origin);
  assert.equal(homework.status, 200, await homework.clone().text());
  const homeworkRow = (await homework.json())[0];
  assert.match(homeworkRow.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(homeworkRow.active, true);
  const homeworkRetry = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_class_homework", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify({
      class_id: "class-1", class_name: "اول الف", title: "تمرین", items: ["۱"],
      assigned_by: "مدیر", assigned_username: "manager", due_date: "2026-12-04"
    })
  }), env, manager, origin);
  assert.equal(homeworkRetry.status, 200);
  assert.equal((await homeworkRetry.json())[0].id, homeworkRow.id);
  const feedback = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_class_homework_feedback", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify({ task_id: parentId, class_id: "class-1", student_id: "student-1", status: "done" })
  }), env, manager, origin);
  assert.equal(feedback.status, 200, await feedback.clone().text());
  assert.match((await feedback.json())[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

test("classwide homework task upsert uses guidance_id and source-generated UUID", async () => {
  const parentId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const guidanceId = "classwide-" + parentId + "-student-1";
  const env = writableEnv(null, {
    ["sa_class_homework:" + parentId]: {
      row_json: JSON.stringify({ id: parentId, class_id: "class-1" }), is_deleted: 0
    }
  });
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_homework_tasks?on_conflict=guidance_id",
    { method: "POST", headers: { "Content-Type": "application/json",
      "Prefer": "resolution=merge-duplicates,return=representation", "Idempotency-Key": "classwide-task-idempotency-0001" },
      body: JSON.stringify({
        guidance_id: guidanceId, student_id: "student-1", class_id: "class-1",
        source_type: "classwide", source_id: parentId, subject: "تمرین",
        homework: "۱\n۲", assigned_by: "مدیر", assigned_role: "admin",
        assigned_at: "2026-12-03T10:00:00.000Z", due_date: "2026-12-04", active: true
      }) }
  ), env, manager, origin);
  assert.equal(result.status, 200, await result.clone().text());
  const row = (await result.json())[0];
  assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(row.guidance_id, guidanceId);
  assert.equal(row.source_type, "classwide");
  const retry = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_homework_tasks?on_conflict=guidance_id",
    { method: "POST", headers: { "Content-Type": "application/json",
      "Prefer": "resolution=merge-duplicates,return=representation", "Idempotency-Key": "classwide-task-idempotency-0001" },
      body: JSON.stringify({
        guidance_id: guidanceId, student_id: "student-1", class_id: "class-1",
        source_type: "classwide", source_id: parentId, subject: "تمرین",
        homework: "۱\\n۲", assigned_by: "مدیر", assigned_role: "admin",
        assigned_at: "2026-12-03T10:00:00.000Z", due_date: "2026-12-04", active: true
      }) }
  ), env, manager, origin);
  assert.equal(retry.status, 200);
  assert.equal((await retry.json())[0].id, row.id);
});

test("classwide homework tasks can be archived by source_id as a bounded replayable PATCH", async () => {
  const parentId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const taskId = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const task = {
    id: taskId, guidance_id: "classwide-" + parentId + "-student-1",
    student_id: "student-1", class_id: "class-1", source_type: "classwide",
    source_id: parentId, homework: "تمرین", assigned_at: "2026-12-03T10:00:00.000Z",
    due_date: "2026-12-04", active: true, created_at: "2026-12-03T10:00:00.000Z",
    updated_at: "2026-12-03T10:00:00.000Z"
  };
  const rows = {
    bulk: [{ row_id: taskId }],
    ["sa_homework_tasks:" + taskId]: { row_json: JSON.stringify(task), row_revision: 1, is_deleted: 0 },
    ["sa_class_homework:" + parentId]: { row_json: JSON.stringify({ id: parentId, class_id: "class-1" }), is_deleted: 0 }
  };
  const env = writableEnv(null, rows);
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_homework_tasks?source_type=eq.classwide&source_id=eq." + parentId,
    { method: "PATCH", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
      body: JSON.stringify({ active: false, completed_at: "2026-12-03T11:00:00.000Z", completed_by: "مدیر", completed_role: "admin", updated_at: "2026-12-03T11:00:00.000Z" }) }
  ), env, manager, origin);
  assert.equal(result.status, 200, await result.clone().text());
  const returned = await result.json();
  assert.equal(returned.length, 1);
  assert.equal(returned[0].active, false);
});


test("weekly schedule upsert accepts the exact class_id,owner conflict target", async () => {
  const env = writableEnv();
  const result = await handlePostgrestMutation(new Request(
    "https://worker.invalid/rest/v1/sa_weekly_schedules?on_conflict=class_id,owner",
    { method: "POST", headers: { "Content-Type": "application/json",
      "Prefer": "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({ id: "weekly-1", class_id: "class-1", owner: "teacher",
        owner_name: "معلم", slots: { "شنبه_1": "ریاضی" } }) }
  ), env, actor, origin);
  assert.equal(result.status, 200, await result.clone().text());
  const row = (await result.json())[0];
  assert.equal(row.id, "weekly-1");
  assert.deepEqual(row.slots, { "شنبه_1": "ریاضی" });
});

test("scores and competencies support bounded student-scoped bulk deletion", async () => {
  for (const table of ["sa_scores","sa_competencies"]) {
    const rowId = table + "-1";
    const original = table === "sa_scores"
      ? { id: rowId, student_id: "student-1", subject: "ریاضی", score: 18 }
      : { id: rowId, student_id: "student-1", name: "خواندن", level: "خوب" };
    const env = writableEnv(null, {
      bulk: [{ row_id: rowId }],
      [table + ":" + rowId]: { row_json: JSON.stringify(original), row_revision: 1, is_deleted: 0 }
    });
    const result = await handlePostgrestMutation(new Request(
      "https://worker.invalid/rest/v1/" + table + "?student_id=eq.student-1", { method: "DELETE" }
    ), env, actor, origin);
    assert.equal(result.status, 200, table + ": " + await result.clone().text());
    assert.deepEqual(await result.json(), []);
    assert.equal(env.calls.filter(call => call.batch === 3).length, 1, table);
  }
});


test("individual homework feedback inserts generate source UUIDs and verify the referenced task", async () => {
  const taskId = "1a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
  const env = writableEnv(null, {
    ["sa_homework_tasks:" + taskId]: {
      row_json: JSON.stringify({ id: taskId, student_id: "student-1", class_id: "class-1" }), is_deleted: 0
    }
  });
  const result = await handlePostgrestMutation(new Request("https://worker.invalid/rest/v1/sa_homework_feedback", {
    method: "POST", headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify({ task_id: taskId, student_id: "student-1", class_id: "class-1", status: "done" })
  }), env, manager, origin);
  assert.equal(result.status, 200, await result.clone().text());
  const row = (await result.json())[0];
  assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(row.comment, "");
  assert.equal(row.next_step, "");
});
