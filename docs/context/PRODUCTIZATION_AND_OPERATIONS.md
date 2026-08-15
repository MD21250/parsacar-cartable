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

## Shared core vs customer configuration

### Shared/reusable
- source code
- migrations/schema versioning
- domain APIs/UI components
- search/reporting engine
- Role/Capability framework
- workflow engine
- Developer/Ops Console code
- tests, CI/CD templates
- provisioning tooling

### Per installation
- branding/logo/theme
- users/Position occupants
- bank accounts
- warehouses/locations
- contractors/master data
- fiscal/numbering/calendar preferences
- workflow/approval settings
- enabled modules/features
- notification preferences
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
9. run health/integrity checks
10. record app/schema/config/deployment receipt

## GitHub / release safety

- Repository Source of Truth است.
- `main` stable/tested/deployable بماند.
- هر Task یک Branch کوتاه؛ direct-to-main ممنوع.
- `npm test` قبل Review/Merge.
- Material change باید Changelog/PR impact داشته باشد.
- Generated/runtime/backup/real-data artifacts وارد Repo نشوند.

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
- finance allocation mismatch
- inventory provenance mismatch
- partnership validation gap
- R2 referenced/missing/orphan summary
- search index/read-model drift
- notification/job backlog
- last verified backup receipt and age
- simulation/test-run leftovers

Developer Console نباید arbitrary Production SQL textbox یا نمایش Secret ایجاد کند.

## Development environments

- Chat/Work برای Requirement، architecture، audit و تصمیم محصول مناسب است.
- Codex/Desktop/local repo برای refactor سنگین، terminal، tests، Git و Cloudflare/Wrangler مناسب‌تر است.
- Environment جدید نباید با حافظه شخصی Agent کار کند؛ ابتدا `AGENTS.md` + `docs/context/` + Issues/PRs را بخواند.

## Simulation gate

شبیه‌سازی 144 روز / 70 خودرو فقط بعد از Foundationهای P0، cross-domain validators، Test namespace/cleanup، read-only Ops diagnostics و Backup تازه اجرا شود. Seed قبل از این Gate ممنوع است.