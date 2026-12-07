# MASTER-SCHOOL-3MODE-HA-2026 — فایل واحد انتقال و اجرای پروژه مادر

> این فایل، دستور اصلی و مرجع واحد برای هوش مصنوعیِ حساب دوم است. آن را کامل بخوان و سپس کار را مرحله‌به‌مرحله اجرا کن. هدف، صرفاً توضیح معماری نیست؛ باید کد، فایل‌های استقرار، مهاجرت‌های پایگاه داده، CI/CD، تنظیمات سه گره سروری، مستندات و بسته قابل تحویل را بسازی و با تست واقعی اعتبارسنجی کنی.

## 0) هویت و مقصد کار

- شناسه ثابت پروژه: `MASTER-SCHOOL-3MODE-HA-2026`
- محصول: «دستیار مدرسه و معلم» — نسخه مادر چندمدرسه‌ای، چندشیوه‌ای و آماده توسعه تجاری.
- مخزن مرجع فعلی برای مطالعه/audit: `reza-2202/dastyar-madrese`
- شاخه کاری موجود: `master-package-work`
- فایل برنامه فعلی: `index.html`
- راهنمای قبلی: `master-package/AI-HANDOFF-INSTRUCTIONS.md`
- معماری: `master-package/architecture/MASTER-PRODUCT-ARCHITECTURE.md`
- نقشه راه: `master-package/IMPLEMENTATION-ROADMAP.md`
- ممیزی امنیت: `master-package/SECURITY-REVIEW.md`
- ممیزی منبع: `master-package/SOURCE-AUDIT-2026-12-07.md`
- فهرست وابستگی‌ها: `master-package/SOURCE-COUPLING-INVENTORY-2026-12-07.md`
- قرارداد تنظیمات و provider: `master-package/architecture/CONFIG-AND-PROVIDER-CONTRACT.md`

در شروع، همین فایل و تمام فایل‌های بالا را از شاخه کاری بخوان. سپس تمام سورس واقعی را بررسی کن؛ به این خلاصه به‌تنهایی اکتفا نکن.

## 1) مأموریت نهایی

نسخه مادر باید تمام امکانات و رفتارهای برنامه فعلی را حفظ کند و به محصولی تبدیل شود که بتواند برای مدرسه‌های متعدد نصب، پیکربندی، به‌روزرسانی، پشتیبان‌گیری و پشتیبانی شود. خروجی نهایی باید شامل سورس تمیز و قابل انتقال، پایگاه داده قابل نصب، تنظیمات نمونه، فایل‌های GitHub Actions، فایل‌های زیرساخت سرورها، تست‌ها، راهنمای نصب و یک دستورالعمل کوتاه برای ساخت مدرسه جدید باشد.

### سه شیوه استقرار باید از روز اول پشتیبانی شوند

1. **استقرار اختصاصی برای هر مدرسه (Dedicated):** هر مدرسه مخزن/استقرار و پروژه پایگاه داده مستقل خود را داشته باشد؛ شناسه مدرسه ثابت و غیرقابل تغییر باشد.
2. **استقرار مرکزی اشتراکی (Shared SaaS):** چند مدرسه روی یک سامانه مرکزی با جداسازی سخت‌گیرانه tenant، اشتراک ماهانه/سالانه و مدیریت مرکزی فعالیت کنند.
3. **استقرار مرکزی با پایگاه داده اختصاصی (Hybrid / Dedicated Data Plane):** مدرسه از پنل و برنامه مرکزی استفاده کند ولی پایگاه داده/فضای ذخیره‌سازی اختصاصی داشته باشد.

این سه حالت باید با یک کد پایه و پروفایل پیکربندی جداگانه اجرا شوند؛ نه سه نسخه مستقل و ناسازگار از برنامه.

## 2) معماری سه‌گره‌ای و پشتیبانی از سرور پشتیبان

زیرساخت باید برای حداقل سه گره محاسباتی/سروری قابل گسترش باشد. نام‌ها و نقش‌های پیشنهادی:

