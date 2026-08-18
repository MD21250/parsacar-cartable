# Parsacar V2 — Current Code/Schema → Blueprint V2 Gap Audit

Date: 2026-08-18  
Status: **Architecture/implementation audit — NO Production mutation authorized or performed**  
Audit branch: `docs/v2-current-gap-audit-20260818`  
Canonical design base: `docs/unified-blueprint-working-notes-20260817`

## 0. Audit authority and precedence

This audit consumes, in order:

1. later explicit user decisions;
2. `PARSACAR_UNIFIED_BUSINESS_DATA_FINANCIAL_BLUEPRINT_V2.md`;
3. `PARSACAR_V2_IMPLEMENTATION_GAP_AND_EXECUTION_MAP.md`;
4. `BLUEPRINT_V2_CANONICAL_POINTER.md` and its supporting audits/errata;
5. current `main` code/migrations and verified Production release evidence;
6. older issues/working notes only as historical/execution evidence where they do not conflict with V2.

The three V2 canonical documents currently live on the controlled architecture branch and are not yet promoted to `main`. This audit therefore does **not** treat their absence from `main` as loss of authority; it treats promotion to `main` as a separate review decision.

---

# 1. Recovered current-state baseline

## 1.1 Repository source baseline

At audit start:

- repository: `MD21250/parsacar-cartable`;
- development source of truth: `main`;
- current `main` SHA observed: `17bd2bed623e11102adba07a99398648847486a2`;
- package version on `main`: `20.1.0`;
- `src/` remains dominated by the large legacy/runtime files `worker-v18.js` and `legacy-core.js`, plus `vehicle-closure-v20.js` and `voice-parser-v18.js`;
- `db/schema.ts` is intentionally empty, so **current schema truth is the ordered SQL migration history + verified D1 state**, not the Drizzle TypeScript schema file;
- committed migrations currently run through `0027_vehicle_closure_archive.sql` on `main`.

## 1.2 Last verified Production baseline from repository evidence

The last persisted, verified release evidence states:

- Production application version: `20.1.0`;
- deployed source commit: `a3b155094229211bf671dd28717e02d87b358706`;
- Cloudflare Worker Version ID: `9be0395e-8a90-4b69-a3b4-c6d7ddbca96e`;
- Production schema migration: `0027_vehicle_closure_archive.sql`;
- D1 `quick_check=ok` and zero FK violations were verified by the release finalizer;
- operational acceptance remains **Conditional Go**, not full operational acceptance.

Important: current `main` is newer than the deployed Worker source. A green or newer `main` commit is not proof of Production deployment without a new release receipt.

No fresh Production mutation, migration, deploy, seed, cleanup, D1 write or R2 write was performed in this audit.

## 1.3 Canonical architecture branch baseline

`docs/unified-blueprint-working-notes-20260817` is currently ahead of `main` by 13 commits and contains the consolidated Blueprint V2, execution map and canonical pointer. No PR promoting that branch to `main` was found at audit time.

## 1.4 Existing vehicle-foundation implementation work

Draft PR #77 (`fix/vehicle-identity-cycles`) already owns the Vehicle Asset / temporal plate / Ownership Cycle remediation. It is **not** safe to duplicate in another implementation branch.

Current audit observations for #77:

- Draft / DO NOT DEPLOY;
- 21 commits ahead of its merge-base and currently 2 commits behind current `main`;
- head observed: `547323d8a06a3f1b992962870c23e7bc0ccb0681`;
- adds migrations `0028` through `0032`, vehicle identity/intake modules, cycle-aware closure/economics and tests;
- latest observed CI run for that head (`31886125117`) concluded **failure**;
- existing handoff explicitly requires syncing latest `main`, eliminating new named-person routing, making all intake/re-entry paths canonical or explicit legacy adapters, and keeping the PR Draft until CI is green.

Therefore #77 is an **active P0 foundation under stabilization**, not a completed dependency.

---

# 2. P0-A — Vehicle Identity & Ownership Cycle

## Current implementation strengths

- stable `vehicles.id` exists;
- vehicle identity evidence/history tables exist in partial form (`vehicle_identity_events`, `vehicle_identity_details`);
- controlled vehicle closure, legal checks, bank settlement checks and audit exist;
- PR #77 already implements the intended new Asset/Cycle/Temporal Plate foundation and regression tests in a Draft branch.

