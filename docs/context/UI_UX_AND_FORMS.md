# UI/UX and Forms

## زبان و جهت

- رابط اصلی فارسی و RTL است.
- اصطلاحات باید زبان واقعی کسب‌وکار باشند، نه زبان Implementation یا Import.
- عبارت‌هایی مثل «فایل مادر» در UI عادی پذیرفته نیستند مگر واقعاً نام یک سند قابل مشاهده کاربر باشند.
- یک Product Glossary مرکزی باید واژگان خودرو، سالنامه، انبار، مالی و Workflow را یکسان کند.

## سلیقه و مسئله فعلی Dashboard

Dashboard مدیریتی فعلی به‌دلیل Card density بالا، رنگ‌بندی کم‌معنا، کشیده شدن لیست خودرو/وظایف/هشدارها و ضعف Visual hierarchy مورد پسند مالک محصول نیست.

هدف Dashboard V2:
- خلوت و تصمیم‌محور
- نقطه تمرکز واضح
- KPIهای فشرده
- Top urgent actions قابل تشخیص در چند ثانیه
- لیست/جدول فشرده خودروها به‌جای کارت‌های بلند بی‌انتها
- Pagination/virtualization/filter برای حجم بالا
- Alerts بر اساس Severity
- Performance summary با Drill-down؛ صفرها و «داده ناکافی» نباید صفحه را اشغال کنند
- لینک به گزارش کامل به‌جای ریختن همه جزئیات در Dashboard

## Design System

قبل از بازطراحی پراکنده صفحات، Token/Componentهای مشترک تعریف شوند:
- color: brand/surface/text/border/success/warning/danger/info/muted
- typography فارسی
- spacing/grid/radius/elevation
- primary/secondary/tertiary/destructive button
- status badge/chip
- compact list/table
- KPI card
- alert/incident
- filter/search
- tab/accordion/drawer/modal
- loading/empty/error/permission denied
- focus/contrast/accessibility
- responsive/mobile rules

رنگ نارنجی هویت پارساکار حفظ شود ولی فقط تزئینی نباشد؛ Status colors باید معنای ثابت داشته باشند.

## Form UX — Select over retyping

اصل:

> اگر مقدار از یک مجموعه شناخته‌شده یا موجودیت Canonical می‌آید، کاربر باید تا حد امکان آن را انتخاب کند، نه دوباره تایپ کند.

نمونه:
- برند و مدل خودرو
- خودرو (Alias/Plate/VIN search)
- شخص/طرف‌حساب/پیمانکار
- بانک/حساب
- قطعه/SKU
- انبار/Location
- نوع Task/Event/Movement/Document
- Assignee/Position
- Partner

## Searchable Combobox

برای لیست‌هایی مثل 30 تا 100+ مدل خودرو:
- Type-ahead search
- Persian normalization
- keyboard navigation
- secondary context برای موارد هم‌نام
- server-side search/pagination برای لیست بزرگ
- Recent/frequent where useful
- permission-aware `Create new...`

در دیتابیس Stable ID ذخیره شود، نه label نمایشی. تغییر نام Master record نباید Historical linkage را بشکند.

## Free text

Free text برای موارد واقعاً توصیفی باقی می‌ماند:
- شرح کار/خرابی
- یادداشت
- سؤال به مدیر
- توضیح استثنا
- reference خارجی غیرساختاری

اما Free text جایگزین Link ساختاری Vehicle/Party/Task/Invoice/Item نمی‌شود.

## Responsive

Desktop و Mobile هر دو مهم‌اند. فرم‌های عملیاتی باید روی موبایل سریع باشند؛ Photo/file attachment، quick chips و Searchable select باید لمس‌پذیر و کم‌مرحله باشند.