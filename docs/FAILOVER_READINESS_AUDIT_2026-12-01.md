# School failover readiness audit — 2026-12-01

## Scope and safety boundary

This audit is read-only against the production Supabase project and the school-specific Cloudflare D1 database. It does not copy, modify, or delete school records. The Worker source changes remain on `failover-hardening-20261201`; nothing in this document authorizes deployment, D1 migration application, Pages changes, Supabase writes, or teacher traffic switching. The commercial Worker and database are out of scope.

## Verified production Supabase inventory

Read-only catalog inspection on 2026-12-01 found:

- 27 public application tables.
- 23 public application functions (including trigger/helper functions); one trigger on `sa_student_guidance` synchronizes homework tasks after insert/update.
- 37 public RLS policies.
- 3 Storage buckets:
  - `student-photos`: private, JPEG only, 256 KiB limit.
  - `teacher-documents`: public, PDF/DOC/DOCX/JPEG/PNG/WEBP/MP4, 15 MiB limit.
  - `teacher-shared-inbox`: private, PDF/DOC/DOCX/JPEG/PNG/WEBP, 15 MiB limit.
- Application records are already present in Supabase; this is not an empty database. Examples include 5,391 attendance rows, 284 students, 772 evaluations, 473 activities, 117 documents, 49 discipline rows, and 45 individual homework tasks. No data has been copied to D1.

The exact table/column inventory is available from the live schema catalog; do not infer schema equivalence from matching table counts.

## D1 comparison findings

The school D1 database contains the 27 application table names plus failover/auth support tables. It contains no school application records. Important differences remain:

1. Several PostgreSQL booleans are represented as SQLite TEXT rather than constrained INTEGER 0/1 (for example attendance notice approval, achievements manager-hidden, messages share-enabled/read state, parent package enabled, shared-inbox flags).
2. PostgreSQL JSONB and text[] values are represented as TEXT. This requires explicit JSON validation and compatible serialization at the API boundary.
3. PostgreSQL NUMERIC finance amount is represented as SQLite REAL, which can introduce precision loss for monetary values.
4. Many legacy primary-key columns in D1 are nullable at the column declaration level even though they are primary keys; schema rebuild/verification is needed.
5. The current D1 schema does not yet reproduce all PostgreSQL checks, unique constraints, foreign keys, delete behavior, defaults, and indexes.
6. The auth tables are only a foundation. No teacher/manager accounts have been provisioned and no production password material has been copied.
7. The Worker migration journal is not a production CRUD adapter. It accepts a limited allowlist into a journal, but it does not yet safely apply and reconcile the complete school data model.
8. The Worker source currently returns 501 for REST, Storage, RPC, and Functions endpoints. This is intentional fail-closed behavior; it is not app-compatible yet.
9. The current journal allowlist omits several production tables (including profiles, teacher_entries, sa_users, sa_messages, sa_documents, shared-inbox and photo-token tables). This must be reconciled with a complete data/permission model before any sync.
10. Cursor semantics, idempotent application, deletes/tombstones, conflict handling, return sync, and offline queue replay are not yet complete.

## Function and security compatibility

The production database exposes 23 public functions, not merely ten. These include authentication/authorization helpers, achievement operations, birthday reminders, parent-portal package operations, shared-inbox token operations, photo-token issuance, Jalali date conversion, and the homework synchronization trigger function. Each function needs its signature, body, security-definer status, grants, and row-scope behavior reviewed before implementing a compatible route.

The 37 RLS policies are not a single uniform policy. They include authenticated manager/teacher restrictions and multiple app-facing anon/authenticated policies. A Cloudflare replacement must implement equivalent authorization in server-side code; copying table data alone is insufficient.

## Storage compatibility

Three buckets have different privacy and MIME/size policies. A compatible replacement needs a storage backend, private-object authorization, signed/short-lived access for private content, upload limits, MIME validation, path ownership rules, and a migration/rollback plan. Public URLs in existing document metadata must not be assumed to map to a new object store. No R2 bucket has been created and no files have been copied.

## Current staged Worker security work

The branch includes an initial password/session foundation, rate-limit migration, audit events, CORS allowlist, fail-closed data routes, and contract tests. GitHub Actions for commit `7e2c2ae9aed771ae3350a564377285ceaab92ff3` completed successfully. These are unit/contract checks only; they are not D1 integration tests and do not establish production compatibility.

## Release blockers (must all be closed before publication)

