# Finance, Inventory and Yearbook

## Finance — source of truth

اصل قطعی پروژه:

> **وقوع واقعی پول از شواهد بانکی/مالی معتبر می‌آید؛ قرارداد، یادداشت، Voice، فرم یا SMS به‌تنهایی پرداخت/دریافت قطعی نمی‌سازد.**

### بانک

پارساکار در بسته بانکی فعلی خود 12 حساب بانکی شناخته‌شده داشته است. Context Bridge شماره حساب/کارت/شبا را نگهداری نمی‌کند؛ Master account identity باید از Production/config جاری خوانده شود.

قواعد:
- Internal transfer بین حساب‌های خودمان درآمد/هزینه نیست.
- تراکنش بانکی می‌تواند Unallocated، Partially allocated، Matched، Ambiguous، Reversed یا Duplicate candidate باشد.
- تخصیص به Vehicle باید در صورت اقتصادی بودن به Ownership Cycle درست برسد.
- Third-party payer باید Party/authorization/link صریح داشته باشد؛ متن توضیح کافی نیست.
- مبلغ/بانک/تاریخ/طرف حساب ناسازگار باید Reconciliation failure بسازد.

### Transaction candidate / source fact

معماری مالی باید بین «اطلاع سریع/ادعا» و «Bank Fact تأییدشده» فرق بگذارد.

Sourceهای محتمل:
- `bank_statement`
- `manual`
- import CSV/XLSX
- future `android_sms`
- future external banking API

Source غیرقطعی ابتدا Candidate می‌سازد و می‌تواند همان لحظه به Party، Vehicle Cycle، Expense purpose یا Note پیشنهادی وصل شود، ولی قطعیت مالی فقط طبق Reconciliation policy ایجاد می‌شود.

Candidate/source record باید در صورت ارتباط این اطلاعات را داشته باشد:
- source type
- source/external reference
- received_at
- event/statement time if known
- raw/source hash or dedupe key
- parser/import version where relevant
- review/reconciliation state
- canonical account candidate

Future Android SMS نباید Ruleهای مالی را در Mobile client پیاده کند؛ فقط Candidate استاندارد به API بفرستد.

OTP، رمز پویا، Login code و Authentication SMS تراکنش مالی نیستند و نباید به Bank transaction pipeline وارد شوند.

### چک، قسط و تعهد

مدل هدف باید چند چک، وصول، برگشت، ارائه مجدد، جایگزینی، ضامن، پرداخت ثالث و Settlement جزئی را به‌صورت First-class پشتیبانی کند؛ Free-text payment plan کافی نیست.

### سپیدار

خروجی سپیدار فقط از داده تأییدشده و Mapping کنترل‌شده ساخته شود. Export باید traceable، قابل Re-run و در صورت طراحی idempotent باشد. هیچ قرارداد یا Claim بدون Evidence مالی نباید سند قطعی بانکی/حسابداری تلقی شود.

Sepidar یک Integration adapter است؛ فیلدهای خاص Sepidar نباید بی‌دلیل Canonical finance model را تعریف کنند.

## Money correctness

- مبلغ با floating point نگهداری/محاسبه نشود.
- واحد Rial/Toman باید در Contractها و Import/Exportها صریح باشد.
- تبدیل واحد در utility مشترک و تست‌شده انجام شود.
- Display format نباید جای canonical numeric amount را بگیرد.

## Inventory / Parts

اصل:

> هیچ مصرف قطعه‌ای بدون منشأ معتبر نباید ظاهر شود.

### مالکیت اختیار فیزیکی R1 G02

- عملیات مالک حقیقت فیزیکی انبار است و با capabilityهای مستقل
  `r1.g02.inventory.read`، `r1.g02.inventory.receive`، `r1.g02.inventory.install` و
  `r1.g02.inventory.return` دریافت، نصب روی Ownership Cycle و برگشت را انجام می‌دهد.
