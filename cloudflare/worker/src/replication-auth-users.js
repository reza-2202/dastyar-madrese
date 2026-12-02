import { json, readLimitedBody, verifySignature } from "./replication-ingest.js";

const USERNAME_RE = /^[\p{L}\p{N}_.@-]{1,128}$/u;
const HASH_RE = /^[A-Za-z0-9_-]{43}$/;
const SALT_RE = /^[A-Za-z0-9_-]{22,86}$/;

function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().normalize("NFKC").toLowerCase() : "";
}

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
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.sync_id || "") ||
      typeof body.final_batch !== "boolean" ||
      !Array.isArray(body.users) || body.users.length > 50 ||
      (body.users.length === 0 && body.final_batch !== true && body.start_only !== true) ||
      (body.start_only === true && (body.users.length !== 0 || body.final_batch !== false))) {
    return { response: json({ ok: false, error: "invalid_auth_replication_envelope" }, 400, origin) };
  }
  const state = await env.DB.prepare(
    "SELECT authority_epoch,authority_mode,replication_source_id,replication_schema_version " +
    "FROM school_migration_state WHERE id=1"
  ).first();
  if (!state || state.authority_mode !== "standby" ||
      Number(state.authority_epoch) !== body.authority_epoch ||
      state.replication_source_id !== body.source_id ||
      Number(state.replication_schema_version) !== body.schema_version) {
    return { response: json({ ok: false, error: "auth_replication_fenced_or_source_mismatch" }, 409, origin) };
  }
  if (body.start_only !== true && (!Number.isSafeInteger(body.sync_generation) || body.sync_generation < 1)) {
    return { response: json({ ok: false, error: "auth_sync_generation_required" }, 400, origin) };
  }
  return { body };
}

export async function handleReplicationAuthSyncStart(request, env, origin = "") {
  const auth = await authenticate(request, env, origin);
  if (auth.response) return auth.response;
  if (auth.body.start_only !== true) return json({ ok: false, error: "auth_sync_start_required" }, 400, origin);
  const started = await env.DB.prepare(`
    INSERT INTO school_auth_sync_state
      (id,generation,active_sync_id,started_at,updated_at)
    VALUES (1,1,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      generation=school_auth_sync_state.generation+1,
      active_sync_id=excluded.active_sync_id,
      started_at=CURRENT_TIMESTAMP,
      updated_at=CURRENT_TIMESTAMP
    RETURNING generation
  `).bind(auth.body.sync_id).first();
  if (!started || !Number.isSafeInteger(Number(started.generation))) {
    return json({ ok: false, error: "auth_sync_generation_unavailable" }, 503, origin);
  }
  return json({ ok: true, sync_id: auth.body.sync_id, sync_generation: Number(started.generation) }, 200, origin);
}

