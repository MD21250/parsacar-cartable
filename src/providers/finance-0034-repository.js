import { ContractViolation } from "../contracts/party-event-money-time-v1.js";
import {
  projectGeneralBankFactResidual,
  projectGeneralObligationBalance,
} from "./finance-projections.js";

export const PROVIDER_FINANCE_COMMAND_TYPE = "provider.finance.allocate.general.v1";

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, `${field} is required`, 500, { field });
  return normalized;
}

function requireMethod(value, method, code) {
  if (!value || typeof value[method] !== "function") {
    throw new ContractViolation(code, `Finance atomic port must implement ${method}`, 500, { method });
  }
}

function normalizeExpectedObligations(value, claimTargets) {
  if (!Array.isArray(value) || value.length !== claimTargets.length) {
    throw new ContractViolation(
      "EXPECTED_OBLIGATION_STATES_REQUIRED",
      "every settlement claim target requires one expected Finance obligation state",
      400,
    );
  }
  const expected = new Map();
  for (const [index, item] of value.entries()) {
    const obligationId = requiredString(
      item?.obligationId,
      "FINANCE_OBLIGATION_ID_REQUIRED",
      `expectedObligations[${index}].obligationId`,
    );
    if (expected.has(obligationId)) {
      throw new ContractViolation("EXPECTED_OBLIGATION_DUPLICATE", "expected obligation IDs must be unique", 409);
    }
    if (!Number.isSafeInteger(item?.expectedRevision) || item.expectedRevision < 0) {
      throw new ContractViolation(
        "FINANCE_OBLIGATION_EXPECTED_REVISION_INVALID",
        "expected obligation revision must be a non-negative integer",
        400,
      );
    }
    const amount = item?.expectedOutstandingAmount;
    if (!amount || amount.currency !== "IRR" || amount.inputUnit !== "RIAL"
      || !Number.isSafeInteger(amount.amount) || amount.amount < 0) {
      throw new ContractViolation(
        "FINANCE_OBLIGATION_EXPECTED_OUTSTANDING_INVALID",
        "expected outstanding amount must be a non-negative integer IRR/RIAL value",
        400,
      );
    }
    expected.set(obligationId, Object.freeze({
      obligationId,
      expectedRevision: item.expectedRevision,
      expectedOutstandingAmountRial: amount.amount,
    }));
  }
  for (const target of claimTargets) {
    if (!expected.has(target.obligationId)) {
      throw new ContractViolation(
        "EXPECTED_OBLIGATION_STATE_MISSING",
        "every settlement target must have an exact expected obligation state",
        400,
        { obligationId: target.obligationId },
      );
    }
  }
  return expected;
}

function validateTrustedCommandContext(context) {
  if (!context || typeof context !== "object" || Array.isArray(context)) {
    throw new ContractViolation("TRUSTED_FINANCE_COMMAND_CONTEXT_REQUIRED", "trusted Finance command context is required", 500);
  }
  if (context.scope !== "general_finance"
    || context.providerCommandAuthority !== "granted"
    || context.financeAllocationAuthority !== "granted") {
    throw new ContractViolation("GENERAL_FINANCE_ALLOCATION_NOT_AUTHORIZED", "general Finance allocation is not authorized", 403);
  }
  const idempotency = context.idempotency;
  if (!idempotency || typeof idempotency !== "object" || Array.isArray(idempotency)) {
    throw new ContractViolation("TRUSTED_IDEMPOTENCY_CONTEXT_REQUIRED", "trusted idempotency context is required", 500);
  }
  return Object.freeze({
    canonicalSubjectId: requiredString(
      context.canonicalSubjectId,
      "CANONICAL_AUTH_SUBJECT_REQUIRED",
      "canonicalSubjectId",
    ),
    canonicalAuditActorSubjectId: requiredString(
      context.canonicalAuditActorSubjectId,
      "CANONICAL_AUDIT_ACTOR_REQUIRED",
      "canonicalAuditActorSubjectId",
    ),
    physicalScopedIdempotencyKey: requiredString(
      idempotency.physicalScopedIdempotencyKey,
      "PHYSICAL_SCOPED_IDEMPOTENCY_KEY_REQUIRED",
      "idempotency.physicalScopedIdempotencyKey",
    ),
    requestFingerprint: requiredString(
      idempotency.requestFingerprint,
      "REQUEST_FINGERPRINT_REQUIRED",
      "idempotency.requestFingerprint",
    ),
  });
}

