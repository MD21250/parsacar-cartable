# Parsacar Unified Business & Data Blueprint — Working Notes Checkpoint

> **Status:** Working notes / brainstorming checkpoint — **NOT final architecture, NOT implementation spec, NOT roadmap approval.**
>
> Purpose: preserve all business rules, pain points, design decisions, and pending ideas discussed before the final architecture-consolidation pass. The user has explicitly said more ideas are coming. Do not treat this file as permission to implement or deploy anything yet.
>
> This checkpoint exists so the next discussions can continue without losing detail. When the user says the idea-gathering phase is finished, this material must be reconciled with the current Context Bridge, Architecture V2, roadmap, issues, PRs, and code before becoming canonical.

---

## 1. Primary product problem

The main problem is **not lack of forms**. The main problem is that Parsacar has many real-world input channels and complex business/financial relationships, while the current form-centric approach makes information fragmented, duplicated, late, ambiguous, and difficult to reconcile.

The most important goal is therefore:

> **Build one integrated system with one traceable business truth, not a collection of disconnected forms.**

This is especially critical in Finance, but the same rule applies to Vehicles, Inventory, Yearbook, Tasks, People, External Services, Documents, Reports, AI, Search, and future integrations.

The previous six-form approach and other legacy data-entry habits are **not the design authority for the future system**. They may remain temporarily for compatibility during migration, but the new product must be designed from real Parsacar operations and data relationships first.

---

## 2. Core operating principle

The proposed master principle is:

> **Capture now → Enrich later → Reconcile before close**

And for data integration:

> **One real-world event → one canonical record/chain → multiple controlled effects/views.**

A user should report the reality they know. The system, not the employee, is responsible for propagating the appropriate effects to vehicle timeline, tasking, inventory, finance, reporting, and audit.

Example:

- Dariush hands vehicle 316 to Hassan for bodywork.
- User should not separately update vehicle location, yearbook, task list, contractor log, and future financial tracking.
- One canonical handoff/service event should drive those linked effects.

The goal is to hide system complexity behind a very simple user experience.

---

## 3. New unified data-entry concept

Users should not have to decide “which form” a fact belongs to. A primary action such as **ثبت اتفاق جدید** should present a small number of real-world action types, for example:

1. Vehicle entry / purchase
2. Vehicle handoff, movement, or referral
3. Work performed on vehicle
4. Part / item / inventory movement
5. Expense or purchase
6. Customer payment evidence / receipt claim
7. Sale / contract / customer delivery
8. Document, photo, or evidence capture
9. Issue, exception, or follow-up
10. Financial/vehicle close as a controlled management process

These are user-facing scenarios, not isolated domain silos.

Each canonical event should have a common envelope such as:

- event ID
- business event date/time
- recorded-at timestamp
- recorder
- performer/actor
- event type
- vehicle asset / ownership cycle where relevant
- party/person/provider
- location
- description
- evidence/attachments
- source/provenance
- operational effect
- possible financial effect
- possible inventory effect
- truth/completeness state
- responsible owner for unresolved information

Unknown information must be a valid state; users must never be forced to invent values simply to pass a form.

However:

> **Unknown without an owner/deadline is not acceptable.**

---

## 4. User experience rule: complexity stays behind the screen

Parsacar operations are complex, but employees — especially the manager — will not consistently register information if they face cluttered screens or many variables.

Therefore UX must use progressive disclosure:

- **Quick Capture:** seconds, only what the user truly knows now.
- **Structured Completion:** additional details later by the appropriate person.
- **Financial Reconciliation:** finance workbench, not operational-user burden.

Examples:

- “316 → Hassan → bodywork on driver door” should be enough for the initial handoff.
- “762, 850,000 toman, front part, paid from Dariush personal card, no invoice yet” should be a valid immediate expense capture.

Advanced fields appear only when context requires them.

Manager capture should be even lower-friction and should eventually support image/voice-assisted structured drafts, but AI must not define accounting truth or bypass business rules.

---

