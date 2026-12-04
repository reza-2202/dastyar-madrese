# Stage 10 — Final operational readiness and integrated acceptance plan
Date: 2026-12-04
PR: #221 (Draft; base `main`)
Branch: `school-failover-release-candidate-20261204`
Scope: evidence-based final readiness review of Stages 2–9 and a gated end-to-end acceptance plan for baseline, catch-up, failover, reverse sync, and failback. This is a review and planning artifact only.

## Decision

**Stage 10 review and test-plan authoring: CLOSED. Overall operational readiness: NO-GO / NOT ACCEPTED.**

The candidate is not ready to receive real school traffic. This is not a failed production system; the required primary-to-standby and standby-to-primary mechanisms have not been installed, integrated, or accepted in production. In particular, live Supabase has no candidate outbox/capture triggers, no dispatcher is active, the standby has no school-data baseline, the Worker API registry is disabled, and the live PWA is not connected to the standby. RPC, Storage, Edge Function, and Realtime parity also remain incomplete.

No production operation was performed for this stage. No merge, deploy, migration, data export/import, file copy, policy edit, secret change, traffic shift, DNS/Pages change, or live PWA edit was performed.

## Evidence-based readiness matrix

| Gate | Evidence from prior stage audits | Decision |
|---|---|---|
| Isolated Worker/D1 foundation | School Worker and D1 exist; schema/restore rehearsal matched, but school D1 is empty and APIs disabled | PARTIAL — foundation only |
| PostgreSQL/D1 schema parity | 27 live public tables; unresolved `sa_parent_contacts`, exact `numeric` precision, trigger and type parity | BLOCKED |
| Authentication and role parity | Candidate PBKDF2/opaque-session model is tested in isolation; no live PWA bridge or real mirrored accounts | BLOCKED |
| CRUD/query compatibility | 13/19 resources and 37 operations in candidate matrix; several resources and destructive workflows intentionally disabled | PARTIAL — insufficient for full PWA |
| RPC compatibility | 14 live SECURITY DEFINER RPCs remain unsupported; candidate RPC endpoint is fail-closed (501) | BLOCKED |
| Binary Storage | Three buckets audited; no completed baseline, user-facing standby Storage API, read path, or reverse replication | BLOCKED |
| Edge Functions | Three active functions use custom auth/service-role paths; candidate equivalents and complete side-effect parity are not accepted | BLOCKED |
| Realtime/change capture | Live outbox migrations/triggers and dispatcher are absent; PWA not connected to candidate change-feed | BLOCKED |
| Baseline and catch-up | No authoritative Supabase baseline has been captured, transferred, and verified in standby | NOT STARTED |
| Failover fencing and promotion | No accepted promotion protocol, source write fence, traffic routing, or real-session exercise | NOT STARTED |
| Reverse sync and failback | No proven standby-to-primary journal replay, conflict handling, source reconciliation, or safe return procedure | NOT STARTED |
| Recovery and rollback | D1 schema restore rehearsal exists, but it does not prove school-data, Storage, or bidirectional recovery | PARTIAL |

## Required integrated acceptance sequence

These are ordered release gates, not actions authorized or performed by this stage.

### Gate 0 — Freeze and preflight
- Record exact source schema/migration watermark, candidate commit, Worker script version, D1 schema version, and configuration/secret *identifiers* (never secret values).
- Confirm a restorable backup exists for PostgreSQL and each Storage bucket; prove restore into isolated targets.
- Confirm the school PWA remains on the existing Supabase path and preserve a tested rollback route.
- Require explicit operator approval before any production write or traffic change.

### Gate 1 — Source schema and feature contract
- Resolve every source/standby table, column, constraint, trigger, default, generated value, enum, JSON/array/date/time/numeric conversion difference.
- Implement and test the 14 RPC contracts with server-derived identity and equivalent authorization; do not forward legacy username/password arguments into a new trust boundary.
- Resolve Storage policy exposure and replace unsafe direct access only after all current upload/list/share/delete workflows have a tested authenticated equivalent.
- Prove each Edge Function's request/response, authorization, class scope, expiry, idempotency, compensation, and error semantics.
- Reconcile Realtime watched tables, publication tables, outbox allowlist, and change-feed invalidation coverage, including `teacher_entries` and `sa_weekly_schedules`.

