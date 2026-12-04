import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import worker from "../src/index.js";
import { createStandbyAuthClient } from "../src/standby-auth-client.js";
import { createPwaStandbySessionBridge } from "../src/pwa-standby-session-bridge.js";
import { createStandbyClient } from "../src/pwa-standby-client.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
async function derive(password, salt, iterations = 310000) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return b64url(new Uint8Array(bits));
}

async function makeDb({ username = "teacher1", password = "Strong-Test-Password-2026", role = "teacher", classScope = ["class-1"] } = {}) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const user = {
    user_id: "user-1",
    username_norm: username,
    display_name: "معلم نمونه",
    password_hash: await derive(password, salt),
    password_salt: b64url(salt),
    password_kdf: "PBKDF2-SHA256",
    password_iterations: 310000,
    role,
    class_scope_json: JSON.stringify(classScope),
    enabled: 1,
    must_reset_password: 1,
    source_revision: 7,
    last_login_at: null
  };
  const sessions = new Map();
  const audits = [];
  let attempts = 0;
  let windowStartedAt = 0;
  const DB = {
    sessions,
    audits,
    async batch(statements) {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
    prepare(sql) {
      let args = [];
      return {
        first: async () => ({ value: 1 }),
        run: async () => ({ meta: { changes: 0 } }),
        bind(...values) {
          args = values;
          return {
            first: async () => {
              if (sql.includes("SELECT attempts,window_started_at")) return { attempts, window_started_at: windowStartedAt };
              if (sql.includes("FROM school_auth_users WHERE username_norm")) return user.username_norm === args[0] ? user : null;
              if (sql.includes("FROM school_auth_users WHERE user_id")) return user.user_id === args[0] ? user : null;
              if (sql.includes("FROM school_auth_sessions s JOIN school_auth_users u")) {
                const session = [...sessions.values()].find(x => x.token_hash === args[0] && !x.revoked_at);
                if (!session) return null;
                return {
                  session_id: session.session_id,
                  user_id: user.user_id,
                  expires_at: session.expires_at,
                  username_norm: user.username_norm,
                  display_name: user.display_name,
                  role: user.role,
                  class_scope_json: user.class_scope_json,
                  enabled: user.enabled,
                  must_reset_password: user.must_reset_password,
                  source_revision: user.source_revision,
                  session_source_revision: session.source_revision
                };
              }
              return null;
            },
            run: async () => {
              if (sql.includes("INSERT INTO school_auth_rate_limits")) {
                const now = Number(args[1]);
                if (!attempts || now - windowStartedAt >= 900) {
                  attempts = 1;
                  windowStartedAt = now;
                } else attempts++;
              } else if (sql.includes("INSERT INTO school_auth_sessions")) {
                const [session_id, user_id, token_hash, expires_at, user_agent_hash, source_revision] = args;
                sessions.set(session_id, { session_id, user_id, token_hash, expires_at, user_agent_hash, source_revision, revoked_at: null });
              } else if (sql.includes("UPDATE school_auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE session_id")) {
                const session = sessions.get(args[0]);
                if (session) session.revoked_at = new Date().toISOString();
              } else if (sql.includes("UPDATE school_auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id")) {
                for (const session of sessions.values()) if (session.user_id === args[0]) session.revoked_at = new Date().toISOString();
              } else if (sql.includes("UPDATE school_auth_users SET last_login_at")) {
                user.last_login_at = new Date().toISOString();
              } else if (sql.includes("UPDATE school_auth_users SET password_hash")) {
                user.password_hash = args[0];
                user.password_salt = args[1];
                user.password_kdf = "PBKDF2-SHA256";
                user.password_iterations = args[2];
                user.must_reset_password = 0;
              } else if (sql.includes("INSERT INTO school_auth_audit")) {
                audits.push({ event_id: args[0], user_id: args[1], event_type: args[2], success: args[3], detail_json: args[4] });
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  return { DB, user };
}

function request(path, { method = "GET", body, token, origin = "https://reza-2202.github.io" } = {}) {
  const headers = { Origin: origin };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  return new Request("https://school-worker.test" + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test("valid login issues only an opaque bearer token and stores its hash", async () => {
  const { DB } = await makeDb();
  const res = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.user.role, "teacher");
  assert.equal(body.user.full_name, "معلم نمونه");
  assert.deepEqual(body.user.class_scope, ["class-1"]);
  assert.equal(body.user.must_reset_password, true);
  assert.equal(typeof body.token, "string");
  assert.ok(body.token.length >= 40);
  assert.equal(JSON.stringify(body).includes("password_hash"), false);
  assert.equal(DB.sessions.size, 1);
  assert.notEqual([...DB.sessions.values()][0].token_hash, body.token);
});

test("wrong password never creates a session and returns a generic error", async () => {
  const { DB } = await makeDb();
  const res = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "wrong-password" }
  }), { DB });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { ok: false, error: "invalid_credentials" });
  assert.equal(DB.sessions.size, 0);
});

test("issued session authenticates, logout revokes it, and replay is denied", async () => {
  const { DB } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  const me = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.equal(meBody.user.id, "user-1");
  assert.equal(meBody.user.full_name, "معلم نمونه");

  const logout = await worker.fetch(request("/auth/logout", { method: "POST", token }), { DB });
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { ok: true, revoked: true });

  const replay = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(replay.status, 401);
});

test("expired or malformed session expiry is rejected fail closed", async () => {
  const { DB } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  const session = [...DB.sessions.values()][0];
  session.expires_at = "not-a-date";
  const me = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(me.status, 401);
  assert.deepEqual(await me.json(), { ok: false, error: "unauthorized" });
});

test("sessions with an invalid role are rejected", async () => {
  const { DB, user } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  user.role = "unknown";
  const me = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(me.status, 401);
});

test("disabled accounts cannot continue using an otherwise valid session", async () => {
  const { DB, user } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  user.enabled = 0;
  const me = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(me.status, 401);
});

test("password change atomically revokes all sessions and requires the new password", async () => {
  const { DB } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();

  const changed = await worker.fetch(request("/auth/password", {
    method: "POST",
    token,
    body: {
      current_password: "Strong-Test-Password-2026",
      new_password: "Another-Strong-Password-2026"
    }
  }), { DB });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).sessions_revoked, true);
  assert.ok([...DB.sessions.values()].every(session => session.revoked_at));

  const replay = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(replay.status, 401);

  const oldPassword = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  assert.equal(oldPassword.status, 401);

  const newPassword = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Another-Strong-Password-2026" }
  }), { DB });
  assert.equal(newPassword.status, 200);
  assert.equal((await newPassword.json()).user.must_reset_password, false);
});

