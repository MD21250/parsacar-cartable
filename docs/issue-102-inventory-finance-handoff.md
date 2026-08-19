# Issue #102 Inventory V2 — Finance #99 and Provider #101 handoff

## Scope of this slice

This slice is deliberately schema-free. It defines immutable Inventory V2 contracts and a pure append-only movement ledger under `src/inventory/`. It does not create a migration, write D1 or R2, seed or backfill data, cut over the legacy inventory writer, or persist accounting facts.

The three business facts remain separate:

1. A purchase is a procurement/economic fact referenced by `provenance.purchaseId`.
2. A receipt is a physical fact that creates one immutable lot with explicit source provenance; unresolved legacy source provenance remains unresolved and never gains an invented supplier or purchase.
3. An issue/install is a physical consumption fact against one explicit `vehicleAssetId` and `ownershipCycleId`.

No Inventory movement creates a purchase expense. Every Finance intent carries `createsPurchaseExpense: false` and the policy `link_only_never_recreate_on_inventory_movement`.

## Hardened command and audit boundary

- Every append carries a stable `physicalMovementIdentity` (`inventory_physical_movement.v1`) and an exact canonical `requestFingerprint`. Actor assignments and receipt evidence references are sorted by their canonical keys before fingerprinting, so permutations of order-insensitive facts replay under the same idempotency key. The fingerprint is stored on the movement, result, and idempotency receipt.
- Every command supplies `expectedLedgerRevision`. A new command with a stale revision fails with `STALE_INVENTORY_REVISION`; an exact retry is resolved first and returns the original logical result without a second append. Reusing the key with a changed fingerprint fails with `IDEMPOTENCY_KEY_REUSED`.
- Recorder, performer, custodian, supplier/counterparty, and payer are independent role assignments. Supplier is checked against the explicit counterparty; payer is never inferred from either one. A custodian stock node requires its own custodian assignment.
- `inventory_operational_audit` is emitted into a separate Inventory-owned stream. It is not a `finance_audit_events_v2` record and does not claim to satisfy Finance audit persistence.
- Inventory emits `inventory_close_impact` evidence containing physical identity, cost state, follow-up, and referenced Finance intent IDs. It never emits `blocksClose`, a close decision, or a warning policy. Finance #99 owns close policy and any Finance close/audit persistence.

## Finance intents emitted by Inventory

| Inventory fact | Intent | Finance-owned decision |
| --- | --- | --- |
| Receipt/lot | `inventory_lot_cost_linkage` | Link the lot to an existing obligation or open commitment after Finance validation. |
| Unresolved legacy receipt/lot | `inventory_lot_cost_linkage` with `unresolved_receipt_source_review` | Route source resolution through Inventory cutover; do not create or link a purchase obligation from the unresolved receipt intent. |
| Issue/install | `ownership_cycle_inventory_cost_attribution` | Persist one append-only movement attribution, then derive/update the Finance-owned cycle summary; Finance owns Rial rounding and review. |
| Return from vehicle | `ownership_cycle_inventory_cost_reversal` | Append the matching cycle attribution reversal; do not edit/delete the install or original cost. |
| Supplier return | `supplier_return_finance_review` | Decide whether a supplier credit/claim exists and append its canonical Finance lineage. |
| Scrap/salvage | `inventory_disposition_finance_review` | Decide write-off or salvage-recovery recognition and amount. |
| Correction | `inventory_movement_correction_review` | Append Finance reversal/supersession lineage for affected intents; never delete prior facts. |

An internal transfer between location/custodian nodes emits no Finance intent because it changes custody, not lot cost or ownership-cycle attribution.

Each emitted Finance intent contains a movement-level `movementAttributionIntent` keyed as `inventory-finance-attribution:<inventoryMovementId>`, plus the physical movement identity and request fingerprint. All intents point back to the lot's single `receiptEconomicSourceIntentId`; purchase-sourced lots additionally carry one receipt-level `purchaseEconomicObligationIntentId`. Install, return, transfer, warranty, rework, and correction never mint another purchase-obligation intent.

## Exact missing Finance bridge for same-cycle movements

The current Finance schema cannot be the canonical persistence for movement-level attribution. `finance_obligation_cycles_v2` has primary key `(obligation_id, ownership_cycle_id)` and is immutable. Therefore this valid history cannot be represented as two facts there:

`one obligation/lot -> install movement A to cycle X -> later install movement B to the same cycle X`.

Finance #99 needs an append-only movement attribution bridge (table/API name remains Finance-owned) with, at minimum:

- stable primary identity from `movementAttributionIntent.attributionKey`;
- unique `financeIntentId` and unique `inventoryMovementId` for the original attribution fact;
- `requestFingerprint` and a Finance idempotency-receipt reference;
- `inventoryLotId`, `receiptId`, and the one `purchaseEconomicObligationIntentId`;
- exactly one canonical cost source link: `obligation_id` or unresolved/open-commitment reference;
- `vehicleAssetId` and mandatory `ownershipCycleId`;
- exact quantity numerator and received-quantity denominator;
- nullable Finance-calculated `attributed_amount_rial`, currency, and attribution state (`linked`, `unpriced`, or `needs_review`);
- append-only `reversal_of` / `supersedes` lineage back to the affected movement attribution.

Uniqueness must be checked transactionally before materialization. The existing `(obligation_id, ownership_cycle_id)` row may remain a Finance-owned summary/projection, but it must not replace, merge, or mutate the two movement facts. This branch deliberately does not add that table, an alternative store, or a migration.

## Persistence requirements owned exclusively by Finance #99

The migration owner for these requirements remains Issue #99. Issue #102 does not implement them.

- Persist an idempotent link from `inventoryLotId` and `receiptId` to the canonical `finance_obligations_v2` or `finance_open_commitments_v2` record.
- Persist consumption attribution by the unique movement-attribution key, `inventoryMovementId`, `inventoryLotId`, `vehicleAssetId`, `ownershipCycleId`, quantity numerator/denominator, request fingerprint, and the Finance-calculated Rial amount.
- Derive the priced obligation/cycle summary in `finance_obligation_cycles_v2` only after preserving each movement-level attribution in the missing bridge described above.
- Map unresolved receipt cost to `finance_open_commitments_v2` with `amount_state='unpriced'` and `amount_rial IS NULL`, including the explicit follow-up owner and due date; optionally link the cycle in `finance_commitment_cycles_v2`.
- Preserve Inventory movement idempotency keys when materializing Finance records so a retry cannot create a second obligation, commitment, attribution, supplier credit, write-off, or reversal.
- Persist returns/corrections through append-only reversal or supersession fields already owned by Finance Core. Never update an original economic amount to simulate a correction.
- Resolve allocation rounding when a known lot total is consumed fractionally. Inventory supplies the exact quantity ratio and never invents `attributedAmountRial`.
- Decide whether supplier return, scrap, salvage, warranty, or rework has a separate accounting effect. Inventory only supplies physical provenance and lineage.

## Unknown cost rule

`amountState: "unpriced"` has no `amountRial` property. A follow-up owner and due date are mandatory. Passing zero or any other amount with `unpriced` is rejected. Confirmed zero, if it is a real Finance-confirmed value, remains distinguishable from an unknown value.

Every movement copied from an unpriced lot keeps `costState: "unpriced"` and `unpricedFollowUp`; close-impact evidence repeats the unresolved state and follow-up without deciding whether close is blocked.

## Unresolved legacy provenance rule

Physical legacy stock whose historical source is not proven uses `sourceKind: "unresolved_legacy"` and `provenanceState: "unresolved"`. It must carry physical evidence plus an `unresolvedCutover` with a legacy stock reference, reason, owner, and due date. It must not carry a supplier, purchase ID, Provider service-order source, or Finance source link. Its lot and close-impact evidence preserve the unresolved cutover route, and its receipt intent explicitly forbids creating or linking a purchase obligation until provenance is resolved.

This is a schema-free contract path only. It does not backfill or mutate the legacy row, create a canonical Finance record, or introduce shadow Finance persistence.

## Provider #101 boundary

Inventory accepts a structural `providerServiceOrderRef` containing `serviceOrderId`, `providerProfileId`, `vehicleAssetId`, and `ownershipCycleId`. These field names match the read-only contract on `feature/wave1-provider-chagini-v2`, but this branch does not import or change that unmerged branch.

For warranty or rework lineage, the Provider service order and Inventory movement must use the same vehicle asset and ownership cycle. After #101 is merged, a thin adapter may validate the reference with the canonical Provider contract; Inventory storage and Finance persistence remain separate.

## Deferred gaps

- D1 schema, repository adapters, authorization checks, audit-event persistence, and runtime API wiring.
- Durable transactional storage for Inventory ledger revision, command fingerprints, operational audit intents, and close-impact evidence.
- Legacy `inventory_items.quantity` and legacy movement-writer cutover/reconciliation, including durable resolution of `unresolved_legacy` receipts.
- Lot-selection policy (FIFO/specific identification), reservation/issue staging, serial-number tracking, and multi-unit measures.
- Finance-side Rial allocation, supplier credits, write-offs, salvage proceeds, warranty valuation, and settlement behavior.
- Provider-side workflow orchestration beyond the structural service-order reference.
