import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import worker from "../src/index.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* Node 20: isolated SQLite integration is skipped. */ }

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256);
  return b64url(new Uint8Array(bits));
}

function makeD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE school_migration_state (
      id INTEGER PRIMARY KEY, authority_mode TEXT NOT NULL,
      baseline_complete INTEGER NOT NULL, authority_epoch INTEGER NOT NULL
    );
    INSERT INTO school_migration_state VALUES (1,'backup_active',1,3);
    CREATE TABLE school_api_schema_registry (table_name TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
    INSERT INTO school_api_schema_registry VALUES ('sa_classes',1),('sa_weekly_schedules',1);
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
  const DB = {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() {
          const result = sqlite.prepare(sql).run(...args);
          return { meta: { changes: Number(result.changes || 0), last_row_id: Number(result.lastInsertRowid || 0) } };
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
  return { DB, sqlite };
}

async function seedUser(sqlite, { id, username, role, classScope, password }) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await passwordHash(password, salt);
  sqlite.prepare(`
    INSERT INTO school_auth_users
      (user_id,username_norm,display_name,password_hash,password_salt,password_kdf,
       password_iterations,role,class_scope_json,enabled,must_reset_password,source_revision)
    VALUES(?,?,?,?,?,'PBKDF2-SHA256',310000,?,?,1,0,1)
  `).run(id, username, username, hash, b64url(salt), role, JSON.stringify(classScope));
}

function makeRequest(path, { method = "GET", token, body, origin = "https://reza-2202.github.io" } = {}) {
  const headers = { Origin: origin };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "resolution=merge-duplicates,return=representation";
  }
  return new Request("https://school-worker.test" + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function login(DB, username, password) {
  const response = await worker.fetch(makeRequest("/auth/login", {
    method: "POST", body: { username, password }
  }), { DB });
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).token;
}

test("weekly schedule outage path: teacher upsert is immediately visible to manager and remains class/owner scoped", {
  skip: !DatabaseSync
}, async () => {
  const { DB, sqlite } = makeD1();
  const password = "Strong-Test-Password-2026";
  try {
    sqlite.prepare(
      "INSERT INTO school_rows(table_name,row_id,row_json,source_updated_at,row_revision,is_deleted) VALUES(?,?,?,CURRENT_TIMESTAMP,1,0)"
    ).run("sa_classes", "class-A", JSON.stringify({ id: "class-A", label: "Class A", grade: "1", section: "A" }));
    sqlite.prepare(
      "INSERT INTO school_rows(table_name,row_id,row_json,source_updated_at,row_revision,is_deleted) VALUES(?,?,?,CURRENT_TIMESTAMP,1,0)"
    ).run("sa_classes", "class-B", JSON.stringify({ id: "class-B", label: "Class B", grade: "2", section: "B" }));

    await seedUser(sqlite, { id: "manager", username: "manager-fixture", role: "manager", classScope: [], password });
    await seedUser(sqlite, { id: "teacher-a", username: "teacher-a", role: "teacher", classScope: ["class-A"], password });
    await seedUser(sqlite, { id: "teacher-b", username: "teacher-b", role: "teacher", classScope: ["class-B"], password });

    const managerToken = await login(DB, "manager-fixture", password);
    const teacherAToken = await login(DB, "teacher-a", password);
    const teacherBToken = await login(DB, "teacher-b", password);
    const schedule = {
      id: "weekly-schedule-teacher-a-class-a",
      class_id: "class-A",
      owner: "teacher-a",
      owner_name: "Teacher A",
      slots: { Sunday: ["Mathematics", "Persian"], Monday: ["Science"] }
    };

    const write = () => worker.fetch(makeRequest(
      "/rest/v1/sa_weekly_schedules?on_conflict=class_id%2Cowner",
      { method: "POST", token: teacherAToken, body: schedule }
    ), { DB });
    const first = await write();
    assert.equal(first.status, 200, await first.clone().text());
    const firstRows = await first.json();
    assert.equal(firstRows.length, 1);
    assert.deepEqual(firstRows[0].slots, schedule.slots);

    const retry = await write();
    assert.equal(retry.status, 200, "an exact network retry must be idempotent");
    const persisted = sqlite.prepare(
      "SELECT row_revision,is_deleted,row_json FROM school_rows WHERE table_name='sa_weekly_schedules' AND row_id=?"
    ).get(schedule.id);
    assert.equal(persisted.row_revision, 1, "retry must not create another revision");
    assert.equal(Number(persisted.is_deleted), 0);
    assert.deepEqual(JSON.parse(persisted.row_json).slots, schedule.slots);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal WHERE table_name='sa_weekly_schedules' AND row_id=?"
    ).get(schedule.id).count, 1, "only one durable schedule event should be journaled");

    const managerRead = await worker.fetch(makeRequest(
      "/rest/v1/sa_weekly_schedules?select=id,class_id,owner,slots", { token: managerToken }
    ), { DB });
    assert.equal(managerRead.status, 200);
    const managerRows = await managerRead.json();
    assert.equal(managerRows.length, 1);
    assert.deepEqual(managerRows[0].slots, schedule.slots,
      "manager must immediately see the teacher's committed weekly schedule");

    const otherTeacherRead = await worker.fetch(makeRequest(
      "/rest/v1/sa_weekly_schedules?select=id,class_id,owner", { token: teacherBToken }
    ), { DB });
    assert.equal(otherTeacherRead.status, 200);
    assert.deepEqual(await otherTeacherRead.json(), [],
      "a teacher assigned to another class must not see the schedule");

    const crossClassWrite = await worker.fetch(makeRequest(
      "/rest/v1/sa_weekly_schedules?on_conflict=class_id%2Cowner",
      { method: "POST", token: teacherAToken, body: { ...schedule, id: "cross-class-schedule", class_id: "class-B" } }
    ), { DB });
    assert.equal(crossClassWrite.status, 403);
    assert.match(await crossClassWrite.text(), /class_scope_denied/);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_rows WHERE table_name='sa_weekly_schedules'"
    ).get().count, 1, "a rejected cross-class schedule must not be persisted");
  } finally {
    sqlite.close();
  }
});
