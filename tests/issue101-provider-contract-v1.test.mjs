import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { ContractViolation, assertCurrentRevision, resolveIdempotentReplay } from "../src/contracts/party-event-money-time-v1.js";
import {
  FINANCE_ACCESS_SCOPES,
  OPEN_COMMITMENT_AMOUNT_STATES,
  PROVIDER_CLAIM_SOURCE_TYPES,
  PROVIDER_FINANCE_PORT_METHODS,
  PROVIDER_SERVICE_MODES,
  assertServiceOrderCycle,
  defineProviderFinancePort,
  externalServiceOrderContract,
  openCommitmentIntentContract,
  projectProviderClaimSettlement,
  providerAllocationIntentIdentity,
  providerClaimIntentContract,
  providerProfileContract,
  providerSettlementSessionIdentity,
  providerSettlementSessionIntentContract,
  serviceLineageContract,
} from "../src/providers/index.js";

const root = path.resolve(import.meta.dirname, "..");
const finance0034 = fs.readFileSync(path.join(root, "drizzle", "0034_finance_core_v2_foundation.sql"), "utf8");
const eventTime = Object.freeze({
  precision: "instant",
  occurredAt: "2026-08-19T10:30:00+03:30",
  recordedAt: "2026-08-19T10:35:00+03:30",
  timezone: "Asia/Tehran",
});
const providerParty = Object.freeze({ partyId: "party-chagini" });
const providerRef = Object.freeze({ providerProfileId: "provider-profile-chagini", providerParty });
const proposer = Object.freeze({
  party: { partyId: "party-parsacar-proposer" },
  authSubjectId: "subject-proposer",
});
const actors = Object.freeze([
  { role: "recorder", party: { partyId: "party-parsacar-recorder" }, authSubjectId: "subject-recorder" },
  { role: "approver", party: { partyId: "party-parsacar-approver" }, authSubjectId: "subject-approver" },
  { role: "performer", party: providerParty },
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
    providerRef,
    ...overrides,
  };
}
function providerLedAssignments() {
  return [
    { role: "provider", party: providerParty },
    { role: "customer_relationship_owner", party: providerParty },
    { role: "service_responsible", party: providerParty },
    { role: "performer", party: providerParty },
    { role: "invoice_issuer", party: { partyId: "party-parsacar-company" } },
    { role: "payer", party: { partyId: "party-customer" } },
    { role: "recipient", party: { partyId: "party-parsacar-company" } },
  ];
}
function parsacarLedAssignments() {
  return [
    { role: "provider", party: providerParty },
    { role: "customer_relationship_owner", party: { partyId: "party-parsacar-company" } },
    { role: "service_responsible", party: { partyId: "party-parsacar-company" } },
    { role: "performer", party: providerParty },
    { role: "invoice_issuer", party: { partyId: "party-parsacar-company" } },
  ];
}
function claimFinanceParties() {
  return [
    { role: "current_account_party", party: providerParty },
    { role: "creditor", party: providerParty },
    { role: "provider", party: providerParty },
    { role: "debtor", party: { partyId: "party-parsacar-company" } },
    { role: "payer", party: { partyId: "party-parsacar-company" } },
    { role: "recipient", party: providerParty },
  ];
}
function components({ approvedLabor, approvedParts } = {}) {
  return [
    {
      componentId: "labor-1",
      componentKind: "labor",
      requestedAmount: money(60_000_000),
      ...(approvedLabor == null ? {} : { approvedAmount: money(approvedLabor) }),
    },
    {
      componentId: "parts-1",
      componentKind: "parts",
      requestedAmount: money(40_000_000),
      ...(approvedParts == null ? {} : { approvedAmount: money(approvedParts) }),
      inventoryCostLinkId: "inventory-cost-link-101",
    },
  ];
}
function claimSourceLineage(overrides = {}) {
  return {
    providerClaimId: "provider-claim-101",
    sourceType: "provider_invoice",
    sourceReference: "provider-invoice-101",
    sourceHash: "synthetic-provider-invoice-101-hash",
    evidence: [{
      evidenceId: "claim-evidence-101",
      evidenceKind: "provider_invoice",
      sourceReference: "provider-invoice-101",
    }],
    ...overrides,
  };
}
function serviceOrder(mode = "provider_led_invoice_facilitation", overrides = {}) {
  return externalServiceOrderContract({
    ...serviceOrderRef(),
    mode,
    state: "issued",
    partyAssignments: mode === "provider_led_invoice_facilitation"
      ? providerLedAssignments()
      : parsacarLedAssignments(),
    actors,
    proposer,
    requestedWork: ["synthetic suspension inspection"],
    eventTime,
    command: createCommand("provider.service_order.create"),
    ...overrides,
  });
}
function pendingClaim(overrides = {}) {
  return providerClaimIntentContract({
    providerClaimId: "provider-claim-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty,
    approvalState: "pending",
    requestedAmount: money(100_000_000),
    components: components(),
    actors,
    proposer,
    eventTime,
    command: createCommand("provider.claim.create"),
    ...overrides,
  });
}
function approvedClaim(overrides = {}) {
  return providerClaimIntentContract({
    providerClaimId: "provider-claim-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty,
    previousApprovalState: "pending",
    approvalState: "approved",
    requestedAmount: money(100_000_000),
    approvedAmount: money(90_000_000),
    components: components({ approvedLabor: 50_000_000, approvedParts: 40_000_000 }),
    claimSourceLineage: claimSourceLineage(),
    financeObligation: {
      obligationId: "finance-provider-claim-101-v1",
      effectType: "recognition",
      sensitivity: "financial",
      partyAssignments: claimFinanceParties(),
    },
    actors,
    proposer,
    eventTime,
    command: updateCommand("provider.claim.approve"),
    ...overrides,
  });
}
function correctedClaim(overrides = {}) {
  return providerClaimIntentContract({
    providerClaimId: "provider-claim-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty,
    previousApprovalState: "approved",
    previousApprovedAmount: money(90_000_000),
    approvalState: "approved",
    requestedAmount: money(100_000_000),
    approvedAmount: money(80_000_000),
    components: components({ approvedLabor: 40_000_000, approvedParts: 40_000_000 }),
    claimSourceLineage: claimSourceLineage({
      sourceReference: "provider-invoice-101-correction",
      sourceHash: "synthetic-provider-invoice-101-correction-hash",
      evidence: [{
        evidenceId: "claim-evidence-101-correction",
        evidenceKind: "provider_invoice",
        sourceReference: "provider-invoice-101-correction",
      }],
    }),
    financeObligation: {
      obligationId: "finance-provider-claim-101-v2",
      effectType: "correction",
      supersedesObligationId: "finance-provider-claim-101-v1",
      correctionReason: "approved amount corrected to the reviewed provider invoice",
      correctionSource: {
        sourceType: "provider_invoice",
        sourceReference: "provider-invoice-101-correction",
        sourceHash: "synthetic-provider-invoice-101-correction-hash",
      },
      correctionEvidence: [{
        evidenceId: "correction-evidence-101",
        evidenceKind: "provider_invoice",
        sourceReference: "provider-invoice-101-correction",
      }],
      sensitivity: "financial",
      partyAssignments: claimFinanceParties(),
    },
    actors,
    proposer,
    eventTime,
    command: updateCommand("provider.claim.correct", 2),
    ...overrides,
  });
}
function obligationProjection(claim, overrides = {}) {
  return {
    obligationId: claim.financeObligation.obligationId,
    recordKind: "claim",
    direction: "payable",
    sensitivity: claim.financeObligation.sensitivity,
    access: { scope: "general_finance" },
    allocatedAmount: money(40_000_000),
    outstandingAmount: money(claim.approvedAmount.amountRial - 40_000_000),
    effectiveState: "confirmed",
    revision: 2,
    ...overrides,
  };
}
function settlementInput(overrides = {}) {
  return {
    providerRef,
    providerParty,
    sensitivity: "financial",
    claimTargets: [{
      providerClaimId: "provider-claim-101",
      approvalState: "approved",
      obligationId: "finance-provider-claim-101-v1",
      serviceOrderRef: serviceOrderRef(),
      sensitivity: "financial",
    }],
    residualExpectations: [{
      bankFactId: "bank-fact-provider-payment-1",
      expectedRevision: 3,
      expectedUnallocatedAmountBefore: money(100_000_000),
      expectedUnallocatedAmountAfter: money(60_000_000),
    }],
    allocations: [{
      allocationLineKey: "claim-101-line-1",
      providerClaimId: "provider-claim-101",
      bankFactId: "bank-fact-provider-payment-1",
      obligationId: "finance-provider-claim-101-v1",
      bankFactDirection: "outflow",
      obligationDirection: "payable",
      sensitivity: "financial",
      effectType: "apply",
      amount: money(40_000_000),
    }],
    actors,
    proposer,
    eventTime,
    command: createCommand("provider.settlement.create"),
    ...overrides,
  };
}
function financeResidualContext(overrides = {}) {
  return {
    source: "finance_bank_fact_residuals_v2",
    snapshotId: "finance-snapshot-101",
    access: { scope: "general_finance" },
    currentResiduals: [{
      bankFactId: "bank-fact-provider-payment-1",
      direction: "outflow",
      effectType: "posting",
      effectiveState: "active",
      sensitivity: "financial",
      revision: 3,
      grossAmount: money(100_000_000),
      allocatedAmount: money(0),
      unallocatedAmount: money(100_000_000),
    }],
    ...overrides,
  };
}
function commitmentInput(overrides = {}) {
  return {
    commitmentIntentId: "commitment-101",
    serviceOrderRef: serviceOrderRef(),
    providerParty,
    completedWorkRef: "work-completion-101",
    amountState: "unpriced",
    sensitivity: "financial",
    evidence: [{
      evidenceId: "evidence-101",
      evidenceKind: "work_completion",
      sourceReference: "provider-work-completion-101",
    }],
    followUpOwnerSubjectId: "subject-finance",
    followUpDueAt: "2026-08-26",
    actors,
    proposer,
    eventTime,
    command: createCommand("provider.open_commitment.create"),
    ...overrides,
  };
}
function violation(code, status = undefined) {
  return (error) => error instanceof ContractViolation
    && error.code === code
    && (status === undefined || error.status === status);
}

