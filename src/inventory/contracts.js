import {
  CANONICAL_CURRENCY,
  ContractViolation,
  canonicalActorAssignments,
  canonicalEventTime,
  canonicalMoney,
  canonicalPartyRef,
  criticalCommandEnvelope,
} from "../contracts/party-event-money-time-v1.js";

export const INVENTORY_CONTRACT_VERSION = "inventory-domain.v2.schema-free.v1";

export const INVENTORY_MOVEMENT_KINDS = Object.freeze([
  "receipt",
  "issue_install",
  "return_from_vehicle",
  "supplier_return",
  "scrap",
  "salvage",
  "transfer",
  "correction",
]);

export const INVENTORY_LINEAGE_KINDS = Object.freeze([
  "consumption",
  "return",
  "supplier_return",
  "scrap",
  "salvage",
  "transfer",
  "warranty",
  "rework",
  "correction",
]);

export const RECEIPT_SOURCE_KINDS = Object.freeze([
  "purchase",
  "warranty_replacement",
  "customer_supplied",
  "provider_supplied",
  "unresolved_legacy",
]);

export const INVENTORY_COST_STATES = Object.freeze([
  "confirmed",
  "estimated",
  "unpriced",
]);

export const INVENTORY_STOCK_NODE_KINDS = Object.freeze(["location", "custodian"]);

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) {
    throw new ContractViolation(code, `${field} is required`, 400, { field });
  }
  return normalized;
}

function optionalString(value, code, field) {
  if (value == null) return undefined;
  return requiredString(value, code, field);
}

function requiredEnum(value, values, code, field) {
  const normalized = requiredString(value, code, field);
  if (!values.includes(normalized)) {
    throw new ContractViolation(code, `${field} is unsupported`, 400, { field, value: normalized });
  }
  return normalized;
}

function compareCanonicalStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function positiveQuantity(value, field = "quantity") {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ContractViolation(
      "INVENTORY_QUANTITY_INVALID",
      `${field} must be a positive safe integer`,
      400,
      { field, value },
    );
  }
  return value;
}

export function inventoryMovementIdentity(input) {
  const movementId = requiredString(
    typeof input === "string" ? input : input?.movementId,
    "INVENTORY_MOVEMENT_ID_REQUIRED",
    "movementId",
  );
  return Object.freeze({
    identityScheme: "inventory_physical_movement.v1",
    movementId,
    movementKey: `inventory-movement:${movementId}`,
  });
}

export function inventoryItemRef(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("INVENTORY_ITEM_REF_REQUIRED", "inventory item reference is required");
  }
  return Object.freeze({
    inventoryItemId: requiredString(
      input.inventoryItemId,
      "INVENTORY_ITEM_ID_REQUIRED",
      "inventoryItemId",
    ),
  });
}

export function inventoryItemContract(input) {
  const itemRef = inventoryItemRef(input);
  const reference = input?.reference;
  if (!reference || typeof reference !== "object" || Array.isArray(reference)) {
    throw new ContractViolation("INVENTORY_REFERENCE_REQUIRED", "inventory item reference data is required");
  }
  const internalSku = optionalString(reference.internalSku, "INTERNAL_SKU_INVALID", "reference.internalSku");
  const manufacturerPartNumber = optionalString(
    reference.manufacturerPartNumber,
    "MANUFACTURER_PART_NUMBER_INVALID",
    "reference.manufacturerPartNumber",
  );
  if (!internalSku && !manufacturerPartNumber) {
    throw new ContractViolation(
      "INVENTORY_REFERENCE_KEY_REQUIRED",
      "an internal SKU or manufacturer part number is required",
    );
  }
  const manufacturer = optionalString(reference.manufacturer, "MANUFACTURER_INVALID", "reference.manufacturer");
  return Object.freeze({
    contractVersion: INVENTORY_CONTRACT_VERSION,
    ...itemRef,
    displayName: requiredString(input.displayName, "INVENTORY_ITEM_NAME_REQUIRED", "displayName"),
    unit: requiredEnum(input.unit, ["piece"], "INVENTORY_UNIT_UNSUPPORTED", "unit"),
    reference: Object.freeze({
      ...(internalSku ? { internalSku } : {}),
      ...(manufacturerPartNumber ? { manufacturerPartNumber } : {}),
      ...(manufacturer ? { manufacturer } : {}),
    }),
  });
}