## Blocking gaps on current `main`

1. `vehicles.plate` was created as globally unique.
2. Operational, finance, inventory, task, deal, legal and closure records primarily point directly to `vehicle_id`.
3. `vehicle_closures.vehicle_id` is UNIQUE, permitting only one terminal closure per vehicle record.
4. closure logic sets the physical vehicle record to sold/archived instead of closing one ownership cycle.
5. `vehicle_profit_summary_v19` aggregates purchase/sale/cost over the full `vehicle_id` lifetime.
6. current runtime contains no canonical `ownership_cycle_id` / `vehicle_asset_id` contract.
7. historical plate reuse and time-aware ambiguity are not available on `main`.

## Audit verdict

**RED / BLOCKING.** Do not build cycle-dependent Finance, Partnership, Tax attribution, Provider profitability or final reporting on current `main` semantics.

## Required next action

Stabilize **PR #77 only** as the single implementation owner for P0-A. Do not create a competing Vehicle Identity branch.

---

# 3. P0-B — Party / Relationship Identity

## Current implementation strengths

- `contact_entities` provides a useful early canonical-contact registry;
- `contact_services` and work-order links can associate a contractor contact with services;
- `master_party_registry` preserves imported master evidence and can link to `contact_entities`;
- `people` preserves authenticated/internal identities.

## Blocking gaps

Canonical relationships are still hybrid and text-heavy. Examples include:

- `supplier_name`;
- `counterparty`;
- `contractor`;
- `performed_by`;
- `external_party`;
- `delivered_by` / `handed_to`;
- financial `source_account` / `destination_account` strings.

There is no single first-class Party + contextual Party Role model capable of independently representing buyer, seller, payer, recipient, beneficiary, invoice issuer, provider, partner, capital provider and legal/tax entity roles.

Security identity (`people` / login) also remains too easily conflated with business-party identity.

## Audit verdict

**AMBER-RED / FOUNDATION PARTIAL.** Existing tables can be migrated/bridged, but downstream Finance and Provider work must not introduce more free-text party authority.

---

# 4. P0-C — Canonical Event + Money + Time

## Current implementation strengths

- `domain_records` and `domain_submission_routes` are a useful event-routing foundation;
- six business forms create source records, domain projections and audit entries;
- `occurred_on` and `created_at` are separate in some domain records;
- `record_sources` preserves provenance for selected records;
- money is generally stored as integer Rial in the database;
- Persian text/digit normalization helpers already exist in runtime;
- R2-backed attachments and audit hooks exist.

## Blocking gaps

1. one real-world event can still be represented independently across Yearbook, Inventory, Finance, Provider and Tasks without a mandatory shared canonical event envelope;
2. performer, recorder, payer, custodian, reviewer and approver are not consistently distinct ID-backed roles;
3. common provenance is not mandatory across all write paths;
4. explicit currency/unit semantics are not a first-class Money contract; Toman exists in form payload naming while storage is Rial;
5. event time, received time, bank date, document date and accounting date are not consistently modeled as separate semantics;
6. there is no platform-wide request/idempotency contract for critical writes; existing source IDs/dedup logic cover only selected workflows;
7. revision/conflict semantics are not centralized;
8. domain rules remain embedded inside large request handlers rather than canonical application/domain services.

## Audit verdict

**AMBER-RED / FOUNDATION PARTIAL.** Do not expand UI forms as independent write silos. Shared Event/Money/Time contracts must be frozen before broad domain expansion.

---

# 5. P0-D — Finance Core

## Current implementation strengths

Current schema/runtime already has useful pieces:

- `finance_transactions`;
- `financial_claims`;
- `financial_reconciliation_links` with applied amount;
- bank transaction fingerprints;
- finance review/inquiry workflows;
- supplier invoice controls;
- audit/reversal-style non-destructive cancellation for reconciliation;
- bank-confirmed settlement gates in current vehicle closure;
- Sepidar export/provenance beginnings.

## Blocking gaps against Blueprint V2

The current Finance model is not yet the canonical chain:

