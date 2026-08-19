import {
  ContractViolation,
  canonicalPartyRef,
  resolveIdempotentReplay,
} from "../contracts/party-event-money-time-v1.js";
import {
  INVENTORY_CONTRACT_VERSION,
  INVENTORY_STOCK_NODE_KINDS,
  inventoryCostBasisContract,
  inventoryItemContract,
  inventoryItemRef,
  inventoryLineageContract,
  inventoryMovementCommandContract,
  inventoryNodeRef,
  inventoryStockNodeRef,
  positiveQuantity,
  receiptProvenanceContract,
} from "./contracts.js";

const FINANCE_PERSISTENCE_OWNER = "issue-99";

const EXPECTED_LINEAGE = Object.freeze({
  issue_install: Object.freeze(["consumption", "warranty", "rework"]),
  return_from_vehicle: Object.freeze(["return", "warranty", "rework"]),
  supplier_return: Object.freeze(["supplier_return", "warranty"]),
  scrap: Object.freeze(["scrap"]),
  salvage: Object.freeze(["salvage"]),
  transfer: Object.freeze(["transfer"]),
  correction: Object.freeze(["correction"]),
});

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, `${field} is required`, 400, { field });
  return normalized;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const nested of Object.values(value)) deepFreeze(nested);
  return Object.freeze(value);
}

function stableSerialize(value) {
  if (value == null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new ContractViolation("COMMAND_FINGERPRINT_VALUE_INVALID", "command contains a non-finite number");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`)
      .join(",")}}`;
  }
  throw new ContractViolation("COMMAND_FINGERPRINT_VALUE_INVALID", "command contains an unsupported value");
}

function emptyLedger() {
  return Object.freeze({
    contractVersion: INVENTORY_CONTRACT_VERSION,
    lots: Object.freeze([]),
    movements: Object.freeze([]),
    financeIntents: Object.freeze([]),
    idempotencyReceipts: Object.freeze([]),
  });
}

export function createInventoryLedger() {
  return emptyLedger();
}

function assertLedger(ledger) {
  if (!ledger || ledger.contractVersion !== INVENTORY_CONTRACT_VERSION
    || !Array.isArray(ledger.lots)
    || !Array.isArray(ledger.movements)
    || !Array.isArray(ledger.financeIntents)
    || !Array.isArray(ledger.idempotencyReceipts)) {
    throw new ContractViolation("INVENTORY_LEDGER_INVALID", "a valid Inventory V2 ledger is required", 500);
  }
}

function canonicalBase(input) {
  return inventoryMovementCommandContract(input);
}

function canonicalLotId(input) {
  return requiredString(input.inventoryLotId, "INVENTORY_LOT_ID_REQUIRED", "inventoryLotId");
}

function requireLineage(base) {
  if (!base.lineage) {
    throw new ContractViolation("INVENTORY_LINEAGE_REQUIRED", `${base.kind} requires explicit movement lineage`);
  }
  return base.lineage;
}

function normalizeReceipt(input, base) {
  const item = inventoryItemContract(input.item);
  const provenance = receiptProvenanceContract(input.provenance);
  const costBasis = inventoryCostBasisContract(input.costBasis);
  const lineage = base.lineage;
  if (provenance.sourceKind === "warranty_replacement") {
    if (lineage?.relationKind !== "warranty") {
      throw new ContractViolation(
        "WARRANTY_RECEIPT_LINEAGE_REQUIRED",
        "warranty replacement receipt requires warranty lineage to the original movement",
      );
    }
    if (!base.providerServiceOrderRef) {
      throw new ContractViolation(
        "WARRANTY_PROVIDER_SERVICE_REF_REQUIRED",
        "warranty replacement receipt requires the external service order reference",
      );
    }
  } else if (lineage) {
    throw new ContractViolation(
      "RECEIPT_LINEAGE_NOT_ALLOWED",
      "only warranty replacement receipts carry movement lineage in this slice",
    );
  }
  if (provenance.sourceKind === "provider_supplied" && !base.providerServiceOrderRef) {
    throw new ContractViolation(
      "PROVIDER_SUPPLIED_SERVICE_REF_REQUIRED",
      "provider-supplied receipt requires the external service order reference",
    );
  }
  return deepFreeze({
    ...base,
    inventoryLotId: canonicalLotId(input),
    item,
    quantity: positiveQuantity(input.quantity),
    provenance,
    costBasis,
    toNode: inventoryStockNodeRef(input.toNode, "toNode"),
  });
}

