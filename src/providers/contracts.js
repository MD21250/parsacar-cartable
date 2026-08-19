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
export const PROVIDER_CLAIM_COMPONENT_KINDS = Object.freeze(["labor", "parts"]);
export const PROVIDER_CLAIM_SOURCE_TYPES = Object.freeze([
  "provider_claim",
  "provider_invoice",
  "provider_evidence",
]);
export const PROVIDER_EVIDENCE_KINDS = Object.freeze([
  "work_completion",
  "provider_invoice",
  "provider_estimate",
]);
export const FINANCE_ACCESS_SCOPES = Object.freeze(["general_finance", "manager_private"]);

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

function stableIdentityPart(value, code, field) {
  return encodeURIComponent(requiredString(value, code, field));
}

function canonicalProviderRef(input, field = "providerRef") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_REF_REQUIRED", field + " is required", 400, { field });
  }
  return Object.freeze({
    providerProfileId: requiredString(
      input.providerProfileId,
      "PROVIDER_PROFILE_ID_REQUIRED",
      field + ".providerProfileId",
    ),
    providerParty: canonicalPartyRef(input.providerParty),
  });
}

function assertProviderParty(expectedProviderRef, actualParty, code, field) {
  const actual = canonicalPartyRef(actualParty);
  if (actual.partyId !== expectedProviderRef.providerParty.partyId) {
    throw new ContractViolation(code, field + " must reference the Provider Profile Party", 409, {
      expectedProviderPartyId: expectedProviderRef.providerParty.partyId,
      actualProviderPartyId: actual.partyId,
    });
  }
  return actual;
}

function actorPartiesForRole(actors, role) {
  return actors.filter((actor) => actor.role === role).map((actor) => actor.party.partyId);
}

function canonicalProposer(input, providerPartyId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_PROPOSER_REQUIRED", "an explicit proposer Actor is required");
  }
  const party = canonicalPartyRef(input.party);
  if (party.partyId === providerPartyId) {
    throw new ContractViolation(
      "PROVIDER_GOVERNANCE_ACTOR_CONFLATED",
      "proposer must remain separate from the Provider Party",
      409,
      { role: "proposer", providerPartyId },
    );
  }
  const authSubjectId = optionalString(input.authSubjectId, "AUTH_SUBJECT_ID_INVALID", "proposer.authSubjectId");
  return Object.freeze({
    role: "proposer",
    party,
    ...(authSubjectId ? { authSubjectId } : {}),
  });
}

function providerGovernanceActors(input, proposerInput, providerPartyId, requireApprover) {
  const actors = canonicalActorAssignments(input);
  for (const role of ["recorder", ...(requireApprover ? ["approver"] : [])]) {
    const parties = actorPartiesForRole(actors, role);
    if (parties.length !== 1) {
      throw new ContractViolation(
        "PROVIDER_GOVERNANCE_ACTOR_REQUIRED",
        role + " must have exactly one explicit Actor",
        400,
        { role },
      );
    }
    if (parties[0] === providerPartyId) {
      throw new ContractViolation(
        "PROVIDER_GOVERNANCE_ACTOR_CONFLATED",
        role + " must remain separate from the Provider Party",
        409,
        { role, providerPartyId },
      );
    }
  }
  return Object.freeze({
    actors,
    proposer: canonicalProposer(proposerInput, providerPartyId),
  });
}

export function financeAccessContract(input, sensitivity, field = "financeAccess") {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("FINANCE_ACCESS_CONTRACT_REQUIRED", field + " is required", 403, { field });
  }
  const scope = requiredEnum(
    input.scope,
    FINANCE_ACCESS_SCOPES,
    "FINANCE_ACCESS_SCOPE_UNSUPPORTED",
    field + ".scope",
  );
  if (sensitivity === "manager_private" && scope !== "manager_private") {
    throw new ContractViolation(
      "MANAGER_PRIVATE_ACCESS_REQUIRED",
      "Manager-Private Finance records require an explicit restricted access scope",
      403,
    );
  }
  return Object.freeze({
    scope,
    disclosure: sensitivity === "manager_private" ? "restricted_full_row_only" : "general_finance",
    managerPrivateInference: "forbidden",
  });
}

export function providerSettlementSessionIdentity(input) {
  return "provider-settlement::"
    + stableIdentityPart(input?.providerPartyId, "PROVIDER_PARTY_ID_REQUIRED", "providerPartyId")
    + "::"
    + stableIdentityPart(input?.idempotencyKey, "IDEMPOTENCY_KEY_REQUIRED", "idempotencyKey");
}

export function providerAllocationIntentIdentity(input) {
  return "provider-allocation::"
    + stableIdentityPart(input?.settlementSessionId, "SETTLEMENT_SESSION_ID_REQUIRED", "settlementSessionId")
    + "::"
    + stableIdentityPart(input?.allocationLineKey, "ALLOCATION_LINE_KEY_REQUIRED", "allocationLineKey");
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
  const providerRef = canonicalProviderRef(input.providerRef, field + ".providerRef");
  return Object.freeze({
    serviceOrderId: requiredString(input.serviceOrderId, "SERVICE_ORDER_ID_REQUIRED", field + ".serviceOrderId"),
    vehicleAssetId: requiredString(input.vehicleAssetId, "VEHICLE_ASSET_ID_REQUIRED", field + ".vehicleAssetId"),
    ownershipCycleId: requiredString(input.ownershipCycleId, "OWNERSHIP_CYCLE_ID_REQUIRED", field + ".ownershipCycleId"),
    providerRef,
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
  const providerProfileId = requiredString(
    input.providerProfileId,
    "PROVIDER_PROFILE_ID_REQUIRED",
    "providerProfileId",
  );
  const party = canonicalPartyRef(input.party);
  const providerRef = Object.freeze({ providerProfileId, providerParty: party });
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    providerProfileId,
    party,
    providerRef,
    state: requiredEnum(input.state, PROVIDER_PROFILE_STATES, "PROVIDER_PROFILE_STATE_UNSUPPORTED", "state"),
    serviceCapabilityIds,
  });
}

