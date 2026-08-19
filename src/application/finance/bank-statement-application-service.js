const SHA256 = /^sha256:[a-f0-9]{64}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

const BATCH_OUTCOMES = Object.freeze([
  "accepted",
  "rejected",
  "ambiguous",
  "review_required",
  "zero_row",
  "duplicate",
  "overlap",
]);
const ROW_EFFECT_DISPOSITIONS = Object.freeze(["accepted", "duplicate", "not_processed"]);
const SOURCE_EFFECT_DISPOSITIONS = Object.freeze([
  "accepted",
  "duplicate",
  "review_required",
  "not_processed",
]);
const REVIEW_STATES = Object.freeze(["not_required", "required"]);
const PRIVACY_CLASSES = Object.freeze(["financial", "manager_private"]);
const BATCH_PRIVACY_CLASSES = Object.freeze([...PRIVACY_CLASSES, "unresolved"]);
const ACCOUNT_RESOLUTION_STATES = Object.freeze(["resolved", "unmapped", "ambiguous", "unavailable"]);
const COVERAGE_KINDS = Object.freeze(["coverage", "overlap", "gap"]);
const COVERAGE_QUALITIES = Object.freeze(["parsed", "review_required"]);
const FORBIDDEN_BANK_FACT_SEMANTICS = Object.freeze([
  "businessPurpose",
  "business_purpose",
  "partyId",
  "party_id",
  "providerId",
  "provider_id",
  "vehicleId",
  "vehicle_id",
  "ownershipCycleId",
  "ownership_cycle_id",
  "obligationId",
  "obligation_id",
  "profitLossClassification",
  "profit_loss_classification",
  "incomeCategory",
  "income_category",
  "expenseCategory",
  "expense_category",
]);

export const FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION =
  "finance.bank-statement-application.v2";

export class FinanceBankStatementApplicationError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = "FinanceBankStatementApplicationError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function fail(code, message, status = 400, details = undefined) {
  throw new FinanceBankStatementApplicationError(code, message, status, details);
}

function object(value, code, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(code, `${field} must be an object`, 400, { field });
  }
  return value;
}

function string(value, code, field, maxLength = 512) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > maxLength) {
    fail(code, `${field} must be a non-empty string`, 400, { field });
  }
  return normalized;
}

function optionalString(value, code, field, maxLength = 512) {
  if (value == null) return null;
  return string(value, code, field, maxLength);
}

function member(value, allowed, code, field) {
  if (!allowed.includes(value)) fail(code, `${field} is not supported`, 400, { field, value });
  return value;
}

function hash(value, code, field) {
  const normalized = string(value, code, field, 71);
  if (!SHA256.test(normalized)) fail(code, `${field} must be a lowercase SHA-256 value`, 400, { field });
  return normalized;
}

function validDateOnly(value) {
  if (!DATE_ONLY.test(String(value || ""))) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

function dateOnly(value, code, field) {
  if (!validDateOnly(value)) fail(code, `${field} must be a valid ISO date`, 400, { field });
  return value;
}

function optionalDateOnly(value, code, field) {
  if (value == null) return null;
  return dateOnly(value, code, field);
}

function offsetInstant(value, code, field) {
  if (!OFFSET_INSTANT.test(String(value || "")) || !Number.isFinite(Date.parse(value))) {
    fail(code, `${field} must be an offset-aware instant`, 400, { field });
  }
  return value;
}

function nonNegativeInteger(value, code, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail(code, `${field} must be a non-negative safe integer`, 400, { field, value });
  }
  return value;
}

function positiveInteger(value, code, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail(code, `${field} must be a positive safe integer`, 400, { field, value });
  }
  return value;
}