- **Node A — Primary App:** گره اصلی اجرای برنامه و API.
- **Node B — Secondary App:** گره دوم برای توزیع بار یا آماده‌به‌کار؛ در صورت امکان پشت load balancer.
- **Node C — Warm Standby / DR:** گره آماده‌به‌کار در محل/منطقه مستقل برای بازیابی سرویس و عملیات بحران.

الزامات:
- برنامه روی گره‌ها تا حد امکان stateless باشد؛ نشست، صف و داده پایدار فقط در سرویس‌های پایدار و مشترک/مدیریت‌شده ذخیره شود.
- health check، readiness/liveness، مانیتورینگ، لاگ ساختاریافته، هشدار خطا و runbook خرابی طراحی شود.
- امکان اضافه/حذف application node بدون تغییر داده مدرسه وجود داشته باشد.
- تنظیمات، secrets و نسخه انتشار بین گره‌ها هماهنگ و قابل ممیزی باشد.
- backup مستقل و رمزگذاری‌شده در مقصدی جدا از گره‌های A/B/C نگهداری شود؛ backup نباید تنها روی همان سروری باشد که از آن پشتیبان می‌گیریم.
- سناریوی از دسترس خارج شدن A، خرابی B، از دست رفتن منطقه اصلی، خرابی دیتابیس، بازیابی فایل‌ها و بازگشت به سرویس تمرین شود.
- برای هر عملیات failover، جلوگیری از split-brain، fencing، جلوگیری از دو نویسنده هم‌زمان، کنترل نسخه داده و ثبت audit لازم است.
- **ممنوع:** ادعای failover خودکار دیتابیس یا multi-writer صرفاً با داشتن سه سرور. ابتدا از warm standby + backup/restore کنترل‌شده استفاده کن. فقط وقتی replication واقعی، fencing، conflict resolution و آزمون قطع/وصل موفق شد، failover خودکار را پیشنهاد بده.
- دیتابیس نباید سه نویسنده مستقل داشته باشد. انتخاب روش replication باید تابع قابلیت واقعی ارائه‌دهنده دیتابیس باشد.
- برای شروع، RPO/RTO را به‌عنوان هدف پیشنهادی (نه تضمین) تعریف کن؛ گزینه محافظه‌کارانه اولیه مثلاً RPO حداکثر 24 ساعت و RTO حداکثر 4 ساعت است، سپس با قابلیت واقعی backup/PITR و هزینه اصلاح و برای تأیید مالک ارائه کن.
- از سه گره رایگان/کم‌هزینه شروع کن فقط اگر واقعاً در دسترس باشند؛ هیچ سرویس پولی، دامنه، load balancer یا منابع دائمی را بدون تأیید مالک ایجاد نکن. ابتدا طرح هزینه ماهانه و گزینه‌های کم‌هزینه/رایگان را گزارش کن.

## 3) ارائه‌دهنده‌ها و انتخاب فناوری

- Supabase اولین backend هدف است، اما کد باید provider-agnostic باشد و از طریق adapter قابل تعویض به ارائه‌دهنده دیگر (از جمله PostgreSQL سازگار) مهاجرت کند.
- برای compute، load balancing، object storage، monitoring و backup یک ماتریس مقایسه‌ای از گزینه‌های واقعی تهیه کن. انتخاب نهایی را با توجه به دسترسی حساب دوم، محدودیت منطقه‌ای، پلن رایگان، هزینه خروجی/egress، قابلیت backup و امکان استقرار در منطقه دوم انجام بده.
- هیچ نام ارائه‌دهنده یا قابلیت را بدون بررسی مستندات فعلی قطعی فرض نکن.
- گزینه‌های Cloudflare/VPS/سرویس‌های مدیریت‌شده را می‌توان بررسی کرد، اما از ایجاد منابع یا فعال کردن طرح پولی بدون تأیید صریح خودداری کن.
- برنامه مدرسه با پروژه تجاری «دستیار هوشمند آزمون و یادگیری» کاملاً جدا بماند؛ مخزن، سازمان Supabase، secrets، storage و billing آن‌ها هرگز ترکیب نشود.

