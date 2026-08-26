const PREFIX = "/api/r1/g04";

export const R1_G04_SCHEMA_VERSION = "0040-r1-g04-internal-transfer";
export const R1_G04_READ_MODEL_VERSION = "r1-g04-internal-transfer-v1";

export const R1_G04_ROLES = Object.freeze({
  MANAGEMENT: "ROLE-MANAGEMENT",
  FINANCE: "ROLE-FINANCE",
});

export const R1_G04_CAPABILITIES = Object.freeze({
  READ: "r1.g04.transfer.read",
  CREATE: "r1.g04.transfer.create",
  CORRECT: "r1.g04.transfer.correct",
  REVERSE: "r1.g04.transfer.reverse",
  RECONCILE: "r1.g04.transfer.reconcile",
});

const ENABLED_ROLES = new Set(Object.values(R1_G04_ROLES));
const AUTHORITY_FIELDS = new Set([
  "actorSubjectId", "createdBySubjectId", "organizationId", "membershipId", "role", "roles",
  "capabilities", "permissions", "authorization", "scope", "accountPermissions",
  "reconciledBySubjectId", "transferIdentity", "bankFactId", "pairId",
]);

class ApiError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function isR1G04Path(pathname) {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

export async function handleR1G04Api(request, env, profile) {
  const url = new URL(request.url);
  if (!isR1G04Path(url.pathname)) return null;
  if (!env?.DB?.prepare) return internalError();

  try {
    const authorization = await effectiveAuthorization(env.DB, profile.id, new Date().toISOString());
    if (!authorization || !ENABLED_ROLES.has(authorization.role)
      || !authorization.capabilities.has(R1_G04_CAPABILITIES.READ)) return unavailable();
    const actor = Object.freeze({ subjectId: String(profile.id), ...authorization });

    if (url.pathname === `${PREFIX}/role` && request.method === "GET") {
      return json(rolePayload(actor));
    }

    if (url.pathname === `${PREFIX}/workspace` && request.method === "GET") {
      return json(await loadWorkspace(env.DB, actor));
    }

    const detail = url.pathname.match(/^\/api\/r1\/g04\/transfers\/([^/]+)$/);
    if (detail && request.method === "GET") {
      const transferId = decodeURIComponent(detail[1]);
      await requireTransferAccess(env.DB, actor, transferId, "read", "read");
      return json({ transfer: await loadTransferDetail(env.DB, actor, transferId) });
    }

    if (url.pathname === `${PREFIX}/transfers` && request.method === "POST") {
      requireAction(actor, R1_G04_CAPABILITIES.CREATE, [R1_G04_ROLES.FINANCE]);
      return json(await createTransfer(request, env.DB, actor), 201);
    }

    const correction = url.pathname.match(/^\/api\/r1\/g04\/transfers\/([^/]+)\/corrections$/);
    if (correction && request.method === "POST") {
      requireAction(actor, R1_G04_CAPABILITIES.CORRECT, [R1_G04_ROLES.FINANCE]);
      return json(await correctTransfer(request, env.DB, actor,
        decodeURIComponent(correction[1])), 201);
    }

    const reversal = url.pathname.match(/^\/api\/r1\/g04\/transfers\/([^/]+)\/reversal$/);
    if (reversal && request.method === "POST") {
      requireAction(actor, R1_G04_CAPABILITIES.REVERSE, [R1_G04_ROLES.FINANCE]);
      return json(await reverseTransfer(request, env.DB, actor,
        decodeURIComponent(reversal[1])), 201);
    }

    const reconciliation = url.pathname.match(/^\/api\/r1\/g04\/transfers\/([^/]+)\/reconciliation$/);
    if (reconciliation && request.method === "POST") {
      requireAction(actor, R1_G04_CAPABILITIES.RECONCILE,
        [R1_G04_ROLES.FINANCE, R1_G04_ROLES.MANAGEMENT]);
      return json(await reconcileTransfer(request, env.DB, actor,
        decodeURIComponent(reconciliation[1])), 201);
    }

    return unavailable();
  } catch (error) {
    if (error instanceof ApiError) return apiError(error);
    const mapped = mapDatabaseError(String(error?.message || error));
    if (mapped) return apiError(mapped);
    console.error("R1 G04 request failure");
    return internalError();
  }
}

async function createTransfer(request, db, actor) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const sourceAccountId = requiredText(body.sourceAccountId, "sourceAccountId", 160);
  const destinationAccountId = requiredText(body.destinationAccountId, "destinationAccountId", 160);
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const postingAt = requiredBusinessDate(body.postingAt, "postingAt");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const destinationReference = requiredText(body.destinationReference, "destinationReference", 500);
  if (sourceAccountId === destinationAccountId) throw new ApiError(
    "R1_G04_DISTINCT_ACCOUNTS_REQUIRED", 409, "حساب مبدأ و مقصد انتقال باید متفاوت باشند");
  await requireAccountPermission(db, actor, sourceAccountId, "debit");
  await requireAccountPermission(db, actor, destinationAccountId, "credit");
  const accounts = await requireCompatibleAccounts(db, actor, sourceAccountId, destinationAccountId);
  const commandType = "r1_g04.transfer.create";
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId,
    organizationId: actor.organizationId, sourceAccountId, destinationAccountId, amountRial,
    postingAt, sourceReference, destinationReference });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadTransferDetail(db, actor, replay.target_id), true);

  const seed = `${actor.organizationId}:${commandType}:${key}`;
  const commandReceiptId = await stableId("command", seed);
  const sourceReceiptId = await stableId("finance-receipt", `${seed}:source`);
  const destinationReceiptId = await stableId("finance-receipt", `${seed}:destination`);
  const pairReceiptId = await stableId("finance-receipt", `${seed}:pair`);
  const transferId = await stableId("transfer", seed);
  const effectId = await stableId("effect", `${transferId}:1`);
  const sourceBankFactId = await stableId("bank-fact", `${seed}:source`);
  const destinationBankFactId = await stableId("bank-fact", `${seed}:destination`);
  const pairId = await stableId("pair", seed);
  const sourceFingerprint = await objectHash({ fingerprint, side: "source", effectKind: "original" });
  const destinationFingerprint = await objectHash({ fingerprint, side: "destination", effectKind: "original" });
  const artifactHash = await objectHash({ transferId, sourceReference, destinationReference });
  const effectHash = await objectHash({ transferId, effectId, revision: 1, amountRial, postingAt,
    sourceBankFactId, destinationBankFactId, pairId });

  try {
    await db.batch([
      commandReceiptCreateGuarded(db, commandReceiptId, commandType, key, fingerprint, actor,
        sourceAccountId, destinationAccountId, R1_G04_CAPABILITIES.CREATE),
      financeReceiptInsertBound(db, sourceReceiptId, `${commandType}.source`, key,
        sourceFingerprint, actor.subjectId, commandReceiptId),
      financeReceiptInsertBound(db, destinationReceiptId, `${commandType}.destination`, key,
        destinationFingerprint, actor.subjectId, commandReceiptId),
      financeReceiptInsertBound(db, pairReceiptId, `${commandType}.pair`, key,
        effectHash, actor.subjectId, commandReceiptId),
      bankFactInsert(db, {
        id: sourceBankFactId, accountId: sourceAccountId, direction: "outflow",
        effectType: "posting", amountRial, postingAt, sourceReference,
        artifactHash, rowKey: "source", rowHash: sourceFingerprint,
        sourceIdentity: `r1-g04:${actor.organizationId}:${transferId}:source`,
        fingerprint: sourceFingerprint, privacyClass: accounts.privacyClass,
        receiptId: sourceReceiptId, actorSubjectId: actor.subjectId,
      }),
      bankFactInsert(db, {
        id: destinationBankFactId, accountId: destinationAccountId, direction: "inflow",
        effectType: "posting", amountRial, postingAt, sourceReference: destinationReference,
        artifactHash, rowKey: "destination", rowHash: destinationFingerprint,
        sourceIdentity: `r1-g04:${actor.organizationId}:${transferId}:destination`,
        fingerprint: destinationFingerprint, privacyClass: accounts.privacyClass,
        receiptId: destinationReceiptId, actorSubjectId: actor.subjectId,
      }),
      transferPairInsert(db, { id: pairId, outflowBankFactId: sourceBankFactId,
        inflowBankFactId: destinationBankFactId, receiptId: pairReceiptId,
        actorSubjectId: actor.subjectId }),
      db.prepare(`INSERT INTO r1_g04_internal_transfers
        (id,organization_id,source_account_id,destination_account_id,currency,source_reference,
         destination_reference,created_membership_id,command_receipt_id,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(transferId, actor.organizationId, sourceAccountId,
          destinationAccountId, "IRR", sourceReference, destinationReference, actor.membershipId,
          commandReceiptId, actor.subjectId),
      effectInsert(db, { id: effectId, transferId, effectKind: "original", revision: 1,
        pairId, sourceBankFactId, destinationBankFactId, amountRial, postingAt,
        reasonCode: "R1_G04_INTERNAL_TRANSFER_CREATED", predecessorEffectId: null,
        commandReceiptId, actor }),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:source`), "bank_fact",
        sourceBankFactId, "create", actor.subjectId, "R1_G04_INTERNAL_TRANSFER_SOURCE",
        sourceFingerprint, sourceReceiptId),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:destination`), "bank_fact",
        destinationBankFactId, "create", actor.subjectId, "R1_G04_INTERNAL_TRANSFER_DESTINATION",
        destinationFingerprint, destinationReceiptId),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:pair`), "internal_transfer",
        pairId, "create", actor.subjectId, "R1_G04_INTERNAL_TRANSFER_PAIRED",
        effectHash, pairReceiptId),
      auditInsert(db, await stableId("audit", seed), actor, transferId, effectId,
        commandReceiptId, "transfer", transferId, "create", "R1_G04_INTERNAL_TRANSFER_CREATED",
        null, effectHash),
      financeReceiptComplete(db, sourceReceiptId, "bank_fact", sourceBankFactId, sourceFingerprint),
      financeReceiptComplete(db, destinationReceiptId, "bank_fact", destinationBankFactId,
        destinationFingerprint),
      financeReceiptComplete(db, pairReceiptId, "internal_transfer", pairId, effectHash),
      commandReceiptComplete(db, commandReceiptId, "internal_transfer", transferId, effectHash),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadTransferDetail(db, actor, retry.target_id), true);
    await assertCurrentAuthorization(db, actor, R1_G04_CAPABILITIES.CREATE,
      [R1_G04_ROLES.FINANCE]);
    await requireAccountPermission(db, actor, sourceAccountId, "debit");
    await requireAccountPermission(db, actor, destinationAccountId, "credit");
    throw error;
  }
  return mutationResult(await loadTransferDetail(db, actor, transferId), false);
}

