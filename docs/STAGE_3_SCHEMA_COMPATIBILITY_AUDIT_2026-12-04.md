# Stage 3 — PostgreSQL/D1 schema and data-model compatibility audit (2026-12-04)

## Decision

**Audit work completed; compatibility acceptance is BLOCKED.** The source database contains live schema/data facts that are not safe to treat as fully equivalent to the standby schema. Stage 3 is therefore not marked PASS and the failover candidate must remain disabled. This report closes the read-only audit task, not the underlying schema-parity release gate.

All Supabase inspection was read-only. No SQL writes, migrations, DDL/DML, data export/import, Worker changes, D1 changes, deployments, or traffic changes were performed.

## Sources inspected

- Supabase project `dastyar-moallem-school`, project ref `ulaxykeiusmihfvuxnxy`, PostgreSQL 17.11.0.003.
- Live Supabase public table inventory with verbose column, nullability, default, primary-key and foreign-key metadata.
- Live Supabase migration inventory.
- Read-only PostgreSQL catalog queries for numeric/score columns and non-internal triggers.
- Candidate branch `school-failover-release-candidate-20261204`, including `cloudflare/d1/migrations/0001_school_failover_bootstrap.sql`, `0011_school_parent_contacts_exact_pwa_shape.sql`, the D1 lab schema snapshot/parity SQL, `cloudflare/worker/src/live-api-schema.js`, `live-api-contract.js`, and `pg-compat.js`.

## Live source inventory

The live Supabase `public` schema contains **27 tables**. Relevant row counts at audit time:

| Table | Rows |
|---|---:|
| sa_users | 13 |
| sa_classes | 12 |
| sa_students | 284 |
| sa_attendance | 5,391 |
| sa_scores | 287 |
| sa_activities | 473 |
| sa_evaluations | 772 |
| sa_documents | 117 |
| sa_discipline | 49 |
| sa_finance | 44 |
| sa_achievements | 11 |
| sa_student_guidance | 2 |
| sa_homework_tasks | 45 |
| sa_homework_feedback | 8 |
| sa_class_homework | 2 |
| sa_class_homework_feedback | 6 |

The counts are an audit-time snapshot only; they are not a baseline and were not copied to D1.

The live source also has `profiles` and `teacher_entries`, plus security-sensitive support tables including shared-inbox tokens/files, student-photo tokens, and parent-portal state. These must not be blindly exposed through generic PWA CRUD.

## Findings and disposition

### 1. `sa_parent_contacts` — source relation absent (BLOCKER)

- The live Supabase public table inventory does **not** contain `sa_parent_contacts`.
- The candidate PWA API metadata contract lists it as a resource.
- D1 migration `0011_school_parent_contacts_exact_pwa_shape.sql` creates a typed D1-only table and explicitly records that the source relation is absent and failback mapping is unresolved.
- Therefore it is not safe to enable replication/failback for this resource. Keep it disabled and treat it as D1-local/unsupported for source replication until the product owner decides whether it should remain local-only or be introduced through a separately approved Supabase migration.
- No production migration is proposed or applied here.

### 2. `sa_finance.amount` — numeric precision contract unresolved (BLOCKER)

- PostgreSQL source type is `numeric` with `amount > 0`.
- The committed D1 lab parity snapshot models it as SQLite `REAL`; a separate lab-only experiment `cloudflare/d1/lab/004_finance_integer_toman.sql` rebuilds it as checked `INTEGER`.
- Read-only source aggregate: 44 rows, 0 fractional values at audit time, minimum 50,000 and maximum 1,700,000.
- The current integral values do not prove future writes are always integral. SQLite REAL is floating point; INTEGER is exact only if every accepted amount is integral and in range. Do not select either representation silently.
- Required before acceptance: define the Toman unit and allowed range at the API boundary, reject non-integral/out-of-range values if whole Toman is the formal rule, then test exact round-trip values and failback against an isolated fixture. The integer experiment remains lab-only.

