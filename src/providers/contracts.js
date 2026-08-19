import {
  ContractViolation,
  canonicalActorAssignments,
  canonicalEventTime,
  canonicalMoney,
  canonicalPartyRef,
  criticalCommandEnvelope,
} from "../contracts/party-event-money-time-v1.js";

export const PROVIDER_CONTRACT_VERSION = "provider-domain.v1";

export const PROVIDER_SERVICE_MODES = Object.freeze([
  "provider_led_invoice_facilitation",
  "parsacar_led_prime_service",
]);

export const PROVIDER_PARTY_ROLES = Object.freeze([
  "provider",
  "customer_relationship_owner",
  "service_responsible",
  "economic_responsible",
  "performer",
  "invoice_issuer",
  "payer",
  "recipient",
]);

export const PROVIDER_FINANCE_PARTY_ROLES = Object.freeze([
  "current_account_party",
  "debtor",
  "creditor",
  "payer",
  "recipient",
  "beneficiary",
  "provider",
]);

export const PROVIDER_PROFILE_STATES = Object.freeze(["active", "inactive", "under_review"]);
export const SERVICE_ORDER_STATES = Object.freeze([
  "draft",
  "issued",
  "accepted",
  "in_progress",
  "work_completed",
  "closed",
  "cancelled",
]);
export const PROVIDER_CLAIM_APPROVAL_STATES = Object.freeze([
  "pending",
  "approved",
  "partially_approved",
  "rejected",
]);
export const OPEN_COMMITMENT_AMOUNT_STATES = Object.freeze([
  "confirmed",
  "estimated",
  "unpriced",
]);
export const FINANCE_SENSITIVITY_CLASSES = Object.freeze(["financial", "manager_private"]);
export const FINANCE_OBLIGATION_EFFECT_TYPES = Object.freeze(["recognition", "correction", "reversal"]);
export const FINANCE_ALLOCATION_EFFECT_TYPES = Object.freeze(["apply", "reversal"]);
export const SERVICE_LINEAGE_KINDS = Object.freeze(["correction", "rework", "warranty"]);

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, field + " is required", 400, { field });
  return normalized;
}

function requiredEnum(value, values, code, field) {
  const normalized = requiredString(value, code, field);
  if (!values.includes(normalized)) {
    throw new ContractViolation(code, field + " is unsupported", 400, { field, value: normalized });
  }
  return normalized;
}

function requiredArray(value, code, field) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ContractViolation(code, field + " must contain at least one item", 400, { field });
  }
  return value;
}

function optionalString(value, code, field) {
  return value == null ? undefined : requiredString(value, code, field);
}

function nonNegativeInteger(value, code, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ContractViolation(code, field + " must be a non-negative safe integer", 400, { field, value });
  }
  return value;
}

function canonicalOptionalMoney(value) {
  return value == null ? undefined : canonicalMoney(value);
}

function moneyFromRial(amountRial) {
  return canonicalMoney({ amount: amountRial, currency: "IRR", inputUnit: "RIAL" });
}

function sumRial(values, field) {
  let total = 0;
  for (const value of values) {
    total += value.amountRial;
    if (!Number.isSafeInteger(total)) {
      throw new ContractViolation("PROVIDER_MONEY_TOTAL_OVERFLOW", field + " exceeds safe integer range", 400, { field });
    }
  }
  return total;
}

function canonicalServiceOrderRef(input, field = "serviceOrderRef") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("SERVICE_ORDER_REF_REQUIRED", field + " is required", 400, { field });
  }
  return Object.freeze({
    serviceOrderId: requiredString(input.serviceOrderId, "SERVICE_ORDER_ID_REQUIRED", field + ".serviceOrderId"),
    vehicleAssetId: requiredString(input.vehicleAssetId, "VEHICLE_ASSET_ID_REQUIRED", field + ".vehicleAssetId"),
    ownershipCycleId: requiredString(input.ownershipCycleId, "OWNERSHIP_CYCLE_ID_REQUIRED", field + ".ownershipCycleId"),
  });
}

function partiesForRole(assignments, role) {
  return assignments.filter((assignment) => assignment.role === role).map((assignment) => assignment.party.partyId);
}

function requireExplicitRole(assignments, role) {
  if (!partiesForRole(assignments, role).length) {
    throw new ContractViolation("PROVIDER_PARTY_ROLE_REQUIRED", role + " must be assigned explicitly", 400, { role });
  }
}