test("provider-led and Parsacar-led modes remain distinguishable with no role inference", () => {
  assert.deepEqual(PROVIDER_SERVICE_MODES, ["provider_led_invoice_facilitation", "parsacar_led_prime_service"]);
  assert.equal(serviceOrder().mode, "provider_led_invoice_facilitation");
  assert.equal(serviceOrder("parsacar_led_prime_service").mode, "parsacar_led_prime_service");
  assert.throws(() => serviceOrder("provider_led_invoice_facilitation", {
    partyAssignments: providerLedAssignments().filter(({ role }) => role !== "service_responsible"),
  }), violation("PROVIDER_PARTY_ROLE_REQUIRED"));
});

test("Provider Profile is a Party, never an Employee/Auth Subject", () => {
  const profile = providerProfileContract({
    providerProfileId: "provider-profile-chagini",
    party: providerParty,
    state: "active",
    serviceCapabilityIds: ["mechanical", "warranty"],
  });
  assert.deepEqual(profile.providerRef, providerRef);
  assert.throws(() => providerProfileContract({
    providerProfileId: "provider-profile-chagini",
    party: providerParty,
    state: "active",
    employeeId: "employee-chagini",
  }), violation("PROVIDER_SECURITY_IDENTITY_CONFLATED"));
});

test("one Party may hold multiple roles only through explicit assignments", () => {
  const order = serviceOrder();
  assert.deepEqual(
    order.partyAssignments.filter(({ party }) => party.partyId === providerParty.partyId).map(({ role }) => role),
    ["provider", "customer_relationship_owner", "service_responsible", "performer"],
  );
  assert.equal(order.partyAssignments.find(({ role }) => role === "invoice_issuer").party.partyId, "party-parsacar-company");
  assert.equal(order.partyAssignments.find(({ role }) => role === "payer").party.partyId, "party-customer");
});

