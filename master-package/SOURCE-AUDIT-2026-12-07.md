# Read-only source audit — 2026-12-07

## Scope and safety

This audit inspected the working branch's current `index.html`, `parents.html`, `sw.js`, and `manifest.webmanifest`. It made no changes to the live application, the `main` branch, or the production Supabase project.

**Conclusion: the current repository snapshot must not be distributed as a reusable master ZIP.** The root application files are still the school-one application and contain school-specific data and identifiers. The `master-package/` directory is only a staging area at this point.

## Confirmed blockers

1. **Embedded student records:** `index.html` contains 12 hard-coded class roster constants and approximately 234 student rows. The records include combinations of student names, identity/student codes, dates of birth, parent names, nationality, and emergency phone numbers. Some constants are used by manager-facing one-click roster-import actions. They cannot simply be deleted without replacing those actions with a school-neutral import workflow.
2. **School-specific staff and identity:** the source contains a fixed school name, manager/principal identity, teacher-to-class name map, creator attribution, and school-specific report/print text. These must be read from configuration or entered by the new school; they must not be copied as defaults.
3. **Backend endpoint:** `index.html` and `parents.html` contain the current Supabase project URL and its public publishable key. The public key is intended for browser use, but both values are school-specific and must be generated from each school's configuration. No service-role key may enter browser code or a ZIP.
4. **Browser storage collision risk:** the main app uses 35 distinct fixed `localStorage` keys. The primary offline database is `dastyar_offline_db`; additional IndexedDB stores include the shared-inbox and document archive. The parent portal uses `dastyar_parent_portal_files_v1`. Other helper code opens the main offline database through a variable, so a simple search for literal `indexedDB.open('...')` is insufficient.
5. **PWA and deployment coupling:** root HTML, `sw.js`, and the manifest contain fixed `/dastyar-madrese/` paths, a fixed GitHub Pages origin, a fixed service-worker cache name, and a school-specific PWA identity. These need build-time generation from the deployment configuration.
6. **Parent portal coupling:** `parents.html` contains its own Supabase URL/key, school branding, IndexedDB name, icon fallback URL, and service-worker registration. It must consume the same school configuration as the main app while preserving both the Supabase-link and local-file package flows.
7. **Repository contamination risk:** the repository includes older app variants and a `backups/` directory. A ZIP of the whole repository would include unnecessary historical application snapshots and could include school-specific content. The final package must be assembled from an explicit allow-list, not from the repository root.
8. **Database deployment is not yet proven:** the schema snapshot and recorded migration inventory differ from the SQL migration files present in the repository. The baseline must be installed in a disposable Supabase project and checked for functions, grants, RLS, Storage policies, Realtime, cron, and Edge Function dependencies before it can be called portable.

## Storage inventory to preserve and isolate

- Main app offline queue/cache DB: `dastyar_offline_db` (version 3 in the primary client).
- Shared-file inbox DB: `dastyar_shared_inbox_pending`.
- Durable school-document archive DB: `dastyar_school_document_archive_v1`.
- Parent portal file-package DB: `dastyar_parent_portal_files_v1`.
- At least 35 fixed main-app localStorage keys were identified. This includes queue, cache scope, photos, attendance, deleted-row tombstones, teacher settings, parent-link settings, reminders, and backup-related state.

**Migration rule:** school one must retain its existing database names and localStorage keys so installed devices do not lose offline queues or cached data. A school-specific namespace is required for every new deployment. Do not apply a blanket rename to school one. Any future migration must be explicit, backed up, idempotent, and regression-tested.

## Recommended next implementation sequence

1. Build a school configuration contract and a deployment generator that writes the main app, parent portal, manifest, and service worker from one configuration.
2. Replace the embedded class rosters with an explicit, user-supplied roster import file/template. Keep the manager import capability, but do not ship any school's student data in the master source.
3. Route every localStorage/IndexedDB/cache namespace through one storage identity module. Keep a legacy compatibility mode for the existing school-one deployment; generate unique names for all other schools.
4. Route Supabase operations through a provider adapter with the current REST/queue implementation as the first provider. Do not change request batching, delta sync, local-first cache policy, or retry/backoff semantics during the first configuration refactor.
5. Generate PWA identity, start URL, scope, share target, asset paths, and service-worker cache name from the deployment base path.
6. Make Edge Function CORS allow-lists and school-specific settings environment-driven; set secrets in each Supabase project, never in the package.
7. Add a clean-install test against a disposable Supabase project, then browser tests for offline writes, delete-before-sync, reconnect, parent portal file mode, parent portal Supabase mode, backup/restore, and academic-year rollover.
8. Assemble the distributable from a strict allow-list. Exclude production records, historical backups, old app variants, local exports, credentials, and deployment artifacts belonging to school one.

## Current branch status

- Working branch: `master-package-work`.
- Base: `main` at the previously verified school-one production source baseline.
- The branch contains the database/Edge Function preparation snapshot and documentation, but its root app files are still inherited from the school-one source.
- No change was made to `main` or to the live Supabase project during this audit.

## Release-gate dry run

A read-only check of the same ten core conditions used by `tools/master-preflight.mjs` was evaluated against the current branch source. Only the placeholder config's "no secret-key assignment" condition passes. The other nine are expected blockers at this stage: config is not loaded by either HTML page, roster constants remain embedded, the school-one Supabase URL and deployment paths remain, and the worker/manifest are not yet school-configured. This is a static evaluation of the conditions, not a claim that the Node preflight script was executed in a local package runtime.

**Result: 1/10 core conditions currently pass.** The gate is intentionally fail-closed; do not bypass it to produce a ZIP.
