# Issue #94 — Party / Event / Money / Time contract audit, slice 1

Date: 2026-08-18
Status: reviewable audit/test milestone; local only; no schema or runtime change

## Scope and evidence boundary

This slice inventories current writers and proposes a cutover contract. It does **not**
freeze a final schema, implement Finance V2, or authorize a migration, seed, deployment,
Production read/write, or automatic reinterpretation of legacy rows. Current-state claims
below are based on `main` source, migrations `0000`–`0027`, and the locally available
`origin/docs/v2-current-gap-audit-20260818` audit ref. Production was not inspected.

The contract direction comes from `docs/context/ARCHITECTURE_V2.md`,
`BUSINESS_RULES.md`, `FUTURE_CLIENTS_AND_INTEGRATIONS.md`, and
`DECISIONS_AND_NON_NEGOTIABLES.md`. The audit ref classifies Party and
Event/Money/Time as partial foundations and directs this lane not to invent the final
schema before the integration owner freezes the shared contract.

## Current write-path inventory

| Writer / entry point | Current records and linkage | Party / actor state | Event / time state | Money / provenance state | Cutover class |
|---|---|---|---|---|---|
| `src/worker-v18.js` `POST /api/forms` | `business_forms` → `domain_records` → `domain_submission_routes`; type-specific projection and audit in one D1 batch | legacy recorder (`created_by`) has user ID; performer/counterparty/supplier are usually display strings; daily performer defaults to that recorder | `entry_date` is copied to `occurred_on`; DB supplies `created_at`; no time-of-day/timezone contract | structured payloads use `*Rial`; manager transaction creates a claim, not bank truth; source submission ID provides limited idempotency | **Bridge-first**: best current seam; add canonical references behind an adapter without changing form semantics |
| `src/legacy-core.js` direct daily report (`/api/reports`) | writes `daily_reports` and audit directly | `reporter` is a name; no independent performer ID | `report_date` and `created_at` exist, but no canonical event envelope | no common provenance row | **Redirect** to application command, then retain endpoint as adapter |
| `src/legacy-core.js` vehicle expense | writes `vehicle_expenses` and audit directly | free-text `counterparty`; legacy recorder name | `expense_date` is optional and semantics are not declared | integer Rial, but expense is independent of shared event/source | **Quarantine then adapt**; do not promote to Finance truth |
| `src/legacy-core.js` finance transaction create/update and voice confirmation | writes `finance_transactions`; voice path also writes `record_sources`; audit exists | counterparty/accounts/`created_by` are text; adapter maps `created_by` only to recorder | one `occurred_at`; received/document/accounting times absent | amount is Rial; manual/voice certainty is review-state based; provenance is inconsistent outside voice | **Finance adapter only**; broad implementation stays locked |
| `src/legacy-core.js` inventory movement | writes `inventory_movements`, balance update, audit | `performed_by` is current profile name | only DB `created_at`; business event time absent | quantity uses numeric storage; no common source/event link | **Redirect** after Event/Actor contract; Inventory V2 remains locked |
| `src/legacy-core.js` work order + vehicle movement | writes work order, movement, vehicle snapshot/status, audit | newer path links `contractor_contact_id`, but projections retain contractor/delivered-by names | due/return timestamps coexist without a shared event-time definition | no money; provenance is endpoint/audit specific | **Dual-read bridge**, preserving contact link while Party roles are frozen |
| `src/legacy-core.js` vehicle intake | writes intake, identity details, vehicle state and audit | seller/current responsible are names | purchase/entry/created times are separate fields but not a common Time contract | purchase/deposit are integer Rial; no common event ID | owned by #77 for vehicle semantics; #94 only defines future Party/Event adapter needs |
| `src/worker-v18.js` master import/review | writes registry, `master_operational_events`, people/parts links and review decisions | imported party registry can link contact; event people link internal person IDs but relation vocabulary is coarse | `occurred_on`, `created_at`, and source row metadata are distinct | integer Rial is optional and rows stay reviewable; source hash gives dedupe/provenance | **Candidate adapter**; never auto-promote ambiguous imported data |
| assistant/voice proposal paths | draft/proposal first, then direct legacy projection on confirmation | actor/party data is mostly name/text | proposal and created times exist; actual event time varies by action | stated amount becomes a review-needed transaction, not bank truth | **Keep proposal-only**, route confirmed command through canonical service later |
| closure and reconciliation writers | specialized tables plus audit, non-destructive cancellation in reconciliation | actor/confirmed-by are names | created/confirmed timestamps exist locally | integer Rial and bank gates are relatively strong but not a universal Money contract | preserve behind compatibility adapters; no Finance V2 work in #94 |

