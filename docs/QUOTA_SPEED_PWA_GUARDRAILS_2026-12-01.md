# Quota, speed and PWA guardrails — 2026-12-01

## Scope and safety

This document records a source inspection of `failover-hardening-20261201`. It is a design and verification contract, not permission to change production. No Pages deployment, Supabase write, production Worker change, real-data transfer, or commercial resource change is included.

## Source observations

- The app is currently a single HTML document of approximately 1.67 MB (Git blob content length 1,668,898 bytes).
- The HTML contains 42 occurrences of `.select('*')` / `select('*')` patterns in the inspected source. These are candidates for column projection and narrower reads; they are not all necessarily network requests.
- The HTML contains eight `setInterval` occurrences. Notable observed intervals include 90 seconds for active-section refresh, another 90 seconds for dashboard attendance, 180 seconds for document-counter fallback, 30 seconds for achievement synchronization, 10 seconds for a school-file editor access check, and 5.5 seconds for weekly schedule refresh after a realtime event. Some are conditional, but the overlap is a quota and battery risk.
- There is also a `focus` / `visibilitychange` refresh pattern in several features, so returning to a tab can trigger additional requests alongside interval timers.
- The code attempts to open a Supabase Realtime channel, but the inspected custom client does not implement `channel()`; that path throws and falls back to polling. Realtime must not be assumed to be functioning until verified end-to-end.
- The manifest is present and includes a stable app ID, same-origin start URL/scope, `display: standalone`, Persian RTL metadata, 192/512 icons, and a share target.
- The service worker already uses a cache-first navigation response, but its activation handler previously deleted every Cache Storage entry on the same origin. It also forced `cache: 'no-cache'` for each navigation refresh.

## Changes made on this branch

- Service-worker activation now deletes only older caches whose names start with `dastyar-shell-`. It no longer deletes unrelated same-origin app caches.
- Navigation refresh now uses the browser's normal HTTP cache semantics (`cache: 'default'`) rather than forcing revalidation with `no-cache`. The cached shell is still returned immediately.
- Background checks for a newer HTML shell are throttled to at most once every five minutes per installed cache version. A missing cached shell still forces a network fetch, so first-load fallback remains available.
- Same-origin static assets now use cache-first behavior. A cache hit is returned without another GitHub Pages request; only a cache miss reaches the network. The cache key is versioned as `dastyar-shell-v55-20261201-quota-speed`, so a later release must bump the version to refresh cached assets.
- The PWA guardrail test now checks the cache version, five-minute HTML refresh throttle, and cache-first static asset path.
- These are branch-only changes. They have not been deployed to GitHub Pages and have not changed teacher traffic.

## Supabase request-log evidence (rolling 24-hour view on 2026-12-01)

A read-only aggregation of the Supabase edge logs found repeated requests to a small set of endpoints. The recorded responses below were HTTP 402 after the project's egress quota had been exceeded; these counts show request frequency, **not successful response bytes or egress volume**.

- `GET /rest/v1/sa_users?limit=1&select=id`: 335 requests, all 402. This is a tiny server-probe pattern. The queue sync function was probing Supabase even when its local write queue was empty. A branch-only guard now checks IndexedDB first and skips the probe entirely when there are no queued writes; pending writes still perform the real connectivity check before transmission. This is a targeted reduction with no change to the actual write/retry path.
- `GET /rest/v1/sa_documents?limit=6000&select=id,file_name`: 263 requests, all 402. This appears to be the dashboard document-counter read and is a high-priority candidate for a slower, visible-dashboard-only fallback once a safe event-driven replacement is verified.
- `GET /rest/v1/sa_documents?order=uploaded_at.desc&limit=6000&select=*`: 77 requests, all 402; another 52 requests used `offset=0&limit=200&select=*`.
- `GET /rest/v1/sa_messages` for urgent notices: 164 requests, all 402.
- Other frequent endpoints include finance writes (277 POSTs), evaluation writes (76 POSTs), activity writes (56 POSTs), and birthday reminder RPCs (56 POSTs). These write attempts must be audited for offline-queue retry behavior; do not suppress legitimate user changes.

