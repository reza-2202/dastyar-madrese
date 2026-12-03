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
