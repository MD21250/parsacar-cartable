# شواهد تست نسخه 18

تاریخ اجرای نهایی: 2026-08-09 (UTC)

## فرمان مرجع

```text
npm ci --no-audit --no-fund
npm test
npm audit --audit-level=high
npm run deploy:dry-run
```

## نتیجه تست خودکار

| فایل/دامنه | سناریوهای اصلی | کنترل | نتیجه |
|---|---|---:|---|
| `release18-routing.test.mjs` | خانه شش نقش، صفحه مجاز/ممنوع، مرکز فرم‌ها، alias قدیمی، no-store، header، asset بدون session query | 183 | PASS |
| `release18-api-hardening.test.mjs` | گزارش خودروی نامرتبط، contact مالی، لغو دستورکار، Origin/Referer | 8 | PASS |
| `release18-voice-parser.test.mjs` | رقم فارسی/عربی/لاتین، میلیون/میلیارد، تومان/ریال و پیشنهاد خرید | 20 | PASS |
| `release18-voice-endpoint.test.mjs` | ذخیره raw audio، Whisper فارسی تقویت‌شده، AI خالی، fallback، persistence و پایان processing | 17 | PASS |
| `release18-assistant-confirmation.test.mjs` | draft بدون mutation، confirm، notification و تکرار idempotent | 14 | PASS |
| `release18-finance-details.test.mjs` | upsert جزئیات، audit، منع نقش غیرمالی و validation | 10 | PASS |
| `release18-security-contract.test.mjs` | جدول‌های افزایشی، scoping کاربر، CSP، media، CSRF، claim دستیار و Sepidar flag | 23 | PASS |
| `release18-structured-forms.test.mjs` | شش نوع فرم، migration افزایشی، مجوزها، پیوست، انتقال صوت و حفظ سالنامه/قطعات/پذیرش قبلی | 35 | PASS |
| `check-release18-static.mjs` | وجود فایل، لینک داخلی، syntax، بدون inline script، timeout، موبایل، PWA و نبود ref رابط قدیمی | 229 | PASS |
| رگرسیون‌های 18.1 | `release18-regressions.test.mjs` | 23 | PASS |
| **مجموع** |  | **562** | **PASS** |

## fixture کلیدی صوت

هر سه متن زیر به مبلغ خرید `6,700,000,000 تومان` رسیده‌اند:

```text
شش میلیارد و هفتصد میلیون تومان
۶ میلیارد و ۷۰۰ میلیون تومان
6.7 میلیارد تومان
```

در تست endpoint، Workers AI برای proposal خروجی خالی داد تا مسیر fallback واقعی سنجیده شود. نتیجه یک `vehicle_intake` با وضعیت نیازمند تکمیل، حفظ سؤال شناسه خودرو و `aiStatus=آماده تأیید` بود. فایل خام نیز قبل از تحلیل در mock R2 ذخیره شد.

## دیتابیس

- migrationهای پایه + 0015 + 0016 + 0017 روی D1 محلی اعمال شدند.
- جدول‌های پنج‌گانه نسخه 18 وجود داشتند.
- جدول `business_forms` و ایندکس‌های نوع/تاریخ، خودرو و ثبت‌کننده وجود داشتند.
- بازخوانی migration 0017 نمونه‌های گزارش روزانه، گردش قطعه و پذیرش خودرو را بدون تکرار به سه نوع متناظر منتقل کرد.
- peopleهای امیر و داریوش با `INSERT OR IGNORE` وجود داشتند.
- `PRAGMA foreign_key_check` بدون ردیف خطا بود.
- migration فاقد عملیات حذف داده عملیاتی است.
- روی D1 محلی، زنجیره `INSERT task` → `last_insert_rowid()` → نهایی‌سازی draft → audit با شناسه یکسان اجرا و مقدار entity برابر `1` در هر سه رکورد تأیید شد.

## dependency و bundle

- Wrangler: `4.120.0`، نسخه current مشاهده‌شده از npm registry در روز آزمون.
- `npm audit --audit-level=high`: `found 0 vulnerabilities`.
- Wrangler Dry Run: موفق.
- assets: 78 فایل.
- Worker bindings: D1، R2، Workers AI، Login Rate Limit و Assets شناسایی شدند.
- حجم upload در Dry Run: حدود 1796 KiB و gzip حدود 323 KiB.

## تست‌هایی که پس از انتشار باید اجرا شوند

این موارد به زیرساخت/دستگاه واقعی وابسته‌اند و نباید با تست mock اشتباه گرفته شوند:

1. login/logout هر شش حساب با `CHECK-ROLE-ACCESS.cmd`.
2. ضبط 10 تا 20 ثانیه روی Safari iOS، Chrome Android و Edge/Chrome Windows.
3. انتخاب فایل صوتی در مرورگری که MediaRecorder ندارد.
4. Push آزمایشی هر حساب روی هر دستگاه.
5. اعلان خودروی جدید برای مبین و وظیفه برای امیر/داریوش.
6. پرسش زهرا از ثبت‌کننده و پاسخ از صفحه اعلان.
7. عکس HEIC و ویدئوی MOV/MP4 بدنه و دانلود با نقش مجاز/غیرمجاز.
8. سند مالی PDF و تکمیل جزئیات یک تراکنش صوتی.
9. بررسی CSV کنترل سپیدار با یک مجموعه fixture غیرProduction.

## محدودیت محیط آزمون

راه‌اندازی listener تعاملی `wrangler dev` در sandbox فعلی با محدودیت محیط/approval متوقف شد. این محدودیت مربوط به محیط اجرای تحویل بود؛ syntax، endpointهای Worker in-process، D1 محلی و Cloudflare Dry Run مستقل از آن موفق بودند. به همین دلیل تست مرورگر واقعی در checklist پس از انتشار باقی مانده است.
