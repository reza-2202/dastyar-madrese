import test from "node:test";
import assert from "node:assert/strict";
import { handleReplicationBaseline } from "../src/replication-baseline.js";
import { SOURCE_TABLES, stableJson, sha256 } from "../src/replication-ingest.js";

const SECRET = "school-primary-to-backup-baseline-test-secret-32";
const SOURCE = "supabase-school-primary";

function fakeDb() {
  const baselines = new Map();
  const tables = new Map();
  const fences = new Set();
  const watermarkProofs = new Map();
  const state = {
    authority_epoch: 1,
    authority_mode: "standby",
    replication_source_id: SOURCE,
    replication_schema_version: 1,
    baseline_complete: 0,
  };
  const db = {
    baselines, tables, fences, watermarkProofs, state, reconciliationConflicts: 0,
    prepare(sql) {
      const statement = {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (sql.includes("FROM school_migration_state")) return { ...state };
          if (sql.includes("FROM school_replication_watermark_proofs")) return watermarkProofs.get(statement.args[0]) || null;
          if (sql.includes("SELECT baseline_id FROM school_replication_baseline_fences")) return fences.has(statement.args[0]) ? { baseline_id: statement.args[0] } : null;
          if (sql.includes("FROM school_replication_baselines")) {
            if (sql.includes("NOT EXISTS") && fences.has(statement.args[statement.args.length - 1])) return null;
            return baselines.get(statement.args[0]) || null;
          }
          if (sql.includes("AS equal_revision_conflicts")) return {
            equal_revision_conflicts: db.reconciliationConflicts,
            preserved_newer_rows: 2,
            preserved_rows_absent_from_snapshot: 3,
          };
          if (sql.includes("COUNT(*) AS count FROM school_replication_baseline_rows")) return { count: 0 };
          if (sql.includes("FROM school_replication_baseline_chunks")) return null;
          return null;
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO school_replication_baseline_fences")) {
            const baseline = baselines.get(statement.args[0]);
            if (baseline && baseline.status === "loading") fences.add(statement.args[0]);
            return { meta: { changes: fences.has(statement.args[0]) ? 1 : 0 } };
          }
          return { meta: { changes: 1 } };
        },
        async all() {
          if (sql.includes("FROM school_replication_baseline_tables")) {
            return { results: Array.from(tables.values()).filter(x => x.baseline_id === statement.args[0]) };
          }
          if (sql.includes("FROM school_replication_baseline_rows")) return { results: [] };
          return { results: [] };
        },
      };
      return statement;
    },
    async batch(statements) {
      for (const statement of statements) {
        const a = statement.args, sql = statement.sql;
        if (sql.includes("INSERT OR IGNORE INTO school_replication_baselines")) {
          baselines.set(a[0], {
            baseline_id: a[0], source_id: a[1], authority_epoch: a[2],
            schema_version: a[3], status: "loading", manifest_hash: a[4],
          });
        } else if (sql.includes("INSERT OR IGNORE INTO school_replication_baseline_tables")) {
          const key = a[0] + ":" + a[1];
          if (!tables.has(key)) tables.set(key, {
            baseline_id: a[0], table_name: a[1], expected_rows: a[2], expected_hash: a[3],
          });
        } else if (sql.includes("UPDATE school_replication_baseline_tables")) {
          const key = a[2] + ":" + a[3];
          const old = tables.get(key);
          if (old) { old.expected_rows = a[0]; old.expected_hash = a[1]; }
        } else if (sql.includes("UPDATE school_replication_baselines SET manifest_hash")) {
          const row = baselines.get(a[3]);
          if (row) { row.manifest_hash = a[0]; row.expected_tables = a[1]; row.expected_rows = a[2]; }
        } else if (sql.includes("UPDATE school_replication_baselines") && sql.includes("status='complete'")) {
          const row = baselines.get(a[0]); if (row) row.status = "complete";
        } else if (sql.includes("UPDATE school_migration_state") && sql.includes("baseline_complete=1")) {
          state.baseline_complete = 1;
        } else if (sql.includes("DELETE FROM school_replication_baseline_tables")) {
          for (const [key, row] of tables) if (row.baseline_id === a[0]) tables.delete(key);
        }
      }
      return statements.map(() => ({ meta: { changes: 1 } }));
    },
  };
  return db;
}

async function signedRequest(body, signatureOverride) {
  const raw = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw));
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  const signature = signatureOverride || "v1=" + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return new Request("https://backup.test/replication/baseline/begin", {
    method: "POST",
    headers: { "X-Replication-Timestamp": timestamp, "X-Replication-Signature": signature },
    body: raw,
  });
}

const baseBody = (baselineId, extra = {}) => ({
  schema_version: 1, source_id: SOURCE, authority_epoch: 1, baseline_id: baselineId, ...extra,
});
const ENV = DB => ({ DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_SOURCE_ID: SOURCE });

test("rejects unauthenticated baseline requests", async () => {
  const DB = fakeDb();
  const req = await signedRequest(baseBody("8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001"), "v1=invalid");
  const response = await handleReplicationBaseline(req, ENV(DB), "", "begin");
  assert.equal(response.status, 401);
});

test("rejects incomplete source table manifests", async () => {
  const DB = fakeDb();
  const req = await signedRequest(baseBody("8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001", { tables: ["sa_students"] }));
  const response = await handleReplicationBaseline(req, ENV(DB), "", "begin");
  assert.equal(response.status, 400);
});