async function correctTransfer(request, db, actor, transferId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedRevision = requiredRevision(body.expectedRevision);
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const postingAt = requiredBusinessDate(body.postingAt, "postingAt");
  const reasonCode = requiredText(body.reasonCode, "reasonCode", 500);
  const transfer = await requireTransferAccess(db, actor, transferId, "debit", "credit");
  const current = await requireCurrentEffect(db, transferId, expectedRevision);
  requireMutableEffect(current);
  const commandType = "r1_g04.transfer.correct";
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId,
    organizationId: actor.organizationId, transferId, expectedRevision, amountRial, postingAt,
    reasonCode });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadTransferDetail(db, actor, replay.target_id), true);

  const seed = `${actor.organizationId}:${commandType}:${key}`;
  const commandReceiptId = await stableId("command", seed);
  const sourceReceiptId = await stableId("finance-receipt", `${seed}:source`);
  const destinationReceiptId = await stableId("finance-receipt", `${seed}:destination`);
  const pairReceiptId = await stableId("finance-receipt", `${seed}:pair`);
  const effectId = await stableId("effect", `${transferId}:${expectedRevision + 1}:${seed}`);
  const sourceBankFactId = await stableId("bank-fact", `${seed}:source`);
  const destinationBankFactId = await stableId("bank-fact", `${seed}:destination`);
  const pairId = await stableId("pair", seed);
  const sourceFingerprint = await objectHash({ fingerprint, side: "source", effectKind: "correction" });
  const destinationFingerprint = await objectHash({ fingerprint, side: "destination", effectKind: "correction" });
  const effectHash = await objectHash({ transferId, effectId, revision: expectedRevision + 1,
    amountRial, postingAt, sourceBankFactId, destinationBankFactId, pairId, reasonCode });

  try {
    await db.batch([
      commandReceiptTransferGuarded(db, commandReceiptId, commandType, key, fingerprint, actor,
        transferId, expectedRevision, R1_G04_CAPABILITIES.CORRECT, "debit", "credit", false),
      financeReceiptInsertBound(db, sourceReceiptId, `${commandType}.source`, key,
        sourceFingerprint, actor.subjectId, commandReceiptId),
      financeReceiptInsertBound(db, destinationReceiptId, `${commandType}.destination`, key,
        destinationFingerprint, actor.subjectId, commandReceiptId),
      financeReceiptInsertBound(db, pairReceiptId, `${commandType}.pair`, key,
        effectHash, actor.subjectId, commandReceiptId),
      bankFactInsert(db, {
        id: sourceBankFactId, accountId: transfer.source_account_id, direction: "outflow",
        effectType: "credit", amountRial, postingAt, sourceReference: current.source_reference,
        artifactHash: current.source_artifact_hash, rowKey: current.source_row_key,
        rowHash: sourceFingerprint, sourceIdentity: current.source_identity_key,
        fingerprint: sourceFingerprint, privacyClass: current.source_privacy_class,
        receiptId: sourceReceiptId, actorSubjectId: actor.subjectId,
        supersedesBankFactId: current.source_bank_fact_id,
      }),
      bankFactInsert(db, {
        id: destinationBankFactId, accountId: transfer.destination_account_id, direction: "inflow",
        effectType: "credit", amountRial, postingAt,
        sourceReference: current.destination_reference,
        artifactHash: current.destination_artifact_hash, rowKey: current.destination_row_key,
        rowHash: destinationFingerprint, sourceIdentity: current.destination_identity_key,
        fingerprint: destinationFingerprint, privacyClass: current.destination_privacy_class,
        receiptId: destinationReceiptId, actorSubjectId: actor.subjectId,
        supersedesBankFactId: current.destination_bank_fact_id,
      }),
      transferPairInsert(db, { id: pairId, outflowBankFactId: sourceBankFactId,
        inflowBankFactId: destinationBankFactId, receiptId: pairReceiptId,
        actorSubjectId: actor.subjectId, supersedesPairId: current.pair_id }),
      effectInsert(db, { id: effectId, transferId, effectKind: "correction",
        revision: expectedRevision + 1, pairId, sourceBankFactId, destinationBankFactId,
        amountRial, postingAt, reasonCode, predecessorEffectId: current.effect_id,
        commandReceiptId, actor }),
      db.prepare(`UPDATE finance_bank_facts_v2 SET record_state='superseded',revision=revision+1,
        updated_at=CURRENT_TIMESTAMP WHERE id=? AND record_state='active'`)
        .bind(current.source_bank_fact_id),
      db.prepare(`UPDATE finance_bank_facts_v2 SET record_state='superseded',revision=revision+1,
        updated_at=CURRENT_TIMESTAMP WHERE id=? AND record_state='active'`)
        .bind(current.destination_bank_fact_id),
      db.prepare(`UPDATE finance_internal_transfer_pairs_v2 SET pair_state='superseded',
        revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND pair_state='confirmed'`)
        .bind(current.pair_id),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:source`), "bank_fact",
        sourceBankFactId, "supersede", actor.subjectId, reasonCode, sourceFingerprint,
        sourceReceiptId, current.source_fingerprint),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:destination`), "bank_fact",
        destinationBankFactId, "supersede", actor.subjectId, reasonCode,
        destinationFingerprint, destinationReceiptId, current.destination_fingerprint),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:pair`), "internal_transfer",
        pairId, "supersede", actor.subjectId, reasonCode, effectHash, pairReceiptId,
        await objectHash(current.pair_id)),
      auditInsert(db, await stableId("audit", seed), actor, transferId, effectId,
        commandReceiptId, "effect", effectId, "correct", reasonCode,
        await objectHash(current), effectHash),
      financeReceiptComplete(db, sourceReceiptId, "bank_fact", sourceBankFactId, sourceFingerprint),
      financeReceiptComplete(db, destinationReceiptId, "bank_fact", destinationBankFactId,
        destinationFingerprint),
      financeReceiptComplete(db, pairReceiptId, "internal_transfer", pairId, effectHash),
      commandReceiptComplete(db, commandReceiptId, "internal_transfer", transferId, effectHash),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadTransferDetail(db, actor, retry.target_id), true);
    await assertTransferCommandCurrent(db, actor, transferId, expectedRevision,
      R1_G04_CAPABILITIES.CORRECT, [R1_G04_ROLES.FINANCE], "debit", "credit");
    throw error;
  }
  return mutationResult(await loadTransferDetail(db, actor, transferId), false);
}

async function reverseTransfer(request, db, actor, transferId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedRevision = requiredRevision(body.expectedRevision);
  const postingAt = requiredBusinessDate(body.postingAt, "postingAt");
  const reasonCode = requiredText(body.reasonCode, "reasonCode", 500);
  await requireTransferAccess(db, actor, transferId, "debit", "credit");
  const current = await requireCurrentEffect(db, transferId, expectedRevision);
  requireMutableEffect(current);
  if (postingAt < String(current.posting_at).slice(0, 10)) throw new ApiError(
    "R1_G04_REVERSAL_DATE_INVALID", 409, "تاریخ برگشت نمی‌تواند پیش از تاریخ اثر جاری باشد");
  const commandType = "r1_g04.transfer.reverse";
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId,
    organizationId: actor.organizationId, transferId, expectedRevision, postingAt, reasonCode });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadTransferDetail(db, actor, replay.target_id), true);

  const seed = `${actor.organizationId}:${commandType}:${key}`;
  const commandReceiptId = await stableId("command", seed);
  const sourceReceiptId = await stableId("finance-receipt", `${seed}:source`);
  const destinationReceiptId = await stableId("finance-receipt", `${seed}:destination`);
  const pairReceiptId = await stableId("finance-receipt", `${seed}:pair`);
  const effectId = await stableId("effect", `${transferId}:${expectedRevision + 1}:${seed}`);
  const sourceBankFactId = await stableId("bank-fact", `${seed}:source`);
  const destinationBankFactId = await stableId("bank-fact", `${seed}:destination`);
  const pairId = await stableId("pair", seed);
  const sourceFingerprint = await objectHash({ fingerprint, side: "source", effectKind: "reversal" });
  const destinationFingerprint = await objectHash({ fingerprint, side: "destination", effectKind: "reversal" });
  const effectHash = await objectHash({ transferId, effectId, revision: expectedRevision + 1,
    amountRial: current.amount_rial, postingAt, sourceBankFactId, destinationBankFactId,
    pairId, reasonCode });

  try {
    await db.batch([
      commandReceiptTransferGuarded(db, commandReceiptId, commandType, key, fingerprint, actor,
        transferId, expectedRevision, R1_G04_CAPABILITIES.REVERSE, "debit", "credit", false),
      financeReceiptInsertBound(db, sourceReceiptId, `${commandType}.source`, key,
        sourceFingerprint, actor.subjectId, commandReceiptId),
      financeReceiptInsertBound(db, destinationReceiptId, `${commandType}.destination`, key,
        destinationFingerprint, actor.subjectId, commandReceiptId),
      financeReceiptInsertBound(db, pairReceiptId, `${commandType}.pair`, key,
        effectHash, actor.subjectId, commandReceiptId),
      transferPairInsert(db, { id: pairId, outflowBankFactId: current.source_bank_fact_id,
        inflowBankFactId: current.destination_bank_fact_id, receiptId: pairReceiptId,
        actorSubjectId: actor.subjectId, reversalOfPairId: current.pair_id }),
      bankFactInsert(db, {
        id: sourceBankFactId, accountId: current.source_account_id, direction: "inflow",
        effectType: "reversal", amountRial: current.amount_rial, postingAt,
        sourceReference: `REVERSAL:${current.source_reference}`,
        artifactHash: current.source_artifact_hash, rowKey: `reversal:${current.source_bank_fact_id}`,
        rowHash: sourceFingerprint,
        sourceIdentity: `r1-g04:${actor.organizationId}:${transferId}:reversal:${current.effect_id}:source`,
        fingerprint: sourceFingerprint, privacyClass: current.source_privacy_class,
        receiptId: sourceReceiptId, actorSubjectId: actor.subjectId,
        reversalOfBankFactId: current.source_bank_fact_id,
      }),
      bankFactInsert(db, {
        id: destinationBankFactId, accountId: current.destination_account_id,
        direction: "outflow", effectType: "reversal", amountRial: current.amount_rial,
        postingAt, sourceReference: `REVERSAL:${current.destination_reference}`,
        artifactHash: current.destination_artifact_hash,
        rowKey: `reversal:${current.destination_bank_fact_id}`, rowHash: destinationFingerprint,
        sourceIdentity: `r1-g04:${actor.organizationId}:${transferId}:reversal:${current.effect_id}:destination`,
        fingerprint: destinationFingerprint, privacyClass: current.destination_privacy_class,
        receiptId: destinationReceiptId, actorSubjectId: actor.subjectId,
        reversalOfBankFactId: current.destination_bank_fact_id,
      }),
      effectInsert(db, { id: effectId, transferId, effectKind: "reversal",
        revision: expectedRevision + 1, pairId, sourceBankFactId, destinationBankFactId,
        amountRial: current.amount_rial, postingAt, reasonCode,
        predecessorEffectId: current.effect_id, commandReceiptId, actor }),
      db.prepare(`UPDATE finance_internal_transfer_pairs_v2 SET pair_state='reversed',
        revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND pair_state='confirmed'`)
        .bind(current.pair_id),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:source`), "bank_fact",
        sourceBankFactId, "reverse", actor.subjectId, reasonCode, sourceFingerprint,
        sourceReceiptId, current.source_fingerprint),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:destination`), "bank_fact",
        destinationBankFactId, "reverse", actor.subjectId, reasonCode,
        destinationFingerprint, destinationReceiptId, current.destination_fingerprint),
      financeAuditInsert(db, await stableId("finance-audit", `${seed}:pair`), "internal_transfer",
        pairId, "reverse", actor.subjectId, reasonCode, effectHash, pairReceiptId,
        await objectHash(current.pair_id)),
      auditInsert(db, await stableId("audit", seed), actor, transferId, effectId,
        commandReceiptId, "effect", effectId, "reverse", reasonCode,
        await objectHash(current), effectHash),
      financeReceiptComplete(db, sourceReceiptId, "bank_fact", sourceBankFactId, sourceFingerprint),
      financeReceiptComplete(db, destinationReceiptId, "bank_fact", destinationBankFactId,
        destinationFingerprint),
      financeReceiptComplete(db, pairReceiptId, "internal_transfer", pairId, effectHash),
      commandReceiptComplete(db, commandReceiptId, "internal_transfer", transferId, effectHash),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadTransferDetail(db, actor, retry.target_id), true);
    await assertTransferCommandCurrent(db, actor, transferId, expectedRevision,
      R1_G04_CAPABILITIES.REVERSE, [R1_G04_ROLES.FINANCE], "debit", "credit");
    throw error;
  }
  return mutationResult(await loadTransferDetail(db, actor, transferId), false);
}

async function reconcileTransfer(request, db, actor, transferId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedRevision = requiredRevision(body.expectedRevision);
  const note = optionalText(body.note, 1000);
  await requireTransferAccess(db, actor, transferId, "read", "read");
  const current = await requireCurrentEffect(db, transferId, expectedRevision);
  requireMutableEffect(current);
  if (Number(current.is_reconciled) === 1) throw new ApiError(
    "R1_G04_ALREADY_RECONCILED", 409, "اثر جاری انتقال قبلاً تطبیق شده است");
  const commandType = "r1_g04.transfer.reconcile";
  const snapshotHash = await objectHash({ transferId, effectId: current.effect_id,
    revision: current.revision, amountRial: current.amount_rial, postingAt: current.posting_at,
    sourceBankFactId: current.source_bank_fact_id,
    destinationBankFactId: current.destination_bank_fact_id, pairId: current.pair_id,
    profitLossEffectRial: 0 });
  const fingerprint = await objectHash({ actorSubjectId: actor.subjectId,
    organizationId: actor.organizationId, transferId, expectedRevision, note, snapshotHash });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return mutationResult(await loadTransferDetail(db, actor, replay.target_id), true);
  const seed = `${actor.organizationId}:${commandType}:${key}`;
  const commandReceiptId = await stableId("command", seed);
  const reconciliationId = await stableId("reconciliation", seed);
  try {
    await db.batch([
      commandReceiptTransferGuarded(db, commandReceiptId, commandType, key, fingerprint, actor,
        transferId, expectedRevision, R1_G04_CAPABILITIES.RECONCILE, "read", "read", true),
      db.prepare(`INSERT INTO r1_g04_reconciliations
        (id,transfer_id,effect_id,result_state,note,snapshot_hash,command_receipt_id,
         reconciled_membership_id,reconciled_by_subject_id)
        VALUES (?,?,?,'balanced',?,?,?,?,?)`).bind(reconciliationId, transferId,
          current.effect_id, note, snapshotHash, commandReceiptId, actor.membershipId,
          actor.subjectId),
      auditInsert(db, await stableId("audit", seed), actor, transferId, current.effect_id,
        commandReceiptId, "reconciliation", reconciliationId, "reconcile",
        "R1_G04_TRANSFER_BALANCED", null, snapshotHash),
      commandReceiptComplete(db, commandReceiptId, "internal_transfer", transferId, snapshotHash),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return mutationResult(await loadTransferDetail(db, actor, retry.target_id), true);
    await assertTransferCommandCurrent(db, actor, transferId, expectedRevision,
      R1_G04_CAPABILITIES.RECONCILE,
      [R1_G04_ROLES.FINANCE, R1_G04_ROLES.MANAGEMENT], "read", "read");
    throw error;
  }
  return mutationResult(await loadTransferDetail(db, actor, transferId), false);
}

async function loadWorkspace(db, actor) {
  const accounts = await all(db, `SELECT account.id,account.display_name,account.bank_name,
      account.masked_identifier,account.currency,account.privacy_class,
      EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=account.id
          AND scope.permission='debit' AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)) AS can_debit,
      EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=account.id
          AND scope.permission='credit' AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)) AS can_credit
    FROM finance_account_effective_states_v2 account
    JOIN r1_g04_organization_accounts organization_account
      ON organization_account.financial_account_id=account.id
    WHERE organization_account.organization_id=? AND organization_account.valid_from<=?
      AND (organization_account.valid_to IS NULL OR ?<organization_account.valid_to)
      AND (organization_account.revoked_at IS NULL OR ?<organization_account.revoked_at)
      AND account.effective_state='active' AND account.account_kind='bank'
      AND account.currency='IRR' AND account.privacy_class='financial'
      AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=account.id
          AND scope.permission='read' AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at))
    ORDER BY account.display_name,account.id`, actor.membershipId, actor.authorizedAt,
    actor.authorizedAt, actor.authorizedAt, actor.membershipId, actor.authorizedAt,
    actor.authorizedAt, actor.authorizedAt, actor.organizationId, actor.authorizedAt,
    actor.authorizedAt, actor.authorizedAt, actor.membershipId, actor.authorizedAt,
    actor.authorizedAt, actor.authorizedAt);
  const transfers = await all(db, `SELECT current.*,source.display_name AS source_name,
      source.masked_identifier AS source_masked_identifier,
      destination.display_name AS destination_name,
      destination.masked_identifier AS destination_masked_identifier
    FROM r1_g04_current_transfers_v1 current
    JOIN finance_accounts_v2 source ON source.id=current.source_account_id
    JOIN finance_accounts_v2 destination ON destination.id=current.destination_account_id
    WHERE current.organization_id=?
      AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=current.source_account_id
          AND scope.permission='read' AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at))
      AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=current.destination_account_id
          AND scope.permission='read' AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at))
    ORDER BY current.recorded_at DESC,current.transfer_id DESC LIMIT 50`,
  actor.organizationId, actor.membershipId, actor.authorizedAt, actor.authorizedAt,
  actor.authorizedAt, actor.membershipId, actor.authorizedAt, actor.authorizedAt,
  actor.authorizedAt);
  const rows = transfers.map(transferSummaryRow);
  return {
    schemaVersion: R1_G04_SCHEMA_VERSION,
    readModelVersion: R1_G04_READ_MODEL_VERSION,
    authority: rolePayload(actor),
    accounts: accounts.map(accountRow),
    transfers: rows,
    summary: {
      total: rows.length,
      pendingReconciliation: rows.filter((row) => row.state === "pending_reconciliation").length,
      reconciled: rows.filter((row) => row.state === "reconciled").length,
      reversed: rows.filter((row) => row.state === "reversed").length,
      integrityFailures: rows.filter((row) => row.state === "integrity_failure").length,
      vehicleCostEffectRial: 0,
      revenueEffectRial: 0,
      profitLossEffectRial: 0,
    },
  };
}

async function loadTransferDetail(db, actor, transferId) {
  const transfer = await first(db, `SELECT transfer.*,source.display_name AS source_name,
      source.masked_identifier AS source_masked_identifier,
      destination.display_name AS destination_name,
      destination.masked_identifier AS destination_masked_identifier
    FROM r1_g04_internal_transfers transfer
    JOIN finance_accounts_v2 source ON source.id=transfer.source_account_id
    JOIN finance_accounts_v2 destination ON destination.id=transfer.destination_account_id
    WHERE transfer.id=? AND transfer.organization_id=?`, transferId, actor.organizationId);
  if (!transfer) throw unavailableError();
  const effects = await all(db, `SELECT state.*,
      source.direction AS source_direction,source.effect_type AS source_effect_type,
      source.reversal_of_bank_fact_id AS source_reversal_of_bank_fact_id,
      source.supersedes_bank_fact_id AS source_supersedes_bank_fact_id,
      destination.direction AS destination_direction,
      destination.effect_type AS destination_effect_type,
      destination.reversal_of_bank_fact_id AS destination_reversal_of_bank_fact_id,
      destination.supersedes_bank_fact_id AS destination_supersedes_bank_fact_id,
      pair.supersedes_transfer_pair_id,pair.reversal_of_transfer_pair_id,
      reconciliation.id AS reconciliation_id,reconciliation.result_state,
      reconciliation.note AS reconciliation_note,
      reconciliation.reconciled_by_subject_id,reconciliation.recorded_at AS reconciled_at
    FROM r1_g04_transfer_effect_states_v1 state
    JOIN finance_bank_facts_v2 source ON source.id=state.source_bank_fact_id
    JOIN finance_bank_facts_v2 destination ON destination.id=state.destination_bank_fact_id
    JOIN finance_internal_transfer_pairs_v2 pair ON pair.id=state.pair_id
    LEFT JOIN r1_g04_reconciliations reconciliation ON reconciliation.effect_id=state.effect_id
    WHERE state.transfer_id=? ORDER BY state.revision`, transferId);
  if (effects.length === 0) throw new ApiError("R1_G04_INTEGRITY_FAILURE", 409,
    "زنجیره انتقال داخلی کامل نیست");
  const mapped = effects.map(effectRow);
  const current = mapped.at(-1);
  return {
    id: String(transfer.id),
    immutableTransferIdentity: String(transfer.id),
    organizationId: String(transfer.organization_id),
    currency: String(transfer.currency),
    sourceAccount: { id: String(transfer.source_account_id), name: String(transfer.source_name),
      maskedIdentifier: nullableString(transfer.source_masked_identifier) },
    destinationAccount: { id: String(transfer.destination_account_id),
      name: String(transfer.destination_name),
      maskedIdentifier: nullableString(transfer.destination_masked_identifier) },
    sourceReference: String(transfer.source_reference),
    destinationReference: String(transfer.destination_reference),
    createdBySubjectId: String(transfer.created_by_subject_id),
    recordedAt: String(transfer.recorded_at),
    current,
    effects: mapped,
    invariants: { pairedBankFactCount: 2, orphanBankFactCount: 0,
      vehicleCostEffectRial: 0, revenueEffectRial: 0, profitLossEffectRial: 0 },
    capabilities: rolePayload(actor).capabilities,
  };
}

async function effectiveAuthorization(db, subjectId, at) {
  const result = await db.prepare(`SELECT membership.id AS membership_id,membership.organization_id,
      assignment.id AS role_assignment_id,assignment.role_id
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    WHERE membership.subject_id=? AND membership.valid_from<=?
      AND (membership.valid_to IS NULL OR ?<membership.valid_to)
      AND (membership.disabled_at IS NULL OR ?<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR ?<membership.revoked_at)
      AND assignment.valid_from<=?
      AND (assignment.valid_to IS NULL OR ?<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR ?<assignment.revoked_at)
    ORDER BY membership.valid_from DESC,assignment.valid_from DESC,membership.id,assignment.id`)
    .bind(subjectId, at, at, at, at, at, at, at).all();
  const rows = result.results ?? [];
  if (rows.length !== 1) return null;
  const row = rows[0];
  const capabilities = await all(db, `SELECT grant_row.capability_id
    FROM authorization_role_capabilities grant_row
    JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id
    WHERE grant_row.role_id=? ORDER BY grant_row.capability_id`, row.role_id);
  return Object.freeze({
    membershipId: String(row.membership_id),
    organizationId: String(row.organization_id),
    roleAssignmentId: String(row.role_assignment_id),
    role: String(row.role_id),
    capabilities: new Set(capabilities.map((entry) => String(entry.capability_id))),
    authorizedAt: at,
  });
}

async function requireAccountPermission(db, actor, accountId, permission) {
  const row = await first(db, `SELECT account.id,account.privacy_class,account.currency
    FROM finance_account_effective_states_v2 account
    JOIN r1_g04_organization_accounts organization_account
      ON organization_account.financial_account_id=account.id
    WHERE account.id=? AND account.account_kind='bank' AND account.currency='IRR'
      AND account.privacy_class='financial' AND account.effective_state='active'
      AND organization_account.organization_id=? AND organization_account.valid_from<=?
      AND (organization_account.valid_to IS NULL OR ?<organization_account.valid_to)
      AND (organization_account.revoked_at IS NULL OR ?<organization_account.revoked_at)
      AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=account.id
          AND scope.permission='read' AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at))
      AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes scope
        WHERE scope.membership_id=? AND scope.financial_account_id=account.id
          AND scope.permission=? AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at))`, accountId,
  actor.organizationId, actor.authorizedAt, actor.authorizedAt, actor.authorizedAt,
  actor.membershipId, actor.authorizedAt, actor.authorizedAt, actor.authorizedAt,
  actor.membershipId, permission, actor.authorizedAt, actor.authorizedAt, actor.authorizedAt);
  if (!row) throw unavailableError();
  return row;
}

async function requireCompatibleAccounts(db, actor, sourceAccountId, destinationAccountId) {
  const source = await requireAccountPermission(db, actor, sourceAccountId, "debit");
  const destination = await requireAccountPermission(db, actor, destinationAccountId, "credit");
  if (String(source.currency) !== String(destination.currency)
    || String(source.privacy_class) !== String(destination.privacy_class)) {
    throw new ApiError("R1_G04_ACCOUNT_BOUNDARY_MISMATCH", 409,
      "حساب‌های انتقال باید واحد پول و مرز محرمانگی یکسان داشته باشند");
  }
  return { privacyClass: String(source.privacy_class), currency: String(source.currency) };
}

async function requireTransferAccess(db, actor, transferId, sourcePermission, destinationPermission) {
  const transfer = await first(db, `SELECT * FROM r1_g04_internal_transfers
    WHERE id=? AND organization_id=?`, transferId, actor.organizationId);
  if (!transfer) throw unavailableError();
  await requireAccountPermission(db, actor, transfer.source_account_id, sourcePermission);
  await requireAccountPermission(db, actor, transfer.destination_account_id, destinationPermission);
  return transfer;
}

async function requireCurrentEffect(db, transferId, expectedRevision) {
  const row = await first(db, `SELECT current.*,source.source_reference,
      source.source_artifact_hash,source.source_row_key,source.source_identity_key,
      source.source_fingerprint,source.privacy_class AS source_privacy_class,
      destination.source_reference AS destination_reference,
      destination.source_artifact_hash AS destination_artifact_hash,
      destination.source_row_key AS destination_row_key,
      destination.source_identity_key AS destination_identity_key,
      destination.source_fingerprint AS destination_fingerprint,
      destination.privacy_class AS destination_privacy_class
    FROM r1_g04_current_transfers_v1 current
    JOIN finance_bank_facts_v2 source ON source.id=current.source_bank_fact_id
    JOIN finance_bank_facts_v2 destination ON destination.id=current.destination_bank_fact_id
    WHERE current.transfer_id=?`, transferId);
  if (!row) throw unavailableError();
  if (Number(row.revision) !== expectedRevision) throw staleRevisionError(Number(row.revision));
  return row;
}

function requireMutableEffect(current) {
  if (!current || current.effect_kind === "reversal" || current.transfer_state === "reversed") {
    throw new ApiError("R1_G04_TRANSFER_ALREADY_REVERSED", 409,
      "انتقال برگشت‌خورده اثر جاری قابل اصلاح یا برگشت دوباره ندارد");
  }
  if (current.effective_state !== "active") throw new ApiError("R1_G04_INTEGRITY_FAILURE", 409,
    "زنجیره انتقال داخلی کامل نیست");
}

function commandReceiptCreateGuarded(db, id, commandType, key, fingerprint, actor,
  sourceAccountId, destinationAccountId, capability) {
  return db.prepare(`INSERT INTO r1_g04_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',? WHERE EXISTS (
      SELECT 1 FROM r1_g05_organization_memberships membership
      JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
      JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
      JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
      WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
        AND assignment.id=? AND assignment.role_id=? AND grant_row.capability_id=?
        AND assignment.role_id='ROLE-FINANCE'
        AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
        AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
        AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
        AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
        AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
        AND ${organizationScopeGuard("membership")}
        AND ${accountGuard("membership", "?", "debit")}
        AND ${accountGuard("membership", "?", "credit")}
    )`).bind(id, commandType, key, fingerprint, actor.subjectId, actor.membershipId,
    actor.subjectId, actor.organizationId, actor.roleAssignmentId, actor.role, capability,
    sourceAccountId, destinationAccountId);
}

function commandReceiptTransferGuarded(db, id, commandType, key, fingerprint, actor,
  transferId, expectedRevision, capability, sourcePermission, destinationPermission,
  requirePendingReconciliation) {
  return db.prepare(`INSERT INTO r1_g04_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',? WHERE EXISTS (
      SELECT 1 FROM r1_g05_organization_memberships membership
      JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
      JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
      JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
      JOIN r1_g04_current_transfers_v1 current
        ON current.transfer_id=? AND current.organization_id=membership.organization_id
        AND current.revision=? AND current.effect_kind IN ('original','correction')
        AND current.effective_state='active'
        AND (?=0 OR current.transfer_state='pending_reconciliation')
      WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
        AND assignment.id=? AND assignment.role_id=? AND grant_row.capability_id=?
        AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
        AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
        AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
        AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
        AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
        AND ${organizationScopeGuard("membership")}
        AND ${accountGuard("membership", "current.source_account_id", sourcePermission)}
        AND ${accountGuard("membership", "current.destination_account_id", destinationPermission)}
    )`).bind(id, commandType, key, fingerprint, actor.subjectId, transferId, expectedRevision,
    requirePendingReconciliation ? 1 : 0, actor.membershipId, actor.subjectId,
    actor.organizationId, actor.roleAssignmentId, actor.role, capability);
}

function organizationScopeGuard(membershipAlias) {
  return `EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes organization_scope
    WHERE organization_scope.membership_id=${membershipAlias}.id
      AND organization_scope.scope_kind='organization'
      AND organization_scope.object_id=${membershipAlias}.organization_id
      AND organization_scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (organization_scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<organization_scope.valid_to)
      AND (organization_scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<organization_scope.revoked_at))`;
}

function accountGuard(membershipAlias, accountExpression, permission) {
  return `EXISTS (SELECT 1 FROM r1_g04_organization_accounts organization_account
      JOIN finance_account_effective_states_v2 account
        ON account.id=organization_account.financial_account_id
      WHERE organization_account.organization_id=${membershipAlias}.organization_id
        AND organization_account.financial_account_id=${accountExpression}
        AND organization_account.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (organization_account.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<organization_account.valid_to)
        AND (organization_account.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<organization_account.revoked_at)
        AND account.account_kind='bank' AND account.currency='IRR'
        AND account.privacy_class='financial' AND account.effective_state='active'
        AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes read_scope
          WHERE read_scope.membership_id=${membershipAlias}.id
            AND read_scope.financial_account_id=account.id AND read_scope.permission='read'
            AND read_scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
            AND (read_scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<read_scope.valid_to)
            AND (read_scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<read_scope.revoked_at))
        AND EXISTS (SELECT 1 FROM r1_g04_membership_account_scopes action_scope
          WHERE action_scope.membership_id=${membershipAlias}.id
            AND action_scope.financial_account_id=account.id AND action_scope.permission='${permission}'
            AND action_scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
            AND (action_scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<action_scope.valid_to)
            AND (action_scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<action_scope.revoked_at)))`;
}

function bankFactInsert(db, value) {
  return db.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
     source_reference,source_artifact_hash,source_row_key,source_row_hash,source_identity_key,
     source_fingerprint,privacy_class,record_state,revision,idempotency_receipt_id,
     reversal_of_bank_fact_id,supersedes_bank_fact_id,created_by_subject_id)
    VALUES (?,?,?,?,?,'IRR',?,'r1_g04_internal_transfer',?,?,?,?,?,? ,?,'active',0,?,?,?,?)`)
    .bind(value.id, value.accountId, value.direction, value.effectType, value.amountRial,
      value.postingAt, value.sourceReference, value.artifactHash ?? null, value.rowKey ?? null,
      value.rowHash ?? null, value.sourceIdentity, value.fingerprint, value.privacyClass,
      value.receiptId, value.reversalOfBankFactId ?? null, value.supersedesBankFactId ?? null,
      value.actorSubjectId);
}

