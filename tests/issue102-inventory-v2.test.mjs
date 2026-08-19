import test from "node:test";
import assert from "node:assert/strict";

import {
  applyInventoryMovement,
  createInventoryLedger,
  installedQuantityForCycle,
  movementsForLot,
  stockQuantityAtNode,
  stockQuantityForLot,
} from "../src/inventory/index.js";

const warehouse = Object.freeze({ kind: "location", locationId: "location-main" });
const secondaryWarehouse = Object.freeze({ kind: "location", locationId: "location-secondary" });
const custodian = Object.freeze({ kind: "custodian", party: { partyId: "party-custodian" } });
const supplier = Object.freeze({ partyId: "party-supplier" });
const actors = Object.freeze([
  Object.freeze({
    role: "recorder",
    party: Object.freeze({ partyId: "party-inventory-recorder" }),
    authSubjectId: "subject-inventory-recorder",
  }),
  Object.freeze({
    role: "performer",
    party: Object.freeze({ partyId: "party-inventory-performer" }),
    authSubjectId: "subject-inventory-performer",
  }),
  Object.freeze({
    role: "counterparty",
    party: supplier,
  }),
  Object.freeze({
    role: "payer",
    party: Object.freeze({ partyId: "party-payer" }),
  }),
  Object.freeze({
    role: "custodian",
    party: Object.freeze({ partyId: "party-custodian" }),
  }),
]);

function eventTime(index = 0) {
  const second = String(index % 60).padStart(2, "0");
  return {
    precision: "instant",
    occurredAt: `2026-08-19T10:00:${second}+03:30`,
    timezone: "Asia/Tehran",
    recordedAt: `2026-08-19T06:30:${second}Z`,
  };
}

function command(kind, movementId, idempotencyKey = `idem:${movementId}`) {
  return {
    commandType: `inventory.${kind}`,
    mutation: "create",
    idempotencyKey,
  };
}

function item(id = "oil-filter") {
  return {
    inventoryItemId: `item:${id}`,
    displayName: `Synthetic ${id}`,
    unit: "piece",
    reference: {
      internalSku: `SKU-${id}`,
      manufacturerPartNumber: `MPN-${id}`,
      manufacturer: "Synthetic Parts Co",
    },
  };
}

function confirmedCost(id, amount = 500_000) {
  return {
    amountState: "confirmed",
    amount: { amount, inputUnit: "RIAL", currency: "IRR" },
    financeSourceRef: { recordKind: "obligation", recordId: `finance-obligation:${id}` },
  };
}

function unpricedCost(id) {
  return {
    amountState: "unpriced",
    followUp: {
      ownerSubjectId: `subject-finance:${id}`,
      dueAt: "2026-08-25T09:00:00+03:30",
    },
  };
}

function receipt({
  movementId,
  lotId,
  quantity,
  costBasis = confirmedCost(lotId),
  toNode = warehouse,
  sourceKind = "purchase",
  providerServiceOrderRef,
  lineage,
  index = 0,
}) {
  return {
    movementId,
    kind: "receipt",
    inventoryLotId: lotId,
    item: item(lotId),
    quantity,
    provenance: {
      receiptId: `receipt:${movementId}`,
      sourceKind,
      supplier,
      ...(sourceKind === "purchase" ? { purchaseId: `purchase:${movementId}` } : {}),
      evidenceRefs: [{ kind: "synthetic_receipt", reference: `evidence:${movementId}` }],
    },
    costBasis,
    toNode,
    actors,
    eventTime: eventTime(index),
    command: command("receipt", movementId),
    ...(providerServiceOrderRef ? { providerServiceOrderRef } : {}),
    ...(lineage ? { lineage } : {}),
  };
}

function install({
  movementId,
  lotId,
  quantity,
  vehicleAssetId = "vehicle-asset:shared-vin",
  ownershipCycleId,
  parentMovementId,
  fromNode = warehouse,
  relationKind = "consumption",
  providerServiceOrderRef,
  index = 1,
}) {
  return {
    movementId,
    kind: "issue_install",
    inventoryLotId: lotId,
    quantity,
    fromNode,
    vehicleRef: { vehicleAssetId, ownershipCycleId },
    lineage: {
      parentMovementId,
      relationKind,
      reason: `Synthetic ${relationKind} lineage`,
    },
    actors,
    eventTime: eventTime(index),
    command: command("issue_install", movementId),
    ...(providerServiceOrderRef ? { providerServiceOrderRef } : {}),
  };
}

