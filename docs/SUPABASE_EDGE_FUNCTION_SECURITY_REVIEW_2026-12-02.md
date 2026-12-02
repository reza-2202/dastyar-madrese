# Supabase Edge Function security and compatibility review — 2026-12-02

## Scope and method

Static source review of the three active production Edge Functions retrieved read-only from Supabase on 2026-12-02. This report does not modify or redeploy any function, database policy, bucket, secret, or application code. Findings are based on source inspection; exploitability and runtime behavior still require isolated tests with synthetic identities and files.

All three functions currently have Supabase `verify_jwt=false`. This is not by itself proof of a vulnerability: each function implements its own credential/token checks. Do not toggle `verify_jwt` or change the current PWA integration without compatibility testing.

## Function-by-function findings

### 1. `award-certificate` (active, version 4)

Observed controls:
- Requires POST and validates a username/password pair through `sa_achievements_auth`.
- Restricts certificate save and award-file deletion to `admin`.
- Checks a teacher's class membership before download and student-award cleanup.
- Limits encoded image input to 12,000,000 characters and stores files in the private `teacher-shared-inbox` bucket.
- Uses service-role credentials only inside the function.

Risks / gaps:
- CORS allows every origin (`Access-Control-Allow-Origin: *`) and there is no request Origin allowlist check. Authentication is still required, but cross-origin exposure is broader than the other two functions.
- The function accepts JSON without a streaming request-body cap. The 12 MB base64 check happens after JSON parsing; an oversized body can consume memory before rejection.
- PNG data is decoded with `atob` but the decoded bytes are not checked for the PNG signature or image dimensions. A misleading payload may be stored as `image/png`.
- Some Storage/database error messages are returned to clients verbatim, potentially disclosing internal implementation details.
- Authentication depends on the legacy username/password RPC contract. This must not be copied into the new Worker as-is or replaced without preserving manager-assigned credentials and teacher sign-in compatibility.
- The `delete-student` action removes award rows and then files; a partial Storage failure can leave orphaned files or a partially completed cleanup. The response reports partial failure but there is no durable cleanup queue.

Required tests:
- Reject untrusted Origin where browser cross-origin access is not intended; verify non-browser compatibility separately.
- Enforce streaming body cap before JSON parsing.
- Validate PNG signature and safe dimensions before storage.
- Test role and class isolation for admin, teacher, unknown role, missing account, and mismatched class.
- Exercise interrupted delete/storage failures and prove retry-safe cleanup.

### 2. `student-photos` (active, version 4)

Observed controls:
- Requires a server-issued token of at least 48 characters and checks expiry.
- Checks student class access for upload/delete.
- Enforces JPEG MIME, 256 KiB maximum and JPEG magic bytes on upload.
- Stores photos in a private bucket and returns signed URLs with a 24-hour expiry.
- Restricts browser Origin to the personal school Pages origin when an Origin header is present.

Risks / gaps:
- The `list` action explicitly scopes only `teacher`. Any unexpected/non-manager role that passes token authentication falls through to an unfiltered query and can receive photo metadata and signed URLs for all students (up to 1,500). The function should fail closed for roles other than the explicit manager/admin and teacher roles.
- Multipart requests are fully parsed by `req.formData()` before the file-size check. A very large multipart body can consume memory before the 256 KiB file limit is applied. Enforce an overall streaming request cap.
- The list operation creates up to 1,500 signed URLs concurrently using `Promise.all`, each valid for 24 hours. This can create a burst of Storage operations and unnecessarily broad/long-lived links. Use bounded concurrency, pagination, shorter justified TTLs, and server-side class scope for every role.
- Token lookup uses the token value itself in the database query. Confirm whether stored tokens are hashed at issuance; if raw tokens are stored, migrate to hash-at-rest with rotation and compatibility tests.
- Delete removes the object before updating `photo_path`; if the DB update fails, the row can retain a path to a deleted object. Prefer a recoverable two-phase deletion or retryable cleanup state.
- The code does not explicitly reject unexpected roles at authentication time.

Required tests:
- Unknown-role token must be denied on every action.
- Manager/admin and teacher class scoping must be tested with synthetic multi-class fixtures.
- Oversized multipart bodies must be rejected before full buffering.
- Verify token-at-rest representation and rotation/revocation.
- Test database failure after object deletion and retry recovery.
- Load-test bounded listing and signed-URL creation.

### 3. `teacher-shared-inbox` (active, version 6)

Observed controls:
- Requires a bootstrap code to create the initial manager token through a one-time RPC.
- Hashes generated manager/teacher tokens before storing them; teacher token creation is manager-only.
- Upload requires a teacher token, limits files to 15 MiB and restricts declared MIME types.
- Manager-only status changes and deletion; teacher list is filtered by teacher username.
- Uses private Storage and short-lived (5-minute) signed URLs.