function transferPairInsert(db, value) {
  return db.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
    (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,fee_obligation_id,
     supersedes_transfer_pair_id,reversal_of_transfer_pair_id,revision,
     idempotency_receipt_id,created_by_subject_id)
    VALUES (?,?,?,'confirmed',NULL,?,?,0,?,?)`).bind(value.id, value.outflowBankFactId,
    value.inflowBankFactId, value.supersedesPairId ?? null, value.reversalOfPairId ?? null,
    value.receiptId, value.actorSubjectId);
}

function effectInsert(db, value) {
  return db.prepare(`INSERT INTO r1_g04_transfer_effects
    (id,transfer_id,effect_kind,revision,pair_id,source_bank_fact_id,destination_bank_fact_id,
     amount_rial,posting_at,reason_code,predecessor_effect_id,command_receipt_id,
     created_membership_id,created_by_subject_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(value.id, value.transferId, value.effectKind,
    value.revision, value.pairId, value.sourceBankFactId, value.destinationBankFactId,
    value.amountRial, value.postingAt, value.reasonCode, value.predecessorEffectId,
    value.commandReceiptId, value.actor.membershipId, value.actor.subjectId);
}

function financeReceiptInsertBound(db, id, commandType, key, fingerprint, subjectId,
  commandReceiptId) {
  return db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',? WHERE EXISTS (
      SELECT 1 FROM r1_g04_command_receipts receipt
      WHERE receipt.id=? AND receipt.state='pending' AND receipt.created_by_subject_id=?)`)
    .bind(id, commandType, key, fingerprint, subjectId, commandReceiptId, subjectId);
}

function financeReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE finance_idempotency_receipts_v2 SET state='completed',target_kind=?,
    target_id=?,target_revision=0,result_hash=?,completed_at=CURRENT_TIMESTAMP
    WHERE id=? AND state='pending'`).bind(targetKind, targetId, resultHash, id);
}

function commandReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE r1_g04_command_receipts SET state='completed',target_kind=?,target_id=?,
    result_hash=?,completed_at=CURRENT_TIMESTAMP WHERE id=? AND state='pending'`)
    .bind(targetKind, targetId, resultHash, id);
}

function financeAuditInsert(db, id, targetKind, targetId, action, subjectId, reasonCode,
  afterHash, receiptId, beforeHash = null) {
  return db.prepare(`INSERT INTO finance_audit_events_v2
    (id,target_kind,target_id,action,actor_subject_id,reason_code,before_hash,after_hash,
     idempotency_receipt_id) VALUES (?,?,?,?,?,?,?,?,?)`).bind(id, targetKind, targetId,
    action, subjectId, reasonCode, beforeHash, afterHash, receiptId);
}

function auditInsert(db, id, actor, transferId, effectId, receiptId, targetKind,
  targetId, action, reasonCode, beforeHash, afterHash) {
  return db.prepare(`INSERT INTO r1_g04_audit_events
    (id,organization_id,transfer_id,effect_id,command_receipt_id,target_kind,target_id,
     action,actor_subject_id,reason_code,before_hash,after_hash)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, actor.organizationId, transferId, effectId,
    receiptId, targetKind, targetId, action, actor.subjectId, reasonCode, beforeHash, afterHash);
}