function requireSingleRoleParty(assignments, role, code = "PROVIDER_PARTY_ROLE_SINGLE_REQUIRED") {
  const parties = partiesForRole(assignments, role);
  if (parties.length !== 1) {
    throw new ContractViolation(code, role + " must have exactly one explicit party", 400, { role });
  }
  return parties[0];
}

function validateModeResponsibility(mode, assignments) {
  for (const role of ["provider", "customer_relationship_owner", "service_responsible", "performer"]) {
    requireExplicitRole(assignments, role);
  }

  const providerPartyId = requireSingleRoleParty(assignments, "provider");
  const relationshipOwnerPartyId = requireSingleRoleParty(assignments, "customer_relationship_owner");
  const serviceResponsiblePartyId = requireSingleRoleParty(assignments, "service_responsible");

  if (mode === "provider_led_invoice_facilitation") {
    if (relationshipOwnerPartyId !== providerPartyId || serviceResponsiblePartyId !== providerPartyId) {
      throw new ContractViolation(
        "PROVIDER_LED_RESPONSIBILITY_MISMATCH",
        "provider-led work requires the provider to be explicitly assigned customer relationship and service responsibility",
        400,
      );
    }
  }

  if (mode === "parsacar_led_prime_service") {
    if (relationshipOwnerPartyId !== serviceResponsiblePartyId || serviceResponsiblePartyId === providerPartyId) {
      throw new ContractViolation(
        "PARSACAR_LED_RESPONSIBILITY_MISMATCH",
        "Parsacar-led work requires one explicit non-provider party to own both customer relationship and service responsibility",
        400,
      );
    }
  }
}

function partyAssignmentsContract(input, roles, field, unsupportedCode, duplicateCode) {
  const assignments = requiredArray(input, field.toUpperCase() + "_REQUIRED", field);
  const seen = new Set();
  return Object.freeze(assignments.map((assignment, index) => {
    const role = requiredEnum(
      assignment?.role,
      roles,
      unsupportedCode,
      field + "[" + index + "].role",
    );
    const party = canonicalPartyRef(assignment?.party);
    const identity = role + ":" + party.partyId;
    if (seen.has(identity)) {
      throw new ContractViolation(duplicateCode, "duplicate party assignment", 409, {
        role,
        partyId: party.partyId,
      });
    }
    seen.add(identity);
    return Object.freeze({ role, party });
  }));
}

export function providerPartyAssignments(input) {
  return partyAssignmentsContract(
    input,
    PROVIDER_PARTY_ROLES,
    "partyAssignments",
    "PROVIDER_PARTY_ROLE_UNSUPPORTED",
    "PROVIDER_PARTY_ASSIGNMENT_DUPLICATE",
  );
}

export function providerFinancePartyAssignments(input) {
  return partyAssignmentsContract(
    input,
    PROVIDER_FINANCE_PARTY_ROLES,
    "financePartyAssignments",
    "PROVIDER_FINANCE_PARTY_ROLE_UNSUPPORTED",
    "PROVIDER_FINANCE_PARTY_ASSIGNMENT_DUPLICATE",
  );
}

export function providerProfileContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_PROFILE_REQUIRED", "provider profile is required");
  }
  for (const forbidden of ["authSubjectId", "employeeId", "userId"]) {
    if (forbidden in input) {
      throw new ContractViolation(
        "PROVIDER_SECURITY_IDENTITY_CONFLATED",
        "provider profile must remain independent from employee and authentication identities",
        400,
        { field: forbidden },
      );
    }
  }
  const serviceCapabilityIds = input.serviceCapabilityIds == null
    ? Object.freeze([])
    : Object.freeze([...new Set(input.serviceCapabilityIds.map((value, index) => requiredString(
      value,
      "PROVIDER_SERVICE_CAPABILITY_INVALID",
      "serviceCapabilityIds[" + index + "]",
    )))]);
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    providerProfileId: requiredString(input.providerProfileId, "PROVIDER_PROFILE_ID_REQUIRED", "providerProfileId"),
    party: canonicalPartyRef(input.party),
    state: requiredEnum(input.state, PROVIDER_PROFILE_STATES, "PROVIDER_PROFILE_STATE_UNSUPPORTED", "state"),
    serviceCapabilityIds,
  });
}

