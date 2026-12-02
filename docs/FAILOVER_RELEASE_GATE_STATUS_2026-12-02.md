# School failover release-gate status — 2026-12-02

## Decision

**NOT READY FOR PRODUCTION / NOT READY FOR TEACHER TRAFFIC.** This document is a release-gate register, not a deployment authorization. The current Supabase-backed PWA remains the production system of record. The Cloudflare Worker/D1 path remains isolated.

## Verified baseline

- PR #214 is open, Draft, unmerged; base `main`, head `failover-hardening-20261201`.
- Latest reviewed head before this register: `582459043ae4d7b62d233a47535398b70cf5eac0`.
- The reviewed safety workflow run completed successfully: 35 tests passed, 0 failed; PWA/cache, student-photo cache, homework-scope and Worker safety checks passed.
- Supabase production catalog currently reports 27 public tables, 303 columns (from the prior detailed audit), 23 public functions, 37 RLS policies and three Storage buckets.
- The school D1 schema lab has matching table/column names for the 27 source tables, but this is not full PostgreSQL semantic parity. D1 lab has no school production records.
- The existing D1 logical backup/restore rehearsal passed for the isolated D1 metadata/schema state (39 tables, 19 indexes, 21 metadata rows). It is not a backup of Supabase school data or Storage objects.
- No production Pages deployment, live Worker deployment, production D1 schema/data change, Supabase write/policy change, or teacher traffic switch was performed.

## Release gates

| # | Gate | Current state | Required evidence to close |
|---|---|---|---|
| 1 | Preserve production and rollback boundary | PASS for this isolated work | Reconfirm main/Pages/production Worker/Supabase unchanged before every future release action |
| 2 | Full schema and data-model parity | OPEN | Compare all types, nullability, defaults, checks, unique constraints, indexes, FK actions, numeric precision, triggers and sequences; resolve `sa_parent_contacts`; exact money representation for `sa_finance.amount` |
| 3 | Identity and manager-controlled passwords | OPEN — critical | Secure enrolment/reset and manager workflow preserving manager ability to set and view assigned teacher passwords, teacher login, offline behavior, without exposing credential lists to teachers; never copy legacy plaintext passwords |
| 4 | REST/data gateway and authorization | OPEN — critical | Implement required PostgREST operations with strict table/column allowlists; server-derived identity; manager/teacher/class scope on every read and write; negative tests for cross-class and unauthenticated access |
| 5 | RPC, triggers, Edge Functions and Storage | OPEN | Contract and parity tests for all required functions/triggers, all three Edge Functions and all three buckets, including object lifecycle, privacy, MIME/size limits and authorization |
| 6 | Replication, offline queue and conflict safety | OPEN — critical | Durable cursor, idempotency, ordering, tombstones, conflict resolution, retry/replay, two-way failback, fencing/epoch to prevent split-brain; preserve queued writes through restart and network loss |
| 7 | End-to-end, device, performance and quota acceptance | OPEN | Synthetic full-school dataset round-trip; D1 integration tests (not only in-memory doubles); Android browser tests for offline restart/account switch/low quota; load, latency and Supabase/D1 cost measurements |
| 8 | Backup, restore, rollback and controlled cutover | PARTIAL / OPEN | Verified backup of every authoritative dataset and Storage object; restore into isolated target; rehearsal of failover/failback and rollback; manager sign-off and separately approved maintenance window |

## Critical security finding

The legacy PWA reads `sa_users` rows in the browser and compares teacher passwords client-side; password material is also involved in local/offline behavior. Production Supabase metadata indicates broad `anon` table privileges, permissive RLS policies and anonymous execution of security-definer functions. A blanket revoke or policy tightening now would likely break the current app. Do not change production grants/RLS until a compatible authenticated gateway and a tested staged migration exist.

The staged Worker authentication code is only an isolated foundation. It is not connected to the PWA, has no completed manager provisioning/credential-visibility workflow, and the data routes remain fail-closed rather than providing the full application API. Its PBKDF2/session tests do not establish end-to-end authentication compatibility.

## Scope and non-goals

- Keep the existing school URL and Supabase primary unchanged until explicit approval.
- Do not merge PR #214 or deploy any Worker as part of this audit.
- Do not import school records, teacher passwords, tokens or Storage objects into D1 during this phase.
- Do not replace manager-controlled teacher password behavior with teacher self-service-only passwords or hash-only display.
- Do not weaken existing polling/realtime behavior until sync regression tests and measured load evidence justify a change.
- Commercial infrastructure is out of scope.

## Remaining implementation sequence

1. Complete exact schema/function/trigger/storage contract inventory and resolve every unknown source object.
2. Design and test the identity migration while preserving manager password control/visibility, teacher sign-in and offline login.
3. Build the authenticated data gateway and full manager/teacher/class authorization matrix.
4. Implement RPC/trigger/Edge Function/Storage parity.
5. Implement replication, offline replay, conflict/tombstone handling, fencing and failback.
6. Run D1-backed integration and synthetic full-dataset round-trip tests.
7. Run real Android/PWA, security, performance, quota, backup/restore and rollback rehearsals.
8. Obtain explicit manager approval, then plan a separate controlled cutover. No automatic release follows from this document.

**Release rule:** Any open critical gate blocks teacher traffic and production cutover. Passing unit tests or a successful replication proof-of-concept does not waive these gates.