export function externalServiceOrderContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("EXTERNAL_SERVICE_ORDER_REQUIRED", "external service order is required");
  }
  const mode = requiredEnum(input.mode, PROVIDER_SERVICE_MODES, "PROVIDER_SERVICE_MODE_UNSUPPORTED", "mode");
  const providerRef = canonicalProviderRef(input.providerRef);
  const partyAssignments = providerPartyAssignments(input.partyAssignments);
  validateModeResponsibility(mode, partyAssignments);
  const assignedProviderPartyId = requireSingleRoleParty(partyAssignments, "provider");
  if (assignedProviderPartyId !== providerRef.providerParty.partyId) {
    throw new ContractViolation(
      "SERVICE_ORDER_PROVIDER_PROFILE_MISMATCH",
      "service-order Provider role must match the Provider Profile Party",
      409,
    );
  }
  const governance = providerGovernanceActors(
    input.actors,
    input.proposer,
    providerRef.providerParty.partyId,
    false,
  );
  const requestedWork = Object.freeze(requiredArray(input.requestedWork, "REQUESTED_WORK_REQUIRED", "requestedWork")
    .map((value, index) => requiredString(value, "REQUESTED_WORK_ITEM_INVALID", "requestedWork[" + index + "]")));
  const originatingEventId = optionalString(input.originatingEventId, "ORIGINATING_EVENT_ID_INVALID", "originatingEventId");

  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    serviceOrderId: requiredString(input.serviceOrderId, "SERVICE_ORDER_ID_REQUIRED", "serviceOrderId"),
    providerProfileId: providerRef.providerProfileId,
    providerParty: providerRef.providerParty,
    providerRef,
    vehicleAssetId: requiredString(input.vehicleAssetId, "VEHICLE_ASSET_ID_REQUIRED", "vehicleAssetId"),
    ownershipCycleId: requiredString(input.ownershipCycleId, "OWNERSHIP_CYCLE_ID_REQUIRED", "ownershipCycleId"),
    ...(originatingEventId ? { originatingEventId } : {}),
    mode,
    state: requiredEnum(input.state, SERVICE_ORDER_STATES, "SERVICE_ORDER_STATE_UNSUPPORTED", "state"),
    partyAssignments,
    actors: governance.actors,
    proposer: governance.proposer,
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
    providerRef: actual.providerRef,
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

function providerSourcePointerContract(input, field, requiredCode) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation(requiredCode, field + " is required", 400, { field });
  }
  const sourceHash = optionalString(
    input.sourceHash,
    "PROVIDER_SOURCE_HASH_INVALID",
    field + ".sourceHash",
  );
  return Object.freeze({
    sourceType: requiredEnum(
      input.sourceType,
      PROVIDER_CLAIM_SOURCE_TYPES,
      "PROVIDER_SOURCE_TYPE_UNSUPPORTED",
      field + ".sourceType",
    ),
    sourceReference: requiredString(
      input.sourceReference,
      "PROVIDER_SOURCE_REFERENCE_REQUIRED",
      field + ".sourceReference",
    ),
    ...(sourceHash ? { sourceHash } : {}),
  });
}

function providerClaimSourceLineageContract(input, providerClaimId) {
  const source = providerSourcePointerContract(
    input,
    "claimSourceLineage",
    "PROVIDER_CLAIM_SOURCE_LINEAGE_REQUIRED",
  );
  const sourceClaimId = requiredString(
    input.providerClaimId,
    "PROVIDER_CLAIM_SOURCE_ID_REQUIRED",
    "claimSourceLineage.providerClaimId",
  );
  if (sourceClaimId !== providerClaimId) {
    throw new ContractViolation(
      "PROVIDER_CLAIM_SOURCE_ID_MISMATCH",
      "claim source lineage must preserve the exact Provider Claim identity",
      409,
      { providerClaimId, sourceClaimId },
    );
  }
  return Object.freeze({
    providerClaimId: sourceClaimId,
    ...source,
    evidence: providerEvidenceContract(input.evidence, "claimSourceLineage.evidence"),
  });
}

