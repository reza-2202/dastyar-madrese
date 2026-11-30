# Low-traffic cache and event-driven sync — implementation contract

Status: preparation only on isolated engineering branch low-traffic-policy-prep-v2. The 60-second local-first cache is scoped by exact query, account and role, with periodic cleanup of expired cache entries. No production deployment has occurred. The production app, main, GitHub Pages, current Supabase project, and separate commercial project remain unchanged.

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

## Prepared client-side safeguards (test branch only)

- Ordinary school-data GET responses use a 60-second local-first cache keyed by the exact REST URL, signed-in account and account role. If account identity or role is unavailable, the new cache is bypassed.
- Sensitive identity, profile, shared-inbox token, photo-token and teacher-parent permission resources remain excluded.
- Expired local-first cache entries are pruned from IndexedDB at most once per 10 minutes while cache reads occur. This is local device maintenance and does not issue server requests.
- Successful online writes, synchronized offline writes and existing dashboard Realtime notifications invalidate the affected table cache.
- Existing offline cache and pending-write queue are retained. No server schema, production endpoint, student record, credential or production setting was changed.
- Static JavaScript compilation scan found one syntax error in inline script 7; the identical error exists in the main baseline and is not introduced by these changes.
- Browser behavior, cross-device freshness, Supabase integration, request counts, transferred bytes and latency have not yet been measured. The 60-second cache can delay visibility of a remote edit when Realtime invalidation is unavailable.
- This is preparation, not a complete low-traffic architecture or a production-ready release.

## Target architecture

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
2. **Local-first read adapter:** account-and-role scoped 60-second cache and expired-entry cleanup are prepared on the test branch; after Supabase access is restored, verify exact query-scope keys, partial-page handling, user isolation and stale-cache behavior in browser tests.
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


## Pre-connection static preflight — 2026-11-30

- Re-fetched the current isolated branch and confirmed it is 6 commits ahead of `main`, with no commits behind. The only changed paths relative to `main` are this plan and `index.html`.
- Confirmed the dedicated backup branch `backup-before-low-traffic-code` remains present and is 1 documentation-only commit ahead of `main`; it does not contain the application cache patch.
- Recompiled all 57 inline scripts from both `main` and `low-traffic-policy-prep-v2` using a JavaScript parser. Both have the same single pre-existing syntax error in inline script 7; no new syntax error was introduced by the branch changes.
- Confirmed the prepared cache key includes exact request URL, account identity and role; cache is bypassed when identity or role is unavailable; expired entries are pruned locally no more than once per 10 minutes; cache invalidation is wired to successful writes and existing Realtime refresh callbacks.
- The current client still contains the legacy 90-second active-section refresh, 180-second document-counter fallback, 45-second offline-queue cycle and 17-table Realtime dashboard subscriptions. These have **not** been reduced yet because replacing them safely depends on a working server-side revision/event contract.
- Stable idempotency keys and exponential backoff are not yet implemented for the offline write queue. Do not claim duplicate-safe batch sync is ready.
- No real browser/multi-device test or live Supabase test was possible in this pre-connection stage. No production API calls were made for this audit, no student data was copied, and no server/schema changes were made.

## Work that can safely wait for Supabase connectivity

The next server-dependent phase is intentionally blocked until the current Supabase project is reachable and quota access is restored: schema/RLS review for revision cursors and compact events; idempotency/deduplication contract; aggregate dashboard counters; bounded offline batch acknowledgements; and measured acceptance tests. Do not redirect teacher traffic to the temporary Cloudflare Worker/D1 as a substitute: its app-compatible CRUD/auth/storage/RPC surface is not ready.
