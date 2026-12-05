import test from "node:test";
import assert from "node:assert/strict";
import { handleReplicationIngest, readReceiverWatermarkInventory, verifyReceiverWatermarkManifestPage, recordVerifiedWatermarkProof } from "../src/replication-ingest.js";

const SECRET = "school-primary-to-backup-test-secret-32-bytes-minimum";
const SOURCE_ID = "supabase-school-primary";
const NOW = () => String(Math.floor(Date.now() / 1000));

function fakeDb(overrides = {}) {
  const journal = new Map();
  const rows = new Map();
  const state = {
    authority_epoch: 1,
    authority_mode: "standby",
    replication_source_id: SOURCE_ID,
    replication_schema_version: 1,
    ...overrides
  };
  const db = {
    journal, rows, state,
    prepare(sql) {
      return {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (this.sql.includes("FROM school_migration_state")) return { ...state };
          return null;
        },
        async all() {
          if (this.sql.includes("FROM school_change_journal WHERE change_id IN")) {
            return { results: this.args.map(id => journal.get(id)).filter(Boolean) };
          }
          return { results: [] };
        }
      };
    },
    async batch(statements) {
      const results = [];
      for (let i = 0; i < statements.length; i += 2) {
        const insert = statements[i];
        const a = insert.args;
        const [eventId, sourceId, tableName, rowId, operation, payloadJson, occurredAt,
          digest, rowRevision, eventSeq, schemaVersion, epoch, expectedEpoch, expectedSource, expectedSchema] = a;
        let inserted = 0;
        const rowKey = tableName + "\\u0000" + rowId;
        const revisionExists = Array.from(journal.values()).some(row =>
          row.table_name === tableName && row.row_id === rowId &&
          row.row_revision === rowRevision && row.direction === "primary_to_backup");
        const stateMatches = state.authority_mode === "standby" &&
          state.authority_epoch === expectedEpoch && state.replication_source_id === expectedSource &&
          state.replication_schema_version === expectedSchema && sourceId === expectedSource && epoch === expectedEpoch;
        if (stateMatches && !journal.has(eventId) && !revisionExists) {
          journal.set(eventId, {
            change_id: eventId, source_device: sourceId, table_name: tableName, row_id: rowId,
            operation, payload_json: payloadJson, occurred_at: occurredAt, payload_hash: digest,
            row_revision: rowRevision, event_seq: eventSeq, schema_version: schemaVersion, authority_epoch: epoch,
            direction: "primary_to_backup", sync_status: "applied"
          });
          inserted = 1;
        }
        results.push({ meta: { changes: inserted } });

        const upsert = statements[i + 1];
        const b = upsert.args;
        const [table, id, rowJson, updatedAt, revision, deleted, lastEventId, rowHash, checkEventId, checkHash] = b;
        const accepted = journal.get(checkEventId);
        let changed = 0;
        if (accepted && accepted.payload_hash === checkHash && accepted.direction === "primary_to_backup") {
          const key = table + "\\u0000" + id;
          const previous = rows.get(key);
          if (!previous || revision > previous.row_revision) {
            rows.set(key, {
              table_name: table, row_id: id, row_json: rowJson, source_updated_at: updatedAt,
              row_revision: revision, is_deleted: deleted, last_event_id: lastEventId, row_hash: rowHash
            });
            changed = 1;
          }
        }
        results.push({ meta: { changes: changed } });
      }
      return results;
    }
  };
  return db;
}

async function signedRequest(body, options = {}) {
  const raw = JSON.stringify(body);
  const timestamp = options.timestamp || NOW();
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signatureBytes = await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(timestamp + "." + raw));
  let binary = "";
  for (const byte of new Uint8Array(signatureBytes)) binary += String.fromCharCode(byte);
  const signature = "v1=" + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return new Request("https://backup.test/replication/ingest", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Replication-Timestamp": timestamp,
      "X-Replication-Signature": options.signature || signature
    },
    body: raw
  });
}

