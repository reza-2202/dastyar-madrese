import { buildPostgrestMutationPlan, getPostgrestMutationBlockReason } from "./postgrest-mutation-contract.js";
import { authorizeBackupMutation } from "./postgrest-write-authorization.js";
import { commitJournaledBackupMutation } from "./postgrest-write-store.js";
import { json } from "./replication-ingest.js";
import { prepareSourceCompatibleRow } from "./postgrest-source-validation.js";

const MAX_BODY_BYTES = 50 * 1024;

async function readBody(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { error: "mutation_payload_too_large", status: 413 };
  if (!request.body) return { raw: "" };
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return { error: "mutation_payload_too_large", status: 413 };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { raw: new TextDecoder().decode(bytes) };
}

async function defaultIdempotencyKey(actor, method, url, raw) {
  const source = [actor.userId, method, url, raw].join("\n");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return "auto-" + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fail(error, status, origin) {
  return json({ ok: false, error }, status, origin);
}
async function findLiveRow(DB, table, rowId) {
  return DB.prepare(
    "SELECT row_id,row_json,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
  ).bind(table, String(rowId)).first();
}
async function hasLiveChild(DB, table, jsonField, parentId) {
  const row = await DB.prepare(`
    SELECT row_id FROM school_rows
    WHERE table_name=? AND is_deleted=0
      AND json_extract(row_json, ?) = ? LIMIT 1
  `).bind(table, "$." + jsonField, String(parentId)).first();
  return !!row;
}
async function validateSourceReferences(DB, table, operation, row) {
  if (operation === "delete") {
    if (table === "sa_class_homework" &&
        await hasLiveChild(DB, "sa_class_homework_feedback", "task_id", row.id)) {
      return "source_fk_restrict:sa_class_homework_feedback";
    }
    return null;
  }
  if (table === "sa_class_homework_feedback" || table === "sa_homework_feedback") {
    const parentTable = table === "sa_class_homework_feedback" ? "sa_class_homework" : "sa_homework_tasks";
    const parent = await findLiveRow(DB, parentTable, row.task_id);
    if (!parent || Number(parent.is_deleted) === 1) return "source_fk_violation:task_id";
    let parentRow;
    try { parentRow = JSON.parse(parent.row_json); } catch { return "stored_parent_row_invalid"; }
    if (String(parentRow.class_id) !== String(row.class_id)) return "source_fk_scope_mismatch:class_id";
    if (table === "sa_homework_feedback" && String(parentRow.student_id) !== String(row.student_id)) {
      return "source_fk_scope_mismatch:student_id";
    }
  }
  return null;
}

export async function handlePostgrestMutation(request, env, actor, origin = "") {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const bodyResult = await readBody(request);
  if (bodyResult.error) return fail(bodyResult.error, bodyResult.status, origin);

  let body = null;
  if (method !== "DELETE") {
    try { body = JSON.parse(bodyResult.raw); }
    catch { return fail("invalid_json_body", 400, origin); }
  }

  let plan;
  try {
    plan = buildPostgrestMutationPlan({
      method, url, body, contentLength: new TextEncoder().encode(bodyResult.raw).byteLength,
      contentType: request.headers.get("Content-Type") || "application/json"
    });
  } catch (error) {
    const reason = error?.message || "invalid_postgrest_mutation";
    const table = url.pathname.split("/").pop() || "";
    const blockedReason = getPostgrestMutationBlockReason(table);
    if (blockedReason !== "source_crud_parity_and_failback_acceptance_required" &&
        blockedReason !== "table_not_allowlisted") return fail(blockedReason, 501, origin);
    return fail(reason, reason.includes("payload_too_large") ? 413 : 400, origin);
  }

  // This stage deliberately executes one row per request. It avoids partial
  // success for multi-row PATCH/DELETE while the source RPC/trigger parity is
  // being completed. The PWA can retry each row with a stable idempotency key.
  if (method !== "POST" && (plan.filters.length !== 1 ||
      plan.filters[0].column !== "id" || plan.filters[0].operator !== "eq" ||
      typeof plan.filters[0].value !== "string" || !plan.filters[0].value)) {
    return fail("single_primary_key_filter_required", 400, origin);
  }
  if (method !== "DELETE" && plan.records.length !== 1) {
    return fail("single_record_mutation_required", 400, origin);
  }

  const blocked = getPostgrestMutationBlockReason(plan.table);
  if (blocked !== "source_crud_parity_and_failback_acceptance_required" &&
      blocked !== "table_not_allowlisted") {
    return fail(blocked, 501, origin);
  }
  if (blocked === "table_not_allowlisted") return fail(blocked, 404, origin);

  const state = await env.DB.prepare(
    "SELECT authority_mode,baseline_complete FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "backup_active" || Number(state.baseline_complete) !== 1) {
    return fail("standby_api_not_write_authority_or_baseline_incomplete", 503, origin);
  }
  const registry = await env.DB.prepare(
    "SELECT enabled FROM school_api_schema_registry WHERE table_name=?"
  ).bind(plan.table).first();
  if (!registry || Number(registry.enabled) !== 1) return fail("api_resource_disabled", 503, origin);

  const record = method === "DELETE" ? null : plan.records[0];
  const rowId = method === "POST" ? record.id : plan.filters[0].value;
  const operation = method === "POST"
    ? (request.headers.get("Prefer") || "").includes("resolution=merge-duplicates") ? "upsert" : "insert"
    : method === "PATCH" ? "update" : "delete";
  const conflictTarget = operation === "upsert" ? url.searchParams.get("on_conflict") : null;
  if (operation === "upsert" && !["guidance_id", "class_id,owner"].includes(conflictTarget || "")) {
    return fail("unsupported_conflict_target", 400, origin);
  }

  const authorization = await authorizeBackupMutation({
    DB: env.DB, table: plan.table, rowId: method === "POST" && operation === "upsert" ? null : rowId,
    operation, payload: record, actor
  });
  if (!authorization.ok) return fail(authorization.error, authorization.status, origin);

  let writePayload = record;
  let existingForDelete = null;
  if (operation === "delete") {
    const stored = await env.DB.prepare(
      "SELECT row_json,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
    ).bind(plan.table, rowId).first();
    if (!stored || Number(stored.is_deleted) === 1) return fail("row_not_found", 404, origin);
    try { existingForDelete = JSON.parse(stored.row_json); } catch { return fail("stored_row_json_invalid", 500, origin); }
  }
  if (operation !== "delete") {
    let existing = null;
    if (operation === "update") {
      const stored = await env.DB.prepare(
        "SELECT row_json,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
      ).bind(plan.table, rowId).first();
      if (!stored || Number(stored.is_deleted) === 1) return fail("row_not_found", 404, origin);
      try { existing = JSON.parse(stored.row_json); } catch { return fail("stored_row_json_invalid", 500, origin); }
    } else if (operation === "upsert" && conflictTarget === "class_id,owner") {
      const stored = await env.DB.prepare(`
        SELECT row_json,is_deleted FROM school_rows
        WHERE table_name=? AND is_deleted=0
          AND json_extract(row_json,'$.class_id')=?
          AND json_extract(row_json,'$.owner')=? LIMIT 1
      `).bind(plan.table, String(record.class_id), String(record.owner)).first();
      if (stored) {
        try { existing = JSON.parse(stored.row_json); } catch { return fail("stored_row_json_invalid", 500, origin); }
      }
    }
    const validated = prepareSourceCompatibleRow(plan.table, record, existing);
    if (!validated.ok) return fail(validated.error, 400, origin);
    writePayload = validated.row;
  }
  const referenceError = await validateSourceReferences(env.DB, plan.table, operation,
    operation === "delete" ? existingForDelete : writePayload);
  if (referenceError) return fail(referenceError, 409, origin);

  const suppliedKey = request.headers.get("Idempotency-Key") || request.headers.get("X-Idempotency-Key");
  const idempotencyKey = suppliedKey || await defaultIdempotencyKey(actor, method, url.href, bodyResult.raw);
  const committed = await commitJournaledBackupMutation({
    DB: env.DB, table: plan.table, rowId, operation, payload: writePayload, actor,
    conflictTarget, idempotencyKey
  });
  if (!committed.ok) return fail(committed.error || "backup_mutation_failed", committed.status || 500, origin);

  const wantsRepresentation = (request.headers.get("Prefer") || "").includes("return=representation");
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Preference-Applied": wantsRepresentation ? "return=representation" : "return=minimal",
    "Vary": "Origin"
  });
  if (origin === "https://reza-2202.github.io") headers.set("Access-Control-Allow-Origin", origin);
  const rows = wantsRepresentation && committed.row ? [committed.row] : [];
  return new Response(JSON.stringify(rows), { status: 200, headers });
}
