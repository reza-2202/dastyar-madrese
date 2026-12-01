const ALLOWED_ORIGINS = new Set(["https://reza-2202.github.io"]);
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const RATE_WINDOW_SECONDS = 15 * 60;
const RATE_LIMIT = 8;
const PBKDF2_ITERATIONS = 310000;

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
    headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type,Authorization";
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
      attempts = CASE WHEN excluded.window_started_at - school_auth_rate_limits.window_started_at >= ?
        THEN 1 ELSE school_auth_rate_limits.attempts + 1 END,
      window_started_at = CASE WHEN excluded.window_started_at - school_auth_rate_limits.window_started_at >= ?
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
    SELECT s.session_id,s.user_id,s.expires_at,u.username_norm,u.role,u.class_scope_json,u.enabled,u.must_reset_password
    FROM school_auth_sessions s JOIN school_auth_users u ON u.user_id=s.user_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL
  `).bind(tokenHash).first();
  if (!row || Number(row.enabled) !== 1 || Date.parse(row.expires_at) <= Date.now()) return null;
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    username: row.username_norm,
    role: row.role,
    classScope: jsonParse(row.class_scope_json, []),
    mustResetPassword: Number(row.must_reset_password) === 1
  };
}
async function login(request, env, origin) {
  const body = await request.json().catch(() => null);
  const username = normalizeUsername(body?.username);
  const password = body?.password;
  if (!username || typeof password !== "string" || password.length < 1 || password.length > 256) {
    return response({ ok: false, error: "invalid_credentials" }, 400, origin);
  }
  const now = Math.floor(Date.now() / 1000);
  const fingerprint = await requestFingerprint(request, username);
  if (await rateLimited(env.DB, fingerprint, now)) {
    await audit(env.DB, null, "login_rate_limited", false);
    return response({ ok: false, error: "too_many_attempts" }, 429, origin);
  }
  const user = await env.DB.prepare(`
    SELECT user_id,username_norm,password_hash,password_salt,password_kdf,password_iterations,role,class_scope_json,enabled,must_reset_password
    FROM school_auth_users WHERE username_norm=?
  `).bind(username).first();
  let valid = false;
  if (user && Number(user.enabled) === 1 && user.password_kdf === "PBKDF2-SHA256" &&
      Number(user.password_iterations) >= 100000 && Number(user.password_iterations) <= 1000000) {
    const candidate = await derivePassword(password, fromB64url(user.password_salt), Number(user.password_iterations));
    valid = safeEqual(candidate, user.password_hash);
  }
  if (!valid) {
    await audit(env.DB, user?.user_id || null, "login_failed", false);
    return response({ ok: false, error: "invalid_credentials" }, 401, origin);
  }
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = b64url(tokenBytes);
  const tokenHash = b64url(await sha256(token));
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO school_auth_sessions(session_id,user_id,token_hash,expires_at,user_agent_hash) VALUES(?,?,?,?,?)"
  ).bind(crypto.randomUUID(), user.user_id, tokenHash, expiresAt,
    b64url(await sha256(request.headers.get("User-Agent") || ""))).run();
  await env.DB.prepare("UPDATE school_auth_users SET last_login_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.user_id).run();
  await audit(env.DB, user.user_id, "login_succeeded", true);
  return response({
    ok: true, token, expires_at: expiresAt,
    user: { id: user.user_id, username: user.username_norm, role: user.role,
      class_scope: jsonParse(user.class_scope_json, []), must_reset_password: Number(user.must_reset_password) === 1 }
  }, 200, origin);
}
async function changePassword(request, env, auth, origin) {
  const body = await request.json().catch(() => null);
  if (typeof body?.current_password !== "string" || typeof body?.new_password !== "string" ||
      body.new_password.length < 12 || body.new_password.length > 256) {
    return response({ ok: false, error: "password_must_be_12_to_256_chars" }, 400, origin);
  }
  const user = await env.DB.prepare("SELECT password_hash,password_salt,password_iterations,password_kdf FROM school_auth_users WHERE user_id=?").bind(auth.userId).first();
  if (!user || user.password_kdf !== "PBKDF2-SHA256") return response({ ok: false, error: "password_change_unavailable" }, 503, origin);
  const current = await derivePassword(body.current_password, fromB64url(user.password_salt), Number(user.password_iterations));
  if (!safeEqual(current, user.password_hash)) {
    await audit(env.DB, auth.userId, "password_change_failed", false);
    return response({ ok: false, error: "invalid_credentials" }, 401, origin);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(body.new_password, salt);
  await env.DB.prepare("UPDATE school_auth_users SET password_hash=?,password_salt=?,password_kdf='PBKDF2-SHA256',password_iterations=?,must_reset_password=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?")
    .bind(hash, b64url(salt), PBKDF2_ITERATIONS, auth.userId).run();
  await env.DB.prepare("UPDATE school_auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL").bind(auth.userId).run();
  await audit(env.DB, auth.userId, "password_changed", true);
  return response({ ok: true, sessions_revoked: true, message: "login_again" }, 200, origin);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      if (!ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: {
        "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Authorization", "Access-Control-Max-Age": "600", Vary: "Origin"
      }});
    }
    try {
      if (url.pathname === "/health" && request.method === "GET") {
        await env.DB.prepare("SELECT 1").first();
        return response({ ok: true, server: "dastyar-school-sync-server", database: "connected", mode: "school-failover-auth-phase", supabase_preserved: true }, 200, origin);
      }
      if (url.pathname === "/auth/login" && request.method === "POST") return await login(request, env, origin);
      if (url.pathname === "/auth/me" && request.method === "GET") {
        const auth = await authenticate(request, env);
        if (!auth) return response({ ok: false, error: "unauthorized" }, 401, origin);
        return response({ ok: true, user: { id: auth.userId, username: auth.username, role: auth.role,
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
      // School data routes intentionally fail closed until schema, role scope and CRUD tests pass.
      if (url.pathname.startsWith("/rest/") || url.pathname.startsWith("/storage/") || url.pathname.startsWith("/rpc/") || url.pathname.startsWith("/functions/")) {
        return response({ ok: false, error: "service_not_implemented", retryable: false }, 501, origin);
      }
      return response({ ok: false, error: "not_found", available: ["GET /health", "POST /auth/login", "GET /auth/me", "POST /auth/password", "POST /auth/logout"] }, 404, origin);
    } catch (error) {
      // Do not leak SQL errors, tokens, or request payloads to clients.
      return response({ ok: false, error: "internal_error" }, 500, origin);
    }
  }
};
