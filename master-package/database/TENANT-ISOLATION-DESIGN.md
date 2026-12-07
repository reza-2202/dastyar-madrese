# Shared-deployment tenant isolation design

**Status: design and inventory only. Not an executable migration.**

This document is a release blocker checklist for the shared and hybrid deployment profiles. The current school schema snapshot was extracted from a single-school application. Adding a tenant registry to the control plane does not isolate any school data.

## Required invariants

1. Every school-owned row has one immutable `tenant_id` (UUID); it is never accepted as authorization merely because the browser submitted it.
2. Dedicated deployments still use a tenant ID, so backup/export and migration formats remain consistent with shared deployments.
3. In shared mode, every SELECT, INSERT, UPDATE, DELETE, RPC, Storage object, Realtime publication, scheduled job and Edge Function is scoped to the authenticated tenant.
4. Tenant membership and role claims are created/changed only by trusted server-side provisioning. Never authorize from editable `user_metadata`.
5. Updates must prevent changing `tenant_id`; RLS UPDATE policies require both `USING` and `WITH CHECK`.
6. A tenant can export its data, but cannot enumerate another tenant's rows, IDs, files, tokens, audit records or realtime events.
7. No shared traffic is allowed until cross-tenant denial tests pass for every data surface.

## Current school-table inventory

All 30 tables in the current baseline require a reviewed ownership decision. Unless explicitly documented otherwise, treat them as tenant-owned and add a non-null tenant reference before shared use.

| Schema | Table | Tenant isolation requirement |
|---|---|---|
| public | profiles | Bind profile to one tenant and authenticated identity |
| public | sa_achievements | Tenant scope every award and certificate |
| public | sa_activities | Tenant scope all activity records |
| public | sa_attendance | Tenant scope all attendance rows |
| public | sa_class_homework | Tenant scope class homework |
| public | sa_class_homework_feedback | Tenant scope feedback and referenced task |
| public | sa_classes | Tenant scope each class |
| public | sa_competencies | Tenant scope competency records |
| public | sa_discipline | Tenant scope discipline records |
| public | sa_documents | Tenant scope metadata and object paths |
| public | sa_evaluations | Tenant scope evaluation records |
| public | sa_finance | Tenant scope financial records |
| public | sa_homework_feedback | Tenant scope feedback and referenced task |
| public | sa_homework_tasks | Tenant scope tasks |
| public | sa_messages | Tenant scope all messages and recipients |
| public | sa_parent_portal_packages | Tenant scope package, class, token and expiry |
| public | sa_scores | Tenant scope all scores |
| public | sa_shared_inbox_bootstrap | Tenant scope bootstrap state |
| public | sa_shared_inbox_files | Tenant scope metadata and Storage object |
| public | sa_shared_inbox_tokens | Tenant scope token issuance and validation |
| public | sa_student_guidance | Tenant scope guidance records |
| public | sa_student_photo_tokens | Tenant scope token and photo lookup |
| public | sa_students | Tenant scope student records and class relationship |
| public | sa_sync_changes | Tenant scope change feed and tombstones |
| public | sa_sync_pulse | Tenant scope sync signals |
| public | sa_teacher_parent_link_permission | Tenant scope permission grants |
| public | sa_users | Tenant scope users; replace custom password auth before shared use |
| public | sa_weekly_schedules | Tenant scope weekly schedules |
| public | teacher_entries | Tenant scope teacher entries |
| dastyar_private | sa_birthday_reminders | Tenant scope reminder and dismissal state |

## Identity prerequisite

The current app includes a custom `sa_users` login model. It must not be treated as a trustworthy source of tenant authorization in a shared database. The shared profile requires a reviewed Supabase Auth identity mapping, such as a private membership table that maps `auth.uid()` to tenant and role. Trusted provisioning must set authorization claims in `app_metadata`, not `user_metadata`.

A future RLS policy pattern may use an authenticated tenant-membership relation. The exact policy and indexing design must be tested against the actual Supabase/Postgres version and the final login flow before migration. Do not copy a generic `auth.uid() = user_id` policy onto every table: some records are owned through class, teacher, parent, or task relationships.

## Relationship and write-path requirements

- Child rows must not be able to reference a parent row from another tenant. Use composite tenant-aware foreign keys where practical, for example `(tenant_id, class_id)` referencing a unique `(tenant_id, id)` on `sa_classes`.
- Every INSERT path must derive or verify tenant membership server-side.
- Every UPDATE path must retain the original tenant and validate the new tenant.
- DELETE and tombstone operations must preserve tenant scope and idempotency.
- Realtime filters are an optimization, not an authorization boundary; RLS remains authoritative.
- Storage object paths must include an immutable tenant namespace, and Storage policies must verify the tenant from trusted identity.
- Edge Functions must derive tenant from verified auth, not request JSON or URL parameters.
- Background jobs and scheduled functions must process one tenant at a time with explicit tenant context.
- Export, restore and school-year rollover must validate the tenant ID and never merge tenants.

## Migration sequence

1. Complete secure authentication and trusted tenant-membership provisioning.
2. Add a private data-plane tenant registry to a disposable database.
3. Add `tenant_id` and tenant-aware unique constraints/foreign keys to every table above.
4. Backfill the single-school tenant ID in a controlled migration; validate every row is assigned exactly once.
5. Replace old broad policies with per-table SELECT/INSERT/UPDATE/DELETE policies and least-privilege grants.
6. Review every RPC and SECURITY DEFINER function; revoke default PUBLIC EXECUTE unless explicitly required.
7. Add tenant-aware Storage paths and policies, Realtime checks, Edge Function authorization and cron context.
8. Add automated tests that authenticate as tenant A and prove tenant B's rows, objects, tokens, messages and events are inaccessible.
9. Load-test query plans and indexes with representative multi-tenant data.
10. Only after a clean restore and isolation test may the shared profile be enabled.

## Release gate

The shared and hybrid profiles remain **not production-ready** until all 30 tables and all related data surfaces are covered by a reviewed migration and passing cross-tenant tests. Dedicated school deployments may be prepared separately, but must still use unique school IDs and isolated project/storage/browser namespaces.
