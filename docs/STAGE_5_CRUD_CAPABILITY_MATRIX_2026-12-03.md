# Stage 5 — explicit CRUD capability matrix (2026-12-03)

## Purpose

This matrix closes a gap in the Stage 5 assessment: every canonical Supabase relation and every legacy PWA alias now has an explicit generic-CRUD decision. It is metadata for review and test enforcement only; it is not an enablement switch.

## Decision

**Ten relations now have authenticated single-row INSERT, UPDATE, and DELETE enabled on this isolated branch.** The 25 canonical Supabase tables are enumerated, plus the D1-only legacy alias `sa_parent_contacts`. Enablement is restricted to the source-reviewed list below; no other table is writable.

- Enabled (10): `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_competencies`, `sa_discipline`, `sa_evaluations`, `sa_homework_feedback`, `sa_scores`, and `sa_weekly_schedules`.
- 9 PWA relations remain blocked, plus the D1-only legacy alias, because RPC, trigger, storage, workflow, identity, or messaging parity is still incomplete.
- 7 canonical source relations outside the PWA generic table allowlist are explicitly classified; token/bootstrap resources are sensitive and never generic CRUD.
- `sa_parent_contacts` is explicitly noncanonical (D1-only) and must never be treated as a Supabase source relation or failback target.

## Files

- `cloudflare/worker/src/postgrest-crud-capabilities.js`: machine-readable fail-closed matrix.
- `cloudflare/worker/test/postgrest-crud-capabilities.test.js`: exhaustive coverage and no-enabled-operation assertions.

## Acceptance boundary

This increment does **not** close Stage 5. The HTTP route now executes single-row POST/PATCH/DELETE for the ten enabled relations after authentication, source validation, role/class authorization, and atomic row+revision+journal+idempotency commit. Homework feedback status checks, parent references, and class-homework delete restrictions are enforced. The route still rejects multi-row mutations; the PWA uses batch writes and bulk filters, so full PWA compatibility remains OPEN. Primary-side failback must still be exercised end-to-end before traffic can be enabled. RPC, Edge Function, Storage, and realtime parity remain separate dependencies for blocked workflows.

No Supabase, deployed D1, Worker/Pages deployment, main branch, school URL, or teacher traffic was modified.


## Implementation update (2026-12-03, branch only)

The ten enabled resources are now reflected in the executable matrix and D1 registry migration. Source-derived validation covers each enabled table's required fields, primitive types, defaults, UUID/date/timestamp/JSON shapes, plus the source CHECK constraints for class-homework items and both homework-feedback status columns. The two feedback relations enforce their source task references; deleting class homework is rejected while class feedback rows reference it.

This remains a **single-row CRUD increment**. Batch POST/upsert, bulk PATCH/DELETE filters, the PWA's multi-row report-card writes, and the complete student/class master-data lifecycle are not accepted yet. No production migration or deployment has been performed.
