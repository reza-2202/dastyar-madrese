# Replication proof of concept — isolated D1 target — 2026-12-01

## Scope and safety

This is a target-side synthetic proof of concept, not production replication. It ran only against the dedicated schema-lab D1 database:

- Database: `dastyar-school-schema-lab-20261201`
- D1 ID: `9612752e-ecf5-43ec-b2f4-82a01ce4830e`
- Jurisdiction: EU; primary region EEUR
- Not bound to the public Pages app or the school Worker.
- No Supabase connection, no live school rows, no credentials, and no commercial resource was used.

The three `poc_replication_*` tables are separate from the existing schema-lab application tables. The SQL is reproducible at `cloudflare/d1/lab/20261201_replication_poc.sql`.

## Synthetic tests actually executed against D1

1. **Insert:** event sequence 1 created a synthetic row at revision 1.
2. **Duplicate delivery:** the exact same event ID and sequence were submitted again. Inbox count remained one for that event; no duplicate row was created.
3. **Update:** sequence 2/revision 2 replaced the synthetic payload.
4. **Delete/tombstone:** sequence 3/revision 3 retained a tombstone with `is_deleted=1`, rather than physically erasing the replicated state.
5. **Out-of-order gap:** sequence 5 arrived while sequence 4 was missing. The contiguous cursor correctly remained at 3.
6. **Gap recovery:** sequence 4 arrived later. The contiguous cursor advanced through already-received sequence 5 to 5.
7. **Stale event protection:** sequence 4 carried revision 2 after the row had reached delete revision 3. The row stayed deleted at revision 3.
8. **Schema mismatch:** schema version 2 was rejected by the table CHECK constraint; no invalid event row remained.
9. **Atomic batch rollback:** a batch inserted an inbox event and then deliberately violated the row JSON constraint. D1 rejected the batch and the preceding inbox insert was rolled back.
10. **Cleanup:** all synthetic inbox and row records were deleted; cursor reset to 0. Final verification returned 0 inbox rows, 0 data rows, cursor 0.

## Results

| Property | Result |
|---|---|
| Duplicate event delivery | Passed for identical replay |
| Update application | Passed |
| Delete tombstone | Passed |
| Gap detection / contiguous cursor | Passed |
| Gap recovery | Passed |
| Older row revision cannot overwrite newer tombstone | Passed |
| Unsupported schema version | Rejected |
| Multi-statement D1 batch rollback | Passed |
| Synthetic row cleanup | Verified empty |

## Important limitations

- This validates the **D1-side data model and SQL behavior only**.
- It does not yet prove PostgreSQL transactional outbox capture, a dispatcher, authenticated Worker HTTP ingestion, end-to-end retries during Worker downtime, or real source-to-target delivery.
- The current Worker remains unchanged and data endpoints remain fail-closed.
- No PostgreSQL or Supabase DDL, triggers, webhooks, secrets, schedules, or production settings were changed.
- No application data was moved. No teacher traffic or app URL was changed.
- Before a full end-to-end synthetic test, implement a local PostgreSQL source fixture plus a Worker receiver behind a dedicated lab-only binding, then run the same event suite across that boundary.

## Reproduction

Apply the SQL file only to the isolated schema-lab D1 database listed above. Do not apply it to `dastyar-school-db`, Supabase, or any commercial database.


## Follow-up: signed sender/receiver lab implementation — 2026-12-01

Added a standalone, non-production sender and receiver pair:

- `cloudflare/worker/src/replication-lab-sender.js`
- `cloudflare/worker/src/replication-lab.js`
- `cloudflare/worker/test/replication-lab.test.js`
- `cloudflare/d1/lab/20261201_replication_poc_add_event_hash.sql`
- `cloudflare/d1/lab/20261201_postgres_source_fixture.sql`

The receiver requires an HMAC-SHA256 signature over the exact request body and a timestamp within five minutes. It rejects invalid signatures, stale timestamps, unsupported schema versions, malformed batches, duplicate identifiers inside a batch, and reuse of an event ID with altered content. It stores a content hash, uses an idempotent inbox, applies only strictly newer row revisions, preserves delete tombstones, and advances a contiguous source sequence cursor.

The sender signs and transmits batches over HTTPS. Its contract explicitly requires the caller to advance the PostgreSQL outbox checkpoint only after a successful receiver response.

### Verification level

- The D1 schema-lab database received the additive `event_hash` column. Verification confirmed the column exists and all POC data tables remain empty (0 inbox rows, 0 data rows, cursor 0).
- Node automated tests exercised the sender-to-receiver request path using an in-memory D1 test double. Tests passed for signature validation, timestamp rejection, schema rejection, signed delivery, exact replay, altered replay conflict, tombstone protection, and duplicate-in-batch rejection.
- GitHub Actions run `46649384479` for commit `dc32ff54cc0ec06212ca7a7b586c07f1d5c8887a` completed successfully.

