# Live Supabase RPC security audit — 2026-12-04

Status: READ-ONLY SOURCE AUDIT. No production code, database, secrets, credentials, or teacher traffic changed.

Source of truth inspected: live Supabase project `ulaxykeiusmihfvuxnxy`, PostgreSQL `pg_proc` definitions on 2026-12-04, plus the isolated candidate Worker RPC registry. All 14 PWA RPCs in `live-api-contract.js` were compared against the live function definitions. The inspected application RPC functions are SECURITY DEFINER and accept legacy browser-supplied username/password arguments.

## Findings by capability

| RPC | Live behavior and authorization | Standby decision |
|---|---|---|
| `sa_birthday_reminders_list` | Teacher-only credential check against `sa_users`; returns only non-dismissed reminders for that exact teacher username. | Disabled: requires session-to-teacher identity mapping and private reminder table parity. |
| `sa_birthday_reminders_dismiss` | Teacher-only credential check; updates only matching teacher-owned reminder IDs that are not already dismissed. | Disabled: requires teacher ownership, atomic/idempotent dismissal and private-table parity. |
| `get_teacher_parent_link_permission` | Accepts manager/admin/teacher after legacy credential comparison; returns global `enabled` setting. | Disabled pending bearer-session adapter and role mapping. |
| `set_teacher_parent_link_permission` | Manager/admin only; upserts the singleton permission row and records updater/time. | Disabled pending manager-only enforcement, audit parity and transactional write. |
| `set_parent_portal_access` | Uses `dastyar_parent_portal_authorized`: manager/admin allowed; teacher requires global permission and class membership. Changes an existing class package; validates duration 0–8760 hours. | Disabled: package state, class scope, expiry and token semantics need dedicated implementation. |
| `publish_parent_portal_package` | Same class authorization; requires object payload with a records array, max 15 MiB, duration 0–8760 hours; creates/reuses a package token. | Disabled: token-bearing package publication must not use generic CRUD. |
| `get_parent_portal_package_mode` | Same class authorization; returns active package login mode or no-active-package result. | Disabled: must preserve class and package-expiry checks. |
| `refresh_parent_portal_package` | Same class authorization; requires records array and max 15 MiB; only updates an active package when login mode is unchanged. | Disabled: requires mode-transition and package-size parity. |
| `issue_sa_student_photo_token` | Legacy credential check for manager/admin/teacher; issues a 12-hour token with user, role and class scope into a dedicated token table. | Disabled: dedicated photo-token/session flow and photo Edge Function are not implemented on standby. |
| `sa_achievements_save` | Authenticates via `sa_achievements_auth`; verifies student belongs to class; teachers must own the class and cannot create manager nomination requests; duplicate IDs are accepted only for the same creator. | Disabled: requires class ownership, role checks, idempotency and audit/side-effect parity. |
| `sa_achievements_list` | Manager sees all rows; teacher sees rows in assigned/owned classes or addressed to their username. | Disabled: row visibility parity must be proven. |
| `sa_achievements_delete` | Manager/admin only; hard-deletes one record and returns identifying fields. | Disabled: manager authorization, delete journal/tombstone and response parity required. |
| `sa_achievements_manager_hide` | Manager/admin only; updates hidden state, actor, timestamp and updated_at. | Disabled: manager-only write and audit semantics required. |
| `sa_achievements_review` | Manager/admin only; allows approved/rejected/answered and bronze/silver/gold/special medal levels; writes reviewer and decision fields. | Disabled: validation, audit, and certificate side effects must be preserved. |

## Security conclusions

1. **Do not forward browser-supplied `p_username` / `p_password` to the standby Worker.** The standby identity contract is an opaque bearer session. The legacy PWA RPC payload is not a safe authorization mechanism for a second server.
2. **Do not expose `sa_users.password` or copy plaintext passwords into D1.** The live routines compare legacy plaintext password fields, while the Worker uses PBKDF2-derived password records and opaque sessions. A bridge must authenticate the Worker session and derive the trusted identity from that session, never from caller-supplied identity fields.
3. **Map roles deliberately.** The live database uses `admin` / `manager` / `teacher`; the Worker session currently admits `manager` / `teacher`. Every manager-only RPC must be explicitly tested against the mapping. Do not silently equate unknown roles.
4. **Preserve class scope.** Parent-portal teacher access depends on both the global teacher permission and membership in the requested class. Achievement teacher access uses assigned class IDs and class teacher identity. These checks are not interchangeable with generic table allowlisting.
5. **Keep token and private tables out of generic REST.** Student-photo tokens, parent portal tokens, and private birthday reminder records need dedicated handlers and scoped data access.
6. **Keep every RPC disabled until its own tests pass.** A passing registry/signature test proves inventory consistency only; it does not prove authorization, data visibility, side effects, or replay safety.

## Safe implementation sequence

1. Add a bearer-session RPC dispatcher that ignores/rejects legacy identity credentials and derives username, role and class scope exclusively from the authenticated Worker session.
2. Implement low-risk read-only permission lookup first, with exact response-shape tests for manager and teacher.
3. Implement its manager-only mutation with audit and atomicity tests.
4. Implement birthday reminders with teacher-owned filtering and dismissal replay tests.
5. Implement achievement RPCs one by one, including class isolation, duplicate IDs, manager-only review/delete/hide, and delete tombstones.
6. Treat parent-portal and student-photo RPCs as separate token-bearing capabilities; do not enable them until their dedicated storage/function flows are available.
7. Only then connect the existing PWA's internal transport adapter on an isolated test build. Do not change the live UI or deploy until end-to-end outage/recovery tests pass.

## Release gate

As of this audit, all 14 RPC capabilities remain disabled in the candidate Worker. No live PWA adapter is connected, no production Worker deployment was made, no Supabase migration was applied, and no school data or credentials were changed.
