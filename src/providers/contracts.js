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
  "estimated_reserved",
  "unpriced_invoice_pending",
]);
export const SETTLEMENT_SOURCE_KINDS = Object.freeze([
  "payment",
  "advance",
  "credit",
  "offset",
  "correction",
]);
export const SERVICE_LINEAGE_KINDS = Object.freeze(["correction", "rework", "warranty"]);

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, `${field} is required`, 400, { field });
  return normalized;
}

function requiredEnum(value, values, code, field) {
  const normalized = requiredString(value, code, field);
  if (!values.includes(normalized)) {
    throw new ContractViolation(code, `${field} is unsupported`, 400, { field, value: normalized });
  }
  return normalized;
}

function requiredArray(value, code, field) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ContractViolation(code, `${field} must contain at least one item`, 400, { field });
  }
  return value;
}

function optionalString(value, code, field) {
  return value == null ? undefined : requiredString(value, code, field);
}

function canonicalOptionalMoney(value) {
  return value == null ? undefined : canonicalMoney(value);
}

function sumMoney(values, field) {
  let total = 0;
  for (const value of values) {
    total += value.amountRial;
    if (!Number.isSafeInteger(total)) {
      throw new ContractViolation("PROVIDER_MONEY_TOTAL_OVERFLOW", `${field} exceeds safe integer range`, 400, { field });
    }
  }
  return Object.freeze({ amountRial: total, currency: "IRR" });
}

function canonicalServiceOrderRef(input, field = "serviceOrderRef") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("SERVICE_ORDER_REF_REQUIRED", `${field} is required`, 400, { field });
  }
  return Object.freeze({
    serviceOrderId: requiredString(input.serviceOrderId, "SERVICE_ORDER_ID_REQUIRED", `${field}.serviceOrderId`),
    vehicleAssetId: requiredString(input.vehicleAssetId, "VEHICLE_ASSET_ID_REQUIRED", `${field}.vehicleAssetId`),
    ownershipCycleId: requiredString(input.ownershipCycleId, "OWNERSHIP_CYCLE_ID_REQUIRED", `${field}.ownershipCycleId`),
  });
}

function partiesForRole(assignments, role) {
  return assignments.filter((assignment) => assignment.role === role).map((assignment) => assignment.party.partyId);
}

function requireExplicitRole(assignments, role) {
  if (!partiesForRole(assignments, role).length) {
    throw new ContractViolation("PROVIDER_PARTY_ROLE_REQUIRED", `${role} must be assigned explicitly`, 400, { role });
  }
}

