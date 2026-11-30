# Low-traffic cache and event-driven sync — implementation contract

Status: partial implementation on an isolated engineering branch. A 60-second, per-user, exact-query local-first cache has been added to the test branch. The production app, `main`, GitHub Pages, Supabase project, and the separate commercial project remain unchanged. This is not yet a production release.

## User-visible requirement

After a record has been downloaded successfully, reopening the same view must render it from the device's durable local cache. Reopening or revisiting unchanged information must not download the full record set again. A small change signal may be checked to learn whether the server has a newer revision; full data is fetched only when the relevant revision actually changed or the user explicitly requests a refresh.

A cache hit is not permission to hide another teacher's later changes forever. The design therefore separates:
- local content cache (full rows and file metadata, read locally);
- tiny revision/event cursor (small signal, not the underlying records);
- explicit refresh (user-requested full refresh);
- durable pending writes (not yet acknowledged by server).

## Existing behavior found in main (read-only audit)

- The custom REST client saves successful GET responses locally, but online GET calls still go to the server on each invocation; local response cache is primarily used for offline/network-failure fallback.
- `startDastyarLiveSync()` schedules an active-section refresh every 90 seconds and also refreshes on focus/visibility changes.
- The active-section refresh fetches student rows plus one or more complete table result sets, then compares JSON locally.
- Dashboard Realtime subscribes to 17 public tables. A document counter fallback runs every 180 seconds while the dashboard is visible.
- Offline writes are queued locally, but successful online writes can trigger queue synchronization immediately; a separate 45-second queue cycle and reconnect reload behavior also exist.
- These paths overlap and can cause repeated downloads or bursts. This is a source-code audit, not a measured network baseline.

## Implemented first-pass change (test branch only)\n\n- Online GET responses for ordinary school data tables are now eligible for a 60-second local-first cache, keyed by the exact REST URL and signed-in user's ID/username. Reopening the exact same query during that window returns IndexedDB data without a full-data REST request. Identity, profile, shared-inbox token, photo-token and teacher-parent permission resources are excluded.\n- Successful online writes invalidate cached queries for that table. Successfully synchronized offline writes do the same. Existing dashboard Realtime table-change notifications also invalidate the affected table cache.\n- The existing offline cache and pending-write queue remain in place; no database schema, server endpoint, student record, credential, or production setting was changed.\n- Static JavaScript compilation passed for the modified application script. The whole-file syntax scan also reports one pre-existing syntax error in inline script 3, identical in `main` and this branch; it is not introduced by this patch.\n- Not yet verified in a real browser or against a working Supabase endpoint. The 60-second window is a conservative interim compromise: another device's edit may remain unseen for up to 60 seconds when no Realtime invalidation reaches this client. The true no-repeat-download design still requires a server-side revision/event cursor and measured acceptance tests.\n\n## Target architecture

### 1. Local-first reads with revision validation

For each resource/query scope, persist:
- normalized query key and schema version;
- rows and the exact query scope (class/date/role filters);
- server revision or updated-at watermark;
- last successful validation time;
- tombstones for server-deleted records;
- cache completeness marker (partial pages must never be treated as a complete collection).

Read path:
1. Render a valid cached result immediately.
2. Check only a compact revision cursor for the relevant scope when online.
3. If unchanged, stop: do not request the full rows.
4. If changed, request only changed rows since the cursor when the server supports a safe delta; otherwise fetch that one scoped collection once and atomically replace its cache.
5. If offline or validation fails, keep rendering the cached result and show its freshness/sync status.

A full response is not re-downloaded simply because a screen was reopened. Cache keys must include the same filters, ordering, pagination and role/class scope as the original query.

### 2. Compact school events for manager dashboard

Replace table-by-table dashboard notifications with one secured event feed only after the server side is ready. Events contain minimal metadata (event type, actor/role, permitted class scope, object identifier, revision, timestamp, deduplication key); never duplicate full student records or sensitive payloads in the event stream.

Examples: attendance saved, discipline entry added, evaluation recorded, document uploaded, achievement submitted, teacher link permission changed.

