# School D1 backup status — 2026-12-01

## Retained artifact (partial)

- Saved a schema-only snapshot of the existing personal-school D1 at `cloudflare/d1/lab/20261201_school_d1_current_schema_snapshot.sql`.
- Snapshot captured from read-only `sqlite_master` metadata after the additive school D1 auth/rate-limit/index changes already recorded in the status log.
- The snapshot contains 39 user/application/infrastructure table definitions and 19 explicit indexes. Cloudflare's internal `_cf_KV` table was excluded.
- The snapshot includes table and index definitions only. It does not contain table rows, D1 internal state, backups of R2/Storage objects, or any secret values.

## Export attempt

- Cloudflare's D1 export endpoint reported `status=complete` and returned a time-limited signed URL.
- The signed export could not be downloaded through the available connector path: the external signed URL could not be opened by the browser retrieval path, and the Cloudflare API wrapper rejects requests outside the Cloudflare API base URL.
- Therefore, no complete SQL dump file has been retained and no restore test has been performed.

## Current conclusion

This is a useful schema rollback reference, **not a recoverable full backup**. Do not mark the backup gate complete. Before any destructive D1 rebuild or production cutover, a complete export must be downloaded to a retained location and a restore rehearsal must pass. No production table was dropped or rebuilt during this work.
