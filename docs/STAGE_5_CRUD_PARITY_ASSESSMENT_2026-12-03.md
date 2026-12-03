# Stage 5 — CRUD parity assessment (2026-12-03)

## Decision

**Stage 5 remains OPEN.** The current repository does not yet have a safe, source-faithful CRUD implementation for the standby API. This report records the read-only assessment and the concrete blockers. It deliberately does not claim CRUD parity based on read-only GET tests.

## Safety boundary observed

- Work is limited to branch `school-failover-replication-core-20261202`.
- Supabase project `ulaxykeiusmihfvuxnxy` was inspected using read-only catalog/function-definition queries only.
- No Supabase data, schema, grants, RLS policies, functions, or triggers were changed.
- No D1 production database, Worker, Pages deployment, PWA URL, or teacher traffic was touched.
- No secrets, user credentials, school rows, or personal data were exported.

## Verified current implementation

- `/rest/v1/*` currently requires a valid standby session and rejects all non-GET methods with HTTP 501 `standby_mutation_api_not_enabled`.
- The existing PostgREST implementation is a read-only query path over `school_rows`; it checks the standby promotion/baseline gate and per-table registry before returning data.
- The parser and schema allowlist are validation contracts, not a write implementation.
- The generic replication receiver accepts source-originated insert/update/delete events and applies newer source revisions to the mirror. This is not equivalent to a standby-side user CRUD path and does not by itself provide a safe transactional failback write contract.
- The existing failback journal/orchestrator has claim/ack/complete mechanics, but that alone does not prove that every source-side mutation, constraint, trigger, and business rule is reproduced.

## Source catalog findings that block a blanket CRUD route

1. **RLS is not a safe authorization policy for standby writes.** All 25 `public.sa_*` source tables have RLS enabled, but the live catalog contains broad permissive policies (including policies with unconditional `USING (true)` / `WITH CHECK (true)`). Copying those policies or treating them as role authorization would expose cross-class and manager-only data. Standby authorization must remain an explicit server-side policy, not a copy of permissive source RLS.
2. **Business writes are not all direct table CRUD.** The live source exposes security-definer routines for achievements and birthday reminders. For example, achievement save validates student/class membership, teacher assignment, role, allowed kinds, idempotent IDs, and target teacher; review/hide/delete are manager-only. A generic INSERT/UPDATE/DELETE adapter would bypass these rules.
3. **A live database trigger changes related records.** `sa_student_guidance` has trigger `sa_student_guidance_homework_sync`; it creates/updates `sa_homework_tasks` and deactivates related tasks when homework is cleared. A D1 row write without equivalent atomic behavior would diverge.
4. **Sensitive/token tables are not generic CRUD resources.** Parent portal packages, shared inbox tokens/bootstrap, and student photo tokens are excluded from generic row replication. They must not be exposed through a generic table mutation route.
5. **The PWA allowlist contains a noncanonical table.** `sa_parent_contacts` is a D1-only legacy extension and is absent from the live Supabase catalog. It must not be treated as a canonical Supabase CRUD resource or sent through failback.
6. **Schema validity is not business-rule parity.** The Stage 3 manifest captures columns, defaults, constraints, and indexes, but CRUD also requires source-compatible defaults, null handling, unique-conflict behavior, FK actions, trigger side effects, role/ownership checks, and delete semantics for each table.

## Required closure work

Stage 5 can be closed only after the following are implemented and tested on the isolated branch:

- A per-table CRUD capability matrix derived from the live Supabase catalog and actual PWA usage; deny unknown, sensitive, and noncanonical resources by default.
- A typed payload codec for all 25 canonical source tables, including exact NUMERIC, booleans, JSONB, text arrays, defaults, nullability, and forbidden credential/token fields.
- Per-operation role/class/owner authorization for manager and teacher, including protected fields and row ownership transitions.
- Transactional D1 mutations that atomically update the mirror row, monotonically increasing row revision, and backup-to-primary change journal; duplicate retries must be idempotent.
- Source-equivalent constraints and trigger side effects, including the guidance-to-homework relationship, with rollback tests proving no partial writes.
- Conflict and stale-revision tests, unique/FK/CHECK rejection tests, delete/tombstone tests, and exact failback payload compatibility tests.
- CI coverage for all supported table/operation/role combinations and explicit negative tests for blocked operations.

