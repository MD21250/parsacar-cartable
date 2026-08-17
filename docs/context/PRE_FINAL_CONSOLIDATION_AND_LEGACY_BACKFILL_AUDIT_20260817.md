# Parsacar — Pre-Final Consolidation & Legacy Requirements Backfill Audit — 2026-08-17

> **Status:** PRE-FINAL CONTROLLED DRAFT / AUDIT CHECKPOINT — not yet canonical Architecture V2, not implementation permission, not Production deploy permission.
>
> Purpose: reconcile the current Unified Business/Data/Finance design with legacy accounting requirements from chats 1–12, newer explicit user decisions, current working notes, and new product/infrastructure requirements. This document exists to prevent older requirements from silently disappearing before the final Blueprint.
>
> **Precedence rule:** later explicit user decisions override older working assumptions. Economic reality is preserved independently from statutory/tax/document reality; the system must never overwrite one merely to make the other look consistent.

---

## 1. Executive audit result

No unresolved **structural architecture contradiction** was found across the currently confirmed domains: Vehicle Identity, Ownership Cycles, Finance, Bank/Reconciliation, Inventory, Providers, Partnership/Capital, Payroll/Overhead, Tax/VAT, Private Finance, Media/Evidence, AI/Integrations, Developer/Ops, and Parallel Development.

However, several older assumptions are now explicitly superseded, and several policy details still require finalization before the Blueprint can become canonical.

The project must remain **PRE-FINAL CONTROLLED DRAFT** until the rule-to-finalize items in section 12 are resolved and then one last Conflict & Gap Audit is run.

---

## 2. Critical superseding corrections / errata

### 2.1 Bank-account legal ownership — supersedes older working note

Older working notes said all 12 bank accounts were legally personal/manager-owned.

**Current confirmed reality:** the current known package still contains the mixed Parsacar banking landscape, but **one bank account is legally owned by `خودروهای کمک‌دار ایرانیان`** and is the company account used for official company receipts. The remaining relevant operational accounts may be manager/personal accounts.

Therefore every Financial Account must separately store:

- legal owner / legal entity
- operational purpose
- privacy/security class
- settlement role (company receipt, POS settlement, digital petty operating fund, mixed personal/business, etc.)

No code or report may infer legal ownership merely from historical grouping.

### 2.2 Parsacar operational reality vs legal/tax entities

The operational business is one Parsacar reality, but statutory/accounting/tax reporting can involve multiple legal/tax entities, including at minimum:

- شخص حقیقی / نمایشگاه تحت مدیریت پژمان آقمیان
- شرکت خودروهای کمک‌دار ایرانیان

Therefore `Business Reality` and `Legal/Tax Attribution` are separate layers.

### 2.3 Vehicle identity — newer architecture supersedes plate-as-identity assumptions

Canonical identity remains:

- immutable physical `vehicle_asset_id`
- VIN/chassis as authoritative external identity when available
- temporal plate assignments (`valid_from`, `valid_to`)
- plate reuse across different physical vehicles is allowed in non-overlapping periods
- one physical vehicle may have multiple ownership cycles
- finance, partnership, costs, sale, tax attribution and close must target the relevant ownership cycle
- middle three plate digits remain only an operational alias when unambiguous
- ambiguity must return `ambiguous`; never guess/merge

---

## 3. Legacy accounting requirements confirmed as ALREADY COVERED by current design

The review of legacy accounting material from chats 1–12 confirms that the current architecture already covers these older requirements:

### 3.1 Tax and VAT separation

Legacy requirement: company transactions require separate control of:

- performance/income tax on company taxable profit/income
- VAT on taxable sales

VAT is not vehicle profit and must be held separately from base sale value and operating income.

**Current status:** COVERED and expanded into Taxpayer/Tax Period, VAT liability/credit, Tax Mapping, Tax Simulator, estimated tax impact and statutory-vs-management views.

### 3.2 Personal tax profile

Legacy records include the personal tax activity profile for Pejman with the two historical activity/intacode categories:

- 2170143 — used-car trading activity
- 3070130 — commission/showroom activity

**Current status:** COVERED conceptually through Taxpayer + Tax Registration + tax-year-versioned rules. Historical percentages/rates must remain evidence, not hard-coded future truth.

### 3.3 Legal dues and vehicle obligations

