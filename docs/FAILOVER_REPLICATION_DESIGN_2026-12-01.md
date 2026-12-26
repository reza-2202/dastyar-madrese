# Supabase → Cloudflare D1 replication design — 2026-12-01

## Status and safety boundary

Design only. This document authorizes no production database changes, no Worker deployment, no secret creation, no live data reads beyond the already completed catalog audit, and no teacher traffic change. Supabase project `ulaxykeiusmihfvuxnxy` remains the only production authority. The school D1 remains an empty warm-standby schema apart from its existing metadata/migrations. Commercial resources are out of scope.

## Executive decision

Do not implement periodic full-table polling, browser-side dual writes, or Supabase Realtime as the replication mechanism.

The preferred candidate for a D1 target is a **transactional outbox in Supabase + authenticated, idempotent delivery to a Cloudflare Worker + D1 inbox/change journal**. The outbox row must be committed in the same PostgreSQL transaction as the business-row mutation. Delivery is at-least-once; D1 applies each event idempotently and acknowledges only after a successful transaction. A scheduled reconciler retries pending events and detects cursor gaps. This is a candidate design, not yet approved or deployed.

A direct logical-WAL subscriber is not a practical direct path to D1: D1 is SQLite-compatible, not a PostgreSQL logical-replication subscriber. Supabase's documented managed external replication is currently private alpha and its listed managed destination is BigQuery; manual logical replication requires a compatible external consumer. Confirm actual project/plan capabilities before considering any CDC vendor or paid service.

## Evidence and implications

- Supabase's current Database Replication guide distinguishes logical replication/WAL from Realtime. It describes external replication as private alpha with BigQuery as the currently listed managed destination; manual replication is for systems that can consume PostgreSQL logical replication.
- Supabase Realtime/Postgres Changes is intended to broadcast updates to clients, not to guarantee a durable second database. It must not be treated as a backup/DR log.
- Supabase Database Webhooks support INSERT, UPDATE and DELETE and are implemented using asynchronous `pg_net` triggers. This is useful as a delivery notification, but a webhook alone is not a durable replication ledger unless failed delivery, retry, ordering, retention and gap recovery are explicitly handled.
- The current live app has 27 public application tables, 23 public functions, 37 RLS policies and three Storage buckets. A D1 schema compatibility lab exists, but the live D1 is not yet a complete behavioral replacement. The current Worker data endpoints intentionally return 501.
- Some app tables do not have a uniform trustworthy `updated_at`; hard deletes are not recoverable by timestamp polling. Therefore a generic timestamp cursor is insufficient.
- Supabase Free egress has recently exceeded its quota. Full scans and frequent polling are specifically rejected because they could increase egress and affect the live application.

## Candidate architecture

### A. Primary write path (normal mode)

1. The PWA continues to write only to Supabase. There is no client dual-write and no browser-to-D1 fallback while Supabase is healthy.
2. A database-side change-capture mechanism records an event in an outbox in the same transaction as each supported row mutation. The event contains:
   - globally unique `event_id`;
   - table name and stable row primary key;
   - operation (insert/update/delete);
   - full after-image for insert/update, and primary key + tombstone for delete;
   - source transaction/order metadata where available;
   - schema version, event timestamp, and source identity.
3. A server-side dispatcher sends outbox events to the school Worker over authenticated HTTPS. The secret is stored only as a Worker secret / server-side secret, never in the PWA or repository.
4. Worker validates signature/authentication, allowlisted table and schema version, then writes the event into a D1 inbox/journal and applies the row mutation in one D1 transaction. Unique `event_id` and per-row revision checks make retries safe.
5. The dispatcher marks an event delivered only after a durable Worker acknowledgement. Retry uses bounded exponential backoff; poison events are quarantined and alerted, never silently skipped.
6. A separate low-frequency reconciliation verifies sequence/cursor continuity and per-table counts/checksums using bounded key ranges. It must not repeatedly download entire tables.

### B. Delete, ordering and idempotency

- Every delete becomes a tombstone event; never infer deletes by absence from a later scan.
- Duplicate event delivery is expected and harmless due to a unique event ID.
- Per-row revisions (or a strictly ordered source cursor) prevent older events overwriting newer D1 state.
- Out-of-order events are held/retried until the missing predecessor arrives, or resolved by a documented source ordering rule.
- Schema changes require a versioned event contract and a compatibility gate before dispatch.
- A D1 apply transaction must atomically record the inbox receipt, mutate the row/tombstone, and advance the durable cursor.

### C. Failover and fencing

- D1 is read-only standby in normal operation.
- Promotion requires a deliberate operator action, an audit record, a monotonically increasing authority epoch, and a fencing mechanism that prevents Supabase and D1 accepting writes simultaneously.
- If the system cannot reliably fence the old writer (including already-issued client sessions and offline queues), it must remain read-only rather than risk split-brain.
- While D1 is promoted, every accepted write is journaled with event ID, epoch, row revision, origin and tombstone.
- Existing offline queues must be reauthenticated at replay time and must not replay stale Supabase writes after promotion.