## Current acceptance state

| Capability | State |
|---|---|
| Authenticated, scoped read path | Implemented behind promotion/baseline/registry gates |
| Insert | Disabled (501) |
| Update | Disabled (501) |
| Delete | Disabled (501) |
| Transactional standby write + journal | Not yet implemented/verified |
| Source trigger parity | Not yet implemented/verified |
| Full CRUD parity | **Not accepted** |
| `api_ready` | `false` |
| `teacher_traffic_enabled` | `false` |
| Supabase authority | Sole source of truth |

**Stage 5 status: OPEN — assessment complete; implementation and acceptance tests remain.**

This is an intentional fail-closed result. Do not enable mutation routes or promote D1 until the closure work above passes. Stages 6 (RPC parity) and 10 (failback) must remain coordinated with this work; no production cutover is implied.


## Additional implementation completed after the initial assessment

A strict, side-effect-free mutation contract validator was added:

- `cloudflare/worker/src/postgrest-mutation-contract.js`
- `cloudflare/worker/test/postgrest-mutation-contract.test.js`

It validates allowed table/column names against the canonical PWA schema, bounds payload size and record count, requires explicit string primary keys for inserts, requires filters for update/delete, blocks primary-key changes, rejects non-JSON content and unsupported methods, and explicitly blocks high-risk/noncanonical resources such as `sa_users`, `sa_documents`, `sa_messages`, `sa_student_guidance`, `sa_homework_tasks`, `sa_achievements`, `sa_finance`, and the D1-only `sa_parent_contacts`.

**Important:** this produces an inert validation plan with `accepted_for_execution=false`. It is not connected to the HTTP route and cannot write D1 rows. This is intentional until row-level write authorization, source constraints/triggers, and atomic backup-to-primary journaling are complete.

### CI evidence for this increment

At commit `dc0e02ecacc87c55b449bdcf98055dac652cd85a`:

- Standby Worker safety tests: 192 passed, 0 failed, 0 skipped.
- Schema/Worker contract workflow: 192 passed, 0 failed, 0 skipped; SQLite semantic DDL parity passed for 25 tables, 290 columns, 53 constraints and 49 indexes.
- PostgreSQL transactional-outbox workflow: run `47079933284` completed successfully; all isolated migration, transactional capture, snapshot fencing, access-denial and SQLite migration steps passed.

Stage 5 remains **OPEN**. No mutation route is enabled, and no production deployment or Supabase write occurred.


## Final verification for the current mutation-contract increment

- Update and delete plans now require a positive primary-key filter (`id=eq...` or a bounded `id=in.(...)` list); non-key filters cannot authorize a mass update/delete plan.
- Oversized primary-key lists are rejected.
- Final current-code CI at `15c304648b62a49a0d94dab1fb94b0c0ee7c7581`:
  - Standby Worker safety: run `47080255861` — success; 186 passed, 0 failed, 6 skipped (the six environment-dependent read API tests).
  - Worker/schema contract: run `47080255852` — success; 192 passed, 0 failed, 0 skipped; 25 tables, 290 columns, 53 constraints and 49 indexes passed semantic DDL parity; 4 additional migration tests passed.
  - PostgreSQL transactional outbox: run `47080255758` — success; all isolated PostgreSQL and SQLite migration/replication checks passed.
- The mutation validator remains deliberately inert and is not wired to the Worker HTTP route. These CI results validate the current safety contract, not end-to-end live CRUD.

**Final Stage 5 acceptance remains OPEN.** The missing acceptance items are execution-level CRUD parity, source-equivalent row/role/class authorization, trigger/foreign-key/unique/check behavior, and atomic write-plus-failback journal integration. No production or Supabase changes were made.

## Additional validator hardening (2026-12-03)

The inert mutation-plan validator now also measures the actual UTF-8 serialized request body (not only a caller-supplied Content-Length), rejects empty/oversized primary keys, and rejects duplicate primary keys inside a single insert batch. Added regression tests cover oversized serialized payloads, duplicate IDs, whitespace-only IDs, and IDs over 256 characters.