function correctionLineageContract(input, effectType) {
  const correctionReason = optionalString(
    input?.correctionReason,
    "PROVIDER_CORRECTION_REASON_INVALID",
    "financeObligation.correctionReason",
  );
  const correctionSource = input?.correctionSource == null
    ? undefined
    : providerSourcePointerContract(
      input.correctionSource,
      "financeObligation.correctionSource",
      "PROVIDER_CORRECTION_SOURCE_REQUIRED",
    );
  const correctionEvidence = input?.correctionEvidence == null
    ? undefined
    : providerEvidenceContract(
      input.correctionEvidence,
      "financeObligation.correctionEvidence",
    );
  if (effectType === "correction") {
    if (!correctionReason) {
      throw new ContractViolation(
        "PROVIDER_CORRECTION_REASON_REQUIRED",
        "approved corrections require an explicit correction reason",
      );
    }
    if (!correctionSource) {
      throw new ContractViolation(
        "PROVIDER_CORRECTION_SOURCE_REQUIRED",
        "approved corrections require an explicit correction source",
      );
    }
    if (!correctionEvidence) {
      throw new ContractViolation(
        "PROVIDER_CORRECTION_EVIDENCE_REQUIRED",
        "approved corrections require explicit correction evidence",
      );
    }
  } else if (correctionReason || correctionSource || correctionEvidence) {
    throw new ContractViolation(
      "PROVIDER_CORRECTION_LINEAGE_NOT_ALLOWED",
      "correction reason, source and evidence are allowed only on a Finance correction",
    );
  }
  return Object.freeze({
    ...(correctionReason ? { correctionReason } : {}),
    ...(correctionSource ? { correctionSource } : {}),
    ...(correctionEvidence ? { correctionEvidence } : {}),
  });
}

