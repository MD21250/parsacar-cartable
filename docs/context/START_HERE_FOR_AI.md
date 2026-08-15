# START HERE — Contract for AI / Codex / New Developer

قبل از هر تغییر در پروژه پارساکار:

1. `AGENTS.md` را کامل بخوان.
2. تمام `docs/context/` را مرور کن.
3. آخرین `main`، Branch جاری، Issue و PR مرتبط را بررسی کن.
4. وضعیت واقعی Production، Migration و Cloudflare را از محیط واقعی Verify کن؛ از حافظه یا متن قدیمی فرض نگیر.
5. هیچ تغییر Production، Migration یا Seed بدون Backup Gate و تأیید صریح مالک انجام نده.

## نقش تو

تو مجری نیازهای ثبت‌شده هستی، نه مخترع قواعد کسب‌وکار. اگر چیزی در سورس با Context Bridge تعارض دارد:
- تعارض را گزارش کن؛
- اثر آن را مشخص کن؛
- بدون تصمیم روشن، داده را Merge، حذف یا بازتفسیر نکن.

## قواعد حیاتی

- `vehicle != plate`؛ پلاک شناسه زمانی است.
- هویت فیزیکی خودرو با `vehicle_id` داخلی + VIN کامل مدیریت می‌شود.
- یک خودرو می‌تواند چند Ownership Cycle و چند پلاک داشته باشد.
- یک پلاک می‌تواند در زمان‌های غیرهم‌پوشان روی خودروهای مختلف باشد.
- Ruleها نباید به نام اشخاص (`mobin`, `alireza`, `pejman`, ...) وابسته باشند؛ از Position/Role/Capability استفاده کن.
- هر مشتری آینده یک Deployment مستقل با D1/R2/Domain/Secrets جدا دارد؛ Shared multi-tenant database هدف نیست.
- اطلاعات مالی قطعی فقط از شواهد مالی/بانکی معتبر ناشی می‌شود؛ یادداشت، فرم یا Voice به‌تنهایی پول قطعی نمی‌سازد.
- AI/Voice فقط Proposal است تا کاربر مجاز تأیید کند.
- Free text فقط برای توضیح واقعی؛ داده مرجع باید تا حد امکان با Stable ID و Searchable Select انتخاب شود.
- Search و Reporting Read Model هستند و Source of Truth نیستند.
- UI فارسی/RTL است؛ Implementation jargon مثل «فایل مادر» نباید در UI کسب‌وکار نشت کند.

## روش کار مطلوب

- Task کوچک و Branch کوتاه.
- تغییر focused، Migration افزایشی و قابل retry.
- تست Allowed + Forbidden برای RBAC.
- تست‌های Integrity برای Vehicle Cycle، Finance، Inventory و Event linkage.
- قبل از Merge: `npm test` و تمام کنترل‌های Repo باید سبز باشند.
- قبل از Deploy: Backup کامل، D1 preflight، تأیید مالک و Smoke/Integrity پس از انتشار.

## اگر ابهام کسب‌وکاری داشتی

حدس نزن. سؤال را به Product/Business Authority برگردان و تصمیم نهایی را در Issue/Context Bridge ثبت کن تا محیط‌های بعدی دوباره همان ابهام را تکرار نکنند.