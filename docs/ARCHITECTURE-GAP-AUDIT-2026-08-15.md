# ممیزی شکاف معماری پیش از شبیه‌سازی ۱۴۴روزه

تاریخ: 2026-08-15  
مبنای سورس: `main@51b1685e28dc3002b30b07ccd3dc5f4cb9ff3d28`  
هدف: مشخص‌کردن موانعی که باعث می‌شوند شبیه‌سازی ۷۰ خودرو / ۱۴۴ روز نتیجه غیرقابل اعتماد تولید کند.

## جمع‌بندی

نسخه فعلی برای Pilot محدود و ثبت‌های ساده، کنترل‌های مفیدی دارد: Domain routing برای شش فرم، جلوگیری از موجودی منفی، Reconciliation غیرحذفی بانک، Audit، Role gating، پرونده خودرو و Closure کنترل‌شده. با این حال مدل فعلی هنوز برای واقعیت چرخه‌ای پارساکار آماده نیست. مهم‌ترین مشکل این است که چند مفهوم زمانی/اقتصادی به یک رکورد ثابت خودرو متصل شده‌اند؛ در نتیجه تعویض پلاک، بازیافت پلاک، خرید مجدد همان خودرو، امانی، چند دوره سود و گزارش تاریخی در حجم واقعی می‌توانند به هم مخلوط شوند.

شبیه‌سازی Production تا رفع P0های این سند متوقف می‌ماند.

---

## P0-01 — هویت خودرو به مدل زمانی تبدیل نشده

### وضع فعلی

- جدول `vehicles` از ابتدا `plate` اجباری دارد و migration اولیه روی آن Unique Index ساخته است.
- API ایجاد خودرو نیز وجود `id` یا `plate` تکراری را رد می‌کند.
- `vehicle_identity_details` شماره شاسی و موتور دارد، اما VIN کاملِ تأییدشده و uniqueness هویتی ندارد.
- تاریخچه تخصیص پلاک وجود ندارد.

### اثر

- پلاکی که پس از فک روی خودروی دیگری نصب شود قابل ثبت صحیح نیست.
- دو خودروی متفاوت از یک تأمین‌کننده با پلاک تکراری ممکن است به مدل فعلی نخورد.
- تعویض چندباره پلاک یک خودرو Timeline canonical ندارد.
- گزارش‌های قدیمی با پلاک سابق قابل Resolve مطمئن نیستند.

### اصلاح

Foundation migration 0028 در PR #77 اضافه شده است:
- `vehicle_asset_identities`
- `vehicle_plate_assignments`
- `vehicle_operational_aliases`
- conflict views
- Full VIN uniqueness برای VIN تأییدشده ۱۷ کاراکتری

پلاک از این پس باید Cache نمایشی/زمانی باشد، نه کلید Asset.

---

## P0-02 — یک خودرو فقط یک چرخه فروش/Closure دارد

### وضع فعلی

`vehicle_closures.vehicle_id` یکتا است. Closure نهایی `sold=1` می‌کند و Vehicle را بایگانی می‌کند.

### اثر

یک خودروی فیزیکی که بعداً دوباره توسط پارساکار خریداری شود، نمی‌تواند Cycle دوم و سوم مستقل داشته باشد بدون ساخت Vehicle تکراری یا شکستن Closure قبلی.

### اصلاح

- `vehicle_ownership_cycles`
- اتصال Deal و Closure به Cycle
- Closure آینده باید cycle-aware شود؛ Vehicle Asset نباید terminal شود، فقط Cycle بسته شود.

---

## P0-03 — سود فعلی Cycle-aware نیست

### وضع فعلی

`vehicle_profit_summary_v19` تمام خریدها، فروش‌ها، فاکتورها و هزینه‌ها را بر اساس `vehicle_id` جمع می‌کند.

### اثر

اگر یک VIN سه بار خرید/فروش شود، قیمت خرید Cycle 1، هزینه Cycle 2 و فروش Cycle 3 در یک محاسبه جمع می‌شوند.

### اصلاح

دو گزارش لازم است:

1. Cycle P&L — فقط اقتصاد یک Ownership Cycle.
2. Vehicle Lifetime — تاریخچه تجمیعی Asset بدون استفاده به‌عنوان سود یک معامله.

هر Deal/Invoice/Expense/Financial allocation مرتبط با خودرو باید در نهایت `ownership_cycle_id` داشته باشد.

---

## P0-04 — شش فرم هنوز Event واحد اجباری ندارند

