# Live Supabase ↔ Standby compatibility checkpoint — 2026-12-03

## Scope and safety
- Read-only inspection of the live Supabase project and branch-only source review.
- No live SQL writes, migrations, policy edits, data exports, Worker deployment, D1 writes, secrets, R2, Cron, or PWA edits were performed.
- The production GitHub Pages app and default branch were not modified.
- This document is committed only to `school-failover-replication-core-20261202`.

## Live Supabase inventory
Project: `dastyar-moallem-school` (Postgres 17.11, ACTIVE_HEALTHY).
The live public schema contains 25 `sa_*` base tables:

- Application/business data: `sa_achievements`, `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_evaluations`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_scores`, `sa_shared_inbox_files`, `sa_student_guidance`, `sa_students`, `sa_teacher_parent_link_permission`, `sa_users`, `sa_weekly_schedules`.
- Sensitive/access-state tables: `sa_parent_portal_packages`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_tokens`, `sa_student_photo_tokens`.

The PWA references `sa_parent_contacts`, but this table is absent from the live database. It must not be silently created or treated as a confirmed live resource. Decide whether this feature is intentionally local-only/deprecated or requires a separately reviewed schema before including it.

## Current standby source-manifest comparison
The branch's replication ingest manifest contains 21 resources. It includes the 21 business/data resources listed above, but not the four access-state/token tables. This is directionally safer than blindly copying tokens, but the omission must be handled explicitly:
- Parent portal package/bootstrap/token state must be invalidated and re-issued or safely re-created during failover.
- Student photo access tokens must never be copied as reusable bearer credentials.
- Shared-inbox access tokens must be re-established using the existing secure bootstrap/rotation flow.
- `sa_shared_inbox_files` metadata and the underlying private Storage objects must both be accounted for.

The branch's PWA API schema deliberately excludes `sa_users.password`. Any baseline/export path must continue to exclude password and all token/secret/credential fields.

## Important architectural distinction
The standby currently uses Cloudflare Worker + D1 with a generic `school_rows` JSON mirror, journal, revisions, and tombstones. D1 is SQLite-compatible, not PostgreSQL. Therefore, a literal PostgreSQL schema dump cannot simply be restored into D1 with identical RLS, PL/pgSQL, PostgREST, Realtime, Storage, or Auth behavior.

The compatible fast path is:
1. Treat the live Postgres catalog and actual PWA requests as the source of truth.
2. Build a verified baseline snapshot of the allowlisted business rows into the D1 mirror, preserving exact row JSON, primary-key identity, timestamps, and source revision/hash.
3. Separately mirror/implement the API contract (columns, JSON/array/boolean conversions, filters, ordering, range/count behavior, conflict targets, and error semantics).
4. Rebuild only the safe authorization/session model and access-state lifecycle; do not copy production secrets or legacy password material.
5. Replicate Storage objects with matching privacy, MIME, size, and path semantics, then implement the RPC/Edge Function equivalents used by the PWA.
6. Keep realtime fallback bounded and low-load; do not introduce high-frequency polling.

## Known compatibility gaps that block activation
- Standby PostgREST currently supports GET only; writes return `501 read_only_api_stage`.
- The new write authorization contract is not wired to HTTP routes and is not yet a complete field/payload parity implementation.
- PWA uses 14 RPC names; standby has no complete compatible app-RPC router.
- Three PWA Edge Functions require equivalents: `student-photos`, `teacher-shared-inbox`, and `award-certificate`.
- Supabase Storage has private/public bucket rules and MIME/size constraints that must be matched; D1 row mirroring alone does not copy files.
- Worker does not implement the Supabase Realtime protocol; a low-load fallback is still required.
- Authentication and RLS behavior cannot be considered equivalent merely because rows have been copied.
- The current authorization policy blocks `sa_messages` and `sa_students` writes pending explicit participant/master-data policies. Manager writes also need full resource and field-level review.

## Required compatibility gates before enabling any PWA switch
- Generate a column-by-column diff for every live PWA table against the branch API schema and source manifest.
- Compare primary keys, unique constraints, foreign keys, defaults, nullability, check constraints, indexes, triggers, and RPC signatures/permissions.
- Resolve `sa_parent_contacts` absence and the four sensitive/access-state tables.
- Validate the exact PWA payloads for insert/upsert/update/delete and all PostgREST query patterns.
- Test manager and teacher access against real session-derived identity and server-derived class assignments.
- Verify baseline counts/hashes, tombstone handling, idempotency, replay, and authority fencing.
- Test primary → standby replication, standby promotion, standby → primary failback, and conflict recovery in an isolated environment.
- Run end-to-end workflows for attendance, evaluation, homework, discipline, messages, weekly schedules, documents/uploads, achievements, birthdays, and manager live dashboard updates.

## Current conclusion
A fast initial data baseline is feasible and should be prioritized, but a table-only copy is not sufficient for compatibility. No production activation is authorized by this checkpoint. The original PWA URL and live app must remain unchanged until every gate above passes.
