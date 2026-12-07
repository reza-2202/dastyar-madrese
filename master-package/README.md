# Dastyar School — Master Package (Work in Progress)

> **Status: preparation snapshot only — NOT READY TO DEPLOY.**
> This branch is a protected working copy for building the reusable master package.
> The original `main` branch and the live school deployment have not been changed.

## What is included so far

- `database/extensions.sql`: required PostgreSQL extensions; apply first.
- `database/schema-baseline.sql`: schema-only snapshot generated from the live school database. It includes the current `public` and `dastyar_private` application tables, constraints, indexes, policies, functions, triggers, and Storage bucket definitions. It does **not** export school records.
- `database/privileges-snapshot.sql`: current application grants captured for review; do not treat these as security-approved defaults.
- `database/migration-history.json`: inventory of the 36 migrations recorded by the live database (the repo contains only 16 SQL files).
- `database/platform-setup.sql`: Realtime publication membership and daily birthday-reminder schedule; apply after the schema baseline.
- `supabase/functions/*/index.ts`: source exported from the currently deployed Edge Functions:
  - `student-photos` (live version 5)
  - `teacher-shared-inbox` (live version 6)
  - `restore-shared-inbox` (live version 1)
  - `award-certificate` (live version 4)

## Latest audit (2026-12-07)

See `SOURCE-AUDIT-2026-12-07.md` and `architecture/CONFIG-AND-PROVIDER-CONTRACT.md`. The audit found school-specific roster data embedded in the inherited root `index.html` (12 roster constants, approximately 234 student rows), 35 fixed localStorage keys, several IndexedDB stores, school-specific Supabase/PWA settings, and historical repository artifacts. Therefore the repository root must not be zipped or distributed as-is. The configuration/provider document is a design contract only; it is not yet wired into the application.

## Storage and deployment isolation audit

See `STORAGE-PWA-INVENTORY-2026-12-07.md` for the IndexedDB/localStorage/PWA inventory and the cross-school cache deletion defect found in the inherited service worker. `config/school-config.schema.json` and `config/school-config.example.js` define a placeholder-only configuration contract. **They are not yet loaded by the application** and do not make the current root files school-neutral.

## Not ready yet

This is not yet a complete transferable application package. Before it can be used for another school, the following work remains:

1. Refactor school name, school ID, Supabase URL/key, GitHub base path, PWA identity, and CORS origins into a per-school configuration.
2. Isolate IndexedDB database names, localStorage prefixes, service-worker cache names, and all offline queues by school/deployment.
3. Review and harden SECURITY DEFINER RPC grants and authentication without breaking the existing teacher/manager workflows.
4. In a **new disposable Supabase project**, validate in this order: `extensions.sql` → `schema-baseline.sql` → `privileges-snapshot.sql` → `platform-setup.sql`; verify grants, Storage policies, cron, and Realtime. Never run these snapshots against the current production project.
5. Add a repeatable school provisioning process and a provider adapter boundary for future non-Supabase backends.
6. Add tests for all existing school workflows, offline sync, egress behavior, parent portal delivery methods, and academic-year rollover.
7. Produce the final ZIP and separate-file download set only after the new-school deployment passes validation.

## Important exclusions

- No production school data, student records, user rows, credentials, or Storage objects are included.
- Historical backup schemas/tables are intentionally excluded from the reusable school schema.
- Never put a Supabase `service_role` key in browser code or in a downloadable package.
- Do not deploy this work-in-progress branch to the live school.

## Source of truth

The live source application remains the existing repository's `main` branch. This branch is only a staging area for extracting and preparing the master package.
