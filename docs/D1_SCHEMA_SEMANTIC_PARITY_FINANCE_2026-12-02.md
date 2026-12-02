# D1 schema semantic parity follow-up and exact finance amount lab — 2026-12-02

## Safety boundary

All D1 writes in this work were applied only to the isolated schema laboratory database `9612752e-ecf5-43ec-b2f4-82a01ce4830e`. No production Supabase table, row, policy, function, grant, Storage object, school Worker, or Pages deployment was changed. The 44 source finance rows were not copied or read individually; only aggregate metadata was queried.

## Fresh structural comparison

A fresh comparison was made between the live Supabase `public` catalog and the isolated D1 schema lab:

- Source: 27 public tables, 303 columns.
- D1 lab: all 27 source table names are present.
- All 303 source column names are present in the corresponding D1 table.
- Nullability and primary-key column flags match in the column-level comparison.
- One storage-affinity mismatch was found: `sa_finance.amount` was D1 REAL while source is PostgreSQL NUMERIC.
- This is not a full constraint/default/index equivalence proof; see below.

## Exact Toman amount correction

The current school UI labels the field as Toman and configures the number input with `step=1`; its client validation accepts positive finite numbers. The read-only aggregate query against the live source returned 44 finance rows and zero fractional amounts at audit time. No individual finance record was selected.

A lab-only migration was added:

- `cloudflare/d1/lab/004_finance_integer_toman.sql`
- Rebuilds the empty lab `sa_finance` table with `amount INTEGER NOT NULL`.
- Enforces `amount > 0 AND typeof(amount) = 'integer'`.
- Copies existing lab rows without coercion; a fractional row would violate the CHECK and abort the migration batch rather than be rounded or silently truncated.
- Does not change the live Supabase NUMERIC column or production PWA.

The migration was applied to the isolated D1 schema lab. Synthetic tests confirmed:
- A whole-number amount `1234567` is stored with SQLite storage class `integer`.
- Adding 1 returns exactly `1234568`.
- A fractional amount `1234567.5` is rejected by the CHECK constraint.
- Zero is rejected by the CHECK constraint.
- Synthetic records were removed; a final count confirmed zero remaining finance lab test rows.

The Worker now exports a strict `parseTomanAmount()` validator that accepts only positive JavaScript safe integers. Unit tests cover valid integers and reject fractions, strings, zero, negatives, non-finite values and values above `Number.MAX_SAFE_INTEGER`. The current REST gateway is still intentionally 501; this helper must be applied to every finance insert/update when that route is implemented.

## Defaults audit

The live source catalog contains 85 columns with explicit defaults. In the D1 lab, 33 corresponding columns have defaults and 52 do not. Some defaults are semantically equivalent despite syntax differences (for example `now()` and `CURRENT_TIMESTAMP`, or boolean true and integer 1); the 52 missing defaults are genuine gaps that must be supplied by a reviewed schema migration or enforced by the future Worker write layer. Notable omissions include default timestamps, status fields, boolean flags, JSON arrays, teacher names, and message metadata.

Do not attempt a blanket production migration or silently rely on D1 defaults until all insert paths are inventoried. A server-side write layer must apply explicit defaults and validate required fields even when the caller omits them.

## Remaining schema semantic work

1. Compare every source CHECK expression to D1 CHECK semantics, including JSON/array validation and enumerated states.
2. Compare all 44 declared source primary/unique/foreign-key constraints with D1 PK/unique/FK definitions, including ON DELETE/UPDATE actions and composite key order.
3. Compare all 52 PostgreSQL indexes to D1 indexes by uniqueness, ordered columns, sort direction, partial predicate and workload purpose; do not compare names/counts alone because SQLite autoindexes represent some PK/unique constraints.
4. Implement defaults consistently in the future authenticated write gateway, then add insert-with-omitted-fields tests for every table.
5. Keep JSONB and PostgreSQL arrays explicitly typed/validated at the API boundary; storing serialized text does not recreate PostgreSQL operators or array semantics.
6. Re-run the complete structural matrix after each schema migration.

## Release status

**PARTIAL — not production-ready.** This closes the finance amount representation gap in the isolated lab and adds a strict Worker validation primitive. It does not close the remaining defaults, CHECK/FK/index semantics, REST authorization, Storage, RPC, realtime, offline replication, Android acceptance or cutover gates. PR #214 must remain Draft and unmerged.


## Foreign-key comparison follow-up

A direct `pg_constraint` inventory found six distinct source foreign keys. D1 PRAGMA inspection found six corresponding foreign keys. The five application relationships match in target columns and delete behavior; the sixth is the expected auth-boundary substitution: source `profiles.id -> auth.users.id ON DELETE CASCADE` maps in the isolated lab to `profiles.id -> school_auth_users.user_id ON DELETE CASCADE`. This substitution is intentional for the isolated Worker authentication model but still requires provisioning and transactional identity tests before it can be considered production-equivalent.

No evidence of a missing source FK was found in this six-constraint comparison. Unique constraints and all index semantics still require a complete ordered-column/predicate comparison; the 14 explicitly named D1 indexes alone are not sufficient evidence.


## Additional CHECK-constraint inventory

A catalog comparison counted 14 source PostgreSQL CHECK constraints and 36 CHECK expressions in the D1 lab tables. D1 has several additional lab-specific validation checks; counts alone do not prove semantic parity. Every expression must be compared for equivalent accepted/rejected values, particularly JSON arrays, role/status enums, boolean representation, and finance amount constraints. This is intentionally still an open gate.

The source has 11 unique constraints in addition to 27 primary keys. D1 has corresponding unique indexes in the schema lab, but ordered-column and conflict-target semantics still need the complete per-index comparison. Do not infer parity from index counts or names.
