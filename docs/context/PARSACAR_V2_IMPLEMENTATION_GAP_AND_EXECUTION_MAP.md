# Parsacar V2 — Implementation Gap & Execution Map

> **Status:** execution companion to `PARSACAR_UNIFIED_BUSINESS_DATA_FINANCIAL_BLUEPRINT_V2.md` on the controlled architecture branch. No Production deploy permission.

The Blueprint defines product/business/data truth. This file defines implementation order and safe parallelization.

---

# 1. Core rule

Do not start broad UI feature expansion on unstable domain contracts.

Order:

`Canonical shared contracts → write paths → read models/workbenches → integrations → simulation → operational release`.

Parallel development is encouraged only after dependency boundaries are clear.

---

# 2. P0 shared foundations — serial / architecture-controlled

These contracts have high semantic coupling and should land in a controlled order.

## P0-A Vehicle Identity & Ownership Cycle

Required:

- physical Vehicle Asset
- VIN/chassis normalization
- temporal plate assignment/history
- non-overlapping plate reuse support
- operational aliases
- Ownership Cycle
- historical ambiguity handling
- migrate vehicle-linked finance/events to cycle-aware references where required

Known architectural danger: any old global-unique plate or whole-lifetime vehicle P&L assumption must not survive as hidden compatibility behavior.

## P0-B Party / Relationship Identity

Required canonical Party model and contextual roles:

- customer/buyer/seller
- provider/workshop
- employee/person
- partner/capital provider
- payer/recipient/beneficiary
- legal/tax entity

Security role is not business-party role.

## P0-C Canonical Event + Money + Time

Required:

- business-event datetime vs recorded-at datetime
- performer vs recorder vs payer
- source/provenance
- explicit Rial/Toman/currency semantics
- Persian-date normalization boundary
- idempotency/revision/audit contracts

## P0-D Finance Core

Required:

- obligations/claims
- bank facts
- evidence
- allocations
- reconciliation
- current-account derivation
- internal transfers
- reimbursements
- open commitments
- close/adjustments

## P0-E Authorization / Privacy

Required before private/finance/AI expansion:

- person-independent role/position/capability model
- field/record-level sensitivity support
- manager-private data-access boundary
- service-layer authorization

## P0-F Migration / Release Governance

Required:

- central migration ordering/reservation
- no direct Production migration by feature agents
- serialized Production release
- backup/preflight/migration/integrity/deploy/smoke receipt

---

# 3. Parallel workstreams after P0 contracts stabilize

The following can proceed concurrently if they consume stable shared contracts and do not redefine them.

## Stream A — Bank Ingestion & Reconciliation UX

- deterministic bank parsers
- coverage/freshness
- overlap/duplicate protection
- unmatched queue
- allocation workbench
- internal-transfer pairing
- raw-file evidence

## Stream B — Provider / External Services

- Provider Profile
- External Service Order
- Provider Claim
- requested/approved/paid/outstanding
- current account
- open commitment follow-up
- Chegini two-mode workflow

## Stream C — Inventory

- receipt/issue/return/scrap/warranty
- cost provenance
- vehicle-cycle consumption
- bulk purchase spanning vehicles

## Stream D — Media / Evidence

- R2 Media Service
- metadata and ACL
- thumbnail/optimized display
- contextual capture
- lazy loading
- video seam

## Stream E — Employee / Payroll / Performance

- Employee Activity Ledger
- daily drill-down
- performance summaries
- Payroll/Compensation
- commission receivable
- Employee Fund liability/distribution

## Stream F — Partnership / Capital

- temporal equity schedule
- entry valuation
- partner current account
- early exit
- general capital/financing
- partner settlement

## Stream G — Search / Reporting Read Models

- Persian normalization
- vehicle/party/provider search
- monthly/quarterly read models
- profit reliability
- exception reporting

## Stream H — Design System / Quick Capture UX

- simple role/context-sensitive event capture
- responsive/mobile-first web interactions
- My Inbox / missing-data queues

---

# 4. Finance/Tax follow-on after Finance Core

Implement as configuration-driven and reviewable:

- Legal/Tax Entity attribution
- VAT ledger/reserve view
- Taxpayer/Period
- Tax Evidence Gaps
- Economic-vs-Statutory Variance Cases
- Tax Simulator low/base/high scenarios
- Sepidar mapping/export provenance

Do not hard-code one year's tax rates into domain logic.

---

# 5. Financial Close implementation order

1. profit reliability from confirmed/estimated/unpriced costs
2. customer settlement state
3. check/payment-plan state
4. provider commitments/payables
5. partner settlement
6. legal-dues settlement
7. bank-coverage sufficiency
8. statutory/export review where applicable
9. Ready for Close
10. audited Close
11. Post-Close Adjustment

---

# 6. Developer / Operations Console minimum release scope

Before wider multi-agent/developer scaling, expose read-only/controlled technical status for:

- release/version
- D1 migration state
- backup health
- R2/media health
- jobs/outbox
- bank parser health
- integration status
- domain/TLS/environment
- errors/observability

Do not expose unrestricted SQL/business-record editing as a convenience feature.

Privileged consequential actions remain separate, auditable, confirmed, and preferably pipeline-backed.

---

# 7. Domain cutover

Target domain: `cartable.parsacar.ir`.

Implement as the first infrastructure-facing improvement after current release/architecture safety checks, without coupling it to business-schema redesign.

Cutover checklist later includes:

- Cloudflare custom domain/DNS
- TLS verification
- application origin/callback/config review
- fallback workers.dev endpoint policy
- smoke test
- rollback route
- Developer Console visibility

---

# 8. 70-vehicle simulation gate

Do not run the full production-backed simulation until:

- P0 identity/cycle contracts are integrated;
- finance write paths are cycle-aware;
- synthetic provenance/test-run IDs exist;
- backup D1+R2 is fresh;
- restore procedure has been verified;
- test-data cleanup is selective and provenance-based;
- critical role/privacy boundaries are testable.

Then expand TEST-101..170 scenarios with the composite cases defined in the Blueprint.

---

# 9. Web Operational Gate

The Web release is not considered operationally ready until at least:

- vehicle identity/cycle safety
- unified event capture path
- provider/open-cost trace
- inventory provenance
- basic Finance obligation/bank/reconciliation
- role/capability safety
- responsive UX for staff
- evidence/media usable on mobile
- critical settlement/close states visible
- no hard-delete audit behavior
- backup/release safety

Advanced AI, provider portal, Android, full statutory-accounting replacement and real-return analytics are not gate requirements.

---

# 10. Do not build now

Unless a later explicit decision changes priority:

- premature microservices
- Kubernetes
- blockchain
- full event sourcing
- shared multi-tenant database across customers
- unrestricted AI SQL access
- native Android before Web Operational Gate
- provider portal before internal provider workflow works
- complex physical cash module for negligible current cash usage
- Python rewrite of the current product

---

# 11. Immediate architecture-to-code sequence

Recommended order from the current project state:

1. Treat the V2 Blueprint as the design contract on the architecture branch.
2. Audit current schema/code against P0-A through P0-F.
3. Stabilize the existing vehicle identity/ownership-cycle foundation work before expanding dependent Finance/UI work.
4. Remove remaining person-name hard-codes from authorization paths.
5. Define canonical shared TypeScript contracts and migration dependency rules.
6. Split independent implementation slices into separate branches/PRs.
7. Build cross-domain integration tests before broad parallel merging.
8. Update simulation catalogue.
9. Run backup/restore gate.
10. Execute controlled simulation and remediate findings.
11. Pass Web Operational Gate.

---

# 12. Definition of done for V2 consolidation

The architecture-consolidation phase is complete when:

- one canonical Blueprint exists;
- legacy chat1–12 requirements have been backfilled;
- stale assumptions have explicit errata;
- no unresolved structural contradiction remains;
- non-structural tax/legal details are represented by versioned reviewable configuration rather than ignored;
- implementation order and parallel-development boundaries are explicit;
- old working notes are historical references, not independent implementation authorities.

This condition is now satisfied on the controlled architecture branch; promotion to `main` remains a separate review/merge decision.