function genericUnavailable(details = undefined) {
  return new ContractViolation(
    "GENERAL_FINANCE_RECORD_NOT_AVAILABLE",
    "general Finance record is not available",
    404,
    details,
  );
}

function translatePersistenceError(error) {
  if (error instanceof ContractViolation) return error;
  const message = String(error?.message || error || "");
  if (/overallocation/i.test(message)) {
    return new ContractViolation(
      "FINANCE_ALLOCATION_OVERALLOCATION",
      "Finance rejected an over-allocation",
      409,
    );
  }
  if (/effective bank fact|effective obligation|direction incompatible|invalid allocation reversal/i.test(message)) {
    return new ContractViolation(
      "FINANCE_ALLOCATION_PRECONDITION_FAILED",
      "Finance allocation preconditions changed",
      409,
    );
  }
  return error;
}

export function defineFinance0034AtomicPort(port) {
  for (const [method, code] of [
    ["readOne", "FINANCE_READ_ONE_PORT_REQUIRED"],
    ["readAll", "FINANCE_READ_ALL_PORT_REQUIRED"],
    ["transaction", "FINANCE_TRANSACTION_PORT_REQUIRED"],
  ]) requireMethod(port, method, code);
  return port;
}

export function createFinance0034Repository({ financeAtomicPort, idFactory }) {
  const store = defineFinance0034AtomicPort(financeAtomicPort);
  if (typeof idFactory !== "function") {
    throw new ContractViolation("FINANCE_ID_FACTORY_REQUIRED", "Finance ID factory is required", 500);
  }

  async function residual(bankFactId, client = store) {
    const row = await client.readOne(
      `SELECT bank_fact_id,financial_account_id,direction,effect_type,gross_amount_rial,
        allocated_amount_rial,unallocated_amount_rial,reconciliation_state,posting_at,revision,effective_state
       FROM finance_bank_fact_residuals_general_v2 WHERE bank_fact_id=?`,
      [bankFactId],
    );
    if (!row) throw genericUnavailable();
    return projectGeneralBankFactResidual(row);
  }

  async function obligation(obligationId, client = store) {
    const row = await client.readOne(
      `SELECT obligation_id,record_kind,direction,effect_type,amount_rial,effective_amount_rial,
        allocated_amount_rial,outstanding_amount_rial,recognition_state,effective_state,revision
       FROM finance_obligation_balances_general_v2 WHERE obligation_id=?`,
      [obligationId],
    );
    if (!row) throw genericUnavailable();
    return projectGeneralObligationBalance(row);
  }

  async function providerObligation(obligationId, providerPartyId, client = store) {
    const normalizedProviderPartyId = requiredString(
      providerPartyId,
      "PROVIDER_PARTY_ID_REQUIRED",
      "providerPartyId",
    );
    const row = await client.readOne(
      `SELECT b.obligation_id,b.record_kind,b.direction,b.effect_type,b.amount_rial,b.effective_amount_rial,
        b.allocated_amount_rial,b.outstanding_amount_rial,b.recognition_state,b.effective_state,b.revision
       FROM finance_obligation_balances_general_v2 b
       WHERE b.obligation_id=?
         AND EXISTS (SELECT 1 FROM finance_obligation_parties_v2 p
           WHERE p.obligation_id=b.obligation_id AND p.party_id=? AND p.party_role='provider')
         AND EXISTS (SELECT 1 FROM finance_obligation_parties_v2 p
           WHERE p.obligation_id=b.obligation_id AND p.party_id=? AND p.party_role='creditor')
         AND EXISTS (SELECT 1 FROM finance_obligation_parties_v2 p
           WHERE p.obligation_id=b.obligation_id AND p.party_id=? AND p.party_role='current_account_party')`,
      [obligationId, normalizedProviderPartyId, normalizedProviderPartyId, normalizedProviderPartyId],
    );
    if (!row) throw genericUnavailable();
    return projectGeneralObligationBalance(row);
  }

  async function validateObligationScope(target, expected, providerPartyId, client) {
    const row = await client.readOne(
      `SELECT b.obligation_id,b.direction,b.record_kind,b.effective_state,b.revision,b.outstanding_amount_rial,
        c.ownership_cycle_id,cycle.vehicle_id
       FROM finance_obligation_balances_general_v2 b
       JOIN finance_obligation_cycles_v2 c ON c.obligation_id=b.obligation_id
       JOIN vehicle_ownership_cycles cycle ON cycle.id=c.ownership_cycle_id
       WHERE b.obligation_id=? AND c.ownership_cycle_id=? AND cycle.vehicle_id=?
         AND EXISTS (SELECT 1 FROM finance_obligation_parties_v2 p
           WHERE p.obligation_id=b.obligation_id AND p.party_id=? AND p.party_role='provider')
         AND EXISTS (SELECT 1 FROM finance_obligation_parties_v2 p
           WHERE p.obligation_id=b.obligation_id AND p.party_id=? AND p.party_role='creditor')
         AND EXISTS (SELECT 1 FROM finance_obligation_parties_v2 p
           WHERE p.obligation_id=b.obligation_id AND p.party_id=? AND p.party_role='current_account_party')`,
      [
        target.obligationId,
        target.serviceOrderRef.ownershipCycleId,
        target.serviceOrderRef.vehicleAssetId,
        providerPartyId,
        providerPartyId,
        providerPartyId,
      ],
    );
    if (!row) throw genericUnavailable();
    if (row.direction !== "payable" || !["confirmed", "settled"].includes(row.effective_state)) {
      throw new ContractViolation(
        "PROVIDER_FINANCE_OBLIGATION_NOT_ALLOCATABLE",
        "Provider settlement requires an effective payable Finance obligation",
        409,
      );
    }
    if (row.revision !== expected.expectedRevision
      || row.outstanding_amount_rial !== expected.expectedOutstandingAmountRial) {
      throw new ContractViolation(
        "STALE_FINANCE_OBLIGATION",
        "Finance obligation revision or residual changed",
        409,
        { obligationId: target.obligationId },
      );
    }
  }

  async function readReceipt(client, physicalKey) {
    return client.readOne(
      `SELECT id,request_fingerprint,state,target_id
       FROM finance_idempotency_receipts_v2 WHERE command_type=? AND idempotency_key=?`,
      [PROVIDER_FINANCE_COMMAND_TYPE, physicalKey],
    );
  }

  async function replayResult(client, receipt, intent) {
    if (receipt.request_fingerprint !== intent.trusted.requestFingerprint) {
      throw new ContractViolation(
        "IDEMPOTENCY_KEY_REUSED",
        "idempotency key was reused with a different request",
        409,
      );
    }
    if (receipt.state !== "completed" || receipt.target_id !== intent.settlementSessionId) {
      throw new ContractViolation(
        "IDEMPOTENCY_RESULT_INCOMPLETE",
        "previous Finance command is not a completed replayable allocation session",
        409,
      );
    }
    const rows = await client.readAll(
      `SELECT id,bank_fact_id,obligation_id,effect_type,amount_rial,reversal_of_allocation_id,reason,revision
       FROM finance_allocations_v2 WHERE idempotency_receipt_id=? ORDER BY id`,
      [receipt.id],
    );
    const expectedIds = [...intent.allocations.map((item) => item.allocationIntentId)].sort();
    const actualIds = rows.map((row) => row.id).sort();
    if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
      throw new ContractViolation(
        "IDEMPOTENCY_RESULT_MISMATCH",
        "completed Finance receipt does not match the requested allocation identities",
        409,
      );
    }
    return rows;
  }

  async function findGeneralAllocationReplay(replayRequest, trustedContext) {
    const trusted = validateTrustedCommandContext(trustedContext);
    const request = replayRequest && typeof replayRequest === "object" && !Array.isArray(replayRequest)
      ? replayRequest
      : {};
    const settlementSessionId = requiredString(
      request.settlementSessionId,
      "SETTLEMENT_SESSION_ID_REQUIRED",
      "settlementSessionId",
    );
    const allocations = Array.isArray(request.allocations) ? request.allocations : [];
    const intent = Object.freeze({ settlementSessionId, allocations: Object.freeze(allocations), trusted });
    const previous = await readReceipt(store, trusted.physicalScopedIdempotencyKey);
    if (!previous) return null;
    const rows = await replayResult(store, previous, intent);
    return resultFromRows(store, intent, rows, true);
  }

  async function resultFromRows(client, intent, rows, replay) {
    const bankFactIds = [...new Set(intent.allocations.map((item) => item.bankFactId))];
    const obligationIds = [...new Set(intent.allocations.map((item) => item.obligationId))];
    const bankFactResiduals = [];
    const obligationBalances = [];
    for (const id of bankFactIds) bankFactResiduals.push(await residual(id, client));
    for (const id of obligationIds) obligationBalances.push(await obligation(id, client));
    return Object.freeze({
      state: replay ? "idempotent_replay" : "applied",
      settlementSessionId: intent.settlementSessionId,
      allocations: Object.freeze(rows.map((row) => Object.freeze({
        allocationIntentId: row.id,
        financeAllocationId: row.id,
        bankFactId: row.bank_fact_id,
        obligationId: row.obligation_id,
        effectType: row.effect_type,
        amount: Object.freeze({ amountRial: row.amount_rial, currency: "IRR" }),
        revision: row.revision,
        ...(row.reversal_of_allocation_id ? { reversalOfAllocationId: row.reversal_of_allocation_id } : {}),
        ...(row.reason ? { reason: row.reason } : {}),
      }))),
      bankFactResiduals: Object.freeze(bankFactResiduals),
      obligationBalances: Object.freeze(obligationBalances),
      idempotentReplay: replay,
    });
  }

  async function applyGeneralAllocationSession(intent, expectedObligationStates, trustedContext) {
    const trusted = validateTrustedCommandContext(trustedContext);
    const expected = normalizeExpectedObligations(expectedObligationStates, intent.claimTargets);
    const transactionIntent = Object.freeze({ ...intent, trusted });

    if (intent.allocations.length === 0) {
      return Object.freeze({
        state: "no_effect",
        settlementSessionId: intent.settlementSessionId,
        allocations: Object.freeze([]),
        bankFactResiduals: Object.freeze([]),
        obligationBalances: Object.freeze([]),
        idempotentReplay: false,
      });
    }

    try {
      return await store.transaction(async (client) => {
        const previous = await readReceipt(client, trusted.physicalScopedIdempotencyKey);
        if (previous) {
          const replayRows = await replayResult(client, previous, transactionIntent);
          return resultFromRows(client, transactionIntent, replayRows, true);
        }

        const expectations = new Map(intent.residualExpectations.map((item) => [item.bankFactId, item]));
        for (const expectation of intent.residualExpectations) {
          const current = await residual(expectation.bankFactId, client);
          if (current.direction !== "outflow" || current.effectType !== "posting" || current.effectiveState !== "active") {
            throw new ContractViolation(
              "PROVIDER_BANK_FACT_NOT_ALLOCATABLE",
              "Provider settlement requires an active outflow posting Bank Fact",
              409,
            );
          }
          if (current.revision !== expectation.expectedRevision
            || current.unallocatedAmount.amountRial !== expectation.expectedUnallocatedAmountBefore.amountRial) {
            throw new ContractViolation(
              "STALE_FINANCE_RESIDUAL",
              "Finance Bank Fact revision or residual changed",
              409,
              { bankFactId: expectation.bankFactId },
            );
          }
        }
        for (const target of intent.claimTargets) {
          await validateObligationScope(
            target,
            expected.get(target.obligationId),
            intent.providerParty.partyId,
            client,
          );
        }

        const receiptId = requiredString(idFactory("idempotency_receipt"), "FINANCE_RECEIPT_ID_REQUIRED", "receiptId");
        await client.run(
          `INSERT INTO finance_idempotency_receipts_v2
            (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,
             created_by_subject_id)
           VALUES (?,?,?,?, 'pending','allocation_session',?,0,?)`,
          [
            receiptId,
            PROVIDER_FINANCE_COMMAND_TYPE,
            trusted.physicalScopedIdempotencyKey,
            trusted.requestFingerprint,
            intent.settlementSessionId,
            trusted.canonicalSubjectId,
          ],
        );

        const inserted = [];
        for (const allocation of intent.allocations) {
          const expectation = expectations.get(allocation.bankFactId);
          if (!expectation) {
            throw new ContractViolation("SETTLEMENT_BANK_FACT_UNKNOWN", "allocation has no residual expectation", 409);
          }
          await client.run(
            `INSERT INTO finance_allocations_v2
              (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,
               reversal_of_allocation_id,reason,revision,idempotency_receipt_id,created_by_subject_id)
             VALUES (?,?,?,?,?,'IRR','active',?,?,0,?,?)`,
            [
              allocation.allocationIntentId,
              allocation.bankFactId,
              allocation.obligationId,
              allocation.effectType,
              allocation.amount.amountRial,
              allocation.reversalOfAllocationId ?? null,
              allocation.reason ?? null,
              receiptId,
              trusted.canonicalSubjectId,
            ],
          );
          await client.run(
            `INSERT INTO finance_audit_events_v2
              (id,target_kind,target_id,action,from_revision,to_revision,actor_subject_id,reason_code,
               idempotency_receipt_id)
             VALUES (?,'allocation',?,'create',NULL,0,?,'provider_general_allocation',?)`,
            [
              requiredString(idFactory("audit_event"), "FINANCE_AUDIT_ID_REQUIRED", "auditId"),
              allocation.allocationIntentId,
              trusted.canonicalAuditActorSubjectId,
              receiptId,
            ],
          );
          inserted.push({
            id: allocation.allocationIntentId,
            bank_fact_id: allocation.bankFactId,
            obligation_id: allocation.obligationId,
            effect_type: allocation.effectType,
            amount_rial: allocation.amount.amountRial,
            reversal_of_allocation_id: allocation.reversalOfAllocationId ?? null,
            reason: allocation.reason ?? null,
            revision: 0,
          });
        }

        for (const expectation of intent.residualExpectations) {
          const current = await residual(expectation.bankFactId, client);
          if (current.unallocatedAmount.amountRial !== expectation.expectedUnallocatedAmountAfter.amountRial) {
            throw new ContractViolation(
              "FINANCE_RESIDUAL_POSTCONDITION_FAILED",
              "Finance residual after allocation does not match the accepted intent",
              409,
              { bankFactId: expectation.bankFactId },
            );
          }
        }
        await client.run(
          `UPDATE finance_idempotency_receipts_v2
           SET state='completed',target_revision=0,result_hash=?,completed_at=CURRENT_TIMESTAMP WHERE id=?`,
          [trusted.requestFingerprint, receiptId],
        );
        return resultFromRows(client, transactionIntent, inserted, false);
      });
    } catch (error) {
      throw translatePersistenceError(error);
    }
  }

  return Object.freeze({
    getGeneralBankFactResidual: residual,
    getGeneralObligationBalance: providerObligation,
    findGeneralAllocationReplay,
    applyGeneralAllocationSession,
  });
}