export function vehicleCycleRef(input, field = "vehicleRef") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("VEHICLE_CYCLE_REF_REQUIRED", `${field} is required`);
  }
  return Object.freeze({
    vehicleAssetId: requiredString(input.vehicleAssetId, "VEHICLE_ASSET_ID_REQUIRED", `${field}.vehicleAssetId`),
    ownershipCycleId: requiredString(
      input.ownershipCycleId,
      "OWNERSHIP_CYCLE_ID_REQUIRED",
      `${field}.ownershipCycleId`,
    ),
  });
}

export function providerServiceOrderRef(input, field = "providerServiceOrderRef") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_SERVICE_ORDER_REF_REQUIRED", `${field} is required`);
  }
  return Object.freeze({
    serviceOrderId: requiredString(input.serviceOrderId, "SERVICE_ORDER_ID_REQUIRED", `${field}.serviceOrderId`),
    providerProfileId: requiredString(
      input.providerProfileId,
      "PROVIDER_PROFILE_ID_REQUIRED",
      `${field}.providerProfileId`,
    ),
    ...vehicleCycleRef(input, field),
  });
}

export function inventoryNodeRef(input, field = "node") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("INVENTORY_NODE_REQUIRED", `${field} is required`);
  }
  const kind = requiredEnum(
    input.kind,
    ["location", "custodian", "supplier", "vehicle_cycle", "scrap", "salvage"],
    "INVENTORY_NODE_KIND_UNSUPPORTED",
    `${field}.kind`,
  );
  if (kind === "location") {
    const locationId = requiredString(input.locationId, "LOCATION_ID_REQUIRED", `${field}.locationId`);
    return Object.freeze({ kind, locationId, nodeKey: `location:${locationId}` });
  }
  if (kind === "custodian") {
    const party = canonicalPartyRef(input.party);
    return Object.freeze({ kind, party, nodeKey: `custodian:${party.partyId}` });
  }
  if (kind === "supplier") {
    const party = canonicalPartyRef(input.party);
    return Object.freeze({ kind, party, nodeKey: `supplier:${party.partyId}` });
  }
  if (kind === "vehicle_cycle") {
    const ref = vehicleCycleRef(input, field);
    return Object.freeze({
      kind,
      ...ref,
      nodeKey: `vehicle_cycle:${ref.vehicleAssetId}:${ref.ownershipCycleId}`,
    });
  }
  const dispositionId = requiredString(
    input.dispositionId,
    "DISPOSITION_ID_REQUIRED",
    `${field}.dispositionId`,
  );
  return Object.freeze({ kind, dispositionId, nodeKey: `${kind}:${dispositionId}` });
}

export function inventoryStockNodeRef(input, field = "stockNode") {
  const node = inventoryNodeRef(input, field);
  if (!INVENTORY_STOCK_NODE_KINDS.includes(node.kind)) {
    throw new ContractViolation(
      "INVENTORY_STOCK_NODE_REQUIRED",
      `${field} must be a location or custodian`,
      400,
      { kind: node.kind },
    );
  }
  return node;
}

function financeSourceRef(input) {
  if (input == null) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("FINANCE_SOURCE_REF_INVALID", "financeSourceRef must be an object");
  }
  return Object.freeze({
    recordKind: requiredEnum(
      input.recordKind,
      ["obligation", "open_commitment"],
      "FINANCE_SOURCE_KIND_UNSUPPORTED",
      "financeSourceRef.recordKind",
    ),
    recordId: requiredString(input.recordId, "FINANCE_SOURCE_ID_REQUIRED", "financeSourceRef.recordId"),
  });
}

