import assert from "node:assert/strict";
import test from "node:test";

import {
  ContractViolation,
  assertCurrentRevision,
  resolveIdempotentReplay,
} from "../src/contracts/party-event-money-time-v1.js";
import {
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
  return { commandType, mutation: "create", idempotencyKey: `${commandType}:${id}` };
}

function updateCommand(commandType, expectedRevision = 1, id = "00000001") {
  return { commandType, mutation: "update", idempotencyKey: `${commandType}:${id}`, expectedRevision };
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
    actors,
    eventTime,
    command: updateCommand("provider.claim.approve"),
    ...overrides,
  });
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

test("responsibility roles must be explicit and are never inferred", () => {
  const incomplete = providerLedAssignments().filter(({ role }) => role !== "service_responsible");
  assert.throws(
    () => serviceOrder("provider_led_invoice_facilitation", incomplete),
    violation("PROVIDER_PARTY_ROLE_REQUIRED"),
  );
  const wrongPrime = parsacarLedAssignments().map((assignment) => assignment.role === "service_responsible"
    ? { ...assignment, party: { partyId: "party-chagini" } }
    : assignment);
  assert.throws(
    () => serviceOrder("parsacar_led_prime_service", wrongPrime),
    violation("PARSACAR_LED_RESPONSIBILITY_MISMATCH"),
  );
});

test("one Party can occupy multiple roles only through explicit assignments", () => {
  const order = serviceOrder("provider_led_invoice_facilitation", providerLedAssignments());
  const chaginiRoles = order.partyAssignments
    .filter(({ party }) => party.partyId === "party-chagini")
    .map(({ role }) => role);
  assert.deepEqual(chaginiRoles, [
    "provider",
    "customer_relationship_owner",
    "service_responsible",
    "performer",
  ]);
  assert.throws(() => serviceOrder("provider_led_invoice_facilitation", [
    ...providerLedAssignments(),
    { role: "provider", party: { partyId: "party-chagini" } },
  ]), violation("PROVIDER_PARTY_ASSIGNMENT_DUPLICATE", 409));
});

test("service orders and lineage are isolated to one ownership cycle", () => {
  const order = serviceOrder("provider_led_invoice_facilitation", providerLedAssignments());
  assert.equal(assertServiceOrderCycle(order, {
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-2",
  }), true);
  assert.throws(() => assertServiceOrderCycle(order, {
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-1",
  }), violation("SERVICE_ORDER_CYCLE_MISMATCH", 409));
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

test("requested and approved amounts are stored intents while paid and outstanding remain projections", () => {
  const claim = approvedClaim();
  assert.equal(claim.requestedAmount.amountRial, 100_000_000);
  assert.equal(claim.approvedAmount.amountRial, 90_000_000);
  assert.equal("paidAmount" in claim, false);
  assert.equal("outstandingAmount" in claim, false);
  assert.throws(() => approvedClaim({ paidAmount: money(10_000_000) }), violation("PROVIDER_CLAIM_SETTLEMENT_PROJECTION_ONLY"));

  const partial = projectProviderClaimSettlement(claim, {
    allocatedAmount: money(40_000_000),
    unallocatedPaymentAmount: money(10_000_000),
  });
  assert.equal(partial.settlementState, "partially_paid");
  assert.equal(partial.paidAmount.amountRial, 40_000_000);
  assert.equal(partial.outstandingAmount.amountRial, 50_000_000);
  assert.equal(partial.unallocatedPaymentAmount.amountRial, 10_000_000);
});

test("an unallocated payment does not settle a provider claim", () => {
  const claim = approvedClaim();
  const projection = projectProviderClaimSettlement(claim, {
    allocatedAmount: money(0),
    unallocatedPaymentAmount: money(50_000_000),
  });
  assert.equal(projection.settlementState, "unpaid");
  assert.equal(projection.paidAmount.amountRial, 0);
  assert.equal(projection.outstandingAmount.amountRial, 90_000_000);

  const session = providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-101",
    providerParty: { partyId: "party-chagini" },
    sources: [{ sourceFactRef: "finance-payment-1", sourceKind: "payment", amount: money(50_000_000) }],
    allocations: [],
    unallocated: [{ sourceFactRef: "finance-payment-1", amount: money(50_000_000) }],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.create"),
  });
  assert.equal(session.allocations.length, 0);
  assert.equal(session.unallocated[0].amount.amountRial, 50_000_000);
});