export function externalServiceOrderContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("EXTERNAL_SERVICE_ORDER_REQUIRED", "external service order is required");
  }
  const mode = requiredEnum(input.mode, PROVIDER_SERVICE_MODES, "PROVIDER_SERVICE_MODE_UNSUPPORTED", "mode");
  const partyAssignments = providerPartyAssignments(input.partyAssignments);
  validateModeResponsibility(mode, partyAssignments);
  const requestedWork = Object.freeze(requiredArray(input.requestedWork, "REQUESTED_WORK_REQUIRED", "requestedWork")
    .map((value, index) => requiredString(value, "REQUESTED_WORK_ITEM_INVALID", "requestedWork[" + index + "]")));
  const originatingEventId = optionalString(input.originatingEventId, "ORIGINATING_EVENT_ID_INVALID", "originatingEventId");

  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    serviceOrderId: requiredString(input.serviceOrderId, "SERVICE_ORDER_ID_REQUIRED", "serviceOrderId"),
    providerProfileId: requiredString(input.providerProfileId, "PROVIDER_PROFILE_ID_REQUIRED", "providerProfileId"),
    vehicleAssetId: requiredString(input.vehicleAssetId, "VEHICLE_ASSET_ID_REQUIRED", "vehicleAssetId"),
    ownershipCycleId: requiredString(input.ownershipCycleId, "OWNERSHIP_CYCLE_ID_REQUIRED", "ownershipCycleId"),
    ...(originatingEventId ? { originatingEventId } : {}),
    mode,
    state: requiredEnum(input.state, SERVICE_ORDER_STATES, "SERVICE_ORDER_STATE_UNSUPPORTED", "state"),
    partyAssignments,
    actors: canonicalActorAssignments(input.actors),
    requestedWork,
    eventTime: canonicalEventTime(input.eventTime),
    command: criticalCommandEnvelope(input.command),
  });
}

export function assertServiceOrderCycle(serviceOrderRef, expected) {
  const actual = canonicalServiceOrderRef(serviceOrderRef);
  const expectedRef = canonicalServiceOrderRef({
    serviceOrderId: actual.serviceOrderId,
    vehicleAssetId: expected?.vehicleAssetId,
    ownershipCycleId: expected?.ownershipCycleId,
  }, "expectedCycle");
  if (actual.vehicleAssetId !== expectedRef.vehicleAssetId || actual.ownershipCycleId !== expectedRef.ownershipCycleId) {
    throw new ContractViolation("SERVICE_ORDER_CYCLE_MISMATCH", "service order does not belong to the expected vehicle ownership cycle", 409, {
      actualVehicleAssetId: actual.vehicleAssetId,
      actualOwnershipCycleId: actual.ownershipCycleId,
      expectedVehicleAssetId: expectedRef.vehicleAssetId,
      expectedOwnershipCycleId: expectedRef.ownershipCycleId,
    });
  }
  return true;
}

function claimRecognitionState(approvalState) {
  if (approvalState === "pending") return "claimed";
  if (approvalState === "rejected") return "disputed";
  return "confirmed";
}

function financeObligationLineage(input, obligationId) {
  const effectType = requiredEnum(
    input?.effectType,
    FINANCE_OBLIGATION_EFFECT_TYPES,
    "FINANCE_OBLIGATION_EFFECT_TYPE_UNSUPPORTED",
    "financeObligation.effectType",
  );
  const supersedesObligationId = optionalString(
    input?.supersedesObligationId,
    "FINANCE_OBLIGATION_SUPERSEDES_ID_INVALID",
    "financeObligation.supersedesObligationId",
  );
  const reversalOfObligationId = optionalString(
    input?.reversalOfObligationId,
    "FINANCE_OBLIGATION_REVERSAL_ID_INVALID",
    "financeObligation.reversalOfObligationId",
  );
  if (effectType === "recognition" && (supersedesObligationId || reversalOfObligationId)) {
    throw new ContractViolation("FINANCE_OBLIGATION_LINEAGE_NOT_ALLOWED", "recognition cannot carry correction or reversal lineage");
  }
  if (effectType === "correction" && (!supersedesObligationId || reversalOfObligationId)) {
    throw new ContractViolation("FINANCE_OBLIGATION_SUPERSESSION_REQUIRED", "correction requires one superseded obligation");
  }
  if (effectType === "reversal" && (!reversalOfObligationId || supersedesObligationId)) {
    throw new ContractViolation("FINANCE_OBLIGATION_REVERSAL_REQUIRED", "reversal requires one reversed obligation");
  }
  if (supersedesObligationId === obligationId || reversalOfObligationId === obligationId) {
    throw new ContractViolation("FINANCE_OBLIGATION_LINEAGE_SELF_REFERENCE", "finance obligation cannot replace itself", 409);
  }
  return Object.freeze({
    effectType,
    ...(supersedesObligationId ? { supersedesObligationId } : {}),
    ...(reversalOfObligationId ? { reversalOfObligationId } : {}),
  });
}

