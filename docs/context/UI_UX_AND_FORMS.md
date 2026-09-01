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

## Operations intake and current-cycle workspace

- پذیرش خودروی جدید یک مسیر مستقل است و هرگز از پارامترهای ضمنی `vehicle` یا `cycle` برای ویرایش پرونده قبلی استفاده نمی‌کند؛ ویرایش فقط از اقدام صریح داخل پرونده دوره جاری آغاز می‌شود.
- جست‌وجوی خودرو یک سطح مستقل و Canonical با VIN جزئی، اجزای مستقل پلاک و نوع خودرو است و فقط موجودی فعال/دوره جاری را باز می‌کند.
- پیش‌نویس پذیرش و صف فایل‌های ارسال‌نشده در IndexedDB همان دستگاه نگهداری می‌شوند؛ پاک‌سازی فقط پس از ثبت قطعی یا اقدام صریح کاربر مجاز است.
- وضعیت فایل پذیرش از صف، پیشرفت انتقال، بررسی و تأیید پایدار تفکیک می‌شود. تأیید فقط پس از ذخیره R2 و اتصال D1 به همان پذیرش/خودرو/دوره نمایش داده می‌شود.
- انتخاب رسانه در حالت آنلاین باید Upload را همان لحظه آغاز کند و برای هر فایل حجم ارسال‌شده/کل، درصد واقعی، سرعت و ETA مبتنی بر میانگین متحرک را نشان دهد. `100%` انتقال شبکه پایان کار نیست؛ مرحله بررسی و اتصال پایدار باید جدا بماند و Queue فقط با دلیل روشن Offline/Concurrency نمایش داده شود.
- پالت اصلی Operations روشن است: زمینه خاکستری گرم، Card سفید، متن ذغالی و نارنجی محدود برای اقدام اصلی/حالت فعال. طلایی/زرد برای تأکید و انتظار و قرمز برای خطا/فوری/خطر است؛ سطح مشکی بزرگ در Navigation یا پرونده مجاز نیست. آبی فقط در نشان رسمی `IR` پلاک مجاز است و فیروزه‌ای رنگ اصلی رابط نیست.
- پرونده دوره جاری در موبایل یک سربرگ روشن و فشرده و Tabهای «خلاصه»، «پذیرش»، «کارها و پیگیری‌ها» و «خط زمانی» دارد و فقط Tab فعال Render می‌شود. دسکتاپ از Master–Detail/دو ستون واقعی استفاده می‌کند و نسخه کشیده‌شده موبایل نیست.
- موجودی فعال یک صفحه مستقیم با Count، جست‌وجو، فیلتر و Sort دارد؛ جست‌وجوی خودرو پیش از Query همین موجودی را نمایش می‌دهد و مرکز اقدام به‌طور پیش‌فرض کارهای همه خودروها را بدون Context پنهان `vehicle/cycle` نشان می‌دهد.
- قاب کامل پلاک در فهرست‌ها استفاده نمی‌شود؛ ردیف خودرو باید نوع/مدل، سال، رنگ، پلاک فشرده، مدت حضور، وضعیت و اقدام‌های باز را برای تمایز موارد مشابه نشان دهد.
- انتخاب ساعت ورود یک کنترل سفارشی روشن با ورودی عددی مستقیم، ساعت `00..23`، دقیقه `00..59` و گام یک‌دقیقه است. `00/15/30/45` فقط میانبرند، مقدار پیش‌فرض از ساعت تهران می‌آید و Native time picker تیره سیستم نباید UI عملیاتی را کنترل کند.
