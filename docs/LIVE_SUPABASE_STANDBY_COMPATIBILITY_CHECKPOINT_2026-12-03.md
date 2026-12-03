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


## Follow-up review: baseline compatibility details
A second read-only pass inspected the current live catalog and the branch's API/replication contracts.

### Confirmed findings
- The live catalog has 25 `sa_*` tables. The current transactional replication allowlist contains 21 entries.
- The allowlist intentionally omits the four token/access-state tables: `sa_parent_portal_packages`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_tokens`, and `sa_student_photo_tokens`. These must be handled through invalidation/re-issuance rather than copied as active credentials.
- The branch API schema includes a definition for `sa_parent_contacts`, although the live Supabase catalog does not contain that table. It must be removed from any claim of live-schema parity or explicitly resolved as an unsupported/local-only PWA path before activation.
- The branch API schema excludes `sa_users.password`; preserve this exclusion in every snapshot and generic API path.
- The replication ingest validator has a special-case for `sa_teacher_parent_link_permission`: its payload key is treated as boolean `true` and row ID as `true`, despite the source table allowlist declaring `id` as its key. This unusual singleton representation needs explicit baseline and event-contract tests so the initial snapshot and incremental stream cannot disagree.
- The current ingest receiver reports `baseline_complete: false`; therefore incremental event ingestion alone does not establish a complete standby copy.

### Baseline implementation requirements
- The baseline must be a consistent snapshot tied to a known source watermark/LSN or equivalent transaction boundary. A series of unrelated table reads is not sufficient while teachers may still be writing.
- The baseline must carry per-table counts, stable primary-key ordering, per-row hashes, and a snapshot identifier/watermark. The receiver must stage and verify the snapshot before marking it complete.
- Changes committed after the snapshot boundary must be replayed from the source outbox in revision order; no gap is allowed between snapshot and stream.
- Snapshot apply must be resumable and idempotent. It must not delete existing standby rows until the replacement snapshot is fully verified.
- A complete baseline must explicitly represent tombstones/deletions and the singleton permission table semantics.
- Do not use D1 SQL schema cloning as a substitute for preserving the exact JSON row contract. D1's internal mirror schema remains an implementation detail; the Worker API must reproduce the PWA-visible Supabase contract.
- No live snapshot/export or data copy was run in this review. No production or standby data was written.

### Next branch-only engineering task
Implement a resumable, staged baseline protocol and its isolated tests only after the snapshot watermark strategy is selected and verified against the existing Supabase outbox migration. Keep the receiver in standby-only mode and keep `baseline_complete` false until counts/hashes and outbox catch-up all pass. Do not connect this protocol to the live production project or deploy it yet.


## Baseline implementation review and branch-only correction
The existing baseline path was found in `cloudflare/worker/src/replication-baseline.js` and the matching Supabase migration `20261202170000_school_replication_consistent_baseline.sql`.

A concrete defect was identified in the SQL source migration: the snapshot function looped over 21 tables and executed a separate INSERT/SELECT for each table, despite claiming a single statement-level MVCC snapshot. Under PostgreSQL READ COMMITTED, separate statements can observe different committed states.

Branch-only correction committed in `05a87988da56fdf76d62c1e5accce0d0b20ac075`:
- The function now validates all source tables, builds a single UNION ALL SELECT, and executes one INSERT ... SELECT statement for all 21 tables.
- This makes the business rows in the baseline share one PostgreSQL statement snapshot.
- The migration file is source code only; it has not been applied to the live Supabase project.

### Additional critical issue still open: baseline revision fencing
The D1 baseline merge currently assigns `row_revision=0` to every snapshot row. The primary outbox can contain an event committed before the baseline snapshot but delivered after it. If the baseline already contains the newer row state, that delayed older event may still have a positive revision and overwrite the snapshot row because the baseline revision was reset to zero.

Before the baseline may be used, the snapshot protocol must carry each row's source `replication_row_revisions.revision` (default 0) alongside its payload, captured in the same PostgreSQL statement snapshot. The D1 staging table, chunk payload, per-table hash, and final merge must preserve that revision. Incremental ingest must only replace a baseline row when the incoming revision is strictly newer. The source outbox trigger writes the row and its revision in the same transaction, so the consistent statement snapshot can capture both together.

This revision-fencing gap is a hard activation blocker. The current baseline is not safe to run against live school traffic until it is addressed and tested.

### CI status
The branch-only SQL migration edit was committed, but no workflow run was returned for that exact commit during this check. Therefore it is not being reported as CI-verified. No live migration, baseline export, data transfer, Worker deployment, or PWA switch occurred.


## Branch-only revision-fenced baseline implementation
The revision-fencing correction has now been carried through the baseline source, transfer function, D1 staging, and tests:

- Supabase baseline rows now store the matching source `replication_row_revisions.revision` (or 0 when a row has not changed since capture began).
- The PostgreSQL snapshot query captures each business row and its revision in the same single `INSERT ... SELECT` statement snapshot.
- The baseline read RPC returns `row_revision` with each row.
- The Supabase `replication-baseline` Edge Function validates and transfers the revision and includes it in each row hash.
- D1 migration `0016_school_baseline_row_revisions.sql` adds a non-negative revision column to staged baseline rows.
- The Worker rejects missing/negative revisions, hashes the revision with the row ID and payload hash, and preserves the source revision during the final merge.
- The merge only replaces an existing mirror row when the baseline's source revision is strictly newer. A delayed older outbox event therefore cannot overwrite a newer snapshot row, and an older baseline row cannot resurrect a newer tombstone.
- PostgreSQL and D1 fixture assertions were extended for source revision preservation and delayed-event/tombstone fencing.

Relevant branch commits:
- `05a87988da56fdf76d62c1e5accce0d0b20ac075` — single-statement MVCC snapshot.
- `a6be629687e63f2fa6ab8b7634bf29e4c589ad61` — include source row revisions in PostgreSQL snapshot.
- `ab2faafec5fafecf1348995ea9f604b36dafede9` — D1 staging revision column.
- `a46196eea21672357352caf5073bbe2b4a8594bb`, `d54297be6134effb4ff87fc8dc1f36d93408298e`, `319b6e44fa210df6bb1295778dc1a9b71e6263b1`, `7216a57242bb27a3584f4ed3381576aa9a8bd1a4` — receiver, tests, and source transfer revision propagation.

These are source/branch-only changes. No Supabase migration was applied, no baseline snapshot was created, and no D1 migration or Worker deployment was run against the real standby service. No workflow run was returned for the latest branch commits, so the changes remain unverified by CI at this point.



## CI verification and next safety review — 2026-12-03

### Confirmed isolated CI results on branch head `afdae69631d3dc7bda3566ecbc03c68e1aaedf80`
- PostgreSQL + D1 workflow run `47043054720`: completed successfully. The isolated PostgreSQL fixture applied the transactional outbox, consistent baseline, and failback migrations; its assertions for transactional capture, redaction, row revisions, dispatcher lease, baseline snapshot, and private outbox access passed. The isolated D1 fixture applied the replication migrations and assertions successfully.
- Worker/PWA safety workflow run `47043054794`: completed successfully. All listed steps passed, including PWA/cache guardrails, worker safety contracts, scheduled dispatcher tests, source-schema preflight, auth-bridge type checks, baseline exporter type checks, failback orchestrator type checks, and Storage exporter type checks.
- These are isolated CI fixtures only. They do not prove live-project migration compatibility, actual data transfer, Worker deployment, API parity, or production failover readiness.

### Additional source review: activation blockers remain
A review of the current baseline receiver and transactional outbox found that row-revision fencing is necessary but not sufficient to declare the standby fully caught up:

1. The source outbox has per-row revisions and UUID event IDs, but no globally ordered commit watermark or snapshot-boundary token. The baseline receiver marks `baseline_complete=1` after staged row counts/hashes pass; it does not prove that every outbox event committed after the snapshot boundary has been delivered and applied before that flag is set.
2. The receiver's baseline merge only upserts rows present in the new snapshot. It does not reconcile pre-existing active mirror rows that are absent from a later verified snapshot. Existing tombstones must remain authoritative; absence must never be translated into deletion until a safe snapshot-generation and event-catch-up protocol is proven.
3. Current Worker baseline tests include a full empty-manifest completion path and chunk validation, but the inspected fake D1 fixture does not model a non-empty staged snapshot merged against pre-existing rows and concurrent/out-of-order outbox events. Passing CI therefore does not yet verify those end-to-end cases.
4. The outbox dispatcher currently claims pending events ordered by `created_at,event_id`; this is not a reliable global commit-order watermark under concurrent PostgreSQL transactions. It must not be treated as proof of a complete catch-up boundary.

### Required next engineering step (branch-only)
Design and test an explicit source-side snapshot/catch-up fence before allowing the receiver to set `baseline_complete=1`. The design must establish a provable boundary between the consistent snapshot and all subsequent committed writes, drain/apply every event through that boundary, and only then atomically publish baseline completion. It must also define safe reconciliation of rows absent from a replacement snapshot without erasing valid newer events or tombstones. Add non-empty D1 integration fixtures for delayed/replayed events, concurrent writes, existing rows, deletions, retries, and interrupted/resumed snapshots.

Until this protocol and its tests are complete, keep `baseline_complete` false for any real activation, keep the Worker in standby-only mode, and do not deploy, migrate, export, or connect teacher traffic.


## Source event-sequence transport — 2026-12-03 (branch-only)

The next catch-up protocol slice now carries the committed outbox stream position across the source-to-standby boundary:

- Added source migration `20261203120000_school_replication_event_sequence_transport.sql`. The leased claim RPC now returns `event_seq` and orders claimed rows by that source sequence.
- Updated the Supabase dispatcher to include `event_seq` in each HMAC-signed event envelope.
- Added D1 migration `0017_school_replication_event_sequence.sql` and updated Worker ingest validation/storage so the exact source sequence is persisted in the standby journal and checked on exact replay.
- Added tests for missing/invalid sequence rejection, sequence persistence, and ordered source claims.
- CI workflow now applies the source and D1 migrations in isolated fixtures.

This is only the transport/persistence layer. It does **not** yet prove that all events through a captured watermark have been applied, and it does not activate baseline completion. The next slice must add a bounded catch-up-through-watermark operation plus a receiver-side proof that no unapplied journal event at or below the requested boundary remains. Baseline completion must remain closed until that proof and replacement-snapshot reconciliation are tested.

The first Worker CI attempt failed because a new test block was written with literal escaped newline characters; that test source was corrected in branch commit `12d51e09a8fa0d91cba5bcc7f71a0436181c65c5`. CI for that corrected head is running. No green result is claimed yet.

No production migration, D1 deployment, Worker deployment, live baseline export, data transfer, PWA change, or teacher connection occurred. Main and the live Pages application remain separate and untouched.