async function sha256(value) {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return `sha256:${[...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
}

function nullable(value) {
  return value == null ? null : value;
}

function statement(database, sql, values = []) {
  return database.prepare(sql).bind(...values);
}

async function first(database, sql, values = []) {
  const prepared = statement(database, sql, values);
  if (typeof prepared.first === "function") return prepared.first();
  const result = await prepared.all();
  return result?.results?.[0] ?? null;
}

function validateReceipt(receipt, rowIndex, actor, fact) {
  const value = object(
    receipt,
    "BANK_FACT_RECEIPT_REQUIRED",
    `rows[${rowIndex}].accepted.receipt`,
  );
  const normalized = {
    id: string(value.id, "BANK_FACT_RECEIPT_ID_REQUIRED", `rows[${rowIndex}].accepted.receipt.id`, 256),
    commandType: string(
      value.commandType,
      "BANK_FACT_COMMAND_TYPE_REQUIRED",
      `rows[${rowIndex}].accepted.receipt.commandType`,
      128,
    ),
    idempotencyKey: string(
      value.idempotencyKey,
      "BANK_FACT_IDEMPOTENCY_KEY_REQUIRED",
      `rows[${rowIndex}].accepted.receipt.idempotencyKey`,
      256,
    ),
    requestFingerprint: hash(
      value.requestFingerprint,
      "BANK_FACT_REQUEST_FINGERPRINT_REQUIRED",
      `rows[${rowIndex}].accepted.receipt.requestFingerprint`,
    ),
    state: value.state,
    createdBySubjectId: actor,
  };
  if (normalized.state !== "pending") {
    fail("BANK_FACT_RECEIPT_STATE_INVALID", "accepted Bank Fact receipt must start pending");
  }
  if (normalized.id !== fact.idempotencyReceiptId) {
    fail("BANK_FACT_RECEIPT_MISMATCH", "Bank Fact receipt does not match the canonical fact");
  }
  if (normalized.requestFingerprint !== fact.sourceFingerprint) {
    fail("BANK_FACT_FINGERPRINT_MISMATCH", "Bank Fact receipt fingerprint must match the canonical fact");
  }
  return normalized;
}

function validateFact(input, row, rowIndex, batch, actor) {
  const fact = object(input, "BANK_FACT_REQUIRED", `rows[${rowIndex}].accepted.bankFact`);
  const forbidden = FORBIDDEN_BANK_FACT_SEMANTICS.find((field) => Object.hasOwn(fact, field));
  if (forbidden) {
    fail("BANK_FACT_INFERENCE_FORBIDDEN", "Bank statement is movement truth only", 400, { field: forbidden });
  }
  const normalized = {
    id: string(fact.id, "BANK_FACT_ID_REQUIRED", `rows[${rowIndex}].accepted.bankFact.id`, 256),
    financialAccountId: string(
      fact.financialAccountId,
      "BANK_FACT_ACCOUNT_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.financialAccountId`,
      256,
    ),
    direction: member(
      fact.direction,
      ["inflow", "outflow"],
      "BANK_FACT_DIRECTION_INVALID",
      `rows[${rowIndex}].accepted.bankFact.direction`,
    ),
    effectType: member(
      fact.effectType,
      ["posting", "credit", "reversal"],
      "BANK_FACT_EFFECT_INVALID",
      `rows[${rowIndex}].accepted.bankFact.effectType`,
    ),
    amountRial: positiveInteger(
      fact.amountRial,
      "BANK_FACT_AMOUNT_INVALID",
      `rows[${rowIndex}].accepted.bankFact.amountRial`,
    ),
    currency: fact.currency,
    postingAt: offsetInstant(
      fact.postingAt,
      "BANK_FACT_POSTING_TIME_INVALID",
      `rows[${rowIndex}].accepted.bankFact.postingAt`,
    ),
    sourceType: fact.sourceType,
    sourceReference: string(
      fact.sourceReference,
      "BANK_FACT_SOURCE_REFERENCE_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.sourceReference`,
      512,
    ),
    sourceArtifactHash: hash(
      fact.sourceArtifactHash,
      "BANK_FACT_ARTIFACT_HASH_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.sourceArtifactHash`,
    ),
    sourceRowKey: string(
      fact.sourceRowKey,
      "BANK_FACT_ROW_KEY_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.sourceRowKey`,
      512,
    ),
    sourceRowHash: hash(
      fact.sourceRowHash,
      "BANK_FACT_ROW_HASH_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.sourceRowHash`,
    ),
    sourceIdentityKey: string(
      fact.sourceIdentityKey,
      "BANK_FACT_SOURCE_IDENTITY_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.sourceIdentityKey`,
      512,
    ),
    sourceFingerprint: hash(
      fact.sourceFingerprint,
      "BANK_FACT_SOURCE_FINGERPRINT_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.sourceFingerprint`,
    ),
    parserName: string(
      fact.parserName,
      "BANK_FACT_PARSER_NAME_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.parserName`,
      128,
    ),
    parserVersion: string(
      fact.parserVersion,
      "BANK_FACT_PARSER_VERSION_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.parserVersion`,
      64,
    ),
    privacyClass: member(
      fact.privacyClass,
      PRIVACY_CLASSES,
      "BANK_FACT_PRIVACY_INVALID",
      `rows[${rowIndex}].accepted.bankFact.privacyClass`,
    ),
    recordState: fact.recordState,
    idempotencyReceiptId: string(
      fact.idempotencyReceiptId,
      "BANK_FACT_RECEIPT_ID_REQUIRED",
      `rows[${rowIndex}].accepted.bankFact.idempotencyReceiptId`,
      256,
    ),
    reversalOfBankFactId: optionalString(
      fact.reversalOfBankFactId,
      "BANK_FACT_REVERSAL_ID_INVALID",
      `rows[${rowIndex}].accepted.bankFact.reversalOfBankFactId`,
      256,
    ),
    supersedesBankFactId: optionalString(
      fact.supersedesBankFactId,
      "BANK_FACT_SUPERSEDES_ID_INVALID",
      `rows[${rowIndex}].accepted.bankFact.supersedesBankFactId`,
      256,
    ),
    createdBySubjectId: actor,
    recordedAt: offsetInstant(
      fact.recordedAt,
      "BANK_FACT_RECORDED_AT_INVALID",
      `rows[${rowIndex}].accepted.bankFact.recordedAt`,
    ),
  };
  if (normalized.currency !== "IRR") fail("BANK_FACT_CURRENCY_INVALID", "canonical Bank Facts require IRR");
  if (normalized.sourceType !== "bank_statement") {
    fail("BANK_FACT_SOURCE_TYPE_INVALID", "accepted statement commands require source_type=bank_statement");
  }
  if (normalized.recordState !== "active") fail("BANK_FACT_STATE_INVALID", "new Bank Facts must be active");
  if (normalized.financialAccountId !== batch.financialAccountId) {
    fail("BANK_FACT_ACCOUNT_MISMATCH", "Bank Fact account must match the exact import account");
  }
  if (normalized.privacyClass !== batch.privacyClass) {
    fail("BANK_FACT_PRIVACY_MISMATCH", "Bank Fact privacy must match the import batch");
  }
  if (normalized.parserName !== batch.parserName || normalized.parserVersion !== batch.parserVersion) {
    fail("BANK_FACT_PARSER_MISMATCH", "Bank Fact parser must match the immutable artifact metadata");
  }
  if (normalized.sourceRowKey !== row.sourceRowKey
    || normalized.sourceRowHash !== row.sourceRowHash
    || normalized.sourceIdentityKey !== row.sourceIdentityKey
    || normalized.sourceFingerprint !== row.sourceFingerprint) {
    fail("BANK_FACT_ROW_LINEAGE_MISMATCH", "Bank Fact row lineage must match the durable import row");
  }
  if (!normalized.supersedesBankFactId && normalized.sourceArtifactHash !== batch.artifactHash) {
    fail("BANK_FACT_ARTIFACT_MISMATCH", "new Bank Fact artifact must match the import batch");
  }
  return normalized;
}

function validateEvidence(input, rowIndex, batch, fact) {
  const evidence = object(input, "BANK_EVIDENCE_REQUIRED", `rows[${rowIndex}].accepted.evidence`);
  const normalized = {
    id: string(evidence.id, "BANK_EVIDENCE_ID_REQUIRED", `rows[${rowIndex}].accepted.evidence.id`, 256),
    bankFactId: string(
      evidence.bankFactId,
      "BANK_EVIDENCE_FACT_REQUIRED",
      `rows[${rowIndex}].accepted.evidence.bankFactId`,
      256,
    ),
    attachmentId: optionalString(
      evidence.attachmentId,
      "BANK_EVIDENCE_ATTACHMENT_INVALID",
      `rows[${rowIndex}].accepted.evidence.attachmentId`,
      256,
    ),
    evidenceType: evidence.evidenceType,
    evidenceReference: string(
      evidence.evidenceReference,
      "BANK_EVIDENCE_REFERENCE_REQUIRED",
      `rows[${rowIndex}].accepted.evidence.evidenceReference`,
      1024,
    ),
    evidenceHash: hash(
      evidence.evidenceHash,
      "BANK_EVIDENCE_HASH_REQUIRED",
      `rows[${rowIndex}].accepted.evidence.evidenceHash`,
    ),
    sensitivity: member(
      evidence.sensitivity,
      PRIVACY_CLASSES,
      "BANK_EVIDENCE_SENSITIVITY_INVALID",
      `rows[${rowIndex}].accepted.evidence.sensitivity`,
    ),
  };
  if (normalized.bankFactId !== fact.id || normalized.evidenceType !== "bank_statement") {
    fail("BANK_EVIDENCE_FACT_MISMATCH", "statement evidence must identify the accepted Bank Fact");
  }
  if (normalized.evidenceHash !== batch.artifactHash || normalized.sensitivity !== batch.privacyClass) {
    fail("BANK_EVIDENCE_ARTIFACT_MISMATCH", "evidence must retain the current raw artifact hash and privacy");
  }
  if (batch.attachmentId && normalized.attachmentId !== batch.attachmentId) {
    fail("BANK_EVIDENCE_ATTACHMENT_MISMATCH", "evidence must retain the batch attachment reference");
  }
  return normalized;
}