- Source commit: `1bc9b04905232bdd47c770ec79868ddafa67e17a`
- Test commit: `f1edb6b6194d1a499f6dd4c165d43be36dc487ee`
- Workflow runs for the latest commit were not yet returned by GitHub at the time of this update.

This remains validation-only hardening. It does not authorize or execute D1 writes and does not change the Stage 5 acceptance state: **OPEN**.

## Additional write-path defense-in-depth (2026-12-03)

Review of the existing isolated write modules found that the manager authorization fast path could reach resources whose source-side workflows are not implemented (including finance, classes, documents/storage, guidance/homework trigger tables, and feedback/message workflows). The durable writer also had a narrower independent denylist than the authorization layer.

The following changes were made on this experimental branch:

- Expanded the authorization-layer denylist so unsupported workflow resources are denied **before** the manager fast path.
- Expanded the durable D1 writer's own denylist independently; callers cannot bypass this check.
- Added regression tests proving managers cannot write those resources through either layer.
- Updated prior tests that expected unsupported document/homework operations to succeed; they now assert fail-closed behavior.
- The HTTP `/rest/v1/*` route remains unchanged and continues returning 501 for every non-GET method. No route was connected and no D1 writes can be initiated through the Worker.

Commits:
- Authorization denylist: `4e1519b3d7b5f2b7b3a8f4c535eacda6b36b63b0`
- Durable-writer denylist: `c45c4f5d8884287c87b7b6f4442acb4b9e55e746`
- Authorization regression tests: `2f890de23b2a2443f7fb74fd4905d106099bdd1b`
- Updated authorization/store tests: `716d44a77d4ce7a967edc4aba108563ab56296dd`, `585cba5284996fd6f92c9d51869aa51a179ba80a`

CI at code commit `585cba5284996fd6f92c9d51869aa51a179ba80a`:
- Worker contract: run `47086267147` — 195 passed, 0 failed; supplemental schema/migration checks 4 passed, 0 failed.
- Standby Worker safety: run `47086267233` — 189 passed, 0 failed, 6 environment-dependent tests skipped.
- PostgreSQL replication/outbox: run `47086267432` — success.

**Stage 5 remains OPEN.** This increment closes a manager authorization bypass and strengthens defense in depth, but it does not establish source-equivalent defaults, constraints, foreign-key behavior, triggers, or complete failback compatibility. The write modules remain intentionally disconnected from the HTTP route. No production deployment, Supabase write, real school data mutation, or teacher traffic change occurred.

## Final closure audit (2026-12-03)

A further code-level review was performed before considering Stage 5 closure. It found three release-blocking gaps that the passing unit suites do not cover:

1. **No HTTP execution path:** `cloudflare/worker/src/index.js` still returns HTTP 501 `standby_mutation_api_not_enabled` for every non-GET `/rest/v1/*` request. The parser, authorization module, and durable writer are not composed into a request handler. Therefore no end-to-end authenticated PostgREST CRUD operation exists.
2. **Retry idempotency is not implemented for client mutations:** `commitJournaledBackupMutation` generates a fresh random event ID on each call and has no caller-supplied idempotency key or durable replay-response lookup. Retrying the same logical PATCH/POST can create another revision/event. This fails the required exactly-once logical mutation acceptance test even though each individual D1 row+journal pair is atomic.
3. **Per-table source constraint/default parity is incomplete:** the generic JSON-row writer checks column names and payload size, but does not yet validate the live source table's SQL types, nullability, defaults, CHECK constraints, and FK semantics before committing a pending failback event. The primary failback function can reject such an event, so atomicity at D1 alone is not enough to claim safe CRUD parity.

Because of these gaps, connecting the writer to `/rest/v1/*` or declaring Stage 5 complete would be unsafe. The current 501 behavior and disconnected writer are intentionally retained. This audit does not change `main`, Supabase, deployed D1, Pages, or teacher traffic.

**Acceptance decision: Stage 5 remains OPEN. Stage 6 must not start.** Closure requires a durable idempotency contract and replay tests, a request handler with authenticated actor/scope wiring, and source-equivalent validation for every enabled table before end-to-end POST/PATCH/DELETE tests can pass.
## Idempotency hardening progress (2026-12-03)

