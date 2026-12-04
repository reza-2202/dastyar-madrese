import { handleReplicationIngest, readReceiverWatermarkInventory, verifyReceiverWatermarkManifestPage, recordVerifiedWatermarkProof } from "./replication-ingest.js";
import { handleReplicationBaseline } from "./replication-baseline.js";
import { handleReplicationAuthUsers, handleReplicationAuthSyncStart } from "./replication-auth-users.js";
import { handleReplicationFailback } from "./replication-failback.js";
import { handleStorageReplication, handleStorageBaselineComplete } from "./storage-replication.js";
import { handlePostgrestRead } from "./postgrest-read.js";
import { handlePostgrestMutation } from "./postgrest-mutation.js";
import { handleRealtimeChanges } from "./realtime-changes.js";

const ALLOWED_ORIGINS = new Set(["https://reza-2202.github.io"]);
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const RATE_WINDOW_SECONDS = 15 * 60;
const RATE_LIMIT = 8;
const PBKDF2_ITERATIONS = 310000;
const MAX_MIGRATION_BODY_BYTES = 256 * 1024;
const MAX_AUTH_BODY_BYTES = 4 * 1024;
const CORS_ALLOWED_METHODS = "GET,POST,PUT,PATCH,DELETE,OPTIONS";
const CORS_ALLOWED_HEADERS = "accept-profile,apikey,authorization,cache-control,content-profile,content-type,prefer,range,x-client-info,x-upsert,x-storage-bucket,x-storage-key,x-storage-event-id,x-storage-revision,x-storage-sha256,x-storage-baseline-id,x-authority-epoch,idempotency-key,x-idempotency-key";

