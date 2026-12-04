const MAX_BODY_BYTES = 256 * 1024;
const MAX_EVENTS = 100;
const MAX_EVENT_BYTES = 50 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 300;
export const SOURCE_TABLES = new Map([
  ["profiles", "id"],
  ["sa_achievements", "id"],
  ["sa_activities", "id"],
  ["sa_attendance", "id"],
  ["sa_class_homework", "id"],
  ["sa_class_homework_feedback", "id"],
  ["sa_classes", "id"],
  ["sa_competencies", "id"],
  ["sa_discipline", "id"],
  ["sa_evaluations", "id"],
  ["sa_homework_feedback", "id"],
  ["sa_homework_tasks", "id"],
  ["sa_messages", "id"],
  ["sa_scores", "id"],
  ["sa_student_guidance", "id"],
  ["sa_students", "id"],
  ["sa_users", "id"],
  ["sa_weekly_schedules", "id"],
  ["teacher_entries", "id"]
]);
const EVENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
const SENSITIVE_KEY_RE = /(password|token|secret|authorization|credential|service[_-]?role|api[_-]?key|photo|image|certificate|file|storage|audio|video|media|attachment|path|url)/i;

export function json(data, status = 200, origin = "") {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Vary": "Origin"
  };
  if (origin === "https://reza-2202.github.io") headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(data), { status, headers });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  let difference = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    difference |= (left[i] || 0) ^ (right[i] || 0);
  }
  return difference === 0;
}

export function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function containsSensitiveKey(value, depth = 0) {
  if (depth > 20 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(item => containsSensitiveKey(item, depth + 1));
  return Object.entries(value).some(([key, item]) =>
    SENSITIVE_KEY_RE.test(key) || containsSensitiveKey(item, depth + 1));
}

function validEvent(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return false;
  const primaryKey = SOURCE_TABLES.get(event.table_name);
  if (!primaryKey || !EVENT_ID_RE.test(event.event_id || "") ||
      typeof event.row_id !== "string" || !event.row_id.trim() || event.row_id.length > 256 ||
      !["insert", "update", "delete"].includes(event.operation) ||
      !Number.isSafeInteger(event.row_revision) || event.row_revision < 1 ||
      !Number.isSafeInteger(event.event_seq) || event.event_seq < 1 ||
      event.schema_version !== 1 ||
      typeof event.occurred_at !== "string" || !TIMESTAMP_RE.test(event.occurred_at) ||
      !Number.isFinite(Date.parse(event.occurred_at))) return false;

  if (event.operation === "delete") return event.payload === null;
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) return false;
  if (containsSensitiveKey(event.payload)) return false;
  if (stableJson(event.payload).length > MAX_EVENT_BYTES) return false;

  const keyValue = event.payload[primaryKey];
  if (event.table_name === "sa_teacher_parent_link_permission") {
    return keyValue === true && event.row_id === "true";
  }
  return (typeof keyValue === "string" || typeof keyValue === "number") && String(keyValue) === event.row_id;
}

/**
 * Read-only receiver inventory for a source watermark.
 * This is a necessary count/uniqueness check, not a cryptographic proof that
 * the receiver holds the exact source event-id set.
 */
export async function readReceiverWatermarkInventory(db, watermark, expectedCount = null) {
  if (!Number.isSafeInteger(watermark) || watermark < 0 ||
      (expectedCount !== null && (!Number.isSafeInteger(expectedCount) || expectedCount < 0))) {
    throw new TypeError("invalid_watermark_inventory_arguments");
  }
  const row = await db.prepare(`
    SELECT
      COUNT(*) AS received_events,
      COUNT(DISTINCT event_seq) AS unique_event_sequences,
      SUM(CASE WHEN sync_status='applied' THEN 1 ELSE 0 END) AS applied_events,
      SUM(CASE WHEN sync_status<>'applied' THEN 1 ELSE 0 END) AS unapplied_events,
      MAX(event_seq) AS highest_event_seq
    FROM school_change_journal
    WHERE direction='primary_to_backup' AND event_seq > 0 AND event_seq <= ?
  `).bind(watermark).first();
  const received = Number(row?.received_events || 0);
  const unique = Number(row?.unique_event_sequences || 0);
  const applied = Number(row?.applied_events || 0);
  const unapplied = Number(row?.unapplied_events || 0);
  const highest = row?.highest_event_seq == null ? null : Number(row.highest_event_seq);
  const internallyConsistent = received === unique && applied === received && unapplied === 0;
  return {
    watermark,
    received_events: received,
    unique_event_sequences: unique,
    applied_events: applied,
    unapplied_events: unapplied,
    highest_event_seq: highest,
    expected_count: expectedCount,
    count_matches_expected: expectedCount === null ? null : received === expectedCount,
    inventory_consistent: internallyConsistent &&
      (expectedCount === null || received === expectedCount) &&
      (received === 0 || (highest !== null && highest <= watermark))
  };
}

