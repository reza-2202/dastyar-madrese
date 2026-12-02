# Standby authentication security design and cutover gate — 2026-12-03

## Scope and safety boundary

This document records a branch-only design review. It does not change the live PWA, Supabase policies, production records, Cloudflare configuration, D1 databases, secrets, or deployed services. Supabase remains the primary system. The existing school URL and teacher traffic must remain on the current live path until every gate below is closed and a separately authorized release is prepared.

## Current verified state

- The Worker has isolated login, session introspection, logout, and password-change endpoints.
- Password verification uses PBKDF2-SHA256 with a per-user salt and 310,000 iterations. The browser receives a random opaque bearer token; D1 stores only its SHA-256 digest.
- Sessions expire, can be revoked, and are checked against the current enabled account and role.
- Login throttling and security audit events exist.
- The auth replication receiver accepts PBKDF2 credential material only, rejects plaintext password/token/secret fields, and fences snapshots by source, authority epoch, and sync generation.
- The PWA is not integrated with this auth service. Its current login reads `sa_users`, compares the legacy `password` field in the browser, and retains remembered-login data locally.
- The Worker REST write API, app RPCs, Storage, Edge Functions, and Realtime replacement are not complete. The Worker health contract must continue to report `api_ready=false` and `teacher_traffic_enabled=false`.

## Branch-only hardening completed in this stage

The Worker login now validates the account role and class-scope payload before issuing a session:
- only `manager` and `teacher` roles may receive a session;
- class scope must be a JSON array with no more than 100 entries;
- each class identifier must be a non-empty string no longer than 128 characters;
- malformed or oversized scopes fail closed with the same generic invalid-credentials response;
- the rejection is recorded as a security audit event without returning account details.

This check is intentionally repeated at the authentication boundary even though the replication receiver also validates mirrored account records. Automated regression tests were added for unsupported roles and malformed/oversized scopes.

## Required target architecture

1. **One identity source, two transport states.** The current Supabase account identity remains authoritative during preparation. The standby must mirror stable user ID, normalized username, role, enabled state, class scope, password hash metadata, and monotonic source revision. It must not import plaintext password values.
2. **Server-side authentication only.** Login credentials are sent over HTTPS only to the selected trusted authentication endpoint. Password verification happens server-side. Responses contain only an opaque short-lived bearer token and the minimum user profile needed by the app.
3. **Role and class scope are enforced server-side on every operation.** A teacher must only access assigned classes and permitted records. A manager may access manager-authorized school data. UI hiding is not authorization.
4. **No teacher credential disclosure.** Teacher sessions must never read the full `sa_users` table or any password/hash/salt fields. Manager password management must be redesigned as an authorized reset/change operation; a manager must not retrieve existing teacher passwords.
5. **Explicit session lifecycle.** Tokens must be random, non-guessable, short-lived, revocable, stored only as digests server-side, excluded from URLs/logs, and never written to browser persistent storage by this prototype. Session renewal/persistence needs a separate reviewed design because in-memory-only sessions do not survive page reloads.
6. **Offline behavior is not server authorization.** Existing offline startup may continue to use a bounded local school snapshot, but a cached login must never be treated as proof that a new write was accepted by either server. Offline writes require a durable idempotent queue and explicit replay/acknowledgment semantics.
7. **No split brain.** The primary/standby authority epoch and write fencing must be checked before every write. During standby operation, writes must be journaled for failback before they are acknowledged to the PWA.

## Legacy account migration strategy to evaluate (not executed)

- A server-side Supabase Edge Function may read the legacy credential field using a service-role secret held only by the function, derive PBKDF2 hashes using WebCrypto, and send only hash/salt/KDF/iteration metadata in an HMAC-signed snapshot to the standby.
- The plaintext password must never be included in the outbox, replication payload, logs, browser response, or D1.
- The snapshot must be complete, revision-fenced, and independently verified before any authentication cutover.
- Existing accounts must not be silently assigned new passwords. If a legacy password cannot be safely converted, that account must remain on the primary login path until a manager-approved reset/provisioning flow is completed.
- The legacy PWA password-change workflow needs an explicit compatibility plan. The safe target is a manager-authorized reset endpoint with audit trail and forced re-login, not a feature that reveals stored teacher passwords.
- No production migration, edge-function deployment, secret setup, or account snapshot may occur until the user separately approves that exact stage.

## Required authentication acceptance tests

- manager login; teacher login; wrong password; unknown username; disabled account;
- unsupported role and malformed/oversized class scope;
- teacher cannot obtain manager identity or another teacher's credential fields;
- teacher requests outside assigned class scope are denied server-side;
- manager-only reset/change operation; old sessions revoked after credential change;
- expired, malformed, revoked, and replayed tokens fail closed;
- rate limiting and generic error responses do not disclose account existence;
- account disable/revision change revokes sessions without stale snapshot pages re-enabling them;
- offline startup never acknowledges a write before durable queue acceptance and server acknowledgment;
- page reload behavior is explicitly tested for the approved session persistence policy;
- exact same school URL and PWA shell continue to work after an independently authorized cutover.

## Release gates still closed

- Current PWA login bridge and password-management compatibility are not implemented.
- No secure session persistence/renewal policy is approved.
- No authenticated PostgREST write API or complete table-level authorization matrix exists.
- RPC, Edge Function, Storage and Realtime parity is incomplete.
- Full primary/standby baseline and credential snapshot have not been verified.
- Failback, conflict handling, authority handoff, and Android PWA/offline regression tests are not complete.
- Production RLS and anonymous grants have not been changed; changing them prematurely could lock out the current PWA.

**Decision:** keep all teacher traffic on Supabase and keep the standby in preparation mode. Do not deploy, migrate, configure secrets, or change the live PWA as part of this design stage.
