# Stage 5 — live Supabase source rules inventory (2026-12-03)

## Scope and safety

Read-only catalog inspection of the connected school Supabase project. Queries read PostgreSQL metadata only: table definitions, constraints, triggers, and function definitions. No school row contents were selected or exported. No DDL, DML, grants, RLS policies, functions, or triggers were changed.

## Verified database engine

- Supabase project status: `ACTIVE_HEALTHY`.
- PostgreSQL engine: 17.
- The source remains authoritative; this inventory is evidence for implementing a standby, not permission to change the source.

## Constraints that generic JSON-row CRUD must preserve

| Relation | Source rule | Required standby behavior |
|---|---|---|
| `sa_attendance` | UNIQUE `(student_id, class_id, date)` | Reject duplicate attendance for the same student/class/day; do not silently create a second logical record |
| `sa_class_homework` | `items` must be a JSON array | Reject non-array `items`; apply the exact source defaults on insert |
| `sa_class_homework_feedback` | status in `done, partial, not_done`; FK `task_id` to `sa_class_homework(id)` ON DELETE RESTRICT | Validate enum and existing parent; block parent deletion while feedback exists |
| `sa_competencies` | UNIQUE `(student_id, name)` | Enforce alternate-key uniqueness |
| `sa_finance` | `amount > 0` with source type NUMERIC | Preserve exact numeric semantics and positive-value check; manager approval flow is separate and remains blocked |
| `sa_homework_feedback` | status in `done, partial, not_done`; FK `task_id` to `sa_homework_tasks(id)` ON DELETE RESTRICT | Validate enum and parent; preserve delete restriction |
| `sa_homework_tasks` | UNIQUE `guidance_id` | Enforce unique guidance relationship and trigger-managed lifecycle |
| `sa_scores` | UNIQUE `(student_id, subject)` | Enforce alternate-key uniqueness |
| `sa_students` | UNIQUE `code`; FK `class_id` to `sa_classes(id)` | Validate uniqueness and class reference; student/class mutations remain blocked until exact ownership and cascade behavior is proven |
| `sa_users` | UNIQUE `username`; role in `admin, teacher` | Keep generic CRUD blocked; auth synchronization owns account lifecycle |
| `sa_weekly_schedules` | UNIQUE `(class_id, owner)` | Use exact conflict target; enforce class ownership and preserve original row ID on upsert |
| `sa_achievements` | CHECKs for kind, status, created_role, medal_level | Must use source workflow semantics, not generic CRUD |

