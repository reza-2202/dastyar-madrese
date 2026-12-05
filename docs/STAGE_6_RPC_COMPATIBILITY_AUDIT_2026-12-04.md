# Stage 6 — RPC compatibility and authorization audit

Date: 2026-12-04
Branch: `school-failover-release-candidate-20261204`
PR: #221 (Draft; base `main`)
Scope: read-only inspection of the live Supabase RPC catalog and the candidate branch's PWA call sites. No production changes.

## Result

**Stage 6 audit is closed; RPC compatibility acceptance is BLOCKED.** All 14 expected RPC definitions were found in the live Supabase `public` schema. The Worker candidate deliberately returns HTTP 501 for `/rest/v1/rpc/*`; this fail-closed behavior remains unchanged. No RPC is enabled or claimed compatible.

This is a completed compatibility/security audit, not completion of RPC implementation and not production failover readiness.

## Evidence collected

- Read current PR #221 metadata and candidate head before inspection.
- Read the candidate branch `index.html` and the Worker entry point.
- Queried `pg_proc` for exact argument signatures, result types, SECURITY DEFINER flags, search_path settings, and function definitions for all 14 RPCs.
- Read Supabase migration inventory to establish the related feature migrations.
- Candidate PWA call sites were confirmed for the RPCs listed below. The front end passes legacy `p_username` / `p_password` credentials to these calls.
- All 14 live functions are SECURITY DEFINER. This makes exact authorization, safe search_path behavior, and side-effect parity mandatory before any replacement is exposed.

## RPC-by-RPC disposition

| RPC | Live contract / effects | Candidate disposition |
|---|---|---|
| `issue_sa_student_photo_token` | username/password authentication; creates a 12-hour photo token containing user, role and class scope | BLOCKED — legacy credential check and photo-token consumer/storage authorization must be replaced together |
| `sa_birthday_reminders_list` | teacher-only; reads `dastyar_private.sa_birthday_reminders`; returns typed reminder rows | BLOCKED — private-schema table and generation lifecycle are not mirrored in D1 |
| `sa_birthday_reminders_dismiss` | teacher-only; marks only that teacher's reminder IDs dismissed; returns affected count | BLOCKED — private-schema state, idempotency and ownership parity absent |
| `set_teacher_parent_link_permission` | admin/manager only; upserts the global teacher-parent-link permission | BLOCKED — global setting and manager authorization require a D1 contract and audit parity |
| `get_teacher_parent_link_permission` | authenticates admin/manager/teacher; reads global permission | BLOCKED — same identity and settings mirror gap |
| `set_parent_portal_access` | class-authorized; enables/disables package link and updates expiry/token state | BLOCKED — package lifecycle, token continuity and expiry semantics not replicated |
| `publish_parent_portal_package` | class-authorized; validates package object/records and 15 MiB limit; creates/reuses token and publishes package | BLOCKED — large payload handling, token generation, atomic upsert and parent-facing read path are not implemented |
| `get_parent_portal_package_mode` | class-authorized; reads active, unexpired package and login mode | BLOCKED — depends on package state and authorization helper parity |
| `refresh_parent_portal_package` | class-authorized; validates and refreshes an active package while preserving login-mode rules | BLOCKED — conditional update and active-package semantics are not replicated |
| `sa_achievements_save` | manager/teacher auth; validates student/class, teacher class scope and nomination kind; idempotent insert | BLOCKED — must reproduce source helper, scope, conflict ownership and complete row shape |
| `sa_achievements_list` | returns all rows to admin; class-scoped and target-teacher rows to teacher | BLOCKED — exact visibility predicate and JSON ordering/shape not proven against D1 |
| `sa_achievements_delete` | admin-only hard delete; returns deleted identifiers | BLOCKED — deletion side effects/award-certificate references and audit parity unresolved |
| `sa_achievements_manager_hide` | admin-only; toggles manager-hidden metadata and timestamps | BLOCKED — metadata and role enforcement parity absent |
| `sa_achievements_review` | admin-only; validates status/medal level and updates decision/award metadata | BLOCKED — validation, return shape, atomic update and certificate effects not reproduced |

## Cross-cutting blockers

1. **Credential contract mismatch:** source RPCs accept raw legacy `p_username` / `p_password`. Candidate auth is based on opaque bearer sessions and PBKDF2 password verification; forwarding or storing the raw password in the standby RPC layer would undermine the Stage 4 security model.
2. **SECURITY DEFINER semantics:** all 14 functions execute with elevated database privileges. Their role checks, class ownership checks, helper calls, search_path protections, errors and transaction boundaries must be recreated explicitly; a generic RPC proxy is unsafe.
3. **Unmirrored dependencies:** birthday reminders use `dastyar_private`; parent portal RPCs depend on package/token lifecycle; photo token issuance depends on private photo authorization/storage; achievements depend on `sa_achievements_auth`, student/class scope and award-certificate relationships.
4. **No verified D1 parity tests:** no source-vs-D1 contract tests currently prove arguments, result shapes, authorization denials, retry/idempotency, side effects or rollback behavior for these RPCs.
5. **No live-PWA standby integration:** the PWA still uses the primary Supabase client. No real manager/teacher session has exercised these RPCs against the candidate Worker.

## Safety decision

- Keep `/rest/v1/rpc/*` fail-closed (HTTP 501).
- Do not enable any RPC registry entry.
- Do not accept legacy password fields as a substitute for bearer-session authentication.
- Do not alter the live PWA, Supabase schema/data/policies, Worker deployment, D1 school database, DNS, Pages, or traffic routing.
- No migration, deployment, merge, or data movement was performed.

## Exit criteria for a future RPC implementation stage

For each RPC: define a bearer-session contract; reproduce source authorization and class scope; map every dependent table and storage object; match arguments, return values and error behavior; implement transactional/idempotent effects; add positive and negative manager/teacher tests plus retry/rollback tests; then run isolated D1 integration tests. Only after all 14 pass source-parity tests should RPC readiness be reconsidered.

**Stage 6 status: AUDIT CLOSED — IMPLEMENTATION / ACCEPTANCE BLOCKED.**