test("profile/order/claim/session cross-validate the exact Provider Party", () => {
  assert.throws(() => serviceOrder("provider_led_invoice_facilitation", {
    providerRef: { ...providerRef, providerParty: { partyId: "party-other" } },
  }), violation("SERVICE_ORDER_PROVIDER_PROFILE_MISMATCH", 409));
  assert.throws(() => pendingClaim({ providerParty: { partyId: "party-other" } }),
    violation("PROVIDER_CLAIM_SERVICE_ORDER_PROVIDER_MISMATCH", 409));
  assert.throws(() => providerSettlementSessionIntentContract(settlementInput({
    providerParty: { partyId: "party-other" },
  }), financeResidualContext()), violation("SETTLEMENT_PROVIDER_PROFILE_MISMATCH", 409));
  const badTargets = settlementInput().claimTargets.map((target) => ({
    ...target,
    serviceOrderRef: serviceOrderRef({ providerRef: { ...providerRef, providerProfileId: "provider-other" } }),
  }));
  assert.throws(() => providerSettlementSessionIntentContract(
    settlementInput({ claimTargets: badTargets }),
    financeResidualContext(),
  ), violation("SETTLEMENT_CLAIM_PROVIDER_PROFILE_MISMATCH", 409));
});

test("recorder, proposer, and approver Actors cannot be inferred from Provider Party", () => {
  assert.throws(() => approvedClaim({ proposer: { party: providerParty } }),
    violation("PROVIDER_GOVERNANCE_ACTOR_CONFLATED", 409));
  assert.throws(() => approvedClaim({
    actors: actors.map((actor) => actor.role === "approver" ? { ...actor, party: providerParty } : actor),
  }), violation("PROVIDER_GOVERNANCE_ACTOR_CONFLATED", 409));
  assert.throws(() => pendingClaim({
    actors: actors.map((actor) => actor.role === "recorder" ? { ...actor, party: providerParty } : actor),
  }), violation("PROVIDER_GOVERNANCE_ACTOR_CONFLATED", 409));
});