### نقاط مثبت فعلی

Forms Center برای هر ثبت:
- `business_forms`
- `domain_records`
- `domain_submission_routes`
- domain-specific row
- Audit

می‌سازد و `sourceSubmissionId` برای retry/idempotency دارد.

### شکاف

یک اتفاق واقعی مانند «خرید باتری توسط داریوش، پرداخت از ملت، ورود انبار و نصب روی خودرو» می‌تواند هنوز به‌صورت چند ثبت مستقل با روابط متنی تولید شود.

### اثر

سالنامه، فاکتور، انبار و بانک می‌توانند هر کدام به‌تنهایی صحیح باشند ولی درباره یک Reality Event با هم اختلاف داشته باشند.

### اصلاح

یک `operational_event_id` / `economic_event_id` umbrella لازم است تا Projectionهای مختلف به یک منشأ مشترک متصل شوند. Form submission خود Event نیست؛ یک Event ممکن است چند Form/Projection داشته باشد.

---

## P0-05 — Actor semantics هنوز عمدتاً متنی است

نمونه فیلدها:
- `performed_by`
- `external_party`
- `delivered_by`
- `handed_to`
- `supplier_name`
- `counterparty`

### اثر

«توسط داریوش» ممکن است با «پرداخت توسط داریوش» اشتباه شود؛ یک شخص با چند املاء به چند مانده تبدیل می‌شود؛ Performance و بدهی کارمند از متن استخراج می‌شود.

### اصلاح

برای Eventهای canonical شناسه‌های جدا لازم است:
- creator_user_id
- performer_person_id
- payer_party/person_id
- approver_user_id
- reviewer_user_id
- custodian_person/party_id
- assignee_user_id
- supplier_party_id
- customer_party_id

متن نمایشی برای Evidence حفظ می‌شود ولی رابطه canonical بر ID است.

---

## P0-06 — مدل چک، اقساط و پرداخت ثالث ساختاریافته نیست

### وضع فعلی

در قرارداد:
- Payment plan به‌صورت `schedule_text`
- Checks به‌صورت `check_text`
- Obligations به‌صورت متن

### اثر

سناریوهای زیر قابل Reconcile دقیق نیستند:
- ۱۲ چک با سررسید مستقل
- برگشت یک چک
- جایگزینی چک با وجه نقد
- پرداخت ضامن
- وصول جزئی
- چک جایگزین
- پرداخت ۲۸ شخص ثالث برای یک خریدار

### اصلاح

جداول first-class برای installment/check/payment instrument و payer authorization لازم است، با status history غیرحذفی.

---

## P0-07 — امانی و تسویه مالک به Cycle اقتصادی مستقل نیاز دارد

`purchase_contract` نوع «امانی» را می‌شناسد، اما Settlement کامل مالک/کمیسیون/هزینه قابل کسر/پرداخت مستقیم مشتری به مالک، مدل first-class کافی ندارد.

### اصلاح

Ownership cycle نوع `امانی` باید شامل:
- owner party
- minimum owner proceeds / settlement rule
- company commission rule
- owner-responsible costs
- direct-to-owner receipts
- final owner settlement
- returned-unsold close reason

باشد.

---

## P0-08 — Provenance انبار برای Stress Test کافی نیست

### نقاط مثبت

- موجودی منفی رد می‌شود.
- before/delta/after Audit ساخته می‌شود.
- item registry از name+unit استفاده می‌کند.

### شکاف

Movement enum فعلی فقط ورود، خروج نصب، تحویل امانی پیمانکار، برگشت قطعه کهنه و برگشت انبار را پوشش می‌دهد.

### موارد موردنیاز

- Purchase order / receiving
- supplier/lot/source
- reservation / release
- rejection on receipt
- supplier return
- warranty replacement
- scrap/salvage
- vehicle-to-vehicle transfer
- temporary contractor custody
- stock shortage / later found
- invoice → receipt → issue → installation chain

بدون این زنجیره نمی‌توان از موجودی صفر، منشأ هر قطعه مصرفی را اثبات کرد.

---

## P1-01 — تاریخچه فرم در UI بریده می‌شود

Forms bootstrap فقط ۳۰۰ فرم آخر را می‌گیرد.

شبیه‌سازی ۱۴۴ روزه چند هزار Form خواهد داشت، بنابراین فرم‌های قدیمی از UI ناپدید می‌شوند بدون اینکه حذف شده باشند.

### اصلاح

Cursor pagination + date/type/vehicle/person filters + server-side counts.

---

