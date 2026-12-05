import {
  SOURCE_TABLES,
  json,
  stableJson,
  containsSensitiveKey,
  readLimitedBody,
  sha256,
  verifySignature,
} from "./replication-ingest.js";

const BASELINE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BASELINE_BYTES = 220 * 1024;
const MAX_BASELINE_ROWS = 50;
const PAGE_SIZE = 1000;

async function authenticate(request, env, origin) {
  if (!env.DB || typeof env.REPLICATION_HMAC_SECRET !== "string" ||
      env.REPLICATION_HMAC_SECRET.length < 32 ||
      typeof env.REPLICATION_SOURCE_ID !== "string" || !env.REPLICATION_SOURCE_ID.trim()) {
    return { response: json({ ok: false, error: "replication_receiver_not_configured" }, 503, origin) };
  }
  const timestamp = request.headers.get("X-Replication-Timestamp") || "";
  const signature = request.headers.get("X-Replication-Signature") || "";
  if (!/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) {
    return { response: json({ ok: false, error: "invalid_timestamp" }, 401, origin) };
  }
  const raw = await readLimitedBody(request);
  if (raw === null) return { response: json({ ok: false, error: "payload_too_large" }, 413, origin) };
  if (!await verifySignature(env.REPLICATION_HMAC_SECRET, timestamp, raw, signature)) {
    return { response: json({ ok: false, error: "invalid_signature" }, 401, origin) };
  }
  let body;
  try { body = JSON.parse(raw); } catch {
    return { response: json({ ok: false, error: "invalid_json" }, 400, origin) };
  }
  if (!body || body.schema_version !== 1 || body.source_id !== env.REPLICATION_SOURCE_ID ||
      !Number.isSafeInteger(body.authority_epoch) || body.authority_epoch < 1 ||
      !BASELINE_ID_RE.test(body.baseline_id || "")) {
    return { response: json({ ok: false, error: "invalid_baseline_envelope" }, 400, origin) };
  }
  const state = await env.DB.prepare(
    "SELECT authority_epoch,authority_mode,replication_source_id,replication_schema_version " +
    "FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "standby" ||
      Number(state.authority_epoch) !== body.authority_epoch ||
      state.replication_source_id !== body.source_id ||
      Number(state.replication_schema_version) !== body.schema_version) {
    return { response: json({ ok: false, error: "baseline_fenced_or_source_mismatch" }, 409, origin) };
  }
  return { body, origin };
}

function allowedTableNames() {
  return Array.from(SOURCE_TABLES.keys()).sort();
}