test("ownership-cycle isolation applies to orders, claims, and service lineage", () => {
  assert.equal(assertServiceOrderCycle(serviceOrder(), {
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-2",
  }), true);
  assert.throws(() => assertServiceOrderCycle(serviceOrder(), {
    vehicleAssetId: "vehicle-asset-a",
    ownershipCycleId: "cycle-a-1",
  }), violation("SERVICE_ORDER_CYCLE_MISMATCH", 409));
  assert.equal(approvedClaim().financeObligation.cycleAttribution.ownershipCycleId, "cycle-a-2");
  assert.throws(() => serviceLineageContract({
    lineageId: "lineage-cycle-conflict",
    relationKind: "rework",
    parentServiceOrderRef: serviceOrderRef(),
    childServiceOrderRef: serviceOrderRef({ serviceOrderId: "service-order-102", ownershipCycleId: "cycle-a-3" }),
    reason: "synthetic rework",
    actors,
    eventTime,
    command: createCommand("provider.lineage.create"),
  }), violation("SERVICE_LINEAGE_CYCLE_MISMATCH", 409));
});

test("pending and rejected claims create no effective Finance obligation", () => {
  const pending = pendingClaim();
  const rejected = pendingClaim({ providerClaimId: "provider-claim-rejected", approvalState: "rejected" });
  assert.equal("financeObligation" in pending, false);
  assert.equal("financeObligation" in rejected, false);
  assert.equal(pending.financeDisposition, "no_effective_obligation_until_approved");
  assert.equal(projectProviderClaimSettlement(pending).settlementState, "approval_pending");
  assert.equal(projectProviderClaimSettlement(rejected).settlementState, "rejected");
  assert.throws(() => pendingClaim({ financeObligation: approvedClaim().financeObligation }),
    violation("UNAPPROVED_CLAIM_FINANCE_OBLIGATION_FORBIDDEN", 409));
  assert.throws(() => projectProviderClaimSettlement(pending, {}),
    violation("UNAPPROVED_CLAIM_FINANCE_PROJECTION_FORBIDDEN", 409));
});

test("first approval is recognition; later approved records require correction/supersession", () => {
  const initial = approvedClaim();
  assert.equal(initial.financeObligation.effectType, "recognition");
  assert.equal(initial.financeObligation.recognitionState, "confirmed");
  const correction = correctedClaim();
  assert.equal(correction.financeObligation.effectType, "correction");
  assert.equal(correction.financeObligation.supersedesObligationId, "finance-provider-claim-101-v1");
  assert.equal(correction.previousApprovedAmount.amountRial, 90_000_000);
  assert.throws(() => correctedClaim({
    financeObligation: {
      obligationId: "finance-provider-claim-101-v2",
      effectType: "recognition",
      sensitivity: "financial",
      partyAssignments: claimFinanceParties(),
    },
  }), violation("PROVIDER_APPROVAL_AMOUNT_CHANGE_REQUIRES_SUPERSESSION", 409));
  assert.throws(() => correctedClaim({ previousApprovedAmount: undefined }),
    violation("PREVIOUS_APPROVED_AMOUNT_REQUIRED"));
});

test("approved and partially-approved claims carry explicit claim/invoice/evidence source lineage", () => {
  assert.deepEqual(PROVIDER_CLAIM_SOURCE_TYPES, ["provider_claim", "provider_invoice", "provider_evidence"]);
  for (const approvalState of ["approved", "partially_approved"]) {
    const claim = approvedClaim({ approvalState });
    assert.equal(claim.claimSourceLineage.providerClaimId, claim.providerClaimId);
    assert.equal(claim.claimSourceLineage.sourceType, "provider_invoice");
    assert.equal(claim.claimSourceLineage.sourceReference, "provider-invoice-101");
    assert.equal(claim.claimSourceLineage.evidence[0].evidenceId, "claim-evidence-101");
    assert.equal(claim.financeObligation.sourceReference, "provider-invoice-101");
    assert.equal(claim.financeObligation.claimSourceLineage, claim.claimSourceLineage);
  }
  assert.throws(() => approvedClaim({ claimSourceLineage: undefined }),
    violation("PROVIDER_CLAIM_SOURCE_LINEAGE_REQUIRED"));
  assert.throws(() => approvedClaim({
    claimSourceLineage: claimSourceLineage({ providerClaimId: "provider-claim-other" }),
  }), violation("PROVIDER_CLAIM_SOURCE_ID_MISMATCH", 409));
  assert.throws(() => approvedClaim({
    claimSourceLineage: claimSourceLineage({ evidence: [] }),
  }), violation("PROVIDER_EVIDENCE_REQUIRED"));
});

