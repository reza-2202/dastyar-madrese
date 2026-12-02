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

The authorization scenario suite now executes the generated authorization SQL against an in-memory SQLite database with synthetic manager and disjoint teacher accounts. It verifies student and score isolation, resistance to client filter widening, manager-only finance access, self-only user profile reads (without the legacy password column), teacher-owned/class-scoped documents and schedules, and message sender/recipient/class visibility.

On branch head `99bff49ca83727b25238d79602f979ba3e98c584`:
- School failover Worker safety workflow: passed; 143 tests passed, 0 failed. The six SQLite-backed isolation scenarios passed.
- Standby Worker safety workflow: passed.
- Replication outbox PostgreSQL workflow: passed.
- PWA cache/guardrail checks, scheduled dispatcher tests, and all five Supabase Edge Function Deno type-checks in the failover workflow passed.

The SQLite-backed scenarios run on the Node 22 failover workflow. They are conditionally skipped on Node 20 runners where the built-in `node:sqlite` module is unavailable; the rest of the Worker suite remains compatible and passed there.

## Remaining security gates — not yet verified

1. Confirm every mirrored `class_ids` value against the authoritative `sa_classes` rows and the actual teacher-to-class assignments; the current signed auth mirror transports the source `class_ids` array but does not independently reconcile class ownership.
2. Verify real row shapes and ownership values for `sa_documents.teacher_username`, `sa_weekly_schedules.owner`, and the message recipient JSON fields. Case/format mismatches should fail closed but may hide legitimate records.
3. Review manager-wide access against the real school management role and any especially sensitive fields/resources before enabling reads.
4. Implement and authorize POST/upsert/PATCH/DELETE with row-level checks on both old and new values, transactional journaling, and tombstones. Read policies alone do not secure writes.
5. Implement RPC, Storage, Edge Function, and Realtime equivalents with the same role/class checks.
6. Run isolated end-to-end tests with synthetic manager and multiple teachers in disjoint classes, including cross-class IDs, empty scope, disabled users, stale auth snapshots, and session revocation.
7. Only after all API, baseline, storage, and failback gates pass may readiness or teacher traffic be considered.

The health endpoint must continue reporting `api_ready=false` and `teacher_traffic_enabled=false`. This audit is a code-level authorization hardening step, not proof that the standby server is ready for real school use.

## Authoritative teacher-to-class reconciliation — branch-only follow-up

The PWA source confirms that teacher accounts carry `sa_users.class_ids`, while the authoritative class catalogue is `sa_classes(id, teacher_user, teacher_name)`. The existing PWA supports two identity conventions: account `username` matching class `teacher_user`, or account `full_name`/ `username` matching class `teacher_name`. The branch auth mirror now checks these relationships before hashing or sending each teacher account.

- Reads the authoritative class catalogue from the primary Supabase source using a bounded read-only request (maximum 500 class rows).
- Rejects malformed, duplicate, oversized, or unknown class IDs.
- Rejects a teacher whose assigned class row is owned by a different teacher identity.
- Accepts either identity convention already used by the PWA, avoiding a forced change to the live login naming model.
- Manager accounts are not restricted by teacher-class reconciliation.
- Any mismatch aborts the auth snapshot before that page is mirrored; it does not silently grant the class or rewrite source assignments.
- Added seven Deno tests covering both supported identity conventions, valid assignments, missing classes, cross-teacher assignment, malformed/duplicate IDs, and manager handling.

Validation on branch head `8e256a901b34faf5c970df0824b87864251499ef`:
- Worker safety and PWA guardrail workflow: passed (143 Worker tests, plus the 4 dispatcher tests and all Deno type checks).
- Teacher class assignment reconciliation: 7 Deno tests passed.
- This remains a code/fixture validation only. It has not been run against live Supabase data, and no production credentials, schema, or teacher traffic were touched.