Because the project is already returning 402, these logs cannot establish the exact bytes that each successful response would have transferred. Before production changes, repeat measurements after access is restored or against a synthetic staging backend and compare request counts, response bytes, and write acknowledgements.

## Implemented low-risk Supabase request reduction

- The offline queue engine now reads its local queue before issuing the `sa_users?limit=1` connectivity probe. If the queue is empty, it exits without a Supabase request. If writes are queued, it keeps the existing connectivity check and upload behavior unchanged.
- This is designed to eliminate unnecessary probe calls during the 45-second background sync cycle when there is nothing to send. The 335 failed probe requests in the rolling 24-hour log are a baseline, not a promise of an exact percentage reduction. The effect can only be measured after a staged deployment with working API access.
- A CI assertion checks that the local empty-queue guard remains before the network probe.

## Additional source-level findings

- The main 45-second background sync loop invokes the offline queue and pending document synchronization. It must not be lengthened blindly: teacher/manager synchronization and file delivery depend on it. Before changing its cadence, add synthetic tests for queued writes, document upload/delete, offline recovery and duplicate prevention.
- The 90-second active-section refresh and the separate 90-second dashboard attendance refresh are distinct timers. Their overlap is a candidate for a shared visible-screen scheduler, but the current Realtime client path is not yet proven, so this remains an investigation item rather than a safe deletion.
- Weekly schedule recovery has explicit retries at 1.2 and 5.5 seconds after an online event and a refresh on app visibility. These protect the previously reported weekly schedule issue; do not remove until the missing Realtime behavior and manager/teacher visibility are verified.
- A 180-second dashboard document-counter fallback is already visibility- and page-gated. Preserve it until Realtime delivery is verified.
- A direct source scan found 40 explicit `.select('*')` call sites (some are conditional or mutation-return reads, not all independent recurring requests). The login/startup `reloadAll()` requests users, classes, students, scores, competencies, activities, evaluations, discipline, finance, parent contacts and student guidance in parallel, in addition to attendance. This is a likely large egress contributor and needs a staged lazy-load redesign with a fresh local snapshot and carefully scoped refreshes.
- Several particularly broad reads are visible: dashboard documents up to 6,000 rows, homework tasks up to 3,000 rows, homework feedback up to 5,000 rows, and student roster up to 2,000 rows. The homework code already has class/student filters in some views; those should be preferred over global loads where behavior allows.
- Weekly schedule loading may issue a second full class-scoped SELECT immediately after an upsert to verify it. This is a duplicate-read candidate, but it should be replaced only after confirming the custom query builder's returned-row behavior and testing the weekly schedule restore path.
- These source findings are not yet changed in this branch. Convert broad reads to explicit field projections and server-side filters only after each consuming UI and mutation path is mapped. This is a higher-priority Supabase egress reduction than merely changing polling intervals.

## Additional classwide homework payload reduction — 2026-12-02

- The classwide homework panel already restricted both task and feedback reads to the selected class. The query now also requests only fields consumed by the panel: nine task fields and eight feedback fields, instead of every column.
- The class filter, descending date order, existing row limits, writes, archive behavior, feedback history and manager/teacher paths are unchanged.
- The CI runtime test now checks the individual homework teacher-class filter, the zero-assigned-class no-request path, the unfiltered manager path, offline no-request behavior, and the classwide field projections/class filters.
- This is a conservative response-payload reduction. Actual bytes saved still need a successful staged network measurement; no egress percentage is claimed.

## Additional staged query reduction — 2026-12-02

- The homework center previously downloaded up to 3,000 task rows and 5,000 feedback rows before applying the teacher's assigned-class filter in the browser.
- The teacher path now passes the current assigned class IDs into both PostgREST queries, so the server filters task and feedback rows before transfer. A teacher with no assigned classes receives an empty local result without requesting the full tables.
- The manager path is unchanged and continues to support all classes. No polling interval or write/acknowledgement path was changed.
- CI guardrails assert that both teacher homework queries receive the class filter and that the loader passes the authenticated teacher's class list.
- This is a source-level reduction; actual transferred-byte savings still require a staged browser/network measurement with successful API access.