Static source search also found write logic concentrated in `src/worker-v18.js` and
`src/legacy-core.js`; `worker/index.ts` is a routing/hot integration file and was not
modified. Tooling that activates accounts or resets credentials is outside the business
Party/Event/Money contract and is intentionally excluded.

## Executable contract baseline

`tests/issue94-contract-audit.test.mjs` protects only behavior already present:

1. the structured-form seam creates source, envelope, route and audits together;
2. source-submission replay is rejected or returned as a duplicate;
3. the current event envelope separates `occurred_on` from `created_at`;
4. structured Money columns are explicitly Rial and Toman input conversion is explicit;
5. manager claims remain “needs reconciliation” rather than becoming bank truth;
6. the known transitional Party/Actor gaps remain visible (free-text party fields and
   performer defaulting to the legacy recorder), so reviewers cannot mistake the current model for
   the target contract.

These are static/source contract tests, not D1 integration tests. They deliberately do
not assert a future table or payload shape that has not been approved.

## Proposed canonical contract (decision proposal, not schema)

### Shared envelope

Every accepted business write should eventually expose a stable `event_id`, an explicit
`event_type`, lifecycle/revision state, source/provenance reference, idempotency key, and
separate actor links. A projection (task, invoice, movement, claim, attachment, vehicle
fact) references that envelope; it does not create a second independent reality.

### Party and actor references

Use one canonical Party identity for a person or organization and contextual, temporal
role links. Authentication identity remains separate. Creator, performer, payer,
recipient, approver, reviewer, assignee, custodian and counterparty must be independent
references; omission is explicit and must not silently mean “recorder”. Legacy
`created_by` maps only to recorder at the compatibility adapter boundary. Free text may be
retained as captured evidence/display snapshot, never as canonical authority.

### Money value

At boundaries, require an integer/decimal-safe amount plus an explicit currency and unit.
The installation policy must define Rial/Toman conversion once. Display strings are not
amounts. A claim/contract/note/voice event is not proof that money moved; financial truth
and reconciliation remain outside this slice.

### Time value

Use installation-configured business timezone and distinguish at least event time,
recorded/received time, document date, bank posting time and accounting date when the
domain needs them. Precision and timezone/offset must be explicit. Jalali is presentation,
not canonical storage. Late entry must preserve the original business event time.

### Error and retry behavior

The future command boundary should return stable machine-readable errors for missing or
ambiguous Party/Actor, implicit money unit, invalid time semantics, stale revision and
duplicate idempotency key. A retry returns the original result and does not duplicate a
projection or side effect.

## Legacy cutover map

| Phase | Change | Required proof | Exit condition |
|---|---|---|---|
| 0 — current slice | inventory and freeze observed behavior | static contract tests + full repository tests | this document and tests reviewed |
| 1 — contract freeze | integration owner approves identifiers, role vocabulary, Money/Time representations, error codes and ownership | examples for allowed, missing and ambiguous values; no schema required | downstream teams consume one versioned contract |
| 2 — service seam | introduce canonical command/service without switching legacy endpoints | unit/contract tests for validation, authorization, audit, idempotency | service has no dependency on UI/cookie labels |
| 3 — adapter parity | make `/api/forms` and then direct legacy writers call adapters | old/new result parity; retry and audit tests; no dual business rules | each writer is classified canonical or explicit legacy adapter |
| 4 — additive persistence | only after approval, add bridges/columns/tables and deterministic backfill tooling | retry-safe migration review, ambiguity report, zero destructive SQL | readers can resolve both canonical and legacy rows |
| 5 — controlled cutover | switch writer first, then reader, one domain at a time | integrity counters, shadow comparison, rollback-by-code plan | no active direct writer bypasses the service |
| 6 — retirement | disable legacy writes; retain historical resolver | historical resolution and audit evidence | removal is separately approved; no data deletion implied |

Suggested writer order: structured forms → direct daily reports → work-order/movement
paths → inventory adapter → finance/voice adapter. Vehicle intake remains coordinated
with #77; authorization checks and actor capabilities depend on #93.

## Blockers and dependencies

- Final Party IDs/role vocabulary and whether internal people are linked or represented
  as Parties require Architecture/Product approval.
- Actor authorization and temporal assignment semantics depend on #93.
- Vehicle/cycle references for event and money projections depend on stabilized #77.
- Money currency/unit representation, time precision, idempotency scope and revision
  policy need an integration-owner decision before any schema proposal is executable.
- Finance V2, Provider Ledger, Inventory V2, Partnership, Payroll, Tax/VAT and Reporting
  implementation remain locked.

## Review readiness

Ready to review as an audit/test milestone. Not merge-ready as an implementation
foundation until #77/#93 dependencies and shared-contract decisions above are resolved.
No migration was authored.