## 4) حساب‌ها، دسترسی‌ها و وضعیت فعلی

حساب فعلی ChatGPT به منابع زیر دسترسی داشته است:
- GitHub: فقط مخزن `reza-2202/dastyar-madrese` دیده شده است.
- Supabase organization قابل مشاهده: `dastyar-moallem-school` با شناسه `kvwblpvwjpjcxiibxtpx`.
- پروژه Supabase مدرسه اول: ref `ulaxykeiusmihfvuxnxy`، منطقه `ap-southeast-1`.

این منابع متعلق به مدرسه اول و محیط واقعی‌اند؛ **به هیچ عنوان برای نصب آزمایشی، مهاجرت، پاک‌سازی، تست یا استقرار نسخه مادر استفاده نکن.**

مالک یک حساب GitHub و سازمان Supabase جداگانه در ایمیل دوم ساخته است و می‌خواهد استقرار جدید در همان حساب‌های جدید انجام شود. اتصال حساب دوم ChatGPT به این منابع، مستقل از حساب فعلی است. در حساب دوم:
1. ابتدا اتصال GitHub و Supabase را بررسی کن.
2. فهرست repositoryها، organizationها و projectها را بخوان و دسترسی واقعی را تأیید کن.
3. مخزن جدید و مستقل برای نسخه مادر بساز (نام پیشنهادی: `dastyar-school-master`)؛ پیش از ساخت، وجود نام را بررسی کن.
4. در سازمان Supabase جدید، یک پروژه آزمایشی disposable برای migration/test و سپس پروژه production جداگانه بساز؛ نام پیشنهادی‌ها را با مالک هماهنگ کن.
5. اگر دعوت/دسترسی لازم است، فقط نام کاربری یا ایمیل موردنیاز را توضیح بده؛ هرگز رمز عبور، recovery code یا private key نخواه.
6. هیچ اتصال قدیمی را حذف یا جایگزین نکن. از مالک نخواه حساب قبلی را disconnect کند.
7. اگر حساب دوم هنوز دسترسی ندارد، کار را روی فایل‌ها و کدهای قابل آماده‌سازی ادامه بده و فقط همان اقدام دسترسی ضروری را از مالک درخواست کن.

## 5) ساختار GitHub مورد انتظار

در مخزن مادر ساختاری تمیز و مستند بساز (نام‌ها قابل بهبودند، اما نقش‌ها باید حفظ شوند):

```text
/
  app/                         # برنامه refactor شده و همه امکانات
  parents/                     # پورتال والدین
  packages/
    core/                      # school identity, tenancy, domain logic
    backend-adapters/          # Supabase adapter و قرارداد provider
    storage-adapters/          # local, remote, object storage
    sync-engine/               # offline-first sync
  config/
    school-config.schema.json
    profiles/
      dedicated.example.json
      shared-saas.example.json
      hybrid.example.json
  database/
    migrations/
    seeds/
    policies/
    functions/
    backup-restore/
  infra/
    topology/
    node-a-primary/
    node-b-secondary/
    node-c-warm-standby/
    load-balancer/
    monitoring/
    backup/
    disaster-recovery/
  .github/
    workflows/
      validate.yml
      build.yml
      deploy-staging.yml
      deploy-production.yml
      backup-dr-drill.yml
  tests/
    unit/
    integration/
    tenancy-isolation/
    offline-sync/
    e2e/
  docs/
    architecture/
    operations/
    security/
    school-onboarding/
    migration/
  .env.example                # فقط نام متغیرها، بدون مقدار محرمانه
  README.md
  CHANGELOG.md
```

