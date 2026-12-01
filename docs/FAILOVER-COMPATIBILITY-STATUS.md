# Temporary failover compatibility layer — status and implementation contract

> Status: DESIGN / NOT CONNECTED TO THE SCHOOL APP. This branch is isolated from `main`. Do not enable teacher traffic until the acceptance tests in this document pass.

## Safety boundaries

- Production GitHub Pages URL and `main` remain unchanged.
- The existing Supabase project remains the source of truth until an explicit cutover.
- The temporary Cloudflare Worker and D1 are a separate school-only environment. Never use the commercial Worker or database.
- No historical student records, credentials, password hashes, access tokens, or files are copied by this project automatically.
- The local IndexedDB/cache is partial and is not an authoritative baseline.
- Any future cutover must be reversible, idempotent, auditable, and preserve deletes/tombstones and conflict history.

## Current verified state (2026-11-30)

- Worker: `dastyar-school-sync-server`; D1 binding: `DB`.
- `GET /health` confirms the Worker can query D1.
- Public synthetic test endpoints have been disabled; `GET /api/test-records` returned `test_api_disabled`.
- D1 currently contains migration/journal infrastructure and leftover test/schema scaffolding; it does not yet contain a production-compatible school data model.
- The app has NOT been pointed at this Worker. No teacher sign-in or school-data API is active here.
- The existing school app uses a Supabase-style REST client, plus RPC, Storage, Realtime and three Edge Function routes. A Worker that only accepts generic journal writes is not a drop-in replacement.

## Application data/API inventory

Tables/resources referenced by the school app:

`sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_evaluations`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_parent_contacts`, `sa_scores`, `sa_student_guidance`, `sa_students`, `sa_users`, `sa_weekly_schedules`, and Storage bucket `teacher-documents`.

RPC dependencies:

`get_parent_portal_package_mode`, `get_teacher_parent_link_permission`, `issue_sa_student_photo_token`, `publish_parent_portal_package`, `refresh_parent_portal_package`, `sa_achievements_save`, `sa_birthday_reminders_dismiss`, `sa_birthday_reminders_list`, `set_parent_portal_access`, `set_teacher_parent_link_permission`.

Edge Function dependencies:

- `student-photos`
- `teacher-shared-inbox`
- `award-certificate`

The app also depends on Supabase-compatible query semantics used by its client: select, filters, ordering, limits/ranges, single-row reads, insert/upsert/update/delete and conflict handling. A partial implementation must fail closed for unsupported operations rather than silently dropping data.

## Required implementation phases

### Phase 0 — preserve and inventory
- Keep the work on this branch and retain the current production commit as the rollback point.
- Record every table, field, query operator, RPC signature, Storage path and Edge Function request/response used by the current app.
- Do not infer SQL columns from the browser cache or sample student records.

### Phase 1 — secure identity (before data endpoints)
- Add a dedicated server-side identity store for school users; do not copy the legacy plaintext passwords.
- Establish a password-reset / credential-enrolment procedure for each teacher and manager.
- Use salted password hashing (Argon2id or PBKDF2), short-lived signed sessions, rotation/revocation, rate limiting and audit events.
- Authorize every request by role and class/ownership scope. Never treat a public frontend key, CORS, an obscure URL or a client-supplied role as authentication.
- Keep secrets in Worker secrets, never in the public HTML or repository.

### Phase 2 — REST compatibility
- Implement only the exact table/query operations discovered in the app inventory.
- Validate table and column allowlists, payload size, field types and row ownership.
- Support atomic writes and idempotency keys for retry-safe offline synchronization.
- Preserve update/delete conflict metadata and tombstones.
- Return Supabase-compatible status/error shapes only where semantics are actually implemented.

### Phase 3 — offline queue and cutover
- Keep local queued writes until the server confirms durable acceptance.
- Use stable change IDs, per-device IDs, server revisions and explicit conflict responses.
- Do not replay old local cache as a baseline.
- Cut over only after a manager-approved maintenance window, successful backup, role-by-role login tests and end-to-end create/read/update/delete tests.

### Phase 4 — remaining platform services
- Implement and test Storage uploads/downloads and the three Edge Function equivalents separately.
- Realtime may be replaced by low-frequency polling only if the app can tolerate it and the load budget is measured. Do not introduce frequent polling.
- Implement each RPC only after its exact SQL contract and app call sites are documented.

## Acceptance checklist (all required before teacher access)

- [ ] Main branch and live Pages URL unchanged.
- [ ] No production Supabase table or setting modified.
- [ ] Every table and query operation used by the app has a documented contract.
- [ ] Teacher and manager authentication tested without exposing credentials.
- [ ] Role/class authorization negative tests pass.
- [ ] Insert, select, update, upsert, delete and duplicate retry tests pass.
- [ ] Offline queue survives reload and network interruption without losing or duplicating writes.
- [ ] Storage and all required RPC/Edge Function flows tested.
- [ ] Load/latency test shows no noticeable slowdown on normal app actions.
- [ ] Backup and rollback procedure tested.
- [ ] Manager explicitly approves cutover.

## Explicit non-goal

This document does not authorize changing the public app's Supabase URL, publishing a new app build, importing personal data, or switching teachers to the temporary server.


## Implementation progress — 2026-11-30

### Completed on the isolated school D1 (additive only)

- Created empty identity tables: `school_auth_users`, `school_auth_sessions`, and `school_auth_audit`.
- Created session lookup/expiry indexes.
- Created `school_api_schema_registry` with 20 registered resources. All resources remain disabled.
- Implemented the four homework-related D1 schemas from the exact committed Supabase migrations:
  - `sa_homework_tasks`
  - `sa_homework_feedback`
  - `sa_class_homework`
  - `sa_class_homework_feedback`
- Verified the four tables exist and all four contain zero records.
- Ran synthetic-only constraint checks: valid insert succeeded; invalid feedback status was rejected; parent deletion while feedback exists was rejected; all synthetic test rows were removed (zero remaining).
- Authentication tables are empty. No teacher credentials or personal/student data were imported.
- Public test API remains disabled. No school REST endpoints have been enabled.

### Remaining blockers

- The committed migration folder contains only a subset of the full schema history. The primary table definitions and exact app query call sites for the other resources still need to be recovered and documented.
- Password enrolment/reset and a reviewed session-signing design are not yet implemented.
- No login, REST data endpoint, Storage, RPC, Realtime or Edge Function replacement is active.
- No app build or GitHub Pages deployment has been changed.


### Reproducible D1 migration and source audit — 2026-11-30

- Added `cloudflare/d1/migrations/0001_school_failover_bootstrap.sql` on this branch. It records the additive auth/schema-registry and four homework table definitions created in school D1; it is idempotent and contains no school records or credentials.
- Re-fetched the exact live `main/index.html` blob (1,668,898 bytes) and confirmed 20 direct data/storage resources, 10 RPC names, three Edge Function routes, and use of select/filter/order/range/single/insert/upsert/update/delete operations.
- The repository currently contains only nine SQL migration files, all recent feature migrations; it does not contain the original CREATE TABLE definitions for core tables such as `sa_students`, `sa_classes`, `sa_attendance`, `sa_scores`, `sa_evaluations`, or `sa_users`. Their complete schema cannot safely be reconstructed from partial browser call sites, so no guessed core-table definitions were added.
- The four homework table DDLs were tested with synthetic-only rows. Foreign-key restriction and allowed-status checks behaved as expected, and all test rows were removed.
- All 20 registry resources remain disabled; authentication tables contain zero users/sessions/audit events. The app and production Worker routes remain unchanged.


### Read-only production schema discovery — 2026-11-30

- Supabase's schema-metadata endpoint successfully returned column names, data types, primary keys, foreign keys, defaults/check constraints and RLS-enabled flags for the existing `public` schema. This was metadata-only; no student rows, user records, passwords, tokens or file contents were read or copied.
- The current project reports 27 public tables. This is broader than the 20 direct app resources because it includes supporting tables used by portals, photo access, achievements, shared inbox and related features.
- The 27 table names confirmed by schema metadata are: `profiles`, `teacher_entries`, `sa_users`, `sa_classes`, `sa_students`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_activities`, `sa_evaluations`, `sa_documents`, `sa_messages`, `sa_discipline`, `sa_finance`, `sa_parent_portal_packages`, `sa_weekly_schedules`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, `sa_shared_inbox_files`, `sa_student_photo_tokens`, `sa_teacher_parent_link_permission`, `sa_achievements`, `sa_student_guidance`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, and `sa_class_homework_feedback`.
- This removes the earlier blocker that the core column definitions were unavailable: exact column metadata can now be read without exporting production records. It does NOT yet establish complete REST/RPC/Storage authorization semantics or make the D1 model production-ready.
- Next implementation work is to map exact app call sites and required query operators per table, then translate verified schema constraints and relationships into additive D1 migrations. All data endpoints and registry entries remain disabled until auth and authorization tests pass.


