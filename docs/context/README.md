# Parsacar Context Bridge

این پوشه مرجع زمینه‌ای رسمی پروژه «کارتابل اداری پارساکار» برای انسان و AI است. هدف آن این است که یک توسعه‌دهنده، Codex یا اکانت ChatGPT جدید بدون دسترسی به تاریخچه طولانی گفتگوهای قبلی بتواند پروژه، قواعد کسب‌وکار، ترجیحات محصول و خطوط قرمز را درست بفهمد.

## جایگاه این اسناد

- **Repository و `main` مرجع فنی جاری هستند.** برای وضعیت Commit، Schema، Migration، API و Production همیشه Repo و محیط واقعی را بررسی کن.
- این پوشه مرجع **معنا، نیاز کسب‌وکار، تصمیم معماری و سلیقه محصول** است.
- `AGENTS.md` قواعد مهندسی و ایمنی Repository را تعیین می‌کند و بر این اسناد مقدم است.
- Issueها و PRهای باز می‌توانند تصمیم جدیدتری از این اسناد داشته باشند؛ در صورت تعارض، جدیدترین تصمیم تأییدشده را مشخص و Context Bridge را به‌روزرسانی کن.
- Chat transcript، ZIP قدیمی و خروجی تولیدشده به‌تنهایی Source of Truth نیستند.

## ترتیب مطالعه برای AI / توسعه‌دهنده جدید

1. `/AGENTS.md`
2. `docs/context/START_HERE_FOR_AI.md`
3. `docs/context/PRODUCT_CONTEXT.md`
4. `docs/context/DECISIONS_AND_NON_NEGOTIABLES.md`
5. فایل تخصصی مرتبط با Task جاری
6. Issue/PR مرتبط
7. سورس، Migration و Testهای واقعی

## فایل‌ها

- `PRODUCT_CONTEXT.md` — مأموریت، دامنه و مدل ذهنی محصول
- `BUSINESS_RULES.md` — قواعد عمومی کسب‌وکار و پیوستگی داده
- `VEHICLE_IDENTITY_AND_LIFECYCLE.md` — VIN، پلاک، شناسه کارکنان و دوره‌های مالکیت
- `PEOPLE_ROLES_AND_ACCESS.md` — افراد، سمت‌ها، Capability، واگذاری و دسترسی
- `FINANCE_INVENTORY_YEARBOOK.md` — بانک، مالی، سپیدار، انبار، سالنامه و عملکرد
- `UI_UX_AND_FORMS.md` — Design System، داشبورد، فرم‌ها و واژگان UI
- `SEARCH_REPORTING_AND_AI.md` — جست‌وجو، گزارش، فایل‌ها، AI و Voice
- `PRODUCTIZATION_AND_OPERATIONS.md` — نصب مستقل مشتریان، GitHub/Cloudflare، Ops Console و انتشار
- `DECISIONS_AND_NON_NEGOTIABLES.md` — تصمیم‌های قفل‌شده و خطوط قرمز
- `GLOSSARY.md` — واژگان ثابت پروژه
- `START_HERE_FOR_AI.md` — قرارداد شروع کار برای Pro/Codex/Agent جدید

## اصل نگهداری

این اسناد باید کوتاه، دقیق و قابل به‌روزرسانی بمانند. وضعیت‌های متغیر مثل شماره نسخه، آخرین SHA، تعداد رکورد Production یا آخرین Backup را اینجا به‌عنوان حقیقت دائمی ثبت نکن؛ روش بررسی آنها را ثبت کن.

## اطلاعات حساس

این Context Bridge نباید شامل رمز، Token، Session، شماره کارت، اطلاعات احراز هویت، Secret، Backup واقعی، لاگ حساس یا داده شخصی/مالی غیرضروری باشد.