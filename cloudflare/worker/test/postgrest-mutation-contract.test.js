import test from "node:test";
import assert from "node:assert/strict";
import { buildPostgrestMutationPlan, getPostgrestMutationBlockReason } from "../src/postgrest-mutation-contract.js";

const url = (table, query = "") => new URL("https://worker.test/rest/v1/" + table + query);

test("mutation plans are validated but never marked executable", () => {
  const plan = buildPostgrestMutationPlan({
    method: "POST",
    url: url("sa_attendance"),
    body: { id: "attendance-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" }
  });
  assert.equal(plan.table, "sa_attendance");
  assert.equal(plan.method, "POST");
  assert.equal(plan.accepted_for_execution, false);
  assert.equal(plan.reason, "source_crud_parity_and_failback_acceptance_required");
});

test("insert requires an explicit string primary key and known columns", () => {
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: { student_id: "student-1" }
  }), /string_primary_key_required/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: { id: "x", unexpected: true }
  }), /unknown_or_forbidden_mutation_column/);
});

test("updates and deletes require positive filters and cannot change primary keys", () => {
  assert.throws(() => buildPostgrestMutationPlan({
    method: "PATCH", url: url("sa_attendance"), body: { status: "absent" }
  }), /update_requires_primary_key_or_supported_filter/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "PATCH", url: url("sa_attendance", "?id=eq.a1"), body: { id: "a2", status: "absent" }
  }), /primary_key_update_forbidden/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "DELETE", url: url("sa_attendance", "?status=eq.absent"), body: null
  }), /delete_requires_primary_key_or_supported_bulk_filter/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "PATCH", url: url("sa_attendance", "?class_id=eq.class-1"), body: { status: "absent" }
  }), /update_requires_primary_key_or_supported_filter/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "DELETE", url: url("sa_attendance", "?id=in.(" + Array.from({ length: 101 }, (_, i) => "a" + i).join(",") + ")"), body: null
  }), /too_many_primary_keys/);
});

test("credentials, token fields and noncanonical or special workflow tables stay blocked", () => {
  assert.throws(() => buildPostgrestMutationPlan({
    method: "PATCH", url: url("sa_users", "?id=eq.u1"), body: { full_name: "New" }
  }), /account_credentials_are_managed_by_auth_sync/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: { id: "x", access_token: "secret" }
  }), /unknown_or_forbidden_mutation_column/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_student_guidance"), body: { id: "x", homework: "task" }
  }), /guidance_homework_trigger_parity_not_implemented/);
  assert.equal(getPostgrestMutationBlockReason("sa_parent_contacts"), "not_a_live_supabase_relation");
  assert.equal(getPostgrestMutationBlockReason("unreviewed_table"), "table_not_allowlisted");
});

test("actual serialized body size and duplicate or malformed insert IDs are rejected", () => {
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: { id: "x", notes: "a".repeat(51 * 1024) }
  }), /mutation_payload_too_large/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: [{ id: "same" }, { id: "same" }]
  }), /duplicate_primary_key_in_batch/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: { id: "   " }
  }), /string_primary_key_required/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), body: { id: "x".repeat(257) }
  }), /string_primary_key_required/);
});

test("payload size, record count, content type and method are bounded", () => {
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), contentLength: 51201, body: { id: "x" }
  }), /mutation_payload_too_large/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"), contentType: "text/plain", body: { id: "x" }
  }), /json_content_type_required/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "PUT", url: url("sa_attendance"), body: { id: "x" }
  }), /unsupported_mutation_method/);
  assert.throws(() => buildPostgrestMutationPlan({
    method: "POST", url: url("sa_attendance"),
    body: Array.from({ length: 101 }, (_, i) => ({ id: "a" + i }))
  }), /invalid_mutation_record_count/);
});