async function beginBaseline(body, env, origin) {
  if (!Array.isArray(body.tables) || body.tables.length !== SOURCE_TABLES.size ||
      body.tables.some(name => typeof name !== "string") ||
      stableJson([...body.tables].sort()) !== stableJson(allowedTableNames())) {
    return json({ ok: false, error: "baseline_table_manifest_mismatch" }, 400, origin);
  }
  const manifestHash = await sha256(stableJson(allowedTableNames()));
  const existingBaseline = await env.DB.prepare(
    "SELECT source_id,authority_epoch,schema_version,status,manifest_hash " +
    "FROM school_replication_baselines WHERE baseline_id=?"
  ).bind(body.baseline_id).first();
  if (existingBaseline) {
    if (existingBaseline.source_id !== body.source_id ||
        Number(existingBaseline.authority_epoch) !== body.authority_epoch ||
        Number(existingBaseline.schema_version) !== body.schema_version ||
        existingBaseline.manifest_hash !== manifestHash) {
      return json({ ok: false, error: "baseline_id_conflict" }, 409, origin);
    }
    if (existingBaseline.status === "complete") {
      return json({ ok: true, baseline_id: body.baseline_id, status: "complete", idempotent: true }, 200, origin);
    }
  }
  await env.DB.batch([
    env.DB.prepare(`
      INSERT OR IGNORE INTO school_replication_baselines
        (baseline_id,source_id,authority_epoch,schema_version,status,manifest_hash)
      VALUES (?,?,?,?,'loading',?)
    `).bind(body.baseline_id, body.source_id, body.authority_epoch, body.schema_version, manifestHash),
    ...allowedTableNames().map(tableName => env.DB.prepare(`
      INSERT OR IGNORE INTO school_replication_baseline_tables
        (baseline_id,table_name,expected_rows,expected_hash)
      VALUES (?,?,-1,'pending')
    `).bind(body.baseline_id, tableName)),
    env.DB.prepare(`
      UPDATE school_migration_state
      SET baseline_started_at=COALESCE(baseline_started_at,CURRENT_TIMESTAMP),
          baseline_source=?, baseline_complete=0, updated_at=CURRENT_TIMESTAMP
      WHERE id=1 AND authority_mode='standby' AND authority_epoch=? AND replication_source_id=?
    `).bind(body.source_id, body.authority_epoch, body.source_id),
  ]);

  const baseline = await env.DB.prepare(
    "SELECT source_id,authority_epoch,schema_version,status,manifest_hash " +
    "FROM school_replication_baselines WHERE baseline_id=?"
  ).bind(body.baseline_id).first();
  if (!baseline || baseline.source_id !== body.source_id ||
      Number(baseline.authority_epoch) !== body.authority_epoch ||
      Number(baseline.schema_version) !== body.schema_version ||
      baseline.manifest_hash !== manifestHash) {
    return json({ ok: false, error: "baseline_id_conflict" }, 409, origin);
  }
  return json({ ok: true, baseline_id: body.baseline_id, status: baseline.status }, 200, origin);
}

async function receiveChunk(body, env, origin) {
  if (!SOURCE_TABLES.has(body.table_name) ||
      typeof body.chunk_id !== "string" || !body.chunk_id.trim() || body.chunk_id.length > 128 ||
      !Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > MAX_BASELINE_ROWS) {
    return json({ ok: false, error: "invalid_baseline_chunk" }, 400, origin);
  }
  const baseline = await env.DB.prepare(
    "SELECT status FROM school_replication_baselines WHERE baseline_id=? AND source_id=? AND authority_epoch=? " +
    "AND NOT EXISTS (SELECT 1 FROM school_replication_baseline_fences WHERE baseline_id=?)"
  ).bind(body.baseline_id, body.source_id, body.authority_epoch, body.baseline_id).first();
  if (!baseline || baseline.status !== "loading") {
    return json({ ok: false, error: "baseline_not_loading" }, 409, origin);
  }

  const seen = new Set();
  const normalized = [];
  for (const row of body.rows) {
    if (!row || typeof row.row_id !== "string" || !row.row_id.trim() ||
        row.row_id.length > 256 || !Number.isSafeInteger(row.row_revision) || row.row_revision < 0 ||
        !row.payload || typeof row.payload !== "object" ||
        Array.isArray(row.payload) || String(row.payload.id) !== row.row_id ||
        containsSensitiveKey(row.payload) || stableJson(row.payload).length > 50 * 1024 ||
        seen.has(row.row_id)) {
      return json({ ok: false, error: "invalid_or_sensitive_baseline_row" }, 400, origin);
    }
    seen.add(row.row_id);
    normalized.push({
      row_id: row.row_id,
      row_revision: row.row_revision,
      row_json: stableJson(row.payload),
      row_hash: await sha256(stableJson(row.payload)),
    });
  }

  const chunkHash = await sha256(stableJson(normalized));
  const existing = await env.DB.prepare(
    "SELECT chunk_hash,row_count FROM school_replication_baseline_chunks " +
    "WHERE baseline_id=? AND table_name=? AND chunk_id=?"
  ).bind(body.baseline_id, body.table_name, body.chunk_id).first();
  if (existing) {
    if (existing.chunk_hash !== chunkHash || Number(existing.row_count) !== normalized.length) {
      return json({ ok: false, error: "baseline_chunk_id_conflict" }, 409, origin);
    }
    return json({ ok: true, duplicate: true, rows: normalized.length }, 200, origin);
  }

  const statements = [
    env.DB.prepare(`
      INSERT OR IGNORE INTO school_replication_baseline_chunks
        (baseline_id,table_name,chunk_id,chunk_hash,row_count)
      SELECT ?,?,?,?,?
      WHERE EXISTS (SELECT 1 FROM school_replication_baselines
        WHERE baseline_id=? AND status='loading' AND source_id=? AND authority_epoch=?)
        AND NOT EXISTS (SELECT 1 FROM school_replication_baseline_fences WHERE baseline_id=?)
    `).bind(body.baseline_id, body.table_name, body.chunk_id, chunkHash, normalized.length,
      body.baseline_id, body.source_id, body.authority_epoch, body.baseline_id),
    ...normalized.map(row => env.DB.prepare(`
      INSERT INTO school_replication_baseline_rows
        (baseline_id,table_name,row_id,row_json,row_hash,row_revision)
      SELECT ?,?,?,?,?,?
      WHERE EXISTS (SELECT 1 FROM school_replication_baseline_chunks
        WHERE baseline_id=? AND table_name=? AND chunk_id=? AND chunk_hash=?)
        AND NOT EXISTS (SELECT 1 FROM school_replication_baseline_fences WHERE baseline_id=?)
      ON CONFLICT(baseline_id,table_name,row_id) DO UPDATE SET
        row_json=excluded.row_json,row_hash=excluded.row_hash,row_revision=excluded.row_revision
    `).bind(body.baseline_id, body.table_name, row.row_id, row.row_json, row.row_hash, row.row_revision,
      body.baseline_id, body.table_name, body.chunk_id, chunkHash, body.baseline_id)),
  ];
  const results = await env.DB.batch(statements);
  if (!Number(results[0]?.meta?.changes || 0)) {
    const confirm = await env.DB.prepare(
      "SELECT chunk_hash,row_count FROM school_replication_baseline_chunks " +
      "WHERE baseline_id=? AND table_name=? AND chunk_id=?"
    ).bind(body.baseline_id, body.table_name, body.chunk_id).first();
    if (!confirm || confirm.chunk_hash !== chunkHash ||
        Number(confirm.row_count) !== normalized.length) {
      return json({ ok: false, error: "baseline_chunk_write_conflict" }, 409, origin);
    }
  }
  return json({ ok: true, duplicate: false, rows: normalized.length }, 200, origin);
}

