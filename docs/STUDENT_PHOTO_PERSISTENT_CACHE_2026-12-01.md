# Student photo persistent cache — 2026-12-01

## Scope
This change is limited to the school PWA's student-photo client code on the staging branch. It does not change Supabase schema, storage policies, edge functions, production Pages, or any production Worker.

## Behavior
- Server-fetched student photo bytes are stored as Blob records in IndexedDB, not as expiring signed URLs.
- Cache keys are scoped by the signed-in account identifier and student ID.
- Each record stores the server photo path as its version marker. The current Edge Function creates a fresh UUID-based storage path for every upload, so a changed photo receives a new marker; the client then fetches the new image and replaces the cached Blob.
- Cached Blob URLs are used for rendering and remain available offline after they have been hydrated from IndexedDB.
- Deleting a photo through the existing server action also removes the local IndexedDB record and legacy localStorage entry.
- Existing localStorage data-URL handling is retained as a compatibility and offline-upload fallback; it is not the persistent cache for server-fetched images.
- Per-photo size remains capped at 256 KiB. IndexedDB schema version 2 adds an `owner` index, so cache quota accounting and eviction read only the current account's records rather than scanning other accounts' entries. The cache keeps at most 400 records per account and also enforces a byte budget: it uses up to 50% of the browser-reported free origin quota, capped at 80 MiB, with a conservative 48 MiB fallback when StorageManager estimates are unavailable. Oldest records for that account are evicted until both limits are satisfied; other accounts' records are never selected for eviction. If there is not enough safe space, the transaction aborts and the existing signed-URL/data-URL rendering fallback remains.
- If IndexedDB is unavailable, full, or fails, the current signed URL/data-URL path remains as a fallback; the app should not fail to render the student list.

## Network and privacy notes
- The existing lightweight `student-photos:list` metadata request is still used to learn the current photo path. Matching cached photos do not download their image bytes again.
- Important remaining optimization: the currently deployed Edge Function still includes a signed URL for every photo in the list response. This change avoids re-downloading image bytes, but does not yet remove those URLs from the list payload. Reducing that response further requires a separately staged Edge Function contract (metadata-only list plus single-photo fetch) and must not be deployed to the live Supabase project without explicit approval.
- A signed URL is used only to fetch a missing or changed photo; the URL itself is not persisted.
- Cache records are namespaced by account to prevent one logged-in account from accidentally displaying another account's cached student photo.
- This is browser-local storage, not a server backup. Clearing browser data or uninstalling the PWA can remove it.
- A teacher can only hydrate records for students returned by the existing `myStudents()` access filter.

## Validation required before production
- CI syntax/guardrail checks for the modified code.
- Browser tests on Android Chrome: first online fetch, subsequent cache hit, offline rendering, changed photo path, server-side deletion, logout/login account separation, IndexedDB disabled/quota failure.
- Confirm that the current edge function returns a stable `photo_path` for every photo entry. If it does not, cache version matching needs a server-side metadata improvement before production use.
- Do not merge or deploy this change until the user explicitly approves after reviewing the test results.


## Follow-up session-isolation hardening — 2026-12-02

- Photo session tokens are now bound in memory to the currently signed-in account; logout clears the token and invalidates pending photo operations.
- A session-generation guard prevents an in-flight list, upload, download, or hydration started by one account from writing into another account's cache after an account switch.
- IndexedDB reads/writes/object URLs accept an explicit captured owner key rather than relying only on whichever account happens to be current after an asynchronous wait.
- Hydration is keyed by both account and the current authorized student roster, so logging out and back in or refreshing the roster can hydrate again.
- The hydration key also includes each student's current photo-path version. A cached Blob with an older path is not allowed to overwrite newer server metadata; stale object URLs are cleared while the current version is fetched.
- When a freshly fetched student row explicitly contains `photo_path: null`, hydration treats that as an authoritative server deletion, clears the rendered cached URL and removes that account's IndexedDB photo record. A missing `photo_path` property in an older offline snapshot is treated separately so legacy offline data is not automatically discarded.
- Logout revokes in-memory Blob URLs and clears photo references from the in-memory roster without deleting IndexedDB records; the next authorized login can hydrate its own records again.
- Legacy localStorage photos are applied only to students in the current account's authorized roster.
- The CI guardrail checks now cover these source contracts and MIME validation. GitHub Actions run 154 completed successfully on the updated branch head.
- These are code/CI checks only. Android browser tests for real offline restart, storage quota exhaustion, account switching during active fetch, and server-side photo change/deletion remain required before release.


## Device-quota and account-index hardening — 2026-12-02

- IndexedDB now upgrades to schema version 2 and adds a non-unique `owner` index. Existing version-1 records are retained; the upgrade only adds the index.
- Cache insertion reads only the current account's records through the owner index and evicts that account's least-recently-updated records by both record-count and byte-budget limits.
- When supported, `navigator.storage.estimate()` determines a conservative budget from available origin quota. The photo cache uses no more than half of reported free quota and never exceeds 80 MiB; browsers without the estimate API use a 48 MiB fallback. Each photo remains limited to 256 KiB.
- Existing tabs are asked to close their older IndexedDB connection on `versionchange`, allowing the schema upgrade to proceed. If the upgrade is blocked or storage is unavailable, the cache fails closed and the normal photo-rendering fallback remains.
- CI guardrails now assert the owner index, account-scoped indexed lookup, storage estimate, byte budget and combined count/byte eviction policy. These are source/syntax guardrails, not a substitute for real Android quota-exhaustion and offline browser tests.
