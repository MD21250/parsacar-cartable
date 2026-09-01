# Parsacar Unified Business, Data & Financial Blueprint — V2

> **Status:** CANONICAL DESIGN CANDIDATE / CONSOLIDATED V2 on the controlled architecture branch.
>
> This document consolidates the confirmed Parsacar business rules, legacy accounting backfill, vehicle identity decisions, Finance/Bank/Tax/Partnership architecture, UX rules, provider/inventory/payroll requirements, privacy, media, AI/integration seams, developer/ops controls, and parallel-development governance.
>
> It is the **single design authority on this branch** and supersedes conflicting exploratory working notes. It is **not** permission to deploy Production, reset/mutate Production D1, or bypass the existing branch → PR → CI → merge → approved Production release process.
>
> **Precedence:** later explicit user decisions override this document until they are incorporated into a newer canonical version.

---

# 0. Product mission

Parsacar is not a set of forms. It is an integrated operational and financial system that must preserve one traceable business reality while allowing different controlled views for operations, management, banking, tax/accounting, employees, providers, partners, and future integrations.

Master principles:

> **Capture now → Enrich later → Reconcile before close.**

> **One real-world event → one canonical chain → multiple controlled effects/views.**

> **Bank statement is truth of money movement, not automatically truth of business purpose.**

> **Complexity belongs in the core and workbenches; front-line users see only the minimum facts they know.**

> **Development may be parallel; integration and Production mutation are controlled and serialized.**

---

# 1. Business reality and legal/tax reality

## 1.1 One management reality, multiple legal/tax entities

Parsacar is one operational/economic management reality, but statutory accounting and tax attribution may belong to different legal/tax entities.

Current minimum model:

- Person / individual business activity under Pejman Aghmian
- `شرکت خودروهای کمک‌دار ایرانیان`

The system therefore keeps two linked layers:

### Economic / Management Reality

What actually happened economically:

- real vehicle seller and buyer
- actual acquisition price
- real expenses
- actual provider work
- actual partner/capital economics
- actual payer/recipient
- real proceeds and profit/loss

### Statutory / Tax / Document Reality

What is represented by legal/tax documents and official books:

- taxpayer/legal entity
- official invoice issuer
- official purchase/sale document
- VAT
- taxable income/profit mapping
- Sepidar mapping/export
- official receivable/payable classification

Neither layer may silently overwrite the other.

If economic reality and available official documentation differ, preserve both and create an auditable **Compliance/Tax Variance Case**. The system must not fabricate, conceal, or rename reality to manufacture accounting consistency.

---

# 2. Canonical vehicle identity — foundational contract

## 2.1 Physical asset identity

The permanent internal identity is an immutable `vehicle_asset_id` representing the physical vehicle.

VIN/chassis is the authoritative external identity where available and reliable.

A plate is **not** the permanent identity of a vehicle.

## 2.2 Temporal plate assignment

Plate assignment is time-bound:

- plate
- `valid_from`
- `valid_to`
- evidence/source
- confidence

Rules:

- one physical vehicle may have multiple plates over time;
- the same full plate may later be assigned to a different physical vehicle in a non-overlapping period;
- overlapping active use of the same plate on different vehicles is a conflict;
- historical lookup resolves plate + event date + vehicle history;
- ambiguity returns `ambiguous`; the system must never guess or merge silently.

The middle three digits used by staff remain only an operational alias. If ambiguous, disambiguate using Iran code/letter/other context.

## 2.3 Ownership Cycle

One physical vehicle can enter Parsacar multiple times across its life.

Each acquisition/holding/disposition period is a separate `ownership_cycle_id`.

Finance, partnership, costs, profit, sale, legal dues and Financial Close attach primarily to the relevant **ownership cycle**, not to the lifetime vehicle record.

Example:

`Vehicle Asset A → Cycle 1 → sold/closed → returns later → Cycle 2`.

Cycle 2 must not inherit the profit/cost/partners of Cycle 1 except as historical read-only context.

---

# 3. Canonical event model and data-entry philosophy

Users record real-world events rather than deciding which internal module/form owns the fact.

Primary user-facing scenarios include:

1. Vehicle purchase/entry
2. Vehicle handoff/movement/referral
3. Work/service performed
4. Part/item/inventory movement
5. Expense/purchase
6. Customer payment evidence/receipt/POS claim
7. Sale/contract/customer delivery
8. Document/photo/evidence
9. Issue/exception/follow-up
10. Controlled settlement/close

Common event envelope includes:

- event ID
- business event date/time
- recorded-at timestamp
- recorder
- performer/actor
- event type
- vehicle asset and ownership cycle where relevant
- party/provider/person
- description/location
- evidence/attachments
- source/provenance
- truth/completeness state
- possible operational effect
- possible finance effect
- possible inventory effect
- responsible owner for missing information
- due date/escalation when incomplete

Unknown is valid. Invented data is not.

> **Unknown without owner/deadline is invalid process state.**

Legacy rule remains explicit:

- `توسط [نام]` means performer/runner unless payment is separately stated.
- `از کارت/حساب/جیب [شخص]` identifies payer/funder.

---

# 4. UX architecture — simple surface, complex core

Three levels:

## Quick Capture

Seconds; only facts the user knows now.

## Structured Completion / My Inbox

Later completion by the right person, with missing-data ownership and due dates.

## Finance / Management Workbench

Reconciliation, allocations, approvals, exceptions, close, tax scenarios, partner/provider settlement.

Staff home should emphasize:

- ثبت اتفاق
- کارهای من
- خودروهای من / context-relevant vehicles
- اطلاعات ناقص من

Avoid accounting jargon in front-line flows.

AI/voice/photo can create structured drafts, but AI is not the Source of Truth and cannot bypass authorization or reconciliation.

---

# 5. Finance truth model

Core chain:

`Operational/Economic Fact → Obligation/Claim → Evidence → Bank/POS/Check Fact → Allocation/Reconciliation → Approval → Close/Reporting`

Truth states may include:

`Observed → Claimed → Evidence Attached → Bank Confirmed → Allocated → Reconciled → Approved → Closed`.

A customer showing a receipt does not automatically mean bank-confirmed settlement.

---

# 6. Required financial foundations

The Finance core requires these first-class concepts:

1. Financial Obligation / Claim Ledger
2. Receivables and Payables
3. Payment Evidence Registry
4. Canonical Bank Fact Ledger
5. Many-to-many Allocation Ledger
6. Reconciliation Engine
7. Party/Provider/Manager/Partner Current Accounts derived from underlying facts
8. Employee/owner reimbursement
9. Personal-funded business expense
10. Business-funded private/personal movement
11. Internal Transfer pairing
12. Bank Coverage / Statement Gap tracking
13. Unmatched / Exception Queue
14. Open Financial Commitments
15. POS Receipt and Settlement Batch
16. Check Registry and lifecycle
17. Financing / liability / capital arrangements
18. Financial Close and Post-Close Adjustment
19. Tax/VAT mapping and exposure
20. Audit, reversal, correction and provenance

No editable naked balance is the ultimate source of truth when it can be derived from transactions/obligations/settlements.

---

# 7. Many-to-many party and money relationships

The system must not assume buyer=payer or seller=recipient.

Independent roles include:

- Economic Buyer
- Economic Seller
- Contracting Party
- Payer
- Recipient / Account Owner
- Beneficiary
- Invoice Issuer
- Provider
- Partner
- Capital Provider / Financier
- Guarantor when relevant
- Intermediary when relevant

Confirmed pattern:

> A can transact economically with B while money moves from C to D.

Supported examples:

- 32 payments → one vehicle sale
- one payment → several invoices/vehicles
- one provider payment → several vehicle jobs
- one reimbursement → many employee-paid expenses
- one POS settlement → many customer POS receipts
- one deal → multiple third-party payers and recipients

---

# 8. Financial accounts and bank reality

Each Financial Account stores separately:

- legal owner / legal entity
- bank/account/IBAN identifiers
- operational purpose
- privacy class
- card/custody metadata where relevant
- settlement role

**Current corrected reality:** at least one account is legally owned by `خودروهای کمک‌دار ایرانیان` and is used for official company receipts. Other operational accounts may be personal/manager-owned and mixed-use.

Do not infer ownership from the historical “12 account package.”

Blue Bank remains the practical digital operating/petty-fund account. Physical cash is negligible and does not justify a complex cash module in the first release.

---

# 9. Bank ingestion, coverage and reconciliation

Desired flow:

`Raw bank file → bank/account detection → deterministic parser → validation → canonical bank facts → dedupe/overlap control → reconciliation`.

Rules:

- user uploads raw bank exports directly to Parsacar;
- known formats use deterministic tested parsers;
- preserve original raw files as evidence;
- overlapping statement ranges must not duplicate transactions;
- corrections/reversals retain lineage;
- missing statement periods are visible;
- reports qualify totals when coverage is incomplete;
- AI assists changed formats/ambiguous descriptions/candidate matching, not stable deterministic parsing.

Each account exposes:

- covered-through date/time
- unmatched count
- partially matched count
- statement gaps
- stale/sync warning

