# Parsacar — Session Decision & Action Register — 2026-08-17

> **Purpose:** durable checkpoint of decisions, actions, pending ideas, and current implementation state discussed through this session, so nothing material is lost before the final architecture-consolidation pass.
>
> **Status:** this register distinguishes **CONFIRMED**, **PENDING CONSOLIDATION**, **ALREADY EXECUTED**, and **OPEN** items. It is not itself permission to deploy Production.
>
> **Rule:** where this register conflicts with later explicit user decisions, the later explicit user decision wins. Before implementation, reconcile this register with `docs/context/`, current issues/PRs, and the actual codebase.

---

# A. CONFIRMED PRODUCT / ARCHITECTURE DECISIONS

## A1. Primary goal: one integrated system

- The highest-level design goal is **one integrated system with one traceable business truth**, not a set of disconnected forms/modules.
- This is especially critical for Finance/Banking, but applies equally to Vehicles, Inventory, External Services, Yearbook, Tasks, People, Documents, Search, Reporting, AI, and future integrations.
- The previous six-form model and prior fragmented data-entry habits are **not the design authority** for the future product.
- Future UI and workflows must be derived from real business events and relationships first.

## A2. New data-entry philosophy

Confirmed master principles:

- **Capture now → Enrich later → Reconcile before close.**
- **One real-world event → one canonical chain → multiple controlled effects/views.**
- Users should report the reality they know; the system propagates effects to vehicle timeline, tasking, finance, inventory, reporting, and audit.
- Unknown data is valid; users must not invent values just to submit a form.
- Unknown items must have **owner + due date + escalation path**.
- Complexity must stay behind the screen. Employees and especially the manager should see low-friction, context-sensitive flows with progressive disclosure.
- Quick capture, later structured completion, and finance reconciliation are separate stages.

## A3. Event-oriented UX direction

Future user-facing actions should be scenario/event based, not legacy-form based. Expected categories include:

1. Vehicle entry / purchase
2. Vehicle handoff, movement, or referral
3. Work performed on vehicle
4. Part / item / inventory movement
5. Expense or purchase
6. Customer payment evidence / receipt claim
7. Sale / contract / customer delivery
8. Document / photo / evidence capture
9. Issue / exception / follow-up
10. Controlled close / settlement

These are UX scenarios, not isolated data silos.

## A4. Finance role of Parsacar vs Sepidar

Confirmed direction:

- Parsacar should be the **integrated operational + management-finance system**.
- It should not try to duplicate a full statutory accounting suite unnecessarily.
- Confirmed/normalized operational-financial data can later be exported/integrated to Sepidar.

## A5. Finance backbone: separate truth layers

Finance must distinguish:

1. **Business / operational reality** — what happened and what obligation/receivable/payable it creates.
2. **Claim / evidence** — invoice, receipt, payment slip, provider notebook claim, etc.
3. **Bank fact** — what money actually moved.
4. **Allocation / reconciliation** — why that bank movement occurred and which obligation(s) it settles.

The bank is the source of truth for **money movement**, not automatically the source of truth for **business purpose**.

Core chain:

Business event → financial obligation/claim → evidence → bank fact → allocation/reconciliation → approval/close → reports.

## A6. Required finance foundations

The new finance architecture must support:

- Financial Obligations / Claims Ledger
- Payment Evidence Registry
- Canonical Bank Fact Ledger
- Many-to-many Allocation Ledger
- Reconciliation Engine
- Employee/owner reimbursement
- Personal-funded company expense
- Company-funded private/personal movement handling
- Internal transfer pairing
- Bank coverage / statement-gap tracking
- Unmatched / exception queues
- Open Financial Commitments
- Financial Close + Post-Close Adjustment
- Settlement state separate from physical delivery
- Truth/confidence/completeness states
- Responsibility + escalation
- Financing/liability cases
- POS settlement batching
- First-class check lifecycle

No unknown bank row may be forced into a fabricated expense merely to make reports balance.

