# Parsacar — Additional Legacy Backfill: Control Protocols — 2026-08-17

> Status: supplement to `PRE_FINAL_CONSOLIDATION_AND_LEGACY_BACKFILL_AUDIT_20260817.md`. PRE-FINAL working material only.

A deeper scan of the curated chat 1–12 master found several concrete control protocols that should not disappear when the final Blueprint is written.

## 1. Company bank account was already present in the legacy master

The curated chat 1–12 data contains a Saman account explicitly recorded with legal owner `شرکت خودروهای کمک‌دار ایرانیان` and IBAN `IR750560081704004741628001`.

This independently confirms the user's newer correction that the older working statement `all 12 accounts are manager-owned` is stale.

Canonical rule remains: Financial Account legal owner and operational use are independent fields.

## 2. Insurance missing-data protocol

Legacy rule from chat 11:

- insurance information/date is requested at vehicle purchase/intake;
- if the date is missing, follow-up protocol was recorded as next day at 10, two days later, seven days later, then remain on the missing-information list;
- no guessing of an unknown insurance date.

Architecture consequence: missing insurance is an owned exception/work item, not a nullable field that silently disappears.

## 3. Insurance expiry protocol

Legacy controlled rule:

- T-10
- T-3
- T-1
- expiry day
- if renewal is still not registered, surface again in the next operating/chat/session context.

The final Notification/Rules engine should be capable of representing this schedule as configuration rather than hard-coded UI behavior.

## 4. Other expiring vehicle/legal documents

The legacy master also tracked items such as working power of attorney and technical inspection in vehicle-expiry control.

Architecture consequence: use a generic `Expiring Vehicle/Legal Credential` model with type-specific rules, rather than implementing insurance reminders as a one-off feature.

## 5. Issued-check reminder protocol

Legacy chat 11 contains amount-sensitive issued-check reminder rules:

- for checks **over 1 billion Toman**, preserve the historical control points recorded as `T-7`, `سه روز بعد`, and `T-1 at 09:30 and 16:00`;
- for checks **up to / equal to 1 billion Toman**, the legacy rule removed `T-7` while preserving the other control points.

The wording `سه روز بعد` must be preserved during migration until the final Rules Engine specification defines its exact anchor unambiguously. Do not silently reinterpret it.

## 6. Check instrument date vs agreed action deadline

Legacy check-register data distinguished the date written on the check from an agreed operational deadline/مهلت.

Architecture consequence: Check must keep distinct temporal fields such as:

- written/due date
- agreed registration/confirmation/action deadline
- actual registration/confirmation/clearance timestamps
- reminder schedule

Do not overload one `due_date` field for all check timing semantics.

## 7. Sayad / confirmation states

Legacy check control captured states such as Sayad registration and confirmation separately.

This is consistent with the current first-class Check lifecycle and should remain explicit rather than compressed into a single `open/paid` status.

## 8. Many-party deal controls confirmed again

The curated legacy master explicitly separated:

- economic buyer
- economic seller
- actual payer
- actual recipient/account owner

and noted that they may differ.

This confirms the current many-to-many Finance/Party architecture and is not a newly introduced requirement.

## 9. Payment-plan truth state

Legacy contract-payment schedules distinguished a planned/contractual payment from bank-confirmed receipt and left rows open when bank evidence was absent.

Architecture consequence: Contract/Payment Plan creates obligations/expected cash, never automatically Bank Confirmed truth.

## 10. Party balance as a derived ledger

Legacy materials maintained debtor/creditor balances for persons/providers based on underlying transactions.

The final architecture should compute/support auditable Party Current Accounts from canonical obligations, allocations, settlements and adjustments rather than keeping an editable naked balance as the source of truth.

## Consolidation classification

- Generic expiry/credential control: FOUNDATION NOW
- Insurance reminder rule representation: FOUNDATION NOW / Rules Engine capability
- Check multi-date semantics: FOUNDATION NOW
- Sayad/check states: FOUNDATION NOW
- Amount-sensitive reminder templates: BEFORE WEB OPERATIONAL GATE
- Exact legacy reminder wording cleanup (`سه روز بعد` anchor): RULE TO FINALIZE
- Many-party deal roles: CONFIRMED FOUNDATION
- Planned vs bank-confirmed payment truth: CONFIRMED FOUNDATION
- Derived party current-account balances: CONFIRMED FOUNDATION
