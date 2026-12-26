# Existing PWA PostgREST write contract inventory — 2026-12-03

## Scope

Static inventory from the existing branch copy of `index.html`. This is a contract-discovery document only. No PWA code, live Supabase data, or production schema was changed. Supabase remains primary and the standby write API remains disabled.

## Observed direct-table operations

The existing PWA uses the following direct PostgREST operations. This inventory is the minimum compatibility surface for the standby; it is not permission to enable any route yet.

| Table | Observed operations | Important semantics |
|---|---|---|
| `sa_users` | select, upsert, update | Manager workflow reads teacher credentials and changes username/password; this existing manager capability must remain available on standby without changing the live PWA UX |
| `sa_classes` | select, upsert | Class records are refreshed in batches |
| `sa_students` | select, insert, update, upsert, delete | Bulk imports, deduplication, student removal, and optional `custom_fields` updates |
| `sa_attendance` | select, update, delete | Updates approval fields; deletes by id and by student_id + class_id + date |
| `sa_scores` | select, upsert, delete | Bulk upserts and chunked `IN(id,...)` deletes |
| `sa_competencies` | select, upsert, delete | Student-scoped upserts and deletes by student_id |
| `sa_activities` | select, insert, update, delete | Includes Q&A, evaluation-related, and teacher-group updates |
| `sa_evaluations` | select, insert, upsert, delete | Bulk upsert, id deletes, chunked `IN(id,...)` deletes; some writes are followed by local reconciliation |
| `sa_discipline` | select, insert, update, delete | Manager approval/reversal and deletion |
| `sa_finance` | select, insert, update, delete | Manager-only approval/reversal/deletion workflow |
| `sa_student_guidance` | select, upsert | Used to maintain guidance records |
| `sa_documents` | select, insert, update, delete | Metadata operations are separate from Storage object upload/remove |
| `sa_messages` | select, insert, delete | Includes direct recipient, class, and kind-scoped message handling |
| `sa_parent_contacts` | select, upsert, delete | PWA references it, but the live Supabase public relation was absent in the read-only inventory |
| `sa_weekly_schedules` | select, upsert | Explicit conflict target: `class_id,owner` |
| `sa_homework_tasks` | select, insert, update, upsert | Explicit upsert conflict target: `guidance_id`; completion update has an `active=true` compare condition and requests returned columns |
| `sa_homework_feedback` | select, insert | Teacher feedback records |
| `sa_class_homework` | select, insert | Insert requests returned row data with `.select('*')` |
| `sa_class_homework_feedback` | select, insert | Student-by-student class homework feedback |

## Non-default behavior the writer must preserve

1. **Conflict targets:** ordinary upserts rely on the row primary key; the PWA explicitly uses `class_id,owner` for `sa_weekly_schedules` and `guidance_id` for `sa_homework_tasks`.
2. **Conditional updates:** homework completion uses both `id=...` and `active=true`; this must be an atomic compare-and-update, not a read-then-write race.
3. **Multi-filter deletes:** attendance deletion uses a three-column match; other deletes use id or chunked `IN` filters.
4. **Returned representations:** at least class-homework insertion and homework completion request returned columns. The response must match the existing Supabase client expectations.
5. **Bulk writes:** the PWA sends arrays to upsert/insert and chunks some deletes in groups of 50. The standby needs bounded batches and all-or-nothing behavior where the original workflow depends on it.
6. **Manager-only operations:** finance actions are manager-only. The server must enforce role/scope itself, not trust UI checks.
7. **Teacher class scope:** all student-linked rows and class-wide records must be checked against the authenticated teacher's assigned classes, including every row in a bulk request.
8. **Offline behavior:** local copies and pending operations must remain recoverable if the standby is unavailable or a write fails; do not acknowledge a write as successful until its durable journal entry and row update have committed.

## Password-management compatibility is an explicit requirement

The existing PWA manager workflow reads and updates teacher passwords in `sa_users`. The user has explicitly asked to preserve the existing application and its manager/teacher capabilities, not replace them with a new interface.

The current auth mirror stores a one-way PBKDF2 hash and generic PostgREST schema deliberately excludes `sa_users.password`. That is not yet equivalent to the current manager workflow. Before standby activation, design a server-side protected representation and manager-only access path that preserves the existing manager capability without storing or journaling plaintext passwords in D1 or replication payloads. Do not silently substitute a reset-only workflow or alter the live manager UI.

## Schema gaps to resolve before write enablement

- `sa_students.custom_fields` is written by the PWA but is not in the captured `PWA_API_SCHEMA`; verify whether it exists in the live Supabase schema before adding it to the standby contract.
- `sa_parent_contacts` is referenced by the PWA but was absent from the live Supabase public-schema inventory. Its intended source schema and failback mapping must be decided; do not infer or auto-create a primary relation.
- Token-bearing portal/shared-inbox/photo tables and the associated RPC/Edge Function flows require dedicated credential lifecycle handling, not generic CRUD replication.

## Required implementation order

1. Build a strict request parser for POST/PATCH/DELETE, conflict targets, filters, and representation preferences.
2. Enforce manager/teacher role and per-row class ownership before any mutation.
3. Apply each write atomically to the replicated row store, increment row revision, and append an idempotent `backup_to_primary` journal event under the current authority epoch.
4. Preserve tombstones and reject stale retries or writes from an old authority epoch.
5. Implement the reverse-sync apply/ack path and verify that Supabase accepts each mutation without duplicate or lost rows.
6. Add SQLite integration tests for mixed-role bulk payloads, stale revisions, conflict targets, conditional updates, tombstones, and replay.
7. Keep all write endpoints closed until the complete test suite passes. No PWA connection, D1 promotion, production migration, or deployment is implied by this inventory.
