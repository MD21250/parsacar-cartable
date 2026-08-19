import { ContractViolation } from "../contracts/party-event-money-time-v1.js";
import {
  providerAllocationIntentIdentity,
  providerSettlementSessionIdentity,
  providerSettlementSessionIntentContract,
} from "./contracts.js";
import { financeResidualContextFromGeneralProjections } from "./finance-projections.js";

const FORBIDDEN_PROVIDER_AUTHORITY_FIELDS = Object.freeze([
  "authSubjectId",
  "subjectId",
  "canonicalSubjectId",
  "auditActor",
  "auditActorSubjectId",
  "canonicalAuditActorSubjectId",
  "physicalIdempotencyKey",
  "physicalScopedIdempotencyKey",
  "requestFingerprint",
]);

const UNSUPPORTED_SETTLEMENT_FIELDS = Object.freeze([
  "advance",
  "advances",
  "barter",
  "offset",
  "offsets",
  "credit",
  "credits",
  "nonBankSettlement",
  "nonBankSettlements",
  "settlementSources",
]);

function requiredObject(value, code, message) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ContractViolation(code, message, 400);
  }
  return value;
}

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, `${field} is required`, 400, { field });
  return normalized;
}

function requireMethod(value, method, code) {
  if (!value || typeof value[method] !== "function") {
    throw new ContractViolation(code, `trusted Security boundary must implement ${method}`, 500, { method });
  }
}

function assertGeneralOnly(settlement) {
  if (settlement.sensitivity !== "financial") {
    throw new ContractViolation(
      "GENERAL_FINANCE_RECORD_NOT_AVAILABLE",
      "general Finance record is not available",
      404,
    );
  }
  for (const field of FORBIDDEN_PROVIDER_AUTHORITY_FIELDS) {
    if (field in settlement) {
      throw new ContractViolation(
        "PROVIDER_SERVER_AUTHORITY_FIELD_FORBIDDEN",
        "Provider payload cannot supply authenticated subject, audit actor, or physical idempotency authority",
        400,
        { field },
      );
    }
  }
  for (const field of UNSUPPORTED_SETTLEMENT_FIELDS) {
    if (field in settlement) {
      throw new ContractViolation(
        "PROVIDER_NON_BANK_SETTLEMENT_UNSUPPORTED",
        "only canonical Bank Fact allocation is supported",
        400,
        { field },
      );
    }
  }
  for (const [index, allocation] of (settlement.allocations ?? []).entries()) {
    const amount = allocation?.amount;
    if (!amount || amount.currency !== "IRR" || amount.inputUnit !== "RIAL"
      || !Number.isSafeInteger(amount.amount) || amount.amount <= 0) {
      throw new ContractViolation(
        "FINANCE_ALLOCATION_CANONICAL_IRR_REQUIRED",
        "allocation amount must be a positive integer IRR/RIAL value",
        400,
        { field: `allocations[${index}].amount` },
      );
    }
  }
}

function validateGeneralReadGrant(grant) {
  if (!grant || grant.scope !== "general_finance" || grant.readAuthority !== "granted") {
    throw new ContractViolation("GENERAL_FINANCE_READ_NOT_AUTHORIZED", "general Finance read is not authorized", 403);
  }
}

function validateGeneralAllocationGrant(grant) {
  if (!grant || grant.scope !== "general_finance"
    || grant.providerCommandAuthority !== "granted"
    || grant.financeAllocationAuthority !== "granted") {
    throw new ContractViolation("GENERAL_FINANCE_ALLOCATION_NOT_AUTHORIZED", "general Finance allocation is not authorized", 403);
  }
  return grant;
}

export function defineProviderFinanceSecurityBoundary(boundary) {
  requireMethod(boundary, "authorizeGeneralFinanceRead", "PROVIDER_FINANCE_SECURITY_READ_PORT_REQUIRED");
  requireMethod(boundary, "authorizeGeneralProviderAllocation", "PROVIDER_FINANCE_SECURITY_WRITE_PORT_REQUIRED");
  return boundary;
}

