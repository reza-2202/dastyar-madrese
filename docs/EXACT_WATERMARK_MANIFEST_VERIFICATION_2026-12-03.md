# Exact source-to-receiver watermark proof bound to a baseline

## Scope and safety

Branch-only preparation. No Worker deployment, live Supabase migration, secret configuration, school-data copy, PWA change, production cutover, or teacher activation has occurred. Supabase remains the intended primary authority.

## Integrated proof sequence

1. The source creates a consistent baseline snapshot under the advisory-lock writer barrier. Its immutable `start_event_seq` is saved with the source baseline.
2. The baseline transfer sends all 21 allowlisted table snapshots, verifies the per-table manifests, and mirrors the login credentials separately using the existing PBKDF2 process.
3. Before calling the D1 `/replication/baseline/complete` endpoint, the baseline function calls `replication-verify-watermark` with that exact baseline ID and authority epoch.
4. The verifier reads the active baseline's start watermark using the service-role-only `sa_replication_baseline_start_watermark(uuid)` RPC. It captures a fresh committed outbox watermark under the source advisory-lock barrier and requires the source outbox to be fully drained through it.
5. The verifier reads every bounded source manifest page (maximum 100 events), hashes the canonical event envelope, and sends each page to the signed Worker page-verification endpoint. Each receiver event must match event sequence, event ID, payload hash, and applied state.
6. After all pages match, the verifier compares source total events with the D1 receiver inventory and requires unique sequence numbers and all events applied. It then sends a final HMAC-signed proof bound to baseline ID, source ID, authority epoch, snapshot start sequence, watermark, and expected event count.
7. D1 independently rechecks its inventory and persists the proof in `school_replication_watermark_proofs`. The Worker refuses `baseline/complete` without a matching persisted proof.

## Required branch migrations

- Supabase: `20261203100000_school_replication_snapshot_fence.sql`, `20261203130000_school_replication_watermark_status.sql`, `20261203150000_school_replication_watermark_manifest.sql`, and `20261203170000_school_replication_baseline_start_watermark_read.sql`.
- D1: `0023_school_replication_baseline_input_fence.sql` and `0024_school_replication_watermark_proofs.sql`.

These migrations are for isolated test environments only until separately reviewed and approved.

## Required server-only configuration

Both Supabase Edge Functions involved in the baseline process require `REPLICATION_VERIFY_SECRET` (minimum 32 characters). The verifier also requires `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `REPLICATION_HMAC_SECRET`, `REPLICATION_TARGET_BASE_URL`, and `REPLICATION_MIGRATION_TOKEN`. The HMAC secret and migration token must match the corresponding Worker secrets. The baseline function calls the verifier with its service-role authorization and the separate verification trigger secret.

No secret may be placed in the PWA, browser storage, logs, or repository.

## Limits that remain

This proof establishes that the receiver contains the exact source outbox event set through a committed watermark after the baseline snapshot boundary. It does not prove complete application API compatibility, RPC parity, Edge Function behavior, Realtime replacement, all role/resource authorization, storage-object parity, or reverse-sync correctness. It does not enable the standby API or teacher traffic. Those remain separate closed gates, and a full end-to-end outage/failback test is still required.
