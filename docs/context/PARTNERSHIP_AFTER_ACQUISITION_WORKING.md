# Parsacar — Post-Acquisition Vehicle Partnership — Working Decision Note

> Status: Working architecture/business-rule note for later consolidation. Not yet Production implementation approval.

## 1. Problem

Parsacar must support adding a partner to a vehicle **after the vehicle has already been purchased and may already have incurred costs or appreciated/depreciated in market value**.

Examples:
- Partner joins at original purchase.
- Vehicle was bought by the manager alone, later a third party contributes money and becomes a partner.
- Vehicle has accumulated repair/parts/service costs before the new partner joins.
- Market value may have materially changed before the new partner joins.
- More costs may occur after the partner joins.
- Sale and final settlement happen later.

The system must not assume all partners joined at purchase time or that partnership percentage always equals historical cash contribution / original purchase price.

## 2. Core rule: partnership entry is a dated economic event

A new partner joining an existing ownership cycle must create an explicit **Partnership Entry Event** with:
- vehicle asset + ownership cycle
- effective date/time
- incoming partner
- existing partner(s)
- transaction type
- agreed vehicle/equity valuation at entry date where applicable
- contribution / consideration amount
- where the money actually went
- acquired economic share percentage
- profit/loss participation percentage if different
- future-cost funding rule
- evidence / agreement / approval
- payer / recipient / bank allocations
- confidentiality where needed

Historical economics before the entry date must remain attributable to the pre-existing owner(s). No silent retroactive rewrite of historical contributions or profit.

## 3. Distinguish four economically different cases

### A. Partner joins at purchase / original co-investment

If partners fund the acquisition together at inception, ownership can normally be derived from the agreed capital contributions, unless the agreement explicitly defines another profit/loss allocation.

Example:
- purchase price = 1,000m
- A funds 700m
- B funds 300m
- default economic share = A 70%, B 30%

Acquisition costs and later costs follow the agreed cost-sharing rule.

### B. Secondary purchase of an existing partner's share

A vehicle is already owned/economically held by an existing partner. A new partner pays **the existing partner personally** to acquire part of that existing interest.

Example:
- agreed current vehicle value = 2,500m
- Fereydoun pays manager 1,000m for a share
- acquired share = 1,000 / 2,500 = 40%
- manager retains 60%

The 1,000m is consideration to the manager, not new capital belonging to the vehicle/project.

This method preserves the fact that appreciation or depreciation before the new partner's entry belonged economically to the pre-existing partner.

### C. Primary capital injection into the vehicle/project

A new partner contributes cash **into the partnership/project**, not to an existing partner personally.

If the agreed pre-money value is 2,500m and the new partner injects 1,000m:
- post-money value = 3,500m
- new partner share = 1,000 / 3,500 = 28.5714%
- existing owner share = 71.4286%

The partnership now economically owns the vehicle plus the contributed capital/cash or whatever that contribution is used to acquire/pay.

### D. Financing / profit participation without ownership transfer

Sometimes a person may provide liquidity but the parties may not intend a true ownership share in the vehicle. Examples:
- partner loan
- short-term financing
- principal return + agreed share of future profit
- check discount / liquidity financing

This must not be forced into vehicle ownership percentage. It is a financing instrument/obligation with its own settlement rule.

## 4. Recommended Parsacar default for a late incoming partner

Do **not** calculate a late incoming partner's share from historical book cost automatically.

Recommended default:

> Use an explicitly agreed **Entry Valuation / Fair Economic Value at the partnership entry date** and distinguish whether the new money is paid to an existing owner (secondary share transfer) or injected into the project (primary contribution).

Reason:
- historical purchase cost may be far below or above current economic value
- inflation and market movement can be material
- prior repairs/costs and prior appreciation belong economically to the party that bore the vehicle before the new partner entered, unless they explicitly agree otherwise

The system should permit a negotiated alternative, but it must be explicit and auditable.

## 5. Vehicle valuation at entry

The system needs an **Entry Valuation Snapshot** separate from accounting cost.

Possible evidence:
- agreed negotiated value between partners
- comparable market listings / dealer estimate
- manager-approved valuation
- third-party appraisal where needed

Store:
- valuation amount
- valuation date/time
- valuation method/source
- who proposed it
- who approved it
- evidence
- confidence / note

Valuation is not the same as realized sale price and must not silently change historical accounting cost.

## 6. Example requested in discussion

Facts before new partner entry:
- original purchase: 1,500m toman
- costs incurred before partner entry: 120m
- historical invested cost: 1,620m
- current agreed market/economic value at entry: 2,500m
- Fereydoun contributes/pays: 1,000m
- future costs after entry: 90m
- final sale price: 2,750m

### Recommended interpretation if Fereydoun pays the manager to acquire an existing share

Entry valuation = 2,500m.

