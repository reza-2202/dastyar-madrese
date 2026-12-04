# Deep failover review — 2026-12-02

## Scope and safety

This follow-up is a read-only inventory of the connected Supabase catalog and Cloudflare D1/Worker metadata, plus isolated changes to the draft branch.

- No Supabase SQL or data was changed.
- No D1 schema, row, binding, Worker setting, secret, route, or deployment was changed.
- No GitHub Pages deployment, `main` update, PR merge, or teacher traffic switch occurred.
- No school records, passwords, sessions, tokens, file bytes, or Storage objects were read or copied into this report.

## 1. Supabase source catalog

Read-only metadata currently reports 27 public application tables. The verbose table listing exposed column types, nullability, defaults, checks, primary keys and foreign-key metadata. It confirms the source uses PostgreSQL-specific types/semantics that require deliberate translation, including UUID, BIGINT identity, NUMERIC, DOUBLE PRECISION, BOOLEAN, DATE, TIMESTAMPTZ, JSONB and text arrays.

The current schema inventory also confirms the recent homework, classwide homework, achievements, weekly schedule, shared inbox, student photo token and parent-portal-related tables. The source has 29 recorded migrations in the connected project and three active Edge Functions: `teacher-shared-inbox`, `award-certificate`, and `student-photos`.

The previously recorded security audit remains a critical release blocker: broad anonymous table grants/RLS policies and SECURITY DEFINER functions are incompatible with a secure production cutover until the PWA is migrated to an authenticated server-enforced path. Do not revoke the current grants or rewrite production RLS in place while the PWA still uses direct anon-key requests.

## 2. Cloudflare D1 inventory (read-only)

The Cloudflare account currently lists four D1 databases. The D1 list endpoint reported `num_tables: 0` for all four, but direct read-only `sqlite_master` queries proved that this summary field is not reliable for the present inventory. Actual catalog counts are:

| Database | ID | User tables | Non-empty school/application tables |
|---|---|---:|---|
| `dastyar-school-schema-lab-20261201` | `9612752e-ecf5-43ec-b2f4-82a01ce4830e` | 31 | 0 |
| `dastyar-school-backup-restore-test-20261201` | `09a30970-b144-4396-8802-1571af67c45e` | 39 | 2 metadata tables only |
| `dastyar-school-db` | `250807c4-3b80-4b89-bf7e-429f400e3155` | 39 | 2 metadata tables only |
| `dastyar-secondary-db` | `9014d058-34f6-49eb-9cf0-e3d7a72aa1db` | 2 | 0 |

For the schema laboratory, the 31 tables consist of the 27 source public tables, one lab-only auth table, and three replication proof-of-concept tables. All school/application tables are empty; the replication inbox and replicated-row tables are empty; the singleton replication cursor contains its expected one control row. `PRAGMA foreign_key_check` returned no violations.

For both 39-table databases, all school application tables are empty. The only populated tables are `school_api_schema_registry` (20 metadata rows) and `school_migration_state` (one control row). These are infrastructure metadata, not school attendance, student, teacher, homework, evaluation, or document records. The 2-table secondary database is empty.

The 39-table database named `dastyar-school-db` is bound to the existing Worker `dastyar-school-sync-server`. The two-table `dastyar-secondary-db` is bound to `dastyar-secondary-server`. The schema lab database is bound to the isolated Worker `dastyar-school-replication-lab-20261201`. This report only inspected metadata and counts; none of those resources was modified.

## 3. Worker identity and deployment separation

The existing `dastyar-school-replication-lab-20261201` Worker is bound to the schema-lab D1 and has a `REPLICATION_HMAC_SECRET` binding. The staged branch Worker source is a separate authentication/migration foundation and expects a `MIGRATION_TOKEN` for its migration endpoints. Do not assume the deployed replication lab Worker is the staged authentication gateway. The existing school sync Worker and secondary Worker are also separate deployed resources and were not altered.

The staged Worker intentionally returns 501 for REST, Storage, RPC and Functions routes until the complete authenticated data gateway is implemented. This fail-closed behavior is correct for an incomplete gateway; it is not evidence that the PWA can use this Worker today.

## 4. Additional request-boundary hardening

A code review found that the staged login and password-change handlers parsed request JSON without a body-size limit. The migration journal already had a streaming 256 KiB cap, but the authentication endpoints did not.

