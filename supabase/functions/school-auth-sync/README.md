# School auth sync bridge (standby only)

This Edge Function is a server-to-server bridge for the current PWA's legacy `sa_users.password` login records and the standby Worker's PBKDF2 session authentication.

## Safety boundary

- Branch-only source. It is not deployed and its migration is not applied to the primary Supabase project.
- Never call this function from the browser.
- It reads legacy credentials only inside the trusted Edge Function runtime, derives PBKDF2-SHA256 hashes with 310,000 iterations and a fresh 16-byte salt, and sends only the hash/salt to the signed Worker receiver.
- It never returns or logs usernames, passwords, hashes, salts, or raw source rows.
- The Worker accepts the mirror only while its authority state is `standby` and its source ID/schema version/epoch match.
- Password changes and role/class-scope changes increment `auth_revision` through the migration trigger. Re-sending an unchanged revision does not replace the D1 password hash or revoke sessions.
- Deletion/tombstone propagation is not implemented in this first bridge.

## Required server-side secrets

Configure these only in Supabase Edge Function secrets and Cloudflare Worker secrets; never commit their values:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SCHOOL_WORKER_URL`
- `SCHOOL_REPLICATION_HMAC_SECRET` — same secret as Worker `REPLICATION_HMAC_SECRET`
- `SCHOOL_REPLICATION_SOURCE_ID` — must match Worker `REPLICATION_SOURCE_ID`
- `SCHOOL_AUTHORITY_EPOCH` — must match D1 authority epoch
- `SCHOOL_AUTH_SYNC_SECRET` — at least 32 characters, independent of the HMAC secret

The function should be deployed with platform JWT verification disabled only because it performs its own constant-time shared-secret check. Do not expose the shared secret to the PWA.

## Invocation

Send a server-to-server `POST` request with header `X-School-Auth-Sync-Secret`. The function pages through at most 500 school accounts in batches of 50 and calls `POST /replication/auth-users` with a timestamped HMAC-SHA256 signature.

## Not yet complete

This is only the credential mirror. It does not implement the PWA login/session adapter, authenticated PostgREST CRUD, RPC/Storage/Functions compatibility, baseline transfer, realtime replacement, or reverse failback. Do not deploy or enable teacher traffic until those gates and end-to-end tests pass.


The standby Worker source also contains a secret-gated `scheduled()` handler that invokes this function. It is intentionally inert unless both `AUTH_SYNC_FUNCTION_URL` and `AUTH_SYNC_TRIGGER_SECRET` are configured. No Cron Trigger is currently configured on the deployed Worker, and the deployed Worker has not been updated with this handler. Do not configure a trigger until the reviewed Worker version and Edge Function are deployed together.