async function setManifest(body, env, origin) {
  if (!Array.isArray(body.tables) || body.tables.length !== SOURCE_TABLES.size) {
    return json({ ok: false, error: "invalid_baseline_manifest" }, 400, origin);
  }
  const tables = [...body.tables].sort((a,b) => String(a.table_name) < String(b.table_name) ? -1 : String(a.table_name) > String(b.table_name) ? 1 : 0);
  if (stableJson(tables.map(x => x.table_name)) !== stableJson(allowedTableNames()) ||
      tables.some(x => !Number.isSafeInteger(x.expected_rows) || x.expected_rows < 0 ||
        typeof x.expected_hash !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(x.expected_hash))) {
    return json({ ok: false, error: "invalid_baseline_table_manifest" }, 400, origin);
  }
  const manifestHash = await sha256(stableJson(tables));
  if (body.manifest_hash !== manifestHash) {
    return json({ ok: false, error: "baseline_manifest_hash_mismatch" }, 400, origin);
  }
  const baseline = await env.DB.prepare(
    "SELECT status FROM school_replication_baselines WHERE baseline_id=? AND source_id=? AND authority_epoch=? " +
    "AND NOT EXISTS (SELECT 1 FROM school_replication_baseline_fences WHERE baseline_id=?)"
  ).bind(body.baseline_id, body.source_id, body.authority_epoch, body.baseline_id).first();
  if (!baseline || baseline.status !== "loading") {
    return json({ ok: false, error: "baseline_not_loading" }, 409, origin);
  }

  const current = await env.DB.prepare(
    "SELECT table_name,expected_rows,expected_hash FROM school_replication_baseline_tables WHERE baseline_id=?"
  ).bind(body.baseline_id).all();
  const byName = new Map((current.results || []).map(x => [x.table_name, x]));
  for (const item of tables) {
    const old = byName.get(item.table_name);
    if (!old || (Number(old.expected_rows) >= 0 &&
        (Number(old.expected_rows) !== item.expected_rows || old.expected_hash !== item.expected_hash))) {
      return json({ ok: false, error: "baseline_manifest_conflict" }, 409, origin);
    }
  }
  const manifestWrites = await env.DB.batch([
    ...tables.map(item => env.DB.prepare(
      "UPDATE school_replication_baseline_tables SET expected_rows=?,expected_hash=? " +
      "WHERE baseline_id=? AND table_name=? AND (expected_rows=-1 OR (expected_rows=? AND expected_hash=?)) " +
      "AND NOT EXISTS (SELECT 1 FROM school_replication_baseline_fences WHERE baseline_id=?)"
    ).bind(item.expected_rows, item.expected_hash, body.baseline_id,
      item.table_name, item.expected_rows, item.expected_hash, body.baseline_id)),
    env.DB.prepare(
      "UPDATE school_replication_baselines SET manifest_hash=?,expected_tables=?,expected_rows=? " +
      "WHERE baseline_id=? AND status='loading' " +
      "AND NOT EXISTS (SELECT 1 FROM school_replication_baseline_fences WHERE baseline_id=?)"
    ).bind(manifestHash, tables.length,
      tables.reduce((sum, item) => sum + item.expected_rows, 0), body.baseline_id, body.baseline_id),
  ]);
  if (manifestWrites.some(result => !Number(result?.meta?.changes || 0))) {
    return json({ ok: false, error: "baseline_not_loading" }, 409, origin);
  }
  return json({ ok: true, manifest_hash: manifestHash, tables: tables.length }, 200, origin);
}

