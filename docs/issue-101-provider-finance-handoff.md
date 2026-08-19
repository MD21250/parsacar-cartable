# Issue #101 → Finance Core #99 / Migration 0034 Mapping

## Scope and authority

This is the schema-free Provider / Chagini V2 contract mapping to the Finance Core V2 foundation merged on `main` in migration `0034_finance_core_v2_foundation.sql`.

- #101 owns Provider Profile, External Service Order, provider responsibility roles, Provider Claim intent, service lineage, and Finance port contracts.
- Finance Core owns every canonical obligation/claim, bank fact, allocation, residual, open commitment, current-account projection, audit record, and financial persistence write.
- This branch adds no migration, changes no DB schema, performs no Production action, and does not implement a Finance adapter.

## Exact mapping to Finance 0034

| Provider concept | Canonical Finance 0034 target | Mapping decision |
| --- | --- | --- |
| Approved/pending Provider Claim | `finance_obligations_v2` | `record_kind=claim`, `direction=payable`, `obligation_type=provider_service_claim`; pending → `claimed`, approved/partially approved → `confirmed`, rejected → `disputed`. |
| Claim canonical amount | `finance_obligations_v2.amount_rial` | Pending/disputed uses requested amount; approved uses approved amount. Requested and approved remain distinct Provider-domain facts. A changed canonical amount requires a `correction` row with `supersedes_obligation_id`; it is never edited in place. |
| Claim Party roles | `finance_obligation_parties_v2` | Provider must be explicitly assigned `provider`, `creditor`, and `current_account_party`; debtor is separately explicit. Payer/recipient/beneficiary are never inferred. |
| Provider/service roles | Provider contract only | `performer`, `invoice_issuer`, `customer_relationship_owner`, `service_responsible`, and `economic_responsible` remain independent Provider-domain roles. They are not forced into Finance roles unsupported by 0034. |
| Vehicle-cycle scope | `finance_obligation_cycles_v2` / `finance_commitment_cycles_v2` | `ownershipCycleId` maps to `ownership_cycle_id`; one service order/claim/commitment is pinned to the same explicit cycle. |
| Completed work commitment | `finance_open_commitments_v2` | Exact `amount_state` values are `confirmed`, `estimated`, and `unpriced`. Unpriced has no amount and no reserved cycle amount. |
| Commitment correction/reversal | `supersedes_commitment_id` / `reversal_of_commitment_id` | Economic changes create a new record. Supersession and reversal are mutually exclusive and preserve the predecessor. |
| Settlement allocation | `finance_allocations_v2` | An allocation intent references canonical `bank_fact_id` and `obligation_id`, uses positive integer IRR, and has `effect_type=apply|reversal`. A reversal explicitly references `reversal_of_allocation_id`. |
| Claim paid/outstanding | `finance_obligation_balances_v2` or authorized equivalent projection | `paid = allocated_amount_rial`; `outstanding = outstanding_amount_rial`. Provider stores neither value as truth and validates that they sum to the approved amount. |
| Bank residual | `finance_bank_fact_residuals_v2` or general authorized projection | Gross/allocated/unallocated values are Finance projections. Provider carries the current revision and explicit expected post-allocation residual only as optimistic preconditions; it does not persist a second residual. |
| Provider current account | `finance_current_accounts_general_v2` or an authorized restricted projection | Read-only derived projection. No editable Provider balance or Provider-owned account table is allowed. |
| Privacy | `sensitivity` / `privacy_class` | `financial` and `manager_private` must match across obligation, bank fact, and allocation. Manager-Private rows must use a restricted Finance adapter and must never enter general result cardinality. |
| Idempotency/revision | `finance_idempotency_receipts_v2` and revision guards | Provider critical commands consume the shared Contract V1 idempotency key and expected revision. Finance remains responsible for receipt persistence and compare-and-write behavior. |

## Provider Claim lifecycle

