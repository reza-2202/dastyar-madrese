# PWA Alternate Conflict Targets — 2026-12-03

## Scope and safety

This is branch-only work on school-failover-replication-core-20261202.
No production Supabase schema or data was changed. No D1 remote migration was
applied. No Worker deployment, PWA edit, route wiring, secret setup, or teacher
traffic activation was performed.

## Live Supabase contract verified read-only

The live public schema was inspected using catalog metadata:

- sa_homework_tasks_guidance_id_key: UNIQUE on guidance_id.
- sa_weekly_schedules_class_owner_key: UNIQUE on (class_id, owner).
- Both tables also retain their primary-key unique index on id.
- Read-only duplicate checks returned zero duplicate groups for both natural keys.

The live PWA source uses:

- upsert(..., { onConflict: 'guidance_id' }) for generated classwide homework
  dossier rows; these payloads may omit id.
- upsert(..., { onConflict: 'class_id,owner' }) for weekly schedules; the
  client preserves the existing schedule id when updating a teacher's row.

This matches PostgREST's documented rule: on_conflict must name columns
backed by a UNIQUE constraint, and merge-duplicates updates the conflicting row.

## Branch-only implementation

- Added 0015_school_pwa_alternate_conflict_targets.sql.
- D1 now has unique expression indexes over JSON fields for the two exact
  alternate keys, excluding tombstones.
- The write primitive accepts only the two exact table/target combinations.
- Homework upserts without an id receive a generated stable row identifier.
- Weekly schedule upserts resolve by class_id,owner and preserve the existing
  primary key when the PWA supplies the same ID.
- Existing revision-zero baseline rows can be advanced to revision 1 on their
  first post-baseline update.
- The row mutation and reverse journal remain in one D1 batch transaction.
- Unsupported targets, missing natural-key values, and primary-key drift are
  rejected. The generic sa_users and sa_parent_contacts write blocks remain.

## Verification

- Added unit tests for both alternate targets, generated homework IDs,
  preserved weekly IDs, invalid target/value rejection, primary-key drift,
  and revision-zero baseline updates.
- Added real SQLite migration assertions proving that different primary keys
  cannot duplicate either live natural key.
- The isolated SQLite test uses the same D1 migration fixture; it does not
  connect to or alter a remote D1 database.

## Still blocked / not claimed

This is not full Supabase compatibility and does not make the API ready:

- The primitive is still not wired to HTTP/PostgREST routes.
- Per-table row-level authorization for manager/teacher writes is not complete.
- sa_users remains on its separate auth/reset path.
- RPC, Edge Functions, Storage, Realtime, full PostgREST filter/returning
  semantics, and end-to-end failover/failback remain outstanding.
- The current tests do not prove live D1 execution or full app workflow parity.
