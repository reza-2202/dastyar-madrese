import { buildPostgrestMutationPlan, getPostgrestMutationBlockReason } from "./postgrest-mutation-contract.js";
import { authorizeBackupMutation } from "./postgrest-write-authorization.js";
import { commitJournaledBackupMutation, readJournaledBackupMutationReplay } from "./postgrest-write-store.js";
import { json } from "./replication-ingest.js";
import { prepareSourceCompatibleRow } from "./postgrest-source-validation.js";
import { POSTGREST_CRUD_CAPABILITIES } from "./postgrest-crud-capabilities.js";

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
async function deterministicUuidFromSeed(seed) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(seed))));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return hex.slice(0,8) + "-" + hex.slice(8,12) + "-" + hex.slice(12,16) + "-" +
    hex.slice(16,20) + "-" + hex.slice(20);
}
async function executeReplayableBatch(request, env, actor, origin, plan, rowIds = null) {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const wantsRepresentation = (request.headers.get("Prefer") || "").includes("return=representation");
  const baseKey = request.headers.get("Idempotency-Key") ||
    request.headers.get("X-Idempotency-Key") ||
    await defaultIdempotencyKey(actor, method, url.href, JSON.stringify(plan.records));
  const jobs = method === "POST"
    ? plan.records.map((record, index) => ({ index, record, rowId: null }))
    : (rowIds || []).map((rowId, index) => ({
        index, rowId: String(rowId), record: method === "PATCH" ? plan.records[0] : null
      }));
  if (!jobs.length) return json({ ok: true, rows: [] }, 200, origin);
  const returned = [];
  for (const job of jobs) {
    const target = new URL(url.origin + url.pathname);
    if (method !== "POST") target.searchParams.set("id", "eq." + job.rowId);
    else for (const [key,value] of url.searchParams.entries()) target.searchParams.append(key,value);
    const headers = new Headers(request.headers);
    const body = method === "DELETE" ? undefined : JSON.stringify(job.record);
    const rowKey = await defaultIdempotencyKey(
      actor, method, target.href + "#batch:" + job.index + ":" + baseKey, ""
    );
    headers.set("Idempotency-Key", rowKey);
    const subRequest = new Request(target.href, { method, headers, body });
    const result = await handlePostgrestMutation(subRequest, env, actor, origin);
    if (!result.ok) {
      let detail = {};
      try { detail = await result.clone().json(); } catch {}
      return json({
        ok: false, error: detail.error || "batch_item_failed",
        failed_index: job.index, completed_count: job.index,
        replayable: true, partial_commit_possible: job.index > 0
      }, result.status, origin);
    }
    if (wantsRepresentation && method !== "DELETE") {
      try {
        const rows = await result.json();
        if (Array.isArray(rows)) returned.push(...rows);
      } catch {}
    }
  }
  return json(wantsRepresentation && method !== "DELETE" ? returned : [], 200, origin);
}

