# Full PWA / Supabase / standby compatibility audit — 2026-12-03

## Safety and scope

This audit is branch-only and read-only against the connected primary Supabase project. The inspected PWA is the branch copy of `index.html`; no PWA source was changed. No production SQL, migration, policy, storage, Edge Function, Worker, D1, secret, R2, Cron, or teacher-traffic change was made.

At audit start:
- `main`: `9b4c4245556b9208e72781065e318d716ec9e1e7`
- experiment branch: `304973c0653a5891059ad2d1ec218e0e66bd2918`

The live `main` ref was checked after the preceding branch work and remained unchanged.

## Executive result

The current standby is **not ready for failover**. The principal blockers are:
1. The PWA still talks directly to Supabase and expects the Supabase PostgREST, RPC, Storage, and Edge Function contracts.
2. The Worker read handler is GET-only; writes return `read_only_api_stage` (501). No complete PostgREST write contract exists.
3. None of the 14 PWA-used RPC functions is implemented as a Worker-compatible RPC service.
4. Three active Supabase Edge Functions have no Worker-side equivalents.
5. The three Storage buckets have a replication implementation, but it requires a BACKUP_BUCKET binding/R2. That is not configured; storage API parity is not implemented.
6. `sa_parent_contacts` is used by the PWA but does not exist in the live public schema.
7. Authentication still requires the source `auth_revision` migration and a deliberate client-auth adapter; the live PWA still performs legacy password validation in the browser.
8. The live primary has broad anonymous table grants and permissive RLS policies; this is a serious pre-existing security risk and must be handled as a separate carefully tested security project before expanding exposure.

No failover activation, merge, or production migration is authorized or implied by this report.

## 1. PWA direct table contract vs live schema

The PWA directly references 19 school tables:

`sa_activities`, `sa_attendance`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_classes`, `sa_competencies`, `sa_discipline`, `sa_documents`, `sa_evaluations`, `sa_finance`, `sa_homework_feedback`, `sa_homework_tasks`, `sa_messages`, `sa_parent_contacts`, `sa_scores`, `sa_student_guidance`, `sa_students`, `sa_users`, `sa_weekly_schedules`.

- 18 of these tables exist in live `public`.
- `public.sa_parent_contacts` does not exist (`to_regclass` returned NULL), despite PWA read, upsert, and delete calls.
- The Worker replication source manifest includes the 18 existing direct PWA tables, but not the missing `sa_parent_contacts` table.
- The Worker read authorization classifier mentions `sa_parent_contacts`; this is not sufficient because the source table and baseline resource do not exist.

Do not create the missing table automatically. First determine whether this PWA feature is intended to be active, whether its local-only fallback is intentional, and what the correct schema/migration should be.

## 2. Live schema inventory and replication coverage

The live database contains 25 `sa_*` tables. The current Worker source manifest contains 21 of them.

| Live table group | Standby manifest status | Reason / note |
|---|---|---|
| 18 existing PWA direct tables | Included | Core row baseline/change-journal coverage |
| `sa_achievements` | Included | PWA still accesses it through RPC, not ordinary PostgREST alone |
| `sa_shared_inbox_files` | Included | Metadata rows only; related private token state is not copied |
| `sa_teacher_parent_link_permission` | Included | Separate permission state |
| `sa_parent_portal_packages` | Excluded | Contains parent access token/package state; token lifecycle needs a safe re-issue design |
| `sa_shared_inbox_bootstrap` | Excluded | Bootstrap token hash/state must not be blindly copied |
| `sa_shared_inbox_tokens` | Excluded | Token hashes and active access state require deliberate re-issuance |
| `sa_student_photo_tokens` | Excluded | Photo access tokens are short-lived and must be re-issued |

The four excluded token-bearing tables are not accidental omissions to be copied wholesale. A future failover design must explicitly invalidate/re-issue their credentials and restore the related workflows safely. Until then, parent portal links, shared-inbox access, and photo-token access cannot be claimed to have full failover parity.

The live `sa_users` table still has a legacy `password` column and does not have `auth_revision`. The branch auth bridge now performs a read-only schema preflight before requesting a sync generation, but the live auth mirror remains blocked until the source migration is separately reviewed and authorized.

## 3. Data integrity observations

A read-only relationship check found:
- 0 student rows with an invalid class reference.
- 0 invalid student references in scores and competencies.
- 0 invalid student/class references in activities, evaluations, discipline, and finance.
- 25 attendance rows refer to a student ID that is no longer present in `sa_students`.
- 0 of those attendance rows refer to a missing class.

These 25 attendance rows may be historical records for removed students. They were not changed or deleted. The baseline must preserve them as historical data; any cleanup would require a separate decision and backup.

## 4. PostgREST reads and writes

The Worker `postgrest-read.js` supports only GET. Every POST, PATCH, DELETE, or other write method returns HTTP 501 with `read_only_api_stage`.

This is a hard blocker because the PWA performs direct inserts, upserts, updates, and deletes across its school tables. Read-only failover would not preserve teacher workflows or manager live updates. Do not route the PWA to this Worker until:
- write methods are implemented with strict per-table authorization,
- primary-key and conflict-target semantics match Supabase,
- RLS-equivalent authorization is enforced server-side,
- request/response and error shapes are compatible with the existing Supabase client shim,
- idempotency, revisions, tombstones, and authority fencing are tested,
- multi-step writes and triggers are accounted for.

## 5. RPC compatibility

Static inspection of the PWA finds 14 distinct RPC names:

- `get_parent_portal_package_mode`
- `get_teacher_parent_link_permission`
- `issue_sa_student_photo_token`
- `publish_parent_portal_package`
- `refresh_parent_portal_package`
- `sa_achievements_delete`
- `sa_achievements_list`
- `sa_achievements_manager_hide`
- `sa_achievements_review`
- `sa_achievements_save`
- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_parent_portal_access`
- `set_teacher_parent_link_permission`

