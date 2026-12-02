# PWA failover compatibility audit — 2026-12-02

## Scope and safety

Read-only source inspection of `index.html` on the isolated branch. No PWA source, production Supabase schema, Worker deployment, secrets, Cron schedules, storage buckets, or teacher traffic were changed.

## Verified PWA integration surface

The current PWA uses the Supabase JS client directly. Its configured URL and publishable key are passed to `createClient`; the REST shim constructs requests against `<supabase-url>/rest/v1`. There is no discovered runtime backend URL switch or Worker endpoint configuration in the inspected initialization path.

The login path (`doLogin`) fetches `sa_users` directly, reads the legacy `password` field, and compares the entered password in browser JavaScript. Remembered credentials are also stored in browser localStorage when the remember option is selected. This is incompatible with the standby's PBKDF2 hash + opaque-session model. A server-side login/session bridge and a carefully staged PWA adapter are mandatory; generic REST access must not expose the legacy password column.

### Direct PostgREST table resources found in source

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

The source also contains `teacher-documents` in a `.from(...)` call; this is a Storage bucket, not a PostgREST table.

### RPC surface found in source

- `issue_sa_student_photo_token`
- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_teacher_parent_link_permission`
- `get_teacher_parent_link_permission`
- `set_parent_portal_access`
- `publish_parent_portal_package`
- `get_parent_portal_package_mode`
- `refresh_parent_portal_package`
- `sa_achievements_save`

There are 11 call sites across 10 distinct RPC names. The Worker has no compatible RPC execution layer yet.

### Storage, Edge Functions, and Realtime

- Storage bucket referenced by the PWA: `teacher-documents`. The PWA uses list, upload, remove, and getPublicUrl operations, including voice messages and teacher documents.
- Edge Functions referenced by the PWA: `student-photos`, `teacher-shared-inbox`, and `award-certificate`.
- Realtime: one school dashboard channel subscribes to Postgres changes for 17 tables: `sa_documents`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_finance`, `sa_student_guidance`, `sa_students`, `sa_classes`, `sa_achievements`, `sa_messages`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, and `sa_class_homework_feedback`.

The Worker does not yet provide compatible Storage, Edge Function, or Realtime behavior. Polling is not assumed to be equivalent until update latency, load, offline recovery, and duplicate refresh behavior are measured.

## Newly identified auth-snapshot concurrency blocker

The current auth snapshot protocol uses a per-run `sync_id` and per-user `last_seen_sync_id`. It safely avoids finalizing an incomplete run, but it does not yet serialize or fence *overlapping complete runs*.

Example race:
1. Snapshot A reads an older source view and pauses before its final batch.
2. Snapshot B starts later, sends a newer complete view, and finalizes.
3. Snapshot A resumes and finalizes using its older `sync_id`.
4. Accounts present in B but absent from A can be disabled by A's final cleanup.

Therefore, the current `last_seen_sync_id` mechanism is not sufficient as a global snapshot-generation fence. Before auth mirroring can be scheduled or relied on, add an atomic D1 snapshot lease/generation protocol: only the currently active generation may write batches or finalize; a superseded generation must receive a conflict and must never disable users. Add deterministic tests for A/B interleaving, stale page delivery, duplicate retries, and stale finalization. Do not solve this by simply relying on random UUID ordering.

## Release gates still closed

- No verified PWA backend switch or Worker session adapter.
- No authenticated, durable POST/PATCH/DELETE API.
- No RPC parity.
- No Storage object replication or safe standby file serving.
- No Edge Function parity.
- No Realtime replacement.
- No proven snapshot-generation fence for overlapping auth syncs.
- No full baseline, end-to-end failover/failback, or checksummed data reconciliation.

## Result

This audit is a compatibility inventory and a blocker analysis, not a claim that failover is complete. Supabase remains the primary; the PWA live file and its published link remain unchanged. Teacher traffic must stay on the existing path until every release gate is implemented and tested.
