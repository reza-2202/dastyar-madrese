# Storage, PWA and parent-portal inventory — 2026-12-07

This document records the concrete persistence and deployment points that must be covered by the master-package build. It is an audit artifact, not a code migration. No browser storage is renamed or deleted by this document.

## IndexedDB databases found

| Purpose | Current database name | Current opening points |
|---|---|---|
| Main offline cache and operation queues | `dastyar_offline_db` (version 3 in primary client) | Main REST/offline client and secondary manager backup/sync helper |
| Teacher shared-file inbox | `dastyar_shared_inbox_pending` | Main app, service worker, and shared-inbox UI |
| School document archive | `dastyar_school_document_archive_v1` | Main app |
| Parent file-package cache | `dastyar_parent_portal_files_v1` | `parents.html` |

There is also a generic IndexedDB restore/import path that opens a database by a name stored in backup metadata. This is intentionally data-driven and must not be blindly rewritten by a text replacement. Restore must validate that the destination DB belongs to the current school namespace before opening it.

## localStorage keys

The static source scan found 35 distinct literal keys in the main app:

```text
dastyar_admin_urgent_dismissed_v1
dastyar_admin_urgent_v1
dastyar_deleted_document_ids_v1
dastyar_deleted_qa_ids_v1
dastyar_deleted_student_ids_v1
dastyar_delta_docs_hydrated_v1
dastyar_doc_print_status_v1
dastyar_documents_meta_v1
dastyar_documents_server_cache_at_v1
dastyar_documents_server_cache_scope_v1
dastyar_export_principal_name
dastyar_imported_attendance_fingerprints_v1
dastyar_invite_batch_v1
dastyar_manager_backup_dirty_tables_v1
dastyar_manual_offline
dastyar_parent_invites_issued_v1
dastyar_parent_mode_
dastyar_pending_attendance_v1
dastyar_pending_document_deletes_v1
dastyar_remember_admin
dastyar_remember_teacher
dastyar_school_snapshot_v1
dastyar_server_restricted_v1
dastyar_smart_reminders_expanded_v1
dastyar_student_photo_list_attempt_at_v1
dastyar_student_photo_list_cache_at_v1
dastyar_student_photo_list_scope_v1
dastyar_student_photos_v1
dastyar_sync_cursor_v1
dastyar_teacher_notices_v1
dastyar_teacher_paper_stats_v1
dastyar_teacher_parent_link_allowed_v1
dastyar_teacher_parent_methods_v1
dastyar_teacher_performance_v1
dastyar_teacher_pw_overrides_v1
```

This is a static-literal inventory, not a claim that the list is exhaustive: dynamic key construction, helper wrappers, libraries, and keys created by imported data also need runtime instrumentation. In particular, `dastyar_parent_mode_` is a key prefix/family, not necessarily one key.

## Service worker findings

The current worker uses:
- cache name `dastyar-shell-v75-20261207-teacher-student-search`;
- base path `/dastyar-madrese/`;
- shell assets for `index.html`, `parents.html`, manifest and three icons;
- a shared-inbox database name hard-coded inside the worker.

**Important isolation defect to solve in the generated master build:** activation currently deletes every Cache Storage entry whose name begins with `dastyar-shell-`, except the current cache. On GitHub Pages repositories owned by the same account, deployments share the same origin. Therefore a second school's worker could delete the first school's shell cache if both use this prefix. The master build must use a school-specific cache prefix and delete only caches carrying that exact namespace. This must be tested with two workers/two school namespaces on the same origin.

## Parent portal coupling

The parent portal has independent hard-coded:
- Supabase project URL and publishable key;
- IndexedDB file-package database name;
- school-one icon fallback URL;
- school attribution/brand text and version text;
- links/paths that assume the current deployment root.

The main app and parent portal must load the same generated school config before their application code executes. The file-package login modes, encryption/decryption, offline cache and existing Supabase link mode must remain behaviorally identical.

## Safe migration policy

### Existing school one
- Keep the existing main app localStorage key strings and IndexedDB database names.
- Keep existing queues, snapshots, pending attendance, tombstones, shared inbox, document archive and parent file packages visible.
- Do not copy/move/delete data as part of configuration loading.
- Do not deploy a new namespace until a migration has been backed up and proven on a test copy.

### New schools
- Derive a collision-resistant namespace from the immutable school ID.
- Apply it consistently to all localStorage keys, all four app-owned IndexedDB databases, service-worker cache names, and any app-owned BroadcastChannel or Cache Storage identifiers found in the complete scan.
- Keep the generic restore engine restricted to the current school namespace; reject a backup that attempts to overwrite a different school's DB unless an explicit, validated school-transfer workflow is used.

### Required tests
1. Open school A and school B on the same GitHub Pages origin; confirm each sees only its own records.
2. Install both PWAs; update/activate B and confirm A's caches remain.
3. Queue offline inserts, patches, deletes and attendance in A; update B; confirm A's queues are unchanged.
4. Test shared-file receipt and parent file-package caching separately for both schools.
5. Export a full backup from A and attempt restore into B; reject by default with a clear message.
6. Confirm school A's existing deployed installation continues to read the exact pre-existing storage keys/database names.


## Working-branch correction — 2026-12-08

The findings above describe the earlier source baseline and must not be read as the current state of `master-package-work`.

On the isolated working branch:
- The service worker now derives its cache namespace from the immutable school ID: `dastyar-shell-<school-id>-`.
- Activation deletes only older caches with that exact school-specific prefix; it no longer deletes every `dastyar-shell-` cache on the shared origin.
- The worker obtains its base path from the generated school configuration.
- The worker loads the school configuration runtime before opening its shared-inbox IndexedDB database, so that database name is school-namespaced by the runtime.
- The browser runtime now namespaces both `localStorage` and `sessionStorage`, as well as IndexedDB names, for newly configured schools.

Automated source/runtime tests cover the scoped cache-cleanup rule, generated base path, IndexedDB naming, and Web Storage namespace behavior. These tests are not a substitute for the required real-browser test with two separately installed school PWAs on the same origin. School IDs must be unique and immutable; reusing an ID would intentionally reuse the same namespace.
