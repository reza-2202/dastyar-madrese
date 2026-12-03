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