function validateRows(rows, batch, actor) {
  if (!Array.isArray(rows)) fail("BANK_IMPORT_ROWS_REQUIRED", "rows must be an array");
  const ids = new Set();
  const receiptIds = new Set();
  const factIds = new Set();
  const normalized = rows.map((input, index) => {
    const row = object(input, "BANK_IMPORT_ROW_INVALID", `rows[${index}]`);
    const value = {
      id: string(row.id, "BANK_IMPORT_ROW_ID_REQUIRED", `rows[${index}].id`, 256),
      rowOrdinal: nonNegativeInteger(
        row.rowOrdinal,
        "BANK_IMPORT_ROW_ORDINAL_INVALID",
        `rows[${index}].rowOrdinal`,
      ),
      sourceRowKey: optionalString(
        row.sourceRowKey,
        "BANK_IMPORT_ROW_KEY_INVALID",
        `rows[${index}].sourceRowKey`,
        512,
      ),
      sourceRowHash: row.sourceRowHash == null
        ? null
        : hash(row.sourceRowHash, "BANK_IMPORT_ROW_HASH_INVALID", `rows[${index}].sourceRowHash`),
      sourceIdentityKey: optionalString(
        row.sourceIdentityKey,
        "BANK_IMPORT_ROW_IDENTITY_INVALID",
        `rows[${index}].sourceIdentityKey`,
        512,
      ),
      sourceFingerprint: row.sourceFingerprint == null
        ? null
        : hash(
          row.sourceFingerprint,
          "BANK_IMPORT_ROW_FINGERPRINT_INVALID",
          `rows[${index}].sourceFingerprint`,
        ),
      sourceEffectDisposition: member(
        row.sourceEffectDisposition,
        SOURCE_EFFECT_DISPOSITIONS,
        "BANK_IMPORT_ROW_SOURCE_EFFECT_DISPOSITION_INVALID",
        `rows[${index}].sourceEffectDisposition`,
      ),
      effectDisposition: member(
        row.effectDisposition,
        ROW_EFFECT_DISPOSITIONS,
        "BANK_IMPORT_ROW_EFFECT_DISPOSITION_INVALID",
        `rows[${index}].effectDisposition`,
      ),
      effectReasonCode: string(
        row.effectReasonCode,
        "BANK_IMPORT_ROW_EFFECT_REASON_REQUIRED",
        `rows[${index}].effectReasonCode`,
        128,
      ),
      reviewState: member(
        row.reviewState,
        REVIEW_STATES,
        "BANK_IMPORT_ROW_REVIEW_STATE_INVALID",
        `rows[${index}].reviewState`,
      ),
      accepted: null,
      duplicateProof: null,
    };
    if (ids.has(value.id)) {
      fail("BANK_IMPORT_ROW_DUPLICATE", "row ids must be unique inside a batch");
    }
    ids.add(value.id);
    if (value.rowOrdinal !== index) {
      fail(
        "BANK_IMPORT_ROW_ORDINAL_SEQUENCE_INVALID",
        "row ordinals must be ordered and contiguous from zero",
        400,
        { expectedOrdinal: index, actualOrdinal: value.rowOrdinal },
      );
    }
    if (["accepted", "duplicate"].includes(value.effectDisposition)
      && (!value.sourceRowKey
        || !value.sourceRowHash
        || !value.sourceIdentityKey
        || !value.sourceFingerprint)) {
      fail(
        "BANK_IMPORT_EFFECT_LINEAGE_REQUIRED",
        "accepted and duplicate rows require identity, key, hash, and fingerprint",
      );
    }
    if ((value.sourceEffectDisposition === "accepted") !== (value.effectDisposition === "accepted")
      || (value.sourceEffectDisposition === "duplicate") !== (value.effectDisposition === "duplicate")) {
      fail(
        "BANK_IMPORT_SOURCE_EFFECT_MISMATCH",
        "frozen Bank source disposition must match the durable Finance effect",
      );
    }
    if (value.effectDisposition === "accepted") {
      if (!value.sourceRowKey || !value.sourceRowHash || !value.sourceIdentityKey) {
        fail("BANK_IMPORT_ACCEPTED_LINEAGE_REQUIRED", "accepted rows require identity, key, and hash");
      }
      const accepted = object(row.accepted, "BANK_IMPORT_ACCEPTED_COMMAND_REQUIRED", `rows[${index}].accepted`);
      const fact = validateFact(accepted.bankFact, value, index, batch, actor);
      const receipt = validateReceipt(accepted.receipt, index, batch.createdBySubjectId, fact);
      const evidence = validateEvidence(accepted.evidence, index, batch, fact);
      const auditEventId = string(
        accepted.auditEventId,
        "BANK_IMPORT_AUDIT_ID_REQUIRED",
        `rows[${index}].accepted.auditEventId`,
        256,
      );
      const auditReasonCode = string(
        accepted.auditReasonCode,
        "BANK_IMPORT_AUDIT_REASON_REQUIRED",
        `rows[${index}].accepted.auditReasonCode`,
        128,
      );
      if (receiptIds.has(receipt.id) || factIds.has(fact.id)) {
        fail("BANK_IMPORT_ACCEPTED_COMMAND_DUPLICATE", "Bank Fact and receipt ids must be unique inside a batch");
      }
      receiptIds.add(receipt.id);
      factIds.add(fact.id);
      value.accepted = { receipt, fact, evidence, auditEventId, auditReasonCode };
      const mappingJson = string(
        row.bankFactMappingJson,
        "BANK_IMPORT_FACT_MAPPING_REQUIRED",
        `rows[${index}].bankFactMappingJson`,
        4096,
      );
      const mappingHash = hash(
        row.bankFactMappingHash,
        "BANK_IMPORT_FACT_MAPPING_HASH_REQUIRED",
        `rows[${index}].bankFactMappingHash`,
      );
      value.accepted.bankFactMappingJson = mappingJson;
      value.accepted.bankFactMappingHash = mappingHash;
    } else if (row.accepted != null) {
      fail("BANK_IMPORT_UNACCEPTED_EFFECT_FORBIDDEN", "non-accepted rows cannot carry Finance effects");
    }
    if (value.effectDisposition === "duplicate") {
      const duplicate = object(
        row.duplicateProof,
        "BANK_IMPORT_DUPLICATE_PROOF_REQUIRED",
        `rows[${index}].duplicateProof`,
      );
      value.duplicateProof = {
        matchedBankFactId: string(
          duplicate.matchedBankFactId,
          "BANK_IMPORT_MATCHED_FACT_REQUIRED",
          `rows[${index}].duplicateProof.matchedBankFactId`,
          256,
        ),
        effectiveBankFactId: optionalString(
          duplicate.effectiveBankFactId,
          "BANK_IMPORT_EFFECTIVE_FACT_INVALID",
          `rows[${index}].duplicateProof.effectiveBankFactId`,
          256,
        ),
        proofJson: string(
          duplicate.proofJson,
          "BANK_IMPORT_DUPLICATE_PROOF_JSON_REQUIRED",
          `rows[${index}].duplicateProof.proofJson`,
          16384,
        ),
        proofHash: hash(
          duplicate.proofHash,
          "BANK_IMPORT_DUPLICATE_PROOF_HASH_REQUIRED",
          `rows[${index}].duplicateProof.proofHash`,
        ),
      };
    } else if (row.duplicateProof != null) {
      fail("BANK_IMPORT_NON_DUPLICATE_PROOF_FORBIDDEN", "only duplicate rows may carry duplicate proof");
    }
    return value;
  });
  return normalized;
}

