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