GitHub Actions باید:
- روی pull request تست، lint، type/static checks، secret scan و build انجام دهد.
- artifact نسخه‌دار بسازد و checksum منتشر کند.
- staging را جدا از production نگه دارد.
- production deploy فقط از شاخه/tag مجاز و با تأیید انسانی اجرا شود.
- backup و restore drill را جداگانه و قابل مشاهده اجرا کند.
- از concurrency برای جلوگیری از deploy هم‌زمان استفاده کند.
- هیچ secret را در log چاپ نکند.
- هرگز workflow خودکار را به Supabase مدرسه اول یا مخزن `main` فعلی وصل نکند.
- به محدودیت پلن GitHub توجه کند: قابلیت environment secrets و approval در مخزن خصوصی ممکن است تابع پلن باشد؛ قبل از اتکا به آن، پلن واقعی را بررسی کن. اگر محدودیت وجود داشت، راه امن جایگزین را مستند کن و مخزن را صرفاً برای دور زدن محدودیت عمومی نکن.

## 6) Supabase و پایگاه داده

### اصول پایه
- Dedicated: یک project مستقل برای هر مدرسه.
- Shared SaaS: tenant_id ثابت در تمام داده‌های مدرسه، سیاست RLS سخت‌گیرانه و آزمون منفی cross-tenant.
- Hybrid: control plane مرکزی و data plane اختصاصی برای tenantهای انتخاب‌شده.
- tenant_id نباید صرفاً از ورودی مرورگر پذیرفته شود؛ باید از عضویت/هویت معتبر سمت سرور استخراج و اعتبارسنجی شود.
- تمام جدول‌های exposed باید RLS فعال و policy دقیق داشته باشند.
- storage path/bucket باید tenant-scoped باشد و دسترسی مستقیم به فایل مدرسه دیگر ممکن نباشد.
- secrets سمت سرور بمانند؛ service_role و secret key هرگز در HTML، JavaScript عمومی، فایل نمونه، artifact یا Git قرار نگیرند.
- کلید publishable/anon فقط با محدودیت RLS و سیاست درست در client قابل استفاده است.
- هر تابع SECURITY DEFINER، view، trigger و Edge Function جداگانه بررسی امنیتی شود.
- مهاجرت‌ها versioned، idempotent تا حد امکان، قابل اجرا در محیط آزمایشی و دارای rollback/restore strategy باشند.
- قبل و بعد از هر migration schema diff، advisor/security check و query verification اجرا شود.
- از schema baseline موجود فقط پس از تطبیق با ساختار واقعی و آزمایش روی پروژه disposable استفاده کن؛ آن را کورکورانه روی پروژه جدید یا production اجرا نکن.
- تاریخچه migration فعلی ناقص‌تر از تاریخچه زنده است؛ پیش از clean install اختلاف‌ها را حل و baseline تمیز تولید کن.

### اشتراک و مجوز استفاده
- subscription stateها: trial, active, past_due, grace, suspended, cancelled, expired.
- entitlement باید سمت سرور امضا/اعتبارسنجی شود؛ مرورگر منبع حقیقت اشتراک نیست.
- grace period و offline grace داشته باشد.
- پایان اشتراک هرگز نباید باعث حذف، رمزگذاری یا نابودی اطلاعات آموزشی شود.
- مدرسه باید امکان export/backup و دریافت اطلاعات خود را داشته باشد.
- billing provider از طریق adapter باشد؛ ارائه‌دهنده پرداخت انتخاب نشده و نباید بدون اجازه مالک فعال شود.
- برای ماهانه/سالانه، پلن‌ها، محدودیت‌ها، صورتحساب و رویدادهای audit طراحی شود؛ تراکنش واقعی و پرداخت فقط پس از تأیید مالک.

## 7) الزامات حیاتی حفظ برنامه فعلی

تمام قابلیت‌های موجود باید حفظ شوند؛ پیش از refactor یک inventory قابل تست تهیه کن و برای هر قابلیت regression test بنویس. هیچ قابلیت را به‌دلیل سختی مهاجرت حذف نکن.

