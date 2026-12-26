# School failover Worker — staged implementation

This directory is the source-controlled implementation for the **personal school** failover Worker only.

## Safety boundary

- Target Worker: `dastyar-school-sync-server`.
- Target D1: `dastyar-school-db`.
- Never use `dastyar-secondary-server` or `dastyar-secondary-db` here.
- This branch is not deployed to Cloudflare and is not connected to the public Pages app.
- Supabase remains the source of truth.
- No production records, teacher passwords, student data, or Storage objects are imported by these files.

## Current stage: authentication foundation only

`src/index.js` implements:
- health check;
- PBKDF2-SHA256 password verification (salted, per-user iteration count);
- opaque random bearer sessions stored as SHA-256 token hashes;
- session expiry, revocation, logout and password change;
- role and class-scope fields in the authenticated principal;
- login attempt throttling backed by D1;
- security audit events;
- fail-closed 501 responses for REST, Storage, RPC and Functions routes not yet implemented.

It deliberately has **no public sign-up or account creation endpoint**. Users must be provisioned through a reviewed administrative process. Do not copy the legacy `sa_users.password` field into the new password store: inspect the legacy format and require a secure reset/provisioning flow.

## Verified compatibility audit

See [FAILOVER_READINESS_AUDIT_2026-12-01.md](../../docs/FAILOVER_READINESS_AUDIT_2026-12-01.md) for the read-only comparison against the live school Supabase schema, including the 27 tables, 23 public functions, 37 RLS policies, three Storage buckets, D1 differences, and release gates.

## Production security blocker confirmed (2026-12-02)

A read-only audit of the connected school Supabase project confirmed broad `anon` table grants, permissive `public`/`anon` RLS policies, anonymous execution of multiple public functions, and legacy browser-side password comparison against `sa_users.password`. The current PWA is still dependent on anonymous direct Supabase requests, so revoking `anon` now would break the school app. Do not apply a blanket revoke or change production policies until the PWA is migrated to an authenticated gateway and all manager/teacher/class authorization, realtime, offline queue, Storage and rollback tests pass. See [production Supabase security audit and safe cutover plan](../../docs/PRODUCTION_SUPABASE_SECURITY_AUDIT_2026-12-02.md). No production changes were made.

## Additional isolated test coverage (2026-12-02)

- Added runtime tests for successful PBKDF2 login, opaque hashed bearer-session storage, generic invalid-password response, session authentication, logout revocation/replay denial, rate limiting, and disallowed-origin CORS behavior. These use a deterministic in-memory D1 test double; they are unit tests, not a live D1 integration or production acceptance test.
- Added runtime tests for teacher homework class scoping, zero-class no-request behavior, manager read compatibility, offline no-request behavior, and classwide homework query projections.
- Latest GitHub Actions run 197 passed all workflow steps. This does not close the production identity/data-gateway blockers.

## Additional authentication hardening (2026-12-02)

- Invalid, unparsable, expired session timestamps now fail closed; authenticated sessions also reject unknown roles and normalize malformed class-scope JSON to an empty list.
- Login rejects usernames longer than 128 characters before database authentication work.
- Password changes now use a single D1 `batch()` transaction for password-hash update, revocation of all active sessions, and the audit event. This prevents a partially committed password change from leaving old sessions valid.
- Runtime tests cover malformed expiry, disabled users, invalid roles, successful password change, revocation/replay denial, and old/new password behavior. The full Worker safety workflow passed 29/29 tests on commit `1cf85c07255e1a7cb333dfa08152688ae040c7cb`.

These are isolated code/test improvements only. They do not integrate this auth foundation into the PWA or make the Worker ready for teacher traffic.

## Student photo cache quota hardening (2026-12-02)