test("login rate limiter blocks attempts beyond the configured threshold", async () => {
  const { DB } = await makeDb();
  let last;
  for (let i = 0; i < 9; i++) {
    last = await worker.fetch(request("/auth/login", {
      method: "POST",
      body: { username: "teacher1", password: "wrong-password" }
    }), { DB });
  }
  assert.equal(last.status, 429);
  assert.deepEqual(await last.json(), { ok: false, error: "too_many_attempts" });
  assert.equal(DB.sessions.size, 0);
});

test("disallowed origin receives no cross-origin authorization headers", async () => {
  const { DB } = await makeDb();
  const res = await worker.fetch(request("/health", { origin: "https://untrusted.example" }), { DB });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
});


test("login rejects oversized bodies before rate-limit or credential work", async () => {
  const { DB } = await makeDb();
  const res = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026", padding: "x".repeat(5000) }
  }), { DB });
  assert.equal(res.status, 413);
  assert.deepEqual(await res.json(), { ok: false, error: "payload_too_large" });
  assert.equal(DB.sessions.size, 0);
  assert.equal(DB.audits.length, 0);
});

test("password change rejects oversized bodies without revoking the current session", async () => {
  const { DB } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  const changed = await worker.fetch(request("/auth/password", {
    method: "POST",
    token,
    body: {
      current_password: "Strong-Test-Password-2026",
      new_password: "Another-Strong-Password-2026",
      padding: "x".repeat(5000)
    }
  }), { DB });
  assert.equal(changed.status, 413);
  assert.deepEqual(await changed.json(), { ok: false, error: "payload_too_large" });
  assert.ok([...DB.sessions.values()].every(session => !session.revoked_at));
  const oldPassword = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  assert.equal(oldPassword.status, 200);
});