## 5. Finance backbone: three truth layers + reconciliation

A central financial principle is to separate:

### A. Business/operational reality
Examples:
- Hassan performed work.
- A part was bought.
- Customer owes 4 billion.
- Dariush personally paid a company expense.

This can create a financial obligation/receivable/payable, even before money moves.

### B. Claim / payment evidence
Examples:
- Customer presents 32 payment slips and claims full settlement.
- Provider brings a handwritten claim.
- Invoice or receipt image is provided.

Evidence is **not automatically bank-confirmed truth**.

### C. Bank fact
The bank statement establishes that money actually moved, but usually does not establish its business reason.

### D. Reconciliation / allocation
A dedicated reconciliation layer links money movement to obligations, claims, sales, purchases, reimbursements, internal transfers, provider settlements, etc.

The core chain is:

Business event → obligation/claim → evidence → bank fact → allocation/reconciliation → approval/close → reporting.

---

## 6. Canonical finance ledgers/foundations required

The blueprint should include at least:

1. Financial Obligations / Claims Ledger
2. Payment Evidence Registry
3. Canonical Bank Fact Ledger
4. Many-to-many Allocation Ledger
5. Reconciliation Engine
6. Employee/owner reimbursement
7. Personal-funded company expense
8. Company-funded personal use/receivable
9. Internal bank transfer pairing
10. Bank coverage and statement-gap tracking
11. Unmatched / exception queues
12. Open financial commitments
13. Financial close + post-close adjustments
14. Settlement state independent of physical vehicle delivery
15. Truth/confidence/completeness states
16. Responsibility + escalation workflow
17. Financing/liability transactions where needed
18. POS settlement batching
19. First-class check lifecycle

No bank transaction should be forced into a false expense simply to “balance” the system.

---

## 7. Many-to-many financial relationships are mandatory

Parsacar cannot assume one transaction ↔ one vehicle or buyer = payer / seller = recipient.

Real relationships include:

- 32 payments → one vehicle sale
- one payment → multiple invoices or multiple vehicles
- one reimbursement payment → many employee-paid expenses
- one provider payment → services across multiple vehicles
- one invoice → multiple vehicles/items
- multiple third-party payers → multiple third-party recipients for one economic deal

Key conceptual roles must be independent:

- Economic Buyer
- Economic Seller
- Payer
- Recipient
- Beneficiary
- Guarantor where relevant
- Intermediary/financier where relevant

Rule confirmed from prior Parsacar cases:

> **A can transact economically with B while money moves from C to D.**

The system must preserve that lineage without forcing fake party identities.

---

## 8. Customer settlement and vehicle delivery are separate

Example: a 4 billion sale where the customer presents 32 payment slips.

Possible states:

- Contract receivable: 4,000m
- Customer-claimed paid: 4,000m
- Bank-confirmed: 3,970m
- Outstanding: 30m

Customer evidence may prove intent/claim, but settlement is not fully bank-confirmed until matched.

The vehicle may already be physically delivered. The system must therefore separate:

- Sale agreement
- Physical delivery
- Customer settlement
- Check/payment-plan settlement
- Eligibility to issue power of attorney
- Power of attorney issued
- Registration/title transfer
- Provider-cost resolution
- Partner settlement
- Financial close

In real Parsacar practice, physical delivery can happen before final settlement; power of attorney is often withheld until settlement/check clearance, though the manager may override for trusted people.

Therefore delivery/POA/close rules need controlled, audited overrides rather than unrealistic hard blocks.

---

## 9. Bank account reality at Parsacar

Current reality:

- There are currently 12 bank accounts; this number may increase or decrease.
- These accounts are legally/personal accounts of the manager, but they are also heavily used for Parsacar business inflows/outflows.
- They cannot be modeled simply as “company accounts” vs “personal accounts.”

Each account therefore needs at least two separate concepts:

1. **Legal/account owner**
2. **Operational usage classification**

Possible operational usage classifications:

- Parsacar operational/general
- digital petty-fund/operating account
- mixed personal + business
- mostly personal
- POS settlement account
- special-purpose settlement account

Blue Bank specifically functions as Parsacar’s **digital petty operating fund**. There is effectively no meaningful cash petty cash; cash use may be negligible (e.g. ~100k toman in a month).

Real-life exceptions:

- Blue card may be lost/unavailable.
- Manager may hit transaction limits.
- Two employees may need different cards simultaneously.
- Another manager-owned card/account may be used temporarily.
- Employees may pay personally and be reimbursed.

The expense must therefore not be hard-bound to a single bank/card mechanism.

---

## 10. Private Finance Vault for manager-sensitive transactions

Because the same manager-owned accounts contain both Parsacar business and private life transactions, the system needs a **Private Finance Vault / restricted private accounting area**.

Bank statement import should still ingest the complete statement so balance, coverage, duplication, and transfer integrity remain correct.

Each transaction can conceptually be classified as:

- Business
- Private
- Mixed/Split (architecture support now, full feature later)
- Unknown
- Needs manager classification

### Public finance visibility for a private-classified transaction
General finance users may see:

- date
- amount
- bank/account
- incoming/outgoing direction
- counterparty name if available
- account/card/IBAN identifying data if present in the bank fact

But should not see:

- private reason/classification details
- manager-private notes
- private relationship/context

They can see only a status such as:

> “Classified/resolved in manager private finance.”

The system should **not require personal relationship labels** (girlfriend, spouse, family relation, etc.). Private categories can stay generic or fully private.

Full private-finance detail is currently restricted to:

- Manager
- Full system administrator

No ordinary finance role should get it by default.

This boundary must apply to:

- UI
- Search
- Reports
- Export
- AI
- MCP
- APIs

An AI session without private-finance capability must not receive those hidden details and must not be able to infer them from unrestricted raw context.

Privacy must not destroy financial lineage: a private movement may later have a business relationship, e.g. prior private loan/advance later settles part of a vehicle purchase indirectly.

---

## 11. Personal-funded company expenses and reimbursements

If an employee pays a Parsacar cost personally:

Example: Dariush pays 700k for car wash.

Immediate effect:

- vehicle/company expense = 700k
- company payable to Dariush = 700k
- company-bank movement = zero

Later payment from a manager/Parsacar account to Dariush is a **reimbursement settlement**, not a second expense.

Same pattern applies to manager-funded business expenses where appropriate, but manager accounts are mixed and need private/business classification support.

Weekly employee reimbursements can group many underlying expenses; e.g. Alireza spends 6m through the week, then receives one 6m settlement. The bank transfer reconciles against a reimbursement batch, not a new expense.

The opposite case must also be supported:

- company/operational account pays a personal expense
- this must not become Parsacar expense
- it may become private use / receivable / restricted classification depending on context

Traditional employee advances are uncommon at present; keep the architecture seam, but do not make advance management a first-release priority.

---

## 12. Bank ingestion and normalization

The desired end-state is that Parsacar itself accepts the raw files for the bank accounts; the user should not need to send them to an external AI/chat first for conversion.

Recommended flow:

Raw bank file → detect bank/account/format → deterministic bank adapter/parser → validation → canonical bank transactions → dedupe/overlap protection → reconciliation.

Rules:

- Each bank may have a different raw report format.
- Internally all bank rows must normalize to one canonical model.
- Preserve the original raw source file as evidence.
- Imports must be idempotent.
- Overlapping date ranges must not duplicate rows.
- Missing statement periods/gaps must be visible.
- Use deterministic tested parsers for known formats.
- AI can help when a format changes, descriptions are ambiguous, or candidate matching needs interpretation, but AI should not re-parse stable bank formats from scratch each time.

Desired operational cadence:

- daily or every 1–2 days: import current bank data when practical
- automatic matching after import
- daily review of unresolved items
- weekly reconciliation review as a safety net, not the first time discrepancies are discovered

