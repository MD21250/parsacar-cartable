# انتشار Production کارتابل پارساکار

این راهنما فقط برای انتشار کنترل‌شدهٔ Worker اصلی است. اجرای workflow به‌خودی‌خود هیچ migrationی روی D1 اجرا نمی‌کند.

## پیکربندی یک‌باره در GitHub

در مخزن GitHub به **Settings → Environments → New environment** بروید و محیطی با نام دقیق `production` بسازید.

- برای آن **Required reviewers** را فعال کنید؛ این تأیید، دروازهٔ نهایی انتشار واقعی است.
- در همان Environment، این Secrets را اضافه کنید:
  - `CLOUDFLARE_ACCOUNT_ID`
  - `CLOUDFLARE_API_TOKEN`
- در همان Environment، این Variable غیرحساس را اضافه کنید:
  - `PARSACAR_PRODUCTION_URL`؛ نشانی HTTPS محیط واقعی، بدون رمز یا token.

توکن Cloudflare باید فقط به حسابی محدود شود که Worker پارساکار در آن قرار دارد و مجوز لازم برای انتشار Worker و bindingهای موجود را داشته باشد. مقدار توکن هرگز نباید داخل مخزن، فایل محیطی یا گفتگو نوشته شود.

## انتشار نسخهٔ بدون تغییر دیتابیس

1. ابتدا PR را با تست سبز به `main` ادغام کنید.
2. در GitHub به **Actions → Deploy Production → Run workflow** بروید.
3. شاخهٔ `main` را انتخاب کنید.
4. در `confirmation` دقیقاً `DEPLOY_PRODUCTION` را وارد کنید.
5. در `migration_status` گزینهٔ `no-migration` را انتخاب کنید.
6. یادداشت کوتاه انتشار را وارد کنید.
7. GitHub reviewer انتشار را تأیید می‌کند.
8. workflow دوباره `npm ci`، `npm test` و dry-run Wrangler را اجرا می‌کند؛ فقط در صورت موفقیت Worker را منتشر و نشانی واقعی را smoke-test می‌کند.

## انتشار همراه با migration D1

این workflow عمداً migration را خودکار اجرا نمی‌کند.

پیش از هر migration باید:

1. از D1 Production خروجی کامل و تاریخ‌دار بگیرید و بازیابی‌پذیری آن را کنترل کنید.
2. migration را از نظر افزایشی، قابل‌تکرار و بدون حذف/بازنشانی داده بازبینی کنید.
3. preflight و آزمون‌های نقش‌ها و مسیرهای حساس را اجرا کنید.
4. فقط با تأیید صریح مالک، migration را جداگانه اجرا کنید.
5. سپس در Run workflow گزینهٔ `backup-and-preflight-complete` را انتخاب کنید تا Worker جدید منتشر شود.

هر خطا در build، test، dry-run یا smoke-test باید انتشار را متوقف کند. هیچ‌گاه reset، seed، حذف داده یا جایگزینی D1 Production مجاز نیست.
