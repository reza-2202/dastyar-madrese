# Existing PWA → standby adapter gate — 2026-12-04

## Scope and safety

Read-only source audit of the exact current `main` PWA (`index.html`, blob `99ac638f11e4374c8ea9a0fbdbc8ead34cd14b70`) against the isolated standby Worker. This document does not modify the PWA, Supabase primary, production Worker, D1 data, secrets, or teacher traffic.

## Findings from the current PWA source

1. The PWA does not use the official Supabase JS client at runtime. It defines a custom Supabase-compatible REST client in the first inline script (approximately lines 47–565).
2. That client sets `Authorization: Bearer <Supabase anon key>` and `apikey: <Supabase anon key>` for ordinary PostgREST calls. Its active endpoint is fixed from the configured Supabase URL.
3. The existing `doLogin()` flow (approximately lines 3019–3097) reads `sa_users`, locates the account in the local/cache data, and compares `u.password` in the browser. The resulting password is retained in `window.__dastyarSessionPassword`; the remember-login helper stores username/password in localStorage when selected.
4. The Worker does not accept that legacy browser credential model. Its login endpoint derives/validates PBKDF2 password hashes and issues an opaque bearer session; subsequent requests require that session and validate account revision, role, and class scope.
5. The existing `sb.rpc(...)` calls forward the PWA's legacy `p_username` and `p_password` argument shape. All 14 application RPCs are deliberately disabled in the Worker.
6. The current PWA also calls Supabase Storage, three Edge Functions, and Supabase Realtime directly. Those are not replaced by a simple REST endpoint switch. Binary document uploads may remain queued/deferred during an outage as agreed, but the other workflows need explicit parity or a tested, clearly bounded deferral.
7. The existing IndexedDB offline queue is tied to the configured Supabase endpoint and anon-key headers. Replaying those queued writes against the Worker without an authenticated, idempotent adapter would be unsafe.

## Consequence

A DNS change, endpoint substitution, or Worker proxy alone cannot make the existing application fail over safely. It would send the wrong authorization scheme, preserve browser-supplied legacy passwords, and leave RPC/Realtime/Edge Function paths incompatible. It could also replay old queued mutations without the Worker authority epoch and idempotency contract.

## Required implementation sequence (same PWA; no UI redesign or new app)

1. Add an internal transport/auth adapter to the existing PWA source while preserving its URL, visible login form, roles, and UI. The adapter must use the existing username/password inputs to authenticate to the Worker only when the primary is confirmed unavailable; it must not persist the opaque Worker bearer in localStorage or IndexedDB.
2. Keep the current Supabase primary path unchanged in normal operation. Detect primary failure with bounded probes and hysteresis; do not switch on a single timeout or generic application error.
3. Define a per-operation allowlist for Worker REST routes. Require exact class/role checks, mutation idempotency keys, authority epoch fencing, and response/error semantics before routing a table operation to D1.
4. Convert each PWA RPC individually to a session-aware implementation, or keep that specific workflow explicitly unavailable during outage. Never pass legacy browser credentials through as Worker authorization.
5. Keep teacher-document binary uploads queued locally during outage; do not claim that file contents are backed up until a verified object mirror exists. Preserve metadata semantics and retry safely after primary recovery.
6. Replace the dashboard Realtime channel during standby with authenticated, scoped, bounded polling and prove that manager dashboards refresh after teacher writes and deletions. Restore the primary Realtime channel on failback.
7. Implement recovery as a fenced two-way handoff: stop new standby writes, drain/verify the reverse journal, resolve conflicts explicitly, confirm the primary watermark, then switch the existing PWA back to Supabase. Never merge by last-write-wins without source revision/authority checks.
8. Test the complete existing login and workflows against disposable primary/standby environments, including outage, reload, duplicate retries, manager visibility, role/class isolation, primary recovery, and return to primary.

## Release gate

Until the above sequence passes end-to-end, the standby must remain non-promoted: `api_ready=false`, `baseline_complete=false`, `reverse_sync_ready=false`, and `teacher_traffic_enabled=false`. Do not deploy/promote this candidate or apply its migrations to the production primary as a substitute for integration testing.

## Decision

The backend-only candidate is isolated and its current CI is green, but it is not yet a usable standby for the current PWA. Completing failover necessarily requires a carefully scoped internal JavaScript change in the existing `index.html` (not a visual redesign, new URL, or second app), plus the missing server compatibility work. Keeping `index.html` byte-for-byte identical means the current client cannot authenticate to or use the standby.
