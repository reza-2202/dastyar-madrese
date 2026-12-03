import { PWA_API_SCHEMA } from "./live-api-schema.js";
import { stableJson } from "./replication-ingest.js";

const BLOCKED_TABLES = new Set(["sa_users", "sa_parent_contacts"]);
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

/**
 * Durable D1 mutation primitive for a caller that has ALREADY completed
 * per-table role/class/ownership authorization.
 *
 * This primitive is deliberately not connected to the HTTP router. It only
 * supports primary-key mutations until the PWA's two alternate conflict
 * targets and every row-level authorization rule have dedicated handlers.
 * D1 batch() executes both statements in one transaction: row CAS + reverse
 * journal insert. A response is successful only when both statements commit.
 */
export async function commitJournaledBackupMutation({
  DB, table, rowId, operation, payload = null, actor, schemaVersion = 1,
}) {
  if (!DB || typeof DB.prepare !== "function" || typeof DB.batch !== "function") {
    return result(false, 503, "backup_database_unavailable");
  }
  if (!validActor(actor)) return result(false, 401, "authenticated_actor_required");
  const schema = PWA_API_SCHEMA[table];
  if (!schema || BLOCKED_TABLES.has(table)) return result(false, 403, "write_resource_blocked");
  if (typeof rowId !== "string" || !rowId.trim() || rowId.length > 256) {
    return result(false, 400, "invalid_row_id");
  }
  if (!["insert", "upsert", "update", "delete"].includes(operation)) {
    return result(false, 400, "unsupported_mutation");
  }
  if (schemaVersion !== 1) return result(false, 409, "unsupported_schema_version");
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
    if (["insert", "upsert"].includes(operation) && payload[schema.primaryKey] !== rowId) {
      return result(false, 400, "row_id_mismatch");
    }
    if (payload[schema.primaryKey] !== undefined && payload[schema.primaryKey] !== rowId) {
      return result(false, 400, "row_id_mismatch");
    }
  }

  const state = await DB.prepare(
    "SELECT authority_epoch,authority_mode,baseline_complete FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "backup_active" || Number(state.baseline_complete) !== 1 ||
      !Number.isSafeInteger(Number(state.authority_epoch)) || Number(state.authority_epoch) < 1) {
    return result(false, 409, "backup_not_write_authority");
  }
  const epoch = Number(state.authority_epoch);
  const existing = await DB.prepare(
    "SELECT row_json,row_revision,is_deleted FROM school_rows WHERE table_name=? AND row_id=?"
  ).bind(table, rowId).first();
  const exists = Boolean(existing);
  const deleted = exists && Number(existing.is_deleted) === 1;
  const revision = exists ? Number(existing.row_revision) : 0;
  if (!Number.isSafeInteger(revision) || revision < 0) return result(false, 500, "invalid_stored_revision");

  if (operation === "insert" && exists) return result(false, 409, "row_already_exists");
  if ((operation === "update" || operation === "delete") && (!exists || deleted)) {
    return result(false, 404, "row_not_found");
  }
  if (operation === "upsert" && deleted) return result(false, 409, "deleted_row_restore_requires_explicit_flow");
  if (operation === "upsert" && exists && revision < 1) return result(false, 409, "invalid_upsert_revision");

  let nextPayload = payload;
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
  if (operation !== "delete" && nextPayload[schema.primaryKey] !== rowId) {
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
    row_id: rowId,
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
    `).bind(table,rowId,rowJson,occurredAt,nextRevision,eventId,rowHash,epoch);
  } else if (operation === "upsert" && !exists) {
    mutation = DB.prepare(`
      INSERT INTO school_rows
        (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
      SELECT ?,?,?,?,?,0,?,?
      WHERE EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
      ON CONFLICT(table_name,row_id) DO NOTHING
    `).bind(table,rowId,rowJson,occurredAt,nextRevision,eventId,rowHash,epoch);
  } else {
    mutation = DB.prepare(`
      UPDATE school_rows SET row_json=?,source_updated_at=?,row_revision=?,
        is_deleted=?,last_event_id=?,row_hash=?
      WHERE table_name=? AND row_id=? AND row_revision=? AND is_deleted=0
        AND EXISTS (SELECT 1 FROM school_migration_state
          WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
    `).bind(rowJson,occurredAt,nextRevision,operation === "delete" ? 1 : 0,eventId,rowHash,
      table,rowId,revision,epoch);
  }

  const journal = DB.prepare(`
    INSERT INTO school_change_journal
      (change_id,source_device,table_name,row_id,operation,payload_json,occurred_at,
       sync_status,payload_hash,row_revision,schema_version,authority_epoch,direction)
    SELECT ?,?,?,?,?,?,?,'pending',?,?,?,?,'backup_to_primary'
    WHERE EXISTS (SELECT 1 FROM school_rows
      WHERE table_name=? AND row_id=? AND last_event_id=? AND row_revision=? AND row_hash=?)
      AND EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='backup_active' AND baseline_complete=1 AND authority_epoch=?)
  `).bind(eventId,sourceDevice,table,rowId,event.operation,
    operation === "delete" ? null : rowJson,occurredAt,eventHash,nextRevision,schemaVersion,epoch,
    table,rowId,eventId,nextRevision,rowHash,epoch);

  let committed;
  try {
    committed = await DB.batch([mutation, journal]);
  } catch {
    // D1 batch is transactional; any SQL failure rolls back both row and journal.
    return result(false, 500, "atomic_backup_write_failed");
  }
  const rowChanges = Number(committed?.[0]?.meta?.changes || 0);
  const journalChanges = Number(committed?.[1]?.meta?.changes || 0);
  if (rowChanges !== 1 || journalChanges !== 1) {
    return result(false, 409, "concurrent_write_or_authority_change");
  }
  return result(true, 200, null, {
    eventId, rowRevision: nextRevision, authorityEpoch: epoch,
    row: operation === "delete" ? null : nextPayload,
    syncStatus: "pending",
  });
}
