# Stage 3 — Schema parity audit (2026-12-03)

## Scope and safety

Read-only audit of the connected primary Supabase project's `public` schema and the experimental D1 schema on branch `school-failover-replication-core-20261202`.

No DDL was executed on Supabase. No D1 production database was modified. No school rows, credentials, tokens, or files were copied. No deployment, endpoint switch, or teacher traffic activation occurred.

This report is a schema inventory and compatibility decision record. It is not proof of a real data transfer or operational API readiness.

## Verified inventory

- Primary Supabase contains **25 `public.sa_*` tables**.
- The PWA's direct PostgREST contract contains **19 resources**.
- **18 of those 19 resources exist** in the live primary. Their column names and primary keys match the checked-in PWA contract: **212 columns** total.
- The PWA contract's 19th resource, `sa_parent_contacts`, is absent from the live primary. Its 14-column shape exists only in D1 through migration `0011_school_parent_contacts_exact_pwa_shape.sql`. It must remain D1-only until the owner approves a real primary-side destination or mapping. Do not create a guessed Supabase table and do not silently drop these records during failback.
- The source baseline manifest contains **21 tables**. All 21 currently exist in the live primary.
- Four live tables are intentionally outside that generic baseline manifest because they contain bearer/bootstrap/token state:
  - `sa_parent_portal_packages`
  - `sa_shared_inbox_tokens`
  - `sa_shared_inbox_bootstrap`
  - `sa_student_photo_tokens`
- The separate D1 schema snapshot contains the 21 baseline relations plus those four sensitive relations and the required platform/auth support tables. D1 migration 0011 adds the D1-only `sa_parent_contacts` relation.

## Direct PWA column contract

For the 18 resources that exist in Supabase, the current `cloudflare/worker/src/live-api-schema.js` allowlist has an exact column-name and primary-key match against the live metadata inventory. The legacy `sa_users.password` field is the one intentional exclusion: it is not part of generic REST reads/writes or the generic row payload.

The `sa_parent_contacts` entry is a local compatibility shape only, not a live-primary relation. The Worker API registry remains disabled; this inventory does not authorize exposing any table.

## Type and serialization mapping

The D1 typed-schema snapshot uses SQLite-compatible representations. These mappings require explicit, tested serialization at the replication/API boundary; matching column names alone is insufficient:

| Primary PostgreSQL type | D1 typed-schema representation | Required rule |
|---|---|---|
| `uuid` | `TEXT` | Canonical UUID string; never numeric coercion |
| `timestamptz` / `date` | `TEXT` | Preserve source timestamp/date string and timezone semantics |
| `boolean` | `INTEGER` | Normalize strictly to 0/1 and return JSON booleans at the API boundary |
| `jsonb` | `TEXT` with JSON validation | Parse/serialize valid JSON; preserve array/object/scalar shape |
| `text[]` | `TEXT` JSON representation in D1 | Preserve array ordering and element strings; do not treat as comma-separated text |
| `numeric` | `REAL` in the checked-in D1 snapshot for `sa_finance.amount` | **Unresolved precision risk**; do not rely on REAL for exact money values |

The lab-only `cloudflare/d1/lab/004_finance_integer_toman.sql` explores an integer amount table, but it is not an active D1 migration and does not prove that the Worker validates or round-trips the amount safely. The finance representation is therefore still a gate, not a completed fix.

The replication baseline currently stores replicated records in the generic `school_rows.row_json` envelope. That preserves JSON values differently from inserting into the typed D1 tables. Typed-table DDL parity must not be mistaken for generic row-store constraint or API parity.

## Keys, constraints, and relationship findings

The live primary has these material non-primary-key invariants that a future D1 write path must preserve:

- Unique natural keys: attendance `(student_id,class_id,date)`; competencies `(student_id,name)`; homework tasks `guidance_id`; scores `(student_id,subject)`; students `code`; users `username`; weekly schedules `(class_id,owner)`.
- Additional sensitive-table uniqueness: parent portal package `token`; shared-inbox file `storage_path`; shared-inbox token `token_hash`; student-photo token `token`.
- Check constraints include allowed role/status/kind values, homework feedback statuses, class-homework JSON array shape, positive finance amount, and singleton ID checks.
- Foreign keys include student-to-class, class-homework feedback-to-class-homework, individual homework feedback-to-homework task, and shared-inbox file-to-shared-inbox-token.

The typed D1 snapshot contains several matching constraints and indexes, but the live generic replication path writes to `school_rows`, not those typed relations. The generic D1 store currently has dedicated alternate-key indexes for homework-task `guidance_id` and weekly-schedule `(class_id,owner)`; the other natural-key uniqueness and check semantics still need to be enforced in the future CRUD layer or by a proven typed-table design. Do not enable writes until all applicable invariants are covered by tests.

### Sensitive dependency exception

`sa_shared_inbox_files` is in the 21-table replication manifest, while its parent `sa_shared_inbox_tokens` is intentionally excluded. The live schema has a foreign key from file metadata to the token row. The generic JSON row store does not enforce that PostgreSQL foreign key, but the D1 typed table does. Shared-inbox metadata must therefore remain non-operational until Stage 7 defines safe token invalidation/reissue and verifies the file-metadata relationship. Never copy raw bearer/bootstrap tokens to solve this dependency.

## Security and policy boundary

All 25 live `sa_*` tables report RLS enabled. That fact alone does not establish policy parity: PostgreSQL RLS policies are not automatically reproduced by D1. D1 access must continue to be enforced by server-side authenticated manager/teacher sessions, role checks, class-scope checks, and resource-specific rules. No generic route may expose `sa_users.password` or the four token/bootstrap tables.

## Stage 3 outcome

**Completed in this stage:** live inventory; direct-PWA column/primary-key comparison; baseline table membership comparison; sensitive-table classification; D1 type-mapping and key/constraint gap register.

**Still blocking full schema-parity sign-off:**
1. Add executable round-trip tests for UUID, timestamps/dates, booleans, JSONB, arrays, and finance amounts across source JSON, D1 storage, and API JSON.
2. Enforce every relevant natural-key unique constraint and CHECK invariant in the actual D1 write path, not only in the unused typed-schema snapshot.
3. Resolve `sa_parent_contacts` reverse mapping before failback can include its writes.
4. Define safe shared-inbox metadata/token lifecycle handling before that feature is considered available on standby.
5. Verify the complete index/constraint behavior against the actual deployed D1 schema in an isolated integration run.

Until these are completed, `api_ready` and `teacher_traffic_enabled` must remain false. Stage 3 is **audit completed, implementation verification still open**; no production action is authorized by this report.