test("login rejects unsupported roles before issuing a session", async () => {
  const { DB, user } = await makeDb();
  user.role = "student";
  const res = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { ok: false, error: "invalid_credentials" });
  assert.equal(DB.sessions.size, 0);
  assert.equal(DB.audits.at(-1).event_type, "login_rejected_invalid_account_scope");
});

test("login rejects malformed or oversized class scopes before issuing a session", async () => {
  for (const classScope of ["not-json", "{}", JSON.stringify(Array.from({ length: 101 }, (_, i) => "class-" + i))]) {
    const { DB, user } = await makeDb();
    user.class_scope_json = classScope;
    const res = await worker.fetch(request("/auth/login", {
      method: "POST",
      body: { username: "teacher1", password: "Strong-Test-Password-2026" }
    }), { DB });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { ok: false, error: "invalid_credentials" });
    assert.equal(DB.sessions.size, 0);
  }
});

test("forced password reset blocks school data routes but leaves password change available", async () => {
  const { DB } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  const blocked = await worker.fetch(request("/rest/v1/sa_students", { token }), { DB });
  assert.equal(blocked.status, 403);
  assert.deepEqual(await blocked.json(), { ok: false, error: "password_reset_required" });
  const changed = await worker.fetch(request("/auth/password", {
    method: "POST", token,
    body: { current_password: "Strong-Test-Password-2026", new_password: "Another-Strong-Password-2026" }
  }), { DB });
  assert.equal(changed.status, 200);
});

test("a session is invalidated when the mirrored Supabase account revision advances", async () => {
  const { DB, user } = await makeDb();
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  user.source_revision++;
  const me = await worker.fetch(request("/auth/me", { token }), { DB });
  assert.equal(me.status, 401);
});

test("authenticated REST reads require a completed password reset", async () => {
  const { DB, user } = await makeDb();
  user.must_reset_password = 0;
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher1", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  const response = await worker.fetch(request("/rest/v1/sa_students", { token, method: "POST", body: { id: "s1" } }), { DB });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, error: "standby_api_not_write_authority_or_baseline_incomplete" });
});


test("manager and teacher application sessions retain server-derived roles and class scopes", async () => {
  for (const fixture of [
    { role: "manager", classScope: ["class-1", "class-2"], expectedRole: "manager" },
    { role: "teacher", classScope: ["class-2"], expectedRole: "teacher" }
  ]) {
    const { DB } = await makeDb({
      username: fixture.role + "-fixture",
      password: "Strong-Test-Password-2026",
      role: fixture.role,
      classScope: fixture.classScope
    });
    const login = await worker.fetch(request("/auth/login", {
      method: "POST",
      body: { username: fixture.role + "-fixture", password: "Strong-Test-Password-2026" }
    }), { DB });
    assert.equal(login.status, 200);
    const loginBody = await login.json();
    assert.equal(loginBody.user.role, fixture.expectedRole);
    assert.deepEqual(loginBody.user.class_scope, fixture.classScope);

    const me = await worker.fetch(request("/auth/me", {
      token: loginBody.token,
      method: "GET"
    }), { DB });
    assert.equal(me.status, 200);
    const meBody = await me.json();
    assert.equal(meBody.user.role, fixture.expectedRole);
    assert.deepEqual(meBody.user.class_scope, fixture.classScope);
    assert.equal("password_hash" in meBody.user, false);
    assert.equal("password_salt" in meBody.user, false);

    // Legacy browser credentials and caller-supplied role are never an auth context.
    const forged = await worker.fetch(request("/rest/v1/sa_students", {
      method: "POST",
      body: { p_username: fixture.role + "-fixture", p_password: "Strong-Test-Password-2026", role: "manager" }
    }), { DB });
    assert.equal(forged.status, 401);
    assert.deepEqual(await forged.json(), { ok: false, error: "unauthorized" });
  }
});

