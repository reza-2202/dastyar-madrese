# Stage 5 — explicit CRUD capability matrix (2026-12-03)

## Purpose

This matrix closes a gap in the Stage 5 assessment: every canonical Supabase relation and every legacy PWA alias now has an explicit generic-CRUD decision. It is metadata for review and test enforcement only; it is not an enablement switch.

## Decision

**Ten relations now have authenticated single-row INSERT, UPDATE, and DELETE enabled on this isolated branch.** The 25 canonical Supabase tables are enumerated, plus the D1-only legacy alias `sa_parent_contacts`. Enablement is restricted to the source-reviewed list below; no other table is writable.

- Enabled (13): `sa_classes`, `sa_students`, `sa_finance`, `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_competencies`, `sa_discipline`, `sa_evaluations`, `sa_homework_feedback`, `sa_scores`, and `sa_weekly_schedules`.
- 6 PWA relations remain blocked, plus the D1-only legacy alias, because RPC, trigger, storage, workflow, identity, or messaging parity is still incomplete.
- 7 canonical source relations outside the PWA generic table allowlist are explicitly classified; token/bootstrap resources are sensitive and never generic CRUD.
- `sa_parent_contacts` is explicitly noncanonical (D1-only) and must never be treated as a Supabase source relation or failback target.

## Files

- `cloudflare/worker/src/postgrest-crud-capabilities.js`: machine-readable fail-closed matrix.
- `cloudflare/worker/test/postgrest-crud-capabilities.test.js`: exhaustive coverage and no-enabled-operation assertions.

## Acceptance boundary

This increment does **not** close Stage 5. The HTTP route now executes single-row POST/PATCH/DELETE for the ten enabled relations after authentication, source validation, role/class authorization, and atomic row+revision+journal+idempotency commit. Homework feedback status checks, parent references, and class-homework delete restrictions are enforced. The route supports bounded replayable multi-row POST/PATCH/DELETE and the exact offline-queue filters used for attendance, scores, competencies, and student-code operations. Batch rows commit one at a time with a durable idempotency key and journal event; a partial response reports the first failed index, and retrying the same batch replays completed rows before continuing. This is replay-safe, not all-or-nothing transactional batching. Primary-side failback must still be exercised end-to-end before traffic can be enabled. RPC, Edge Function, Storage, and realtime parity remain separate dependencies for blocked workflows.

No Supabase, deployed D1, Worker/Pages deployment, main branch, school URL, or teacher traffic was modified.


## Implementation update (2026-12-03, branch only)

The ten enabled resources are now reflected in the executable matrix and D1 registry migration. Source-derived validation covers each enabled table's required fields, primitive types, defaults, UUID/date/timestamp/JSON shapes, plus the source CHECK constraints for class-homework items and both homework-feedback status columns. The two feedback relations enforce their source task references; deleting class homework is rejected while class feedback rows reference it.

This remains a **bounded CRUD increment**. Batch processing is replay-safe per row, not all-or-nothing; unsupported bulk filter shapes are rejected. The complete homework-trigger, achievements, documents/storage, messaging, finance approval, and user-auth lifecycle remain blocked. No production migration or deployment has been performed.


Finance is included with its observed PWA workflow: teachers may create only pending entries for their assigned class and cannot set approval fields; only managers may update/approve/unapprove or delete. The source positive-amount constraint is mirrored as a positive safe integer in Toman, matching the PWA's whole-Toman input.


Student master-data operations are deliberately partial: manager-only INSERT and UPDATE are enabled, but DELETE is disabled until the PWA's `award-certificate` Edge Function action `delete-student` is reproduced. The live PWA calls that cleanup first and aborts student deletion if it fails; bypassing it would leave achievement records inconsistent.


## Classwide homework task support

The Worker now supports classwide `sa_homework_tasks` upsert by unique `guidance_id` and bounded updates by the exact `source_type=classwide` + `source_id` pair. It verifies the deterministic guidance ID, student/class scope, and the parent `sa_class_homework` row. UUID defaults are generated deterministically from the idempotency key so retries retain the same primary key. Guidance-triggered tasks remain denied, and direct task DELETE remains disabled; the PWA archive/restore flow uses `active` updates instead.


Existing guidance-generated homework task rows may still be marked completed or restored using only the five completion/archive fields. Creation and content edits for guidance-generated tasks remain blocked because their source-side `sa_student_guidance` trigger has not been reproduced.
