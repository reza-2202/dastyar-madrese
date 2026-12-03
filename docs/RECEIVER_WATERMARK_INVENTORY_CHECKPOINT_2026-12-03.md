# Receiver watermark inventory checkpoint — 2026-12-03

## Scope and safety
- All changes are confined to `school-failover-replication-core-20261202`.
- Main remains separate; no merge or deployment was performed.
- No production Supabase/D1 migration, secrets, R2, Cron, teacher traffic, or live PWA settings were changed.
- No school data was copied, modified, or deleted.

## Implemented
1. Added D1 migration `0018_school_replication_event_sequence_unique.sql`, enforcing globally unique positive source `event_seq` values in the primary-to-backup journal.
2. Added `readReceiverWatermarkInventory(db, watermark, expectedCount)` as a read-only D1 inventory check. It reports received rows, distinct event sequences, applied/unapplied counts, and highest sequence.
3. Added authenticated Worker route `GET /replication/watermark-inventory?watermark=...&expected_count=...`. It requires the existing migration bearer token and performs no writes.
4. The response explicitly says `exact_source_event_set_proven=false`; matching counts and unique sequence numbers are necessary checks, not a cryptographic proof that D1 has the exact source event-id set.
5. Added unit tests for missing counts, duplicate sequence positions, unapplied rows, and invalid arguments.
6. Added the D1 migration and index assertion to the PostgreSQL/D1 fixture workflow.

## Important limit
The receiver inventory must not be used alone to mark a baseline complete or enable failover. The next correctness gate is an exact source-to-receiver manifest comparison (event sequence + event ID + canonical payload hash), followed by adversarial tests for missing, reordered, replayed, and interrupted batches. Source-side zero pending events and receiver inventory consistency remain necessary but not sufficient.

## CI
The latest commits were pushed to the isolated branch. At checkpoint time, GitHub's commit-run lookup returned no workflow runs for the latest head, so these new changes are not yet CI-verified. Do not label this stage passed until the relevant Worker and D1/PostgreSQL jobs complete successfully.