function execute(ledger, movement) {
  return applyInventoryMovement(ledger, {
    expectedLedgerRevision: ledger.revision,
    ...movement,
  });
}

function apply(ledger, movement) {
  return execute(ledger, movement).ledger;
}

test("receipt 5 then install 2 leaves stock 3 without a second purchase expense", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-receipt-5", lotId: "lot-five", quantity: 5 }));
  const installed = execute(ledger, install({
    movementId: "movement-install-2",
    lotId: "lot-five",
    quantity: 2,
    ownershipCycleId: "ownership-cycle:one",
    parentMovementId: "movement-receipt-5",
  }));
  ledger = installed.ledger;

  assert.equal(stockQuantityForLot(ledger, "lot-five"), 3);
  assert.equal(installedQuantityForCycle(ledger, "lot-five", {
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:one",
  }), 2);
  assert.equal(installed.result.financeIntents[0].intentKind, "ownership_cycle_inventory_cost_attribution");
  assert.equal(installed.result.financeIntents[0].createsPurchaseExpense, false);
  assert.equal(ledger.financeIntents.every((intent) => intent.createsPurchaseExpense === false), true);
  assert.equal(ledger.financeIntents.filter((intent) => intent.intentKind === "inventory_lot_cost_linkage").length, 1);
});

test("one obligation lot supports two separate installs to the same cycle without collapsing history", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({
    movementId: "movement-same-cycle-receipt",
    lotId: "lot-same-cycle",
    quantity: 5,
  }));
  const firstInstall = execute(ledger, install({
    movementId: "movement-same-cycle-install-1",
    lotId: "lot-same-cycle",
    quantity: 1,
    ownershipCycleId: "ownership-cycle:x",
    parentMovementId: "movement-same-cycle-receipt",
  }));
  ledger = firstInstall.ledger;
  const secondInstall = execute(ledger, install({
    movementId: "movement-same-cycle-install-2",
    lotId: "lot-same-cycle",
    quantity: 1,
    ownershipCycleId: "ownership-cycle:x",
    parentMovementId: "movement-same-cycle-receipt",
    index: 2,
  }));
  ledger = secondInstall.ledger;

  assert.equal(stockQuantityForLot(ledger, "lot-same-cycle"), 3);
  assert.equal(installedQuantityForCycle(ledger, "lot-same-cycle", {
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:x",
  }), 2);
  assert.deepEqual(
    ledger.movements.map((movement) => movement.movementId),
    ["movement-same-cycle-receipt", "movement-same-cycle-install-1", "movement-same-cycle-install-2"],
  );
  assert.notEqual(
    firstInstall.result.physicalMovementIdentity.movementKey,
    secondInstall.result.physicalMovementIdentity.movementKey,
  );
  assert.notEqual(
    firstInstall.result.financeIntents[0].movementAttributionIntent.attributionKey,
    secondInstall.result.financeIntents[0].movementAttributionIntent.attributionKey,
  );
  assert.equal(
    ledger.financeIntents.filter((intent) => intent.economicIntentKind === "purchase_obligation_link").length,
    1,
  );
  assert.equal(new Set(ledger.financeIntents.map(
    (intent) => intent.purchaseEconomicObligationIntentId,
  )).size, 1);
  assert.equal(ledger.financeIntents.every((intent) => intent.createsPurchaseExpense === false), true);
});