A Provider Claim does not act as a second ledger.

1. The initial request can materialize a canonical payable Finance claim in `claimed` state using requested money.
2. Approval with the same canonical amount may advance recognition state under optimistic revision.
3. Approval that changes canonical money creates a new `correction` claim with `supersedes_obligation_id`.
4. A reversal creates a positive reversal record with `reversal_of_obligation_id`; no negative money and no deletion are allowed.
5. Settlement occurs only through effective Finance allocations. An unallocated outflow does not settle the claim.
6. A superseded/reversed bank fact or obligation cannot continue contributing to paid/outstanding projections.

## Open Commitment semantics

Provider completed work maps to one of the exact Finance states:

- `confirmed`: explicit canonical IRR amount;
- `estimated`: explicit canonical IRR estimate;
- `unpriced`: `amount_rial=NULL`, never zero.

The intent supplies Provider Party, business time, follow-up owner subject, follow-up due date, sensitivity, and explicit cycle scope. An economic correction is a new superseding or reversal record. The Provider lane never mutates commitment money in place.

## Settlement and explicit residual

The Provider settlement session is an application intent, not a bank-reconciliation subsystem.

- Every source is an already-canonical, effective `outflow` Bank Fact projection.
- Every target is an already-canonical `payable` obligation.
- Allocation privacy must match the Bank Fact residual privacy.
- Gross must equal allocated plus unallocated in the supplied Finance projection.
- The caller supplies an explicit expected residual after the proposed allocation effects.
- Finance must compare revisions, re-read effective lineage, validate direction/privacy/overallocation, persist allocations and audit, then return the new projection.
- Payment, advance, credit, offset, or correction labels do not let Provider invent a Bank Fact or bypass Finance classification.

## Provider Finance Port

The schema-free port requires an adapter for:

- `submitProviderClaimObligationIntent`
- `submitProviderOpenCommitmentIntent`
- `getObligationBalanceProjection`
- `submitProviderAllocationIntent`
- `getBankFactResidualProjection`
- `getProviderCurrentAccountProjection`
- `getCustomerCollectionAllocationProjection`

The port intentionally has no method to set a balance, edit a current account, reconcile a bank row, parse bank data, or create duplicate Provider finance persistence.

## Service lineage versus financial lineage

Correction, rework, and warranty service orders preserve the original operational order and ownership cycle. They have no automatic financial effect. If economics change, the caller must submit a separate explicit Finance obligation or commitment supersession/reversal intent. Rework or warranty alone never reverses, settles, or zeroes a claim.

## Remaining integration dependencies

The 0034 persistence primitives now cover Provider payable claims, open commitments, allocations, residuals, cycle attribution, lineage, idempotency/revision, and privacy isolation. The following application-layer work remains outside this PR:

1. Implement the Finance adapter that atomically materializes Provider intents in 0034 and returns effective projections.
2. Define authorization gates selecting general versus Manager-Private projections without row-count leakage.
3. Define the explicit contract/rule for collection-dependent Parsacar share. Migration 0034 exposes customer receivable allocation truth but does not encode a Provider-share formula or recognition rule.
4. Define application classification for advances, credits, and offsets before they become eligible canonical Finance facts/obligations. Provider cannot create or classify Bank Facts.
5. Decide whether full approval with unchanged money updates recognition state in place or always emits a superseding row; 0034 permits the former under revision and requires the latter whenever economic fields change.

These are integration decisions, not requests for a Provider-owned schema or a new migration.

## Explicit non-requirements

- no Provider-specific finance tables;
- no Bank Fact parsing, reconciliation ownership, or business-purpose classification;
- no editable Provider current account or balance;
- no Inventory movement or cost posting;
- no arbitrary revenue-sharing engine;
- no API/Worker route, UI, provider portal, tax/Sepidar posting, or Production action;
- no migration, seed, backfill, reclassification, D1/R2 write, deploy, or runtime cutover.

