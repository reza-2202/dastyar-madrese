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


## Verification refresh — 2026-12-02 16:21 local time

The register was refreshed against the current branch head and live metadata after the initial draft was committed.

- Current PR head: `49e9059ccc3f37df3b90531ec1e4ccbb9c072987`; PR #214 remains open, Draft, unmerged, and targets `main`.
- Latest push CI run for that exact head: run #247 (`46884959023`), completed successfully. The matching pull-request run #248 (`46884969582`) also completed successfully.
- The worker-contract job passed all steps: `node --check sw.js`, PWA/cache guardrails, student-photo cache guardrails, homework query-scope tests, and Worker tests. Worker suite result: **35 passed, 0 failed**. The Node.js 20 deprecation notice from GitHub Actions is a warning, not a test failure.
- Fresh Supabase metadata read: 27 public tables, 303 columns; 29 recorded migrations; three active Edge Functions (`teacher-shared-inbox`, `award-certificate`, `student-photos`). Their current metadata reports `verify_jwt=false`; each function's own authentication/authorization contract must therefore be explicitly verified before parity or cutover. No function code or school rows were changed/read in this refresh.
- The branch's direct comparison established all 27 table names, all 303 column names and all primary keys match in the isolated D1 schema lab. This does **not** close semantic parity: PostgreSQL `NUMERIC` versus D1 `REAL` for `sa_finance.amount`, JSONB/array behavior, defaults, constraints, indexes, timestamp/date behavior and function/trigger semantics still need exact conversion and runtime evidence. `sa_parent_contacts` remains referenced by the PWA but absent from the source public catalog.
- The existing D1 logical backup/restore test covers only the existing D1 schema and its 21 metadata/control rows. It is not a Supabase school-data or Storage backup and cannot support a real school cutover.

### Current gate count

There are **8 major release gates** in this register:
- **1 PASS (isolation boundary for the work performed)** — no production deployment, merge, teacher traffic switch, Supabase write/policy change or production D1 change.
- **2 PARTIAL / OPEN** — schema parity and backup/restore. Table/column/PK matching and the isolated D1 logical restore rehearsal are proven, but full semantics and authoritative school-data/Storage recovery are not.
- **5 OPEN** — identity/manager-controlled password compatibility; authenticated REST gateway and role/class authorization; RPC/triggers/Edge Functions/Storage; durable two-way replication/offline/conflict/failback; end-to-end device/performance/quota acceptance.

This is a count of **major release gates**, not a claim that only eight coding tasks remain. Each gate contains multiple implementation and acceptance tasks. A realistic task-level count can only be fixed after the API/RPC/Storage contracts and identity design are decomposed and estimated.

### Explicitly preserved authentication requirement

The target design must retain the existing manager workflow: the manager can assign/change and view each teacher's assigned password; teachers continue to sign in using that manager-assigned credential; offline operation must have a tested compatible path. A one-way password hash alone cannot satisfy manager-visible password retrieval. Do not silently replace this with teacher self-service-only passwords, do not copy existing plaintext passwords, and do not connect the current PWA to the staged Worker until a secure design satisfying this requirement has been implemented and tested with synthetic accounts.

### Next engineering order

1. Finish a source-to-target semantic schema matrix and resolve the `sa_parent_contacts` mismatch and exact financial decimal representation.
2. Specify manager/teacher identity, credential visibility/recovery, offline login and session lifecycle; test only synthetic users.
3. Implement and test a deny-by-default authenticated table gateway and a complete manager/teacher/class authorization matrix.
4. Implement exact RPC, trigger, Edge Function, Storage and Realtime contracts.
5. Complete durable outbox/inbox replication, ordering, idempotency, tombstones, conflict resolution, replay, failback and split-brain fencing.
6. Run D1-backed integration and full synthetic dataset round-trip tests.
7. Perform Android/PWA offline restart, account switching, low-quota, load/latency, security, cost and backup/rollback rehearsals.
8. Obtain separate explicit approval for any production cutover.

**No production action is authorized by this refresh. Keep PR #214 Draft and unmerged; do not deploy the staged Worker.**


## Additional engineering work completed in this continuation

