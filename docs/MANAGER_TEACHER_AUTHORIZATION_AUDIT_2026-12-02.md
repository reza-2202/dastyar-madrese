# Manager/teacher authorization audit — 2026-12-02

## Scope and safety

Branch-only authorization work on `school-failover-replication-core-20261202`. No changes were made to `index.html`, `main`, GitHub Pages, live Supabase, deployed Cloudflare Workers, production D1, secrets, R2, Cron, or teacher traffic. The Worker data API remains fail-closed/read-only.

This work hardens the authorization predicate builder used by the experimental GET-only PostgREST read handler. It does not activate that handler for production data: the API still requires a verified baseline, an explicit enabled registry entry, and `authority_mode='backup_active'`.

## Explicit role policy

Manager accounts (`role=manager`) are currently unrestricted across the allowlisted school tables. This is the intended school-manager scope, but it still requires end-to-end review against the manager's actual PWA workflows.

Teacher accounts are scoped using the `class_scope` values mirrored from `sa_users.class_ids`. The policy is explicit per resource; a newly added or unknown resource is denied rather than automatically granted access because it happens to contain a `class_id` column.

| Resource | Teacher policy |
|---|---|
| `sa_students`, `sa_attendance`, `sa_activities`, `sa_discipline`, `sa_evaluations`, `sa_student_guidance`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, `sa_class_homework_feedback`, `sa_parent_contacts` | `class_id` must be in the authenticated teacher's class scope |
| `sa_classes` | Only class IDs in the authenticated teacher's scope |
| `sa_scores`, `sa_competencies` | Student must belong to a class in the authenticated teacher's scope |
| `sa_documents` | Class-scoped documents or documents owned by the authenticated teacher username |
| `sa_weekly_schedules` | Class-scoped schedules or schedules owned by the authenticated teacher username |
| `sa_messages` | Sender, recipient, or explicitly addressed class must match the authenticated teacher |
| `sa_users` | Only the authenticated teacher's own profile; the legacy password column remains excluded from the schema allowlist |
| `sa_finance` | Denied to teachers; manager-only |
| Any unclassified/new resource | Deny all teacher rows |

An empty class scope no longer blocks a teacher from their own profile, direct messages, or personally owned documents/schedules; it still denies class-owned student records. Invalid roles fail closed.

## Security hardening implemented

- Removed the implicit fallback that granted teacher access to any table with a `class_id` column.
- Added explicit resource categories and a policy classification function.
- Kept finance manager-only.
- Kept profile access self-only and excluded `sa_users.password`.
- Kept message access bound to sender/recipient/class membership.
- Deduplicated and bounded class-scope identifiers before building SQL parameters.
- Client-supplied filters are appended with AND; they cannot widen the server-enforced class predicate.
- Added tests for every PWA resource classification, empty class scope, unknown resources, invalid roles, and attempts to widen class scope through request filters.

## Validation

The Worker safety workflow passed on commit `10008fe16058f5eb17f295d370a4a73b9cc58e72`; the log reports 137 tests passed and 0 failed, including the new authorization tests. The subsequent cleanup commit `7ce5ecb67ba9071522989c586d595c30044a8e67` only removes unused policy metadata; CI for that final head must still be checked before calling the final branch state green.

## Remaining security gates — not yet verified

1. Confirm every mirrored `class_ids` value against the authoritative `sa_classes` rows and the actual teacher-to-class assignments; the current signed auth mirror transports the source `class_ids` array but does not independently reconcile class ownership.
2. Verify real row shapes and ownership values for `sa_documents.teacher_username`, `sa_weekly_schedules.owner`, and the message recipient JSON fields. Case/format mismatches should fail closed but may hide legitimate records.
3. Review manager-wide access against the real school management role and any especially sensitive fields/resources before enabling reads.
4. Implement and authorize POST/upsert/PATCH/DELETE with row-level checks on both old and new values, transactional journaling, and tombstones. Read policies alone do not secure writes.
5. Implement RPC, Storage, Edge Function, and Realtime equivalents with the same role/class checks.
6. Run isolated end-to-end tests with synthetic manager and multiple teachers in disjoint classes, including cross-class IDs, empty scope, disabled users, stale auth snapshots, and session revocation.
7. Only after all API, baseline, storage, and failback gates pass may readiness or teacher traffic be considered.

The health endpoint must continue reporting `api_ready=false` and `teacher_traffic_enabled=false`. This audit is a code-level authorization hardening step, not proof that the standby server is ready for real school use.