- IndexedDB now uses schema version 2 with an account-owner index, preserving existing records while allowing per-account lookups and eviction.
- Cache insertion reads only the current account's records and enforces both a 400-record cap and a byte budget derived from available origin quota (half of reported free quota, capped at 80 MiB; 48 MiB fallback when quota estimates are unavailable).
- Per-photo size remains capped at 256 KiB. If there is not enough safe space, the transaction aborts and the app retains its existing signed-URL/data-URL fallback rather than blocking student-list rendering.
- CI run 222 passed all workflow steps, including PWA, photo-cache, homework-scope and Worker safety guardrails. Real Android quota/offline/account-switch tests remain required.

## PWA CORS contract alignment (2026-12-02)

- The allowlist now includes the PWA's observed REST verbs (GET, POST, PATCH, DELETE) and required request headers (apikey, authorization, cache-control, content-type, Prefer, Range, x-client-info, x-upsert, and PostgREST profile headers), while still allowing only the exact personal-school Pages origin.
- This is preflight compatibility only. REST, Storage, RPC and Functions data routes remain fail-closed with 501 and health still reports `api_ready: false`; widening preflight does not authorize or implement data access.
- Runtime tests verify all four preflight methods, required headers, and that actual unimplemented REST requests still fail closed.

## Primary-to-backup replication receiver — implementation phase 1

The preparation branch now includes an authenticated `POST /replication/ingest` receiver and additive D1 migration `0004_school_replication_core.sql`.

- HMAC-SHA256 authenticates the exact request body with a five-minute timestamp window.
- Only the reviewed school operational-table allowlist is accepted. `sa_users` events must omit password material; token/secret-bearing payload keys are rejected.
- Events carry stable UUIDs, per-row revisions, schema version and authority epoch. Exact replays are idempotent; altered event IDs, duplicate row revisions and stale epochs are rejected.
- Deletes are retained as tombstones in `school_rows`; older revisions cannot overwrite newer rows or resurrect deleted rows.
- The receiver accepts primary-to-backup events only while D1 authority mode is `standby` and the configured source ID and epoch match.
- The endpoint does not mark the baseline complete, enable REST/Storage/RPC, promote D1, or route teacher traffic.

The source-side Supabase transactional outbox, leased dispatcher/retry process, consistent baseline snapshot, storage-object replication, full teacher API, and verified failback are still outstanding. The D1 migration has not been applied to any deployed database, the Worker source has not been deployed, and the PWA is not connected to this endpoint.

## Supabase transactional outbox and staged baseline — implementation phase 2

The preparation branch now also contains:

- A Supabase private-schema transactional outbox migration. Triggers cover the 21 approved operational tables and write a monotonically increasing per-row revision in the same PostgreSQL transaction as the business change.
- Recursive redaction of password/token/secret-like keys before a row enters the outbox. The legacy `sa_users.password` field is not replicated.
- Service-role-only batch claim/ack RPCs with `FOR UPDATE SKIP LOCKED`, lease tokens and exponential retry.
- A Supabase Edge Function dispatcher that signs each batch with HMAC-SHA256 and sends it to the Worker. A separate Cloudflare Cron Worker source is configured to invoke the dispatcher once per minute.
- A staged baseline exporter and D1 receiver. It transfers keyset-paginated table data into staging rows, calculates per-row hashes, verifies table row counts and canonical hashes, and only then merges baseline rows into the mirror. Rows with a newer change-journal revision or delete tombstone cannot be overwritten by the baseline.
- D1 migrations `0004_school_replication_core.sql` and `0005_school_replication_baseline.sql`.

These are source-code and isolated-test implementations only. Neither Supabase migration has been applied to the live project; the Edge Functions and Cron Worker have not been deployed; D1 migrations have not been applied to the school database; no baseline has been transferred from real school data.

### Important remaining release gates

