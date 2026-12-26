# School failover replication ingest — phase 1

## Scope

This phase implements only the authenticated primary-to-standby event receiver. It is not a teacher API, a live failover switch, or a completed backup.

## Event contract

The server-to-server endpoint is `POST /replication/ingest`.

Envelope:

```json
{
  "schema_version": 1,
  "source_id": "supabase-school-primary",
  "authority_epoch": 1,
  "events": [
    {
      "event_id": "UUID",
      "table_name": "sa_attendance",
      "row_id": "stable-primary-key",
      "operation": "insert",
      "row_revision": 1,
      "schema_version": 1,
      "occurred_at": "2026-12-02T10:00:00Z",
      "payload": { "id": "stable-primary-key" }
    }
  ]
}
```

Headers:
- `X-Replication-Timestamp`: Unix seconds, accepted within five minutes.
- `X-Replication-Signature`: `v1=` + base64url(HMAC-SHA256(secret, timestamp + "." + exact_raw_body)).

The source ID, HMAC secret and authority epoch are server-side configuration/state; none belongs in the PWA.

## Guarantees implemented

- Request body is size-limited before JSON parsing.
- Only explicit operational tables are accepted. Unknown tables are rejected.
- The `sa_users` row payload must be password-free; payload keys resembling passwords, tokens, credentials, API keys or secrets are rejected recursively.
- Each event has a stable UUID and a per-row monotonic revision.
- The D1 journal records an event hash. Exact replays are idempotent; altered reuse of an event ID and duplicate row revisions conflict.
- D1 applies the journal insert and row/tombstone update in one batch transaction.
- A lower revision cannot overwrite a higher revision or resurrect a tombstone.
- The receiver accepts primary events only while the standby is in `standby` mode and the source ID, schema version and authority epoch match.

## Explicit non-guarantees / remaining work

1. Supabase source-side transactional outbox and per-row revision trigger are not yet installed.
2. A server-side dispatcher with leasing, retry/backoff, poison-event handling and secret rotation is not yet implemented.
3. A consistent initial baseline is not yet copied or verified.
4. Supabase Storage objects are not mirrored; rows containing file paths alone are insufficient.
5. The Worker REST/RPC/Storage/Edge Function API and identity bridge are not complete.
6. No teacher failover routing or failback replay to Supabase is enabled.
7. No live D1 migration or Worker deployment is part of this phase.

`api_ready`, `baseline_complete` and `teacher_traffic_enabled` must remain false until the full release gates are satisfied.
