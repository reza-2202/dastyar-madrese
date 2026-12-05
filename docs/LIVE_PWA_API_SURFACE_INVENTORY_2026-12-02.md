# Live PWA API surface inventory — 2026-12-02

This inventory was extracted from `index.html` on branch `school-efficiency-cache-20261202`. It is a source-code inventory, not proof that the Worker implements these routes.

## Observed PostgREST resources

The PWA references these 19 database resources through `.from(...)`:

- `sa_activities`
- `sa_attendance`
- `sa_class_homework`
- `sa_class_homework_feedback`
- `sa_classes`
- `sa_competencies`
- `sa_discipline`
- `sa_documents`
- `sa_evaluations`
- `sa_finance`
- `sa_homework_feedback`
- `sa_homework_tasks`
- `sa_messages`
- `sa_parent_contacts`
- `sa_scores`
- `sa_student_guidance`
- `sa_students`
- `sa_users`
- `sa_weekly_schedules`

Important: `sa_parent_contacts` is actively read, upserted, and deleted by the PWA, but it was not found in the inspected public Supabase schema/migrations during the earlier audit. It must be reconciled before D1 API enablement; do not silently omit it or fabricate a table.

## Observed RPC calls

The PWA references 10 RPC names:

- `get_parent_portal_package_mode`
- `get_teacher_parent_link_permission`
- `issue_sa_student_photo_token`
- `publish_parent_portal_package`
- `refresh_parent_portal_package`
- `sa_achievements_save`
- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_parent_portal_access`
- `set_teacher_parent_link_permission`

Each function still needs argument/return, role, transaction, and side-effect parity review before implementation.

## Other observed application services

- Storage bucket reference: `teacher-documents`.
- Realtime channel reference: `dastyar-school-dashboard-live-counters`.
- No direct `functions.invoke(...)` call was found by the source scan. This does not rule out raw `fetch` calls to Edge Functions; those need a separate targeted audit.
- Student photos and teacher shared inbox buckets are present in the backend inventory, but this simple `.storage.from(...)` scan only found `teacher-documents`; do not assume the other buckets are unused without inspecting URL/token helper paths.

## Consequence for backup readiness

The current Worker still returns `501 service_not_implemented` for `/rest/*`, `/storage/*`, `/rpc/*`, and `/functions/*`. Therefore the PWA's current data contract is not yet served by the Worker, and teachers must not be routed to it.

## Next implementation gate

For every listed table/RPC/storage/realtime feature, record:
1. exact methods, filters, ordering, pagination and payload shapes used by the PWA;
2. teacher-vs-manager authorization and row scope;
3. D1 schema/default/constraint parity;
4. read baseline and durable write/idempotency behavior;
5. outage and failback integration tests using the real PWA contract.

No production resource was changed while producing this inventory.


## Verified live Edge Function inventory (read-only, 2026-12-02)

The connected Supabase project currently reports three ACTIVE Edge Functions, all with platform JWT verification disabled. The Worker/PWA migration must preserve their own application-level authorization and request contracts; the mere fact that a function is active does not make it safe to proxy without an explicit equivalent.

- `student-photos`: accepts a token from `sa_student_photo_tokens`; teacher class scope is checked before list/upload/delete; JPEG uploads are capped at 256 KiB and stored in `student-photos`; photo rows in `sa_students.photo_path` are updated and old objects may be removed.
- `award-certificate`: authenticates through `sa_achievements_auth` using username/password arguments; supports save/share/delete-student/delete-award-file; writes certificate PNGs and removes files in `teacher-shared-inbox`; manager/teacher class ownership checks are applied in the function.
- `teacher-shared-inbox`: uses hashed one-time/bootstrap and teacher tokens; manager creates teacher tokens; teachers upload files up to 15 MiB; manager lists, changes status and deletes; files are stored in `teacher-shared-inbox` and metadata is kept in `sa_shared_inbox_files`.

Security-sensitive tables involved include `sa_student_photo_tokens`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, and `sa_shared_inbox_files`. Do not expose token tables through ordinary PostgREST table routes or copy raw bearer/bootstrap tokens into the generic replicated row API.

The current Worker has no equivalent implementations for these three functions. They remain a hard blocker for `api_ready`.
