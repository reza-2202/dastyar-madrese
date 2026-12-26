# School D1 logical backup and restore validation — 2026-12-01

## Retained backup artifact

- `cloudflare/d1/backups/20261201_school_d1_logical_full_backup.sql`
- Captured from the personal-school D1 after the additive auth-rate-limit and index migrations already documented for this branch.
- Contains all 39 user/application/infrastructure table definitions and 19 explicit indexes.
- Includes all rows from every user table: 21 rows total, in `school_api_schema_registry` (20 rows) and `school_migration_state` (1 row). The other 37 user tables were each verified to contain zero rows.
- No secrets, teacher passwords, authentication sessions, tokens, file contents, or uploaded storage objects are included. The source D1 had zero rows in its student, user, attendance, teacher-entry, auth, session, and other application-data tables.

## How this backup was assembled

Cloudflare's D1 export endpoint reported a completed SQL export and returned a temporary signed URL, but the available retrieval tools could not download that URL. To avoid leaving the backup gate open, a logical SQL backup was assembled directly from read-only `sqlite_master` metadata and `SELECT *` results for every user table. The backup file is retained in this repository branch.

This is a logical SQL backup, not a byte-for-byte Cloudflare physical export. It does not include Cloudflare internal tables such as `_cf_KV`, D1 internal state, or R2/Supabase Storage object bytes.

## Restore rehearsal

Restored the retained SQL into a new isolated D1 database:

- Database: `dastyar-school-backup-restore-test-20261201`
- D1 ID: `09a30970-b144-4396-8802-1571af67c45e`
- Jurisdiction: EU; primary region: EEUR; read replication disabled.
- This database is not bound to the school Worker or Pages app.

Verification results:

- Source and restored database both contain 39 user tables.
- Source and restored database both contain 19 explicit indexes.
- All 58 table/index SQL definitions match exactly.
- Row counts match for all 39 tables.
- All 20 schema-registry rows and the single migration-state row match exactly, field for field.
- `PRAGMA foreign_key_check` returned no violations on either database.
- No production database was modified during the restore rehearsal.

## Conclusion and remaining limits

The D1 logical backup has been retained and successfully restored into an isolated test database. This closes the **D1 logical backup/restore rehearsal gate** for the currently existing user tables and rows.

It does not close the separate object-storage backup gate. Supabase Storage / R2 objects are not included. It also does not prove that the future Cloudflare Worker is compatible with the full app. Frontend auth integration, authorization, REST/RPC/Storage/Realtime/Edge Function behavior, offline queue handling, and the unresolved `sa_parent_contacts` frontend/schema mismatch remain release blockers.

Do not merge PR #214, deploy the school Worker, change Pages, migrate real school data, or route teacher traffic without a separate explicit cutover approval.
