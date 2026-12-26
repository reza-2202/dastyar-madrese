# Stage 9 — Realtime, change stream, outbox/inbox and ordering audit
Date: 2026-12-04
Scope: read-only audit of the live Supabase Realtime configuration and the candidate primary-to-standby transactional outbox, dispatcher, D1 ingest, and standby change-feed behavior. Audit closure does not mean the stream is deployed or operational.

## 1. Live production evidence (read-only)

### Supabase migration and source-side state
- Supabase migration history currently ends at `20261128111602` (`enable_realtime_classwide_homework_tables`).
- The candidate replication migrations beginning `20261202...` / `20261203...` are not present in the live migration history.
- Read-only catalog checks returned no `school_private.replication_outbox`, no `school_private.replication_row_revisions`, and no `sa_replication_*` functions in the live project.
- No source triggers named for replication were found on the inspected public tables.
- Querying `pg_replication_slots` returned no visible rows. The candidate design uses a transactional trigger/outbox rather than requiring a direct client-visible replication slot.
- Therefore, the candidate source-side outbox is **not installed on live Supabase** and no primary-to-D1 change capture is currently running.

### Existing Supabase Realtime publication
The live `supabase_realtime` publication currently lists 18 tables:
`sa_achievements`, `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_evaluations`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_scores`, `sa_student_guidance`, `sa_students`, and `teacher_entries`.
- The live PWA `index.html` at main blob `99ac638f11e4374c8ea9a0fbdbc8ead34cd14b70` currently subscribes to 17 tables: `sa_documents`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_finance`, `sa_student_guidance`, `sa_students`, `sa_classes`, `sa_achievements`, `sa_messages`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, and `sa_class_homework_feedback`.
- `teacher_entries` is published but is not in the current PWA watched-table list. `sa_weekly_schedules` is not in the publication or the PWA watched-table list, although it is included in the candidate transactional outbox allowlist and standby change-feed policy. Do not silently equate the existing Realtime publication with the candidate failover event stream.
- Existing PWA behavior uses the primary Supabase channel and section-specific refresh functions with retry/fallback. It has not been switched to the Worker change-feed endpoint.

### Live dispatcher deployment state
- The active Supabase Edge Function list contains only `student-photos`, `teacher-shared-inbox`, and `award-certificate`; `replication-dispatch` is not deployed/active.
- Candidate source code includes a `replication-dispatch` Edge Function and a Cloudflare cron dispatcher configured for once per minute. This is repository code only; no deployment or secret configuration was verified.
- No active production outbox/dispatcher chain was found.

## 2. Candidate transactional outbox design

### Atomic capture and data minimization
- Candidate migration `20261202150000_school_primary_replication_outbox.sql` creates private `school_private.replication_outbox` and per-row revision tracking, with RLS enabled and grants restricted to `service_role`.
- AFTER INSERT/UPDATE/DELETE triggers are intended for 21 allowlisted school tables. The business-row write, revision increment and outbox insert run in the same PostgreSQL transaction, so they commit or roll back together.
- Recursive JSON sanitization removes keys matching password/token/secret/authorization/credential/service-role/API-key patterns. Delete events use null payloads.
- Updates that do not change the row are skipped. Each row has a monotonic revision.

### Leases, retry and ordering
- Claim RPC uses `FOR UPDATE SKIP LOCKED`, bounded batches, a 90-second lease and unique lock tokens. Acknowledgements are fenced by event ID + lock token.
- Failed deliveries are rescheduled with exponential backoff capped at one hour; successful acknowledgements mark events delivered.
- A later migration adds a unique monotonic `event_seq` and orders claimed rows by it.
- `SKIP LOCKED` permits parallel dispatchers to claim later events while an earlier event is leased. Thus delivery is not guaranteed to be globally serial under concurrency. The receiver's per-row revision guard and exact watermark proof are intended to preserve final row state and prevent declaring catch-up complete while any source event is missing. Strict per-row dispatch serialization is not asserted by this audit.

### Snapshot boundary and exact catch-up proof
- Candidate writer-barrier triggers take a shared transaction advisory lock for source writes. Snapshot/watermark operations take the matching exclusive lock, creating a committed boundary without serializing ordinary writers against one another.
- A consistent baseline snapshot records its start event sequence; a final high-water mark is captured separately.
- Source watermark status reports total/delivered/pending/leased/retry-wait counts. A bounded source manifest exposes exact event IDs and hashes.
- D1 receiver inventory alone is explicitly documented as necessary but insufficient. Authenticated manifest pages compare exact event sequence, event ID and event hash; a proof record is written only after the receiver inventory matches and the baseline is still active.
- These mechanisms are candidate code/migrations and have not been installed or rehearsed against the live school dataset.