function normalizeIssueInstall(input, base) {
  requireLineage(base);
  if (!base.vehicleRef) {
    throw new ContractViolation(
      "INSTALL_VEHICLE_CYCLE_REQUIRED",
      "issue/install requires explicit vehicleAssetId and ownershipCycleId",
    );
  }
  return deepFreeze({
    ...base,
    inventoryLotId: canonicalLotId(input),
    quantity: positiveQuantity(input.quantity),
    fromNode: inventoryStockNodeRef(input.fromNode, "fromNode"),
    toNode: inventoryNodeRef({ kind: "vehicle_cycle", ...base.vehicleRef }, "toNode"),
  });
}

function normalizeVehicleReturn(input, base) {
  requireLineage(base);
  if (!base.vehicleRef) {
    throw new ContractViolation(
      "RETURN_VEHICLE_CYCLE_REQUIRED",
      "return from vehicle requires explicit vehicleAssetId and ownershipCycleId",
    );
  }
  return deepFreeze({
    ...base,
    inventoryLotId: canonicalLotId(input),
    quantity: positiveQuantity(input.quantity),
    fromNode: inventoryNodeRef({ kind: "vehicle_cycle", ...base.vehicleRef }, "fromNode"),
    toNode: inventoryStockNodeRef(input.toNode, "toNode"),
  });
}

function normalizeSupplierReturn(input, base) {
  requireLineage(base);
  const supplier = canonicalPartyRef(input.supplier);
  return deepFreeze({
    ...base,
    inventoryLotId: canonicalLotId(input),
    quantity: positiveQuantity(input.quantity),
    fromNode: inventoryStockNodeRef(input.fromNode, "fromNode"),
    toNode: inventoryNodeRef({ kind: "supplier", party: supplier }, "toNode"),
  });
}

function normalizeDisposition(input, base) {
  requireLineage(base);
  return deepFreeze({
    ...base,
    inventoryLotId: canonicalLotId(input),
    quantity: positiveQuantity(input.quantity),
    fromNode: inventoryStockNodeRef(input.fromNode, "fromNode"),
    toNode: inventoryNodeRef({
      kind: base.kind,
      dispositionId: requiredString(input.dispositionId, "DISPOSITION_ID_REQUIRED", "dispositionId"),
    }, "toNode"),
  });
}

function normalizeTransfer(input, base) {
  requireLineage(base);
  const fromNode = inventoryStockNodeRef(input.fromNode, "fromNode");
  const toNode = inventoryStockNodeRef(input.toNode, "toNode");
  if (fromNode.nodeKey === toNode.nodeKey) {
    throw new ContractViolation("INVENTORY_TRANSFER_SAME_NODE", "inventory transfer requires different nodes");
  }
  return deepFreeze({
    ...base,
    inventoryLotId: canonicalLotId(input),
    quantity: positiveQuantity(input.quantity),
    fromNode,
    toNode,
  });
}

function normalizeCorrection(input, base) {
  if (base.lineage) {
    throw new ContractViolation(
      "CORRECTION_LINEAGE_DERIVED",
      "correction lineage is derived from correctsMovementId",
    );
  }
  return deepFreeze({
    ...base,
    correctsMovementId: requiredString(
      input.correctsMovementId,
      "CORRECTED_MOVEMENT_ID_REQUIRED",
      "correctsMovementId",
    ),
    reason: requiredString(input.reason, "CORRECTION_REASON_REQUIRED", "reason"),
  });
}

function normalizeCommand(input) {
  const base = canonicalBase(input);
  if (base.kind === "receipt") return normalizeReceipt(input, base);
  if (base.kind === "issue_install") return normalizeIssueInstall(input, base);
  if (base.kind === "return_from_vehicle") return normalizeVehicleReturn(input, base);
  if (base.kind === "supplier_return") return normalizeSupplierReturn(input, base);
  if (base.kind === "scrap" || base.kind === "salvage") return normalizeDisposition(input, base);
  if (base.kind === "transfer") return normalizeTransfer(input, base);
  return normalizeCorrection(input, base);
}

function lotById(ledger, inventoryLotId) {
  return ledger.lots.find((lot) => lot.inventoryLotId === inventoryLotId);
}