test("one bulk receipt can be consumed by multiple explicit ownership cycles", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-bulk-receipt", lotId: "lot-bulk", quantity: 6 }));
  ledger = apply(ledger, install({
    movementId: "movement-bulk-cycle-a",
    lotId: "lot-bulk",
    quantity: 2,
    ownershipCycleId: "ownership-cycle:a",
    parentMovementId: "movement-bulk-receipt",
  }));
  ledger = apply(ledger, install({
    movementId: "movement-bulk-cycle-b",
    lotId: "lot-bulk",
    quantity: 3,
    ownershipCycleId: "ownership-cycle:b",
    parentMovementId: "movement-bulk-receipt",
    index: 2,
  }));

  assert.equal(stockQuantityForLot(ledger, "lot-bulk"), 1);
  assert.equal(installedQuantityForCycle(ledger, "lot-bulk", {
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:a",
  }), 2);
  assert.equal(installedQuantityForCycle(ledger, "lot-bulk", {
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:b",
  }), 3);
  assert.deepEqual(
    ledger.financeIntents
      .filter((intent) => intent.intentKind === "ownership_cycle_inventory_cost_attribution")
      .map((intent) => intent.ownershipCycleId),
    ["ownership-cycle:a", "ownership-cycle:b"],
  );
});

test("repeated VIN ownership cycles keep distinct lot cost lineage", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({
    movementId: "movement-old-cycle-receipt",
    lotId: "lot-old-cycle",
    quantity: 1,
    costBasis: confirmedCost("old-cycle", 110_000),
  }));
  ledger = apply(ledger, install({
    movementId: "movement-old-cycle-install",
    lotId: "lot-old-cycle",
    quantity: 1,
    ownershipCycleId: "ownership-cycle:old-owner",
    parentMovementId: "movement-old-cycle-receipt",
  }));
  ledger = apply(ledger, receipt({
    movementId: "movement-new-cycle-receipt",
    lotId: "lot-new-cycle",
    quantity: 1,
    costBasis: confirmedCost("new-cycle", 290_000),
    index: 2,
  }));
  ledger = apply(ledger, install({
    movementId: "movement-new-cycle-install",
    lotId: "lot-new-cycle",
    quantity: 1,
    ownershipCycleId: "ownership-cycle:new-owner",
    parentMovementId: "movement-new-cycle-receipt",
    index: 3,
  }));

  const attributions = ledger.financeIntents.filter(
    (intent) => intent.intentKind === "ownership_cycle_inventory_cost_attribution",
  );
  assert.deepEqual(attributions.map((intent) => ({
    lot: intent.inventoryLotId,
    cycle: intent.ownershipCycleId,
    amount: intent.lotTotalAmountRial,
  })), [
    { lot: "lot-old-cycle", cycle: "ownership-cycle:old-owner", amount: 110_000 },
    { lot: "lot-new-cycle", cycle: "ownership-cycle:new-owner", amount: 290_000 },
  ]);
});

test("return from vehicle appends history and reverses the original cycle attribution", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-return-receipt", lotId: "lot-return", quantity: 5 }));
  ledger = apply(ledger, install({
    movementId: "movement-return-install",
    lotId: "lot-return",
    quantity: 2,
    ownershipCycleId: "ownership-cycle:return",
    parentMovementId: "movement-return-receipt",
  }));
  const originalInstall = ledger.movements[1];
  const returned = execute(ledger, {
    movementId: "movement-return-one",
    kind: "return_from_vehicle",
    inventoryLotId: "lot-return",
    quantity: 1,
    toNode: warehouse,
    vehicleRef: {
      vehicleAssetId: "vehicle-asset:shared-vin",
      ownershipCycleId: "ownership-cycle:return",
    },
    lineage: {
      parentMovementId: "movement-return-install",
      relationKind: "return",
      reason: "Synthetic removed part returned to stock",
    },
    actors,
    eventTime: eventTime(2),
    command: command("return_from_vehicle", "movement-return-one"),
  });
  ledger = returned.ledger;

  assert.equal(stockQuantityForLot(ledger, "lot-return"), 4);
  assert.equal(installedQuantityForCycle(ledger, "lot-return", {
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:return",
  }), 1);
  assert.equal(ledger.movements.length, 3);
  assert.strictEqual(ledger.movements[1], originalInstall);
  assert.equal(returned.result.financeIntents[0].reversesFinanceIntentId,
    "movement-return-install:finance:cycle-cost-attribution");
  assert.equal(returned.result.movement.lineage.parentMovementId, "movement-return-install");
  assert.equal(returned.result.financeIntents[0].reversesInventoryMovementId, "movement-return-install");
});

