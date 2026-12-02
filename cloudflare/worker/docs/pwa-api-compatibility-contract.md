# Live PWA API Compatibility Contract

Status: inventory only; this document does not enable teacher traffic or change the live app.

Source inspected: `index.html` on branch `school-failover-replication-core-20261202`.
The PWA currently creates its production Supabase client and calls the Supabase Data API, Storage API, Edge Functions, and Realtime. A backup Worker that only implements authentication and replication endpoints is **not** a compatible replacement.

## 1. PostgREST tables observed in the PWA

The following tables are referenced by direct `.from(...)` calls, local cache mappings, migration allowlists, or Realtime subscriptions:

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

The PWA also has dynamic RPC dispatch and a student-photo token flow; the complete dynamic function-name/argument inventory still needs tracing before declaring RPC compatibility complete. The replication-only RPCs are not a substitute for these application RPCs.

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