test("approved correction requires reason, correction source/evidence, supersession, and previous amount", () => {
  const correction = correctedClaim();
  assert.equal(correction.financeObligation.correctionReason,
    "approved amount corrected to the reviewed provider invoice");
  assert.equal(correction.financeObligation.correctionSource.sourceReference,
    "provider-invoice-101-correction");
  assert.equal(correction.financeObligation.correctionEvidence[0].evidenceId,
    "correction-evidence-101");
  assert.equal(correction.financeObligation.supersedesObligationId,
    "finance-provider-claim-101-v1");
  assert.equal(correction.previousApprovedAmount.amountRial, 90_000_000);
  assert.throws(() => correctedClaim({
    financeObligation: { ...correctedClaim().financeObligation, correctionReason: undefined },
  }), violation("PROVIDER_CORRECTION_REASON_REQUIRED"));
  assert.throws(() => correctedClaim({
    financeObligation: { ...correctedClaim().financeObligation, correctionSource: undefined },
  }), violation("PROVIDER_CORRECTION_SOURCE_REQUIRED"));
  assert.throws(() => correctedClaim({
    financeObligation: { ...correctedClaim().financeObligation, correctionEvidence: undefined },
  }), violation("PROVIDER_CORRECTION_EVIDENCE_REQUIRED"));
});

test("mixed labor/parts claims expose Inventory-safe cost recognition split", () => {
  const breakdown = approvedClaim().financeObligation.componentCostBreakdown;
  assert.deepEqual(breakdown.map(({ componentKind, costRecognition }) => [componentKind, costRecognition]), [
    ["labor", "provider_service_expense"],
    ["parts", "inventory_cost_reference_only"],
  ]);
  assert.equal(breakdown[1].inventoryCostLinkId, "inventory-cost-link-101");
  assert.throws(() => approvedClaim({
    components: components({ approvedLabor: 50_000_000, approvedParts: 40_000_000 })
      .map((item) => item.componentKind === "parts" ? { ...item, inventoryCostLinkId: undefined } : item),
  }), violation("PARTS_COMPONENT_INVENTORY_LINK_REQUIRED"));
  assert.throws(() => approvedClaim({
    components: components({ approvedLabor: 49_000_000, approvedParts: 40_000_000 }),
  }), violation("CLAIM_COMPONENT_APPROVED_TOTAL_MISMATCH", 409));
});

test("multi-job and multi-cycle Provider Claims are explicitly unsupported in V1", () => {
  for (const field of ["serviceOrderRefs", "ownershipCycleIds", "cycleAttributions", "jobRefs"]) {
    assert.throws(() => pendingClaim({ [field]: ["synthetic-second-scope"] }),
      violation("MULTI_JOB_CLAIM_UNSUPPORTED"));
  }
  assert.equal(approvedClaim().scopePolicy, "single_service_order_single_ownership_cycle");
});

test("paid/outstanding/current account remain Finance projections only", () => {
  const claim = approvedClaim();
  assert.equal("paidAmount" in claim, false);
  assert.equal("outstandingAmount" in claim, false);
  const projection = projectProviderClaimSettlement(claim, obligationProjection(claim));
  assert.equal(projection.paidAmount.amountRial, 40_000_000);
  assert.equal(projection.outstandingAmount.amountRial, 50_000_000);
  assert.throws(() => approvedClaim({ balance: money(1) }),
    violation("PROVIDER_CLAIM_SETTLEMENT_PROJECTION_ONLY"));
  assert.throws(() => projectProviderClaimSettlement(claim, obligationProjection(claim, {
    outstandingAmount: money(49_000_000),
  })), violation("FINANCE_OBLIGATION_BALANCE_INCONSISTENT", 409));
});

