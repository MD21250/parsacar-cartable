# گزارش ادغام سه مسیر پروژه

تاریخ بررسی: ۲۰۲۶-۰۸-۰۹

## ورودی‌ها

| فایل | SHA-256 | نقش در تصمیم |
|---|---|---|
| `Parsacar-Cartable-Full-Handoff-18.2.zip` | `02333a330aef33b016abb2d47e05f1d0917de2817e295b426bac5c4586c3067f` | آخرین Release اجرایی |
| `Parsacar-Cartable-Complete-Handoff-2026-08-09.zip` | `d774d45c5fdf313d44c970c896cc0f5809eb43f4f090c90a499f64a947ec80c3` | Release 18.2 + تاریخچه و شواهد |
| `Parsacar_Cartable_FULL_PROJECT_HANDOFF_2026-08-09.zip` | `7f9e0b8cff27c451e60c595f59c9171e2fd4c575fce0d50edb44c80bc453770b` | تاریخچه تا 16.2 و نیازمندی‌ها |
| `Parsacar_Cartable_All_Releases_and_Fixes.txt` | `a90bb52a6c6a7820eeaf4f3bac9f2911a69ac405dfa4358499eec322af2c9d04` | فهرست اصلاحات و ایرادهای تکرارشونده |

دو inventory دریافتی SHA-256 یکسان `cd3c393d58fa051d90acd2ee2027329758cd71d6e9d587cdd4a13e392a0221f7` داشتند.

## تصمیم منبع

محتوای current-release در دو بسته جدید، به‌جز داده محلی `.wrangler`، یکسان بود. بنابراین Release 18.2 تنها منبع کد شد. بسته 16.2 برای backport استفاده نشد؛ فقط قراردادهای کسب‌وکار و شواهد خطا از آن استخراج شد. این تصمیم جلوی بازگشت ناخواسته فایل قدیمی روی اصلاح جدید را می‌گیرد.

## کنترل رگرسیون

زنجیره آزمون نسخه‌های ۱۸ حفظ شد و کنترل‌های نسخه ۱۹ برای نقش‌های جدید، کارتابل فنی، همکار/پیوست وظیفه، migration و فعال‌سازی حساب افزوده شد. build واقعی، migration packaging و assetهای جدید نیز کنترل می‌شوند.