function response(data, status = 200, origin = "") {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Vary": "Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = CORS_ALLOWED_METHODS;
    headers["Access-Control-Allow-Headers"] = CORS_ALLOWED_HEADERS;
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function b64url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function derivePassword(password, salt, iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return b64url(bits);
}
function safeEqual(a, b) {
  const aa = new TextEncoder().encode(String(a));
  const bb = new TextEncoder().encode(String(b));
  let diff = aa.length ^ bb.length;
  const n = Math.max(aa.length, bb.length);
  for (let i = 0; i < n; i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
function jsonParse(value, fallback) {
  try { return JSON.parse(value); } catch { return fallback; }
}
async function readLimitedText(request, maxBytes) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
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

// Finance amounts are entered and displayed as whole Iranian Toman in the school PWA.
 // Keep them as safe integers end-to-end; never coerce strings or fractional JSON numbers.
export function parseTomanAmount(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().normalize("NFKC").toLowerCase() : "";
}
async function audit(db, userId, eventType, success, detail = null) {
  await db.prepare(
    "INSERT INTO school_auth_audit(event_id,user_id,event_type,success,detail_json) VALUES(?,?,?,?,?)"
  ).bind(crypto.randomUUID(), userId || null, eventType, success ? 1 : 0, detail ? JSON.stringify(detail) : null).run();
}
async function requestFingerprint(request, username) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await sha256(ip + "|" + username);
  return b64url(digest);
}
async function rateLimited(db, fingerprint, now) {
  await db.prepare(`
    INSERT INTO school_auth_rate_limits(fingerprint,window_started_at,attempts,updated_at)
    VALUES(?,?,1,?)
    ON CONFLICT(fingerprint) DO UPDATE SET
      attempts = CASE WHEN excluded.window_started_at < school_auth_rate_limits.window_started_at
        OR excluded.window_started_at - school_auth_rate_limits.window_started_at >= ?
        THEN 1 ELSE school_auth_rate_limits.attempts + 1 END,
      window_started_at = CASE WHEN excluded.window_started_at < school_auth_rate_limits.window_started_at
        OR excluded.window_started_at - school_auth_rate_limits.window_started_at >= ?
        THEN excluded.window_started_at ELSE school_auth_rate_limits.window_started_at END,
      updated_at = excluded.updated_at
  `).bind(fingerprint, now, now, RATE_WINDOW_SECONDS, RATE_WINDOW_SECONDS).run();
  const row = await db.prepare("SELECT attempts,window_started_at FROM school_auth_rate_limits WHERE fingerprint=?").bind(fingerprint).first();
  return Number(row?.attempts || 0) > RATE_LIMIT;
}
async function authenticate(request, env) {
  const header = request.headers.get("Authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(header);
  if (!match) return null;
  const tokenHash = b64url(await sha256(match[1]));
  const row = await env.DB.prepare(`
    SELECT s.session_id,s.user_id,s.source_revision AS session_source_revision,
      u.source_revision,u.username_norm,u.display_name,u.role,u.class_scope_json,u.enabled,u.must_reset_password,s.expires_at
    FROM school_auth_sessions s JOIN school_auth_users u ON u.user_id=s.user_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL
  `).bind(tokenHash).first();
  const expiresAt = Date.parse(row?.expires_at || "");
  if (!row || Number(row.enabled) !== 1 || !Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
      !["manager", "teacher"].includes(row.role) ||
      !Number.isSafeInteger(Number(row.source_revision)) ||
      Number(row.session_source_revision) !== Number(row.source_revision)) return null;
  const parsedClassScope = jsonParse(row.class_scope_json, []);
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    username: row.username_norm,
    displayName: row.display_name || "",
    role: row.role,
    classScope: Array.isArray(parsedClassScope) ? parsedClassScope : [],
    mustResetPassword: Number(row.must_reset_password) === 1
  };
}
async function login(request, env, origin) {
  const raw = await readLimitedText(request, MAX_AUTH_BODY_BYTES);
  if (raw === null) return response({ ok: false, error: "payload_too_large" }, 413, origin);
  const body = jsonParse(raw, null);
  const username = normalizeUsername(body?.username);
  const password = body?.password;
  if (!username || username.length > 128 || typeof password !== "string" || password.length < 1 || password.length > 256) {
    return response({ ok: false, error: "invalid_credentials" }, 400, origin);
  }
  const now = Math.floor(Date.now() / 1000);
  const fingerprint = await requestFingerprint(request, username);
  if (await rateLimited(env.DB, fingerprint, now)) {
    await audit(env.DB, null, "login_rate_limited", false);
    return response({ ok: false, error: "too_many_attempts" }, 429, origin);
  }
  const user = await env.DB.prepare(`
    SELECT user_id,username_norm,display_name,password_hash,password_salt,password_kdf,password_iterations,role,class_scope_json,enabled,must_reset_password,source_revision
    FROM school_auth_users WHERE username_norm=?
  `).bind(username).first();
  // Always perform one PBKDF2 derivation, including for unknown/disabled users.
  // This reduces username/account-state timing differences during login.
  let usablePasswordRecord = false;
  let salt = new Uint8Array(16);
  let iterations = PBKDF2_ITERATIONS;
  if (user && Number(user.enabled) === 1 && user.password_kdf === "PBKDF2-SHA256" &&
      Number(user.password_iterations) >= 100000 && Number(user.password_iterations) <= 1000000 &&
      typeof user.password_salt === "string" && typeof user.password_hash === "string") {
    try {
      const decodedSalt = fromB64url(user.password_salt);
      if (decodedSalt.length >= 16 && decodedSalt.length <= 64) {
        salt = decodedSalt;
        iterations = Number(user.password_iterations);
        usablePasswordRecord = true;
      }
    } catch {
      // Treat malformed credential records like unknown accounts.
    }
  }
  const candidate = await derivePassword(password, salt, iterations);
  const valid = usablePasswordRecord && safeEqual(candidate, user.password_hash);
  if (!valid) {
    await audit(env.DB, user?.user_id || null, "login_failed", false);
    return response({ ok: false, error: "invalid_credentials" }, 401, origin);
  }

  // Never issue a session for an unsupported role or malformed class scope.
  // This is a second fail-closed boundary even though the replication receiver
  // already validates mirrored account records.
  const classScope = jsonParse(user.class_scope_json, null);
  const validClassScope = Array.isArray(classScope) && classScope.length <= 100 &&
    classScope.every(value => typeof value === "string" && value.length > 0 && value.length <= 128);
  if (!["manager", "teacher"].includes(user.role) || !validClassScope) {
    await audit(env.DB, user.user_id, "login_rejected_invalid_account_scope", false);
    return response({ ok: false, error: "invalid_credentials" }, 401, origin);
  }

  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = b64url(tokenBytes);
  const tokenHash = b64url(await sha256(token));
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO school_auth_sessions(session_id,user_id,token_hash,expires_at,user_agent_hash,source_revision) VALUES(?,?,?,?,?,?)"
  ).bind(crypto.randomUUID(), user.user_id, tokenHash, expiresAt,
    b64url(await sha256(request.headers.get("User-Agent") || "")), Number(user.source_revision)).run();
  await env.DB.prepare("UPDATE school_auth_users SET last_login_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.user_id).run();
  await audit(env.DB, user.user_id, "login_succeeded", true);
  return response({
    ok: true, token, expires_at: expiresAt,
    user: { id: user.user_id, username: user.username_norm, full_name: user.display_name || "", role: user.role,
      class_scope: classScope, must_reset_password: Number(user.must_reset_password) === 1 }
  }, 200, origin);
}
async function changePassword(request, env, auth, origin) {
  const raw = await readLimitedText(request, MAX_AUTH_BODY_BYTES);
  if (raw === null) return response({ ok: false, error: "payload_too_large" }, 413, origin);
  const body = jsonParse(raw, null);
  if (typeof body?.current_password !== "string" || body.current_password.length < 1 || body.current_password.length > 256 ||
      typeof body?.new_password !== "string" || body.new_password.length < 12 || body.new_password.length > 256) {
    return response({ ok: false, error: "password_must_be_12_to_256_chars" }, 400, origin);
  }
  const now = Math.floor(Date.now() / 1000);
  const fingerprint = await requestFingerprint(request, auth.username);
  if (await rateLimited(env.DB, fingerprint, now)) {
    await audit(env.DB, auth.userId, "password_change_rate_limited", false);
    return response({ ok: false, error: "too_many_attempts" }, 429, origin);
  }
  const user = await env.DB.prepare("SELECT password_hash,password_salt,password_iterations,password_kdf FROM school_auth_users WHERE user_id=?").bind(auth.userId).first();
  if (!user || user.password_kdf !== "PBKDF2-SHA256" ||
      typeof user.password_hash !== "string" ||
      !Number.isInteger(Number(user.password_iterations)) ||
      Number(user.password_iterations) < 100000 || Number(user.password_iterations) > 1000000 ||
      typeof user.password_salt !== "string") {
    return response({ ok: false, error: "password_change_unavailable" }, 503, origin);
  }
  let currentSalt;
  try {
    currentSalt = fromB64url(user.password_salt);
  } catch {
    return response({ ok: false, error: "password_change_unavailable" }, 503, origin);
  }
  if (currentSalt.length < 16 || currentSalt.length > 64) {
    return response({ ok: false, error: "password_change_unavailable" }, 503, origin);
  }
  const current = await derivePassword(body.current_password, currentSalt, Number(user.password_iterations));
  if (!safeEqual(current, user.password_hash)) {
    await audit(env.DB, auth.userId, "password_change_failed", false);
    return response({ ok: false, error: "invalid_credentials" }, 401, origin);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(body.new_password, salt);
  // D1 batch is transactional: a password change must never commit without revoking
  // every existing session and recording the audit event.
  await env.DB.batch([
    env.DB.prepare("UPDATE school_auth_users SET password_hash=?,password_salt=?,password_kdf='PBKDF2-SHA256',password_iterations=?,must_reset_password=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?")
      .bind(hash, b64url(salt), PBKDF2_ITERATIONS, auth.userId),
    env.DB.prepare("UPDATE school_auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL")
      .bind(auth.userId),
    env.DB.prepare("INSERT INTO school_auth_audit(event_id,user_id,event_type,success,detail_json) VALUES(?,?,?,?,?)")
      .bind(crypto.randomUUID(), auth.userId, "password_changed", 1, null)
  ]);
  return response({ ok: true, sessions_revoked: true, message: "login_again" }, 200, origin);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      if (!ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
      const requestedMethod = (request.headers.get("Access-Control-Request-Method") || "").toUpperCase();
      const allowedMethods = new Set(CORS_ALLOWED_METHODS.split(","));
      if (!allowedMethods.has(requestedMethod)) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
      const allowedHeaders = new Set(CORS_ALLOWED_HEADERS.split(",").map(value => value.trim().toLowerCase()));
      const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
        .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
      if (requestedHeaders.some(header => !allowedHeaders.has(header))) {
        return new Response(null, { status: 403, headers: { Vary: "Origin" } });
      }
      return new Response(null, { status: 204, headers: {
        "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": CORS_ALLOWED_METHODS,
        "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS, "Access-Control-Max-Age": "600", Vary: "Origin"
      }});
    }
    try {
      if (url.pathname === "/health" && request.method === "GET") {
        await env.DB.prepare("SELECT 1").first();
        // Infrastructure health is not the same as school API readiness.
        // Binary storage is explicitly deferred for this school failover scope.
        let storageComplete = false;
        try {
          const storageState = await env.DB.prepare(
            "SELECT storage_complete FROM school_migration_state WHERE id=1"
          ).first();
          storageComplete = Number(storageState?.storage_complete) === 1;
        } catch { /* Missing migration is a closed readiness gate. */ }
        return response({
          ok: true,
          server: "dastyar-school-sync-server",
          database: "connected",
          mode: "school-failover-crud-partial",
          supabase_preserved: true,
          api_ready: false,
          baseline_complete: false,
          storage_complete: storageComplete,
          storage_change_sync_ready: false,
          binary_storage_deferred: true,
          reverse_sync_ready: false,
          teacher_traffic_enabled: false,
          readiness_blockers: [
            "postgrest_write_api_partial_crud_scope",
            "pwa_write_resource_coverage_incomplete",
            "postgrest_read_api_requires_verified_baseline_and_resource_enablement",
            "rpc_compatibility_not_implemented",
            "edge_functions_not_implemented",
            "realtime_replacement_not_implemented",
            "role_and_class_scope_partial_resource_coverage",
            "pwa_password_login_bridge_not_implemented",
            "parent_contacts_primary_mapping_unresolved",
            "baseline_not_verified",
            "reverse_sync_not_enabled"
          ],
          readiness_reason: "school_api_contract_schema_authorization_baseline_and_reverse_sync_not_ready_binary_storage_deferred"
        }, 200, origin);
      }
      if (url.pathname === "/replication/watermark-inventory" && request.method === "GET") {
        if (!env.MIGRATION_TOKEN) return response({ ok: false, error: "migration_auth_not_configured" }, 503, origin);
        const supplied = request.headers.get("Authorization") || "";
        if (!safeEqual(supplied, "Bearer " + env.MIGRATION_TOKEN)) {
          return response({ ok: false, error: "unauthorized" }, 401, origin);
        }
        const watermarkRaw = url.searchParams.get("watermark");
        const expectedRaw = url.searchParams.get("expected_count");
        if (!watermarkRaw || !/^\d+$/.test(watermarkRaw) ||
            (expectedRaw !== null && !/^\d+$/.test(expectedRaw))) {
          return response({ ok: false, error: "invalid_watermark_inventory_arguments" }, 400, origin);
        }
        const watermark = Number(watermarkRaw);
        const expectedCount = expectedRaw === null ? null : Number(expectedRaw);
        if (!Number.isSafeInteger(watermark) ||
            (expectedCount !== null && !Number.isSafeInteger(expectedCount))) {
          return response({ ok: false, error: "invalid_watermark_inventory_arguments" }, 400, origin);
        }
        const inventory = await readReceiverWatermarkInventory(env.DB, watermark, expectedCount);
        return response({
          ok: true,
          inventory,
          exact_source_event_set_proven: false,
          note: "Count and sequence uniqueness are necessary checks only; compare a source-generated event manifest before declaring watermark catch-up complete."
        }, 200, origin);
      }
      if (url.pathname === "/replication/watermark-manifest/page" && request.method === "POST") {
        return await verifyReceiverWatermarkManifestPage(request, env, origin);
      }
      if (url.pathname === "/replication/watermark-manifest/complete" && request.method === "POST") {
        return await recordVerifiedWatermarkProof(request, env, origin);
      }
      if (url.pathname === "/replication/ingest" && request.method === "POST") {
        return await handleReplicationIngest(request, env, origin);
      }
      if (request.method === "POST" && url.pathname.startsWith("/replication/baseline/")) {
        const action = url.pathname.slice("/replication/baseline/".length);
        return await handleReplicationBaseline(request, env, origin, action);
      }
      if (url.pathname === "/replication/auth-sync/start" && request.method === "POST") {
        return await handleReplicationAuthSyncStart(request, env, origin);
      }
      if (url.pathname === "/replication/auth-users" && request.method === "POST") {
        return await handleReplicationAuthUsers(request, env, origin);
      }
      if (url.pathname === "/replication/failback" && request.method === "POST") {
        return await handleReplicationFailback(request, env, origin);
      }
      if (url.pathname === "/replication/storage/put" && request.method === "PUT") {
        if (env.STORAGE_REPLICATION_ENABLED !== "true") return response({ ok: false, error: "storage_replication_disabled" }, 503, origin);
        return await handleStorageReplication(request, env, origin, "put");
      }
      if (url.pathname === "/replication/storage/delete" && request.method === "POST") {
        if (env.STORAGE_REPLICATION_ENABLED !== "true") return response({ ok: false, error: "storage_replication_disabled" }, 503, origin);
        return await handleStorageReplication(request, env, origin, "delete");
      }
      if (url.pathname === "/replication/storage/complete" && request.method === "POST") {
        if (env.STORAGE_REPLICATION_ENABLED !== "true") return response({ ok: false, error: "storage_replication_disabled" }, 503, origin);
        return await handleStorageBaselineComplete(request, env, origin);
      }
      if (url.pathname === "/realtime/changes" && request.method === "GET") {
        const auth = await authenticate(request, env);
        if (!auth) return response({ ok: false, error: "unauthorized" }, 401, origin);
        if (auth.mustResetPassword) return response({ ok: false, error: "password_reset_required" }, 403, origin);
        return await handleRealtimeChanges(request, env, auth, origin);
      }
      if (url.pathname === "/auth/login" && request.method === "POST") return await login(request, env, origin);
      if (url.pathname === "/auth/me" && request.method === "GET") {
        const auth = await authenticate(request, env);
        if (!auth) return response({ ok: false, error: "unauthorized" }, 401, origin);
        return response({ ok: true, user: { id: auth.userId, username: auth.username, full_name: auth.displayName, role: auth.role,
          class_scope: auth.classScope, must_reset_password: auth.mustResetPassword } }, 200, origin);
      }
      if (url.pathname === "/auth/password" && request.method === "POST") {
        const auth = await authenticate(request, env);
        if (!auth) return response({ ok: false, error: "unauthorized" }, 401, origin);
        return await changePassword(request, env, auth, origin);
      }
      if (url.pathname === "/auth/logout" && request.method === "POST") {
        const auth = await authenticate(request, env);
        if (!auth) return response({ ok: true, revoked: false }, 200, origin);
        await env.DB.prepare("UPDATE school_auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE session_id=?").bind(auth.sessionId).run();
        await audit(env.DB, auth.userId, "logout", true);
        return response({ ok: true, revoked: true }, 200, origin);
      }
      if (url.pathname === "/migration/status" && request.method === "GET") {
        if (!env.MIGRATION_TOKEN) return response({ ok: false, error: "migration_auth_not_configured" }, 503, origin);
        const supplied = request.headers.get("Authorization") || "";
        if (!safeEqual(supplied, "Bearer " + env.MIGRATION_TOKEN)) return response({ ok: false, error: "unauthorized" }, 401, origin);
        const state = await env.DB.prepare("SELECT * FROM school_migration_state WHERE id=1").first();
        const pending = await env.DB.prepare("SELECT COUNT(*) AS count FROM school_change_journal WHERE sync_status='pending'").first();
        const rows = await env.DB.prepare("SELECT COUNT(*) AS count FROM school_rows").first();
        return response({ ok: true, state, pending_changes: Number(pending?.count || 0), baseline_rows: Number(rows?.count || 0) }, 200, origin);
      }
      if (url.pathname === "/migration/changes") {
        if (!env.MIGRATION_TOKEN) return response({ ok: false, error: "migration_auth_not_configured" }, 503, origin);
        const supplied = request.headers.get("Authorization") || "";
        if (!safeEqual(supplied, "Bearer " + env.MIGRATION_TOKEN)) return response({ ok: false, error: "unauthorized" }, 401, origin);
        if (request.method === "GET") {
          const after = url.searchParams.get("after") || "";
          if (after.length > 128) return response({ ok: false, error: "invalid_cursor" }, 400, origin);
          const q = await env.DB.prepare("SELECT * FROM school_change_journal WHERE sync_status='pending' AND change_id>? ORDER BY change_id LIMIT 100").bind(after).all();
          return response({ ok: true, changes: q.results || [] }, 200, origin);
        }
        if (request.method === "POST") {
          const raw = await readLimitedText(request, MAX_MIGRATION_BODY_BYTES);
          if (raw === null) return response({ ok: false, error: "payload_too_large" }, 413, origin);
          const body = jsonParse(raw, null);
          if (!Array.isArray(body?.changes) || body.changes.length < 1 || body.changes.length > 100) {
            return response({ ok: false, error: "changes_must_be_1_to_100" }, 400, origin);
          }
          const allowed = new Set(["sa_classes","sa_students","sa_attendance","sa_scores","sa_competencies","sa_activities","sa_evaluations","sa_discipline","sa_finance","sa_parent_portal_packages","sa_weekly_schedules","sa_achievements","sa_student_guidance","sa_homework_tasks","sa_homework_feedback","sa_class_homework","sa_class_homework_feedback","sa_teacher_parent_link_permission"]);
          const statements = [];
          for (const change of body.changes) {
            if (!change || typeof change.change_id !== "string" || change.change_id.length > 128 ||
                typeof change.source_device !== "string" || change.source_device.length > 128 ||
                typeof change.row_id !== "string" || change.row_id.length > 256 ||
                !allowed.has(change.table_name) || !["insert","update","delete"].includes(change.operation) ||
                typeof change.occurred_at !== "string" || JSON.stringify(change.payload ?? null).length > 50000) {
              return response({ ok: false, error: "invalid_change" }, 400, origin);
            }
            statements.push(env.DB.prepare("INSERT OR IGNORE INTO school_change_journal(change_id,source_device,table_name,row_id,operation,payload,occurred_at,sync_status) VALUES(?,?,?,?,?,?,?,'pending')")
              .bind(change.change_id, change.source_device, change.table_name, change.row_id, change.operation, JSON.stringify(change.payload ?? null), change.occurred_at));
          }
          const results = await env.DB.batch(statements);
          const accepted = results.reduce((total, result) => total + Number(result?.meta?.changes || 0), 0);
          return response({ ok: true, accepted, duplicates: statements.length - accepted }, 200, origin);
        }
        return response({ ok: false, error: "method_not_allowed" }, 405, origin);
      }
      // Supabase RPC lives under /rest/v1/rpc/, not only the legacy /rpc/ path.
      // Keep it explicitly closed until credential-safe RPC compatibility is implemented.
      if (url.pathname === "/rest/v1/rpc" || url.pathname.startsWith("/rest/v1/rpc/")) {
        return response({ ok: false, error: "service_not_implemented", retryable: false }, 501, origin);
      }
      if (url.pathname.startsWith("/rest/v1/")) {
        const auth = await authenticate(request, env);
        if (!auth) return response({ ok: false, error: "unauthorized" }, 401, origin);
        if (auth.mustResetPassword) {
          return response({ ok: false, error: "password_reset_required" }, 403, origin);
        }
        if (request.method === "GET") return await handlePostgrestRead(request, env, auth, origin);
        if (["POST", "PATCH", "DELETE"].includes(request.method)) {
          return await handlePostgrestMutation(request, env, auth, origin);
        }
        return response({ ok: false, error: "method_not_allowed" }, 405, origin);
      }
      // Unknown/unsupported school data routes remain fail-closed; the authenticated /rest/v1 table handlers above have their own readiness and resource gates.
      if (url.pathname.startsWith("/rest/") || url.pathname.startsWith("/storage/") || url.pathname.startsWith("/rpc/") || url.pathname.startsWith("/functions/")) {
        return response({ ok: false, error: "service_not_implemented", retryable: false }, 501, origin);
      }
      return response({ ok: false, error: "not_found", available: ["GET /health", "POST /auth/login", "GET /auth/me", "POST /auth/password", "POST /auth/logout"] }, 404, origin);
    } catch (error) {
      // Do not leak SQL errors, tokens, or request payloads to clients.
      return response({ ok: false, error: "internal_error" }, 500, origin);
    }
  },

  // Scheduled credential mirror. It remains inert until both secrets are explicitly configured.
  async scheduled(controller, env) {
    if (!env.AUTH_SYNC_FUNCTION_URL || !env.AUTH_SYNC_TRIGGER_SECRET) return;
    const result = await fetch(env.AUTH_SYNC_FUNCTION_URL, {
      method: "POST",
      headers: { "X-School-Auth-Sync-Secret": env.AUTH_SYNC_TRIGGER_SECRET }
    });
    if (!result.ok) throw new Error("school_auth_sync_failed");
  }
};
