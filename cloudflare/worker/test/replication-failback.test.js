import test from "node:test";
import assert from "node:assert/strict";
import { handleReplicationFailback } from "../src/replication-failback.js";

const SECRET = "school-primary-to-backup-failback-test-secret-32";
const SOURCE = "cloudflare-school-backup";

function fakeDb(initialMode = "backup_active") {
  const state = {
    authority_epoch: 7,
    authority_mode: initialMode,
    baseline_complete: 1,
    replication_source_id: "supabase-school-primary",
  };
  const journal = [
    {
      change_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2001",
      table_name: "sa_attendance", row_id: "a1", operation: "insert",
      payload_json: JSON.stringify({ id: "a1", status: "present" }),
      occurred_at: "2026-12-02T10:00:00Z", row_revision: 1, schema_version: 1,
      authority_epoch: 7, direction: "backup_to_primary", sync_status: "pending",
      failback_attempts: 0, failback_next_attempt_at: "2000-01-01 00:00:00",
      failback_locked_until: null, failback_lock_token: null,
    },
  ];
  const db = {
    state, journal,
    prepare(sql) {
      const statement = {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (sql.includes("FROM school_migration_state")) return { ...state };
          if (sql.includes("COUNT(*) AS count FROM school_change_journal")) {
            return { count: journal.filter(x => x.direction === "backup_to_primary" && x.sync_status !== "applied").length };
          }
          return null;
        },
        async all() {
          if (sql.includes("FROM school_change_journal WHERE failback_lock_token")) {
            return { results: journal.filter(x => x.failback_lock_token === statement.args[0] &&
              x.direction === "backup_to_primary" && x.sync_status === "pending" &&
              x.authority_epoch === statement.args[1]) };
          }
          return { results: [] };
        },
        async run() {
          const a = statement.args;
          if (sql.includes("SET authority_mode='failback'")) {
            if (state.authority_mode === "backup_active" && state.authority_epoch === a[0] && state.baseline_complete === 1) {
              state.authority_mode = "failback"; return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.includes("SET failback_attempts=failback_attempts+1")) {
            const [token, claimEpoch, limit, updateEpoch, stateEpoch] = a;
            if (state.authority_mode !== "failback" || state.authority_epoch !== stateEpoch ||
                claimEpoch !== stateEpoch || updateEpoch !== stateEpoch) return { meta: { changes: 0 } };
            const candidates = journal.filter(x => x.direction === "backup_to_primary" &&
              x.sync_status === "pending" && x.authority_epoch === claimEpoch &&
              !x.failback_lock_token).slice(0, limit);
            for (const row of candidates) {
              row.failback_attempts++;
              row.failback_lock_token = token;
              row.failback_locked_until = "2099-01-01 00:00:00";
            }
            return { meta: { changes: candidates.length } };
          }
          if (sql.includes("SET authority_mode='standby'")) {
            const [newEpoch, oldEpoch] = a;
            const pending = journal.some(x => x.direction === "backup_to_primary" && x.sync_status !== "applied");
            if (!pending && state.authority_mode === "failback" && state.authority_epoch === oldEpoch) {
              state.authority_mode = "standby"; state.authority_epoch = newEpoch;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return statement;
    },
    async batch(statements) {
      return statements.map(statement => {
        const a = statement.args, row = journal.find(x => x.change_id === a[0]);
        if (row && row.failback_lock_token === a[1] && row.sync_status === "pending") {
          if (statement.sql.includes("SET sync_status='applied'")) {
            row.sync_status = "applied";
            row.failback_lock_token = null;
            return { meta: { changes: 1 } };
          }
        }
        return { meta: { changes: 0 } };
      });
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
  return new Request("https://backup.test/replication/failback", {
    method: "POST",
    headers: { "X-Replication-Timestamp": timestamp, "X-Replication-Signature": signature },
    body: raw,
  });
}
const body = (action, extra = {}) => ({
  schema_version: 1, source_id: SOURCE, authority_epoch: 7, action, ...extra,
});
const env = DB => ({ DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_BACKUP_SOURCE_ID: SOURCE });

test("rejects unsigned failback control requests", async () => {
  const response = await handleReplicationFailback(await signedRequest(body("start"), "v1=invalid"), env(fakeDb()));
  assert.equal(response.status, 401);
});

test("fences backup writes before exporting reverse changes", async () => {
  const DB = fakeDb();
  const response = await handleReplicationFailback(await signedRequest(body("start")), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.state.authority_mode, "failback");
});

test("claims ordered reverse events, acknowledges them, and advances epoch only after drain", async () => {
  const DB = fakeDb("failback");
  let response = await handleReplicationFailback(await signedRequest(body("claim", { limit: 10 })), env(DB));
  let result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.claimed, 1);
  assert.equal(result.remaining, 1);
  assert.equal(result.events[0].event_id, DB.journal[0].change_id);
  assert.equal(result.events[0].payload.status, "present");

  response = await handleReplicationFailback(await signedRequest(body("complete", { new_authority_epoch: 8 })), env(DB));
  assert.equal(response.status, 409);

  response = await handleReplicationFailback(await signedRequest(body("ack", {
    success: true, events: [{ event_id: result.events[0].event_id, lock_token: result.events[0].lock_token }],
  })), env(DB));
  assert.equal(response.status, 200);

  response = await handleReplicationFailback(await signedRequest(body("complete", { new_authority_epoch: 8 })), env(DB));
  result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.authority_mode, "standby");
  assert.equal(DB.state.authority_epoch, 8);
});

test("does not claim reverse events from a stale authority epoch", async () => {
  const DB = fakeDb("failback");
  DB.journal.push({
    ...DB.journal[0],
    change_id: "8a7a5a2e-8e0b-4e31-9c2a-0c1eaa8b2002",
    row_id: "old-epoch-row",
    authority_epoch: 6,
    failback_lock_token: null,
    failback_locked_until: null,
  });
  const response = await handleReplicationFailback(
    await signedRequest(body("claim", { limit: 10 })), env(DB)
  );
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.claimed, 1);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].authority_epoch, 7);
  assert.equal(result.remaining, 2);
  assert.equal(DB.journal[1].failback_lock_token, null);
});

test("does not claim or acknowledge events outside the failback authority fence", async () => {
  const DB = fakeDb("standby");
  const response = await handleReplicationFailback(await signedRequest(body("claim")), env(DB));
  assert.equal(response.status, 409);
});
