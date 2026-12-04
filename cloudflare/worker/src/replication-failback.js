import { json, readLimitedBody, verifySignature } from "./replication-ingest.js";

const MAX_BATCH = 50;
const BACKUP_SOURCE_ID = "cloudflare-school-backup";

async function authenticate(request, env, origin) {
  if (!env.DB || typeof env.REPLICATION_HMAC_SECRET !== "string" ||
      env.REPLICATION_HMAC_SECRET.length < 32 ||
      (env.REPLICATION_BACKUP_SOURCE_ID || BACKUP_SOURCE_ID) !== BACKUP_SOURCE_ID) {
    return { response: json({ ok: false, error: "failback_receiver_not_configured" }, 503, origin) };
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
  if (!body || body.schema_version !== 1 || body.source_id !== BACKUP_SOURCE_ID ||
      !Number.isSafeInteger(body.authority_epoch) || body.authority_epoch < 1 ||
      !["start", "claim", "ack", "complete"].includes(body.action)) {
    return { response: json({ ok: false, error: "invalid_failback_envelope" }, 400, origin) };
  }
  const state = await env.DB.prepare(
    "SELECT authority_epoch,authority_mode,baseline_complete,replication_source_id " +
    "FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || Number(state.authority_epoch) !== body.authority_epoch) {
    return { response: json({ ok: false, error: "failback_epoch_mismatch" }, 409, origin) };
  }
  return { body, state };
}

async function startFailback(body, state, env, origin) {
  if (state.authority_mode === "failback") {
    return json({ ok: true, authority_mode: "failback", authority_epoch: body.authority_epoch, idempotent: true }, 200, origin);
  }
  if (state.authority_mode !== "backup_active" || Number(state.baseline_complete) !== 1) {
    return json({ ok: false, error: "backup_not_active_or_baseline_incomplete" }, 409, origin);
  }
  const result = await env.DB.prepare(
    "UPDATE school_migration_state SET authority_mode='failback',updated_at=CURRENT_TIMESTAMP " +
    "WHERE id=1 AND authority_mode='backup_active' AND authority_epoch=? AND baseline_complete=1"
  ).bind(body.authority_epoch).run();
  if (!Number(result?.meta?.changes || 0)) {
    const current = await env.DB.prepare(
      "SELECT authority_mode,authority_epoch FROM school_migration_state WHERE id=1"
    ).first();
    if (current?.authority_mode !== "failback" || Number(current.authority_epoch) !== body.authority_epoch) {
      return json({ ok: false, error: "could_not_fence_backup_for_failback" }, 409, origin);
    }
  }
  return json({ ok: true, authority_mode: "failback", authority_epoch: body.authority_epoch }, 200, origin);
}

async function claimFailback(body, state, env, origin) {
  if (state.authority_mode !== "failback") {
    return json({ ok: false, error: "backup_not_fenced_for_failback" }, 409, origin);
  }
  const limit = Number.isSafeInteger(body.limit) ? body.limit : 25;
  if (limit < 1 || limit > MAX_BATCH) return json({ ok: false, error: "invalid_claim_limit" }, 400, origin);

  const lockToken = crypto.randomUUID();
  await env.DB.prepare(`
    UPDATE school_change_journal
    SET failback_attempts=failback_attempts+1,
        failback_locked_until=datetime(CURRENT_TIMESTAMP,'+90 seconds'),
        failback_lock_token=?
    WHERE change_id IN (
      SELECT change_id FROM school_change_journal
      WHERE direction='backup_to_primary' AND sync_status='pending'
        AND failback_next_attempt_at<=CURRENT_TIMESTAMP
        AND authority_epoch=?
        AND (failback_locked_until IS NULL OR failback_locked_until<CURRENT_TIMESTAMP)
      ORDER BY table_name,row_id,row_revision,change_id
      LIMIT ?
    )
      AND direction='backup_to_primary' AND sync_status='pending'
      AND authority_epoch=?
      AND (failback_locked_until IS NULL OR failback_locked_until<CURRENT_TIMESTAMP)
      AND EXISTS (SELECT 1 FROM school_migration_state
        WHERE id=1 AND authority_mode='failback' AND authority_epoch=?)
  `).bind(lockToken, body.authority_epoch, limit, body.authority_epoch, body.authority_epoch).run();

  const claimed = await env.DB.prepare(
    "SELECT change_id,table_name,row_id,operation,payload_json,occurred_at,row_revision," +
    "schema_version,authority_epoch,failback_lock_token " +
    "FROM school_change_journal WHERE failback_lock_token=? AND direction='backup_to_primary' " +
    "AND sync_status='pending' AND authority_epoch=? " +
    "ORDER BY table_name,row_id,row_revision,change_id"
  ).bind(lockToken, body.authority_epoch).all();

  const events = (claimed.results || []).map(row => {
    let payload = null;
    if (row.payload_json !== null && row.payload_json !== undefined) {
      try { payload = JSON.parse(row.payload_json); } catch { payload = undefined; }
    }
    return {
      event_id: row.change_id,
      authority_epoch: Number(row.authority_epoch),
      schema_version: Number(row.schema_version),
      table_name: row.table_name,
      row_id: row.row_id,
      operation: row.operation,
      row_revision: Number(row.row_revision),
      occurred_at: row.occurred_at,
      payload,
      lock_token: row.failback_lock_token,
    };
  });
  if (events.some(event => event.payload === undefined)) {
    return json({ ok: false, error: "corrupt_failback_journal_payload" }, 500, origin);
  }

  const [remaining, total] = await Promise.all([
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal " +
      "WHERE direction='backup_to_primary' AND sync_status<>'applied'"
    ).first(),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal " +
      "WHERE direction='backup_to_primary' AND authority_epoch=?"
    ).bind(body.authority_epoch).first(),
  ]);
  return json({
    ok: true,
    claimed: events.length,
    remaining: Number(remaining?.count || 0),
    total_events: Number(total?.count || 0),
    events,
  }, 200, origin);
}