export async function readLimitedBody(request) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function sha256(value) {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

export async function verifySignature(secret, timestamp, raw, supplied) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw));
  return safeEqual("v1=" + base64url(signature), supplied);
}

/**
 * Receives Supabase transactional-outbox events into the standby D1 journal.
 * This endpoint mirrors rows only; it never enables the teacher API or promotes D1.
 */
export async function handleReplicationIngest(request, env, origin = "") {
  if (!env.DB || typeof env.REPLICATION_HMAC_SECRET !== "string" ||
      env.REPLICATION_HMAC_SECRET.length < 32 ||
      typeof env.REPLICATION_SOURCE_ID !== "string" || !env.REPLICATION_SOURCE_ID.trim()) {
    return json({ ok: false, error: "replication_receiver_not_configured" }, 503, origin);
  }

  const timestamp = request.headers.get("X-Replication-Timestamp") || "";
  const signature = request.headers.get("X-Replication-Signature") || "";
  if (!/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) {
    return json({ ok: false, error: "invalid_timestamp" }, 401, origin);
  }

  const raw = await readLimitedBody(request);
  if (raw === null) return json({ ok: false, error: "payload_too_large" }, 413, origin);
  if (!await verifySignature(env.REPLICATION_HMAC_SECRET, timestamp, raw, signature)) {
    return json({ ok: false, error: "invalid_signature" }, 401, origin);
  }

  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400, origin); }
  if (!body || body.schema_version !== 1 || body.source_id !== env.REPLICATION_SOURCE_ID ||
      !Number.isSafeInteger(body.authority_epoch) || body.authority_epoch < 1 ||
      !Array.isArray(body.events) || body.events.length < 1 || body.events.length > MAX_EVENTS ||
      !body.events.every(validEvent)) {
    return json({ ok: false, error: "invalid_replication_batch" }, 400, origin);
  }

  const eventIds = new Set();
  const rowRevisions = new Set();
  for (const event of body.events) {
    const rowRevisionKey = event.table_name + "\u0000" + event.row_id + "\u0000" + event.row_revision;
    if (eventIds.has(event.event_id) || rowRevisions.has(rowRevisionKey)) {
      return json({ ok: false, error: "duplicate_event_or_row_revision_in_batch" }, 400, origin);
    }
    eventIds.add(event.event_id);
    rowRevisions.add(rowRevisionKey);
  }

  const state = await env.DB.prepare(
    "SELECT authority_epoch,authority_mode,replication_source_id,replication_schema_version FROM school_migration_state WHERE id=1"
  ).first();
  if (!state) return json({ ok: false, error: "replication_state_missing" }, 503, origin);
  if (state.authority_mode !== "standby" ||
      Number(state.authority_epoch) !== body.authority_epoch ||
      state.replication_source_id !== body.source_id ||
      Number(state.replication_schema_version) !== body.schema_version) {
    return json({ ok: false, error: "replication_fenced_or_source_mismatch" }, 409, origin);
  }

  const statements = [];
  for (const event of body.events) {
    const canonical = stableJson(event);
    const digest = await sha256(canonical);
    const payloadJson = event.operation === "delete" ? null : stableJson(event.payload);
    const rowJson = payloadJson === null ? "null" : payloadJson;
    const rowDigest = await sha256(rowJson);

    statements.push(env.DB.prepare(`
      INSERT OR IGNORE INTO school_change_journal
        (change_id,source_device,table_name,row_id,operation,payload_json,occurred_at,
         sync_status,payload_hash,row_revision,event_seq,schema_version,authority_epoch,direction)
      SELECT ?,?,?,?,?,?,?,'applied',?,?,?,?,?,'primary_to_backup'
      WHERE EXISTS (
        SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='standby' AND authority_epoch=? AND
              replication_source_id=? AND replication_schema_version=?
      )
    `).bind(
      event.event_id, body.source_id, event.table_name, event.row_id, event.operation,
      payloadJson, event.occurred_at, digest, event.row_revision, event.event_seq, event.schema_version,
      body.authority_epoch, body.authority_epoch, body.source_id, body.schema_version
    ));

    statements.push(env.DB.prepare(`
      INSERT INTO school_rows
        (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
      SELECT ?,?,?,?,?,?,?,?
      WHERE EXISTS (
        SELECT 1 FROM school_change_journal
        WHERE change_id=? AND payload_hash=? AND direction='primary_to_backup'
      )
      ON CONFLICT(table_name,row_id) DO UPDATE SET
        row_json=excluded.row_json,
        source_updated_at=excluded.source_updated_at,
        row_revision=excluded.row_revision,
        is_deleted=excluded.is_deleted,
        last_event_id=excluded.last_event_id,
        row_hash=excluded.row_hash
      WHERE excluded.row_revision > school_rows.row_revision
    `).bind(
      event.table_name, event.row_id, rowJson, event.occurred_at, event.row_revision,
      event.operation === "delete" ? 1 : 0, event.event_id, rowDigest, event.event_id, digest
    ));
  }

  const batchResults = await env.DB.batch(statements);
  const placeholders = body.events.map(() => "?").join(",");
  const acceptedRows = await env.DB.prepare(
    "SELECT change_id,payload_hash,row_revision,event_seq,schema_version,authority_epoch,direction " +
    "FROM school_change_journal WHERE change_id IN (" + placeholders + ")"
  ).bind(...body.events.map(event => event.event_id)).all();
  const acceptedById = new Map((acceptedRows.results || []).map(row => [row.change_id, row]));

  for (let i = 0; i < body.events.length; i++) {
    const event = body.events[i];
    const accepted = acceptedById.get(event.event_id);
    const digest = await sha256(stableJson(event));
    if (!accepted || accepted.payload_hash !== digest ||
        Number(accepted.row_revision) !== event.row_revision ||
        Number(accepted.event_seq) !== event.event_seq ||
        Number(accepted.schema_version) !== event.schema_version ||
        Number(accepted.authority_epoch) !== body.authority_epoch ||
        accepted.direction !== "primary_to_backup") {
      return json({ ok: false, error: "event_or_row_revision_conflict", event_id: event.event_id }, 409, origin);
    }
  }

  const accepted = body.events.filter((event, index) =>
    Number(batchResults[index * 2]?.meta?.changes || 0) > 0).length;
  const rowsApplied = body.events.filter((event, index) =>
    Number(batchResults[index * 2 + 1]?.meta?.changes || 0) > 0).length;

  return json({
    ok: true,
    accepted,
    duplicates: body.events.length - accepted,
    rows_applied: rowsApplied,
    authority_epoch: body.authority_epoch,
    baseline_complete: false
  }, 200, origin);
}

