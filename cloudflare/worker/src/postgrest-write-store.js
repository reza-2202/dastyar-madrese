import { PWA_API_SCHEMA } from "./live-api-schema.js";
import { stableJson } from "./replication-ingest.js";

// Defense in depth: the durable writer independently denies resources whose
// source-side business rules, triggers, storage, or role workflows are not
// reproduced. This check is not delegated to the HTTP caller.
const BLOCKED_TABLES = new Set([
  "sa_users", "sa_parent_contacts", "sa_messages",
  "sa_documents", "sa_student_guidance",
  "sa_achievements",
]);
const BACKUP_SOURCE_ID = "cloudflare-school-backup";
const MAX_ROW_BYTES = 256 * 1024;
const SENSITIVE_KEY = /password|token|secret|authorization|credential|service[_-]?role|api[_-]?key/i;

function hasSensitiveKey(value, depth = 0) {
  if (depth > 20 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(item => hasSensitiveKey(item, depth + 1));
  return Object.entries(value).some(([key, item]) => SENSITIVE_KEY.test(key) || hasSensitiveKey(item, depth + 1));
}

function result(ok, status, error, extra = {}) {
  return { ok, status, error, ...extra };
}

function validActor(actor) {
  return actor && typeof actor.userId === "string" && actor.userId.length > 0 &&
    actor.userId.length <= 128 && ["manager", "teacher"].includes(actor.role);
}

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

// Read a previously committed mutation before checking the current row image.
// This is required for DELETE retries: the first successful delete leaves a
// tombstone, so a replay must be recognized before the handler returns 404.
export async function readJournaledBackupMutationReplay({
  DB, actor, table, rowId, operation, payload = null, schemaVersion = 1,
  conflictTarget = null, idempotencyKey, idempotencyPayload = undefined,
}) {
  if (!DB || typeof DB.prepare !== "function" || !validActor(actor) ||
      typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    return null;
  }
  const requestHash = await digest(stableJson({
    actorUserId: actor.userId, table, rowId: rowId ?? null, operation,
    payload: idempotencyPayload === undefined ? payload : idempotencyPayload,
    schemaVersion, conflictTarget,
  }));
  const saved = await DB.prepare(
    "SELECT request_hash,response_json FROM school_mutation_idempotency WHERE actor_user_id=? AND idempotency_key=?"
  ).bind(actor.userId, idempotencyKey).first();
  if (!saved) return null;
  if (saved.request_hash !== requestHash) return result(false, 409, "idempotency_key_reused_with_different_request");
  try {
    const cached = JSON.parse(saved.response_json);
    if (!cached || typeof cached !== "object" || Array.isArray(cached)) {
      return result(false, 500, "stored_idempotency_response_invalid");
    }
    return { ...cached, replayed: true };
  } catch {
    return result(false, 500, "stored_idempotency_response_invalid");
  }
}

/**
 * Durable D1 mutation primitive called only after the HTTP handler has completed
 * per-table role/class/ownership authorization and source-compatible validation.
 * D1 batch() executes row CAS + reverse-journal/idempotency statements together;
 * a response is successful only when the complete batch commits.
 */
const CONFLICT_TARGETS = Object.freeze({
  "sa_homework_tasks:guidance_id": ["guidance_id"],
  "sa_weekly_schedules:class_id,owner": ["class_id", "owner"],
});

function nonEmptyConflictValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

async function findConflictRow(DB, table, target, payload) {
  if (target === "guidance_id") {
    return DB.prepare(`
      SELECT row_id,row_json,row_revision,is_deleted FROM school_rows
      WHERE table_name=? AND is_deleted=0
        AND json_extract(row_json,'$.guidance_id')=?
      LIMIT 1
    `).bind(table, String(payload.guidance_id)).first();
  }
  return DB.prepare(`
    SELECT row_id,row_json,row_revision,is_deleted FROM school_rows
    WHERE table_name=? AND is_deleted=0
      AND json_extract(row_json,'$.class_id')=?
      AND json_extract(row_json,'$.owner')=?
    LIMIT 1
  `).bind(table, String(payload.class_id), String(payload.owner)).first();
}

/**
 * Durable D1 mutation primitive for a caller that has ALREADY completed
 * per-table role/class/ownership authorization.
 *
 * Supports the two exact PostgREST alternate unique targets used by the PWA.
 * Matching rows are resolved by the same unique columns; D1 unique expression
 * indexes provide the final concurrency guard. This remains un-routed.
 */
export async function commitJournaledBackupMutation({
  DB, table, rowId, operation, payload = null, actor, schemaVersion = 1,
  conflictTarget = null, idempotencyKey = null, idempotencyPayload = undefined,
}) {
  if (!DB || typeof DB.prepare !== "function" || typeof DB.batch !== "function") {
    return result(false, 503, "backup_database_unavailable");
  }
  if (!validActor(actor)) return result(false, 401, "authenticated_actor_required");
  if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    return result(false, 400, "valid_idempotency_key_required");
  }
  const schema = PWA_API_SCHEMA[table];
  if (!schema || BLOCKED_TABLES.has(table)) return result(false, 403, "write_resource_blocked");
  if (table === "sa_homework_tasks" && operation === "delete") {
    return result(false, 501, "homework_task_delete_requires_archive_workflow");
  }
  if (table === "sa_homework_tasks" && operation !== "update" &&
      (!payload || payload.source_type !== "classwide" || !payload.source_id || !payload.guidance_id)) {
    return result(false, 501, "homework_task_guidance_trigger_parity_required");
  }
  if (table === "sa_students" && operation === "delete") {
    return result(false, 501, "student_delete_requires_award_certificate_edge_function_parity");
  }
  if (["sa_classes","sa_students"].includes(table) && actor.role !== "manager") {
    return result(false, 403, "manager_role_required");
  }
  if (table === "sa_finance" && operation !== "insert" && actor.role !== "manager") {
    return result(false, 403, "finance_update_delete_manager_only");
  }
  if (!["insert", "upsert", "update", "delete"].includes(operation)) {
    return result(false, 400, "unsupported_mutation");
  }
  if (schemaVersion !== 1) return result(false, 409, "unsupported_schema_version");
  // Hash the caller's original request payload for replay identity. The stored
  // row may contain server-generated defaults (for example created_at) or a
  // merged pre-update image; those values must not change the idempotency hash
  // when the same client request is retried after a network interruption.
  const requestHash = await digest(stableJson({
    actorUserId: actor.userId, table, rowId: rowId ?? null, operation,
    payload: idempotencyPayload === undefined ? payload : idempotencyPayload,
    schemaVersion, conflictTarget,
  }));
  const readIdempotency = async () => DB.prepare(
    "SELECT request_hash,response_json FROM school_mutation_idempotency WHERE actor_user_id=? AND idempotency_key=?"
  ).bind(actor.userId, idempotencyKey).first();
  const replayIdempotency = async () => readJournaledBackupMutationReplay({
    DB, actor, table, rowId, operation, payload, schemaVersion, conflictTarget,
    idempotencyKey, idempotencyPayload
  });
  const replay = await replayIdempotency();
  if (replay) return replay;
  const conflictKey = conflictTarget === null ? null : table + ":" + conflictTarget;
  const conflictColumns = conflictKey ? CONFLICT_TARGETS[conflictKey] : null;
  if (conflictTarget !== null && (operation !== "upsert" || !conflictColumns)) {
    return result(false, 400, "unsupported_conflict_target");
  }
  if (operation === "delete") {
    if (payload !== null) return result(false, 400, "delete_payload_must_be_null");
  } else {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return result(false, 400, "row_payload_required");
    }
    const keys = Object.keys(payload);
    if (hasSensitiveKey(payload) || new TextEncoder().encode(stableJson(payload)).byteLength > MAX_ROW_BYTES) {
      return result(false, 400, "sensitive_or_oversized_payload_rejected");
    }
    if (!keys.length || keys.some(key => !schema.columns.includes(key))) {
      return result(false, 400, "unknown_or_forbidden_write_column");
    }
    if (conflictColumns && conflictColumns.some(key => !nonEmptyConflictValue(payload[key]))) {
      return result(false, 400, "conflict_target_values_required");
    }
    if (payload[schema.primaryKey] !== undefined &&
        (typeof payload[schema.primaryKey] !== "string" || !payload[schema.primaryKey].trim() || payload[schema.primaryKey].length > 256)) {
      return result(false, 400, "invalid_row_id");
    }
    if (operation !== "upsert" || !conflictColumns) {
      if (typeof rowId !== "string" || !rowId.trim() || rowId.length > 256) {
        return result(false, 400, "invalid_row_id");
      }
      if (["insert", "upsert"].includes(operation) && payload[schema.primaryKey] !== rowId) {
        return result(false, 400, "row_id_mismatch");
      }
      if (payload[schema.primaryKey] !== undefined && payload[schema.primaryKey] !== rowId) {
        return result(false, 400, "row_id_mismatch");
      }
    }
  }
  if (operation === "delete" && (typeof rowId !== "string" || !rowId.trim() || rowId.length > 256)) {
    return result(false, 400, "invalid_row_id");
  }

  const state = await DB.prepare(
    "SELECT authority_epoch,authority_mode,baseline_complete FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "backup_active" || Number(state.baseline_complete) !== 1 ||
      !Number.isSafeInteger(Number(state.authority_epoch)) || Number(state.authority_epoch) < 1) {
    return result(false, 409, "backup_not_write_authority");
  }
  const epoch = Number(state.authority_epoch);
  let resolvedRowId = rowId;
  let existing = null;
  if (conflictColumns) {
    const byConflict = await findConflictRow(DB, table, conflictTarget, payload);
    if (byConflict) {
      let matched;
      try { matched = JSON.parse(byConflict.row_json); } catch {
        return result(false, 500, "stored_row_json_invalid");
      }
      if (!matched || typeof matched !== "object" || Array.isArray(matched) ||
          typeof matched[schema.primaryKey] !== "string") {
        return result(false, 500, "stored_conflict_row_invalid");
      }
      if (payload[schema.primaryKey] !== undefined &&
          payload[schema.primaryKey] !== matched[schema.primaryKey]) {
        return result(false, 409, "conflict_target_primary_key_mismatch");
      }
      resolvedRowId = matched[schema.primaryKey];
      existing = byConflict;
    } else {
      resolvedRowId = payload[schema.primaryKey] || crypto.randomUUID();
      if (rowId && rowId !== resolvedRowId) return result(false, 400, "row_id_mismatch");
    }
  } else {
    existing = await DB.prepare(
      "SELECT row_json,row_revision,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
    ).bind(table, resolvedRowId).first();
  }
  if (typeof resolvedRowId !== "string" || !resolvedRowId.trim() || resolvedRowId.length > 256) {
    return result(false, 400, "invalid_row_id");
  }
  if (conflictColumns && !existing && payload[schema.primaryKey] !== undefined) {
    const byPrimary = await DB.prepare(
      "SELECT row_json,row_revision,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
    ).bind(table, resolvedRowId).first();
    if (byPrimary) return result(false, 409, "primary_key_conflict_outside_target");
  }
  const exists = Boolean(existing);
  const deleted = exists && Number(existing.is_deleted) === 1;
  const revision = exists ? Number(existing.row_revision) : 0;
  if (!Number.isSafeInteger(revision) || revision < 0) return result(false, 500, "invalid_stored_revision");

  if (operation === "insert" && exists) return result(false, 409, "row_already_exists");
  if ((operation === "update" || operation === "delete") && (!exists || deleted)) {
    return result(false, 404, "row_not_found");
  }
  if (operation === "upsert" && deleted) return result(false, 409, "deleted_row_restore_requires_explicit_flow");

  let nextPayload = payload;
  if (operation === "upsert" && conflictColumns && !exists) {
    nextPayload = { ...payload, [schema.primaryKey]: resolvedRowId };
  }
  if (operation === "update" || (operation === "upsert" && exists)) {
    let previous;
    try { previous = JSON.parse(existing.row_json); } catch {
      return result(false, 500, "stored_row_json_invalid");
    }
    if (!previous || typeof previous !== "object" || Array.isArray(previous)) {
      return result(false, 500, "stored_row_shape_invalid");
    }
    nextPayload = { ...previous, ...payload };
  }
  if (operation !== "delete" && nextPayload[schema.primaryKey] !== resolvedRowId) {
    return result(false, 400, "primary_key_mutation_rejected");
  }

  const eventId = crypto.randomUUID();
  const occurredAt = new Date().toISOString();
  const nextRevision = revision + 1;
  const rowJson = operation === "delete" ? "null" : stableJson(nextPayload);
  const rowHash = await digest(rowJson);
  const event = {
    event_id: eventId,
    authority_epoch: epoch,
    schema_version: schemaVersion,
    table_name: table,
    row_id: resolvedRowId,
    operation: operation === "upsert" ? (exists ? "update" : "insert") : operation,
    row_revision: nextRevision,
    occurred_at: occurredAt,
    payload: operation === "delete" ? null : nextPayload,
  };
  const eventHash = await digest(stableJson(event));
  const sourceDevice = BACKUP_SOURCE_ID + ":" + actor.userId;

  let mutation;
  if (operation === "insert" && !exists) {
    mutation = DB.prepare(`
      INSERT INTO school_rows
        (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
      SELECT ?,?,?,?,?,0,?,?
      WHERE EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
      ON CONFLICT(table_name,row_id) DO NOTHING
    `).bind(table,resolvedRowId,rowJson,occurredAt,nextRevision,eventId,rowHash,epoch);
  } else if (operation === "upsert" && !exists) {
    mutation = DB.prepare(`
      INSERT INTO school_rows
        (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
      SELECT ?,?,?,?,?,0,?,?
      WHERE EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
      ON CONFLICT(table_name,row_id) DO NOTHING
    `).bind(table,resolvedRowId,rowJson,occurredAt,nextRevision,eventId,rowHash,epoch);
  } else {
    mutation = DB.prepare(`
      UPDATE school_rows SET row_json=?,source_updated_at=?,row_revision=?,
        is_deleted=?,last_event_id=?,row_hash=?
      WHERE table_name=? AND row_id=? AND row_revision=? AND is_deleted=0
        AND EXISTS (SELECT 1 FROM school_migration_state
          WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
    `).bind(rowJson,occurredAt,nextRevision,operation === "delete" ? 1 : 0,eventId,rowHash,
      table,resolvedRowId,revision,epoch);
  }

  const successResponse = result(true, 200, null, {
    rowId: resolvedRowId, eventId, rowRevision: nextRevision, authorityEpoch: epoch,
    row: operation === "delete" ? null : nextPayload,
    syncStatus: "pending",
  });
  const journal = DB.prepare(`
    INSERT INTO school_change_journal
      (change_id,source_device,table_name,row_id,operation,payload_json,occurred_at,
       sync_status,payload_hash,row_revision,schema_version,authority_epoch,direction)
    SELECT ?,?,?,?,?,?,?,'pending',?,?,?,?,'backup_to_primary'
    WHERE EXISTS (SELECT 1 FROM school_rows
      WHERE table_name=? AND row_id=? AND last_event_id=? AND row_revision=? AND row_hash=?)
      AND EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
  `).bind(eventId,sourceDevice,table,resolvedRowId,event.operation,
    operation === "delete" ? null : rowJson,occurredAt,eventHash,nextRevision,schemaVersion,epoch,
    table,resolvedRowId,eventId,nextRevision,rowHash,epoch);
  const idempotency = DB.prepare(`
    INSERT INTO school_mutation_idempotency
      (actor_user_id,idempotency_key,request_hash,response_json,authority_epoch,created_at)
    SELECT ?,?,?,?,?,?
    WHERE EXISTS (SELECT 1 FROM school_change_journal
      WHERE change_id=? AND direction='backup_to_primary' AND sync_status='pending')
      AND NOT EXISTS (SELECT 1 FROM school_mutation_idempotency
        WHERE actor_user_id=? AND idempotency_key=?)
  `).bind(actor.userId,idempotencyKey,requestHash,JSON.stringify(successResponse),epoch,occurredAt,
    eventId,actor.userId,idempotencyKey);

  let committed;
  try {
    committed = await DB.batch([mutation, journal, idempotency]);
  } catch (error) {
    const concurrentReplay = await replayIdempotency();
    if (concurrentReplay) return concurrentReplay;
    const message = String(error?.message || "");
    if (/UNIQUE constraint failed/i.test(message)) {
      return result(false, 409, "source_unique_constraint_conflict");
    }
    return result(false, 500, "atomic_backup_write_failed");
  }
  const rowChanges = Number(committed?.[0]?.meta?.changes || 0);
  const journalChanges = Number(committed?.[1]?.meta?.changes || 0);
  const idempotencyChanges = Number(committed?.[2]?.meta?.changes || 0);
  if (rowChanges !== 1 || journalChanges !== 1 || idempotencyChanges !== 1) {
    const concurrentReplay = await replayIdempotency();
    if (concurrentReplay) return concurrentReplay;
    return result(false, 409, "concurrent_write_or_authority_change");
  }
  return successResponse;
}