export async function handleReplicationAuthUsers(request, env, origin = "") {
  const auth = await authenticate(request, env, origin);
  if (auth.response) return auth.response;
  const body = auth.body;
  const seen = new Set();
  const statements = [env.DB.prepare(`
    UPDATE school_auth_sync_state SET updated_at=CURRENT_TIMESTAMP
    WHERE id=1 AND generation=? AND active_sync_id=?
  `).bind(body.sync_generation, body.sync_id)];

  for (const user of body.users) {
    if (!user || typeof user !== "object" || Array.isArray(user) ||
        typeof user.user_id !== "string" || !user.user_id.trim() || user.user_id.length > 256 ||
        !Number.isSafeInteger(user.source_revision) || user.source_revision < 0 ||
        !["upsert", "disable"].includes(user.action) || seen.has(user.user_id)) {
      return json({ ok: false, error: "invalid_auth_replication_user" }, 400, origin);
    }
    seen.add(user.user_id);
    if (Object.prototype.hasOwnProperty.call(user, "password") ||
        Object.prototype.hasOwnProperty.call(user, "token") ||
        Object.prototype.hasOwnProperty.call(user, "secret")) {
      return json({ ok: false, error: "plaintext_credentials_forbidden" }, 400, origin);
    }

    if (user.action === "disable") {
      // Revoke only when this disable event advances the mirrored revision.
      // Place this statement before the revision update so stale retries cannot
      // revoke sessions for a newer, still-enabled account.
      statements.push(env.DB.prepare(`
        UPDATE school_auth_sessions
        SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP)
        WHERE user_id=? AND EXISTS (
          SELECT 1 FROM school_auth_sync_state WHERE id=1 AND generation=? AND active_sync_id=?
        ) AND EXISTS (
          SELECT 1 FROM school_auth_users
          WHERE user_id=? AND source_revision < ?
        )
      `) .bind(user.user_id, body.sync_generation, body.sync_id, user.user_id, user.source_revision));
      statements.push(env.DB.prepare(`
        UPDATE school_auth_users
        SET enabled=0,source_revision=?
        WHERE user_id=? AND source_revision < ? AND EXISTS (
          SELECT 1 FROM school_auth_sync_state WHERE id=1 AND generation=? AND active_sync_id=?
        )
      `).bind(user.source_revision, user.user_id, user.source_revision, body.sync_generation, body.sync_id));
      continue;
    }

    const username = normalizeUsername(user.username);
    const role = user.role === "admin" ? "manager" : user.role;
    const classScope = Array.isArray(user.class_scope) ? user.class_scope.map(String) : null;
    if (!username || !USERNAME_RE.test(username) ||
        typeof user.display_name !== "string" || user.display_name.length > 160 ||
        !["manager", "teacher"].includes(role) ||
        !HASH_RE.test(user.password_hash || "") || !SALT_RE.test(user.password_salt || "") ||
        user.password_kdf !== "PBKDF2-SHA256" || user.password_iterations !== 310000 ||
        !classScope || classScope.length > 100 || classScope.some(x => !x || x.length > 128) ||
        user.enabled !== true) {
      return json({ ok: false, error: "invalid_or_unsafe_auth_user" }, 400, origin);
    }

    // Revoke sessions only when this is a genuinely newer auth revision.
    // The predicate is evaluated before the following upsert in the same D1
    // batch; equal/stale retries must not log teachers out.
    statements.push(env.DB.prepare(`
      UPDATE school_auth_sessions
      SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP)
      WHERE user_id=? AND EXISTS (
        SELECT 1 FROM school_auth_sync_state WHERE id=1 AND generation=? AND active_sync_id=?
      ) AND EXISTS (
        SELECT 1 FROM school_auth_users
        WHERE user_id=? AND source_revision < ?
      )
    `) .bind(user.user_id, body.sync_generation, body.sync_id, user.user_id, user.source_revision));

    statements.push(env.DB.prepare(`
      INSERT INTO school_auth_users
        (user_id,username_norm,display_name,password_hash,password_salt,password_kdf,password_iterations,
         role,class_scope_json,enabled,must_reset_password,source_revision,last_seen_sync_id,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,1,0,?,?,CURRENT_TIMESTAMP
      WHERE EXISTS (
        SELECT 1 FROM school_auth_sync_state WHERE id=1 AND generation=? AND active_sync_id=?
      )
      ON CONFLICT(user_id) DO UPDATE SET
        username_norm=excluded.username_norm,
        display_name=excluded.display_name,
        password_hash=excluded.password_hash,
        password_salt=excluded.password_salt,
        password_kdf=excluded.password_kdf,
        password_iterations=excluded.password_iterations,
        role=excluded.role,
        class_scope_json=excluded.class_scope_json,
        enabled=1,
        must_reset_password=0,
        source_revision=excluded.source_revision,
        last_seen_sync_id=excluded.last_seen_sync_id,
        updated_at=CURRENT_TIMESTAMP
      WHERE excluded.source_revision > school_auth_users.source_revision
         OR excluded.last_seen_sync_id IS NOT school_auth_users.last_seen_sync_id
    `).bind(
      user.user_id, username, user.display_name, user.password_hash, user.password_salt, user.password_kdf,
      user.password_iterations, role, JSON.stringify(classScope), user.source_revision, body.sync_id,
      body.sync_generation, body.sync_id
    ));
  }

  if (body.final_batch) {
    // The Edge Function marks final_batch only after every source page was read
    // and delivered. Disable accounts absent from this complete snapshot and
    // revoke their sessions in the same atomic D1 batch.
    statements.push(env.DB.prepare(`
      UPDATE school_auth_sessions
      SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP)
      WHERE user_id IN (
        SELECT user_id FROM school_auth_users
        WHERE enabled=1 AND last_seen_sync_id IS NOT ?
      ) AND EXISTS (
        SELECT 1 FROM school_auth_sync_state WHERE id=1 AND generation=? AND active_sync_id=?
      )
    `).bind(body.sync_id, body.sync_generation, body.sync_id));
    statements.push(env.DB.prepare(`
      UPDATE school_auth_users
      SET enabled=0,updated_at=CURRENT_TIMESTAMP
      WHERE enabled=1 AND last_seen_sync_id IS NOT ? AND EXISTS (
        SELECT 1 FROM school_auth_sync_state WHERE id=1 AND generation=? AND active_sync_id=?
      )
    `).bind(body.sync_id, body.sync_generation, body.sync_id));
  }

  const results = await env.DB.batch(statements);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
    return json({ ok: false, error: "auth_sync_generation_superseded" }, 409, origin);
  }
  // First statement is the generation fence; subsequent statements are conditionally fenced too.
  const updated = results.reduce((sum, item, index) =>
    index > 0 && index % 2 === 0 ? sum + Number(item?.meta?.changes || 0) : sum, 0);
  return json({
    ok: true, received: body.users.length, auth_rows_changed: updated,
    snapshot_finalized: body.final_batch,
  }, 200, origin);
}

export default { fetch: handleReplicationAuthUsers };
