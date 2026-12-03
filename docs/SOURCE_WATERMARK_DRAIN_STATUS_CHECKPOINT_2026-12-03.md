# Source watermark drain-status checkpoint — 2026-12-03

## Scope and safety
- Branch-only implementation on `school-failover-replication-core-20261202`.
- No production Supabase migration was applied.
- No Cloudflare D1 migration or Worker deployment was performed.
- No live data was exported or copied.
- No PWA, GitHub Pages default branch, or teacher traffic was changed.

## Implemented
- Added `20261203130000_school_replication_watermark_status.sql`.
- Added service-role-only RPC `public.sa_replication_watermark_status(bigint)`.
- For a caller-supplied committed watermark, the RPC reports total, delivered, pending, actively leased, and retry-waiting outbox events with `event_seq <= watermark`.
- The function is read-only and does not acknowledge, lease, delete, or mutate events.
- Added PostgreSQL fixture assertions: while five events are leased but unacknowledged, the status must report five pending and five active leases; after successful acknowledgement it must report zero pending.
- Added workflow migration application and a privilege assertion that anon/authenticated cannot execute the status RPC.

## Interpretation and limitations
- A source-side `pending_events = 0` is necessary to prove the source outbox has acknowledged all events through the watermark.
- It is not sufficient to prove receiver correctness. A separate D1-side proof must verify that each expected source event sequence through the watermark is present, applied, and consistent with its event identity/hash. The current Worker ingest response is per-batch and does not yet expose a durable applied-through proof.
- Do not infer completion from `MAX(event_seq)`; gaps, leases, retries, and receiver application must be reconciled explicitly.
- This change does not enable baseline completion or teacher API writes.

## Verification status
- The previous source event-sequence transport workflow passed in isolated PostgreSQL/D1 fixtures (run `47064726613`).
- The new watermark-status migration and assertions were committed, but GitHub returned no workflow run for the latest branch commits at checkpoint time. Therefore the new code is **not yet CI-verified**.
- Next: confirm a workflow run on the latest branch head, fix any fixture errors, then implement the D1 durable applied-through proof and adversarial tests for gaps, duplicates, replay, delayed acknowledgement, and interrupted dispatch.

