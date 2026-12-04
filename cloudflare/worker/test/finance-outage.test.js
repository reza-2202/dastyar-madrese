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
    INSERT INTO school_api_schema_registry VALUES ('sa_classes',1),('sa_students',1),('sa_finance',1);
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

function makeRequest(path, { method = "GET", token, body } = {}) {
  const headers = { Origin: "https://reza-2202.github.io" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=representation";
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

test("finance outage path: teacher may submit pending class record; manager sees it; teacher cannot approve, update or delete", {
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
    ).run("sa_students", "student-A", JSON.stringify({ id: "student-A", first_name: "Student", last_name: "A", code: "A-001", class_id: "class-A" }));

    await seedUser(sqlite, { id: "manager", username: "manager-fixture", role: "manager", classScope: [], password });
    await seedUser(sqlite, { id: "teacher-a", username: "teacher-a", role: "teacher", classScope: ["class-A"], password });
    const managerToken = await login(DB, "manager-fixture", password);
    const teacherToken = await login(DB, "teacher-a", password);

    const financeRecord = {
      id: "finance-record-001",
      student_id: "student-A",
      class_id: "class-A",
      date: "2026-12-04",
      amount: 125000,
      topic: "school supplies",
      notes: "synthetic integration fixture",
      created_by: "teacher-a",
      created_role: "teacher",
      status: "pending"
    };
    const write = () => worker.fetch(makeRequest("/rest/v1/sa_finance", {
      method: "POST", token: teacherToken, body: financeRecord
    }), { DB });
    const first = await write();
    assert.equal(first.status, 200, await first.clone().text());
    const rows = await first.json();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount, 125000);
    assert.equal(rows[0].status, "pending");

    const retry = await write();
    assert.equal(retry.status, 200, "an exact network retry must be idempotent");
    const persisted = sqlite.prepare(
      "SELECT row_revision,is_deleted,row_json FROM school_rows WHERE table_name='sa_finance' AND row_id=?"
    ).get(financeRecord.id);
    assert.equal(persisted.row_revision, 1, "retry must not create another revision");
    assert.equal(Number(persisted.is_deleted), 0);
    assert.equal(JSON.parse(persisted.row_json).amount, 125000);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal WHERE table_name='sa_finance' AND row_id=?"
    ).get(financeRecord.id).count, 1, "only one durable finance event should be journaled");

    const managerRead = await worker.fetch(makeRequest(
      "/rest/v1/sa_finance?select=id,student_id,class_id,amount,status", { token: managerToken }
    ), { DB });
    assert.equal(managerRead.status, 200);
    const managerRows = await managerRead.json();
    assert.equal(managerRows.length, 1);
    assert.equal(managerRows[0].amount, 125000,
      "manager must immediately see the teacher's committed finance record");

    const teacherRead = await worker.fetch(makeRequest(
      "/rest/v1/sa_finance?select=id,amount,status", { token: teacherToken }
    ), { DB });
    assert.equal(teacherRead.status, 200);
    assert.deepEqual(await teacherRead.json(), [],
      "finance records remain manager-only in the read API");

    const forgedApproval = await worker.fetch(makeRequest("/rest/v1/sa_finance", {
      method: "POST", token: teacherToken,
      body: { ...financeRecord, id: "finance-record-forged", status: "approved", approved_by: "teacher-a" }
    }), { DB });
    assert.equal(forgedApproval.status, 403);
    assert.match(await forgedApproval.text(), /finance_teacher_insert_must_be_pending|finance_approval_fields_manager_only/);

    const teacherUpdate = await worker.fetch(makeRequest("/rest/v1/sa_finance?id=eq.finance-record-001", {
      method: "PATCH", token: teacherToken, body: { notes: "teacher update attempt" }
    }), { DB });
    assert.equal(teacherUpdate.status, 403);
    assert.match(await teacherUpdate.text(), /finance_update_delete_manager_only/);

    const teacherDelete = await worker.fetch(makeRequest("/rest/v1/sa_finance?id=eq.finance-record-001", {
      method: "DELETE", token: teacherToken
    }), { DB });
    assert.equal(teacherDelete.status, 403);
    assert.match(await teacherDelete.text(), /finance_update_delete_manager_only/);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_rows WHERE table_name='sa_finance' AND is_deleted=0"
    ).get().count, 1, "rejected teacher operations must not alter the stored finance record");
  } finally {
    sqlite.close();
  }
});