- The Worker now has a signed receiver for PBKDF2-hashed manager/teacher credentials and D1 tracks their source revision. The Supabase-side password-to-PBKDF2 sender, initial auth baseline, password-change synchronization, and PWA session transition are not yet wired. The legacy PWA login still reads `sa_users.password`; plaintext passwords remain excluded from replication.
- The Worker still does not implement the complete PostgREST table CRUD, RPC, Storage and Edge Function compatibility required by the PWA.
- R2 is not enabled on the Cloudflare account, so binary Storage objects (student photos, teacher documents and shared-inbox files) are not yet mirrored.
- The D1-to-Supabase reverse journal, idempotent failback applier, conflict policy and final authority handoff are not yet implemented.
- The PWA still points to Supabase and has no automatic failover/failback transport integration.

Until all of these are implemented and verified end-to-end, the release flags must remain `api_ready=false`, `baseline_complete=false` on any live standby, and `teacher_traffic_enabled=false`.

## Backup-to-primary failback foundation — implementation phase 3

The preparation branch now includes a Supabase-side failback applier migration:
- Explicit authority state (primary, backup_active, failback) and an incrementing epoch.
- Primary-side write fencing during backup-active/failback states, preventing split-brain writes.
- Service-role-only batch replay from D1 with event-ID idempotency, per-row revision ordering, schema/table allowlists, and recursive credential redaction checks.
- Replay of sa_users metadata preserves the existing primary password; it does not copy a D1 credential hash into the legacy plaintext-password column or create new users.
- A final authority handoff is rejected unless the supplied expected backup-event count matches the number of unique events applied for that epoch.
- PostgreSQL integration assertions cover insert/update/delete replay, exact duplicate replay, write fencing, password preservation, and epoch advancement.

The branch now also includes the D1 reverse-queue lease/retry migration, a signed Worker endpoint (`/replication/failback`) for start/claim/ack/complete, and a Supabase Edge Function orchestrator that replays claimed events through the idempotent SQL applier. The orchestrator is type-checked and the Worker queue contract has automated tests.

This is still not an end-to-end automatic failback path: the backup REST/write API is not implemented, so no real teacher writes can yet be generated into the `backup_to_primary` journal; the reverse queue and orchestrator have not been connected to live traffic. The Supabase migration, D1 migration, Worker and Edge Function remain branch-only and undeployed.

## Binary Storage replication gate

A read-only inventory of the connected school Supabase project found three Storage buckets:
- student-photos: 55 objects
- teacher-documents: 10 objects
- teacher-shared-inbox: 5 objects

Cloudflare currently reports that R2 is not enabled for this account (the R2 bucket-list API returns the explicit "Please enable R2 through the Cloudflare Dashboard" response). Until an R2 bucket exists and every object is copied and hash-verified, storage_complete must remain false. The failover policy now requires both storage_complete=true and reverse_sync_ready=true in addition to API/baseline readiness before allowing promotion.


## Signed binary Storage mirror — isolated implementation stage

- Added `src/storage-replication.js` with signed PUT/DELETE receivers for the three inventoried school buckets. The receiver checks the authority epoch, restricts bucket names and object paths, enforces per-bucket MIME allowlists, caps objects at 15 MiB, verifies SHA-256 before writing, and records source revisions/tombstones in D1.
- Added D1 migration `0009_school_storage_mirror_manifest.sql` and unit tests for signed upload, hash mismatch, path traversal, idempotent revisions, delete tombstones and unavailable R2.
- Routes are guarded by `STORAGE_REPLICATION_ENABLED=true` and still require an actual `BACKUP_BUCKET` R2 binding. The feature is disabled by default; no R2 bucket was provisioned and no production object was copied or changed.
- This is the receiving side only. A trusted Supabase-side exporter, object enumeration/download, signed upload client, full 70-object checksum reconciliation and R2 restore test are still required. Therefore `storage_complete` remains false and failover remains blocked.


## Verifiable Supabase Storage baseline — isolated implementation stage