Internal transfer pairing has zero P&L effect except real bank fees.

Bank/card-transfer fees remain linked to the underlying payment context while retaining their own expense category.

---

# 10. Canonical Money contract

All monetary values require explicit:

- amount
- currency
- unit/presentation semantics

Rial/Toman conversion must never be implicit.

Sepidar adapters own controlled conversion to required official units. Validation must detect suspicious ×10/÷10 mismatches.

---

# 11. Private Finance and sensitive-data boundary

Full bank statements may include manager-private transactions and are still imported for balance/coverage integrity.

Transaction classification supports:

- Business
- Private
- Mixed/Split (foundation support; richer UI later)
- Unknown
- Needs Manager Classification

General finance may see minimum bank fact needed for reconciliation, such as date/amount/account/direction/counterparty/account identifier where present, but must not see private purpose, private note or private relationship context.

Manager-private detail is restricted by capability, currently intended for:

- Manager
- Full/Global System Admin with that explicit capability

Privacy boundaries apply to UI, Search, Reports, Export, API, AI and MCP.

Developer access is not automatically private-finance access.

---

# 12. Manager/employee personal funding and reimbursements

If an employee/manager pays a business cost personally:

- recognize the business/vehicle cost once;
- create payable/current-account effect to the payer;
- no company-bank movement until reimbursement.

Later reimbursement is settlement, not a second expense.

A manager current account is supported in the core:

`manager-funded business costs - personal draws/uses = net manager/entity position`.

For current Parsacar UI this need not be prominent, but it is required for reusable architecture.

---

# 13. POS / Shaparak

Current POS settlement pattern:

`POS Receipt → POS Settlement Batch → aggregate Shaparak Bank Transaction`.

Quick POS capture must be extremely short and contextual: customer/vehicle/deal + amount, with timestamp/device inferred where possible.

The current settlement account is the Mellat current account ending in 993; account configuration must remain data-driven for future terminals/accounts.

---

# 14. Checks — first-class instrument

Support received and issued checks with lifecycle including:

- Received
- Held
- Due
- Deposited
- Cleared
- Bounced
- Re-presented
- Replaced
- Transferred/Endorsed
- Discounted
- Cancelled
- Returned

Keep distinct dates/controls for:

- date written on check / due date
- agreed operational deadline
- Sayad registration state/date
- confirmation state/date
- deposit/clear/bounce dates
- reminder schedule

Check discounting/transfer preserves:

`face value → transfer/discount → actual proceeds → financing/discount cost → continuing instrument trace`.

Legacy amount-sensitive reminder templates remain representable in the Rules Engine; ambiguous legacy wording must not be silently reinterpreted during migration.

---

# 15. Customer settlement, physical delivery and legal transfer

Separate states:

- Sale agreement
- Physical delivery
- Customer settlement
- Check/payment-plan settlement
- POA eligibility
- POA issued
- Registration/title transfer
- Provider-cost resolution
- Partner settlement
- Financial Close

A vehicle can be delivered before full bank-confirmed settlement. Manager override is allowed where business practice requires it, but it is audited.

A 4B receivable with 4B claimed evidence but only 3.97B bank-confirmed remains 30m outstanding even if vehicle delivery has occurred.

---

# 16. Inventory and parts

Inventory is event-driven.

Example:

- buy 5 parts → receive 5 into inventory;
- install 2 → issue 2 and cost the relevant ownership cycle;
- 3 remain stock.

Consumption must not recreate purchase expense.

Movements include receipt, issue/install, return, exchange, scrap, warranty/rework as required.

Unknown price can remain open with owner/deadline instead of fabricated zero/fake cost.

---

# 17. Providers / External Services

Provider is a Party + Provider Profile, not a security role.

Provider profile may exist with no login. Future provider portal is a **later optional capability**, attached to the existing profile without redesigning Vehicle/Finance/Party.

## External Service Order

At handoff/referral capture:

- vehicle/cycle
- provider/workshop
- delivered by / received by
- date/time
- requested work
- parts handed over
- location/custody state
- evidence

Requested work and actual completed work are separate.

Provider claim stores:

- raw claim verbatim/evidence
- structured interpretation
- requested amount
- approved amount
- paid amount
- outstanding amount
- allocation to one/many vehicles/jobs
- confidence/conflict state

Uncertain monetary mapping is never auto-finalized.

Provider Settlement Session may reconcile many historical claims/payments together.

---

# 18. Open Financial Commitments

When work is completed but the amount/invoice is not final, create an Open Financial Commitment immediately.

States:

- confirmed amount
- estimated/reserved amount
- incurred but unpriced / invoice pending