async function commandRetry(db, commandType, key, fingerprint) {
  const row = await first(db, `SELECT request_fingerprint,state,target_id
    FROM r1_g04_command_receipts WHERE command_type=? AND idempotency_key=?`, commandType, key);
  if (!row) return null;
  if (String(row.request_fingerprint) !== fingerprint) throw new ApiError(
    "R1_IDEMPOTENCY_KEY_REUSED", 409, "کلید تکرار با درخواست دیگری استفاده شده است");
  if (row.state !== "completed" || row.target_id == null) throw new ApiError(
    "R1_COMMAND_IN_PROGRESS", 409, "فرمان هم‌اکنون در حال ثبت است");
  return row;
}

async function assertCurrentAuthorization(db, actor, capability, roles) {
  const current = await effectiveAuthorization(db, actor.subjectId, new Date().toISOString());
  if (!current || current.membershipId !== actor.membershipId
    || current.organizationId !== actor.organizationId || current.role !== actor.role
    || !roles.includes(current.role) || !current.capabilities.has(capability)) {
    throw unavailableError();
  }
}

async function assertTransferCommandCurrent(db, actor, transferId, expectedRevision,
  capability, roles, sourcePermission, destinationPermission) {
  await assertCurrentAuthorization(db, actor, capability, roles);
  await requireTransferAccess(db, { ...actor, authorizedAt: new Date().toISOString() }, transferId,
    sourcePermission, destinationPermission);
  const current = await first(db, `SELECT revision,effect_kind,effective_state
    FROM r1_g04_current_transfers_v1 WHERE transfer_id=?`, transferId);
  if (!current) throw unavailableError();
  if (Number(current.revision) !== expectedRevision) throw staleRevisionError(Number(current.revision));
  requireMutableEffect(current);
}

