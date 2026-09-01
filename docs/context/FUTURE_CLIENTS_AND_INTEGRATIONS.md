# Future Clients and Integrations

## Delivery decision

پارسا‌کار فعلاً **Web-first** است. هدف نزدیک این است که Web responsive هرچه زودتر برای ثبت روزانه و حجم بالای داده‌های واقعی قابل اتکا شود.

Android، SMS collector، native push، full offline sync و Public API اکنون Featureهای Deferred هستند و نباید زمان تحویل Web را عقب بیندازند.

اما معماری باید از همین امروز **client-agnostic** باشد؛ یعنی Web فقط یک Client از Core باشد، نه محل اصلی Business Logic.

```text
Web Client ───────┐
Future Android ───┤
Future Client ────┤ → Versioned API / Application Services → Canonical Domain Core → D1 / R2
Imports/Adapters ─┤
Bank/SMS Sources ─┘
```

## 1. Application/API boundary

هر Mutation یا Query مهم باید از Service/API canonical عبور کند:
- validation
- RBAC/capability check
- audit
- idempotency
- business invariants
- domain event/outbox side effects

این Ruleها نباید فقط داخل JavaScript یک صفحه، Form handler یا Mobile client آینده باشند.

## 2. API evolution

- API canonical باید Versioning policy روشن داشته باشد.
- Errorها machine-readable و stable باشند.
- Pagination/filter/search contract باید server-side باشد.
- Critical workflows باید Contract test داشته باشند.
- Payload API نباید به DOM یا Component موقت Web وابسته باشد.

هدف این است که Android آینده یا Test client بتواند همان Workflow را بدون Import کردن UI Web اجرا کند.

## 3. Authentication and device readiness

Auth فعلی Web می‌تواند ادامه پیدا کند، ولی Authorization نباید به Cookie mechanics وابسته شود.

هسته باید بعداً بتواند Device session را بدون بازنویسی RBAC اضافه کند:
- session/device identity
- revoke/logout controls
- capability-based authorization
- short-lived/rotatable credentials where appropriate
- no long-lived secret embedded in a client

Native Android auth فعلاً ساخته نمی‌شود.

## 4. Notification abstraction

Business logic فقط Notification intent/event ایجاد می‌کند. Delivery channel جداست.

امروز: Web push / in-app
آینده ممکن است: Android native push، email یا channel دیگری

Notification delivery باید retry-safe، idempotent و دارای status باشد و failure آن نباید Business transaction را دوباره اجرا کند.

## 5. Attachments and media

عکس خودرو، فاکتور، سند، فایل و Voice باید از Attachment service مشترک عبور کنند:
- canonical owner/entity/event
- R2 object reference
- metadata
- upload authorization
- MIME/size validation
- integrity verification
- permission-safe download
- upload progress از Byteهای واقعی انتقال، همراه سرعت/ETA و مرحله جداگانه verification/final-link
- Original محفوظ در R2 و Preview مشتق‌شده قابل‌بازتولید (Thumbnail WebP برای عکس و Poster برای فیلم)
- خواندن Thumbnail/Poster برای Grid و دریافت Original فقط On-demand؛ Video delivery با `Range Request` و بدون Preload فایل کامل
- linkage نهایی اتمیک به `vehicle/cycle/intake` و retry idempotent بدون فایل/رویداد تکراری

Android آینده باید Camera/File را به همین Service متصل کند، نه Storage جدا.

انتقال شبکه در `100%` فقط Byte transfer را ثابت می‌کند. Client فقط پس از تأیید Object در R2، ثبت Metadata و اتصال D1 به Canonical owner می‌تواند وضعیت «تأیید شد» نشان دهد. Variantهای مشتق‌شده با کلید deterministic و Metadata والد ساخته می‌شوند تا Backfill آنها Additive و قابل تکرار باشد و اصل فایل بازنویسی یا حذف نشود.

## 6. Offline/retry readiness

Full offline sync فعلاً Deferred است، ولی Write API باید برای اینترنت ناپایدار موبایل آماده باشد:
- idempotency/request keys برای عملیات حساس
- stable IDs
- revision/version برای Concurrent editهای مهم
- deterministic conflict behavior
- explicit event timestamp vs created_at
- retry-safe server semantics
- پیش‌نویس و Upload صف‌شده باید در Device پایدار بماند و Resume با همان submission/idempotency key انجام شود