async function hashStagedTable(DB, baselineId, tableName) {
  const countRow = await DB.prepare(
    "SELECT COUNT(*) AS count FROM school_replication_baseline_rows WHERE baseline_id=? AND table_name=?"
  ).bind(baselineId, tableName).first();
  const count = Number(countRow?.count || 0);
  let canonical = "";
  for (let offset = 0; offset < count; offset += PAGE_SIZE) {
    const page = await DB.prepare(
      "SELECT row_id,row_hash,row_revision FROM school_replication_baseline_rows " +
      "WHERE baseline_id=? AND table_name=? ORDER BY row_id LIMIT ? OFFSET ?"
    ).bind(baselineId, tableName, PAGE_SIZE, offset).all();
    for (const row of page.results || []) canonical += row.row_id + ":" + row.row_revision + ":" + row.row_hash + "\n";
  }
  return { count, hash: await sha256(canonical) };
}

async function completeBaseline(body, env, origin) {
  const baseline = await env.DB.prepare(
    "SELECT status FROM school_replication_baselines WHERE baseline_id=? AND source_id=? AND authority_epoch=?"
  ).bind(body.baseline_id, body.source_id, body.authority_epoch).first();
  if (!baseline) return json({ ok: false, error: "baseline_not_found" }, 404, origin);
  if (baseline.status === "complete") {
    return json({ ok: true, baseline_complete: true, idempotent: true, api_ready: false }, 200, origin);
  }

  const watermarkProof = await env.DB.prepare(
    "SELECT source_id,authority_epoch,snapshot_start_event_seq,watermark,expected_events " +
    "FROM school_replication_watermark_proofs WHERE baseline_id=?"
  ).bind(body.baseline_id).first();
  if (!watermarkProof || watermarkProof.source_id !== body.source_id ||
      Number(watermarkProof.authority_epoch) !== body.authority_epoch ||
      Number(watermarkProof.watermark) < Number(watermarkProof.snapshot_start_event_seq) ||
      !Number.isSafeInteger(Number(watermarkProof.expected_events)) ||
      Number(watermarkProof.expected_events) < 0) {
    return json({ ok: false, error: "exact_watermark_proof_required", baseline_complete: false }, 409, origin);
  }

  // Freeze incoming baseline data before verification. D1 batches serialize
  // this fence with chunk and manifest writes, preventing late chunks from
  // landing after row-count/hash checks but before the final merge.
  await env.DB.prepare(
    "INSERT OR IGNORE INTO school_replication_baseline_fences (baseline_id) " +
    "SELECT baseline_id FROM school_replication_baselines WHERE baseline_id=? AND source_id=? AND authority_epoch=? AND status=?"
  ).bind(body.baseline_id, body.source_id, body.authority_epoch, "loading").run();
  const fence = await env.DB.prepare(
    "SELECT baseline_id FROM school_replication_baseline_fences WHERE baseline_id=?"
  ).bind(body.baseline_id).first();
  if (!fence) return json({ ok: false, error: "baseline_fence_failed" }, 409, origin);

  const tablesResult = await env.DB.prepare(
    "SELECT table_name,expected_rows,expected_hash FROM school_replication_baseline_tables " +
    "WHERE baseline_id=? ORDER BY table_name"
  ).bind(body.baseline_id).all();
  const tables = tablesResult.results || [];
  if (tables.length !== SOURCE_TABLES.size ||
      tables.some(x => Number(x.expected_rows) < 0 || x.expected_hash === "pending")) {
    return json({ ok: false, error: "baseline_manifest_incomplete" }, 409, origin);
  }

  for (const table of tables) {
    const actual = await hashStagedTable(env.DB, body.baseline_id, table.table_name);
    if (actual.count !== Number(table.expected_rows) || actual.hash !== table.expected_hash) {
      return json({
        ok: false,
        error: "baseline_table_verification_failed",
        table_name: table.table_name,
        expected_rows: Number(table.expected_rows),
        actual_rows: actual.count,
      }, 409, origin);
    }
  }

  // Reconcile against rows already present in the standby before declaring
  // the snapshot complete. Never delete rows absent from the source snapshot:
  // they may be newer local state, tombstones, or historical records.
  const reconciliation = {
    tables: tables.length,
    equal_revision_conflicts: 0,
    preserved_newer_rows: 0,
    preserved_rows_absent_from_snapshot: 0,
  };
  for (const table of tables) {
    const audit = await env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM school_replication_baseline_rows b
          JOIN school_rows s ON s.table_name=b.table_name AND s.row_id=b.row_id
          WHERE b.baseline_id=? AND b.table_name=?
            AND s.row_revision=b.row_revision AND COALESCE(s.row_hash,'')<>b.row_hash
        ) AS equal_revision_conflicts,
        (SELECT COUNT(*) FROM school_replication_baseline_rows b
          JOIN school_rows s ON s.table_name=b.table_name AND s.row_id=b.row_id
          WHERE b.baseline_id=? AND b.table_name=?
            AND s.row_revision>b.row_revision
        ) AS preserved_newer_rows,
        (SELECT COUNT(*) FROM school_rows s
          WHERE s.table_name=? AND NOT EXISTS (
            SELECT 1 FROM school_replication_baseline_rows b
            WHERE b.baseline_id=? AND b.table_name=s.table_name AND b.row_id=s.row_id
          )
        ) AS preserved_rows_absent_from_snapshot
    `).bind(
      body.baseline_id, table.table_name,
      body.baseline_id, table.table_name,
      table.table_name, body.baseline_id,
    ).first();
    if (!audit) {
      return json({ ok: false, error: "baseline_reconciliation_audit_failed", table_name: table.table_name }, 409, origin);
    }
    const conflicts = Number(audit.equal_revision_conflicts);
    if (!Number.isSafeInteger(conflicts) || conflicts < 0) {
      return json({ ok: false, error: "baseline_reconciliation_audit_failed", table_name: table.table_name }, 409, origin);
    }
    if (conflicts > 0) {
      return json({
        ok: false,
        error: "baseline_equal_revision_conflict",
        table_name: table.table_name,
        conflict_rows: conflicts,
        baseline_complete: false,
      }, 409, origin);
    }
    const newer = Number(audit.preserved_newer_rows);
    const absent = Number(audit.preserved_rows_absent_from_snapshot);
    if (!Number.isSafeInteger(newer) || newer < 0 || !Number.isSafeInteger(absent) || absent < 0) {
      return json({ ok: false, error: "baseline_reconciliation_audit_failed", table_name: table.table_name }, 409, origin);
    }
    reconciliation.equal_revision_conflicts += conflicts;
    reconciliation.preserved_newer_rows += newer;
    reconciliation.preserved_rows_absent_from_snapshot += absent;
  }

  const mergeStatements = tables.map(table => env.DB.prepare(`
    INSERT INTO school_rows
      (table_name,row_id,row_json,source_updated_at,row_revision,is_deleted,last_event_id,row_hash)
    SELECT table_name,row_id,row_json,CURRENT_TIMESTAMP,row_revision,0,NULL,row_hash
    FROM school_replication_baseline_rows
    WHERE baseline_id=? AND table_name=?
    ON CONFLICT(table_name,row_id) DO UPDATE SET
      row_json=excluded.row_json,
      source_updated_at=excluded.source_updated_at,
      row_hash=excluded.row_hash,
      row_revision=excluded.row_revision,
      is_deleted=0,
      last_event_id=NULL
    WHERE excluded.row_revision > school_rows.row_revision
      AND EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='standby' AND authority_epoch=? AND replication_source_id=?)
  `).bind(body.baseline_id, table.table_name, body.authority_epoch, body.source_id));

  mergeStatements.push(env.DB.prepare(`
    UPDATE school_replication_baselines
    SET status='complete',completed_at=CURRENT_TIMESTAMP
    WHERE baseline_id=? AND status='loading' AND source_id=? AND authority_epoch=?
  `).bind(body.baseline_id, body.source_id, body.authority_epoch));
  mergeStatements.push(env.DB.prepare(`
    UPDATE school_migration_state
    SET baseline_complete=1,baseline_started_at=COALESCE(baseline_started_at,CURRENT_TIMESTAMP),
        baseline_source=?,updated_at=CURRENT_TIMESTAMP
    WHERE id=1 AND authority_mode='standby' AND authority_epoch=? AND replication_source_id=?
  `).bind(body.source_id, body.authority_epoch, body.source_id));

  // The verified live rows are now in school_rows. Drop bulky staging data to
  // keep D1 storage low; retain only the compact baseline manifest summary.
  mergeStatements.push(env.DB.prepare(
    "DELETE FROM school_replication_baseline_rows WHERE baseline_id=?"
  ).bind(body.baseline_id));
  mergeStatements.push(env.DB.prepare(
    "DELETE FROM school_replication_baseline_chunks WHERE baseline_id=?"
  ).bind(body.baseline_id));
  mergeStatements.push(env.DB.prepare(
    "DELETE FROM school_replication_baseline_tables WHERE baseline_id=?"
  ).bind(body.baseline_id));

  await env.DB.batch(mergeStatements);
  const state = await env.DB.prepare(
    "SELECT baseline_complete,authority_mode FROM school_migration_state WHERE id=1"
  ).first();
  if (Number(state?.baseline_complete) !== 1 || state?.authority_mode !== "standby") {
    return json({ ok: false, error: "baseline_state_commit_failed" }, 409, origin);
  }
  return json({
    ok: true,
    baseline_id: body.baseline_id,
    baseline_complete: true,
    tables_verified: tables.length,
    reconciliation,
    api_ready: false,
    teacher_traffic_enabled: false,
  }, 200, origin);
}

export async function handleReplicationBaseline(request, env, origin = "", action = "") {
  const authenticated = await authenticate(request, env, origin);
  if (authenticated.response) return authenticated.response;
  const { body } = authenticated;

  if (action === "begin") return await beginBaseline(body, env, origin);
  if (action === "chunk") return await receiveChunk(body, env, origin);
  if (action === "manifest") return await setManifest(body, env, origin);
  if (action === "complete") return await completeBaseline(body, env, origin);
  return json({ ok: false, error: "unknown_baseline_action" }, 404, origin);
}

export default { fetch: handleReplicationBaseline };