موارد مهمی که صریحاً باید در تست‌ها دیده شوند:
- پنل مدیر و معلم، ورود، نقش‌ها، کلاس‌ها و امور دانش‌آموزی.
- حضور و غیاب، پرسش و پاسخ، آزمون، انضباط، تکلیف، بازخورد، تشویقی، کارنامه و ارزشیابی ماهانه.
- سازگاری و به‌روزرسانی متقابل داده‌ها و محاسبات؛ تغییر یا حذف ثبت باید در همه گزارش‌ها/میانگین‌ها منعکس شود.
- گزارش تفصیلی ارزشیابی و آماده‌سازی چاپ A4 بدون خالی شدن محتوا یا بریده شدن متن.
- داشبورد و کارت‌های آماری؛ بروزرسانی پس از ثبت/حذف و پس از اتصال مجدد.
- یادآوری تولد فقط یک بار در روز و بدون تکرار غیرضروری.
- تقدیرنامه‌ها، فونت/قالب‌های فارسی و نستعلیق، فایل‌های Word/Excel و چاپ.
- جستجوی دانش‌آموز/معلم در محل مجاز و عدم نمایش ابزارهای مدیریتی غیرمجاز در پنل معلم.
- پورتال والدین و لینک/بسته قابل ارسال در گروه کلاسی.
- نصب PWA، آیکون، manifest، scope و service worker برای چند مدرسه بدون تداخل cache.
- آفلاین بودن و sync پس از reconnect بدون نیاز به logout/login.
- فایل‌های پیوست، عکس‌ها، اسناد و آرشیو.

### داده‌های ثابت و roster
در برنامه قدیمی حدود 12 آرایه فهرست کلاس و حدود 234 رکورد دانش‌آموز hardcode شده است. این داده‌ها نباید به نسخه مادر یا repo عمومی منتقل شوند. اگر آرایه‌ها برای ورود گروهی یک‌کلیکی استفاده می‌شوند، رفتار bulk-import را با قالب خالی/نمونه بدون اطلاعات واقعی حفظ کن. منطق reconciliation نباید دانش‌آموزانی را که در roster ثابت نیستند حذف کند.

## 8) Offline-first و کاهش egress

- local cache first؛ خواندن از سرور فقط در اولین دریافت/تغییر لازم.
- ارسال delta فقط برای داده‌های جدید/تغییرکرده؛ از full-table fetch و polling بی‌دلیل خودداری کن.
- batch، retry با backoff، idempotency key و tombstone داشته باش.
- اگر رکوردی در حالت آفلاین ساخته و پیش از sync حذف شد، آن را از local DB حذف کن و create+delete بی‌فایده در queue باقی نگذار.
- حذف رکورد sync‌شده باید tombstone/delete درست داشته باشد.
- reconnect باید sync را اجرا و داشبورد را به‌روزرسانی کند، بدون خروج از پنل.
- تصاویر و داده‌های ثابت دانش‌آموز تا زمان تغییر cache شوند.
- شاخص‌های داشبورد تا حد ممکن از داده محلی محاسبه شوند.
- بررسی اتصال و GETهای تکراری حذف شوند.
- صف sync در IndexedDB مقاوم، نسخه‌دار و قابل بازیابی باشد.
- برای هر عملیات sync، گزارش اندازه درخواست/پاسخ و برآورد egress ارائه شود؛ کاهش مصرف را بدون اندازه‌گیری ادعا نکن.

## 9) پورتال والدین و بسته کم‌مصرف

سه روش باید قابل انتخاب و توسعه باشند:
1. روش آنلاین فعلی با Supabase.
2. بسته رمزگذاری‌شده و قابل import با لینک کوتاه برای ارسال در گروه کلاسی؛ والد یک بار بسته سال تحصیلی تا ماه تولید را دریافت/import کند و مشاهده‌های بعدی از cache محلی باشد، بدون درخواست مکرر به Supabase.
3. امکان افزودن provider/ذخیره‌ساز جایگزین در آینده، بدون وابستگی به یک برند.

