# Live Supabase read-only compatibility audit — 2026-12-03

## Scope and safety

This is a read-only audit of the connected school Supabase project, performed to validate the experimental failover/authentication work. Only aggregate counts, catalog metadata, and ownership relationships were queried. No password values, personal names, phone numbers, student records, or file contents were selected. No SQL writes, migrations, Edge Function deployments, Worker deployments, secrets, R2, Cron, or teacher-traffic changes were performed.

The application source was inspected on branch `school-failover-replication-core-20261202`; the live `main` ref remained `9b4c4245556b9208e72781065e318d716ec9e1e7`. The experiment branch at audit start was `a7d325a77a8f108a5e77a29bfecf46b3b012799f`.

## Live account and class assignment findings

| Check | Live result |
|---|---:|
| `sa_users` accounts | 13 |
| Teacher accounts | 12 |
| Manager accounts | 1 |
| Teachers without assigned classes | 0 |
| Missing teacher usernames / display names | 0 / 0 |
| `sa_classes` rows | 12 |
| Classes with `teacher_user` and `teacher_name` populated | 12 / 12 |
| Teacher-to-class assignment links | 12 |
| Assignment links to missing classes | 0 |
| Assignment identity mismatches | 0 |

All 12 teacher assignment links matched the PWA-supported identity conventions in the live data. The live `class_ids` column is PostgreSQL `text[]` (not JSONB); PostgREST returns this as an array, which is accepted by the branch parser. The existing synthetic tests still matter for malformed and adversarial values, but the live data shape is compatible.

## Documents and weekly schedule ownership

| Check | Live result |
|---|---:|
| `sa_documents` rows | 117 |
| Documents with teacher username, teacher name, and class ID | 117 |
| Documents whose class ID exists | 117 |
| Documents with an unknown teacher username | 0 |
| `sa_weekly_schedules` rows | 2 |
| Weekly schedule rows with valid class IDs | 2 |
| Schedule owner matching a manager account | 1 |
| Schedule owner matching a teacher account | 1 |
| Unknown schedule owners | 0 |
| Duplicate `(class_id, owner)` groups | 0 |

The one schedule row whose owner is not a teacher is correctly attributable to the manager account; it is not an orphan or identity mismatch. The PWA uses `owner` as the per-account key and `owner_name` as display metadata. Its upsert conflict target is `(class_id, owner)`, and the live rows showed no duplicate key groups.

## Critical schema blocker: auth revision is not deployed

The live `public.sa_users` table currently has these relevant columns: `id`, `username`, `password`, `full_name`, `role`, `class_ids`, and `created_at`. It does **not** have `auth_revision`.

The experimental `school-auth-sync/index.ts` currently selects `auth_revision` from the primary source. Therefore, the auth snapshot cannot run against the current live schema. The branch migration `20261202224200_school_auth_replication_revision.sql` has not been applied to production; the live migration history still ends at `20261128111602`.

No production migration was applied. Applying the revision migration would change the live database and is intentionally outside this audit.

### Branch-only safety improvement

A read-only schema preflight was added to the experimental auth bridge. It probes `sa_users?select=auth_revision&limit=1` **before** requesting a new replication generation. If the column is missing or the probe response is malformed, the bridge now stops before creating a sync lease. Four focused Deno tests cover successful empty/non-empty probes, missing-column rejection, and malformed responses.

## What this audit does not prove

- It does not prove the live data baseline has been copied to D1.
- It does not prove password mirroring, login, token sessions, write APIs, RPCs, Storage, Realtime, automatic failover, or failback.
- It does not prove that the manager/teacher PWA can switch backend without a separately authorized PWA integration change.
- It does not enable any real teacher traffic.

## Decision

The live class assignment, document ownership, and weekly schedule ownership relationships are consistent with the experimental authorization assumptions. **Authentication replication remains blocked** until the source schema migration is reviewed and separately authorized, then applied in a controlled maintenance window and revalidated. The current live app and primary Supabase remain untouched.
