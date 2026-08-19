import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  ContractViolation,
  assertCurrentRevision,
  resolveIdempotentReplay,
} from "../src/contracts/party-event-money-time-v1.js";
import {
  OPEN_COMMITMENT_AMOUNT_STATES,
  PROVIDER_FINANCE_PARTY_ROLES,
  PROVIDER_FINANCE_PORT_METHODS,
  PROVIDER_SERVICE_MODES,
  assertServiceOrderCycle,
  defineProviderFinancePort,
  externalServiceOrderContract,
  openCommitmentIntentContract,
  projectProviderClaimSettlement,
  providerClaimIntentContract,
  providerProfileContract,
  providerSettlementSessionIntentContract,
  serviceLineageContract,
} from "../src/providers/index.js";

const root = path.resolve(import.meta.dirname, "..");
const finance0034 = fs.readFileSync(
  path.join(root, "drizzle", "0034_finance_core_v2_foundation.sql"),
  "utf8",
);

const eventTime = Object.freeze({
  precision: "instant",
  occurredAt: "2026-08-19T10:30:00+03:30",
  recordedAt: "2026-08-19T10:35:00+03:30",
  timezone: "Asia/Tehran",
});

const actors = Object.freeze([
  { role: "recorder", party: { partyId: "party-parsacar-operator" }, authSubjectId: "subject-operator" },
  { role: "performer", party: { partyId: "party-chagini" } },
]);

function createCommand(commandType, id = "00000001") {
  return { commandType, mutation: "create", idempotencyKey: commandType + ":" + id };
}

function updateCommand(commandType, expectedRevision = 1, id = "00000001") {
  return { commandType, mutation: "update", idempotencyKey: commandType + ":" + id, expectedRevision };
}

function money(amount, inputUnit = "RIAL") {
  return { amount, currency: "IRR", inputUnit };
}

function serviceOrderRef(overrides = {}) {
  return {
    serviceOrderId: "service-order-101",
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-2",
    ...overrides,
  };
}

function providerLedAssignments() {
  return [
    { role: "provider", party: { partyId: "party-chagini" } },
    { role: "customer_relationship_owner", party: { partyId: "party-chagini" } },
    { role: "service_responsible", party: { partyId: "party-chagini" } },
    { role: "performer", party: { partyId: "party-chagini" } },
    { role: "invoice_issuer", party: { partyId: "party-parsacar-company" } },
    { role: "payer", party: { partyId: "party-customer" } },
    { role: "recipient", party: { partyId: "party-parsacar-company" } },
  ];
}

function parsacarLedAssignments() {
  return [
    { role: "provider", party: { partyId: "party-chagini" } },
    { role: "customer_relationship_owner", party: { partyId: "party-parsacar-company" } },
    { role: "service_responsible", party: { partyId: "party-parsacar-company" } },
    { role: "performer", party: { partyId: "party-chagini" } },
    { role: "invoice_issuer", party: { partyId: "party-parsacar-company" } },
  ];
}

function claimFinanceParties() {
  return [
    { role: "current_account_party", party: { partyId: "party-chagini" } },
    { role: "creditor", party: { partyId: "party-chagini" } },
    { role: "provider", party: { partyId: "party-chagini" } },
    { role: "debtor", party: { partyId: "party-parsacar-company" } },
    { role: "payer", party: { partyId: "party-parsacar-company" } },
    { role: "recipient", party: { partyId: "party-chagini" } },
  ];
}

function serviceOrder(mode, partyAssignments, overrides = {}) {
  return externalServiceOrderContract({
    ...serviceOrderRef(),
    providerProfileId: "provider-profile-chagini",
    mode,
    state: "issued",
    partyAssignments,
    actors,
    requestedWork: ["بازدید و تعمیر سیستم تعلیق"],
    eventTime,
    command: createCommand("provider.service_order.create"),
    ...overrides,
  });
}

