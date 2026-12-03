# Stage 5 — current CRUD capability matrix (2026-12-03)

## Current status

This is an isolated implementation branch, not a production release. The Worker has authenticated, source-validated, journaled write support for **14 PWA relations and 40 of 42 possible table operations**.

- **12 relations:** INSERT, UPDATE, and DELETE are enabled subject to source role/scope/FK rules.
- **2 relations are partial:** `sa_students` supports manager INSERT/UPDATE but not DELETE; `sa_homework_tasks` supports classwide upsert and safe completion/archive updates but not direct DELETE.
- **5 PWA relations remain blocked:** `sa_documents`, `sa_messages`, `sa_student_guidance`, `sa_users`, and the D1-only legacy alias `sa_parent_contacts`.
- Other canonical source tables outside the PWA generic table allowlist are explicitly classified and remain non-writable through generic CRUD.

## Enabled relations

Full CRUD (12):

- `sa_classes` — manager-only; class deletion is restricted while students reference the class.
- `sa_finance` — teachers may create pending entries in their assigned class; only managers may approve, update, unapprove, or delete.
- `sa_activities`
- `sa_attendance`
- `sa_class_homework` — deletion is restricted while feedback or task rows reference the homework.
- `sa_class_homework_feedback`
- `sa_competencies`
- `sa_discipline` — teacher-created entries remain pending; manager approval fields are manager-only.
- `sa_evaluations`
- `sa_homework_feedback`
- `sa_scores`
- `sa_weekly_schedules` — teacher ownership and class scope are checked; the `(class_id, owner)` upsert key is mirrored.

Partial (2):

- `sa_students` — manager INSERT/UPDATE only. DELETE is denied because the PWA first calls the `award-certificate` Edge Function to remove award records and files; that cleanup is not yet safely reproduced. Student photo-path changes are also denied until Storage failover is ready.
- `sa_homework_tasks` — classwide upsert by unique `guidance_id` and bounded updates by exact `source_type=classwide` + `source_id` are enabled. Existing guidance-generated task rows may be completed/restored using only `active`, `completed_at`, `completed_by`, `completed_role`, and `updated_at`. Guidance-triggered creation/content changes and direct DELETE remain denied.

## Write safety

- Every request is authenticated before mutation; manager and teacher role/class/ownership checks are applied per row.
- Source-derived required fields, primitive types, defaults, UUID/date/timestamp/JSON shapes, CHECK constraints, and relevant FK/reference rules are validated.
- D1 unique indexes mirror the source natural keys for attendance, competencies, scores, student codes, weekly schedules, and homework-task guidance IDs.
- Row revision CAS, backup-to-primary journal event, and durable idempotency receipt are committed in one D1 batch.
- Bounded multi-row operations are replay-safe per row, not all-or-nothing across the entire batch. The response reports the first failed index; retrying the same request replays completed rows.
- Student and homework-task delete boundaries remain fail-closed; task archive/restore uses UPDATE.

## Reverse-apply verification

The PostgreSQL CI fixture exercises the actual primary-side `sa_replication_apply_backup_batch` function with 41 ordered synthetic events: full INSERT/UPDATE/DELETE cycles for the 12 full-CRUD relations, INSERT/UPDATE for the two partial relations, and the protected `sa_users` update. It verifies final row states, delete outcomes, duplicate-event replay, legacy password preservation, and authority handoff.

## CI evidence

At branch head `b0e7a02b1609144213da9cb6e3835f39e60b39e2`:

- Worker contract/safety: run 47137993769 — 240 passed, 0 failed.
- D1 migration assertions: 4 passed, 0 failed.
- PostgreSQL outbox + 41-event failback apply: run 47137993761 — success.
- Standby Worker safety: run 47137703384 — success.

## Remaining failover gates

Stage 5's generic CRUD core is implemented for the relations listed above, but **the full school PWA is not yet approved for failover**. The Worker health endpoint intentionally keeps `api_ready=false` and `teacher_traffic_enabled=false` because:

- Edge Function/RPC parity remains incomplete (including award cleanup and guidance-trigger behavior).
- Storage baseline/change replication and student/document file operations are not ready.
- Messages/read-state and auth-managed user lifecycle are not implemented on standby.
- A live, disposable end-to-end baseline, outage, reverse-sync, and failback rehearsal has not been performed.

No Supabase data/schema was changed, no deployed D1 migration was applied, no Worker or Pages deployment occurred, no `main` branch or live `index.html` changed, and no teacher traffic was enabled.
