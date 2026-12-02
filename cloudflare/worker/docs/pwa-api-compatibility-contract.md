# Live PWA API Compatibility Contract

Status: inventory only; this document does not enable teacher traffic or change the live app.

Source inspected: `index.html` on branch `school-failover-replication-core-20261202`.
The PWA currently creates its production Supabase client and calls the Supabase Data API, Storage API, Edge Functions, and Realtime. A backup Worker that only implements authentication and replication endpoints is **not** a compatible replacement.

## 1. PostgREST tables observed in the PWA

A source scan of `index.html` found 19 distinct direct `.from(...)` targets (18 school tables plus the `teacher-documents` Storage bucket name appearing in the scan). The school data/API contract below contains 22 logical table names after also accounting for migration allowlists, local cache mappings, and Realtime subscriptions. These sets must not be conflated: only actual PostgreSQL relations with verified DDL may be enabled in the REST gateway:

- `sa_users`
- `sa_classes`
- `sa_students`
- `sa_attendance`
- `sa_scores`
- `sa_competencies`
- `sa_activities`
- `sa_evaluations`
- `sa_discipline`
- `sa_finance`
- `sa_student_guidance`
- `sa_parent_contacts`
- `sa_documents`
- `sa_homework_tasks`
- `sa_homework_feedback`
- `sa_class_homework`
- `sa_class_homework_feedback`
- `sa_weekly_schedules`
- `sa_messages`
- `sa_achievements`
- `sa_parent_portal_packages`
- `sa_teacher_parent_link_permission`

Observed query/mutation features include select projections, equality and IN filters, ordering, limits, ranges, maybeSingle/single, insert, upsert with on-conflict, update, delete, and mutation responses with returned representations. The compatibility layer must preserve PostgREST response/error semantics used by the app, not merely accept JSON writes.

## 2. RPC surface

Directly named RPCs found in the PWA:

- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_teacher_parent_link_permission`
- `get_teacher_parent_link_permission`
- `set_parent_portal_access`
- `publish_parent_portal_package`
- `get_parent_portal_package_mode`
- `refresh_parent_portal_package`
- `sa_achievements_save`
- `issue_sa_student_photo_token`

A source scan found 10 literal RPC names, including the student-photo token function above. The app also wraps RPC calls through a dynamic helper (`rpc(name,args)`), so callers and argument shapes must be checked as part of the end-to-end trace before declaring RPC compatibility complete. The replication-only RPCs are not a substitute for these application RPCs.

## 3. Storage and Edge Functions

Observed storage buckets:
- `student-photos`
- `teacher-documents`
- `teacher-shared-inbox`

Observed Storage operations include object upload, list/search, public URL construction, and object removal. Student-photo operations also use a dedicated Edge Function/session-token flow and must be traced end-to-end.

Observed Edge Functions:
- `student-photos`
- `teacher-shared-inbox`
- `award-certificate`

The current backup environment has no verified R2 mirror. Storage compatibility therefore remains blocked until object bytes, paths, metadata, access rules, and hashes are copied and verified.

## 4. Realtime requirements

The dashboard subscribes to `postgres_changes` for:
`sa_documents`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_finance`, `sa_student_guidance`, `sa_students`, `sa_classes`, `sa_achievements`, `sa_messages`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, and `sa_class_homework_feedback`.

A backup implementation must provide equivalent change notification or a tested polling fallback with bounded load and prompt manager-dashboard refresh. A successful REST write alone does not satisfy this requirement.

## 5. Current compatibility gate

The Worker currently deliberately returns HTTP 501 for `/rest/*`, `/storage/*`, `/rpc/*`, and `/functions/*`. This fail-closed behavior is correct until the complete API and authorization contract is implemented.

Do not set `api_ready`, `storage_complete`, or `reverse_sync_ready` true based on schema presence or synthetic replication tests. Promotion requires:
1. Full read/write/query/RPC compatibility for the actual PWA surface.
2. Teacher authentication and row-level authorization parity.
3. Transactional D1 writes plus idempotent backup-to-primary journal events.
4. Verified Storage object mirror.
5. Realtime/polling behavior proven against manager/teacher workflows.
6. End-to-end outage, recovery, duplicate, retry, and conflict tests.

No production deployment, migration, traffic switch, or PWA source change is authorized by this inventory.


## 6. Parser inventory update (2026-12-02)

The pure PostgREST read-request parser now recognizes all 22 logical school table names listed in section 1. A regression test iterates the complete list. This only prevents a false `table_not_allowlisted` result during parser validation; it does not prove that the corresponding D1 table exists, that its columns/types match PostgreSQL, or that a REST route is safe to enable. The parser remains deliberately disconnected from HTTP data routes.


## Verified live Edge Function inventory (read-only, 2026-12-02)

The connected Supabase project currently reports three ACTIVE Edge Functions, all with platform JWT verification disabled. The Worker/PWA migration must preserve their own application-level authorization and request contracts; the mere fact that a function is active does not make it safe to proxy without an explicit equivalent.

- `student-photos`: accepts a token from `sa_student_photo_tokens`; teacher class scope is checked before list/upload/delete; JPEG uploads are capped at 256 KiB and stored in `student-photos`; photo rows in `sa_students.photo_path` are updated and old objects may be removed.
- `award-certificate`: authenticates through `sa_achievements_auth` using username/password arguments; supports save/share/delete-student/delete-award-file; writes certificate PNGs and removes files in `teacher-shared-inbox`; manager/teacher class ownership checks are applied in the function.
- `teacher-shared-inbox`: uses hashed one-time/bootstrap and teacher tokens; manager creates teacher tokens; teachers upload files up to 15 MiB; manager lists, changes status and deletes; files are stored in `teacher-shared-inbox` and metadata is kept in `sa_shared_inbox_files`.

Security-sensitive tables involved include `sa_student_photo_tokens`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, and `sa_shared_inbox_files`. Do not expose token tables through ordinary PostgREST table routes or copy raw bearer/bootstrap tokens into the generic replicated row API.

The current Worker has no equivalent implementations for these three functions. They remain a hard blocker for `api_ready`.