test("unallocated payment does not settle a claim", () => {
  const claim = approvedClaim();
  const projection = projectProviderClaimSettlement(claim, obligationProjection(claim, {
    allocatedAmount: money(0),
    outstandingAmount: money(90_000_000),
  }));
  assert.equal(projection.settlementState, "unpaid");
  const noAllocation = settlementInput({
    allocations: [],
    residualExpectations: [{
      bankFactId: "bank-fact-provider-payment-1",
      expectedRevision: 3,
      expectedUnallocatedAmountBefore: money(100_000_000),
      expectedUnallocatedAmountAfter: money(100_000_000),
    }],
  });
  assert.equal(providerSettlementSessionIntentContract(noAllocation, financeResidualContext()).allocations.length, 0);
});

test("settlement validates CURRENT Finance residual/revision, never caller gross", () => {
  const session = providerSettlementSessionIntentContract(settlementInput(), financeResidualContext());
  assert.equal(session.financeSnapshotId, "finance-snapshot-101");
  assert.equal(session.applyPrecondition, "finance_must_recheck_current_residual_and_revision");
  assert.throws(() => providerSettlementSessionIntentContract(
    settlementInput({ grossAmount: money(100_000_000) }),
    financeResidualContext(),
  ), violation("CALLER_FINANCE_RESIDUAL_TRUTH_FORBIDDEN"));
  assert.throws(() => providerSettlementSessionIntentContract(settlementInput(), financeResidualContext({
    currentResiduals: [{ ...financeResidualContext().currentResiduals[0], revision: 4 }],
  })), violation("STALE_FINANCE_RESIDUAL", 409));
  assert.throws(() => providerSettlementSessionIntentContract(settlementInput()),
    violation("CURRENT_FINANCE_RESIDUAL_CONTEXT_REQUIRED", 409));
});

test("settlement/allocation identities are deterministic and retries replay create", () => {
  const first = providerSettlementSessionIntentContract(settlementInput(), financeResidualContext());
  const replay = providerSettlementSessionIntentContract(settlementInput(), financeResidualContext());
  assert.equal(first.settlementSessionId, replay.settlementSessionId);
  assert.equal(first.allocations[0].allocationIntentId, replay.allocations[0].allocationIntentId);
  assert.equal(first.settlementSessionId, providerSettlementSessionIdentity({
    providerPartyId: providerParty.partyId,
    idempotencyKey: settlementInput().command.idempotencyKey,
  }));
  assert.equal(first.allocations[0].allocationIntentId, providerAllocationIntentIdentity({
    settlementSessionId: first.settlementSessionId,
    allocationLineKey: "claim-101-line-1",
  }));
  assert.deepEqual(resolveIdempotentReplay({ requestFingerprint: "fp-101", result: first }, "fp-101"), {
    state: "replay",
    result: first,
  });
  assert.throws(() => providerSettlementSessionIntentContract(
    settlementInput({ settlementSessionId: "caller-generated" }),
    financeResidualContext(),
  ), violation("SETTLEMENT_SESSION_ID_NON_DETERMINISTIC", 409));
});

test("settlement rejects unapproved claim targets", () => {
  const claimTargets = settlementInput().claimTargets.map((target) => ({ ...target, approvalState: "pending" }));
  assert.throws(() => providerSettlementSessionIntentContract(
    settlementInput({ claimTargets }),
    financeResidualContext(),
  ), violation("SETTLEMENT_UNAPPROVED_CLAIM_FORBIDDEN"));
});

test("offsets, credits, and non-bank sources are unsupported; no Bank Fact is fabricated", () => {
  for (const [field, value] of [["sourceKind", "provider_credit"], ["offsets", [{}]], ["credits", [{}]]]) {
    assert.throws(() => providerSettlementSessionIntentContract(
      settlementInput({ [field]: value }),
      financeResidualContext(),
    ), violation("PROVIDER_NON_BANK_SETTLEMENT_UNSUPPORTED"));
  }
  assert.throws(() => providerSettlementSessionIntentContract(settlementInput(), financeResidualContext({
    currentResiduals: [{ ...financeResidualContext().currentResiduals[0], effectType: "credit" }],
  })), violation("PROVIDER_BANK_FACT_EFFECT_UNSUPPORTED"));
});

test("allocation reversal is positive, lineage-linked, and residual-safe", () => {
  const input = settlementInput({
    residualExpectations: [{
      bankFactId: "bank-fact-provider-payment-1",
      expectedRevision: 3,
      expectedUnallocatedAmountBefore: money(60_000_000),
      expectedUnallocatedAmountAfter: money(100_000_000),
    }],
    allocations: [{
      ...settlementInput().allocations[0],
      effectType: "reversal",
      reversalOfAllocationId: "finance-allocation-101",
    }],
  });
  const context = financeResidualContext({
    currentResiduals: [{
      ...financeResidualContext().currentResiduals[0],
      allocatedAmount: money(40_000_000),
      unallocatedAmount: money(60_000_000),
    }],
  });
  const result = providerSettlementSessionIntentContract(input, context);
  assert.equal(result.allocations[0].effectType, "reversal");
  assert.equal(result.allocations[0].amount.amountRial, 40_000_000);
});