Implemented a durable idempotency receipt for the un-routed standby mutation primitive:

- New additive D1 migration: `cloudflare/d1/migrations/0020_school_mutation_idempotency.sql`.
- New receipt key is scoped to the authenticated actor and requires a bounded 16–128 character caller key.
- The canonical request fingerprint binds actor, table, row ID, operation, payload, schema version, and conflict target.
- The original successful response is persisted in the same D1 batch as the row mutation and `backup_to_primary` journal event. A successful response is returned only when all three statements report one committed change.
- An exact retry returns the saved response and original event ID without creating another row revision or journal event. Reusing the same key with a different request returns HTTP-contract status 409.
- A concurrent unique-key race is resolved by reading the winning durable receipt; it is not acknowledged as a second write.
- Receipts have no automatic expiry. The client must generate a new UUID/key for every logical mutation. Cleanup/retention is intentionally not automated until a safe policy is agreed.

Tests added/updated:
- `cloudflare/worker/test/postgrest-write-store.test.js`: required key, atomic third receipt statement, exact replay, same-key/different-request rejection.
- `cloudflare/d1/test/test-mutation-idempotency-migration.py`: actor-scoped uniqueness, key constraints, request hash and JSON checks.
- CI workflow now runs the migration test.

Validation at code commit `09068c9ea659f68114bd4c2be85b9acb90eb52b1`:
- School failover worker safety run `47122894939`: 196 passed, 0 failed; supplemental migration checks 4 passed, 0 failed.
- Standby Worker safety run `47122894979`: success.
- PostgreSQL replication outbox run `47122894872`: success.

**Scope boundary:** this closes only the idempotency subtask. The writer is still not connected to the HTTP `/rest/v1/*` route; no source-faithful per-table constraint/default/FK/trigger validation has been completed; no real failback apply parity or end-to-end outage/recovery test has been demonstrated. Thus Stage 5 remains OPEN and Stage 6 remains blocked. No live Supabase, deployed D1, Pages, main branch, school URL, or teacher traffic was changed.

## Stage 5 implementation increment — authenticated single-row CRUD (2026-12-03)