function validateClaimFinanceParties(assignments, providerPartyId) {
  for (const role of ["current_account_party", "debtor", "creditor", "provider"]) {
    requireSingleRoleParty(assignments, role, "PROVIDER_CLAIM_FINANCE_ROLE_SINGLE_REQUIRED");
  }
  for (const role of ["current_account_party", "creditor", "provider"]) {
    if (requireSingleRoleParty(assignments, role) !== providerPartyId) {
      throw new ContractViolation(
        "PROVIDER_CLAIM_FINANCE_PARTY_MISMATCH",
        role + " must explicitly reference the Provider Party for a payable provider claim",
        400,
        { role, providerPartyId },
      );
    }
  }
}

export function providerClaimIntentContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_CLAIM_REQUIRED", "provider claim intent is required");
  }
  for (const projectionOnly of ["paidAmount", "outstandingAmount", "settlementState", "balance"]) {
    if (projectionOnly in input) {
      throw new ContractViolation(
        "PROVIDER_CLAIM_SETTLEMENT_PROJECTION_ONLY",
        "paid, outstanding and balance values are Finance Allocation projections and cannot be stored by provider claims",
        400,
        { field: projectionOnly },
      );
    }
  }
  const approvalState = requiredEnum(
    input.approvalState,
    PROVIDER_CLAIM_APPROVAL_STATES,
    "PROVIDER_CLAIM_APPROVAL_STATE_UNSUPPORTED",
    "approvalState",
  );
  const requestedAmount = canonicalMoney(input.requestedAmount);
  const approvedAmount = canonicalOptionalMoney(input.approvedAmount);
  if (["approved", "partially_approved"].includes(approvalState) && !approvedAmount) {
    throw new ContractViolation("PROVIDER_CLAIM_APPROVED_AMOUNT_REQUIRED", "approved claims require an explicit approved amount");
  }
  if (["pending", "rejected"].includes(approvalState) && approvedAmount) {
    throw new ContractViolation("PROVIDER_CLAIM_APPROVED_AMOUNT_NOT_ALLOWED", "pending or rejected claims cannot carry an approved amount");
  }
  if (approvedAmount && approvedAmount.amountRial > requestedAmount.amountRial) {
    throw new ContractViolation("PROVIDER_CLAIM_APPROVED_AMOUNT_EXCEEDS_REQUEST", "approved amount cannot exceed requested amount");
  }
  if (approvalState === "partially_approved" && approvedAmount.amountRial >= requestedAmount.amountRial) {
    throw new ContractViolation("PROVIDER_CLAIM_PARTIAL_AMOUNT_INVALID", "partially approved amount must be less than requested amount");
  }

  const serviceOrderRef = canonicalServiceOrderRef(input.serviceOrderRef);
  const providerParty = canonicalPartyRef(input.providerParty);
  const command = criticalCommandEnvelope(input.command);
  const financeInput = input.financeObligation;
  if (!financeInput || typeof financeInput !== "object" || Array.isArray(financeInput)) {
    throw new ContractViolation("PROVIDER_FINANCE_OBLIGATION_REQUIRED", "canonical Finance obligation mapping is required");
  }
  const obligationId = requiredString(financeInput.obligationId, "FINANCE_OBLIGATION_ID_REQUIRED", "financeObligation.obligationId");
  const lineage = financeObligationLineage(financeInput, obligationId);
  const financePartyAssignments = providerFinancePartyAssignments(financeInput.partyAssignments);
  validateClaimFinanceParties(financePartyAssignments, providerParty.partyId);
  const sensitivity = requiredEnum(
    financeInput.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    "financeObligation.sensitivity",
  );
  const obligationAmount = approvedAmount ?? requestedAmount;
  if (approvalState === "partially_approved" && lineage.effectType !== "correction") {
    throw new ContractViolation(
      "PROVIDER_PARTIAL_APPROVAL_REQUIRES_SUPERSESSION",
      "partial approval changes canonical money and requires a superseding Finance obligation",
      409,
    );
  }
  if (command.mutation === "update"
    && approvedAmount
    && approvedAmount.amountRial !== requestedAmount.amountRial
    && lineage.effectType !== "correction") {
    throw new ContractViolation(
      "PROVIDER_APPROVAL_AMOUNT_CHANGE_REQUIRES_SUPERSESSION",
      "an approval update that changes canonical money requires a superseding Finance obligation",
      409,
    );
  }

  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    providerClaimId: requiredString(input.providerClaimId, "PROVIDER_CLAIM_ID_REQUIRED", "providerClaimId"),
    serviceOrderRef,
    providerParty,
    approvalState,
    requestedAmount,
    ...(approvedAmount ? { approvedAmount } : {}),
    financeObligation: Object.freeze({
      obligationId,
      recordKind: "claim",
      direction: "payable",
      obligationType: "provider_service_claim",
      recognitionState: claimRecognitionState(approvalState),
      amount: obligationAmount,
      sensitivity,
      partyResolutionState: "linked",
      cycleScopeState: "linked",
      partyAssignments: financePartyAssignments,
      cycleAttribution: Object.freeze({
        ownershipCycleId: serviceOrderRef.ownershipCycleId,
        attributedAmount: obligationAmount,
        attributionState: "linked",
      }),
      ...lineage,
    }),
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command,
  });
}

