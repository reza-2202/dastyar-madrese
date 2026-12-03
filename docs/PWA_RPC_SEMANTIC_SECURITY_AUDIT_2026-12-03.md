# PWA RPC semantic audit — 2026-12-03

Status: read-only audit of the connected primary project's PostgreSQL function definitions. This document is a compatibility/security specification only. No RPC is implemented or exposed by the Worker, and no production database object was changed.

## Non-negotiable implementation boundary

The current PWA sends legacy `p_username` / `p_password` arguments to several RPCs. These values must not be forwarded from a browser to D1, logged, copied into replication events, or accepted as a substitute for an authenticated Worker session. A future adapter must bind the authenticated Worker identity to the source role and class scope, then reproduce the verified authorization and side effects. Until parity tests pass, keep RPC routes closed (501).

## Verified PWA RPC behavior

| RPC | Verified behavior | Authorization / side effects | Worker gate |
|---|---|---|---|
| `get_parent_portal_package_mode` | Returns whether an active, unexpired class package exists and its `login_mode`; otherwise `exists:false`. | Calls `dastyar_parent_portal_authorized`; managers/admins are accepted, teachers require the global teacher-parent-link permission and assigned class. | Authenticated class scope; no password arguments from browser. |
| `get_teacher_parent_link_permission` | Returns `{enabled:boolean}`. | Validates account password and role in admin/manager/teacher; reads the singleton permission row. | Authenticated identity; preserve role validation. |
| `issue_sa_student_photo_token` | Creates and returns a random photo token, valid for 12 hours. | Validates username/password and admin/manager/teacher role; stores user, role and class scope in token row. | Do not return or mint token until photo-function authorization and expiry tests pass. |
| `publish_parent_portal_package` | Creates or updates a class package and returns token, enabled state and expiry. | Class authorization; duration 0–8760 hours; package must be an object with a records array and at most 15 MiB. Upserts by class_id. | Preserve validation, class ownership, expiry and idempotent upsert behavior. |
| `refresh_parent_portal_package` | Updates an existing active package only when login_mode is unchanged; otherwise returns a reason. | Class authorization; same object/records and 15 MiB checks; updates package and updater metadata. | Preserve mode mismatch and no-active-package outcomes exactly. |
| `sa_achievements_save` | Creates a pending recognition/nomination/nomination-request record; duplicate IDs are idempotent for the same creator. | Teacher cannot submit nomination_request and must own/teach the class; admin is the only other accepted role. Student must belong to supplied class. | Preserve role, class, student and duplicate-ID ownership checks. |
| `sa_birthday_reminders_dismiss` | Marks matching undismissed reminders dismissed for the requesting teacher; returns affected row count. | Requires exact teacher username/password; update is scoped to that teacher. | Scope by authenticated teacher; preserve non-resurrection/dismissal semantics. |
| `sa_birthday_reminders_list` | Lists only undismissed reminders for the requesting teacher, newest first. | Requires exact teacher username/password; rows are scoped to that teacher. | Scope by authenticated teacher; never allow cross-teacher reads. |
| `set_parent_portal_access` | Enables/disables an existing class package and returns token/state/expiry. | Class authorization; duration 0–8760 hours; errors if no package exists. | Preserve class authorization and do not create a package implicitly. |
| `set_teacher_parent_link_permission` | Upserts the singleton teacher-parent-link permission and returns enabled/update time. | Requires admin/manager credentials; teachers are rejected. | Manager-only mutation with auditability and authenticated session. |

## Shared source helpers observed

- `dastyar_parent_portal_authorized`: validates supplied legacy credentials; admin/manager bypass class membership, while teachers require the global permission and class membership.
- `sa_achievements_auth`: validates username/password and returns the user row; callers apply additional role and class checks.

These helpers are source semantics, not public PWA RPCs to expose.

## Required tests before any RPC route can open

1. Positive and negative role tests for manager, teacher, wrong role, disabled account and invalid session.
2. Cross-class and cross-teacher denial tests, including attempts to substitute another username in request arguments.
3. Boundary tests for duration, package shape/size, expiry, missing package and login-mode mismatch.
4. Idempotency and ownership tests for achievement duplicate IDs and birthday dismissal.
5. Verify responses never contain password/hash/token material except the explicitly intended one-time photo/package token responses.
6. Verify all mutations produce the expected replication events and failback behavior without duplicate side effects.
7. Verify errors preserve the PWA-compatible status/code/message shape without leaking SQL details.

## Current readiness

This audit does not change the Worker readiness state: RPC compatibility remains unimplemented; `api_ready` and `teacher_traffic_enabled` must remain false. No production endpoint, PWA file, Supabase migration, Edge Function, or Cloudflare deployment was changed.