## A7. Many-to-many finance relationships are mandatory

Confirmed rule:

> **A may transact economically with B while money moves from C to D.**

The system must not assume buyer=payer or seller=recipient.

Independent roles must exist for at least:

- Economic buyer
- Economic seller
- Payer
- Recipient
- Beneficiary
- Guarantor when relevant
- Financier/intermediary when relevant

Supported real patterns include:

- 32 bank payments → one vehicle settlement
- one bank payment → several invoices/vehicles
- one employee reimbursement → many expenses
- one provider payment → several vehicle jobs
- multiple third-party payers → multiple third-party recipients for one deal

## A8. Vehicle sale, delivery, legal transfer, and finance close are separate

The following are separate states/workflows:

- Sale agreement
- Physical delivery
- Customer settlement
- Check/payment-plan settlement
- Eligibility for power of attorney
- Power of attorney issued
- Registration/title transfer
- Open provider-cost resolution
- Partner settlement
- Financial Close

Real practice allows delivery before final settlement in some cases. POA is often withheld until settlement/check clearance, but the manager can override for trusted people. Therefore use controlled, audited override rules rather than unrealistic hard blocks.

## A9. Bank accounts: manager-owned but operationally mixed

Confirmed reality:

- The current 12 bank accounts may increase or decrease.
- They are legally/personal accounts of the manager but are also used heavily for Parsacar business inflows/outflows.
- Accounts must therefore have separate concepts for **legal owner** and **operational usage classification**.

Possible operational classifications include:

- Parsacar operational/general
- digital petty operating fund
- mixed personal/business
- mostly personal
- POS settlement account
- special settlement account

Blue Bank is operationally the **digital petty operating fund**. Traditional cash petty cash is negligible and is not a first-release priority.

## A10. Private Finance Vault

Confirmed requirement:

- Full bank statements are still ingested so balances, coverage, duplication, and transfer integrity remain correct.
- Bank transactions may be classified as Business / Private / Mixed-Split / Unknown / Needs manager classification.
- Full Mixed/Split feature is architecturally supported now but not a first implementation priority.

For a manager-private classified transaction, general finance may see:

- date
- amount
- bank/account
- direction
- counterparty name if present
- account/card/IBAN identifying data if present in the bank fact

General finance must **not** see:

- private reason/classification detail
- manager-private note
- private relationship/context

It may display only a status such as: “Resolved in manager private finance.”

The system must not require labels such as girlfriend/spouse/family relation. Private descriptions may remain generic or fully private.

Full private detail access is currently restricted to:

- Manager
- Full system administrator

The privacy boundary applies to UI, Search, Reports, Export, AI, MCP, and APIs.

AI sessions without private capability must not receive private details and must not be able to infer them from unrestricted raw context.

Privacy must preserve financial lineage: a movement initially classified private may later have a legitimate business settlement relationship.

## A11. Employee personal spending and reimbursement

If an employee personally pays a Parsacar cost:

- the business/vehicle expense is recognized once
- the company becomes payable to that employee
- no company-bank movement exists yet

Later transfer to the employee is a **reimbursement settlement**, not a second expense.

Weekly grouping/batching is valid, e.g. Alireza has multiple expenses totaling 6m then receives one 6m reimbursement.

Traditional employee advances are uncommon; keep an architectural seam but do not prioritize a full advance-management feature for first release.

## A12. Bank ingestion and normalization

Confirmed desired product behavior:

- The user should upload raw bank exports directly to Parsacar.
- The user should not need to send files to ChatGPT first for normalization.
- Known bank formats should use deterministic tested parsers/adapters, not AI-by-default.
- Preserve the original raw bank file as evidence.
- Normalize all banks to one canonical transaction model.
- Imports must be idempotent and overlap-aware.
- Duplicate rows and overlapping date windows must not create duplicate transactions.
- Missing statement periods/gaps must be visible.
- AI may assist with changed formats, ambiguous descriptions, and candidate matching, but must not replace deterministic parsers for stable formats.