export function projectProviderClaimSettlement(claim, financeProjection) {
  const approvedAmount = claim?.approvedAmount;
  if (!approvedAmount) {
    return Object.freeze({
      source: "finance_obligation_balance_projection",
      settlementState: "approval_pending",
      paidAmount: null,
      outstandingAmount: null,
    });
  }
  if (!financeProjection || typeof financeProjection !== "object" || Array.isArray(financeProjection)) {
    throw new ContractViolation("FINANCE_OBLIGATION_PROJECTION_REQUIRED", "Finance obligation balance projection is required");
  }
  const obligationId = requiredString(financeProjection.obligationId, "FINANCE_OBLIGATION_ID_REQUIRED", "financeProjection.obligationId");
  if (obligationId !== claim.financeObligation?.obligationId) {
    throw new ContractViolation("FINANCE_OBLIGATION_PROJECTION_MISMATCH", "projection must reference the claim canonical obligation", 409);
  }
  if (financeProjection.recordKind !== "claim" || financeProjection.direction !== "payable") {
    throw new ContractViolation("FINANCE_OBLIGATION_SEMANTICS_MISMATCH", "provider settlement requires a payable Finance claim", 409);
  }
  const sensitivity = requiredEnum(
    financeProjection.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    "financeProjection.sensitivity",
  );
  if (sensitivity !== claim.financeObligation.sensitivity) {
    throw new ContractViolation("FINANCE_PROJECTION_PRIVACY_MISMATCH", "projection crosses the Finance privacy boundary", 403);
  }
  const allocatedAmount = canonicalMoney(financeProjection.allocatedAmount);
  const outstandingAmount = canonicalMoney(financeProjection.outstandingAmount);
  if (allocatedAmount.amountRial + outstandingAmount.amountRial !== approvedAmount.amountRial) {
    throw new ContractViolation("FINANCE_OBLIGATION_BALANCE_INCONSISTENT", "allocated plus outstanding must equal the approved claim amount", 409);
  }
  const effectiveState = requiredString(
    financeProjection.effectiveState,
    "FINANCE_OBLIGATION_EFFECTIVE_STATE_REQUIRED",
    "financeProjection.effectiveState",
  );
  if ((effectiveState === "settled") !== (outstandingAmount.amountRial === 0)) {
    throw new ContractViolation("FINANCE_OBLIGATION_SETTLEMENT_INCONSISTENT", "settled state must follow zero outstanding from effective allocations", 409);
  }
  return Object.freeze({
    source: "finance_obligation_balance_projection",
    obligationId,
    projectionRevision: nonNegativeInteger(
      financeProjection.revision,
      "FINANCE_PROJECTION_REVISION_INVALID",
      "financeProjection.revision",
    ),
    settlementState: allocatedAmount.amountRial === 0
      ? "unpaid"
      : outstandingAmount.amountRial === 0 ? "paid" : "partially_paid",
    paidAmount: allocatedAmount,
    outstandingAmount,
  });
}