test("return quantity is bounded by its explicit original install, not cycle aggregate", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-bounded-return-receipt", lotId: "lot-bounded-return", quantity: 2 }));
  for (const suffix of ["a", "b"]) {
    ledger = apply(ledger, install({
      movementId: `movement-bounded-return-install-${suffix}`,
      lotId: "lot-bounded-return",
      quantity: 1,
      ownershipCycleId: "ownership-cycle:bounded-return",
      parentMovementId: "movement-bounded-return-receipt",
      index: suffix === "a" ? 1 : 2,
    }));
  }
  assert.throws(
    () => execute(ledger, {
      movementId: "movement-bounded-return-too-large",
      kind: "return_from_vehicle",
      inventoryLotId: "lot-bounded-return",
      quantity: 2,
      toNode: warehouse,
      vehicleRef: {
        vehicleAssetId: "vehicle-asset:shared-vin",
        ownershipCycleId: "ownership-cycle:bounded-return",
      },
      lineage: {
        parentMovementId: "movement-bounded-return-install-a",
        relationKind: "return",
        reason: "Synthetic return must target exactly one install",
      },
      actors,
      eventTime: eventTime(3),
      command: command("return_from_vehicle", "movement-bounded-return-too-large"),
    }),
    (error) => error.code === "RETURN_EXCEEDS_ORIGINAL_MOVEMENT"
      && error.details.originalMovementId === "movement-bounded-return-install-a",
  );
  assert.equal(ledger.movements.length, 3);
});

test("movement commands replay idempotently and reject key reuse with changed payload", () => {
  const ledger = createInventoryLedger();
  const input = {
    expectedLedgerRevision: 0,
    ...receipt({ movementId: "movement-idempotent", lotId: "lot-idempotent", quantity: 2 }),
  };
  const first = applyInventoryMovement(ledger, input);
  const replay = applyInventoryMovement(first.ledger, input);

  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.strictEqual(replay.ledger, first.ledger);
  assert.strictEqual(replay.result, first.result);
  assert.equal(replay.ledger.movements.length, 1);
  assert.equal(first.result.requestFingerprint, replay.result.requestFingerprint);
  assert.equal(first.result.movement.requestFingerprint, first.result.requestFingerprint);
  assert.deepEqual(first.result.physicalMovementIdentity, {
    identityScheme: "inventory_physical_movement.v1",
    movementId: "movement-idempotent",
    movementKey: "inventory-movement:movement-idempotent",
  });
  assert.throws(
    () => applyInventoryMovement(first.ledger, { ...input, quantity: 3 }),
    (error) => error.code === "IDEMPOTENCY_KEY_REUSED",
  );
});

test("actor assignment permutations replay as the same semantic request", () => {
  const input = {
    expectedLedgerRevision: 0,
    ...receipt({
      movementId: "movement-actor-permutation",
      lotId: "lot-actor-permutation",
      quantity: 2,
    }),
  };
  const first = applyInventoryMovement(createInventoryLedger(), input);
  const replay = applyInventoryMovement(first.ledger, {
    ...input,
    actors: [...input.actors].reverse(),
  });

  assert.equal(replay.replayed, true);
  assert.strictEqual(replay.result, first.result);
  assert.equal(replay.result.requestFingerprint, first.result.requestFingerprint);
  assert.deepEqual(first.result.movement.actors.map((actor) => actor.role), [
    "counterparty",
    "custodian",
    "payer",
    "performer",
    "recorder",
  ]);
});

