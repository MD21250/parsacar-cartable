# Architecture V2

## Strategy

پروژه نیاز به Big-bang rewrite از صفر ندارد؛ مسیر مورد تأیید **controlled core rewrite / strangler migration** است.

Production و سرمایه موجود (Auth, RBAC, migrations, CI/CD, backup workflow, tests) حفظ می‌شوند؛ Domain logic به‌تدریج از مسیرهای Legacy به سرویس‌های Canonical و ماژولار منتقل می‌شود. مسیر Legacy فقط Adapter موقت است و پس از parity/integrity test کنار می‌رود.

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
  platform/
    auth/
    rbac/
    audit/
    idempotency/
    dates/
    d1/
    r2/
    normalization/
```

نام فایل دقیق می‌تواند تغییر کند، ولی Business rule نباید دوباره در چند فایل Legacy کپی شود.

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
Bank facts, canonical accounts, allocations, reconciliation, checks/installments, third-party payer, refunds/reversals, consignment settlement.

### Inventory
Master item + source/receipt/lot + reservation/issue/install/return/warranty/scrap/transfer.

### Search/Reports
Read models فقط؛ با rebuild و drift validation.

## Migration order

1. Vehicle identity / cycles / intake / closure
2. Position/Role/Capability and person independence
3. structured Master Data + Searchable Select foundation
4. canonical Party + Actor semantics
5. canonical Event envelope + event-time semantics
6. Finance/contracts/inventory integrity
7. Partnership workflow
8. Design System + incremental UI migration
9. Search
10. Reporting
11. Developer/Ops diagnostics
12. reusable installation proof
13. Production migration validation + 144-day simulation

## API rules

- New canonical behavior باید یک implementation اصلی داشته باشد.
- Legacy endpoint می‌تواند Adapter باشد، ولی نباید Rule دوم ایجاد کند.
- Validation/RBAC/Audit در server-side service انجام شود.
- برای عملیات خطرناک Idempotency key / transaction / invariant check لازم است.

## Database rules

- additive migrations
- stable IDs and bridges for legacy records
- explicit constraints/triggers where invariants critical are concurrency-sensitive
- integrity views/queries برای یافتن missing link/conflict
- backfill باید deterministic و audit/retry-safe باشد

## Release gate

Schema جدید به‌تنهایی دلیل Deploy نیست. Writer/Reader/API/Testهای مربوط باید با آن مهاجرت کرده باشند. PRی که Migration دارد ولی runtime قدیمی هنوز invariant جدید را نقض می‌کند، Production-ready نیست.