function openCommitmentResolutionLineageContract(input, obligationId, claimServiceOrderRef) {
  if (input == null) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation(
      "OPEN_COMMITMENT_RESOLUTION_LINEAGE_REQUIRED",
      "open commitment resolution lineage must be explicit",
    );
  }
  const commitmentId = requiredString(
    input.commitmentId,
    "OPEN_COMMITMENT_RESOLUTION_ID_REQUIRED",
    "financeObligation.openCommitmentResolution.commitmentId",
  );
  const resolvedObligationId = requiredString(
    input.resolvedObligationId,
    "OPEN_COMMITMENT_RESOLVED_OBLIGATION_ID_REQUIRED",
    "financeObligation.openCommitmentResolution.resolvedObligationId",
  );
  if (resolvedObligationId !== obligationId) {
    throw new ContractViolation(
      "OPEN_COMMITMENT_RESOLVED_OBLIGATION_MISMATCH",
      "open commitment resolution must reference the exact confirmed Finance obligation",
      409,
      { obligationId, resolvedObligationId },
    );
  }
  const commitmentServiceOrderRef = canonicalServiceOrderRef(
    input.serviceOrderRef,
    "financeObligation.openCommitmentResolution.serviceOrderRef",
  );
  if (
    commitmentServiceOrderRef.serviceOrderId !== claimServiceOrderRef.serviceOrderId
    || commitmentServiceOrderRef.vehicleAssetId !== claimServiceOrderRef.vehicleAssetId
    || commitmentServiceOrderRef.ownershipCycleId !== claimServiceOrderRef.ownershipCycleId
    || commitmentServiceOrderRef.providerRef.providerProfileId !== claimServiceOrderRef.providerRef.providerProfileId
    || commitmentServiceOrderRef.providerRef.providerParty.partyId !== claimServiceOrderRef.providerRef.providerParty.partyId
  ) {
    throw new ContractViolation(
      "OPEN_COMMITMENT_RESOLUTION_SCOPE_MISMATCH",
      "commitment resolution requires the exact recorded Provider, service order and ownership cycle",
      409,
    );
  }
  return Object.freeze({
    commitmentId,
    resolvedObligationId,
    expectedCommitmentRevision: nonNegativeInteger(
      input.expectedCommitmentRevision,
      "OPEN_COMMITMENT_EXPECTED_REVISION_REQUIRED",
      "financeObligation.openCommitmentResolution.expectedCommitmentRevision",
    ),
    serviceOrderRef: commitmentServiceOrderRef,
    resolutionKind: "explicit_commitment_to_confirmed_obligation",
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

function providerClaimComponents(input, approvalState) {
  const components = requiredArray(input, "PROVIDER_CLAIM_COMPONENTS_REQUIRED", "components");
  const seen = new Set();
  return Object.freeze(components.map((component, index) => {
    const field = "components[" + index + "]";
    const componentId = requiredString(component?.componentId, "CLAIM_COMPONENT_ID_REQUIRED", field + ".componentId");
    if (seen.has(componentId)) {
      throw new ContractViolation("CLAIM_COMPONENT_DUPLICATE", "claim component IDs must be unique", 409);
    }
    seen.add(componentId);
    const componentKind = requiredEnum(
      component?.componentKind,
      PROVIDER_CLAIM_COMPONENT_KINDS,
      "CLAIM_COMPONENT_KIND_UNSUPPORTED",
      field + ".componentKind",
    );
    const requestedAmount = canonicalMoney(component?.requestedAmount);
    const approvedAmount = canonicalOptionalMoney(component?.approvedAmount);
    if (["approved", "partially_approved"].includes(approvalState) && !approvedAmount) {
      throw new ContractViolation(
        "CLAIM_COMPONENT_APPROVED_AMOUNT_REQUIRED",
        "approved claims require an approved amount for every component",
      );
    }
    if (["pending", "rejected"].includes(approvalState) && approvedAmount) {
      throw new ContractViolation(
        "CLAIM_COMPONENT_APPROVED_AMOUNT_NOT_ALLOWED",
        "unapproved claim components cannot carry approved money",
      );
    }
    const inventoryCostLinkId = optionalString(
      component?.inventoryCostLinkId,
      "INVENTORY_COST_LINK_ID_INVALID",
      field + ".inventoryCostLinkId",
    );
    if (componentKind === "parts" && !inventoryCostLinkId) {
      throw new ContractViolation(
        "PARTS_COMPONENT_INVENTORY_LINK_REQUIRED",
        "parts components require an explicit Inventory cost link",
      );
    }
    if (componentKind === "labor" && inventoryCostLinkId) {
      throw new ContractViolation(
        "LABOR_COMPONENT_INVENTORY_LINK_FORBIDDEN",
        "labor components cannot carry an Inventory cost link",
      );
    }
    return Object.freeze({
      componentId,
      componentKind,
      requestedAmount,
      ...(approvedAmount ? { approvedAmount } : {}),
      costRecognition: componentKind === "parts"
        ? "inventory_cost_reference_only"
        : "provider_service_expense",
      ...(inventoryCostLinkId ? { inventoryCostLinkId } : {}),
    });
  }));
}

function assertComponentTotals(components, requestedAmount, approvedAmount) {
  const requestedTotal = sumRial(components.map((component) => component.requestedAmount), "componentRequestedAmounts");
  if (requestedTotal !== requestedAmount.amountRial) {
    throw new ContractViolation(
      "CLAIM_COMPONENT_REQUESTED_TOTAL_MISMATCH",
      "component requested amounts must equal the claim requested amount",
      409,
    );
  }
  if (approvedAmount) {
    const approvedTotal = sumRial(components.map((component) => component.approvedAmount), "componentApprovedAmounts");
    if (approvedTotal !== approvedAmount.amountRial) {
      throw new ContractViolation(
        "CLAIM_COMPONENT_APPROVED_TOTAL_MISMATCH",
        "component approved amounts must equal the claim approved amount",
        409,
      );
    }
  }
}

export function providerClaimIntentContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PROVIDER_CLAIM_REQUIRED", "provider claim intent is required");
  }
  for (const unsupportedScope of ["serviceOrderRefs", "ownershipCycleIds", "cycleAttributions", "jobRefs"]) {
    if (unsupportedScope in input) {
      throw new ContractViolation(
        "MULTI_JOB_CLAIM_UNSUPPORTED",
        "one Provider Claim must reference exactly one service order and one ownership cycle in V1",
        400,
        { field: unsupportedScope },
      );
    }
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
  const providerClaimId = requiredString(input.providerClaimId, "PROVIDER_CLAIM_ID_REQUIRED", "providerClaimId");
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
  const providerParty = assertProviderParty(
    serviceOrderRef.providerRef,
    input.providerParty,
    "PROVIDER_CLAIM_SERVICE_ORDER_PROVIDER_MISMATCH",
    "providerParty",
  );
  const command = criticalCommandEnvelope(input.command);
  const governance = providerGovernanceActors(
    input.actors,
    input.proposer,
    providerParty.partyId,
    ["approved", "partially_approved"].includes(approvalState),
  );
  const components = providerClaimComponents(input.components, approvalState);
  assertComponentTotals(components, requestedAmount, approvedAmount);
  const financeInput = input.financeObligation;
  const approved = ["approved", "partially_approved"].includes(approvalState);
  if (!approved && financeInput != null) {
    throw new ContractViolation(
      "UNAPPROVED_CLAIM_FINANCE_OBLIGATION_FORBIDDEN",
      "pending or rejected Provider Claims cannot create an effective Finance obligation",
      409,
    );
  }
  if (!approved) {
    return Object.freeze({
      contractVersion: PROVIDER_CONTRACT_VERSION,
      providerClaimId,
      scopePolicy: "single_service_order_single_ownership_cycle",
      serviceOrderRef,
      providerParty,
      approvalState,
      requestedAmount,
      components,
      financeDisposition: approvalState === "pending"
        ? "no_effective_obligation_until_approved"
        : "no_effective_obligation_rejected",
      actors: governance.actors,
      proposer: governance.proposer,
      eventTime: canonicalEventTime(input.eventTime),
      command,
    });
  }
  if (!financeInput || typeof financeInput !== "object" || Array.isArray(financeInput)) {
    throw new ContractViolation(
      "PROVIDER_FINANCE_OBLIGATION_REQUIRED",
      "approved Provider Claims require a canonical Finance obligation mapping",
    );
  }
  const obligationId = requiredString(financeInput.obligationId, "FINANCE_OBLIGATION_ID_REQUIRED", "financeObligation.obligationId");
  const lineage = financeObligationLineage(financeInput, obligationId);
  const claimSourceLineage = providerClaimSourceLineageContract(input.claimSourceLineage, providerClaimId);
  const correctionLineage = correctionLineageContract(financeInput, lineage.effectType);
  const openCommitmentResolution = openCommitmentResolutionLineageContract(
    financeInput.openCommitmentResolution,
    obligationId,
    serviceOrderRef,
  );
  const financePartyAssignments = providerFinancePartyAssignments(financeInput.partyAssignments);
  validateClaimFinanceParties(financePartyAssignments, providerParty.partyId);
  const sensitivity = requiredEnum(
    financeInput.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    "financeObligation.sensitivity",
  );
  const previousApprovalState = requiredEnum(
    input.previousApprovalState,
    PROVIDER_CLAIM_APPROVAL_STATES,
    "PREVIOUS_CLAIM_APPROVAL_STATE_REQUIRED",
    "previousApprovalState",
  );
  const previousApprovedAmount = canonicalOptionalMoney(input.previousApprovedAmount);
  const previouslyApproved = ["approved", "partially_approved"].includes(previousApprovalState);
  if (previouslyApproved && !previousApprovedAmount) {
    throw new ContractViolation(
      "PREVIOUS_APPROVED_AMOUNT_REQUIRED",
      "a previously approved claim requires the prior approved amount as transition evidence",
    );
  }
  if (!previouslyApproved && previousApprovedAmount) {
    throw new ContractViolation(
      "PREVIOUS_APPROVED_AMOUNT_NOT_ALLOWED",
      "a pending or rejected prior claim state cannot carry an approved amount",
    );
  }
  if (!previouslyApproved && lineage.effectType !== "recognition") {
    throw new ContractViolation(
      "INITIAL_APPROVAL_REQUIRES_RECOGNITION",
      "the first approval creates the initial canonical Finance recognition",
      409,
    );
  }
  if (previouslyApproved && lineage.effectType !== "correction") {
    throw new ContractViolation(
      "PROVIDER_APPROVAL_AMOUNT_CHANGE_REQUIRES_SUPERSESSION",
      "a new record after an approved claim requires a superseding Finance correction",
      409,
    );
  }

  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    providerClaimId,
    scopePolicy: "single_service_order_single_ownership_cycle",
    serviceOrderRef,
    providerParty,
    previousApprovalState,
    ...(previousApprovedAmount ? { previousApprovedAmount } : {}),
    approvalState,
    requestedAmount,
    approvedAmount,
    components,
    claimSourceLineage,
    financeObligation: Object.freeze({
      obligationId,
      recordKind: "claim",
      direction: "payable",
      obligationType: "provider_service_claim",
      recognitionState: "confirmed",
      amount: approvedAmount,
      sensitivity,
      partyResolutionState: "linked",
      cycleScopeState: "linked",
      partyAssignments: financePartyAssignments,
      componentCostBreakdown: Object.freeze(components.map((component) => Object.freeze({
        componentId: component.componentId,
        componentKind: component.componentKind,
        amount: component.approvedAmount,
        costRecognition: component.costRecognition,
        ...(component.inventoryCostLinkId ? { inventoryCostLinkId: component.inventoryCostLinkId } : {}),
      }))),
      cycleAttribution: Object.freeze({
        ownershipCycleId: serviceOrderRef.ownershipCycleId,
        attributedAmount: approvedAmount,
        attributionState: "linked",
      }),
      sourceType: claimSourceLineage.sourceType,
      sourceReference: claimSourceLineage.sourceReference,
      ...(claimSourceLineage.sourceHash ? { sourceHash: claimSourceLineage.sourceHash } : {}),
      claimSourceLineage,
      ...(openCommitmentResolution ? { openCommitmentResolution } : {}),
      ...lineage,
      ...correctionLineage,
    }),
    actors: governance.actors,
    proposer: governance.proposer,
    eventTime: canonicalEventTime(input.eventTime),
    command,
  });
}