const event = (overrides = {}) => ({
  event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001",
  table_name: "sa_attendance",
  row_id: "attendance-1",
  operation: "insert",
  row_revision: 1,
  event_seq: 1,
  schema_version: 1,
  occurred_at: "2026-12-02T10:00:00Z",
  payload: { id: "attendance-1", student_id: "student-1", class_id: "class-1", status: "present" },
  ...overrides
});

const envFor = DB => ({
  DB,
  REPLICATION_HMAC_SECRET: SECRET,
  REPLICATION_SOURCE_ID: SOURCE_ID
});

test("accepts authenticated primary changes into the standby journal and row mirror", async () => {
  const DB = fakeDb();
  const response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [event()] }),
    envFor(DB)
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.accepted, 1);
  assert.equal(body.rows_applied, 1);
  assert.equal(DB.rows.get("sa_attendance\\u0000attendance-1").row_revision, 1);
  assert.equal(DB.journal.get("8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001").event_seq, 1);
  assert.equal(DB.rows.get("sa_attendance\\u0000attendance-1").is_deleted, 0);
});

test("exact event replay is idempotent and changed replay is rejected", async () => {
  const DB = fakeDb(), env = envFor(DB);
  const original = event();
  let response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [original] }), env);
  assert.equal(response.status, 200);
  response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [original] }), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).duplicates, 1);
  response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1,
      events: [event({ payload: { id: "attendance-1", status: "absent" } })] }), env);
  assert.equal(response.status, 409);
});

test("newer row revision wins and delete tombstones cannot be undone by stale updates", async () => {
  const DB = fakeDb(), env = envFor(DB);
  const newerDelete = event({
    event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0002",
    operation: "delete", row_revision: 2, payload: null
  });
  const staleUpdate = event({
    event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0003",
    operation: "update", row_revision: 1
  });
  let response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [newerDelete] }), env);
  assert.equal(response.status, 200);
  response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [staleUpdate] }), env);
  assert.equal(response.status, 200);
  const row = DB.rows.get("sa_attendance\\u0000attendance-1");
  assert.equal(row.row_revision, 2);
  assert.equal(row.is_deleted, 1);
  assert.equal(row.row_json, "null");
});

test("rejects password and token material before it reaches D1", async () => {
  const DB = fakeDb(), env = envFor(DB);
  const unsafe = event({
    table_name: "sa_users", row_id: "teacher-1",
    payload: { id: "teacher-1", username: "teacher", role: "teacher", password: "legacy-secret" }
  });
  const response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [unsafe] }), env);
  assert.equal(response.status, 400);
  assert.equal(DB.journal.size, 0);
});

test("rejects unapproved tables and mismatched row primary keys", async () => {
  const DB = fakeDb(), env = envFor(DB);
  let response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1,
      events: [event({ table_name: "sa_shared_inbox_tokens" })] }), env);
  assert.equal(response.status, 400);
  response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1,
      events: [event({ payload: { id: "different-id" } })] }), env);
  assert.equal(response.status, 400);
});

test("fences stale epochs and refuses writes after backup promotion", async () => {
  const DB = fakeDb({ authority_epoch: 2 });
  let response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [event()] }),
    envFor(DB)
  );
  assert.equal(response.status, 409);
  DB.state.authority_epoch = 1;
  DB.state.authority_mode = "backup_active";
  response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [event()] }),
    envFor(DB)
  );
  assert.equal(response.status, 409);
  assert.equal(DB.journal.size, 0);
});

test("rejects missing or invalid source event sequence", async () => {
  const DB = fakeDb();
  const response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [event({ event_seq: 0 })] }),
    envFor(DB));
  assert.equal(response.status, 400);
  assert.equal(DB.journal.size, 0);
});

test("rejects duplicate row revisions in one batch and bad signatures", async () => {
  const DB = fakeDb(), env = envFor(DB);
  const duplicate = event({
    event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0004",
    operation: "update"
  });
  let response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1,
      events: [event(), duplicate] }), env);
  assert.equal(response.status, 400);
  response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1, events: [event()] },
      { signature: "v1=invalid" }), env);
  assert.equal(response.status, 401);
});


