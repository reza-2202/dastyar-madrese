# D1 type/default compatibility audit — 2026-12-02

## Scope and safety

Read-only comparison against the live Supabase PostgreSQL catalog and the isolated D1 schema laboratory, followed by one lab-only migration and synthetic verification. No production Supabase rows, schema, policies, Storage objects, GitHub Pages deployment, production Worker, or teacher traffic were changed.

## Verified source-to-D1 representations

| PostgreSQL source type | D1 lab representation | Required gateway contract |
|---|---|---|
| `uuid` | `TEXT` | Preserve canonical UUID strings; validate UUID format where the source contract expects UUIDs. |
| `timestamptz` | `TEXT` | Accept/emit timezone-aware ISO-8601 timestamps; normalize comparison/order semantics and never treat local wall time as UTC implicitly. |
| `boolean` | `INTEGER` with 0/1 checks | Convert JSON booleans to/from 0/1 at the API boundary; do not expose integer flags as JSON numbers to the existing PWA. |
| `jsonb` | `TEXT` with JSON validity checks | Parse on ingress and serialize on egress; preserve JSON object versus array type and JSON null semantics. |
| `text[]` | `TEXT` containing JSON | Convert to/from JSON arrays at the API boundary. In particular, `sa_users.class_ids` is an array in Supabase and must remain an array in API responses. |
| `bigint` | SQLite `INTEGER` | SQLite integer storage is signed 64-bit; JavaScript API code must avoid unsafe-number coercion for values outside the safe integer range. |
| `double precision` | `REAL` | Preserve floating-point semantics and validate finite numeric inputs. |
| `numeric` in `sa_finance.amount` | Lab-only `INTEGER` | A deliberate application-specific Toman rule, not generic PostgreSQL NUMERIC parity: accept positive safe integer Toman only, reject fractional/string/unsafe values. Source UI uses whole Toman; a read-only audit observed 44 rows and no fractional amounts at that capture time. |

The JSON and array representations are storage encodings only. They do not provide PostgreSQL JSONB operators, array operators, casts, SQL NULL behavior, or PostgREST response conversion automatically. Worker REST/RPC routes remain fail-closed (501), so no production data path currently uses these mappings.

## Corrected weekly schedule default

Live source catalog:
- `public.sa_weekly_schedules.slots` is `jsonb NOT NULL DEFAULT '{}'::jsonb`.
- The PWA writes `slots` as an object keyed by weekday and period (for example `یکشنبه_1`), not an array.
- The previous D1 lab schema incorrectly defaulted this field to `[]`.

Correction:
- Added `cloudflare/d1/lab/005_weekly_slots_object_default.sql`.
- Applied it only to isolated D1 lab `9612752e-ecf5-43ec-b2f4-82a01ce4830e`.
- Updated the reproducible baseline `cloudflare/d1/lab/20261201_school_schema_parity.sql` to use `DEFAULT '{}'`.
- Existing rows were copied during the table rebuild. The table had zero rows before the migration.

Synthetic test results:
1. Inserted a synthetic weekly-schedule row while omitting `slots`.
2. D1 produced `{}`; `json_valid(slots)=1` and `json_type(slots)='object'`.
3. Updated `slots` with a weekday/period property and verified the value was retrievable as an object.
4. Deleted the synthetic row and verified residual count was zero.

## Boolean singleton mapping

The live source `sa_teacher_parent_link_permission.id` is PostgreSQL boolean, primary key, default `true`, with `CHECK (id = true)`. D1 represents this as integer primary key `1`, default `1`, with `CHECK(id=1)`. This is an intentional singleton 1:1 mapping; the API must preserve boolean JSON semantics. The `enabled` field similarly maps boolean to constrained 0/1.

## Remaining type/default work

- All JSONB and text-array fields still require an explicit Worker serialization/deserialization contract and runtime tests for object/array/null cases.
- All timestamps need consistent UTC/offset parsing, sorting and filtering tests; D1 TEXT affinity alone does not reproduce PostgreSQL timestamp behavior.
- All source defaults still require a complete expression-by-expression review. Defaults such as UUID generation, arrays/JSON objects, booleans, timestamps and text literals must be checked for semantic rather than textual equivalence.
- `sa_parent_contacts` remains referenced by frontend code but is absent from the live public schema inventory and recorded migrations. Do not invent a table or silently substitute another data source.
- Finance integer handling is only a validation primitive and D1 lab schema correction. The future authenticated gateway must call `parseTomanAmount()` on every finance insert/update path.
- No full CRUD/API behavior, manager/teacher authorization, identity compatibility, replication, or failback is proven by this schema audit.

## Release impact

Schema parity remains **PARTIAL / OPEN**. The weekly schedule default mismatch is corrected in the lab and regression-tested with synthetic data. This does not close the type/default gate or authorize merge, deployment, production data transfer, or teacher traffic.
