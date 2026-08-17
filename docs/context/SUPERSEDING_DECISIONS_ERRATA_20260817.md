# Parsacar — Superseding Decisions / Working-Note Errata — 2026-08-17

> Status: authoritative **within the pre-final working branch** when an older working note conflicts with a later explicit user decision. This is not yet canonical `main` architecture and is not implementation/deploy permission.

## 1. Bank-account legal ownership

**Supersedes older working text that said all current 12 accounts are legally manager-owned.**

Confirmed current reality:

- at least one current account is legally owned by **شرکت خودروهای کمک‌دار ایرانیان** and is used for official company receipts;
- other relevant accounts may be manager/personal accounts used operationally by Parsacar;
- account legal ownership and operational use must be separate fields in the canonical Financial Account model.

Any old statement equivalent to `all 12 accounts are personal/manager-owned` is stale and must not be implemented.

## 2. Parsacar management reality vs legal/tax entities

Parsacar is treated as one operational/economic management reality, while accounting/tax/document attribution may belong to different legal/tax entities.

Do not interpret this as permission to merge official books. The distinction is:

- Management/Economic View: integrated Parsacar business reality.
- Statutory/Tax View: separate taxpayer/legal-entity attribution and official records.

## 3. Vehicle identity

Any older plate-first/global-unique-plate assumption is superseded by:

- physical Vehicle Asset identity
- VIN/chassis authoritative external identity where available
- temporal plate assignments
- non-overlapping plate reuse
- multiple ownership cycles per physical vehicle
- cycle-aware finance/profit/partnership/close
- middle plate digits only as operational alias
- ambiguity never guessed

## 4. Capital provider vs vehicle partner

Any generic assumption that every person providing money is a vehicle partner is superseded by separate concepts:

- Vehicle Partnership / Equity Timeline
- Partner Current Account / Settlement
- Capital Arrangement / Financing / Managed Capital

## 5. Profit

Any single universal `profit` concept is superseded by distinct measures such as:

- direct economic vehicle profit
- management profit after allocated overhead
- estimated/allocated tax impact
- optional future inflation/benchmark-adjusted analytics
- statutory/tax profit bases where applicable

## 6. Precedence

Where this errata conflicts with an older file on `docs/unified-blueprint-working-notes-20260817`, use this order:

1. later explicit user decision
2. this errata + `PRE_FINAL_CONSOLIDATION_AND_LEGACY_BACKFILL_AUDIT_20260817.md`
3. session decision register / working notes
4. older exploratory documents

Before anything is promoted to `main`, all such working documents must be reconciled into one canonical Blueprint so implementation agents do not need to apply precedence rules manually.