test("watermark inventory detects missing, unapplied, and duplicate sequence rows", async () => {
  let inventoryRow = {
    received_events: 3, unique_event_sequences: 3, applied_events: 3,
    unapplied_events: 0, highest_event_seq: 9
  };
  const db = {
    prepare(sql) {
      return {
        bind(...args) { this.args = args; return this; },
        async first() {
          assert.match(sql, /event_seq <= \?/);
          assert.deepEqual(this.args, [9]);
          return inventoryRow;
        }
      };
    }
  };
  let result = await readReceiverWatermarkInventory(db, 9, 3);
  assert.equal(result.inventory_consistent, true);
  assert.equal(result.count_matches_expected, true);

  inventoryRow = { ...inventoryRow, received_events: 2, unique_event_sequences: 2, applied_events: 2 };
  result = await readReceiverWatermarkInventory(db, 9, 3);
  assert.equal(result.inventory_consistent, false);
  assert.equal(result.count_matches_expected, false);

  inventoryRow = { ...inventoryRow, received_events: 3, unique_event_sequences: 2, applied_events: 2, unapplied_events: 1 };
  result = await readReceiverWatermarkInventory(db, 9, 3);
  assert.equal(result.inventory_consistent, false);
});

test("watermark inventory rejects unsafe arguments", async () => {
  await assert.rejects(() => readReceiverWatermarkInventory({}, -1), TypeError);
  await assert.rejects(() => readReceiverWatermarkInventory({}, 1, 1.5), TypeError);
});


test("watermark manifest page accepts exact event id and canonical event hash", async () => {
  const item = { event_seq: 7, event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001", event_hash: "A".repeat(43) };
  const DB = { prepare(sql) {
    return { bind(...args) { this.args = args; return this; }, async all() {
      assert.match(sql, /event_seq IN/);
      assert.deepEqual(this.args, [7]);
      return { results: [{ event_seq: 7, change_id: item.event_id, payload_hash: item.event_hash, sync_status: "applied" }] };
    } };
  } };
  const response = await verifyReceiverWatermarkManifestPage(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, watermark: 9, events: [item] }),
    { DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_SOURCE_ID: SOURCE_ID }
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.page_match, true);
  assert.equal(body.exact_source_event_set_proven, false);
});

