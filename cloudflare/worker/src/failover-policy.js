// Conservative primary-outage classifier for the school failover controller.
// This module is intentionally not wired to the live PWA until the backup API,
// baseline, authorization and failback gates are complete.
const QUOTA_CODES = new Set([
  "SUPABASE_QUOTA_EXCEEDED",
  "PROJECT_QUOTA_EXCEEDED",
  "RESOURCE_EXHAUSTED"
]);

export function isExplicitQuotaResponse(status, code) {
  return (status === 402 || status === 429) &&
    typeof code === "string" &&
    QUOTA_CODES.has(code.trim().toUpperCase());
}

export function classifyPrimaryFailure(input) {
  if (input && typeof input === "object" && input.networkError === true) {
    return { outage: true, reason: "network" };
  }

  const status = Number(input && input.status);
  const code = input && (input.code || input.errorCode);

  if (isExplicitQuotaResponse(status, code)) {
    return { outage: true, reason: "explicit_quota" };
  }
  if (Number.isInteger(status) && status >= 500 && status <= 599) {
    return { outage: true, reason: "upstream_5xx" };
  }

  // Includes 400/401/403, ordinary 404/409, arbitrary 402/429 and unknowns.
  return { outage: false, reason: "not_primary_outage" };
}

export function mayEnterBackup(primaryFailure, backupHealth) {
  const classification = classifyPrimaryFailure(primaryFailure);
  // Binary photos/documents are explicitly deferred by the approved school scope.
  // This flag must be present and true; missing/false values remain fail-closed.
  // Database/API readiness and reverse sync are still mandatory.
  const ready = !!backupHealth &&
    backupHealth.ok === true &&
    backupHealth.api_ready === true &&
    backupHealth.baseline_complete === true &&
    backupHealth.binary_storage_deferred === true &&
    backupHealth.reverse_sync_ready === true &&
    typeof backupHealth.epoch === "string" &&
    backupHealth.epoch.length > 0;
  return {
    allowed: classification.outage && ready,
    reason: !classification.outage
      ? classification.reason
      : (!ready ? "backup_not_ready" : classification.reason)
  };
}


const PRIMARY_FAILURE_THRESHOLD = 3;
const PRIMARY_RECOVERY_THRESHOLD = 3;

// Pure, side-effect-free transition guard. The caller still owns probes,
// health refresh, and the actual fenced replication/failback operations.
export function createFailoverController(initial = {}) {
  const state = {
    mode: initial.mode === "backup" ? "backup" : "primary",
    consecutivePrimaryFailures: 0,
    consecutivePrimarySuccesses: 0,
    backupHealth: null
  };

  function snapshot(extra = {}) {
    return {
      mode: state.mode,
      consecutivePrimaryFailures: state.consecutivePrimaryFailures,
      consecutivePrimarySuccesses: state.consecutivePrimarySuccesses,
      ...extra
    };
  }

  return Object.freeze({
    observeBackupHealth(health) {
      state.backupHealth = health && typeof health === "object" ? { ...health } : null;
      return snapshot();
    },

    observePrimaryProbe(result) {
      if (result && result.ok === true) {
        state.consecutivePrimaryFailures = 0;
        if (state.mode === "backup") {
          state.consecutivePrimarySuccesses += 1;
          return snapshot({
            recoveryCandidate: state.consecutivePrimarySuccesses >= PRIMARY_RECOVERY_THRESHOLD,
            transition: "recovery_observed"
          });
        }
        state.consecutivePrimarySuccesses = 0;
        return snapshot({ transition: "primary_healthy" });
      }

      state.consecutivePrimarySuccesses = 0;
      if (state.mode === "backup") {
        return snapshot({ transition: "remain_on_backup" });
      }

      const classification = classifyPrimaryFailure(result || {});
      if (!classification.outage) {
        state.consecutivePrimaryFailures = 0;
        return snapshot({ transition: "ignore_non_outage_error", reason: classification.reason });
      }

      state.consecutivePrimaryFailures += 1;
      const ready = mayEnterBackup(result || {}, state.backupHealth);
      if (state.consecutivePrimaryFailures < PRIMARY_FAILURE_THRESHOLD) {
        return snapshot({ transition: "wait_for_confirmation", reason: classification.reason });
      }
      if (!ready.allowed) {
        return snapshot({ transition: "backup_blocked", reason: ready.reason });
      }

      state.mode = "backup";
      state.consecutivePrimarySuccesses = 0;
      return snapshot({ transition: "switch_to_backup", reason: classification.reason });
    },

    completeFailback(proof) {
      if (state.mode !== "backup") {
        return snapshot({ transitioned: false, reason: "not_on_backup" });
      }
      // A replication proof alone cannot trigger failback: the primary must
      // first pass the independent consecutive-recovery probe threshold.
      if (state.consecutivePrimarySuccesses < PRIMARY_RECOVERY_THRESHOLD) {
        return snapshot({ transitioned: false, reason: "primary_recovery_not_confirmed" });
      }
      const valid = !!proof &&
        proof.primaryBaselineVerified === true &&
        proof.backupJournalDrained === true &&
        proof.conflictsResolved === true &&
        proof.primaryWatermarkVerified === true &&
        proof.authorityEpochAdvanced === true;
      if (!valid) return snapshot({ transitioned: false, reason: "failback_proof_incomplete" });

      state.mode = "primary";
      state.consecutivePrimaryFailures = 0;
      state.consecutivePrimarySuccesses = 0;
      return snapshot({ transitioned: true, transition: "failback_complete" });
    }
  });
}