function rolePayload(actor) {
  return {
    subjectId: actor.subjectId,
    organizationId: actor.organizationId,
    membershipId: actor.membershipId,
    role: actor.role,
    capabilities: {
      read: actor.capabilities.has(R1_G04_CAPABILITIES.READ),
      create: actor.role === R1_G04_ROLES.FINANCE
        && actor.capabilities.has(R1_G04_CAPABILITIES.CREATE),
      correct: actor.role === R1_G04_ROLES.FINANCE
        && actor.capabilities.has(R1_G04_CAPABILITIES.CORRECT),
      reverse: actor.role === R1_G04_ROLES.FINANCE
        && actor.capabilities.has(R1_G04_CAPABILITIES.REVERSE),
      reconcile: actor.capabilities.has(R1_G04_CAPABILITIES.RECONCILE),
    },
  };
}

function requireAction(actor, capability, roles) {
  if (!roles.includes(actor.role) || !actor.capabilities.has(capability)) throw new ApiError(
    "R1_CAPABILITY_FORBIDDEN", 403, "این نقش مجوز انجام این عملیات را ندارد");
}

function accountRow(row) {
  return { id: String(row.id), name: String(row.display_name),
    bankName: nullableString(row.bank_name), maskedIdentifier: nullableString(row.masked_identifier),
    currency: String(row.currency), canDebit: Number(row.can_debit) === 1,
    canCredit: Number(row.can_credit) === 1 };
}