الزامات:
- بسته شامل اطلاعات سال تحصیلی از ابتدای سال تا تاریخ تولید باشد، نه صرفاً ماه جاری.
- دسترسی والد به اطلاعات فرزند با روش‌های ورود مجاز و موجود سازگار باشد.
- تولید بسته در صورت دسترسی به داده محلی مدیر/معلم حتی در اختلال سرور ممکن باشد؛ وضعیت تازگی داده در خروجی نمایش داده شود.
- فایل نباید به‌صورت عمومی قابل خواندن باشد؛ رمزنگاری و کنترل دسترسی/انقضا درست طراحی شود.
- تجربه والد باید ساده باشد و نیاز به مدیریت دستی فایل‌ها تا حد امکان کم شود.
- داده والد/دانش‌آموز در URL، query string یا log افشا نشود.

## 10) پشتیبان‌گیری، بازیابی و تغییر سال تحصیلی

- پشتیبان کامل و سازگار از تمام داده‌های مدرسه: هویت مدرسه، کلاس‌ها، دانش‌آموزان، معلمان، ثبت‌ها، حضور و غیاب، ارزشیابی، اسناد، تنظیمات و metadata لازم.
- عملیات backup سنگین در حالت عادی مدیرمحور باشد تا بار بی‌دلیل روی سرور ایجاد نکند.
- نسخه پشتیبان رمزگذاری، checksum، timestamp، schema version و school_id داشته باشد.
- restore ابتدا در محیط جداگانه آزمایش شود و سپس با تأیید مدیر/مالک به مقصد مجاز اعمال شود.
- restore نباید داده موجود را بی‌هشدار overwrite کند.
- rollover سال تحصیلی باید قابل پیش‌نمایش و قابل ویرایش باشد: ارتقای کلاس‌ها (مثلاً اول به دوم)، نگه‌داشتن/انتقال دانش‌آموز، انتقال/تغییر معلم، آرشیو سال قبل و ثبت سال جدید.
- قبل از rollover یک backup خودکار و امکان بازگشت وجود داشته باشد.
- تست restore واقعی و drill دوره‌ای جزو معیار release باشد.

## 11) جداسازی کامل داده و مرورگر

- school_id/tenant_id ثابت، یکتا و مستقل از نام مدرسه.
- جداسازی در database، RLS، storage، API، cache، IndexedDB، localStorage، sync queue، PWA cache و export/import.
- prefix همه localStorage/IndexedDB/cacheها باید school-scoped و deployment-scoped باشد.
- GitHub Pages چند repo زیر یک owner روی origin مشترک `owner.github.io` هستند؛ scope و نام cache service worker باید یکتا و بدون پاک‌کردن cache مدرسه دیگر باشد.
- service worker هنگام activation فقط cacheهای متعلق به همان deployment را مدیریت کند.
- manifest، start_url، scope، icons، theme و app title از school config تولید شوند.
- پاک‌سازی cache نباید DB یا داده محلی مدرسه دیگر را حذف کند.
- مهاجرت نسخه محلی باید با backup و schema version همراه باشد.

## 12) امنیت و حریم خصوصی

- داده واقعی دانش‌آموز، معلم، والد، شماره تماس، شناسه‌ها و هر اطلاعات شخصی از repo مادر، demo، test fixture و prompt حذف شود.
- secrets و کلیدها فقط در secret manager محیط مقصد قرار گیرند.
- فایل `.env.example` فقط نام متغیرها را داشته باشد.
- اسکن secret و PII در CI اجرا شود.
- RBAC و least privilege؛ تفکیک مدیر مدرسه، معلم، والد، پشتیبان فنی و مدیر پلتفرم.
- audit log برای عملیات حساس.
- rate limit و محافظت endpointهای عمومی.
- تست‌های tenant isolation با دو مدرسه آزمایشی و تلاش عمدی برای دسترسی cross-tenant.
- همه Edge Functionها و endpointها authentication/authorization دقیق داشته باشند.
- CORS فقط originهای معتبر همان deployment.
- هر vulnerability مهم باید قبل از انتشار رفع یا با ریسک و تصمیم صریح مالک ثبت شود.

## 13) روش اجرا و محدودیت‌های مجاز