Future bank APIs/open-banking connections should plug into the same canonical ingestion layer rather than requiring finance redesign.

Future Android SMS should be only a **candidate/near-real-time source**, not bank truth.

---

## 13. Bank coverage / freshness

Each bank account needs explicit coverage state, e.g.:

- covered through date/time
- unmatched transaction count
- partially matched count
- statement gaps
- stale/sync warning

Reports must not imply full-period certainty if relevant bank coverage is incomplete.

---

## 14. Blue Bank as digital petty operating fund

Blue Bank is operationally used for daily small Parsacar expenses.

The system should track account/card custody when useful, because unexplained withdrawals can first be routed to the person who had/used the card.

Suggested responsibility model:

- Transaction Actor
- Account/Card Custodian
- Finance Reconciler
- Finance Approver

Unknown bank movements should have an owner, due date, and escalation path.

---

## 15. POS / Shaparak reconciliation

Parsacar has a POS terminal whose settlement goes to the Mellat current account ending in **993**.

Current problem:

- multiple customer POS payments can occur during the day
- bank statement may show only one aggregated Shaparak settlement row
- currently nobody reliably records which POS payment belonged to which customer/vehicle

This must change.

Required concept:

**POS Receipt → POS Settlement Batch → Bank Shaparak Transaction**

Example:

10 customer POS receipts → one aggregated Shaparak bank credit.

Each POS swipe should have a very fast capture flow such as:

- customer/vehicle/deal
- amount
- POS
- timestamp automatic

Then the next bank settlement can reconcile the batch.

---

## 16. Checks are a first-class financial object

Checks are common both as received and issued instruments.

Required lifecycle includes at least:

- Received
- Held
- Due
- Deposited
- Cleared
- Bounced
- Re-presented
- Replaced
- Transferred/endorsed
- Discounted
- Cancelled
- Returned

Important real scenario:

- customer provides a 3-month check
- Parsacar needs liquidity today
- manager transfers/discounts the check through a personal relationship
- financier deducts an amount and transfers cash/bank funds now

The system must model:

face value → check transfer/discount → actual proceeds → financing/discount cost → continuing check trace.

Manager-facing check-discount capture must be very fast; advanced accounting fields stay behind the scenes.

---

## 17. External providers and delayed invoices: open financial commitments

A recurring problem is that providers such as Reza Khani may perform several jobs but submit the final invoice later. If Parsacar waits until vehicle sale to ask for the invoice, vehicle cost/profit is stale and misleading.

Therefore the system must create an **Open Financial Commitment** as soon as a service/job occurs, even if amount is unknown.

Possible states:

- amount confirmed
- estimated/reserved amount
- amount unknown, invoice pending

Example:

Reza Khani — vehicle 396 — electrical work — amount unknown — invoice pending.

Vehicle profitability should show:

- confirmed costs
- estimated/reserved costs
- count/list of unresolved amount commitments
- reliability warning if open commitments exist

### Provider follow-up cadence

Do not wait until sale.

Recommended:

- short due date after completion (e.g. 48 hours where appropriate) to obtain amount/invoice
- weekly provider-account review as a safety net
- automatic queue such as “Reza Khani: 4 jobs with no final amount”

This must integrate with the previously discussed External Services / Provider Settlement architecture.

---

## 18. External Services / Provider workflow — pending final consolidation

Previously discussed but not yet formalized as final architecture:

- Provider Party is separate from security role.
- Service categories/capabilities such as bodywork, mechanic, electrician.
- Provider may have no login at all; Parsacar must still work.
- Canonical External Service Order at vehicle/part handoff.
- Track requested work vs actual work.
- Track who delivered, where, parts handed over, current location/status.
- Provider proposed charge vs manager-approved charge.
- Approved charge vs actual payment are separate.
- Partial payments and provider balances.
- Provider workshop and performer/apprentice can be separated if needed.
- Optional narrow provider portal later.
- Provider dossier/history: jobs, vehicles, amounts, adjustments, payments, outstanding, rework/warranty, photos.
- Financial close should detect unresolved provider/service costs.
- Late discovered cost after close becomes explicit post-close adjustment rather than silent historical rewrite.