function approvedClaim(overrides = {}) {
  return providerClaimIntentContract({
    providerClaimId: "provider-claim-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty: { partyId: "party-chagini" },
    approvalState: "approved",
    requestedAmount: money(100_000_000),
    approvedAmount: money(90_000_000),
    financeObligation: {
      obligationId: "finance-provider-claim-101-v2",
      effectType: "correction",
      supersedesObligationId: "finance-provider-claim-101-v1",
      sensitivity: "financial",
      partyAssignments: claimFinanceParties(),
    },
    actors,
    eventTime,
    command: updateCommand("provider.claim.approve"),
    ...overrides,
  });
}

function pendingClaim(overrides = {}) {
  return providerClaimIntentContract({
    providerClaimId: "provider-claim-102",
    serviceOrderRef: serviceOrderRef(),
    providerParty: { partyId: "party-chagini" },
    approvalState: "pending",
    requestedAmount: money(100_000_000),
    financeObligation: {
      obligationId: "finance-provider-claim-102-v1",
      effectType: "recognition",
      sensitivity: "financial",
      partyAssignments: claimFinanceParties(),
    },
    actors,
    eventTime,
    command: createCommand("provider.claim.create"),
    ...overrides,
  });
}

function obligationProjection(claim, overrides = {}) {
  return {
    obligationId: claim.financeObligation.obligationId,
    recordKind: "claim",
    direction: "payable",
    sensitivity: claim.financeObligation.sensitivity,
    allocatedAmount: money(40_000_000),
    outstandingAmount: money(50_000_000),
    effectiveState: "confirmed",
    revision: 2,
    ...overrides,
  };
}

function bankResidual(overrides = {}) {
  return {
    bankFactId: "bank-fact-provider-payment-1",
    direction: "outflow",
    effectiveState: "active",
    sensitivity: "financial",
    revision: 0,
    grossAmount: money(100_000_000),
    allocatedAmount: money(0),
    unallocatedAmount: money(100_000_000),
    expectedUnallocatedAmountAfter: money(100_000_000),
    ...overrides,
  };
}

function allocation(overrides = {}) {
  return {
    allocationIntentId: "allocation-intent-101",
    bankFactId: "bank-fact-provider-payment-1",
    obligationId: "finance-provider-claim-101-v2",
    bankFactDirection: "outflow",
    obligationDirection: "payable",
    sensitivity: "financial",
    effectType: "apply",
    amount: money(40_000_000),
    ...overrides,
  };
}

function violation(code, status = undefined) {
  return (error) => error instanceof ContractViolation
    && error.code === code
    && (status === undefined || error.status === status);
}

test("provider-led and Parsacar-led service modes remain distinct", () => {
  assert.deepEqual(PROVIDER_SERVICE_MODES, [
    "provider_led_invoice_facilitation",
    "parsacar_led_prime_service",
  ]);
  const providerLed = serviceOrder("provider_led_invoice_facilitation", providerLedAssignments());
  const parsacarLed = serviceOrder("parsacar_led_prime_service", parsacarLedAssignments(), {
    serviceOrderId: "service-order-102",
    command: createCommand("provider.service_order.create", "00000002"),
  });
  assert.equal(providerLed.mode, "provider_led_invoice_facilitation");
  assert.equal(parsacarLed.mode, "parsacar_led_prime_service");
});

test("provider profile is a Party contract and never an employee or auth identity", () => {
  assert.deepEqual(providerProfileContract({
    providerProfileId: "provider-profile-chagini",
    party: { partyId: "party-chagini" },
    state: "active",
    serviceCapabilityIds: ["mechanical", "warranty"],
  }), {
    contractVersion: "provider-domain.v1",
    providerProfileId: "provider-profile-chagini",
    party: { partyId: "party-chagini" },
    state: "active",
    serviceCapabilityIds: ["mechanical", "warranty"],
  });
  assert.throws(() => providerProfileContract({
    providerProfileId: "provider-profile-chagini",
    party: { partyId: "party-chagini" },
    state: "active",
    employeeId: "moslem",
  }), violation("PROVIDER_SECURITY_IDENTITY_CONFLATED"));
});