test("receipt evidence permutations replay as the same semantic request", () => {
  const baseReceipt = receipt({
    movementId: "movement-evidence-permutation",
    lotId: "lot-evidence-permutation",
    quantity: 2,
  });
  const evidence = [
    { kind: "warehouse_count", reference: "count-sheet:42" },
    { kind: "delivery_note", reference: "delivery-note:17" },
  ];
  const input = {
    expectedLedgerRevision: 0,
    ...baseReceipt,
    provenance: { ...baseReceipt.provenance, evidenceRefs: evidence },
  };
  const first = applyInventoryMovement(createInventoryLedger(), input);
  const replay = applyInventoryMovement(first.ledger, {
    ...input,
    provenance: { ...input.provenance, evidenceRefs: [...evidence].reverse() },
  });

  assert.equal(replay.replayed, true);
  assert.strictEqual(replay.result, first.result);
  assert.equal(replay.result.requestFingerprint, first.result.requestFingerprint);
  assert.deepEqual(first.result.movement.provenance.evidenceRefs, [
    { kind: "delivery_note", reference: "delivery-note:17" },
    { kind: "warehouse_count", reference: "count-sheet:42" },
  ]);
});

test("concurrent issue uses expected revision while an exact retry still replays", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-concurrent-receipt", lotId: "lot-concurrent", quantity: 3 }));
  const issueAtRevisionOne = {
    expectedLedgerRevision: 1,
    ...install({
      movementId: "movement-concurrent-issue-a",
      lotId: "lot-concurrent",
      quantity: 1,
      ownershipCycleId: "ownership-cycle:concurrent",
      parentMovementId: "movement-concurrent-receipt",
    }),
  };
  const first = applyInventoryMovement(ledger, issueAtRevisionOne);
  const replay = applyInventoryMovement(first.ledger, issueAtRevisionOne);

  assert.equal(first.ledger.revision, 2);
  assert.equal(replay.replayed, true);
  assert.strictEqual(replay.result, first.result);
  assert.equal(replay.ledger.movements.length, 2);
  assert.throws(
    () => applyInventoryMovement(first.ledger, {
      expectedLedgerRevision: 1,
      ...install({
        movementId: "movement-concurrent-issue-b",
        lotId: "lot-concurrent",
        quantity: 1,
        ownershipCycleId: "ownership-cycle:concurrent",
        parentMovementId: "movement-concurrent-receipt",
        index: 2,
      }),
    }),
    (error) => error.code === "STALE_INVENTORY_REVISION"
      && error.details.expectedRevision === 1
      && error.details.currentRevision === 2,
  );
  assert.throws(
    () => applyInventoryMovement(first.ledger, { ...issueAtRevisionOne, quantity: 2 }),
    (error) => error.code === "IDEMPOTENCY_KEY_REUSED",
  );
});

test("insufficient stock is rejected without appending a movement", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-small-receipt", lotId: "lot-small", quantity: 1 }));
  assert.throws(
    () => execute(ledger, install({
      movementId: "movement-too-large-install",
      lotId: "lot-small",
      quantity: 2,
      ownershipCycleId: "ownership-cycle:insufficient",
      parentMovementId: "movement-small-receipt",
    })),
    (error) => error.code === "INSUFFICIENT_STOCK" && error.details.available === 1,
  );
  assert.equal(ledger.movements.length, 1);
  assert.equal(stockQuantityForLot(ledger, "lot-small"), 1);
});

test("unknown cost remains unpriced with no fake zero", () => {
  const result = execute(createInventoryLedger(), receipt({
    movementId: "movement-unpriced-receipt",
    lotId: "lot-unpriced",
    quantity: 3,
    costBasis: unpricedCost("unpriced"),
  }));
  const lot = result.ledger.lots[0];
  const intent = result.result.financeIntents[0];

  assert.equal(lot.costBasis.amountState, "unpriced");
  assert.equal(Object.hasOwn(lot.costBasis, "amountRial"), false);
  assert.equal(Object.hasOwn(intent, "lotTotalAmountRial"), false);
  assert.match(intent.amountPersistenceRequirement, /amount_rial=NULL/);
  assert.equal(result.result.movement.costState, "unpriced");
  assert.deepEqual(result.result.movement.unpricedFollowUp, lot.costBasis.followUp);
  assert.equal(result.result.closeImpactEvidence.evidenceOnly, true);
  assert.equal(result.result.closeImpactEvidence.unresolvedCost, true);
  assert.equal(result.result.closeImpactEvidence.policyOwner, "issue-99");
  assert.equal(Object.hasOwn(result.result.closeImpactEvidence, "blocksClose"), false);
  assert.throws(
    () => execute(createInventoryLedger(), receipt({
      movementId: "movement-fake-zero",
      lotId: "lot-fake-zero",
      quantity: 1,
      costBasis: {
        amountState: "unpriced",
        amount: { amount: 0, inputUnit: "RIAL", currency: "IRR" },
        followUp: { ownerSubjectId: "subject-finance", dueAt: "2026-08-25" },
      },
    })),
    (error) => error.code === "UNPRICED_COST_MUST_NOT_HAVE_AMOUNT",
  );
});

