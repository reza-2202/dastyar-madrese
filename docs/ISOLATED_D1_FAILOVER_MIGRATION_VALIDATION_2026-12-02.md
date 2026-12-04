# Isolated D1 failover migration validation — 2026-12-02

## Scope and safety

Validation target: `dastyar-school-backup-restore-test` (Cloudflare D1 ID `09a30970-b144-4396-8802-1571af67c45e`).

This is the isolated backup/restore test database, not the live school D1 database. No GitHub Pages files, `main`, deployed Worker, production Supabase data/schema, or teacher traffic were changed. No student, teacher, attendance, homework, financial, or file records were copied.

## Applied additive D1 schema stages

- `0004_school_replication_core.sql`: row revisions, tombstones, authority epoch/mode, source identity, and replication indexes.
- `0005_school_replication_baseline.sql`: baseline manifests, per-table manifests, chunks, and staged baseline rows.
- `0006_school_auth_replication_revision.sql`: source revision for mirrored auth users.
- `0007_school_failback_queue.sql`: retry, lease, and error fields for backup-to-primary replay.
- `0008_school_api_registry_live_tables.sql`: registry metadata confirmed; the three RPC-backed registry entries were already present and remain disabled.
- `0009_school_storage_mirror_manifest.sql`: object manifest for the three school Storage buckets.
- `0010_school_storage_baseline_completion.sql`: storage baseline and change-sync readiness fields.
- `0011_school_parent_contacts_exact_pwa_shape.sql`: isolated D1 record shape for the PWA-referenced parent-contact resource; source mapping remains unresolved.

## Verification

- D1 accepted the additive schema operations.
- `PRAGMA foreign_key_check` returned no violations.
- `school_migration_state` now contains authority and storage readiness fields.
- All API registry entries remain disabled (`enabled=0`).
- Baseline rows, primary-to-backup journal rows, mirrored storage objects, storage baselines, parent-contact rows, and school application rows remain zero.
- `baseline_complete` and `storage_complete` remain false/zero by default.
- No Worker deployment or teacher API enablement was performed.

## Decision

This validates the additive D1 schema on the isolated restore-test database only. It does not prove full Postgres/D1 semantic parity, real Supabase baseline transfer, object transfer to R2, complete teacher API behavior, failover, or failback. The production school D1 remains unchanged and teacher traffic must remain disabled.