export function projectProviderClaimSettlement(claim, financeProjection) {
  const approvedAmount = claim?.approvedAmount;
  if (!approvedAmount) {
    if (financeProjection != null) {
      throw new ContractViolation(
        "UNAPPROVED_CLAIM_FINANCE_PROJECTION_FORBIDDEN",
        "pending or rejected claims cannot consume an effective Finance obligation projection",
        409,
      );
    }
    return Object.freeze({
      source: "finance_obligation_balance_projection",
      settlementState: claim?.approvalState === "rejected" ? "rejected" : "approval_pending",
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
  const access = financeAccessContract(financeProjection.access, sensitivity, "financeProjection.access");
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
  if (["superseded", "reversed", "lineage_reversal"].includes(effectiveState)) {
    throw new ContractViolation(
      "FINANCE_OBLIGATION_NOT_EFFECTIVE",
      "settlement projection must reference the current effective Finance obligation",
      409,
    );
  }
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
    access,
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

function providerEvidenceContract(input, field = "evidence") {
  return Object.freeze(requiredArray(input, "PROVIDER_EVIDENCE_REQUIRED", field).map((entry, index) => {
    const entryField = field + "[" + index + "]";
    return Object.freeze({
      evidenceId: requiredString(entry?.evidenceId, "PROVIDER_EVIDENCE_ID_REQUIRED", entryField + ".evidenceId"),
      evidenceKind: requiredEnum(
        entry?.evidenceKind,
        PROVIDER_EVIDENCE_KINDS,
        "PROVIDER_EVIDENCE_KIND_UNSUPPORTED",
        entryField + ".evidenceKind",
      ),
      sourceReference: requiredString(
        entry?.sourceReference,
        "PROVIDER_EVIDENCE_SOURCE_REQUIRED",
        entryField + ".sourceReference",
      ),
    });
  }));
}

function explicitFollowUpDueAt(value) {
  const dueAt = requiredString(value, "COMMITMENT_FOLLOW_UP_DUE_REQUIRED", "followUpDueAt");
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(dueAt);
  const offsetInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(dueAt);
  const validDateOnly = dateOnly && (() => {
    const [year, month, day] = dueAt.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year
      && parsed.getUTCMonth() === month - 1
      && parsed.getUTCDate() === day;
  })();
  if ((!validDateOnly && !offsetInstant) || (offsetInstant && !Number.isFinite(Date.parse(dueAt)))) {
    throw new ContractViolation(
      "COMMITMENT_FOLLOW_UP_DUE_INVALID",
      "followUpDueAt must be an explicit ISO date or offset-aware instant",
    );
  }
  return dueAt;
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
  for (const financeOwnedPolicy of ["closeImpact", "closeDecision", "closePolicy"]) {
    if (financeOwnedPolicy in input) {
      throw new ContractViolation(
        "PROVIDER_CLOSE_POLICY_FORBIDDEN",
        "Provider emits evidence; Finance owns final close block and warning policy",
        400,
        { field: financeOwnedPolicy },
      );
    }
  }
  const serviceOrderRef = canonicalServiceOrderRef(input.serviceOrderRef);
  const commitmentIntentId = requiredString(input.commitmentIntentId, "COMMITMENT_INTENT_ID_REQUIRED", "commitmentIntentId");
  const providerParty = assertProviderParty(
    serviceOrderRef.providerRef,
    input.providerParty,
    "COMMITMENT_SERVICE_ORDER_PROVIDER_MISMATCH",
    "providerParty",
  );
  const command = criticalCommandEnvelope(input.command);
  const governance = providerGovernanceActors(input.actors, input.proposer, providerParty.partyId, true);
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
  const evidence = providerEvidenceContract(input.evidence);
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    commitmentIntentId,
    serviceOrderRef,
    providerParty,
    completedWorkRef: requiredString(input.completedWorkRef, "COMPLETED_WORK_REF_REQUIRED", "completedWorkRef"),
    amountState,
    ...(amount ? { amount } : {}),
    evidence,
    closePolicyAuthority: "finance",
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
      followUpDueAt: explicitFollowUpDueAt(input.followUpDueAt),
      providerEvidence: evidence,
      cycleAttribution: Object.freeze({
        ownershipCycleId: serviceOrderRef.ownershipCycleId,
        ...(amount ? { reservedAmount: amount } : {}),
      }),
      ...lineage,
    }),
    actors: governance.actors,
    proposer: governance.proposer,
    eventTime: canonicalEventTime(input.eventTime),
    command,
  });
}

