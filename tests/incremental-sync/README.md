# Incremental sync: no-cost proof of concept

This folder is an isolated PostgreSQL proof of concept. It is not a production migration and is not referenced by the live application.

## What the test validates

- A database-generated monotonic sequence for deterministic cursor paging.
- INSERT, UPDATE, and DELETE tombstones, including hard deletes.
- Transactional behavior: a rolled-back write must not leave a visible event.
- Metadata-only events (table, row ID, operation, sequence, timestamp), never full student rows.
- Strictly forward cursor pagination.

## Why this is not yet safe to deploy

The production app currently uses the Supabase anon client and custom school roles. A change-log table cannot simply be made readable to anon: that would add a new data-discovery surface. A SECURITY DEFINER RPC also cannot be considered safe until its caller authorization is proven against the app's actual identity model and existing RLS policies.

The production schema has inconsistent timestamp columns and multiple RLS policy patterns. Any production implementation must first prove that a teacher/manager can read only the change events they are already authorized to observe, while preserving Realtime, offline queue semantics, and deletes. This lab intentionally does not create production tables, alter RLS, or change index.html.

## Cost and isolation

GitHub Actions runs this PostgreSQL 16 service as an ephemeral container. It uses no Supabase branch, paid database, production credentials, or school data.
