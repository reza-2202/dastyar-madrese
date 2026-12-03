# Stage 5 — live Supabase source rules and standby implementation (2026-12-03)

## Scope and safety

This inventory is based on read-only inspection of the connected school Supabase project (project status was ACTIVE_HEALTHY; PostgreSQL 17). Catalog, constraints, trigger/function definitions, and the deployed `award-certificate` Edge Function were inspected. No school row contents were exported. No Supabase data, schema, grants, RLS policies, functions, or triggers were changed.

All implementation below is confined to branch `school-failover-replication-core-20261202`. No deployed D1 migration, Worker/Pages deployment, main-branch change, live PWA URL change, or teacher-traffic change occurred.

## Source constraints and current standby behavior

| Relation | Verified source behavior | Current standby behavior |
|---|---|---|
| `sa_attendance` | UNIQUE `(student_id, class_id, date)` | D1 unique index; per-row class/student scope; CRUD enabled |
| `sa_classes` | Primary key `id`; students reference class | Manager-only CRUD; class delete restricted while students exist |
| `sa_students` | UNIQUE `code`; FK `class_id` to `sa_classes(id)` | Manager INSERT/UPDATE; class reference and code uniqueness enforced; DELETE blocked pending award cleanup; `photo_path` changes blocked pending Storage |
| `sa_finance` | NUMERIC `amount` with CHECK `amount > 0`; PWA creates pending teacher entries and manager approves | Teacher INSERT only for pending entries in assigned class; manager UPDATE/approve/unapprove/DELETE; positive whole-Toman amount enforced |
| `sa_class_homework` | `items` must be a JSON array; generated UUID id | Source UUID default, JSON-array validation; DELETE restricted while feedback/tasks reference it |
| `sa_class_homework_feedback` | Status in `done, partial, not_done`; FK `task_id` to class homework with ON DELETE RESTRICT | Status/FK validation; generated UUID id; CRUD enabled |
| `sa_homework_feedback` | Status in `done, partial, not_done`; FK `task_id` to homework task with ON DELETE RESTRICT | Status/FK validation; generated UUID id; CRUD enabled |
| `sa_homework_tasks` | UNIQUE `guidance_id`; source trigger also manages guidance-linked tasks | Classwide upsert and bounded source-ID updates enabled; existing guidance tasks allow completion/archive-only updates; guidance task creation/content changes and direct DELETE denied |
| `sa_competencies` | UNIQUE `(student_id, name)` | D1 unique index; student scope; CRUD enabled |
| `sa_scores` | UNIQUE `(student_id, subject)` | D1 unique index; student scope; CRUD enabled |
| `sa_weekly_schedules` | UNIQUE `(class_id, owner)` | D1 unique index; exact conflict target; teacher ownership/class scope; CRUD enabled |
| `sa_discipline` | Approval metadata is manager workflow | Teacher entries remain pending; manager-only approval fields; CRUD enabled |
| `sa_activities`, `sa_evaluations` | Class/student-linked records | Source type/null/default validation and per-row scope; CRUD enabled |

Other enabled relations: `sa_class_homework_feedback`, `sa_homework_feedback`. Sensitive/non-generic relations remain blocked, including `sa_users`, `sa_documents`, `sa_messages`, `sa_student_guidance`, and the D1-only noncanonical alias `sa_parent_contacts`.

## Trigger parity — still a blocker

The source has trigger `sa_student_guidance_homework_sync` on `sa_student_guidance` for AFTER INSERT and AFTER UPDATE. Its function `sa_sync_homework_task_from_guidance()`:

- creates/updates `sa_homework_tasks` when homework text is non-empty;
- deactivates the linked task when homework is cleared;
- preserves completion fields and the existing active state during an upsert;
- derives `due_date` from the created timestamp in `Asia/Tehran`, plus one local calendar day.

This side effect is transactional with the source guidance write. The standby does **not** create or edit guidance-linked tasks yet. It permits only completion/archive-field updates on already mirrored guidance tasks. A future implementation must reproduce the trigger exactly, including timezone/date-boundary behavior and rollback semantics, before `sa_student_guidance` writes can be enabled.

## RPC and Edge Function workflows — still blockers

The source exposes security-definer achievement functions:
- `sa_achievements_save`: student/class membership, teacher assignment, role, allowed kind, and idempotent ID ownership checks.
- `sa_achievements_review`, `sa_achievements_manager_hide`, `sa_achievements_delete`: manager-only review/hide/delete behavior.
- `sa_achievements_list`: manager-wide visibility vs teacher class/target-teacher visibility.

Birthday reminder functions include `sa_birthday_reminders_list`, `sa_birthday_reminders_dismiss`, and `sa_generate_daily_birthday_reminders`; they use private reminder storage and teacher identity checks.

The deployed `award-certificate` Edge Function's `delete-student` action removes award rows and corresponding Storage objects before the PWA deletes a student and dependent records. Because the standby does not yet reproduce that Edge Function plus Storage deletion, student DELETE remains denied. Student photo path changes are also denied until Storage replication is ready.

## Current implementation scope

The Worker has authenticated, source-validated, journaled writes for fourteen PWA relations and forty of forty-two possible table operations:

- Twelve relations have full INSERT/UPDATE/DELETE, subject to role, class, ownership, FK, and source workflow checks.
- `sa_students` is partial: manager INSERT/UPDATE only; DELETE blocked.
- `sa_homework_tasks` is partial: classwide upsert and bounded updates plus completion/archive-only changes to existing guidance tasks; DELETE blocked.
- Five PWA relations remain blocked: `sa_documents`, `sa_messages`, `sa_student_guidance`, `sa_users`, and `sa_parent_contacts` (D1-only legacy alias).

The typed source codec validates required fields, primitive types, defaults, nullability, UUID/date/timestamp/JSON shapes, and reviewed CHECK rules. D1 unique indexes mirror attendance, competencies, scores, student codes, weekly schedule class-owner, and homework-task guidance IDs. Per-row authorization and durable idempotency receipts are enforced. Bounded multi-row writes are replay-safe per row, not all-or-nothing across the full batch.

## Reverse-apply verification

The PostgreSQL CI fixture exercises the actual primary-side `sa_replication_apply_backup_batch` function with 41 ordered synthetic events: full INSERT/UPDATE/DELETE cycles for the twelve full-CRUD relations, INSERT/UPDATE for the two partial relations, and the protected `sa_users` update. It verifies final row states, delete outcomes, duplicate-event replay, legacy password preservation, and authority handoff. This is isolated SQL acceptance evidence, not a live-school outage/recovery rehearsal.

## Latest CI evidence

At branch head `b0e7a02b1609144213da9cb6e3835f39e60b39e2`:

- Worker contract/safety: run 47137993769 — 240 passed, 0 failed.
- D1 migration assertions: 4 passed, 0 failed.
- PostgreSQL outbox + 41-event failback apply: run 47137993761 — success.
- Standby Worker safety: run 47137703384 — success.

## Remaining failover gates

Full-school failover remains OPEN until award cleanup and other RPC/Edge Function parity, guidance trigger parity, Storage baseline/change replication, messages/read-state behavior, auth-managed user lifecycle, and a disposable end-to-end outage/reverse-sync/failback rehearsal all pass. Worker health intentionally remains `api_ready=false` and `teacher_traffic_enabled=false`. Do not promote D1 or route teacher traffic until these gates are closed.
