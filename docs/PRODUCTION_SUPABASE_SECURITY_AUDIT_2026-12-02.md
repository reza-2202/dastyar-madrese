# Production Supabase security audit and safe cutover plan — 2026-12-02

## Scope and safety

This is a read-only audit of the personal school's currently connected Supabase project, paired with source inspection of the current staged branch `failover-hardening-20261201`.

- No SQL was applied to Supabase.
- No table, row, user, password, token, Storage object, or policy was changed.
- No Cloudflare Worker/D1, GitHub Pages deployment, production branch, or commercial resource was changed.
- This document contains schema/policy metadata only; it contains no credentials or user records.

## Verified critical findings

### 1. Anonymous table privileges

The PostgreSQL catalog reports the `anon` role has table privileges on 20 public-schema tables. For most application tables this includes SELECT, INSERT, UPDATE, DELETE and also elevated table privileges such as TRUNCATE, REFERENCES and TRIGGER. The list includes:

`profiles`, `sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_evaluations`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_scores`, `sa_student_guidance`, `sa_students`, `sa_users`, `sa_weekly_schedules`, and `teacher_entries`.

### 2. Row-level security policies do not currently isolate the legacy app data

The live catalog contains broad policies targeting `public`, `anon`, or `anon, authenticated` with predicates such as `USING (true)` and `WITH CHECK (true)` on application tables. Examples include `sa_users_all`, `sa_students_all`, `sa_classes_all`, `sa_attendance_all`, `sa_scores_all`, `sa_activities_all`, `sa_competencies_all`, `sa_evaluations_all`, and policies for documents, messages, finance, discipline, homework, weekly schedules and student guidance.

This means the existing RLS configuration is not a server-enforced teacher/class boundary for those tables. UI filtering in the browser is not an authorization boundary.

### 3. Public function execution

The catalog reports 17 public functions executable by `anon`; **15 of the 17 are marked SECURITY DEFINER**. This group includes parent-portal package access/publish/refresh, teacher-parent permission operations, the student-photo token issuer, achievement list/save/review/delete/hide, birthday reminder list/dismiss, and `is_manager`. The two non-SECURITY-DEFINER functions are the Jalali date utility and homework synchronization trigger function. Several SECURITY DEFINER signatures accept username/password strings directly. Function-by-function argument validation, fixed search_path, privilege minimization, password verification, and row-scope checks must be reviewed. In particular, the photo-token issuer must not be considered safe merely because its Storage bucket is private.

### 4. Legacy password handling in the current PWA

Source inspection confirms that the current PWA:
- downloads up to 500 `sa_users` rows with `select('*')` during login;
- compares the supplied password in browser JavaScript against the downloaded `u.password` value;
- supports password overrides in `localStorage`;
- stores the optional remembered username/password pair in `localStorage`;
- allows the manager UI to set a teacher password by updating `sa_users.password`.

This is a critical legacy authentication design flaw. A browser-side comparison cannot protect credentials or authorize database operations. Passwords and overrides must never be copied into the new D1 auth store or any new token/session table.

### 5. The staged Worker is not yet an authentication replacement for the PWA

The Worker has an initial PBKDF2 password/session foundation, hashed opaque bearer tokens, rate limiting, revocation and audit events. However:
- the PWA is not integrated with these sessions;
- no reviewed teacher/manager provisioning and password-reset flow exists;
- REST, Storage, RPC and Functions routes still fail closed with 501;
- the Worker does not yet enforce equivalent per-table and per-class access for the complete app;
- no D1-backed end-to-end school workflow test exists.

The auth foundation is useful groundwork, not a production login or data-access replacement.

## Why an immediate REVOKE is prohibited

A blanket `REVOKE` from `anon`, or removal of the permissive RLS policies now, would likely break the current PWA. The application still performs direct browser-side Supabase REST operations using the publishable/anon key, including login, class/student reads, attendance writes, homework, documents, messages and dashboard refreshes.

Do not apply a blanket grant or policy change until the PWA has been migrated to an authenticated access path and every required operation has a tested server-side authorization equivalent. Security must improve without breaking teacher/manager live sync or silently losing queued writes.

## Required remediation sequence

### Gate A — design and inventory (no production writes)
- Maintain a full inventory of all 27 application tables, 23 public functions, 37 RLS policies, three Storage buckets, Realtime publications, triggers and frontend call sites.
- Classify each operation by role (manager/teacher), assigned class, ownership, read/write/delete semantics and offline queue behavior.
- Define an explicit deny-by-default authorization matrix. Manager access and teacher class scope must be enforced server-side, not inferred from client UI state.
- Decide and document the supported identity architecture before creating or modifying any production account.

### Gate B — secure identity and session migration (isolated test only)
- Prefer a reviewed per-person identity with a unique account and modern password hashing; require a password reset for every legacy user.
- Do not import legacy plaintext passwords or copy them into D1.
- Provide secure first-login/reset, session expiry, revocation, rate limiting and recovery.
- Test manager and teacher account provisioning with synthetic users only.
- Keep the existing login path available until the new path has passed the full test suite and a controlled cutover plan exists.

### Gate C — authenticated data gateway and equivalent policies
- Route every protected read/write through a trusted authenticated path, or use Supabase Auth JWTs with restrictive RLS policies after the app has been migrated.
- Never trust the publishable/anon key or a client-supplied role/class list as user identity.
- Implement row-level class/ownership authorization for all app operations and test attempts to read/update/delete another teacher's data.
- Preserve realtime delivery and dashboard counters; do not weaken polling until equivalent live update tests pass.
- Preserve offline queue idempotency, tombstones, conflict resolution and retry behavior.

### Gate D — staged cutover rehearsal
- Use only synthetic test users and synthetic school data.
- Test login, password reset, session expiry, logout/revocation, manager and teacher class boundaries, every create/update/delete operation, Realtime, offline queue replay, dashboard counters, Storage access, PWA install/cache, and rollback.
- Compare the complete expected row sets before and after each rehearsal; verify no missing or duplicated records.
- Prove backup restoration before any real-data cutover.
- Run a documented rollback rehearsal and obtain explicit owner approval.

### Gate E — production cutover (separate explicit authorization required)
- Take verified independent backups of database data and all Storage objects.
- Schedule a controlled maintenance/cutover window.
- Apply the least-privilege grants and RLS policies only after all app requests use the new authenticated path.
- Revoke legacy anonymous access only after positive and negative authorization tests pass.
- Monitor errors, egress, realtime delivery and dashboard freshness; rollback immediately if acceptance thresholds fail.

## Merge readiness decision

**NOT READY TO MERGE OR DEPLOY.**

This audit documents a confirmed production security issue and an incomplete authentication/data gateway. The current Draft PR must remain Draft. A green Worker contract-test workflow does not close these production release blockers.

Next safe engineering step: implement and test the new identity and authenticated data-access design in an isolated environment, with synthetic accounts/data, while leaving the existing school PWA, Supabase production project, live Worker, D1 production database and GitHub Pages untouched.