- Added `docs/SUPABASE_D1_CONTRACT_INVENTORY_2026-12-02.md`: read-only inventory of 44 declared non-CHECK constraints, 52 source indexes, 23 public functions (21 SECURITY DEFINER), the homework trigger and all three Storage bucket contracts.
- Added `docs/SUPABASE_SECURITY_GRANTS_RLS_AUDIT_2026-12-02.md`: read-only confirmation of 121 anon table privilege entries across 20 tables, 37 RLS policies and 33 anon/authenticated function EXECUTE grants. Production permissions remain unchanged.
- Added a LAB ONLY D1 trigger implementation at `cloudflare/d1/lab/003_homework_guidance_sync_triggers.sql` and proof at `docs/D1_HOMEWORK_TRIGGER_LAB_PROOF_2026-12-02.md`.
- Applied the two homework synchronization triggers only to the isolated D1 schema lab. Synthetic insert/update/Tehran due-date/completion-preservation/deactivation checks passed, and both synthetic rows were removed. The lab was re-read afterward: both triggers exist and both related tables contain zero rows.
- The lab trigger test closed one narrow subtask only. It does not close the overall trigger/function parity gate.

## Current exact status after this continuation

At the time this subsection was first written, the head was `fba3a333b44612af27e32f825a51696274656c57`; subsequent report-link commits advanced the branch again. Check the PR head and Actions runs for the exact latest SHA before relying on CI status. The Worker/PWA code was not changed in this continuation.

Additional hard blockers now explicitly documented:
- 21 SECURITY DEFINER functions require per-function review; 33 EXECUTE grants are exposed to anon/authenticated.
- 121 anon table privilege entries and 37 policies include broad permissive access.
- The current Worker still fails closed with 501 for REST, Storage, RPC and Functions routes.
- The source homework trigger is now represented and synthetically exercised in D1 lab, but the other 22 functions and other source behaviors remain unimplemented/unverified.
- Three Storage bucket contracts are inventoried; none is yet implemented by the Worker.

No production grants, RLS policies, Supabase schema/data, Pages deployment, production Worker, or production D1 were changed. PR #214 remains Draft and unmerged.


## Verification refresh — latest isolated branch head

- Branch head after the review additions: `4325105f8ab086bbfde3734d10a544f52f3d8a6b`.
- PR #214 remains open, Draft, unmerged; it now has no commits behind `main` and GitHub reports it mergeable. This is repository mergeability only, not production readiness.
- The one new `main` commit was incorporated into the isolated branch using a merge commit after verifying that its only changed workflow file had the exact same blob on both branches. No application file or production branch was changed.
- Latest push CI run #269 (`46887800801`) and matching PR run #270 (`46887814923`) both completed successfully on the exact latest head. All workflow steps passed: Service Worker syntax, PWA/cache guardrails, student-photo cache guardrails, homework query-scope tests, and Worker safety tests. Worker test suite: **35 passed, 0 failed**.
- Added `docs/SUPABASE_EDGE_FUNCTION_SECURITY_REVIEW_2026-12-02.md`, based on read-only review of all three active Edge Function sources and selected SECURITY DEFINER RPC definitions/grants.
- The review identified high-priority compatibility/security work: fail-open role branches in list actions for unexpected roles in `student-photos` and `teacher-shared-inbox`; multipart/JSON body parsing before an overall streaming size cap; unbounded concurrent signed-URL creation for photo listing; MIME/extension/content-signature validation gaps; legacy plaintext password authentication and raw student-photo token storage; and bootstrap lifecycle hardening.
- Function/RPC grants were checked individually: `issue_sa_student_photo_token` is executable by anon/authenticated and stores a raw generated token after comparing the legacy plaintext password; `sa_achievements_auth`, `consume_sa_shared_inbox_bootstrap`, and `rotate_sa_shared_inbox_teacher_token` are limited to postgres/service_role. No grants, functions, token rows, policies, Storage objects, or production schema were changed.
- Corrected the D1 contract inventory to reflect that the two homework synchronization triggers are now present and synthetically tested in the isolated D1 schema lab; the earlier statement that they were absent is superseded.

These passing CI runs validate the isolated code and static/source guardrails only. They do not prove D1-backed end-to-end integration, live Edge Function hardening, full schema semantics, production authorization, Storage parity, Android offline behavior, or a safe failover cutover. All release blockers remain in force; keep PR #214 Draft and do not deploy or merge.