test("legacy stock keeps unresolved provenance and routes to cutover without fabrication", () => {
  const baseReceipt = receipt({
    movementId: "movement-unresolved-legacy",
    lotId: "lot-unresolved-legacy",
    quantity: 4,
    costBasis: unpricedCost("legacy-provenance"),
  });
  const unresolvedCutover = {
    legacyStockReference: "legacy-inventory-row:874",
    reason: "Physical count is proven but the historical source document is not resolved",
    ownerSubjectId: "subject-inventory-cutover",
    dueAt: "2026-08-31T17:00:00+03:30",
  };
  const input = {
    expectedLedgerRevision: 0,
    ...baseReceipt,
    actors: actors.filter((actor) => ["recorder", "performer"].includes(actor.role)),
    provenance: {
      receiptId: "receipt:movement-unresolved-legacy",
      sourceKind: "unresolved_legacy",
      unresolvedCutover,
      evidenceRefs: [
        { kind: "physical_count", reference: "count-sheet:legacy-874" },
      ],
    },
  };
  const applied = applyInventoryMovement(createInventoryLedger(), input);
  const lot = applied.ledger.lots[0];
  const intent = applied.result.financeIntents[0];

  assert.equal(applied.result.stockQuantityForLot, 4);
  assert.equal(lot.provenance.sourceKind, "unresolved_legacy");
  assert.equal(lot.provenanceState, "unresolved");
  assert.deepEqual(lot.unresolvedProvenanceCutover, unresolvedCutover);
  assert.equal(Object.hasOwn(lot.provenance, "supplier"), false);
  assert.equal(Object.hasOwn(lot.provenance, "purchaseId"), false);
  assert.equal(Object.hasOwn(lot, "purchaseEconomicObligationIntentId"), false);
  assert.equal(intent.economicIntentKind, "unresolved_receipt_source_review");
  assert.equal(intent.createsPurchaseExpense, false);
  assert.match(intent.amountPersistenceRequirement, /do not create or link a purchase obligation/);
  assert.equal(applied.result.closeImpactEvidence.unresolvedProvenance, true);
  assert.deepEqual(applied.result.closeImpactEvidence.unresolvedProvenanceCutover, unresolvedCutover);
  assert.throws(
    () => applyInventoryMovement(createInventoryLedger(), {
      ...input,
      provenance: { ...input.provenance, unresolvedCutover: undefined },
    }),
    (error) => error.code === "UNRESOLVED_LEGACY_CUTOVER_REQUIRED",
  );
  assert.throws(
    () => applyInventoryMovement(createInventoryLedger(), {
      ...input,
      provenance: { ...input.provenance, supplier },
    }),
    (error) => error.code === "UNRESOLVED_LEGACY_PROVENANCE_FABRICATION",
  );
  assert.throws(
    () => applyInventoryMovement(createInventoryLedger(), {
      ...input,
      costBasis: confirmedCost("unresolved-legacy-must-not-link"),
    }),
    (error) => error.code === "UNRESOLVED_LEGACY_FINANCE_SOURCE_NOT_ALLOWED",
  );
});