`Economic Fact → Obligation/Claim → Evidence → Bank/POS/Check Fact → Allocation/Reconciliation → Approval → Close`.

Missing or incomplete first-class contracts include:

- canonical financial accounts with legal owner vs operational purpose;
- statement coverage/freshness/gap ledger;
- raw-bank-file/parser lineage as evidence;
- generalized financial obligations / receivables / payables;
- party current-account derivation;
- employee/manager reimbursement and personal-funded business expense;
- business-funded private/mixed classification with Manager-Private boundary;
- internal-transfer pairing semantics;
- Open Financial Commitments / unpriced completed work;
- POS receipt → settlement batch model;
- structured Check lifecycle;
- structured installment/payment-plan lifecycle;
- third-party payer/recipient role linkage;
- cycle-aware finance attribution;
- Financial Close state machine and Post-Close Adjustment;
- tax/VAT/legal-entity attribution over the economic reality.

Current `finance_transactions` still stores `vehicle_id`, `counterparty`, `source_account` and `destination_account` directly and textually, which is transitional rather than V2-canonical.

## Audit verdict

**RED / DO NOT BROADEN YET.** Existing reconciliation functionality is valuable and should be preserved behind adapters, but broad Finance V2 implementation must wait for the relevant P0-A/B/C shared contracts.

---

# 6. P0-E — Authorization / Privacy

## Current implementation strengths

- secure hashed-session model exists;
- role/page/API access is enforced server-side in many paths;
- finance visibility is partially separated;
- audit logs accompany many sensitive actions;
- unauthenticated routes and session behavior were machine-UAT checked in release 20.1.0.

## Blocking gaps

`worker-v18.js` still defines authorization through named-person sets such as:

- `MANAGERS = {pejman,mobin}`;
- `FINANCE = {pejman,mobin,zahra}`;
- `OPERATIONS = {pejman,mobin,alireza}`;
- hard-coded notification targets and person-specific routing.

No complete canonical model exists yet for:

- positions;
- roles;
- capabilities;
- role-capability mapping;
- temporal position assignments;
- delegations;
- work queues/responsibility routing;
- record/field sensitivity;
- Manager-Private Finance capability;
- developer/operator capability separate from business-manager/private-finance access.

Issue #82 correctly captures this remediation direction and remains the existing execution anchor.

## Audit verdict

**RED / BLOCKING FOR SCALE AND PRIVATE FINANCE.** Authorization must become person-independent before wider Finance/AI/Developer Console exposure.

---

# 7. P0-F — Migration / Release Governance

## Current implementation strengths

This is the strongest P0 area today:

- `AGENTS.md` requires short-lived branches, PR/CI and server-side controls;
- Production D1 reset/recreate/destructive migration is prohibited;
- migrations are required additive/idempotent/retry-safe;
- backup is required before Production migration;
- Production deploy requires explicit approval and release evidence;
- current Production release has a recorded backup/restore/migration/integrity/deploy/verification chain;
- source SHA and deployed Worker SHA are intentionally distinguished.

## Remaining gaps before multi-Agent scaling

1. reserve migration-number ranges centrally before parallel schema work;
2. one integration owner must serialize shared-contract changes;
3. feature agents may author migrations but may never execute them on Production;
4. write-capable preview/test environments must be isolated from Production D1/R2;
5. a durable merge/dependency board is needed so a downstream PR cannot silently assume an unmerged P0 contract;
6. Release/Ops status should later become visible in the read-only Developer/Ops Console.

## Audit verdict

**GREEN-AMBER / GOVERNANCE PRESENT, NEEDS PARALLEL-DEV COORDINATION.** No reason to redesign the release pipeline before shared-domain work; do add migration reservation and merge ownership now.

---

# 8. Downstream domain gap map

