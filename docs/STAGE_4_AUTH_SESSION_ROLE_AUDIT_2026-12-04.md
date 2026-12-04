# Stage 4 — standby authentication, sessions, and role authorization audit (2026-12-04)

## Decision

**Stage 4 candidate-side authentication and authorization implementation audit: CLOSED / PASS for isolated code and tests. Production and PWA integration acceptance: NOT READY.**

This stage reviewed and verified the candidate Worker authentication/session implementation, the manager/teacher role model, and class-scoped authorization. It did not activate or connect the standby to the live PWA.

All verification used committed candidate source, synthetic users, and isolated test databases. No live credentials were read or changed.

## Verified implementation

### Authentication
- `POST /auth/login` accepts bounded JSON credentials and normalizes usernames with trim + NFKC + lowercase.
- Password verification uses PBKDF2-HMAC-SHA-256; candidate default is 310,000 iterations with per-account salt.
- Unknown/disabled/malformed accounts still incur a password derivation and receive a generic invalid-credentials response.
- A per-IP-and-username fingerprint rate limiter blocks attempts beyond 8 in a 15-minute window.
- Authentication tokens are 32 random bytes, returned as opaque bearer tokens; only SHA-256 token hashes are stored in D1.
- Responses do not return password hashes or salts. The worker avoids logging credentials, tokens, SQL errors, or request payloads.

### Session lifecycle
- Session lifetime is 12 hours.
- Every authenticated request validates token hash, revocation state, expiry, enabled account, supported role, and equality of session/account source revision.
- `GET /auth/me` returns the server-derived user identity, role, and class scope.
- `POST /auth/logout` revokes the active session; replay is denied.
- `POST /auth/password` requires the current password and a 12–256 character new password. The D1 batch updates the password hash, clears the forced-reset flag, revokes all active sessions, and records the audit event together.
- Accounts marked `must_reset_password` cannot access REST or realtime school data until password change succeeds.

### Roles and class scope
- Only `manager` and `teacher` are accepted Worker roles; legacy PWA `admin` is mapped to Worker `manager` only in the adapter bridge.
- Role and class scope are derived from the authenticated D1 account record, never from request-body fields or legacy `p_username/p_password` parameters.
- Teacher read policies explicitly classify resources; unknown/new resources default to deny.
- Teacher reads are constrained to assigned classes, student-linked rows are scoped through the authoritative student-to-class relationship, `sa_users` is self-only, and `sa_finance` reads are manager-only.
- Write authorization independently validates actor role, referenced class/student relationships, class scope, ownership fields, and sensitive fields. Manager-only and unsupported workflows are rejected rather than silently allowed.
- Resources requiring RPC, trigger, Storage, or workflow parity remain blocked even for managers where the generic writer cannot safely reproduce the primary behavior.

## Test evidence

Candidate test coverage inspected:

- `cloudflare/worker/test/auth.test.js`: login, wrong password, token hashing, logout/replay, expiry, invalid role, disabled account, password rotation/session revocation, rate limiting, CORS origin, request-size limits, forced reset, source-revision invalidation, manager/teacher roles, role spoofing rejection, PWA role bridge, and isolated Worker integration.
- `cloudflare/worker/test/authorization-isolation.sqlite.test.js`: SQLite execution tests for disjoint teacher classes, client-filter widening attempts, finance read restrictions, self-only user profile reads, owned documents/schedules, and message participant/class scope. These tests are conditionally skipped when the Node runtime lacks `node:sqlite`; CI job output remains the authority for whether they executed in the run.
- `cloudflare/worker/test/postgrest-write-authorization.test.js`: manager/teacher mutation policies, sensitive-field rejection, class/student consistency, ownership, finance approval, homework workflow, and fail-closed resources.
- `cloudflare/worker/test/standby-auth-client.test.js`: HTTPS-only endpoint, memory-only bearer token, restore/logout, 401 clearing, and invalid role response.
- `cloudflare/worker/test/pwa-standby-session-bridge.test.js`: manager/admin mapping, teacher mapping, role mismatch revocation, restore, and forced-reset rejection.
- `cloudflare/worker/test/replication-auth-users.test.js`: signed hashed credential mirroring, no plaintext password acceptance, role mapping, revision fencing, snapshot generation fencing, and stale account/session revocation.

GitHub Actions for candidate commit `5db8674c4b458ec4ce0736dbc05346be52601455` completed successfully:
- School failover backend safety tests — run `47332617840`
- Standby Worker safety tests — run `47332617887`
- School replication outbox PostgreSQL tests — run `47332617844`

These are candidate CI results, not a production authentication smoke test.

## Remaining release blockers

1. **The PWA session bridge is not integrated into live `index.html`.** Existing PWA login, local password handling, session restore, offline queue and Supabase client remain unchanged. The bridge is a tested adapter prototype only.
2. **The school standby D1 auth mirror is empty.** At the Stage 2 audit it had zero mirrored users and sessions. No real manager or teacher account can authenticate against the standby until a separately verified baseline/auth mirror is completed.
3. **No production auth test or traffic cutover has been authorized.** Worker public runtime/source-version health was not verified in Stage 2; no real user login was attempted.
4. **Role/class authorization is proven only for the implemented candidate API surface.** Stage 5 CRUD resource coverage and Stage 6 RPC/Edge Function parity remain incomplete. Blocked resources must stay blocked.
5. **Account/password lifecycle during failback is not yet accepted.** Password changes made on standby and reconciliation with the primary account source require the later replication/failback acceptance tests.

## Safety state

- Supabase primary and all school records are unchanged.
- The production Worker and D1 are unchanged.
- No credentials or real user records were copied.
- No Worker deployment, Pages deployment, merge, DNS change, or traffic shift occurred.
- Live `index.html`, `sw.js`, PWA cache behavior, and school URL remain untouched.
- The standby remains non-primary and must not receive teacher/manager traffic.

## Closure

**Stage 4 candidate auth/session/role implementation and audit: CLOSED.**

**Production/real-PWA auth acceptance: BLOCKED pending PWA integration, verified auth baseline, runtime health, and full resource/API parity.**

Next: Stage 5 — complete the exact CRUD/query compatibility surface, continuing to keep unsupported resources fail-closed and preserving the live PWA.
