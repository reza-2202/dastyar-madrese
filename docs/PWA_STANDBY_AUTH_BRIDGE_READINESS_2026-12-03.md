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

## 2026-12-04 — isolated application-level verification update

A new SQLite-backed test now executes the actual Worker HTTP router and the actual /auth/login, /rest/v1 read, and /rest/v1 mutation handlers using synthetic accounts and synthetic school rows. It is not connected to the production Supabase project, production Worker, production D1, or live PWA.

Verified in the isolated test:
- Manager, class-A teacher, and class-B teacher authenticate through the actual Worker login route.
- The class-A teacher inserts a synthetic attendance record while the standby authority and baseline gates are active.
- The mutation is stored in school_rows and produces one durable backup_to_primary journal event.
- Repeating the exact insert returns success without incrementing the row revision or creating a duplicate journal event.
- A class-A teacher cannot write a row for a class-B student/class.
- The manager immediately reads the teacher's committed row through the Worker REST route; a class-B teacher reads no class-A row.
- Deleting the record produces revision 2 and a tombstone; the manager immediately stops seeing the deleted row.
- Repeating the same delete after tombstoning returns the prior success and does not create another journal event.

This test found two concrete defects that have been corrected on the isolated candidate branch:
1. The Worker login query did not select source_revision, although session creation requires it. Real SQLite execution exposed the resulting session insert failure; the query now selects the required field.
2. The mutation idempotency hash included server-generated defaults and merged row images. A retried request could therefore be treated as a different request. The store now hashes the original client payload. Delete replay is also checked before the tombstone lookup so a retry does not incorrectly return 404.

Exact candidate head for this update: b954e56a3282458e000f0db386da7be1ac7839d8.
Latest push checks: Worker run 47305423191 and backend contract run 47305423262, both successful.
Latest PR checks: Worker run 47305432584, backend run 47305432642, and PostgreSQL outbox run 47305432705, all successful.
Worker suite: 281 tests passed, 0 failed.

### What this does not prove

This is a focused synthetic test of one REST resource (attendance), not a full reproduction of the existing PWA. It does not prove the PWA is connected to the Worker, nor does it test all fourteen REST resources, the 14 legacy RPCs, Storage, Edge Functions, Realtime refresh lifecycle, browser reload/session persistence, Android offline queue replay, a real Supabase outage, reverse replication into Supabase, or final failback conflict handling.

The original integration blockers and release gate remain in force. Do not wire the bridge into index.html, configure production secrets, promote production D1, deploy the candidate, or enable teacher traffic until those remaining gates have passed and the user has separately authorized production changes.


## 2026-12-04 — weekly schedule outage-path integration test

Added `cloudflare/worker/test/weekly-schedule-outage.test.js` on the isolated candidate branch. This executes the actual Worker HTTP router, opaque-session login, weekly-schedule PostgREST upsert, source-compatible validation, teacher owner/class authorization, D1 journal/idempotency and manager read path against a fresh in-memory SQLite database.

Verified:
- Teacher A can upsert a synthetic schedule for their assigned class.
- An exact retry is idempotent: the row remains at revision 1 and exactly one journal event exists.
- Manager immediately reads the committed schedule, including its JSON `slots` value.
- A teacher assigned to another class cannot read the schedule.
- Teacher A cannot write a schedule for class B; the request is rejected and no second row is persisted.

GitHub Actions:
- Worker safety run `47306381786`: success; 282 tests passed, 0 failed, 0 skipped. The new weekly-schedule integration test ran as test 261 and passed.
- Backend contract run `47306381814`: success.

This is still a synthetic D1 outage-path test. It does not connect the live PWA, verify actual teacher browser requests, exercise Supabase RPC/Storage/Edge Functions/Realtime, or prove reverse replication/failback. No production service, D1 data, secrets, live PWA file, or teacher traffic was changed.
