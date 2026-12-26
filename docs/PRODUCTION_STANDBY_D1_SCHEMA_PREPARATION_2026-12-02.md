# Production standby D1 schema preparation — 2026-12-02

## Target and isolation boundary

Target: Cloudflare D1 `dastyar-school-db` (ID `250807c4-3b80-4b89-bf7e-429f400e3155`), bound to Worker `dastyar-school-sync-server`.

This is the standby database, not the live Pages application or Supabase primary. The existing Pages file, public school URL, GitHub `main`, Supabase schema/data/policies, and deployed Worker code/settings were not changed. No teacher traffic was routed to this database.

## Completed additive schema preparation

Applied the reviewed D1 stages from the failover branch:
- 0004 replication revisions, tombstones, authority epoch/mode and indexes.
- 0005 baseline manifests, chunks and staged baseline rows.
- 0006 source revisions for mirrored auth users.
- 0007 durable failback retry/lease fields.
- 0008 three additional disabled API registry entries.
- 0009 R2 object mirror manifest.
- 0010 storage baseline completion and readiness fields.
- 0011 isolated parent-contact record shape used by the PWA; its source mapping to Supabase remains unresolved.

## Read-only post-migration verification

- All D1 migration statements returned success.
- `PRAGMA foreign_key_check` returned an empty result.
- Replication authority state remains `standby`, epoch 1.
- `baseline_complete=0`, `storage_complete=0`, `storage_change_sync_ready=0`.
- API registry has 23 entries; **zero are enabled**.
- `school_rows`, `school_change_journal`, baseline runs, storage objects, storage baselines, auth users, students, classes and teacher entries all remain empty.
- No application or credential data was imported.

## Remaining hard blockers

- The deployed Worker is still the older limited service, not the current branch implementation; it is not a full PostgREST/Storage/RPC/Functions gateway.
- The Supabase replication outbox migrations dated 2026-12-02 are not recorded as applied in the primary project.
- R2 is not enabled in the Cloudflare account, so object bytes cannot yet be mirrored.
- The baseline has not been exported from Supabase; the D1 school data remains empty.
- API registry entries remain disabled and teacher traffic remains blocked pending full authorization, API parity, replication and failback tests.

This stage prepares the standby schema only. It does not declare failover readiness and does not change the existing school application.