1. قبل از هر تغییری، شاخه و commit فعلی را ثبت کن و backup/branch امن بگیر.
2. فقط روی مخزن جدید یا شاخه کاری نسخه مادر کار کن؛ هیچ‌وقت روی `main` زنده مدرسه اول commit/deploy نکن.
3. پروژه Supabase مدرسه اول با ref `ulaxykeiusmihfvuxnxy` فقط منبع ممیزی read-only است؛ هیچ migration، SQL write، function deploy، storage mutation یا تنظیمات در آن اجرا نکن.
4. ابتدا source allowlist و پاک‌سازی PII/secrets را انجام بده؛ کل repo قدیمی را کورکورانه fork یا ZIP نکن.
5. refactor را به فازهای کوچک با commitهای قابل بازگشت تقسیم کن.
6. برای هر تغییر، تست مرتبط اجرا و نتیجه واقعی ثبت کن.
7. ابتدا local/disposable test؛ سپس staging جدید؛ سپس فقط پس از تأیید مالک production جدید.
8. هیچ DNS cutover، انتشار عمومی، پرداخت، ایجاد منابع پولی یا پاک‌سازی منابع را بدون تأیید صریح انجام نده.
9. اگر برای ایجاد پروژه/منابع به تأیید مالک نیاز است، همه فایل‌ها و دستورات آماده را تا همان نقطه بساز و یک فهرست کوتاه از اقدام لازم ارائه کن؛ کار را بی‌دلیل متوقف نکن.
10. هرگز ادعا نکن چیزی ساخته، مستقر، failover یا تست شده مگر نتیجه قابل مشاهده/ثبت داشته باشی.

## 14) مراحل تحویل و معیار پذیرش

### Gate 1 — پاک‌سازی و انتقال امن
- allowlist فایل‌های مجاز؛ حذف داده واقعی و secrets؛ repo جدید؛ تاریخچه و license review.
- CI ابتدایی و تست‌های پایه سبز.

### Gate 2 — school-neutral core
- config schema، immutable school ID، تولید metadata و build برای سه deployment profile.
- حذف hardcode مدرسه اول از frontend، parent portal، functions، manifest و service worker.

### Gate 3 — backend/provider adapters
- Supabase adapter کامل؛ قرارداد provider مستقل؛ storage adapter؛ offline sync پایدار.
- تست یکپارچه و اثبات اینکه provider جایگزین را می‌توان بدون بازنویسی business logic اضافه کرد.

### Gate 4 — database و tenancy
- migrations تمیز؛ RLS و storage policies؛ دو مدرسه آزمایشی؛ تست منفی cross-tenant.
- نصب clean در پروژه disposable و گزارش advisorها.

### Gate 5 — حفظ قابلیت‌ها
- feature inventory و regression/e2e tests؛ سنجش جریان‌های مدیر/معلم/والد و چاپ/آفلاین.
- هیچ قابلیت اصلی حذف نشده باشد.

### Gate 6 — GitHub و سه گره سروری
- workflowهای CI/build/staging/production؛ سه node deployment template؛ health checks؛ load balancing در صورت انتخاب؛ monitoring؛ backup target مستقل.
- failover ابتدا کنترل‌شده و مستند؛ تمرین واقعی node loss و restore.

### Gate 7 — اشتراک و عملیات
- subscription entitlement؛ trial/monthly/yearly؛ grace/offline grace؛ export؛ billing adapter بدون تراکنش واقعی تا زمان تأیید.
- dashboard/operational runbooks، backup schedule و disaster recovery drill.

### Gate 8 — بسته نهایی
خروجی قابل تحویل باید شامل:
- repository مستقل و قابل clone؛
- فایل‌های Supabase migrations/functions/policies و دستور نصب؛
- فایل‌های infra برای Node A/B/C، monitoring، backup و DR؛
- فایل‌های GitHub Actions و فهرست دقیق secrets/variables لازم؛
- سه نمونه school config بدون داده واقعی؛
- راهنمای نصب گام‌به‌گام برای مدرسه جدید؛
- راهنمای ایجاد tenant در حالت SaaS؛
- راهنمای restore و rollover سال تحصیلی؛
- گزارش تست با command، نتیجه و محیط اجرا؛
- فهرست هزینه‌های ماهانه و منابع پولی احتمالی؛
- یک ZIP امن فقط از allowlist تأییدشده و بدون secrets/PII؛
- چک‌لیست اقدامات دستی مالک.

