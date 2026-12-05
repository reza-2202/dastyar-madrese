# School failover schema parity audit — 2026-12-01

## Scope and safety

This is a metadata-only audit of the personal school's Supabase project and the isolated school D1 database. It does not read or export application rows from Supabase, and it performs no DDL or DML. The commercial Cloudflare Worker/database are outside scope.

- Supabase project: `dastyar-moallem-school`
- D1 target: `dastyar-school-db`
- Supabase public tables: 27
- Supabase public columns: 303
- D1 matching application tables: 27
- D1 application rows checked: 0 in every one of the 27 tables

## Verified source constraints

A read-only PostgreSQL catalog query confirmed the actual primary keys, unique constraints, foreign keys, and CHECK constraints. The source schema has:

- 27 primary-key constraints
- 11 unique constraints
- 6 foreign-key constraints
- 14 CHECK constraints

Important source relationships and uniqueness rules that must be preserved in D1:

- `sa_students.class_id -> sa_classes.id`
- `sa_homework_feedback.task_id -> sa_homework_tasks.id ON DELETE RESTRICT`
- `sa_class_homework_feedback.task_id -> sa_class_homework.id ON DELETE RESTRICT`
- `sa_shared_inbox_files.token_id -> sa_shared_inbox_tokens.id`
- `profiles.id -> auth.users.id ON DELETE CASCADE`
- `teacher_entries.teacher_id -> profiles.id ON DELETE CASCADE`
- Unique: `sa_attendance(student_id,class_id,date)`
- Unique: `sa_competencies(student_id,name)`
- Unique: `sa_scores(student_id,subject)`
- Unique: `sa_weekly_schedules(class_id,owner)`
- Unique: `sa_homework_tasks(guidance_id)`
- Plus unique username/code/token/storage-path constraints reported by PostgreSQL catalog metadata.

Source CHECK constraints include role allowlists, achievement kind/status/medal-level rules, homework feedback status allowlists, positive finance amount, inbox token/file role/status rules, and the single-row boolean key checks on the two singleton permission/bootstrap tables.

## Confirmed D1 mismatches

The current D1 scaffold is not a safe drop-in equivalent:

1. Generic text primary keys in 26 tables are declared without explicit `NOT NULL`. SQLite rowid-table behavior can permit NULL in a non-integer primary key, unlike PostgreSQL.
2. Seven source boolean columns are stored as TEXT in the current D1 scaffold instead of a validated 0/1 representation.
3. The current scaffold does not preserve all six foreign keys, eleven unique constraints, and fourteen CHECK constraints.
4. JSON/JSONB/array values are represented as TEXT; each endpoint must validate and serialize the expected shape rather than assuming PostgreSQL JSON semantics.
5. UUID generation, date/timestamp defaults, and numeric precision need explicit compatibility decisions.
6. `sa_parent_contacts` is referenced by three live app code paths but does not exist in any schema relation found in the Supabase project. No table is invented for it.

## Operational decision

Although all 27 D1 application tables currently contain zero rows, do not rebuild or drop them in place yet. First create and test a complete corrected schema on a disposable D1 database, including all constraints, foreign-key actions, type/default conversions, and representative CRUD/upsert semantics. Then produce a reversible, idempotent migration and verify a retained, downloadable D1 backup before any live D1 rebuild.

The previously generated Cloudflare export reported `complete`, but its signed download was not retained and restore-tested in the working environment. Therefore it is not yet a verified recoverable backup.

## Explicitly unchanged

- No Supabase rows, credentials, passwords, tokens, or files were read or copied.
- No Supabase schema, setting, or data was changed.
- No D1 application rows were inserted, updated, or deleted.
- No Worker deployment, Pages deployment, production branch merge, or app URL/configuration change occurred.
- All school data endpoints remain fail-closed; no teacher traffic is directed to this Worker.
- Commercial resources remain untouched.