export default { fetch: handleReplicationIngest };


/**
 * Verify one bounded page from the source-generated watermark manifest.
 * The source hashes the exact event envelope using stableJson(), matching
 * payload_hash stored by handleReplicationIngest. Page success is not global
 * proof by itself; the caller must verify every page and then compare the
 * source total with readReceiverWatermarkInventory().
 */
export async function verifyReceiverWatermarkManifestPage(request, env, origin = "") {
  if (!env.DB || typeof env.REPLICATION_HMAC_SECRET !== "string" ||
      env.REPLICATION_HMAC_SECRET.length < 32 ||
      typeof env.REPLICATION_SOURCE_ID !== "string" || !env.REPLICATION_SOURCE_ID.trim()) {
    return json({ ok: false, error: "replication_receiver_not_configured" }, 503, origin);
  }
  const timestamp = request.headers.get("X-Replication-Timestamp") || "";
  const signature = request.headers.get("X-Replication-Signature") || "";
  if (!/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) {
    return json({ ok: false, error: "invalid_timestamp" }, 401, origin);
  }
  const raw = await readLimitedBody(request);
  if (raw === null) return json({ ok: false, error: "payload_too_large" }, 413, origin);
  if (!await verifySignature(env.REPLICATION_HMAC_SECRET, timestamp, raw, signature)) {
    return json({ ok: false, error: "invalid_signature" }, 401, origin);
  }
  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400, origin); }
  if (!body || body.schema_version !== 1 || body.source_id !== env.REPLICATION_SOURCE_ID ||
      !Number.isSafeInteger(body.watermark) || body.watermark < 0 ||
      !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 100) {
    return json({ ok: false, error: "invalid_manifest_page" }, 400, origin);
  }
  const seenSeq = new Set(), seenIds = new Set();
  for (const item of body.events) {
    if (!item || !Number.isSafeInteger(item.event_seq) || item.event_seq < 1 ||
        item.event_seq > body.watermark || typeof item.event_id !== "string" ||
        !EVENT_ID_RE.test(item.event_id) ||
        typeof item.event_hash !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(item.event_hash) ||
        seenSeq.has(item.event_seq) || seenIds.has(item.event_id)) {
      return json({ ok: false, error: "invalid_manifest_entry" }, 400, origin);
    }
    seenSeq.add(item.event_seq);
    seenIds.add(item.event_id);
  }
  const placeholders = body.events.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    "SELECT event_seq,change_id,payload_hash,sync_status FROM school_change_journal " +
    "WHERE direction='primary_to_backup' AND event_seq IN (" + placeholders + ")"
  ).bind(...body.events.map(item => item.event_seq)).all();
  const bySeq = new Map((rows.results || []).map(row => [Number(row.event_seq), row]));
  const mismatches = [];
  for (const item of body.events) {
    const row = bySeq.get(item.event_seq);
    if (!row || row.change_id !== item.event_id || row.payload_hash !== item.event_hash ||
        row.sync_status !== "applied") mismatches.push(item.event_seq);
  }
  return json({
    ok: mismatches.length === 0 && bySeq.size === body.events.length,
    page_match: mismatches.length === 0 && bySeq.size === body.events.length,
    checked_events: body.events.length,
    mismatched_event_sequences: mismatches.slice(0, 20),
    watermark: body.watermark,
    exact_source_event_set_proven: false,
    note: "This proves only the submitted page. Verify every source page and reconcile total counts before declaring the watermark complete."
  }, mismatches.length === 0 && bySeq.size === body.events.length ? 200 : 409, origin);
}