function currentFinanceResidualContract(input, index, sessionSensitivity) {
  const field = "financeContext.currentResiduals[" + index + "]";
  const grossAmount = canonicalMoney(input?.grossAmount);
  const allocatedAmount = canonicalMoney(input?.allocatedAmount);
  const unallocatedAmount = canonicalMoney(input?.unallocatedAmount);
  if (grossAmount.amountRial !== allocatedAmount.amountRial + unallocatedAmount.amountRial) {
    throw new ContractViolation(
      "FINANCE_CURRENT_RESIDUAL_INCONSISTENT",
      "current Finance gross must equal allocated plus unallocated",
      409,
      { field },
    );
  }
  const sensitivity = requiredEnum(
    input?.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    field + ".sensitivity",
  );
  if (sensitivity !== sessionSensitivity) {
    throw new ContractViolation(
      "FINANCE_SETTLEMENT_PRIVACY_MISMATCH",
      "one settlement session cannot cross Finance privacy boundaries",
      403,
    );
  }
  return Object.freeze({
    bankFactId: requiredString(input?.bankFactId, "BANK_FACT_ID_REQUIRED", field + ".bankFactId"),
    direction: requiredEnum(input?.direction, ["outflow"], "PROVIDER_BANK_FACT_DIRECTION_UNSUPPORTED", field + ".direction"),
    effectType: requiredEnum(input?.effectType, ["posting"], "PROVIDER_BANK_FACT_EFFECT_UNSUPPORTED", field + ".effectType"),
    effectiveState: requiredEnum(input?.effectiveState, ["active"], "BANK_FACT_EFFECTIVE_STATE_UNSUPPORTED", field + ".effectiveState"),
    sensitivity,
    revision: nonNegativeInteger(input?.revision, "BANK_FACT_REVISION_INVALID", field + ".revision"),
    grossAmount,
    allocatedAmount,
    unallocatedAmount,
  });
}

function residualExpectationContract(input, index) {
  const field = "residualExpectations[" + index + "]";
  return Object.freeze({
    bankFactId: requiredString(input?.bankFactId, "BANK_FACT_ID_REQUIRED", field + ".bankFactId"),
    expectedRevision: nonNegativeInteger(
      input?.expectedRevision,
      "BANK_FACT_EXPECTED_REVISION_INVALID",
      field + ".expectedRevision",
    ),
    expectedUnallocatedAmountBefore: canonicalMoney(input?.expectedUnallocatedAmountBefore),
    expectedUnallocatedAmountAfter: canonicalMoney(input?.expectedUnallocatedAmountAfter),
  });
}