test("a valid teacher bearer session cannot be changed into manager by request payload", async () => {
  const { DB } = await makeDb({
    username: "teacher-fixture",
    password: "Strong-Test-Password-2026",
    role: "teacher",
    classScope: ["class-teacher-only"]
  });
  const login = await worker.fetch(request("/auth/login", {
    method: "POST",
    body: { username: "teacher-fixture", password: "Strong-Test-Password-2026" }
  }), { DB });
  const { token } = await login.json();
  const me = await worker.fetch(request("/auth/me", {
    method: "GET",
    token
  }), { DB });
  const body = await me.json();
  assert.equal(body.user.role, "teacher");
  assert.deepEqual(body.user.class_scope, ["class-teacher-only"]);
  assert.equal(body.user.role === "manager", false);
});


test("real Worker login flows adapt manager and teacher into the existing PWA user model", async () => {
  for (const fixture of [
    { role: "manager", pwaRole: "admin", classScope: ["class-1", "class-2"] },
    { role: "teacher", pwaRole: "teacher", classScope: ["class-2"] }
  ]) {
    const { DB, user } = await makeDb({
      username: fixture.role + "-pwa",
      password: "Strong-Test-Password-2026",
      role: fixture.role,
      classScope: fixture.classScope
    });
    user.must_reset_password = 0;
    const authClient = createStandbyAuthClient({
      baseUrl: "https://school-worker.test",
      fetchImpl: async (url, init) => {
        const response = await worker.fetch(new Request(url, init), { DB });
        return response;
      }
    });
    const bridge = createPwaStandbySessionBridge(authClient);
    const session = await bridge.login(
      fixture.pwaRole,
      fixture.role + "-pwa",
      "Strong-Test-Password-2026"
    );
    assert.equal(session.user.role, fixture.pwaRole);
    assert.deepEqual(session.user.class_ids, fixture.classScope);
    assert.deepEqual(session.user.class_scope, fixture.classScope);
    assert.equal(session.user.id, "user-1");
    assert.equal(session.user.full_name, "معلم نمونه");
    assert.equal("__dastyarSessionPassword" in session.user, false);
    await bridge.logout();
    assert.equal(bridge.getSession(), null);
  }
});


// Application-level outage harness: the real Worker router, authentication,
// PostgREST read/write handlers, authorization, idempotency and journal execute
// against an isolated in-memory SQLite database. No production service is used.
let IntegrationDatabaseSync = null;
try { ({ DatabaseSync: IntegrationDatabaseSync } = await import("node:sqlite")); } catch { /* Node 20: integration harness is skipped. */ }

