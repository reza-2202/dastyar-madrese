# Stage 3 — Supabase-authoritative schema parity (2026-12-03)

## Non-negotiable direction

**Supabase is the sole schema authority. D1 must conform to the live Supabase catalog.** The PWA contract, D1 snapshot, and previous D1 design notes are not schema authorities and must never be used to change or extend Supabase.

This report supersedes the earlier Stage 3 draft. The earlier claim that `sa_parent_contacts` was the missing 19th live PWA table was not a valid basis for schema parity. The authoritative comparison is all live `public.sa_*` tables below.

## Safety boundary

- Read-only catalog inspection of the connected primary Supabase project.
- All new work is branch-only on `school-failover-replication-core-20261202`.
- No Supabase DDL, data writes, policy changes, migrations, or cleanup.
- No production D1 migration, Worker deployment, Pages deployment, endpoint switch, or teacher traffic.
- No school rows, passwords, bearer tokens, bootstrap tokens, or files were exported. The committed manifest contains schema metadata only.
- Existing D1 data must be preserved; no table is dropped or rebuilt by this audit.

## Captured source of truth

The live Supabase catalog was captured into:

`cloudflare/d1/lab/supabase_authoritative_schema_2026-12-03.json`

It records the source table inventory, ordered columns, PostgreSQL types, nullability, defaults, primary/unique/check/foreign-key constraints, indexes, and RLS flags. It is schema metadata only.

Verified live source inventory:
- **25** `public.sa_*` tables.
- **290** columns.
- **53** declared constraints (including primary keys).
- **49** indexes.
- All 25 source tables have RLS enabled.

The checked-in D1 schema snapshot was compared against this captured Supabase manifest:
- **25/25** table names match.
- **290/290** column names match, in their source tables.
- No source table is missing from this lab snapshot.
- No extra `sa_*` table appears in this lab snapshot.

This is only table/column inventory parity. It does **not** establish semantic DDL parity, API compatibility, or safe data replication.

## Required Supabase-to-D1 mapping

The D1 representation must preserve Supabase values losslessly and restore the expected PostgREST JSON shape. The intended mapping is:

| Supabase type | D1 storage | Mandatory behavior |
|---|---|---|
| `text` | `TEXT` | Preserve exact string |
| `uuid` | `TEXT` | Canonical UUID string; preserve source default generation in the write layer |
| `timestamp with time zone` | `TEXT` | Preserve full ISO timestamp and timezone/offset; do not reinterpret as local time |
| `date` | `TEXT` | Preserve date-only value |
| `boolean` | `INTEGER` | Store only 0/1; emit JSON booleans, never strings such as `"0"` or `"false"` |
| `jsonb` | `TEXT` | Valid JSON; preserve object/array/scalar type and exact logical value |
| `text[]` | `TEXT` JSON array | Preserve array ordering and element strings; never comma-join |
| `bigint` / `integer` | `INTEGER` | Range-check before write and JSON output |
| `double precision` | `REAL` | IEEE-754 semantics; validate finite values |
| `numeric` | **Exact decimal text** | Do not use SQLite REAL or silently coerce to INTEGER; preserve arbitrary PostgreSQL NUMERIC precision |

In particular, `sa_finance.amount` is PostgreSQL `numeric`. The lab's earlier integer-Toman experiment is not a valid replacement for the source type contract: the live CHECK only requires amount > 0 and does not prohibit fractional values. A future D1 implementation must use lossless decimal text plus an exact decimal codec (or another demonstrably lossless representation). It must not round, truncate, or convert through JavaScript Number.

## Concrete gaps found in the current D1 lab snapshot

1. **25 primary-key columns lack an explicit D1 `NOT NULL` declaration.** SQLite's historical rowid-table behavior does not guarantee PostgreSQL-style NOT NULL semantics for every non-integer primary key. Rebuild/define the lab tables with explicit `NOT NULL` on every source primary-key column.
2. **Eight source defaults are missing in the D1 snapshot:**
   - UUID defaults: `sa_class_homework.id`, `sa_class_homework_feedback.id`, `sa_homework_feedback.id`, `sa_homework_tasks.id`, `sa_shared_inbox_files.id`, `sa_shared_inbox_tokens.id`, `sa_student_photo_tokens.id`.
   - `sa_student_photo_tokens.expires_at` source default is 12 hours after current time.
   These defaults must be implemented in a safe D1 write/default layer or a verified SQLite-compatible expression. Do not generate incompatible UUIDs or change expiration semantics.
