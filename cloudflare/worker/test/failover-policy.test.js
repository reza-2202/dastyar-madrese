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

test("backup must be API-ready, baseline-complete, storage-complete and reverse-sync-ready before entry", () => {
  const outage = { status: 503 };
  assert.deepEqual(mayEnterBackup(outage, { ok: true, api_ready: true, baseline_complete: true, storage_complete: true, storage_change_sync_ready: true, reverse_sync_ready: true, epoch: "e1" }), {
    allowed: true, reason: "upstream_5xx"
  });
  assert.equal(mayEnterBackup(outage, { ok: true, api_ready: false, baseline_complete: true, epoch: "e1" }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ok: true, api_ready: true, baseline_complete: false, epoch: "e1" }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ok: true, api_ready: true, baseline_complete: true, epoch: "" }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ok: true, api_ready: true, baseline_complete: true, storage_complete: false, reverse_sync_ready: true, epoch: "e1" }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ok: true, api_ready: true, baseline_complete: true, storage_complete: true, storage_change_sync_ready: false, reverse_sync_ready: true, epoch: "e1" }).allowed, false);
  assert.equal(mayEnterBackup(outage, { ok: true, api_ready: true, baseline_complete: true, storage_complete: true, storage_change_sync_ready: true, reverse_sync_ready: false, epoch: "e1" }).allowed, false);
  assert.equal(mayEnterBackup({ status: 401 }, { ok: true, api_ready: true, baseline_complete: true, epoch: "e1" }).allowed, false);
});