The live primary exposes these routines, but the standby Worker has no compatible RPC router for them. The Worker cannot transparently replace Supabase RPC today. Several functions are SECURITY DEFINER and accept legacy username/password arguments; they need careful redesign around authenticated opaque sessions, not direct translation of their current parameters.

The failback orchestrator also references internal replication RPCs. Those are part of the replication control plane, not a substitute for the 14 application RPCs.

## 6. Edge Functions

The live Supabase project has three active Edge Functions referenced by the PWA:
- `student-photos`
- `teacher-shared-inbox`
- `award-certificate`

There are no equivalent routes in the current Worker API. These functions cover private student-photo access, shared inbox file workflows, and certificate generation/sharing. Their data/token dependencies must be included in the future parity plan.

## 7. Storage

Live buckets:
- `student-photos`: private, JPEG only, 256 KiB object limit.
- `teacher-documents`: public, documents/images/WEBP/MP4, 15 MiB object limit.
- `teacher-shared-inbox`: private, PDF/Word/images/WEBP, 15 MiB object limit.

Read-only storage inventory:
- 55 student photos
- 10 teacher documents
- 5 shared-inbox files
- 70 objects total, approximately 8.37 MB

The current stored objects are JPEG/PNG and fit the current Worker MIME allowlists. However, the Worker allowlist does not include WEBP or MP4 for teacher documents, and does not include WEBP for shared-inbox files, even though the live buckets permit those formats. Future uploads of those formats would not replicate.

The Worker storage receiver requires a `BACKUP_BUCKET` binding. The baseline exporter also requires a target and secrets. R2 is not configured, so no Storage baseline or ongoing file replication is active. The app also needs compatible read/download/list/delete behavior on the standby; a mirror-only upload/delete endpoint is not sufficient.

## 8. Realtime

The PWA subscribes to 17 tables for dashboard refresh:
`sa_documents`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_finance`, `sa_student_guidance`, `sa_students`, `sa_classes`, `sa_achievements`, `sa_messages`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, `sa_class_homework_feedback`.

All 17 are present in the live `supabase_realtime` publication. The publication currently has 18 tables total (the additional table is `teacher_entries`). This confirms the current PWA dashboard subscription list is covered by the live publication.

This does not provide standby Realtime. The Worker does not implement Supabase Realtime protocol or equivalent subscriptions. A fallback would need a bounded, low-cost polling or server-push design with freshness limits and deduplication; it must not create continuous high-frequency database load.

## 9. Security findings — existing primary configuration

This is the most serious finding from the audit and is separate from the failover branch:

- All 25 `sa_*` tables have RLS enabled. Across the 29 policies found, the applicable read predicates are broad (`true`/unrestricted), and 28 policies have broad or unrestricted write checks; one document-update policy has a narrower write check.
- The `anon` role has SELECT grants on 18 `sa_*` tables and at least one write privilege on those same 18 tables.
- `sa_users` contains a `password` column and has a broad policy; this creates a risk that legacy credentials may be readable through the public Data API by a client with the public anon key.
- Supabase Security Advisors report 16 SECURITY DEFINER functions executable by `anon`.

This audit did not attempt to retrieve any password, exploit an endpoint, or test unauthorized access. The findings establish dangerous configuration, not evidence that an attacker has accessed data.

Do not blindly tighten policies in production: the current PWA uses a custom username/password flow and direct anon-key PostgREST calls, so a policy change could lock out the school or break teacher/manager workflows. The safe next step is a separate staged security migration: design server-side session auth, remove password exposure from public reads, scope table access, test all teacher/manager workflows in isolation, then request explicit authorization for a controlled production change.

## 10. Activation gates

The following gates remain closed:
- Live source `auth_revision` migration and auth snapshot validation.
- Full schema and row baseline verification on standby.
- Missing `sa_parent_contacts` feature decision.
- Application RPC parity.
- Write API parity and idempotent conflict handling.
- Edge Function parity.
- Storage/R2 and compatible file access.
- Realtime fallback.
- Security remediation plan and workflow regression testing.
- Automatic failover/failback end-to-end testing.
- PWA backend switch (same existing URL) in an isolated branch and then a separately authorized release.

## Conclusion

The live class assignments and core data relationships are mostly consistent, but that is only a small part of readiness. The current system remains an experimental replication foundation, not a usable backup application. Supabase remains the only live authority. No teacher should be routed to the Worker until every activation gate is passed and tested.