Operational target:

- bank import daily or every 1–2 days where practical
- auto-matching after import
- daily unresolved-item review
- weekly reconciliation review as a safety net, not the first discovery point

Future bank APIs/open-banking connections and future Android SMS candidates must enter the same canonical ingestion layer.

Android SMS is a candidate/near-real-time source, **not bank truth**.

## A13. Bank coverage / freshness

Each bank account should expose:

- covered-through date/time
- unmatched count
- partially matched count
- statement gaps
- stale/sync warning

Reports must qualify totals when relevant bank coverage is incomplete.

## A14. Blue Bank operational custody

Blue card usage may vary because cards can be lost/unavailable, transaction limits may be hit, or multiple employees may need payment sources simultaneously.

Model responsibilities separately:

- Transaction Actor
- Account/Card Custodian
- Finance Reconciler
- Finance Approver

Unknown bank movements get owner + deadline + escalation.

## A15. POS / Shaparak

Confirmed current behavior:

- POS settles to Mellat current account ending in **993**.
- Many customer POS swipes may appear in the bank statement as one aggregated Shaparak row.
- Current practice does not reliably record which customer/vehicle each POS swipe belongs to; this must change.

Required model:

**POS Receipt → POS Settlement Batch → Shaparak Bank Transaction**

Quick POS capture should require minimal information such as customer/vehicle/deal + amount, with timestamp/device inferred where possible.

## A16. Checks are first-class

Checks are common both received and issued.

Support lifecycle including:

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

Check discounting/financing is a real use case:

customer future check → transferred/discounted by manager → reduced proceeds received today → financing/discount cost preserved → full check trace retained.

Manager-facing flow must be very fast.

## A17. Open Financial Commitments / delayed provider invoices

Confirmed requirement from cases such as Reza Khani and vehicle 396:

- As soon as work/service occurs, create an **Open Financial Commitment** even if the final amount is not known.
- Allowed states include final amount, estimated/reserved amount, or amount unknown/invoice pending.
- Vehicle profitability must show confirmed cost, estimated/reserved cost, unresolved commitment count, and a reliability warning.

Do not wait until vehicle sale to discover missing invoices.

Recommended operating cadence:

- short due date after job completion where appropriate (e.g. 48h) to obtain amount/invoice
- weekly provider-account review as safety net
- automated provider queues such as “Reza Khani: 4 jobs without final amount”

## A18. No Hard Delete

**CONFIRMED NON-NEGOTIABLE.**

Real operational/financial facts are not permanently deleted without trace.

Use correction / reversal / supersede / amendment mechanisms with audit trail.

Draft/test-only data may use separately controlled cleanup semantics, particularly synthetic simulation data with explicit provenance.

## A19. Inventory purchase vs vehicle consumption

Because parts are often bought in larger quantities to reduce delivery cost:

- purchase of 5 items creates inventory receipt of 5
- only the quantity actually issued/installed to a vehicle becomes that vehicle's cost
- remaining quantity stays in stock

Do not force all purchase cost to a single vehicle simply because the purchase was triggered by that vehicle.

## A20. Reporting remains period-based as well as vehicle-based

Vehicle lifecycle/cycle accounting does **not** replace monthly/quarterly reporting.

Required reporting axes include:

- Vehicle / ownership cycle
- Person / employee
- Party / provider
- Bank/account
- Inventory/item
- Time period

Expected reports include monthly/quarterly sales, profitability, costs, parts consumption, inventory movement, provider payables/open commitments, bank/reconciliation status, and performance trends.

Employee/manager performance should go beyond task counts and may include timeliness, assigned exception resolution, data-quality discipline, vehicle/job throughput, delays, and trend analysis.

Performance penalties/metrics must only apply when the item was actually that person's assigned responsibility.

## A21. Media / evidence / document architecture

