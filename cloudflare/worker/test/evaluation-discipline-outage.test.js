import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import worker from "../src/index.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* Node 20: isolated SQLite integration is skipped. */ }

function b64url(bytes) { return Buffer.from(bytes).toString("base64url"); }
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
    INSERT INTO school_api_schema_registry VALUES
      ('sa_classes',1),('sa_students',1),('sa_evaluations',1),('sa_discipline',1);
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

test("evaluation and discipline outage paths preserve teacher class scope and manager visibility", {
  skip: !DatabaseSync
}, async () => {
  const { DB, sqlite } = makeD1();
  const password = "Strong-Test-Password-2026";
  try {
    for (const [id, grade] of [["class-A", "1"], ["class-B", "2"]]) {
      sqlite.prepare(
        "INSERT INTO school_rows(table_name,row_id,row_json,source_updated_at,row_revision,is_deleted) VALUES(?,?,?,CURRENT_TIMESTAMP,1,0)"
      ).run("sa_classes", id, JSON.stringify({ id, label: id, grade, section: "A" }));
    }
    for (const [id, classId] of [["student-A", "class-A"], ["student-B", "class-B"]]) {
      sqlite.prepare(
        "INSERT INTO school_rows(table_name,row_id,row_json,source_updated_at,row_revision,is_deleted) VALUES(?,?,?,CURRENT_TIMESTAMP,1,0)"
      ).run("sa_students", id, JSON.stringify({ id, first_name: "Student", last_name: id, code: id, class_id: classId }));
    }

    await seedUser(sqlite, { id: "manager", username: "manager-fixture", role: "manager", classScope: [], password });
    await seedUser(sqlite, { id: "teacher-a", username: "teacher-a", role: "teacher", classScope: ["class-A"], password });
    await seedUser(sqlite, { id: "teacher-b", username: "teacher-b", role: "teacher", classScope: ["class-B"], password });
    const managerToken = await login(DB, "manager-fixture", password);
    const teacherAToken = await login(DB, "teacher-a", password);
    const teacherBToken = await login(DB, "teacher-b", password);

    const evaluation = {
      id: "evaluation-A-001", student_id: "student-A", class_id: "class-A",
      month: "آذر", subject: "ریاضی", weekday: "پنجشنبه", date: "2026-12-04",
      score: 18, level: "خوب", notes: "synthetic fixture", recorded_by: "teacher-a"
    };
    const evaluationWrite = await worker.fetch(makeRequest("/rest/v1/sa_evaluations", {
      method: "POST", token: teacherAToken, body: evaluation
    }), { DB });
    assert.equal(evaluationWrite.status, 200, await evaluationWrite.clone().text());
    assert.equal((await evaluationWrite.json())[0].score, 18);

    const discipline = {
      id: "discipline-A-001", student_id: "student-A", class_id: "class-A",
      date: "2026-12-04", weekday: "پنجشنبه", details: "synthetic discipline record",
      created_by: "teacher-a", created_role: "teacher", status: "pending"
    };
    const disciplineWrite = () => worker.fetch(makeRequest("/rest/v1/sa_discipline", {
      method: "POST", token: teacherAToken, body: discipline
    }), { DB });
    const firstDiscipline = await disciplineWrite();
    assert.equal(firstDiscipline.status, 200, await firstDiscipline.clone().text());
    assert.equal((await firstDiscipline.json())[0].status, "pending");
    const retryDiscipline = await disciplineWrite();
    assert.equal(retryDiscipline.status, 200, "exact retry must remain idempotent");
    assert.equal(sqlite.prepare(
      "SELECT row_revision FROM school_rows WHERE table_name='sa_discipline' AND row_id=?"
    ).get(discipline.id).row_revision, 1);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal WHERE table_name='sa_discipline' AND row_id=?"
    ).get(discipline.id).count, 1);

    for (const table of ["sa_evaluations", "sa_discipline"]) {
      const managerRead = await worker.fetch(makeRequest(
        "/rest/v1/" + table + "?select=id,student_id,class_id", { token: managerToken }
      ), { DB });
      assert.equal(managerRead.status, 200, table);
      assert.equal((await managerRead.json()).length, 1, table + " must be immediately visible to manager");
      const otherTeacherRead = await worker.fetch(makeRequest(
        "/rest/v1/" + table + "?select=id,student_id,class_id", { token: teacherBToken }
      ), { DB });
      assert.equal(otherTeacherRead.status, 200, table);
      assert.deepEqual(await otherTeacherRead.json(), [], table + " must remain isolated from another class");
    }

    const forgedDisciplineApproval = await worker.fetch(makeRequest("/rest/v1/sa_discipline", {
      method: "POST", token: teacherAToken,
      body: { ...discipline, id: "discipline-forged", status: "approved" }
    }), { DB });
    assert.equal(forgedDisciplineApproval.status, 403);
    assert.match(await forgedDisciplineApproval.text(), /teacher_discipline_status_must_remain_pending/);

    const crossClassEvaluation = await worker.fetch(makeRequest("/rest/v1/sa_evaluations", {
      method: "POST", token: teacherAToken,
      body: { ...evaluation, id: "evaluation-cross-class", student_id: "student-B", class_id: "class-B" }
    }), { DB });
    assert.equal(crossClassEvaluation.status, 403);
    assert.match(await crossClassEvaluation.text(), /class_scope_denied|student_class_mismatch/);

    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_rows WHERE table_name='sa_evaluations'"
    ).get().count, 1, "cross-class evaluation must not be persisted");
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_rows WHERE table_name='sa_discipline'"
    ).get().count, 1, "forged approval must not be persisted");
  } finally {
    sqlite.close();
  }
});
