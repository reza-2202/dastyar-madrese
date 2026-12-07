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

## Current verification snapshot — 2026-12-07

- A local isolated Node.js run of the school-configuration runtime suite passed **12/12** tests.
- A local isolated Node.js run of the new backend-provider adapter suite passed **4/4** tests; it covers client construction, REST URL/header behavior, rejection of absolute/traversal paths, and unknown providers.
- The school-config generator passed `node --check`; a synthetic dedicated-school configuration was generated and parsed successfully; a secret-key input was rejected.
- An earlier full GitHub Actions run reported 24/25 tests passing. The one failure was a test assertion that expected whitespace around a minified JavaScript assignment; the assertion was corrected to allow optional whitespace.
- A new GitHub Actions run for the latest handoff update is pending. Do not mark the complete regression suite as passed until that run finishes successfully.
- The control-plane SQL has not been executed against PostgreSQL/Supabase; its static test is not a substitute for a fresh-project install and advisor review.

- A separate read-only source audit pass on the current working branch passed **10/10** checks for script load order, adapter wiring in both pages, deployment-mode agreement, control-plane tenant-consistent references, and absence of the school-one production endpoint from the two HTML entry points.
- GitHub Actions attempts seen during this session were cancelled before a completed full-suite result. The full repository regression suite is therefore still **not certified green**; use the workflow's manual `workflow_dispatch` after the branch has settled.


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