function movementById(ledger, movementId) {
  return ledger.movements.find((movement) => movement.movementId === movementId);
}

function nodeQuantity(ledger, inventoryLotId, nodeKey) {
  return ledger.movements.reduce((quantity, movement) => {
    if (movement.inventoryLotId !== inventoryLotId) return quantity;
    const inbound = movement.toNode.nodeKey === nodeKey ? movement.quantity : 0;
    const outbound = movement.fromNode.nodeKey === nodeKey ? movement.quantity : 0;
    return quantity + inbound - outbound;
  }, 0);
}

function ensureAvailable(ledger, movement) {
  if (!movement.fromNode || ![...INVENTORY_STOCK_NODE_KINDS, "vehicle_cycle"].includes(movement.fromNode.kind)) {
    return;
  }
  const available = nodeQuantity(ledger, movement.inventoryLotId, movement.fromNode.nodeKey);
  if (available < movement.quantity) {
    const vehicle = movement.fromNode.kind === "vehicle_cycle";
    throw new ContractViolation(
      vehicle ? "INSUFFICIENT_VEHICLE_QUANTITY" : "INSUFFICIENT_STOCK",
      vehicle
        ? "vehicle ownership cycle does not hold enough of this lot"
        : "inventory node does not hold enough stock from this lot",
      409,
      {
        inventoryLotId: movement.inventoryLotId,
        nodeKey: movement.fromNode.nodeKey,
        available,
        requested: movement.quantity,
      },
    );
  }
}

function sameVehicleCycle(left, right) {
  return left?.vehicleAssetId === right?.vehicleAssetId
    && left?.ownershipCycleId === right?.ownershipCycleId;
}

function validateLineage(ledger, movement) {
  if (movement.kind === "receipt" && !movement.lineage) return;
  if (!movement.lineage) {
    throw new ContractViolation("INVENTORY_LINEAGE_REQUIRED", `${movement.kind} requires lineage`);
  }
  const parent = movementById(ledger, movement.lineage.parentMovementId);
  if (!parent) {
    throw new ContractViolation(
      "PARENT_MOVEMENT_NOT_FOUND",
      "lineage parent movement does not exist",
      409,
      { parentMovementId: movement.lineage.parentMovementId },
    );
  }
  if (parent.movementId === movement.movementId) {
    throw new ContractViolation("INVENTORY_LINEAGE_SELF_REFERENCE", "movement cannot be its own lineage parent", 409);
  }
  const expected = movement.kind === "receipt" ? ["warranty"] : EXPECTED_LINEAGE[movement.kind];
  if (!expected?.includes(movement.lineage.relationKind)) {
    throw new ContractViolation(
      "INVENTORY_LINEAGE_KIND_MISMATCH",
      `${movement.lineage.relationKind} lineage is invalid for ${movement.kind}`,
      400,
    );
  }
  if (movement.kind !== "receipt" && parent.inventoryLotId !== movement.inventoryLotId) {
    throw new ContractViolation(
      "INVENTORY_LINEAGE_LOT_MISMATCH",
      "physical follow-up movement must preserve the original lot",
      409,
    );
  }
  if (movement.kind === "supplier_return") {
    const originalSupplier = lotById(ledger, movement.inventoryLotId)?.provenance?.supplier;
    if (originalSupplier && originalSupplier.partyId !== movement.toNode.party.partyId) {
      throw new ContractViolation(
        "SUPPLIER_RETURN_PARTY_MISMATCH",
        "supplier return must preserve the lot's original supplier provenance",
        409,
      );
    }
  }
  if (movement.kind === "return_from_vehicle") {
    if (parent.kind !== "issue_install" || !sameVehicleCycle(parent.vehicleRef, movement.vehicleRef)) {
      throw new ContractViolation(
        "VEHICLE_RETURN_LINEAGE_MISMATCH",
        "vehicle return must reference an install on the same vehicle ownership cycle",
        409,
      );
    }
  }
  if (["warranty", "rework"].includes(movement.lineage.relationKind)) {
    if (!movement.providerServiceOrderRef) {
      throw new ContractViolation(
        "PROVIDER_SERVICE_ORDER_LINEAGE_REQUIRED",
        `${movement.lineage.relationKind} lineage requires a provider service order reference`,
      );
    }
    const parentCycle = parent.vehicleRef ?? parent.providerServiceOrderRef;
    if (parentCycle && !sameVehicleCycle(parentCycle, movement.providerServiceOrderRef)) {
      throw new ContractViolation(
        "PROVIDER_LINEAGE_CYCLE_MISMATCH",
        "warranty and rework lineage must preserve the original vehicle ownership cycle",
        409,
      );
    }
  }
}

