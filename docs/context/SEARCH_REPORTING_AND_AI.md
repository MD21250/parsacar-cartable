# Search, Reporting, Attachments and AI

## Global Search

یک جست‌وجوی سراسری باید تمام محتوای مجاز کاربر را بگردد و Result را با Domain/Section مشخص نمایش دهد.

حداقل دامنه:
- Vehicle Asset، VIN، پلاک فعلی/تاریخی، Alias، Cycle
- People/Parties
- Tasks/notes/comments
- Yearbook/events
- Contracts/obligations/checks
- Supplier invoices + lines
- Inventory items/movements
- Finance/bank/reconciliation identifiers
- Vehicle movement/handover
- Attachment metadata: original filename, object key, caption, description, owning record

Result باید Deep-link، تاریخ، Context و snippet امن داشته باشد.

### معماری

Search باید Read Model باشد، نه Source of Truth.
ترکیب مطلوب:
- canonical search documents/index queue
- D1 FTS/full-text برای exact/keyword
- Persian normalization (ی/ي، ک/ك، اعداد، فاصله/نیم‌فاصله، plate/account normalization)
- semantic layer اختیاری برای meaning-based retrieval، با برگشت قطعی به Canonical entity
- incremental indexing + deterministic full rebuild

### امنیت

کاربر نباید از count، autocomplete، ranking یا snippet وجود داده‌ای را بفهمد که Permission دیدنش را ندارد.

## Section-specific Search

هر بخش Query/filter تخصصی خودش را دارد؛ مثال:
- Vehicles: VIN/plate/alias/cycle/status/location/seller/buyer/partner/date
- Finance: bank/account/reference/amount/date/counterparty/allocation/reconciliation
- Inventory: item/SKU/supplier/movement/custodian/vehicle/date
- Almanac: date/performer/vehicle/external party/event type/text
- Tasks: assignee/position/status/priority/due/text
- Attachments: filename/type/uploader/related entity/date

جست‌وجوی Vehicle در Operations باید روی Read path مجاز موجود توسعه یابد و فقط Vehicleهای موجود با Cycle فعال جاری را برگرداند. VIN به‌صورت partial و Uppercase، اجزای پلاک به‌صورت مستقل/ترکیبی، و نوع خودرو با Stable code فیلتر می‌شوند؛ هر Result به همان پرونده Cycle جاری Deep-link می‌شود.

## Reporting Center

Report باید از Canonical relational/read models ساخته شود، نه از Scrape کردن UI یا متن فرم.

خانواده‌های اصلی:
- Vehicle lifetime dossier: اولین تا دهمین+ ورود، تمام Cycleها، پلاک‌ها، هزینه‌ها، قطعات، بانک، اسناد، Task و Timeline
- Per-cycle P&L و Lifetime view جدا
- Person/Party ledger با تمام Roleهای مجاز
- Bank/account ledger با inflow/outflow/allocation/unallocated/transfer
- Inventory item ledger و provenance
- Staff/Yearbook performance
- Contractor/Supplier balance
- Partnership/consignment settlement
- Exception/integrity reports

هر عدد/ردیف باید Source ID و Drill-down داشته باشد. Server-side pagination/aggregation برای حجم بالا الزامی است.

## Attachments / R2

فایل باید به Canonical owning entity/event لینک باشد. Metadata قابل Search باشد. Attachment reference integrity باید کنترل شود:
- DB reference without object
- orphan object
- duplicate/retry
- MIME/type/size

هیچ URL/Secret حساس R2 نباید بدون Permission نشت کند.

## AI / Voice

AI/Voice دستیار عملیاتی است، نه Actor مستقل قطعی.

قواعد:
- Raw speech/text حفظ شود در صورت نیاز Audit.
- ساختار پیشنهادی تولید شود.
- ambiguity سؤال بسازد.
- ثبت مالی/انبار/Vehicle merge بدون Human confirmation مجاز نیست.
- پاسخ AI باید RBAC-aware باشد و داده مالی را به Role غیرمجاز ندهد.
- AI باید از Canonical search/report/context استفاده کند، نه اینکه Fact جدید از حدس بسازد.

مثال: «345 را بردم پیش چگینی» فقط زمانی به Vehicle لینک قطعی می‌شود که Alias + event time یک Candidate یکتا بدهد؛ وگرنه Confirmation لازم است.