test("correction reverses physical effect without deleting or editing history", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-correction-receipt", lotId: "lot-correction", quantity: 5 }));
  ledger = apply(ledger, install({
    movementId: "movement-correction-install",
    lotId: "lot-correction",
    quantity: 2,
    ownershipCycleId: "ownership-cycle:correction",
    parentMovementId: "movement-correction-receipt",
  }));
  const original = ledger.movements[1];
  const corrected = execute(ledger, {
    movementId: "movement-correction-marker",
    kind: "correction",
    correctsMovementId: "movement-correction-install",
    reason: "Synthetic wrong-cycle posting",
    actors,
    eventTime: eventTime(2),
    command: command("correction", "movement-correction-marker"),
  });
  ledger = corrected.ledger;

  assert.equal(ledger.movements.length, 3);
  assert.strictEqual(ledger.movements[1], original);
  assert.equal(stockQuantityForLot(ledger, "lot-correction"), 5);
  assert.equal(installedQuantityForCycle(ledger, "lot-correction", {
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:correction",
  }), 0);
  assert.deepEqual(corrected.result.financeIntents[0].correctsFinanceIntentIds,
    ["movement-correction-install:finance:cycle-cost-attribution"]);
  assert.equal(corrected.result.financeIntents[0].correctionPersistencePolicy,
    "append_reversal_or_supersession_never_delete");
  assert.equal(corrected.result.movement.lineage.parentMovementId, original.movementId);
  assert.notEqual(corrected.result.movement.requestFingerprint, original.requestFingerprint);
});

test("transfer, supplier return, scrap and salvage preserve lot lineage", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-disposition-receipt", lotId: "lot-disposition", quantity: 10 }));
  ledger = apply(ledger, {
    movementId: "movement-transfer",
    kind: "transfer",
    inventoryLotId: "lot-disposition",
    quantity: 2,
    fromNode: warehouse,
    toNode: custodian,
    lineage: {
      parentMovementId: "movement-disposition-receipt",
      relationKind: "transfer",
      reason: "Synthetic custody transfer",
    },
    actors,
    eventTime: eventTime(1),
    command: command("transfer", "movement-transfer"),
  });
  ledger = apply(ledger, {
    movementId: "movement-supplier-return",
    kind: "supplier_return",
    inventoryLotId: "lot-disposition",
    quantity: 2,
    fromNode: warehouse,
    supplier,
    lineage: {
      parentMovementId: "movement-disposition-receipt",
      relationKind: "supplier_return",
      reason: "Synthetic supplier return",
    },
    actors,
    eventTime: eventTime(2),
    command: command("supplier_return", "movement-supplier-return"),
  });
  for (const [kind, index] of [["scrap", 3], ["salvage", 4]]) {
    ledger = apply(ledger, {
      movementId: `movement-${kind}`,
      kind,
      inventoryLotId: "lot-disposition",
      quantity: 1,
      fromNode: warehouse,
      dispositionId: `disposition:${kind}`,
      lineage: {
        parentMovementId: "movement-disposition-receipt",
        relationKind: kind,
        reason: `Synthetic ${kind}`,
      },
      actors,
      eventTime: eventTime(index),
      command: command(kind, `movement-${kind}`),
    });
  }

  assert.equal(stockQuantityForLot(ledger, "lot-disposition"), 6);
  assert.equal(stockQuantityAtNode(ledger, "lot-disposition", warehouse), 4);
  assert.equal(stockQuantityAtNode(ledger, "lot-disposition", custodian), 2);
  assert.deepEqual(movementsForLot(ledger, "lot-disposition").map((movement) => movement.kind),
    ["receipt", "transfer", "supplier_return", "scrap", "salvage"]);
  assert.deepEqual(ledger.financeIntents.slice(1).map((intent) => intent.intentKind), [
    "supplier_return_finance_review",
    "inventory_disposition_finance_review",
    "inventory_disposition_finance_review",
  ]);
});