/**
 * Persist the source's final exact-manifest proof for one loading baseline.
 * The HMAC-authenticated caller is the source verifier; inventory is checked
 * again here so a proof cannot be recorded against a different D1 journal.
 */
export async function recordVerifiedWatermarkProof(request, env, origin = "") {
  if (!env.DB || typeof env.REPLICATION_HMAC_SECRET !== "string" ||
      env.REPLICATION_HMAC_SECRET.length < 32 ||
      typeof env.REPLICATION_SOURCE_ID !== "string" || !env.REPLICATION_SOURCE_ID.trim()) {
    return json({ ok: false, error: "replication_receiver_not_configured" }, 503, origin);
  }
  const timestamp = request.headers.get("X-Replication-Timestamp") || "";
  const signature = request.headers.get("X-Replication-Signature") || "";
  if (!/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) {
    return json({ ok: false, error: "invalid_timestamp" }, 401, origin);
  }
  const raw = await readLimitedBody(request);
  if (raw === null) return json({ ok: false, error: "payload_too_large" }, 413, origin);
  if (!await verifySignature(env.REPLICATION_HMAC_SECRET, timestamp, raw, signature)) {
    return json({ ok: false, error: "invalid_signature" }, 401, origin);
  }
  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400, origin); }
  if (!body || body.schema_version !== 1 || body.source_id !== env.REPLICATION_SOURCE_ID ||
      typeof body.baseline_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.baseline_id) ||
      !Number.isSafeInteger(body.authority_epoch) || body.authority_epoch < 1 ||
      !Number.isSafeInteger(body.snapshot_start_event_seq) || body.snapshot_start_event_seq < 0 ||
      !Number.isSafeInteger(body.watermark) || body.watermark < body.snapshot_start_event_seq ||
      !Number.isSafeInteger(body.expected_events) || body.expected_events < 0) {
    return json({ ok: false, error: "invalid_watermark_proof" }, 400, origin);
  }

  const baseline = await env.DB.prepare(
    "SELECT baseline_id FROM school_replication_baselines " +
    "WHERE baseline_id=? AND source_id=? AND authority_epoch=? AND status='loading'"
  ).bind(body.baseline_id, body.source_id, body.authority_epoch).first();
  if (!baseline) return json({ ok: false, error: "baseline_not_loading" }, 409, origin);

  const inventory = await readReceiverWatermarkInventory(env.DB, body.watermark, body.expected_events);
  if (!inventory.inventory_consistent || !inventory.count_matches_expected ||
      inventory.received_events !== body.expected_events) {
    return json({ ok: false, error: "receiver_watermark_inventory_mismatch", inventory }, 409, origin);
  }

  await env.DB.prepare(
    "INSERT OR IGNORE INTO school_replication_watermark_proofs " +
    "(baseline_id,source_id,authority_epoch,snapshot_start_event_seq,watermark,expected_events) " +
    "VALUES(?,?,?,?,?,?)"
  ).bind(body.baseline_id, body.source_id, body.authority_epoch,
    body.snapshot_start_event_seq, body.watermark, body.expected_events).run();

  const proof = await env.DB.prepare(
    "SELECT source_id,authority_epoch,snapshot_start_event_seq,watermark,expected_events " +
    "FROM school_replication_watermark_proofs WHERE baseline_id=?"
  ).bind(body.baseline_id).first();
  const matches = proof && proof.source_id === body.source_id &&
    Number(proof.authority_epoch) === body.authority_epoch &&
    Number(proof.snapshot_start_event_seq) === body.snapshot_start_event_seq &&
    Number(proof.watermark) === body.watermark &&
    Number(proof.expected_events) === body.expected_events;
  if (!matches) return json({ ok: false, error: "watermark_proof_conflict" }, 409, origin);

  return json({ ok: true, proof_recorded: true, baseline_id: body.baseline_id,
    watermark: body.watermark, expected_events: body.expected_events }, 200, origin);
}
