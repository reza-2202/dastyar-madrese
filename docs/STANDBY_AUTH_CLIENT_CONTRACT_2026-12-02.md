# Standby authentication client contract — 2026-12-02

## Scope and safety
This is a branch-only prototype. It does not modify the school PWA entry file, deploy a Worker, configure secrets, or enable teacher traffic. The adapter holds a bearer token in memory only; it deliberately does not persist passwords or tokens in localStorage, sessionStorage, cookies, or URLs. A page reload therefore requires a fresh login until a reviewed secure persistence design is approved.

## Existing Worker endpoints verified in this branch
- `POST /auth/login`: accepts JSON `{username,password}`; returns an opaque random bearer token, expiry, and role-scoped user summary. Password verification uses PBKDF2-SHA256 (310,000 iterations); only the SHA-256 token digest is stored in D1.
- `GET /auth/me`: validates the bearer session and returns the user summary.
- `POST /auth/logout`: revokes the current session.
- `POST /auth/password`: password change requires the current password and a new password of at least 12 characters; all sessions are revoked after change.

## Browser integration contract
The adapter in `cloudflare/worker/src/standby-auth-client.js` accepts only an HTTPS Worker origin, sends credentials only to `/auth/login`, sets `cache: no-store` and `credentials: omit`, and keeps the returned token private in a closure. It exposes `login`, `restore`, `logout`, `getSession`, and `clear`. It does not intercept Supabase requests or switch the live PWA backend.

## CORS correction
The Worker already validates and accepts bearer Authorization headers on authenticated routes, but its preflight allow-header list did not include `authorization`. This branch adds it so browser calls to `/auth/me` and `/auth/logout` can pass CORS preflight. This does not change current live-site behavior because the Worker is not deployed and the PWA is not wired to it.

## Release blockers remain
The PWA still uses its existing Supabase login and direct Supabase REST, RPC, Storage, Edge Function, and Realtime paths. This adapter is not a drop-in replacement for those services. Do not route any teacher or manager traffic to the Worker until data API parity, authorization scopes, storage, realtime, replication, failback, migration state, and end-to-end tests are complete. No production secrets, database migrations, Worker deployment, or scheduled jobs were changed by this prototype.
