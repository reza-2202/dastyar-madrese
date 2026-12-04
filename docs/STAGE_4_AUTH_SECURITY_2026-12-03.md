# Stage 4 — standby identity and authentication security — 2026-12-03

## Completion decision

**Stage 4 is closed for the isolated standby authentication foundation and its security acceptance tests.** This is not a production login cutover and does not authorize the PWA or teacher traffic to use the Worker.

Supabase remains the sole source of truth for school accounts, roles, class assignments, and credentials during preparation. No live Supabase rows, policies, grants, migrations, users, passwords, or secrets were changed. No live D1 migration or Worker deployment occurred.

## Implemented in the branch

1. **Server-side password verification**
   - PBKDF2-SHA256 with 310,000 iterations and a fresh 16-byte salt.
   - The Worker stores the derived hash and salt, never plaintext passwords.
   - Unknown, disabled, malformed, and unsupported-role accounts fail with generic authentication errors.
   - A derivation is performed for unknown users as well to reduce username enumeration timing differences.

2. **Opaque session lifecycle**
   - 32-byte cryptographically random bearer tokens.
   - Only SHA-256 token digests are stored in D1.
   - 12-hour expiry, logout revocation, disabled-account rejection, and no token in URLs or logs.
   - The PWA adapter keeps the token in memory only; it does not place bearer tokens or passwords in localStorage, sessionStorage, or cookies.

3. **Source-revision session fencing**
   - New lab migration: cloudflare/d1/migrations/0019_school_auth_session_source_revision.sql.
   - Each session is bound to the exact mirrored Supabase account revision.
   - A session is rejected if its stored source revision differs from the current mirrored account revision.
   - Older sessions that predate the migration receive revision 0 and fail closed against current source revisions; rows are preserved, not deleted.

4. **Mandatory first password change**
   - Mirrored accounts default to must_reset_password=1.
   - Such sessions may use the authentication/password/logout endpoints but cannot access protected school REST routes.
   - Password changes require the current password and a 12–256 character new password, rotate salt/hash, revoke every active session, and create an audit event.
   - Mutating REST routes remain explicitly disabled and return 501 even for an authenticated account.

5. **Account mirror protections**
   - The trusted Edge Function transforms the legacy source password into a PBKDF2 hash server-side; the plaintext password is never included in the outgoing payload.
   - The Worker receiver rejects plaintext password/token/secret fields, verifies signed requests and timestamp freshness, enforces source ID/authority epoch/schema version, and fences snapshots by monotonically increasing sync generation.
   - Teacher class assignments are checked against the source class catalogue before the account snapshot can be accepted.
   - Account revision changes and disables revoke old sessions; stale snapshot generations are rejected.

6. **Abuse and information-leak protections**
   - Login/password-change rate limiting.
   - Bounded request bodies, exact allowed CORS origin, no-store responses, generic credential errors, and server-side audit events.
   - Internal database errors and credentials are not returned to clients.

## Live Supabase security observation (read-only)

A fresh catalog-only inspection found RLS enabled on all 25 sa_* tables, but 29 permissive policies across 18 of those tables, many targeting public or anon/authenticated with broad USING (true) / WITH CHECK (true) predicates. Anonymous/authenticated table grants also exist.

This means the existing Supabase policies are not a reliable teacher/class isolation boundary. **No policy or grant was changed** because the current live PWA still uses the legacy public-key access path; revoking it now could interrupt teacher operations. The standby therefore applies its own server-side deny-by-default authorization checks and must not copy the permissive source policies as its security model.

## Automated verification

- Worker safety contract suite: **187 passed, 0 failed, 0 skipped**.
- The auth suite includes valid/invalid login, generic unknown-user failure, session creation with digest-only token storage, /auth/me, logout/replay rejection, expiry, invalid role, disabled user, password change/session revocation, rate limiting, oversized body rejection, invalid class scope, forced-password-reset route blocking, source-revision mismatch rejection, and fail-closed unsupported REST mutations.
- Additive migration test confirms existing session rows remain present, old sessions fail closed at revision 0, the revision index exists, and new sessions bind to the current source revision.
- CI run: https://github.com/reza-2202/dastyar-madrese/actions/runs/47076126647 — success.
- D1 migration test: cloudflare/d1/test/test-auth-session-revision-migration.py.

## Explicit boundaries — not part of this stage's isolated closure

- The live PWA login screen is not switched to Worker authentication. Its current legacy login path remains unchanged.
- The auth mirror Edge Function has not been deployed or invoked; no real account/password snapshot was sent to D1.
- The in-memory-only token policy intentionally does not survive a page reload. A reviewed persistence/renewal design is still required before PWA integration.
- Manager-initiated password reset is not implemented against the standby because doing so without an approved primary-side authority/failback contract would make D1 credentials diverge from Supabase. It must be designed with the later authority/failback stages.
- No REST CRUD, RPC, Storage, Edge Function, or Realtime route was enabled.
- No secrets were configured, no production D1 migration was applied, and no Worker/Pages deployment was made.

The above are release blockers, not hidden assumptions. The stage closes the isolated identity/session security foundation only. Production readiness remains false.

## Safety assertions

- api_ready=false
- teacher_traffic_enabled=false
- reverse_sync_ready=false
- Supabase is the sole source of truth.
- main, the live PWA URL, live Supabase, deployed Worker, production D1, teacher accounts, and school records remain unchanged.

**Overall stages closed: 4/12. Remaining: 8/12.**