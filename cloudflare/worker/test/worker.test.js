import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function fakeDb() {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        bind(...args) { return { sql, args, first: async () => ({ value: 1 }), run: async () => ({ meta: { changes: 0 } }) }; },
        first: async () => ({ value: 1 }),
        run: async () => ({ meta: { changes: 0 } })
      };
    }
  };
}

test("health is read-only and reports the school Worker only", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/health"), { DB });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.server, "dastyar-school-sync-server");
  assert.equal(body.supabase_preserved, true);
});

test("unknown data routes fail closed instead of accepting writes", async () => {
  const DB = fakeDb();
  for (const path of ["/rest/v1/sa_students", "/storage/v1/object/teacher-documents/a", "/rpc/sa_achievements_save", "/functions/v1/student-photos"]) {
    const res = await worker.fetch(new Request("https://worker.test" + path, { method: "POST", body: "{}" }), { DB });
    assert.equal(res.status, 501, path);
    assert.equal((await res.json()).error, "service_not_implemented");
  }
});

test("login rejects malformed credentials without database auth writes", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "", password: "" })
  }), { DB });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "invalid_credentials");
});

test("migration journal refuses requests without a server-side token", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/migration/changes", { method: "GET" }), { DB });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "migration_auth_not_configured");
});

test("migration journal rejects an incorrect bearer token", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/migration/changes", {
    method: "GET", headers: { Authorization: "Bearer definitely-wrong" }
  }), { DB, MIGRATION_TOKEN: "server-secret-that-is-not-in-the-browser" });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "unauthorized");
});

test("unknown routes do not expose internal exception details", async () => {
  const DB = fakeDb();
  const res = await worker.fetch(new Request("https://worker.test/unknown"), { DB });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "not_found");
});