function transferSummaryRow(row) {
  return { id: String(row.transfer_id), immutableTransferIdentity: String(row.transfer_id),
    sourceAccount: { id: String(row.source_account_id), name: String(row.source_name),
      maskedIdentifier: nullableString(row.source_masked_identifier) },
    destinationAccount: { id: String(row.destination_account_id),
      name: String(row.destination_name),
      maskedIdentifier: nullableString(row.destination_masked_identifier) },
    amountRial: Number(row.amount_rial), postingAt: String(row.posting_at),
    revision: Number(row.revision), effectKind: String(row.effect_kind),
    state: String(row.transfer_state), reconciled: Number(row.is_reconciled) === 1,
    vehicleCostEffectRial: 0, revenueEffectRial: 0, profitLossEffectRial: 0 };
}

function effectRow(row) {
  return {
    id: String(row.effect_id), kind: String(row.effect_kind), revision: Number(row.revision),
    pairId: String(row.pair_id), predecessorEffectId: nullableString(row.predecessor_effect_id),
    amountRial: Number(row.amount_rial), postingAt: String(row.posting_at),
    reasonCode: String(row.reason_code), effectiveState: String(row.effective_state),
    sourceBankFact: { id: String(row.source_bank_fact_id), direction: String(row.source_direction),
      effectType: String(row.source_effect_type),
      reversalOfBankFactId: nullableString(row.source_reversal_of_bank_fact_id),
      supersedesBankFactId: nullableString(row.source_supersedes_bank_fact_id),
      accountEffectRial: Number(row.source_account_effect_rial) },
    destinationBankFact: { id: String(row.destination_bank_fact_id),
      direction: String(row.destination_direction), effectType: String(row.destination_effect_type),
      reversalOfBankFactId: nullableString(row.destination_reversal_of_bank_fact_id),
      supersedesBankFactId: nullableString(row.destination_supersedes_bank_fact_id),
      accountEffectRial: Number(row.destination_account_effect_rial) },
    pairLineage: { supersedesPairId: nullableString(row.supersedes_transfer_pair_id),
      reversalOfPairId: nullableString(row.reversal_of_transfer_pair_id) },
    profitAndLoss: { vehicleCostEffectRial: 0, revenueEffectRial: 0, profitLossEffectRial: 0 },
    reconciliation: row.reconciliation_id == null ? null : {
      id: String(row.reconciliation_id), result: String(row.result_state),
      note: nullableString(row.reconciliation_note),
      reconciledBySubjectId: String(row.reconciled_by_subject_id),
      recordedAt: String(row.reconciled_at),
    },
    recordedAt: String(row.recorded_at),
  };
}

