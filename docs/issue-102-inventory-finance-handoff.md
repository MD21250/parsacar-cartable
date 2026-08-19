# Issue #102 Inventory V2 — Finance #99 and Provider #101 handoff

## Scope of this slice

This slice is deliberately schema-free. It defines immutable Inventory V2 contracts and a pure append-only movement ledger under `src/inventory/`. It does not create a migration, write D1 or R2, seed or backfill data, cut over the legacy inventory writer, or persist accounting facts.

The three business facts remain separate:

1. A purchase is a procurement/economic fact referenced by `provenance.purchaseId`.
2. A receipt is a physical fact that creates one immutable lot with receipt and supplier provenance.
3. An issue/install is a physical consumption fact against one explicit `vehicleAssetId` and `ownershipCycleId`.

No Inventory movement creates a purchase expense. Every Finance intent carries `createsPurchaseExpense: false` and the policy `link_only_never_recreate_on_inventory_movement`.

## Finance intents emitted by Inventory

| Inventory fact | Intent | Finance-owned decision |
| --- | --- | --- |
| Receipt/lot | `inventory_lot_cost_linkage` | Link the lot to an existing obligation or open commitment after Finance validation. |
| Issue/install | `ownership_cycle_inventory_cost_attribution` | Allocate the canonical lot cost to `finance_obligation_cycles_v2`; Finance owns Rial rounding and review. |
| Return from vehicle | `ownership_cycle_inventory_cost_reversal` | Append the matching cycle attribution reversal; do not edit/delete the install or original cost. |
| Supplier return | `supplier_return_finance_review` | Decide whether a supplier credit/claim exists and append its canonical Finance lineage. |
| Scrap/salvage | `inventory_disposition_finance_review` | Decide write-off or salvage-recovery recognition and amount. |
| Correction | `inventory_movement_correction_review` | Append Finance reversal/supersession lineage for affected intents; never delete prior facts. |

An internal transfer between location/custodian nodes emits no Finance intent because it changes custody, not lot cost or ownership-cycle attribution.

## Persistence requirements owned exclusively by Finance #99

The migration owner for these requirements remains Issue #99. Issue #102 does not implement them.

- Persist an idempotent link from `inventoryLotId` and `receiptId` to the canonical `finance_obligations_v2` or `finance_open_commitments_v2` record.
- Persist consumption attribution by `inventoryMovementId`, `inventoryLotId`, `vehicleAssetId`, `ownershipCycleId`, quantity numerator/denominator, and the Finance-calculated Rial amount.
- Map priced obligation attribution to `finance_obligation_cycles_v2` with `linked` or `needs_review` as appropriate.
- Map unresolved receipt cost to `finance_open_commitments_v2` with `amount_state='unpriced'` and `amount_rial IS NULL`, including the explicit follow-up owner and due date; optionally link the cycle in `finance_commitment_cycles_v2`.
- Preserve Inventory movement idempotency keys when materializing Finance records so a retry cannot create a second obligation, commitment, attribution, supplier credit, write-off, or reversal.
- Persist returns/corrections through append-only reversal or supersession fields already owned by Finance Core. Never update an original economic amount to simulate a correction.
- Resolve allocation rounding when a known lot total is consumed fractionally. Inventory supplies the exact quantity ratio and never invents `attributedAmountRial`.
- Decide whether supplier return, scrap, salvage, warranty, or rework has a separate accounting effect. Inventory only supplies physical provenance and lineage.

## Unknown cost rule

`amountState: "unpriced"` has no `amountRial` property. A follow-up owner and due date are mandatory. Passing zero or any other amount with `unpriced` is rejected. Confirmed zero, if it is a real Finance-confirmed value, remains distinguishable from an unknown value.

## Provider #101 boundary

Inventory accepts a structural `providerServiceOrderRef` containing `serviceOrderId`, `providerProfileId`, `vehicleAssetId`, and `ownershipCycleId`. These field names match the read-only contract on `feature/wave1-provider-chagini-v2`, but this branch does not import or change that unmerged branch.

For warranty or rework lineage, the Provider service order and Inventory movement must use the same vehicle asset and ownership cycle. After #101 is merged, a thin adapter may validate the reference with the canonical Provider contract; Inventory storage and Finance persistence remain separate.

## Deferred gaps

- D1 schema, repository adapters, authorization checks, audit-event persistence, and runtime API wiring.
- Legacy `inventory_items.quantity` and legacy movement-writer cutover/reconciliation.
- Lot-selection policy (FIFO/specific identification), reservation/issue staging, serial-number tracking, and multi-unit measures.
- Finance-side Rial allocation, supplier credits, write-offs, salvage proceeds, warranty valuation, and settlement behavior.
- Provider-side workflow orchestration beyond the structural service-order reference.