## Required server-consumption policy

1. **No blind frequent polling.** Every poll must be tied to a visible, relevant screen and stop when the app is hidden, logged out, or offline.
2. **One scheduler per data domain.** Dashboard, weekly schedule, achievements, documents and attendance must not independently fetch the same underlying records on overlapping timers.
3. **Realtime only when proven.** Use a single filtered subscription per needed data domain only after the actual client supports it and role-based delivery is verified. Keep a conservative, visibility-aware fallback (minutes, not seconds), plus refresh on explicit user action and on app resume.
4. **No polling for static/reference data.** Cache class lists, subjects, school settings and other slowly changing reference data locally; invalidate only after a relevant write or explicit refresh.
5. **Fetch on demand.** Load a section's records when that section opens; do not prefetch every heavy panel at login.
6. **Small responses.** Replace `select('*')` with explicit columns; apply class/date/status filters server-side; paginate long histories; avoid downloading full attachments to render a list.
7. **Debounce and coalesce.** A burst of UI events must become one request. Concurrent requests for the same resource should share one in-flight promise.
8. **Offline queue discipline.** Flush only when online and authenticated, send bounded batches, acknowledge only confirmed writes, and use exponential backoff with jitter after failures. Never retry a permanent 4xx response forever.
9. **No duplicate verification reads.** After a successful mutation, use the returned row or a narrowly scoped refresh instead of issuing a second full-table read.
10. **File budget.** Compress images before upload, enforce the existing per-bucket size/type limits, avoid duplicate uploads, and fetch file bytes only when opened or downloaded.
11. **No unnecessary server jobs.** Do not add high-frequency cron, queues, or per-user heartbeat writes. Prefer event-driven work and aggregate counters.
12. **Measure before tightening.** Compare request counts, transferred bytes, and screen-open latency before/after. Never remove a refresh that protects manager/teacher synchronization without a replacement and a regression test.

## Required speed policy

- Keep the first interactive screen independent of network completion; render local shell and cached essential state first.
- Defer nonessential libraries, reports, charts, print/export code and large images until their feature is opened.
- Avoid repeated DOM-wide scans and full rerenders on icon open/close; update only the affected panel.
- Use one shared loading state per panel and avoid duplicate event listeners/timers after repeated opens.
- Keep animations short and transform/opacity-based; respect reduced-motion settings.
- Preserve the existing single school URL and PWA scope. Do not introduce a second teacher-facing link.
- Do not split the monolithic HTML blindly: first map inline script dependencies and global initialization order, then split only with regression tests and an offline asset precache plan.

## PWA acceptance checklist

- Manifest remains valid JSON and same-origin scoped to `/dastyar-madrese/`.
- Service worker installs, activates and controls the app at the existing Pages URL.
- First online visit installs the shell; subsequent launch returns cached HTML immediately.
- Offline launch shows the app shell and a clear offline state; writes remain queued locally and are not reported as synced until acknowledged.
- Updating the app does not delete unrelated origin caches or pending IndexedDB data.
- Installation is verified on Android Chrome and the app opens in standalone display mode.
- Share-target uploads are retained in IndexedDB until the app confirms processing; failures must remain recoverable.
- New deployment/version updates are tested without deleting teacher data or offline queues.

## Release gates still open

- Inventory and test every polling timer and every focus/resume refresh before changing their cadence.
- Repair or replace the missing Realtime client capability, then verify teacher-to-manager and manager-to-teacher updates with synthetic accounts.
- Build a request/byte budget for login, dashboard, each major icon, a normal school day and offline recovery.
- Profile cold and warm icon-open latency on a representative Android device.
- Run PWA install, update, offline, queue replay and share-target tests.
- No production release until synchronization regression tests pass and the user separately approves the production cutover.