function externalReceiptNode(provenance) {
  if (provenance.supplier) {
    return inventoryNodeRef({ kind: "supplier", party: provenance.supplier }, "fromNode");
  }
  return Object.freeze({
    kind: "external_source",
    sourceId: provenance.receiptId,
    nodeKey: `external_source:${provenance.receiptId}`,
  });
}

function movementFromCommand(ledger, normalized) {
  if (normalized.kind === "correction") {
    const target = movementById(ledger, normalized.correctsMovementId);
    if (!target) {
      throw new ContractViolation("CORRECTED_MOVEMENT_NOT_FOUND", "corrected movement does not exist", 409);
    }
    if (target.kind === "correction") {
      throw new ContractViolation(
        "CORRECTION_OF_CORRECTION_UNSUPPORTED",
        "this slice requires correction of the original movement",
        409,
      );
    }
    if (ledger.movements.some((movement) => movement.kind === "correction"
      && movement.correctsMovementId === target.movementId)) {
      throw new ContractViolation(
        "MOVEMENT_ALREADY_CORRECTED",
        "movement already has an append-only correction",
        409,
      );
    }
    return deepFreeze({
      contractVersion: INVENTORY_CONTRACT_VERSION,
      sequence: ledger.movements.length + 1,
      movementId: normalized.movementId,
      kind: "correction",
      inventoryLotId: target.inventoryLotId,
      itemRef: target.itemRef,
      quantity: target.quantity,
      fromNode: target.toNode,
      toNode: target.fromNode,
      correctsMovementId: target.movementId,
      lineage: inventoryLineageContract({
        parentMovementId: target.movementId,
        relationKind: "correction",
        reason: normalized.reason,
      }),
      ...(target.vehicleRef ? { vehicleRef: target.vehicleRef } : {}),
      ...(target.providerServiceOrderRef ? { providerServiceOrderRef: target.providerServiceOrderRef } : {}),
      costSnapshot: target.costSnapshot,
      actors: normalized.actors,
      eventTime: normalized.eventTime,
      command: normalized.command,
    });
  }

  const lot = normalized.kind === "receipt" ? undefined : lotById(ledger, normalized.inventoryLotId);
  if (normalized.kind !== "receipt" && !lot) {
    throw new ContractViolation("INVENTORY_LOT_NOT_FOUND", "inventory lot does not exist", 409);
  }
  const item = normalized.kind === "receipt" ? normalized.item : lot.item;
  const costBasis = normalized.kind === "receipt" ? normalized.costBasis : lot.costBasis;
  return deepFreeze({
    contractVersion: INVENTORY_CONTRACT_VERSION,
    sequence: ledger.movements.length + 1,
    movementId: normalized.movementId,
    kind: normalized.kind,
    inventoryLotId: normalized.inventoryLotId,
    itemRef: inventoryItemRef(item),
    quantity: normalized.quantity,
    fromNode: normalized.kind === "receipt" ? externalReceiptNode(normalized.provenance) : normalized.fromNode,
    toNode: normalized.toNode,
    ...(normalized.provenance ? { provenance: normalized.provenance } : {}),
    ...(normalized.lineage ? { lineage: normalized.lineage } : {}),
    ...(normalized.vehicleRef ? { vehicleRef: normalized.vehicleRef } : {}),
    ...(normalized.providerServiceOrderRef ? { providerServiceOrderRef: normalized.providerServiceOrderRef } : {}),
    costSnapshot: costBasis,
    actors: normalized.actors,
    eventTime: normalized.eventTime,
    command: normalized.command,
  });
}

function commonFinanceIntent(movement, lot) {
  const cost = lot.costBasis;
  return {
    contractVersion: INVENTORY_CONTRACT_VERSION,
    financePersistenceOwner: FINANCE_PERSISTENCE_OWNER,
    inventoryMovementId: movement.movementId,
    inventoryLotId: lot.inventoryLotId,
    receiptId: lot.provenance.receiptId,
    costState: cost.amountState,
    currency: cost.currency,
    createsPurchaseExpense: false,
    purchaseExpensePolicy: "link_only_never_recreate_on_inventory_movement",
    ...(cost.amountRial != null ? { lotTotalAmountRial: cost.amountRial } : {}),
    ...(cost.financeSourceRef ? { financeSourceRef: cost.financeSourceRef } : {}),
    ...(cost.followUp ? { followUp: cost.followUp } : {}),
  };
}

