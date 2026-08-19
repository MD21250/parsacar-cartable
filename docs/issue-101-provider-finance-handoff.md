# Issue #101 → Finance Core #99 / Migration 0034 Mapping

## Scope and authority

This document freezes the schema-free Provider / Chagini V2 boundary against the Finance Core V2 foundation in migration 0034.

- Provider #101 owns Provider Profile, External Service Order, explicit provider responsibility, Provider Claim intent, evidence, and service lineage.
- Finance #99 owns canonical obligations, commitments, Bank Facts, allocations, residuals, balance/current-account projections, close policy, audit, and all financial persistence.
- Provider never stores paid, outstanding, balance, current account, or bank reconciliation truth.
- This branch adds no migration, changes no DB schema, implements no Finance persistence, and performs no Production action.

## Exact 0034 mappings

| Provider concept | Finance 0034 target | Frozen mapping |
| --- | --- | --- |
| Pending/rejected Provider Claim | none | Provider-domain fact only. It must not emit or consume an effective Finance obligation. |
| First approved/partially approved claim | finance_obligations_v2 | record_kind=claim, direction=payable, obligation_type=provider_service_claim, recognition_state=confirmed, effect_type=recognition. The exact Provider Claim ID, typed claim/invoice/evidence source reference, and evidence records cross the boundary explicitly. |
| Changed approved claim record | finance_obligations_v2 | A new effect_type=correction row with supersedes_obligation_id. Previous approval state/amount, correction reason, correction source, and correction evidence are mandatory; no in-place amount edit. |
| Claim Party roles | finance_obligation_parties_v2 | Provider Party is explicitly provider, creditor, and current_account_party; debtor, payer, recipient, and beneficiary remain separate and are never inferred. |
| Provider/service roles | Provider contract | Provider, performer, invoice issuer, payer, recipient, customer relationship owner, and service responsible are independently assigned. |
| Ownership cycle | finance_obligation_cycles_v2 / finance_commitment_cycles_v2 | A V1 claim references exactly one service order and one ownership_cycle_id; multi-job/multi-cycle claims are rejected explicitly. |
| Open Commitment | finance_open_commitments_v2 | Exact states are confirmed, estimated, and unpriced. Unpriced means absent/null money, never zero. |
| Open Commitment resolution | finance_open_commitments_v2.resolved_obligation_id | Resolution carries the exact commitment_id and confirmed obligation_id plus the recorded Provider Profile/Party, service_order_id, vehicle_asset_id, and ownership_cycle_id as cross-checks. None may be inferred to discover a commitment. |
| Commitment lineage | supersedes_commitment_id / reversal_of_commitment_id | Corrections and reversals are append-only and mutually exclusive. |
| Settlement | finance_allocations_v2 | An intent connects an existing active canonical outflow Bank Fact to an approved payable obligation using positive integer IRR. |
| Paid/outstanding | finance_obligation_balances_v2 | Finance projection only: paid is effective allocated money and outstanding is the current effective residual obligation. |
| Bank residual | finance_bank_fact_residuals_v2 | Finance supplies the current snapshot, revision, gross, allocated, and unallocated values. Caller amounts are not accepted as residual truth. |
| Current account | authorized Finance projection | Read-only and derived. Provider has no setter, editable account, or parallel balance table. |
| Manager-Private | Finance restricted projection | Requires explicit manager_private access scope. General access is rejected and absence/cardinality must not reveal restricted rows. |
| Retry semantics | finance_idempotency_receipts_v2 | Session identity derives from Provider Party plus shared idempotency key; allocation identity derives from session plus a stable line key. |

All money crosses the boundary through shared canonicalMoney, becomes safe-integer IRR, and retains an explicit Rial/Toman input boundary. Business time consumes the shared Asia/Tehran contract.

## Provider Party and governance Actors

Provider identity is a provider-profile and provider-Party pair.

- Profile establishes the Provider Party.
- Service-order provider assignment must match that Party.
- Claim Party and its service-order Provider reference must match.
- Settlement session and every claim target must match the same Provider Profile and Party.
- Chagini remains an independent Party, never an Employee or Auth Subject.
- Recorder, proposer, and approver are explicit governance Actors and must remain distinct from the Provider Party. Their Auth Subjects do not replace Party identity.

No role is inferred from another role. One Party may occupy multiple business roles only when every role is explicitly recorded.

## Claim lifecycle and component split