### D1 core-table scaffold — 2026-11-30

- Using only the read-only Supabase schema metadata, the school D1 now has empty table scaffolds for all 27 public tables reported by Supabase (including `profiles` and `teacher_entries`), in addition to the failover infrastructure tables. A metadata-only inventory query confirmed the public table names are present.
- No production rows were selected, exported, or copied. This work created structure only.
- Important limitation: this is a first-pass SQLite scaffold, NOT yet a production-equivalent schema. The four homework tables retain their previously tested DDL; the other tables still need exact CHECK constraints, foreign-key actions, PostgreSQL-to-SQLite type/default mapping, indexes, and compatibility tests. Do not enable the API or teacher traffic against these tables.
- The live app code calls `sa_parent_contacts` in three places, but the Supabase public-schema metadata currently reports no table with that name. This is an unresolved source-schema inconsistency; its intended columns/constraints must be found in migration history or app design before creating anything. No speculative table was added.
- The existing `sa_users` schema includes a legacy `password` field. No values were read or copied. The failover authentication store remains separate and empty; teachers must be re-enrolled/reset using the new password-hashing flow rather than migrating legacy credentials.
- The 20 application resource registry entries remain disabled. No REST, login, RPC, Storage, Realtime or Edge Function endpoint was enabled. The public Pages app and `main` branch remain unchanged.


### Verified app query contracts and D1 compatibility audit — 2026-11-30

Read-only audit of the exact live `main/index.html` blob (1,668,898 bytes):

