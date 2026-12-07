# Control-plane database schema

## Scope

`control-plane-schema.sql` creates platform metadata tables in the private `dastyar_control` schema. It is intended for a **new, separate control-plane Supabase project/database**, not the school-one production project and not the current school data-plane baseline.

It defines:
- school/tenant registry and deployment mode;
- domain and path routing;
- subscription plans, subscription lifecycle and feature entitlements;
- application/standby server inventory and tenant placement;
- backup job metadata and restore history;
- idempotent billing webhook event references;
- platform audit events.

It deliberately stores no student, parent, teacher, attendance, grade, or school-record data. It stores only backup object references and encryption-key references, never backup encryption keys.

## Important limits

This schema does **not** make the current application data plane multi-tenant by itself. The 30 school application tables in `schema-baseline.sql` still need a separately designed and tested tenant-isolation migration. Do not enable shared-school traffic until every table, Storage object, Realtime channel, RPC, Edge Function, and background job has enforced tenant isolation.

The application currently uses a custom school-user model. Do not assume that `auth.uid()` or JWT claims already identify a school. A server-verified identity and authorization design is a prerequisite for shared deployment.

## Security model

- The schema is not intended for direct browser access.
- `anon` and `authenticated` receive no schema/table privileges.
- `service_role` receives access for trusted server-side control-plane services only.
- RLS is enabled as defense in depth; no browser policies are created.
- Never put a service-role key in the browser, repository, ZIP, or user-facing configuration.

## Safe application order

1. Create a separate disposable control-plane project.
2. Review this SQL and run it only there.
3. Inspect the created tables, constraints, indexes, grants and RLS state.
4. Add server-side provisioning and entitlement services.
5. Test tenant routing, subscription transitions, backup metadata and restore audit.
6. Only then connect any real school tenant.

No production project is modified by this file.