## 3. Dispatcher and D1 receiver

- Candidate Cloudflare cron dispatcher calls the source Edge Function using a server-side shared secret. The cron is configured for every minute; dispatcher request timeout is 25 seconds.
- Candidate Supabase dispatcher validates its secret, claims up to 10 events, chunks under 220 KiB, signs payloads with HMAC-SHA256 and sends to the Worker. Receiver requests have a 15-second timeout.
- The Worker checks timestamp skew (±300 seconds), HMAC signature, source ID, authority epoch, schema version, event IDs, table allowlist, row IDs/revisions, payload size and sensitive keys.
- D1 ingest records the event journal and row mirror in a batch, uses unique event IDs/sequence, rejects conflicting replays, and applies only strictly newer row revisions. Delete events become tombstones, preventing stale updates from resurrecting deleted rows.
- The dispatcher acknowledges source events only after receiver acceptance and auth mirror completion. If a chunk fails, it requeues that chunk and unsent chunks through the source retry RPC.
- Cron errors are logged by the candidate scheduler; deployment-level alerting/operational monitoring has not been verified.

## 4. Standby change-feed endpoint (not a push subscription)
- Candidate Worker exposes authenticated `GET /realtime/changes?after=<cursor>`.
- It is unavailable unless D1 authority is `backup_active` and the baseline is complete; normal standby state returns 503.
- It reads up to 250 journal entries per page and returns only a cursor plus changed table names, not row contents. Teachers receive table invalidations only when row/class/participant scope permits; managers receive manager-visible table invalidations.
- Message deletions deliberately return a payload-free `sa_messages` invalidation to teachers so their inbox can refresh without exposing deleted message IDs or contents.
- The endpoint is polling/invalidation, not a WebSocket/Postgres Changes replacement. The PWA has no client integration or polling loop for it; the live app continues using Supabase Realtime on the primary.
- Candidate tests cover role/class filtering, message privacy, manager finance invalidation, cursor validation/pagination, real SQLite schema, HMAC ingest, exact replay, stale revisions, delete tombstones, authority fencing, watermark manifests and proof checks.

## 5. Gaps and risks before activation
1. The source outbox migrations and triggers are absent from live Supabase; the dispatcher Edge Function is not deployed. There is no live replication stream.
2. The candidate D1 school database remains unseeded/standby; no production baseline, live catch-up, or failover exercise has occurred.
3. The current PWA Realtime channel is still bound to primary Supabase. Candidate polling endpoint is not wired into the PWA; no automatic dashboard refresh from standby has been proven.
4. Existing Realtime publication, current PWA subscriptions, outbox allowlist and standby change-feed allowlist are different sets. Reconcile `teacher_entries` and `sa_weekly_schedules` explicitly before enabling any new stream.
5. The writer barrier adds an advisory transaction lock operation to writes on 21 tables. Its production latency/lock-wait impact must be measured under representative school load before applying migrations.
6. Concurrent dispatch uses `SKIP LOCKED`; per-row revision fencing and watermark proofs are present, but operational tests with multiple dispatchers, lease expiry, partial chunk delivery and prolonged outages are still required.
7. The source-side outbox is intended to contain school data. Retention, dead-letter handling, backlog limits, alerting, cleanup and safe operator replay/repair procedures need an explicit policy before production activation.

## 6. Stage 9 disposition
**Audit closed; deployment, PWA integration and operational acceptance BLOCKED.**

Acceptance gates before implementation can be called operational:
- review and approve the exact 21-table capture scope and resolve publication/PWA/outbox scope differences;
- review the writer-barrier performance impact;
- deploy source migrations and dispatcher only in a controlled, separately approved maintenance window;
- prove atomic source capture, multi-dispatcher leasing, retry/backoff, idempotent replay, tombstone ordering, exact watermark proof and recovery after outage on synthetic/staging data;
- verify alerting, outbox retention and dead-letter/replay operations;
- implement and test the PWA polling/subscription bridge without changing its existing primary Realtime behavior until an explicit failover design and rollback plan is approved;
- run full baseline + catch-up + failover + reverse-sync/failback acceptance with representative school data before any production traffic shift.

## 7. Safety boundary
All live Supabase operations in this stage were read-only catalog/migration/function-list queries. Repository inspection was limited to the candidate branch and the live `main/index.html` for subscription inventory. No migration, trigger, publication, function, secret, Worker, D1, R2, DNS, Pages deployment, PWA file, teacher session, or school record was changed. No baseline or data export was performed. No traffic was shifted.
