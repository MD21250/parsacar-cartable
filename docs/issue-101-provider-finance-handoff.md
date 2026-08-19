# Issue #101 → Finance Core #99 Persistence Handoff

## Scope and authority

This document is the schema-free persistence handoff from the Provider / Chagini V2 lane (#101) to the Finance Core lane (#99).

- #101 owns provider/service domain contracts and synthetic tests.
- #99 owns obligations, allocations, open-commitment persistence, current-account persistence/projection, and every new Wave 1 migration.
- This branch does not create a migration, alter `db/schema.ts`, write Production data, or implement Finance persistence.

## Provider facts supplied to Finance Core

Finance Core must be able to receive provider intents with stable source identity and provenance:

- `providerClaimId`
- `serviceOrderId`
- `providerProfileId` or canonical Provider Party reference
- `vehicleAssetId`
- `ownershipCycleId`
- optional originating canonical Event reference
- requested amount and separately approved amount
- business occurrence time and recorded time
- recorder, approver, payer and recipient actor/party references where applicable
- idempotency key, expected revision and audit/source metadata

Invoice issuer, performer, payer, recipient, service responsibility and economic responsibility must remain independent. Finance persistence must not derive one role from another.

## Required #99 capabilities

### Provider claim and obligation

Persist an auditable obligation/claim representation for approved Provider Claims. Requested and approved amounts are separate facts. A Provider Claim must not store paid or outstanding as independent truth.

### Allocation projection

Expose the sum of non-cancelled Finance Allocations for a Provider Claim. The Provider domain derives:

- paid amount = allocated amount;
- outstanding amount = approved amount minus allocated amount;
- unallocated payment = provider current-account credit/advance, not Claim settlement.

One Finance source may allocate to several claims, and one claim may receive allocations from several Finance sources. Allocated plus explicit residual must equal each source amount exactly.

### Open Financial Commitment

Persist Open Commitment intents for completed work with one of these amount states:

- `confirmed` — explicit IRR amount;
- `estimated_reserved` — explicit IRR estimate/reserve;
- `unpriced_invoice_pending` — no amount value at all.

An unpriced commitment must affect ownership-cycle close reliability without becoming a fake zero.

### Settlement session / allocation batch

Finance Core must accept a settlement session as an audited allocation batch with:

- settlement session ID;
- source fact references and source kinds;
- allocations to Provider Claims;
- explicit unallocated residuals;
- proposer/approver actors;
- business/recorded time;
- idempotency and expected revision;
- applied, partially applied or rejected result.

The session contract does not authorize #101 to persist or post allocations itself.

### Provider current account

Provide a read model derived from underlying facts, including:

- approved provider obligations/claims;
- valid allocations;
- unallocated payments/advances;
- credits and offsets;
- corrections and reversals;
- outstanding amount.

There must be no independently editable provider balance and no double counting between a source payment, an allocation and a current-account projection.

### Customer-collection-dependent Parsacar share

Expose authoritative collection state/allocation for the relevant customer receivable. #101 will keep a Parsacar/provider share pending until an explicit contract condition is satisfied. Finance Core must not infer a share from service or commodity line-item markup.

### Cycle isolation and close reliability

Every vehicle-related Provider Claim, obligation, commitment and allocation projection must retain `vehicleAssetId` and `ownershipCycleId`. Facts from one ownership cycle must not appear in another cycle's provider history, cost or close state.

Unresolved or unpriced completed provider work must be available to the Finance Close rules as a warning or blocker. Post-close corrections use adjustment/reversal lineage and do not rewrite history.

## Proposed Provider Finance Port

The schema-free #101 port requires #99 to eventually supply adapters for:

- `recordProviderClaimIntent`
- `recordOpenCommitmentIntent`
- `getClaimAllocationProjection`
- `submitSettlementSessionIntent`
- `getProviderCurrentAccount`
- `getCustomerCollectionState`

Method names are an application boundary, not table-name or migration instructions. #99 remains authoritative for persistence design and the collision-free Wave 1 migration number.

## Explicit non-requirements

- no Provider-specific finance tables authored by #101;
- no Bank Fact parsing or business-purpose classification;
- no Inventory movement or cost posting;
- no arbitrary revenue-sharing formula engine;
- no provider portal;
- no tax/Sepidar posting;
- no Production migration, deploy, seed, backfill or reclassification.