| Domain | Current state | V2 readiness | Rule now |
|---|---|---:|---|
| Bank ingestion/reconciliation | manual/import + finance transactions + fingerprints + allocations exist | Partial | preserve; do not expand until canonical Account/Party/Cycle contracts |
| Provider/external services | work orders/contact services/supplier invoices exist | Partial | no new provider ledger until Party + Finance obligation contracts freeze |
| Inventory | balance/movement/audit exists | Partial | provenance/receipt/return/warranty/scrap/cycle attribution still needed |
| Media/evidence | R2-backed attachments already exist | Useful foundation | can be modularized behind Media Service without changing business truth |
| Payroll/compensation | no V2 first-class payroll/commission/fund model observed | Missing | wait for Party/Auth/Finance contracts |
| Partnership/capital | no V2 temporal equity/current-account/capital-arrangement core observed | Missing | wait for Ownership Cycle + Party + Finance contracts |
| Tax/VAT/legal entity | compliance fragments exist; V2 taxpayer/period/variance/tax simulator not canonical | Missing/Partial | implement after Finance Core; rules versioned/configured |
| Reporting | useful legacy summaries exist; vehicle P&L is lifetime `vehicle_id` based | Unsafe for repeated cycles | rebuild on cycle-aware read models after P0 |
| Developer/Ops Console | Issue #83 defines direction; no minimum V2 console is canonical yet | Missing | start only after capability boundary; read-only first |
| AI/voice | draft/proposal foundations exist | Partial | keep proposal-only; no unrestricted SQL/business authority |

---

# 9. Existing issues/PRs — authority cleanup

Use existing work instead of creating duplicate epics:

- #76 — architecture remediation before simulation: useful predecessor/blocker list;
- #77 — **single owner for Vehicle Identity / Ownership Cycle implementation**;
- #82 — person-independent role/capability/productization foundation;
- #83 — Developer/Ops Console epic, but any old shared/cross-tenant wording is superseded by V2 isolated single-tenant deployments;
- #87 — execution roadmap: broadly aligned, but V2 Blueprint/Execution Map now outrank it when details differ;
- #89 — Web-first/client-agnostic application-service boundary: remains a valid architecture constraint.

Do not open a second epic for concepts already owned above. Create implementation slices only when dependency boundaries are frozen.

---

# 10. Safe parallel-development topology

## Control lane — Architecture/Integrator (single owner)

Responsibilities:

- owns canonical shared contracts and conflict decisions;
- owns migration-number reservation;
- approves dependency edges between PRs;
- prevents two agents from redefining Vehicle/Party/Event/Money/Auth contracts;
- integrates latest `main` before merge;
- runs cross-domain tests;
- is the only lane allowed to coordinate Production release after explicit approval.

This lane does **not** perform feature-branch Production migration/deploy.

## Agent A — Vehicle Foundation owner

Scope: **PR #77 only**.

Must:

1. sync/reconcile with current `main`;
2. diagnose/fix failing CI;
3. preserve migrations 0028–0032 unless Integrator deliberately renumbers after conflict review;
4. remove named-person routing from newly introduced code;
5. make every create/intake/re-entry/plate-change path canonical or explicitly tested legacy adapter;
6. preserve temporal plate reuse, VIN safety, alias ambiguity blocking, one-active-cycle invariant and per-cycle P&L;
7. remain Draft/DO NOT DEPLOY until all gates are green.

Must **not** implement Finance V2, Partnership, Payroll, Provider ledger, Reporting or Dashboard redesign.

## Agent B — Authorization/Organization Foundation

Scope: #82 foundation only.

May work in parallel **provided file ownership avoids #77 hot files**.

Preferred first slice:

- role/position/capability data contract;
- temporal assignments/delegation contract;
- authorization service interface + tests;
- compatibility adapter mapping current users to capabilities;
- no business-rule dependency on named user IDs;
- no Manager-Private data exposure.

Avoid editing `worker/index.ts` or vehicle modules concurrently with #77 unless coordinated. Integration into shared entry points occurs after Agent A sync point.

### Migration reservation proposal

If #77 retains `0028–0032`, reserve:

- `0033–0034` for P0-E role/position/capability foundation;
- no other agent may claim these numbers.

This is a development reservation only — **not Production migration permission**.

## Agent C — Shared Contract Audit/Test lane

No Production/schema mutation in its first slice.

Scope:

- define executable contract tests for canonical Event/Money/Time/Party boundaries;
- inventory every current write path that emits vehicle/party/money/event data;
- identify duplicate business-rule implementations in `worker-v18.js`, `legacy-core.js`, `worker/index.ts` and page-specific handlers;
- produce an adapter/cutover map;
- add tests that fail when Toman/Rial is implicit, when performer=creator is assumed, or when a write lacks the required canonical IDs after the relevant contract lands.