## 15) قالب گزارش به مالک

در پایان هر فاز این موارد را روشن و کوتاه گزارش بده:
- چه فایل‌هایی ساخته/تغییر داده شد؟
- commit و branch کدام است؟
- کدام تست‌ها واقعاً اجرا شدند و نتیجه دقیق چه بود؟
- چه منابعی در GitHub/Supabase/سرورها واقعاً ایجاد شدند؟
- چه چیزی هنوز صرفاً template یا طراحی است؟
- هزینه احتمالی ماهانه چقدر است؟
- کدام اقدام فقط از مالک برمی‌آید؟
- آیا main مدرسه اول و Supabase production دست‌نخورده باقی مانده‌اند؟

## 16) دستور شروع

اکنون:
1. فایل‌های مرجع و کل branch کاری را بخوان و وضعیت commitها را ثبت کن.
2. اتصال‌های GitHub/Supabase حساب دوم را بررسی کن و فقط منابع جدید را شناسایی کن.
3. یک طرح اجرایی کوتاه همراه با نقشه repo، DB، سه node و برآورد هزینه تهیه کن.
4. سپس بدون انتظار برای تأییدهای غیرضروری، تمام کارهای امن و قابل انجام را روی repo جدید/شاخه staging انجام بده.
5. برای هر منبع پولی، تغییر production، DNS یا عملیات برگشت‌ناپذیر توقف کن و تأیید صریح مالک را بگیر.
6. تا رسیدن به معیارهای Gate 1 تا Gate 8 ادامه بده؛ صرف ایجاد مستندات را پایان کار اعلام نکن.

**تعریف پایان کار:** مالک یک بسته واقعی و آزموده‌شده داشته باشد که با وارد کردن تنظیمات محرمانه در محیط مقصد بتواند یک مدرسه جدید را در هر یک از سه شیوه استقرار راه‌اندازی کند، داده مدارس جدا بماند، برنامه آفلاین کار کند، و در خرابی سرویس امکان بازیابی کنترل‌شده وجود داشته باشد.


## 12) Current implementation additions and release status

The working branch now also contains:
- `master-package/tools/generate-school-config.mjs` and `master-package/config/deployment.env.example` for validated, environment-driven school configuration.
- `deployment.mode` in the school configuration contract with `dedicated`, `shared`, and `hybrid`.
- `master-package/database/control-plane-schema.sql` and `CONTROL-PLANE-README.md` for a separate private platform control-plane database.
- `master-package/database/TENANT-ISOLATION-DESIGN.md` covering all 30 application tables and the security/auth prerequisites for shared deployment.
- `master-package/tests/control-plane-schema.test.mjs` and an expanded GitHub Actions regression workflow.

These additions are source-controlled design/runtime assets only. The control-plane SQL has not been applied to any Supabase project. The school application data-plane schema is not yet multi-tenant safe. Do not enable shared/hybrid production traffic until the tenant-isolation migration, secure identity mapping, RLS, Storage, Realtime, RPC, Edge Function and offline queue tests are implemented and pass.

Current release status and blockers are tracked in `master-package/RELEASE-STATUS.md`. A final ZIP must not be produced from the repository root or from an unrestricted GitHub archive. Build only from a reviewed allow-list after secret/data scans and fresh-project tests pass.


### Backend provider boundary — current partial implementation

- Runtime: `master-package/runtime/backend-provider-runtime.js`.
- Tests: `master-package/tests/backend-provider-runtime.test.mjs`.
- The main app now creates its Supabase client through `DASTYAR_BACKEND_API.createClient(...)`.
- The parent portal now routes its RPC and table REST reads through `DASTYAR_BACKEND_API.rest(...)`.
- This is a first adapter seam, not complete provider portability. Remaining direct Supabase REST, Storage and Edge Function calls in `index.html` must be inventoried and moved behind adapter methods before another provider can be substituted safely.