Fereydoun share:
- 1,000 / 2,500 = 40%

Manager retains:
- 60%

The pre-entry appreciation is economically preserved for the manager rather than being gifted to the incoming partner.

### Future 90m cost under proportional cost sharing

- Fereydoun expected funding: 36m
- Manager expected funding: 54m

If one party actually pays more than this, **do not automatically change ownership percentage**. Instead record:
- partner payable/receivable, or
- partner loan/current account,
unless there is an explicit approved dilution/revaluation event.

### Sale at 2,750m

Gross sale allocation before unrelated settlement adjustments:
- Fereydoun 40% = 1,100m
- Manager 60% = 1,650m

Fereydoun economic basis after entry/future costs:
- 1,000 + 36 = 1,036m
- profit = 64m

Manager total economic result across the whole cycle in this simplified example:
- original cost + pre-entry costs + manager share of future costs = 1,500 + 120 + 54 = 1,674m
- cash from selling 40% interest to Fereydoun = 1,000m
- sale proceeds retained at 60% = 1,650m
- simplified total profit = 976m

The system should be able to report both:
1. whole-cycle economics for the original owner, and
2. post-entry economics for each partner from their own entry date.

## 7. Why historical-cost percentage is dangerous as the default

Using historical invested cost 1,620m as if it were today's partnership value can transfer pre-entry appreciation to the new partner unintentionally.

If the intention is explicitly "we ignore market value and calculate partnership based on contributed historical capital", Parsacar may support it as an **Alternative Agreed Method**, but it must display a warning and record that the parties intentionally rejected current valuation.

## 8. Ownership percentage vs capital/current account must be separate

Do not make share percentage fluctuate every time somebody pays an expense.

Keep at least these concepts separate:
- economic ownership/profit share
- capital contribution history
- partner current account / amounts paid on behalf of partnership
- partner receivable/payable
- loans/financing
- distributions/withdrawals

Default rule for post-entry expenses:
- expected responsibility follows partnership cost-sharing percentage
- actual payer is recorded separately
- overpayment creates partner receivable/current-account balance
- underpayment creates partner payable
- percentage changes only through an explicit **Partnership Amendment / Dilution / Share Transfer Event**

## 9. Partnership timeline must be temporal

A single ownership cycle can have changing partnership composition over time.

Example:
- Day 1–50: Manager 100%
- Day 51: Fereydoun acquires 40%
- Day 51–70: Manager 60%, Fereydoun 40%
- Day 71: another approved amendment may change shares

Reports and allocations must use the share schedule effective at the event date, not today's percentage retroactively.

## 10. Add/remove/transfer partner capabilities required

Architecture must eventually support:
- add partner after acquisition
- partner joins at acquisition
- partial share transfer from one partner to another
- partner exits before vehicle sale
- partner sells only part of their share
- new contribution without share transfer
- dilution/revaluation by explicit agreement
- partner loan without equity
- profit-sharing financing without legal/economic ownership
- multiple partners joining on different dates
- settlement after final vehicle sale
- post-close adjustment affecting partnership settlement

### Early exit before vehicle sale

A partner asking for their money back does **not** automatically cancel partnership or entitle them to the original nominal amount. Exit is a separate dated economic event.

Support:
- manager buys out all/part of partner share
- another approved person buys all/part of partner share
- partner remains invested but receives an advance/loan/distribution without changing equity
- explicit negotiated early-exit settlement

Store separate dates for:
- economic exit effective date
- settlement/payment date

If the partner exits economically today but is paid later, ownership/profit participation stops on the agreed effective date and a payable is created for the exit settlement amount.

Default exit valuation should be explicit and agreement-driven, e.g. agreed current net vehicle/equity value, not silently original contribution. Adjust for the partner's open current-account receivables/payables and unresolved cost share.

Partnership agreement should be capable of recording exit terms such as notice period, valuation method, manager/right-of-first-refusal, approval of replacement partner, whether principal is guaranteed, and any agreed liquidity/early-exit adjustment. Do not hard-code these business terms globally.

## 11. Bank and payment lineage remains independent

As with the broader Parsacar finance rule, economic partners are not necessarily bank payer/recipient identities.

A partnership entry may involve:
- Fereydoun is the economic incoming partner
- money paid by C
- money received by D

The Partnership Entry Event links economic intent to actual bank facts through reconciliation rather than assuming incoming partner = payer and existing partner = recipient.

## 12. Reporting required

Per vehicle/cycle show:
- partnership timeline
- partner percentages by effective period
- entry valuation(s)
- historical contributions
- actual payments by partner
- expected cost share
- over/under funding/current-account balance
- pre-entry vs post-entry appreciation/profit
- partner-specific realized profit
- unresolved costs/claims
- final settlement

Portfolio reports should also show partner exposure and open settlements across vehicles.

