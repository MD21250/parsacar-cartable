const PREFIX = "/api/r1/g03";

export const R1_G03_SCHEMA_VERSION = "0039-r1-g03-third-party-reversal";
export const R1_G03_READ_MODEL_VERSION = "r1-g03-reconciliation-v1";

export const R1_G03_ROLES = Object.freeze({
  MANAGEMENT: "ROLE-MANAGEMENT",
  FINANCE: "ROLE-FINANCE",
});

export const R1_G03_CAPABILITIES = Object.freeze({
  READ: "r1.g03.finance.read",
  WRITE: "r1.g03.finance.write",
});

const ENABLED_ROLES = new Set(Object.values(R1_G03_ROLES));
const AUTHORITY_FIELDS = new Set([
  "actorSubjectId", "createdBySubjectId", "organizationId", "membershipId", "role", "roles",
  "capabilities", "permissions", "authorization", "scope", "buyerRole", "payerRole",
  "recipientRole", "recordedBySubjectId",
]);
const SYNTHETIC_PB01_ACCOUNT = Object.freeze({
  id: "account-pb01",
  canonicalIdentityKey: "synthetic:pb01",
  sourceType: "synthetic_fixture",
  sourceReference: "PB-01",
  accountKind: "bank",
  privacyClass: "financial",
  currency: "IRR",
});