function validateReviewItems(items, rows) {
  if (!Array.isArray(items)) {
    fail("BANK_IMPORT_REVIEW_ITEMS_REQUIRED", "reviewItems must be an array");
  }
  const ids = new Set();
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const normalized = items.map((input, index) => {
    const item = object(input, "BANK_IMPORT_REVIEW_ITEM_INVALID", `reviewItems[${index}]`);
    const value = {
      id: string(item.id, "BANK_IMPORT_REVIEW_ITEM_ID_REQUIRED", `reviewItems[${index}].id`, 256),
      itemOrdinal: nonNegativeInteger(
        item.itemOrdinal,
        "BANK_IMPORT_REVIEW_ITEM_ORDINAL_INVALID",
        `reviewItems[${index}].itemOrdinal`,
      ),
      sourceReviewOrdinal: nonNegativeInteger(
        item.sourceReviewOrdinal,
        "BANK_IMPORT_REVIEW_SOURCE_ORDINAL_INVALID",
        `reviewItems[${index}].sourceReviewOrdinal`,
      ),
      scope: member(
        item.scope,
        ["import", "row"],
        "BANK_IMPORT_REVIEW_ITEM_SCOPE_INVALID",
        `reviewItems[${index}].scope`,
      ),
      importRowId: optionalString(
        item.importRowId,
        "BANK_IMPORT_REVIEW_ITEM_ROW_INVALID",
        `reviewItems[${index}].importRowId`,
        256,
      ),
      reasonCode: string(
        item.reasonCode,
        "BANK_IMPORT_REVIEW_ITEM_REASON_REQUIRED",
        `reviewItems[${index}].reasonCode`,
        128,
      ),
      reviewPayloadJson: string(
        item.reviewPayloadJson,
        "BANK_IMPORT_REVIEW_PAYLOAD_REQUIRED",
        `reviewItems[${index}].reviewPayloadJson`,
        16384,
      ),
      reviewPayloadHash: hash(
        item.reviewPayloadHash,
        "BANK_IMPORT_REVIEW_PAYLOAD_HASH_REQUIRED",
        `reviewItems[${index}].reviewPayloadHash`,
      ),
    };
    if (ids.has(value.id)) fail("BANK_IMPORT_REVIEW_ITEM_DUPLICATE", "review item ids must be unique");
    ids.add(value.id);
    if (value.itemOrdinal !== index) {
      fail(
        "BANK_IMPORT_REVIEW_ITEM_ORDINAL_SEQUENCE_INVALID",
        "review item ordinals must be ordered and contiguous from zero",
      );
    }
    if ((value.scope === "row") !== Boolean(value.importRowId)) {
      fail("BANK_IMPORT_REVIEW_ITEM_SCOPE_MISMATCH", "row review items require one import row");
    }
    if (value.importRowId && !rowsById.has(value.importRowId)) {
      fail("BANK_IMPORT_REVIEW_ITEM_ROW_NOT_FOUND", "review item row does not exist in this batch");
    }
    return value;
  });

  const rowItems = new Set(normalized.filter((item) => item.importRowId).map((item) => item.importRowId));
  const reviewOrdinals = new Set();
  for (const item of normalized) {
    const scopeKey = `${item.scope}:${item.importRowId || "import"}:${item.sourceReviewOrdinal}`;
    if (reviewOrdinals.has(scopeKey)) {
      fail("BANK_IMPORT_REVIEW_SOURCE_ORDINAL_DUPLICATE", "source review ordinals must be unique per scope");
    }
    reviewOrdinals.add(scopeKey);
  }
  for (const row of rows) {
    if ((row.reviewState === "required") !== rowItems.has(row.id)) {
      fail(
        "BANK_IMPORT_ROW_REVIEW_ITEMS_MISMATCH",
        "row review state must exactly match its durable review items",
        400,
        { rowId: row.id },
      );
    }
  }
  return normalized;
}

function validateCoverage(segments, batch) {
  if (!Array.isArray(segments)) fail("BANK_COVERAGE_SEGMENTS_REQUIRED", "coverageSegments must be an array");
  if (segments.length > 0 && (!batch.financialAccountId
    || !batch.statementPeriodStart
    || !batch.statementPeriodEnd)) {
    fail("BANK_COVERAGE_ENVELOPE_REQUIRED", "coverage requires a resolved account and statement period");
  }
  const ids = new Set();
  const normalized = segments.map((input, index) => {
    const segment = object(input, "BANK_COVERAGE_SEGMENT_INVALID", `coverageSegments[${index}]`);
    const value = {
      id: string(segment.id, "BANK_COVERAGE_ID_REQUIRED", `coverageSegments[${index}].id`, 256),
      segmentKind: member(
        segment.segmentKind,
        COVERAGE_KINDS,
        "BANK_COVERAGE_KIND_INVALID",
        `coverageSegments[${index}].segmentKind`,
      ),
      periodStart: dateOnly(
        segment.periodStart,
        "BANK_COVERAGE_START_INVALID",
        `coverageSegments[${index}].periodStart`,
      ),
      periodEnd: dateOnly(
        segment.periodEnd,
        "BANK_COVERAGE_END_INVALID",
        `coverageSegments[${index}].periodEnd`,
      ),
      quality: member(
        segment.quality,
        COVERAGE_QUALITIES,
        "BANK_COVERAGE_QUALITY_INVALID",
        `coverageSegments[${index}].quality`,
      ),
      reasonCode: string(
        segment.reasonCode,
        "BANK_COVERAGE_REASON_REQUIRED",
        `coverageSegments[${index}].reasonCode`,
        128,
      ),
    };
    if (value.periodEnd < value.periodStart) fail("BANK_COVERAGE_RANGE_INVALID", "coverage period is reversed");
    if (ids.has(value.id)) fail("BANK_COVERAGE_ID_DUPLICATE", "coverage segment ids must be unique");
    ids.add(value.id);
    if (value.segmentKind === "coverage"
      && (value.periodStart !== batch.statementPeriodStart || value.periodEnd !== batch.statementPeriodEnd)) {
      fail("BANK_COVERAGE_STATEMENT_MISMATCH", "coverage segment must match the statement period");
    }
    return value;
  });
  if (["accepted", "review_required", "zero_row", "overlap"].includes(batch.outcome)
    && batch.financialAccountId
    && batch.statementPeriodStart
    && !normalized.some((segment) => segment.segmentKind === "coverage")) {
    fail("BANK_COVERAGE_SEGMENT_MISSING", "this import outcome requires a durable coverage segment");
  }
  return normalized;
}

