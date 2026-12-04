# Stage 5 — PWA CRUD and query compatibility audit (2026-12-04)

## Decision

**Stage 5 candidate CRUD/query implementation and safety verification: CLOSED / PASS for the reviewed subset. Full PWA failover acceptance: NOT READY.**

The candidate branch now has an explicit, runtime-enforced CRUD capability matrix, source-shaped validation, class/owner authorization, idempotent journaled writes, source unique indexes, and tests for the PostgREST subset actually used by the current PWA. The standby is still not integrated into the live PWA and remains disabled for real teacher/manager traffic.

All work was committed only to `school-failover-release-candidate-20261204`. No production schema, data, Worker, D1, Pages, or traffic was changed.

## Live PWA usage audit

The unchanged `main/index.html` was scanned at blob SHA `99ac638f11e4374c8ea9a0fbdbc8ead34cd14b70`. It uses 19 direct PWA table resources (plus Storage bucket access). The observed query/mutation methods include:

- Reads: `select`, `eq`, `in`, `order`, `limit`, `range`, `single`, `maybeSingle`.
- Mutations: `insert`, `upsert`, `update`, `delete`.
- The current PWA scan did not find `.or()`, `.not()`, nested relation selects, or count/head query usage.

The candidate adapter implements the scalar filter set `eq/neq/gt/gte/lt/lte/like/ilike/is/in`, simple ordering, bounded limit/offset/range, single/maybeSingle, and the four mutation methods. Unsupported query syntax is rejected rather than guessed. RPC, Storage, Edge Functions, and Realtime are separate compatibility work items and remain closed.

## CRUD capability matrix

The candidate exposes **13 of the 19 PWA resources** for the reviewed generic CRUD subset:

| Resource | Insert | Update | Delete |
|---|---:|---:|---:|
| sa_classes | yes | yes | yes |
| sa_students | yes | yes | blocked |
| sa_homework_tasks | yes | yes | blocked |
| sa_activities | yes | yes | yes |
| sa_attendance | yes | yes | yes |
| sa_class_homework | yes | yes | yes |
| sa_class_homework_feedback | yes | yes | yes |
| sa_competencies | yes | yes | yes |
| sa_discipline | yes | yes | yes |
| sa_evaluations | yes | yes | yes |
| sa_homework_feedback | yes | yes | yes |
| sa_scores | yes | yes | yes |
| sa_weekly_schedules | yes | yes | yes |

That is **37 enabled operations** (13 resources × 3 operations, minus the two blocked delete workflows). The runtime mutation handler now enforces this matrix; it is not merely documentation.

The following PWA resources remain disabled:
- `sa_finance`: PostgreSQL `numeric` versus D1 integer/REAL precision contract remains unresolved from Stage 3. Even manager writes are rejected until an exact, approved conversion rule exists.
- `sa_documents`: Storage object and metadata parity is incomplete.
- `sa_messages`: message visibility/read-state and workflow parity is incomplete.
- `sa_student_guidance`: source trigger behavior is not yet reproduced.
- `sa_users`: identity/password lifecycle belongs to the dedicated auth mirror, not generic CRUD.
- `sa_parent_contacts`: absent from the live Supabase source. It remains local-only and is now blocked from the standby read parser as well as writes.

Sensitive source-only token/bootstrap/portal resources and achievements RPC workflows remain outside generic CRUD.

## Candidate fixes made in Stage 5

1. **Default primary-key upsert fixed.** The current PWA frequently calls `upsert(row)` without an explicit `onConflict`. The candidate handler previously rejected these calls. It now honors the Supabase default primary-key conflict behavior, loads/merges an existing row, and keeps deterministic IDs and journal idempotency. The two explicitly used alternate conflict targets remain `guidance_id` for classwide homework tasks and `class_id,owner` for weekly schedules.
2. **Existing-row authorization strengthened.** Primary-key upsert now passes the existing row ID into authorization. Teachers must already own the current row's class; a teacher cannot take over an out-of-scope row by changing its payload to a class they teach. Existing-row class/student reassignment is denied for teachers.
3. **Capability matrix enforced at the HTTP write boundary.** Disabled operations now fail closed before any write. Finance is deliberately excluded until its numeric precision contract is accepted.
4. **Parent contacts read route closed.** A parser ordering issue meant a PWA-listed but noncanonical table could pass the allowlist branch. Blocked resources are now rejected before allowlist lookup.
5. **Registry migration corrected.** Candidate migration `0022_school_enable_stage5_supported_crud_resources.sql` enables only the 13 accepted resources; finance is omitted. The migration remains un-applied to the school D1 database.

## Source constraint and write-safety evidence

- D1 migration `0015_school_pwa_alternate_conflict_targets.sql` defines the two PWA alternate unique keys.
- D1 migration `0021_school_supported_crud_unique_constraints.sql` mirrors the live unique constraints for attendance (student/class/date), students (code), scores (student/subject), competencies (student/name), homework task guidance IDs, and weekly schedules (class/owner).
- The backend CI executed these migrations in SQLite and verified the unique-constraint migration and Stage 5 resource registry.
- Writes still require authenticated Worker sessions, role/class authorization, source-type/nullability/check validation, reference checks, active backup authority, a completed baseline, atomic row+journal+idempotency commit, and replay protection.
- Student deletion remains blocked pending award-certificate cleanup parity. Homework task deletion remains blocked; the supported path is the explicit archive/update workflow.

## CI evidence

All three workflows completed successfully on candidate commit `7d760140362f885c546afc657243fff9238fde43`:

- School failover backend safety tests — run `47334290003`: success. This includes the live-PWA-shell unchanged check, schema/codecs, unique-constraint migration, Stage 5 resource registry, Worker contracts, replication dispatcher, and Supabase function type/tests.
- Standby Worker safety tests — run `47334289932`: success; **301 tests passed, 0 failed**.
- School replication outbox PostgreSQL tests — run `47334289931`: success.

## Remaining acceptance blockers

1. The adapter is not wired into the live `index.html`; no existing PWA login, session restore, offline queue, or Supabase client has been redirected.
2. The actual school D1 registry and auth mirror remain disabled/empty; the Stage 5 registry migration has not been applied to school D1.
3. No real PWA session, teacher, or manager has been used against the standby. Tests use synthetic users and isolated D1/SQLite fixtures.
4. Finance, Storage, messages, guidance trigger, auth identity, RPC, Edge Functions, and Realtime remain incomplete/blocked.
5. Baseline import, reverse replication, conflict resolution, failback, and the full same-link outage/recovery exercise remain for later stages.

## Safety state

- `main`, `index.html`, `sw.js`, GitHub Pages and the live school URL are unchanged.
- Supabase primary schema, records, policies and migrations are unchanged.
- Production Cloudflare Worker and D1 are unchanged; no migration was applied to the school D1.
- No credentials or live school records were copied.
- No deploy, merge, DNS change, API enablement, baseline import, or traffic shift occurred.
- PR #221 remains open and Draft.

## Closure

**Stage 5 candidate CRUD/query subset: CLOSED / PASS with 13 resources and 37 operations.**

**Full failover CRUD acceptance: NOT READY** until the existing PWA is integrated and exercised end-to-end against a verified baseline, and all blocked services are resolved.
