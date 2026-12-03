# PWA CRUD operation matrix for school failover — 2026-12-03

Branch reviewed: `school-failover-replication-core-20261202` (starting HEAD `2891dae8736413fba6ee710da4ab3ec0c2c3b017`).

This is a static call-site inventory of the current root `index.html`, cross-checked against the isolated Worker read/mutation handlers, mutation authorization, source-row validation, and current tests. It does not claim runtime equivalence with Supabase.

## 1. Live PWA operations by resource

Counts are direct `.from(table)` call sites where the method was detected in the surrounding chained expression. They are inventory counts, not unique workflows.

| Resource | SELECT | INSERT | UPSERT | UPDATE | DELETE | Worker state |
|---|---:|---:|---:|---:|---:|---|
| sa_users | 9 | 0 | 2 | 6 | 0 | Read self-only; generic writes blocked; credential/auth sync only |
| sa_classes | 1 | 0 | 1 | 0 | 0 | Read supported; mutation schema exists but writer/role parity requires review |
| sa_students | 14 | 23 | 3 | 18 | 2 | Read scoped; manager-only writes; delete explicitly blocked; photo_path changes blocked |
| sa_attendance | 1 | 0 | 0 | 1 | 3 | Read scoped; write path implemented with manager/teacher approval restrictions and supported bulk filters |
| sa_scores | 1 | 0 | 4 | 0 | 4 | Read via student-class relation; write authorization/schema exist; delete filter/row parity needs validation |
| sa_competencies | 1 | 0 | 2 | 0 | 1 | Read via student-class relation; write authorization/schema exist; delete filter/row parity needs validation |
| sa_activities | 5 | 4 | 0 | 5 | 2 | Read/write source schema and class-scope authorization exist; validate actual PWA conflict/update patterns |
| sa_evaluations | 3 | 1 | 3 | 0 | 5 | Read/write source schema and class-scope authorization exist; PWA also has a custom deleteRemote fallback |
| sa_discipline | 3 | 1 | 0 | 3 | 1 | Read/write path exists; teacher inserts remain pending; reviewed records locked for teachers |
| sa_finance | 1 | 1 | 0 | 2 | 1 | Read manager-only; teacher insert restricted to pending; updates/deletes manager-only |
| sa_parent_contacts | 1 | 0 | 1 | 0 | 1 | Not a live primary Supabase relation; must remain local/fail-closed |
| sa_student_guidance | 1 | 0 | 1 | 0 | 0 | Generic mutation blocked pending trigger/RPC parity |
| sa_documents | 11 | 1 | 0 | 2 | 1 | Read owner/class scoped; generic mutation blocked pending Storage metadata parity |
| sa_messages | 4 | 3 | 0 | 0 | 2 | Read participant/class scoped; generic mutation blocked pending message visibility/read-state parity |
| sa_weekly_schedules | 2 | 0 | 2 | 0 | 0 | Read owner/class scoped; source schema and owner/class write authorization exist |
| sa_homework_tasks | 6 | 1 | 1 | 3 | 0 | Partial write support; classwide workflow supported under narrow rules; guidance-trigger updates/deletes blocked |
| sa_homework_feedback | 3 | 2 | 0 | 0 | 0 | Read/write schema and class-scope authorization exist |
| sa_class_homework | 4 | 1 | 0 | 2 | 0 | Read/write schema and class-scope authorization exist |
| sa_class_homework_feedback | 2 | 1 | 0 | 0 | 0 | Read/write schema and class-scope authorization exist |

The scan found 187 direct `.from(...)` call sites across 19 PostgREST resource names plus the `teacher-documents` Storage bucket. It found 10 distinct RPC names in 11 call sites. One `sa_evaluations` path uses a custom `deleteRemote` fallback and should not be mistaken for an ordinary Supabase REST delete.

## 2. Existing server-side safeguards confirmed in code

- Read requests are denied until the backup authority and verified baseline gates are active and the resource registry is enabled.
- Mutation requests are denied until backup authority and baseline gates are active.
- `sa_users` generic writes are blocked; password/credential handling stays in the dedicated auth mirror.
- `sa_finance` reads are manager-only; teacher writes are constrained to pending records and cannot set approval fields.
- Teacher reads and writes are class-scoped, or owner/participant-scoped for the relevant resource types.
- Teacher discipline writes remain pending; manager-reviewed discipline records are locked to teacher changes.
- Student photo path changes are blocked because binary Storage failover is deferred.
- Homework task changes that would require missing guidance-trigger parity are rejected.
- Parent contacts are explicitly not exposed because the live primary relation is absent.
- Unknown resources and columns fail closed.

## 3. Specific compatibility gaps before any API promotion

1. **Students:** the PWA has 23 insert, 18 update, and 2 delete call sites. Standby writes are manager-only, student deletion is blocked, and photo path changes are blocked. Confirm the UI queues/retries these operations safely during outage rather than reporting false success.
2. **Messages:** three insert and two delete call sites exist, but generic message writes are blocked. Implementing this safely requires recipient, class, read-state, and manager/teacher visibility semantics—not a generic table write.
3. **Documents:** 11 read and four mutation call sites exist; the actual binary bucket is deferred. Do not mark an upload complete when the file is only local or queued.
4. **Homework:** classwide homework, individual homework tasks, and feedback use different workflow rules. Keep archive/completion distinct from physical deletion and preserve guidance/task relationships.
5. **Scores/evaluations/competencies:** multiple upsert/delete paths exist. Verify each conflict target and bulk-delete filter against source Postgres semantics.
6. **Finance:** test manager read/approval and teacher pending-submission behavior with separate manager and teacher identities. Never widen teacher finance reads.
7. **Weekly schedules:** validate the PWA's class/owner upsert conflict behavior and ensure schedule writes appear to the manager without cross-class leakage.
8. **Realtime:** the dashboard channel `dastyar-school-dashboard-live-counters` has no Worker replacement. CRUD success alone does not provide immediate manager dashboard updates.
9. **RPC:** all 10 RPC names remain unimplemented on the Worker. Their parameter and return contracts need individual review; photo token and parent portal access/package RPCs require dedicated security design.
10. **Failback:** no resource should be enabled for teacher traffic until journal delivery, conflict handling, source-side acceptance, and return-to-primary behavior are tested end to end.

## 4. Recommended implementation order

A. Add contract tests first for attendance, activities, evaluations, scores, competencies, discipline, finance, weekly schedules, class homework and feedback. Include teacher and manager identities, class boundary tests, replay/idempotency, and source-compatible response behavior.

B. Keep blocked workflows blocked until their actual PWA contract is implemented: users/auth, messages, documents/storage, student guidance, achievements, parent portal and photo tokens.

C. Add a dedicated authenticated low-cost Realtime replacement for the dashboard counters only after event scoping, reconnect, and no-duplicate behavior are tested.

D. Test outage → teacher writes → manager sees changes → Supabase recovery → exact reverse sync → normal Supabase mode. Only then consider promotion, with explicit owner approval.

## 5. Production safety

No live `index.html`, main branch, primary Supabase migration, production Worker, secret, or production D1 configuration was changed by this review. This matrix is not a declaration of readiness. Production teacher traffic must remain disabled.