### Provider claim reconstruction fallback

For late handwritten/ambiguous claims:

- preserve Raw Claim verbatim
- structured interpretation separately
- unresolved vehicle allowed
- evidence-based candidate matching across service orders, movements, yearbook, tasks, parts, photos, notes, temporal plate/alias history
- never auto-finalize uncertain money
- settlement sessions may reconcile many claims
- approved amount can exist even while vehicle allocation remains unresolved
- historical resolution must assign to the correct ownership cycle

This is a fallback; the normal workflow should prevent the problem through open service orders/commitments.

---

## 19. Inventory procurement and vehicle costing

Parsacar often buys more parts than immediately needed to reduce courier/shipping cost.

Therefore purchasing 5 units for a vehicle that uses 2 must not charge all 5 units to that vehicle.

Correct flow:

- purchase receipt 5 → inventory stock
- issue/install 2 → vehicle-cycle cost
- remaining 3 → inventory balance

Inventory provenance, returns, warranty, scrap, reservations, custodian/hand-off, and source lots remain important architecture requirements.

---

## 20. Yearbook and tasks should be derived from canonical events

The Yearbook should stop being a separate primary data-entry island.

If structured events happen during the day — vehicle handoff, part issue, expense, customer payment evidence, vehicle return — they should automatically compose the daily timeline/yearbook.

Free-text notes remain available for events that have no structured equivalent.

Tasks should also be created from business events where appropriate, e.g.:

- follow up with provider
- collect missing invoice
- resolve unknown bank transaction
- collect customer shortfall
- complete missing evidence

---

## 21. Data-quality accountability and performance

Every unresolved item should have:

- owner
- created time
- due date
- resolved time
- escalation history
- reason/status

Response quality/timeliness should contribute to employee performance reporting **only when the item was actually that person’s responsibility**.

Examples:

- if Dariush used the Blue card and leaves a withdrawal unexplained for days, that is a data-quality delay attributable to him
- if a provider has not submitted an invoice and Dariush was not responsible for follow-up, do not penalize Dariush

Performance reports should go beyond task counts and may include:

- completion/timeliness
- data-quality discipline
- response to assigned exceptions
- vehicle/job throughput
- handoff accuracy
- rework/errors
- unresolved items created/resolved
- trends vs prior periods

Manager performance can also be analyzed, subject to access/privacy constraints.

---

## 22. Reporting dimensions: vehicle-centric AND time-centric

Parsacar’s accounting can be strongly vehicle/ownership-cycle-centric, but monthly/quarterly reporting is still mandatory.

Required report dimensions include:

- Vehicle / ownership-cycle
- Person / employee
- Party / provider / customer
- Bank account
- Inventory / item
- Time period (daily/monthly/quarterly/etc.)

Examples:

- cars sold in Farvardin
- confirmed profit in Farvardin
- open/estimated commitments affecting apparent profit
- parts consumed in a month
- Alireza performance in Khordad, strengths/weaknesses
- manager performance/improvement areas where authorized
- provider jobs/amounts/outstanding
- bank reconciliation quality

Vehicle financial close and period reports are distinct concepts.

A formal monthly hard-close does not exist operationally today. Do not force it into the first release. Keep architecture ready for future period-close controls.

---

## 23. Financial close and post-close adjustment

Financial close should be separate from sold/delivered status.

Before close, system should evaluate at least:

- purchase price/settlement
- customer settlement/checks
- open provider commitments
- inventory/parts costs
- outstanding employee reimbursements
- partner settlement where relevant
- unresolved bank allocations
- significant unknowns/evidence gaps

Manager may use a controlled override in specific cases, but override must be permissioned, reasoned, and audited.

Late costs/claims after financial close become explicit **Post-Close Adjustments**; never silently rewrite history.

---

## 24. No Hard Delete — confirmed non-negotiable

