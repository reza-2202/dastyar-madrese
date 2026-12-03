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

test("multi-row mutations are rejected to prevent partial commits", async () => {
  const env = envWithState({ authority_mode: "backup_active", baseline_complete: 1 });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify([
      { id: "attendance-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" },
      { id: "attendance-2", student_id: "student-2", class_id: "class-1", date: "2026-12-03", status: "absent" }
    ])
  });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 400);
  assert.match(await result.text(), /single_record_mutation_required/);
  assert.equal(env.calls.length, 0);
});

test("delete without a single exact primary-key filter is rejected", async () => {
  const env = envWithState({ authority_mode: "backup_active", baseline_complete: 1 });
  const request = new Request("https://worker.invalid/rest/v1/sa_attendance?class_id=eq.class-1", { method: "DELETE" });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 400);
  assert.match(await result.text(), /delete_requires_primary_key_filter/);
  assert.equal(env.calls.length, 0);
});

test("unsupported resources remain fail-closed instead of bypassing source workflows", async () => {
  const env = envWithState({ authority_mode: "backup_active", baseline_complete: 1 });
  const request = new Request("https://worker.invalid/rest/v1/sa_students", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "student-1", class_id: "class-1", first_name: "Test" })
  });
  const result = await handlePostgrestMutation(request, env, actor, origin);
  assert.equal(result.status, 501);
  assert.match(await result.text(), /student_master_data_requires_source_constraints_and_manager_workflow/);
  assert.equal(env.calls.length, 0);
});


function writableEnv(existing = null) {
  const calls = [];
  return {
    calls,
    DB: {
      prepare(sql) {
        const statement = { sql, args: [], bind(...args) { this.args = args; return this; } };
        statement.first = async () => {
          calls.push({ sql, args: statement.args });
          if (sql.includes("school_mutation_idempotency")) return null;
          if (sql.includes("school_migration_state")) return { authority_mode: "backup_active", baseline_complete: 1, authority_epoch: 7 };
          if (sql.includes("school_api_schema_registry")) return { enabled: 1 };
          if (sql.includes("table_name='sa_students'")) return { row_json: JSON.stringify({ id: "student-1", class_id: "class-1" }), is_deleted: 0 };
          if (sql.includes("table_name='sa_classes'")) return { row_json: JSON.stringify({ id: "class-1" }), is_deleted: 0 };
          if (sql.includes("FROM school_rows")) return existing;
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
