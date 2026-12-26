# School failover implementation contract — 2026-12-01

This is an implementation specification for the personal school PWA. It is not a deployment authorization. The current Worker must remain fail-closed until these contracts are implemented and tested.

## Browser compatibility contract

The current single-file PWA uses a small Supabase-compatible client wrapper, not a fully abstract repository layer. The replacement adapter must support the observed call surface:

- PostgREST path: `/rest/v1/{table}`
- Query parameters: `select`, `eq`, `neq`, `in`, `is`, `gte`, `lte`, `order`, `limit`, `offset`, `on_conflict`
- Methods: GET, POST, PATCH, DELETE
- Headers: `Prefer: return=representation`, merge/upsert preferences, and JSON content negotiation
- Result shape: PostgREST-compatible JSON arrays/objects and error objects with status/code/message/details/hint
- RPC path: `/rest/v1/rpc/{function}`
- Storage path: `/storage/v1/object/{bucket}/{path}`, including upload, download, delete, and object URL behavior actually used by the app
- Functions path: `/functions/v1/{function}`
- Every non-public operation must require a Worker-issued bearer session; publishable project keys must never be treated as user authentication.

The current offline module queues method, path, headers and body. Before queue replay can target the Worker, it must strip stale authorization headers, obtain the current session at replay time, preserve idempotency keys, and stop/re-authenticate on 401. Never store bearer tokens inside queued records or log them.

## Observed direct table usage

The current app directly calls these table names using `.from()`:

`sa_users`, `sa_classes`, `sa_students`, `sa_attendance`, `sa_scores`, `sa_competencies`, `sa_activities`, `sa_evaluations`, `sa_documents`, `sa_messages`, `sa_discipline`, `sa_finance`, `sa_parent_portal_packages`, `sa_weekly_schedules`, `sa_shared_inbox_tokens`, `sa_shared_inbox_files`, `sa_student_photo_tokens`, `sa_achievements`, `sa_student_guidance`.

Schema discovery additionally found `profiles` and `teacher_entries` in the production Supabase project. `sa_parent_contacts` is referenced by the frontend but absent from the live public schema; it must not be silently created or discarded. Determine whether it is stale code, an optional feature, or an omitted migration before supporting it.

## Production public RPC inventory

All 23 public PostgreSQL functions discovered from the live catalog are listed below. Names and signatures are copied from read-only catalog introspection; this is an inventory, not an implementation claim.

| Function | Signature / result |
|---|---|
| `consume_sa_shared_inbox_bootstrap` | `(p_bootstrap_hash text, p_new_token_hash text) → boolean` |
| `dastyar_parent_portal_authorized` | `(p_class_id text, p_username text, p_password text) → boolean` |
| `get_parent_portal_package` | `(p_token text) → jsonb` |
| `get_parent_portal_package_mode` | `(p_class_id text, p_username text, p_password text) → jsonb` |
| `get_teacher_parent_link_permission` | `(p_username text, p_password text) → jsonb` |
| `is_manager` | `() → boolean` |
| `issue_sa_student_photo_token` | `(p_username text, p_password text) → text` |
| `publish_parent_portal_package` | `(p_class_id text, p_username text, p_password text, p_duration_hours integer, p_package jsonb) → jsonb` |
| `refresh_parent_portal_package` | `(p_class_id text, p_username text, p_password text, p_package jsonb) → jsonb` |
| `rotate_sa_shared_inbox_teacher_token` | `(p_token_hash text, p_teacher_username text, p_teacher_name text, p_class_ids jsonb, p_class_names jsonb) → uuid` |
| `sa_achievements_auth` | `(p_username text, p_password text) → sa_users` |
| `sa_achievements_delete` | `(p_username text, p_password text, p_id text) → jsonb` |
| `sa_achievements_list` | `(p_username text, p_password text) → jsonb` |
| `sa_achievements_manager_hide` | `(p_username text, p_password text, p_id text, p_hidden boolean) → jsonb` |
| `sa_achievements_review` | `(p_username text, p_password text, p_id text, p_status text, p_decision_text text, p_award_type text, p_medal_level text, p_medal_image_url text) → jsonb` |
| `sa_achievements_save` | `(p_username text, p_password text, p_record jsonb) → jsonb` |
| `sa_birthday_reminders_dismiss` | `(p_username text, p_password text, p_ids text[]) → integer` |
| `sa_birthday_reminders_list` | `(p_username text, p_password text) → TABLE(...)` |
| `sa_generate_daily_birthday_reminders` | `() → integer` |
| `sa_gregorian_to_jalali_parts` | `(p_date date) → TABLE(jy integer, jm integer, jd integer)` |
| `sa_sync_homework_task_from_guidance` | `() → trigger` |
| `set_parent_portal_access` | `(p_class_id text, p_username text, p_password text, p_enabled boolean, p_duration_hours integer) → jsonb` |
| `set_teacher_parent_link_permission` | `(p_username text, p_password text, p_enabled boolean) → jsonb` |