test("Open Commitment requires evidence and follow-up; Finance owns close policy", () => {
  const commitment = openCommitmentIntentContract(commitmentInput());
  assert.deepEqual(OPEN_COMMITMENT_AMOUNT_STATES, ["confirmed", "estimated", "unpriced"]);
  assert.equal(commitment.financeOpenCommitment.followUpOwnerSubjectId, "subject-finance");
  assert.equal(commitment.financeOpenCommitment.followUpDueAt, "2026-08-26");
  assert.equal(commitment.closePolicyAuthority, "finance");
  assert.equal(commitment.financeOpenCommitment.providerEvidence.length, 1);
  assert.equal("amount" in commitment.financeOpenCommitment, false);
  assert.throws(() => openCommitmentIntentContract(commitmentInput({ evidence: [] })),
    violation("PROVIDER_EVIDENCE_REQUIRED"));
  assert.throws(() => openCommitmentIntentContract(commitmentInput({ followUpOwnerSubjectId: undefined })),
    violation("COMMITMENT_FOLLOW_UP_OWNER_REQUIRED"));
  assert.throws(() => openCommitmentIntentContract(commitmentInput({ followUpDueAt: "2026-99-99" })),
    violation("COMMITMENT_FOLLOW_UP_DUE_INVALID"));
  assert.throws(() => openCommitmentIntentContract(commitmentInput({ closeImpact: "block" })),
    violation("PROVIDER_CLOSE_POLICY_FORBIDDEN"));
});

test("Open Commitment resolution preserves exact commitment-to-obligation lineage", () => {
  const claim = approvedClaim({
    financeObligation: {
      ...approvedClaim().financeObligation,
      openCommitmentResolution: {
        commitmentId: "commitment-101",
        resolvedObligationId: "finance-provider-claim-101-v1",
        expectedCommitmentRevision: 2,
        serviceOrderRef: serviceOrderRef(),
      },
    },
  });
  assert.deepEqual(claim.financeObligation.openCommitmentResolution, {
    commitmentId: "commitment-101",
    resolvedObligationId: "finance-provider-claim-101-v1",
    expectedCommitmentRevision: 2,
    serviceOrderRef: serviceOrderRef(),
    resolutionKind: "explicit_commitment_to_confirmed_obligation",
  });
  assert.throws(() => approvedClaim({
    financeObligation: {
      ...approvedClaim().financeObligation,
      openCommitmentResolution: {
        resolvedObligationId: "finance-provider-claim-101-v1",
        expectedCommitmentRevision: 2,
        serviceOrderRef: serviceOrderRef(),
      },
    },
  }), violation("OPEN_COMMITMENT_RESOLUTION_ID_REQUIRED"));
  assert.throws(() => approvedClaim({
    financeObligation: {
      ...approvedClaim().financeObligation,
      openCommitmentResolution: {
        commitmentId: "commitment-101",
        resolvedObligationId: "finance-provider-claim-other",
        expectedCommitmentRevision: 2,
        serviceOrderRef: serviceOrderRef(),
      },
    },
  }), violation("OPEN_COMMITMENT_RESOLVED_OBLIGATION_MISMATCH", 409));
  assert.throws(() => approvedClaim({
    financeObligation: {
      ...approvedClaim().financeObligation,
      openCommitmentResolution: {
        commitmentId: "commitment-101",
        resolvedObligationId: "finance-provider-claim-101-v1",
        expectedCommitmentRevision: 2,
        serviceOrderRef: serviceOrderRef({ ownershipCycleId: "cycle-a-3" }),
      },
    },
  }), violation("OPEN_COMMITMENT_RESOLUTION_SCOPE_MISMATCH", 409));
});

test("unknown completed-work cost is unpriced/null, never zero", () => {
  const commitment = openCommitmentIntentContract(commitmentInput());
  assert.equal(commitment.financeOpenCommitment.amountState, "unpriced");
  assert.throws(() => openCommitmentIntentContract(commitmentInput({ amount: money(0) })),
    violation("UNPRICED_COMMITMENT_AMOUNT_NOT_ALLOWED"));
});

