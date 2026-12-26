# Teacher failover connection gate — 2026-12-02

## Decision

**DO NOT route teacher traffic to Cloudflare yet.** The current school Pages app and Supabase project remain the production system. This branch is preparation only. No Worker deployment, D1 mutation, Supabase write, Pages publication, or teacher cutover is authorized by this document.

## Read-only facts verified on 2026-12-02

- GitHub Pages origin: `https://reza-2202.github.io`.
- Production branch `main` was observed at `9b4c4245556b9208e72781065e318d716ec9e1e7`.
- Preparation branch: `school-efficiency-cache-20261202`; this branch contains the request-coalescing and attendance-download optimizations and their CI tests.
- Existing Worker `dastyar-school-sync-server` is deployed and bound to D1 `dastyar-school-db` (ID `250807c4-3b80-4b89-bf7e-429f400e3155`).
- Its deployed source currently exposes a health route, a synthetic-only `/api/test-records` route, and a migration journal route. It is not a Supabase-compatible school data API.
- The deployed Worker binding metadata currently shows only the D1 binding; it does not show the `MIGRATION_TOKEN` binding required by the staged migration routes.
- D1 contains the reconstructed school table structures, but the school/application tables are empty. In particular, `sa_students`, `sa_classes`, `sa_users`, and `teacher_entries` each contain zero rows.
- The D1 schema registry has 20 resource entries and every entry is disabled (`enabled=0`). Therefore no application table is currently approved for the Worker data API.
- The deployed Worker and the branch source are not the same release: the branch `cloudflare/worker/src/index.js` contains an isolated PBKDF2/session authentication foundation, but it does not implement the application REST, Storage, RPC, or Edge Function routes.
- The isolated replication-lab Worker is separate from the school sync Worker and its D1 database. Its HMAC event receiver is a proof of concept, not a complete school data mirror or teacher API.
- The latest successful CI run for the current preparation branch is run `46898478834` on commit `43d3093d67c2053de8eb4adffc5d0344f15ac4bb`.

## Why teacher connection is blocked

1. **No baseline:** D1 does not yet contain the school data required for teachers to read classes, students, schedules, attendance, homework, messages, and manager records during a Supabase outage.
2. **No complete gateway:** PostgREST-compatible filtering, ordering, pagination, insert/update/delete, upsert conflict behavior, and response/error semantics are not implemented.
3. **No authorization parity:** manager-only access, teacher class scope, account disablement, session expiry/revocation, and cross-class denial have not been proven against every read and write.
4. **Credential incompatibility:** the current app uses manager-controlled teacher passwords and legacy browser/offline login behavior. The staged PBKDF2 session model is not yet enrolled/provisioned from that workflow and must not silently replace it or expose password material.
5. **No feature parity:** required RPC functions, triggers, Storage buckets, Edge Functions, and Realtime/polling behavior are not all implemented.
6. **No safe replication/failback:** baseline snapshot, durable cursor, idempotency, ordering, tombstones, conflict resolution, write fencing, and replay back to Supabase are not proven end to end.
7. **No production integration test:** current unit tests and the replication proof of concept do not prove that the real PWA can work against D1 through an outage and return to Supabase without loss or duplicate writes.

## Mandatory connection policy

The PWA must keep the existing school URL and use Supabase as primary. The backup must remain dormant until an explicit, authenticated failover decision is made.

- Never treat HTTP 400, 401, or 403 as an outage. These indicate a request, credential, or authorization problem and must be surfaced, not bypassed.
- Do not switch on arbitrary 429 responses. Only a documented quota-exhaustion response may qualify; ordinary rate limiting must not silently move the school to D1.
- Network failures and genuine upstream 5xx failures may initiate a single health-checked backup transition, but only after D1 baseline readiness and backup API readiness are confirmed.
- A backup write must be durably acknowledged before the PWA reports it as saved.
- Every mutation needs a stable idempotency identity; deletes need tombstones; ordering and conflicting edits need deterministic rules.
- Once backup mode is entered, a fencing/epoch mechanism must prevent concurrent writes to both systems.
- Failback is not a URL flip. It must replay and verify all accepted backup mutations against Supabase, compare counts/checksums, then switch reads/writes to Supabase.
- If the backup is not healthy or its baseline is incomplete, the app must keep its existing offline queue/cache behavior and must not pretend the backup accepted data.

## Required work before enabling teacher traffic

1. Freeze the exact PWA API contract from live call sites and the source schema; resolve every referenced resource, including the unresolved `sa_parent_contacts` reference.
2. Finish semantic D1 parity: data types, numeric precision, JSON/array behavior, defaults, constraints, indexes, foreign-key actions, triggers, and date/time semantics.
3. Implement and integration-test the manager/teacher identity bridge while preserving manager-set/view password behavior and offline login compatibility.
4. Implement the allowlisted REST gateway with server-derived identity and manager/teacher/class authorization for every operation.
5. Implement required RPC/trigger/Edge Function/Storage behavior and the Realtime replacement/polling contract.
6. Build a verified baseline snapshot and incremental mirror without importing credentials or exposing student data in logs; test restore from backup.
7. Implement durable offline/failover writes, idempotent retries, tombstones, conflict handling, fencing, and failback replay.
8. Run synthetic full-school round-trip tests against the actual isolated D1 binding, then Android Chrome tests for teacher/manager sync, account switching, offline restart, quota limits, and performance.
9. Only after every gate passes, request a separate explicit authorization for Worker deployment and a controlled teacher pilot.

## Protected resources

Until separately authorized, do not modify:
- GitHub Pages production branch or published school URL;
- production Supabase data, policies, grants, functions, or Storage;
- deployed `dastyar-school-sync-server` or its D1 binding;
- deployed replication-lab or secondary Worker;
- teacher passwords, student records, uploaded files, or live sessions.

This gate is intentionally strict: the goal is a real online backup path, not a green health endpoint or a test-only API that appears connected.