1. Pending and rejected claims stay in Provider domain and carry financeDisposition; they create no Finance obligation.
2. First approval emits a confirmed payable recognition using approved money and explicit typed claim/invoice/evidence source lineage. The source Provider Claim ID must exactly equal the approved claim identity.
3. A subsequent approved record requires Finance correction/supersession lineage. The prior approval state/amount and correction reason/source/evidence are explicit transition evidence.
4. Settlement can target only approved or partially_approved claims and their exact canonical obligation IDs.
5. Superseded, reversed, or lineage-reversal obligations cannot project paid/outstanding values.

Every claim has explicit labor/parts components whose requested and approved totals equal the claim totals:

- labor uses provider_service_expense;
- parts uses inventory_cost_reference_only and requires inventoryCostLinkId.

This split tells Finance not to expense the Inventory purchase cost again as provider service expense. The actual Inventory-to-Finance cost-link resolution remains an integration dependency.

V1 deliberately rejects multi-job/multi-cycle fields. Supporting aggregate provider invoices later requires a canonical allocation model; it must not silently change the V1 single-scope contract.

## Open Commitment evidence and close authority

Completed-work evidence is mandatory and contains an explicit evidence ID, kind, and source reference. Follow-up owner subject and a valid ISO due date or offset-aware instant are mandatory.

Provider emits the evidence and commitment intent. Provider cannot send closeImpact, closeDecision, or closePolicy. Finance alone decides whether unresolved commitments block close, warn, or permit close, and owns the final policy/audit behavior.

When a confirmed obligation resolves an Open Commitment, the resolution intent preserves the exact commitment identity and exact obligation identity. Provider Profile/Party, service order, vehicle asset, and ownership cycle are supplied as explicit recorded references and validated only as equality cross-checks; they are never used to search for or infer which commitment should resolve.

## Settlement and residual rules

Provider settlement is an allocation proposal, not a reconciliation subsystem.

- Finance context source must be finance_bank_fact_residuals_v2.
- Each current residual must be an active outflow with effect_type=posting.
- Intent carries expected revision and expected residual before/after; Finance context carries current gross/allocated/unallocated truth.
- The contract rejects stale revision or stale pre-allocation residual before producing an intent.
- Finance must atomically re-read and revalidate the current residual/revision immediately before persistence.
- An unallocated payment settles no claim.
- Allocation reversals are positive, reference the original allocation, and preserve lineage.
- Session/allocation IDs are deterministic; a retry must replay the original create with the same idempotency key and fingerprint.

Provider offsets, credits, advances, barter, and every non-bank settlement source are explicitly unsupported until Finance defines a canonical non-bank settlement source. Provider must never fabricate a Bank Fact. A 0034 Bank Fact with effect_type=credit is not accepted by this Provider settlement contract.

## Provider Finance Port

The schema-free adapter boundary is:

- submitProviderClaimObligationIntent
- submitProviderOpenCommitmentIntent
- getObligationBalanceProjection
- submitProviderAllocationIntent
- getCurrentBankFactResidualProjection
- getProviderCurrentAccountProjection
- getCustomerCollectionAllocationProjection

There is intentionally no method to set balances, edit a current account, reconcile/create Bank Facts, or persist duplicate Provider finance records.

## Remaining Finance/integration dependencies

No new Provider schema is requested. The remaining dependencies are:

1. Finance adapter must atomically re-read the current Bank Fact residual/revision, validate effective lineage/direction/privacy/over-allocation, persist the allocation and audit, and complete the idempotency receipt.
2. Finance authorization must route manager_private projections through a restricted path without existence, count, or aggregate inference.
3. Finance must define a canonical non-bank settlement source before Provider offsets, credits, advances, or barter can be supported.
4. Inventory and Finance must define the canonical inventoryCostLinkId resolution/idempotency rule so a parts purchase cost is recognized exactly once.
5. A future Finance/Provider design must define allocation across jobs and ownership cycles before aggregate multi-job claims can be enabled.
6. Finance must define any collection-dependent Parsacar share formula and recognition rule; Provider cannot derive it from payment alone.

## Explicit non-requirements

- no Provider finance table or duplicate Finance persistence;
- no migration or db/schema.ts change;
- no Bank Fact parsing, reconciliation, classification, creation, or fabricated source;
- no editable Provider current account or balance;
- no API/Worker route, UI, provider portal, Inventory mutation, or legacy technical-desk change;
- no seed, backfill, D1/R2 write, deploy, merge, or other Production action.