function requireSingleRoleParty(assignments, role) {
  const parties = partiesForRole(assignments, role);
  if (parties.length !== 1) {
    throw new ContractViolation("PROVIDER_PARTY_ROLE_SINGLE_REQUIRED", `${role} must have exactly one explicit party`, 400, { role });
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

export function providerPartyAssignments(input) {
  const assignments = requiredArray(input, "PROVIDER_PARTY_ASSIGNMENTS_REQUIRED", "partyAssignments");
  const seen = new Set();
  return Object.freeze(assignments.map((assignment, index) => {
    const role = requiredEnum(
      assignment?.role,
      PROVIDER_PARTY_ROLES,
      "PROVIDER_PARTY_ROLE_UNSUPPORTED",
      `partyAssignments[${index}].role`,
    );
    const party = canonicalPartyRef(assignment?.party);
    const identity = `${role}:${party.partyId}`;
    if (seen.has(identity)) {
      throw new ContractViolation("PROVIDER_PARTY_ASSIGNMENT_DUPLICATE", "duplicate provider party assignment", 409, {
        role,
        partyId: party.partyId,
      });
    }
    seen.add(identity);
    return Object.freeze({ role, party });
  }));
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
      `serviceCapabilityIds[${index}]`,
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
    .map((value, index) => requiredString(value, "REQUESTED_WORK_ITEM_INVALID", `requestedWork[${index}]`)));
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

export function providerClaimIntentContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_CLAIM_REQUIRED", "provider claim intent is required");
  }
  for (const projectionOnly of ["paidAmount", "outstandingAmount", "settlementState"]) {
    if (projectionOnly in input) {
      throw new ContractViolation(
        "PROVIDER_CLAIM_SETTLEMENT_PROJECTION_ONLY",
        "paid and outstanding values are Finance Allocation projections and cannot be stored by provider claims",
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
  if (approvalState === "partially_approved" && approvedAmount.amountRial >= requestedAmount.amountRial) {
    throw new ContractViolation("PROVIDER_CLAIM_PARTIAL_AMOUNT_INVALID", "partially approved amount must be less than requested amount");
  }

  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    providerClaimId: requiredString(input.providerClaimId, "PROVIDER_CLAIM_ID_REQUIRED", "providerClaimId"),
    serviceOrderRef: canonicalServiceOrderRef(input.serviceOrderRef),
    providerParty: canonicalPartyRef(input.providerParty),
    approvalState,
    requestedAmount,
    ...(approvedAmount ? { approvedAmount } : {}),
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command: criticalCommandEnvelope(input.command),
  });
}

export function projectProviderClaimSettlement(claim, financeProjection) {
  const approvedAmount = claim?.approvedAmount;
  if (!approvedAmount) {
    return Object.freeze({
      source: "finance_allocations",
      settlementState: "approval_pending",
      paidAmount: null,
      outstandingAmount: null,
    });
  }
  const allocatedAmount = canonicalMoney(financeProjection?.allocatedAmount);
  const unallocatedPaymentAmount = canonicalMoney(financeProjection?.unallocatedPaymentAmount ?? {
    amount: 0,
    currency: "IRR",
    inputUnit: "RIAL",
  });
  if (allocatedAmount.amountRial > approvedAmount.amountRial) {
    throw new ContractViolation("PROVIDER_CLAIM_OVERALLOCATION", "claim allocations cannot exceed the approved amount", 409);
  }
  const outstandingAmount = Object.freeze({
    amountRial: approvedAmount.amountRial - allocatedAmount.amountRial,
    currency: "IRR",
  });
  return Object.freeze({
    source: "finance_allocations",
    settlementState: allocatedAmount.amountRial === 0
      ? "unpaid"
      : outstandingAmount.amountRial === 0 ? "paid" : "partially_paid",
    paidAmount: allocatedAmount,
    outstandingAmount,
    unallocatedPaymentAmount,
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
  if (amountState === "unpriced_invoice_pending" && amount) {
    throw new ContractViolation("UNPRICED_COMMITMENT_AMOUNT_NOT_ALLOWED", "unpriced work must not be represented by zero or another fabricated amount");
  }
  if (amountState !== "unpriced_invoice_pending" && !amount) {
    throw new ContractViolation("PRICED_COMMITMENT_AMOUNT_REQUIRED", "confirmed and estimated commitments require an explicit amount");
  }
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    commitmentIntentId: requiredString(input.commitmentIntentId, "COMMITMENT_INTENT_ID_REQUIRED", "commitmentIntentId"),
    serviceOrderRef: canonicalServiceOrderRef(input.serviceOrderRef),
    providerParty: canonicalPartyRef(input.providerParty),
    completedWorkRef: requiredString(input.completedWorkRef, "COMPLETED_WORK_REF_REQUIRED", "completedWorkRef"),
    amountState,
    ...(amount ? { amount } : {}),
    closeImpact: requiredEnum(input.closeImpact, ["warning", "block"], "COMMITMENT_CLOSE_IMPACT_UNSUPPORTED", "closeImpact"),
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command: criticalCommandEnvelope(input.command),
  });
}

function settlementSourceContract(input, index) {
  return Object.freeze({
    sourceFactRef: requiredString(input?.sourceFactRef, "SETTLEMENT_SOURCE_REF_REQUIRED", `sources[${index}].sourceFactRef`),
    sourceKind: requiredEnum(input?.sourceKind, SETTLEMENT_SOURCE_KINDS, "SETTLEMENT_SOURCE_KIND_UNSUPPORTED", `sources[${index}].sourceKind`),
    amount: canonicalMoney(input?.amount),
  });
}

function allocationContract(input, index) {
  return Object.freeze({
    sourceFactRef: requiredString(input?.sourceFactRef, "ALLOCATION_SOURCE_REF_REQUIRED", `allocations[${index}].sourceFactRef`),
    providerClaimId: requiredString(input?.providerClaimId, "ALLOCATION_CLAIM_ID_REQUIRED", `allocations[${index}].providerClaimId`),
    amount: canonicalMoney(input?.amount),
  });
}

function unallocatedContract(input, index) {
  return Object.freeze({
    sourceFactRef: requiredString(input?.sourceFactRef, "UNALLOCATED_SOURCE_REF_REQUIRED", `unallocated[${index}].sourceFactRef`),
    amount: canonicalMoney(input?.amount),
  });
}

export function providerSettlementSessionIntentContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("SETTLEMENT_SESSION_INTENT_REQUIRED", "settlement session intent is required");
  }
  const sources = Object.freeze(requiredArray(input.sources, "SETTLEMENT_SOURCES_REQUIRED", "sources")
    .map(settlementSourceContract));
  const allocations = Object.freeze((input.allocations ?? []).map(allocationContract));
  const unallocated = Object.freeze((input.unallocated ?? []).map(unallocatedContract));
  const sourceRefs = new Set(sources.map((source) => source.sourceFactRef));
  if (sourceRefs.size !== sources.length) {
    throw new ContractViolation("SETTLEMENT_SOURCE_DUPLICATE", "settlement source references must be unique", 409);
  }
  for (const entry of [...allocations, ...unallocated]) {
    if (!sourceRefs.has(entry.sourceFactRef)) {
      throw new ContractViolation("SETTLEMENT_SOURCE_UNKNOWN", "allocation references an unknown settlement source", 400, {
        sourceFactRef: entry.sourceFactRef,
      });
    }
  }
  for (const source of sources) {
    const allocated = sumMoney(allocations.filter((item) => item.sourceFactRef === source.sourceFactRef).map((item) => item.amount), "allocations");
    const residualEntries = unallocated.filter((item) => item.sourceFactRef === source.sourceFactRef);
    if (residualEntries.length > 1) {
      throw new ContractViolation("SETTLEMENT_UNALLOCATED_DUPLICATE", "a settlement source may have only one explicit unallocated residual", 409);
    }
    const residual = sumMoney(residualEntries.map((item) => item.amount), "unallocated");
    if (allocated.amountRial + residual.amountRial !== source.amount.amountRial) {
      throw new ContractViolation(
        "SETTLEMENT_SOURCE_NOT_FULLY_ACCOUNTED",
        "allocated plus unallocated amounts must equal the source amount exactly",
        409,
        { sourceFactRef: source.sourceFactRef },
      );
    }
  }
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    settlementSessionId: requiredString(input.settlementSessionId, "SETTLEMENT_SESSION_ID_REQUIRED", "settlementSessionId"),
    providerParty: canonicalPartyRef(input.providerParty),
    sources,
    allocations,
    unallocated,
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
    actors: canonicalActorAssignments(input.actors),
    eventTime: canonicalEventTime(input.eventTime),
    command: criticalCommandEnvelope(input.command),
  });
}