test("commitment and correction/rework/warranty lineage is non-destructive", () => {
  const supersession = openCommitmentIntentContract(commitmentInput({
    commitmentIntentId: "commitment-102",
    amountState: "estimated",
    amount: money(80_000_000),
    supersedesCommitmentId: "commitment-101",
    command: createCommand("provider.commitment.supersede"),
  }));
  assert.equal(supersession.financeOpenCommitment.lineageKind, "supersession");
  for (const relationKind of ["correction", "rework", "warranty"]) {
    const lineage = serviceLineageContract({
      lineageId: "lineage-" + relationKind,
      relationKind,
      parentServiceOrderRef: serviceOrderRef(),
      childServiceOrderRef: serviceOrderRef({ serviceOrderId: "service-order-" + relationKind }),
      reason: "synthetic " + relationKind,
      actors,
      eventTime,
      command: createCommand("provider.lineage.create", relationKind + "00000001"),
    });
    assert.equal(lineage.financeEffect, "none_without_explicit_finance_lineage");
  }
});

test("Manager-Private access is explicit and non-inferential", () => {
  assert.deepEqual(FINANCE_ACCESS_SCOPES, ["general_finance", "manager_private"]);
  const privateClaim = approvedClaim({
    financeObligation: { ...approvedClaim().financeObligation, sensitivity: "manager_private" },
  });
  assert.throws(() => projectProviderClaimSettlement(privateClaim, obligationProjection(privateClaim, {
    sensitivity: "manager_private",
    access: { scope: "general_finance" },
  })), violation("MANAGER_PRIVATE_ACCESS_REQUIRED", 403));
  const projection = projectProviderClaimSettlement(privateClaim, obligationProjection(privateClaim, {
    sensitivity: "manager_private",
    access: { scope: "manager_private" },
  }));
  assert.equal(projection.access.managerPrivateInference, "forbidden");
  assert.equal(projection.access.disclosure, "restricted_full_row_only");
});

test("integer IRR, Rial/Toman boundary, and Asia/Tehran time are consumed", () => {
  const claim = approvedClaim({
    requestedAmount: money(10_000_000, "TOMAN"),
    approvedAmount: money(9_000_000, "TOMAN"),
    components: [
      { componentId: "labor-1", componentKind: "labor", requestedAmount: money(6_000_000, "TOMAN"), approvedAmount: money(5_000_000, "TOMAN") },
      { componentId: "parts-1", componentKind: "parts", requestedAmount: money(4_000_000, "TOMAN"), approvedAmount: money(4_000_000, "TOMAN"), inventoryCostLinkId: "inventory-cost-link-101" },
    ],
  });
  assert.equal(claim.requestedAmount.amountRial, 100_000_000);
  assert.equal(claim.eventTime.timezone, "Asia/Tehran");
  assert.throws(() => pendingClaim({ requestedAmount: money(1.5) }), violation("MONEY_AMOUNT_INVALID"));
});

test("shared stale-revision and idempotent-replay semantics remain authoritative", () => {
  assert.equal(assertCurrentRevision(2, 2), true);
  assert.throws(() => assertCurrentRevision(1, 2), violation("STALE_REVISION", 409));
  assert.deepEqual(resolveIdempotentReplay(null, "fingerprint-101"), { state: "new" });
  assert.throws(() => resolveIdempotentReplay({ requestFingerprint: "old", result: {} }, "new"),
    violation("IDEMPOTENCY_KEY_REUSED", 409));
});

test("Finance port exposes projections/intents only, not mutable balance/reconciliation", () => {
  assert.deepEqual(PROVIDER_FINANCE_PORT_METHODS, [
    "submitProviderClaimObligationIntent",
    "submitProviderOpenCommitmentIntent",
    "getObligationBalanceProjection",
    "submitProviderAllocationIntent",
    "getCurrentBankFactResidualProjection",
    "getProviderCurrentAccountProjection",
    "getCustomerCollectionAllocationProjection",
  ]);
  const adapter = Object.fromEntries(PROVIDER_FINANCE_PORT_METHODS.map((method) => [method, () => method]));
  const port = defineProviderFinancePort(adapter);
  assert.equal("setProviderBalance" in port, false);
  assert.equal("reconcileBankFact" in port, false);
  assert.equal("createBankFact" in port, false);
});

test("Provider vocabulary matches actual Finance 0034 schema", () => {
  for (const phrase of [
    "finance_obligations_v2",
    "finance_allocations_v2",
    "finance_open_commitments_v2",
    "finance_bank_fact_residuals_v2",
    "finance_obligation_balances_v2",
    "ownership_cycle_id",
    "manager_private",
    "supersedes_obligation_id",
    "reversal_of_allocation_id",
  ]) assert.match(finance0034, new RegExp(phrase));
});