test("responsibility, performer, invoice issuer, payer, and recipient roles are explicit and never inferred", () => {
  const incomplete = providerLedAssignments().filter(({ role }) => role !== "service_responsible");
  assert.throws(
    () => serviceOrder("provider_led_invoice_facilitation", incomplete),
    violation("PROVIDER_PARTY_ROLE_REQUIRED"),
  );
  const order = serviceOrder("provider_led_invoice_facilitation", providerLedAssignments());
  assert.equal(order.partyAssignments.find(({ role }) => role === "invoice_issuer").party.partyId, "party-parsacar-company");
  assert.equal(order.partyAssignments.find(({ role }) => role === "performer").party.partyId, "party-chagini");
  assert.equal(order.partyAssignments.find(({ role }) => role === "payer").party.partyId, "party-customer");
  assert.equal(order.partyAssignments.find(({ role }) => role === "recipient").party.partyId, "party-parsacar-company");
});

test("one Party can occupy multiple provider and Finance roles only through explicit assignments", () => {
  const order = serviceOrder("provider_led_invoice_facilitation", providerLedAssignments());
  assert.deepEqual(
    order.partyAssignments.filter(({ party }) => party.partyId === "party-chagini").map(({ role }) => role),
    ["provider", "customer_relationship_owner", "service_responsible", "performer"],
  );
  const claim = pendingClaim();
  assert.deepEqual(
    claim.financeObligation.partyAssignments
      .filter(({ party }) => party.partyId === "party-chagini")
      .map(({ role }) => role),
    ["current_account_party", "creditor", "provider", "recipient"],
  );
  assert.throws(() => pendingClaim({
    financeObligation: {
      obligationId: "finance-provider-claim-102-v1",
      effectType: "recognition",
      sensitivity: "financial",
      partyAssignments: claimFinanceParties().filter(({ role }) => role !== "creditor"),
    },
  }), violation("PROVIDER_CLAIM_FINANCE_ROLE_SINGLE_REQUIRED"));
});

test("Provider Claim maps exactly to canonical payable Finance claim semantics", () => {
  const claim = approvedClaim();
  assert.equal(claim.financeObligation.recordKind, "claim");
  assert.equal(claim.financeObligation.direction, "payable");
  assert.equal(claim.financeObligation.obligationType, "provider_service_claim");
  assert.equal(claim.financeObligation.recognitionState, "confirmed");
  assert.equal(claim.financeObligation.effectType, "correction");
  assert.equal(claim.financeObligation.supersedesObligationId, "finance-provider-claim-101-v1");
  assert.equal(claim.financeObligation.amount.amountRial, 90_000_000);
  assert.deepEqual(claim.financeObligation.cycleAttribution, {
    ownershipCycleId: "cycle-a-2",
    attributedAmount: { amountRial: 90_000_000, currency: "IRR" },
    attributionState: "linked",
  });
  assert.equal("paidAmount" in claim, false);
  assert.equal("outstandingAmount" in claim, false);
  assert.throws(() => approvedClaim({ paidAmount: money(1) }), violation("PROVIDER_CLAIM_SETTLEMENT_PROJECTION_ONLY"));
  assert.throws(() => approvedClaim({
    financeObligation: {
      obligationId: "finance-provider-claim-101-v1",
      effectType: "recognition",
      sensitivity: "financial",
      partyAssignments: claimFinanceParties(),
    },
  }), violation("PROVIDER_APPROVAL_AMOUNT_CHANGE_REQUIRES_SUPERSESSION", 409));
});

test("service orders, claims, commitments, and lineage are isolated to one ownership cycle", () => {
  const order = serviceOrder("provider_led_invoice_facilitation", providerLedAssignments());
  assert.equal(assertServiceOrderCycle(order, {
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-2",
  }), true);
  assert.throws(() => assertServiceOrderCycle(order, {
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-1",
  }), violation("SERVICE_ORDER_CYCLE_MISMATCH", 409));
  assert.equal(approvedClaim().financeObligation.cycleAttribution.ownershipCycleId, "cycle-a-2");
  assert.throws(() => serviceLineageContract({
    lineageId: "lineage-101",
    relationKind: "rework",
    parentServiceOrderRef: serviceOrderRef(),
    childServiceOrderRef: serviceOrderRef({ serviceOrderId: "service-order-103", ownershipCycleId: "cycle-a-3" }),
    reason: "بازکاری ضمانتی",
    actors,
    eventTime,
    command: createCommand("provider.service_lineage.create"),
  }), violation("SERVICE_LINEAGE_CYCLE_MISMATCH", 409));
});