### 3. Trigger behavior — missing verified D1 parity (BLOCKER)

Live PostgreSQL has one non-internal trigger in `public`:

`sa_student_guidance_homework_sync AFTER INSERT OR UPDATE ON sa_student_guidance EXECUTE FUNCTION sa_sync_homework_task_from_guidance()`.

This side effect synchronizes guidance changes into `sa_homework_tasks`. The existence of the source trigger is verified; equivalent behavior on the school standby Worker/D1 path and during reverse sync has not been demonstrated by the inspected production D1 migrations. A lab SQL trigger file exists, but lab-only presence is not proof that the school standby database applies it.

Required before acceptance: implement or explicitly orchestrate equivalent atomic behavior in the supported D1 write path, then run isolated insert/update/idempotency/failback tests. Do not enable this table until that passes.

### 4. JSONB, arrays, dates and timestamps — explicit conversion contract required

- PostgreSQL `jsonb` columns are represented as JSON text in SQLite/D1; JSON validity alone does not guarantee equivalent array/object semantics or ordering assumptions.
- PostgreSQL `text[]` fields such as `sa_users.class_ids` and token class scopes require validated string-array encoding, not arbitrary JSON.
- `sa_homework_tasks.due_date` is PostgreSQL `date`; it must remain a calendar date, not be shifted by timezone conversion.
- PostgreSQL `timestamptz` values need timezone-aware serialization. The candidate `pg-compat.js` validates RFC3339 timestamps and preserves original precision/offset; these rules need full table-by-table path coverage before enabling all resources.
- Candidate adapter helper tests are useful but do not alone prove every endpoint and replication path uses the conversion contract.

### 5. Authentication and sensitive columns

- `sa_users.password` exists in the source schema but is explicitly excluded from the generic PWA API contract.
- The candidate D1 design uses a separate password-hash/salt auth mirror and a compatibility placeholder; it must never replicate or expose the source plaintext password column through generic CRUD.
- Security-sensitive token/bootstrap tables and `profiles`/auth relationships require dedicated authorization and lifecycle mapping, not generic row replication.

### 6. Numeric score columns

Source `sa_scores.score`, `sa_activities.score`, and `sa_evaluations.score` are PostgreSQL `double precision`. SQLite `REAL` is the closest storage representation, but JSON serialization and JavaScript number handling must be covered by finite-number, null, and round-trip tests. Do not coerce them to integer or text without an explicit contract.

## Acceptance matrix

| Criterion | Result |
|---|---|
| Live source public table inventory captured | PASS |
| Live columns, nullability, defaults, PK/FK metadata captured | PASS |
| Live migration inventory captured | PASS |
| Numeric/score source types inspected | PASS |
| Source trigger inventory captured | PASS |
| `sa_parent_contacts` mismatch identified and fail-closed | BLOCKED |
| `sa_finance.amount` exact cross-engine contract proven | BLOCKED |
| Trigger parity on school standby and reverse sync proven | BLOCKED |
| JSON/array/date/timestamp parity proven end-to-end | BLOCKED |
| Sensitive auth/token mapping fully accepted | BLOCKED |

## Safety state

- Supabase main database and all school records remain unchanged.
- D1 school and restore databases remain unchanged.
- No live data or credentials were copied.
- No Worker was deployed or modified.
- No API registry entry was enabled.
- No teacher/manager traffic was redirected.
- `index.html`, `sw.js`, GitHub Pages and the live school URL were not changed.

## Closure

**Stage 3 read-only audit: CLOSED. Schema/data compatibility gate: NOT PASSED.**

Do not proceed to enabling CRUD, baseline import, failover, or failback on the assumption that schema parity is complete. The blockers above must be resolved and verified in isolated tests first. The next safe work item is an isolated schema-contract correction/test pass for finance precision, trigger parity, and the explicit local-only/failback policy for `sa_parent_contacts`.
