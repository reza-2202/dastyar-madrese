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
      ('sa_classes',1),('sa_students',1),('sa_class_homework',1),
      ('sa_class_homework_feedback',1),('sa_homework_tasks',1),('sa_homework_feedback',1);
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

async function seedUser(sqlite, { id, username, displayName, role, classScope, password }) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await passwordHash(password, salt);
  sqlite.prepare(`
    INSERT INTO school_auth_users
      (user_id,username_norm,display_name,password_hash,password_salt,password_kdf,
       password_iterations,role,class_scope_json,enabled,must_reset_password,source_revision)
    VALUES(?,?,?,?,?,'PBKDF2-SHA256',310000,?,?,1,0,1)
  `).run(id, username, displayName, hash, b64url(salt), role, JSON.stringify(classScope));
}

function makeRequest(path, { method = "GET", token, body, prefer = "return=representation" } = {}) {
  const headers = { Origin: "https://reza-2202.github.io" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = prefer;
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

test("classwide homework outage flow preserves assignment, student dossier and feedback parity", {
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

    await seedUser(sqlite, { id: "manager", username: "manager-fixture", displayName: "Manager", role: "manager", classScope: [], password });
    await seedUser(sqlite, { id: "teacher-a", username: "teacher-a", displayName: "Teacher A", role: "teacher", classScope: ["class-A"], password });
    await seedUser(sqlite, { id: "teacher-b", username: "teacher-b", displayName: "Teacher B", role: "teacher", classScope: ["class-B"], password });
    const managerToken = await login(DB, "manager-fixture", password);
    const teacherAToken = await login(DB, "teacher-a", password);
    const teacherBToken = await login(DB, "teacher-b", password);
    const now = "2026-12-04T09:00:00.000Z";
    const assignment = {
      class_id: "class-A", class_name: "Class A", title: "تمرین ریاضی",
      items: ["تمرین صفحه ۱۲", "حل سه مسئله"], assigned_by: "Teacher A",
      assigned_username: "teacher-a", assigned_at: now, due_date: "2026-12-05",
      active: true, updated_at: now
    };

    const createAssignment = () => worker.fetch(makeRequest("/rest/v1/sa_class_homework", {
      method: "POST", token: teacherAToken, body: assignment
    }), { DB });
    const assignmentResponse = await createAssignment();
    assert.equal(assignmentResponse.status, 200, await assignmentResponse.clone().text());
    const savedAssignment = (await assignmentResponse.json())[0];
    assert.match(savedAssignment.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.deepEqual(savedAssignment.items, assignment.items);

    const assignmentRetry = await createAssignment();
    assert.equal(assignmentRetry.status, 200, "retry of an insert with a source-generated UUID must be idempotent");
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_rows WHERE table_name='sa_class_homework' AND is_deleted=0"
    ).get().count, 1);

    const guidanceId = "classwide-" + savedAssignment.id + "-student-A";
    const dossier = {
      guidance_id: guidanceId, student_id: "student-A", class_id: "class-A",
      source_type: "classwide", source_id: savedAssignment.id,
      subject: assignment.title, homework: assignment.items.join("\n"),
      guidance: "", duration: "", assigned_by: "Teacher A", assigned_role: "teacher",
      assigned_at: now, due_date: assignment.due_date, active: true, updated_at: now
    };
    const dossierResponse = await worker.fetch(makeRequest(
      "/rest/v1/sa_homework_tasks?on_conflict=guidance_id",
      { method: "POST", token: teacherAToken, body: dossier, prefer: "resolution=merge-duplicates,return=representation" }
    ), { DB });
    assert.equal(dossierResponse.status, 200, await dossierResponse.clone().text());
    const savedDossier = (await dossierResponse.json())[0];
    assert.match(savedDossier.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(savedDossier.guidance_id, guidanceId);

    const feedback = {
      task_id: savedAssignment.id, class_id: "class-A", student_id: "student-A",
      status: "done", comment: "انجام شد", teacher_username: "teacher-a", teacher_name: "Teacher A"
    };
    const feedbackResponse = await worker.fetch(makeRequest("/rest/v1/sa_class_homework_feedback", {
      method: "POST", token: teacherAToken, body: feedback
    }), { DB });
    assert.equal(feedbackResponse.status, 200, await feedbackResponse.clone().text());
    const savedFeedback = (await feedbackResponse.json())[0];
    assert.match(savedFeedback.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

    const mirroredFeedback = {
      task_id: savedDossier.id, student_id: "student-A", class_id: "class-A",
      status: "done", comment: "انجام شد", next_step: "",
      teacher_username: "teacher-a", teacher_name: "Teacher A"
    };
    const mirrorResponse = await worker.fetch(makeRequest("/rest/v1/sa_homework_feedback", {
      method: "POST", token: teacherAToken, body: mirroredFeedback
    }), { DB });
    assert.equal(mirrorResponse.status, 200, await mirrorResponse.clone().text());

    for (const table of ["sa_class_homework", "sa_class_homework_feedback", "sa_homework_tasks", "sa_homework_feedback"]) {
      const managerRead = await worker.fetch(makeRequest(
        "/rest/v1/" + table + "?select=id,class_id", { token: managerToken }
      ), { DB });
      assert.equal(managerRead.status, 200, table);
      assert.equal((await managerRead.json()).length, 1, table + " must be immediately visible to manager");
      const otherTeacherRead = await worker.fetch(makeRequest(
        "/rest/v1/" + table + "?select=id,class_id", { token: teacherBToken }
      ), { DB });
      assert.equal(otherTeacherRead.status, 200, table);
      assert.deepEqual(await otherTeacherRead.json(), [], table + " must remain isolated from another class");
    }

    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS count FROM school_change_journal WHERE table_name IN ('sa_class_homework','sa_homework_tasks','sa_class_homework_feedback','sa_homework_feedback')"
    ).get().count, 4, "all four related homework records must be durably journaled");
  } finally {
    sqlite.close();
  }
});
