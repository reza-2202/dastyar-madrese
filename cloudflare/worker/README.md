# School failover Worker — staged implementation

This directory is the source-controlled implementation for the **personal school** failover Worker only.

## Safety boundary

- Target Worker: `dastyar-school-sync-server`.
- Target D1: `dastyar-school-db`.
- Never use `dastyar-secondary-server` or `dastyar-secondary-db` here.
- This branch is not deployed to Cloudflare and is not connected to the public Pages app.
- Supabase remains the source of truth.
- No production records, teacher passwords, student data, or Storage objects are imported by these files.

## Current stage: authentication foundation only

`src/index.js` implements:
- health check;
- PBKDF2-SHA256 password verification (salted, per-user iteration count);
- opaque random bearer sessions stored as SHA-256 token hashes;
- session expiry, revocation, logout and password change;
- role and class-scope fields in the authenticated principal;
- login attempt throttling backed by D1;
- security audit events;
- fail-closed 501 responses for REST, Storage, RPC and Functions routes not yet implemented.

It deliberately has **no public sign-up or account creation endpoint**. Users must be provisioned through a reviewed administrative process. Do not copy the legacy `sa_users.password` field into the new password store: inspect the legacy format and require a secure reset/provisioning flow.

## Verified compatibility audit

See [FAILOVER_READINESS_AUDIT_2026-12-01.md](../../docs/FAILOVER_READINESS_AUDIT_2026-12-01.md) for the read-only comparison against the live school Supabase schema, including the 27 tables, 23 public functions, 37 RLS policies, three Storage buckets, D1 differences, and release gates.

## Production security blocker confirmed (2026-12-02)

A read-only audit of the connected school Supabase project confirmed broad `anon` table grants, permissive `public`/`anon` RLS policies, anonymous execution of multiple public functions, and legacy browser-side password comparison against `sa_users.password`. The current PWA is still dependent on anonymous direct Supabase requests, so revoking `anon` now would break the school app. Do not apply a blanket revoke or change production policies until the PWA is migrated to an authenticated gateway and all manager/teacher/class authorization, realtime, offline queue, Storage and rollback tests pass. See [production Supabase security audit and safe cutover plan](../../docs/PRODUCTION_SUPABASE_SECURITY_AUDIT_2026-12-02.md). No production changes were made.

## Not ready for teacher use

The authentication foundation is not a production replacement. Still required:
- complete exact schema parity (types, nullability, defaults, constraints, indexes and relations);
- a secure, reviewed account provisioning and recovery process;
- table-specific REST compatibility and server-side manager/teacher/class authorization;
- implementation and tests for all relevant production database functions and trigger behavior;
- Storage compatibility for all three buckets and verified file transfer;
- replacement strategy for Supabase Realtime;
- durable offline queue, cursoring, idempotency, deletes/tombstones, conflict resolution and return sync;
- D1-backed integration, security, load, backup and rollback acceptance tests.

Do not deploy this Worker or direct teacher traffic to it until every release gate in the audit is closed and the end-to-end rehearsal passes.

## Local checks

Requires Node.js 20+:

```sh
npm test
```

The current suite is a first safety-contract suite, not a production acceptance suite.