Manager dashboard:
- receive one compact event;
- increment/update the appropriate local counter and show a notification;
- fetch record details only when the manager opens the relevant section;
- deduplicate by event ID/cursor so reconnects do not create repeated notifications.

The event table must have reviewed RLS policies and role/class authorization. No broad public subscription and no client-trusted role checks.

### 3. Reliable writes and offline queue

- Generate one stable idempotency ID per user action and preserve it across retries.
- Keep a queued write until the server confirms durable acceptance.
- Send bounded batches (initial target 10–25 writes, adjustable after tests), preserve per-record ordering, and use exponential backoff.
- Acknowledged writes must not be sent again.
- Partial failures remain queued with visible status; do not discard or silently overwrite conflicts.
- Do not replay the device's historical cache as new records. Only explicit pending user actions are eligible for upload.

### 4. Files and large payloads

- Upload a file once; persist its server object key and metadata locally.
- Do not download file bytes to refresh a list or dashboard counter.
- Download bytes only when the user opens the file and no valid local copy exists.
- Any image resizing/compression must preserve the original where required and be tested for print quality.

### 5. Weekly schedule and birthday reminders

- Weekly schedule: local cache with a revision/version check; fetch the schedule only when its revision changes.
- Birthday reminders: calculate and persist reminders server-side on the agreed schedule (07:00, 18:00 and 23:00 local school time); teacher panels retrieve only their current reminder items, not the full student birthday list.
- Acknowledge/dismiss actions are idempotent and remain visible until confirmed.

### 6. Safety and rollout

- Work only on this isolated branch. Keep `main` and the live Pages URL untouched.
- Do not modify the current Supabase project while its quota/403 issue is unresolved.
- Do not connect teacher traffic to the temporary Cloudflare D1/Worker until it implements the full required API, authentication, authorization, Storage, RPC and offline semantics.
- Do not touch the commercial Worker/database.
- No production records, credentials, password hashes, tokens or file contents are copied as part of this optimization.
- Do not delete historical records or cache entries as a quota workaround. Cache invalidation must be versioned and reversible.

## Required implementation sequence

1. **Baseline and compatibility map:** enumerate every GET/POST/PATCH/DELETE, query filter, RPC, Storage operation and screen cache scope. Measure request count, response bytes, Realtime messages, latency and cache hit rate using synthetic/test accounts only.
2. **Local-first read adapter:** first-pass 60-second cache is present on the test branch; next verify exact query-scope keys, partial-page handling, user isolation and stale-cache behavior in browser tests before expanding the cache window.
3. **Revision cursor:** add a minimal server-side revision mechanism and delta query contract. No full-table polling.
4. **Dashboard events:** add compact event feed and aggregate counters with reviewed RLS and idempotent event processing. Preserve existing manager notices and counters.
5. **Offline write batches:** add stable operation IDs, bounded batches, retry/backoff and server deduplication.
6. **Remaining resources:** migrate attendance, discipline, evaluations, documents, achievements, weekly schedule and teacher permissions one by one.
7. **Acceptance testing:** test manager + at least three teachers, two classes, offline/reconnect, duplicate retries, record edits/deletes, stale cache, role isolation, file upload/download, birthday schedule and repeated screen visits.
8. **Release gate:** compare network bytes and request counts against baseline; confirm no data loss, duplicate writes, permission leak or noticeable UI slowdown. Only then open a PR for review. Production deployment/cutover requires separate explicit approval.

## Acceptance criteria

- Reopening an unchanged, previously loaded screen makes zero full-data GET requests.
- A changed record becomes visible to authorized users through a compact event/revision signal and one scoped delta/read.
- Dashboard notification/counter updates without downloading the full underlying record.
- Reconnect never causes duplicate writes or an uncontrolled full-cache upload.
- Offline display remains available from durable local cache.
- No existing screen, print/export, login, role permissions, teacher link, achievements, documents, weekly schedule or birthday workflow regresses.
- Measured transferred bytes and full-data request counts decrease materially; p95 interaction latency does not regress.

## Explicit non-goals

This partial cache optimization exists only on the isolated test branch. It does not alter the production app, activate a new API, or authorize merge, deployment, Supabase schema changes or data migration.