Vehicle profitability shows separately:

- confirmed direct costs
- estimated costs
- unpriced completed work
- profit reliability status

Do not wait until sale to discover provider amounts.

Operational default:

- short follow-up SLA after completion where practical;
- weekly provider reconciliation/open-account review as safety net.

---

# 19. Chegini / Karen Offroad current-account model

Chegini is not modeled as simple one-invoice/one-payment vendor.

One persistent provider current account can contain:

- costs of Parsacar vehicles serviced by Chegini
- Chegini share from organizational/customer invoices
- Parsacar referral/margin amounts
- payments on account
- over/under payments
- offsets/تهاتر
- adjustments/cancellations

Payment to Chegini is not automatically settlement of a specific invoice.

Two service modes remain distinct:

1. **Chegini-customer / invoice-service mode:** customer primarily coordinates with Chegini; company may issue the formal invoice; operational service responsibility remains with Chegini.
2. **Parsacar-principal mode:** customer contracts with Parsacar for broader work; Parsacar subcontracts mechanical or other work and retains customer responsibility.

Parsacar margin from Chegini-originated work may remain Pending until customer collection and later reconciliation.

If Chegini cannot provide the statutory purchase evidence required for a tax treatment, create a Tax Evidence Gap/Exposure; do not invent the missing document.

---

# 20. Vehicle partnership — temporal equity

Partnership belongs to an ownership cycle and changes over time through explicit dated events.

Never calculate every late partner automatically from historical cost.

## Entry cases

### Original co-investment

Partners join at acquisition; default share may follow agreed contribution unless contract says otherwise.

### Secondary share purchase

Incoming partner pays existing owner for part of their current interest.

Default share basis = agreed current entry valuation.

Example: vehicle value 2,500m; incoming partner pays existing owner 1,000m → 40% acquired share.

### Primary capital injection

Incoming money enters the project/partnership rather than existing owner's pocket.

Use pre-money/post-money logic when that is the agreed structure.

### Financing / profit participation without ownership

Do not force liquidity/loan/fixed-return arrangements into vehicle equity.

## Partner current account

Ownership percentage, expected cost share, actual payments, partner receivable/payable and loans are separate concepts.

One partner paying more future cost does not automatically change percentage. Percentage changes only via explicit Partnership Amendment / Transfer / Dilution / Revaluation event.

## Early exit

Partner exit is a dated economic event with separate economic effective date and settlement payment date.

Exit valuation is explicit/agreement-driven, not automatically original contribution.

---

# 21. General capital / financing arrangements

A person may provide a pool of capital without initially owning a specific vehicle.

Create a first-class Capital Arrangement / Investment Mandate with:

- provider
- principal committed/received
- effective date
- agreement type
- return model
- maturity/termination/withdrawal terms
- confidentiality/evidence
- bank lineage
- outstanding principal
- realized/accrued return as applicable
- allocations to vehicle cycles
- unallocated balance

Types include:

- true vehicle equity
- portfolio/profit-sharing capital
- fixed/predetermined-return financing
- principal-only temporary liquidity/loan
- reviewed custom/hybrid

Fixed-return financing must not be disguised as vehicle partnership and should carry Legal/Tax Review Required where appropriate.

---

# 22. Profit model

There is no single universal `profit` number.

## Direct Economic Vehicle Profit

`real sale proceeds/base economic value - real acquisition cost - direct vehicle costs - direct transaction/sale costs`.

Direct corporate-sale costs belong to the transaction even if paid personally by the manager.

## Management Profit

`Direct Economic Profit - management overhead allocation`.

## Tax-aware Management View

Shows estimated tax exposure/allocated tax impact separately; it does not claim a statutory vehicle-level tax assessment.

## Future Real Return Analytics

Foundation seam exists for inflation/benchmark-adjusted analysis. Feature and benchmark selection are deferred until data quality and business need justify it.

---

# 23. Partnership Profit Basis — final framework

Partnership settlement uses an explicit contract-defined `profit_basis_policy`.

Available foundation dimensions:

- direct acquisition cost
- direct vehicle/service costs
- direct corporate-sale/transaction costs
- explicit partnership financing costs
- optional management overhead inclusion
- optional explicit tax-burden sharing rule

**Parsacar default template:** calculate partner economics from direct economic vehicle profit after direct sale/transaction costs. General overhead and performance-tax allocation are **not silently charged to partners** unless the partnership agreement explicitly opts into them.

This prevents an invisible global formula from changing old partnerships.

---

# 24. Payroll, insurance, compensation and Employee 360

Payroll/Compensation and Employee Activity are separate but linked.

## Payroll & Compensation

Support:

- salary/wage period
- employer costs
- insurance/statutory items
- bonuses
- commissions
- employee-fund distributions
- payments/settlements
- confidential payroll access

## Employee Activity Ledger

Support period summary down to a specific day and event:

- work performed
- vehicles handled
- tasks/follow-ups
- referrals/deliveries
- sales/customer actions
- missing-info ownership
- data quality/timeliness
- corrections/exceptions attributable to the person

Internal employee work is performance/activity, not an external labor expense unless a separate payment obligation exists.

Performance should not be reduced to raw task count and must only attribute failures/delays to the person who actually owned the responsibility.

---

# 25. Commission and Employee Fund

Current confirmed economic rule for actually collected commission:

- 50% → one Parsacar/Manager economic share
- 50% → Employee Fund liability

The Fund:

- is not Parsacar profit;
- is created only on actual commission collection;
- can accumulate across periods;
- is distributed later among employees according to manager decision;
- distribution reduces Fund liability.

Uncollected commission remains receivable and does not create Fund liability yet.

Official payroll/tax mapping of distributions is separate and must be reviewed/configured; economic reality is not rewritten.

---

# 26. Overhead architecture — final default

All real business overhead belongs in the Parsacar Management Reality even when official/statutory attribution differs.

Examples:

- salaries/employer costs
- insurance
- rent
- utilities
- software
- accounting
- general office expenses
- telecommunications/internet
- general advertising

Classification first:

1. Direct vehicle/cycle cost where clearly attributable.
2. Direct activity/deal/provider/customer cost where clearly attributable.
3. General overhead pool when not directly attributable.
4. Private/manager expense when unrelated to business.

**Management allocation default:** `Direct where known; otherwise period overhead allocated primarily by active ownership-cycle vehicle-days`, with configurable alternative drivers for categories when better evidence exists (e.g. activity/time or explicitly targeted advertising).

This allocation is for management profitability and does not automatically determine statutory tax deductibility.

---

# 27. VAT and tax architecture

VAT is never vehicle profit.

Maintain separately:

- base sale/purchase amount
- VAT rate/version
- output VAT
- input VAT/credit where valid
- VAT liability/credit by taxpayer and tax period
- cash reserve/exposure view

Cash Dashboard may show:

`Bank balance - VAT reserve - near-term obligations = approximate free cash`.

## Taxpayer / Tax Period

Tax calculations belong to Taxpayer + Tax Period. Vehicles/deals contribute to the period but do not independently possess a final official tax assessment.

Legacy personal tax profile/history must remain evidence/configuration history rather than hard-coded forever.

---

# 28. Tax Simulator — final architecture rule

Tax Simulator is **decision support**, not a tax return engine and not a legal guarantee.

Before a proposed official transaction/invoice it can show:

- proposed base amount
- VAT exposure
- expected economic margin
- documented/undocumented cost coverage
- evidence quality
- low/base/high tax-exposure scenarios
- expected net economic result under scenarios
- risk label
- strategic/non-financial benefit note

Architecture rules:

- all rates/rules are tax-year/versioned configuration;
- statutory rule configuration is reviewable and source-dated;
- missing evidence widens risk scenarios; it does not fabricate deductible cost;
- output clearly says estimate/scenario, not final tax;
- accountant/authorized reviewer can approve the statutory mapping before Sepidar/export.

---

# 29. Economic vs statutory variance policy

When official documentation differs materially from economic acquisition/sale reality:

- preserve economic fact;
- preserve document fact;
- create variance record;
- record parties, amounts, evidence and reason supplied;
- restrict sensitive details where necessary;
- require Tax/Compliance Review before official export when unresolved;
- never auto-generate a fictitious counterparty or transaction to eliminate the variance.

---

# 30. Legal dues, insurance and expiring credentials

Vehicle/cycle legal obligations include as relevant:

- penalties
- municipal dues
- transfer tax
- plate transfer
- insurance
- document/legal debt
- technical inspection
- power-of-attorney/expiring authority

Each obligation stores:

- period of origin
- responsible party by agreement
- actual payer
- economic effect: vehicle cost / receivable / payable / deduction from consideration / control only

Use a generic Expiring Vehicle/Legal Credential model so insurance is not a one-off implementation.

Legacy reminder protocols such as insurance T-10/T-3/T-1/expiry are configurable Rules Engine templates.

---

# 31. Financial Close — final state machine and gate matrix

A vehicle can be sold/delivered while financially open.

Recommended states:

- `Operationally Active`
- `Sold / Delivered`
- `Preliminary Financial Result`
- `Reconciliation In Progress`
- `Financially Open`
- `Ready for Close`
- `Financially Closed`
- `Post-Close Adjusted`