function validateCommand(input, actor) {
  const command = object(input, "BANK_STATEMENT_COMMAND_REQUIRED", "command");
  if (command.contractVersion !== FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION) {
    fail("BANK_STATEMENT_CONTRACT_UNSUPPORTED", "unsupported Finance bank-statement application contract");
  }
  const batchInput = object(command.batch, "BANK_IMPORT_BATCH_REQUIRED", "command.batch");
  const batch = {
    id: string(batchInput.id, "BANK_IMPORT_BATCH_ID_REQUIRED", "command.batch.id", 256),
    sourceType: batchInput.sourceType,
    financialAccountId: optionalString(
      batchInput.financialAccountId,
      "BANK_IMPORT_ACCOUNT_INVALID",
      "command.batch.financialAccountId",
      256,
    ),
    accountIdentifierFingerprint: batchInput.accountIdentifierFingerprint == null
      ? null
      : hash(
        batchInput.accountIdentifierFingerprint,
        "BANK_IMPORT_ACCOUNT_FINGERPRINT_INVALID",
        "command.batch.accountIdentifierFingerprint",
      ),
    accountResolutionState: member(
      batchInput.accountResolutionState,
      ACCOUNT_RESOLUTION_STATES,
      "BANK_IMPORT_ACCOUNT_RESOLUTION_INVALID",
      "command.batch.accountResolutionState",
    ),
    artifactHash: hash(batchInput.artifactHash, "BANK_IMPORT_ARTIFACT_HASH_REQUIRED", "command.batch.artifactHash"),
    sourceReference: string(
      batchInput.sourceReference,
      "BANK_IMPORT_SOURCE_REFERENCE_REQUIRED",
      "command.batch.sourceReference",
      512,
    ),
    parserName: optionalString(
      batchInput.parserName,
      "BANK_IMPORT_PARSER_NAME_INVALID",
      "command.batch.parserName",
      128,
    ),
    parserVersion: optionalString(
      batchInput.parserVersion,
      "BANK_IMPORT_PARSER_VERSION_INVALID",
      "command.batch.parserVersion",
      64,
    ),
    statementPeriodStart: optionalDateOnly(
      batchInput.statementPeriodStart,
      "BANK_IMPORT_PERIOD_START_INVALID",
      "command.batch.statementPeriodStart",
    ),
    statementPeriodEnd: optionalDateOnly(
      batchInput.statementPeriodEnd,
      "BANK_IMPORT_PERIOD_END_INVALID",
      "command.batch.statementPeriodEnd",
    ),
    privacyClass: member(
      batchInput.privacyClass,
      BATCH_PRIVACY_CLASSES,
      "BANK_IMPORT_PRIVACY_INVALID",
      "command.batch.privacyClass",
    ),
    attachmentId: optionalString(
      batchInput.attachmentId,
      "BANK_IMPORT_ATTACHMENT_INVALID",
      "command.batch.attachmentId",
      256,
    ),
    storageReference: optionalString(
      batchInput.storageReference,
      "BANK_IMPORT_STORAGE_REFERENCE_INVALID",
      "command.batch.storageReference",
      1024,
    ),
    outcome: member(
      batchInput.outcome,
      BATCH_OUTCOMES,
      "BANK_IMPORT_OUTCOME_INVALID",
      "command.batch.outcome",
    ),
    outcomeReasonCode: string(
      batchInput.outcomeReasonCode,
      "BANK_IMPORT_REASON_REQUIRED",
      "command.batch.outcomeReasonCode",
      128,
    ),
    reviewState: member(
      batchInput.reviewState,
      REVIEW_STATES,
      "BANK_IMPORT_REVIEW_STATE_INVALID",
      "command.batch.reviewState",
    ),
    declaredSourceRowCount: batchInput.declaredSourceRowCount == null
      ? null
      : nonNegativeInteger(
        batchInput.declaredSourceRowCount,
        "BANK_IMPORT_DECLARED_ROW_COUNT_INVALID",
        "command.batch.declaredSourceRowCount",
      ),
    priorCoverageSegmentCount: nonNegativeInteger(
      batchInput.priorCoverageSegmentCount,
      "BANK_IMPORT_PRIOR_COVERAGE_COUNT_INVALID",
      "command.batch.priorCoverageSegmentCount",
    ),
    priorCoverageWatermark: nonNegativeInteger(
      batchInput.priorCoverageWatermark,
      "BANK_IMPORT_PRIOR_COVERAGE_WATERMARK_INVALID",
      "command.batch.priorCoverageWatermark",
    ),
    createdBySubjectId: actor,
    receivedAt: offsetInstant(
      batchInput.receivedAt,
      "BANK_IMPORT_RECEIVED_AT_INVALID",
      "command.batch.receivedAt",
    ),
  };
  if (batch.sourceType !== "bank_statement") {
    fail("BANK_IMPORT_SOURCE_TYPE_INVALID", "Finance bank-statement application requires source_type=bank_statement");
  }
  if (Boolean(batch.statementPeriodStart) !== Boolean(batch.statementPeriodEnd)) {
    fail("BANK_IMPORT_PERIOD_METADATA_INCOMPLETE", "statement period dates must be supplied together");
  }
  if (batch.statementPeriodEnd && batch.statementPeriodEnd < batch.statementPeriodStart) {
    fail("BANK_IMPORT_PERIOD_INVALID", "statement period end precedes start");
  }
  if (!batch.attachmentId && !batch.storageReference) {
    fail("BANK_IMPORT_ARTIFACT_REFERENCE_REQUIRED", "raw artifact requires an attachment or opaque storage reference");
  }
  if ((batch.accountResolutionState === "resolved") !== Boolean(batch.financialAccountId)) {
    fail("BANK_IMPORT_ACCOUNT_RESOLUTION_MISMATCH", "resolved state must exactly match a canonical account id");
  }
  if (batch.accountResolutionState !== "unavailable" && !batch.accountIdentifierFingerprint) {
    fail("BANK_IMPORT_ACCOUNT_FINGERPRINT_REQUIRED", "account detection must retain its immutable fingerprint");
  }
  if (!batch.financialAccountId
    && (batch.priorCoverageSegmentCount !== 0 || batch.priorCoverageWatermark !== 0)) {
    fail("BANK_IMPORT_UNRESOLVED_COVERAGE_SNAPSHOT_INVALID", "unresolved imports cannot claim account coverage");
  }
  if (Boolean(batch.parserName) !== Boolean(batch.parserVersion)) {
    fail("BANK_IMPORT_PARSER_METADATA_INCOMPLETE", "parser name and version must be supplied together");
  }
  const rows = validateRows(command.rows, batch, actor);
  if (batch.declaredSourceRowCount == null && rows.length > 0) {
    fail("BANK_IMPORT_DECLARED_ROW_COUNT_REQUIRED", "persisted source rows require a declared source count");
  }
  if (batch.declaredSourceRowCount != null && batch.declaredSourceRowCount !== rows.length) {
    fail("BANK_IMPORT_DECLARED_ROW_COUNT_MISMATCH", "declared source row count must match durable rows");
  }
  const reviewItems = validateReviewItems(command.reviewItems, rows);
  if ((batch.reviewState === "required") !== (reviewItems.length > 0)) {
    fail("BANK_IMPORT_REVIEW_STATE_MISMATCH", "batch review state must exactly match durable review items");
  }
  const acceptedRowCount = rows.filter((row) => row.effectDisposition === "accepted").length;
  const duplicateRowCount = rows.filter((row) => row.effectDisposition === "duplicate").length;
  const notProcessedRowCount = rows.filter((row) => row.effectDisposition === "not_processed").length;
  const reviewRequiredRowCount = rows.filter((row) => row.reviewState === "required").length;
  if ((acceptedRowCount > 0 || ["accepted", "zero_row", "duplicate", "overlap"].includes(batch.outcome))
    && (batch.accountResolutionState !== "resolved"
      || !batch.financialAccountId
      || batch.privacyClass === "unresolved")) {
    fail("BANK_IMPORT_EXACT_ACCOUNT_REQUIRED", "canonical import effects require exact account and privacy mapping");
  }
  if ((acceptedRowCount > 0 || ["accepted", "zero_row", "duplicate", "overlap"].includes(batch.outcome))
    && (!batch.parserName || !batch.parserVersion)) {
    fail("BANK_IMPORT_PARSER_REQUIRED", "canonical import effects require parser name and version");
  }
  if ((acceptedRowCount > 0 || ["accepted", "zero_row", "duplicate", "overlap"].includes(batch.outcome))
    && (!batch.statementPeriodStart || batch.declaredSourceRowCount == null)) {
    fail("BANK_IMPORT_PARSED_ENVELOPE_REQUIRED", "canonical import effects require period and row count");
  }
  if (batch.outcome === "zero_row" && rows.length !== 0) {
    fail("BANK_IMPORT_ZERO_ROW_MISMATCH", "zero-row outcome requires an empty statement");
  }
  if (batch.outcome === "accepted" && acceptedRowCount === 0) {
    fail("BANK_IMPORT_ACCEPTED_ROWS_REQUIRED", "accepted batch requires at least one accepted row");
  }
  if (["rejected", "ambiguous", "duplicate"].includes(batch.outcome) && acceptedRowCount > 0) {
    fail("BANK_IMPORT_OUTCOME_EFFECT_MISMATCH", "this batch outcome cannot contain accepted Finance effects");
  }
  if (["rejected", "ambiguous"].includes(batch.outcome) && duplicateRowCount > 0) {
    fail("BANK_IMPORT_OUTCOME_EFFECT_MISMATCH", "this batch outcome cannot contain duplicate effects");
  }
  if (batch.outcome === "accepted" && batch.reviewState !== "not_required") {
    fail("BANK_IMPORT_ACCEPTED_REVIEW_MISMATCH", "accepted batch with review items must be review_required");
  }
  if (batch.outcome === "review_required" && batch.reviewState !== "required") {
    fail("BANK_IMPORT_REVIEW_REQUIRED_ITEMS_MISSING", "review-required batch needs durable review items");
  }
  if (batch.outcome === "duplicate" && rows.some((row) => row.effectDisposition !== "duplicate")) {
    fail("BANK_IMPORT_DUPLICATE_OUTCOME_MISMATCH", "duplicate batch may contain only duplicate rows");
  }
  const coverageSegments = validateCoverage(command.coverageSegments, batch);
  if (batch.outcome === "overlap"
    && !coverageSegments.some((segment) => segment.segmentKind === "overlap")) {
    fail("BANK_IMPORT_OVERLAP_OUTCOME_MISMATCH", "overlap batch requires a durable overlap segment");
  }
  const receiptId = string(command.receiptId, "BANK_IMPORT_RECEIPT_ID_REQUIRED", "command.receiptId", 256);
  if (rows.some((row) => row.accepted?.receipt.id === receiptId)) {
    fail("BANK_IMPORT_RECEIPT_COLLISION", "batch and Bank Fact receipts must have distinct ids");
  }
  return {
    commandType: string(command.commandType, "BANK_IMPORT_COMMAND_TYPE_REQUIRED", "command.commandType", 128),
    idempotencyKey: hash(
      command.idempotencyKey,
      "BANK_IMPORT_IDEMPOTENCY_KEY_REQUIRED",
      "command.idempotencyKey",
    ),
    requestFingerprint: hash(
      command.requestFingerprint,
      "BANK_IMPORT_NORMALIZED_FINGERPRINT_REQUIRED",
      "command.requestFingerprint",
    ),
    receiptId,
    batch,
    rows,
    acceptedRowCount,
    duplicateRowCount,
    notProcessedRowCount,
    reviewRequiredRowCount,
    reviewItems,
    coverageSegments,
  };
}

