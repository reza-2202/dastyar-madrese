# Master product architecture — target contract

**Status:** approved target design; implementation is staged and must pass release gates. This document does not authorize changes to the live school deployment.

## Product goals

Build one reusable school platform that preserves the source application's educational workflows while supporting three deployment shapes:

1. **Dedicated school deployment:** each school owns or controls an isolated application deployment and Supabase project.
2. **Central hosted service:** the product operator hosts many schools under monthly or annual subscriptions.
3. **Hybrid / dedicated hosted tenant:** a school uses the central product experience but receives a dedicated database/project or dedicated server when required.

The architecture must also support adding application servers, a standby server, and a controlled recovery/failover process without tying school data to one application host.

## Logical planes

### 1. Product control plane

Owns platform-wide operations only:

- school/tenant registry and immutable tenant ID;
- deployment mode and environment registry;
- subscription plan, status, start/end dates, renewal history and grace policy;
- entitlement issuance and verification;
- server/region registry, health state and maintenance state;
- provisioning jobs, release channels and audit events.

It must not become a back door into educational records. Support access to tenant data must be explicit, scoped, audited and time-limited.

### 2. School data plane

Contains each school's educational data and files:

- students, classes, staff and school settings;
- attendance, assessment, homework, discipline, reports and parent portal data;
- offline synchronization metadata and tombstones;
- school-owned document and photo storage.

The data plane can be a dedicated Supabase project per school or a shared hosted database with strict tenant isolation. These are separate deployment profiles, not mixed casually in one schema.

### 3. Application / delivery plane

Contains stateless application instances, static web assets, parent portal, Edge Functions/API services and background jobs. Any application instance must be replaceable: durable state belongs in the tenant data plane or explicitly shared durable services, never in one server's local disk.

## Deployment profiles

| Profile | App hosting | Database | Intended use |
|---|---|---|---|
| Dedicated | School-owned GitHub Pages or supported host | One Supabase project per school | School owns its environment |
| Central shared | Operator-managed app fleet | Shared tenant-aware database | Scalable subscription service |
| Central dedicated | Operator-managed app fleet or isolated app host | Dedicated Supabase project per school | Higher isolation / larger schools |

A school may migrate between profiles through a versioned export/import or controlled database migration. Tenant IDs and school data identity must remain stable.

## Tenant isolation requirements

- Every tenant receives a globally unique, immutable tenant ID; school display names are not identifiers.
- Shared-database mode requires tenant ownership on every tenant-owned row, composite foreign keys where practical, and RLS policies that derive tenant scope from trusted authenticated claims.
- Never trust a browser-supplied tenant ID as authorization.
- Cross-tenant reads/writes must be denied by default and covered by automated negative tests.
- Storage object paths and policies must include tenant scope and verify it server-side.
- Background jobs, RPCs, Realtime channels, exports and Edge Functions must enforce the same tenant boundary.
- Dedicated-project mode still uses a tenant ID in configuration and backups so migrations remain portable.

## Subscription and entitlement contract

The subscription service stores plan and billing state in the control plane. Educational data is never deleted when a subscription expires.

A signed entitlement should contain at least: tenant ID, plan ID, allowed features, issue time, expiry/check-in time, deployment profile, and entitlement schema version. The browser may cache a verifiable entitlement for a bounded offline grace period, but must not be trusted to mint or extend one.

Required states: trial, active, past_due, grace, suspended, cancelled, expired. State transitions and operator overrides must be audited.

On expiry:
- preserve all school records and local offline data;
- allow data export and backup;
- show a clear renewal state;
- apply only documented feature/access restrictions after a grace period;
- never silently erase, encrypt, or corrupt school data.

Billing provider integration is an adapter. Do not hard-code a specific payment provider before the target market and legal requirements are selected.

## Backend provider adapter

The existing Supabase implementation remains the first provider. Application code should progressively call a stable application-facing contract for data, auth, storage, realtime, functions and connectivity. Avoid a one-shot rewrite of all current queries.

Provider capabilities must be declared explicitly (transactions, realtime, object storage, scheduled jobs, auth, server functions). A provider switch is not considered complete until offline queue semantics and regression tests pass.

## Offline-first invariants

- Local reads remain fast and local-first.
- Only new or changed records are sent; do not introduce recurring full-table downloads.
- Preserve batching, delta sync, retry/backoff, idempotency keys and delete tombstones.
- A record created and then deleted before first successful sync must not be uploaded as create-then-delete.
- Reconnect must reconcile local changes and update dashboards without requiring logout.
- School namespaces must isolate localStorage, IndexedDB, service-worker caches and parent portal caches.
- School one's legacy browser storage names must remain unchanged in its own deployment.

## Multi-server and standby design

Application servers are stateless and horizontally scalable. A server registry records server ID, region, role, app version, health and tenant routing eligibility.

Initial supported topology:
- one active application region;
- one warm standby application region;
- external durable database and object storage;
- automated, tested backups with restore points;
- documented manual/controlled failover and failback.

Do not claim automatic database failover merely because a second app server exists. Database replication, write fencing, conflict handling and provider-specific failover must be designed and tested separately. The first release should use tested backup/restore or provider-supported recovery rather than unsafe dual-writer replication.

For each tenant, define a recovery point objective (RPO) and recovery time objective (RTO) before production launch. Backups must be encrypted, versioned, monitored and restore-tested. A backup that has not been restored in a test is not a verified backup.

## Release and compatibility rules

- Every release has a version, schema compatibility declaration and rollback plan.
- Database migrations are forward-only where possible and use expand/migrate/contract for risky changes.
- App and schema versions must be compatible during rolling deployments.
- Tenant provisioning is idempotent and produces an auditable deployment manifest.
- Secrets are injected into the target environment; no service-role key, database password or signing private key enters browser assets, Git, ZIPs or logs.
