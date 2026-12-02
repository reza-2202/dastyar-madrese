# Teacher failover API compatibility matrix — 2026-12-02

This document records the remaining compatibility work between the existing school PWA and the isolated Cloudflare Worker. It is intentionally a readiness gate: it does not enable routing or alter production services.

## Current decision

**Teacher traffic must remain on the existing Supabase endpoint.** The current Worker is not a drop-in Supabase replacement. Its data routes deliberately return HTTP 501. The Worker health endpoint now explicitly reports:
- `api_ready: false`
- `baseline_complete: false`
- `teacher_traffic_enabled: false`

A successful `/health` response proves only that the Worker can answer a health request. It does not prove that the school API or data mirror is ready.

## PWA API surface that must be supported

### PostgREST table API

The PWA uses these 19 table resources:
`sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_parent_contacts`, `sa_scores`, `sa_student_guidance`, `sa_students`, `sa_users`, `sa_weekly_schedules`, `sa_evaluations`.

The custom PWA client sends `GET`, `POST`, `PATCH`, and `DELETE` requests under `/rest/v1/<table>`, including query filters, selection, ordering, limits, range pagination, conflict/upsert behavior and `Prefer: return=representation|minimal`. The current Worker does not implement this interface.

### RPC functions

The PWA calls these 10 RPC functions:
- `get_parent_portal_package_mode`
- `get_teacher_parent_link_permission`
- `issue_sa_student_photo_token`
- `publish_parent_portal_package`
- `refresh_parent_portal_package`
- `sa_achievements_save`
- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_parent_portal_access`
- `set_teacher_parent_link_permission`

Several RPCs receive username/password values in their arguments and enforce school-specific authorization. A generic SQL-to-D1 translator is not sufficient; each function's semantics and role restrictions need an explicit implementation and tests.

### Storage and Edge Functions

- Supabase Storage bucket used by the PWA: `teacher-documents`.
- Student photo handling calls `/functions/v1/student-photos` and uses the `issue_sa_student_photo_token` RPC.
- Award certificate handling calls `/functions/v1/award-certificate`.
- The Worker currently returns 501 for `/storage/*`, `/rpc/*`, and `/functions/*`.

Private/public access rules, signed URLs, upload size/type validation, delete behavior, and file ownership must be preserved before these features can work during failover.

### Realtime

The manager/teacher dashboard listens on Supabase Realtime channel `dastyar-school-dashboard-live-counters` for changes across 17 tables. The current Worker has no equivalent change stream. Any fallback must provide a tested low-latency update mechanism without weakening role visibility or flooding D1 with polling.

## Browser compatibility and CORS

The Worker currently allows only `GET,POST,OPTIONS` and `Content-Type,Authorization` in its CORS response. The existing PWA PostgREST client needs additional methods and headers, including `PATCH`, `DELETE`, `apikey`, `Prefer`, `Range`, and related request headers. CORS must be updated only together with the actual authenticated API implementation and strict origin checks; broad wildcard CORS is not an acceptable shortcut.

## Data and failback gates

Before `api_ready` can ever become true:
1. Reconcile all source tables, columns, defaults, indexes, constraints and foreign-key semantics; explicitly resolve the PWA's `sa_parent_contacts` reference.
2. Seed a consistent baseline from the primary without copying live credentials or secrets into an unprotected location.
3. Preserve manager and teacher role/class scope and the current login workflow. Teacher sessions must never be able to read other teachers' credentials.
4. Implement PostgREST query semantics and per-resource authorization; do not expose unrestricted SQL.
5. Implement and test each RPC, Storage operation and Edge Function used by the PWA.
6. Replace Realtime with a measured, role-safe change notification mechanism.
7. Make all writes durable and idempotent with stable event IDs; preserve deletes as tombstones and define ordering/conflict policy.
8. Fence writes during failback, replay once, verify row counts/checksums and only then return traffic to Supabase.
9. Demonstrate outage, recovery, duplicate replay, partial replay, stale baseline, auth failure and worker failure in isolated E2E tests.

## Existing optimizations already covered by CI

The current branch includes conservative coalescing for identical concurrent GETs, coalescing for full attendance fetches, removal of an unused exact-count request on attendance pagination, and IndexedDB caching of student photo Blobs keyed by user and photo path. These changes do not replace the backup API and must remain independent of failover routing.

## Activation rule

No client-side endpoint switch is permitted until all the gates above pass and an authenticated readiness response proves that the API contract version, schema version, baseline epoch and teacher-traffic switch are valid. A generic `ok: true` or database-connected health check is never sufficient.


## Verified live Edge Function inventory (read-only, 2026-12-02)

The connected Supabase project currently reports three ACTIVE Edge Functions, all with platform JWT verification disabled. The Worker/PWA migration must preserve their own application-level authorization and request contracts; the mere fact that a function is active does not make it safe to proxy without an explicit equivalent.

- `student-photos`: accepts a token from `sa_student_photo_tokens`; teacher class scope is checked before list/upload/delete; JPEG uploads are capped at 256 KiB and stored in `student-photos`; photo rows in `sa_students.photo_path` are updated and old objects may be removed.
- `award-certificate`: authenticates through `sa_achievements_auth` using username/password arguments; supports save/share/delete-student/delete-award-file; writes certificate PNGs and removes files in `teacher-shared-inbox`; manager/teacher class ownership checks are applied in the function.
- `teacher-shared-inbox`: uses hashed one-time/bootstrap and teacher tokens; manager creates teacher tokens; teachers upload files up to 15 MiB; manager lists, changes status and deletes; files are stored in `teacher-shared-inbox` and metadata is kept in `sa_shared_inbox_files`.

Security-sensitive tables involved include `sa_student_photo_tokens`, `sa_shared_inbox_tokens`, `sa_shared_inbox_bootstrap`, and `sa_shared_inbox_files`. Do not expose token tables through ordinary PostgREST table routes or copy raw bearer/bootstrap tokens into the generic replicated row API.

The current Worker has no equivalent implementations for these three functions. They remain a hard blocker for `api_ready`.

## Stage 1 live-schema findings (read-only audit, 2026-12-02)

A fresh metadata-only inventory confirmed that 18 of the 19 direct PWA table resources exist in the live public schema. `sa_parent_contacts` is referenced by the PWA but is absent from the live schema. It remains explicitly blocked; no guessed table was created. See `docs/LIVE_SUPABASE_API_AUTH_AUDIT_2026-12-02.md` for the live table inventory, exact RPC signatures, RLS policy findings and sensitive-table boundaries.

The experimental Worker now has a generated metadata validation contract at `cloudflare/worker/src/live-api-schema.js` for the 18 existing PWA resources. It excludes the legacy plaintext `sa_users.password` field, marks `sa_parent_contacts` as missing, and keeps token/bootstrap tables outside the generic resource list. Unit tests cover those safety invariants.

The existing side-effect-free PostgREST query parser has also been tightened to use the verified 18-table/212-column metadata allowlist: it rejects the absent `sa_parent_contacts` relation, RPC-only tables on generic REST routes, and the legacy plaintext `sa_users.password` column. Parser tests now cover those boundaries. The parser is still deliberately not connected to HTTP routes; authorization and durable CRUD are not yet implemented.

A source inspection of `index.html` confirmed the current PWA login is a browser-side comparison against `sa_users.password`, with the public publishable key used as the bearer credential. The Worker uses PBKDF2-backed user records and opaque sessions. The health endpoint now explicitly blocks readiness on `pwa_password_login_bridge_not_implemented`; do not expose plaintext passwords to fake compatibility. A trusted server-side hash migration plus an experimental-branch PWA adapter is required before authenticated REST/RPC routes can be enabled.

The Worker health response now names the individual API blockers instead of collapsing them into one generic API-incomplete flag:
- PostgREST table API not implemented
- RPC compatibility not implemented
- Edge Functions not implemented
- Realtime replacement not implemented
- manager/teacher/class-scope authorization not verified
- `sa_parent_contacts` schema unresolved

This is contract inventory and safety groundwork, **not** an implementation of the data API. All data routes still return 501; `api_ready` and teacher traffic remain false. The new schema contract must not be interpreted as permission to expose the tables.



### Follow-up: parent-contact resource parity

The PWA's `sa_parent_contacts` feature has been traced to its concrete `saveParentContact()` row shape in `index.html`. It is now represented as a typed D1 table by migration `0011_school_parent_contacts_exact_pwa_shape.sql` and included in the Worker query allowlist contract. This preserves the feature on the backup side instead of treating the missing live Supabase relation as a reason to drop it. The D1 API registry remains disabled pending authenticated CRUD and class-scope authorization. Reverse failback remains blocked for this resource until an approved destination mapping exists in the primary Supabase schema; no guessed Supabase table or migration has been created.


## Follow-up: branch-only server-side auth mirror source (2026-12-02)

Added `supabase/migrations/20261202224200_school_auth_replication_revision.sql` and `supabase/functions/school-auth-sync/index.ts` on the isolated failover branch.

- The migration adds a monotonic `auth_revision` to `sa_users`, incremented only when username, legacy password, role, or class scope changes.
- The Edge Function reads credentials only server-side, derives PBKDF2-SHA256 hashes (310,000 iterations, random per-user salt), and sends only hash material through the existing timestamped HMAC `/replication/auth-users` receiver.
- The receiver already validates source/epoch/standby fencing and stores only PBKDF2 hashes; changed source revisions revoke prior sessions.
- No plaintext password is included in the replication payload or response, and no credentials are logged.
- The function has not been deployed, the migration has not been applied to Supabase, no Worker secret has been set, and no auth user has been copied to D1. The source is not yet scheduled automatically.
- The current PWA still uses its legacy browser-side password comparison and has not been adapted to Worker sessions. This bridge alone does not make teacher login compatible.

### Remaining work before auth can be called complete

1. Review and test the migration and Edge Function in an isolated Supabase branch.
2. Add a scheduled, secret-protected invocation and handle deleted/disabled teacher accounts.
3. Build the PWA session adapter on the isolated branch while preserving offline behavior and Supabase-primary routing.
4. Implement authenticated, class-scoped PostgREST CRUD and the required RPC/Storage/Function contracts.
5. Verify real baseline, live changes, failover writes, failback replay and checksums before enabling any teacher traffic.


## Follow-up: authenticated read-only PostgREST gateway (2026-12-02)

Added `cloudflare/worker/src/postgrest-read.js` and wired only `GET /rest/v1/<table>` through the existing opaque bearer-session authentication.

- Manager reads are allowed only after the Worker has been promoted to `backup_active`, the baseline is complete, and that table's API registry entry is explicitly enabled.
- Teacher reads are class-scoped. Tables without a direct `class_id` use the student-to-class relation; teacher profile reads are restricted to the authenticated username; finance is manager-only; documents and weekly schedules also enforce teacher ownership; message reads are limited to the authenticated recipient/sender or assigned class.
- The generic schema allowlist excludes `sa_users.password` and sensitive token/bootstrap tables.
- Range pagination and the reviewed filter/order/projection subset are supported.
- All non-GET REST methods remain HTTP 501. RPC, Storage, Edge Functions, and Realtime remain closed. This is not yet a full PWA API.

Eight focused Node tests were added for class scoping, secret-column exclusion, manager-only finance, baseline gating and disabled-resource gating. A dedicated branch workflow was added for the Worker suite; GitHub has not reported a run for the new workflow yet, so the repository CI result remains unverified.

The live standby still has `authority_mode=standby`, `baseline_complete=0`, zero auth users and zero enabled API resources. Consequently, this new route cannot serve school data now; it returns 503 until the reviewed baseline, promotion and per-resource gates are satisfied. No production Worker deployment or teacher traffic change was made.


### Scheduled auth mirror hook

The isolated Worker source now has a `scheduled()` handler that invokes the trusted auth-sync Edge Function only when both `AUTH_SYNC_FUNCTION_URL` and `AUTH_SYNC_TRIGGER_SECRET` are present. Tests cover the fail-closed default. The deployed Worker still has only a `fetch` handler and zero Cron schedules, so this automation is source-only and not running.


## Follow-up: safer complete auth snapshot and retry semantics (2026-12-02)

The isolated auth mirror now uses a complete-snapshot protocol:

- Every run has a unique sync_id; pages are sent in batches of at most 50.
- The Edge Function uses keyset pagination (id > last_id) rather than offset pagination, preventing a concurrent deletion in an earlier page from shifting later rows and causing a still-valid teacher account to be skipped.
- Only the final batch is marked final_batch=true. If the source has an exact multiple of 50 users, an empty final batch closes the snapshot.
- The Worker disables accounts absent from the complete snapshot and revokes their sessions in the same D1 batch. A failed/incomplete source read never sends the final marker, so it cannot disable accounts.
- D1 migration 0012_school_auth_snapshot_fencing.sql adds the per-user snapshot marker.
- Auth session revocation is now conditional on a genuinely newer source revision; retries of an unchanged account do not log the teacher out.
- Worker tests cover empty final batches, non-final empty batch rejection, missing-account revocation, stale disable events and unchanged revision retries.

Validation on the isolated branch:
- Worker safety suite: passed.
- Full failover contract workflow, including PWA guardrails and Deno type checks: passed.
- PostgreSQL outbox and isolated SQLite/D1 migration workflow: passed.

These are source and CI results only. The migration and Edge Function remain undeployed; no production auth account was mirrored. This still does not implement the PWA session adapter, authenticated write API, RPCs, Storage access, or Realtime replacement.