async function acknowledgeFailback(body, state, env, origin) {
  if (state.authority_mode !== "failback" || !Array.isArray(body.events) ||
      body.events.length < 1 || body.events.length > MAX_BATCH ||
      typeof body.success !== "boolean") {
    return json({ ok: false, error: "invalid_failback_acknowledgement" }, 400, origin);
  }
  const ids = new Set();
  const statements = [];
  for (const event of body.events) {
    if (!event || typeof event.event_id !== "string" ||
        typeof event.lock_token !== "string" || ids.has(event.event_id)) {
      return json({ ok: false, error: "invalid_failback_ack_event" }, 400, origin);
    }
    ids.add(event.event_id);
    if (body.success) {
      statements.push(env.DB.prepare(
        "UPDATE school_change_journal SET sync_status='applied',failback_locked_until=NULL," +
        "failback_lock_token=NULL,failback_last_error=NULL " +
        "WHERE change_id=? AND failback_lock_token=? AND direction='backup_to_primary' " +
        "AND sync_status='pending' AND authority_epoch=?"
      ).bind(event.event_id, event.lock_token, body.authority_epoch));
    } else {
      statements.push(env.DB.prepare(
        "UPDATE school_change_journal SET failback_next_attempt_at=datetime(CURRENT_TIMESTAMP," +
        "'+' || MIN(3600,5 * (1 << MIN(failback_attempts,9))) || ' seconds')," +
        "failback_locked_until=NULL,failback_lock_token=NULL,failback_last_error=? " +
        "WHERE change_id=? AND failback_lock_token=? AND direction='backup_to_primary' " +
        "AND sync_status='pending' AND authority_epoch=?"
      ).bind(String(body.error || "failback delivery failed").slice(0,400),
        event.event_id,event.lock_token,body.authority_epoch));
    }
  }
  const results = await env.DB.batch(statements);
  const updated = results.reduce((sum, item) => sum + Number(item?.meta?.changes || 0), 0);
  if (updated !== statements.length) {
    return json({ ok: false, error: "failback_ack_lock_mismatch", updated }, 409, origin);
  }
  return json({ ok: true, acknowledged: updated }, 200, origin);
}

async function completeFailback(body, state, env, origin) {
  const newEpoch = body.new_authority_epoch;
  if (Number.isSafeInteger(newEpoch) && newEpoch === body.authority_epoch + 1 &&
      state.authority_mode === "standby" && Number(state.authority_epoch) === newEpoch) {
    return json({ ok: true, authority_mode: "standby", authority_epoch: newEpoch, idempotent: true }, 200, origin);
  }
  if (state.authority_mode !== "failback" || !Number.isSafeInteger(newEpoch) ||
      newEpoch !== body.authority_epoch + 1) {
    return json({ ok: false, error: "invalid_failback_completion" }, 409, origin);
  }
  const pending = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM school_change_journal " +
    "WHERE direction='backup_to_primary' AND sync_status<>'applied'"
  ).first();
  if (Number(pending?.count || 0) !== 0) {
    return json({ ok: false, error: "failback_queue_not_drained", remaining: Number(pending?.count || 0) }, 409, origin);
  }
  const result = await env.DB.prepare(
    "UPDATE school_migration_state SET authority_mode='standby',authority_epoch=?," +
    "baseline_complete=1,updated_at=CURRENT_TIMESTAMP " +
    "WHERE id=1 AND authority_mode='failback' AND authority_epoch=?"
  ).bind(newEpoch, body.authority_epoch).run();
  if (!Number(result?.meta?.changes || 0)) {
    return json({ ok: false, error: "failback_completion_fence_mismatch" }, 409, origin);
  }
  return json({ ok: true, authority_mode: "standby", authority_epoch: newEpoch }, 200, origin);
}

export async function handleReplicationFailback(request, env, origin = "") {
  const auth = await authenticate(request, env, origin);
  if (auth.response) return auth.response;
  const { body, state } = auth;
  if (body.action === "start") return await startFailback(body, state, env, origin);
  if (body.action === "claim") return await claimFailback(body, state, env, origin);
  if (body.action === "ack") return await acknowledgeFailback(body, state, env, origin);
  if (body.action === "complete") return await completeFailback(body, state, env, origin);
  return json({ ok: false, error: "unknown_failback_action" }, 404, origin);
}
