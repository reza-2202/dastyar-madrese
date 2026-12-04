import test from "node:test";
import assert from "node:assert/strict";
import { classifyPrimaryFailure, mayEnterBackup } from "../src/failover-policy.js";

test("network failure can be an outage", () => {
  assert.deepEqual(classifyPrimaryFailure({ networkError: true }), { outage: true, reason: "network" });
});

test("genuine upstream 5xx can be an outage", () => {
  assert.equal(classifyPrimaryFailure({ status: 503 }).outage, true);
  assert.equal(classifyPrimaryFailure({ status: 599 }).outage, true);
});

test("only explicit quota codes qualify on 402 or 429", () => {
  assert.equal(classifyPrimaryFailure({ status: 402, code: "SUPABASE_QUOTA_EXCEEDED" }).outage, true);
  assert.equal(classifyPrimaryFailure({ status: 429, code: "RESOURCE_EXHAUSTED" }).outage, true);
  assert.equal(classifyPrimaryFailure({ status: 429, code: "RATE_LIMITED" }).outage, false);
  assert.equal(classifyPrimaryFailure({ status: 402, code: "PAYMENT_REQUIRED" }).outage, false);
});

test("client, authorization and ordinary conflict errors never trigger failover", () => {
  for (const status of [400, 401, 403, 404, 409, 422]) {
    assert.equal(classifyPrimaryFailure({ status }).outage, false, String(status));
  }
});

test("database readiness, verified baseline and reverse sync remain mandatory while binary storage is deferred", () => {
  const outage = { status: 503 };
  const ready = {
    ok: true,
    api_ready: true,
    baseline_complete: true,
    binary_storage_deferred: true,
    reverse_sync_ready: true,
    epoch: "e1"
  };
  assert.deepEqual(mayEnterBackup(outage, ready), {
    allowed: true, reason: "upstream_5xx"
  });
  assert.equal(mayEnterBackup(outage, { ...ready, api_ready: false }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ...ready, baseline_complete: false }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ...ready, reverse_sync_ready: false }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ...ready, epoch: "" }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ...ready, binary_storage_deferred: false }).allowed, false);
  const missingScopeDeclaration = { ...ready };
  delete missingScopeDeclaration.binary_storage_deferred;
  assert.equal(mayEnterBackup(outage, missingScopeDeclaration).allowed, false);
  assert.equal(mayEnterBackup({ status: 401 }, ready).allowed, false);
});