function financeIntentsForMovement(ledger, movement, lot) {
  const common = commonFinanceIntent(movement, lot);
  if (movement.kind === "receipt") {
    return Object.freeze([deepFreeze({
      ...common,
      financeIntentId: `${movement.movementId}:finance:lot-cost-linkage`,
      intentKind: "inventory_lot_cost_linkage",
      receivedQuantity: movement.quantity,
      sourceKind: movement.provenance.sourceKind,
      ...(movement.provenance.purchaseId ? { purchaseId: movement.provenance.purchaseId } : {}),
      amountPersistenceRequirement: common.costState === "unpriced"
        ? "finance_open_commitments_v2.amount_state=unpriced and amount_rial=NULL"
        : "link to canonical Finance obligation/open commitment after Finance validation",
    })]);
  }
  if (movement.kind === "issue_install") {
    return Object.freeze([deepFreeze({
      ...common,
      financeIntentId: `${movement.movementId}:finance:cycle-cost-attribution`,
      intentKind: "ownership_cycle_inventory_cost_attribution",
      vehicleAssetId: movement.vehicleRef.vehicleAssetId,
      ownershipCycleId: movement.vehicleRef.ownershipCycleId,
      quantity: movement.quantity,
      receivedQuantity: lot.receivedQuantity,
      allocationRatio: Object.freeze({ numerator: movement.quantity, denominator: lot.receivedQuantity }),
      attributionState: common.costState === "unpriced"
        ? "unpriced"
        : common.financeSourceRef?.recordKind === "obligation" ? "linked" : "needs_review",
      amountAllocationOwner: FINANCE_PERSISTENCE_OWNER,
    })]);
  }
  if (movement.kind === "return_from_vehicle") {
    return Object.freeze([deepFreeze({
      ...common,
      financeIntentId: `${movement.movementId}:finance:cycle-cost-reversal`,
      intentKind: "ownership_cycle_inventory_cost_reversal",
      vehicleAssetId: movement.vehicleRef.vehicleAssetId,
      ownershipCycleId: movement.vehicleRef.ownershipCycleId,
      quantity: movement.quantity,
      reversesInventoryMovementId: movement.lineage.parentMovementId,
      reversesFinanceIntentId: `${movement.lineage.parentMovementId}:finance:cycle-cost-attribution`,
    })]);
  }
  if (movement.kind === "supplier_return") {
    return Object.freeze([deepFreeze({
      ...common,
      financeIntentId: `${movement.movementId}:finance:supplier-return-review`,
      intentKind: "supplier_return_finance_review",
      quantity: movement.quantity,
      supplierPartyId: movement.toNode.party.partyId,
      lineageParentMovementId: movement.lineage.parentMovementId,
      supplierCreditRecognition: "unresolved_finance_decision",
    })]);
  }
  if (movement.kind === "scrap" || movement.kind === "salvage") {
    return Object.freeze([deepFreeze({
      ...common,
      financeIntentId: `${movement.movementId}:finance:disposition-review`,
      intentKind: "inventory_disposition_finance_review",
      dispositionKind: movement.kind,
      dispositionId: movement.toNode.dispositionId,
      quantity: movement.quantity,
      writeOffOrRecoveryRecognition: "unresolved_finance_decision",
    })]);
  }
  if (movement.kind === "correction") {
    const correctedIntents = ledger.financeIntents
      .filter((intent) => intent.inventoryMovementId === movement.correctsMovementId)
      .map((intent) => intent.financeIntentId);
    return Object.freeze([deepFreeze({
      ...common,
      financeIntentId: `${movement.movementId}:finance:movement-correction`,
      intentKind: "inventory_movement_correction_review",
      correctsInventoryMovementId: movement.correctsMovementId,
      correctsFinanceIntentIds: Object.freeze(correctedIntents),
      correctionPersistencePolicy: "append_reversal_or_supersession_never_delete",
    })]);
  }
  return Object.freeze([]);
}