## Final-close BLOCK conditions by default

- unresolved/unpriced completed provider work material to the cycle;
- unmatched/underpaid customer settlement without approved receivable treatment;
- open received/issued check/payment-plan exposure that is part of settlement and not intentionally carried as a recognized receivable/payable;
- unresolved partner entry/exit/final settlement affecting profit distribution;
- unresolved direct vehicle expenses/claims;
- unresolved legal due materially affecting vehicle/counterparty settlement;
- bank coverage gap that prevents reasonable settlement confirmation;
- unresolved statutory/economic variance that blocks required official accounting/export.

## WARNING / override-eligible conditions

- immaterial unknown with documented reason;
- intentionally deferred receivable/payable that is explicitly recognized;
- estimated cost accepted by manager with reserve and follow-up;
- legal transfer/POA status that business policy permits after financial recognition.

Override requires authorized actor, reason, timestamp and resulting open follow-up. Later facts create Post-Close Adjustment; they do not rewrite history.

---

# 32. No Hard Delete

Non-negotiable for real operational/financial facts.

Use:

- correction
- reversal
- amendment
- supersede
- post-close adjustment

Draft/test/synthetic records may use controlled cleanup only when explicitly identified by provenance/test-run IDs.

---

# 33. Yearbook / daily operational timeline

Yearbook becomes a daily event timeline generated primarily from canonical events, not an isolated free-text notebook.

It includes:

- vehicle operations
- referrals/handoffs
- provider work
- parts movement
- employee activity
- documents/photos
- closed days
- pending items
- cost/payment state where authorized

A free note remains available for facts not yet structurally represented.

Legacy duplicate rule remains: the same real event in yearbook and expense note is one event, not two expenses.

---

# 34. Reporting

One canonical fact supports multiple read models:

- Vehicle / Ownership Cycle
- Party / Provider
- Employee
- Partner/Capital Provider
- Bank/Account
- Inventory/Part
- Legal/Tax Entity
- Time Period

Required management outputs include:

- monthly/quarterly vehicles sold
- direct and management profit
- parts consumed
- overhead
- open provider commitments
- customer/party balances
- bank coverage/reconciliation
- VAT/tax exposure
- employee performance/strengths/weaknesses
- manager/process improvement indicators

Period reporting distinguishes where needed:

- contracts in period
- physical deliveries in period
- bank cash flow in period
- realized closed-cycle profit
- open-cycle estimated/current margin
- prior-period/post-close adjustments

---

# 35. Media, documents and evidence

D1 stores metadata/relationships, not large binary media.

R2 stores images/videos/documents. Media Service provides abstraction for future delivery/transcoding changes.

Capture should be contextual:

- vehicle/cycle
- party/provider
- event
- document/evidence type
- sensitivity/access class

Pipeline may include orientation, resize/compression, thumbnails and lazy loading.

Preserve originals when evidentiary/legal value requires them; display optimized variants separately.

Pages load metadata/thumbnails first. Full image loads on demand. Video loads/streams on play.

Vehicle intake requires at least one photo or one video. A photo alone or a video alone is sufficient; audio evidence does not satisfy this gate. Intake video is limited to 90 seconds and the limit is enforced by both the client and the server. Binary media remains in R2 rather than D1.

For the current intake workflow, the Iranian plate is complete and mandatory. VIN may be temporarily unavailable at intake only when the identity row is explicitly marked as needing completion and an ordinary Operations work-order follow-up is created; this does not redefine the stable vehicle-identity model or create a separate tracking system.

---

# 36. Authorization, privacy and capability model

Authorization is capability/position/role based, not hard-coded person names.

Sensitive classifications can include:

- Normal
- Financial
- Sensitive
- Manager-Private
- Restricted Case

Enforce at service/data-access layer, not only UI.

This boundary applies equally to Search, reports, export, APIs, AI and MCP.

---

# 37. Admin vs Developer/Ops Console

Three control planes:

## Operational App

Daily business work.

## Business/System Admin

Users, roles, positions, capabilities, master data, workflow/business configuration and controlled business overrides.

## Developer / Operations Console

Technical system status and controlled operations:

- deployed version/release receipt
- D1 schema/migration status
- backup/restore health
- R2/media health
- jobs/outbox/queue status
- parser/integration health
- Sepidar adapter/export status
- AI/provider integration status
- domain/TLS/environment visibility
- feature flags/configuration
- logs/errors/observability

Developer/Ops Console is **not** a business-data God Mode.

Default developer capability cannot edit economic facts or view Manager-Private Finance.