## Exact finance amount follow-up — 2026-12-02

- Fresh structural comparison: all 27 Supabase source table names and all 303 source column names are present in the D1 schema lab; column-level nullability and primary-key flags matched. The remaining known affinity mismatch `sa_finance.amount` has now been corrected in the isolated lab.
- Source finance amount is PostgreSQL NUMERIC; the current UI labels the field Toman and uses whole-number step=1. A read-only aggregate found 44 source rows and zero fractional amounts; no individual finance rows were selected or copied.
- Added lab migration `cloudflare/d1/lab/004_finance_integer_toman.sql`: amount is INTEGER with positive-integer CHECK; copy fails closed if any legacy fractional value exists.
- Applied only to D1 schema lab. Synthetic whole amount stored as SQLite integer and exact addition verified; fractional and zero values rejected; synthetic row cleaned and final lab finance count is zero.
- Added Worker `parseTomanAmount()` validator and tests. The last completed Worker CI run (#278, run ID `46889000859`) passed all workflow steps with 37 tests, 0 failures. A later documentation-only commit has a new CI run pending verification.
- Defaults audit: source has 85 columns with explicit defaults; 52 corresponding D1 columns lack a default. These must be handled in a reviewed schema/gateway implementation. Full CHECK/FK/index semantic parity remains open.

This closes only the isolated finance storage-affinity issue. The Worker still has no finance REST route, so the helper is not yet wired into live traffic. No Supabase, Pages, school Worker or production D1 resource was changed.


## Latest consolidated verification — 2026-12-02

- Latest branch head at this update: `d3e350d41d792eb3ad881717dee1c978dc161a65`.
- PR #214 remains open, Draft, unmerged; no production deployment or main-branch change.
- CI on this exact head: push run #286 (`46889340109`) and PR run #287 (`46889350997`) both completed successfully. The Worker test suite reports **37 passed, 0 failed**; PWA/cache/photo/homework guardrails and Service Worker syntax checks also passed.
- Finance lab correction: D1 `sa_finance.amount` is now positive INTEGER, not REAL; fractional and zero synthetic values are rejected, integer arithmetic is exact, and the test row was cleaned up.
- D1 schema semantic audit: 27/27 source tables and 303/303 source columns exist in the lab; column-level nullability and primary-key flags matched. Six source foreign keys have six D1 counterparts; the auth reference intentionally points to `school_auth_users` instead of Supabase `auth.users`.
- Defaults remain a real gap: 85 source columns have explicit defaults, while 52 corresponding D1 columns have no default. CHECK constraints and index semantics are not yet proven equivalent.
- Edge Function/RPC review remains open; no production security configuration or function was changed.

This update does not close the overall failover gates. Keep PR #214 Draft and do not merge/deploy or route teacher traffic to the Worker.


## Type/default parity refresh — 2026-12-02

A focused live-catalog/D1 comparison found and corrected one concrete source-default mismatch:
- Supabase `sa_weekly_schedules.slots` is JSONB with default `{}`; the PWA writes an object keyed by weekday/period.
- The previous D1 lab default was `[]`. A lab-only rebuild changed it to `{}`, and the reproducible D1 schema baseline was corrected.
- Synthetic insert-with-omitted-slots, JSON object type validation, weekday/period update/read, and cleanup all passed; residual synthetic row count is zero.
- The source `sa_teacher_parent_link_permission.id` is boolean with `CHECK(id=true)`; D1 uses the equivalent singleton integer `1` with `CHECK(id=1)`. The future API must serialize these flags as JSON booleans.
- JSONB and text-array fields remain TEXT-encoded in D1 and require a tested API boundary that restores JSON object/array types. Timestamp parsing and ordering, UUID validation, 64-bit integer safety, and expression-level default parity remain open.

Detailed evidence: `docs/D1_TYPE_DEFAULT_COMPATIBILITY_AUDIT_2026-12-02.md`.
The correction is confined to the isolated D1 lab. It does not change the production Supabase schema or live app. Gate 2 remains PARTIAL / OPEN; the Worker REST routes remain 501 and no teacher traffic is authorized.
