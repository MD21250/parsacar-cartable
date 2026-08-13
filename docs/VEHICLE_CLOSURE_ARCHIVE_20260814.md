# Vehicle Closure & Active Archive Gate — 2026-08-14

## Purpose

Close the final lifecycle gap without deleting sold-vehicle history. The canonical target is:

`Sale deal → confirmed bank collection → customer handover → resolved obligations → plate transfer decision → Active Archive`

## Source rules

A sold vehicle file may close only after collection, plate transfer, debts and obligations are resolved/determined. The file is never deleted; it remains in active archive with its prior tasks, documents, movements, invoices, bank links, costs and audit trail.

## Server-side close prerequisites

The archive endpoint is manager-only and requires all of the following:

1. stable vehicle record exists;
2. a canonical `vehicle_deals` sale deal exists;
3. customer handover movement exists (`تحویل به مشتری`);
4. confirmed bank-statement reconciliations allocated to that sale deal cover at least the full sale price;
5. all `legal_obligations` for the vehicle are `تسویه‌شده` or `لغوشده`;
6. every open `deal_obligations` row for the sale deal is explicitly listed for resolution by the manager in the same close request;
7. plate transfer is explicitly `انجام‌شده` or `نیاز ندارد`; the latter requires an explanatory closure note.

The endpoint does not infer collection from a contract, handwritten note, financial claim or unconfirmed transaction.

## Effects of successful close

- create one immutable `vehicle_closures` snapshot;
- mark explicitly confirmed sale-deal obligations complete;
- set the sale deal delivery status to `بسته‌شده`;
- update the latest legacy `sales_operations` row when one exists;
- set vehicle lifecycle to `بایگانی`, status to `فروخته و بسته‌شده`, `sold=1`;
- retain all historical rows and dossier access;
- create an audit record;
- retries return the existing closure instead of creating a duplicate.

## Legacy bypass protection

Directly setting `sales_operations.status = بسته‌شده` is blocked. Final closure must pass through the canonical archive endpoint so the prerequisites cannot be bypassed by UI or direct API use.

## Production safety

Migration `0027_vehicle_closure_archive.sql` is additive and idempotent. This development work does **not** authorize or apply the migration to Production. Production migration remains a separate backup/preflight/owner-approved operation.