The staged branch now:
- applies a 4 KiB maximum to login and password-change request bodies;
- uses the existing streaming bounded reader before JSON parsing;
- returns HTTP 413 with `payload_too_large` when the limit is exceeded;
- rejects oversized login requests before rate-limit/credential work;
- rejects oversized password-change requests without revoking the caller's existing session or changing the password.

Two runtime regression tests cover these cases. GitHub Actions run 235 on the branch completed successfully: 35 Worker tests passed, zero failed. PWA install/cache, student-photo cache and homework query-scope guardrails also passed in the same workflow.

## 5. Remaining blockers — no claim of production readiness

The following remain open and must be treated as hard release gates:

1. Full column/default/type/constraint/index/foreign-key parity for all 27 source tables, including a documented decision for every SQLite/PostgreSQL semantic difference.
2. Resolve the frontend reference to `sa_parent_contacts`, which is not present in the current live Supabase public catalog.
3. Review all 23 public functions, 37 RLS policies, triggers, Realtime publication membership and all three Storage buckets, including private object authorization and lifecycle behavior.
4. Implement complete server-side manager/teacher/class authorization for every read, insert, update, delete and bulk operation.
5. Define safe account provisioning, password reset/recovery, session expiry, revocation and migration without copying legacy plaintext passwords.
6. Implement and test all required REST/PostgREST, RPC, Edge Function and Storage behavior or explicitly retire/replace each operation.
7. Preserve teacher-to-manager immediate updates, dashboard counters, realtime subscriptions and safe polling fallback.
8. Prove offline queue replay, retries, idempotency, tombstones, deletes, conflict handling and two-way/return synchronization.
9. Complete synthetic end-to-end workflows against a real isolated D1 binding, not only in-memory test doubles.
10. Validate full backup and restore, including Storage object bytes and a documented rollback rehearsal.
11. Measure D1/Worker quotas, request volume, payload size, latency and PWA device behavior under realistic school workloads.
12. Complete Android Chrome acceptance tests, including offline restart, low storage quota, account switching and photo-cache recovery.

## Decision

**NOT READY TO MERGE, DEPLOY, OR ROUTE TEACHER TRAFFIC.**

The body-size hardening is an isolated improvement, not a production cutover. Keep PR #214 Draft and unmerged. Do not change the existing school Worker, secondary Worker, D1 bindings, Supabase production security, GitHub Pages or teacher links without a separate explicit authorization after all release gates are satisfied.


## 6. Direct column and primary-key comparison

A second pass compared every source table's column inventory and primary key with the live schema-lab D1 using `PRAGMA table_info`:

- All 27 source public tables were present in the lab.
- All 303 source columns were present with exact column names; no missing or extra columns were found in those 27 tables.
- Every source primary key matched the D1 primary key, including the composite-vs-single-column review at table level.
- The five internal source foreign-key relationships represented in the public schema were present in D1 with matching source/target columns; the two homework feedback relationships retain RESTRICT behavior. The sixth, external `profiles.id -> auth.users.id` relationship is intentionally mapped to the lab-only `school_auth_users.user_id`.

This is stronger evidence of structural parity than a table-name-only check, but it does not prove equivalent PostgreSQL behavior. The type and constraint translation still needs explicit review and runtime testing.

### Confirmed type-semantic exception requiring design decision

The source `sa_finance.amount` is PostgreSQL `NUMERIC`, while the D1 lab defines it as SQLite `REAL`. Binary floating-point can round decimal monetary values. Do not treat this as an exact financial-data equivalent. Before any financial records are migrated, choose and test an exact representation (for example integer minor units with a documented currency scale, or validated decimal text) and verify round-trip values and arithmetic. No financial records were copied or modified during this review.

JSONB and PostgreSQL arrays are represented as text in D1; JSON validation checks exist on several columns, but this is not full JSONB/array operator parity. Timestamps and dates are stored as text and require consistent UTC/Jalali boundary handling. These are migration-semantic concerns, not just column-name concerns.

The frontend's `sa_parent_contacts` reference remains unresolved because no such table exists in the live source catalog or the current 27-table D1 reconstruction. Do not invent a schema for it.


## 7. Mandatory compatibility contract: existing manager-controlled teacher passwords