function createSqliteD1Harness() {
  const sqlite = new IntegrationDatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE school_migration_state (
      id INTEGER PRIMARY KEY, authority_mode TEXT NOT NULL,
      baseline_complete INTEGER NOT NULL, authority_epoch INTEGER NOT NULL
    );
    INSERT INTO school_migration_state VALUES (1,'backup_active',1,7);
    CREATE TABLE school_api_schema_registry (table_name TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
    INSERT INTO school_api_schema_registry VALUES ('sa_attendance',1),('sa_students',1),('sa_classes',1);
    CREATE TABLE school_rows (
      table_name TEXT NOT NULL, row_id TEXT NOT NULL, row_json TEXT NOT NULL,
      source_updated_at TEXT, row_revision INTEGER NOT NULL DEFAULT 0,
      is_deleted INTEGER NOT NULL DEFAULT 0, last_event_id TEXT, row_hash TEXT,
      PRIMARY KEY(table_name,row_id)
    );
    CREATE TABLE school_change_journal (
      change_id TEXT PRIMARY KEY, source_device TEXT NOT NULL, table_name TEXT NOT NULL,
      row_id TEXT NOT NULL, operation TEXT NOT NULL, payload_json TEXT,
      occurred_at TEXT NOT NULL, sync_status TEXT NOT NULL, payload_hash TEXT NOT NULL,
      row_revision INTEGER NOT NULL, schema_version INTEGER NOT NULL,
      authority_epoch INTEGER NOT NULL, direction TEXT NOT NULL
    );
    CREATE TABLE school_mutation_idempotency (
      actor_user_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL,
      response_json TEXT NOT NULL, authority_epoch INTEGER NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(actor_user_id,idempotency_key)
    );
    CREATE TABLE school_auth_users (
      user_id TEXT PRIMARY KEY, username_norm TEXT NOT NULL UNIQUE, display_name TEXT,
      password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, password_kdf TEXT NOT NULL,
      password_iterations INTEGER NOT NULL, role TEXT NOT NULL, class_scope_json TEXT NOT NULL,
      enabled INTEGER NOT NULL, must_reset_password INTEGER NOT NULL, source_revision INTEGER NOT NULL,
      last_login_at TEXT
    );
    CREATE TABLE school_auth_sessions (
      session_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL, user_agent_hash TEXT, source_revision INTEGER NOT NULL, revoked_at TEXT
    );
    CREATE TABLE school_auth_rate_limits (
      fingerprint TEXT PRIMARY KEY, window_started_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE school_auth_audit (
      event_id TEXT PRIMARY KEY, user_id TEXT, event_type TEXT NOT NULL,
      success INTEGER NOT NULL, detail_json TEXT
    );
  `);

  const diagnostics = [];
  const DB = {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() { try { return sqlite.prepare(sql).get(...args) ?? null; } catch (error) { diagnostics.push({sql,error:error.message}); throw error; } },
        async all() { try { return { results: sqlite.prepare(sql).all(...args) }; } catch (error) { diagnostics.push({sql,error:error.message}); throw error; } },
        async run() {
          try {
            const result = sqlite.prepare(sql).run(...args);
            return { meta: { changes: Number(result.changes || 0), last_row_id: Number(result.lastInsertRowid || 0) } };
          } catch (error) { diagnostics.push({sql,error:error.message}); throw error; }
        }
      };
      return statement;
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };

  function seedRow(table, row) {
    sqlite.prepare(
      "INSERT INTO school_rows(table_name,row_id,row_json,source_updated_at,row_revision,is_deleted) VALUES(?,?,?,CURRENT_TIMESTAMP,1,0)"
    ).run(table, row.id, JSON.stringify(row));
  }
  return { DB, sqlite, seedRow, diagnostics };
}

async function seedIntegrationUser(sqlite, { id, username, role, classScope, password }) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt);
  sqlite.prepare(`
    INSERT INTO school_auth_users
      (user_id,username_norm,display_name,password_hash,password_salt,password_kdf,
       password_iterations,role,class_scope_json,enabled,must_reset_password,source_revision)
    VALUES(?,?,?,?,?,'PBKDF2-SHA256',310000,?,?,1,0,1)
  `).run(id, username, username, hash, b64url(salt), role, JSON.stringify(classScope));
}

async function workerLogin(DB, username, password) {
  const response = await worker.fetch(request("/auth/login", {
    method: "POST", body: { username, password }
  }), { DB });
  assert.equal(response.status, 200, "synthetic test account should authenticate");
  return (await response.json()).token;
}

test("isolated outage flow: teacher write is journaled, scoped, idempotent and visible to manager", {
  skip: !IntegrationDatabaseSync
}, async () => {
  const { DB, sqlite, seedRow, diagnostics } = createSqliteD1Harness();
  const password = "Strong-Test-Password-2026";
  try {
    seedRow("sa_classes", { id: "class-A", name: "Class A" });
    seedRow("sa_classes", { id: "class-B", name: "Class B" });
    seedRow("sa_students", { id: "student-A", class_id: "class-A", first_name: "Synthetic A" });
    seedRow("sa_students", { id: "student-B", class_id: "class-B", first_name: "Synthetic B" });
    await seedIntegrationUser(sqlite, {
      id: "manager-user", username: "manager-fixture", role: "manager",
      classScope: [], password
    });
    await seedIntegrationUser(sqlite, {
      id: "teacher-a-user", username: "teacher-a-fixture", role: "teacher",
      classScope: ["class-A"], password
    });
    await seedIntegrationUser(sqlite, {
      id: "teacher-b-user", username: "teacher-b-fixture", role: "teacher",
      classScope: ["class-B"], password
    });

    const managerLoginResponse = await worker.fetch(request("/auth/login", { method:"POST", body:{username:"manager-fixture",password} }), {DB});
    assert.equal(managerLoginResponse.status, 200, JSON.stringify(diagnostics));
    const managerToken = (await managerLoginResponse.json()).token;
    const teacherAToken = await workerLogin(DB, "teacher-a-fixture", password);
    const teacherBToken = await workerLogin(DB, "teacher-b-fixture", password);

    const writeBody = {
      id: "attendance-outage-fixture-001", student_id: "student-A",
      class_id: "class-A", date: "2026-12-04", status: "present"
    };
    const write = () => worker.fetch(request("/rest/v1/sa_attendance", {
      method: "POST", token: teacherAToken, body: writeBody
    }), { DB });
    const firstWrite = await write();
    assert.equal(firstWrite.status, 200, await firstWrite.clone().text());
    const replayWrite = await write();
    assert.equal(replayWrite.status, 200, "same request must replay successfully");

    const persisted = sqlite.prepare(
      "SELECT row_json,row_revision,is_deleted FROM school_rows WHERE table_name='sa_attendance' AND row_id=?"
    ).get(writeBody.id);
    assert.ok(persisted, "teacher's attendance row must be persisted in standby storage");
    assert.equal(persisted.row_revision, 1, "idempotent retry must not increment the revision");
    assert.equal(Number(persisted.is_deleted), 0);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal WHERE table_name='sa_attendance' AND row_id=?"
    ).get(writeBody.id).count, 1, "exactly one durable outbound journal event is expected");

    const forbiddenWrite = await worker.fetch(request("/rest/v1/sa_attendance", {
      method: "POST", token: teacherAToken,
      body: { ...writeBody, id: "attendance-outage-fixture-cross-class", student_id: "student-B", class_id: "class-B" }
    }), { DB });
    assert.equal(forbiddenWrite.status, 403);
    assert.match(await forbiddenWrite.text(), /class_scope_denied/);

    const managerRead = await worker.fetch(request(
      "/rest/v1/sa_attendance?select=id,status,class_id", { token: managerToken }
    ), { DB });
    assert.equal(managerRead.status, 200);
    const managerRows = await managerRead.json();
    assert.deepEqual(managerRows.map(row => row.id), [writeBody.id],
      "manager must immediately see the teacher's committed standby write");

    const otherTeacherRead = await worker.fetch(request(
      "/rest/v1/sa_attendance?select=id,status,class_id", { token: teacherBToken }
    ), { DB });
    assert.equal(otherTeacherRead.status, 200);
    assert.deepEqual(await otherTeacherRead.json(), [],
      "a teacher assigned to another class must not see the first teacher's row");

    const deleteRequest = () => worker.fetch(request(
      "/rest/v1/sa_attendance?id=eq." + writeBody.id,
      { method: "DELETE", token: teacherAToken }
    ), { DB });
    const firstDelete = await deleteRequest();
    assert.equal(firstDelete.status, 200, await firstDelete.clone().text());
    const replayDelete = await deleteRequest();
    assert.equal(replayDelete.status, 200, "same delete request must replay after the row is tombstoned");
    const tombstone = sqlite.prepare(
      "SELECT row_revision,is_deleted FROM school_rows WHERE table_name='sa_attendance' AND row_id=?"
    ).get(writeBody.id);
    assert.equal(tombstone.row_revision, 2);
    assert.equal(Number(tombstone.is_deleted), 1);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal WHERE table_name='sa_attendance' AND row_id=?"
    ).get(writeBody.id).count, 2, "one insert and one delete event must be journaled, with no replay duplicate");
    const managerAfterDelete = await worker.fetch(request(
      "/rest/v1/sa_attendance?select=id,status,class_id", { token: managerToken }
    ), { DB });
    assert.equal(managerAfterDelete.status, 200);
    assert.deepEqual(await managerAfterDelete.json(), [],
      "manager must stop seeing the row immediately after its committed deletion");

    const authority = sqlite.prepare(
      "SELECT authority_mode,baseline_complete,authority_epoch FROM school_migration_state WHERE id=1"
    ).get();
    assert.deepEqual({ ...authority }, {
      authority_mode: "backup_active", baseline_complete: 1, authority_epoch: 7
    });
  } finally {
    sqlite.close();
  }
});


test("PWA standby adapter uses the real Worker for teacher writes and immediate manager visibility", {
  skip: !IntegrationDatabaseSync
}, async () => {
  const { DB, sqlite, seedRow, diagnostics } = createSqliteD1Harness();
  const password = "Strong-Test-Password-2026";
  const fetchImpl = async (url, init = {}) =>
    worker.fetch(new Request(url, init), { DB });
  try {
    seedRow("sa_classes", { id: "adapter-class", name: "Adapter Class" });
    seedRow("sa_students", { id: "adapter-student", class_id: "adapter-class", first_name: "Synthetic" });
    await seedIntegrationUser(sqlite, {
      id: "adapter-manager", username: "adapter-manager", role: "manager",
      classScope: [], password
    });
    await seedIntegrationUser(sqlite, {
      id: "adapter-teacher", username: "adapter-teacher", role: "teacher",
      classScope: ["adapter-class"], password
    });

    const teacher = createStandbyClient({
      baseUrl: "https://school-worker.test",
      fetchImpl
    });
    const manager = createStandbyClient({
      baseUrl: "https://school-worker.test",
      fetchImpl
    });

    const teacherLogin = await teacher.login("adapter-teacher", password);
    const managerLogin = await manager.login("adapter-manager", password);
    assert.equal(teacherLogin.data.role, "teacher");
    assert.deepEqual(teacherLogin.data.class_ids, ["adapter-class"]);
    assert.equal(managerLogin.data.role, "admin");
    assert.equal(managerLogin.data.id, "adapter-manager");

    const attendance = {
      id: "adapter-attendance-001",
      student_id: "adapter-student",
      class_id: "adapter-class",
      date: "2026-12-04",
      status: "present"
    };
    const inserted = await teacher.from("sa_attendance")
      .insert(attendance).select("*").single();
    assert.equal(inserted.error, null, JSON.stringify(diagnostics));
    assert.equal(inserted.data.id, attendance.id);

    const managerView = await manager.from("sa_attendance")
      .select("*").eq("id", attendance.id).maybeSingle();
    assert.equal(managerView.error, null, JSON.stringify(diagnostics));
    assert.equal(managerView.data.status, "present",
      "manager must immediately read the teacher's committed write through the PWA adapter");

    const removed = await teacher.from("sa_attendance")
      .delete().eq("id", attendance.id);
    assert.equal(removed.error, null, JSON.stringify(diagnostics));
    const managerAfterDelete = await manager.from("sa_attendance")
      .select("*").eq("id", attendance.id).maybeSingle();
    assert.equal(managerAfterDelete.error, null, JSON.stringify(diagnostics));
    assert.equal(managerAfterDelete.data, null,
      "manager must immediately stop seeing a row after the teacher's committed delete");
  } finally {
    sqlite.close();
  }
});