async function resolveBulkDeleteIds(DB, table, filters) {
  let sql = "SELECT row_id FROM school_rows WHERE table_name=? AND is_deleted=0";
  const args = [table];
  const exact = column => filters.find(filter => filter.column === column && filter.operator === "eq");
  if (filters.length === 1 && exact("id") && typeof exact("id").value === "string") return [exact("id").value];
  if (filters.length === 1 && filters[0].column === "id" && filters[0].operator === "in") return filters[0].value;
  if (table === "sa_students" && filters.length === 1 && exact("code")) {
    sql += " AND json_extract(row_json,'$.code')=?";
    args.push(String(exact("code").value));
  } else if (table === "sa_attendance" && filters.length === 3 && exact("class_id") && exact("date") && exact("student_id")) {
    sql += " AND json_extract(row_json,'$.class_id')=? AND json_extract(row_json,'$.date')=? AND json_extract(row_json,'$.student_id')=?";
    args.push(String(exact("class_id").value), String(exact("date").value), String(exact("student_id").value));
  } else if (table === "sa_attendance" && filters.length === 2 && exact("class_id") && exact("date")) {
    sql += " AND json_extract(row_json,'$.class_id')=? AND json_extract(row_json,'$.date')=?";
    args.push(String(exact("class_id").value), String(exact("date").value));
  } else if (table === "sa_homework_tasks" && filters.length === 2 &&
      exact("source_type")?.value === "classwide" && exact("source_id")) {
    sql += " AND json_extract(row_json,'$.source_type')='classwide' AND json_extract(row_json,'$.source_id')=?";
    args.push(String(exact("source_id").value));
  } else if (["sa_scores","sa_competencies"].includes(table) && filters.length === 1 && exact("student_id")) {
    sql += " AND json_extract(row_json,'$.student_id')=?";
    args.push(String(exact("student_id").value));
  } else return null;
  const found = await DB.prepare(sql + " LIMIT 101").bind(...args).all();
  const rows = Array.isArray(found?.results) ? found.results : [];
  if (rows.length > 100) return { error: "too_many_rows_for_safe_bulk_delete" };
  return rows.map(row => row.row_id);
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
    if (table === "sa_classes" &&
        await hasLiveChild(DB, "sa_students", "class_id", row.id)) {
      return "source_fk_restrict:sa_students";
    }
    if (table === "sa_class_homework" &&
        await hasLiveChild(DB, "sa_homework_tasks", "source_id", row.id)) {
      return "source_fk_restrict:sa_homework_tasks";
    }
    return null;
  }
  if (table === "sa_students" && row.class_id) {
    const parentClass = await findLiveRow(DB, "sa_classes", row.class_id);
    if (!parentClass || Number(parentClass.is_deleted) === 1) return "source_fk_violation:class_id";
  }
  if (table === "sa_homework_tasks" && row.source_type === "classwide") {
    const parent = await findLiveRow(DB, "sa_class_homework", row.source_id);
    if (!parent || Number(parent.is_deleted) === 1) return "source_fk_violation:source_id";
    let parentRow;
    try { parentRow = JSON.parse(parent.row_json); } catch { return "stored_parent_row_invalid"; }
    if (String(parentRow.class_id) !== String(row.class_id)) return "source_fk_scope_mismatch:class_id";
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
  if (method === "DELETE" && url.pathname === "/rest/v1/sa_students") {
    return fail("student_delete_requires_award_certificate_edge_function_parity", 501, origin);
  }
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

  // Multi-row requests are processed as individually journaled, deterministic
  // idempotent operations. A partial response identifies the first failed row;
  // retrying the original request safely replays committed rows and continues.
  if (method === "POST" && plan.records.length > 1) {
    return executeReplayableBatch(request, env, actor, origin, plan);
  }
  if (method === "PATCH" && plan.filters.length === 1 &&
      plan.filters[0].column === "id" && plan.filters[0].operator === "in") {
    return executeReplayableBatch(request, env, actor, plan, plan.filters[0].value);
  }
  if (method === "PATCH" && !(plan.filters.length === 1 &&
      plan.filters[0].column === "id" && ["eq","in"].includes(plan.filters[0].operator))) {
    const ids = await resolveBulkDeleteIds(env.DB, plan.table, plan.filters);
    if (ids === null) return fail("update_requires_supported_exact_filter", 400, origin);
    if (ids.error) return fail(ids.error, 400, origin);
    if (plan.table === "sa_homework_tasks") {
      if (ids.length === 0) return json([], 200, origin);
      return executeReplayableBatch(request, env, actor, origin, plan, ids);
    }
    if (ids.length !== 1) return fail("update_filter_must_match_exactly_one_row", 409, origin);
    return executeReplayableBatch(request, env, actor, origin, plan, ids);
  }
  if (method === "DELETE") {
    const ids = await resolveBulkDeleteIds(env.DB, plan.table, plan.filters);
    if (ids === null) return fail("delete_requires_supported_exact_filter", 400, origin);
    if (ids.error) return fail(ids.error, 400, origin);
    if (ids.length > 1) return executeReplayableBatch(request, env, actor, origin, plan, ids);
    if (ids.length === 0) return json([], 200, origin);
    if (plan.filters.length !== 1 || plan.filters[0].column !== "id" ||
        plan.filters[0].operator !== "eq") {
      return executeReplayableBatch(request, env, actor, origin, plan, ids);
    }
  }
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
  // Preserve the exact client-supplied payload before defaults/merges are applied.
  const idempotencyPayload = record === null ? null : structuredClone(record);
  const requestedIdempotencyKey = request.headers.get("Idempotency-Key") || request.headers.get("X-Idempotency-Key");
  const operation = method === "POST"
    ? (request.headers.get("Prefer") || "").includes("resolution=merge-duplicates") ? "upsert" : "insert"
    : method === "PATCH" ? "update" : "delete";
  const capability = POSTGREST_CRUD_CAPABILITIES[plan.table];
  const requiredCapabilities = operation === "upsert" ? ["insert", "update"] : [operation];
  if (!capability || requiredCapabilities.some(name => capability[name] !== true)) {
    return fail(capability?.reason || "crud_operation_not_enabled", 501, origin);
  }
  const conflictTarget = operation === "upsert" ? url.searchParams.get("on_conflict") : null;
  const stableIdSeed = requestedIdempotencyKey ||
    await defaultIdempotencyKey(actor, method, url.href, bodyResult.raw);
  if (method === "POST" && record.id === undefined && plan.table !== "sa_homework_tasks") {
    record.id = await deterministicUuidFromSeed(stableIdSeed);
  }
  const rowId = method === "POST" ? record.id : plan.filters[0].value;
  // No on_conflict parameter means Supabase's default primary-key conflict target.
  // Only the two explicitly reviewed alternate keys need a named conflict target.
  if (operation === "upsert" && conflictTarget !== null &&
      !["guidance_id", "class_id,owner"].includes(conflictTarget)) {
    return fail("unsupported_conflict_target", 400, origin);
  }
  const suppliedKey = request.headers.get("Idempotency-Key") || request.headers.get("X-Idempotency-Key");
  const idempotencyKey = suppliedKey || await defaultIdempotencyKey(actor, method, url.href, bodyResult.raw);
  if (operation === "delete") {
    const replay = await readJournaledBackupMutationReplay({
      DB: env.DB, actor, table: plan.table, rowId, operation, payload: null,
      conflictTarget: null, idempotencyKey, idempotencyPayload
    });
    if (replay) {
      if (!replay.ok) return fail(replay.error || "mutation_replay_failed", replay.status || 409, origin);
      return json([], 200, origin);
    }
  }

  const authorization = await authorizeBackupMutation({
    // Primary-key upserts must load the existing row before authorization so a
    // teacher cannot reuse another class's row id with a payload in their own class.
    // Alternate-key upserts resolve the existing row by their reviewed conflict key.
    DB: env.DB, table: plan.table,
    rowId: method === "POST" && operation === "upsert" && conflictTarget !== null ? null : rowId,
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
    } else if (operation === "upsert" && conflictTarget === null) {
      // Supabase's default upsert conflict target is the relation primary key.
      const stored = await env.DB.prepare(
        "SELECT row_json,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
      ).bind(plan.table, String(record.id)).first();
      if (stored && Number(stored.is_deleted) !== 1) {
        try { existing = JSON.parse(stored.row_json); } catch { return fail("stored_row_json_invalid", 500, origin); }
      } else if (stored && Number(stored.is_deleted) === 1) {
        return fail("deleted_row_restore_requires_explicit_flow", 409, origin);
      }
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
    } else if (operation === "upsert" && conflictTarget === "guidance_id") {
      const stored = await env.DB.prepare(`
        SELECT row_json,is_deleted FROM school_rows
        WHERE table_name=? AND is_deleted=0
          AND json_extract(row_json,'$.guidance_id')=? LIMIT 1
      `).bind(plan.table, String(record.guidance_id)).first();
      if (stored) {
        try { existing = JSON.parse(stored.row_json); } catch { return fail("stored_row_json_invalid", 500, origin); }
        record.id = existing.id;
      } else {
        record.id = await deterministicUuidFromSeed(stableIdSeed);
      }
    }
    const validated = prepareSourceCompatibleRow(plan.table, record, existing);
    if (!validated.ok) return fail(validated.error, 400, origin);
    writePayload = validated.row;
  }
  const referenceError = await validateSourceReferences(env.DB, plan.table, operation,
    operation === "delete" ? existingForDelete : writePayload);
  if (referenceError) return fail(referenceError, 409, origin);

  const committed = await commitJournaledBackupMutation({
    DB: env.DB, table: plan.table, rowId, operation, payload: writePayload, actor,
    conflictTarget, idempotencyKey, idempotencyPayload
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