function mutationResult(transfer, idempotentReplay) {
  return { transfer, idempotentReplay, expectedRevision: transfer.current.revision };
}

function mapDatabaseError(message) {
  if (message.includes("R1_G04_INTERNAL_TRANSFER_ALLOCATION_FORBIDDEN")) return new ApiError(
    "R1_G04_PNL_ALLOCATION_FORBIDDEN", 409,
    "انتقال داخلی به هزینه خودرو، درآمد یا سود و زیان تخصیص داده نمی‌شود");
  if (message.includes("R1_G04_RECONCILIATION_INTEGRITY_FAILURE")
    || message.includes("R1_G04_BANK_FACT_PAIR_INVALID")
    || message.includes("R1_G04_TRANSFER_PAIR_INVALID")) return new ApiError(
    "R1_G04_INTEGRITY_FAILURE", 409, "زنجیره انتقال داخلی کامل نیست");
  if (message.includes("R1_G04_EFFECT_LINEAGE_INVALID")
    || message.includes("R1_G04_CORRECTION_LINEAGE_INVALID")
    || message.includes("R1_G04_REVERSAL_LINEAGE_INVALID")
    || message.includes("incompatible internal transfer")
    || message.includes("incompatible bank fact")) return new ApiError(
    "R1_G04_LINEAGE_CONFLICT", 409, "اصلاح یا برگشت با زنجیره immutable انتقال منطبق نیست");
  if (message.includes("UNIQUE constraint failed: r1_g04_reconciliations.effect_id")) return new ApiError(
    "R1_G04_ALREADY_RECONCILED", 409, "اثر جاری انتقال قبلاً تطبیق شده است");
  if (message.includes("UNIQUE constraint failed") || message.includes("already has canonical")
    || message.includes("R1_G04_ORIGINAL_EFFECT_DUPLICATE")) return new ApiError(
    "R1_CANONICAL_CONFLICT", 409, "ثبت با حقیقت پایدار موجود تعارض دارد");
  return null;
}

function rejectClientAuthorityFields(body) {
  for (const field of AUTHORITY_FIELDS) {
    if (Object.hasOwn(body, field)) throw new ApiError(
      "R1_CLIENT_AUTHORITY_FIELD_FORBIDDEN", 400,
      "فیلدهای اختیار و هویت فقط در سمت سرور تعیین می‌شوند");
  }
}

async function jsonBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) throw new ApiError(
    "R1_JSON_REQUIRED", 415, "بدنه JSON لازم است");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(
    "R1_JSON_INVALID", 400, "بدنه JSON معتبر نیست");
  return body;
}

function idempotencyKey(request) {
  return requiredText(request.headers.get("idempotency-key"), "idempotency-key", 180);
}

function requiredText(value, field, maxLength) {
  const result = String(value ?? "").trim();
  if (!result || result.length > maxLength) throw new ApiError(
    "R1_FIELD_INVALID", 400, `${field} الزامی یا بیش از حد مجاز است`);
  return result;
}

function optionalText(value, maxLength) {
  if (value == null || String(value).trim() === "") return null;
  const result = String(value).trim();
  if (result.length > maxLength) throw new ApiError(
    "R1_FIELD_INVALID", 400, "طول فیلد بیش از حد مجاز است");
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
    || parsed.getUTCDate() !== day) throw new ApiError(
    "R1_BUSINESS_DATE_INVALID", 400, `${field} باید تاریخ معتبر YYYY-MM-DD باشد`);
  return result;
}

function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new ApiError(
    "R1_MONEY_INTEGER_REQUIRED", 400, `${field} باید عدد صحیح مثبت امن ریال باشد`);
  return value;
}

function requiredRevision(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new ApiError(
    "R1_G04_REVISION_INVALID", 400, "نسخه انتقال معتبر نیست");
  return value;
}

function staleRevisionError(current) {
  return new ApiError("R1_G04_STALE_REVISION", 409,
    `انتقال تغییر کرده است؛ با نسخه ${current} دوباره بارگیری کنید`);
}

function unavailableError() {
  return new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
}

async function stableId(kind, seed) {
  return `r1g04-${kind}-${(await sha256Hex(seed)).slice(0, 32)}`;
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