### D. Failback

- Stop/fence D1 writes first; do not simply point clients back to Supabase.
- Export D1 journal events since the last confirmed Supabase cursor.
- Validate schema version, authorization, event ordering, duplicates and conflicts.
- Apply accepted changes to Supabase through a narrowly scoped server-side adapter in deterministic order, with idempotency keys and explicit conflict policy.
- Verify per-table row counts, stable-key coverage, checksums and tombstones.
- Only then advance the authority epoch and reopen Supabase writes.
- Conflicts require explicit resolution; no silent last-write-wins unless separately approved for each table.

## Options rejected or deferred

| Option | Decision | Reason |
|---|---|---|
| Full-table polling on a timer | Reject | High egress, expensive scans, no reliable hard-delete capture, weak ordering |
| Poll `updated_at` on all tables | Reject as generic design | Timestamp coverage is inconsistent; deletes disappear; clock/tie handling |
| Supabase Realtime as backup stream | Reject | Client broadcast semantics are not a durable, replayable DR log |
| Database Webhook alone | Defer | Async trigger notification is not sufficient without durable outbox, retry, ordering and gap recovery |
| Direct PostgreSQL logical replication to D1 | Reject | D1 is not a PostgreSQL logical replication subscriber |
| Managed Supabase external replication | Not currently viable without validation | Docs currently describe private alpha and BigQuery destination; D1 not listed |
| Browser dual-write | Reject | Partial failures and offline retries create split-brain and inconsistent success semantics |

## Staged implementation plan

### Stage 0 — design and source inventory (this document)
- Done: authority contract, schema inventory, D1 compatibility lab and logical D1 backup/restore rehearsal documented.
- CI for current safety branch passed on head `b6b85cb071467725f0bcda5504c3ac288aedd9ed`.

### Stage 1 — isolated synthetic proof of concept (next safe engineering step)
- Use only a separate synthetic PostgreSQL database/schema and isolated D1 test database, never the live school Supabase tables.
- Prove insert/update/delete outbox capture, duplicate delivery, out-of-order delivery, dispatcher retry, Worker authentication, D1 atomic apply and cursor recovery.
- Inject Worker downtime, network timeout, duplicate payloads, malformed payloads and schema-version mismatch.
- Demonstrate no event loss and exact final checksums after replay.
- Add CI tests and an operator-readable runbook.

### Stage 2 — live-project readiness review (requires separate explicit approval)
- Review the exact production DDL, RLS implications, pg_net availability/quotas, Supabase plan restrictions, secret handling, storage replication and egress estimates.
- Present a migration and rollback plan before any production trigger, table, function, webhook, secret or schedule is created.
- Do not use the app's primary Supabase project for experiments.

### Stage 3 — controlled production replication (requires separate explicit approval)
- Deploy behind disabled feature flags; initially no app traffic points to D1.
- Enable outbox for one low-risk table only after approval; compare counts/checksums and monitor lag/retries.
- Expand table-by-table only after each acceptance gate passes.

### Stage 4 — failover/failback rehearsal (requires separate explicit approval)
- Simulate primary outage with synthetic data; prove fencing, offline queue behavior, reverse reconciliation and rollback.
- No live teacher failover until every release gate passes.

## Acceptance criteria

- 100% of committed mutations in the synthetic source produce exactly one logical D1 effect despite duplicate delivery.
- No lost deletes; tombstones survive retries and reconciliation.
- Worker downtime does not lose events; dispatcher catches up from durable outbox cursor.
- No out-of-order overwrite; missing sequence/cursor is detected and blocks unsafe promotion.
- Replayed requests are idempotent.
- D1 inbox receipt, row mutation and cursor advance are atomic.
- Authentication secrets never enter the PWA, logs, Git history or client queue.
- Schema version mismatch fails closed and raises an actionable alert.
- Failover cannot proceed without fencing and explicit authority epoch.
- Failback completes with matching stable-key sets, counts and checksums, including deletes.
- Performance/egress impact is measured against agreed limits before production enablement.

## Outstanding blockers

1. No durable replication mechanism has been implemented.
2. No live Supabase schema/outbox change is authorized or present.
3. D1 schema and all PostgreSQL behavior are not yet fully equivalent.
4. Worker PostgREST, RPC, Storage and Edge Function compatibility is not implemented.
5. Auth enrolment/reset, role/class authorization, and offline queue reauthentication remain incomplete.
6. Storage object replication and restore are not covered by the D1 SQL backup.
7. Supabase plan-specific pg_net/webhook limits and actual ability to host an outbox/dispatcher must be verified before choosing implementation details.
8. The live app currently has no safe D1 write authority or tested failback path.

## References

- Supabase Database Replication: https://supabase.com/docs/guides/database/replication
- Supabase Database Webhooks: https://supabase.com/docs/guides/database/webhooks
- Supabase Realtime: https://supabase.com/docs/guides/realtime
- Cloudflare D1: https://developers.cloudflare.com/d1/
