import { PWA_API_SCHEMA } from "./live-api-schema.js";
import { parsePostgrestReadRequest } from "./postgrest-query.js";

const BLOCKED_TABLES = new Map([
  ["sa_users", "account_credentials_are_managed_by_auth_sync"],
  ["sa_documents", "storage_metadata_requires_storage_parity"],
  ["sa_messages", "message_visibility_and_read_state_require_rpc_parity"],
  ["sa_student_guidance", "guidance_homework_trigger_parity_not_implemented"],
  ["sa_achievements", "manager_teacher_rpc_rules_not_implemented"],
  ["sa_parent_contacts", "not_a_live_supabase_relation"],
]);
const MAX_BODY_BYTES = 50 * 1024;
const MAX_ROWS = 100;
const DATABASE_UUID_DEFAULT_TABLES = new Set([
  "sa_class_homework", "sa_class_homework_feedback", "sa_homework_feedback", "sa_homework_tasks"
]);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function fail(reason) {
  const error = new TypeError(reason);
  error.code = "invalid_postgrest_mutation";
  throw error;
}

function allowedColumns(table) {
  const schema = PWA_API_SCHEMA[table];
  if (!schema) return null;
  return new Set(schema.columns.filter(column => !(schema.excludedColumns || []).includes(column)));
}

/**
 * Parses and validates a mutation plan for the authenticated PostgREST writer.
 * The plan alone grants no permission: the HTTP handler must still pass the
 * per-table authorization, source-compatible validation, reference checks,
 * backup-authority gate, and journaled D1 commit before accepting a write.
 */
export function buildPostgrestMutationPlan({ method, url, body, contentLength = null, contentType = "application/json" }) {
  const verb = String(method || "").toUpperCase();
  if (!["POST", "PATCH", "DELETE"].includes(verb)) return fail("unsupported_mutation_method");
  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") return fail("json_content_type_required");
  if (contentLength !== null && (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > MAX_BODY_BYTES)) {
    return fail("mutation_payload_too_large");
  }
  const parsed = parsePostgrestReadRequest(url, { allowMutationParams: true });
  const table = parsed.table;
  if (BLOCKED_TABLES.has(table)) return fail(BLOCKED_TABLES.get(table));
  const columns = allowedColumns(table);
  if (!columns) return fail("table_not_allowlisted");
  const primaryKeyFilter = parsed.filters.find(filter =>
    filter.column === "id" && ["eq", "in"].includes(filter.operator));
  const exactFilter = column => parsed.filters.find(filter => filter.column === column && filter.operator === "eq");
  const attendanceComposite = table === "sa_attendance" && parsed.filters.length === 3 &&
    exactFilter("class_id") && exactFilter("date") && exactFilter("student_id");
  const studentCodeFilter = table === "sa_students" && parsed.filters.length === 1 && exactFilter("code");
  const supportedBulkDelete = verb === "DELETE" && (
    (table === "sa_attendance" && parsed.filters.length === 2 && exactFilter("class_id") && exactFilter("date")) ||
    attendanceComposite || studentCodeFilter ||
    (["sa_scores","sa_competencies"].includes(table) && parsed.filters.length === 1 && exactFilter("student_id"))
  );
  const classwideTaskFilter = table === "sa_homework_tasks" && parsed.filters.length === 2 &&
    exactFilter("source_type")?.value === "classwide" && exactFilter("source_id");
  const supportedBulkPatch = verb === "PATCH" && (attendanceComposite || studentCodeFilter || classwideTaskFilter);
  if (verb === "DELETE" && !primaryKeyFilter && !supportedBulkDelete) return fail("delete_requires_primary_key_or_supported_bulk_filter");
  if (verb === "PATCH" && !primaryKeyFilter && !supportedBulkPatch) return fail("update_requires_primary_key_or_supported_filter");
  if (primaryKeyFilter?.operator === "in" && primaryKeyFilter.value.length > MAX_ROWS) {
    return fail("too_many_primary_keys");
  }
  if (verb === "POST" && parsed.filters.length) return fail("insert_does_not_accept_filters");

  const records = verb === "DELETE" ? [] : (Array.isArray(body) ? body : [body]);
  if (verb !== "DELETE" && (!records.length || records.length > MAX_ROWS)) return fail("invalid_mutation_record_count");
  if (verb !== "DELETE") {
    let serialized;
    try { serialized = JSON.stringify(records); } catch { return fail("invalid_mutation_body"); }
    if (new TextEncoder().encode(serialized).byteLength > MAX_BODY_BYTES) return fail("mutation_payload_too_large");
  }
  const insertIds = new Set();
  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record)) return fail("mutation_record_must_be_object");
    const keys = Object.keys(record);
    if (!keys.length || keys.some(key => !IDENTIFIER.test(key) || !columns.has(key))) return fail("unknown_or_forbidden_mutation_column");
    if (keys.some(key => /password|token|secret|credential|service_role|api_key/i.test(key))) return fail("sensitive_mutation_field");
    if (verb === "PATCH" && Object.prototype.hasOwnProperty.call(record, "id")) return fail("primary_key_update_forbidden");
    if (verb === "POST") {
      if (record.id === undefined && DATABASE_UUID_DEFAULT_TABLES.has(table)) {
        if (table === "sa_homework_tasks" && url.searchParams.get("on_conflict") !== "guidance_id") {
          return fail("homework_task_upsert_requires_guidance_conflict_target");
        }
      } else {
        if (typeof record.id !== "string" || !record.id.trim() || record.id.length > 256) return fail("string_primary_key_required");
        if (insertIds.has(record.id)) return fail("duplicate_primary_key_in_batch");
        insertIds.add(record.id);
      }
    }
  }
  return Object.freeze({
    accepted_for_execution: false,
    reason: "source_crud_parity_and_failback_acceptance_required",
    method: verb,
    table,
    filters: parsed.filters,
    records,
    max_body_bytes: MAX_BODY_BYTES,
    max_records: MAX_ROWS
  });
}

export function getPostgrestMutationBlockReason(table) {
  if (BLOCKED_TABLES.has(table)) return BLOCKED_TABLES.get(table);
  return PWA_API_SCHEMA[table] ? "source_crud_parity_and_failback_acceptance_required" : "table_not_allowlisted";
}
