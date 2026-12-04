# Stage 8 — Edge Functions and side-effect contract audit
Date: 2026-12-04
Scope: read-only audit of the three active Supabase Edge Functions used by the school PWA. This is an audit closure, not an implementation or production-readiness acceptance.

## Evidence and method
- Inspected live Edge Function source through Supabase management API:
  - `student-photos`, version 4, SHA-256 `8cd998c0008184d4f6e96431df0dcab72ad126ab6737660c731ee07ee6856c04`
  - `teacher-shared-inbox`, version 6, SHA-256 `6484a817957ef4636b5879cab551979b6436f1239c171cad86869d3e9a0dbf4d`
  - `award-certificate`, version 4, SHA-256 `a0c1a3b8dd7fd2bc7f19581fd155868e5e8a9e8a2086f8445c2874ac44a5e3f81a`
- Read-only SQL inspected supporting table columns/RLS state and the three helper RPC definitions and ACLs.
- No file contents, student records, credentials, or secret values were read.
- All three functions are ACTIVE and configured with `verify_jwt=false`; therefore their in-function custom authentication is the effective boundary. All three use service-role access internally.
- Supporting tables inspected have RLS enabled and no policies returned by `pg_policies`; access is therefore through the service-role Edge Function paths, not direct client table policies.
- Helper RPC execute ACLs are restricted to `postgres` and `service_role` for the three inspected helper functions.

## Function-by-function contracts

### 1. `student-photos` (v4)
Actions/contracts:
- Multipart POST upload: app token, student UUID, JPEG file; max 256 KiB; MIME and JPEG magic bytes checked; random object path; uploads to private `student-photos`; updates `sa_students.photo_path`; returns path and 24-hour signed URL.
- JSON POST `list`: authenticates token; teachers restricted to their class IDs; other recognized elevated roles receive the full photo list; returns 24-hour signed URLs.
- JSON POST `delete`: checks student class access, removes Storage object, then clears `photo_path`.
- Token table `sa_student_photo_tokens` has 12-hour expiry; source checks expiry. Token value is stored and queried in plaintext (not a hash).
- Class authorization helper treats `admin` and `manager` as global; other roles rely on class membership. There is no explicit role allowlist at the function boundary.

Findings:
- No retry/backoff or request idempotency key. Upload uses a random path, so a client retry after an uncertain response can create a second object.
- Upload updates the database before removing the old object; old-object removal errors are ignored and may leave orphan files.
- Delete removes the object before clearing the database path. If the DB update fails, the row can retain a path to a missing object.
- Token last-used timestamp update errors are ignored.
- List is capped at 1,500 rows; behavior beyond that cap is not paginated.
- Origin is restricted to the configured GitHub Pages origin when an Origin header is present; absent Origin is not rejected. This is not a substitute for token authentication.

### 2. `teacher-shared-inbox` (v6)
Actions/contracts:
- Multipart POST upload: active teacher token; max 15 MiB; allowlisted PDF/Word/JPEG/PNG/WebP; random object path; inserts metadata into `sa_shared_inbox_files`; returns HTTP 201. If metadata insert fails, it attempts to remove the uploaded object.
- JSON `bootstrap`: hashes the supplied one-time code and calls `consume_sa_shared_inbox_bootstrap`; successful atomic consume creates a manager token and returns the raw token once.
- JSON `create_teacher_token`: manager-only; calls `rotate_sa_shared_inbox_teacher_token`; prior active token for that username is disabled and a new hashed token is inserted.
- JSON `list`: authenticated; excludes deleted rows; teachers are filtered by teacher_username; returns 5-minute signed URLs; manager sees the full list; result capped at 150.
- JSON `set_status` / `delete`: manager-only; status allowlist is opened/printed/received; delete removes Storage object then marks metadata deleted.

Helper RPC review:
- `consume_sa_shared_inbox_bootstrap(text,text)` is SECURITY DEFINER and atomically changes the single bootstrap record from unused to used before inserting a manager token.
- `rotate_sa_shared_inbox_teacher_token(text,text,text,jsonb,jsonb)` is SECURITY DEFINER and rotates active teacher tokens by username.
- Both helper RPCs have fixed `search_path=public` and execute ACL limited to postgres/service_role. Edge Function checks manager role before calling the rotate RPC; the RPC itself does not independently validate a manager identity.

