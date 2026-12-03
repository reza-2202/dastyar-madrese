import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function env(storageComplete = 0) {
  return {
    DB: {
      prepare(sql) {
        return { async first() {
          return sql.includes("SELECT storage_complete")
            ? { storage_complete: storageComplete } : { ok: 1 };
        } };
      }
    }
  };
}

test("health exposes data readiness as closed and explicitly defers binary storage", async () => {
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
  assert.equal(body.storage_change_sync_ready, false);
  assert.equal(body.binary_storage_deferred, true);
  assert.equal(body.reverse_sync_ready, false);
  assert.equal(body.teacher_traffic_enabled, false);
  assert.deepEqual(body.readiness_blockers, [
    "postgrest_write_api_partial_crud_scope",
    "pwa_write_resource_coverage_incomplete",
    "postgrest_read_api_requires_verified_baseline_and_resource_enablement",
    "rpc_compatibility_not_implemented",
    "edge_functions_not_implemented",
    "realtime_replacement_not_implemented",
    "role_and_class_scope_partial_resource_coverage",
    "pwa_password_login_bridge_not_implemented",
    "parent_contacts_primary_mapping_unresolved",
    "baseline_not_verified",
    "reverse_sync_not_enabled"
  ]);
});

test("school data routes remain fail-closed while readiness gates are closed", async () => {
  for (const path of [
    "/rest/v1/sa_classes",
    "/rpc/sa_birthday_reminders_list",
    "/storage/v1/object/teacher-documents/example.pdf",
    "/functions/v1/student-photos"
  ]) {
    const response = await worker.fetch(new Request("https://backup.test" + path), env());
    if (path.startsWith("/rest/v1/")) {
      assert.equal(response.status, 401, path);
      assert.equal((await response.json()).error, "unauthorized", path);
    } else {
      assert.equal(response.status, 501, path);
      assert.equal((await response.json()).error, "service_not_implemented", path);
    }
  }
});

test("storage replication endpoint is disabled unless explicitly provisioned", async () => {
  const response = await worker.fetch(new Request("https://backup.test/replication/storage/put", {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: new Uint8Array([1, 2, 3])
  }), env());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "storage_replication_disabled");
});

test("storage baseline completion endpoint stays disabled until provisioned", async () => {
  const response = await worker.fetch(new Request("https://backup.test/replication/storage/complete", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
  }), env());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "storage_replication_disabled");
});

test("binary storage deferral does not imply database or reverse-sync readiness", async () => {
  const response = await worker.fetch(new Request("https://backup.test/health"), env(1));
  const body = await response.json();
  assert.equal(body.storage_complete, true);
  assert.equal(body.storage_change_sync_ready, false);
  assert.equal(body.binary_storage_deferred, true);
  assert.equal(body.api_ready, false);
  assert.equal(body.baseline_complete, false);
  assert.equal(body.reverse_sync_ready, false);
  assert.equal(body.teacher_traffic_enabled, false);
  assert.ok(!body.readiness_blockers.includes("storage_change_sync_not_enabled"));
  assert.ok(body.readiness_blockers.includes("reverse_sync_not_enabled"));
});

test("CORS preflight allows only the configured storage PUT headers and method", async () => {
  const response = await worker.fetch(new Request("https://backup.test/replication/storage/put", {
    method: "OPTIONS",
    headers: {
      Origin: "https://reza-2202.github.io",
      "Access-Control-Request-Method": "PUT",
      "Access-Control-Request-Headers": "content-type,x-storage-baseline-id,x-storage-sha256,x-authority-epoch"
    }
  }), env());
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Methods") || "", /PUT/);
});
