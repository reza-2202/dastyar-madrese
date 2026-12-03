# Stage 2 — Baseline transfer and non-destructive reconciliation

Date: 2026-12-03

## Scope and safety

This stage is implemented only on the experimental branch. It does not deploy the Worker, apply migrations to the live Supabase project or D1 database, copy school data, change the PWA or service worker, change the main branch, or enable teacher traffic. Supabase remains the intended primary authority.

## Baseline transfer contract

- The source exporter creates one consistent baseline snapshot through the source-side snapshot RPC.
- The exporter reads the fixed allowlisted table set in bounded pages, strips sensitive keys, validates row IDs and non-negative row revisions, and transfers small signed chunks.
- The receiver accepts only the configured source and authority epoch while its migration state is in standby mode.
- Chunk IDs are idempotent: an exact replay is accepted, while reuse of an ID with different content is rejected.
- The source manifest records per-table row counts and a deterministic SHA-256 hash over sorted row IDs, row revisions, and row hashes.
- The receiver independently recomputes staged counts and hashes before merge.

## Reconciliation protections added in this stage

Before the receiver marks a baseline complete, it now audits each table against existing standby rows:

1. Same row ID and same revision but different content hash is a hard conflict. The baseline fails closed and does not become complete.
2. A standby row with a higher revision is counted and preserved; an older snapshot row cannot overwrite it.
3. Existing standby rows absent from the source snapshot are counted and preserved. Absence from a snapshot is not treated as a deletion.
4. If the reconciliation audit cannot be read or returns invalid counts, completion fails closed.
5. The response includes table count, equal-revision conflict count, newer-row preservation count, and rows-absent-from-snapshot preservation count.
6. Only temporary staging rows/chunk metadata are cleaned after the verified merge; school data rows are not deleted by this reconciliation.

## Current safety gates

- `api_ready` remains false.
- `teacher_traffic_enabled` remains false.
- No production credentials or secrets were configured.
- No real source-to-D1 baseline transfer was run.
- No live data was copied.
- This stage does not prove schema parity, storage parity, RPC/Edge Function/Realtime parity, or failover/failback.

## Test coverage added

The Worker baseline tests include a fail-closed case for equal-revision content conflicts. The pre-existing baseline suite also covers source/table manifest rejection, empty-manifest verification, non-negative revisions, and credential-bearing row rejection.

The branch's Worker safety and PostgreSQL/D1 workflows must pass on the final stage-2 commit before this stage can be declared verified. A code commit alone is not a successful test run.