test("requested and approved are domain facts while paid and outstanding come only from effective Finance allocations", () => {
  const claim = approvedClaim();
  assert.equal(claim.requestedAmount.amountRial, 100_000_000);
  assert.equal(claim.approvedAmount.amountRial, 90_000_000);
  const partial = projectProviderClaimSettlement(claim, obligationProjection(claim));
  assert.equal(partial.settlementState, "partially_paid");
  assert.equal(partial.paidAmount.amountRial, 40_000_000);
  assert.equal(partial.outstandingAmount.amountRial, 50_000_000);
  assert.equal(partial.projectionRevision, 2);
  assert.throws(() => projectProviderClaimSettlement(claim, obligationProjection(claim, {
    outstandingAmount: money(49_000_000),
  })), violation("FINANCE_OBLIGATION_BALANCE_INCONSISTENT", 409));
});

test("an unallocated bank payment does not settle a provider claim", () => {
  const claim = approvedClaim();
  const projection = projectProviderClaimSettlement(claim, obligationProjection(claim, {
    allocatedAmount: money(0),
    outstandingAmount: money(90_000_000),
  }));
  assert.equal(projection.settlementState, "unpaid");

  const session = providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-101",
    providerParty: { partyId: "party-chagini" },
    bankFactResiduals: [bankResidual({
      grossAmount: money(50_000_000),
      allocatedAmount: money(0),
      unallocatedAmount: money(50_000_000),
      expectedUnallocatedAmountAfter: money(50_000_000),
    })],
    allocations: [],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.create"),
  });
  assert.equal(session.allocations.length, 0);
  assert.equal(session.bankFactResiduals[0].expectedUnallocatedAmountAfter.amountRial, 50_000_000);
  assert.equal(session.residualAuthority, "finance_bank_fact_residual_projection");
});

test("allocation intent uses canonical bank_fact_id to obligation_id with explicit residual", () => {
  const session = providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-102",
    providerParty: { partyId: "party-chagini" },
    bankFactResiduals: [bankResidual({ expectedUnallocatedAmountAfter: money(10_000_000) })],
    allocations: [
      allocation(),
      allocation({
        allocationIntentId: "allocation-intent-102",
        obligationId: "finance-provider-claim-202-v1",
        amount: money(50_000_000),
      }),
    ],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.create", "00000002"),
  });
  assert.equal(session.allocations.length, 2);
  assert.equal(session.bankFactResiduals[0].expectedUnallocatedAmountAfter.amountRial, 10_000_000);
  assert.throws(() => providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-103",
    providerParty: { partyId: "party-chagini" },
    bankFactResiduals: [bankResidual({ expectedUnallocatedAmountAfter: money(0) })],
    allocations: [allocation()],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.create", "00000003"),
  }), violation("SETTLEMENT_RESIDUAL_EXPECTATION_MISMATCH", 409));
});

test("allocation reversal is positive and explicitly references the original allocation", () => {
  const session = providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-reversal",
    providerParty: { partyId: "party-chagini" },
    bankFactResiduals: [bankResidual({
      allocatedAmount: money(40_000_000),
      unallocatedAmount: money(60_000_000),
      expectedUnallocatedAmountAfter: money(100_000_000),
    })],
    allocations: [allocation({
      allocationIntentId: "allocation-reversal-intent-101",
      effectType: "reversal",
      reversalOfAllocationId: "finance-allocation-101",
    })],
    actors,
    eventTime,
    command: createCommand("provider.allocation.reverse"),
  });
  assert.equal(session.allocations[0].effectType, "reversal");
  assert.equal(session.allocations[0].amount.amountRial, 40_000_000);
  assert.throws(() => providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-bad-reversal",
    providerParty: { partyId: "party-chagini" },
    bankFactResiduals: [bankResidual()],
    allocations: [allocation({ effectType: "reversal" })],
    actors,
    eventTime,
    command: createCommand("provider.allocation.reverse", "00000002"),
  }), violation("FINANCE_ALLOCATION_REVERSAL_REFERENCE_INVALID"));
});

