# Stage 5 — CRUD parity assessment (2026-12-03)

## Decision

**Stage 5's bounded CRUD core is implemented on this isolated branch, but full-school failover acceptance remains OPEN.** The Worker now executes authenticated, source-validated, journaled POST/PATCH/DELETE operations for fourteen PWA relations, with two deliberately partial capabilities. This is no longer a read-only validator, but it is not a production-ready replacement for every PWA RPC, Edge Function, Storage, or realtime behavior.

## Safety boundary

- All implementation work is limited to branch `school-failover-replication-core-20261202`.
- Supabase project `ulaxykeiusmihfvuxnxy` was inspected read-only for schema/function behavior; no Supabase data, schema, grants, RLS policies, functions, or triggers were changed.
- No deployed D1 database was migrated, no Worker or Pages deployment occurred, no `main` or live `index.html` changed, and no school URL or teacher traffic changed.
- No live school rows, user credentials, secrets, or personal records were exported.
- Worker health deliberately remains `api_ready=false` and `teacher_traffic_enabled=false`.

## Implemented CRUD scope

The current matrix covers fourteen PWA relations and forty of forty-two possible table operations.

### Full CRUD (12 relations)

- `sa_classes` — manager-only; delete is restricted while students reference the class.
- `sa_finance` — teachers create pending entries in their assigned class; managers alone approve/update/unapprove/delete.
- `sa_activities`
- `sa_attendance`
- `sa_class_homework` — deletion is restricted while feedback or task rows reference it.
- `sa_class_homework_feedback`
- `sa_competencies`
- `sa_discipline` — teacher entries remain pending; manager approval fields are protected.
- `sa_evaluations`
- `sa_homework_feedback`
- `sa_scores`
- `sa_weekly_schedules` — teacher ownership/class scope and the `(class_id, owner)` upsert target are enforced.

### Partial CRUD (2 relations)

- `sa_students`: manager INSERT/UPDATE. DELETE remains blocked until the PWA's `award-certificate` Edge Function cleanup action is reproduced safely. Student `photo_path` changes are blocked until Storage failover is ready.
- `sa_homework_tasks`: classwide upsert by unique `guidance_id` and bounded updates by exact `source_type=classwide` + `source_id`; existing guidance-generated tasks can receive completion/archive-only updates. Direct DELETE, guidance-triggered creation, and guidance task content edits remain blocked.

Five PWA relations remain blocked: `sa_documents`, `sa_messages`, `sa_student_guidance`, `sa_users`, and the D1-only noncanonical alias `sa_parent_contacts`. Other canonical source tables outside the PWA generic CRUD allowlist remain explicitly non-writable. The legacy alias `sa_parent_contacts` is never a Supabase source relation or failback target.

## Source and authorization rules implemented

- The HTTP handler composes the mutation contract, authenticated actor, per-table authorization, typed source-row codec, and durable D1 writer.
- Unknown, sensitive, noncanonical, and unsupported workflow resources fail closed before the manager authorization path.
- Source-required fields, primitive types, defaults, nullability, UUID/date/timestamp/JSON shapes, and reviewed CHECK rules are validated.
- Manager/teacher role, class scope, ownership, student-to-class references, approval-only fields, and source workflow restrictions are checked per row.
- D1 unique indexes mirror source natural keys for attendance, competencies, scores, student codes, weekly schedule class-owner, and homework-task guidance IDs.
- The row revision compare-and-swap, backup-to-primary journal event, and durable idempotency receipt are committed in one D1 batch.
- Bounded multi-row operations are replay-safe per row, not all-or-nothing across the entire batch. The response identifies the first failed index; retrying the same request replays completed rows.

## Reverse-apply verification

The PostgreSQL CI fixture exercises the actual primary-side `sa_replication_apply_backup_batch` function with 41 ordered synthetic events: full INSERT/UPDATE/DELETE cycles for the twelve full-CRUD relations, INSERT/UPDATE for the two partial relations, and the protected `sa_users` update. It verifies final row states, delete outcomes, duplicate-event replay, legacy password preservation, and the authority handoff.

This is isolated SQL acceptance evidence. It is not a live-school baseline, outage, or recovery rehearsal.

## Latest CI evidence

At branch head `b0e7a02b1609144213da9cb6e3835f39e60b39e2`:

- Worker contract/safety: run 47137993769 — 240 passed, 0 failed.
- D1 migration assertions: 4 passed, 0 failed.
- PostgreSQL outbox + 41-event failback apply: run 47137993761 — success.
- Standby Worker safety: run 47137703384 — success.

## Remaining full-failover gates

Stage 5 cannot be treated as full-school failover acceptance until:

1. Award cleanup and other required Edge Function/RPC behavior is implemented safely, including student deletion when awards/files exist.
2. The guidance-to-homework source trigger is reproduced atomically for new guidance records.
3. Storage baseline/change replication and student/document file operations are verified.
4. Message/read-state and auth-managed user lifecycle behavior is implemented.
5. The complete PWA is exercised against a disposable baseline through outage, teacher writes, reverse sync, and failback; unsupported operations must fail visibly without losing local queued work.
6. Only after those checks pass should health become ready or teacher traffic be enabled.

## Final status

The authenticated CRUD core is implemented and CI-verified for the fourteen relations above. **Full PWA failover remains OPEN and disabled.** Do not promote D1 or route teacher traffic until the remaining gates pass. No production cutover is implied.
