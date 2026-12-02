# Live Supabase API and authorization audit — 2026-12-02

## Scope and safety

Read-only inspection of project `ulaxykeiusmihfvuxnxy` and the experimental branch only. No live rows or credentials were read. No production schema, policy, function, Worker, D1, R2, Pages, or teacher traffic was changed.

## Verified PWA request surface

The current branch `index.html` contains 19 direct PostgREST table resources:

`sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_evaluations`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_parent_contacts`, `sa_scores`, `sa_student_guidance`, `sa_students`, `sa_users`, `sa_weekly_schedules`.

The PWA calls these 10 RPCs:

| RPC | Exact live signature | Result |
|---|---|---|
| get_parent_portal_package_mode | p_class_id text, p_username text, p_password text | jsonb |
| get_teacher_parent_link_permission | p_username text, p_password text | jsonb |
| issue_sa_student_photo_token | p_username text, p_password text | text |
| publish_parent_portal_package | p_class_id text, p_username text, p_password text, p_duration_hours integer, p_package jsonb | jsonb |
| refresh_parent_portal_package | p_class_id text, p_username text, p_password text, p_package jsonb | jsonb |
| sa_achievements_save | p_username text, p_password text, p_record jsonb | jsonb |
| sa_birthday_reminders_dismiss | p_username text, p_password text, p_ids text[] | integer |
| sa_birthday_reminders_list | p_username text, p_password text | TABLE |
| set_parent_portal_access | p_class_id text, p_username text, p_password text, p_enabled boolean, p_duration_hours integer | jsonb |
| set_teacher_parent_link_permission | p_username text, p_password text, p_enabled boolean | jsonb |

Realtime subscription is a single channel, `dastyar-school-dashboard-live-counters`, with 17 watched tables:
`sa_documents`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_finance`, `sa_student_guidance`, `sa_students`, `sa_classes`, `sa_achievements`, `sa_messages`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, `sa_class_homework_feedback`.

## Live public schema reconciliation

The live `public` schema has 27 tables in total, including non-school tables. All 25 `sa_*` tables below were confirmed by metadata inspection and have RLS enabled:

| Table | Approx. live rows | Primary key |
|---|---:|---|
| sa_users | 13 | id |
| sa_classes | 12 | id |
| sa_students | 284 | id |
| sa_attendance | 5,391 | id |
| sa_scores | 287 | id |
| sa_competencies | 6 | id |
| sa_activities | 473 | id |
| sa_evaluations | 772 | id |
| sa_documents | 117 | id |
| sa_messages | 0 | id |
| sa_discipline | 49 | id |
| sa_finance | 44 | id |
| sa_parent_portal_packages | 6 | class_id |
| sa_weekly_schedules | 2 | id |
| sa_shared_inbox_tokens | 2 | id |
| sa_shared_inbox_bootstrap | 1 | id |
| sa_shared_inbox_files | 2 | id |
| sa_student_photo_tokens | 883 | id |
| sa_teacher_parent_link_permission | 1 | id |
| sa_achievements | 11 | id |
| sa_student_guidance | 2 | id |
| sa_homework_tasks | 45 | id |
| sa_homework_feedback | 8 | id |
| sa_class_homework | 2 | id |
| sa_class_homework_feedback | 6 | id |

### Blocking discrepancy: sa_parent_contacts

The PWA directly reads, upserts, and deletes `sa_parent_contacts`, but this table does **not** exist in the live public schema inventory. It must not be silently invented in D1 or enabled on the Worker. The intended column contract, data ownership, and source-of-truth behavior must be established first. Until resolved, the failover API cannot honestly claim full PWA compatibility.

### Credential boundary

Live `sa_users` contains a legacy plaintext `password` column. It is not safe to copy this field into D1, generic row replication, logs, or API responses. The current Worker session authentication model is not yet a drop-in replacement for the PWA's existing username/password and RPC contracts. A reviewed credential migration and explicit session/RBAC bridge are required; do not expose `sa_users` through a generic CRUD handler.

### Sensitive resources

The following tables are not ordinary PWA CRUD resources and must stay excluded from generic REST replication/read routes:
- `sa_shared_inbox_tokens`
- `sa_shared_inbox_bootstrap`
- `sa_student_photo_tokens`

`sa_shared_inbox_files` contains token linkage and file metadata; it needs a dedicated, ownership-checked path, not generic unrestricted CRUD. `sa_parent_portal_packages` is used by parent-portal RPC workflows and also needs an explicit RPC-owned access path.

## Authorization findings

All inspected `sa_*` tables have RLS enabled, but the live policy definitions frequently use `USING (true)` and/or `WITH CHECK (true)`, including policies granted to `public` or `anon,authenticated`. This means RLS being enabled is not itself proof of role/class isolation. The existing app also relies on application-level username/password checks inside RPCs and Edge Functions. The Worker must not copy permissive policies as a substitute for authorization; every table and RPC needs an explicit manager/teacher/class-scope rule and tests.

## Stage 1 implementation decision

Do not turn on the current generic `school_rows` journal as a PostgREST database. It is an event mirror, not a relational query engine. Do not mark `api_ready` true. Stage 1 remains open until:
1. `sa_parent_contacts` is reconciled with the actual intended schema.
2. The exact column/type/default/constraint contract for all 19 PWA resources is mapped to D1.
3. PostgREST query semantics (filters, ordering, projection, pagination, upsert/conflict, PATCH/DELETE and Prefer responses) have executable tests.
4. Every resource receives explicit role and class-scope enforcement.
5. The 10 RPCs and the three live Edge Functions have compatible implementations and authorization tests.
6. Realtime replacement is implemented and measured for the 17 watched tables.
7. No generic route can read password/token/bootstrap/secret fields.

Until all of these are true, data routes remain fail-closed and teacher traffic stays on Supabase.