- Added `supabase/functions/replication-storage-baseline/index.ts` to enumerate and download objects from the three school buckets, send signed binary PUTs to the Worker, and submit a final manifest.
- The Worker checks each payload SHA-256, stores the object in R2, records its source revision and baseline ID in D1, then verifies every R2 object with `head()`, byte size and stored SHA-256 before setting `school_migration_state.storage_complete=1`.
- D1 migrations `0009` and `0010` add the mirror manifest and completion state. CI applies both to an isolated SQLite fixture.
- The initial snapshot and continuous object-change replication are intentionally separate gates. `storage_change_sync_ready` remains false and is required by the promotion policy. No source files are modified by the exporter.
- This function is not deployed; R2 is not provisioned. The initial 70-object snapshot has not been run. Object updates/deletes after the snapshot still need a durable change dispatcher and verified retry path.

## Not ready for teacher use

The authentication foundation is not a production replacement. Still required:
- complete exact schema parity (types, nullability, defaults, constraints, indexes and relations);
- a secure, reviewed account provisioning and recovery process;
- table-specific REST compatibility and server-side manager/teacher/class authorization;
- implementation and tests for all relevant production database functions and trigger behavior;
- Storage compatibility for all three buckets and verified file transfer;
- replacement strategy for Supabase Realtime;
- durable offline queue, cursoring, idempotency, deletes/tombstones, conflict resolution and return sync;
- D1-backed integration, security, load, backup and rollback acceptance tests.

Do not deploy this Worker or direct teacher traffic to it until every release gate in the audit is closed and the end-to-end rehearsal passes.

## Local checks

Requires Node.js 20+:

```sh
npm test
```

The current suite is a first safety-contract suite, not a production acceptance suite.


## Exact Toman amount contract (lab-only follow-up, 2026-12-02)

- The isolated D1 schema lab now stores `sa_finance.amount` as a positive SQLite INTEGER, not REAL.
- `src/index.js` exports `parseTomanAmount()`, which accepts only positive safe-integer JSON numbers. Finance REST writes must call this validator before binding values.
- Test file: `test/finance.test.js`. This is a validation primitive only; the finance REST route remains fail-closed 501 and is not connected to the PWA.
- Reproducible lab migration: `../../cloudflare/d1/lab/004_finance_integer_toman.sql`. The migration must not be applied to a production database without a separate approved migration and backup/rollback plan.


## Read-only PostgREST query planner — isolated stage

- Added `src/postgrest-select.js`, a parameterized SELECT planner over the replicated `school_rows` JSON mirror.
- It requires an enabled `school_api_schema_registry` entry, filters out tombstones, binds all table/column paths and values, and validates every SQL operator/order clause.
- Projection is performed on parsed JSON without mutating mirrored records.
- Unit tests cover registry gating, SQL injection resistance, IN/IS predicates, projection and malformed mirror rows.
- **Not connected to HTTP routes.** All registry entries remain disabled, the Worker health gate remains false, and REST continues to fail closed. This is not yet a substitute for PostgreSQL column typing, PostgREST error/return semantics, RLS or teacher/manager authorization.


## School-approved failover scope clarification (2026-12-03)

The current school scope explicitly defers photos and uploaded binary files during a Supabase outage; they may remain queued until Supabase returns. R2 is therefore not a prerequisite for the narrowed database-only pilot. The isolated policy test now models this with an explicit `binary_storage_deferred: true` readiness declaration. Missing or false declarations remain fail-closed.

The Worker health endpoint now reports `binary_storage_deferred: true` and no longer lists binary storage replication as a database failover blocker. It continues to report `api_ready`, `baseline_complete`, and `reverse_sync_ready` as false, and `teacher_traffic_enabled` as false. The storage replication routes remain disabled. Database API compatibility, complete essential-record baseline, server-side authorization, realtime/live communication, durable reverse sync, and end-to-end outage/failback tests remain mandatory. No R2, production data, live Pages source, or Supabase primary resource was changed by this clarification.
