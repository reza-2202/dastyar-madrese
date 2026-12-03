# PWA ↔ standby authentication bridge readiness — 2026-12-03

## Scope and safety

This is a branch-only compatibility assessment. It does not change `index.html`, production Supabase, D1 production, Worker deployment, secrets, live teacher sessions, or teacher traffic. Supabase remains authoritative. No production credentials or account rows were read by this assessment.

## Verified current behavior

### Existing PWA login

The root `index.html` still uses its own legacy login flow:

- `createClient()` builds the existing Supabase REST client and uses the configured Supabase endpoint/key.
- `doLogin()` loads `sa_users`, locates the account by username, and compares the entered password with the legacy `sa_users.password` field in the PWA.
- On successful login, the PWA sets `window.user` and `window.__dastyarSessionPassword`.
- The current “remember login” feature stores the username and password in localStorage. This is existing application behavior and was not changed here.
- The PWA does not use `supabase.auth` / `signInWithPassword`; it uses its own application-level account model.
- The existing client adapter builds Supabase `/rest/v1` requests and Supabase Realtime is separately used by the dashboard.

### Standby auth mirror

The isolated branch already has a server-side credential conversion and Worker session system:

- `supabase/functions/school-auth-sync/auth-user-transform.ts` consumes the source password inside the trusted Edge Function, derives PBKDF2-SHA256 (310,000 iterations, random salt), and returns only the derived hash and metadata. It does not include the plaintext `password` field in the mirror payload.
- Legacy role `admin` is mapped to Worker role `manager`; `teacher` remains `teacher`.
- `cloudflare/worker/src/replication-auth-users.js` validates the signed mirror and upserts the hash. The upsert explicitly sets `must_reset_password=0`, so a valid mirrored account can authenticate with the same source password; the account is not forced to invent a new password merely because it was mirrored.
- `cloudflare/worker/src/index.js` exposes `POST /auth/login`, `GET /auth/me`, `POST /auth/password`, `POST /auth/logout`, and authenticates a short-lived opaque bearer token against its hash in D1.
- `cloudflare/worker/src/standby-auth-client.js` is an isolated adapter prototype. It keeps the token in memory only; it is not wired into the live PWA.
- The auth mirror is secret-gated and has not been run against the production school accounts in this assessment.

## Important correction

The Worker auth mirror does **not** require all mirrored teachers to reset their passwords. The server-side transform derives the hash from the same legacy password, and the receiver writes `must_reset_password=0`. The outstanding issue is not password mismatch; it is safely connecting the existing PWA login and all of its data requests to the standby session and API without changing normal Supabase behavior.

## Integration blockers

1. **No PWA bridge exists yet.** The current `doLogin()` does not call `/auth/login`, and the PWA does not attach a Worker bearer token to its REST requests.
2. **The adapter is not wired into the PWA.** It is a standalone module with unit tests only.
3. **Data API parity is incomplete.** The Worker still deliberately returns 501 for RPC, Storage, and Edge Function routes. The PWA has 10 RPC names, a `teacher-documents` Storage bucket, and three Supabase Edge Function integrations. Those paths cannot be transparently redirected yet.
4. **Realtime is not a full replacement.** `/realtime/changes` is an authenticated polling endpoint returning changed table names, not row payloads or a WebSocket channel. It is not connected to the PWA's dashboard refresh lifecycle.
5. **Session lifetime and page reload need a deliberate policy.** The current prototype keeps the bearer token only in memory. A page reload during a Supabase outage loses that token; the teacher can re-enter credentials in the existing login screen, but the session is not silently persisted. Do not persist the Worker bearer token in localStorage or reuse the current plaintext “remember login” storage for it.
6. **Manager password operations need parity.** Existing legacy workflows may read or update `sa_users.password`; a one-way hash must never be reversed or exposed. Any password change must go through an audited manager-authorized reset/change operation and trigger source revision/session revocation safely.
7. **Role and scope must be preserved.** The PWA uses `admin` while the Worker uses `manager`; class assignments, finance restrictions, manager-only actions, and logout/revocation must be mapped and tested without widening access.

## Safe integration sequence

1. Keep the existing Supabase path exactly as it is whenever Supabase is healthy.
2. Complete and test all supported REST CRUD operations and their filters, ordering, pagination, upsert/delete semantics, authorization, and change-journal writes.
3. Implement and verify the required RPCs, Storage metadata behavior, and Edge Function behavior, or explicitly keep the corresponding PWA features disabled during standby with clear non-destructive messages. Do not silently drop writes.
4. Define a signed, fail-closed standby activation contract based on authoritative Worker migration state. Never switch merely because one request timed out.
5. In a separate feature-flagged PWA branch, authenticate with the same username/password entered in the existing login form only after Supabase is confirmed unavailable and standby is confirmed promoted. Keep the bearer token memory-only; do not write it to localStorage, IndexedDB, URLs, logs, or analytics.
6. Route only supported data requests to the Worker while standby is active, attach the in-memory bearer token, and preserve the existing local offline queue semantics. Never replay a mutation to both backends.
7. Add a low-frequency, visibility-aware change-feed poller that updates existing PWA refresh functions, handles cursor advancement and revocation, and stops when the page is hidden or the primary is restored.
8. Test the full sequence with synthetic accounts: normal primary login, simulated outage, same-credential standby login, teacher/manager isolation, write visibility, logout/password change/revocation, reload behavior, primary recovery, exact sync, and return to primary.
9. Only after every gate passes, request separate explicit authorization before production secrets, D1 production migrations, Worker deployment, or live PWA release.

## Current decision

**Do not wire the standby auth adapter into the live PWA yet.** The current work has verified that the mirrored password hash is compatible with the same legacy password, but it has not established complete API/realtime parity or a safe end-to-end outage/failback flow. The production school app remains untouched and continues to use its existing Supabase login path.