This lane may prepare the next shared-contract PR but must not independently invent final Party/Event schemas while the Integrator has not frozen them.

## Agent D and later domain agents — LOCKED for implementation now

Do **not** start broad implementation yet for:

- Finance V2;
- Provider ledger;
- Inventory V2 provenance;
- Partnership/Capital;
- Payroll/Employee Fund;
- Tax Simulator/VAT ledger;
- Search/reporting rebuild;
- Developer/Ops Console beyond read-only design;
- broad Dashboard/UI redesign.

They may perform read-only inventory/spec/test preparation, but implementation unlocks only after their shared P0 dependencies are merged.

---

# 11. Dependency-aware unlock sequence

## Gate G0 — Architecture docs stable

- V2 Blueprint/Execution Map/Pointer reviewed;
- this Gap Audit reviewed;
- migration reservations recorded.

## Gate G1 — P0-A Vehicle foundation green

- #77 synchronized with latest `main`;
- CI green;
- repeated-cycle/plate reuse tests green;
- no new person-name routing;
- no Production deploy.

## Gate G2 — P0-E Authorization foundation green

- capabilities/positions replace person-name workflow authority;
- manager-private/developer capability boundary exists;
- server-side regression tests cover allowed/forbidden paths.

## Gate G3 — P0-B/C shared contracts frozen

- Party roles;
- canonical Event envelope;
- Money/Time/Provenance/Idempotency contracts;
- application-service boundaries;
- explicit compatibility adapters for legacy rows/routes.

## Gate G4 — P0-D Finance Core can begin broad implementation

Then split parallel domain streams:

- Bank/Reconciliation;
- Provider/Open Commitments;
- Inventory Provenance;
- Media Service;
- Payroll/Performance;
- Partnership/Capital;
- Search/Reporting read models;
- Quick Capture/design system.

Finance/Tax statutory layers follow Finance Core according to the Blueprint.

## Gate G5 — Read-only Developer/Ops Console

After capability/auth boundary and shared health contracts exist, expose release/schema/backup/R2/jobs/parser/integrity diagnostics without arbitrary SQL or business-data God Mode.

## Gate G6 — Simulation

Only after P0 shared foundations, finance cycle-awareness, synthetic provenance/test-run IDs, privacy tests, fresh D1+R2 backup and verified restore.

---

# 12. Immediate execution checklist

1. **Do not change Production.**
2. Review/promote V2 canonical documentation separately; do not silently merge it as part of a feature implementation.
3. Stabilize #77 as the only Vehicle Foundation branch.
4. Diagnose CI failure on #77 and reconcile it with current `main`.
5. Start #82 as a separate, file-isolated Authorization Foundation slice; reserve migrations 0033–0034 if 0028–0032 remain owned by #77.
6. Start a read-only Contract Audit/Test lane for Party/Event/Money/Time write paths.
7. Freeze final P0-B/C shared contracts under Integrator ownership before domain feature agents implement against them.
8. Do not run 70-vehicle/144-day Production simulation yet.
9. Do not build broad Finance/Partnership/Payroll/Tax/Provider/Reporting UI on legacy `vehicle_id`/free-text identity semantics.
10. After P0 gates, split independent domains into short-lived branches/PRs and serialize migration + Production release.

---

# 13. Audit conclusion

Blueprint V2 is directionally ahead of the current runtime. The current product already contains valuable operational controls — audit logs, server-side access checks, R2 attachments, bank reconciliation links, inventory balance protection, domain-form routing and controlled closure — so V2 should be implemented by **bridging and migrating**, not by discarding the application.

The principal blocking debt is concentrated in the shared foundations:

1. vehicle asset/cycle identity;
2. person-independent authorization;
3. canonical Party/Event/Money/Time contracts;
4. canonical Finance obligations/accounts/evidence/allocation/close.

The safest current execution is therefore **three active lanes only**: Vehicle #77 stabilization, Authorization #82 foundation, and read-only shared-contract audit/tests — under one Integrator. Broader domain implementation remains locked until those contracts are stable.
