# Productization and Operations

## Deployment model

هدف محصول:

> **Reusable single-tenant application with multi-instance deployment**

هر مشتری/مجموعه یک نصب مستقل دارد:
- Domain/custom hostname مستقل
- Worker/runtime مستقل یا configuration مستقل طبق معماری Release
- D1 مستقل
- R2 مستقل
- Secrets مستقل
- Users/Banks/Inventory/Files/Audit مستقل

پارساکار یک Tenant row کنار مشتری دیگر در یک دیتابیس مشترک نیست.

## Product delivery model

فعلاً **Web-first** هستیم. Web responsive باید زودتر به استفاده روزانه واقعی برسد. Android و Clientهای Native بعداً به همان Core وصل می‌شوند و نباید Business Logic مستقل بسازند.

این تصمیم دو هدف را همزمان حفظ می‌کند:
1. زمان تحویل Web طولانی نشود؛
2. اضافه‌شدن Android، SMS collector یا Integration آینده نیازمند بازنویسی Backend نباشد.

جزئیات قرارداد در `FUTURE_CLIENTS_AND_INTEGRATIONS.md` و #89 است.

## Shared core vs customer configuration

### Shared/reusable
- source code
- migrations/schema versioning
- canonical domain/application APIs
- UI component/design system
- search/reporting engine
- Role/Capability framework
- workflow engine
- notification/attachment/integration abstractions
- Developer/Ops Console code
- tests, API contract tests and CI/CD templates
- provisioning tooling

### Per installation
- branding/logo/theme
- users/Position occupants
- bank accounts
- warehouses/locations
- contractors/master data
- fiscal/numbering/calendar/timezone preferences
- workflow/approval settings
- enabled modules/features
- notification channels
- integration configuration
- future Android/SMS feature enablement
- domain, D1, R2, secrets

Customer-specific behavior should use Configuration/Feature flag/Extension point، نه Fork دائمی Core.

## Provisioning target

نصب جدید باید بدون تغییر Core source قابل ایجاد باشد:
1. create/select D1
2. run migrations
3. create/select R2
4. create runtime/Worker
5. bind resources/secrets
6. configure domain
7. load organization/install config
8. create initial admin/roles/positions/master settings
9. configure enabled modules/integration adapters
10. run health/integrity checks
11. record app/schema/config/deployment receipt

## Integration/product extension rule

Provider جدید نباید Domain model را Provider-specific کند.

نمونه‌ها:
- Sepidar
- bank statement importer
- future official bank API
- future Android SMS collector
- CSV/XLSX imports/exports
- future webhook/export destination

هرکدام Adapter/Mapping خودش را دارد و با Canonical IDs/Events کار می‌کند.

## GitHub / release safety

- Repository Source of Truth است.
- `main` stable/tested/deployable بماند.
- هر Task یک Branch کوتاه؛ direct-to-main ممنوع.
- `npm test` قبل Review/Merge.
- Material change باید Changelog/PR impact داشته باشد.
- Generated/runtime/backup/real-data artifacts وارد Repo نشوند.
- تغییر API critical باید Contract/regression test داشته باشد.

## D1 / Production safety

- Production D1 reset/delete/recreate/replace ممنوع.
- Migration افزایشی، idempotent و retry-safe.
- قبل هر Production migration: Backup کامل و Verify مستقل.
- Deploy Production فقط بعد از explicit owner approval و preflight.
- Full restore از Backup مسیر Disaster Recovery است، نه cleanup عادی.

## Developer & Operations Console

سطح فنی جدا از Dashboard کسب‌وکار؛ Read-only by default.

حداقل قبل Stress Test:
- app version / Git SHA / environment / deployment identity
- schema/migration state
- D1 connectivity + FK/integrity summaries
- vehicle identity/cycle gaps
- finance allocation/reconciliation mismatch
- inventory provenance mismatch
- partnership validation gap
- R2 referenced/missing/orphan summary
- search index/read-model drift
- notification/job/outbox backlog
- ingestion/parser/integration failures
- API error/latency summaries
- idempotency/retry anomalies
- device/session summary in future, without secrets
- last verified backup receipt and age
- simulation/test-run leftovers

Developer Console نباید arbitrary Production SQL textbox یا نمایش Secret ایجاد کند.

## Data lifecycle

معماری باید امکان رشد چندساله داده را بدون Hard delete تاریخچه بدهد:
- master data غیرفعال شود ولی Historical FK نشکند؛
- Audit/financial/vehicle history حفظ شود؛
- Attachment retention قابل Config باشد؛
- Archive/export strategy برای داده‌های قدیمی وجود داشته باشد؛
- تغییر Label/نام موجودیت تاریخچه را خراب نکند.

## Development environments

- Plus Chat/Work برای Requirement، architecture، audit، UX و تصمیم محصول مناسب است.
- Pro Codex/Desktop/local repo برای refactor سنگین، terminal، tests، Git و Cloudflare/Wrangler مناسب‌تر است.
- Environment جدید نباید با حافظه شخصی Agent کار کند؛ ابتدا `AGENTS.md` + `docs/context/` + Issues/PRs را بخواند.

## Web operational delivery

نباید منتظر Android، Search/Reporting کامل یا تمام Featureهای تجاری آینده بمانیم تا Web قابل استفاده شود. یک Web release کنترل‌شده زمانی مجاز است که Flowهای فعال از نظر Canonical identity، RBAC، Audit، Integrity، UX، Backup و Smoke test امن باشند. Feature ناقص باید صریحاً Disable/Unavailable باشد.

## Simulation gate

شبیه‌سازی 144 روز / 70 خودرو فقط بعد از Foundationهای P0، cross-domain validators، Test namespace/cleanup، read-only Ops diagnostics و Backup تازه اجرا شود. Seed قبل از این Gate ممنوع است.

## Deferred future features

فعلاً ساخته نمی‌شوند:
- native Android UI
- Android SMS collector
- native push/FCM
- full offline sync
- public API product
- arbitrary plugin marketplace
- shared multi-tenant SaaS database

فقط معماری لازم برای افزودن امن آنها حفظ می‌شود.