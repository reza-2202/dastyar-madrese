# وضعیت اجرایی محصول مادر — MASTER-SCHOOL-FULL-PRODUCT-2026

آخرین به‌روزرسانی: 2026-12-07  
شاخه توسعه: `master-package-work`  
وضعیت: **در حال ساخت؛ غیرقابل انتشار و غیرقابل نصب برای مدرسه واقعی تا عبور از دروازه‌های انتشار**

## مرز ایمنی

- شاخه `main` و استقرار زنده مدرسه اول نباید تغییر کنند.
- هیچ migration یا SQL روی پروژه Supabase زنده اجرا نمی‌شود.
- این بسته نباید شامل داده دانش‌آموزان، کاربران واقعی، رمزها، کلیدهای خصوصی یا service-role باشد.
- استقرار، انتشار عمومی، ایجاد منابع پولی و تغییر تنظیمات production نیازمند اجازه صریح مالک است.

## اجزای موجود در شاخه کاری

- ممیزی منبع و وابستگی‌های برنامه اصلی و پرتال اولیا.
- قرارداد معماری سه شیوه استقرار: اختصاصی، اشتراکی و اختصاصی میزبانی‌شده.
- تنظیمات مدرسه با شناسه ثابت، مسیر استقرار، backend عمومی، namespace ذخیره‌سازی و هویت PWA.
- اعتبارسنج runtime برای تنظیمات مدرسه و جلوگیری از ورود کلیدهای محرمانه به پیکربندی مرورگر.
- نمونه تنظیمات و JSON Schema.
- اتصال bootstrap تنظیمات به برنامه اصلی و پرتال اولیا؛ تست‌های منبع برای ترتیب بارگذاری و استفاده از تنظیمات وجود دارند.
- جداسازی فضای localStorage و IndexedDB و cache سرویس‌ورکر بر اساس شناسه مدرسه در کد کاری؛ این رفتار هنوز باید در مرورگرهای واقعی و دو استقرار هم‌مبدأ آزموده شود.
- baseline ساختار دیتابیس مدرسه بدون داده‌های آموزشی، schema مستقل control-plane، و inventory طراحی tenant isolation برای ۳۰ جدول.
- خروجی کد چهار Edge Function موجود برای بازبینی و بازطراحی امن.
- ابزار تولید metadata مربوط به PWA و ابزار preflight انتشار.
- تست‌های Node.js برای قرارداد تنظیمات، جداسازی فضای ذخیره‌سازی و bootstrap صفحات.

## وضعیت آزمون

فایل‌های آزمون موجودند؛ صرف وجود آن‌ها به معنی موفقیت آزمون نیست. workflow خودکار GitHub Actions برای اجرای آن‌ها روی شاخه کاری اضافه شده است. نتیجه واقعی باید از اجرای workflow بررسی شود و هر شکست باید پیش از ادامه اصلاح شود.

## موانع انتشار

1. تکمیل مرز provider adapter برای تمام درخواست‌های مستقیم REST/Storage/Functions و اجرای طراحی `database/TENANT-ISOLATION-DESIGN.md` به‌صورت migration واقعی و اثبات جداسازی همه داده‌ها و مسیرهای tenant در دیتابیس، Storage، Realtime، Edge Functions و صف‌های آفلاین.
2. بازبینی و اصلاح CORS و مجوزهای هر Edge Function برای استقرار مستقل و اشتراکی.
3. بازبینی سیاست‌های RLS، توابع SECURITY DEFINER و مجوز EXECUTE؛ baseline فعلی به‌تنهایی تأیید امنیت نیست. schema کنترل مرکزی نیز فقط metadata را مدیریت می‌کند و هنوز جایگزین جداسازی tenant در ۳۰ جدول برنامه مدرسه نیست.
4. طراحی و تست provisioning اولین مدیر مدرسه و احراز هویت امن؛ اطلاعات ورود پیش‌فرض یا رمز ساده ممنوع است.
5. تکمیل مرز provider adapter و تست رفتارهای همگام‌سازی و آفلاین.
6. افزودن تست‌های مرورگری برای مدیر، معلم، اولیا، چاپ، نصب PWA، backup/restore و ارتقای سال تحصیلی.
7. اعتبارسنجی نصب دیتابیس فقط در پروژه Supabase آزمایشی و مستقل.
8. تولید ZIP از فهرست مجاز، اسکن نهایی محتوای بسته و نصب موفق در مخزن و پروژه آزمایشی تازه.

## تعریف تحویل نهایی

تحویل نهایی فقط زمانی انجام می‌شود که:
- فایل‌های اجرایی برنامه و پرتال اولیا کامل باشند؛
- تنظیمات نمونه و راهنمای ساخت پیکربندی مدرسه ارائه شوند؛
- SQLها در دیتابیس آزمایشی تازه نصب و بررسی شده باشند؛
- توابع سرور، امنیت tenant و آفلاین تست شده باشند؛
- سه پروفایل استقرار مستند و قابل تکرار باشند؛
- اسکریپت preflight و اسکن بسته بدون blocker تمام شوند؛
- ZIP نهایی، راهنمای نصب و دستورالعمل حساب دوم ChatGPT آماده باشند.

این فایل یک گزارش وضعیت است، نه ادعای تکمیل محصول.

## Current verified state — 2026-12-08

The historical notes below record incremental engineering checkpoints. For the current state, use this section and the final verified snapshot at the end of the file; older test counts and artifact identifiers are historical, not current.

