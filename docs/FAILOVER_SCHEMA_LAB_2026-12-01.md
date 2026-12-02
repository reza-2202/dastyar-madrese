# School D1 schema parity laboratory — 2026-12-01

## Scope and isolation

- Dedicated empty lab database: `dastyar-school-schema-lab-20261201`
- D1 ID: `9612752e-ecf5-43ec-b2f4-82a01ce4830e`, jurisdiction `eu`, primary region `EEUR`, read replication disabled.
- This database is not bound to the production school Worker and is not connected to the public Pages app.
- Commercial Worker/database were not accessed or changed.
- No production rows, teacher passwords, password hashes, sessions, tokens, uploaded files, or other school records were copied.

## Reconstructed schema

- Rebuilt all 27 public tables reported by the Supabase schema metadata (303 source columns).
- Added one additional lab-only `school_auth_users` table to provide an isolated target for the source `profiles.id -> auth.users.id` relationship. The public source schema remains 27 tables.
- Preserved source primary keys, 11 unique constraints, 14 CHECK constraints, and all 6 foreign-key relationships. The external Supabase `auth.users` relationship is represented in the lab as `school_auth_users(user_id)`.
- Added 14 non-unique indexes corresponding to the source workload indexes.
- Converted PostgreSQL booleans to SQLite INTEGER with 0/1 checks; JSON/JSONB/arrays to TEXT with JSON validation where applicable; dates/timestamps to TEXT; integer and floating numeric types to SQLite INTEGER/REAL.
- Replaced PostgreSQL UUID defaults with a SQLite UUID-v4-shaped expression in the UUID-default tables. The expression was separately tested in D1 and produced a 36-character UUID-shaped value.
- `sa_users.password` exists only as an empty legacy compatibility placeholder with an empty default. No legacy password values were selected or copied; new credentials belong in the separate hash-based `school_auth_users` store.
- `sa_parent_contacts` was deliberately not created: it is referenced by the frontend but is absent from the live Supabase schema metadata and still requires an authoritative definition.

## Validation performed

- D1 catalog snapshot confirms 28 application/auth tables in the lab (27 source public tables plus the lab-only auth table) and 14 non-unique workload indexes.
- `PRAGMA foreign_key_check` returned no violations on the empty schema.
- `PRAGMA foreign_keys` reported enforcement enabled.
- Synthetic-only inserts verified:
  - valid auth/profile relationship;
  - valid class/student relationship;
  - valid attendance row;
  - valid homework task and feedback row.
- Negative tests were rejected as expected:
  - duplicate attendance for the same student/class/date rejected by the unique constraint;
  - invalid homework feedback status rejected by CHECK;
  - deleting a homework task while feedback exists rejected by ON DELETE RESTRICT.
- All synthetic test rows were deleted; follow-up counts for auth user, profile, student, attendance, homework task and feedback were all zero.
- The lab tables contain no live school data.

## Important limits — not production-ready

- This is schema parity work only. It does not implement the app's complete Supabase REST/PostgREST semantics, RPC functions, RLS authorization, Storage, Realtime, Edge Functions, or offline queue protocol.
- The `sa_parent_contacts` mismatch remains unresolved.
- The app's frontend authentication still needs to be moved to the new server-side token flow; the existing plaintext password field must never be used for authentication or populated during migration.
- A recoverable, retained backup of the existing school D1 has not yet been downloaded and restore-tested. Cloudflare reported export completion, but its signed download URL could not be retrieved into a retained file.
- The lab SQL file is a reproducible snapshot for review and testing only. Do not apply it to the existing school D1, deploy Worker code, merge the PR, change Pages, or route teacher traffic without a separate explicit cutover approval.