function costFollowUp(input) {
  if (input == null) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("COST_FOLLOW_UP_INVALID", "followUp must be an object");
  }
  const dueAt = requiredString(input.dueAt, "COST_FOLLOW_UP_DUE_REQUIRED", "followUp.dueAt");
  if (!Number.isFinite(Date.parse(dueAt))) {
    throw new ContractViolation("COST_FOLLOW_UP_DUE_INVALID", "followUp.dueAt must be an ISO date or instant");
  }
  return Object.freeze({
    ownerSubjectId: requiredString(
      input.ownerSubjectId,
      "COST_FOLLOW_UP_OWNER_REQUIRED",
      "followUp.ownerSubjectId",
    ),
    dueAt,
  });
}

export function inventoryCostBasisContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("INVENTORY_COST_BASIS_REQUIRED", "inventory cost basis is required");
  }
  const amountState = requiredEnum(
    input.amountState,
    INVENTORY_COST_STATES,
    "INVENTORY_COST_STATE_UNSUPPORTED",
    "amountState",
  );
  const sourceRef = financeSourceRef(input.financeSourceRef);
  const followUp = costFollowUp(input.followUp);
  if (amountState === "unpriced") {
    if (input.amount != null || input.amountRial != null) {
      throw new ContractViolation(
        "UNPRICED_COST_MUST_NOT_HAVE_AMOUNT",
        "unpriced inventory cost must not contain a zero or any other amount",
      );
    }
    if (sourceRef?.recordKind === "obligation") {
      throw new ContractViolation(
        "UNPRICED_COST_OBLIGATION_INVALID",
        "unpriced inventory cost cannot claim a priced Finance obligation",
      );
    }
    if (!followUp) {
      throw new ContractViolation(
        "UNPRICED_COST_FOLLOW_UP_REQUIRED",
        "unpriced inventory cost requires an explicit follow-up owner and due date",
      );
    }
    return Object.freeze({
      amountState,
      currency: CANONICAL_CURRENCY,
      ...(sourceRef ? { financeSourceRef: sourceRef } : {}),
      followUp,
    });
  }
  if (input.amountRial != null) {
    throw new ContractViolation(
      "RAW_RIAL_AMOUNT_NOT_ALLOWED",
      "use canonical money input instead of an unlabelled amountRial",
    );
  }
  const amount = canonicalMoney(input.amount);
  return Object.freeze({
    amountState,
    amountRial: amount.amountRial,
    currency: amount.currency,
    ...(sourceRef ? { financeSourceRef: sourceRef } : {}),
    ...(followUp ? { followUp } : {}),
  });
}

function evidenceRefs(input) {
  if (input == null) return Object.freeze([]);
  if (!Array.isArray(input)) {
    throw new ContractViolation("RECEIPT_EVIDENCE_INVALID", "evidenceRefs must be an array");
  }
  const seen = new Set();
  const references = input.map((entry, index) => {
    const kind = requiredString(entry?.kind, "RECEIPT_EVIDENCE_KIND_REQUIRED", `evidenceRefs[${index}].kind`);
    const reference = requiredString(
      entry?.reference,
      "RECEIPT_EVIDENCE_REFERENCE_REQUIRED",
      `evidenceRefs[${index}].reference`,
    );
    const key = `${kind}:${reference}`;
    if (seen.has(key)) {
      throw new ContractViolation("RECEIPT_EVIDENCE_DUPLICATE", "duplicate receipt evidence reference", 409);
    }
    seen.add(key);
    return Object.freeze({ kind, reference });
  });
  references.sort((left, right) => compareCanonicalStrings(left.kind, right.kind)
    || compareCanonicalStrings(left.reference, right.reference));
  return Object.freeze(references);
}

function unresolvedLegacyCutoverContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation(
      "UNRESOLVED_LEGACY_CUTOVER_REQUIRED",
      "unresolved legacy receipt provenance requires an explicit cutover route",
    );
  }
  const dueAt = requiredString(
    input.dueAt,
    "UNRESOLVED_LEGACY_CUTOVER_DUE_REQUIRED",
    "unresolvedCutover.dueAt",
  );
  if (!Number.isFinite(Date.parse(dueAt))) {
    throw new ContractViolation(
      "UNRESOLVED_LEGACY_CUTOVER_DUE_INVALID",
      "unresolvedCutover.dueAt must be an ISO date or instant",
    );
  }
  return Object.freeze({
    legacyStockReference: requiredString(
      input.legacyStockReference,
      "UNRESOLVED_LEGACY_STOCK_REFERENCE_REQUIRED",
      "unresolvedCutover.legacyStockReference",
    ),
    reason: requiredString(
      input.reason,
      "UNRESOLVED_LEGACY_REASON_REQUIRED",
      "unresolvedCutover.reason",
    ),
    ownerSubjectId: requiredString(
      input.ownerSubjectId,
      "UNRESOLVED_LEGACY_CUTOVER_OWNER_REQUIRED",
      "unresolvedCutover.ownerSubjectId",
    ),
    dueAt,
  });
}

export function receiptProvenanceContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("RECEIPT_PROVENANCE_REQUIRED", "receipt provenance is required");
  }
  const sourceKind = requiredEnum(
    input.sourceKind,
    RECEIPT_SOURCE_KINDS,
    "RECEIPT_SOURCE_KIND_UNSUPPORTED",
    "sourceKind",
  );
  const supplier = input.supplier == null ? undefined : canonicalPartyRef(input.supplier);
  const purchaseId = optionalString(input.purchaseId, "PURCHASE_ID_INVALID", "purchaseId");
  const receiptEvidenceRefs = evidenceRefs(input.evidenceRefs);
  const unresolvedCutover = input.unresolvedCutover == null
    ? undefined
    : unresolvedLegacyCutoverContract(input.unresolvedCutover);
  if (sourceKind === "purchase" && !purchaseId) {
    throw new ContractViolation(
      "PURCHASE_REFERENCE_REQUIRED",
      "a purchase receipt must reference the separate purchase fact",
    );
  }
  if (["purchase", "warranty_replacement", "provider_supplied"].includes(sourceKind) && !supplier) {
    throw new ContractViolation("RECEIPT_SUPPLIER_REQUIRED", `${sourceKind} receipt requires a supplier party`);
  }
  if (sourceKind === "unresolved_legacy") {
    if (supplier || purchaseId) {
      throw new ContractViolation(
        "UNRESOLVED_LEGACY_PROVENANCE_FABRICATION",
        "unresolved legacy provenance must not claim a supplier or purchase fact",
      );
    }
    if (!unresolvedCutover) {
      throw new ContractViolation(
        "UNRESOLVED_LEGACY_CUTOVER_REQUIRED",
        "unresolved legacy receipt provenance requires an explicit cutover route",
      );
    }
    if (receiptEvidenceRefs.length === 0) {
      throw new ContractViolation(
        "UNRESOLVED_LEGACY_EVIDENCE_REQUIRED",
        "unresolved legacy stock requires physical evidence without invented source provenance",
      );
    }
  } else if (unresolvedCutover) {
    throw new ContractViolation(
      "UNRESOLVED_LEGACY_CUTOVER_NOT_ALLOWED",
      "unresolvedCutover is only valid for unresolved legacy provenance",
    );
  }
  return Object.freeze({
    receiptId: requiredString(input.receiptId, "RECEIPT_ID_REQUIRED", "receiptId"),
    sourceKind,
    provenanceState: sourceKind === "unresolved_legacy" ? "unresolved" : "resolved",
    ...(supplier ? { supplier } : {}),
    ...(purchaseId ? { purchaseId } : {}),
    ...(unresolvedCutover ? { unresolvedCutover } : {}),
    evidenceRefs: receiptEvidenceRefs,
  });
}

