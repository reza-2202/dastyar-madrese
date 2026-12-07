# Application coupling inventory — 2026-12-07

**Scope:** static read-only scan of `master-package-work` source files. This is a baseline for refactoring, not a code change. The production `main` branch and production Supabase project were not modified.

## Measured source size

| File | Bytes/characters returned |
|---|---:|
| `index.html` | 1,849,770 |
| `parents.html` | 46,295 |
| `sw.js` | 6,605 |
| `manifest.webmanifest` | 1,924 |

The main application contains 19,956 lines and many separately added inline scripts. It must be refactored incrementally; replacing or minifying the full page in one operation would create an unnecessarily high regression risk.

## Main application scan

The following counts are static literal/pattern counts from the current source snapshot, not runtime network request counts:

| Pattern | Count |
|---|---:|
| `fetch(` calls | 39 |
| `supabase` token occurrences (case-insensitive) | 42 |
| `SB_URL` references | 23 |
| literal `localStorage.getItem/setItem/removeItem` calls | 245 |
| literal `indexedDB.open(` calls | 10 |
| explicit `/rest/v1/` path literals | 7 |
| explicit `/functions/v1/` path literals | 4 |
| distinct literal localStorage keys/prefixes | 35 |
| embedded roster arrays | 12 |

These counts are useful for comparing future scans but do not replace AST analysis or browser instrumentation. Some calls are wrapped in helper functions; some IndexedDB names are held in variables; dynamic storage keys and imported backup metadata require separate review.

## Critical school-specific constants

- Main app Supabase URL is declared at line 2391 as `SB_URL`.
- Main app publishable key is declared at line 2392 as `SB_KEY`.
- The same values are exported to `window.__DASTYAR_SUPABASE_URL` and `window.__DASTYAR_SUPABASE_ANON`.
- A separate teacher shared-inbox endpoint fallback embeds the school-one Supabase host near line 15913.
- Principal identity is hard-coded near line 2394.
- The service worker hard-codes `/dastyar-madrese/`, its cache name and shared-inbox IndexedDB name.
- The web manifest embeds the school-one GitHub Pages origin, repository path, branding, icon URLs and share-target path.
- `parents.html` independently embeds the same Supabase host and has its own school branding/storage configuration.

The line numbers are from the audited snapshot and will move as the implementation changes.

## Main app-owned browser persistence

The known databases from the wider source audit are:

- `dastyar_offline_db` — primary offline cache and operation queues;
- `dastyar_shared_inbox_pending` — shared-file inbox;
- `dastyar_school_document_archive_v1` — school document archive;
- `dastyar_parent_portal_files_v1` — parent file-package cache.

The static literal scan sees only some opening sites because other database names are stored in variables or backup metadata. Do not use global text replacement on `indexedDB.open`.

The 35 localStorage keys/prefixes are listed in `STORAGE-PWA-INVENTORY-2026-12-07.md`. A migration must preserve all existing key names for school one and namespace all new-school storage consistently.

## Refactor order derived from this scan

1. Introduce a validated configuration bootstrap that executes before application initialization. The app must fail with a clear configuration error rather than silently falling back to school-one production values.
2. Route all Supabase URL/key lookups through one compatibility accessor. Keep existing request semantics unchanged during this first step.
3. Replace the shared-inbox hard-coded endpoint fallback with the same accessor.
4. Introduce a storage-name resolver with explicit legacy mode for school one and deterministic tenant namespace for new deployments. Migrate one store at a time; do not rename school-one stores.
5. Replace the service worker and manifest with generated deployment artifacts; cache deletion must be constrained to the exact current school namespace.
6. Replace embedded roster constants with a neutral import template and a manager-facing import flow. Preserve the existing one-click bulk-import capability, but never ship real student records in the master source.
7. Replace school/principal/report labels with configured identity or explicit manager input.
8. Add browser regression tests around login, attendance, assessments, homework, discipline, reports, parent links, offline queueing, delete-before-sync, reconnect, backup/restore and rollover before changing synchronization logic.

## Important non-goal

This phase is configuration and isolation work, not an excuse to rewrite all Supabase calls, alter request cadence, change authentication, or redesign educational workflows at once. Preserve current behavior first; then harden and optimize under tests.


## Refactor progress update

Completed on `master-package-work` after the baseline scan:
- validated school config bootstraps before app code;
- main app and parent portal read Supabase endpoint/key from the same config;
- localStorage, sessionStorage and IndexedDB names are school-namespaced unless explicit legacy mode is enabled;
- service worker imports the same school config, uses the configured base path, and only clears caches with the current school's cache prefix;
- app/PWA/parent/version links no longer point to the school-one GitHub Pages path; PWA metadata has a school-config-driven generator;
- automated Node tests run on pushes and PRs to this working branch.

Still blocked:
- neutralizing all school-specific UI labels and roster import controls;
- secure first-admin provisioning/authentication;
- full backend/schema tenant isolation and RLS verification;
- runtime browser tests for offline sync, parent portal, backups and rollover.