### Still not an actual deployed end-to-end run

The lab Worker has **not** been deployed or exposed at a public URL. The PostgreSQL fixture has **not** been executed against a running local PostgreSQL instance, and the sender has not yet read actual rows from a PostgreSQL outbox. The receiver tests use a D1-compatible in-memory test double; the earlier SQL behavior tests were run against the real isolated D1 database.

Therefore this is a code-level signed sender/receiver integration test plus real D1 SQL validation—not yet a network-level PostgreSQL-to-Cloudflare D1 replication proof. No Supabase project, production Worker, production D1, Pages app, school records, credentials, or commercial resource was changed.


## Isolated Cloudflare Worker deployment — 2026-12-01

An independently named lab Worker was uploaded and configured:

- Worker: `dastyar-school-replication-lab-20261201`
- Endpoint base: `https://dastyar-school-replication-lab-20261201.rezafalahatkar2202.workers.dev`
- Health path: `/health`
- Receiver path: `/lab/replication/events`
- D1 binding: the isolated schema-lab database `dastyar-school-schema-lab-20261201` only.
- Secret: a separately generated HMAC key is stored as a Worker secret binding; its value is not committed to the repository.
- No custom domain, route, Pages binding, cron trigger, queue, production Worker binding, or teacher-facing app integration was configured.

Cloudflare's script settings read-back confirmed the Worker has exactly the intended D1 binding and HMAC secret binding. This proves deployment/configuration, not successful public HTTP delivery: the available web request environment could not open the workers.dev health URL, and no independent HTTP client was available to POST a signed request from outside Cloudflare.

## Remaining hard blocker for the requested final network test

A live PostgreSQL-to-Worker network test is **not yet completed**. The PostgreSQL source fixture remains a disposable-local-PostgreSQL script and was not executed because no isolated PostgreSQL runtime/connection is provisioned in this environment. The primary school Supabase project must not be used as a substitute. The GitHub connection also does not expose repository Actions-secret write access, so the HMAC key was not copied into a public workflow or source file (that would defeat authentication).

Accordingly:
- The lab Worker is deployed and isolated.
- D1 schema and SQL behavior have been tested.
- Sender/receiver logic has passing automated tests using a D1-compatible test double.
- **A real PostgreSQL process sending over the public network to this Worker remains unverified.**

No Supabase project, production school D1, existing school Worker, Pages app, teacher traffic, or commercial resource was changed. Do not treat this deployment as a production failover service.


The GitHub Actions run for the isolated Worker deployment/report commit `38b0021b8c36b3a06ebc7c3c635c9ce327607809` completed with conclusion `success` (run `46650077532`). Draft PR #214 remains open and unmerged.


## PostgreSQL-to-Worker network test harness prepared — 2026-12-01

A real-network end-to-end harness has now been added on the isolated hardening branch:

- `cloudflare/worker/scripts/postgres-replication-e2e.mjs`
- `.github/workflows/postgres-replication-e2e.yml`
- `cloudflare/worker/POSTGRES_REPLICATION_E2E.md`

The workflow provisions a disposable PostgreSQL 16 service on a GitHub-hosted runner, applies only the synthetic PostgreSQL fixture, reads the transactional outbox, signs the exact event batch, and posts it over HTTPS to the separate lab Worker. It checks insert/update/delete ordering, receiver cursor advancement, exact replay idempotency, and rejection of altered content under a reused event ID.

The isolated lab D1 was checked immediately before preparing this harness: inbox rows = 0, replicated rows = 0, cursor = 0. No lab test data has been inserted by this preparation.

### One-time owner action still required

The GitHub integration available to this session cannot create repository Actions secrets, and the Worker secret value is intentionally not readable back. Before running the workflow, the repository owner must set a fresh matching value in both places:

1. Cloudflare Dashboard → Workers & Pages → `dastyar-school-replication-lab-20261201` → Settings → Variables and Secrets: set the secret binding `REPLICATION_HMAC_SECRET`.
2. GitHub repository → Settings → Secrets and variables → Actions: create repository secret `REPLICATION_LAB_HMAC_SECRET` with the exact same value.
3. In GitHub Actions, choose workflow **Isolated PostgreSQL to D1 replication E2E**, select branch `failover-hardening-20261201`, and run it manually.

Use a newly generated random value of at least 32 characters. Do not put it in code, commits, issues, or chat. This replaces the existing lab-only Worker key and does not affect any school or commercial service.

The workflow is intentionally manual and targets only the isolated lab Worker/D1. It is a one-shot test against the currently empty lab D1; reset the lab-only POC tables and cursor before a second run. A successful result would validate only this synthetic network path, not production schema parity, app authentication, file replication, or failover readiness.
