# End-to-end replication lab

This lab adds a separately importable Worker receiver and a disposable PostgreSQL outbox fixture. It is not imported by the school production Worker entry point.

## Files
- `src/replication-lab.js`: isolated receiver. It requires a dedicated D1 binding and a dedicated HMAC secret.
- `../d1/lab/20261201_replication_poc_add_event_hash.sql`: lab-only additive migration.
- `../d1/lab/20261201_postgres_source_fixture.sql`: local PostgreSQL source fixture. Never apply to Supabase.
- `test/replication-lab.test.js`: request authentication, validation and delivery tests.

## Safety
Do not bind this module to `dastyar-school-sync-server`, the production school D1, Supabase, Pages, or any commercial resource. Do not deploy it publicly until a new lab-only Worker and isolated D1 binding are explicitly configured. The normal school Worker remains unchanged and fail-closed.

## Request protocol
The sender posts `{"schema_version":1,"events":[...]}` to `POST /lab/replication/events`. Headers:
- `X-Replication-Timestamp`: Unix seconds, accepted within five minutes.
- `X-Replication-Signature`: `v1=` + base64url(HMAC-SHA256(secret, timestamp + "." + exact_raw_body)).

The receiver checks signature, timestamp, schema, size, event IDs, sequence uniqueness, and revisions. It records an event hash to reject reuse of an event ID with altered content. D1 writes are batched. The contiguous cursor advances only when every preceding source sequence exists. Duplicate exact delivery is idempotent; stale revisions cannot overwrite a newer row/tombstone.

## Local PostgreSQL fixture
Use a disposable local PostgreSQL database. The fixture uses a transactionally committed outbox trigger and emits synthetic insert/update/delete events. A production design must additionally define retention, dispatcher leasing, retry/backoff, secret rotation, source identity, schema evolution, and failback conflict rules.