test("warranty and rework lineage stays on the Provider service order ownership cycle", () => {
  const providerRef = Object.freeze({
    serviceOrderId: "service-order:warranty",
    providerProfileId: "provider-profile:synthetic",
    vehicleAssetId: "vehicle-asset:shared-vin",
    ownershipCycleId: "ownership-cycle:warranty",
  });
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-warranty-original-receipt", lotId: "lot-warranty-original", quantity: 2 }));
  ledger = apply(ledger, install({
    movementId: "movement-rework-install",
    lotId: "lot-warranty-original",
    quantity: 1,
    ownershipCycleId: "ownership-cycle:warranty",
    parentMovementId: "movement-warranty-original-receipt",
    relationKind: "rework",
    providerServiceOrderRef: providerRef,
  }));
  ledger = apply(ledger, receipt({
    movementId: "movement-warranty-replacement-receipt",
    lotId: "lot-warranty-replacement",
    quantity: 1,
    sourceKind: "warranty_replacement",
    providerServiceOrderRef: providerRef,
    lineage: {
      parentMovementId: "movement-rework-install",
      relationKind: "warranty",
      reason: "Synthetic provider warranty replacement",
    },
    index: 2,
  }));

  const replacement = ledger.movements[2];
  assert.equal(replacement.provenance.sourceKind, "warranty_replacement");
  assert.equal(replacement.lineage.parentMovementId, "movement-rework-install");
  assert.equal(replacement.providerServiceOrderRef.ownershipCycleId, "ownership-cycle:warranty");
  assert.throws(
    () => execute(ledger, install({
      movementId: "movement-warranty-cycle-mismatch",
      lotId: "lot-warranty-replacement",
      quantity: 1,
      ownershipCycleId: "ownership-cycle:different",
      parentMovementId: "movement-warranty-replacement-receipt",
      relationKind: "warranty",
      providerServiceOrderRef: providerRef,
      index: 3,
    })),
    (error) => error.code === "PROVIDER_SERVICE_ORDER_CYCLE_MISMATCH",
  );
});

test("transfer between two locations remains cost-neutral and append-only", () => {
  let ledger = createInventoryLedger();
  ledger = apply(ledger, receipt({ movementId: "movement-location-receipt", lotId: "lot-location", quantity: 4 }));
  const beforeFinanceIntentCount = ledger.financeIntents.length;
  ledger = apply(ledger, {
    movementId: "movement-location-transfer",
    kind: "transfer",
    inventoryLotId: "lot-location",
    quantity: 3,
    fromNode: warehouse,
    toNode: secondaryWarehouse,
    lineage: {
      parentMovementId: "movement-location-receipt",
      relationKind: "transfer",
      reason: "Synthetic location rebalance",
    },
    actors,
    eventTime: eventTime(1),
    command: command("transfer", "movement-location-transfer"),
  });

  assert.equal(stockQuantityAtNode(ledger, "lot-location", warehouse), 1);
  assert.equal(stockQuantityAtNode(ledger, "lot-location", secondaryWarehouse), 3);
  assert.equal(stockQuantityForLot(ledger, "lot-location"), 4);
  assert.equal(ledger.financeIntents.length, beforeFinanceIntentCount);
  const transfer = ledger.movements.at(-1);
  assert.equal(transfer.transferDomain, "inventory_physical_custody");
  assert.equal(ledger.operationalAuditIntents.at(-1).auditBoundary, "inventory_operations");
  assert.equal(ledger.operationalAuditIntents.at(-1).financeAudit, false);
  assert.equal(ledger.financeIntents.some((intent) =>
    intent.intentKind === "bank_internal_transfer" || intent.transferDomain === "bank"), false);
});

test("recorder, performer, custodian, supplier counterparty and payer stay separate role facts", () => {
  const result = execute(createInventoryLedger(), receipt({
    movementId: "movement-actor-boundaries",
    lotId: "lot-actor-boundaries",
    quantity: 1,
    toNode: custodian,
  }));
  const assignments = result.result.operationalAuditIntent.actorRoleAssignments;
  const partyFor = (role) => assignments.find((actor) => actor.role === role)?.partyId;

  assert.equal(partyFor("recorder"), "party-inventory-recorder");
  assert.equal(partyFor("performer"), "party-inventory-performer");
  assert.equal(partyFor("custodian"), "party-custodian");
  assert.equal(partyFor("counterparty"), "party-supplier");
  assert.equal(partyFor("payer"), "party-payer");
  assert.notEqual(partyFor("counterparty"), partyFor("payer"));
  assert.equal(result.result.financeIntents[0].auditBoundary, "finance_core");
  assert.notStrictEqual(result.result.operationalAuditIntent, result.result.financeIntents[0]);
});