این آماده‌سازی از Duplicate هزینه/Task/Bank allocation در Client آینده جلوگیری می‌کند.

## 7. Jobs and outbox

Side effectهای قابل تأخیر باید Boundary مشخص داشته باشند تا بعدها Queue اضافه شود بدون بازنویسی Domain:
- notifications
- search indexing
- read-model/report refresh
- imports/exports
- reconciliation
- attachment processing
- future integration delivery

پیاده‌سازی اول می‌تواند ساده باشد؛ ولی Business transaction نباید به اجرای مستقیم و غیرقابل Retry همه side effectها وابسته شود.

## 8. Ingestion/source architecture

ورودی می‌تواند از منابع مختلف بیاید:
- Web form
- Bank statement import
- CSV/XLSX
- AI/Voice proposal
- Future Android SMS collector
- Future external API

ورودی خارجی ابتدا باید `candidate / proposal / source fact` باشد، مگر اینکه آن Source طبق Rule دامنه Authority قطعی داشته باشد.

هر Source record در صورت ارتباط باید metadata استاندارد داشته باشد:
- source type
- external/source reference
- received_at
- event/statement time if known
- parser/import version if applicable
- dedupe/idempotency key
- review/reconciliation state

Provider-specific payload باید جدا/adapter-level بماند و Domain table را آلوده نکند.

## 9. Future bank SMS collector

SMS بانکی آینده فقط Near-real-time candidate است، نه Bank Truth.

Sourceهای قابل تصور:
- `bank_statement`
- `android_sms`
- `manual`
- `external_api`

Candidate می‌تواند سریعاً از کاربر شرح، Vehicle Cycle، Party یا Expense purpose بگیرد؛ بعد Statement/Bank Fact آن را Reconcile و قطعی می‌کند.

OTP، رمز پویا یا Authentication SMS هیچ جای Domain مالی Parsacar نیست و نباید به Backend به‌عنوان تراکنش ارسال شود.

## 10. Integration adapters

Sepidar، Bank API، SMS parser، future webhook/export target و هر provider بیرونی باید Adapter داشته باشند.

Core باید مفاهیم عمومی را بشناسد، نه نام provider را. Mappingهای provider-specific، external IDs و sync cursors در لایه Integration نگهداری شوند.

## 11. Money, date and normalization

این موارد باید Shared platform utility باشند چون همه Clientها به آنها وابسته‌اند:
- Business timezone from installation config
- canonical timestamps + Jalali presentation
- event date vs created_at vs bank/accounting dates
- explicit Rial/Toman conversion policy
- no floating-point money
- integer/decimal-safe amounts
- Persian/Arabic digit normalization
- ی/ي، ک/ك، نیم‌فاصله، plate/account normalization

## 12. Configuration and feature flags

Featureهای آینده باید بتوانند بدون Fork Core فعال/غیرفعال شوند:
- Android/SMS collector enabled
- notification channels
- workflows/thresholds
- modules
- master data
- calendar
- integration endpoints

هر Installation مشتری آینده Configuration مستقل دارد.

## 13. Observability

Ops Console باید به‌تدریج این شاخص‌ها را هم ببیند:
- API error/latency
- idempotency/retry collisions
- job/outbox backlog
- ingestion/parser failure
- attachment failure
- integration sync/reconciliation gaps
- device/session summaries without secrets

## 14. Data lifecycle

برای آینده، تاریخچه کسب‌وکار باید با Archive/Inactive status مدیریت شود، نه شکستن Foreign Key یا Hard delete.

- inactive master data remains historically resolvable
- immutable/auditable history for material events
- attachment retention policy configurable
- export/archive path for long-term data

## 15. Explicitly deferred

این موارد اکنون ساخته نمی‌شوند:
- native Android business UI rewrite
- SMS permission/collector
- FCM/native push
- full offline synchronization engine
- public developer API product
- arbitrary plugin marketplace
- shared multi-tenant SaaS database

فقط Seamهای معماری آنها اکنون حفظ می‌شود.

## Future acceptance

وقتی یک ماه یا بیشتر بعد Android شروع شد، نباید نیاز باشد Vehicle، Finance، Inventory، Task، Role یا Event model دوباره طراحی شود. Android باید Client جدید همان Core باشد و Native layer فقط قابلیت‌هایی را اضافه کند که Browser به‌خوبی ارائه نمی‌دهد.