class ApiError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function isR1G03Path(pathname) {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

export async function handleR1G03Api(request, env, profile) {
  const url = new URL(request.url);
  if (!isR1G03Path(url.pathname)) return null;
  if (!env?.DB?.prepare) return internalError();

  try {
    const authorization = await effectiveAuthorization(env.DB, profile.id, new Date().toISOString());
    if (!authorization || !ENABLED_ROLES.has(authorization.role)
      || !authorization.capabilities.has(R1_G03_CAPABILITIES.READ)) return unavailable();
    const actor = Object.freeze({ subjectId: String(profile.id), ...authorization });

    if (url.pathname === `${PREFIX}/role` && request.method === "GET") {
      return json({
        schemaVersion: R1_G03_SCHEMA_VERSION,
        readModelVersion: R1_G03_READ_MODEL_VERSION,
        subjectId: actor.subjectId,
        organizationId: actor.organizationId,
        membershipId: actor.membershipId,
        role: actor.role,
        capabilities: {
          read: true,
          write: canWrite(actor),
        },
      });
    }

    const reconciliation = url.pathname.match(/^\/api\/r1\/g03\/cycles\/([^/]+)\/reconciliation$/);
    if (reconciliation && request.method === "GET") {
      const ownershipCycleId = decodeURIComponent(reconciliation[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      return json(await loadReconciliation(env.DB, actor, ownershipCycleId));
    }

    const party = url.pathname.match(/^\/api\/r1\/g03\/parties\/([^/]+)$/);
    if (party && request.method === "GET") {
      return json(await loadPartyPage(env.DB, actor, decodeURIComponent(party[1])));
    }

    requireWrite(actor);

    const relationship = url.pathname.match(/^\/api\/r1\/g03\/cycles\/([^/]+)\/payer-relationships$/);
    if (relationship && request.method === "POST") {
      const ownershipCycleId = decodeURIComponent(relationship[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      return json(await createRelationship(request, env.DB, actor, ownershipCycleId), 201);
    }

    const erroneous = url.pathname.match(/^\/api\/r1\/g03\/relationships\/([^/]+)\/erroneous-bank-facts$/);
    if (erroneous && request.method === "POST") {
      return json(await createBankFact(request, env.DB, actor,
        decodeURIComponent(erroneous[1]), "erroneous_original"), 201);
    }

    const reversal = url.pathname.match(/^\/api\/r1\/g03\/bank-facts\/([^/]+)\/reversal$/);
    if (reversal && request.method === "POST") {
      return json(await reverseBankFact(request, env.DB, actor,
        decodeURIComponent(reversal[1])), 201);
    }

    const valid = url.pathname.match(/^\/api\/r1\/g03\/relationships\/([^/]+)\/valid-bank-facts$/);
    if (valid && request.method === "POST") {
      return json(await createBankFact(request, env.DB, actor,
        decodeURIComponent(valid[1]), "valid"), 201);
    }

    const allocation = url.pathname.match(/^\/api\/r1\/g03\/relationships\/([^/]+)\/allocations$/);
    if (allocation && request.method === "POST") {
      return json(await createAllocation(request, env.DB, actor,
        decodeURIComponent(allocation[1])), 201);
    }

    return unavailable();
  } catch (error) {
    if (error instanceof ApiError) return apiError(error);
    const mapped = mapDatabaseError(String(error?.message || error));
    if (mapped) return apiError(mapped);
    console.error("R1 G03 request failure");
    return internalError();
  }
}

async function createRelationship(request, db, actor, ownershipCycleId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedStateRevision = requiredStateRevision(body.expectedStateRevision);
  const eventId = requiredText(body.eventId, "eventId", 180);
  const buyerPartyId = requiredText(body.buyerPartyId, "buyerPartyId", 160);
  const payerPartyId = requiredText(body.payerPartyId, "payerPartyId", 160);
  const recipientPartyId = requiredText(body.recipientPartyId, "recipientPartyId", 160);
  const accountId = requiredText(body.accountId, "accountId", 160);
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const businessOccurredOn = requiredBusinessDate(body.businessOccurredOn, "businessOccurredOn");
  const authorizationReference = requiredText(body.authorizationReference, "authorizationReference", 500);
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  if (buyerPartyId === payerPartyId) {
    throw new ApiError("R1_G03_THIRD_PARTY_REQUIRED", 409,
      "پرداخت‌کننده شخص ثالث باید هویتی جدا از خریدار داشته باشد");
  }
  if (accountId !== SYNTHETIC_PB01_ACCOUNT.id) throw accountMismatch();
  const commandType = "r1_g03.relationship.create";
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId, organizationId: actor.organizationId,
    ownershipCycleId, eventId, buyerPartyId, payerPartyId, recipientPartyId, accountId,
    amountRial, businessOccurredOn, authorizationReference, sourceReference, expectedStateRevision });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadReconciliation(db, actor, ownershipCycleId), true);
  await requireExpectedState(db, ownershipCycleId, expectedStateRevision);
  const event = await requireSaleEvent(db, ownershipCycleId, eventId, businessOccurredOn);
  await requireActiveParty(db, buyerPartyId);
  await requireActiveParty(db, payerPartyId);
  await requireActiveParty(db, recipientPartyId);
  await requirePb01Account(db, accountId, recipientPartyId);

  const commandReceiptId = await stableId("command", `${commandType}:${key}`);
  const financeReceiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const obligationId = await stableId("obligation", `${commandType}:${key}`);
  const relationshipId = await stableId("relationship", `${commandType}:${key}`);
  const financeAuditId = await stableId("finance-audit", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const sourceIdentity = `r1-g03:${actor.organizationId}:${ownershipCycleId}:third-party-sale`;

  try {
    await db.batch([
      commandReceiptInsertGuarded(db, commandReceiptId, commandType, key, fingerprint,
        actor, ownershipCycleId, expectedStateRevision),
      financeReceiptInsertBound(db, financeReceiptId, commandType, key, fingerprint,
        actor.subjectId, commandReceiptId),
      db.prepare(`INSERT INTO finance_obligations_v2
        (id,record_kind,direction,effect_type,obligation_type,amount_rial,currency,recognition_state,
         party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,revision,
         idempotency_receipt_id,source_type,source_reference,source_hash,created_by_subject_id)
        VALUES (?,'obligation','receivable','recognition','vehicle_sale',?,'IRR','confirmed',
          'linked','linked',?,'financial',0,?,'r1_g03_third_party_sale',?,?,?)`)
        .bind(obligationId, amountRial, businessOccurredOn, financeReceiptId,
          sourceReference, fingerprint, actor.subjectId),
      db.prepare(`INSERT INTO finance_obligation_parties_v2
        (obligation_id,party_id,party_role) VALUES (?,?,'debtor')`)
        .bind(obligationId, buyerPartyId),
      db.prepare(`INSERT INTO finance_obligation_cycles_v2
        (obligation_id,ownership_cycle_id,attributed_amount_rial,attribution_state)
        VALUES (?,?,?,'linked')`).bind(obligationId, ownershipCycleId, amountRial),
      db.prepare(`INSERT INTO r1_g05_finance_event_links
        (obligation_id,vehicle_id,ownership_cycle_id,event_id,economic_role,
         economic_source_identity,created_by_subject_id)
        VALUES (?,?,?,?,'sale_revenue',?,?)`)
        .bind(obligationId, event.vehicleId, ownershipCycleId, eventId,
          `r1-g05:ownership-cycle:${ownershipCycleId}:sale_revenue`, actor.subjectId),
      db.prepare(`INSERT INTO r1_g03_payer_relationships
        (id,organization_id,created_membership_id,vehicle_id,ownership_cycle_id,event_id,
         sale_obligation_id,buyer_party_id,payer_party_id,recipient_party_id,financial_account_id,
         authorization_reference,source_reference,source_identity,command_receipt_id,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(relationshipId, actor.organizationId,
          actor.membershipId, event.vehicleId, ownershipCycleId, eventId, obligationId,
          buyerPartyId, payerPartyId, recipientPartyId, accountId, authorizationReference,
          sourceReference, sourceIdentity, commandReceiptId, actor.subjectId),
      financeAuditInsert(db, financeAuditId, "obligation", obligationId, "create",
        actor.subjectId, "R1_G03_THIRD_PARTY_RECEIVABLE", fingerprint, financeReceiptId),
      auditInsert(db, auditId, actor, ownershipCycleId, commandReceiptId, "payer_relationship",
        relationshipId, "link", "THIRD_PARTY_PAYER_AUTHORIZED", fingerprint),
      financeReceiptComplete(db, financeReceiptId, "obligation", obligationId, fingerprint),
      commandReceiptComplete(db, commandReceiptId, "payer_relationship", relationshipId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadReconciliation(db, actor, ownershipCycleId), true);
    await classifyGuardFailure(db, actor, ownershipCycleId, expectedStateRevision);
    throw error;
  }
  return mutationResult(await loadReconciliation(db, actor, ownershipCycleId), false);
}

async function createBankFact(request, db, actor, relationshipId, factKind) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedStateRevision = requiredStateRevision(body.expectedStateRevision);
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const postingAt = requiredBusinessDate(body.postingAt, "postingAt");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const relation = await requireRelationship(db, actor, relationshipId);
  await requireObjectScope(db, actor, "ownership_cycle", relation.ownership_cycle_id);
  await requireExpectedState(db, relation.ownership_cycle_id, expectedStateRevision);
  if (amountRial !== Number(relation.amount_rial)) throw amountMismatch();
  await requirePb01Account(db, relation.financial_account_id, relation.recipient_party_id);
  const suffix = factKind === "valid" ? "valid" : "erroneous";
  const commandType = `r1_g03.bank_fact.${suffix}.create`;
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId, organizationId: actor.organizationId,
    relationshipId, ownershipCycleId: relation.ownership_cycle_id, factKind, amountRial,
    postingAt, sourceReference, expectedStateRevision });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadReconciliation(db, actor, relation.ownership_cycle_id), true);
  const commandReceiptId = await stableId("command", `${commandType}:${key}`);
  const financeReceiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const bankFactId = await stableId("bank-fact", `${commandType}:${key}`);
  const financeAuditId = await stableId("finance-audit", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const sourceIdentity = `r1-g03:${relation.ownership_cycle_id}:${suffix}:${await objectHash(sourceReference)}`;
  const artifactHash = await objectHash(SYNTHETIC_PB01_ACCOUNT);
  try {
    await db.batch([
      commandReceiptInsertGuarded(db, commandReceiptId, commandType, key, fingerprint,
        actor, relation.ownership_cycle_id, expectedStateRevision),
      financeReceiptInsertBound(db, financeReceiptId, commandType, key, fingerprint,
        actor.subjectId, commandReceiptId),
      db.prepare(`INSERT INTO finance_bank_facts_v2
        (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
         source_reference,source_artifact_hash,source_row_key,source_row_hash,source_identity_key,
         source_fingerprint,privacy_class,record_state,revision,idempotency_receipt_id,created_by_subject_id)
        VALUES (? ,?,'inflow','posting',?,'IRR',?,'synthetic_pb01',?,?,?,?,?,?,'financial','active',0,?,?)`)
        .bind(bankFactId, relation.financial_account_id, amountRial, postingAt, sourceReference,
          artifactHash, sourceReference, fingerprint, sourceIdentity, fingerprint,
          financeReceiptId, actor.subjectId),
      db.prepare("INSERT INTO r1_g01_bank_fact_cycles (bank_fact_id,ownership_cycle_id) VALUES (?,?)")
        .bind(bankFactId, relation.ownership_cycle_id),
      db.prepare(`INSERT INTO r1_g03_bank_fact_contexts
        (bank_fact_id,relationship_id,fact_kind,reason_code,command_receipt_id,
         created_membership_id,recorded_by_subject_id)
        VALUES (?,?,?,NULL,?,?,?)`).bind(bankFactId, relationshipId, factKind,
          commandReceiptId, actor.membershipId, actor.subjectId),
      financeAuditInsert(db, financeAuditId, "bank_fact", bankFactId, "create", actor.subjectId,
        factKind === "valid" ? "R1_G03_VALID_THIRD_PARTY_BANK_FACT" : "R1_G03_ERRONEOUS_BANK_FACT",
        fingerprint, financeReceiptId),
      auditInsert(db, auditId, actor, relation.ownership_cycle_id, commandReceiptId, "bank_fact",
        bankFactId, factKind === "valid" ? "record_valid" : "record_error",
        factKind === "valid" ? "VALID_THIRD_PARTY_PAYMENT" : "ERRONEOUS_FINANCIAL_EFFECT", fingerprint),
      financeReceiptComplete(db, financeReceiptId, "bank_fact", bankFactId, fingerprint),
      commandReceiptComplete(db, commandReceiptId, "bank_fact", bankFactId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadReconciliation(db, actor, relation.ownership_cycle_id), true);
    await classifyGuardFailure(db, actor, relation.ownership_cycle_id, expectedStateRevision);
    throw error;
  }
  return mutationResult(await loadReconciliation(db, actor, relation.ownership_cycle_id), false);
}

async function reverseBankFact(request, db, actor, originalBankFactId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedStateRevision = requiredStateRevision(body.expectedStateRevision);
  const postingAt = requiredBusinessDate(body.postingAt, "postingAt");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const reasonCode = requiredText(body.reasonCode, "reasonCode", 500);
  const original = await requireOriginalBankFact(db, actor, originalBankFactId);
  await requireObjectScope(db, actor, "ownership_cycle", original.ownership_cycle_id);
  await requireExpectedState(db, original.ownership_cycle_id, expectedStateRevision);
  if (postingAt < String(original.posting_at).slice(0, 10)) {
    throw new ApiError("R1_G03_REVERSAL_DATE_INVALID", 409,
      "تاریخ برگشت نمی‌تواند پیش از تاریخ اثر اصلی باشد");
  }
  const commandType = "r1_g03.bank_fact.reverse";
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId, organizationId: actor.organizationId,
    originalBankFactId, relationshipId: original.relationship_id, postingAt,
    sourceReference, reasonCode, expectedStateRevision });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadReconciliation(db, actor, original.ownership_cycle_id), true);
  const commandReceiptId = await stableId("command", `${commandType}:${key}`);
  const financeReceiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const reversalId = await stableId("bank-fact", `${commandType}:${key}`);
  const financeAuditId = await stableId("finance-audit", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const sourceIdentity = `r1-g03:${original.ownership_cycle_id}:reversal:${originalBankFactId}`;
  try {
    await db.batch([
      commandReceiptInsertGuarded(db, commandReceiptId, commandType, key, fingerprint,
        actor, original.ownership_cycle_id, expectedStateRevision),
      financeReceiptInsertBound(db, financeReceiptId, commandType, key, fingerprint,
        actor.subjectId, commandReceiptId),
      db.prepare(`INSERT INTO finance_bank_facts_v2
        (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
         source_reference,source_artifact_hash,source_row_key,source_row_hash,source_identity_key,
         source_fingerprint,privacy_class,record_state,revision,idempotency_receipt_id,
         reversal_of_bank_fact_id,created_by_subject_id)
        VALUES (?,?,'outflow','reversal',?,'IRR',?,'synthetic_pb01',?,?,?,?,?,?,'financial','active',0,?,?,?)`)
        .bind(reversalId, original.financial_account_id, original.amount_rial, postingAt,
          sourceReference, original.source_artifact_hash, sourceReference, fingerprint,
          sourceIdentity, fingerprint, financeReceiptId, originalBankFactId, actor.subjectId),
      db.prepare("INSERT INTO r1_g01_bank_fact_cycles (bank_fact_id,ownership_cycle_id) VALUES (?,?)")
        .bind(reversalId, original.ownership_cycle_id),
      db.prepare(`INSERT INTO r1_g03_bank_fact_contexts
        (bank_fact_id,relationship_id,fact_kind,reason_code,command_receipt_id,
         created_membership_id,recorded_by_subject_id)
        VALUES (?,?,'reversal',?,?,?,?)`).bind(reversalId, original.relationship_id,
          reasonCode, commandReceiptId, actor.membershipId, actor.subjectId),
      financeAuditInsert(db, financeAuditId, "bank_fact", reversalId, "reverse", actor.subjectId,
        reasonCode, fingerprint, financeReceiptId, await objectHash(originalBankFactId)),
      auditInsert(db, auditId, actor, original.ownership_cycle_id, commandReceiptId, "bank_fact",
        reversalId, "reverse", reasonCode, fingerprint),
      financeReceiptComplete(db, financeReceiptId, "bank_fact", reversalId, fingerprint),
      commandReceiptComplete(db, commandReceiptId, "bank_fact", reversalId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadReconciliation(db, actor, original.ownership_cycle_id), true);
    await classifyGuardFailure(db, actor, original.ownership_cycle_id, expectedStateRevision);
    throw error;
  }
  return mutationResult(await loadReconciliation(db, actor, original.ownership_cycle_id), false);
}

async function createAllocation(request, db, actor, relationshipId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedStateRevision = requiredStateRevision(body.expectedStateRevision);
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const reason = requiredText(body.reason, "reason", 500);
  const relation = await requireRelationship(db, actor, relationshipId);
  await requireObjectScope(db, actor, "ownership_cycle", relation.ownership_cycle_id);
  await requireExpectedState(db, relation.ownership_cycle_id, expectedStateRevision);
  if (amountRial !== Number(relation.amount_rial)) throw amountMismatch();
  const valid = await first(db, `SELECT context.bank_fact_id
    FROM r1_g03_bank_fact_contexts context
    JOIN finance_bank_fact_residuals_v2 residual ON residual.bank_fact_id=context.bank_fact_id
    WHERE context.relationship_id=? AND context.fact_kind='valid'
      AND residual.effective_state='active' AND residual.unallocated_amount_rial=?`,
  relationshipId, amountRial);
  if (!valid) throw new ApiError("R1_G03_VALID_BANK_FACT_REQUIRED", 409,
    "واقعیت بانکی معتبر و تخصیص‌نیافته برای این رابطه وجود ندارد");
  const commandType = "r1_g03.allocation.create";
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId, organizationId: actor.organizationId,
    relationshipId, bankFactId: String(valid.bank_fact_id), obligationId: relation.sale_obligation_id,
    amountRial, reason, expectedStateRevision });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadReconciliation(db, actor, relation.ownership_cycle_id), true);
  const commandReceiptId = await stableId("command", `${commandType}:${key}`);
  const financeReceiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const allocationId = await stableId("allocation", `${commandType}:${key}`);
  const financeAuditId = await stableId("finance-audit", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  try {
    await db.batch([
      commandReceiptInsertGuarded(db, commandReceiptId, commandType, key, fingerprint,
        actor, relation.ownership_cycle_id, expectedStateRevision),
      financeReceiptInsertBound(db, financeReceiptId, commandType, key, fingerprint,
        actor.subjectId, commandReceiptId),
      db.prepare(`INSERT INTO finance_allocations_v2
        (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,reason,revision,
         idempotency_receipt_id,created_by_subject_id)
        VALUES (?,?,?,'apply',?,'IRR','active',?,0,?,?)`).bind(allocationId,
          valid.bank_fact_id, relation.sale_obligation_id, amountRial, reason,
          financeReceiptId, actor.subjectId),
      db.prepare(`INSERT INTO r1_g03_allocation_links
        (allocation_id,relationship_id,bank_fact_id,obligation_id,command_receipt_id,
         created_membership_id,created_by_subject_id) VALUES (?,?,?,?,?,?,?)`)
        .bind(allocationId, relationshipId, valid.bank_fact_id, relation.sale_obligation_id,
          commandReceiptId, actor.membershipId, actor.subjectId),
      financeAuditInsert(db, financeAuditId, "allocation", allocationId, "create", actor.subjectId,
        "R1_G03_VALID_PAYMENT_ALLOCATION", fingerprint, financeReceiptId),
      auditInsert(db, auditId, actor, relation.ownership_cycle_id, commandReceiptId, "allocation",
        allocationId, "allocate", reason, fingerprint),
      financeReceiptComplete(db, financeReceiptId, "allocation", allocationId, fingerprint),
      commandReceiptComplete(db, commandReceiptId, "allocation", allocationId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadReconciliation(db, actor, relation.ownership_cycle_id), true);
    await classifyGuardFailure(db, actor, relation.ownership_cycle_id, expectedStateRevision);
    throw error;
  }
  return mutationResult(await loadReconciliation(db, actor, relation.ownership_cycle_id), false);
}

async function loadReconciliation(db, actor, ownershipCycleId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const statements = [
      currentReadAuthorizationStatement(db, actor, ownershipCycleId),
      db.prepare("SELECT state_revision FROM r1_g03_cycle_state_v1 WHERE ownership_cycle_id=?")
        .bind(ownershipCycleId),
      db.prepare(`SELECT cycle.id AS ownership_cycle_id,cycle.vehicle_id,cycle.cycle_number,
          cycle.opened_on,cycle.closed_on,cycle.status,vehicle.name AS vehicle_name,vehicle.plate
        FROM vehicle_ownership_cycles cycle JOIN vehicles vehicle ON vehicle.id=cycle.vehicle_id
        WHERE cycle.id=?`).bind(ownershipCycleId),
      db.prepare(`SELECT reconciliation.*,buyer.display_name AS buyer_name,payer.display_name AS payer_name,
          recipient.display_name AS recipient_name,account.display_name AS account_display_name
        FROM r1_g03_reconciliation_v1 reconciliation
        JOIN contact_entities buyer ON buyer.id=reconciliation.buyer_party_id
        JOIN contact_entities payer ON payer.id=reconciliation.payer_party_id
        JOIN contact_entities recipient ON recipient.id=reconciliation.recipient_party_id
        JOIN finance_accounts_v2 account ON account.id=reconciliation.financial_account_id
        WHERE reconciliation.organization_id=? AND reconciliation.ownership_cycle_id=?`)
        .bind(actor.organizationId, ownershipCycleId),
      db.prepare(`SELECT * FROM r1_g03_bank_effect_trace_v1
        WHERE organization_id=? AND ownership_cycle_id=? ORDER BY recorded_at,bank_fact_id`)
        .bind(actor.organizationId, ownershipCycleId),
      db.prepare(`SELECT event.event_id,event.event_type,event.title,envelope.business_occurred_on
        FROM r1_g05_event_current_v1 event
        JOIN r1_g05_event_envelopes envelope ON envelope.event_id=event.event_id
        JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=event.event_id
        WHERE event_cycle.ownership_cycle_id=? AND event.event_type='vehicle_sale'
        ORDER BY envelope.business_occurred_on,event.event_id`).bind(ownershipCycleId),
      db.prepare(`SELECT id,display_name AS name,entity_group AS entity_type FROM contact_entities
        WHERE active=1 ORDER BY display_name,id LIMIT 200`),
      db.prepare(`SELECT id,display_name,legal_owner_party_id FROM finance_account_effective_states_v2
        WHERE id='account-pb01' AND canonical_identity_key='synthetic:pb01'
          AND source_type='synthetic_fixture' AND source_reference='PB-01'
          AND account_kind='bank' AND privacy_class='financial' AND currency='IRR'
          AND effective_state='active'`),
      db.prepare("SELECT state_revision FROM r1_g03_cycle_state_v1 WHERE ownership_cycle_id=?")
        .bind(ownershipCycleId),
    ];
    const result = await db.batch(statements);
    if (!firstBatchRow(result[0])) throw unavailableError();
    const start = firstBatchRow(result[1]);
    const end = firstBatchRow(result[8]);
    const cycle = firstBatchRow(result[2]);
    if (!cycle) throw unavailableError();
    if (!start || !end || String(start.state_revision) !== String(end.state_revision)) continue;
    const relation = firstBatchRow(result[3]);
    const effects = batchRows(result[4]).map(bankEffectRow);
    const stateRevision = String(end.state_revision);
    return {
      schemaVersion: R1_G03_SCHEMA_VERSION,
      readModelVersion: R1_G03_READ_MODEL_VERSION,
      asOf: new Date().toISOString(),
      stateRevision,
      authorization: permissionScope(actor, ownershipCycleId),
      capabilities: { read: true, write: canWrite(actor) },
      cycle: cycleRow(cycle),
      relationship: relation ? relationshipRow(relation) : null,
      bankEffects: effects,
      totals: relation ? {
        receivableAmountRial: Number(relation.receivable_amount_rial),
        allocatedAmountRial: Number(relation.allocated_amount_rial),
        obligationResidualRial: Number(relation.outstanding_amount_rial),
        originalReversalNetRial: Number(relation.original_reversal_net_rial),
        accountEffectRial: Number(relation.account_effect_rial),
        effectiveSaleRevenueRial: Number(relation.effective_sale_revenue_rial),
        vehicleProfitRial: Number(relation.vehicle_profit_rial),
        partyBalanceResidualRial: Number(relation.party_balance_residual_rial),
        cycleBankFactResidualRial: Number(relation.cycle_bank_fact_residual_rial),
      } : null,
      action: {
        available: canWrite(actor) && cycle.closed_on == null,
        next: nextAction(stateRevision, cycle.closed_on != null),
        eventCandidates: relation ? [] : batchRows(result[5]).map((row) => ({
          id: String(row.event_id), eventType: String(row.event_type), title: String(row.title),
          businessOccurredOn: String(row.business_occurred_on),
        })),
        partyCandidates: relation ? [] : batchRows(result[6]).map((row) => ({
          id: String(row.id), name: String(row.name), entityType: String(row.entity_type),
        })),
        accountCandidates: relation ? [] : batchRows(result[7]).map((row) => ({
          id: String(row.id), displayName: String(row.display_name),
          legalOwnerPartyId: String(row.legal_owner_party_id),
        })),
      },
    };
  }
  throw new ApiError("R1_SNAPSHOT_UNAVAILABLE", 503,
    "خواندن snapshot سازگار ممکن نشد؛ دوباره تلاش کنید");
}

async function loadPartyPage(db, actor, partyId) {
  const party = await first(db, `SELECT id,display_name AS name,entity_group AS entity_type
    FROM contact_entities WHERE id=? AND active=1`, partyId);
  if (!party) throw unavailableError();
  const rows = await all(db, `SELECT reconciliation.*,CASE
      WHEN reconciliation.buyer_party_id=? THEN 'buyer'
      WHEN reconciliation.payer_party_id=? THEN 'third_party_payer'
      WHEN reconciliation.recipient_party_id=? THEN 'recipient'
    END AS contextual_role
    FROM r1_g03_reconciliation_v1 reconciliation
    WHERE reconciliation.organization_id=?
      AND ? IN (reconciliation.buyer_party_id,reconciliation.payer_party_id,reconciliation.recipient_party_id)
    ORDER BY reconciliation.created_at,reconciliation.relationship_id`,
  partyId, partyId, partyId, actor.organizationId, partyId);
  const visible = [];
  for (const row of rows) {
    try {
      await requireObjectScope(db, actor, "ownership_cycle", String(row.ownership_cycle_id));
      visible.push({ relationshipId: String(row.relationship_id),
        ownershipCycleId: String(row.ownership_cycle_id), vehicleId: String(row.vehicle_id),
        contextualRole: String(row.contextual_role), obligationId: String(row.sale_obligation_id),
        obligationResidualRial: Number(row.outstanding_amount_rial),
        allocatedAmountRial: Number(row.allocated_amount_rial) });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "R1_RESOURCE_UNAVAILABLE") throw error;
    }
  }
  if (!visible.length) throw unavailableError();
  return { schemaVersion: R1_G03_SCHEMA_VERSION, readModelVersion: R1_G03_READ_MODEL_VERSION,
    asOf: new Date().toISOString(), party: { id: String(party.id), name: String(party.name),
      entityType: String(party.entity_type) }, relationships: visible };
}

async function requireRelationship(db, actor, relationshipId) {
  const row = await first(db, `SELECT relation.*,obligation.amount_rial
    FROM r1_g03_payer_relationships relation
    JOIN finance_obligations_v2 obligation ON obligation.id=relation.sale_obligation_id
    WHERE relation.id=? AND relation.organization_id=?`, relationshipId, actor.organizationId);
  if (!row) throw unavailableError();
  return row;
}

async function requireOriginalBankFact(db, actor, bankFactId) {
  const row = await first(db, `SELECT context.relationship_id,relation.organization_id,
      relation.ownership_cycle_id,relation.financial_account_id,bank.amount_rial,bank.posting_at,
      bank.source_artifact_hash
    FROM r1_g03_bank_fact_contexts context
    JOIN r1_g03_payer_relationships relation ON relation.id=context.relationship_id
    JOIN finance_bank_facts_v2 bank ON bank.id=context.bank_fact_id
    WHERE context.bank_fact_id=? AND context.fact_kind='erroneous_original'
      AND relation.organization_id=?`, bankFactId, actor.organizationId);
  if (!row) throw unavailableError();
  return row;
}

async function requireSaleEvent(db, ownershipCycleId, eventId, occurredOn) {
  const row = await first(db, `SELECT event.event_id,record.vehicle_id,envelope.business_occurred_on
    FROM r1_g05_event_current_v1 event
    JOIN domain_records record ON record.id=event.event_id
    JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=event.event_id
    JOIN r1_g05_event_envelopes envelope ON envelope.event_id=event.event_id
    JOIN vehicle_ownership_cycles cycle ON cycle.id=event_cycle.ownership_cycle_id
    WHERE event.event_id=? AND event.event_type='vehicle_sale'
      AND event_cycle.ownership_cycle_id=? AND envelope.business_occurred_on=?
      AND cycle.vehicle_id=record.vehicle_id AND cycle.closed_on IS NULL AND cycle.status='فعال'`,
  eventId, ownershipCycleId, occurredOn);
  if (!row) throw new ApiError("R1_G03_SALE_EVENT_INVALID", 409,
    "رویداد فروش با خودرو، چرخه یا تاریخ canonical منطبق نیست");
  return { eventId: String(row.event_id), vehicleId: String(row.vehicle_id),
    businessOccurredOn: String(row.business_occurred_on) };
}

async function requireActiveParty(db, partyId) {
  if (!await first(db, "SELECT id FROM contact_entities WHERE id=? AND active=1", partyId)) {
    throw new ApiError("R1_PARTY_UNAVAILABLE", 409, "طرف حساب فعال پیدا نشد");
  }
}

async function requirePb01Account(db, accountId, recipientPartyId) {
  const row = await first(db, `SELECT id FROM finance_account_effective_states_v2
    WHERE id=? AND legal_owner_party_id=? AND canonical_identity_key=? AND source_type=?
      AND source_reference=? AND account_kind=? AND privacy_class=? AND currency=?
      AND effective_state='active'`, accountId, recipientPartyId,
  SYNTHETIC_PB01_ACCOUNT.canonicalIdentityKey, SYNTHETIC_PB01_ACCOUNT.sourceType,
  SYNTHETIC_PB01_ACCOUNT.sourceReference, SYNTHETIC_PB01_ACCOUNT.accountKind,
  SYNTHETIC_PB01_ACCOUNT.privacyClass, SYNTHETIC_PB01_ACCOUNT.currency);
  if (!row) throw accountMismatch();
}

async function effectiveAuthorization(db, subjectId, at) {
  const rows = await all(db, `SELECT membership.id AS membership_id,membership.organization_id,
      assignment.id AS role_assignment_id,assignment.role_id
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    WHERE membership.subject_id=? AND membership.valid_from<=?
      AND (membership.valid_to IS NULL OR ?<membership.valid_to)
      AND (membership.disabled_at IS NULL OR ?<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR ?<membership.revoked_at)
      AND assignment.valid_from<=? AND (assignment.valid_to IS NULL OR ?<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR ?<assignment.revoked_at)
    ORDER BY membership.valid_from DESC,assignment.valid_from DESC,membership.id,assignment.id`,
  subjectId, at, at, at, at, at, at, at);
  if (rows.length !== 1) return null;
  const row = rows[0];
  const capabilities = await all(db, `SELECT grant_row.capability_id
    FROM authorization_role_capabilities grant_row
    JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id
    WHERE grant_row.role_id=? ORDER BY grant_row.capability_id`, row.role_id);
  return Object.freeze({ membershipId: String(row.membership_id),
    organizationId: String(row.organization_id), roleAssignmentId: String(row.role_assignment_id),
    role: String(row.role_id), capabilities: new Set(capabilities.map((entry) => String(entry.capability_id))),
    authorizedAt: at });
}

async function requireObjectScope(db, actor, scopeKind, objectId) {
  const scoped = await first(db, `SELECT scope.id FROM r1_g05_membership_object_scopes scope
    WHERE scope.membership_id=? AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
      AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
      AND ((scope.scope_kind='organization' AND scope.object_id=?)
        OR (scope.scope_kind=? AND scope.object_id=?)
        OR (?='ownership_cycle' AND scope.scope_kind='vehicle' AND EXISTS (
          SELECT 1 FROM vehicle_ownership_cycles cycle
          WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id)))
    ORDER BY CASE WHEN scope.scope_kind=? AND scope.object_id=? THEN 0 ELSE 1 END,scope.id LIMIT 1`,
  actor.membershipId, actor.organizationId, scopeKind, objectId, scopeKind, objectId,
  scopeKind, objectId);
  if (!scoped) throw unavailableError();
}

function currentReadAuthorizationStatement(db, actor, ownershipCycleId) {
  return db.prepare(`SELECT 1 AS authorized
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
    WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
      AND assignment.id=? AND assignment.role_id IN ('ROLE-FINANCE','ROLE-MANAGEMENT')
      AND grant_row.capability_id='r1.g03.finance.read'
      AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
      AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
      AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
      AND EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes scope
        WHERE scope.membership_id=membership.id
          AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
          AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
          AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
          AND ((scope.scope_kind='organization' AND scope.object_id=membership.organization_id)
            OR (scope.scope_kind='ownership_cycle' AND scope.object_id=?)
            OR (scope.scope_kind='vehicle' AND EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
              WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id))))
    LIMIT 1`).bind(actor.membershipId, actor.subjectId, actor.organizationId,
      actor.roleAssignmentId, ownershipCycleId, ownershipCycleId);
}

function commandReceiptInsertGuarded(db, id, commandType, key, fingerprint, actor,
  ownershipCycleId, expectedStateRevision) {
  return db.prepare(`INSERT INTO r1_g05_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',? WHERE EXISTS (
      SELECT 1 FROM r1_g05_organization_memberships membership
      JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
      JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
      JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
      JOIN r1_g03_cycle_state_v1 state ON state.ownership_cycle_id=? AND state.state_revision=?
      WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
        AND assignment.id=? AND assignment.role_id='ROLE-FINANCE'
        AND grant_row.capability_id='r1.g03.finance.write'
        AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
        AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
        AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
        AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
        AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
        AND EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes scope
          WHERE scope.membership_id=membership.id
            AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
            AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
            AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
            AND ((scope.scope_kind='organization' AND scope.object_id=membership.organization_id)
              OR (scope.scope_kind='ownership_cycle' AND scope.object_id=?)
              OR (scope.scope_kind='vehicle' AND EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
                WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id))))
    )`).bind(id, commandType, key, fingerprint, actor.subjectId, ownershipCycleId,
      expectedStateRevision, actor.membershipId, actor.subjectId, actor.organizationId,
      actor.roleAssignmentId, ownershipCycleId, ownershipCycleId);
}

function financeReceiptInsertBound(db, id, commandType, key, fingerprint, subjectId, commandReceiptId) {
  return db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',? WHERE EXISTS (
      SELECT 1 FROM r1_g05_command_receipts receipt
      WHERE receipt.id=? AND receipt.state='pending' AND receipt.created_by_subject_id=?)`)
    .bind(id, commandType, key, fingerprint, subjectId, commandReceiptId, subjectId);
}

async function assertCurrentAuthorization(db, actor, ownershipCycleId) {
  const row = await first(db, `SELECT 1 AS authorized
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
    WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
      AND assignment.id=? AND assignment.role_id='ROLE-FINANCE'
      AND grant_row.capability_id='r1.g03.finance.write'
      AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
      AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
      AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
      AND EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes scope
        WHERE scope.membership_id=membership.id
          AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
          AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
          AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
          AND ((scope.scope_kind='organization' AND scope.object_id=membership.organization_id)
            OR (scope.scope_kind='ownership_cycle' AND scope.object_id=?)
            OR (scope.scope_kind='vehicle' AND EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
              WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id))))`, actor.membershipId,
  actor.subjectId, actor.organizationId, actor.roleAssignmentId, ownershipCycleId, ownershipCycleId);
  if (!row) throw unavailableError();
}

async function classifyGuardFailure(db, actor, ownershipCycleId, expectedStateRevision) {
  await assertCurrentAuthorization(db, actor, ownershipCycleId);
  const current = await loadStateRevision(db, ownershipCycleId);
  if (current !== expectedStateRevision) throw staleStateError(current);
}

async function requireExpectedState(db, ownershipCycleId, expected) {
  const current = await loadStateRevision(db, ownershipCycleId);
  if (current !== expected) throw staleStateError(current);
}

async function loadStateRevision(db, ownershipCycleId) {
  const row = await first(db,
    "SELECT state_revision FROM r1_g03_cycle_state_v1 WHERE ownership_cycle_id=?", ownershipCycleId);
  if (!row) throw unavailableError();
  return String(row.state_revision);
}

async function commandRetry(db, commandType, key, fingerprint) {
  const row = await first(db, `SELECT request_fingerprint,state,target_id
    FROM r1_g05_command_receipts WHERE command_type=? AND idempotency_key=?`, commandType, key);
  if (!row) return null;
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ApiError("R1_IDEMPOTENCY_KEY_REUSED", 409,
      "کلید تکرار با درخواست دیگری استفاده شده است");
  }
  if (row.state !== "completed" || row.target_id == null) {
    throw new ApiError("R1_COMMAND_IN_PROGRESS", 409, "فرمان هم‌اکنون در حال ثبت است");
  }
  return row;
}

function commandReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE r1_g05_command_receipts SET state='completed',target_kind=?,target_id=?,
    result_hash=?,completed_at=CURRENT_TIMESTAMP WHERE id=? AND state='pending'`)
    .bind(targetKind, targetId, resultHash, id);
}

function financeReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE finance_idempotency_receipts_v2 SET state='completed',target_kind=?,
    target_id=?,target_revision=0,result_hash=?,completed_at=CURRENT_TIMESTAMP
    WHERE id=? AND state='pending'`).bind(targetKind, targetId, resultHash, id);
}

function financeAuditInsert(db, id, targetKind, targetId, action, subjectId, reasonCode,
  afterHash, receiptId, beforeHash = null) {
  return db.prepare(`INSERT INTO finance_audit_events_v2
    (id,target_kind,target_id,action,actor_subject_id,reason_code,before_hash,after_hash,idempotency_receipt_id)
    VALUES (?,?,?,?,?,?,?,?,?)`).bind(id, targetKind, targetId, action, subjectId,
      reasonCode, beforeHash, afterHash, receiptId);
}

function auditInsert(db, id, actor, ownershipCycleId, receiptId, targetKind,
  targetId, action, reasonCode, fingerprint) {
  return db.prepare(`INSERT INTO r1_g03_audit_events
    (id,organization_id,ownership_cycle_id,command_receipt_id,target_kind,target_id,
     action,actor_subject_id,reason_code,request_fingerprint)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(id, actor.organizationId, ownershipCycleId,
      receiptId, targetKind, targetId, action, actor.subjectId, reasonCode, fingerprint);
}

function canWrite(actor) {
  return actor.role === R1_G03_ROLES.FINANCE
    && actor.capabilities.has(R1_G03_CAPABILITIES.WRITE);
}

function requireWrite(actor) {
  if (!canWrite(actor)) throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403,
    "این نقش مجوز انجام این عملیات را ندارد");
}

function nextAction(stateRevision, closed) {
  if (closed) return "closed";
  const sequence = new Map([
    ["g03:0:0:0:0:0", "linkPayer"],
    ["g03:1:0:0:0:0", "recordErroneousBankFact"],
    ["g03:1:1:0:0:0", "reverseErroneousBankFact"],
    ["g03:1:1:1:0:0", "recordValidBankFact"],
    ["g03:1:1:1:1:0", "allocateValidPayment"],
    ["g03:1:1:1:1:1", "complete"],
  ]);
  return sequence.get(stateRevision) ?? "blocked";
}

function relationshipRow(row) {
  return {
    id: String(row.relationship_id), vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id), eventId: String(row.event_id),
    obligationId: String(row.sale_obligation_id), buyerPartyId: String(row.buyer_party_id),
    buyerName: String(row.buyer_name), payerPartyId: String(row.payer_party_id),
    payerName: String(row.payer_name), recipientPartyId: String(row.recipient_party_id),
    recipientName: String(row.recipient_name), financialAccountId: String(row.financial_account_id),
    accountDisplayName: String(row.account_display_name), relationshipKind: String(row.relationship_kind),
    authorizationReference: String(row.authorization_reference), sourceReference: String(row.source_reference),
    obligationEffectiveState: String(row.obligation_effective_state),
    erroneousBankFactId: nullableString(row.erroneous_bank_fact_id),
    reversalBankFactId: nullableString(row.reversal_bank_fact_id),
    validBankFactId: nullableString(row.valid_bank_fact_id), allocationId: nullableString(row.allocation_id),
    closeoutReadiness: String(row.closeout_readiness),
    cycleFinancialState: String(row.cycle_financial_state),
    closeoutReceiptId: nullableString(row.closeout_receipt_id),
  };
}

function bankEffectRow(row) {
  return { kind: String(row.fact_kind), bankFactId: String(row.bank_fact_id),
    reversalOfBankFactId: nullableString(row.reversal_of_bank_fact_id),
    financialAccountId: String(row.financial_account_id), direction: String(row.direction),
    effectType: String(row.effect_type), amountRial: Number(row.amount_rial),
    accountEffectRial: Number(row.account_effect_rial), effectiveState: String(row.effective_state),
    postingAt: String(row.posting_at), sourceReference: String(row.source_reference),
    reasonCode: nullableString(row.reason_code), recordedBySubjectId: String(row.recorded_by_subject_id),
    recordedAt: String(row.recorded_at) };
}

function cycleRow(row) {
  return { id: String(row.ownership_cycle_id), vehicleId: String(row.vehicle_id),
    cycleNumber: Number(row.cycle_number), openedOn: String(row.opened_on),
    closedOn: nullableString(row.closed_on), status: String(row.status),
    vehicle: { name: String(row.vehicle_name), plate: String(row.plate) } };
}

function permissionScope(actor, ownershipCycleId) {
  return { organizationId: actor.organizationId, ownershipCycleId,
    membershipId: actor.membershipId, role: actor.role, subjectId: actor.subjectId };
}

function mutationResult(reconciliation, idempotentReplay) {
  return { reconciliation, idempotentReplay, stateRevision: reconciliation.stateRevision };
}

function mapDatabaseError(message) {
  if (message.includes("R1_G03_RELATIONSHIP_LINEAGE_INVALID")) {
    return new ApiError("R1_G03_RELATIONSHIP_LINEAGE_INVALID", 409,
      "رابطه پرداخت‌کننده با فروش، چرخه، طرف‌ها یا حساب canonical منطبق نیست");
  }
  if (message.includes("R1_G03_BANK_FACT_LINEAGE_INVALID")
    || message.includes("incompatible bank fact reversal lineage")) {
    return new ApiError("R1_G03_BANK_FACT_LINEAGE_INVALID", 409,
      "اثر مالی با ترتیب original، reversal و valid منطبق نیست");
  }
  if (message.includes("R1_G03_ALLOCATION_CROSS_CYCLE_FORBIDDEN")
    || message.includes("R1_G01_ALLOCATION_CROSS_CYCLE_FORBIDDEN")) {
    return new ApiError("R1_G03_ALLOCATION_CROSS_CYCLE_FORBIDDEN", 409,
      "تخصیص اثر پرداخت به چرخه دیگری مجاز نیست");
  }
  if (message.includes("R1_G03_ALLOCATION_LINEAGE_INVALID")) {
    return new ApiError("R1_G03_ALLOCATION_LINEAGE_INVALID", 409,
      "تخصیص با تعهد و واقعیت بانکی معتبر همان رابطه منطبق نیست");
  }
  if (message.includes("R1_G05_POST_CLOSE_MUTATION_FORBIDDEN")) {
    return new ApiError("R1_POST_CLOSE_MUTATION_FORBIDDEN", 409,
      "تغییر عادی پس از بستن مالی مجاز نیست");
  }
  if (message.includes("bank fact overallocation") || message.includes("obligation overallocation")) {
    return new ApiError("R1_ALLOCATION_EXCEEDS_RESIDUAL", 409,
      "مبلغ تخصیص از مانده مجاز بیشتر است");
  }
  if (message.includes("UNIQUE constraint failed") || message.includes("already has canonical")) {
    return new ApiError("R1_CANONICAL_CONFLICT", 409,
      "ثبت با حقیقت پایدار موجود تعارض دارد");
  }
  return null;
}

function rejectClientAuthorityFields(body) {
  for (const field of AUTHORITY_FIELDS) {
    if (Object.hasOwn(body, field)) throw new ApiError("R1_CLIENT_AUTHORITY_FIELD_FORBIDDEN", 400,
      "فیلدهای اختیار و هویت فقط در سمت سرور تعیین می‌شوند");
  }
}

async function jsonBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError("R1_JSON_REQUIRED", 415, "بدنه JSON لازم است");
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError("R1_JSON_INVALID", 400, "بدنه JSON معتبر نیست");
  }
  return body;
}

function idempotencyKey(request) {
  return requiredText(request.headers.get("idempotency-key"), "idempotency-key", 180);
}

function requiredStateRevision(value) {
  const result = requiredText(value, "expectedStateRevision", 80);
  if (!/^g03:\d+:\d+:\d+:\d+:\d+$/.test(result)) {
    throw new ApiError("R1_G03_STATE_REVISION_INVALID", 400,
      "نسخه وضعیت G03 معتبر نیست");
  }
  return result;
}

function requiredText(value, field, maxLength) {
  const result = String(value ?? "").trim();
  if (!result || result.length > maxLength) throw new ApiError("R1_FIELD_INVALID", 400,
    `${field} الزامی یا بیش از حد مجاز است`);
  return result;
}

function requiredBusinessDate(value, field) {
  const result = requiredText(value, field, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(result);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  const parsed = match ? new Date(Date.UTC(year, month - 1, day)) : null;
  if (!parsed || parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day) {
    throw new ApiError("R1_BUSINESS_DATE_INVALID", 400,
      `${field} باید تاریخ معتبر YYYY-MM-DD باشد`);
  }
  return result;
}

function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new ApiError(
    "R1_MONEY_INTEGER_REQUIRED", 400, `${field} باید عدد صحیح مثبت امن ریال باشد`);
  return value;
}

function amountMismatch() {
  return new ApiError("R1_G03_AMOUNT_MISMATCH", 409,
    "مبلغ باید دقیقاً با مانده تعهد فروش canonical منطبق باشد");
}

function accountMismatch() {
  return new ApiError("R1_BANK_ACCOUNT_NOT_SYNTHETIC_PB01", 409,
    "حساب درخواستی هویت، مالک یا provenance مصنوعی PB-01 را ندارد");
}

function staleStateError(current) {
  return new ApiError("R1_G03_STALE_STATE", 409,
    `وضعیت G03 تغییر کرده است؛ با نسخه ${current} دوباره بارگیری کنید`);
}

function unavailableError() {
  return new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
}

async function stableId(kind, seed) {
  return `r1g03-${kind}-${(await sha256Hex(seed)).slice(0, 32)}`;
}

async function objectHash(value) {
  return sha256Hex(canonicalJson(value));
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256Hex(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function first(db, sql, ...args) {
  return db.prepare(sql).bind(...args).first();
}

async function all(db, sql, ...args) {
  const result = await db.prepare(sql).bind(...args).all();
  return result.results ?? [];
}

function batchRows(result) {
  return result?.results ?? [];
}

function firstBatchRow(result) {
  return batchRows(result)[0] ?? null;
}

function nullableString(value) {
  return value == null ? null : String(value);
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

function apiError(error) {
  return json({ error: { code: error.code, message: error.message } }, error.status);
}

function unavailable() {
  return apiError(unavailableError());
}

function internalError() {
  return apiError(new ApiError("R1_INTERNAL_ERROR", 500, "خطای داخلی سامانه"));
}
