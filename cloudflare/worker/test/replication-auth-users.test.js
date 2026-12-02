import test from "node:test";
import assert from "node:assert/strict";
import { handleReplicationAuthUsers } from "../src/replication-auth-users.js";

const SECRET = "school-primary-to-backup-auth-test-secret-32";
const SOURCE = "supabase-school-primary";

function fakeDb() {
  const calls = [];
  const state = {
    authority_epoch: 1, authority_mode: "standby",
    replication_source_id: SOURCE, replication_schema_version: 1,
  };
  return {
    calls, state,
    prepare(sql) {
      const statement = {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() { return sql.includes("FROM school_migration_state") ? { ...state } : null; },
      };
      return statement;
    },
    async batch(statements) {
      calls.push(...statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    },
  };
}

async function request(body, signatureOverride) {
  const raw = JSON.stringify({
    sync_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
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
  return new Request("https://backup.test/replication/auth-users", {
    method: "POST",
    headers: { "X-Replication-Timestamp": timestamp, "X-Replication-Signature": signature },
    body: raw,
  });
}

const env = DB => ({ DB, REPLICATION_HMAC_SECRET: SECRET, REPLICATION_SOURCE_ID: SOURCE });
const user = {
  user_id: "teacher-1", action: "upsert", source_revision: 3,
  username: "Teacher.One", password_hash: "A".repeat(43), password_salt: "B".repeat(22),
  password_kdf: "PBKDF2-SHA256", password_iterations: 310000,
  role: "teacher", class_scope: ["1-A"], enabled: true,
};

test("accepts only signed, hashed auth-user mirrors and revokes existing sessions", async () => {
  const DB = fakeDb();
  const body = { schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [user] };
  const response = await handleReplicationAuthUsers(await request(body), env(DB));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).auth_rows_changed, 1);
  assert.equal(DB.calls.length, 2);
  assert.match(DB.calls[0].sql, /UPDATE school_auth_sessions/);
  assert.match(DB.calls[0].sql, /source_revision < \?/);
  assert.equal(DB.calls[0].args[2], 3);
  assert.match(DB.calls[1].sql, /password_kdf/);
  assert.equal(DB.calls[1].args[4], "PBKDF2-SHA256");
  assert.match(DB.calls[1].sql, /excluded.source_revision > school_auth_users.source_revision/);
});

test("maps the legacy admin role to the Worker manager role", async () => {
  const DB = fakeDb();
  const body = { schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, role: "admin" }] };
  const response = await handleReplicationAuthUsers(await request(body), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.calls[1].args[6], "manager");
});

test("rejects plaintext passwords even when a password hash is also supplied", async () => {
  const DB = fakeDb();
  const body = { schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, password: "must-not-cross-the-wire" }] };
  const response = await handleReplicationAuthUsers(await request(body), env(DB));
  assert.equal(response.status, 400);
  assert.equal(DB.calls.length, 0);
});

test("rejects invalid roles, weak KDF parameters and bad signatures", async () => {
  const DB = fakeDb();
  let response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, role: "student" }],
  }), env(DB));
  assert.equal(response.status, 400);
  response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, password_iterations: 1000 }],
  }), env(DB));
  assert.equal(response.status, 400);
  response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [user],
  }, "v1=invalid"), env(DB));
  assert.equal(response.status, 401);
});


test("accepts revision zero for a fresh consistent baseline auth snapshot", async () => {
  const DB = fakeDb();
  const body = {
    schema_version: 1,
    source_id: SOURCE,
    authority_epoch: 1,
    users: [{ ...user, source_revision: 0 }],
  };
  const response = await handleReplicationAuthUsers(await request(body), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.calls.length, 2);
  assert.equal(DB.calls[1].args[8], 0);
});


test("auth revision retries do not revoke sessions unless the source revision advances", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ ...user, source_revision: 3 }],
  }), env(DB));
  assert.equal(response.status, 200);
  const revoke = DB.calls[0];
  assert.match(revoke.sql, /source_revision < \?/);
  assert.deepEqual(revoke.args, ["teacher-1", "teacher-1", 3]);
  assert.match(DB.calls[1].sql, /WHERE excluded.source_revision > school_auth_users.source_revision/);
});

test("stale disable events cannot revoke sessions belonging to a newer account revision", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    users: [{ user_id: "teacher-1", action: "disable", source_revision: 2 }],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal(DB.calls.length, 2);
  assert.match(DB.calls[0].sql, /source_revision < \?/);
  assert.deepEqual(DB.calls[0].args, ["teacher-1", "teacher-1", 2]);
  assert.match(DB.calls[1].sql, /source_revision < \?/);
});


test("complete auth snapshots atomically disable accounts absent from the source", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    final_batch: true, users: [user],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).snapshot_finalized, true);
  assert.equal(DB.calls.length, 4);
  assert.match(DB.calls[2].sql, /last_seen_sync_id IS NOT \?/);
  assert.match(DB.calls[3].sql, /SET enabled=0/);
  assert.deepEqual(DB.calls[3].args, ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]);
});

test("an empty final auth snapshot is valid and disables all mirrored accounts", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1,
    final_batch: true, users: [],
  }), env(DB));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).snapshot_finalized, true);
  assert.equal(DB.calls.length, 2);
  assert.match(DB.calls[1].sql, /SET enabled=0/);
});

test("an empty non-final auth batch is rejected without touching accounts", async () => {
  const DB = fakeDb();
  const response = await handleReplicationAuthUsers(await request({
    schema_version: 1, source_id: SOURCE, authority_epoch: 1, users: [],
  }), env(DB));
  assert.equal(response.status, 400);
  assert.equal(DB.calls.length, 0);
});