The isolated branch now contains an HTTP execution path for single-row POST, PATCH, and DELETE requests at /rest/v1/*:

- cloudflare/worker/src/postgrest-mutation.js composes the mutation contract, authenticated actor, per-table authorization, source-row codec, and durable D1 writer.
- index.js routes authenticated REST mutations to that handler. Missing/invalid sessions and password-reset-required sessions remain rejected before the handler.
- cloudflare/worker/src/postgrest-source-validation.js validates source-derived primitive types, required/null fields, UUID/date/timestamp/JSON shapes, and known defaults for the supported subset.
- postgrest-write-authorization.js checks student-to-class references and class existence for both managers and teachers; teachers remain constrained to assigned classes and schedule ownership.
- postgrest-write-store.js commits the row, revision, reverse journal event, and durable idempotency receipt in one D1 batch. Source unique conflicts return 409.
- D1 migration 0021_school_supported_crud_unique_constraints.sql mirrors source uniqueness for attendance, competencies, and scores; migration 0022_enable_stage5_supported_crud_resources.sql enables only the reviewed subset after migrations are applied.
- The handler intentionally rejects multi-row mutations to avoid partial success. It never writes while the standby is not backup_active with a completed baseline.

### Enabled CRUD subset

sa_activities, sa_attendance, sa_class_homework, sa_competencies, sa_discipline, sa_evaluations, sa_scores, and sa_weekly_schedules.

All other resources remain disabled/blocked because their source-side RPC, trigger, storage, credential, manager workflow, or noncanonical-table parity is not complete.

### CI evidence

At branch commit 909a1d9f72773c72b5cbe57fddc8c019d52d751f:

- School failover Worker contract: run 47129678374 — 211 passed, 0 failed.
- Standby Worker safety: run 47129678401 — 205 passed, 0 failed, 6 environment-dependent tests skipped.
- PostgreSQL replication/outbox: run 47129678430 — success.
- Added SQLite tests verify the new unique-constraint and resource-registry migrations.

### Acceptance boundary

This closes the authenticated single-row CRUD execution path for the eight reviewed resources on the isolated branch. It does not close full Stage 5 for the school PWA as a whole: the live PWA still uses batch operations and many core workflows use blocked resources such as sa_students, sa_classes, sa_users, finance, documents, homework task/feedback, guidance, and messages. Those require their own source-equivalent behavior and tests before the complete school app can fail over safely.

No D1 production migration was applied, no Worker was deployed, no Supabase data/schema was changed, no main/Pages file was changed, and no teacher traffic was enabled. api_ready and teacher_traffic_enabled remain false until baseline, storage, reverse-sync, and full application compatibility gates pass.


## Latest Stage 5 branch update — 2026-12-03

The implementation has since expanded beyond the initial eight-table increment. The current isolated branch supports bounded, replayable single- and multi-row CRUD for 13 source relations: classes, students (insert/update only), finance, activities, attendance, class homework, both homework-feedback tables, competencies, discipline, evaluations, scores, and weekly schedules.

The Worker now enforces the source-reviewed primitive types/defaults/nullability/checks and the mirrored unique keys for attendance, competencies, scores, student codes, and weekly schedule class-owner. It enforces class/student references and delete restrictions, manager-only class/student lifecycle, teacher-pending/manager-approval finance workflow, teacher attribution/approval-field controls, feedback status/FK rules, and deterministic per-row idempotency/journal writes for bounded batch operations.

Student DELETE remains deliberately disabled until the PWA's award-certificate Edge Function cleanup action is reproduced. Other blocked dependencies remain: guidance/homework task trigger parity, achievements RPCs, documents/Storage, messages/read-state behavior, and auth-managed user lifecycle.

The current implementation is still **not production-ready**: a bounded batch is replay-safe per row but not one all-or-nothing transaction; full PWA end-to-end testing against the actual reverse-sync/failback apply path and storage/edge/RPC compatibility remain required. No production D1 migration, Worker deployment, Supabase mutation, main-branch change, or live Pages change has been performed.


## Latest bounded homework completion increment

The enabled set now contains fourteen resources (forty of forty-two possible CRUD operations). `sa_homework_tasks` is partial: classwide task upsert and classwide source-ID updates are enabled; direct DELETE remains denied because the PWA archives/restores tasks by updating `active`. Existing guidance-generated task rows may receive only completion/archive-field updates (`active`, `completed_at`, `completed_by`, `completed_role`, `updated_at`); guidance task creation, content changes, and `sa_student_guidance` writes remain blocked until the source trigger is reproduced. `sa_students` is also partial: manager insert/update are enabled; delete awaits award cleanup parity.


## Reverse-apply acceptance test expanded (2026-12-03)

The isolated PostgreSQL failback fixture now replays 41 synthetic backup-originated events through the actual `sa_replication_apply_backup_batch` function: insert/update/delete for the twelve full-CRUD relations, insert/update for the two partial relations, and the existing protected `sa_users` update. It verifies final row states, physical delete application, exact-event idempotent replay, preservation of the primary legacy password, and the final authority-epoch handoff. Run 47137703371 completed successfully.

At branch commit `555285725b9af641a232a6bd37db701ab3a02263`, the Worker contract suite passed 239/239, the four migration assertions passed 4/4, the standby Worker safety suite passed, and the PostgreSQL failback/outbox suite passed. This is isolated CI evidence only; it is not a production failover rehearsal against the live school data.


## Final verification snapshot for this branch head

Branch head `b0e7a02b1609144213da9cb6e3835f39e60b39e2`:
- Worker contract/safety: run 47137993769 — 240 passed, 0 failed.
- D1 migration assertions: 4 passed, 0 failed (same Worker workflow).
- PostgreSQL outbox + 41-event failback apply: run 47137993761 — success.
- Standby Worker safety: run 47137703384 — success.

Student `photo_path` changes remain denied while Storage failover is not ready. The Worker health endpoint deliberately continues to report `api_ready=false` and `teacher_traffic_enabled=false` because full RPC/Edge Function/Storage/realtime/resource coverage and a live baseline/reverse-sync rehearsal have not passed.
