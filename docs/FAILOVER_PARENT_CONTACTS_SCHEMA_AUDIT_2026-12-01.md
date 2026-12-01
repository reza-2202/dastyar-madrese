# Parent-contact feature: schema discrepancy audit (2026-12-01)

## Scope and safety

Read-only inspection of `index.html` on branch `failover-hardening-20261201` at commit `e21764f1308f02c1417cbd52ce11f413c4ea13b1`. No application, Supabase, D1, Worker, Pages, or production resources were changed by this audit.

## Finding

`sa_parent_contacts` is **not dead code**. The live application contains a complete parent-contact history UI and actively references the table in server reads, upserts, and deletes. The Supabase schema inventory captured in the failover audit does not contain this table. Therefore the frontend and the known Supabase schema are inconsistent.

Relevant frontend locations in `index.html`:

- Lines 2030, 2080, 2085: parent-contact form and list controls.
- Lines 2230, 2335, 2643, 2653, 2660, 2762: `parent_contacts` is part of in-memory cache, local snapshots, and local cache merge.
- Lines 2770-2781: `reloadAll()` requests `sa_parent_contacts` alongside the core tables (line 2780).
- Lines 9326-9379: local store initialization, class/student selection, and phone prefill.
- Lines 9380-9434: `saveParentContact()` creates and locally persists a record, then attempts `sb.from('sa_parent_contacts').upsert([payload])` (line 9422). The payload removes the UI-only `_offline` and `student_name` properties before sending.
- Lines 9436-9474: local list rendering and deletion; deletion attempts `sb.from('sa_parent_contacts').delete().eq('id', id)` (line 9471).

## Observed record contract

The frontend constructs records with these fields:

- `id`
- `student_id`
- `class_id`
- `phone`
- `date`
- `weekday`
- `contact_type`
- `subject`
- `result`
- `follow_up_date`
- `notes`
- `recorded_by`
- `created_at`

It also derives `student_name` for display and uses `_offline` as a local-only sync marker. Those two fields are removed from the upsert payload. This is a frontend-observed contract, **not** a verified database schema. Types, nullability, constraints, indexes, foreign keys, RLS policies, and allowed enum values still need confirmation before any migration.

## Important behavior and risks

1. The feature is local-first: a new record is inserted into `cache.parent_contacts` and persisted to local storage before the server request.
2. An upsert error is only logged to the console; the user still receives a success/offline-style toast. This can make a locally stored record appear saved even when it never reached Supabase.
3. The `parent_contacts` array is included in local snapshots and cache merge, but it is **not** included in the generic `flushPendingAttendanceToServer()` queue. No dedicated durable retry/verification path for parent-contact upserts was found in the inspected code.
4. Deletion removes the local record first and ignores the Supabase delete result. A failed remote delete can therefore leave a server-side record that may reappear after a successful reload.
5. The teacher class restriction is enforced in the UI when selecting/saving and filtering. This audit did not establish equivalent server-side RLS authorization; UI filtering is not a security boundary.
6. Because `reloadAll()` includes the table request in its parallel batch, the missing-table error is preserved as the previous in-memory list for that resource, while the other table results are handled independently (lines 2784-2794). This does not make the feature reliably synchronized.

## Decision for failover implementation

- Do **not** invent or silently add `sa_parent_contacts` to D1 based only on the frontend payload.
- Do **not** create or alter the table in the primary Supabase project as part of this staging audit.
- Keep this feature explicitly marked as a schema-parity blocker. Before implementing it in D1 or changing the app, obtain an authoritative table definition and its RLS policies from the actual intended source, or confirm that the feature is meant to be local-only.
- If the intended behavior is shared manager/teacher history, the eventual implementation must define server-side role/class authorization, a durable retry queue, and read-after-write/read-after-delete verification. It must not report a successful server save or deletion before the server confirms it.
- Reconcile the schema on the isolated schema lab first, add automated tests for authorized/unauthorized teacher and manager access, and only then consider a separately approved production migration.

## Result

This resolves the investigation question: `sa_parent_contacts` is actively used and not stale dead code. The discrepancy is real at the application/schema boundary. No production changes were made.


## Authoritative primary-database verification (read-only, 2026-12-01)

The linked Supabase project `ulaxykeiusmihfvuxnxy` reported `ACTIVE_HEALTHY`. A fresh metadata-only inventory was run against the primary project:

- `list_tables` for `public`: `sa_parent_contacts` absent.
- `list_tables` across all non-system schemas: 106 objects returned; no object named `sa_parent_contacts` in any returned schema (including the project's `dastyar_private`, backup, and migration schemas).
- `pg_policies` lookup for table names matching `%parent%contact%`: no rows.
- Supabase migration history contains no migration named for, or indicating creation of, `sa_parent_contacts`.

No row data was selected. No SQL DDL/DML, migration, policy, or configuration change was executed.

### Updated conclusion

This is not merely a missing entry in an earlier schema inventory: the table is absent from the current primary database's discovered schemas, has no associated RLS policies, and has no recorded migration in the project's migration history. The application feature is therefore currently relying on local cache/snapshot behavior and a remote table request that cannot succeed against this database unless the table is created elsewhere or provisioned outside tracked migrations. Do not create it automatically: first establish whether this is an abandoned/unfinished feature or a feature intended for shared persistent school records. If shared persistence is intended, design and review a complete schema plus RLS authorization and durable sync as a separate approved change.