- مالی فقط انبار و تطبیق مالی آن را می‌خواند و اقدام‌های مالی مجاز را از Financial Spine
  انجام می‌دهد؛ دریافت، نصب یا برگشت فیزیکی در اختیار مالی نیست.
- مدیریت فقط نظارت خواندنی دارد و هیچ mutation انبار یا مالی از مسیر G02 انجام نمی‌دهد.
- mutation فیزیکی انبار نباید به capabilityهای `r1.g05.*` نگاشت شود. Worker/API مرز
  قطعی Authorization است و پنهان‌سازی UI جای آن را نمی‌گیرد.
- هر mutation باید سازمان‌محور، Ownership-Cycle-scoped، auditable، idempotent، دارای
  source identity canonical و در برابر نشت بین چرخه‌ها محافظت‌شده باشد. اثر پولی فقط از
  Financial Spine ساخته می‌شود؛ عملیات fact مالی و مالی state فیزیکی را مستقیماً ویرایش نمی‌کند.

مدل هدف باید این زنجیره‌ها را پشتیبانی کند:
- Purchase / source
- Receipt / lot
- Reservation
- Issue / withdrawal
- Installation
- Removal
- Return
- Supplier return
- Warranty replacement
- Transfer
- Scrap / salvage
- Custody

هر Movement باید Actor، source/destination، item/SKU، quantity/unit، تاریخ و در صورت لزوم Vehicle + Ownership Cycle داشته باشد.

موجودی منفی بدون Workflow مجاز نیست. Concurrent issue باید در سطح دیتابیس/Transaction ایمن باشد.

فاکتور تأمین‌کننده، Receipt و مصرف خودرو باید قابلیت Trace به یکدیگر داشته باشند.

## پیمانکار/تأمین‌کننده

طرف‌حساب باید Canonical Party باشد. Role او (تأمین‌کننده قطعه، مکانیک، صافکار، نقاش، برق‌کار، سپرساز، تودوز، شیشه، کارواش و...) می‌تواند متعدد/زمانی باشد.

Invoice، Advance، Partial payment، Credit، Return، Discount، Warranty/Rework و Ending balance باید از Factهای واقعی قابل بازسازی باشند.

## Yearbook / سالنامه

سالنامه «دفتر متن آزاد» نیست؛ Timeline عملیاتی روزانه مجموعه است.

هر رویداد سالنامه در صورت مرتبط بودن باید به این مفاهیم Link شود:
- Vehicle / Ownership Cycle
- Task / Work order
- Performer
- External party / contractor
- Part / inventory movement
- Expense / supplier invoice / payment claim
- Handover / vehicle location/status
- Attachment/photo
- Follow-up / pending action

### Actor semantics

`توسط X` معمولاً Performer/Runner است، نه Payer. پرداخت باید فیلد/رکورد مالی جدا داشته باشد.

### تاریخ

گزارش تاریخی اگر دیرتر وارد شد باید در گزارش روز و عملکرد بر اساس `event_date` دیده شود، نه صرفاً `created_at`.

Date/time utility مشترک باید Business timezone، Jalali display و تفاوت event/created/bank/accounting dates را برای Web و Client آینده یکسان نگه دارد.

### تعطیلی و ساعات

برای Simulation آینده، جمعه و تعطیل رسمی تعطیل‌اند و پنجشنبه‌ها کار عادی تا 15:00 است؛ رویداد تعطیل باید Emergency/approved باشد یا به روز کاری موکول شود. این Rule باید Configurable باشد تا Installation مشتری دیگر بتواند تقویم متفاوت داشته باشد.

## عملکرد کارکنان

Performance dashboard نباید صرفاً تعداد فرم ثبت‌شده توسط Creator را بشمارد. Performer، Task outcome، due/on-time، approval/rework و Business event date باید جدا باشند. تاریخچه Legacy/imported نباید به‌اشتباه عملکرد جاری شخص را زیاد کند.