export function createProviderFinanceGeneralAllocationAdapter({ repository, securityBoundary }) {
  if (!repository || typeof repository !== "object" || Array.isArray(repository)) {
    throw new ContractViolation("PROVIDER_FINANCE_REPOSITORY_REQUIRED", "Provider Finance repository is required", 500);
  }
  for (const method of [
    "getGeneralBankFactResidual",
    "getGeneralObligationBalance",
    "findGeneralAllocationReplay",
    "applyGeneralAllocationSession",
  ]) {
    if (typeof repository[method] !== "function") {
      throw new ContractViolation("PROVIDER_FINANCE_REPOSITORY_METHOD_REQUIRED", `repository must implement ${method}`, 500);
    }
  }
  const security = defineProviderFinanceSecurityBoundary(securityBoundary);

  async function getCurrentBankFactResidualProjection(input) {
    const request = requiredObject(input, "PROVIDER_FINANCE_READ_REQUIRED", "Bank Fact residual read request is required");
    const bankFactId = requiredString(request.bankFactId, "BANK_FACT_ID_REQUIRED", "bankFactId");
    const grant = await security.authorizeGeneralFinanceRead({
      securityContext: request.securityContext,
      resourceKind: "bank_fact_residual",
      resourceId: bankFactId,
    });
    validateGeneralReadGrant(grant);
    return repository.getGeneralBankFactResidual(bankFactId);
  }

  async function getObligationBalanceProjection(input) {
    const request = requiredObject(input, "PROVIDER_FINANCE_READ_REQUIRED", "obligation balance read request is required");
    const obligationId = requiredString(request.obligationId, "FINANCE_OBLIGATION_ID_REQUIRED", "obligationId");
    const providerPartyId = requiredString(request.providerPartyId, "PROVIDER_PARTY_ID_REQUIRED", "providerPartyId");
    const grant = await security.authorizeGeneralFinanceRead({
      securityContext: request.securityContext,
      resourceKind: "obligation_balance",
      resourceId: obligationId,
      providerPartyId,
    });
    validateGeneralReadGrant(grant);
    return repository.getGeneralObligationBalance(obligationId, providerPartyId);
  }

  async function submitProviderAllocationIntent(input) {
    const request = requiredObject(
      input,
      "PROVIDER_ALLOCATION_APPLICATION_REQUEST_REQUIRED",
      "Provider allocation application request is required",
    );
    const settlement = requiredObject(
      request.settlement,
      "SETTLEMENT_SESSION_INTENT_REQUIRED",
      "Provider settlement intent is required",
    );
    assertGeneralOnly(settlement);

    const providerPartyId = requiredString(
      settlement.providerRef?.providerParty?.partyId,
      "PROVIDER_PARTY_ID_REQUIRED",
      "settlement.providerRef.providerParty.partyId",
    );
    const bankFactIds = [...new Set([
      ...(settlement.residualExpectations ?? []).map((item) => item.bankFactId),
      ...(settlement.allocations ?? []).map((item) => item.bankFactId),
    ])];
    if (bankFactIds.length === 0) {
      throw new ContractViolation("SETTLEMENT_BANK_FACT_REQUIRED", "settlement requires a canonical Bank Fact", 400);
    }

    const settlementSessionId = providerSettlementSessionIdentity({
      providerPartyId,
      idempotencyKey: settlement.command?.idempotencyKey,
    });
    const replayAllocations = Object.freeze((settlement.allocations ?? []).map((allocation) => Object.freeze({
      allocationIntentId: providerAllocationIntentIdentity({
        settlementSessionId,
        allocationLineKey: allocation.allocationLineKey,
      }),
      bankFactId: requiredString(allocation.bankFactId, "BANK_FACT_ID_REQUIRED", "allocation.bankFactId"),
      obligationId: requiredString(
        allocation.obligationId,
        "FINANCE_OBLIGATION_ID_REQUIRED",
        "allocation.obligationId",
      ),
    })));
    const trustedGrant = validateGeneralAllocationGrant(
      await security.authorizeGeneralProviderAllocation({
        securityContext: request.securityContext,
        providerProfileId: requiredString(
          settlement.providerRef?.providerProfileId,
          "PROVIDER_PROFILE_ID_REQUIRED",
          "settlement.providerRef.providerProfileId",
        ),
        providerPartyId,
        settlementSessionId,
        bankFactIds: Object.freeze([...bankFactIds]),
        obligationIds: Object.freeze((settlement.claimTargets ?? []).map((target) => target.obligationId)),
        providerCommand: settlement.command,
      }),
    );

    const replay = await repository.findGeneralAllocationReplay({
      settlementSessionId,
      allocations: replayAllocations,
    }, trustedGrant);
    if (replay) return replay;

    const currentResiduals = [];
    for (const bankFactId of bankFactIds) {
      currentResiduals.push(await repository.getGeneralBankFactResidual(bankFactId));
    }
    const financeContext = financeResidualContextFromGeneralProjections(
      currentResiduals,
      `finance-general-0034:${currentResiduals.map((item) => `${item.bankFactId}:${item.revision}:${item.unallocatedAmount.amountRial}`).join("|")}`,
    );
    const intent = providerSettlementSessionIntentContract(settlement, financeContext);

    return repository.applyGeneralAllocationSession(
      intent,
      request.expectedObligations,
      trustedGrant,
    );
  }

  return Object.freeze({
    getCurrentBankFactResidualProjection,
    getObligationBalanceProjection,
    submitProviderAllocationIntent,
  });
}
