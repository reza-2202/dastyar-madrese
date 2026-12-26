import test from "node:test";
import assert from "node:assert/strict";
import { handleReplicationAuthUsers, handleReplicationAuthSyncStart } from "../src/replication-auth-users.js";

const SECRET = "school-primary-to-backup-auth-test-secret-32";
const SOURCE = "supabase-school-primary";
const SYNC_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SYNC_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function fakeDb() {
  const calls = [];
  const state = {
    authority_epoch: 1, authority_mode: "standby",
    replication_source_id: SOURCE, replication_schema_version: 1,
    generation: 1, active_sync_id: SYNC_A,
  };
  return {
    calls, state,
    prepare(sql) {
      const statement = {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (sql.includes("FROM school_migration_state")) return { ...state };
          if (sql.includes("INSERT INTO school_auth_sync_state")) {
            state.generation += 1;
            state.active_sync_id = this.args[0];
            return { generation: state.generation };
          }
          return null;
        },
      };
      return statement;
    },
    async batch(statements) {
      calls.push(...statements);
      const guard = statements[0];
      const accepted = guard?.args?.[0] === state.generation && guard?.args?.[1] === state.active_sync_id;
      return statements.map((_, index) => ({ meta: { changes: accepted ? (index === 0 ? 1 : 1) : 0 } }));
    },
  };
}

async function request(body, signatureOverride, path = "/replication/auth-users") {
  const raw = JSON.stringify({
    sync_id: SYNC_A,
    sync_generation: 1,
    final_batch: false,
    ...body,
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + raw));
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  const signature = signatureOverride || "v1=" + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return new Request("https://backup.test" + path, {
    method: "POST",
    headers: { "X-Replication-Timestamp": timestamp, "X-Replication-Signature": signature },
    body: raw,
  });
}

const env = DB => ({ DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_SOURCE_ID: SOURCE });
const user = {
  user_id: "teacher-1", action: "upsert", source_revision: 3,
  username: "Teacher.One", display_name: "معلم نمونه", password_hash: "A".repeat(43), password_salt: "B".repeat(22),
  password_kdf: "PBKDF2-SHA256", password_iterations: 310000,
  role: "teacher", class_scope: ["1-A"], enabled: true,
};

test("accepts signed hashed auth mirrors with a monotonic snapshot fence", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [user],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).auth_rows_changed, 1);
  assert.equal(DB.calls.length, 3);
  assert.match(DB.calls[0].sql, /school_auth_sync_state/);
  assert.deepEqual(DB.calls[0].args, [1, SYNC_A]);
  assert.match(DB.calls[1].sql, /UPDATE school_auth_sessions/);
  assert.match(DB.calls[1].sql, /source_revision < \?/);
  assert.match(DB.calls[2].sql, /display_name/);
  assert.equal(DB.calls[2].args[2], "معلم نمونه");
  assert.match(DB.calls[2].sql, /password_kdf/);
  assert.match(DB.calls[2].sql, /must_reset_password/);
  assert.match(DB.calls[2].sql, /VALUES|SELECT/);
  assert.match(DB.calls[2].sql, /1,0/); // Mirrored legacy password hash is usable without forcing a password reset.
  assert.equal(DB.calls[2].args[5], "PBKDF2-SHA256");
  assert.match(DB.calls[2].sql, /excluded.source_revision > school_auth_users.source_revision/);
});

test("atomically allocates a higher generation and supersedes the older run", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthSyncStart(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    sync_id: SYNC_B, sync_generation: undefined,
    start_only: true, final_batch: false, users: [],
  }, undefined, "/replication/auth-sync/start"), env(DB));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, sync_id: SYNC_B, sync_generation: 2 });
  assert.equal(DB.state.active_sync_id, SYNC_B);
  assert.equal(DB.state.generation, 2);
});

test("a superseded run cannot write a stale page or finalize a snapshot", async () => {
  const DB = fakeDb();
  await handleReplicationAuthSyncStart(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    sync_id: SYNC_B, start_only: true, final_batch: false, users: [],
  }), env(DB));
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    sync_id: SYNC_A, sync_generation: 1, final_batch: true, users: [user],
  }), env(DB));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "auth_sync_generation_superseded");
  assert.equal(DB.calls.length, 5);
  assert.match(DB.calls[0].sql, /generation=\?/);
  for (const statement of DB.calls.slice(1)) assert.match(statement.sql, /school_auth_sync_state/);
});

test("maps the legacy admin role to the Worker manager role", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [{ ...user, role: "admin" }],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.calls[2].args[7], "manager");
});

test("rejects plaintext passwords even when a password hash is also supplied", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, password: "must-not-cross-the-wire" }],
  }), env(DB));
  assert.equal(response.status, 400);
  assert.equal(DB.calls.length, 0);
});

test("rejects invalid roles, weak KDF parameters, missing generation and bad signatures", async () => {
  const DB = fakeDb();
  let response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [{ ...user, role: "student" }],
  }), env(DB));
  assert.equal(response.status, 400);
  response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [{ ...user, password_iterations: 1000 }],
  }), env(DB));
  assert.equal(response.status, 400);
  response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    sync_generation: undefined, users: [user],
  }), env(DB));
  assert.equal(response.status, 400);
  response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [user],
  }, "v1=invalid"), env(DB));
  assert.equal(response.status, 401);
});

test("accepts revision zero for a fresh consistent baseline auth snapshot", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, source_revision: 0 }],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.calls.length, 3);
  assert.equal(DB.calls[2].args[9], 0);
});

test("auth revision retries do not revoke sessions unless the source revision advances", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [{ ...user, source_revision: 3 }],
  }), env(DB));
  assert.equal(response.status, 200);
  const revoke = DB.calls[1];
  assert.match(revoke.sql, /source_revision < \?/);
  assert.deepEqual(revoke.args, ["teacher-1", 1, SYNC_A, "teacher-1", 3]);
  assert.match(DB.calls[2].sql, /WHERE excluded.source_revision > school_auth_users.source_revision/);
});

test("stale disable events cannot revoke sessions belonging to a newer account revision", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ user_id: "teacher-1", action: "disable", source_revision: 2 }],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.calls.length, 3);
  assert.match(DB.calls[1].sql, /source_revision < \?/);
  assert.deepEqual(DB.calls[1].args, ["teacher-1", 1, SYNC_A, "teacher-1", 2]);
  assert.match(DB.calls[2].sql, /source_revision < \?/);
});

test("complete auth snapshots fence both absent-account revocation and disabling", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    final_batch: true, users: [user],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).snapshot_finalized, true);
  assert.equal(DB.calls.length, 5);
  assert.match(DB.calls[3].sql, /school_auth_sync_state/);
  assert.match(DB.calls[4].sql, /SET enabled=0/);
  assert.match(DB.calls[4].sql, /school_auth_sync_state/);
});

test("an empty final auth snapshot is valid and disables all mirrored accounts", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    final_batch: true, users: [],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).snapshot_finalized, true);
  assert.equal(DB.calls.length, 3);
  assert.match(DB.calls[2].sql, /SET enabled=0/);
});

test("an empty non-final auth batch is rejected without touching accounts", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [],
  }), env(DB));
  assert.equal(response.status, 400);
  assert.equal(DB.calls.length, 0);
});