export function inventoryLineageContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("INVENTORY_LINEAGE_REQUIRED", "movement lineage is required");
  }
  return Object.freeze({
    parentMovementId: requiredString(
      input.parentMovementId,
      "PARENT_MOVEMENT_ID_REQUIRED",
      "lineage.parentMovementId",
    ),
    relationKind: requiredEnum(
      input.relationKind,
      INVENTORY_LINEAGE_KINDS,
      "INVENTORY_LINEAGE_KIND_UNSUPPORTED",
      "lineage.relationKind",
    ),
    reason: requiredString(input.reason, "INVENTORY_LINEAGE_REASON_REQUIRED", "lineage.reason"),
  });
}

export function inventoryMovementCommandContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("INVENTORY_MOVEMENT_COMMAND_REQUIRED", "inventory movement command is required");
  }
  const kind = requiredEnum(
    input.kind,
    INVENTORY_MOVEMENT_KINDS,
    "INVENTORY_MOVEMENT_KIND_UNSUPPORTED",
    "kind",
  );
  const command = criticalCommandEnvelope(input.command);
  if (command.mutation !== "create") {
    throw new ContractViolation(
      "INVENTORY_MOVEMENT_APPEND_ONLY",
      "inventory movements are append-only creates; corrections create a new movement",
      409,
    );
  }
  if (command.commandType !== `inventory.${kind}`) {
    throw new ContractViolation(
      "INVENTORY_COMMAND_TYPE_MISMATCH",
      `commandType must be inventory.${kind}`,
      400,
    );
  }
  const vehicleRefValue = input.vehicleRef == null ? undefined : vehicleCycleRef(input.vehicleRef);
  const providerRef = input.providerServiceOrderRef == null
    ? undefined
    : providerServiceOrderRef(input.providerServiceOrderRef);
  if (vehicleRefValue && providerRef
    && (vehicleRefValue.vehicleAssetId !== providerRef.vehicleAssetId
      || vehicleRefValue.ownershipCycleId !== providerRef.ownershipCycleId)) {
    throw new ContractViolation(
      "PROVIDER_SERVICE_ORDER_CYCLE_MISMATCH",
      "provider service order and inventory movement must reference the same vehicle ownership cycle",
      409,
    );
  }
  if (!Number.isSafeInteger(input.expectedLedgerRevision) || input.expectedLedgerRevision < 0) {
    throw new ContractViolation(
      "INVENTORY_EXPECTED_REVISION_REQUIRED",
      "inventory movement commands require a non-negative expectedLedgerRevision",
      400,
      { expectedLedgerRevision: input.expectedLedgerRevision },
    );
  }
  const physicalMovementIdentity = inventoryMovementIdentity(input);
  const actors = [...canonicalActorAssignments(input.actors)];
  actors.sort((left, right) => compareCanonicalStrings(left.role, right.role)
    || compareCanonicalStrings(left.party.partyId, right.party.partyId)
    || compareCanonicalStrings(left.authSubjectId ?? "", right.authSubjectId ?? ""));
  return Object.freeze({
    contractVersion: INVENTORY_CONTRACT_VERSION,
    movementId: physicalMovementIdentity.movementId,
    physicalMovementIdentity,
    expectedLedgerRevision: input.expectedLedgerRevision,
    kind,
    actors: Object.freeze(actors),
    eventTime: canonicalEventTime(input.eventTime),
    command,
    ...(input.lineage ? { lineage: inventoryLineageContract(input.lineage) } : {}),
    ...(vehicleRefValue ? { vehicleRef: vehicleRefValue } : {}),
    ...(providerRef ? { providerServiceOrderRef: providerRef } : {}),
  });
}
