# Supabase-to-D1 contract inventory — 2026-12-02

## Scope and safety

This is a read-only inventory of the current Supabase production catalog and the isolated D1 schema lab. No production rows, credentials, Storage objects, policies, functions, or schema were changed. No production data was copied. This inventory does not authorize deployment or cutover.

## Source catalog inventory

Read-only catalog queries against the Supabase project confirmed:

- 27 public tables and 303 columns (from the full verbose catalog inventory).
- 44 declared non-CHECK constraints: primary keys, unique constraints, and foreign keys. CHECK constraints are additional and are not included in this count.
- 52 indexes in `pg_indexes`.
- One trigger, `sa_student_guidance_homework_sync`, firing AFTER INSERT and AFTER UPDATE on `sa_student_guidance`.
- 23 public PostgreSQL functions.
- 21 of the 23 functions are marked SECURITY DEFINER; two are not.
- Three Storage buckets with materially different privacy and upload rules.

### PostgreSQL functions requiring explicit compatibility

The source function inventory includes:

- Achievement workflows: `sa_achievements_auth`, `sa_achievements_delete`, `sa_achievements_list`, `sa_achievements_manager_hide`, `sa_achievements_review`, `sa_achievements_save`.
- Birthday workflow: `sa_birthday_reminders_dismiss`, `sa_birthday_reminders_list`, `sa_generate_daily_birthday_reminders`, `sa_gregorian_to_jalali_parts`.
- Homework synchronization trigger function: `sa_sync_homework_task_from_guidance`.
- Shared-inbox lifecycle: `consume_sa_shared_inbox_bootstrap`, `rotate_sa_shared_inbox_teacher_token`.
- Parent portal: `dastyar_parent_portal_authorized`, `get_parent_portal_package`, `get_parent_portal_package_mode`, `publish_parent_portal_package`, `refresh_parent_portal_package`, `set_parent_portal_access`, `get_teacher_parent_link_permission`, `set_teacher_parent_link_permission`.
- Student photo authorization: `issue_sa_student_photo_token`.
- Manager helper: `is_manager`.

Several SECURITY DEFINER functions accept username/password parameters. Their authorization logic, grants, search_path safety, and behavior must be reviewed function-by-function. Do not copy their credential-handling pattern into the new Worker without a security redesign and compatibility tests.

## Storage contracts

| Bucket | Public | Max object size | Accepted MIME types |
|---|---:|---:|---|
| `student-photos` | No | 256 KiB | JPEG |
| `teacher-documents` | Yes | 15 MiB | PDF, DOC, DOCX, JPEG, PNG, WEBP, MP4 |
| `teacher-shared-inbox` | No | 15 MiB | PDF, DOC, DOCX, JPEG, PNG, WEBP |

The D1/Worker prototype has no compatible Storage gateway yet. Bucket visibility, upload/download authorization, object naming, signed URL behavior, deletion, metadata synchronization, MIME/size enforcement, and existing URL references all require implementation and tests. The public teacher-documents bucket must not be made private or otherwise changed without verifying current app behavior.

## D1 lab comparison findings

- The D1 schema lab contains all 27 source table names and all 303 source column names; the previously recorded comparison also found matching primary-key columns.
- D1 contains 14 explicitly named secondary indexes in sqlite_master. PostgreSQL reports 52 indexes; many PostgreSQL primary/unique indexes are represented in SQLite as autoindexes rather than preserving their original names. Therefore, a raw name-count comparison is not a valid parity test. Each index's uniqueness, ordered columns, sort direction, partial predicate, and query-plan role must be compared semantically.
- The source homework synchronization trigger is not present in the D1 schema lab. The equivalent behavior is not yet demonstrated in D1.
- The Worker currently returns 501 for `/rest/*`, `/storage/*`, `/rpc/*`, and `/functions/*`. These are explicit unimplemented routes, not working compatibility shims.
- D1 has no production school records. Schema lab and POC replication tables are not a school-data replica.
- `sa_finance.amount` is PostgreSQL NUMERIC but D1 REAL. This is a financial correctness blocker until an exact decimal representation and round-trip/arithmetic tests are implemented.
- PostgreSQL JSONB and array types are stored as text in D1. JSON validation in some D1 columns does not provide PostgreSQL JSONB operators, array semantics, casts, or index behavior.
- The PWA references `sa_parent_contacts`, which is absent from the source public table catalog. Do not fabricate a replacement table; trace the exact frontend call sites and intended data contract first.

## Required closure work

1. Build a machine-checkable source/target schema matrix including type, nullability, default, generated/identity behavior, CHECK expressions, PK/unique/FK definitions and actions, and index semantics.
2. Reproduce the homework guidance-to-task trigger with transactionally equivalent D1 behavior and tests for insert, update, duplicate replay, and failure rollback.
3. Review all 23 function definitions, grants, SECURITY DEFINER status, search_path, input validation, and side effects; map each required function to a tested Worker endpoint or explicitly mark it out of scope.
4. Implement Storage compatibility for all three buckets and verify object lifecycle and authorization without changing current Supabase behavior prematurely.
5. Resolve `sa_parent_contacts` from frontend usage and migration history.
6. Replace D1 REAL financial amounts with an exact decimal strategy before any financial row is migrated.
7. Test actual D1-backed transactions and query plans, not only in-memory mocks.
8. Keep manager-controlled teacher password assignment and manager visibility, teacher sign-in, offline login, and server-side class/role authorization as hard acceptance requirements.

## Release decision

**NOT READY FOR PRODUCTION.** This inventory closes part of the discovery work only. It does not close schema semantics, function/trigger parity, Storage, authentication, API authorization, replication, backup, or device acceptance gates. Keep PR #214 Draft and unmerged; do not deploy the staged Worker or change the current school app.


## Correction after lab trigger deployment — 2026-12-02

The earlier sentence above stating that the source homework synchronization trigger is not present in the D1 schema lab is superseded. The lab-only SQL `cloudflare/d1/lab/003_homework_guidance_sync_triggers.sql` has since been applied to the isolated D1 schema lab. Both `sa_student_guidance_homework_sync_insert` and `sa_student_guidance_homework_sync_update` are now present there, and synthetic insert/update/deactivation/completion-preservation tests passed. The test records were cleaned up and the related lab tables were re-read as empty. See `docs/D1_HOMEWORK_TRIGGER_LAB_PROOF_2026-12-02.md`.

This correction applies only to the isolated D1 schema lab. It does not claim that all trigger semantics are closed, and it does not change the remaining RPC/Edge Function/Storage/authorization release blockers. No production trigger or data was modified.


## Finance amount correction after initial inventory — 2026-12-02

The earlier `REAL` mismatch statement is superseded for the isolated D1 schema lab only. The lab-only migration `cloudflare/d1/lab/004_finance_integer_toman.sql` rebuilds `sa_finance.amount` as positive INTEGER with `typeof(amount)='integer'`. The source UI labels the amount as Toman and uses whole-number step=1; a read-only aggregate against the source found 44 records and no fractional values. No source finance rows were copied or individually selected. Synthetic lab tests accepted an integer, rejected a fractional value and zero, and left the lab table empty after cleanup.

This does not change the PostgreSQL NUMERIC source column, does not yet wire `parseTomanAmount()` into a REST write route, and does not close the other schema defaults/constraints/index parity gates.
