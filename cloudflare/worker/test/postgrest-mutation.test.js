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
