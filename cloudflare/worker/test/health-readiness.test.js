import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function env() {
  return {
    DB: {
      prepare() {
        return { async first() { return { ok: 1 }; } };
      }
    }
  };
}

test("health exposes every failover readiness gate as explicitly closed", async () => {
  const response = await worker.fetch(new Request("https://backup.test/health", {
    headers: { Origin: "https://reza-2202.github.io" }
  }), env());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.database, "connected");
  assert.equal(body.api_ready, false);
  assert.equal(body.baseline_complete, false);
  assert.equal(body.storage_complete, false);
  assert.equal(body.reverse_sync_ready, false);
  assert.equal(body.teacher_traffic_enabled, false);
  assert.deepEqual(body.readiness_blockers, [
    "school_api_contract_incomplete",
    "baseline_not_verified",
    "storage_replication_not_verified",
    "reverse_sync_not_enabled"
  ]);
});

test("school data routes remain fail-closed while readiness gates are closed", async () => {
  for (const path of [
    "/rest/v1/sa_classes",
    "/rpc/sa_birthday_reminders_list",
    "/storage/v1/object/teacher-documents/example.pdf",
    "/functions/v1/student-photos",
    "/replication/storage/put"
  ]) {
    const response = await worker.fetch(new Request("https://backup.test" + path), env());
    assert.equal(response.status, 501, path);
    const body = await response.json();
    assert.equal(body.error, "service_not_implemented", path);
  }
});
