import test from "node:test";
import assert from "node:assert/strict";
import { commitJournaledBackupMutation } from "../src/postgrest-write-store.js";

function fakeDb({ mode = "backup_active", baseline = 1, epoch = 9, existing = null,
  batchChanges = [1,1,1], batchError = false } = {}) {
  const calls = [];
  const idempotency = new Map();
  const state = { authority_mode: mode, baseline_complete: baseline, authority_epoch: epoch };
  return {
    calls, state,
    prepare(sql) {
      const statement = { sql, args: [], bind(...args) { this.args = args; return this; } };
      statement.first = async () => {
        if (sql.includes("FROM school_mutation_idempotency")) return idempotency.get(`${statement.args[0]}:${statement.args[1]}`) || null;
        if (sql.includes("FROM school_migration_state")) return { ...state };
        if (sql.includes("FROM school_rows")) return existing ? { ...existing } : null;
        return null;
      };
      return statement;
    },
    async batch(statements) {
      calls.push(statements);
      if (batchError) throw new Error("synthetic transaction failure");
      if (statements.length === 3 && batchChanges[2] === 1) {
        const a = statements[2].args;
        idempotency.set(`${a[0]}:${a[1]}`, { request_hash: a[2], response_json: a[3] });
      }
      return batchChanges.map(changes => ({ meta: { changes } }));
    }
  };
}
const actor = { userId: "manager-1", role: "manager" };
const row = { id: "att-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" };

test("inserts a row and its reverse journal in one D1 batch", async () => {
  const DB = fakeDb();
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.rowRevision, 1);
  assert.equal(result.authorityEpoch, 9);
  assert.equal(result.syncStatus, "pending");
  assert.equal(result.replayed, undefined);
  assert.equal(DB.calls.length, 1);
  assert.equal(DB.calls[0].length, 3);
  assert.match(DB.calls[0][0].sql, /INSERT INTO school_rows/);
  assert.match(DB.calls[0][1].sql, /backup_to_primary/);
  assert.match(DB.calls[0][1].sql, /last_event_id=\\?/);
  assert.match(DB.calls[0][2].sql, /school_mutation_idempotency/);
  const replay = await commitJournaledBackupMutation({
    idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(replay.eventId, result.eventId);
  assert.equal(DB.calls.length, 1);
  const mismatch = await commitJournaledBackupMutation({
    idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert",
    payload: { ...row, status: "absent" }, actor
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.error, "idempotency_key_reused_with_different_request");
  assert.equal(DB.calls.length, 1);
});

test("updates use revision compare-and-swap and journal the complete merged row", async () => {
  const DB = fakeDb({ existing: {
    row_json: JSON.stringify({ ...row, notes: "قدیمی" }),
    row_revision: 4, is_deleted: 0
  }});
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "update",
    payload: { status: "absent" }, actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.rowRevision, 5);
  assert.equal(result.row.status, "absent");
  assert.equal(result.row.notes, "قدیمی");
  assert.match(DB.calls[0][0].sql, /row_revision=\? AND is_deleted=0/);
});

test("delete creates a tombstone instead of physically removing the row", async () => {
  const DB = fakeDb({ existing: { row_json: JSON.stringify(row), row_revision: 2, is_deleted: 0 } });
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "delete", payload: null, actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.row, null);
  assert.match(DB.calls[0][0].sql, /is_deleted=\?/);
  assert.match(DB.calls[0][1].sql, /operation/);
});


test("upsert uses primary-key conflict semantics and increments the row revision", async () => {
  const DB = fakeDb({ existing: { row_json: JSON.stringify(row), row_revision: 8, is_deleted: 0 } });
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "upsert",
    payload: { ...row, status: "absent" }, actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.rowRevision, 9);
  assert.equal(result.row.status, "absent");
});

test("does not journal when compare-and-swap loses a race", async () => {
  const DB = fakeDb({ existing: { row_json: JSON.stringify(row), row_revision: 2, is_deleted: 0 },
    batchChanges: [0,0] });
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "update",
    payload: { status: "absent" }, actor
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(DB.calls.length, 1);
});

test("a D1 transaction error is not acknowledged as a successful write", async () => {
  const DB = fakeDb({ batchError: true });
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "atomic_backup_write_failed");
});

test("write authority, baseline, actor and schema are fail-closed", async () => {
  let DB = fakeDb({ mode: "standby" });
  let result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001", DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor });
  assert.equal(result.error, "backup_not_write_authority");
  DB = fakeDb({ baseline: 0 });
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001", DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor });
  assert.equal(result.error, "backup_not_write_authority");
  DB = fakeDb();
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001", DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor: { userId:"x", role:"student" } });
  assert.equal(result.error, "authenticated_actor_required");
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001", DB, table: "sa_users", rowId: "u-1", operation: "insert", payload: {id:"u-1"}, actor });
  assert.equal(result.error, "write_resource_blocked");
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001", DB, table: "sa_parent_contacts", rowId: "p-1", operation: "insert", payload: {id:"p-1"}, actor });
  assert.equal(result.error, "write_resource_blocked");
});

test("rejects sensitive nested payloads, oversized rows and primary-key mutation", async () => {
  const DB = fakeDb();
  let result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert",
    payload: { ...row, metadata: { access_token: "do-not-store" } }, actor
  });
  assert.equal(result.error, "sensitive_or_oversized_payload_rejected");
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert",
    payload: { ...row, weekday: "x".repeat(300000) }, actor
  });
  assert.equal(result.error, "sensitive_or_oversized_payload_rejected");
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "update",
    payload: { id: "att-2" }, actor
  });
  assert.equal(result.error, "row_id_mismatch");
});

