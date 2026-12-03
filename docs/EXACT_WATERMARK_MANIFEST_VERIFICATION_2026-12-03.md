# Exact source-to-receiver watermark verification (2026-12-03)

## Scope and safety

This is branch-only preparation. It does not deploy a Worker, apply a Supabase migration to the live school project, configure secrets, copy school data, change the PWA, or enable teacher traffic. Supabase remains the intended primary authority.

## Protocol

1. A fenced source watermark is captured by `sa_replication_capture_outbox_watermark()`.
2. The caller waits for `sa_replication_watermark_status(watermark)` to report zero pending source outbox events.
3. The service-role-only `sa_replication_read_watermark_manifest(watermark, after_event_seq, limit)` RPC returns bounded pages (maximum 100) ordered by event_seq.
4. The verifier constructs the same event envelope used by the dispatcher:
   `event_id, table_name, row_id, operation, row_revision, event_seq, schema_version, occurred_at, payload`.
5. It hashes stable, recursively key-sorted JSON with SHA-256 and submits each page to the signed Worker endpoint `POST /replication/watermark-manifest/page`.
6. The receiver checks each source event sequence against the D1 journal's event ID, event hash and applied state.
7. Only after every page matches does the verifier compare the source total with the receiver's watermark inventory.

A missing source event at the receiver, changed event ID/hash, unapplied event, duplicate source sequence in a page, or out-of-watermark sequence fails closed.

## Manual verifier invocation (after separately approved deployment/configuration)

The Supabase Edge Function `replication-verify-watermark` accepts a POST request with an empty JSON body. It captures a fresh committed watermark itself under the source advisory-lock barrier, so the caller cannot accidentally submit an unfenced value.

It requires:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `REPLICATION_VERIFY_SECRET` (minimum 32 characters)
- `REPLICATION_HMAC_SECRET` (minimum 32 characters; same value configured on the receiver)
- `REPLICATION_TARGET_BASE_URL`
- `REPLICATION_MIGRATION_TOKEN` (same value configured on the receiver)
- optional `REPLICATION_SOURCE_ID` (defaults to `supabase-school-primary`)

Send the trigger secret in `X-Replication-Verify-Secret`. The function is read-only with respect to school records; it briefly takes the source's exclusive replication barrier to capture a safe watermark, then returns `exact_source_event_set_proven: true` only when source drain, every bounded page comparison, and receiver count/uniqueness checks all pass.

## Important limit

This proves only the outbox event set through the supplied watermark. It does **not** by itself prove the initial table baseline, table schema parity, storage-object parity, RPC/Edge Function/Realtime compatibility, reverse-sync correctness, or PWA failover/failback. It never sets `baseline_complete` and never activates the standby API or teacher traffic. Those remain separate closed gates.
