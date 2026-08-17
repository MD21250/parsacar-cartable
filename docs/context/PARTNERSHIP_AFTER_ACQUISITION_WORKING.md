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

## 15. Early partner exit / liquidity request before vehicle sale

A partner may need liquidity before the vehicle is sold. Parsacar must therefore treat **partner exit as another dated economic event**, not assume every partnership survives until vehicle sale.

Core rule:

> A partner asking for their money back does not automatically mean their original contribution is returned at face value, and does not by itself end the partnership. The exit method, valuation, buyer of the exiting share, settlement amount, and effective exit date must be explicit.

### 15.1 Supported exit paths

The system should support at least:

1. **Full buyout by an existing partner** — e.g. manager repurchases all of Fereydoun's 40%.
2. **Partial buyout** — e.g. Fereydoun sells 20% and retains 20%.
3. **Transfer to a new third-party partner** — another person buys Fereydoun's share.
4. **Project/partnership-funded redemption** — only if explicitly agreed and financially feasible; record the source of liquidity and its effect separately.
5. **Temporary financing instead of exit** — partner remains owner but receives a loan/advance against expected future settlement if separately agreed. This must not masquerade as an equity exit.

### 15.2 Default exit valuation rule

Recommended default when a partner exits before vehicle sale:

> Value the partner's share using an explicit **Exit Valuation Snapshot at the exit date**, not automatically the original amount invested.

The Exit Valuation Snapshot must record:
- effective date/time
- valuation amount
- basis: `as-is vehicle value` or another explicitly stated basis
- valuation source/method
- approvals/evidence
- known accrued liabilities/open commitments included or excluded
- any negotiated liquidity discount/premium

### 15.3 Net equity basis

Default economic calculation should use the partner's share of **net partnership equity at exit**, then reconcile partner current-account balances.

Conceptually:

`Net Partnership Equity = agreed current vehicle/project value + partnership cash/assets attributable to the cycle - accrued/open partnership liabilities included in the valuation basis`

Then:

`Gross Exit Share Value = partner ownership % × Net Partnership Equity`

Then adjust for partner-specific balances:

`Final Exit Settlement = Gross Exit Share Value + amounts partnership owes partner - amounts partner owes partnership ± explicit agreed adjustments`

Do not double-count costs: if the agreed vehicle valuation already reflects an `as-is` condition, future optional repair costs are not automatically subtracted again; already-incurred unpaid service/part obligations are liabilities and should be treated consistently. The valuation basis must be visible.

### 15.4 Example using the prior 40% partner

Assume Fereydoun owns 40% and later asks to leave before sale.

If current agreed net vehicle/project value at exit is 2,600m:
- gross value of Fereydoun's 40% = 1,040m

If manager had paid all 90m of post-entry expenses and Fereydoun still owes his 36m cost share:
- gross share value = 1,040m
- partner payable to project/manager = 36m
- simplified net exit settlement = 1,004m

If Fereydoun had already funded his 36m share, simplified settlement would remain 1,040m.

If market value had fallen so net equity were only 2,300m:
- 40% gross share value = 920m
- partner bears the decline unless the original partnership agreement explicitly guarantees principal/buyback value.

Therefore the system must **not** assume `Fereydoun paid 1,000m, therefore Fereydoun is always owed exactly 1,000m`.

### 15.5 Exit request is not the same as exit completion

Use an explicit lifecycle such as:

- Exit Requested
- Valuation Pending
- Offer Proposed
- Offer Accepted / Rejected
- Funding Pending
- Settlement Pending
- Settled
- Share Transfer Effective
- Closed / Cancelled

Until the agreed exit becomes effective, the partner normally remains economically exposed to the partnership under the existing agreement. Parsacar must not silently stop allocating costs/profit merely because somebody asked for liquidity.

If the parties agree that economic exposure stops on a date before cash settlement, record:
- effective transfer/cut-off date
- resulting payable to exiting partner
- settlement due date
- financing/interest/late terms if any

This separates **economic exit date** from **cash settlement date**.

### 15.6 Exit policy should be captured when partnership starts

To prevent disputes later, Partnership Entry should ideally capture an **Exit Policy** with configurable terms such as:
- may partner request early exit? yes/no/conditional
- notice period
- existing partners' right of first refusal
- valuation method at exit
- who approves valuation
- whether a liquidity discount/premium is allowed
- whether original capital is guaranteed or explicitly not guaranteed
- treatment of unpaid/open costs
- treatment of already-earned but unrealized appreciation/depreciation
- settlement deadline
- whether a third-party transferee needs approval

These terms are business/contract data, not hard-coded assumptions.

### 15.7 Accounting and reporting effects of a buyout

If manager personally buys Fereydoun's share:
- this is a **share transfer / partner settlement**, not a vehicle operating expense
- vehicle historical cost is not rewritten
- partnership timeline changes from 60/40 to 100/0 at the effective date
- future profits/losses/cost shares follow the new ownership schedule
- payment bank facts reconcile to the share-transfer settlement

If a new third party buys Fereydoun's share:
- manager may remain 60%
- Fereydoun becomes 0%
- new partner becomes 40%
- the original vehicle/cycle continues without restarting the cycle

The system must preserve all prior partner economics and never rewrite history.

### 15.8 Architecture classification

- Early exit / partial exit / share transfer timeline: FOUNDATION NOW
- Exit valuation snapshot: FOUNDATION NOW
- Partner current-account settlement: FOUNDATION NOW
- Exit request workflow and approval states: BEFORE PARTNERSHIP WEB WORKFLOW IS OPERATIONAL
- Right-of-first-refusal / detailed contractual exit-policy UI: LATER FEATURE but data model should allow it now
- Partner-facing self-service exit request: LATER FEATURE
