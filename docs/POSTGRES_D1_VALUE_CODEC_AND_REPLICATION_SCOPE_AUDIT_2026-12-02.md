# PostgreSQL/D1 value-codec and replication-scope audit — 2026-12-02

## Scope and safety

Read-only inspection of the live Supabase catalog plus code-only helper additions and unit tests on the isolated failover branch. No production rows, schema, RLS policies, Storage objects, live Pages deployment, production Worker, or teacher traffic were changed.

## Live source type inventory

The live `public` schema currently reports 27 base tables and these column-type counts:
- `text`: 213
- `timestamptz`: 43
- `jsonb`: 11
- `bool`: 11
- `uuid`: 12
- `bigint/int8`: 3
- `double precision/float8`: 3
- `integer/int4`: 2
- `text[]`: 2
- `date`: 2
- `numeric`: 1 (`sa_finance.amount`)

Important typed fields verified from the live catalog:
- Arrays: `sa_users.class_ids` (nullable) and `sa_student_photo_tokens.class_ids` (NOT NULL).
- JSONB object: `sa_weekly_schedules.slots`, default `{}`.
- JSONB arrays: homework items; message recipient/class/read arrays; shared-inbox class arrays; parent package and other JSONB payloads.
- Boolean fields: achievement visibility, attendance notice approval, homework active flags, message sharing, package enabled, shared-inbox bootstrap/token flags, and teacher-parent permission.
- Date-only: homework due dates.
- int8: `sa_documents.file_size`, `sa_shared_inbox_files.file_size`, and `teacher_entries.id`.
- UUID fields include homework/task/file/token IDs and foreign-key references.
- 43 timezone-aware timestamp fields require offset-aware handling.

## Added strict, isolated conversion primitives

Added:
- `cloudflare/worker/src/pg-compat.js`
- `cloudflare/worker/test/pg-compat.test.js`

Covered contracts:
1. JSON object vs array validation; JSON literal `null` vs SQL NULL storage distinction.
2. Strict text-array serialization/deserialization.
3. PostgreSQL boolean ↔ SQLite 0/1 mapping without accepting string or truthy coercions.
4. Canonical UUID validation and normalization.
5. Calendar-valid `YYYY-MM-DD` date validation.
6. Timezone-aware timestamp validation that preserves the original string and fractional precision instead of truncating PostgreSQL microseconds through JavaScript Date.
7. Signed 64-bit integer serialization as exact decimal strings; unsafe JavaScript numbers are rejected.

These are deliberately standalone helpers. They are **not wired into REST/RPC routes**, and must not be described as production-ready database compatibility. D1 driver integer return behavior and all field-specific nullable/type rules still need integration tests before a data gateway is enabled.

## Replication journal allowlist gap

The Worker migration journal currently accepts 18 of the 27 live public tables. The nine source tables omitted from its allowlist are exactly: `profiles`, `sa_documents`, `sa_messages`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_files`, `sa_shared_inbox_tokens`, `sa_student_photo_tokens`, `sa_users`, and `teacher_entries`. The current `/rest`, `/storage`, `/rpc`, and `/functions` routes still return 501.

This is an intentional fail-closed restriction, not a feature-complete replication contract. Do not widen the allowlist until each table has:
- an explicit row identity and ordering/conflict policy;
- role/class authorization rules;
- tested insert/update/delete semantics and idempotency;
- correct JSON/array/UUID/int8/timestamp conversion;
- a tested reverse path and replay/recovery plan.

In particular, `sa_users` contains manager-managed credentials in the current school app and cannot be casually copied into the PBKDF2-only lab auth model. `teacher_entries.id` is int8 and requires exact handling. No teacher credentials or personal rows were copied during this audit.

## Release impact

The type-conversion code now has dedicated unit coverage pending CI confirmation, but schema semantics, field-level API conversion, full table coverage, manager-visible password compatibility, authorization, Storage/Functions/RPC, two-way replication, backup/restore, and failback remain open. No merge or deployment is authorized by this report.