## 13. Legal/accounting caution

This is an internal product/economic-model recommendation, not a substitute for the final Iranian legal/tax contract structure. Before generating final legal agreements or tax/accounting treatment, reconcile the chosen economic method with qualified Iranian legal/accounting advice.

Iranian Civil Code partnership provisions generally recognize shared rights in a common asset and provide that profit/loss follows the partners' shares unless otherwise agreed in qualifying circumstances; therefore the system must preserve the explicitly agreed shares and terms rather than infer them silently.

## 14. Consolidation classification

- Temporal partnership model: FOUNDATION NOW
- Entry valuation snapshot: FOUNDATION NOW
- Secondary vs primary contribution distinction: FOUNDATION NOW
- Partner current accounts / reimbursements / settlement: FOUNDATION NOW or before Finance Web Operational Gate
- Full partner-facing portal: LATER FEATURE
- Advanced automated valuation: LATER / AI-assisted, never automatic financial truth

## 15. Separate concept: Managed Capital / External Capital Provider

Parsacar also has a materially different real-world arrangement: a person may give the manager a pool of money (e.g. 2,000m toman) with an instruction such as "work with this money and pay me a return" without initially identifying a specific vehicle.

This must **not** automatically create vehicle ownership.

Introduce a first-class **Capital Arrangement / Investment Mandate** concept with:
- capital provider
- principal committed/received
- effective date
- agreement type
- return model
- maturity/termination terms
- withdrawal/notice terms
- confidentiality
- evidence/contract
- actual payer/recipient bank lineage
- outstanding principal
- accrued/realized return where applicable
- allocations to vehicle cycles or other business uses
- unallocated cash balance

One capital arrangement may fund multiple vehicles over time, and one vehicle may use multiple capital sources. Therefore the relation must be many-to-many through explicit allocation records.

### 15.1 Vehicle-specific conversion

The manager may later tell the capital provider: "you are a partner in this specific vehicle."

That must create an explicit conversion/allocation event from the general capital arrangement into a vehicle-specific participation. The system must record:
- amount allocated
- vehicle/cycle
- effective date
- whether this becomes actual equity ownership, profit participation only, or financing
- entry valuation if equity is created
- share/profit rule
- remaining unallocated capital in the general arrangement

Do not infer vehicle ownership merely because the provider's money was used to buy a car.

### 15.2 Return models must be distinguished

At minimum support separate economic types:

1. **True vehicle equity/partnership** — provider bears vehicle-specific profit/loss according to the agreed share and timeline.
2. **Portfolio/profit-sharing capital** — provider's return is linked to realized profits from an agreed set of activities/vehicles, without necessarily owning each vehicle directly.
3. **Fixed/predetermined-return financing** — principal plus an agreed scheduled return amount/rate, economically distinct from partnership.
4. **Principal-only loan/temporary liquidity** — no ownership and no profit share.
5. **Hybrid/custom agreement** — only with explicit reviewed terms; never silently mapped to equity.

The UI should ask a business-language question such as "این پول بابت چیست؟" and then route to the correct instrument; staff should not need accounting/legal terminology.

### 15.3 Fixed monthly return is not vehicle partnership

If a person gives 2,000m and the agreement says, for example, "8% per month regardless of which vehicle is bought or whether that vehicle earns profit", Parsacar should classify the economic record as a **financing/return obligation**, not as a percentage of a vehicle.

The system may track what the parties state and the resulting cash-flow obligations, but it must not label a fixed-return arrangement as vehicle equity merely to make the accounting fit.

Because fixed/predetermined returns on money can have significant legal implications in Iran, such arrangements must carry a **Legal/Tax Review Required** flag before Parsacar generates or treats any contract template as legally approved. The product must not be designed to disguise a financing arrangement as a fictitious partnership.

### 15.4 General capital withdrawal

If the capital provider later requests their money back, this is governed by the Capital Arrangement's termination/notice/settlement terms, not by vehicle-sale status alone.

The system must know:
- principal still outstanding
- capital currently unallocated
- capital currently tied to open vehicle cycles
- realized but undistributed returns
- accrued/pending agreed return if the instrument is a financing obligation
- pending sale proceeds
- settlement date vs economic termination date

If money is economically locked into a vehicle, the system should surface liquidity exposure rather than pretending the provider can be settled from that vehicle immediately.

## 16. Architecture consequence

Do not create one generic `partner_percentage` concept for every person who gives the manager money.

Parsacar needs at least three separate foundations:

- **Vehicle Partnership / Equity Timeline**
- **Partner Current Account / Settlement Ledger**
- **Capital Arrangement / Financing & Investment Ledger**

They can link to each other, but they are not interchangeable.

This distinction is FOUNDATION NOW because collapsing them later would corrupt historical profit, partner exposure, liabilities, bank reconciliation, and vehicle P&L.