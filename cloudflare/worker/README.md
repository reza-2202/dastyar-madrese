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
- fail-closed 501 responses for REST, Storage, RPC and Edge Function routes not yet implemented.

It deliberately has **no public sign-up or account creation endpoint**. Users must be provisioned through a reviewed administrative process; no legacy plaintext password is copied. The auth table schema already exists in the school D1 bootstrap migration. Migration `0002_school_auth_rate_limits.sql` adds only the rate-limit table.

## Not ready for teacher use

This stage does not implement:
- a verified teacher/manager enrolment and recovery process;
- table-specific REST compatibility and authorization;
- schema parity / missing `sa_parent_contacts` resolution;
- the ten RPC contracts;
- Storage and the three Edge Function equivalents;
- Realtime replacement / measured polling;
- durable offline queue, conflict resolution, tombstones and return sync;
- full browser, security, load, backup and rollback acceptance tests.

Do not deploy this Worker or direct teacher traffic to it until every item is completed and accepted in the compatibility checklist.

## Local checks

Requires Node.js 20+:

```sh
npm test
```

The test suite is a first safety-contract suite, not a production acceptance suite.