test("unknown completed-work cost is Finance unpriced/null, never zero", () => {
  const commitment = openCommitmentIntentContract({
    commitmentIntentId: "commitment-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty: { partyId: "party-chagini" },
    completedWorkRef: "work-completion-101",
    amountState: "unpriced",
    sensitivity: "financial",
    followUpOwnerSubjectId: "subject-finance",
    followUpDueAt: "2026-08-26",
    closeImpact: "block",
    actors,
    eventTime,
    command: createCommand("provider.open_commitment.create"),
  });
  assert.deepEqual(OPEN_COMMITMENT_AMOUNT_STATES, ["confirmed", "estimated", "unpriced"]);
  assert.equal(commitment.financeOpenCommitment.amountState, "unpriced");
  assert.equal("amount" in commitment.financeOpenCommitment, false);
  assert.equal("reservedAmount" in commitment.financeOpenCommitment.cycleAttribution, false);
  assert.throws(() => openCommitmentIntentContract({
    ...commitment,
    amount: money(0),
  }), violation("UNPRICED_COMMITMENT_AMOUNT_NOT_ALLOWED"));
});

test("commitment supersession and reversal lineage are mutually exclusive and non-destructive", () => {
  const base = {
    serviceOrderRef: serviceOrderRef(),
    providerParty: { partyId: "party-chagini" },
    completedWorkRef: "work-completion-101",
    amountState: "estimated",
    amount: money(80_000_000),
    sensitivity: "financial",
    followUpOwnerSubjectId: "subject-finance",
    followUpDueAt: "2026-08-26",
    closeImpact: "warning",
    actors,
    eventTime,
  };
  const correction = openCommitmentIntentContract({
    ...base,
    commitmentIntentId: "commitment-102",
    supersedesCommitmentId: "commitment-101",
    command: createCommand("provider.open_commitment.supersede"),
  });
  assert.equal(correction.financeOpenCommitment.lineageKind, "supersession");
  assert.equal(correction.financeOpenCommitment.supersedesCommitmentId, "commitment-101");
  const reversal = openCommitmentIntentContract({
    ...base,
    commitmentIntentId: "commitment-103",
    reversalOfCommitmentId: "commitment-102",
    command: createCommand("provider.open_commitment.reverse"),
  });
  assert.equal(reversal.financeOpenCommitment.lineageKind, "reversal");
  assert.throws(() => openCommitmentIntentContract({
    ...base,
    commitmentIntentId: "commitment-104",
    supersedesCommitmentId: "commitment-101",
    reversalOfCommitmentId: "commitment-102",
    command: createCommand("provider.open_commitment.invalid"),
  }), violation("COMMITMENT_LINEAGE_CONFLICT"));
});

test("correction, rework, and warranty preserve service history and imply no Finance mutation", () => {
  for (const [index, relationKind] of ["correction", "rework", "warranty"].entries()) {
    const lineage = serviceLineageContract({
      lineageId: "lineage-" + relationKind,
      relationKind,
      parentServiceOrderRef: serviceOrderRef(),
      childServiceOrderRef: serviceOrderRef({ serviceOrderId: "service-order-child-" + relationKind }),
      reason: "synthetic " + relationKind + " case",
      actors,
      eventTime,
      command: createCommand("provider.service_lineage.create", "0000000" + (index + 1)),
    });
    assert.notEqual(lineage.childServiceOrderRef.serviceOrderId, lineage.parentServiceOrderRef.serviceOrderId);
    assert.equal(lineage.financeEffect, "none_without_explicit_finance_lineage");
  }
});

test("Manager-Private is an isolation boundary for obligations, allocations, and projections", () => {
  const privateClaim = approvedClaim({
    financeObligation: {
      obligationId: "finance-provider-private-v2",
      effectType: "correction",
      supersedesObligationId: "finance-provider-private-v1",
      sensitivity: "manager_private",
      partyAssignments: claimFinanceParties(),
    },
  });
  assert.throws(() => projectProviderClaimSettlement(privateClaim, obligationProjection(privateClaim, {
    sensitivity: "financial",
  })), violation("FINANCE_PROJECTION_PRIVACY_MISMATCH", 403));
  assert.throws(() => providerSettlementSessionIntentContract({
    settlementSessionId: "private-boundary-mismatch",
    providerParty: { partyId: "party-chagini" },
    bankFactResiduals: [bankResidual({ sensitivity: "manager_private", expectedUnallocatedAmountAfter: money(60_000_000) })],
    allocations: [allocation({ sensitivity: "financial" })],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.private"),
  }), violation("FINANCE_ALLOCATION_PRIVACY_MISMATCH", 403));
});