function createLot(normalized) {
  return deepFreeze({
    contractVersion: INVENTORY_CONTRACT_VERSION,
    inventoryLotId: normalized.inventoryLotId,
    item: normalized.item,
    receivedQuantity: normalized.quantity,
    provenance: normalized.provenance,
    costBasis: normalized.costBasis,
    receiptMovementId: normalized.movementId,
    receivedToNode: normalized.toNode,
  });
}

export function stockQuantityForLot(ledger, inventoryLotId) {
  assertLedger(ledger);
  const id = requiredString(inventoryLotId, "INVENTORY_LOT_ID_REQUIRED", "inventoryLotId");
  return ledger.movements.reduce((quantity, movement) => {
    if (movement.inventoryLotId !== id) return quantity;
    const inbound = INVENTORY_STOCK_NODE_KINDS.includes(movement.toNode.kind) ? movement.quantity : 0;
    const outbound = INVENTORY_STOCK_NODE_KINDS.includes(movement.fromNode.kind) ? movement.quantity : 0;
    return quantity + inbound - outbound;
  }, 0);
}

export function stockQuantityAtNode(ledger, inventoryLotId, nodeInput) {
  assertLedger(ledger);
  const node = inventoryStockNodeRef(nodeInput);
  return nodeQuantity(ledger, inventoryLotId, node.nodeKey);
}

export function installedQuantityForCycle(ledger, inventoryLotId, vehicleInput) {
  assertLedger(ledger);
  const node = inventoryNodeRef({ kind: "vehicle_cycle", ...vehicleInput }, "vehicleRef");
  return nodeQuantity(ledger, inventoryLotId, node.nodeKey);
}

export function movementsForLot(ledger, inventoryLotId) {
  assertLedger(ledger);
  return Object.freeze(ledger.movements.filter((movement) => movement.inventoryLotId === inventoryLotId));
}

export function applyInventoryMovement(ledger, input) {
  assertLedger(ledger);
  const normalized = normalizeCommand(input);
  const requestFingerprint = stableSerialize(normalized);
  const previous = ledger.idempotencyReceipts.find(
    (receipt) => receipt.idempotencyKey === normalized.command.idempotencyKey,
  );
  const resolution = resolveIdempotentReplay(previous, requestFingerprint);
  if (resolution.state === "replay") {
    return Object.freeze({ ledger, result: resolution.result, replayed: true });
  }
  if (movementById(ledger, normalized.movementId)) {
    throw new ContractViolation("INVENTORY_MOVEMENT_ID_DUPLICATE", "movementId already exists", 409);
  }
  if (normalized.kind === "receipt" && lotById(ledger, normalized.inventoryLotId)) {
    throw new ContractViolation("INVENTORY_LOT_ID_DUPLICATE", "inventoryLotId already exists", 409);
  }

  const movement = movementFromCommand(ledger, normalized);
  validateLineage(ledger, movement);
  ensureAvailable(ledger, movement);

  const newLot = normalized.kind === "receipt" ? createLot(normalized) : undefined;
  const lot = newLot ?? lotById(ledger, movement.inventoryLotId);
  const financeIntents = financeIntentsForMovement(ledger, movement, lot);
  const nextMovements = Object.freeze([...ledger.movements, movement]);
  const nextLots = newLot ? Object.freeze([...ledger.lots, newLot]) : ledger.lots;
  const nextFinanceIntents = Object.freeze([...ledger.financeIntents, ...financeIntents]);
  const ledgerWithoutReceipt = Object.freeze({
    contractVersion: INVENTORY_CONTRACT_VERSION,
    lots: nextLots,
    movements: nextMovements,
    financeIntents: nextFinanceIntents,
    idempotencyReceipts: ledger.idempotencyReceipts,
  });
  const result = deepFreeze({
    movement,
    financeIntents,
    stockQuantityForLot: stockQuantityForLot(ledgerWithoutReceipt, movement.inventoryLotId),
  });
  const idempotencyReceipt = deepFreeze({
    commandType: normalized.command.commandType,
    idempotencyKey: normalized.command.idempotencyKey,
    requestFingerprint,
    targetKind: "inventory_movement",
    targetId: movement.movementId,
    result,
  });
  const nextLedger = Object.freeze({
    ...ledgerWithoutReceipt,
    idempotencyReceipts: Object.freeze([...ledger.idempotencyReceipts, idempotencyReceipt]),
  });
  return Object.freeze({ ledger: nextLedger, result, replayed: false });
}
