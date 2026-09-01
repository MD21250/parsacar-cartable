# Vehicle Identity and Lifecycle

## هویت قطعی خودرو

- `vehicle_id`: شناسه داخلی، immutable و مستقل از پلاک.
- `full_vin`: VIN کامل 17 کاراکتری، External identity اصلی وقتی موجود/تأییدشده است.
- `vin_last9`: فقط Short reference عملیاتی/جست‌وجویی؛ به‌تنهایی برای Merge قطعی کافی نیست.
- مدل، رنگ، پلاک و کد سه‌رقمی شناسه دائمی نیستند.

## پلاک یک تخصیص زمانی است

یک Vehicle Asset می‌تواند چند پلاک داشته باشد. یک پلاک نیز می‌تواند در زمان‌های غیرهم‌پوشان روی چند Vehicle Asset مختلف قرار گیرد.

مدل مطلوب:
- plate assignment with `valid_from`
- `valid_to` به‌صورت بازه `[from, to)`
- reason/status مثل نصب، فک، انبار پلاک راهور، انتقال
- current plate فقط Cache/نمای جاری؛ تاریخچه حذف نمی‌شود.

اگر دو خودرو همزمان یک Plate assignment فعال متعارض داشته باشند، Integrity failure است.

نوع پلاک نیز Metadata همان Plate Assignment است، نه ویژگی دائمی Vehicle Asset. نمایش/اعتبارسنجی پلاک خاص نباید با ساخت Vehicle یا موتور جست‌وجوی موازی انجام شود.

Backlog طبقه‌بندی قابل توسعه پلاک:
- `personal`: حروف عادی پلاک شخصی
- `military`: حرف «ش»
- `government`: حرف «الف»
- `diplomatic`: حرف لاتین `D` بدون حساسیت به بزرگی/کوچکی

در مدل Canonical، `plate_kind` یک Stable code توسعه‌پذیر برای Metadata تخصیص پلاک است؛ در Pilot این مفهوم با فیلد متنی باز `plate_type_code` نگهداری می‌شود و نباید به Enum بسته یا `CHECK` محدودکننده تبدیل شود. Backlog انواع آینده که فعلاً نباید در UI یا Validation ناقص فعال شوند:
- `DISABILITY`: پلاک ویژه معلولان با نماد ویلچر
- `FREE_ZONE`: پلاک مناطق آزاد
- `TEMPORARY_TRANSIT`: پلاک گذر موقت
- `INTERNATIONAL`: پلاک بین‌المللی

افزودن هرکدام باید با Parser/Renderer و Validation کامل همان نوع انجام شود؛ ساختار Profile متصل به Plate Assignment باید بدون Migration مخرب یا تغییر شکل کلی تخصیص زمانی پلاک، پذیرای Stable code جدید باشد.

## Alias عملیاتی کارکنان

کارمند نباید برای گزارش روزمره VIN وارد کند.

قاعده نمایش/گزارش:
1. اگر سه رقم وسط پلاک در بازه مربوط یکتا است → `345`
2. اگر همزمان مبهم است → `345-66` (سه رقم + کد ایران)
3. اگر باز هم مبهم است → جزئیات بیشتر مثل حرف/پلاک کامل یا disambiguator کنترل‌شده

Alias نیز Temporal است؛ `345` در فروردین می‌تواند Asset A و در تیر Asset B باشد.

Resolver باید `event_date/time + alias/plate history` را لحاظ کند. اگر بیش از یک Candidate معتبر است، نتیجه `ambiguous / requires confirmation` است.

## تعویض پلاک

تعویض پلاک Vehicle جدید نمی‌سازد. Vehicle Asset و VIN ثابت می‌مانند؛ Plate Assignment و Alias تغییر می‌کنند.

مثال مرجع:
- خودرو A در 20 فروردین پلاک `33 ایران 636 و 75` می‌گیرد.
- 30 فروردین خریدار آن را فک می‌کند و پلاک مهندس به انبار راهور می‌رود.
- خودرو B در 10 اردیبهشت همان پلاک را می‌گیرد.
- Search تاریخی همان Plate باید بر اساس تاریخ Asset درست را برگرداند؛ هیچ Merge مجاز نیست.

## تکرار پلاک تأمین‌کننده

ممکن است سامان خدایی در فروردین خودرو A با پلاک `61 ایران 657 و 65` و در تیر خودرو B با همان پلاک بفرستد. Supplier + Plate similarity هرگز دلیل Merge نیست. VIN/chassis/evidence و Time scope تعیین‌کننده‌اند.

## Ownership Cycle

یک Vehicle Asset می‌تواند چند بار وارد مالکیت/امانی پارساکار شود.

مثال:
- Cycle 1: خرید → هزینه‌ها → فروش
- Cycle 2: خرید مجدد همان VIN → هزینه‌های جدید → فروش دوم
- Cycle 3: ورود مجدد → اقتصاد مستقل

Vehicle lifetime history باید همه Cycleها را یکجا نشان دهد، اما Purchase/Sale/Cost/Invoice/Bank/Profit/Settlement هر Cycle جدا باشد.

هر Fact اقتصادی مرتبط با خودرو باید `ownership_cycle_id` داشته باشد یا از Parent معتبر آن را بدون ابهام inherit کند.

سطح روزمره Operations فقط موجودی فعال و پرونده Cycle جاری را نمایش می‌دهد؛ نمایش Lifetime history و Cycleهای بسته یک View مدیریتی مستقل است و نباید اطلاعات چند دوره را در پرونده عملیاتی جاری مخلوط کند.

## سود

Per-cycle P&L و Lifetime history دو گزارش متفاوت‌اند. هزینه Cycle 1 نباید وارد سود Cycle 2 شود.

برای Consignment/امانی، سود مالکیتی نباید با فرمول خرید/فروش عادی جعل شود؛ Owner settlement/commission باید مدل مستقل داشته باشد.

## خرید مجدد

اگر VIN قبلاً شناخته شده و Cycle فعال ندارد، به‌جای Vehicle duplicate باید Cycle جدید ساخته شود و سابقه قبلی حفظ گردد. اگر Cycle فعال وجود دارد، ایجاد Cycle جدید Conflict است مگر Workflow صریح وضعیت را حل کند.

## Acceptance invariants

- یک VIN، چند Cycle، یک Vehicle lifetime dossier.
- چند پلاک روی یک VIN بدون ساخت Asset جدید.
- پلاک بازیافتی روی VIN دیگر بدون Merge.
- Alias قدیمی با تاریخ قدیمی هنوز Vehicle درست را Resolve کند.
- هیچ Bank/Inventory/Invoice/Task صرفاً با رشته Plate به Vehicle نهایی لینک نشود.
