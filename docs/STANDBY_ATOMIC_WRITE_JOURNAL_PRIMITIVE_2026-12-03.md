# Standby atomic write primitive — isolated stage

Date: 2026-12-03

## Scope

This stage adds an internal D1 write primitive for the existing PWA's future
PostgREST compatibility path. It does not change the PWA, the primary Supabase
backend, the Pages URL, the service worker, or any production database.

The primitive is deliberately not imported by the Worker HTTP router. The
existing `/rest/v1/*` mutation behavior therefore remains closed (501).

## Atomicity and recovery properties

- Each mutation reads the current D1 revision, then performs a revision-checked
  row change and reverse-journal insert in one D1 `batch()` transaction.
- The journal insert is conditional on the row carrying the exact event id,
  revision, and row hash written by the first statement. A lost compare-and-swap
  cannot produce an accepted journal entry.
- The D1 batch is acknowledged only when both statements report one changed row.
- Updates merge the patch into the current complete row before journaling.
- Deletes create a tombstone (`is_deleted=1`, JSON `null`); they do not physically
  remove the row, so stale primary snapshots cannot silently resurrect it.
- Writes are rejected unless D1 is promoted as `backup_active`, its baseline is
  complete, and the authority epoch still matches inside both SQL statements.
- Journal events use the existing `backup_to_primary` direction and carry the
  full event envelope consumed by the Supabase failback apply function.
- Sensitive nested keys and oversized payloads are rejected.

## Deliberate restrictions

- This is a storage primitive, not an HTTP endpoint and not a complete CRUD API.
- It assumes the caller has already authenticated the user and completed
  table-specific role, class-scope, ownership, and row authorization checks.
  No current route calls it.
- Only primary-key addressing is supported. The existing PWA's alternate
  upsert targets (`sa_homework_tasks.guidance_id` and
  `sa_weekly_schedules.class_id,owner`) still require dedicated conflict
  resolution and compare-and-swap logic.
- `sa_users` remains excluded from generic writes because account changes need
  the dedicated auth mirror, revision, and session-revocation flow.
- `sa_parent_contacts` remains excluded because its live Supabase source
  relation was absent in the read-only inventory. The existence of a D1-side
  shape does not prove a safe primary failback target.
- RPC, Storage, Edge Function, and Realtime parity remain separate blockers.

## Test coverage

Synthetic D1 tests cover atomic batch shape, insert, patch merge, tombstone
delete, compare-and-swap loss, transaction failure, authority fencing, baseline
gating, sensitive/oversized payload rejection, blocked resources, and deleted
row restoration prevention.

No production secrets, accounts, records, migrations, or deployments are used.