function settlementClaimTargetContract(input, index, providerRef, sessionSensitivity) {
  const field = "claimTargets[" + index + "]";
  const serviceOrderRef = canonicalServiceOrderRef(input?.serviceOrderRef, field + ".serviceOrderRef");
  assertProviderParty(
    providerRef,
    serviceOrderRef.providerRef.providerParty,
    "SETTLEMENT_CLAIM_PROVIDER_MISMATCH",
    field + ".serviceOrderRef.providerRef.providerParty",
  );
  if (serviceOrderRef.providerRef.providerProfileId !== providerRef.providerProfileId) {
    throw new ContractViolation(
      "SETTLEMENT_CLAIM_PROVIDER_PROFILE_MISMATCH",
      "settlement claim target must use the session Provider Profile",
      409,
    );
  }
  const sensitivity = requiredEnum(
    input?.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    field + ".sensitivity",
  );
  if (sensitivity !== sessionSensitivity) {
    throw new ContractViolation(
      "FINANCE_SETTLEMENT_PRIVACY_MISMATCH",
      "one settlement session cannot cross Finance privacy boundaries",
      403,
    );
  }
  return Object.freeze({
    providerClaimId: requiredString(input?.providerClaimId, "PROVIDER_CLAIM_ID_REQUIRED", field + ".providerClaimId"),
    approvalState: requiredEnum(
      input?.approvalState,
      ["approved", "partially_approved"],
      "SETTLEMENT_UNAPPROVED_CLAIM_FORBIDDEN",
      field + ".approvalState",
    ),
    obligationId: requiredString(input?.obligationId, "FINANCE_OBLIGATION_ID_REQUIRED", field + ".obligationId"),
    serviceOrderRef,
    sensitivity,
  });
}

