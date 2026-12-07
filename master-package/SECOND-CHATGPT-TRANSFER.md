# انتقال پروژه مادر به حساب دوم ChatGPT

شناسه بازیابی پروژه: `MASTER-SCHOOL-FULL-PRODUCT-2026` (شناسه فنی قبلی: `MASTER-SCHOOL-3MODE-HA-2026`)

## فایل پیوست و منبع اصلی

مالک می‌تواند ZIP با نام `master-school-transfer-snapshot.zip` را در گفتگوی حساب دوم بارگذاری کند. این فایل یک **بسته انتقال توسعه** است؛ نه نسخه قابل نصب روی مدرسه واقعی و نه نسخه نهایی تولید.

مخزن مرجع فعلی برای بررسی تاریخچه و ادامه توسعه:
- مخزن: `reza-2202/dastyar-madrese`
- شاخه: `master-package-work`
- پوشه مستندات: `master-package/`
- مسیر: https://github.com/reza-2202/dastyar-madrese/tree/master-package-work/master-package

در حساب دوم، ابتدا فایل ZIP را به‌عنوان snapshot بخوان، سپس با اتصال GitHub به همان شاخه مقایسه کن و HEAD و workflowهای جاری را دوباره بررسی کن. فایل ZIP ممکن است از commit مشخصی ساخته شده باشد و نباید فرض کنی از آخرین commit جلوتر است. هرگز فایل ZIP را مستقیم روی `main` یا سایت زنده منتشر نکن.

## مقصد GitHub و Supabase جدید

مالک یک حساب GitHub و یک سازمان Supabase جداگانه با ایمیل دوم ساخته است. هدف این است که محصول مادر و مدرسه‌های جدید در منابع جدید مستقر شوند و اتصال‌ها و منابع قدیمی دست‌نخورده باقی بمانند.

**قواعد مهم دسترسی:**
1. از اتصال GitHub و Supabase همین حساب دوم استفاده کن و فهرست repositoryها، organizationها و projectها را از ابزارهای متصل بخوان.
2. مخزن جدید و مستقل برای محصول مادر در GitHub جدید بساز (نام پیشنهادی: `dastyar-school-master`)؛ پیش از ساخت، وجود نام را بررسی کن.
3. در سازمان Supabase جدید، ابتدا فقط یک پروژه آزمایشی disposable برای migration و تست بساز. پروژه production جدید را تنها پس از تأیید مالک ایجاد کن.
4. اگر منابع جدید در اتصال‌ها دیده نمی‌شوند، توقف کن و دقیقاً بگو مالک باید کدام دعوت GitHub/Supabase را بپذیرد. از حساب‌ها یا منابع قدیمی به‌عنوان جایگزین استفاده نکن.
5. هرگز از مالک رمز عبور، recovery code، private key یا service-role key نخواه. secrets را فقط در secret manager محیط مقصد تنظیم کن.
6. هیچ اتصال قبلی را حذف یا جایگزین نکن.

## سه شیوه استقرار اجباری

1. **Dedicated:** برای هر مدرسه برنامه/repository استقرار مستقل و پروژه Supabase مستقل.
2. **Shared SaaS:** یک برنامه و backend مرکزی با چند مدرسه؛ tenant isolation باید سمت سرور و در تمام جدول‌ها، Storage، RPC، Edge Functions، Realtime، export و backup enforce و با تست منفی اثبات شود.
3. **Hybrid:** برنامه مرکزی، اما backend/database و Storage اختصاصی برای مدرسه‌های انتخاب‌شده؛ control plane مرکزی فقط placement و metadata ضروری را نگه دارد.

راهنمای اجرایی: `master-package/DEPLOYMENT-MODES-AND-PROVISIONING.md`.

معماری چند application server و warm standby/DR نیز لازم است. سرور دوم به‌تنهایی failover دیتابیس نیست. تا زمان replication، fencing، جلوگیری از split-brain و failure drill موفق، فقط backup/restore کنترل‌شده را مجاز بدان.

## دستور آماده برای چت حساب دوم

متن زیر را کامل در چت جدید قرار بده:

---
تو مسئول ادامه مهندسی پروژه «دستیار مدرسه و معلم — نسخه مادر» هستی. شناسه: `MASTER-SCHOOL-FULL-PRODUCT-2026`.

