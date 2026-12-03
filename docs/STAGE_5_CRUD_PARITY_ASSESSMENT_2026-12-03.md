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