Real operational/financial facts must not be permanently deleted without trace.

Corrections use mechanisms such as:

- reversal
- correction
- supersede/amendment

Audit must preserve who changed what, when, and why.

Draft/test-only data may have separate controlled cleanup semantics, especially the planned synthetic simulation with test provenance.

---

## 25. Media, evidence, photos, and video

Current pain:

- phone photos of invoices, vehicles, receipts, IDs, etc. accumulate in the gallery
- later they are copied to laptop as an unstructured mix
- finding a specific customer ID or invoice can take hours

The future workflow should capture media **in context**, e.g.:

- Vehicle 396 → document → Reza Khani invoice → camera
- Customer sale → identity document → camera
- Vehicle intake → body/interior/engine video

Metadata should link the object to canonical entities/events at capture time.

### Storage architecture

Do not store full image/video blobs in D1.

- D1 stores metadata, relationships, hashes, permissions, object keys, dimensions, dates, etc.
- R2/object storage stores original media/files.
- Thumbnails/optimized variants are loaded lazily.
- Full-resolution images/video only load on demand.

This separation is required for site speed and database scalability.

### Image optimization

User should not need to manually use online compression tools.

The media pipeline should handle orientation, resize/compression, and efficient display formats/variants automatically. Preserve original evidence when appropriate and serve optimized viewing versions.

### Video

2–3 minute vehicle intake/condition videos are desirable and useful.

Architect Media Service abstraction so storage/delivery can evolve (e.g. object storage, later dedicated video delivery/transcoding) without changing vehicle/business domain models.

Archive size must not cause normal operational screens to fetch large media libraries. Use pagination, thumbnails, lazy loading, and on-demand media retrieval.

---

## 26. Evidence / provenance principle

Every important fact should be traceable to why/how it is known.

Potential sources include:

- structured form/event
- bank statement
- payment receipt
- invoice
- provider notebook photo
- contract
- vehicle/document photo
- SMS candidate
- employee statement
- manager statement
- AI-derived proposal

AI-derived data is a proposal unless validated by appropriate rules/human approval.

Evidence/provenance is one of the highest-priority architectural foundations for future AI reliability and auditability.

---

## 27. Communication Center / SMS — pending final consolidation

Previously discussed and still pending final architecture pass:

Do not build SMS as a one-off feature. Design a future **Communication Center** with channels such as:

- in-app
- Web Push
- future Android push
- SMS
- optional email later

Needs:

- single/manual messaging
- bulk messaging
- templates
- event-triggered rules
- scheduled delivery
- queues
- retries
- delivery status/history
- rate limits/quiet hours
- cost/count preview
- capability-based permissions
- separate approval for sensitive bulk/automated sending
- audit exact message/recipient/actor/template/trigger/result

Outbound communications and inbound SMS ingestion are separate concerns.

---

## 28. AI / Agent / MCP readiness — pending final consolidation

The product should be **Agent-ready**, not merely have a chatbot.

Core rules:

- AI is never Source of Truth.
- AI uses domain tools/application services, not unrestricted DB SQL.
- Material capabilities should be toolable.
- AI authority levels: read → suggest → draft → execute with confirmation → bounded automation.
- Policy/RBAC/approval enforcement lives in Parsacar, outside the model.
- Provider-neutral Model Gateway.
- Context layer only retrieves authorized/task-relevant data.
- Audit AI runs/tool calls/approvals/effects.
- Maintain an evaluation dataset before model upgrades.
- Long-running AI tasks use background jobs/checkpoints.

MCP is relevant but must remain an **adapter**, not domain core:

Canonical Core → Application Services → Web API / Android API / MCP Adapter.

MCP exposure must obey the same capabilities/privacy controls, including manager-private finance.

---

## 29. Future foundations to evaluate in final consolidation

High-value architecture foundations previously identified:

1. Evidence & Provenance Engine
2. Ingestion & Reconciliation Hub
3. Configurable Rules / Workflow Engine
4. Durable Background Jobs / Outbox
5. Integration Hub
6. AI Control Plane
7. AI Evaluation Lab
8. Hybrid Knowledge Layer (SQL/FTS/vector/relationship traversal)
9. Temporal/versioned business data beyond vehicles
10. Immutable Financial Close + Adjustment Engine
11. Physical identity layer (QR/barcode/NFC) for keys/docs/parts/vehicles
12. Vision-first intake
13. External portals
14. Unified Communication Center
15. Device trust/passkeys
16. Observability/trace IDs
17. Analytics/history export seam
18. Feature flags/configuration registry
19. Data Quality/Integrity Engine
20. Operational Digital Twin

Top architecture-first candidates remain:

- Evidence/Provenance
- Ingestion/Reconciliation
- Rules/Workflow Engine
- Durable Jobs/Outbox
- AI/Integration Tool Layer

Avoid trend-first complexity such as premature microservices, Kubernetes, blockchain, shared multi-tenant DB, full event sourcing, or unrestricted AI SQL.

---

## 30. Current product direction still applies

- **Web-first, future-ready.**
- Build responsive operational Web first.
- Keep core/application boundaries ready for Android, SMS ingestion, native push, AI agents, MCP, external integrations, and other future clients.
- Do not start Android feature development yet.
- Product model remains reusable single-tenant application with separate deployments/data per customer, not one shared multi-tenant database.

---

## 31. Exception catalogue must be designed before Finance V2 is considered complete

The final blueprint must explicitly define behavior for at least:

- customer underpayment
- overpayment
- duplicate/fake payment evidence
- bank transaction without business record
- business expense/obligation without payment yet
- employee/manager personal-funded business expense
- company-account personal expense
- internal transfer
- bank fee
- refund
- reversed/cancelled bank transaction
- bounced/replaced checks
- check discount/transfer
- multiple payments for one sale
- one payment across multiple vehicles/invoices
- third-party payer/recipient
- POS batch settlement
- duplicate statement import
- overlapping statement imports
- missing statement day/range
- balance mismatch
- unknown counterparty
- ambiguous matching candidates
- late data entry
- late provider invoice
- closed vehicle with late cost
- vehicle delivered with customer balance
- incomplete legal title/POA settlement
- inventory purchase before vehicle assignment
- general overhead with no vehicle
- private/mixed manager transactions
- financing/liability movements

Exceptions must become explicit queue items rather than disappearing into notes.

---

## 32. When brainstorming ends: required consolidation pass

When the user says the ideas are finished, perform a formal **Future Architecture / Unified Blueprint Consolidation Pass** before implementation.

That pass must:

1. Compare all working notes with current Architecture V2 and Context Bridge.
2. Reconcile with current roadmap/issues/PRs/code.
3. Identify duplicates, conflicts, hidden dependencies, and missing foundations.
4. Classify requirements into:
   - Foundation now
   - Before Web Operational Release
   - Later P1/P2
   - Deferred/watch
   - Drop/simpler alternative
5. Produce a coherent Business & Data Logic Blueprint covering:
   - Master system map
   - Event taxonomy
   - Vehicle lifecycle
   - Finance/bank/reconciliation
   - Checks/POS/reimbursements/private finance
   - Inventory
   - External services/providers
   - Parties/roles/privacy
   - Tasks/yearbook
   - Documents/media/evidence
   - Communication
   - AI/agent/MCP
   - Reporting/performance
   - Close/adjustment
   - Exception/approval map
   - Data lineage matrix
6. Only after user review/approval should the cleaned result be formalized in canonical Context Bridge docs, roadmap/issues, migrations, or implementation work.

---

## 33. Key non-negotiable sentence

A concise description of the intended system:

> **Every real Parsacar event is captured once; its operational and financial effects are linked to canonical entities; evidence is preserved; actual money movement is independently established by bank facts; reconciliation connects money to its real business cause; unresolved discrepancies remain visible with owners and deadlines; and every report, balance, vehicle profit, and AI answer can trace back through that chain.**
