# Deployment profiles and school provisioning runbook

Product: `MASTER-SCHOOL-FULL-PRODUCT-2026`

This document is the operational definition of the three supported school deployment profiles. The profile names are `dedicated`, `shared`, and `hybrid`. They are configuration targets today; a profile is not considered production-ready until its provisioning, security, migration, and end-to-end gates pass.

## Profile 1 — Dedicated school installation

**Meaning:** each school receives its own application deployment and its own backend project.

- Separate GitHub repository (or isolated deployment repository) for that school.
- Separate hosting/deployment target and school-specific public configuration.
- Separate Supabase project, database, Storage, Edge Functions, Auth configuration and secrets.
- Immutable `school.id` and matching local storage namespace.
- The school's records never share database tables with another school's records.
- School updates are delivered from the maintained master release to that school's repository through a controlled upgrade process; do not copy live school data into the master repository.

**Provisioning sequence:** create the school identity; create its GitHub repository from a reviewed release; create a fresh Supabase project; apply versioned migrations; configure secrets only in the target environment; generate `school-config.js`; deploy; run the school-specific preflight and manager/teacher/parent smoke tests; then hand over the school URL and recovery instructions.

**Isolation boundary:** infrastructure/project separation is the primary tenant boundary. Browser configuration contains only public values; service-role and other secrets remain server-side.

## Profile 2 — Central shared platform

**Meaning:** schools use one centrally operated application and a shared backend/database platform.

- One central application deployment and central control plane.
- Multiple schools are tenants in the shared school-data plane.
- Every school row, relationship, Storage object, RPC, Edge Function, Realtime channel, export, backup and offline queue must be scoped to a server-verified tenant identity.
- RLS policies and server-side authorization must derive tenant membership from trusted identity/session data; a browser-supplied `school.id` or tenant ID is never sufficient authorization.
- Subscription plans, limits, invoices and entitlements live in the control plane; they do not replace data-plane authorization.
- Expired subscriptions must not delete or encrypt school records; provide export, a defined grace period and controlled read-only/suspension behavior.

**Provisioning sequence:** create tenant in the control plane; create the first authorized school administrator through a secure invitation/provisioning flow; assign plan and entitlements; create tenant-scoped defaults; verify RLS and Storage policies; run cross-tenant negative tests; enable the tenant only after every isolation test passes.

**Release blocker:** shared mode must remain disabled until all school tables and every non-table data path have server-enforced tenant isolation and automated cross-tenant tests. A tenant column or browser-side filter alone is not isolation.

## Profile 3 — Hybrid / centrally hosted with dedicated school data plane

**Meaning:** the school uses the central application and operations experience, but its database/backend (and optionally its application/data server node) is dedicated to that school.

- One centrally maintained application release and central control plane.
- A tenant-to-backend placement record routes the school to its assigned dedicated Supabase project or dedicated backend.
- School data, Storage, credentials and backups are isolated in the school's own backend project.
- The central control plane stores only the minimum routing, lifecycle, plan and operational metadata; it must not become a copy of the school's academic records.
- The school may later move from shared placement to a dedicated backend without changing its school identity, provided export/import, cutover, verification and rollback are tested.
- Dedicated application server placement is optional and separate from dedicated database placement.

**Provisioning sequence:** create tenant; provision a dedicated backend; apply the same versioned school schema; register backend placement in the control plane; generate/resolve server-side routing; store secrets in the target server environment; run data-isolation, routing, migration and recovery tests; then activate the tenant.

**Important distinction:** this is not the same as Profile 1. In hybrid mode the application remains centrally operated; in dedicated mode the school's application deployment/repository is separate as well.

## Shared server, multiple application servers and standby

The application tier should be stateless so multiple application servers can serve requests for the same tenant placement. A load balancer or routing layer may direct traffic to healthy application nodes. A warm standby node and tested backup/restore procedure are part of the initial disaster-recovery plan.

A second application server does **not** automatically provide database failover. Do not enable multi-writer, automatic database promotion or claim zero-data-loss failover until database replication, lag monitoring, fencing/split-brain prevention, promotion, rollback and recovery have been implemented and exercised under failure tests. The initial safe operating model is controlled recovery from verified backups, with an explicitly documented recovery point and recovery time objective.

## Mode comparison

| Capability | Dedicated | Shared | Hybrid |
|---|---|---|---|
| Application deployment | Per school | Central shared | Central shared |
| GitHub application repo | Per school deployment repo | Central platform repo | Central platform repo |
| School database/backend | Per school | Shared multi-tenant | Per school |
| Primary isolation | Separate infrastructure | Server-enforced tenant isolation | Separate backend plus tenant-aware control plane |
| Central control plane | Optional operational metadata | Required | Required for routing/placement |
| Subscription management | Optional | Required for commercial use | Required for centrally hosted service |
| School-specific server | Yes/optional | Usually no | Optional |
| Current release status | Not certified | Blocked pending tenant security | Blocked pending routing and backend isolation |

## Non-negotiable provisioning and release checks

1. Never create or provision a school using another school's immutable ID, backend credentials, local namespace, PWA cache identity or backup encryption context.
2. Never commit secrets, service-role keys, real student/teacher records or production exports.
3. Generate configuration from validated deployment inputs; do not hand-edit a built release's generated school config.
4. Test initial administrator provisioning, teacher and parent access, offline sync, reconnect, delete-before-sync, backup/restore, school-year rollover, PWA cache separation and cross-school negative cases.
5. For shared and hybrid modes, verify that changing a browser-supplied tenant ID cannot read or mutate another school's data.
6. Keep application-server availability, database availability and backup recoverability as separate health signals.
7. Do not deploy any profile to a real school until the corresponding release gate is signed off.

## Current implementation truth

The source branch currently contains profile names/config validation, architecture, a control-plane metadata schema, a school database baseline, a partial backend-provider boundary and automated source-level tests. These are building blocks, not proof of operational readiness.

Not yet certified: complete REST/Storage/Functions/Realtime/Auth adapter migration; complete tenant isolation; secure first-admin provisioning; fresh Supabase installation; cross-tenant security tests; browser E2E for all school workflows; tested backup/restore and year rollover; tested shared/hybrid routing; multi-node recovery drills; final clean release artifact.

Until those items pass, use this branch only as a development/transfer snapshot. Do not install it for a live school.
