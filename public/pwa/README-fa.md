# آیکون‌های PWA پارساکار

فایل‌ها:

- `icon-192.png`: آیکون عمومی Android/Chromium.
- `icon-512.png`: آیکون عمومی با وضوح بالا.
- `icon-maskable-192.png`: آیکون Maskable برای Android.
- `icon-maskable-512.png`: آیکون Maskable با وضوح بالا.
- `apple-touch-icon-180.png`: آیکون نصب در iPhone/iPad.
- `favicon-64.png`: آیکون کوچک مرورگر.

آدرس فایل‌ها در Manifest باید از ریشه سایت و بدون نیاز به ورود قابل دریافت باشد. پاسخ هر آیکون باید `HTTP 200` و `Content-Type: image/png` داشته باشد؛ پاسخ `302` به صفحه ورود یا `404` باعث نمایش آیکون خراب می‌شود.