test("does not resurrect tombstones or pretend missing updates succeeded", async () => {
  const DB = fakeDb({ existing: { row_json: "null", row_revision: 3, is_deleted: 1 } });
  let result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "upsert", payload: row, actor
  });
  assert.equal(result.error, "deleted_row_restore_requires_explicit_flow");
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_attendance", rowId: "att-1", operation: "update", payload: { status:"absent" }, actor
  });
  assert.equal(result.error, "row_not_found");
});


test("classwide homework task upsert is allowed only with deterministic source linkage", async () => {
  const DB = fakeDb();
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_homework_tasks", operation: "upsert",
    conflictTarget: "guidance_id",
    payload: { id: "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233",
      guidance_id: "classwide-task-1-student-1", student_id: "student-1",
      class_id: "class-1", source_type: "classwide", source_id: "task-1",
      homework: "تمرین", assigned_at: "2026-12-03T10:00:00Z", due_date: "2026-12-04",
      active: true, created_at: "2026-12-03T10:00:00Z", updated_at: "2026-12-03T10:00:00Z" },
    actor
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.row.source_type, "classwide");
  assert.equal(DB.calls.filter(call => call.sql && call.sql.includes("school_rows")).length > 0, true);
});

test("weekly schedule upsert resolves class_id+owner and preserves the existing primary key", async () => {
  const weekly = { id: "weekly-1", class_id: "class-1", owner: "teacher-1",
    owner_name: "معلم", updated_at: "2026-12-03T08:00:00Z", slots: { "شنبه_1": "ریاضی" } };
  const DB = fakeDb({ existing: {
    row_id: "weekly-1", row_json: JSON.stringify(weekly), row_revision: 3, is_deleted: 0
  }});
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_weekly_schedules", operation: "upsert",
    conflictTarget: "class_id,owner",
    payload: { id: "weekly-1", class_id: "class-1", owner: "teacher-1",
      slots: { "شنبه_1": "علوم" } },
    actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.rowId, "weekly-1");
  assert.equal(result.row.id, "weekly-1");
  assert.equal(result.row.owner_name, "معلم");
  assert.equal(result.row.slots["شنبه_1"], "علوم");
  assert.match(DB.calls[0][0].sql, /UPDATE school_rows/);
});

test("alternate conflict targets are exact, require values, and reject primary-key drift", async () => {
  const DB = fakeDb();
  let result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_weekly_schedules", operation: "upsert",
    conflictTarget: "owner,class_id",
    payload: { class_id: "class-1", owner: "teacher-1" }, actor
  });
  assert.equal(result.error, "unsupported_conflict_target");
  result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_homework_tasks", operation: "upsert",
    conflictTarget: "guidance_id",
    payload: { class_id: "class-1", homework: "تمرین" }, actor
  });
  assert.equal(result.error, "homework_task_guidance_trigger_parity_required");
});


test("alternate-key upsert can advance a verified baseline row from revision zero", async () => {
  const baselineRow = { id: "weekly-base-1", class_id: "class-1", owner: "teacher-1",
    owner_name: "معلم", updated_at: "2026-12-02T08:00:00Z", slots: {} };
  const DB = fakeDb({ existing: { row_id: "weekly-base-1",
    row_json: JSON.stringify(baselineRow), row_revision: 0, is_deleted: 0 } });
  const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
    DB, table: "sa_weekly_schedules", operation: "upsert",
    conflictTarget: "class_id,owner",
    payload: { class_id: "class-1", owner: "teacher-1", slots: { "شنبه_1": "فارسی" } },
    actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.rowRevision, 1);
  assert.equal(result.row.id, "weekly-base-1");
  assert.equal(result.row.slots["شنبه_1"], "فارسی");
});


test("durable writer independently blocks unimplemented source workflows for managers", async () => {
  const DB = fakeDb();
  for (const table of ["sa_documents","sa_student_guidance",
    "sa_messages"]) {
    const result = await commitJournaledBackupMutation({ idempotencyKey: "test-idempotency-key-0001",
      DB, table, rowId:"x", operation:"insert", payload:{id:"x"}, actor
    });
    assert.equal(result.ok, false, table);
    assert.equal(result.error, "write_resource_blocked", table);
  }
  assert.equal(DB.calls.length, 0);
});

test("requires a bounded caller idempotency key before touching authority state", async () => {
  const DB = fakeDb();
  const result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "valid_idempotency_key_required");
  assert.equal(DB.calls.length, 0);
});


test("durable writer rejects teacher writes to manager-owned master data", async () => {
  const DB = fakeDb();
  const teacher = { userId: "teacher-1", role: "teacher" };
  for (const table of ["sa_classes","sa_students"]) {
    const result = await commitJournaledBackupMutation({
      idempotencyKey: "test-masterdata-idempotency-0001",
      DB, table, rowId: "x", operation: "insert",
      payload: { id: "x", label: "class", grade: "1", section: "الف" }, actor: teacher
    });
    assert.equal(result.ok, false, table);
    assert.equal(result.error, "manager_role_required", table);
  }
  assert.equal(DB.calls.length, 0);
});


test("durable writer rejects teacher finance update and delete operations", async () => {
  const DB = fakeDb();
  const teacher = { userId: "teacher-1", role: "teacher" };
  for (const operation of ["update","delete"]) {
    const result = await commitJournaledBackupMutation({
      idempotencyKey: "test-finance-idempotency-0001",
      DB, table: "sa_finance", rowId: "fin-1", operation,
      payload: operation === "delete" ? null : { status: "approved" }, actor: teacher
    });
    assert.equal(result.ok, false);
    assert.equal(result.error, "finance_update_delete_manager_only");
  }
  assert.equal(DB.calls.length, 0);
});