function commitmentLineage(input, commitmentId) {
  const supersedesCommitmentId = optionalString(
    input.supersedesCommitmentId,
    "COMMITMENT_SUPERSEDES_ID_INVALID",
    "supersedesCommitmentId",
  );
  const reversalOfCommitmentId = optionalString(
    input.reversalOfCommitmentId,
    "COMMITMENT_REVERSAL_ID_INVALID",
    "reversalOfCommitmentId",
  );
  if (supersedesCommitmentId && reversalOfCommitmentId) {
    throw new ContractViolation("COMMITMENT_LINEAGE_CONFLICT", "commitment cannot supersede and reverse at the same time");
  }
  if (supersedesCommitmentId === commitmentId || reversalOfCommitmentId === commitmentId) {
    throw new ContractViolation("COMMITMENT_LINEAGE_SELF_REFERENCE", "commitment cannot replace itself", 409);
  }
  return Object.freeze({
    ...(supersedesCommitmentId ? { supersedesCommitmentId } : {}),
    ...(reversalOfCommitmentId ? { reversalOfCommitmentId } : {}),
    lineageKind: supersedesCommitmentId ? "supersession" : reversalOfCommitmentId ? "reversal" : "origin",
  });
}

export function openCommitmentIntentContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("OPEN_COMMITMENT_INTENT_REQUIRED", "open commitment intent is required");
  }
  const amountState = requiredEnum(
    input.amountState,
    OPEN_COMMITMENT_AMOUNT_STATES,
    "OPEN_COMMITMENT_AMOUNT_STATE_UNSUPPORTED",
    "amountState",
  );
  const amount = canonicalOptionalMoney(input.amount);
  if (amountState === "unpriced" && amount) {
    throw new ContractViolation("UNPRICED_COMMITMENT_AMOUNT_NOT_ALLOWED", "unpriced work must not be represented by zero or another fabricated amount");
  }
  if (amountState !== "unpriced" && !amount) {
    throw new ContractViolation("PRICED_COMMITMENT_AMOUNT_REQUIRED", "confirmed and estimated commitments require an explicit amount");
  }
  const serviceOrderRef = canonicalServiceOrderRef(input.serviceOrderRef);
  const commitmentIntentId = requiredString(input.commitmentIntentId, "COMMITMENT_INTENT_ID_REQUIRED", "commitmentIntentId");
  const providerParty = canonicalPartyRef(input.providerParty);
  const command = criticalCommandEnvelope(input.command);
  if (command.mutation !== "create") {
    throw new ContractViolation(
      "COMMITMENT_ECONOMIC_UPDATE_FORBIDDEN",
      "economic commitment changes require a new superseding or reversal record",
      409,
    );
  }
  const lineage = commitmentLineage(input, commitmentIntentId);
  const sensitivity = requiredEnum(
    input.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    "sensitivity",
  );
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    commitmentIntentId,
    serviceOrderRef,
    providerParty,
    completedWorkRef: requiredString(input.completedWorkRef, "COMPLETED_WORK_REF_REQUIRED", "completedWorkRef"),
    amountState,
    ...(amount ? { amount } : {}),
    closeImpact: requiredEnum(input.closeImpact, ["warning", "block"], "COMMITMENT_CLOSE_IMPACT_UNSUPPORTED", "closeImpact"),
    financeOpenCommitment: Object.freeze({
      commitmentId: commitmentIntentId,
      commitmentType: "provider_work",
      amountState,
      ...(amount ? { amount } : {}),
      party: providerParty,
      partyResolutionState: "linked",
      cycleScopeState: "linked",
      sensitivity,
      status: "open",
      followUpOwnerSubjectId: requiredString(
        input.followUpOwnerSubjectId,
        "COMMITMENT_FOLLOW_UP_OWNER_REQUIRED",
        "followUpOwnerSubjectId",
      ),
      followUpDueAt: requiredString(input.followUpDueAt, "COMMITMENT_FOLLOW_UP_DUE_REQUIRED", "followUpDueAt"),
      cycleAttribution: Object.freeze({
        ownershipCycleId: serviceOrderRef.ownershipCycleId,
        ...(amount ? { reservedAmount: amount } : {}),
      }),
      ...lineage,
    }),
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command,
  });
}