Risks / gaps:
- The `list` action scopes only the `teacher` role. Any unexpected role that authenticates is treated like a manager and receives the unfiltered file list. Explicitly allow only `manager` and `teacher`; deny all other roles.
- Upload trusts supplied MIME or filename extension as a fallback; it does not inspect file signatures. Content type and extension can disagree, and a malicious file can be mislabeled. Add server-side signature/content validation for supported formats (including safe handling of DOC/DOCX/PDF).
- The path extension is derived from the sanitized filename even when MIME is accepted from the supplied header; enforce a consistent MIME/extension mapping.
- Multipart form parsing occurs before a streaming overall request cap. A 15 MiB file limit alone does not bound parsing overhead or extra form fields.
- The teacher list is filtered by username but not class IDs; confirm this is intended for teachers with multiple classes and that token issuance binds an immutable teacher identity/class scope.
- The bootstrap path is a high-value capability. Verify RPC one-time use, expiration, entropy, rate limiting, replay resistance and that the bootstrap code cannot be guessed or reused. Do not expose the code in URLs or logs.
- CORS is fixed to the Pages origin, but the helper returns that origin even when the request Origin is absent. This is not an authentication bypass by itself; keep token checks and add explicit Origin policy tests.

Required tests:
- Unknown role is denied; teacher sees only own files; manager sees all only after manager token validation.
- MIME/extension/signature mismatch rejected.
- Streaming body limits before form parsing.
- Bootstrap entropy, expiry, one-time consumption, brute-force throttling and replay tests.
- Class scope and account/token rotation tests.

## Cross-function release blockers

1. Keep all three functions out of the Worker parity claim until their request/response contracts, role matrix, error semantics, file lifecycle, and rate/body limits have executable tests.
2. Do not switch `verify_jwt` on or off as a quick fix. These functions use custom token/password flows; changing gateway JWT enforcement can break existing callers.
3. Do not modify production function code, RLS, grants, or Storage policies during this audit.
4. Add deny-by-default role checks to the target implementation before any migration; unknown roles must never inherit manager-wide listing.
5. Keep private bucket behavior and existing PWA URLs compatible until signed-URL and cache behavior are rehearsed.
6. Implement bounded concurrency, pagination and payload caps to protect free-tier Storage/Function usage and mobile performance.
7. Test all changes using synthetic accounts, synthetic student records and synthetic files, including negative cross-class cases and cleanup after injected failures.

## Release decision

**NOT READY FOR PRODUCTION CUTOVER.** This review found concrete hardening gaps in the current function source, particularly fail-open role branching in list actions for unexpected roles and unbounded request parsing before file-size checks. No production changes were made. PR #214 must remain Draft and unmerged until the fixes are implemented in a compatible, isolated test path and independently reviewed.


## Related SECURITY DEFINER RPC review (read-only catalog and source inspection)

The following functions were inspected in addition to the Edge Function files:

- `consume_sa_shared_inbox_bootstrap`: EXECUTE is limited to `postgres` and `service_role`; the function atomically marks the singleton bootstrap row used and inserts the manager token hash. It does not itself check an expiry timestamp or attempt counter; the table currently has `created_at` and `used`, but no expiry column. Because the RPC is not executable by anon/authenticated, the Edge Function remains the intended gate. Add explicit expiry, rate limiting and operational bootstrap rotation before production reliance.
- `rotate_sa_shared_inbox_teacher_token`: EXECUTE is limited to `postgres` and `service_role`; it revokes an active token for a username and inserts a replacement hash. It does not independently verify manager identity, so the service-role Edge Function's manager check is a critical trust boundary. Keep this RPC non-public and test the Edge Function authorization before any refactor.
- `sa_achievements_auth`: EXECUTE is limited to `postgres` and `service_role`, not anon/authenticated. It compares legacy plaintext passwords and returns the full `sa_users` row to the service-role caller. Do not expose this RPC to browser roles or reuse it as the new authentication design.
- `issue_sa_student_photo_token`: EXECUTE is granted to `anon` and `authenticated`; it is SECURITY DEFINER, compares the supplied password against the plaintext `sa_users.password`, accepts username or full name, and inserts the generated bearer token directly into `sa_student_photo_tokens.token`. The table stores the raw token rather than a hash. The function has no explicit per-account/IP rate limiter or lockout in its body. This is a high-priority legacy credential/token hardening item. Do not revoke it abruptly while the existing PWA depends on it; first trace callers, design a compatible replacement, and test a staged transition.
- `is_manager`: EXECUTE is granted to anon/authenticated, but its body derives manager status from `auth.uid()` and the `profiles` table. Verify grants and caller expectations as part of the wider RLS review; do not assume it substitutes for the custom `sa_users` manager identity.

These findings are based on the live catalog and function definitions read-only. No function grants, code, credentials, token rows or policies were changed.