- Latest code verification: GitHub Actions run `47921039949`, commit `9e4a307821b6b40e5e67439ee194bc48a39a8069`; **54/54 tests passed, 0 failed**.
- Latest verified source package: GitHub Actions transfer run `47921039891`, artifact `16104603322`; 56 files; SHA-256 `d7fa107479b0b28b99562b6fad16afe9ded423d5bb9118f581b06d64eccba38d`.
- An additional documentation-only commit adds `QUICK-START-FA.md), a Persian safe-handoff guide. It does not change application runtime code.
- The service-worker isolation tests now verify school-specific cache opening and deletion limited to stale caches belonging to the same school.
- The transfer workflow also applied the private control-plane SQL twice to a disposable PostgreSQL 16 database, verified idempotent re-application, confirmed all 13 control-plane tables have RLS enabled, and checked that browser roles lack schema/table access while the trusted service role has the required access. This smoke test does **not** install or validate the separate school data-plane baseline or its tenant isolation.
- These results certify automated source/configuration checks only. They do not certify a fresh database installation, complete tenant isolation, production security, browser acceptance, restore drills, or any production deployment.
- Shared and hybrid remain blocked by fail-closed preflight until executable server-enforced tenant isolation and cross-tenant negative tests are implemented.

## Incremental verification — backend REST path hardening

- Hardened `runtime/backend-provider-runtime.js` so REST paths reject encoded traversal segments, encoded slash/backslash separators, malformed percent-encoding, absolute URLs and literal backslashes before dispatch.
- Added regression cases for `%2e%2e`, encoded slash traversal, malformed percent encoding and encoded backslash traversal.
- Local isolated Node.js verification: **4/4 backend-provider runtime tests passed** after the change.
- Working-branch commits:
  - `5654f873dcd3280937f1b1cbb249a51e85b4b56a` — runtime hardening.
  - `797bea72985070a13aeb9ac04f13e40b2be40a7b` — regression tests.
- This is a focused hardening change only. It does not complete the provider adapter for all legacy calls, tenant isolation, database installation, browser E2E, or release packaging.

## Progress update — 2026-12-07 (provider boundary work)

On the isolated `master-package-work` branch:
- Expanded `runtime/backend-provider-runtime.js` so provider-specific transport now has separate REST, Storage and Edge Function entry points, while keeping the Supabase SDK client factory behind the same provider registry.
- Added request-header preservation so an authenticated user session can override the default publishable-key bearer header.
- Added path validation against absolute URLs, query/fragment injection, malformed encoding and encoded traversal segments.
- Expanded `tests/backend-provider-runtime.test.mjs` to cover the three service surfaces, public client construction, caller authorization headers, invalid paths and custom adapter registration.
- The latest edits are committed on the working branch. They have **not** been reported as passing in GitHub Actions yet; a workflow run must be located or triggered and its result inspected before claiming success.

### Important remaining limitation

This is a provider boundary building block, not yet a completed migration of every direct Supabase REST, Storage, Functions, Realtime and Auth call in the application. Do not describe backend portability as complete until all call sites are routed through the adapter and browser-level integration tests pass.

### Verification update — backend provider boundary

- Ran `node --check` against the provider runtime in an isolated Node.js 22.16.0 environment: passed.
- Ran the provider-runtime regression suite in the same isolated environment: **7/7 passed**.
- The tests cover the Supabase SDK client factory, REST query handling, Storage and Edge Function endpoint prefixes, caller bearer-token preservation, invalid/traversal paths, unknown providers and custom adapter registration.
- GitHub Actions run/status data was not returned for the latest branch commits, so CI is still marked **unverified**. The local test result must not be represented as a successful GitHub Actions run.


## Re-audit snapshot — 2026-12-07 23:53 (working branch)

A fresh read-only scan of the current branch source measured:
- `index.html`: 1,816,309 characters / 19,499 lines.
- Direct `fetch(` occurrences in `index.html`: 39. This includes application API traffic and unrelated file/data-URL fetches; it is not a count of 39 Supabase requests.
- Literal Supabase REST path fragments in `index.html`: 7; Storage path fragments: 4; Edge Function path fragments: 4.
- The school-one Supabase hostname appears zero times in both `index.html` and `parents.html`.
- `parents.html` has zero direct `fetch(` calls in this scan; it still has to be functionally browser-tested.
- `index.html` has 246 textual `localStorage.` references and 10 `indexedDB.open(` occurrences. These counts do not prove every key/database is correctly tenant-namespaced.
- `sw.js` still contains one `dastyar-shell-` cache-prefix occurrence; its exact activation/deletion logic must be verified against two same-origin school deployments.

Interpretation:
- The backend-provider runtime is still a partial boundary. The 39 fetch call sites need classification and migration one by one; generic fetches for data URLs, version metadata, document blobs and external media should not be blindly routed through the backend adapter.
- Zero production-host literals in the two HTML entry points is a useful result, not proof of provider portability or tenant isolation.
- Shared/hybrid deployment remains blocked until server-verified tenant identity and isolation are implemented for every school table, storage object, RPC/function, realtime channel and offline queue.

Repository state:
- The working branch exists and remains separate from `main`.
- GitHub compare currently reports `master-package-work` as diverged from `main` (135 commits ahead, 4 behind; merge base `f5866d17abd008e2d3f7f5160859c8a4c5f64a9c`). Do not force-push or blindly merge/rebase. Review the four newer main commits and preserve the working branch before any synchronization.
- No push-triggered workflow run was returned for commit `e55a3f919f74a9c3cd2d8c202b2a804afc149ea7`; CI status for that commit remains unverified.

Next engineering sequence:
1. Map all 39 fetch call sites into backend traffic vs generic resource traffic; route only backend REST/Storage/Functions calls through the adapter.
2. Finish auth/session, RLS and tenant isolation with server-derived tenant identity; no browser-supplied tenant ID may authorize access.
3. Replace static school roster/identity assumptions while preserving manager bulk-import workflows.
4. Isolate service-worker cache deletion, IndexedDB databases, localStorage keys and pending sync queues per immutable school ID.
5. Install the schema and migrations in a disposable Supabase project; run advisors and cross-tenant negative tests.
6. Run browser E2E for manager, teacher, parent, offline sync, print, PWA install, backup/restore and academic-year rollover.
7. Reconcile branch divergence safely, obtain green CI, build an explicit allow-list ZIP and scan its contents before calling it a final handoff.


## Latest repository comparison correction — 2026-12-07

A fresh GitHub compare against `main` reports:
- `master-package-work`: 136 commits ahead, 4 commits behind.
- Merge base: `f5866d17abd008e2d3f7f5160859c8a4c5f64a9c`.
- Current `main` head: `f12c4d75517dd718ed4f4b661ae65ff906f63555`.

The four commits not yet represented by the working branch include the two production-branch reverts that removed the experimental backend provider runtime and test from `main`. Do not cherry-pick those reverts into the master branch: they reverse work that is intentionally present only on the working branch. Review the other two commits and the complete diff before deciding how to synchronize. The working branch must remain isolated.

The compare confirms that the working branch contains a substantial master-package change set, including school-neutralized `index.html`, config/runtime, SQL baselines, Edge Function copies, tests, and handoff documentation. This is not equivalent to a release-ready product: the open gates listed above remain mandatory.

That earlier CI statement was superseded by the verification below: the workflow for commit `60e682b04dd3f06fc0adaa896c12596cdea7da43` subsequently completed successfully.

**Deployment instruction for the receiving AI:** do not deploy this branch as a live school product yet. First finish the release gates, then create and test a clean artifact. If the owner wants the receiving AI to continue development, use this branch as a development handoff only, not as an installable release.


## Verification and delivery update — 2026-12-08

- The failed Actions run `47911624723` was investigated from its job log. It exposed a real defect: the REST path validator extracted the PostgREST query string (for example `?select=id`) but returned only the path, silently dropping the query before the request was sent.
- Fixed `runtime/backend-provider-runtime.js` to preserve the permitted REST query string after validating the path segments.
- GitHub Actions run `47912652766` for commit `c8a40e96ea02b525d6d8b5630d7d9a777abfefb9` completed successfully after the fix. The regression suite passed, including the formerly failing REST/Storage/Functions routing test.
- The transfer-bundle workflow completed successfully for the latest documentation commit `60e682b04dd3f06fc0adaa896c12596cdea7da43`. Artifact: `master-school-transfer-snapshot`, 1,274,426 bytes, SHA-256 `adc9d46971d19295587ffa16d2d8cc7cd5d116acc4cd0673cd0eed28d312c5e5`, expires 2026-12-21.
- The new `DEPLOYMENT-MODES-AND-PROVISIONING.md` runbook spells out the three modes and the provisioning/security gates. The three mode names are accepted by the configuration runtime, but that is not proof that all three deployment profiles are operational.
- The Actions regression workflow for the final documentation-only commit `60e682b04dd3f06fc0adaa896c12596cdea7da43` was still running at the time of this update. Do not mark that exact head as green until it completes.

**Still not a production release:** complete adapter migration, tenant/RLS isolation, secure first-admin provisioning, fresh Supabase install, cross-tenant negative tests, browser E2E, recovery drills and final installation validation remain open. The artifact is a development/transfer snapshot only.


## Final handoff snapshot status — 2026-12-08

- Latest checked source head before this status update: `60e682b04dd3f06fc0adaa896c12596cdea7da43`.
- Regression workflow for that head: `47912843810`, completed successfully.
- Transfer-bundle workflow for that head: `47912843653`, completed successfully.
- The resulting ZIP was a development/transfer snapshot, not a production-ready release. The remaining release gates above are still binding.
- The dedicated-school, central-shared and centrally-hosted/hybrid profiles are documented in `DEPLOYMENT-MODES-AND-PROVISIONING.md`. Only the initial configuration/provider boundary and architecture exist; actual provisioning and end-to-end operation of each profile are not certified.
- Never point the receiving AI at the production school-one Supabase project or the live `main` branch. It must use only the separately invited new GitHub repository/account and new Supabase organization/project for disposable test deployments. If access to those new resources is not visible, stop and ask the owner to complete invitations; do not fall back to the old production resources.


- The receiving-account instructions were expanded in `SECOND-CHATGPT-TRANSFER.md`: upload this allow-listed ZIP as a development snapshot, verify the second account's new GitHub/Supabase connections, create a separate master repository and disposable Supabase test project there, and never fall back to the old production school resources.
- Latest handoff instructions commit: `763cd5ccfeffb455c55d0b5af98395a1c6e0f395`. The artifact must be rebuilt from this or a later commit before transfer so the ZIP contains the current receiving-account instructions.


## Final packaging hardening — 2026-12-08

- A final inspection of the transfer archive found one remaining hard-coded school-one name in the manager's parent-invitation print footer. It has been replaced with the configured `window.DASTYAR_SCHOOL_NAME` on the isolated working branch. The live `main` branch remains untouched.
- The entrypoint regression test now explicitly checks the exact spelling variant that was found, preventing the same literal from returning.
- The transfer workflow now uploads the allow-listed folder directly rather than zipping a ZIP file, avoiding a confusing nested-archive download.
- These changes are on `master-package-work` only. The new bundle must be downloaded from the workflow run for the final commit after both Actions workflows complete successfully.


## Verification update — Web Storage isolation hardening

Working-branch change set:
- Applied the immutable school namespace to both `localStorage` and `sessionStorage`, including `getItem`, `setItem`, `removeItem`, `key`, `length` and `clear`.
- Kept each Storage area independent: clearing session storage does not clear local storage, and neither operation can clear another school's prefixed keys.
- Added a fail-closed check when the Web Storage API surface is incomplete or already bound to a different school namespace.
- Added regression coverage for local/session storage isolation and preservation of other-school keys.
- Updated the configuration documentation to clarify that browser namespacing prevents accidental collisions but is not a security boundary and does not replace server-side tenant authorization.

Verification:
- GitHub Actions workflow run **47915877084** completed successfully on commit `098f9287baeae4468e01f39ebf128b5cd3c2ac02`.
- All syntax-check steps and the full `node --test master-package/tests/*.test.mjs` regression suite passed.
- This remains browser-runtime unit coverage; real-browser multi-deployment testing is still a release gate.


## Verification update — immutable IndexedDB namespace binding

Working-branch hardening:
- The IndexedDB namespace wrapper now records the immutable school namespace on the factory prototype.
- If the runtime is evaluated again in the same JavaScript realm with a different school ID, activation fails closed instead of silently reusing the first school's IndexedDB wrapper.
- The runtime now also refuses activation if the required IndexedDB `open()` API is missing.
- Added a regression test that reloads the runtime with a second school identity and verifies that cross-school namespace reuse is rejected.

Latest verification:
- GitHub Actions run **47916325280** completed successfully for commit `cf0a1efc1d0f34008433c63e13ace19c8fb696e1`.
- Full regression suite: **41 passed, 0 failed**.
- Transfer snapshot workflow **47916325112** completed successfully; artifact **16103465498** was produced from the same commit (development snapshot only, not a production release).
- Real-browser testing across two separately installed PWAs and clean-database installation remain outstanding release gates.


## Verification update — deployment path traversal validation

- School configuration validation now rejects the special dot-segment base paths `/./` and `/../` so generated application and PWA URLs cannot use a path-traversal deployment prefix.
- The JSON Schema mirrors the runtime validation rule.
- Added regression coverage for both rejected paths.
- GitHub Actions run **47916558679** completed successfully for commit `84783c3bccc7a322eafa1a4ff000608fac876c72`; all syntax checks and the complete regression suite passed.
- This remains configuration hardening; it does not certify hosting, database, authentication, or tenant isolation.


## Latest regression confirmation — 2026-12-08

- GitHub Actions run **47916648830** passed on commit `aa6f3feaf7ebe7ef7d29e6a6296f69540495f235`.
- Test totals: **40 passed, 0 failed**.
- The matching transfer-bundle workflow **47916648945** produced artifact **16103676749**.
- The downloaded ZIP was checked locally: 51 files; ZIP integrity passed; SHA-256 `a774832b2ff5bec4c489c159f2fcb6f3e2f4cacfec3077365b2843b598ab1adf`.
- Static scan of the packaged main app, parent portal and generated-config placeholder found no school-one Supabase endpoint or secret-key marker.
- The artifact remains a development/transfer snapshot, not an installable production release. The unresolved release gates earlier in this file still apply.


## Latest immutable-configuration verification — 2026-12-08

- The validated school configuration is now deeply frozen at runtime, including nested school identity, deployment, backend, storage and PWA settings. This prevents accidental mutation of the immutable school ID or backend target after validation.
- Added regression coverage for all nested configuration sections.
- GitHub Actions run **47917090826** passed on commit `af731586ccb374370ce59507b55ac1d6a81908fd`: **41 passed, 0 failed**.
- Matching transfer workflow **47917090849** produced development artifact **16101829953**.


## Verification update — cross-school browser storage name rejection

- The namespace helper now rejects an explicit localStorage, sessionStorage or IndexedDB name that is already prefixed for a different school. It no longer silently nests a foreign school's namespace inside the current school's namespace.
- The scoped `clear()` operation continues to remove only keys belonging to the current school.
- Added regression assertions for foreign-school Storage keys and IndexedDB database names.
- GitHub Actions run **47917536798** passed on commit `e83e6da480591ec31497b45c5735051693c01283`: **41 passed, 0 failed**.
- This is defense against accidental local cross-school access; backup-file tenant identity validation and server-side authorization remain separate mandatory controls.


## Safety hardening — deployment-mode release gate

- Added a fail-closed check to `tools/master-preflight.mjs`: configurations for `shared` or `hybrid` now produce a release blocker until an executable tenant-isolation migration for all 30 school tables and passing cross-tenant database, Storage, Realtime and Edge Function tests exist.
- Dedicated mode is described only as eligible for dedicated-profile validation; it is **not** declared production-ready and still requires a clean isolated database install and browser acceptance tests.
- Added regression tests in `tests/release-gates.test.mjs` to prevent this safety gate and the design-only status from being silently removed.
- Changes are isolated to `master-package-work`; no edits were made to `main` or the live school-one Supabase project.
- GitHub Actions verification completed successfully after the follow-up regression fixes: run **47918539070**, commit `d72722047dc61ed1619572437a092d9c854f9110`; **46 passed, 0 failed**. The matching transfer workflow **47918539201** also completed successfully.


## Fresh-school provisioning integration verification — 2026-12-08

- Added `tests/provisioning-preflight.test.mjs`: a clean synthetic school workspace is provisioned from public environment variables, its PWA metadata is generated, and the complete read-only preflight must pass. A second test proves a service-role/secret key is rejected before `school-config.js` is written.
- Corrected two brittle release-test assertions so they match the current roadmap wording and the expanded preflight count; no production application behavior was changed in this test-only increment.
- GitHub Actions transfer workflow **47918175323** completed successfully on commit `e1d08f11920544cab09839916c2c15424c55fb61`.
- The workflow ran the complete regression suite: **46 passed, 0 failed**; generated a synthetic dedicated-school configuration; and passed **29/29** fail-closed preflight checks.
- Transfer artifact **16103152373** was downloaded and locally verified: 53 files, ZIP integrity passed, SHA-256 `b691f6ba08c8b403e063c35c98a76214e73f5c08a1c7dd155a93f86d1c04c72e`.
- The separate lightweight checks workflow was cancelled; the successful transfer workflow independently ran the same complete regression command plus the synthetic provisioning/preflight gate.
- **Release status is unchanged:** this is still a development/transfer snapshot. No disposable Supabase database installation, executable tenant isolation, secure first-admin flow, cross-tenant server tests, or browser E2E/restore drill has been certified. Do not deploy to a real school.


## Verified transfer snapshot — 2026-12-08

- Latest regression workflow: **47918234533**, commit `e1f4ca499212531edd1bb2decf93cc64390e2f4b`; **46 passed, 0 failed**.
- Latest transfer-bundle workflow: **47918234305**, same commit; package job completed successfully.
- Artifact ID: `16104880065`; artifact name: `master-school-transfer-snapshot`.
- Downloaded and locally checked ZIP: `Dastyar-Master-Transfer-2026-12-08-r2.zip`.
- ZIP integrity check: passed; **53 files**; SHA-256: `ed1f166de219d0f17fdcf4519b5e7ff35880c23eddb78d934b3833c26bbd1ed9`.
- A static scan of the ZIP found no school-one production Supabase endpoint/key and no school-one branding in `index.html` or `parents.html`. References to server-side environment variable names such as `SUPABASE_SERVICE_ROLE_KEY` are intentional in Edge Function source; no actual secret values are included.
- The CI package job generated a synthetic dedicated-school configuration and ran the fail-closed preflight before packaging.
- The ZIP remains a **development transfer snapshot, not a production-ready install**. A green JavaScript regression suite does not replace fresh-database installation, security review, browser E2E, or tenant-isolation verification.


## Verified incremental checkpoint — 2026-12-08

- Working branch commit: `ee323b5dc9a0c48d0709a3f7d57395e2eb952169` (follow-up documentation/test commits may advance the branch).
- GitHub Actions regression workflow run **47918511056** completed its test step successfully: **46/46 tests passed**.
- GitHub Actions transfer workflow run **47918510994** completed successfully. It reran the regression suite, generated a synthetic dedicated-school configuration, passed the fail-closed preflight gate, assembled the explicit allow-list and uploaded a transfer snapshot.
- The synthetic provisioning test verifies that a fresh dedicated-school config and deployment metadata can be generated, that preflight passes, and that service-role/secret credentials are rejected before browser config is written.
- The preflight is a static source/config gate. It does not certify database installation, auth, tenant isolation, browser workflows, backup/restore or production readiness.

### Still not complete / not certified

- No disposable Supabase project has been provisioned or migrated; the live school-one project remains untouched.
- The provider adapter has not replaced every legacy Supabase call path.
- Shared and hybrid tenant isolation, secure first-admin setup, authentication hardening, CORS/RLS/Storage/Realtime/Edge Function security and cross-tenant denial tests remain incomplete.
- Browser E2E coverage, real two-school same-origin cache/PWA isolation, backup/restore drill, school-year rollover, and fresh-account installation have not been completed.
- The transfer artifact is a development handoff snapshot only. Do not deploy it to a live school.


## Latest packaged snapshot — 2026-12-08

- Transfer workflow **47918539201** completed successfully on `master-package-work`, commit `d72722047dc61ed1619572437a092d9c854f9110`.
- Regression workflow **47918539070** completed successfully: **46 passed, 0 failed**.
- Artifact ID: `16105320396`; ZIP: `Dastyar-Master-Transfer-2026-12-08-r3.zip`.
- Local ZIP integrity check passed; **54 files**; SHA-256: `7addb2a4f90ebf4b17d9a8032b9e153b7c9b6a1c45ef92c941cde92be9c36e3c`.
- The CI package job independently ran the full regression suite, generated a synthetic dedicated configuration, passed the 29-check preflight, and assembled the explicit allow-list.
- This remains a development transfer snapshot. The database, security, tenant-isolation, browser E2E and disaster-recovery gates remain open.


## Deployment-profile gate verification — 2026-12-08

- Expanded the provisioning regression suite to cover all three deployment-mode configuration values.
- Dedicated mode: synthetic school config + deployment metadata pass the current 29-check preflight.
- Shared and hybrid modes: configuration generation succeeds, but preflight intentionally fails closed with the tenant-isolation blocker. This is the expected safe behavior until the executable tenant schema/policies and cross-tenant denial tests are implemented.
- GitHub Actions run **47918736046** completed the regression test step successfully: **47/47 tests passed**.
- Transfer packaging run **47918736121** passed the full regression suite and synthetic dedicated-school preflight before assembling the development snapshot.


## Latest verified engineering increment — 2026-12-08

- Added `tests/tenant-inventory.test.mjs` to compare every table declared in the school schema baseline against the tenant-isolation design inventory. The current snapshot matches exactly: **30 baseline tables, 30 inventory entries, no missing or extra table**.
- Regression workflow **47919105945** passed on commit `2ab9009e8aec80040d255613f683d3232e43679f`: **49 passed, 0 failed**.
- Transfer workflow **47919105974** passed on the same commit. It ran the complete test suite, generated synthetic school configuration and PWA metadata, passed release preflight, scanned the assembled bundle for likely private-key patterns and school-one production identifiers, verified the checksum manifest, and uploaded the artifact.
- Artifact ID: `16104502686`; downloaded ZIP: `Dastyar-Master-Transfer-2026-12-08-r6.zip`.
- Local verification: ZIP integrity passed; **55 files**; all internal SHA-256 entries verified; ZIP SHA-256 `afb0122e3abfb03e5a0492a4e4f707963ad5a44ee918c8892de24c96cd23d5f0`.
- This inventory test proves only that the design checklist covers the current baseline. It does **not** implement tenant_id, RLS or server-side tenant authorization.

### Production blockers remain

No fresh Supabase install, executable data-plane tenant migration, secure first-admin/authentication replacement, cross-tenant database/Storage/Realtime/Edge Function tests, full legacy-call migration, browser E2E, restore drill, or fresh-account installation has been certified. Shared and hybrid remain blocked; dedicated mode is not production-ready until its clean database and browser acceptance gates pass. This artifact remains a development transfer snapshot only.


## Verified CI and transfer snapshot — 2026-12-08

- Latest full GitHub Actions regression workflow: **51/51 tests passed, 0 failed**.
  - Workflow run: `47919693919`
  - Commit: `deeede1274e7f35159c1fa83cdd83626cdc5102a`
- Latest transfer-bundle workflow: **success**.
  - Workflow run: `47919693820`
  - Artifact: `master-school-transfer-snapshot` (artifact ID `16104618545`)
  - Archive contains 56 files; ZIP integrity check passed.
  - SHA-256: `5852001f61a7c587b3b452aee4d6c770b589365f1e8bf99ebf6df04e3b53e351`
  - Artifact expiry: 2026-12-21 21:09 UTC.
- The CI package scan and fail-closed preflight steps passed. Dedicated synthetic-school provisioning passes the current static release preflight. Shared and hybrid modes remain intentionally blocked pending real server-enforced tenant isolation.
- The downloaded ZIP is still explicitly marked **DEVELOPMENT TRANSFER SNAPSHOT — NOT A PRODUCTION RELEASE**. No SQL was applied to the live school-one Supabase project; no production deployment or main-branch change was made.
- These checks do not replace fresh-project database installation, security review, browser E2E, restore drills, or verification using the user's separate GitHub/Supabase organization.



## Provider transport bridge — 2026-12-08

- Added a bootstrap-installed fetch router in `runtime/backend-provider-runtime.js`. String/URL-based requests to the configured backend origin under `/rest/v1/`, `/storage/v1/` and `/functions/v1/` now dispatch through the registered provider adapter.
- The router is installed from the validated school-config activation path, before the main app and parent portal initialize their clients.
- Non-backend origins continue through native fetch. Auth and unknown backend paths remain on native fetch. `Request` object inputs are intentionally left on native fetch until their streaming bodies and inherited request options can be safely adapted.
- Added regression coverage for REST/Storage/Functions routing, query strings, preservation of unrelated-origin fetches, router idempotency, cross-school rebinding rejection and bootstrap wiring.
- GitHub Actions run **47920319486** passed: **54 passed, 0 failed**. Transfer workflow **47920319180** passed all tests, synthetic configuration/preflight, bundle security scan and artifact upload.
- Artifact ID: `16104906448`; ZIP: `Dastyar-Master-Transfer-2026-12-08-r10.zip`; 56 files; SHA-256 `695fea38bec7eccda6a8dd94ab4e6c2df022a9ebdbbf0dd7b83406b6f54b2a87`. ZIP integrity, internal checksums and all 54 tests were independently verified after download.

### Remaining provider-portability limits

This is a transport bridge, not full backend portability. The configuration schema still enables only Supabase; Supabase Auth and unsupported endpoint families remain provider-specific; Request-object fetches are not routed; and the full application must still be exercised in browsers before this bridge can be considered behaviorally safe. Do not claim that a second database provider is production-ready.


## Disposable PostgreSQL control-plane smoke test — 2026-12-08

- Added a CI-only PostgreSQL 16 service to the transfer workflow. It is an ephemeral GitHub Actions container and is not connected to any school or production Supabase project.
- The workflow applies `database/control-plane-schema.sql` twice to verify repeatable installation, then asserts that all **13 control-plane tables** exist and have RLS enabled.
- It also verifies that `anon` and `authenticated` have no control-plane schema/table access, while the trusted `service_role` has the expected schema/table grants and BYPASSRLS property.
- The corrected workflow run **47921039891** completed successfully on commit `9e4a307821b6b40e5e67439ee194bc48a39a8069`. The control-plane SQL install, idempotency, RLS and role-privilege checks all passed.
- The same workflow reran the 54-test JavaScript suite, generated synthetic school configuration/PWA metadata, passed the release preflight and bundle scan, and uploaded artifact ID `16104603322`.
- Downloaded ZIP: `Dastyar-Master-Transfer-2026-12-08-r12.zip`; **57 files**; ZIP integrity and every internal checksum passed; SHA-256 `d7fa107479b0b28b99562b6fad16afe9ded423d5bb9118f581b06d64eccba38d`.

### Scope boundary

This smoke test validates only the private platform control-plane schema on vanilla PostgreSQL 16. It does **not** install or validate the 30-table school data-plane baseline, Supabase Auth/Storage/Realtime/Edge Functions, school tenant isolation, browser workflows, or disaster recovery. Those release gates remain open.


## School data-plane schema smoke test — 2026-12-08

- Added a second disposable PostgreSQL 16 database to the transfer workflow with minimal `auth` and `storage` platform stubs. This is a schema-compatibility smoke test, not a substitute for a real Supabase project.
- The first clean install exposed two foreign-key ordering defects in `schema-baseline.sql`: the primary keys for `sa_homework_tasks` and `sa_shared_inbox_tokens` were declared after dependent foreign keys. Both statements were moved before their dependent references.
- The corrected run installed the school baseline successfully and verified **30 school tables, 30 tables with RLS enabled, 3 storage bucket definitions, and zero seeded student, user or class records**.
- The same workflow also installed the 13-table private control-plane schema twice and checked its role grants/RLS; ran all 54 JavaScript tests; generated synthetic school/PWA metadata; passed preflight and the artifact secret/production-identifier scan.
- Transfer workflow **47922046666** completed successfully on commit `aba4880d68150ef4b69fbd6f3a4413ab1f68b9ae`.
- Artifact ID: `16105850968`; ZIP: `Dastyar-Master-Transfer-2026-12-08-r13.zip`; **57 files**; ZIP integrity and all internal checksums passed; all **54 tests** passed again after download; SHA-256 `74749e0b402031bddb900b4f84c7e7744887a89500b15832a529fd1f09f068ca`.

### Important security and platform caveat

The PostgreSQL baseline test uses minimal mock `auth` and `storage` schemas only to validate DDL ordering and schema compatibility. It does not certify Supabase Auth, Storage, Realtime, cron, Edge Functions, real grants, or tenant isolation. The baseline still contains legacy broad permissive policies and the custom `sa_users` password model identified in `SECURITY-REVIEW.md`; a successful schema install is not security approval and does not make the product deployable.


## Foreign-key ordering regression guard — 2026-12-08

- Added a static regression test that checks every foreign key between school-baseline tables has a matching primary/unique key declared earlier in the baseline. This protects the two dependency-order defects found by the disposable PostgreSQL install test.
- Latest regression workflow on commit `77d4a0a3e665ccd7793b00b5ab5e2bbe55a5c632`: **55 passed, 0 failed**.
- Latest transfer workflow **47922396751** completed successfully. It passed the control-plane PostgreSQL 16 smoke test, the 30-table school-baseline smoke test with minimal platform stubs, generated configuration/preflight, and the secret/production-identifier scan.
- Artifact ID: `16104288891`; ZIP: `Dastyar-Master-Transfer-2026-12-08-r14.zip`; **57 files**; all 55 tests passed again after download; ZIP and internal checksum verification passed; SHA-256 `a5f14470e7ea0ebb4fba7f3d4ea108619596ab904e844bc8aae63c560e634a62`.

This is still not a fresh Supabase project installation or a production security certification. The school schema smoke test uses minimal mock platform schemas; real Supabase Auth/Storage/Realtime/Edge Function behavior, security policy review, tenant isolation, browser E2E and disaster recovery remain open.


## Latest verified transfer snapshot — 2026-12-08 (r15)

- Source branch: `master-package-work`; source commit: `3dbaef5c7d8f3cd5027edd6708cc1276a8101a5d`.
- Regression workflow **47925893029** completed successfully. Transfer workflow **47925897505** completed successfully; all package steps passed, including the complete regression suite, disposable PostgreSQL 16 smoke tests for the control-plane and school baseline, synthetic configuration/preflight, allow-list assembly, secret/production-identifier scan and artifact upload.
- Artifact ID: `16107341616`; ZIP: `Dastyar-Master-Transfer-2026-12-08-r15.zip`; **58 files**; archive integrity passed; SHA-256: `82ff35cbc63f419e9b89a321ae7b1bcbbe554c84a8a012b9a14f8cbe448c4169`.
- The school baseline smoke test is against minimal PostgreSQL platform stubs, not a real Supabase project. Successful schema installation is not security approval.

### Still open — do not represent this snapshot as a finished product

The executable school data-plane tenant isolation and cross-tenant denial policies, secure replacement for the legacy plaintext `sa_users.password` authentication, trusted first-admin/teacher provisioning, full migration of remaining direct backend calls, Supabase Auth/Storage/Realtime/Edge Function validation, real browser/PWA/offline acceptance, backup/restore and year-rollover drills, and fresh-account installation have not been completed or certified. Shared and hybrid modes remain blocked by fail-closed preflight. No live school-one branch or Supabase project was changed.


## Bulk student import class-safety correction — 2026-12-08

- Fixed a concrete onboarding/data-integrity defect in the bulk text importer: it previously auto-selected the first class in the class list and could silently file students into the wrong class when the manager had not chosen a default.
- The importer now keeps the default class selector empty, accepts an explicitly named class in each row, and otherwise requires the manager to deliberately choose the default class. It no longer falls back to the first class by array order.
- Added regression coverage in `master-package/tests/bulk-import-class-safety.test.mjs`.
- This is a targeted import-safety fix only; it does not complete multi-class teacher assignment, secure account provisioning, or the end-to-end onboarding wizard.


## پیشرفت جدید — پیش‌نمایش امن ورود گروهی معلمان

- هستهٔ مستقل `runtime/teacher-import-preview.js` به شاخهٔ `master-package-work` افزوده شد.
- این هسته عنوان ستون‌های فارسی/انگلیسی را نگاشت می‌کند، کلاس‌ها را فقط با شناسه/نام/کد دقیق تطبیق می‌دهد، ردیف‌های ناقص و کلاس ناشناخته را علامت‌گذاری می‌کند و تکراری‌های احتمالی را گزارش می‌دهد.
- هر ستون حاوی رمز، گذرواژه، secret یا token در صورت داشتن مقدار، باعث رد ردیف می‌شود.
- این مرحله فقط پیش‌نمایش است: فایل XLSX هنوز توسط این ماژول خوانده نمی‌شود، UI متصل نیست، هیچ حسابی ساخته نمی‌شود و هیچ داده‌ای در سرور ذخیره نمی‌شود.
- فایل آزمون `tests/teacher-import-preview.test.mjs` افزوده شد. با این حال برای commitهای جدید هنوز نتیجهٔ GitHub Actions یا وضعیت check از اتصال GitHub برنگشته است؛ بنابراین آزمون‌های جدید را **سبز/تأییدشده اعلام نمی‌کنیم** تا اجرای واقعی آن‌ها مشاهده شود.
- commitهای این مرحله:
  - `5a1b208ef6e7b8bd5c3e2abe62a7e297d8159d05` — موتور پیش‌نمایش.
  - `1c322c18813a28eef8001b3d3ffb73e856ca024a` — آزمون‌های اولیه.
  - `2e88c652337101c53e265c838fbd4d224755ab6e` — اصلاح assertionهای مستقل از realm.
  - `06aeb2496d312136a637bd35a1426528d69e1340` — ثبت دامنه و محدودیت‌ها در نیازمندی راه‌اندازی.

این تغییرات روی شاخهٔ کاری‌اند و هیچ تغییری روی `main` یا Supabase زندهٔ مدرسه اول انجام نشده است.


## تکمیل مرحلهٔ پیش‌نمایش ورود گروهی معلمان در پنل مدیر

- کارت «پیش‌نمایش ورود گروهی معلمان از Excel» به صفحهٔ مدیریت معلمان اضافه شد و فقط برای نقش مدیر/مدیر مدرسه و هنگام باز بودن همان صفحه نمایش داده می‌شود.
- فایل‌های XLSX/XLS/CSV تا سقف ۱۰ مگابایت در مرورگر و روی همان دستگاه خوانده می‌شوند؛ فقط برگهٔ اول بررسی می‌شود.
- خروجی پیش‌نمایش شامل شمار ردیف‌ها، آمادهٔ بررسی، نیازمند بررسی، تکراری احتمالی و نامعتبر است؛ کلاس‌های تطبیق‌یافته با عنوان نمایشی کلاس نشان داده می‌شوند.
- متن‌های کنترل‌شده از فایل پیش از نمایش HTML escape می‌شوند.
- پل ارتباطی فقط‌خواندنی برای دسترسی به متغیرهای lexical برنامه افزوده شد؛ هیچ endpoint، درخواست شبکه، عملیات دیتابیس، ایجاد حساب یا ذخیره‌سازی در این مسیر وجود ندارد.
- آزمون‌های منطقی محلی روی کد دقیق مخزن: ۱۰ سناریوی نگاشت فارسی/انگلیسی، رد ستون رمز، کلاس خالی/ناشناخته، تشخیص تکراری، ورودی نامعتبر، نمایش خلاصه و escape کردن HTML همگی موفق بودند. این اجرای دستی در محیط V8 است و **جایگزین اجرای کامل Node test suite یا آزمون مرورگر واقعی نیست**.
- فایل‌های جدید: `runtime/teacher-import-preview.js`, `runtime/teacher-import-ui.js`, `tests/teacher-import-preview.test.mjs`, `tests/teacher-import-ui.test.mjs`.
- محدودیت‌های باقی‌مانده: فقط برگهٔ اول، عدم تشخیص/انتخاب برگه، عدم اتصال به فرایند دعوت/ایجاد حساب، عدم ذخیره و عدم sync؛ احراز هویت امن و API مورد اعتماد سرور همچنان پیش‌نیاز است.
- همهٔ تغییرات فقط روی شاخهٔ `master-package-work` انجام شده‌اند؛ نسخهٔ زندهٔ مدرسهٔ اول و Supabase آن تغییر نکرده‌اند.


## Regression-test parser correction — 2026-12-08

- A review found that the foreign-key ordering test used over-escaped regular expressions. The test could therefore discover zero tables/keys and silently skip the intended relationship checks.
- Corrected the SQL parsers to match actual DDL tokens and added a hard assertion that at least one foreign key must be discovered; an empty parse can no longer count as a pass.
- Replayed the corrected parser logic against the current committed school schema baseline: **30 tables, 42 primary/unique key declarations, 5 foreign-key declarations, 0 unresolved in-baseline referenced keys**.
- The fix is committed on `master-package-work`: `bde73b0870c3e18f30307a961560ce24939fce19`.
- GitHub Actions results for this exact commit have not yet been returned. The parser-level structural scan above is a direct check of the committed schema text, not a substitute for the complete CI suite or PostgreSQL installation.
- No production branch, live school database, or school data was changed.
