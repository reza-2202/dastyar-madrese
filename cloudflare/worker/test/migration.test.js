import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const token = "migration-test-secret";
function makeDb({ changes = [1, 0] } = {}) {
  const calls = [];
  return {
    calls,
    async batch(statements) {
      calls.push({ type: "batch", statements });
      return statements.map((_, i) => ({ meta: { changes: changes[i] ?? 0 } }));
    },
    prepare(sql) {
      return {
        bind(...args) {
          calls.push({ type: "statement", sql, args });
          return {
            all: async () => ({ results: [] }),
            first: async () => null,
            run: async () => ({ meta: { changes: 0 } })
          };
        }
      };
    }
  };
}
function req(path, { method = "GET", body, after } = {}) {
  const url = new URL("https://worker.test" + path);
  if (after !== undefined) url.searchParams.set("after", after);
  return new Request(url, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    body
  });
}

test("migration journal reports actual inserts separately from ignored duplicate events", async () => {
  const DB = makeDb({ changes: [1, 0] });
  const body = JSON.stringify({ changes: [
    { change_id: "event-0001", source_device: "device-1", table_name: "sa_students", row_id: "student-1", operation: "insert", occurred_at: "2026-12-02T10:00:00Z", payload: { id: "student-1" } },
    { change_id: "event-0001", source_device: "device-1", table_name: "sa_students", row_id: "student-1", operation: "insert", occurred_at: "2026-12-02T10:00:00Z", payload: { id: "student-1" } }
  ] });
  const res = await worker.fetch(req("/migration/changes", { method: "POST", body }), { DB, MIGRATION_TOKEN: token });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, accepted: 1, duplicates: 1 });
});

test("migration journal rejects oversized request bodies before JSON parsing or database writes", async () => {
  const DB = makeDb();
  const body = JSON.stringify({ changes: [{ payload: "x".repeat(256 * 1024) }] });
  const res = await worker.fetch(req("/migration/changes", { method: "POST", body }), { DB, MIGRATION_TOKEN: token });
  assert.equal(res.status, 413);
  assert.deepEqual(await res.json(), { ok: false, error: "payload_too_large" });
  assert.equal(DB.calls.length, 0);
});

test("migration journal rejects overlong cursors", async () => {
  const DB = makeDb();
  const res = await worker.fetch(req("/migration/changes", { after: "x".repeat(129) }), { DB, MIGRATION_TOKEN: token });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { ok: false, error: "invalid_cursor" });
  assert.equal(DB.calls.length, 0);
});

test("migration journal cursor ordering matches its change_id cursor", async () => {
  const DB = makeDb();
  const res = await worker.fetch(req("/migration/changes", { after: "event-0001" }), { DB, MIGRATION_TOKEN: token });
  assert.equal(res.status, 200);
  const query = DB.calls.find(x => x.type === "statement");
  assert.match(query.sql, /change_id>\?/);
  assert.match(query.sql, /ORDER BY change_id LIMIT 100/);
  assert.deepEqual(query.args, ["event-0001"]);
});