Findings:
- Shared-inbox tokens have an `active` flag but no expiry column/check. Revocation is token rotation/deactivation.
- No retry/backoff or idempotency key for uploads or metadata insertion; uncertain retries can create duplicate files/rows.
- Upload compensation is best-effort; removal failure after metadata insert failure is not separately reconciled.
- Delete removes the object before metadata update; a DB failure can leave a visible metadata row pointing at a missing object.
- Teacher listing scopes by username, not by class_ids; class_ids are stored as metadata but are not used in the list predicate. Confirm that username is the intended sharing boundary before any replacement implementation.
- Token last-used update and signed-URL creation failures are not surfaced as distinct actionable errors; failed signed URL creation yields a null URL in an otherwise successful list response.
- Origin is checked when supplied, but absent Origin is accepted. Authentication remains token-based.

### 3. `award-certificate` (v4)
Actions/contracts:
- Every action requires username/password and record ID; authenticates through `sa_achievements_auth`.
- `save`: manager/admin-only; accepts PNG base64 up to 12,000,000 characters; uploads deterministic `awards/{id}.png` with upsert; then updates `sa_achievements.certificate_path`.
- `share` (download path): requires approved achievement; manager/admin or teacher assigned to the achievement class; downloads private PNG and returns attachment.
- `delete-student`: manager/admin or assigned teacher; deletes achievement rows and then associated award files.
- `delete-award-file`: manager/admin-only; removes `awards/{id}.png`.
- Helper RPC `sa_achievements_auth(text,text)` is SECURITY DEFINER, compares username and password against `sa_users`, returns the user row, and is executable only by postgres/service_role.

Findings:
- This endpoint uses the legacy username/password contract rather than the opaque session model from Stage 4. No automatic bridge to the Stage 4 token model was found.
- CORS is wildcard (`*`) and no Origin allowlist is applied. CORS is not authentication, but this broadens browser origins that can attempt requests; credential validation is still required.
- The auth RPC performs direct password equality against the stored password field. The Edge Function does not rate-limit failed attempts or add an idempotency/replay control.
- On `save`, if the database update fails after an upsert to the deterministic path, cleanup removes that path. If a previous certificate already existed at the same path, this cleanup can also remove the previous file; this is a destructive rollback edge case requiring a versioned/temp-object swap before safe replacement.
- Base64 is size-limited but the function does not validate PNG magic bytes before storing it.
- `delete-student` deletes DB rows before deleting files; if Storage cleanup fails, the response reports partial completion and orphaned files remain. This is a non-atomic cross-service operation.
- Class authorization is checked for teachers, but one comparison uses raw class_id equality in the `share` path while another path normalizes to strings; UUID/string representation should be normalized consistently.
- No retry/backoff or durable cleanup queue is present.

## Cross-function conclusions
1. The three functions use different auth contracts: expiring plaintext photo tokens, non-expiring hashed shared-inbox tokens, and legacy username/password RPC auth for awards. A common standby auth adapter cannot be assumed without explicit contract mapping.
2. All three rely on service-role operations and `verify_jwt=false`; any replacement must preserve strict custom authentication and per-role/class authorization. A public Worker route must never expose service credentials or bypass these checks.
3. Multi-step Storage + database operations are not transactions. Current compensating actions are incomplete and in some paths ordered such that partial failure can orphan files or leave broken references.
4. No consistent retry/backoff/idempotency protocol exists. Retrying non-idempotent uploads can duplicate objects/metadata. A standby implementation must add durable operation IDs, idempotent writes, and reconciliation/tombstones before activation.
5. The helper RPCs are distinct from the 14 Stage 6 RPC audit set and were inspected here; they remain Supabase-only and are not implemented by the Worker.
6. No end-to-end live PWA request was replayed against a standby, and no function was deployed, modified, disabled, or redirected.

## Stage 8 disposition
**Audit closed; implementation and operational acceptance BLOCKED.**

Required before any standby implementation can be accepted:
- Define one explicit auth/token contract and role allowlist, including expiry/revocation and migration from the legacy awards password flow.
- Resolve photo token plaintext storage and shared-inbox token lifetime.
- Add request IDs/idempotency and safe retry semantics to uploads, metadata writes, deletes, and token rotation.
- Define durable reconciliation for cross-service Storage/database partial failures; never delete an existing certificate during rollback of a failed replacement.
- Confirm teacher shared-inbox visibility semantics (username vs class scope) and normalize class identifiers.
- Validate CORS/origin policy, file signatures, content limits, and error mapping against actual PWA callers.
- Build synthetic integration tests for unauthorized roles, cross-class access, expired/revoked tokens, duplicate retries, partial Storage failures, and cleanup recovery.

## Safety boundary
This audit made read-only Supabase API/SQL calls. No production table, row, function, secret, bucket, Storage object, policy, Worker, D1, R2, DNS, Pages deployment, or live PWA file was changed. No user or school data was copied to the candidate branch. The candidate PR remains Draft and must not be merged or deployed based on this audit closure.