Legacy requirement: keep legal dues separate by vehicle and period, including items such as:

- penalties
- municipal dues
- transfer tax
- plate transfer
- insurance
- document debt / legal obligations

For each, preserve:

- period in which liability arose
- party responsible by agreement
- actual payer
- whether it becomes vehicle cost, receivable/payable against another party, or merely a control item

**Current status:** COVERED by canonical events, obligations ledger, vehicle/cycle costing, party balances and Legal/Document state; must be explicit in final Vehicle/Finance integration.

### 3.4 Insurance lifecycle

Legacy process expects insurance/document tracking and reminders/follow-up rather than silent missing values.

**Current status:** COVERED by Documents/Legal Dues + Unknown owner/due-date/escalation model. Final implementation should retain timed insurance-expiry reminders as a product rule.

### 3.5 “توسط …” is performer, not payer

Legacy accounting rule: `توسط داریوش/علیرضا/امیر/...` identifies the performer/runner, not the person who funded the expense. Personal payment is recognized only when explicitly stated as from that person's card/account/pocket.

**Current status:** COVERED and must remain a canonical Actor/Payer separation rule.

### 3.6 Internal employee work is not an external labor expense

Legacy requirement: employee internal work contributes to performance/activity history and does not automatically create outside labor expense unless a separate confirmed compensation/payment exists.

**Current status:** COVERED by Employee Activity Ledger + Payroll/Compensation separation.

### 3.7 Inventory provenance

Legacy rule:

- purchased but not installed item → inventory receipt
- installed/consumed item → inventory issue and vehicle-cycle cost
- do not create purchase cost a second time at consumption
- cost/vehicle unknown → keep open/unallocated, do not discard

**Current status:** COVERED.

### 3.8 Unknown transactions and incomplete costs

Legacy rule: unexplained bank transactions or unidentified expenses must remain open instead of being forced onto a vehicle/person.

**Current status:** COVERED by Unknown/Exception queues, ownership, deadline and reconciliation states.

### 3.9 Settlement payment is not a second expense

Legacy rule: a later payment to an employee/person/provider that settles a previously recognized expense is a settlement, not a new expense.

**Current status:** COVERED by reimbursement/current-account/obligation settlement architecture.

### 3.10 Office overhead vs manager-private spending

Legacy data already distinguished ordinary office/operating items from manager-private withdrawals/expenses.

**Current status:** COVERED and expanded into Overhead Pools + Private Finance + Manager Current Account.

### 3.11 Yearbook/expense duplicate prevention

Legacy rule: if the same real operation is present in yearbook and an expense note, it must not be counted twice; one source may complete the description and another may complete the amount.

**Current status:** COVERED by `one real-world event → one canonical chain → multiple controlled views`, evidence/provenance and dedupe/idempotency rules.

### 3.12 Many-party payments and settlement bundles

Legacy cases, especially Hamivandi, already demonstrated that payer, economic party, recipient, destination account and vehicle allocation may differ.

**Current status:** COVERED by independent economic buyer/seller/payer/recipient/beneficiary roles and many-to-many allocation/reconciliation.

### 3.13 Sepidar unit/currency boundary

Legacy Sepidar exports are in **Rial**, while management discussion frequently uses **Toman**. Conversion must be explicit and never inferred inconsistently.

**Current status:** MUST be made explicit in the canonical Money contract:

- store currency/unit explicitly
- prevent silent Rial/Toman conversion
- Sepidar adapters perform controlled conversion/mapping
- UI may present Toman where configured, while statutory exports preserve required units

This is a backfilled requirement that should be treated as FOUNDATION NOW.

---

## 4. Legacy requirements that were previously underrepresented and are now BACKFILLED

### 4.1 Performance tax was a real pre-existing requirement

The legacy master contains explicit rules that company performance tax is separate from VAT and is based on taxable profit/income rather than VAT.

This requirement was not sufficiently surfaced during earlier Cartable design stages.

**Backfill action:** Tax Engine / Taxpayer Architecture / taxable contribution / estimated tax exposure are now mandatory parts of the final Blueprint.

### 4.2 Legal dues must connect to cost AND counterparty responsibility

It is not sufficient to show insurance/penalty status. A legal due must also state whether it economically belongs to Parsacar, the seller, the buyer or another party.