## P1-02 — Finance و Dossier نیز LIMIT ثابت دارند

Finance bootstrap و dossierها چند LIMIT ثابت 100/150/500/1000/2000 دارند.

### اصلاح

Pagination برای لیست و Aggregate جداگانه در DB؛ Frontend نباید از صفحه اول برای جمع کل استفاده کند.

---

## P1-03 — تاریخ رخداد و تاریخ ثبت در بعضی KPIها مخلوط است

نمونه: گزارش تعداد Daily Almanac سی روز اخیر از `business_forms.created_at` استفاده می‌کند، نه `entry_date` یا event date؛ و گروه‌بندی آن بر `created_by` است، نه لزوماً performer.

### اثر

اگر در ۲۰ مرداد گزارش ۱۰ فروردین را وارد کنیم، Performance مرداد را بالا می‌برد و فروردین را کم نشان می‌دهد.

### اصلاح

برای هر Domain باید جدا شود:
- occurred/event date-time
- document date
- bank occurred/posting date
- accounting posting date
- system created_at
- updated_at

KPI باید تعریف صریح داشته باشد.

---

## P1-04 — Test Run namespace وجود ندارد

برای اجرای Production simulation باید همه رکوردهای آزمایشی به یک Run canonical متصل شوند. استفاده از نام `TEST` یا جست‌وجوی رشته برای Cleanup قابل قبول نیست.

### اصلاح

`simulation_runs` + `simulation_entity_links` و در جاهای حساس direct `test_run_id`/`simulation_run_id`.

Cleanup باید dependency-aware، audit‌شده و قابل Validate باشد. Full Restore فقط Disaster Recovery است.

---

## P1-05 — RBAC در چند لایه تکرار شده است

تعریف نقش‌ها در Worker جدید و Legacy Core وجود دارد. این ساختار خطر Drift دارد.

### اصلاح

یک policy module/contract مرکزی برای:
- page access
- API access
- field-level finance redaction
- forms create/view
- export/search/AI

لازم است.

Permission خانم زهرا نوعی قبل از Simulation عمداً گسترده نمی‌شود؛ تست‌های Role باید نشان دهند کمبود واقعی کجاست.

---

## P1-06 — عملیات چندمرحله‌ای نیازمند Atomicity review است

Structured forms از D1 `batch` برای گروهی از تغییرات استفاده می‌کنند که نقطه قوت است. بعضی مسیرهای Legacy برای شکست عملیات، رکورد تازه‌ساخته‌شده را در `catch` با DELETE جبرانی پاک می‌کنند.

### اصلاح

مسیرهای چندمرحله‌ای خودرو/مالی/انبار باید از نظر idempotency، retry و partial failure یک‌به‌یک بازبینی شوند. هر عملیات اقتصادی باید یا کامل Commit شود یا وضعیت Recovery صریح داشته باشد.

---

# ترتیب اصلاح مصوب

## مرحله A — Vehicle Identity Foundation
- Migration 0028
- VIN registry
- temporal plates
- operational aliases
- ownership cycles
- SQL regression tests

وضعیت: در PR #77 آغاز شده، Production ممنوع تا تکمیل API.

## مرحله B — Cycle-aware APIs
- vehicle create/intake
- VIN resolver
- plate change/release/reassignment
- alias resolver by date
- reopen same asset into new cycle
- cycle-aware deal and closure
- cycle-aware P&L

## مرحله C — Canonical parties / actors / bank accounts

## مرحله D — Inventory provenance + structured checks/installments/consignment settlement

## مرحله E — Historical dates + pagination + server-side aggregates

## مرحله F — Simulation run + validators + selective cleanup

## مرحله G — Release gate

فقط بعد از A تا F:
1. CI کامل
2. Full D1 + referenced R2 backup
3. isolated restore + FK/quick_check
4. migration preflight
5. owner-approved Production deploy/migration
6. fresh pre-seed backup
7. شبیه‌سازی ۱۴۴ روزه

# معیار Go برای شبیه‌سازی

شبیه‌سازی تنها زمانی مجاز است که حداقل این تست‌ها سبز باشند:

- same VIN / 3 cycles
- 2 plate changes on same vehicle
- reused plate across different vehicles by time
- same supplier + same plate + different VIN
- ambiguous `345` alias escalation
- historical alias resolution
- cycle P&L isolation
- 500+ forms pagination
- zero-opening inventory provenance
- third-party multi-payment reconciliation
- selective simulation cleanup
- role/field leakage tests
- full FK/quick_check
