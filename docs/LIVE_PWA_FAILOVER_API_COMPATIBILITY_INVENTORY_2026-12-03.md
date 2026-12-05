# Live PWA failover API compatibility inventory — 2026-12-03

## Safety boundary
This is a read-only inventory of the current `index.html` and the isolated branch `school-failover-replication-core-20261202`. It changes no live application code, primary Supabase schema, Worker deployment, secrets, or school data. It is not a readiness approval.

## Live PWA call surface
Static scan of the current `index.html` found:
- 187 direct `.from(...)` call sites across 20 distinct resource names (one is the Storage bucket alias `teacher-documents`, not a PostgREST table).
- 11 statically detected RPC call sites; follow-up inspection of literal/dynamic achievement references confirms 14 distinct RPC names in the complete PWA RPC contract.
- 9 Storage `.from(...)` call sites, all using bucket `teacher-documents`.
- 1 Realtime channel name: `dastyar-school-dashboard-live-counters`.
- No `.functions.invoke(...)` call sites detected.

Direct PostgREST table resources found:
`sa_users`, `sa_classes`, `sa_students`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_activities`, `sa_evaluations`, `sa_discipline`, `sa_finance`, `sa_parent_contacts`, `sa_student_guidance`, `sa_documents`, `sa_messages`, `sa_weekly_schedules`, `sa_homework_tasks`, `sa_homework_feedback`, `sa_class_homework`, `sa_class_homework_feedback`.

RPCs found:
- `issue_sa_student_photo_token`
- `sa_birthday_reminders_dismiss`
- `sa_birthday_reminders_list`
- `set_teacher_parent_link_permission`
- `get_teacher_parent_link_permission`
- `set_parent_portal_access`
- `publish_parent_portal_package`
- `get_parent_portal_package_mode`
- `refresh_parent_portal_package`
- `sa_achievements_save`
- `sa_achievements_list`
- `sa_achievements_delete`
- `sa_achievements_manager_hide`
- `sa_achievements_review`

The scan found 14 distinct RPC names across the live PWA, including four achievement RPCs omitted from the earlier inventory. Each RPC argument, response, authorization, and side-effect contract must be reviewed individually before implementing it.

## Existing Worker routing and closed gates
- `GET /rest/v1/<table>` is routed to the PostgREST read handler.
- `POST/PATCH/DELETE /rest/v1/<table>` is routed to the mutation handler.
- `/rest/v1/rpc/*` currently returns HTTP 501 `service_not_implemented`.
- `/storage/*` and `/functions/*` currently return HTTP 501.
- The PWA's Realtime channel has no equivalent Worker/WebSocket subscription route.
- Health intentionally reports `api_ready:false`, `baseline_complete:false`, `reverse_sync_ready:false`, and `teacher_traffic_enabled:false`.

## Important resource mismatches / security constraints
1. The live PWA still references `sa_parent_contacts`, but the current primary Supabase schema inventory says that relation is absent; the live code has local fallback behavior. Do not invent a D1-only server table or silently redirect this resource.
2. The schema contract excludes `sa_users.password`; raw passwords must never be mirrored or exposed through generic REST. Preserve the separate credential-safe auth mirror.
3. Sensitive shared-inbox/photo token and bootstrap resources must remain outside generic replication/API exposure.
4. `sa_finance` must remain manager-only. Teacher class scoping and message recipient scoping must be checked for every read and write operation.
5. The Storage bucket is used for teacher documents. User scope for this temporary failover has deferred binary uploads; metadata and file availability must not be misrepresented as fully supported.
6. The current Worker has an allowlisted read schema, but schema allowlisting alone does not establish complete parity with Supabase/PostgREST semantics.

## Next implementation order
1. Finish a call-site-by-call-site table CRUD contract matrix (HTTP verb, filters, upsert/conflict behavior, selected representation, ordering/range, role, class scope, and offline retry behavior) before changing any handler.
2. Add/complete automated Worker contract tests for every table/verb actually used by the PWA, especially attendance, evaluations/scores, discipline, finance, messages, homework, and weekly schedules.
3. Implement only proven-safe gaps in the isolated Worker branch; keep manager-only finance and teacher class isolation enforced in both read and write paths.
4. Review each RPC separately. Start with low-risk, non-binary school workflows; parent portal package RPCs and photo-token RPCs require dedicated secret/token design and must not be generalized.
5. Design a deliberate Realtime substitute for the dashboard counters (authenticated, scoped, reconnect-safe, low-frequency/low-cost) and test teacher-to-manager and manager-to-teacher visibility.
6. Keep Storage binary transfer deferred during outage as agreed; verify metadata behavior and ensure the UI clearly retains queued local files until primary Supabase returns.
7. Only after compatibility, security, baseline, reverse-sync, and full outage/failback tests pass should production configuration or cutover be considered, with explicit owner approval.

## Current conclusion
The isolated branch is materially advanced but is not yet a usable standby for the live PWA. The highest-impact blockers are RPC (14 names), Realtime (one dashboard channel), and exact PWA CRUD compatibility. No production changes were made by this inventory.


## Follow-up — payload-free message deletion invalidation (2026-12-03)

The isolated Worker change feed now emits a table-only `sa_messages` invalidation to teacher sessions when a backup-side message deletion is journaled. Delete events intentionally contain no row payload, so the feed does not disclose message IDs, text, recipients, or audio URLs. The subsequent authenticated PostgREST read remains responsible for enforcing participant/class scope. This avoids leaving a teacher's inbox stale after a manager deletes an urgent notice.

Coverage added in `cloudflare/worker/test/realtime-changes.test.js`: a teacher receives only `changed_tables:["sa_messages"]` and the opaque cursor for a deletion event with a null payload. The Worker safety workflow passed on the test commit. This is a server-side feed behavior improvement only; the PWA is not yet wired to poll/subscribe to the standby feed, and message CRUD remains disabled pending its separate source authorization and read-state parity review.


## Follow-up — exact RPC signature registry (2026-12-04)

The Worker now imports the live PWA RPC argument contract and derives its fail-closed capability registry directly from that source. This prevents the registry from drifting independently of `live-api-contract.js`.

- All 14 PWA RPC names and their exact argument names are represented.
- All 14 remain disabled; none has authorization parity verified.
- Every current PWA RPC signature includes legacy `p_username` and `p_password` arguments. The Worker requires an opaque bearer session instead and explicitly does not accept those browser-supplied credentials as an authorization substitute.
- Tests assert exact key/argument parity between the source contract and the capability registry, and exercise every inventoried `/rest/v1/rpc/<name>` route to ensure it remains fail-closed.
- This is a contract-drift and safety improvement, not RPC implementation or PWA integration. Converting these routines safely requires a session-aware adapter and individually verified role, class, audit, token, and side-effect semantics.

The new registry and tests are on the isolated branch only. Production remains unchanged.


## Follow-up — release isolation check (2026-12-04)

A fresh comparison against the current `main` branch found that this failover branch is **not a backend-only diff**:

- `main` HEAD at inspection: `9b4c4245556b9208e72781065e318d716ec9e1e7`.
- Failover branch HEAD at inspection: `1859786884c4e1c4c3e3509cc911e36b5cc2d567`.
- Current `index.html` blob on `main`: `99ac638f11e4374c8ea9a0fbdbc8ead34cd14b70`.
- `index.html` blob on the failover branch: `473ff562b65e557026d960d6fe97b3ce436c5d38`.
- The branch's PWA file history includes the separate `school-efficiency-cache-20261202` work (including GET coalescing, attendance-download coalescing, reduced fallback polling, and student-photo cache changes). The GitHub comparison reports the PWA file as modified (154 additions, 18 deletions) relative to `main`.

This means merging the current branch would not be a pure server-only change and could also carry PWA/service-worker changes. **Do not merge this branch as a failover-only release.** Before any merge, either review and explicitly approve those PWA changes or create a clean backend-only release branch based on the exact current `main` and transfer only reviewed backend files/commits. This finding does not mean the live PWA was changed: `main` and the live deployment were not modified by this inspection.

The comparison also confirms that CI is green for the latest failover branch commit: Worker safety and PostgreSQL outbox tests both succeeded on `1859786`. The Standby Worker workflow last succeeded on the preceding tested commit `58fbd4e`; it must be rerun against the eventual clean release candidate.