test("Money and Time consume canonical Rial/Toman and Asia/Tehran boundaries", () => {
  const claim = approvedClaim({
    requestedAmount: money(10_000_000, "TOMAN"),
    approvedAmount: money(9_000_000, "TOMAN"),
  });
  assert.deepEqual(claim.requestedAmount, { amountRial: 100_000_000, currency: "IRR" });
  assert.deepEqual(claim.eventTime, eventTime);
  assert.throws(() => approvedClaim({ eventTime: { ...eventTime, timezone: "UTC" } }), violation("TIMEZONE_UNSUPPORTED"));
  assert.throws(() => approvedClaim({
    requestedAmount: { amount: 100, currency: "USD", inputUnit: "RIAL" },
  }), violation("MONEY_CURRENCY_UNSUPPORTED"));
});

test("critical provider mutations consume existing revision and idempotency semantics", () => {
  const claim = approvedClaim();
  assert.equal(claim.command.expectedRevision, 1);
  assert.equal(assertCurrentRevision(claim.command.expectedRevision, 1), true);
  assert.throws(() => assertCurrentRevision(claim.command.expectedRevision, 2), violation("STALE_REVISION", 409));

  const previous = {
    requestFingerprint: "sha256:provider-claim-101",
    result: { providerClaimId: claim.providerClaimId, revision: 2 },
  };
  assert.deepEqual(resolveIdempotentReplay(previous, "sha256:provider-claim-101"), {
    state: "replay",
    result: { providerClaimId: claim.providerClaimId, revision: 2 },
  });
  assert.throws(
    () => resolveIdempotentReplay(previous, "sha256:different"),
    violation("IDEMPOTENCY_KEY_REUSED", 409),
  );
});

test("Provider Finance Port exposes Finance-owned persistence/projections and no editable balance or bank reconciliation", async () => {
  const calls = [];
  const adapter = Object.fromEntries(PROVIDER_FINANCE_PORT_METHODS.map((method) => [
    method,
    async (...args) => {
      calls.push([method, ...args]);
      return { ok: true };
    },
  ]));
  const port = defineProviderFinancePort(adapter);
  await port.getObligationBalanceProjection("finance-provider-claim-101-v2");
  assert.deepEqual(calls, [["getObligationBalanceProjection", "finance-provider-claim-101-v2"]]);
  for (const forbidden of [
    "setProviderBalance",
    "updateProviderCurrentAccount",
    "reconcileBankFact",
    "createProviderFinanceRecord",
  ]) {
    assert.equal(forbidden in port, false);
  }
  assert.throws(() => defineProviderFinancePort({}), violation("PROVIDER_FINANCE_PORT_METHOD_REQUIRED", 500));
});

test("Provider vocabulary is pinned to the actual merged Finance 0034 model", () => {
  assert.deepEqual(OPEN_COMMITMENT_AMOUNT_STATES, ["confirmed", "estimated", "unpriced"]);
  assert.deepEqual(PROVIDER_FINANCE_PARTY_ROLES, [
    "current_account_party",
    "debtor",
    "creditor",
    "payer",
    "recipient",
    "beneficiary",
    "provider",
  ]);
  for (const fragment of [
    "record_kind` IN ('obligation','claim')",
    "direction` IN ('receivable','payable')",
    "amount_state` IN ('confirmed','estimated','unpriced')",
    "finance_obligation_balances_v2",
    "finance_bank_fact_residuals_v2",
    "ownership_cycle_id",
    "manager_private",
    "supersedes_obligation_id",
    "reversal_of_allocation_id",
  ]) {
    assert.ok(finance0034.includes(fragment), "0034 mapping drift: " + fragment);
  }
});