**Backfill action:** add Legal Obligation financial attribution to final Vehicle/Finance contract.

### 4.3 Fine-grained cost classifications must remain available

Legacy accounting includes everyday office expense, telecom/internet, bank transfer fees, advertising, employee-related refreshments, personal-manager withdrawals, etc.

**Backfill action:** retain an extensible Expense Category / Cost Center / Direct-vs-Overhead-vs-Private classification rather than only vehicle costs.

### 4.4 Employee activity existed before payroll architecture

Legacy records already required employee-performance capture even when an internal action did not create an expense.

**Backfill action:** Employee 360 / Activity Ledger and Payroll/Compensation remain separate but linked.

---

## 5. Current Financial Reality Model — confirmed inheritance

The final Finance architecture must inherit all currently confirmed business reality rules, including:

- Economic Reality and Statutory/Tax Reality are separate but linked.
- A vehicle file must show both real economic purchase/cost/sale and available official/statutory documents without one overwriting the other.
- Official invoice issuer, real economic seller, payer, recipient and beneficiary can differ.
- Bank movement proves money movement, not business purpose.
- One official company account exists; money entering that account does not automatically mean the full amount economically belongs to the company.
- Payments from the company account to the manager/provider are classified by their actual economic purpose later through reconciliation.
- Manager personal-funded business costs and manager personal draws remain distinguishable; general architecture supports a manager/entity current account even if current Parsacar UI does not emphasize it.
- Company VAT receipts remain separate from free cash; Cash Dashboard may show VAT reserve and approximate free cash.
- Direct vehicle profit, allocated overhead, management profit and estimated after-tax profit are separate measures.
- Inflation/real-return analytics has a **foundation seam now, feature later**.

---

## 6. Chegini / Karen Offroad — confirmed model

Chegini is not a simple invoice-per-payment vendor. Final architecture must support a persistent **Provider Current Account** with many kinds of debits/credits and allocations.

Confirmed realities:

- Parsacar sends its own vehicles to Chegini and therefore often owes him money.
- Some organizational customers coordinate primarily with Chegini; Parsacar/company may issue the official invoice while service responsibility remains with Chegini.
- Other customers contract with Parsacar for a broader rebuild/service; Parsacar subcontracts mechanical work to Chegini/another mechanic and retains customer responsibility.
- Chegini determines line-item pricing and indicates Parsacar's margin/commission based on the work and invoice composition.
- Parsacar margin can remain pending until the customer has paid and the periodic reconciliation with Chegini is performed.
- Chegini cannot currently issue an electronic tax invoice to the company.
- Payment to Chegini can be on-account and is not automatically settlement of one specific invoice.
- invoice correction/cancellation must adjust the related margin/current-account effects.

Final model:

`Provider Claims / Service Jobs / Customer Invoice / Customer Receipt / Parsacar Margin / Provider Current Account / Payment-on-Account / Allocation / Reconciliation`.

---

## 7. Partnership and external capital — confirmed model

Current working partnership design is compatible with Vehicle Identity/Cycle and Finance and remains required:

- temporal partnership composition per ownership cycle
- late partner entry by agreed entry valuation
- distinguish secondary share purchase from primary capital injection
- partner current account separate from ownership percentage
- future costs do not silently change ownership percentage
- early/partial exit is a dated economic event
- economic exit date may differ from settlement/payment date
- general managed capital / financing is not automatically vehicle equity
- conversion from general capital to vehicle-specific equity/profit participation requires explicit event
- fixed/predetermined return financing must not be disguised as vehicle partnership

Corporate-sale costs that are necessary to achieve a company sale reduce the economic profit base before partner settlement unless the specific partnership agreement says otherwise.

Partnership Profit Basis remains contract-defined; the system must not impose one universal formula on all agreements.

---

## 8. Payroll, commission and Employee 360 — newly confirmed requirement

Final architecture must provide two linked but distinct subsystems:

### Payroll & Compensation

- gross salary and employer costs
- insurance/statutory deductions and liabilities where applicable
- bonuses/commissions
- payments/settlements
- payroll-period history
- privacy/capability restrictions

### Employee Activity & Performance Ledger

Ability to inspect both period summaries and very fine-grained activity, including a specific day such as `6 Tir`:

- operations performed
- vehicles handled
- follow-ups
- tasks
- unresolved assigned information
- data-quality/timeliness
- sales/customer work
- corrections and exceptions attributable to the employee

Performance and compensation remain separate unless an explicit compensation rule links them.

### Employee Commission Fund

For commission actually collected under the current business rule:

- 50% → one Parsacar/Manager economic share
- 50% → Employee Fund liability
- fund share is created only on actual collection
- fund balance can accumulate across periods
- manager decides later distribution amounts among employees
- unpaid/uncollected commission remains receivable and does not create fund liability yet

Statutory/tax treatment of this fund is a separate mapping decision and does not rewrite economic reality.

---

## 9. Developer/Admin/Ops separation — newly confirmed requirement

Final product must distinguish at least three operational control planes:

### A. Operational Application

Daily staff work: vehicles, tasks, yearbook, inventory, service, evidence, payments, etc.

### B. Business/System Admin

Business administration: users, roles, positions, capabilities, master data, business rules, controlled overrides, workflow settings.

### C. Developer / Operations Console

Technical/operational system administration, e.g.:

- deployed version/build/release receipt
- D1 schema/migration state
- backup/restore health
- R2/media health
- job/outbox/queue status
- bank parser health
- integration/adapters
- Sepidar export/integration health
- AI/provider/integration configuration status
- domain/environment/TLS visibility
- feature flags/configuration
- observability/errors

Developer Console is **not** an unrestricted production-data God Mode. Developer capability does not automatically grant manager-private finance access or permission to mutate economic truth. Sensitive access and consequential operations require separate capabilities/audit/approval.

---

## 10. Product technology / infrastructure decisions to carry into final Blueprint

### 10.1 Primary implementation language

Do **not** rewrite the product to Python.

Direction:

- TypeScript/JavaScript remains the primary product/runtime language for the current Cloudflare Workers architecture.
- migrate weakly typed JS areas toward TypeScript where worthwhile.
- Python may be used later for specialized analytical/import/AI tooling when justified, without replacing the core.

### 10.2 Primary domain

Desired first infrastructure-facing change after the architecture/current-release safety gate:

`cartable.parsacar.ir`

The existing workers.dev address may remain as fallback/technical address where useful.

Developer/Ops Console should show primary domain, environment, route/TLS/health and verification state, but production-domain mutation must remain a controlled infrastructure/release action.

### 10.3 Hosting/resources

Current target stack remains sufficient:

- Cloudflare Workers — compute/runtime
- D1 — relational data
- R2 — media/evidence/object storage
- GitHub — source, PR, CI/CD, release source of truth

Do not buy a separate VPS/host merely because the application is growing. Add isolated Dev/Test data/services and external providers (SMS/email/video/etc.) only when their feature is actually introduced.

---

## 11. Simulation / 70-vehicle stress test — update now, execute later

The test catalogue must be expanded **now** so Architecture V2 is designed against the difficult cases, but the destructive/large Production simulation remains gated until foundation remediation and backup/restore verification.

Required composite stress cases now include at least:

- Vehicle Asset/VIN/temporal plate reuse and multiple ownership cycles
- late partner entry, partial/early exit, partner current-account imbalance
- general capital/financing vs equity
- corporate sale with different economic owner, invoice issuer, payer and beneficiary
- VAT reserve and tax exposure
- Chegini current-account, pending margin, partial customer collection, payment-on-account, later reconciliation
- Hasan/provider requested amount vs approved amount vs paid amount vs outstanding
- provider claims spanning several vehicles
- unresolved provider amount at sale/close
- employee salary/commission/fund/performance history
- legal dues before/during/after ownership period
- inventory multi-vehicle purchase/consumption
- bank third-party payments, POS batch, checks, bounced checks, reimbursements
- private-manager transactions and capability isolation
- correction/reversal after close
- duplicate/concurrent submissions, idempotency and merge safety
- no-hard-delete audit history

The existing 70-vehicle / TEST-101..170 structure can carry richer composite scenarios; vehicle count need not increase merely to test more dimensions.

---

## 12. RULES TO FINALIZE before Canonical Blueprint

These are not structural conflicts; they are controlled policy/implementation decisions that still need an explicit final rule:

1. **Tax Simulator algorithm and tax-year rule source** — exact scenario engine, evidence scoring, rate/version inputs and disclaimer/approval model.
2. **Overhead Allocation Drivers** — initial `direct where known + vehicle-days` is acceptable, but final configurable driver policy needs specification.
3. **Partnership Profit Basis defaults/templates** — contract-defined framework is final; available templates/default presentation still needs formalization.
4. **Financial Close Matrix** — exact conditions that are Warning vs Block vs Manager Override vs Post-Close Adjustment.
5. **Economic-vs-statutory document compliance treatment** — especially cases where official purchase documentation differs materially from economic acquisition reality. System must preserve both, flag variance and require accountant/legal/tax review; it must not fabricate or conceal reality.
6. **Chegini/organizational-service tax mapping** — statutory treatment for the two service modes and evidence sufficiency must be externally validated; economic current-account logic is already confirmed.
7. **Employee Fund / commission statutory mapping** — economic rule is confirmed; payroll/tax/accounting classification still requires professional/year-specific mapping.
8. **Developer/Ops privileged-action matrix** — exact permissions and approval gates for migrations, backups, config, domain changes, logs, support access and emergency operations.
9. **Domain cutover implementation plan** — DNS/custom-domain, environment, fallback and rollback steps; this is an infrastructure execution detail, not a business-rule gap.
10. **Real-return/inflation analytics benchmark** — foundation seam only; defer benchmark choice until feature is actually prioritized.

---

## 13. Conflict audit

### Resolved conflicts / superseded assumptions

- `all 12 bank accounts are manager-owned` → superseded by current confirmed legal ownership: one company account exists.
- `plate as permanent vehicle key` → superseded by Vehicle Asset + VIN + temporal plate + Ownership Cycle.
- `company and personal activity are two independent operational businesses` → superseded by one Parsacar management reality with multiple legal/tax entities.
- `one generic partner_percentage for anyone providing money` → superseded by Vehicle Equity Timeline + Partner Current Account + Capital/Financing Arrangement.
- `one profit number` → superseded by direct economic profit, allocated-overhead management profit, tax estimate and optional real-return analytics.

### Unresolved structural conflicts

**None found in this pass.**

The remaining issues in section 12 are rule/policy finalization or implementation gaps, not contradictions in the core model.

---

## 14. Legacy audit finding about the user's tax concern

The concern that performance tax had disappeared from Cartable discussions was valid.

The legacy accounting package contains explicit rules that:

- company performance tax and VAT are separate;
- VAT is not vehicle profit;
- company performance tax is based on taxable profit/income and allowable costs;
- personal tax activity profiles also existed as separate controls.

Therefore performance tax was **not a newly invented requirement today**; it was a legacy requirement that was underrepresented in the Cartable architecture discussion and is now formally backfilled.

A fully specified historical formula for allocating final performance tax to each vehicle partner was **not found as a sufficiently authoritative universal rule** in this audit. The current confirmed direction therefore remains stronger and safer: Tax Engine works at Taxpayer/Period level; partner settlement uses its explicit Partnership Profit Basis; any tax burden charged to partners must be an explicit contractual rule rather than a hidden global assumption.

---

## 15. Source set reviewed in this pass

Legacy/backfill evidence was taken from the project library and prior project context, including the curated chat 1–12 master data and master/handoff materials containing rules for:

- company performance tax and VAT
- personal tax activity profiles
- legal dues and insurance
- yearbook/expense dedupe
- performer vs payer distinction
- internal employee work
- inventory receipt/consumption
- unknown transaction handling
- settlement-vs-expense distinction
- overhead/private expense categories
- many-party bank/payment audit cases
- Sepidar accounting/export context

This is a requirements audit, not a claim that every historical raw message was manually reread line-by-line. The curated chat1–12 master and handoff artifacts are treated as the controlled legacy requirement source for this pass; any later explicit user correction overrides them.

---

## 16. Gate to the final architecture pass

The next artifact after this audit should be the consolidated:

**Parsacar Unified Business, Data & Financial Blueprint — Canonical V2**

but only after the rules-to-finalize are either:

- explicitly resolved now,
- intentionally parameterized/configurable,
- or deliberately deferred as `LATER FEATURE` without blocking the foundation.

At that point Architecture V2 becomes the single design authority, and implementation agents should no longer reconstruct product rules from scattered chat history.