async function validateDurablePayloadHashes(command) {
  for (const row of command.rows) {
    if (row.accepted) {
      const actual = await sha256(row.accepted.bankFactMappingJson);
      if (actual !== row.accepted.bankFactMappingHash) {
        fail("BANK_IMPORT_FACT_MAPPING_HASH_MISMATCH", "Bank Fact mapping payload hash does not match");
      }
    }
    if (row.duplicateProof) {
      const actual = await sha256(row.duplicateProof.proofJson);
      if (actual !== row.duplicateProof.proofHash) {
        fail("BANK_IMPORT_DUPLICATE_PROOF_HASH_MISMATCH", "duplicate proof payload hash does not match");
      }
    }
  }
  for (const item of command.reviewItems) {
    const actual = await sha256(item.reviewPayloadJson);
    if (actual !== item.reviewPayloadHash) {
      fail("BANK_IMPORT_REVIEW_PAYLOAD_HASH_MISMATCH", "review payload hash does not match");
    }
  }
}

function validateExecutionContext(input) {
  const context = object(input, "BANK_IMPORT_TRUSTED_CONTEXT_REQUIRED", "executionContext");
  const actorSubjectId = string(
    context.actorSubjectId,
    "BANK_IMPORT_TRUSTED_ACTOR_REQUIRED",
    "executionContext.actorSubjectId",
    256,
  );
  const d1BatchStatementLimit = positiveInteger(
    context.d1BatchStatementLimit,
    "BANK_IMPORT_D1_BATCH_LIMIT_REQUIRED",
    "executionContext.d1BatchStatementLimit",
  );
  return { actorSubjectId, d1BatchStatementLimit };
}

