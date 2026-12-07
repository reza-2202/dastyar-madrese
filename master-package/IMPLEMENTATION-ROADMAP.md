# Master package implementation roadmap and release gates

**Status:** execution checklist. Work must stay on a dedicated working branch until all gates pass.

## Phase 0 — source safety and reproducibility

- [ ] Record the exact source commit used as the extraction baseline.
- [ ] Keep production `main`, production Supabase, and school-one browser storage untouched.
- [ ] Maintain a strict distribution allow-list.
- [ ] Scan every generated artifact for student records, credentials, tokens, private keys, old backups and school-one identifiers.
- [ ] Capture baseline behavior for teacher, manager, parent and offline workflows.

**Gate:** reproducible source snapshot and clean artifact scan.

## Phase 1 — school-neutral application configuration

- [ ] Load one validated configuration in the main app and parent portal.
- [ ] Remove school identity, Supabase endpoint, deployment base path and PWA identity from hard-coded locations.
- [ ] Replace embedded rosters with a school-neutral import template while retaining manager bulk-import behavior.
- [ ] Preserve school-one legacy storage identifiers in its own build.
- [ ] Generate isolated localStorage, IndexedDB and service-worker cache namespaces for every new school.
- [ ] Fix service-worker cache cleanup so one deployment cannot delete another deployment's cache on the same origin.

**Gate:** build two distinct school configurations and prove that their local caches and PWA scopes do not collide.

## Phase 2 — backend boundary and data portability

- [ ] Introduce the provider adapter incrementally.
- [ ] Keep Supabase as the first supported adapter.
- [ ] Preserve delta sync, batching, retries, tombstones, idempotency and offline-first reads.
- [ ] Generate a clean schema baseline from reviewed definitions, not a production data dump.
- [ ] Reconcile the live migration inventory with source-controlled migration files.
- [ ] Provision a disposable Supabase project and apply schema, grants, policies, storage, realtime and scheduled jobs.
- [ ] Test export/import and school-year rollover on synthetic data.

**Gate:** clean database install plus behavioral parity for critical workflows.

## Phase 3 — security hardening

- [ ] Replace or harden custom password handling with a reviewed authentication design.
- [ ] Remove plaintext password storage and plaintext remembered credentials.
- [ ] Review every SECURITY DEFINER function and its EXECUTE grants individually.
- [ ] Review RLS for every exposed table and every tenant-owned row.
- [ ] Review Storage policies, Edge Function authorization, CORS and rate limits.
- [ ] Add cross-tenant denial tests for database, storage, RPC, realtime and background tasks.
- [ ] Add secret scanning and dependency checks to CI.

**Gate:** no unresolved critical/high security findings; tenant isolation tests pass.

## Phase 4 — subscription control plane

- [x] Define initial tenant, plan, subscription, entitlement, server registry, placement, backup/restore metadata and audit schemas in `database/control-plane-schema.sql` (schema only; not deployed).
- [ ] Implement server-side entitlement signing and verification.
- [ ] Define trial, active, grace, past_due, suspended, cancelled and expired transitions.
- [ ] Define offline grace period and data-export behavior.
- [ ] Add billing provider adapter without selecting a live provider prematurely.
- [ ] Ensure expiry never deletes or locks school data.

**Gate:** automated subscription lifecycle tests, including offline expiry and renewal.

## Phase 5 — multi-server operations

- [x] Define initial server registry and tenant placement metadata in the private control-plane schema; routing service and health orchestration remain to be implemented.
- [ ] Keep application nodes stateless.
- [ ] Define health checks, deployment waves, maintenance and drain behavior.
- [ ] Add encrypted scheduled backups and retention policies.
- [ ] Test restore to a clean environment.
- [ ] Document warm standby failover and failback.
- [ ] Define and test RPO/RTO per service tier.
- [ ] Do not enable multi-writer database replication until conflict resolution and fencing are proven.

**Gate:** successful disaster-recovery exercise with recorded timings and data-loss window.

## Phase 6 — release packaging and commercial readiness

- [ ] Build the three explicit profiles: (1) dedicated per-school application and backend; (2) centrally hosted shared SaaS with server-enforced tenant isolation; and (3) hybrid centrally hosted application with a dedicated school backend/data plane.
- [ ] Produce a clean ZIP from an explicit allow-list.
- [ ] Include setup guide, environment template, database setup, provisioning guide, operations guide and AI handoff instructions.
- [ ] Test on a fresh GitHub account/repository and a disposable Supabase organization/project.
- [ ] Verify parent portal, offline workflows, backup/restore, printing, PWA install and school-year rollover.
- [ ] Publish only after owner approval.

**Gate:** all tests pass, artifact scan is clean, and rollback/recovery instructions are verified.

## School onboarding and staff/student setup — required product phase

The complete school onboarding audit and acceptance criteria are recorded in `SCHOOL-ONBOARDING-REQUIREMENTS.md`. This is not yet implemented end-to-end. The existing app has a manager student import tool and a teacher-account editor, but it does not yet provide a complete secure school setup wizard, teacher account creation/import, or a verified class/teacher assignment workflow. Do not mark this phase complete until the acceptance tests in that document pass on a disposable Supabase project. Plaintext `sa_users.password` must not be extended; secure authentication and trusted server-side provisioning are prerequisites.

## Immediate next work

1. Inspect and map the existing application flows and persistence calls.
2. Define a machine-readable school/deployment configuration and validation rules.
3. Inventory all school-specific literals and browser storage access sites.
4. Implement a build-time configuration layer on the working branch only.
5. Add automated checks that fail closed when school-one data or production credentials are detected.


## Master data-neutralization checkpoint

Completed on `master-package-work`:
- bundled school-one class rosters are replaced with empty arrays;
- the fixed teacher-name map is empty so teacher accounts come from each school's database/cache;
- first-run seeding creates only an editable standard class skeleton, never sample students or default admin/teacher passwords;
- the school-one fixed-roster purge hook is removed, while the separate local-first teacher reload guard is retained.
A secure first-administrator provisioning path and authentication hardening remain release blockers; do not deploy the master package until those are completed and tested.