function allocationIntentContract(input, index, settlementSessionId) {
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
  const allocationLineKey = requiredString(
    input?.allocationLineKey,
    "ALLOCATION_LINE_KEY_REQUIRED",
    field + ".allocationLineKey",
  );
  const allocationIntentId = providerAllocationIntentIdentity({ settlementSessionId, allocationLineKey });
  if (input?.allocationIntentId != null && input.allocationIntentId !== allocationIntentId) {
    throw new ContractViolation(
      "ALLOCATION_INTENT_ID_NON_DETERMINISTIC",
      "allocationIntentId must be derived from the settlement identity and stable line key",
      409,
    );
  }
  return Object.freeze({
    allocationIntentId,
    allocationLineKey,
    providerClaimId: requiredString(input?.providerClaimId, "PROVIDER_CLAIM_ID_REQUIRED", field + ".providerClaimId"),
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

export function providerSettlementSessionIntentContract(input, financeContext) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("SETTLEMENT_SESSION_INTENT_REQUIRED", "settlement session intent is required");
  }
  for (const callerTruth of ["bankFactResiduals", "grossAmount", "allocatedAmount", "unallocatedAmount"]) {
    if (callerTruth in input) {
      throw new ContractViolation(
        "CALLER_FINANCE_RESIDUAL_TRUTH_FORBIDDEN",
        "caller-supplied gross, allocated, or residual values cannot replace the current Finance projection",
        400,
        { field: callerTruth },
      );
    }
  }
  for (const unsupported of [
    "sourceKind",
    "offsets",
    "credits",
    "nonBankSettlements",
    "settlementSources",
  ]) {
    if (unsupported in input) {
      throw new ContractViolation(
        "PROVIDER_NON_BANK_SETTLEMENT_UNSUPPORTED",
        "Provider settlement supports only existing canonical Bank Facts; offsets, credits, and non-bank sources are unsupported",
        400,
        { field: unsupported },
      );
    }
  }
  if (!financeContext || typeof financeContext !== "object" || Array.isArray(financeContext)) {
    throw new ContractViolation(
      "CURRENT_FINANCE_RESIDUAL_CONTEXT_REQUIRED",
      "settlement validation requires a current Finance residual context",
      409,
    );
  }
  if (financeContext.source !== "finance_bank_fact_residuals_v2") {
    throw new ContractViolation(
      "FINANCE_RESIDUAL_SOURCE_UNSUPPORTED",
      "settlement residual authority must be Finance Core",
      409,
    );
  }
  const providerRef = canonicalProviderRef(input.providerRef);
  const providerParty = assertProviderParty(
    providerRef,
    input.providerParty,
    "SETTLEMENT_PROVIDER_PROFILE_MISMATCH",
    "providerParty",
  );
  const sensitivity = requiredEnum(
    input.sensitivity,
    FINANCE_SENSITIVITY_CLASSES,
    "FINANCE_SENSITIVITY_UNSUPPORTED",
    "sensitivity",
  );
  const access = financeAccessContract(financeContext.access, sensitivity, "financeContext.access");
  const command = criticalCommandEnvelope(input.command);
  if (command.mutation !== "create") {
    throw new ContractViolation(
      "SETTLEMENT_RETRY_MUST_REPLAY_CREATE",
      "settlement retries must replay the original create command with the same idempotency key",
      409,
    );
  }
  const settlementSessionId = providerSettlementSessionIdentity({
    providerPartyId: providerParty.partyId,
    idempotencyKey: command.idempotencyKey,
  });
  if (input.settlementSessionId != null && input.settlementSessionId !== settlementSessionId) {
    throw new ContractViolation(
      "SETTLEMENT_SESSION_ID_NON_DETERMINISTIC",
      "settlementSessionId must be derived from Provider Party and idempotency key",
      409,
    );
  }
  const governance = providerGovernanceActors(input.actors, input.proposer, providerParty.partyId, true);
  const claimTargets = Object.freeze(requiredArray(
    input.claimTargets,
    "SETTLEMENT_CLAIM_TARGETS_REQUIRED",
    "claimTargets",
  ).map((target, index) => settlementClaimTargetContract(target, index, providerRef, sensitivity)));
  const targetByClaim = new Map();
  const targetByObligation = new Map();
  for (const target of claimTargets) {
    if (targetByClaim.has(target.providerClaimId) || targetByObligation.has(target.obligationId)) {
      throw new ContractViolation("SETTLEMENT_CLAIM_TARGET_DUPLICATE", "settlement claim targets must be unique", 409);
    }
    targetByClaim.set(target.providerClaimId, target);
    targetByObligation.set(target.obligationId, target);
  }
  const allocations = Object.freeze((input.allocations ?? []).map(
    (allocation, index) => allocationIntentContract(allocation, index, settlementSessionId),
  ));
  const currentResiduals = Object.freeze(requiredArray(
    financeContext.currentResiduals,
    "CURRENT_FINANCE_RESIDUALS_REQUIRED",
    "financeContext.currentResiduals",
  ).map((residual, index) => currentFinanceResidualContract(residual, index, sensitivity)));
  const currentResidualByFact = new Map();
  for (const residual of currentResiduals) {
    if (currentResidualByFact.has(residual.bankFactId)) {
      throw new ContractViolation("CURRENT_FINANCE_RESIDUAL_DUPLICATE", "current Finance residuals must be unique", 409);
    }
    currentResidualByFact.set(residual.bankFactId, residual);
  }
  const residualExpectations = Object.freeze(requiredArray(
    input.residualExpectations,
    "SETTLEMENT_RESIDUAL_EXPECTATIONS_REQUIRED",
    "residualExpectations",
  ).map(residualExpectationContract));
  const expectationByFact = new Map();
  for (const expectation of residualExpectations) {
    if (expectationByFact.has(expectation.bankFactId)) {
      throw new ContractViolation("SETTLEMENT_RESIDUAL_EXPECTATION_DUPLICATE", "residual expectations must be unique", 409);
    }
    expectationByFact.set(expectation.bankFactId, expectation);
    const current = currentResidualByFact.get(expectation.bankFactId);
    if (!current) {
      throw new ContractViolation("CURRENT_FINANCE_RESIDUAL_MISSING", "Finance did not return the referenced Bank Fact residual", 409);
    }
    if (expectation.expectedRevision !== current.revision
      || expectation.expectedUnallocatedAmountBefore.amountRial !== current.unallocatedAmount.amountRial) {
      throw new ContractViolation(
        "STALE_FINANCE_RESIDUAL",
        "settlement expectation does not match the current Finance residual and revision",
        409,
        { bankFactId: expectation.bankFactId },
      );
    }
  }
  const allocationIds = new Set();
  for (const allocation of allocations) {
    if (allocationIds.has(allocation.allocationIntentId)) {
      throw new ContractViolation("ALLOCATION_INTENT_DUPLICATE", "allocation intent IDs must be unique", 409);
    }
    allocationIds.add(allocation.allocationIntentId);
    const currentResidual = currentResidualByFact.get(allocation.bankFactId);
    const expectation = expectationByFact.get(allocation.bankFactId);
    if (!currentResidual || !expectation) {
      throw new ContractViolation("SETTLEMENT_BANK_FACT_UNKNOWN", "allocation references a Bank Fact without current Finance residual evidence");
    }
    const claimTarget = targetByClaim.get(allocation.providerClaimId);
    if (!claimTarget || claimTarget.obligationId !== allocation.obligationId) {
      throw new ContractViolation(
        "SETTLEMENT_CLAIM_TARGET_MISMATCH",
        "allocation must reference the explicit Provider Claim and canonical obligation pair",
        409,
      );
    }
    if (allocation.sensitivity !== sensitivity || allocation.sensitivity !== currentResidual.sensitivity) {
      throw new ContractViolation("FINANCE_ALLOCATION_PRIVACY_MISMATCH", "allocation crosses the Finance privacy boundary", 403);
    }
  }
  for (const expectation of residualExpectations) {
    const current = currentResidualByFact.get(expectation.bankFactId);
    const relevant = allocations.filter((allocation) => allocation.bankFactId === expectation.bankFactId);
    const applyAmount = sumRial(relevant.filter((item) => item.effectType === "apply").map((item) => item.amount), "allocations");
    const reversalAmount = sumRial(relevant.filter((item) => item.effectType === "reversal").map((item) => item.amount), "allocationReversals");
    const expectedAfter = current.unallocatedAmount.amountRial - applyAmount + reversalAmount;
    if (expectedAfter < 0 || expectedAfter > current.grossAmount.amountRial) {
      throw new ContractViolation("SETTLEMENT_BANK_FACT_OVERALLOCATION", "allocation intents exceed the effective bank fact residual", 409, {
        bankFactId: expectation.bankFactId,
      });
    }
    if (expectedAfter !== expectation.expectedUnallocatedAmountAfter.amountRial) {
      throw new ContractViolation(
        "SETTLEMENT_RESIDUAL_EXPECTATION_MISMATCH",
        "explicit expected residual must match the current Finance residual plus allocation effects",
        409,
        { bankFactId: expectation.bankFactId },
      );
    }
  }
  return Object.freeze({
    contractVersion: PROVIDER_CONTRACT_VERSION,
    settlementSessionId,
    providerRef,
    providerParty,
    sensitivity,
    claimTargets,
    residualExpectations,
    allocations,
    residualAuthority: "finance_bank_fact_residual_projection",
    financeSnapshotId: requiredString(
      financeContext.snapshotId,
      "FINANCE_RESIDUAL_SNAPSHOT_ID_REQUIRED",
      "financeContext.snapshotId",
    ),
    access,
    applyPrecondition: "finance_must_recheck_current_residual_and_revision",
    actors: governance.actors,
    proposer: governance.proposer,
    eventTime: canonicalEventTime(input.eventTime),
    command,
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