function bankFactResidualContract(input, index) {
  const field = "bankFactResiduals[" + index + "]";
  const grossAmount = canonicalMoney(input?.grossAmount);
  const allocatedAmount = canonicalMoney(input?.allocatedAmount);
  const unallocatedAmount = canonicalMoney(input?.unallocatedAmount);
  const expectedUnallocatedAmountAfter = canonicalMoney(input?.expectedUnallocatedAmountAfter);
  if (grossAmount.amountRial !== allocatedAmount.amountRial + unallocatedAmount.amountRial) {
    throw new ContractViolation("BANK_FACT_RESIDUAL_INCONSISTENT", "gross must equal allocated plus unallocated", 409, { field });
  }
  return Object.freeze({
    bankFactId: requiredString(input?.bankFactId, "BANK_FACT_ID_REQUIRED", field + ".bankFactId"),
    direction: requiredEnum(input?.direction, ["outflow"], "PROVIDER_BANK_FACT_DIRECTION_UNSUPPORTED", field + ".direction"),
    effectiveState: requiredEnum(input?.effectiveState, ["active"], "BANK_FACT_EFFECTIVE_STATE_UNSUPPORTED", field + ".effectiveState"),
    sensitivity: requiredEnum(input?.sensitivity, FINANCE_SENSITIVITY_CLASSES, "FINANCE_SENSITIVITY_UNSUPPORTED", field + ".sensitivity"),
    revision: nonNegativeInteger(input?.revision, "BANK_FACT_REVISION_INVALID", field + ".revision"),
    grossAmount,
    allocatedAmount,
    unallocatedAmount,
    expectedUnallocatedAmountAfter,
  });
}

function allocationIntentContract(input, index) {
  const field = "allocations[" + index + "]";
  const effectType = requiredEnum(
    input?.effectType,
    FINANCE_ALLOCATION_EFFECT_TYPES,
    "FINANCE_ALLOCATION_EFFECT_TYPE_UNSUPPORTED",
    field + ".effectType",
  );
  const reversalOfAllocationId = optionalString(
    input?.reversalOfAllocationId,
    "FINANCE_ALLOCATION_REVERSAL_ID_INVALID",
    field + ".reversalOfAllocationId",
  );
  if ((effectType === "reversal") !== Boolean(reversalOfAllocationId)) {
    throw new ContractViolation("FINANCE_ALLOCATION_REVERSAL_REFERENCE_INVALID", "only reversal allocations require reversalOfAllocationId");
  }
  const amount = canonicalMoney(input?.amount);
  if (amount.amountRial === 0) {
    throw new ContractViolation("FINANCE_ALLOCATION_ZERO_FORBIDDEN", "Finance allocations must be positive");
  }
  return Object.freeze({
    allocationIntentId: requiredString(input?.allocationIntentId, "ALLOCATION_INTENT_ID_REQUIRED", field + ".allocationIntentId"),
    bankFactId: requiredString(input?.bankFactId, "BANK_FACT_ID_REQUIRED", field + ".bankFactId"),
    obligationId: requiredString(input?.obligationId, "FINANCE_OBLIGATION_ID_REQUIRED", field + ".obligationId"),
    bankFactDirection: requiredEnum(
      input?.bankFactDirection,
      ["outflow"],
      "PROVIDER_BANK_FACT_DIRECTION_UNSUPPORTED",
      field + ".bankFactDirection",
    ),
    obligationDirection: requiredEnum(
      input?.obligationDirection,
      ["payable"],
      "PROVIDER_OBLIGATION_DIRECTION_UNSUPPORTED",
      field + ".obligationDirection",
    ),
    sensitivity: requiredEnum(input?.sensitivity, FINANCE_SENSITIVITY_CLASSES, "FINANCE_SENSITIVITY_UNSUPPORTED", field + ".sensitivity"),
    effectType,
    amount,
    ...(reversalOfAllocationId ? { reversalOfAllocationId } : {}),
    ...(input?.reason == null ? {} : { reason: requiredString(input.reason, "ALLOCATION_REASON_INVALID", field + ".reason") }),
  });
}

export function providerSettlementSessionIntentContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("SETTLEMENT_SESSION_INTENT_REQUIRED", "settlement session intent is required");
  }
  const bankFactResiduals = Object.freeze(requiredArray(
    input.bankFactResiduals,
    "BANK_FACT_RESIDUALS_REQUIRED",
    "bankFactResiduals",
  ).map(bankFactResidualContract));
  const allocations = Object.freeze((input.allocations ?? []).map(allocationIntentContract));
  const residualByFact = new Map();
  for (const residual of bankFactResiduals) {
    if (residualByFact.has(residual.bankFactId)) {
      throw new ContractViolation("BANK_FACT_RESIDUAL_DUPLICATE", "bank fact residual projections must be unique", 409);
    }
    residualByFact.set(residual.bankFactId, residual);
  }
  const allocationIds = new Set();
  for (const allocation of allocations) {
    if (allocationIds.has(allocation.allocationIntentId)) {
      throw new ContractViolation("ALLOCATION_INTENT_DUPLICATE", "allocation intent IDs must be unique", 409);
    }
    allocationIds.add(allocation.allocationIntentId);
    const residual = residualByFact.get(allocation.bankFactId);
    if (!residual) {
      throw new ContractViolation("SETTLEMENT_BANK_FACT_UNKNOWN", "allocation references a bank fact without a residual projection");
    }
    if (allocation.sensitivity !== residual.sensitivity) {
      throw new ContractViolation("FINANCE_ALLOCATION_PRIVACY_MISMATCH", "allocation crosses the Finance privacy boundary", 403);
    }
  }
  for (const residual of bankFactResiduals) {
    const relevant = allocations.filter((allocation) => allocation.bankFactId === residual.bankFactId);
    const applyAmount = sumRial(relevant.filter((item) => item.effectType === "apply").map((item) => item.amount), "allocations");
    const reversalAmount = sumRial(relevant.filter((item) => item.effectType === "reversal").map((item) => item.amount), "allocationReversals");
    const expectedAfter = residual.unallocatedAmount.amountRial - applyAmount + reversalAmount;
    if (expectedAfter < 0 || expectedAfter > residual.grossAmount.amountRial) {
      throw new ContractViolation("SETTLEMENT_BANK_FACT_OVERALLOCATION", "allocation intents exceed the effective bank fact residual", 409, {
        bankFactId: residual.bankFactId,
      });
    }
    if (expectedAfter !== residual.expectedUnallocatedAmountAfter.amountRial) {
      throw new ContractViolation(
        "SETTLEMENT_RESIDUAL_EXPECTATION_MISMATCH",
        "explicit expected residual must match the Finance allocation effects",
        409,
        { bankFactId: residual.bankFactId },
      );
    }
  }
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    settlementSessionId: requiredString(input.settlementSessionId, "SETTLEMENT_SESSION_ID_REQUIRED", "settlementSessionId"),
    providerParty: canonicalPartyRef(input.providerParty),
    bankFactResiduals,
    allocations,
    residualAuthority: "finance_bank_fact_residual_projection",
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command: criticalCommandEnvelope(input.command),
  });
}

export function serviceLineageContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("SERVICE_LINEAGE_REQUIRED", "service lineage is required");
  }
  const parentServiceOrderRef = canonicalServiceOrderRef(input.parentServiceOrderRef, "parentServiceOrderRef");
  const childServiceOrderRef = canonicalServiceOrderRef(input.childServiceOrderRef, "childServiceOrderRef");
  if (parentServiceOrderRef.serviceOrderId === childServiceOrderRef.serviceOrderId) {
    throw new ContractViolation("SERVICE_LINEAGE_SELF_REFERENCE", "service order cannot be its own lineage child", 409);
  }
  if (parentServiceOrderRef.vehicleAssetId !== childServiceOrderRef.vehicleAssetId
    || parentServiceOrderRef.ownershipCycleId !== childServiceOrderRef.ownershipCycleId) {
    throw new ContractViolation(
      "SERVICE_LINEAGE_CYCLE_MISMATCH",
      "correction, rework and warranty lineage must preserve the original vehicle ownership cycle",
      409,
    );
  }
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    lineageId: requiredString(input.lineageId, "SERVICE_LINEAGE_ID_REQUIRED", "lineageId"),
    relationKind: requiredEnum(input.relationKind, SERVICE_LINEAGE_KINDS, "SERVICE_LINEAGE_KIND_UNSUPPORTED", "relationKind"),
    parentServiceOrderRef,
    childServiceOrderRef,
    reason: requiredString(input.reason, "SERVICE_LINEAGE_REASON_REQUIRED", "reason"),
    financeEffect: "none_without_explicit_finance_lineage",
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command: criticalCommandEnvelope(input.command),
  });
}