The school owner has explicitly confirmed that the current credential workflow is a required product behavior and must remain:

- The manager creates/sets each teacher's password.
- The manager can view the assigned password in the manager panel.
- Teachers continue signing in using the existing school-app login flow and the credentials assigned by the manager.
- A server/failover migration must not silently replace this with teacher self-service password creation, forced password reset, a new username/email identity model, or a different login screen.
- The manager-visible credential workflow must remain available to the manager after cutover, subject to the same intended manager-only access boundary.

Important distinction: "anonymous/public API access" in this audit refers to database/API requests made with the Supabase anon key without a server-verified user identity and row-level authorization. It does **not** mean that the teacher login screen is absent or that teachers do not enter a password. A login form can exist while the backend still accepts direct anon-key data requests that are not securely bound to the individual teacher's role/class.

The staged Worker currently contains a separate PBKDF2/session-based authentication prototype and a password-change endpoint. This prototype is **not integrated with the school PWA**, and its forced-reset/password-change behavior is **not approved as a replacement** for the current manager-controlled password workflow. Do not deploy or connect it to teacher traffic.

Before implementing any authentication gateway, first map the exact current manager-panel password lifecycle (create, display, edit/reset, disable/delete, teacher login, local/offline behavior, and role/class association). Then design a compatible server-side authorization adapter that preserves the manager's workflow and teacher experience. If safe manager-only password display requires a separate protected credential record or encrypted secret store, prove the full create/read/update/revoke lifecycle with synthetic users before proposing a production change. Never copy real teacher passwords into a lab, GitHub logs, reports, or test fixtures.

**Release gate:** no authentication migration may be merged or deployed until a test proves that (1) the manager can still set and view each teacher's assigned password, (2) the teacher can still sign in using that assigned password, (3) the teacher's permitted class scope is enforced on every server-side read/write, and (4) no other teacher can view another teacher's credential.


## 8. Verified current PWA credential behavior (read-only source inspection)

A read-only inspection of the current `main` branch `index.html` confirms the existing login workflow that must be preserved:

- The login screen has separate manager and teacher modes.
- The teacher login flow selects a user record from the locally cached `cache.users` list, matches the entered username, and compares the entered password with `u.password` in the browser.
- Online user refresh calls `sa_users.select('*')`, which includes the password field; user records are also cached for offline use.
- The manager panel contains a dedicated "مدیریت معلمان و حساب‌های کاربری" page where a manager can edit each teacher's username/password.
- There is also a local-storage teacher-password override mechanism for offline/local behavior.

This confirms that the current teacher password is not merely a new Worker login credential. It is part of the existing PWA's user record, manager workflow, browser-side login check and offline cache. Replacing it with the staged Worker's PBKDF2/session flow as-is would break compatibility: the staged prototype has a different user store, different password lifecycle, forced-reset semantics and session model.

### Exact meaning of the "open/anonymous access" concern

The word "anonymous" does **not** mean the PWA has no login form. It means the browser's Supabase anon API key can be used to call database endpoints without the server proving which teacher is making the request. If the table's grants/RLS policies allow that request, a caller can query rows directly, regardless of the app's visual login screen.

Because the current PWA fetches all `sa_users` rows including `password` and performs the comparison in JavaScript, the existing design may expose manager-assigned teacher credentials to any client that can make the same permitted table query. The role check and class filtering in the browser are not a substitute for server-enforced row-level authorization. This is the security problem to solve; it is **not** a request to remove manager-controlled passwords.

### Required migration design

The compatible design must preserve:
1. Manager creates, edits and views each teacher's assigned password in the manager panel.
2. Teacher uses the same familiar teacher login experience and assigned password.
3. Offline login continues to work within the currently intended offline behavior.
4. The backend, not just JavaScript UI filters, enforces the manager/teacher role and teacher class scope for every data operation.
5. Teacher clients never receive the credential list for other teachers or manager-only credential material.

Do not simply keep `SELECT * FROM sa_users` open to anonymous clients to preserve the UI. Instead, design a manager-authorized credential-management operation and a compatible teacher-login verification operation. If manager visibility of the original password must remain literal (rather than reset-only), the system needs a carefully protected recoverable credential representation, such as authenticated encryption with a manager-only key boundary; one-way password hashes alone cannot display the original password. This architecture must be proved with synthetic users and offline tests before any production change.
