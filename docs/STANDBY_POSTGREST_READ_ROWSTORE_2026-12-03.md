# Standby PostgREST read path over replicated row storage — 2026-12-03

## Scope and safety

This is a branch-only Worker change. It does not modify `index.html`, `sw.js`, the existing school URL, the live Supabase project, production D1, secrets, R2, Cron, or teacher traffic. Supabase remains the only live authority. No deployment, migration, merge, or failover was performed.

## Problem found

The primary-to-standby baseline and outbox receiver store replicated school records in `school_rows` as JSON documents, including row revisions and delete tombstones. The previous PostgREST read query builder selected directly from physical tables such as `sa_students` and `sa_attendance`.

Those are different storage paths. A successful baseline/outbox write to `school_rows` did not, by itself, guarantee that a GET through the standby PostgREST handler would read those replicated rows. This was a real compatibility gap, not just a missing test.

## Branch-only correction

- Read projections now use allowlisted JSON fields from `school_rows.row_json`.
- Every query is restricted to the requested `table_name` and `is_deleted = 0`.
- Teacher class scope, self-only profile access, manager-only finance access, teacher-owned documents/schedules, student-linked scores/competencies, and message recipient/class checks are applied against the replicated JSON rows.
- Client-supplied filters are combined with, never substituted for, the server-side teacher scope.
- JSON array fields used by the PWA are restored to JSON arrays in the response.
- Known boolean fields are normalized back to booleans.
- The existing schema allowlist continues to exclude `sa_users.password` from generic read projection.
- No write route was enabled; POST/PATCH/DELETE still fail closed with the existing 501 response until their full semantics and authorization are implemented.

## Tests

- Updated PostgREST read-query tests to assert that the query reads `school_rows`, excludes tombstones, and preserves server-side class scope.
- Updated SQLite authorization-isolation tests to use the same `school_rows` storage layout as the replication receiver.
- Added checks for JSON array and boolean response normalization.
- Verified the SQL expressions against SQLite JSON1 during development.
- GitHub Actions on this branch commit `83c0ce6b4ff78c4a0fbd0d5000c3e9a1606b35d1`:
  - Worker safety suite: 148 passed, 0 failed, 0 skipped.
  - PostgreSQL replication outbox workflow: success.
  - Standby Worker safety workflow: success.

## Compatibility blockers that remain

1. **Writes:** PWA insert/upsert/update/delete and conflict-target semantics are not implemented. The standby cannot yet preserve teacher workflows.
2. **Manager password workflow:** the existing PWA manager interface reads and updates teacher passwords in `sa_users`. That existing feature must not be removed or silently redesigned. Generic standby reads deliberately do not expose the legacy password column, and the auth mirror stores a one-way hash. A secure, manager-authorized compatibility design for the existing view/manage workflow is still required before failover can be considered equivalent. No live manager UI or password workflow was changed.
3. **Student custom fields:** the PWA has optional `sa_students.custom_fields` writes, but that column is not in the captured live API schema contract. Its source-schema status must be verified before supporting it.
4. **Parent contacts:** the PWA references `sa_parent_contacts`, but that relation was absent from the live Supabase public-schema inventory. Its source/failback mapping remains unresolved.
5. **Application RPCs, Edge Functions, Storage read/write parity, Realtime replacement, and failback end-to-end testing** remain open.
6. **PWA authentication bridge:** the live PWA still uses its existing Supabase login flow. The Worker session client is not connected to the PWA.

## Release decision

Keep all teacher traffic on Supabase. Keep the current school PWA and manager/teacher behavior unchanged. Do not merge, deploy, promote D1, configure live replication, or switch the PWA until every compatibility gate is implemented and tested and the user separately authorizes a release.