- The app directly references 20 data/storage resources. The 19 database table resources are `sa_users`, `sa_classes`, `sa_students`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_finance`, `sa_parent_contacts`, `sa_student_guidance`, `sa_documents`, `sa_messages`, `sa_weekly_schedules`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, and `sa_class_homework_feedback`; `teacher-documents` is a Storage bucket.
- Ten RPC names and three Edge Function routes were enumerated from source. They are not yet implemented on the replacement server.
- Query operations used across the data tables include SELECT, INSERT, UPSERT, UPDATE, DELETE, equality/filter/match/in/order/limit/range, and single/maybeSingle result expectations. The replacement must preserve these semantics, including error handling and duplicate retry behavior.
- Exact call-site scan confirms `sa_parent_contacts` is selected, upserted, and deleted in three code paths, while the live Supabase public schema contains no such table. This is a genuine unresolved source mismatch; no table definition is inferred or fabricated.

D1 scaffold comparison against read-only Supabase schema metadata:

- The 27 Supabase public table names are present in D1, but presence is not equivalence.
- The current scaffold still has boolean-valued columns stored as TEXT in multiple tables (including attendance, achievements, messages, parent portal packages, shared inbox token/bootstrap and teacher-parent permission structures). JSON/JSONB/array values are represented as TEXT and need explicit serialization/validation rules.
- Most core-table foreign keys and CHECK constraints from the source metadata are not represented in the current D1 scaffold. The two homework feedback tables retain their tested task foreign keys and status checks; the homework task tables retain their existing tested checks.
- PostgreSQL-specific UUID/identity/default/interval semantics require deliberate Worker-side handling or verified SQLite equivalents. Existing scaffolds are not safe to treat as drop-in REST-compatible tables.
- No D1 table rebuild, DROP, production data import, auth enablement, or public endpoint change was performed during this audit. Existing D1 rows remain untouched.

### Current safe boundary

The failover branch remains isolated from `main`; no Pages deployment or public app configuration has changed. The new server remains a schema/auth scaffold, not an available teacher service. Do not direct teachers to it until schema parity, the missing `sa_parent_contacts` source, authentication/role enforcement, Storage/RPC/Edge replacements, offline queue behavior, and rollback/load tests are resolved.


### Additional database behavior discovered — 2026-11-30

- The 10 RPC functions directly named in the app were checked through PostgreSQL catalog metadata. All 10 are `SECURITY DEFINER` functions and accept username/password arguments (plus operation-specific data). Their authorization behavior, restricted execute grants, and fixed `search_path` settings are part of the production security boundary; they cannot be replaced with permissive public D1 routes.
- The birthday reminder functions refer to `dastyar_private.sa_birthday_reminders`, a private-schema table not included in the 27 public tables. Its schema metadata was read without reading any reminder rows. It contains teacher/student/class identifiers, Jalali birthday components, day offset, timestamps, and dismissal timestamp. A matching D1 private-equivalent schema and scheduler semantics are not yet implemented.
- `sa_parent_contacts` was searched across database relations and remains absent; unlike the birthday table, no relation with that name was found in any schema.
- One public trigger was discovered: `sa_student_guidance_homework_sync`, which invokes `sa_sync_homework_task_from_guidance()` after INSERT or UPDATE on `sa_student_guidance`. The trigger function must be recreated or equivalently implemented in the Worker before guidance-to-homework behavior can be considered compatible.
- These checks were catalog/definition metadata only. No production table rows, credentials, reminder records, or stored file contents were read.

Additional blockers are therefore: private birthday reminder storage and scheduled generation, the guidance-to-homework trigger behavior, and a secure translation of the existing SECURITY DEFINER RPC authorization model.


### Quantified structural parity check — 2026-11-30

A read-only comparison was performed across all 27 public Supabase tables and the 27 corresponding D1 tables (303 source columns). No rows were read from Supabase and no D1 schema or data was changed.

| Check | Supabase source | Current D1 scaffold |
|---|---:|---:|
| Tables | 27 | 27 |
| Columns | 303 | 303 |
| Foreign-key constraints | 6 | 2 |
| Unique constraints | 11 | 7 |
| CHECK constraints | 14 | 5 |
| Primary-key declarations | 27 | 27 |

Additional exact mismatches:
- Seven boolean columns are currently declared as TEXT in D1 rather than INTEGER/0-1 semantics.
- 26 primary-key columns in the generic scaffold do not explicitly declare NOT NULL. SQLite's ordinary rowid-table behavior can permit NULL in a non-integer primary key, unlike PostgreSQL; this must be corrected rather than assumed equivalent.
- The four existing homework tables are the best-aligned subset and retain their previously tested task references/status checks, but they do not establish parity for the other tables.
- The D1 schema must also preserve source unique pairs such as attendance (student_id, class_id, date), competency (student_id, name), score (student_id, subject), and weekly schedule (class_id, owner), not only the seven current unique constraints.

This confirms that a corrected migration is required before any application integration. Because the D1 school tables are currently empty, a carefully designed rebuild migration is possible, but it must be staged, validated against the full PostgreSQL catalog, tested on a disposable copy, and include explicit rollback instructions before it is applied to the live D1 database.


### Isolated D1 hardening — 2026-12-01

- Generated a full D1 SQL export for the dedicated school database before applying the additive schema changes. Cloudflare reported the export status as `complete` and supplied a time-limited signed download URL. The URL is intentionally not committed to source control.
- Applied migration `0002_school_auth_rate_limits.sql` to the school D1. Verified the `school_auth_rate_limits` table exists with the expected columns.
- Applied migration `0003_school_failover_indexes.sql` to the school D1. Verified all four indexes exist:
  - `idx_school_auth_sessions_user_active`
  - `idx_school_auth_audit_occurred`
  - `idx_school_change_journal_status_cursor`
  - `idx_school_change_journal_received`
- Verified that `school_auth_users`, `school_auth_sessions`, `school_auth_audit`, `school_change_journal`, and `school_rows` still contain zero rows. No teacher credentials or school records were added.
- This is additive infrastructure hardening only. No Worker deployment, Pages change, Supabase write, production data import, or teacher traffic switch occurred.
- GitHub Actions safety tests for branch commit `a41f6cdc6e694004b8b5c683c866c73a5fb47833` completed successfully (run 19).
- The D1 schema is still not a full Postgres-compatible application schema. REST/RPC/Storage/Edge Function implementation and app integration remain gated.


### Authentication hardening — 2026-12-01

- The isolated Worker now uses opaque random bearer sessions (32 random bytes), stores only SHA-256 token hashes, expires sessions after 12 hours, and supports logout/session revocation.
- Password verification uses PBKDF2-HMAC-SHA-256 with per-user salts and 310,000 iterations for newly enrolled/changed passwords. Legacy plaintext credentials are not imported.
- Login performs a PBKDF2 derivation for unknown/disabled users as well as valid accounts to reduce username-dependent timing differences; invalid login responses remain generic.
- Login and current-password verification attempts share a per-IP/per-username rate-limit window. Password changes require an authenticated session and a 12–256 character new password; successful changes revoke all sessions for that account.
- Migration status and journal routes require a server-side migration token. CORS is restricted to the existing personal-school Pages origin; CORS is not treated as authentication.
- Added automated coverage for generic unknown-user login failure and migration-route authorization. GitHub Actions run 46639479366 completed successfully after the timing-side-channel change. The subsequent password-change rate-limit patch is awaiting its own CI result.
- These are authentication foundations only. No account-enrolment workflow, role/class-scope enforcement across application data, REST/RPC/Storage/Edge Function compatibility, or frontend token integration is complete. All data routes remain fail-closed and the Worker remains undeployed.

### Follow-up authentication safety checks — 2026-12-01

- Hardened the rate-limit window so a backward system-clock adjustment starts a fresh window instead of leaving a stale future window active.
- Password-change verification now validates the stored KDF identifier, hash type, iteration range (100,000–1,000,000), and decoded salt length (16–64 bytes) before PBKDF2 work. Malformed stored credential records fail closed with a service-unavailable response.
- Added a synthetic Worker test for malformed stored PBKDF2 parameters. GitHub Actions run 46640019677 (run 34) completed successfully, including the Worker safety contract job.
- No production app, Supabase data/settings, teacher credentials, commercial resources, or deployed Worker were changed.


### Isolated schema parity laboratory — 2026-12-01

- Created a separate empty D1 database `dastyar-school-schema-lab-20261201` in EU / EEUR with read replication disabled. It is not bound to the school Worker or Pages app.
- Reconstructed all 27 public Supabase tables (303 source columns) in the lab, plus one lab-only `school_auth_users` table to represent the external `auth.users` relationship. The 27-table public schema remains distinct from this additional auth table.
- Preserved source primary keys, 11 unique constraints, 14 CHECK constraints and all 6 foreign-key relationships; added 14 non-unique workload indexes. PostgreSQL boolean, JSON/JSONB/array, date/time and numeric types were mapped to validated SQLite representations.
- The source `auth.users` reference is represented as `school_auth_users(user_id)` in the isolated lab. `sa_users.password` is an empty legacy placeholder only; no password values, hashes, tokens or user records were copied.
- Synthetic-only tests passed for valid profile/auth, class/student, attendance and homework writes. Duplicate attendance, invalid homework feedback status and deletion of a homework task with dependent feedback were rejected. All test rows were removed; cleanup counts returned zero. `PRAGMA foreign_key_check` returned no violations and foreign-key enforcement is enabled.
- Added the reproducible lab snapshot at `cloudflare/d1/lab/20261201_school_schema_parity.sql` and the audit at `docs/FAILOVER_SCHEMA_LAB_2026-12-01.md`.
- `sa_parent_contacts` remains intentionally absent because it is referenced by the frontend but absent from the source Supabase schema metadata; its authoritative definition is still required.
- Important: this lab work does not resolve the missing retained/restore-tested D1 backup, frontend token integration, role/class authorization, PostgREST/RPC/Storage/Realtime/Edge Function compatibility, or offline queue migration. No production D1 schema/data was changed, no Worker was deployed, no Pages build was changed, no PR was merged, and no teacher traffic was switched.


### Partial D1 backup reference — 2026-12-01

- Retained a schema-only snapshot of the existing personal-school D1 at `cloudflare/d1/lab/20261201_school_d1_current_schema_snapshot.sql` (39 user/application/infrastructure table definitions and 19 explicit indexes; Cloudflare internal `_cf_KV` excluded).
- This snapshot contains no table rows, secrets, credentials, tokens, file contents or internal D1 state. It is a schema rollback reference only, not a complete database backup.
- Cloudflare's export endpoint reported `complete`, but its temporary signed URL could not be downloaded through the available connector path. No full SQL dump has been retained and no restore test has passed.
- The full-backup/restore gate remains open. Do not perform destructive rebuilds or production cutover until a retained full export has been restored successfully in a separate test database.


### D1 logical backup and restore rehearsal — 2026-12-01

- Retained logical SQL backup: `cloudflare/d1/backups/20261201_school_d1_logical_full_backup.sql`.
- It includes all 39 user/application/infrastructure table definitions, 19 explicit indexes, and all 21 rows returned across every user table (20 schema-registry rows + 1 migration-state row). The other 37 user tables were each verified empty. No credentials, sessions, tokens, file bytes, or storage objects were copied.
- The Cloudflare signed export URL still could not be downloaded. Instead, the retained SQL was assembled from read-only `sqlite_master` and per-table `SELECT *` queries. It is a logical SQL backup, not a byte-for-byte Cloudflare physical export; Cloudflare internal `_cf_KV` and storage object bytes are excluded.
- Restore rehearsal completed in a separate isolated EU/EEUR D1 database `dastyar-school-backup-restore-test-20261201` (ID `09a30970-b144-4396-8802-1571af67c45e`), not bound to the school Worker or Pages.
- Validation: 39/39 tables, 19/19 indexes, all 58 table/index SQL definitions identical, all 39 table row counts identical, and all 21 populated metadata rows identical field-for-field. `PRAGMA foreign_key_check` returned no violations in source or restored D1.
- Detailed report: `docs/FAILOVER_D1_BACKUP_RESTORE_VALIDATION_2026-12-01.md`.
- This closes the D1 logical backup/restore rehearsal gate only. Storage-object backup and all application/auth/API integration blockers remain open. No production D1 data/schema, Worker deployment, Pages deployment, merge, or teacher traffic was changed.


## Authority model clarification — 2026-12-01

The intended architecture is **Supabase primary + Cloudflare warm standby**, not two independent databases:

- In normal operation, Supabase remains the only source of truth and receives all live application writes.
- Cloudflare D1 must follow Supabase through verified, ordered replication, including updates and deletes/tombstones. No dual-write is allowed in normal operation.
- D1 can accept writes only after a deliberate, audited failover with single-writer fencing. On recovery, changes must be reconciled back to Supabase before normal authority is restored.
- No replication, failover promotion, or failback implementation is currently active. The Worker is not connected to the PWA and its data endpoints remain fail-closed.
- The D1 logical backup validated in this branch protects the D1 staging database only; it is not a backup or replica of Supabase.

This distinction is a release blocker: do not call the system a synchronized backup or production-ready failover until replication, delete propagation, outage tests, split-brain prevention, and failback rehearsal pass.
