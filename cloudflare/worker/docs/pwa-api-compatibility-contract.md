# Live PWA API Compatibility Contract

Status: inventory only; this document does not enable teacher traffic or change the live app.

Source inspected: the live `main` branch `index.html` blob `99ac638f11e4374c8ea9a0fbdbc8ead34cd14b70` (read-only).
The PWA currently creates its production Supabase client and calls the Supabase Data API, Storage API, Edge Functions, and Realtime. A backup Worker that only implements authentication and replication endpoints is **not** a compatible replacement.

## 1. PostgREST tables observed in the PWA

A fresh scan of the current live `index.html` found 20 distinct `.from(...)` targets: 19 table names and the `teacher-documents` Storage bucket (the bucket call is not a PostgREST relation). The 22-name logical school API inventory below also includes migration and RPC resources not directly accessed through `.from(...)`. A read-only query of the live Supabase `public` schema on 2026-12-04 confirmed 21 of the 22 logical names are actual relations; `sa_parent_contacts` is absent. The PWA has a local fallback for parent contacts, so the Worker must not invent a D1-only server relation. Only verified PostgreSQL relations may be exposed by the REST gateway:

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
- `sa_achievements_list`
- `sa_achievements_delete`
- `sa_achievements_manager_hide`
- `sa_achievements_review`
- `issue_sa_student_photo_token`

A fresh source scan on 2026-12-03 found 14 distinct literal RPC names (the earlier inventory of 10 was incomplete), including the student-photo token function above. The app also wraps RPC calls through a dynamic helper (`rpc(name,args)`), so callers and argument shapes must be checked as part of the end-to-end trace before declaring RPC compatibility complete. The replication-only RPCs are not a substitute for these application RPCs.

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

## 5. Current compatibility gate (verified against candidate router)

The candidate router has **partial internal PostgREST handlers**, so it is inaccurate to describe every `/rest/*` request as an unconditional 501:

- `GET /rest/v1/{table}` authenticates the Worker bearer session and dispatches to `handlePostgrestRead`. The read handler additionally requires `authority_mode=backup_active`, `baseline_complete=1`, and an enabled `school_api_schema_registry` entry. It uses an explicit table/column allowlist and teacher row-scope rules.
- `POST`, `PATCH`, and `DELETE /rest/v1/{table}` authenticate the Worker bearer session and dispatch to `handlePostgrestMutation`. The writer checks per-table authorization, source-compatible row validation, supported references, D1 journal/idempotency, and the backup authority gate. Several resources and operations remain explicitly blocked; this is not full PostgREST parity.
- `/rest/v1/rpc/*` and legacy `/rpc/*` remain HTTP 501. All 14 application RPC capabilities remain disabled.
- `/storage/*` and `/functions/*` remain HTTP 501. The three application Edge Functions and Storage buckets do not yet have compatible standby implementations.
- `/realtime/changes` is a bounded journal-polling endpoint for the future adapter, not a drop-in Supabase Realtime protocol replacement; it is also gated on backup authority and a completed baseline.

These handlers are not connected to the existing PWA: `index.html` and `sw.js` are unchanged and the PWA still uses its primary Supabase client. A handler passing unit tests does not establish that the current application can use it during an outage.

Do not set `api_ready`, `storage_complete`, or `reverse_sync_ready` true based on schema presence or isolated handler tests. Promotion requires:
1. Full read/write/query/RPC compatibility for the actual PWA surface, or a formally tested safe deferral of each unsupported operation.
2. Teacher authentication and row-level authorization parity.
3. Transactional D1 writes plus idempotent backup-to-primary journal events.
4. Verified Storage object mirror, or a verified no-write/queue behavior for every file workflow.
5. Realtime/polling behavior proven against manager/teacher workflows with bounded load.
6. End-to-end outage, recovery, duplicate, retry, conflict, and failback tests.

No production deployment, migration, traffic switch, or PWA source change is authorized by this inventory.


## 6. Parser and HTTP route integration update (2026-12-04)

The pure PostgREST read-request parser recognizes all 22 logical school table names listed in section 1, with a regression test for the inventory. It is now called by the authenticated `GET /rest/v1/{table}` handler; the parser is therefore **not disconnected** from HTTP routes. The mutation-plan parser and its validation pipeline are likewise called by authenticated `POST`, `PATCH`, and `DELETE` handlers.

This wiring does not enable any data resource by itself. Each request must pass Worker bearer authentication, password-reset guard, backup-authority and completed-baseline gates, the per-resource enablement registry, and the relevant role/class/ownership checks. The D1 schema/column inventory and source-compatible constraints must still match the live primary. The handlers are only partial PostgREST compatibility; unsupported filters, conflict targets, resource operations, and return semantics must remain blocked until individually implemented and tested.


## Verified live Edge Function inventory (read-only, 2026-12-02)

The connected Supabase project currently reports three ACTIVE Edge Functions, all with platform JWT verification disabled. The Worker/PWA migration must preserve their own application-level authorization and request contracts; the mere fact that a function is active does not make it safe to proxy without an explicit equivalent.

- `student-photos`: accepts a token from `sa_student_photo_tokens`; teacher class scope is checked before list/upload/delete; JPEG uploads are capped at 256 KiB and stored in `student-photos`; photo rows in `sa_students.photo_path` are updated and old objects may be removed.
- `award-certificate`: authenticates through `sa_achievements_auth` using username/password arguments; supports save/share/delete-student/delete-award-file; writes certificate PNGs and removes files in `teacher-shared-inbox`; manager/teacher class ownership checks are applied in the function.
- `teacher-shared-inbox`: uses hashed one-time/bootstrap and teacher tokens; manager creates teacher tokens; teachers upload files up to 15 MiB; manager lists, changes status and deletes; files are stored in `teacher-shared-inbox` and metadata is kept in `sa_shared_inbox_files`.

Security-sensitive tables involved include `sa_student_photo_tokens`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, and `sa_shared_inbox_files`. Do not expose token tables through ordinary PostgREST table routes or copy raw bearer/bootstrap tokens into the generic replicated row API.

The current Worker has no equivalent implementations for these three functions. They remain a hard blocker for `api_ready`.


## 7. Source rescan correction (read-only, 2026-12-03)

A second literal-call scan of the same branch's `index.html` found **14 distinct RPC names**, not 10. Four achievement operations were missing from the earlier list: `sa_achievements_list`, `sa_achievements_delete`, `sa_achievements_manager_hide`, and `sa_achievements_review`. The list in section 2 has been corrected.

The three application Edge Function paths were also confirmed directly in the PWA source:

- `/functions/v1/student-photos`: JSON action requests use the student-photo session token; photo upload uses multipart form data with token, student ID, and JPEG file.
- `/functions/v1/teacher-shared-inbox`: the PWA has a separate manager/teacher token workflow; it is not interchangeable with ordinary Worker bearer sessions.
- `/functions/v1/award-certificate`: requests carry action, record ID, username/password credentials, and optionally certificate image data.

This is an inventory correction only. It does not implement these APIs, does not enable any resource, and does not change the live PWA or Supabase. Each operation still requires its own request/response, authorization, scope, idempotency, and outage/failback tests before the Worker can claim compatibility.