Current gallery/laptop workflow is unacceptable because invoices, vehicle photos, IDs, payment slips, etc. become an unstructured archive.

Confirmed direction:

- Media is captured in business context whenever possible (vehicle, party, document type, event, invoice, settlement, etc.).
- D1 stores metadata/relationships, **not large image/video blobs**.
- Actual files belong in R2 / media storage.
- Use optimized display variants, thumbnails, lazy loading, pagination, and on-demand full-media fetch.
- Preserve originals when evidence value requires it.
- Architect a Media Service abstraction so later video delivery/transcoding can evolve without changing domain models.
- 2–3 minute vehicle intake/condition video is a desired use case.
- Mobile image capture should eventually compress/resize/orient automatically; users should not manually run images through external compression sites.

## A22. Privacy and AI

AI for ordinary users must not access manager-private financial details.

Only manager and full system administrator currently have the private capability.

This must be enforced in the data-access/tool layer, not merely hidden in UI.

## A23. Web-first, future-ready

Confirmed product direction:

- Responsive operational Web first.
- Do **not** start Android feature development yet.
- Keep core/application boundaries ready for Android, SMS ingestion, native push, offline/retry, AI agents, MCP, external APIs/integrations, and future clients.
- Reusable single-tenant product with separate deployment/data per customer; do not move to one shared multi-tenant DB.

---

# B. PENDING CONSOLIDATION — IMPORTANT IDEAS, NOT YET FINAL IMPLEMENTATION REQUIREMENTS

These must not be lost, but are intentionally not yet converted into implementation tickets/migrations unless separately noted.

## B1. External Services / Provider system

Key pending design ideas:

- Provider Party separate from security role.
- Service capabilities/categories (bodywork, mechanic, electrician, etc.).
- Provider Profile exists even without a login.
- Optional future limited provider portal.
- External Service Order at vehicle/part handoff.
- Requested work vs actual work.
- Provider/apprentice distinction; debt belongs to provider/workshop as appropriate.
- Claimed amount vs approved amount stored separately.
- Partial settlement and outstanding provider payable.
- Provider dossier/history: jobs, vehicles, proposed/approved amounts, discounts, payments, outstanding, rework/warranty, timing, photos.
- Provider Claim may be created before exact vehicle is resolved.
- Preserve raw claim text separately from structured interpretation.
- Evidence-based claim reconstruction across service orders, movements, yearbook, tasks, parts, photos, notes, and temporal vehicle identity.
- Never auto-finalize uncertain money mappings.
- Provider Settlement Session can reconcile many old claims together.
- Confirmed payable may exist while vehicle allocation remains unresolved.
- Human conflicting claims remain explicit conflict, not last-save-wins.
- Late resolution targets correct historical ownership cycle and uses Post-Close Adjustment if already closed.

## B2. Communication Center / SMS

Do not build SMS as an isolated feature. Future concept is a **Communication Center** with channels such as in-app, Web Push, future Android push, SMS, and optionally email.

Pending capabilities include:

- single/manual send
- bulk send
- templates
- automated event-triggered messages
- scheduled messages
- delivery queue/status/retry/history
- cost/count preview
- quiet hours / rate limits
- explicit permissions for single, bulk, automated, template/rule/provider management, and audit
- bulk confirmation/approval safeguards
- provider adapter boundary
- sensitive-data classification

Inbound SMS ingestion remains separate from outbound communications.

## B3. AI / Agent / MCP readiness

Confirmed direction, pending feature scope:

- Product should be Agent-ready, not merely chatbot-ready.
- AI uses canonical Domain Tools/Application Services, never direct unrestricted Production SQL.
- Toolable domain actions should eventually include vehicle search/dossier, provider jobs, bank exceptions, task draft, allocations, inventory, etc.
- Authority levels: read → suggest → draft → execute with confirmation → bounded automation.
- Policy/capability engine is separate from the model.
- Model Gateway should be provider-neutral.
- Context layer returns only authorized/task-relevant data.
- Audit AI runs, tool calls, approvals, and effects.
- Maintain Parsacar eval datasets before model upgrades.
- Long-running AI work uses background jobs/checkpoints.
- MCP is an adapter, never the domain core:
  `Canonical Core → Application Services → Web API / Android API / MCP Adapter`