function requiredD1StatementCount(command) {
  return 4
    + command.rows.length
    + (command.acceptedRowCount * 5)
    + command.reviewItems.length
    + command.coverageSegments.length;
}

function preflightD1BatchSize(command, limit) {
  const statementCount = requiredD1StatementCount(command);
  if (statementCount > limit) {
    fail(
      "BANK_IMPORT_D1_BATCH_LIMIT_EXCEEDED",
      "bank import exceeds the configured atomic D1 batch statement limit",
      413,
      {
        statementCount,
        limit,
        rowCount: command.rows.length,
        acceptedRowCount: command.acceptedRowCount,
        reviewItemCount: command.reviewItems.length,
        coverageSegmentCount: command.coverageSegments.length,
      },
    );
  }
  return statementCount;
}

function buildStatements(database, command) {
  const { batch, rows, reviewItems, coverageSegments } = command;
  const statements = [
    statement(database, `INSERT INTO finance_idempotency_receipts_v2
      (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id,created_at)
      VALUES (?,?,?,?, 'pending',?,?)`, [
      command.receiptId,
      command.commandType,
      command.idempotencyKey,
      command.requestFingerprint,
      batch.createdBySubjectId,
      batch.receivedAt,
    ]),
    statement(database, `INSERT INTO finance_bank_import_batches_v2
      (id,command_receipt_id,normalized_batch_fingerprint,source_type,
       financial_account_id,account_identifier_fingerprint,
       account_resolution_state,artifact_hash,source_reference,
       parser_name,parser_version,statement_period_start,statement_period_end,privacy_class,
       attachment_id,storage_reference,outcome,outcome_reason_code,review_state,
       declared_source_row_count,prior_coverage_segment_count,prior_coverage_watermark,
       created_by_subject_id,received_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      batch.id,
      command.receiptId,
      command.requestFingerprint,
      batch.sourceType,
      nullable(batch.financialAccountId),
      nullable(batch.accountIdentifierFingerprint),
      batch.accountResolutionState,
      batch.artifactHash,
      batch.sourceReference,
      nullable(batch.parserName),
      nullable(batch.parserVersion),
      nullable(batch.statementPeriodStart),
      nullable(batch.statementPeriodEnd),
      batch.privacyClass,
      nullable(batch.attachmentId),
      nullable(batch.storageReference),
      batch.outcome,
      batch.outcomeReasonCode,
      batch.reviewState,
      nullable(batch.declaredSourceRowCount),
      batch.priorCoverageSegmentCount,
      batch.priorCoverageWatermark,
      batch.createdBySubjectId,
      batch.receivedAt,
    ]),
  ];

  for (const row of rows) {
    if (row.accepted) {
      const { receipt, fact, evidence, auditEventId, auditReasonCode } = row.accepted;
      statements.push(
        statement(database, `INSERT INTO finance_idempotency_receipts_v2
          (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id,created_at)
          VALUES (?,?,?,?, 'pending',?,?)`, [
          receipt.id,
          receipt.commandType,
          receipt.idempotencyKey,
          receipt.requestFingerprint,
          receipt.createdBySubjectId,
          fact.recordedAt,
        ]),
        statement(database, `INSERT INTO finance_bank_facts_v2
          (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,
           source_type,source_reference,source_artifact_hash,source_row_key,source_row_hash,
           source_identity_key,source_fingerprint,parser_name,parser_version,privacy_class,
           record_state,idempotency_receipt_id,reversal_of_bank_fact_id,supersedes_bank_fact_id,
           created_by_subject_id,recorded_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
          fact.id,
          fact.financialAccountId,
          fact.direction,
          fact.effectType,
          fact.amountRial,
          fact.currency,
          fact.postingAt,
          fact.sourceType,
          fact.sourceReference,
          fact.sourceArtifactHash,
          fact.sourceRowKey,
          fact.sourceRowHash,
          fact.sourceIdentityKey,
          fact.sourceFingerprint,
          fact.parserName,
          fact.parserVersion,
          fact.privacyClass,
          fact.recordState,
          fact.idempotencyReceiptId,
          nullable(fact.reversalOfBankFactId),
          nullable(fact.supersedesBankFactId),
          fact.createdBySubjectId,
          fact.recordedAt,
        ]),
        statement(database, `INSERT INTO finance_bank_fact_evidence_v2
          (id,bank_fact_id,attachment_id,evidence_type,evidence_reference,evidence_hash,sensitivity)
          VALUES (?,?,?,?,?,?,?)`, [
          evidence.id,
          evidence.bankFactId,
          nullable(evidence.attachmentId),
          evidence.evidenceType,
          evidence.evidenceReference,
          evidence.evidenceHash,
          evidence.sensitivity,
        ]),
        statement(database, `INSERT INTO finance_audit_events_v2
          (id,target_kind,target_id,action,from_revision,to_revision,actor_subject_id,reason_code,
           after_hash,idempotency_receipt_id,created_at)
          VALUES (?,'bank_fact',?,'create',NULL,0,?,?,?,?,?)`, [
          auditEventId,
          fact.id,
          batch.createdBySubjectId,
          auditReasonCode,
          fact.sourceFingerprint,
          receipt.id,
          fact.recordedAt,
        ]),
      );
    }

    statements.push(statement(database, `INSERT INTO finance_bank_import_rows_v2
      (id,batch_id,row_ordinal,source_row_key,source_row_hash,source_identity_key,
       source_fingerprint,source_effect_disposition,effect_disposition,effect_reason_code,
       review_state,bank_fact_id,bank_fact_receipt_id,bank_fact_evidence_id,
       bank_fact_mapping_json,bank_fact_mapping_hash,matched_bank_fact_id,effective_bank_fact_id,
       duplicate_proof_json,duplicate_proof_hash)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      row.id,
      batch.id,
      row.rowOrdinal,
      nullable(row.sourceRowKey),
      nullable(row.sourceRowHash),
      nullable(row.sourceIdentityKey),
      nullable(row.sourceFingerprint),
      row.sourceEffectDisposition,
      row.effectDisposition,
      row.effectReasonCode,
      row.reviewState,
      nullable(row.accepted?.fact.id),
      nullable(row.accepted?.receipt.id),
      nullable(row.accepted?.evidence.id),
      nullable(row.accepted?.bankFactMappingJson),
      nullable(row.accepted?.bankFactMappingHash),
      nullable(row.duplicateProof?.matchedBankFactId),
      nullable(row.duplicateProof?.effectiveBankFactId),
      nullable(row.duplicateProof?.proofJson),
      nullable(row.duplicateProof?.proofHash),
    ]));

    if (row.accepted) {
      statements.push(statement(database, `UPDATE finance_idempotency_receipts_v2
        SET state='completed',target_kind='bank_fact',target_id=?,target_revision=0,
          result_hash=?,completed_at=?
        WHERE id=? AND state='pending'`, [
        row.accepted.fact.id,
        row.accepted.fact.sourceFingerprint,
        row.accepted.fact.recordedAt,
        row.accepted.receipt.id,
      ]));
    }
  }

  for (const item of reviewItems) {
    statements.push(statement(database, `INSERT INTO finance_bank_import_review_items_v2
      (id,batch_id,import_row_id,item_ordinal,source_review_ordinal,scope,reason_code,
       review_payload_json,review_payload_hash)
      VALUES (?,?,?,?,?,?,?,?,?)`, [
      item.id,
      batch.id,
      nullable(item.importRowId),
      item.itemOrdinal,
      item.sourceReviewOrdinal,
      item.scope,
      item.reasonCode,
      item.reviewPayloadJson,
      item.reviewPayloadHash,
    ]));
  }

  for (const segment of coverageSegments) {
    statements.push(statement(database, `INSERT INTO finance_bank_coverage_segments_v2
      (id,batch_id,financial_account_id,segment_kind,period_start,period_end,quality,reason_code)
      VALUES (?,?,?,?,?,?,?,?)`, [
      segment.id,
      batch.id,
      batch.financialAccountId,
      segment.segmentKind,
      segment.periodStart,
      segment.periodEnd,
      segment.quality,
      segment.reasonCode,
    ]));
  }

  statements.push(statement(database, `UPDATE finance_bank_import_batches_v2
    SET persisted_row_count=?,accepted_row_count=?,duplicate_row_count=?,
      not_processed_row_count=?,review_required_row_count=?,review_item_count=?,
      finalization_state='completed',completed_at=?
    WHERE id=? AND finalization_state='pending'`, [
    rows.length,
    command.acceptedRowCount,
    command.duplicateRowCount,
    command.notProcessedRowCount,
    command.reviewRequiredRowCount,
    reviewItems.length,
    batch.receivedAt,
    batch.id,
  ]));

  statements.push(statement(database, `UPDATE finance_idempotency_receipts_v2
    SET state='completed',target_kind='bank_import_batch',target_id=?,target_revision=0,
      result_hash=?,completed_at=?
    WHERE id=? AND state='pending'`, [
    batch.id,
    command.requestFingerprint,
    batch.receivedAt,
    command.receiptId,
  ]));
  return statements;
}

function replayResult(previous) {
  return Object.freeze({
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    state: "replay",
    batchId: previous.target_id,
    resultHash: previous.result_hash,
  });
}

/** @internal Canonical callers must use the Security-bound source service. */
export async function applyPreparedBankStatementImport(database, input, executionContext) {
  if (!database || typeof database.prepare !== "function" || typeof database.batch !== "function") {
    fail("FINANCE_DATABASE_REQUIRED", "a D1-compatible database with atomic batch support is required", 500);
  }
  const execution = validateExecutionContext(executionContext);
  const command = validateCommand(input, execution.actorSubjectId);
  await validateDurablePayloadHashes(command);
  const d1StatementCount = preflightD1BatchSize(command, execution.d1BatchStatementLimit);
  const previous = await first(database, `SELECT id,request_fingerprint,state,target_id,result_hash
    FROM finance_idempotency_receipts_v2
    WHERE command_type=? AND idempotency_key=?`, [command.commandType, command.idempotencyKey]);
  if (previous) {
    if (previous.request_fingerprint !== command.requestFingerprint) {
      fail("IDEMPOTENCY_KEY_REUSED", "idempotency key was reused with a different request", 409);
    }
    if (previous.state !== "completed") {
      fail("IDEMPOTENCY_RECEIPT_NOT_COMPLETED", "a prior command receipt is not completed", 409, {
        state: previous.state,
      });
    }
    return replayResult(previous);
  }

  const statements = buildStatements(database, command);
  if (statements.length !== d1StatementCount) {
    fail("BANK_IMPORT_D1_PREFLIGHT_DRIFT", "D1 statement preflight does not match the atomic batch", 500);
  }

  try {
    await database.batch(statements);
  } catch (error) {
    if (error instanceof FinanceBankStatementApplicationError) throw error;
    const concurrent = await first(database, `SELECT id,request_fingerprint,state,target_id,result_hash
      FROM finance_idempotency_receipts_v2
      WHERE command_type=? AND idempotency_key=?`, [command.commandType, command.idempotencyKey]);
    if (concurrent?.request_fingerprint === command.requestFingerprint && concurrent.state === "completed") {
      return replayResult(concurrent);
    }
    if (concurrent && concurrent.request_fingerprint !== command.requestFingerprint) {
      fail("IDEMPOTENCY_KEY_REUSED", "idempotency key was reused with a different request", 409);
    }
    throw new FinanceBankStatementApplicationError(
      "FINANCE_BANK_STATEMENT_TRANSACTION_FAILED",
      "canonical Finance persistence failed; no import effect was committed",
      409,
      { cause: String(error?.message || error) },
    );
  }

  return Object.freeze({
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    state: "applied",
    batchId: command.batch.id,
    resultHash: command.requestFingerprint,
    rowCount: command.rows.length,
    acceptedRowCount: command.acceptedRowCount,
    duplicateRowCount: command.duplicateRowCount,
    notProcessedRowCount: command.notProcessedRowCount,
    reviewItemCount: command.reviewItems.length,
    coverageSegmentCount: command.coverageSegments.length,
    d1StatementCount,
  });
}