The trigger function `sa_sync_homework_task_from_guidance` is attached to `sa_student_guidance` for insert/update and must be reproduced transactionally with task creation/update. Birthday reminder generation currently exists as a database function; its scheduling semantics must be preserved rather than approximated in the browser.

## Edge Function routes

- `award-certificate`
- `student-photos`
- `teacher-shared-inbox`

For each route, preserve request/response payloads, authorization, file/token lifecycle, error semantics, and rate limits. A generic proxy that forwards arbitrary paths is not acceptable.

## Authorization model

The 37 production RLS policies must be mapped into explicit Worker authorization rules. At minimum:
- manager-only operations must be checked server-side;
- teacher reads/writes must be restricted to assigned class IDs;
- teacher identity must come from the verified session, never from a caller-supplied username;
- student photo and shared-inbox access must use short-lived, scoped tokens;
- public/parent package access must be limited to the exact package token and expiry;
- security-definer functions must not become unauthenticated Worker endpoints;
- never accept role, class scope, user ID, or audit actor from the request body as authoritative.

## Storage inventory

Production buckets:
- `student-photos`: private, JPEG only, 256 KiB maximum.
- `teacher-documents`: public, allowed PDF/DOC/DOCX/JPEG/PNG/WEBP/MP4, 15 MiB maximum.
- `teacher-shared-inbox`: private, allowed PDF/DOC/DOCX/JPEG/PNG/WEBP, 15 MiB maximum.

Do not create a replacement bucket or transfer objects without a separately reviewed quota/cost and rollback plan. Keep existing storage URLs readable during a staged transition.

## Required acceptance tests

1. Contract tests for every supported PostgREST query operator and method, pagination, ordering, upsert conflict behavior, representation preferences and error format.
2. Authorization matrix for manager, teacher assigned to class, teacher outside class, expired session, revoked session, disabled account and must-reset-password account.
3. Function parity tests for all 23 RPCs, including unauthorized and boundary cases.
4. Trigger parity test: insert/update/delete guidance and confirm expected homework-task lifecycle.
5. Storage tests for every bucket's privacy, MIME, size, path ownership, token expiry and delete behavior.
6. Edge Function tests for all three routes.
7. Offline replay tests across browser restart, token expiry, intermittent network, duplicate retry, delete/tombstone and conflicting updates.
8. Synthetic dataset round-trip: compare per-table row counts and stable checksums in both directions; verify no duplicate IDs and no lost updates.
9. Load and quota tests at expected school peak usage.
10. Rollback rehearsal proving the app can return to Supabase without data loss or stale writes.

## Implementation boundary

The current Worker has no production PostgREST adapter, no Storage implementation, no RPC implementation, and no Edge Function compatibility. These routes must continue to fail closed (501) until implemented. Do not solve this by opening public D1 CRUD or by forwarding the browser publishable key as authentication.


## Authority and replication contract — mandatory

### Normal operation

- Supabase is the sole authoritative primary and the only write target for the live PWA.
- The school Cloudflare D1 database is a warm standby/replica. It must follow the verified Supabase state; it must not independently invent users, classes, student records, or divergent copies.
- Replication is one-way from Supabase to D1 while Supabase is healthy. Every replicated change must preserve stable IDs, ordering/revision metadata, deletes (tombstones), and enough provenance to detect gaps and duplicates.
- The app must not dual-write to Supabase and D1 during normal operation. A successful response must identify which system durably accepted the write.

### Controlled failover

- D1 may become a temporary write authority only after an explicit, audited failover decision when the primary is unavailable or cannot accept writes.
- Promotion must use a fencing/epoch mechanism so the old primary and standby cannot both accept conflicting writes. If exclusive-writer fencing cannot be guaranteed, remain read-only rather than risk split-brain.
- During failover, all accepted changes must be journaled with stable change IDs, origin, epoch, server revision, and tombstones. Client retries must be idempotent.
- Failback is a controlled reconciliation: compare replication cursors/revisions, apply missing changes in deterministic order, detect conflicting edits, and verify counts/checksums before returning write authority to Supabase.
- Never silently overwrite either side or discard a delete. Conflicts must be surfaced for an explicit resolution policy.

### Release gates

- No claim of "backup sync" or "failover ready" until an automated Supabase-to-D1 replication path, gap detection, delete propagation, outage simulation, single-writer fencing, and D1-to-Supabase failback rehearsal have all passed.
- A logical D1 backup is a backup of the current D1 state only; it is not evidence that Supabase is replicated or recoverable.
- Until these gates pass, Supabase remains the only production data authority and the Cloudflare Worker stays disconnected/fail-closed.