Additional canonical relations carry primary keys, and sensitive relations include unique token/token-hash constraints. They remain outside generic CRUD: `sa_parent_portal_packages`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_tokens`, and `sa_student_photo_tokens`. `sa_shared_inbox_files` also has a status CHECK, unique `storage_path`, and FK to the token table; it requires storage/token workflow parity.

## Trigger parity — critical blocker

The live source has trigger `sa_student_guidance_homework_sync` on `sa_student_guidance` for AFTER INSERT and AFTER UPDATE. Its function `sa_sync_homework_task_from_guidance()`:

- creates/updates `sa_homework_tasks` when homework text is non-empty;
- deactivates the linked task when homework is cleared;
- preserves completion fields and the existing active state during an upsert;
- derives `due_date` from the created timestamp in `Asia/Tehran`, plus one local calendar day.

This side effect is transactional with the source guidance write. A standby implementation must match it exactly, including timezone/date-boundary behavior and failure rollback. A generic write to either table is unsafe until this is proven.

## RPC/business workflows discovered

The live database exposes security-definer functions for achievements:
- `sa_achievements_save`: validates student/class membership, teacher assignment, role, allowed kind, and idempotent ID ownership.
- `sa_achievements_review`, `sa_achievements_manager_hide`, `sa_achievements_delete`: manager-only decision/hide/delete behavior.
- `sa_achievements_list`: manager-wide visibility vs teacher class/target-teacher visibility.

Birthday reminder functions include `sa_birthday_reminders_list`, `sa_birthday_reminders_dismiss`, and `sa_generate_daily_birthday_reminders`. They use private reminder storage and teacher identity checks; they are not generic table CRUD.

These functions are evidence that a table allowlist alone is not sufficient. Their RPC parity belongs to the dedicated RPC stage and remains a dependency for any affected table.

## Consequence for Stage 5

The current standby JSON-row writer does not yet execute the source constraints above against all candidate tables, and the HTTP `/rest/v1/*` route still rejects all non-GET methods with 501. No generic table write is approved. The explicit capability matrix therefore remains all-disabled.

To close Stage 5, implement and test source-equivalent types, nullability, defaults, unique/check/FK behavior, authorization, trigger effects, idempotency, atomic journaling, and primary-side apply for each enabled table. Keep unsupported tables disabled. No Stage 6 work or production cutover is implied by this inventory.


## Implementation update — reviewed single-row CRUD subset (2026-12-03)

The isolated Worker branch now implements and tests single-row CRUD for these ten canonical relations:

- `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_competencies`, `sa_discipline`, `sa_evaluations`, `sa_homework_feedback`, `sa_scores`, `sa_weekly_schedules`.

The row codec now applies the catalog-required fields, primitive types, source defaults, UUID/date/timestamp/JSON validation, the class-homework JSON-array CHECK, and the homework feedback status CHECKs. Both feedback relations verify that their referenced task exists and that the task's class/student scope matches. Deleting a class-homework parent is rejected while a feedback row still references it. Existing unique indexes continue to guard attendance, competency, score, and weekly-schedule natural keys. Teacher scope and schedule ownership are checked against the authenticated session; the manager path is restricted to the manager role.

The HTTP handler and capability matrix are wired for this exact ten-table subset. The registry migration enables only those ten names; unsupported tables remain disabled. This is not permission to enable all PWA relations.

### Remaining Stage 5 acceptance blockers

- The PWA issues multi-row POST/upsert operations, multi-row report-card upserts, and bulk deletes by class/date or lists of IDs. The current Worker handler intentionally rejects multi-row operations; a safe atomic or fully replayable batch contract is still required.
- The PWA's master-data lifecycle for `sa_students` and `sa_classes` is still blocked. Student code uniqueness, class references, manager-only lifecycle and delete effects must be implemented and tested before enabling.
- `sa_student_guidance` and `sa_homework_tasks` remain blocked until the source trigger that creates/deactivates tasks and its Tehran-local due-date calculation is reproduced transactionally.
- `sa_achievements` remains blocked pending its security-definer save/review/hide/delete RPC behavior.
- `sa_documents` remains blocked pending Storage object and metadata parity; `sa_messages` remains blocked pending visibility/read-state RPC behavior; `sa_finance` remains blocked pending manager approval parity.
- The primary-side reverse apply has not yet been demonstrated with actual failover-generated test events against a disposable PostgreSQL fixture and then verified for idempotent retry and conflict behavior. CI's outbox SQL tests are not a substitute for that full CRUD failback acceptance.

No production D1 migration, Worker deployment, Pages change, Supabase DDL/DML, or teacher-traffic enablement occurred.


## Implementation update — expanded master-data and batch support (2026-12-03)

The isolated branch now enables twelve source relations for authenticated CRUD: `sa_classes`, `sa_students`, `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_competencies`, `sa_discipline`, `sa_evaluations`, `sa_homework_feedback`, `sa_scores`, and `sa_weekly_schedules`.

Class and student mutations are manager-only. Student writes verify the referenced class, student code uniqueness is mirrored in D1, and class deletion is restricted while students still reference the class. Teachers cannot mutate class/student master data, spoof record attribution, or set manager approval fields on attendance/discipline records.

The HTTP handler now supports bounded replayable multi-row POST/upsert, PATCH by ID lists, and DELETE by ID lists. It also supports the exact offline queue filters observed in the PWA: attendance by class/date and class/date/student, scores/competencies by student ID, and students by unique code. Each row is separately authorized and separately journaled with its own stable idempotency receipt. If a later row fails, the response identifies the failed index and the completed count; retrying the original batch replays completed rows and continues. This guarantees retryability, **not an all-or-nothing transaction across the entire batch**. Unsupported filter shapes and batches above 100 rows are rejected.

The class-homework and homework-feedback source CHECK/FK rules remain enforced. The full application is still not ready for failover: the guidance-to-homework trigger, achievements RPCs, documents/Storage, messages, finance approval, and user/auth lifecycle remain blocked; full reverse application of failover-generated CRUD events to a disposable primary PostgreSQL target is still an acceptance requirement. No live deployment or production migration was performed.


## Finance workflow implementation (2026-12-03)

The PWA finance workflow is now represented explicitly: teachers may insert a positive whole-Toman amount for a student in one of their assigned classes, with status pending and no approval metadata; manager sessions alone may update approval state, unapprove, or delete. The Worker validates the source-required fields, numeric amount, defaults, class/student membership, teacher attribution, and approval role. Finance is included in the enabled CRUD registry and capability matrix. This is based on the observed PWA workflow and source positive-amount constraint; it does not change Supabase or production D1.


## Student delete safety boundary

Although manager-only student INSERT/UPDATE are enabled with the source `code` uniqueness and `class_id` FK semantics, student DELETE remains explicitly disabled. The live PWA first calls the `award-certificate` Edge Function with action `delete-student`, then removes dependent attendance, score, competency, activity, evaluation, discipline, and finance rows, and only then deletes the student. The Edge Function implementation is not present in this repository/standby, so the Worker rejects direct student DELETE with `student_delete_requires_award_certificate_edge_function_parity`. This avoids leaving award records behind.


## Classwide homework task source behavior

Classwide homework task rows are now enabled only when `source_type=classwide`, `source_id` points to a live `sa_class_homework` parent, and `guidance_id` exactly equals `classwide-${source_id}-${student_id}`. The D1 mirror enforces unique `guidance_id`. Upserts require `on_conflict=guidance_id`; source UUID defaults are generated deterministically from the request idempotency key. Teachers may update classwide task fields and archive/restore state only inside their assigned class. Bounded updates by the exact classwide `source_id` filter are individually authorized and journaled. Direct task DELETE and all non-classwide/guidance-triggered task writes remain denied.


Existing guidance-generated task rows from the verified baseline can be marked completed/restored using only `active`, `completed_at`, `completed_by`, `completed_role`, and `updated_at`. Guidance-generated task creation and content edits remain blocked because their source-side `sa_student_guidance` trigger is not yet reproduced. This preserves existing task history without fabricating trigger effects.


## Reverse-apply test evidence

The PostgreSQL CI fixture now exercises the actual primary-side failback applier with 41 ordered synthetic events covering every enabled relation: full insert/update/delete cycles for the twelve full-CRUD tables and insert/update for the two partial tables. It also checks duplicate replay, password preservation for `sa_users`, delete outcomes, and the authority handoff. This validates the SQL apply contract in an isolated database, not the live school's data or a production cutover.