- Complete exact D1 schema parity, including types, NOT NULL, defaults, checks, unique indexes, foreign keys, and delete semantics.
- Implement and test all production CRUD/query behavior with server-enforced manager/teacher/class scopes.
- Implement all 23 relevant public functions and the homework trigger behavior, or prove that specific functions are unused and safely excluded.
- Implement the 3 Storage bucket behaviors and file transfer/verification plan.
- Reconcile all 27 tables and any auth/profile mappings; define account provisioning without exposing existing password hashes.
- Implement complete journal ingestion/application, stable cursoring, idempotency, deletes/tombstones, conflict resolution, and return sync.
- Implement offline queue behavior and recovery after intermittent connectivity.
- Add D1-backed integration tests for valid/invalid login, session expiry/revocation, password change, role/class isolation, all table operations, all RPC equivalents, file access, and round-trip sync.
- Run a non-production end-to-end rehearsal using synthetic data, compare row counts and checksums, and verify rollback.
- Confirm Worker/D1/Storage quota and CPU costs for expected school usage; no paid resources may be created without explicit approval.
- Preserve the existing Worker endpoints/protocol and verify the current deployed script before any replacement.

## Explicit non-deployment statement

As of this audit, the production Supabase project is unchanged, D1 has no real school data, the new Worker source is not deployed, D1 migrations are not applied, GitHub Pages/main are unchanged, and teacher traffic is not switched. The failover is not ready for publication or connection.


## Frontend integration findings (actual `main/index.html` inspected via Git blob)

The live app source is a 1.8 MB single-page HTML file. The relevant integration is not a standard full Supabase Auth flow:

- It defines `SB_URL` as the current Supabase project URL and uses a publishable key in browser code.
- The inline client wrapper constructs PostgREST-style requests under `/rest/v1` and Storage requests under `/storage/v1`. Its query-builder surface includes select, eq, in, limit, range, order, maybeSingle, insert, upsert/on_conflict, update and delete.
- The current `doLogin()` downloads up to 500 `sa_users` rows, compares the entered password in browser JavaScript against the returned `password` field, then stores the selected user object and password in browser state. The remembered-login feature can store the password in localStorage.
- The offline queue stores table/method/payload/filter/URL/header metadata and replays queued requests when online. A new backend must preserve the queue protocol or safely migrate its stored entries; simply changing the base URL is not sufficient.
- The app directly uses 19 distinct table names through `.from()`, including `sa_parent_contacts`. That table does not exist in the inspected live Supabase public schema. It is an existing application/schema drift issue and must be resolved explicitly; a fallback must not silently invent or drop the data.
- The app invokes 10 distinct RPC names and three distinct Edge Function routes: `award-certificate`, `student-photos`, and `teacher-shared-inbox`.
- The app directly uses the `teacher-documents` Storage bucket. It also has app features that refer to private student-photo and teacher-shared-inbox storage behavior through Edge Functions/tokens.

### Consequence for the same-link requirement

The existing frontend does not send the new Worker session token with normal table operations. Its current `Authorization` header is the publishable key. The new Worker authentication foundation therefore cannot be switched on by changing only `SB_URL`. A coordinated frontend change is required: login must obtain a Worker session, every online REST/Storage/function request must attach that session, logout/password reset must revoke/rotate it, and offline queue replay must use the current valid session without exposing credentials in queued payloads. This must be tested before the Pages entry file is changed.

The browser-side legacy password comparison and localStorage remembered-password behavior also need to be removed or redesigned. A direct D1 mirror that leaves the same public table access pattern would preserve a serious credential/data exposure risk.

### Confirmed feature compatibility surface

- 19 direct `.from()` table names (not counting internal RPC-managed tables).
- 10 distinct RPC names: `get_parent_portal_package_mode`, `get_teacher_parent_link_permission`, `issue_sa_student_photo_token`, `publish_parent_portal_package`, `refresh_parent_portal_package`, `sa_achievements_save`, `sa_birthday_reminders_dismiss`, `sa_birthday_reminders_list`, `set_parent_portal_access`, `set_teacher_parent_link_permission`.
- 3 distinct Edge Function routes: `award-certificate`, `student-photos`, `teacher-shared-inbox`.
- 1 directly used Storage bucket: `teacher-documents`; the other two production buckets still need a decision because tokenized Edge Function paths use their own storage operations.

Do not switch the frontend URL until the compatibility adapter and auth changes pass a synthetic end-to-end test with offline replay.