3. **Boolean storage is inconsistent:** some source booleans are declared D1 INTEGER (`active`) while others are TEXT (`manager_hidden`, `notice_approved`, `share_enabled`, `enabled`, `used`, etc.). Standardize to integer 0/1 in D1 and convert to/from JSON booleans at the API boundary.
4. **Finance numeric precision is not preserved:** the snapshot uses REAL for `sa_finance.amount`. Replace only in the isolated lab with exact decimal text + codec tests; do not apply a blanket integer conversion.
5. **JSONB and text-array fields are TEXT in SQLite.** Add strict JSON parse/shape/round-trip tests for every affected field. Text affinity alone is not JSONB/array parity.
6. **Constraints and indexes need semantic parity tests.** The source manifest records all 53 constraints and 49 indexes. Compare each D1 constraint/index by ordered columns, uniqueness, CHECK accepted/rejected values, FK target and ON DELETE/UPDATE action, sort direction, and partial predicate. Do not infer parity from matching names or counts.
7. **RLS is not reproduced by SQLite.** Preserve source RLS as the reference policy contract; enforce equivalent server-side identity, role, class-scope and row ownership checks before any D1 API route can be enabled.

## Source-only / sensitive tables

All 25 source tables are part of the Supabase schema contract, including:
- `sa_parent_portal_packages`
- `sa_shared_inbox_tokens`
- `sa_shared_inbox_bootstrap`
- `sa_student_photo_tokens`

Their schema must be represented in D1, but their bearer/bootstrap/token **rows are not to be copied by generic replication**. Any reissue/invalidation or metadata dependency must be handled in the relevant security/storage stages.

The generic replication baseline currently selects 21 tables; the four sensitive tables above are a **data replication exclusion**, not a schema exclusion.

The D1 migration `0011_school_parent_contacts_exact_pwa_shape.sql` introduces `sa_parent_contacts`, which is not present in the live Supabase source catalog. It is therefore **not part of the canonical mirror schema**. Do not add it to the source manifest, do not create it in Supabase, do not route generic API traffic to it, and do not send its records through failback. Because it may already exist in an isolated or deployed D1 database, do not drop it or delete any records automatically; quarantine it as a D1-only legacy extension pending an explicit data-preservation decision.

## Stage 3 implementation plan and release gate

The source manifest is now committed and the table/column inventory comparison is complete. The remaining Stage 3 implementation work is:
1. Generate a lab-only D1 schema fixture directly from the Supabase manifest, with explicit NOT NULL, exact defaults, standardized booleans, lossless NUMERIC, and source-equivalent constraints/indexes.
2. Add executable tests for every PostgreSQL-to-D1 type codec, including round trips and boundary/rejection cases.
3. Compare and test all 53 constraints and 49 indexes against the D1 fixture.
4. Prove existing lab rows survive any table rebuild by row counts and stable hashes before/after; never perform a rebuild against production D1 without a separate approval and backup.
5. Keep `sa_parent_contacts` excluded from the canonical contract and failback; keep sensitive token rows excluded from generic replication.
6. Re-run the parity suite and attach CI evidence.

**Status: Stage 3 is underway, not signed off.** Table/column inventory is exact; semantic DDL parity and executable tests remain. `api_ready` and `teacher_traffic_enabled` must stay false. Supabase remains primary and unchanged.


## CI evidence added after this report was drafted

- Added `cloudflare/d1/lab/check-supabase-schema-inventory.mjs`.
- Added the check to `.github/workflows/school-failover-worker-tests.yml`.
- GitHub Actions run **47070633667** completed successfully. The new step “Verify D1 table and column inventory against authoritative Supabase schema” passed, and the complete Worker safety job concluded success.
- The separate PostgreSQL/D1 replication workflow run **47070633918** was still in progress at the time of this report update; it is not evidence for Stage 3 semantic schema parity.

The successful CI step proves only exact table-name and ordered-column inventory parity against the committed Supabase manifest. It does not yet test type/default/constraint/index equivalence.