test("verifies and completes a full empty baseline manifest without enabling teacher traffic", async () => {
  const DB = fakeDb();
  const baselineId = "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0001";
  let req = await signedRequest(baseBody(baselineId, { tables: Array.from(SOURCE_TABLES.keys()).sort() }));
  let response = await handleReplicationBaseline(req, ENV(DB), "", "begin");
  assert.equal(response.status, 200);

  const emptyHash = await sha256("");
  const manifest = Array.from(SOURCE_TABLES.keys()).sort().map(table_name => ({
    table_name, expected_rows: 0, expected_hash: emptyHash,
  }));
  const manifestHash = await sha256(stableJson(manifest));
  req = await signedRequest(baseBody(baselineId, { tables: manifest, manifest_hash: manifestHash }));
  response = await handleReplicationBaseline(req, ENV(DB), "", "manifest");
  assert.equal(response.status, 200);

  DB.watermarkProofs.set(baselineId, { source_id: SOURCE, authority_epoch: 1,
    snapshot_start_event_seq: 0, watermark: 0, expected_events: 0 });
  req = await signedRequest(baseBody(baselineId));
  response = await handleReplicationBaseline(req, ENV(DB), "", "complete");
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.baseline_complete, true);
  assert.equal(result.api_ready, false);
  assert.equal(result.teacher_traffic_enabled, false);
  assert.equal(DB.state.baseline_complete, 1);
});


test("refuses to complete a baseline without an exact source watermark proof", async () => {
  const DB = fakeDb();
  const baselineId = "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0005";
  let req = await signedRequest(baseBody(baselineId, { tables: Array.from(SOURCE_TABLES.keys()).sort() }));
  await handleReplicationBaseline(req, ENV(DB), "", "begin");
  const emptyHash = await sha256("");
  const manifest = Array.from(SOURCE_TABLES.keys()).sort().map(table_name => ({
    table_name, expected_rows: 0, expected_hash: emptyHash,
  }));
  const manifestHash = await sha256(stableJson(manifest));
  req = await signedRequest(baseBody(baselineId, { tables: manifest, manifest_hash: manifestHash }));
  await handleReplicationBaseline(req, ENV(DB), "", "manifest");
  req = await signedRequest(baseBody(baselineId));
  const response = await handleReplicationBaseline(req, ENV(DB), "", "complete");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "exact_watermark_proof_required");
  assert.equal(DB.state.baseline_complete, 0);
  assert.equal(DB.fences.has(baselineId), false);
});

test("requires a non-negative source revision for every baseline row", async () => {
  const DB = fakeDb();
  const baselineId = "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0003";
  let req = await signedRequest(baseBody(baselineId, { tables: Array.from(SOURCE_TABLES.keys()).sort() }));
  await handleReplicationBaseline(req, ENV(DB), "", "begin");

  req = await signedRequest(baseBody(baselineId, {
    table_name: "sa_students", chunk_id: "revision-negative",
    rows: [{ row_id: "student-1", row_revision: -1, payload: { id: "student-1" } }],
  }));
  let response = await handleReplicationBaseline(req, ENV(DB), "", "chunk");
  assert.equal(response.status, 400);

  req = await signedRequest(baseBody(baselineId, {
    table_name: "sa_students", chunk_id: "revision-valid",
    rows: [{ row_id: "student-1", row_revision: 7, payload: { id: "student-1" } }],
  }));
  response = await handleReplicationBaseline(req, ENV(DB), "", "chunk");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, duplicate: false, rows: 1 });
});

test("fails closed on equal-revision content conflicts and does not complete the baseline", async () => {
  const DB = fakeDb();
  DB.reconciliationConflicts = 1;
  const baselineId = "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0004";
  let req = await signedRequest(baseBody(baselineId, { tables: Array.from(SOURCE_TABLES.keys()).sort() }));
  let response = await handleReplicationBaseline(req, ENV(DB), "", "begin");
  assert.equal(response.status, 200);

  const emptyHash = await sha256("");
  const manifest = Array.from(SOURCE_TABLES.keys()).sort().map(table_name => ({
    table_name, expected_rows: 0, expected_hash: emptyHash,
  }));
  const manifestHash = await sha256(stableJson(manifest));
  req = await signedRequest(baseBody(baselineId, { tables: manifest, manifest_hash: manifestHash }));
  response = await handleReplicationBaseline(req, ENV(DB), "", "manifest");
  assert.equal(response.status, 200);

  DB.watermarkProofs.set(baselineId, { source_id: SOURCE, authority_epoch: 1,
    snapshot_start_event_seq: 0, watermark: 0, expected_events: 0 });
  req = await signedRequest(baseBody(baselineId));
  response = await handleReplicationBaseline(req, ENV(DB), "", "complete");
  const result = await response.json();
  assert.equal(response.status, 409);
  assert.equal(result.error, "baseline_equal_revision_conflict");
  assert.equal(result.baseline_complete, false);
  assert.equal(DB.state.baseline_complete, 0);
  assert.equal(DB.fences.has(baselineId), true);
  req = await signedRequest(baseBody(baselineId, {
    table_name: "sa_students", chunk_id: "late-chunk",
    rows: [{ row_id: "student-late", row_revision: 1, payload: { id: "student-late" } }],
  }));
  response = await handleReplicationBaseline(req, ENV(DB), "", "chunk");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "baseline_not_loading");
});

test("rejects credential-bearing rows before staging", async () => {
  const DB = fakeDb();
  const baselineId = "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b0002";
  let req = await signedRequest(baseBody(baselineId, { tables: Array.from(SOURCE_TABLES.keys()).sort() }));
  await handleReplicationBaseline(req, ENV(DB), "", "begin");
  req = await signedRequest(baseBody(baselineId, {
    table_name: "sa_users", chunk_id: "chunk-1",
    rows: [{ row_id: "teacher-1", row_revision: 0, payload: { id: "teacher-1", username: "teacher", password: "unsafe" } }],
  }));
  const response = await handleReplicationBaseline(req, ENV(DB), "", "chunk");
  assert.equal(response.status, 400);
});
