# کارتابل اداری پارساکار — Release 20.1.0

این مخزن مرجع اصلی سورس کارتابل اداری پارساکار است. نسخهٔ `20.1.0` در تاریخ ۲۰۲۶-۰۸-۱۴ پس از پشتیبان‌گیری کامل Production، Restore آزمایشی، اجرای migration افزایشی `0027`، کنترل یکپارچگی D1، انتشار Worker و راستی‌آزمایی نهایی روی Cloudflare Workers تأیید شد.

## وضعیت نسخهٔ فعلی

- نسخهٔ تأییدشدهٔ Production: `20.1.0`
- Source commit منتشرشدهٔ Worker: `a3b155094229211bf671dd28717e02d87b358706`
- Cloudflare Worker Version ID: `9be0395e-8a90-4b69-a3b4-c6d7ddbca96e`
- شاخهٔ مرجع توسعه: `main`
- Run اصلی انتشار: GitHub Actions `31789105515`
- Run نهایی Read-only تأیید انتشار: `31791200616`
- Release receipt نهایی: artifact `9215535218` با digest `sha256:8fbfa69473cbe9c324c6b895cf2292d7df9de608672aaf8b6aada97f8432e362`
- Machine UAT Preflight: run `31793302283` — موفق، بدون هیچ تغییر در دادهٔ Production
- Machine UAT receipt: artifact `9216357733` با digest `sha256:a9af305c5f8e8527618484ba60dc073b6a0f3041ac71873e419f88413d9fc0dd`
- نتیجهٔ suite زمان انتشار: ۲۸ تست موفق، صفر شکست و ۲۳۸ کنترل Static موفق
- محیط عملیاتی: [parsacar-cartable.pejmanaghmian.workers.dev](https://parsacar-cartable.pejmanaghmian.workers.dev)

`main` بعد از Source commit منتشرشده شامل تغییرهای منتشرنشدهٔ مستندسازی، کنترل Release/UAT و اصلاحات بعدی است؛ بنابراین SHA فعلی `main` را نباید بدون Release receipt جدید معادل Source commit فعال Worker دانست.

Machine UAT تأیید کرده است که هدر نسخهٔ زنده `20.1.0` است، صفحات نقش‌محور بدون Session به Login برمی‌گردند، `/api/session` بدون Session پاسخ `401` می‌دهد، `quick_check=ok` و FK=0 است، جدول `vehicle_closures` وجود دارد و ۹ شخص/حساب مورد انتظار برای UAT فعال و آماده‌اند. این کنترل ماشینی جای UAT واقعی انسان/دستگاه، Push و Voice را نمی‌گیرد.

کانال موقت و یک‌بارمصرف ورود داده پس از تکمیل Import حذف شده است. API فقط از Session معتبر استفاده می‌کند و ابزارهای مدیریتی به احراز هویت و مجوز سمت Worker وابسته‌اند.

## شروع سریع

پیش‌نیاز: Node.js نسخهٔ `22.13.0` یا جدیدتر.

```bash
npm ci
npm test
```

فرمان `npm test` ابتدا Worker واقعی را build می‌کند، سپس تست‌های نقش‌ها، مسیرها، امنیت، فرم‌ها، صوت، مالی، پروندهٔ خودرو، دادهٔ مادر و یکپارچگی عملیاتی را اجرا می‌کند.

## محیط‌های نقش‌محور

| نقش | مسیر خانه |
|---|---|
| پژمان و مبین | `/manager-v18` |
| علیرضا | `/alireza-v18` |
| زهرا | `/finance-v18` |
| امیر، داریوش، ابوالفضل و یوسف | `/employee-v18` |
| مسلم | `/technical-v19` |

مجوزها باید همیشه در Worker/API اجرا شوند؛ مخفی‌کردن دکمه در رابط کاربری به‌تنهایی کنترل دسترسی محسوب نمی‌شود.

## ایمنی داده و Production

- هیچ رمز، Token، کلید خصوصی، Backup، فایل اکسل واقعی یا دادهٔ عملیاتی و مالی نباید در GitHub ذخیره شود.
- migrationهای D1 باید افزایشی، idempotent و قابل‌تکرار باشند.
- پیش از هر migration روی Production باید Backup کامل ایجاد و بازیابی آن کنترل شود.
- ردیف‌های نامطمئن دادهٔ مادر فقط در مرکز بازبینی باقی می‌مانند و هیچ عملیات نگهداری مخزن آن‌ها را تأیید، رد، ادغام یا حذف نمی‌کند.
- انتشار Production فقط از `main` و از مسیر Workflow دستی محافظت‌شده مجاز است.
- CI سبز یا جلوتر بودن `main` به‌تنهایی مدرک انتشار Production نیست؛ Release receipt مبنای ادعای انتشار است.

راهنمای کامل: [انتشار Production](docs/PRODUCTION-DEPLOYMENT.md)

مدارک راهبری این نسخه در [خط مبنای Production v20.1.0](docs/PRODUCTION_BASELINE_V20_1_0_20260814.md) و [ممیزی اختلاف دفترکار حسابداری](docs/ACCOUNTING_WORKBOOK_DELTA_20260814.md) ثبت شده‌اند. بستهٔ واردشده منجمد است؛ هیچ بازواردسازی یا تصمیم خودکاری دربارهٔ ۲٬۳۱۸ ردیف نامطمئن مجاز نیست.

## UAT و پذیرش عملیاتی

Machine Preflight انجام شده است. پذیرش نهایی هنوز به شواهد واقعی برای Login/Permission و یک عملیات محدود هر نقش، iPhone Safari، Android Chrome، Windows Desktop، Push، Voice با میکروفن واقعی و یک پروندهٔ واقعی محدود خودرو نیاز دارد. چک‌لیست اجرایی در [UAT v20.1.0](docs/UAT_V20_1_0_LIVE_ACCEPTANCE_20260814.md) نگهداری می‌شود و Issue #53 تا تکمیل این شواهد باز می‌ماند.

## توسعه و همکاری

برای هر تغییر از آخرین `main` یک Branch کوتاه‌عمر بسازید، `npm test` را اجرا کنید و تغییر را با Pull Request برگردانید. استقرار Production از Branch توسعه مجاز نیست.

- قواعد ثابت مهندسی: [AGENTS.md](AGENTS.md)
- تاریخچهٔ تغییرات: [CHANGELOG.md](CHANGELOG.md)
- متغیرهای محلی غیرحساس: [.env.example](.env.example)
- گزارش امن آسیب‌پذیری: [SECURITY.md](SECURITY.md)
