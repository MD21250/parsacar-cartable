# Architecture V2

## Strategy

پروژه نیاز به Big-bang rewrite از صفر ندارد؛ مسیر مورد تأیید **controlled core rewrite / strangler migration** است.

Production و سرمایه موجود (Auth, RBAC, migrations, CI/CD, backup workflow, tests) حفظ می‌شوند؛ Domain logic به‌تدریج از مسیرهای Legacy به سرویس‌های Canonical و ماژولار منتقل می‌شود. مسیر Legacy فقط Adapter موقت است و پس از parity/integrity test کنار می‌رود.

## Delivery strategy — Web-first, future-ready

هدف نزدیک، رساندن **Web responsive** به استفاده واقعی روزانه پارساکار است. Android/native client اکنون ساخته نمی‌شود.

اما Web نباید محل اصلی Business Logic باشد. معماری از همین حالا Client-agnostic است:

```text
Web ────────────┐
Future Android ─┤
Future Client ──┤ → Versioned API / Application Services → Canonical Domain Core → D1 / R2
Imports ────────┤
Future adapters ┘
```

تمام Ruleهای مالی، خودرو، انبار، Workflow، Validation، RBAC، Audit و Idempotency باید در Server-side domain/application layer enforce شوند تا Client آینده فقط همان Core را مصرف کند.

جزئیات در `FUTURE_CLIENTS_AND_INTEGRATIONS.md` و Issue #89 ثبت شده است.

## Target module boundaries

ساختار مفهومی هدف:

```text
src/
  domains/
    vehicles/
    parties/
    events/
    tasks/
    contracts/
    finance/
    inventory/
    partnerships/
    search/
    reports/
  application/
    commands/
    queries/
    api-contracts/
  integrations/
    imports/
    exports/
    notifications/
    banking/
    sepidar/
  platform/
    auth/
    rbac/
    audit/
    idempotency/
    jobs-outbox/
    dates/
    money/
    d1/
    r2/
    normalization/
```

نام فایل دقیق می‌تواند تغییر کند، ولی Business rule نباید دوباره در چند فایل Legacy یا Client کپی شود.

## Canonical foundations

### Vehicles
Vehicle Asset + full VIN + temporal plates + operational aliases + Ownership Cycles.

### Parties
یک Party canonical برای شخص/شرکت؛ roleهای buyer/seller/supplier/partner/payer/... به آن Link می‌شوند.

### Events
یک envelope برای رویداد واقعی و linkage بین Form/Yearbook/Task/Inventory/Finance.

### Roles
Position/Role/Capability/Delegation/Queue؛ بدون person-ID hard-code.

### Finance
Bank facts, canonical accounts, transaction/source candidates, allocations, reconciliation, checks/installments, third-party payer, refunds/reversals, consignment settlement.

### Inventory
Master item + source/receipt/lot + reservation/issue/install/return/warranty/scrap/transfer.

### Search/Reports
Read models فقط؛ با rebuild و drift validation.

### Application/API layer
Command/Queryهای canonical بین Client و Domain. UI-specific payload یا browser session mechanics نباید Business contract باشند.

### Integrations
Bank import، Sepidar، future Android SMS، export target و providerهای بیرونی از طریق Adapterهای جدا؛ provider-specific fields نباید Core domain را کنترل کنند.

## Cross-client platform requirements

از همین حالا، بدون ساخت Android:
- API versioning و machine-readable errors
- server-side pagination/filter/search
- API contract tests برای Workflowهای مهم
- retry-safe/idempotent writes
- authentication/session abstraction compatible with future device sessions
- notification intent جدا از delivery channel
- canonical attachment/media service over R2
- lightweight outbox/job boundary
- ingestion/source metadata + dedupe/reconciliation semantics
- centralized timezone/Jalali/money/Persian normalization
- configuration/feature flags برای Installation-specific behavior

## Migration order

1. Vehicle identity / cycles / intake / closure
2. Position/Role/Capability and person independence
3. structured Master Data + Searchable Select foundation
4. canonical Party + Actor semantics
5. canonical Event envelope + event-time semantics
6. API/application-service + retry/idempotency + client/integration seams (#89)
7. Finance/contracts/inventory integrity
8. Partnership workflow
9. Design System + priority UI migration + **Web operational gate**
10. Search
11. Reporting
12. Developer/Ops diagnostics
13. reusable installation proof
14. Production stress validation + 144-day simulation

Search/Reporting/Android آینده نباید شرط مصنوعی برای اولین Web release قابل اتکای روزانه باشند؛ قابلیت ناقص باید Disable شود، نه اینکه انتشار هسته سالم را بی‌دلیل متوقف کند.

## API rules

- New canonical behavior باید یک implementation اصلی داشته باشد.
- Legacy endpoint می‌تواند Adapter باشد، ولی نباید Rule دوم ایجاد کند.
- Validation/RBAC/Audit در server-side service انجام شود.
- برای عملیات حساس Idempotency key / transaction / invariant check لازم است.
- Error codes باید برای Web و Client آینده قابل مصرف باشند.
- Critical API contracts باید regression/contract test داشته باشند.
- API نباید به DOM، صفحه خاص یا label نمایشی به‌عنوان Identifier وابسته باشد.

## Jobs and side effects

Notification، Search indexing، Report refresh، Import/Export، Reconciliation و Attachment processing باید Boundary قابل Retry داشته باشند. پیاده‌سازی اولیه می‌تواند synchronous/simple باشد، ولی Domain transaction نباید به Side effect غیرقابل‌بازیابی وابسته شود.

## Database rules

- additive migrations
- stable IDs and bridges for legacy records
- explicit constraints/triggers where invariants critical are concurrency-sensitive
- integrity views/queries برای یافتن missing link/conflict
- backfill باید deterministic و audit/retry-safe باشد
- money floating-point ممنوع؛ Rial/Toman policy صریح
- event/created/bank/accounting time semantics از هم تفکیک شوند
- provider-specific external IDs/mappings در integration boundary نگهداری شوند

## Release gate

Schema جدید به‌تنهایی دلیل Deploy نیست. Writer/Reader/API/Testهای مربوط باید با آن مهاجرت کرده باشند. PRی که Migration دارد ولی runtime قدیمی هنوز invariant جدید را نقض می‌کند، Production-ready نیست.

## Web operational gate

وب می‌تواند قبل از کامل‌شدن Android/Search/Reporting پیشرفته وارد استفاده کنترل‌شده روزانه شود، به شرط اینکه Flowهای فعال:
- Canonical data contract داشته باشند؛
- Server-side RBAC/validation/audit داشته باشند؛
- Vehicle/Finance/Inventory invariantهای مربوط را نقض نکنند؛
- در حجم واقعی Dashboard/Form قابل استفاده باشند؛
- Responsive mobile Web کار کند؛
- Backup/preflight/smoke gates را بگذرانند.