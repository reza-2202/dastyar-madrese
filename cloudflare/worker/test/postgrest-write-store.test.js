import test from "node:test";
import assert from "node:assert/strict";
import { commitJournaledBackupMutation } from "../src/postgrest-write-store.js";

function fakeDb({ mode = "backup_active", baseline = 1, epoch = 9, existing = null,
  batchChanges = [1,1], batchError = false } = {}) {
  const calls = [];
  const state = { authority_mode: mode, baseline_complete: baseline, authority_epoch: epoch };
  return {
    calls, state,
    prepare(sql) {
      const statement = { sql, args: [], bind(...args) { this.args = args; return this; } };
      statement.first = async () => {
        if (sql.includes("FROM school_migration_state")) return { ...state };
        if (sql.includes("FROM school_rows")) return existing ? { ...existing } : null;
        return null;
      };
      return statement;
    },
    async batch(statements) {
      calls.push(statements);
      if (batchError) throw new Error("synthetic transaction failure");
      return batchChanges.map(changes => ({ meta: { changes } }));
    }
  };
}
const actor = { userId: "manager-1", role: "manager" };
const row = { id: "att-1", student_id: "student-1", class_id: "class-1", date: "2026-12-03", status: "present" };

test("inserts a row and its reverse journal in one D1 batch", async () => {
  const DB = fakeDb();
  const result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.rowRevision, 1);
  assert.equal(result.authorityEpoch, 9);
  assert.equal(result.syncStatus, "pending");
  assert.equal(DB.calls.length, 1);
  assert.equal(DB.calls[0].length, 2);
  assert.match(DB.calls[0][0].sql, /INSERT INTO school_rows/);
  assert.match(DB.calls[0][1].sql, /direction='backup_to_primary'/);
  assert.match(DB.calls[0][1].sql, /last_event_id=\\?/);
});

test("updates use revision compare-and-swap and journal the complete merged row", async () => {
  const DB = fakeDb({ existing: {
    row_json: JSON.stringify({ ...row, notes: "قدیمی" }),
    row_revision: 4, is_deleted: 0
  }});
  const result = await commitJournaledBackupMutation({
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
  const result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "delete", payload: null, actor
  });
  assert.equal(result.ok, true);
  assert.equal(result.row, null);
  assert.match(DB.calls[0][0].sql, /is_deleted=\?/);
  assert.match(DB.calls[0][1].sql, /operation/);
});


test("upsert uses primary-key conflict semantics and increments the row revision", async () => {
  const DB = fakeDb({ existing: { row_json: JSON.stringify(row), row_revision: 8, is_deleted: 0 } });
  const result = await commitJournaledBackupMutation({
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
  const result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "update",
    payload: { status: "absent" }, actor
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(DB.calls.length, 1);
});

test("a D1 transaction error is not acknowledged as a successful write", async () => {
  const DB = fakeDb({ batchError: true });
  const result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "atomic_backup_write_failed");
});

test("write authority, baseline, actor and schema are fail-closed", async () => {
  let DB = fakeDb({ mode: "standby" });
  let result = await commitJournaledBackupMutation({ DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor });
  assert.equal(result.error, "backup_not_write_authority");
  DB = fakeDb({ baseline: 0 });
  result = await commitJournaledBackupMutation({ DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor });
  assert.equal(result.error, "backup_not_write_authority");
  DB = fakeDb();
  result = await commitJournaledBackupMutation({ DB, table: "sa_attendance", rowId: "att-1", operation: "insert", payload: row, actor: { userId:"x", role:"student" } });
  assert.equal(result.error, "authenticated_actor_required");
  result = await commitJournaledBackupMutation({ DB, table: "sa_users", rowId: "u-1", operation: "insert", payload: {id:"u-1"}, actor });
  assert.equal(result.error, "write_resource_blocked");
  result = await commitJournaledBackupMutation({ DB, table: "sa_parent_contacts", rowId: "p-1", operation: "insert", payload: {id:"p-1"}, actor });
  assert.equal(result.error, "write_resource_blocked");
});

test("rejects sensitive nested payloads, oversized rows and primary-key mutation", async () => {
  const DB = fakeDb();
  let result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert",
    payload: { ...row, metadata: { access_token: "do-not-store" } }, actor
  });
  assert.equal(result.error, "sensitive_or_oversized_payload_rejected");
  result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "insert",
    payload: { ...row, notes: "x".repeat(300000) }, actor
  });
  assert.equal(result.error, "sensitive_or_oversized_payload_rejected");
  result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "update",
    payload: { id: "att-2" }, actor
  });
  assert.equal(result.error, "row_id_mismatch");
});

test("does not resurrect tombstones or pretend missing updates succeeded", async () => {
  const DB = fakeDb({ existing: { row_json: "null", row_revision: 3, is_deleted: 1 } });
  let result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "upsert", payload: row, actor
  });
  assert.equal(result.error, "deleted_row_restore_requires_explicit_flow");
  result = await commitJournaledBackupMutation({
    DB, table: "sa_attendance", rowId: "att-1", operation: "update", payload: { status:"absent" }, actor
  });
  assert.equal(result.error, "row_not_found");
});