test("settlement allocation intents require exact explicit residual accounting", () => {
  const session = providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-102",
    providerParty: { partyId: "party-chagini" },
    sources: [{ sourceFactRef: "finance-payment-2", sourceKind: "payment", amount: money(100_000_000) }],
    allocations: [
      { sourceFactRef: "finance-payment-2", providerClaimId: "claim-a", amount: money(40_000_000) },
      { sourceFactRef: "finance-payment-2", providerClaimId: "claim-b", amount: money(50_000_000) },
    ],
    unallocated: [{ sourceFactRef: "finance-payment-2", amount: money(10_000_000) }],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.create", "00000002"),
  });
  assert.equal(session.allocations.length, 2);
  assert.throws(() => providerSettlementSessionIntentContract({
    settlementSessionId: "settlement-session-103",
    providerParty: { partyId: "party-chagini" },
    sources: [{ sourceFactRef: "finance-payment-2", sourceKind: "payment", amount: money(100_000_000) }],
    allocations: [{ sourceFactRef: "finance-payment-2", providerClaimId: "claim-a", amount: money(40_000_000) }],
    unallocated: [],
    actors,
    eventTime,
    command: createCommand("provider.settlement_session.create", "00000003"),
  }), violation("SETTLEMENT_SOURCE_NOT_FULLY_ACCOUNTED", 409));
});

test("unknown completed-work cost becomes an unpriced commitment without fake zero", () => {
  const commitment = openCommitmentIntentContract({
    commitmentIntentId: "commitment-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty: { partyId: "party-chagini" },
    completedWorkRef: "work-completion-101",
    amountState: "unpriced_invoice_pending",
    closeImpact: "block",
    actors,
    eventTime,
    command: createCommand("provider.open_commitment.create"),
  });
  assert.equal(commitment.amountState, "unpriced_invoice_pending");
  assert.equal("amount" in commitment, false);
  assert.throws(() => openCommitmentIntentContract({ ...commitment, amount: money(0) }), violation("UNPRICED_COMMITMENT_AMOUNT_NOT_ALLOWED"));
});

test("correction, rework, and warranty lineage is additive and preserves the original order", () => {
  for (const [index, relationKind] of ["correction", "rework", "warranty"].entries()) {
    const lineage = serviceLineageContract({
      lineageId: `lineage-${relationKind}`,
      relationKind,
      parentServiceOrderRef: serviceOrderRef(),
      childServiceOrderRef: serviceOrderRef({ serviceOrderId: `service-order-child-${relationKind}` }),
      reason: `synthetic ${relationKind} case`,
      actors,
      eventTime,
      command: createCommand("provider.service_lineage.create", `0000000${index + 1}`),
    });
    assert.equal(lineage.parentServiceOrderRef.serviceOrderId, "service-order-101");
    assert.notEqual(lineage.childServiceOrderRef.serviceOrderId, lineage.parentServiceOrderRef.serviceOrderId);
  }
});

test("Money and Time contracts consume canonical Rial/Toman and Asia/Tehran boundaries", () => {
  const claim = approvedClaim({
    requestedAmount: money(10_000_000, "TOMAN"),
    approvedAmount: money(9_000_000, "TOMAN"),
  });
  assert.deepEqual(claim.requestedAmount, { amountRial: 100_000_000, currency: "IRR" });
  assert.deepEqual(claim.eventTime, eventTime);
  assert.throws(() => approvedClaim({ eventTime: { ...eventTime, timezone: "UTC" } }), violation("TIMEZONE_UNSUPPORTED"));
  assert.throws(() => approvedClaim({ requestedAmount: { amount: 100, currency: "USD", inputUnit: "RIAL" } }), violation("MONEY_CURRENCY_UNSUPPORTED"));
});

test("critical provider mutations consume existing revision and idempotency semantics", () => {
  const claim = approvedClaim();
  assert.equal(claim.command.expectedRevision, 1);
  assert.equal(assertCurrentRevision(claim.command.expectedRevision, 1), true);
  assert.throws(() => assertCurrentRevision(claim.command.expectedRevision, 2), violation("STALE_REVISION", 409));

  const previous = { requestFingerprint: "sha256:provider-claim-101", result: { providerClaimId: claim.providerClaimId, revision: 2 } };
  assert.deepEqual(resolveIdempotentReplay(previous, "sha256:provider-claim-101"), {
    state: "replay",
    result: { providerClaimId: claim.providerClaimId, revision: 2 },
  });
  assert.throws(
    () => resolveIdempotentReplay(previous, "sha256:different"),
    violation("IDEMPOTENCY_KEY_REUSED", 409),
  );
});

test("Finance Port is an interface contract and implements no persistence", async () => {
  const calls = [];
  const adapter = Object.fromEntries([
    "recordProviderClaimIntent",
    "recordOpenCommitmentIntent",
    "getClaimAllocationProjection",
    "submitSettlementSessionIntent",
    "getProviderCurrentAccount",
    "getCustomerCollectionState",
  ].map((method) => [method, async (...args) => { calls.push([method, ...args]); return { ok: true }; }]));
  const port = defineProviderFinancePort(adapter);
  await port.getClaimAllocationProjection("provider-claim-101");
  assert.deepEqual(calls, [["getClaimAllocationProjection", "provider-claim-101"]]);
  assert.throws(() => defineProviderFinancePort({}), violation("PROVIDER_FINANCE_PORT_METHOD_REQUIRED", 500));
});