### Gate 2 — Baseline and binary objects
- Take a transactionally consistent source snapshot with a documented LSN/commit watermark and matching schema version.
- Export all canonical rows and Storage objects with stable object keys, byte size, MIME, checksum, and metadata; exclude secrets and short-lived signed URLs.
- Import into an isolated standby target; verify row counts, primary/unique keys, foreign keys, canonical per-table hashes, object counts, object hashes, and relational references.
- Prove a restore from the resulting backup, not merely a schema-only restore.

### Gate 3 — Continuous capture and catch-up
- Install source-side capture only after an approved migration and tested rollback.
- Prove each committed mutation creates exactly one logical event (or a safely deduplicated event) in the same transaction as the source write.
- Exercise insert/update/delete, tombstones, repeated delivery, out-of-order delivery, lease expiry, worker restart, poison event quarantine, retry/backoff, and schema/epoch fencing.
- Demonstrate a stable watermark: no missing sequence/revision, no unexplained gaps, and standby caught up to a recorded source commit.
- Verify that teacher/manager dashboard counters and live updates remain correct; do not treat polling invalidation as equivalent to full Realtime semantics.

### Gate 4 — Controlled failover rehearsal
- Use synthetic school data and test manager/teacher accounts first.
- Simulate primary unavailability without disabling or modifying the real school source.
- Prove a single-writer fence: the old primary cannot accept writes after promotion; stale epochs and delayed events are rejected.
- Verify login/session lifecycle, role/class authorization, CRUD, RPC, Storage, Edge Functions, messages, homework, attendance, weekly schedules, files, offline queue replay, and dashboard counters.
- Run a defined observation period and compare source/standby state before considering any production canary.

### Gate 5 — Reverse sync and failback rehearsal
- While standby is authoritative, capture all writes in a durable reverse journal with the same idempotency, ordering, tombstone, and fencing guarantees.
- Reconcile concurrent edits and conflicts explicitly; never overwrite newer primary data by timestamp guesswork.
- Restore/reconcile the primary in isolation, verify row and object hashes, and prove that replay is complete before allowing it to accept writes.
- Execute a controlled authority handoff with monotonically increasing epoch and exactly one writable authority at every point.
- Verify the original school URL and PWA session behavior after return; retain the standby journal and rollback snapshot until post-failback verification completes.

### Gate 6 — Release authorization
Release requires all of the following:
1. Every blocked gate above is closed with evidence and reproducible tests.
2. All CI checks pass on the exact candidate head; no skipped or merely in-progress checks.
3. Independent review of authorization, data integrity, Storage exposure, and rollback.
4. Written operator approval for the specific production migration/deployment/traffic action.
5. A tested stop/rollback decision tree and named authority for aborting the exercise.

## Stop conditions

Immediately stop the rehearsal and keep or return authority to the last verified writer if any of these occur:
- Any row/object count or checksum mismatch, missing event, unexplained revision gap, or duplicate side effect.
- A stale epoch or former writer can still commit.
- Any manager/teacher can read or mutate outside their role/class scope.
- A file reference is broken, a file is missing, or a signed URL is treated as durable metadata.
- Offline queue replay duplicates or loses a write, or dashboard/live synchronization diverges.
- Authentication/session restoration, RPC, Edge Function, or Storage behavior differs from the accepted contract.
- Rollback backup cannot be restored and verified.

## Explicit non-actions and protected production boundary

- No changes to `main`, live `index.html`, `sw.js`, or the school GitHub Pages URL.
- No changes to the live Supabase project, migrations, tables, RPCs, triggers, Realtime publication, Storage buckets/policies, Edge Functions, or school records.
- No deployment or configuration change to the school Worker, D1, or R2.
- No baseline transfer, replication activation, failover, reverse sync, failback, DNS change, or traffic shift.
- No secrets or personal file contents were read or exposed by this stage.

## Closure

**Stage 10 audit and integrated acceptance plan are CLOSED. The overall failover candidate remains NO-GO / NOT PRODUCTION-READY.** The next work must be implementation and isolated end-to-end verification of the blocked gates; it must not be interpreted as permission to activate the standby.