Production-sensitive actions require separate privileged capability, explicit confirmation/audit and the controlled release/ops path. D1 migrations remain pipeline-controlled.

---

# 38. Domain and infrastructure

Primary desired production domain:

`cartable.parsacar.ir`

The workers.dev address may remain as fallback/technical endpoint where useful.

Domain/TLS/environment state should be visible in Developer/Ops Console, while mutation remains controlled infrastructure/release work.

Current target stack remains:

- Cloudflare Workers — runtime/compute
- D1 — relational state
- R2 — media/evidence/object storage
- GitHub — source/PR/CI/release authority

No separate VPS/hosting server is required merely because the application grows. Add external providers/environments only when their actual capability is introduced.

Primary product language remains TypeScript/JavaScript; do not rewrite the product to Python. Python may be used later for specialized tools/services where justified.

---

# 39. Web-first, future-ready architecture

Target boundary:

`Web / future Android / imports / bank-SMS candidates / integrations → versioned application/API services → canonical domain core → D1/R2`

Foundation seams include:

- application services
- versioned contracts
- auth/session abstraction
- notification abstraction
- attachment/media API
- idempotency/revision/conflict semantics
- jobs/outbox
- ingestion/source adapters
- bank candidate sources
- integration adapters
- centralized date/money/Persian normalization
- config/feature flags
- observability
- retention/lifecycle

Android, inbound SMS, native push, richer offline, public API and provider portal are later features unless separately prioritized.

---

# 40. Communication Center — architecture seam now, feature later

Do not build SMS as a standalone silo.

Future Communication Center supports channels such as:

- in-app
- Web Push
- future Android push
- SMS
- optional email

Foundation requires message/event/outbox semantics, idempotency, permissions, provider adapter boundary and audit.

Bulk messaging and automated messaging require stronger confirmation/permissions/rate controls.

Inbound SMS is a separate ingestion concern.

---

# 41. AI / Agent / MCP architecture

AI is never the database/domain authority.

Agents use authorized Application Services / Domain Tools, not unrestricted Production SQL.

Authority ladder:

`Read → Suggest → Draft → Execute with confirmation → Bounded automation`.

Policy/capability engine is separate from the model.

Model Gateway is provider-neutral.

Context layer returns only task-relevant authorized data.

Audit AI runs, tool calls, approvals and effects.

MCP is an adapter over application services, never the core.

Private Finance capability boundaries apply to AI exactly as they do to humans.

Avoid premature blockchain, Kubernetes, microservices, full event sourcing or unrestricted AI-to-SQL access.

---

# 42. Modular monolith and parallel-development readiness

Use a modular monolith with explicit domain/application/adapter boundaries rather than premature microservices.

Conceptual domains:

- Vehicle
- Parties
- Events
- Finance
- Inventory
- Providers
- Partnership/Capital
- Payroll/People
- Tax/Legal
- Communications
- Media
- Auth/Policy

Shared canonical contracts include:

- Vehicle Asset / VIN / Plate Assignment / Ownership Cycle
- Party identity
- Canonical Event
- Money
- Obligations / Bank Facts / Allocation / Reconciliation
- Inventory provenance
- Authorization/Capability
- Attachment API
- Audit/Idempotency/Error
- Time/Persian-date normalization

Parallel agents may not independently redefine these shared contracts.

---

# 43. Parallel development and release governance

Required workflow:

- one short-lived branch per task/scope;
- one implementation owner per scope at a time;
- PR + CI evidence per branch;
- no normal direct writes to `main`;
- no feature-branch direct Production deployment;
- independent PRs may merge while other branches remain in progress;
- before later merge, sync/rebase latest `main`, resolve semantic/text conflicts and rerun tests.

Production is single-lane:

`Parallel PRs → controlled main → release gate → one Production queue`.

D1 migration ordering is centrally coordinated and serialized.

Feature agents may author migrations but never apply them directly to Production.

Production release sequence where applicable:

`Exact tested main SHA → backup/preflight → migration → integrity check → deploy → smoke test → release receipt`.

Worker code rollback is not database rollback; schema/data compatibility requires independent safety rules.

Write-capable previews must never point silently at Production D1.

---

# 44. Simulation / 70-vehicle stress program

Retain the 70-vehicle / TEST-101..170 framework and enrich scenarios rather than increasing count only for variety.

Simulation must cover composite cases including:

- temporal plate reuse / VIN / repeated ownership cycles
- partner joins after purchase / early exit / partner current account
- general capital vs vehicle equity vs financing
- corporate sale with different economic owner/invoice issuer/payer/beneficiary
- VAT reserve / tax exposure
- Chegini current account / partial collection / pending margin / payment-on-account
- provider requested vs approved vs paid vs outstanding
- provider claims across several vehicles
- unpriced work at sale
- salary/commission/fund/performance
- legal dues by ownership period
- inventory multi-vehicle purchase/consumption
- third-party bank payment, POS batch, check/bounce/discount
- reimbursement/private-manager data isolation
- correction/reversal/post-close adjustment
- duplicate/concurrent requests, idempotency, permissions, audit

Production simulation remains gated by fresh D1+R2 backup and verified restore capability. Full Restore remains emergency DR, not normal cleanup.

---

# 45. Implementation horizons

## FOUNDATION NOW

- Vehicle Asset/VIN/temporal plate/Ownership Cycle
- Canonical Event and Party identity
- Money/time normalization
- Finance obligations/bank facts/allocation/reconciliation
- account legal-owner vs operational-purpose separation
- open commitments/provider current accounts
- inventory provenance
- partnership timeline/current accounts/capital distinction
- private-data capability boundary
- no-hard-delete/audit/idempotency
- Media Service/R2 relationship model
- application-service boundaries
- parallel-development contracts/migration/release governance
- canonical tax/legal-entity model and evidence/variance representation

## BEFORE WEB OPERATIONAL GATE

- usable event-oriented Quick Capture
- Bank import/reconciliation workbench
- vehicle-cycle dossier and profit reliability
- provider workflows
- employee activity/performance basics
- payroll/commission/fund core as prioritized
- Check/POS operational workflows
- Financial Close matrix implementation
- Business Admin and minimum Developer/Ops Console
- `cartable.parsacar.ir` cutover
- isolated test/preview data strategy
- enriched 70-vehicle simulation catalogue

## LATER

- provider portal
- advanced Communication Center/SMS automation
- Android native app
- richer offline/native push
- public integration API as product feature
- advanced AI agents/MCP automation
- advanced real-return/inflation analytics
- advanced video/transcoding service if usage justifies it

---

# 46. Final conflict resolution and intentional non-final statutory details

## Structural conflicts

**None remain in the consolidated business/data architecture.**

Resolved examples:

- all bank accounts personal → corrected to per-account legal owner, including company-owned account;
- plate as identity → Vehicle Asset + temporal plates + Ownership Cycle;
- one partner percentage for all capital → Equity Timeline + Partner Current Account + Capital/Financing Arrangement;
- one profit number → direct, management, tax-aware and future real-return views;
- company/person as separate operational businesses → one management reality with separate legal/tax attribution.

## Statutory details intentionally data-driven/reviewed rather than hard-coded

The following are not architecture gaps:

- exact tax rates/rules for a given tax year;
- exact deductible-cost treatment;
- exact payroll/tax classification of Employee Fund distributions;
- legal characterization of financing/custom partnership contracts;
- official treatment of a specific economic-vs-document variance.

These are represented by versioned rule/configuration + evidence + authorized review. The core does not need redesign when rules change.

---

# 47. Design acceptance criteria

V2 is accepted only if the implemented product can eventually satisfy all of these:

1. One real event does not require duplicate manual entry across Yearbook/Vehicle/Finance/Inventory/Tasks.
2. Vehicle identity survives plate changes, plate reuse and repeat purchase/sale cycles.
3. Finance never assumes bank movement = business reason.
4. Third-party payers/recipients and many-to-many allocation work without fake identities.
5. Vehicle profit remains unreliable/open when material costs are unknown.
6. Economic reality and statutory documents can coexist without overwriting each other.
7. VAT is not reported as profit.
8. Partner economics remain temporal and auditable.
9. Fixed-return financing is not silently labeled equity.
10. Private manager finance cannot leak through UI/Search/AI/API.
11. Employee work, payroll, commission and performance are linked but not conflated.
12. Media volume does not bloat D1 or make ordinary pages load full media.
13. Two or more implementation agents can work concurrently on separate modules without unfinished work affecting Production.
14. D1 migration and Production deployment remain serialized and auditable.
15. No real fact can disappear through silent hard delete.
16. Sepidar remains an adapter/output target in the near term, not the source of economic truth.

---

# 48. Canonical next step

This document is now the consolidated design candidate for implementation planning.

Before any broad feature implementation wave:

1. compare current code/schema to this Blueprint;
2. convert gaps into dependency-aware implementation slices;
3. stabilize the shared foundations first;
4. update the 70-vehicle simulation catalogue against the final contracts;
5. keep Production changes behind the existing controlled release gate.

Older working-note files remain historical evidence and should not be independently interpreted as implementation authority when they conflict with this V2 document.
