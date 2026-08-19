import { ContractViolation, canonicalMoney } from "../contracts/party-event-money-time-v1.js";

const GENERAL_FINANCE_ACCESS = Object.freeze({
  scope: "general_finance",
  disclosure: "general_finance",
  managerPrivateInference: "forbidden",
});

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, `${field} is required`, 500, { field });
  return normalized;
}

function nonNegativeInteger(value, code, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ContractViolation(code, `${field} must be a non-negative safe integer`, 500, { field, value });
  }
  return value;
}

function irr(amount, field) {
  return canonicalMoney({
    amount: nonNegativeInteger(amount, "FINANCE_PROJECTION_MONEY_INVALID", field),
    currency: "IRR",
    inputUnit: "RIAL",
  });
}

export function projectGeneralBankFactResidual(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new ContractViolation(
      "GENERAL_FINANCE_RECORD_NOT_AVAILABLE",
      "general Finance record is not available",
      404,
    );
  }
  return Object.freeze({
    source: "finance_bank_fact_residuals_general_v2",
    bankFactId: requiredString(row.bank_fact_id, "BANK_FACT_ID_REQUIRED", "bank_fact_id"),
    financialAccountId: requiredString(
      row.financial_account_id,
      "FINANCIAL_ACCOUNT_ID_REQUIRED",
      "financial_account_id",
    ),
    direction: requiredString(row.direction, "BANK_FACT_DIRECTION_REQUIRED", "direction"),
    effectType: requiredString(row.effect_type, "BANK_FACT_EFFECT_TYPE_REQUIRED", "effect_type"),
    effectiveState: requiredString(row.effective_state, "BANK_FACT_EFFECTIVE_STATE_REQUIRED", "effective_state"),
    revision: nonNegativeInteger(row.revision, "BANK_FACT_REVISION_INVALID", "revision"),
    grossAmount: irr(row.gross_amount_rial, "gross_amount_rial"),
    allocatedAmount: irr(row.allocated_amount_rial, "allocated_amount_rial"),
    unallocatedAmount: irr(row.unallocated_amount_rial, "unallocated_amount_rial"),
    reconciliationState: requiredString(
      row.reconciliation_state,
      "BANK_FACT_RECONCILIATION_STATE_REQUIRED",
      "reconciliation_state",
    ),
    postingAt: requiredString(row.posting_at, "BANK_FACT_POSTING_AT_REQUIRED", "posting_at"),
    currency: "IRR",
    access: GENERAL_FINANCE_ACCESS,
  });
}

export function projectGeneralObligationBalance(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new ContractViolation(
      "GENERAL_FINANCE_RECORD_NOT_AVAILABLE",
      "general Finance record is not available",
      404,
    );
  }
  return Object.freeze({
    source: "finance_obligation_balances_general_v2",
    obligationId: requiredString(row.obligation_id, "FINANCE_OBLIGATION_ID_REQUIRED", "obligation_id"),
    recordKind: requiredString(row.record_kind, "FINANCE_RECORD_KIND_REQUIRED", "record_kind"),
    direction: requiredString(row.direction, "FINANCE_OBLIGATION_DIRECTION_REQUIRED", "direction"),
    effectType: requiredString(row.effect_type, "FINANCE_OBLIGATION_EFFECT_TYPE_REQUIRED", "effect_type"),
    recognitionState: requiredString(
      row.recognition_state,
      "FINANCE_OBLIGATION_RECOGNITION_STATE_REQUIRED",
      "recognition_state",
    ),
    effectiveState: requiredString(
      row.effective_state,
      "FINANCE_OBLIGATION_EFFECTIVE_STATE_REQUIRED",
      "effective_state",
    ),
    revision: nonNegativeInteger(row.revision, "FINANCE_OBLIGATION_REVISION_INVALID", "revision"),
    amount: irr(row.amount_rial, "amount_rial"),
    effectiveAmount: irr(row.effective_amount_rial, "effective_amount_rial"),
    allocatedAmount: irr(row.allocated_amount_rial, "allocated_amount_rial"),
    outstandingAmount: irr(row.outstanding_amount_rial, "outstanding_amount_rial"),
    currency: "IRR",
    access: GENERAL_FINANCE_ACCESS,
  });
}

export function financeResidualContextFromGeneralProjections(projections, snapshotId) {
  if (!Array.isArray(projections) || projections.length === 0) {
    throw new ContractViolation(
      "CURRENT_FINANCE_RESIDUALS_REQUIRED",
      "at least one current Finance residual is required",
      409,
    );
  }
  return Object.freeze({
    source: "finance_bank_fact_residuals_v2",
    snapshotId: requiredString(snapshotId, "FINANCE_RESIDUAL_SNAPSHOT_ID_REQUIRED", "snapshotId"),
    access: Object.freeze({ scope: "general_finance" }),
    currentResiduals: Object.freeze(projections.map((projection) => Object.freeze({
      bankFactId: projection.bankFactId,
      direction: projection.direction,
      effectType: projection.effectType,
      effectiveState: projection.effectiveState,
      sensitivity: "financial",
      revision: projection.revision,
      grossAmount: Object.freeze({ amount: projection.grossAmount.amountRial, currency: "IRR", inputUnit: "RIAL" }),
      allocatedAmount: Object.freeze({ amount: projection.allocatedAmount.amountRial, currency: "IRR", inputUnit: "RIAL" }),
      unallocatedAmount: Object.freeze({ amount: projection.unallocatedAmount.amountRial, currency: "IRR", inputUnit: "RIAL" }),
    }))),
  });
}

export { GENERAL_FINANCE_ACCESS };