- Future A2A may be complementary but should not drive current complexity.

## B4. Future architecture foundations to evaluate in final consolidation

Keep these on the radar and classify as foundation-now / seam-now / later / discard during final pass:

1. Evidence & Provenance Engine
2. Ingestion & Reconciliation Hub
3. Configurable Rules / Workflow Engine
4. Durable Background Jobs / Outbox
5. Integration Hub (API/Webhook/MCP adapters)
6. AI Control Plane
7. AI Evaluation Lab
8. Hybrid Knowledge Layer (SQL/FTS + Vector + relationship traversal)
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

If forced to prioritize architecture foundations today, the strongest candidates previously identified were:

- Evidence/Provenance
- Ingestion/Reconciliation
- Rules/Workflow Engine
- Durable Jobs/Outbox
- AI/Integration Tool Layer

Explicit trend-first items not recommended: blockchain, Kubernetes, premature microservices, full event sourcing, shared multi-tenant DB, unrestricted AI SQL.

---

# C. ALREADY EXECUTED / FORMALIZED ACTIONS

## C1. Architecture and roadmap work already formalized before this checkpoint

The repository already contains formal architecture/context work that remains authoritative and must be reconciled with this register rather than duplicated blindly.

Key formalized items include:

- Issue #76 — Architecture remediation before 144-day Production simulation
- Issue #78 — Unified global search + advanced section search
- Issue #79 — Comprehensive reporting center and audit-grade ledgers
- Issue #80 — Partnership workflow
- Issue #81 — Controlled Core Rewrite / Architecture V2
- Issue #82 — Person-independent roles/productization
- Issue #83 — Developer & Ops Console
- Issue #85 — UI/UX redesign direction
- Issue #86 — Master data/searchable selects
- Issue #87 — **Web-first V2 stabilization and future-ready platform** roadmap
- Issue #89 — **Web-first, client-agnostic and integration-ready platform architecture**

## C2. Context Bridge

Merged PR #88 created the cross-account context bridge under `docs/context/` and root `AGENTS.md` points agents to it.

Merge/squash commit previously recorded:

`ebf2f6dbc79e1ca2128059c12d61b2f33354d864`

## C3. Web-first future-ready architecture docs

Merged PR #90 finalized the Future Clients & Integrations architecture direction and related Context Bridge updates.

Merge/squash commit previously recorded:

`17bd2bed623e11102adba07a99398648847486a2`

No runtime/migration/Production changes were made by that docs work.

## C4. PR #77 vehicle identity / ownership cycle foundation

Current conceptual implementation priority remains stabilization of Draft PR #77 before moving onward, unless the user explicitly changes priority.

Important constraints:

- Do not deploy PR #77 to Production until all vehicle intake/write paths are safely migrated.
- Remove named-user hard-codes before merge.
- Reconcile branch history/CI with latest `main` using real Git before merge/deploy.
- No Production action was authorized by the current brainstorming work.

## C5. Monthly Technology Radar automation

An automation was already created and enabled:

- Title: **Parsacar Tech Radar**
- Schedule: first day of each month at approximately 08:00 Asia/Tehran (flexible schedule), starting 2026-09-01
- Purpose: aggressively filter developments in MCP, agents, realtime/voice/multimodal AI, OpenAI/comparable model ecosystems, Cloudflare platform components, Android capabilities relevant to future SMS/mobile, auth/passkeys, observability, integration standards, and other materially relevant technologies.
- Each item should be classified as **adopt now / prepare architecture now / watch / ignore**, with project-decision revisit flags where relevant.

## C6. Plus + Pro operating model

Confirmed working model:

- **Plus = Product Brain / Business & Architecture Authority**
- **Pro = Lead Implementation Engine**
- Plus/Codex can review with richer business context.
- Pro Work can perform deep technical analysis.
- Pro Desktop Codex handles implementation.
- GitHub + Context Bridge are the handoff authority between accounts.
- Pro should start by reading `AGENTS.md`, `docs/context/START_HERE_FOR_AI.md`, relevant context docs, issues/PRs, then code.
- Technical QA primarily in Pro; business QA/architecture approval primarily in Plus.

---

# D. CONFIRMED SIMULATION / VALIDATION CONTEXT STILL IN FORCE

The 144-calendar-day Production simulation remains a later validation phase, **after architecture/integration remediation**.

Existing agreed constraints include:

- Production current environment may eventually host clearly labeled synthetic test data because it has not yet been handed to staff and has no real operational data.
- Test data uses normal modules/tables and ordinary users may see it during the run.
- Mark as `آزمایشی — شبیه‌سازی ۱۴۰۵` or equivalent.
- Maintain `test_run_id` / provenance for selective cleanup.
- Only ~20–30 live notifications; suppress historical notification floods.
- Official holidays + Fridays off; Thursdays to 15:00.
- A few holidays have one emergency Dariush task completed same day.
- Use all configured bank account identities with synthetic transactions.
- Opening inventory and opening party/vendor/customer balances zero.
- Least-privilege permission upgrades only when tests prove necessary.
- Business actor attribution may be realistic, but immutable auth/security logs must never be falsified.
- Sepidar exports must be marked TEST / DO NOT IMPORT.
- Fresh full D1 + R2 backup and independently verified restore is a hard gate immediately before seed.
- Full restore remains emergency-only; normal cleanup is selective by provenance.
- Backdated domain events require safe domain/API support; no blind direct D1 inserts that bypass validation.

---

# E. OPEN / DEFERRED ITEMS — NOT YET DECIDED

The following are intentionally not treated as final implementation decisions yet:

- Exact final taxonomy and UI count of event-entry actions
- Exact SLA/due date per event/provider type; 48h is a design recommendation, not universal law
- Exact monthly/period close policy; monthly hard close is not currently required
- Exact first-release scope for Mixed private/business split transactions
- Exact first-release depth of employee advances
- Exact media implementation split between R2-only and dedicated video service/transcoding
- Exact external provider portal scope/timing
- Exact Communication Center implementation phase
- Exact MCP/server/tool surface and AI execution permissions
- Exact Rules/Workflow engine implementation technology
- Exact future Android implementation approach (native/Kotlin/Flutter/TWA/hybrid); Android feature work is deferred
- Exact bank/open-banking providers and which of the 12+ accounts can be connected online

---

# F. FINAL CONSOLIDATION PROCEDURE

When the user says the idea-gathering phase is finished:

1. Read this register and `UNIFIED_BLUEPRINT_WORKING_NOTES.md` in full.
2. Read current Context Bridge docs, Architecture V2, roadmap, issues/PRs, and current code.
3. Reconcile duplicates/conflicts and classify each item:
   - Foundation now
   - Before Web Operational Gate
   - P1/P2 later
   - Architecture seam only
   - Drop / simpler alternative
4. Produce the **Parsacar Integrated Business & Data Blueprint**, including at least:
   - master system/data-flow map
   - unified event/data-entry protocol
   - vehicle lifecycle
   - finance/bank/reconciliation
   - checks/POS/reimbursements/private finance
   - inventory
   - external services/providers
   - parties/roles/privacy
   - tasks/yearbook
   - documents/media/evidence
   - communication
   - AI/agent/MCP
   - reporting/performance
   - financial close/post-close adjustment
   - exception/approval map
   - data-lineage matrix
5. Audit the Blueprint against real Parsacar edge cases before any broad implementation.
6. Only after user approval, update canonical Context Bridge/roadmap/issues and implementation tasks.
7. No Production deploy is implied by this checkpoint.
