# D1 lab trigger parity proof — 2026-12-02

## Scope

A trigger-equivalent implementation was applied and exercised only in D1 database `dastyar-school-schema-lab-20261201` (`9612752e-ecf5-43ec-b2f4-82a01ce4830e`). This is the isolated schema lab, not either production D1 database and not Supabase. No school or teacher records were used. A synthetic row was removed after testing.

Reproducible SQL is committed at:
`cloudflare/d1/lab/003_homework_guidance_sync_triggers.sql`

## Source behavior inspected

The source PostgreSQL trigger `sa_student_guidance_homework_sync` fires AFTER INSERT and AFTER UPDATE on `sa_student_guidance`, calling `sa_sync_homework_task_from_guidance()`.

Observed source semantics:
- INSERT with nonblank homework creates a task.
- UPDATE with blank homework deactivates an existing active task.
- INSERT/UPDATE with nonblank homework upserts by `guidance_id`.
- On conflict, task active/completion state is preserved rather than reset.
- Due date is one day after the source timestamp's Asia/Tehran calendar date.

## D1 lab implementation and synthetic tests

Two SQLite/D1 triggers were created in the lab:
- `sa_student_guidance_homework_sync_insert`
- `sa_student_guidance_homework_sync_update`

A synthetic test used `2026-12-02T21:00:00Z`, which is already the next calendar date in Tehran. Results:

| Test | Observed result |
|---|---|
| Insert guidance with homework | Task created |
| Tehran due-date conversion | `2026-12-04` (correct: local date Dec 3 + one day) |
| Update homework text | Existing task updated |
| Preserve active/completion metadata on upsert | `active=1`, completion timestamp/user/role retained |
| Update homework to whitespace | Existing task changed to `active=0` |
| Cleanup | Both synthetic source and task rows count 0 |

All checks passed in the isolated D1 lab.

## Limitations

- This proves the tested trigger path in the isolated D1 lab only; it is not a full PostgreSQL-vs-SQLite differential test.
- The lab implementation assumes timestamps arrive as ISO-8601 UTC strings. All ingestion paths must enforce this canonical format before production consideration.
- It does not implement other source functions, triggers, RPCs, Storage, authentication, authorization, or replication.
- The SQL file is explicitly LAB ONLY. Do not apply it to production without separate review, migration planning, and authorization.

## Release status

This closes one narrow behavior-parity subtask: the homework guidance-to-task trigger's tested INSERT/UPDATE path. The overall release remains **NOT READY**. Keep PR #214 Draft and unmerged, and keep teacher traffic on the current Supabase-backed PWA.