test("watermark manifest page rejects missing, altered and unapplied receiver events", async () => {
  const item = { event_seq: 7, event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001", event_hash: "B".repeat(43) };
  for (const receiverRow of [
    null,
    { event_seq: 7, change_id: item.event_id, payload_hash: "C".repeat(43), sync_status: "applied" },
    { event_seq: 7, change_id: item.event_id, payload_hash: item.event_hash, sync_status: "pending" }
  ]) {
    const DB = { prepare() {
      return { bind() { return this; }, async all() { return { results: receiverRow ? [receiverRow] : [] }; } };
    } };
    const response = await verifyReceiverWatermarkManifestPage(
      await signedRequest({ schema_version: 1, source_id: SOURCE_ID, watermark: 9, events: [item] }),
      { DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_SOURCE_ID: SOURCE_ID }
    );
    assert.equal(response.status, 409);
    assert.equal((await response.json()).page_match, false);
  }
});

test("watermark manifest page rejects duplicate sequences and events beyond the watermark", async () => {
  const DB = { prepare() { throw new Error("database must not be queried"); } };
  const env = { DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_SOURCE_ID: SOURCE_ID };
  const a = { event_seq: 7, event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001", event_hash: "A".repeat(43) };
  let response = await verifyReceiverWatermarkManifestPage(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, watermark: 9, events: [a, { ...a, event_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0002" }] }), env);
  assert.equal(response.status, 400);
  response = await verifyReceiverWatermarkManifestPage(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, watermark: 6, events: [a] }), env);
  assert.equal(response.status, 400);
});


function watermarkProofDb({ baseline = true, received = 2, unique = 2, applied = 2, unapplied = 0, highest = 2 } = {}) {
  const proofs = new Map();
  return {
    proofs,
    prepare(sql) {
      const statement = { args: [], bind(...args) { this.args = args; return this; },
        async first() {
          if (sql.includes("FROM school_replication_baselines")) {
            return baseline ? { baseline_id: this.args[0] } : null;
          }
          if (sql.includes("COUNT(*) AS received_events")) return {
            received_events: received, unique_event_sequences: unique,
            applied_events: applied, unapplied_events: unapplied, highest_event_seq: highest,
          };
          if (sql.includes("FROM school_replication_watermark_proofs")) return proofs.get(this.args[0]) || null;
          return null;
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO school_replication_watermark_proofs")) {
            const [baselineId, sourceId, epoch, start, watermark, expected] = this.args;
            if (!proofs.has(baselineId)) proofs.set(baselineId, {
              source_id: sourceId, authority_epoch: epoch,
              snapshot_start_event_seq: start, watermark, expected_events: expected,
            });
          }
          return { meta: { changes: 1 } };
        }
      };
      return statement;
    }
  };
}

test("records an exact HMAC-authenticated watermark proof for the matching active baseline", async () => {
  const DB = watermarkProofDb();
  const body = { schema_version: 1, source_id: SOURCE_ID,
    baseline_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001",
    authority_epoch: 1, snapshot_start_event_seq: 1, watermark: 2, expected_events: 2 };
  const response = await recordVerifiedWatermarkProof(await signedRequest(body), envFor(DB));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.proof_recorded, true);
  assert.equal(DB.proofs.get(body.baseline_id).watermark, 2);
});

test("refuses watermark proofs with a mismatched receiver inventory or inactive baseline", async () => {
  const body = { schema_version: 1, source_id: SOURCE_ID,
    baseline_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001",
    authority_epoch: 1, snapshot_start_event_seq: 1, watermark: 2, expected_events: 2 };
  let DB = watermarkProofDb({ received: 1, unique: 1, applied: 1, highest: 1 });
  let response = await recordVerifiedWatermarkProof(await signedRequest(body), envFor(DB));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "receiver_watermark_inventory_mismatch");
  DB = watermarkProofDb({ baseline: false });
  response = await recordVerifiedWatermarkProof(await signedRequest(body), envFor(DB));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "baseline_not_loading");
});

test("rejects a watermark below the fenced snapshot boundary and invalid signatures", async () => {
  const DB = watermarkProofDb();
  const body = { schema_version: 1, source_id: SOURCE_ID,
    baseline_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001",
    authority_epoch: 1, snapshot_start_event_seq: 3, watermark: 2, expected_events: 2 };
  let response = await recordVerifiedWatermarkProof(await signedRequest(body), envFor(DB));
  assert.equal(response.status, 400);
  const valid = { ...body, watermark: 3 };
  response = await recordVerifiedWatermarkProof(await signedRequest(valid, { signature: "v1=invalid" }), envFor(DB));
  assert.equal(response.status, 401);
});


test("rejects media, file, photo and storage references even in nested JSON", async () => {
  const DB = fakeDb(), env = envFor(DB);
  for (const payload of [
    { id: "student-1", photo_path: "students/a.jpg" },
    { id: "award-1", certificate_path: "certificates/a.pdf" },
    { id: "message-1", content: { audio_url: "https://files.invalid/a.mp3" } },
    { id: "task-1", items: [{ attachment_path: "uploads/a.docx" }] },
  ]) {
    const response = await handleReplicationIngest(
      await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1,
        events: [event({ table_name: "sa_students", row_id: String(payload.id), payload })] }),
      env);
    assert.equal(response.status, 400);
  }
  assert.equal(DB.journal.size, 0);
});

test("accepts bigint identity rows as decimal text identifiers", async () => {
  const DB = fakeDb(), env = envFor(DB);
  const response = await handleReplicationIngest(
    await signedRequest({ schema_version: 1, source_id: SOURCE_ID, authority_epoch: 1,
      events: [event({ table_name: "teacher_entries", row_id: "9223372036854775000",
        payload: { id: "9223372036854775000", entry_type: "attendance", details: "entry" } })] }),
    env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).accepted, 1);
});
