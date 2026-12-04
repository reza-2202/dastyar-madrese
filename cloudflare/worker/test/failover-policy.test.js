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


import { createFailoverController } from "../src/failover-policy.js";

const readyBackup = {
  ok: true, api_ready: true, baseline_complete: true,
  binary_storage_deferred: true, reverse_sync_ready: true, epoch: "e2"
};

test("controller requires three consecutive genuine primary failures", () => {
  const controller = createFailoverController();
  controller.observeBackupHealth(readyBackup);
  assert.equal(controller.observePrimaryProbe({ status: 503 }).transition, "wait_for_confirmation");
  assert.equal(controller.observePrimaryProbe({ status: 503 }).transition, "wait_for_confirmation");
  const switched = controller.observePrimaryProbe({ status: 503 });
  assert.equal(switched.mode, "backup");
  assert.equal(switched.transition, "switch_to_backup");
});

test("a non-outage response resets the failure streak", () => {
  const controller = createFailoverController();
  controller.observeBackupHealth(readyBackup);
  controller.observePrimaryProbe({ status: 503 });
  controller.observePrimaryProbe({ status: 503 });
  const result = controller.observePrimaryProbe({ status: 403 });
  assert.equal(result.mode, "primary");
  assert.equal(result.consecutivePrimaryFailures, 0);
  assert.equal(result.transition, "ignore_non_outage_error");
});

test("backup readiness is rechecked at the transition and failure never overrides a closed gate", () => {
  const controller = createFailoverController();
  controller.observeBackupHealth({ ...readyBackup, reverse_sync_ready: false });
  controller.observePrimaryProbe({ status: 503 });
  controller.observePrimaryProbe({ status: 503 });
  const result = controller.observePrimaryProbe({ status: 503 });
  assert.equal(result.mode, "primary");
  assert.equal(result.transition, "backup_blocked");
});

test("failback is blocked until three consecutive primary recovery probes pass", () => {
  const controller = createFailoverController();
  controller.observeBackupHealth(readyBackup);
  controller.observePrimaryProbe({ status: 503 });
  controller.observePrimaryProbe({ status: 503 });
  controller.observePrimaryProbe({ status: 503 });

  const proof = {
    primaryBaselineVerified: true,
    backupJournalDrained: true,
    conflictsResolved: true,
    primaryWatermarkVerified: true,
    authorityEpochAdvanced: true
  };
  const premature = controller.completeFailback(proof);
  assert.equal(premature.mode, "backup");
  assert.equal(premature.transitioned, false);
  assert.equal(premature.reason, "primary_recovery_not_confirmed");

  controller.observePrimaryProbe({ ok: true });
  controller.observePrimaryProbe({ ok: true });
  const third = controller.observePrimaryProbe({ ok: true });
  assert.equal(third.recoveryCandidate, true);
  const completed = controller.completeFailback(proof);
  assert.equal(completed.mode, "primary");
  assert.equal(completed.transition, "failback_complete");
});

test("failback requires all independent replication and authority proofs", () => {
  const controller = createFailoverController();
  controller.observeBackupHealth(readyBackup);
  controller.observePrimaryProbe({ status: 503 });
  controller.observePrimaryProbe({ status: 503 });
  controller.observePrimaryProbe({ status: 503 });
  assert.equal(controller.observePrimaryProbe({ ok: true }).recoveryCandidate, false);
  assert.equal(controller.observePrimaryProbe({ ok: true }).recoveryCandidate, false);
  assert.equal(controller.observePrimaryProbe({ ok: true }).recoveryCandidate, true);

  const incomplete = controller.completeFailback({
    primaryBaselineVerified: true,
    backupJournalDrained: true,
    conflictsResolved: true,
    primaryWatermarkVerified: true,
    authorityEpochAdvanced: false
  });
  assert.equal(incomplete.mode, "backup");
  assert.equal(incomplete.reason, "failback_proof_incomplete");

  const complete = controller.completeFailback({
    primaryBaselineVerified: true,
    backupJournalDrained: true,
    conflictsResolved: true,
    primaryWatermarkVerified: true,
    authorityEpochAdvanced: true
  });
  assert.equal(complete.mode, "primary");
  assert.equal(complete.transition, "failback_complete");
});