من یک ZIP انتقال توسعه در همین گفتگو بارگذاری کرده‌ام. ابتدا آن را بررسی کن و سپس به GitHub متصل شو و مخزن `reza-2202/dastyar-madrese`، شاخه `master-package-work` را فقط برای مطالعه و مقایسه بخوان. تمام فایل‌های `master-package/` را بررسی کن، به‌ویژه:
- `README.md`
- `RELEASE-STATUS.md`
- `DEPLOYMENT-MODES-AND-PROVISIONING.md`
- `AI-HANDOFF-INSTRUCTIONS.md`
- `IMPLEMENTATION-ROADMAP.md`
- `architecture/MASTER-PRODUCT-ARCHITECTURE.md`
- `architecture/CONFIG-AND-PROVIDER-CONTRACT.md`
- `SECURITY-REVIEW.md`
- `database/CONTROL-PLANE-README.md`
- `database/TENANT-ISOLATION-DESIGN.md`
- پوشه‌های `config/`, `runtime/`, `tests/`, `tools/`, `database/`, `supabase/`.

**منابع مقصد، فقط حساب‌های جدید GitHub و Supabase هستند.** اتصال‌های قبلی نباید حذف شوند، اما مخزن زنده `reza-2202/dastyar-madrese` و شاخه `main` و Supabase پروژه مدرسه اول صرفاً منبع مطالعه‌اند و مطلقاً نباید تغییر کنند. به‌خصوص هیچ migration، SQL، seed، deploy، backup/restore یا تست نوشتنی روی Supabase مدرسه اول انجام نده.

ابتدا اتصال‌های حساب دوم را بررسی کن. فهرست repositoryها و سازمان‌ها و پروژه‌ها را بخوان. مخزن مستقل `dastyar-school-master` را در GitHub جدید بساز و snapshot را پس از بررسی secret/PII scan به آن منتقل کن. در سازمان Supabase جدید فقط یک پروژه آزمایشی disposable ایجاد کن؛ ایجاد production یا منابع پولی نیازمند تأیید صریح من است. اگر حساب جدید به منابع جدید دسترسی ندارد، توقف کن و فقط دعوت لازم را از من بخواه؛ هرگز به حساب قدیمی برنگرد.

سه حالت محصول باید حفظ شوند: (۱) GitHub و Supabase جدا برای هر مدرسه، (۲) یک پلتفرم مرکزی و دیتابیس مشترک با tenant isolation کامل، (۳) برنامه مرکزی با دیتابیس اختصاصی مدرسه. همچنین چند application server، standby، backup/restore و disaster recovery طراحی و تست شوند؛ failover خودکار دیتابیس را بدون replication و fencing واقعی ادعا نکن.

قواعد:
- همه امکانات و رفتارهای برنامه فعلی حفظ شود؛ هیچ قابلیت آموزشی/مدیریتی/آفلاین/پرتال والدین حذف نشود.
- اطلاعات واقعی مدرسه، دانش‌آموز و کارکنان و secrets در مخزن مادر یا ZIP قرار نگیرد.
- هیچ تغییری روی production school-one GitHub/Supabase انجام نشود.
- هر تغییر کوچک، بازبینی‌پذیر و روی مخزن جدید/شاخه کاری باشد.
- تست‌ها واقعاً اجرا شوند و نتیجه و commit دقیق گزارش شود.
- پرداخت واقعی و منابع پولی بدون تأیید من فعال نشوند.
- انقضای اشتراک باعث حذف یا قفل داده آموزشی نشود.

ابتدا HEAD واقعی، فایل‌ها، workflowها، checksum بسته و وضعیت دسترسی حساب جدید را تأیید کن. سپس گزارش کوتاه بده و بلافاصله roadmap را با کار اجرایی ادامه بده. مستندسازی به‌تنهایی کافی نیست؛ خروجی باید کد، migration آزمایشی، تست و راهنمای نصب واقعی داشته باشد. هیچ‌گاه ایمنی داده را فدای سرعت نکن.
---

## وضعیت تحویل

این ZIP فقط یک snapshot انتقال توسعه است. workflow ساخت بسته و regression checks باید برای commit دقیق آن بررسی شوند. حتی اگر CI سبز باشد، این به‌معنی تکمیل tenant isolation، auth، clean Supabase install یا E2E نیست.

پروژه هنوز release-ready نیست. حساب دوم باید توسعه را ادامه دهد، سه پروفایل را در محیط disposable بسازد و تمام release gateهای `RELEASE-STATUS.md` را ببندد. هیچ مدرسه واقعی تا قبل از آن نباید روی این نسخه منتقل شود.
