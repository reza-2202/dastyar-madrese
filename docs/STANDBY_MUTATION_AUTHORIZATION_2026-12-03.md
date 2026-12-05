# Standby mutation authorization contract — 2026-12-03

This is a branch-only, un-routed authorization layer. It does not activate the standby API.

## Default-deny decisions
- Managers may write allowlisted PWA resources except `sa_users` and `sa_parent_contacts`; those remain on dedicated/ unresolved paths.
- Teachers may write only explicit class-scoped and student-scoped resources.
- Teachers cannot write `sa_finance`, `sa_classes`, `sa_students`, `sa_users`, `sa_parent_contacts`, or `sa_messages`.
- Documents require `teacher_username === session.username` and an assigned class.
- Weekly schedules require `owner === session.username` and an assigned class.
- Student-scoped rows resolve `student_id` from the mirrored `sa_students` table and reject payload class mismatches.
- Update/delete authorization uses the stored current row; updates authorize the merged row, preventing class/owner scope changes through partial payloads.
- Sensitive credential/token fields are rejected.

## Important limitation
This module is not wired to HTTP routes. The current write API remains disabled. The manager policy is a preliminary trusted-role policy and still requires per-resource field-level review. Teacher message participant policy, student master-data editing policy, exact identity-field semantics, and parity with all PWA write payloads remain unresolved. Do not enable routing until these are resolved and integration tests exercise the real PWA requests.

## Tests
Synthetic tests cover assigned-class boundaries, authoritative student-to-class resolution, manager-only resources, sensitive fields, document/schedule ownership, and update/delete scope. They do not prove full Supabase compatibility or production readiness.
