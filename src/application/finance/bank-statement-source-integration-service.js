import {
  FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
  FinanceBankStatementApplicationError,
  applyPreparedBankStatementImport,
} from "./bank-statement-application-service.js";

const SHA256 = /^sha256:[a-f0-9]{64}$/;
const OFFSET_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const BANK_CONTRACT_VERSION = "bank-ingestion.v2.slice-1";
const COMMAND_TYPE = "finance.bank_statement.import.v2";
const IMPORT_CAPABILITY = "finance.bank_statement.import";
const PRIVATE_MUTATE_CAPABILITY = "manager_private.mutate";
const SOURCE_EFFECT_DISPOSITIONS = Object.freeze([
  "accepted",
  "duplicate",
  "review_required",
  "not_processed",
]);
const FORBIDDEN_CALLER_AUTHORITY = Object.freeze([
  "actorSubjectId",
  "createdBySubjectId",
  "privacyClass",
  "financialAccountId",
  "accountMappings",
  "existingFacts",
]);

export const FINANCE_BANK_SOURCE_INTEGRATION_CONTRACT_VERSION =
  "finance.bank-source-integration.v1";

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
  return value == null ? null : string(value, code, field, maxLength);
}

function hash(value, code, field) {
  const normalized = string(value, code, field, 71);
  if (!SHA256.test(normalized)) fail(code, `${field} must be a lowercase SHA-256 value`);
  return normalized;
}

function offsetInstant(value, code, field) {
  if (!OFFSET_INSTANT.test(String(value || "")) || !Number.isFinite(Date.parse(value))) {
    fail(code, `${field} must be an offset-aware instant`, 400, { field });
  }
  return value;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

function asBytes(value) {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  fail("RAW_SOURCE_TYPE_UNSUPPORTED", "rawSource must be text or bytes");
}

async function sha256(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : asBytes(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${[...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
}

async function deterministicId(prefix, value) {
  const digest = await sha256(value);
  return `${prefix}:${digest.slice("sha256:".length)}`;
}

function frame(fields) {
  return fields.map(([name, value]) => {
    const normalized = String(value);
    const length = new TextEncoder().encode(normalized).byteLength;
    return `${name.length}:${name}:${length}:${normalized}`;
  }).join("|");
}

async function physicalIdempotencyKey(subjectId, logicalKey) {
  return sha256(frame([
    ["version", "finance-subject-idempotency.v1"],
    ["subject", subjectId],
    ["command", COMMAND_TYPE],
    ["logical_key", logicalKey],
  ]));
}

function statement(database, sql, values = []) {
  return database.prepare(sql).bind(...values);
}

async function all(database, sql, values = []) {
  const result = await statement(database, sql, values).all();
  return result?.results ?? result ?? [];
}

async function first(database, sql, values = []) {
  const prepared = statement(database, sql, values);
  if (typeof prepared.first === "function") return prepared.first();
  return (await all(database, sql, values))[0] ?? null;
}

function databaseRequired(database) {
  if (!database || typeof database.prepare !== "function" || typeof database.batch !== "function") {
    fail("FINANCE_DATABASE_REQUIRED", "a D1-compatible Finance database is required", 500);
  }
}

export function createFinanceBankImportRepository(database) {
  databaseRequired(database);
  return Object.freeze({
    async loadCurrentBankAccountMappings() {
      const rows = await all(database, `SELECT
          account.id AS financialAccountId,
          account.privacy_class AS privacyClass,
          account.identifier_fingerprint AS identifierFingerprint
        FROM finance_accounts_v2 account
        WHERE account.account_kind='bank'
          AND account.status='active'
          AND account.identifier_fingerprint IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM finance_accounts_v2 successor
            WHERE successor.supersedes_account_id=account.id
          )
        ORDER BY account.id`);
      return Object.freeze(rows.map((row) => Object.freeze({
        financialAccountId: row.financialAccountId,
        privacyClass: row.privacyClass,
        identifierFingerprints: Object.freeze([row.identifierFingerprint]),
      })));
    },

    async loadAuthoritativeBankFacts(financialAccountIds) {
      const ids = [...new Set(financialAccountIds)].sort();
      if (ids.length === 0) return Object.freeze([]);
      const placeholders = ids.map(() => "?").join(",");
      const rows = await all(database, `SELECT *
        FROM finance_bank_fact_effective_states_v2
        WHERE financial_account_id IN (${placeholders})
        ORDER BY financial_account_id,source_identity_key,recorded_at,id`, ids);
      return Object.freeze(rows.map(Object.freeze));
    },

    async loadPriorCoverage(financialAccountId) {
      const rows = await all(database, `SELECT
          coverage.rowid AS coverageRowid,
          coverage.financial_account_id AS financialAccountId,
          coverage.period_start AS periodStart,
          coverage.period_end AS periodEnd,
          coverage.quality AS quality,
          coverage.reason_code AS reasonCode
        FROM finance_bank_coverage_segments_v2 coverage
        JOIN finance_bank_import_batches_v2 batch ON batch.id=coverage.batch_id
        WHERE coverage.financial_account_id=?
          AND coverage.segment_kind='coverage'
          AND batch.finalization_state='completed'
        ORDER BY coverage.period_start,coverage.period_end,coverage.rowid`, [financialAccountId]);
      return Object.freeze({
        segmentCount: rows.length,
        watermark: rows.reduce((maximum, row) => Math.max(maximum, Number(row.coverageRowid)), 0),
        segments: Object.freeze(rows.map(Object.freeze)),
      });
    },

    loadImportReceipt(idempotencyKey) {
      return first(database, `SELECT id,request_fingerprint,state,target_id,result_hash
        FROM finance_idempotency_receipts_v2
        WHERE command_type=? AND idempotency_key=?`, [COMMAND_TYPE, idempotencyKey]);
    },

    async loadReceiptResource(receipt) {
      const batch = await first(database, `SELECT id,financial_account_id,privacy_class
        FROM finance_bank_import_batches_v2
        WHERE command_receipt_id=? OR id=?`, [receipt.id, receipt.target_id || ""]);
      if (!batch) {
        return Object.freeze({
          kind: "finance_account_lineage",
          financialAccountId: null,
          privacyClass: "unresolved",
          sourceIdentityKeys: Object.freeze([]),
        });
      }
      const identities = await all(database, `SELECT DISTINCT source_identity_key AS sourceIdentityKey
        FROM finance_bank_import_rows_v2
        WHERE batch_id=? AND source_identity_key IS NOT NULL
        ORDER BY source_identity_key`, [batch.id]);
      return Object.freeze({
        kind: "finance_account_lineage",
        financialAccountId: batch.financial_account_id,
        privacyClass: batch.privacy_class,
        sourceIdentityKeys: Object.freeze(identities.map((row) => row.sourceIdentityKey)),
      });
    },
  });
}

function validateRequest(input) {
  const request = object(input, "BANK_SOURCE_REQUEST_REQUIRED", "request");
  const forbidden = FORBIDDEN_CALLER_AUTHORITY.find((field) => Object.hasOwn(request, field));
  if (forbidden) {
    fail("BANK_SOURCE_CALLER_AUTHORITY_FORBIDDEN", "actor, privacy, account, and lineage are server-owned", 400, {
      field: forbidden,
    });
  }
  const rawBytes = asBytes(request.rawSource);
  return {
    rawSource: request.rawSource,
    rawBytes,
    sourceReference: string(
      request.sourceReference,
      "BANK_SOURCE_REFERENCE_REQUIRED",
      "request.sourceReference",
      512,
    ),
    mediaType: string(
      request.mediaType || "application/octet-stream",
      "BANK_SOURCE_MEDIA_TYPE_REQUIRED",
      "request.mediaType",
      128,
    ),
    receivedAt: offsetInstant(
      request.receivedAt,
      "BANK_SOURCE_RECEIVED_AT_INVALID",
      "request.receivedAt",
    ),
    logicalIdempotencyKey: string(
      request.logicalIdempotencyKey,
      "BANK_SOURCE_LOGICAL_IDEMPOTENCY_KEY_REQUIRED",
      "request.logicalIdempotencyKey",
      256,
    ),
    securityContext: object(
      request.securityContext,
      "BANK_SOURCE_SECURITY_CONTEXT_REQUIRED",
      "request.securityContext",
    ),
  };
}

function validateDependencies(input) {
  const dependencies = object(input, "BANK_SOURCE_DEPENDENCIES_REQUIRED", "dependencies");
  const bankIngestion = typeof dependencies.bankIngestion === "function"
    ? dependencies.bankIngestion
    : dependencies.bankIngestion?.ingestBankStatement;
  if (typeof bankIngestion !== "function") {
    fail("BANK_INGESTION_BOUNDARY_REQUIRED", "the frozen #105 ingestion boundary is required", 500);
  }
  if (typeof dependencies.securityBoundary?.authenticate !== "function"
    || typeof dependencies.securityBoundary?.authorize !== "function") {
    fail("BANK_SECURITY_BOUNDARY_REQUIRED", "the Security SDR execution boundary is required", 500);
  }
  if (typeof dependencies.sourceArtifactResolver?.resolve !== "function") {
    fail("BANK_ARTIFACT_RESOLVER_REQUIRED", "a strict source artifact resolver is required", 500);
  }
  if (!Number.isSafeInteger(dependencies.d1BatchStatementLimit)
    || dependencies.d1BatchStatementLimit <= 0) {
    fail("BANK_IMPORT_D1_BATCH_LIMIT_REQUIRED", "a positive application safety cap is required", 500);
  }
  return {
    bankIngestion,
    securityBoundary: dependencies.securityBoundary,
    sourceArtifactResolver: dependencies.sourceArtifactResolver,
    d1BatchStatementLimit: dependencies.d1BatchStatementLimit,
  };
}

async function authenticate(boundary, securityContext) {
  const result = object(
    await boundary.authenticate({ securityContext }),
    "BANK_SECURITY_AUTHENTICATION_INVALID",
    "securityBoundary.authenticate result",
  );
  return string(
    result.authSubjectId,
    "BANK_SECURITY_AUTH_SUBJECT_REQUIRED",
    "authentication.authSubjectId",
    256,
  );
}

function requiredCapabilities(resource) {
  return Object.freeze(resource.privacyClass === "financial"
    ? [IMPORT_CAPABILITY]
    : [IMPORT_CAPABILITY, PRIVATE_MUTATE_CAPABILITY]);
}

async function authorize(
  boundary,
  securityContext,
  authSubjectId,
  resource,
  capabilities = requiredCapabilities(resource),
) {
  const decision = object(await boundary.authorize({
    securityContext,
    authSubjectId,
    requiredCapabilities: capabilities,
    resource,
  }), "BANK_SECURITY_AUTHORIZATION_INVALID", "securityBoundary.authorize result");
  if (decision.authorized !== true || decision.authSubjectId !== authSubjectId) {
    fail("BANK_IMPORT_FORBIDDEN", "Security denied the canonical Finance account lineage", 403);
  }
  return capabilities;
}

function resourceFromIngestion(result) {
  const resolution = result?.accountResolution;
  const account = resolution?.state === "resolved" ? resolution.account : null;
  const identities = Array.isArray(result?.rowResults)
    ? [...new Set(result.rowResults.map((row) => row?.sourceIdentityKey).filter(Boolean))].sort()
    : [];
  return Object.freeze({
    kind: "finance_account_lineage",
    financialAccountId: account?.financialAccountId || null,
    privacyClass: account?.privacyClass || "unresolved",
    sourceIdentityKeys: Object.freeze(identities),
  });
}

function validateResolvedAccount(result, accountMappings) {
  if (result?.accountResolution?.state !== "resolved") return;
  const account = object(
    result.accountResolution.account,
    "BANK_ACCOUNT_RESOLUTION_INVALID",
    "result.accountResolution.account",
  );
  const identifierFingerprint = hash(
    result.rawArtifact?.accountIdentifierFingerprint,
    "BANK_ACCOUNT_IDENTIFIER_FINGERPRINT_REQUIRED",
    "result.rawArtifact.accountIdentifierFingerprint",
  );
  const matches = accountMappings.filter((mapping) => (
    mapping.financialAccountId === account.financialAccountId
    && mapping.privacyClass === account.privacyClass
    && mapping.identifierFingerprints.includes(identifierFingerprint)
  ));
  if (matches.length !== 1) {
    fail("BANK_ACCOUNT_RESOLUTION_NOT_AUTHORITATIVE", "#105 account resolution must match one Finance-owned mapping", 409);
  }
}

async function resolveArtifact(resolver, source, artifactHash) {
  const resolved = object(await resolver.resolve({
    artifactHash,
    sourceReference: source.sourceReference,
    mediaType: source.mediaType,
    byteLength: source.rawBytes.byteLength,
  }), "BANK_ARTIFACT_RESOLUTION_INVALID", "sourceArtifactResolver.resolve result");
  if (hash(resolved.artifactHash, "BANK_ARTIFACT_RESOLUTION_HASH_REQUIRED", "artifact.artifactHash")
    !== artifactHash) {
    fail("BANK_ARTIFACT_RESOLUTION_HASH_MISMATCH", "artifact resolver returned a different source hash", 409);
  }
  const attachmentId = optionalString(
    resolved.attachmentId,
    "BANK_ARTIFACT_ATTACHMENT_INVALID",
    "artifact.attachmentId",
    256,
  );
  const storageReference = optionalString(
    resolved.storageReference,
    "BANK_ARTIFACT_STORAGE_REFERENCE_INVALID",
    "artifact.storageReference",
    1024,
  );
  if (!attachmentId && !storageReference) {
    fail("BANK_ARTIFACT_REFERENCE_REQUIRED", "resolver must return an attachment or opaque storage reference");
  }
  return Object.freeze({ attachmentId, storageReference });
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

function dayNumber(value) {
  if (!validDate(value)) fail("BANK_COVERAGE_DATE_INVALID", "coverage dates must be valid ISO dates");
  return Math.floor(Date.parse(`${value}T00:00:00Z`) / 86_400_000);
}

function dateFromDay(day) {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

function mergeIntervals(intervals) {
  const merged = [];
  for (const interval of [...intervals].sort((left, right) => left.start - right.start
    || left.end - right.end || left.quality.localeCompare(right.quality))) {
    const prior = merged.at(-1);
    if (!prior || interval.start > prior.end + 1) {
      merged.push({ ...interval });
    } else {
      prior.end = Math.max(prior.end, interval.end);
      if (interval.quality === "review_required") prior.quality = "review_required";
    }
  }
  return merged;
}

async function deriveCoverageSegments(result, priorCoverage, batchId) {
  const source = result.coverageSegment;
  if (!source) return Object.freeze({ segments: Object.freeze([]), gaps: Object.freeze([]) });
  const accountId = string(
    source.financialAccountId,
    "BANK_COVERAGE_ACCOUNT_REQUIRED",
    "coverageSegment.financialAccountId",
    256,
  );
  const periodStart = dayNumber(source.periodStart);
  const periodEnd = dayNumber(source.periodEnd);
  if (periodEnd < periodStart) fail("BANK_COVERAGE_RANGE_INVALID", "coverage range is reversed");
  const quality = source.quality === "review_required" ? "review_required" : "parsed";
  const previous = priorCoverage.segments.map((segment) => {
    if (segment.financialAccountId !== accountId) {
      fail("BANK_COVERAGE_REPOSITORY_ACCOUNT_MISMATCH", "Finance coverage repository returned another account", 500);
    }
    return {
      start: dayNumber(segment.periodStart),
      end: dayNumber(segment.periodEnd),
      quality: segment.quality === "review_required" ? "review_required" : "parsed",
    };
  });
  const mergedPrevious = mergeIntervals(previous);
  const descriptors = [{
    segmentKind: "coverage",
    periodStart: dateFromDay(periodStart),
    periodEnd: dateFromDay(periodEnd),
    quality,
    reasonCode: quality === "review_required"
      ? "STATEMENT_PERIOD_REVIEW_REQUIRED"
      : "STATEMENT_PERIOD_PARSED",
  }];
  for (const interval of mergedPrevious) {
    const start = Math.max(interval.start, periodStart);
    const end = Math.min(interval.end, periodEnd);
    if (start > end) continue;
    descriptors.push({
      segmentKind: "overlap",
      periodStart: dateFromDay(start),
      periodEnd: dateFromDay(end),
      quality: interval.quality === "review_required" || quality === "review_required"
        ? "review_required"
        : "parsed",
      reasonCode: "PRIOR_DURABLE_COVERAGE_OVERLAP",
    });
  }
  const union = mergeIntervals([...previous, { start: periodStart, end: periodEnd, quality }]);
  const gaps = [];
  if (union.length > 1) {
    for (let index = 1; index < union.length; index += 1) {
      const start = union[index - 1].end + 1;
      const end = union[index].start - 1;
      if (start > end) continue;
      const gap = Object.freeze({ from: dateFromDay(start), through: dateFromDay(end) });
      gaps.push(gap);
      descriptors.push({
        segmentKind: "gap",
        periodStart: gap.from,
        periodEnd: gap.through,
        quality: "review_required",
        reasonCode: "PRIOR_DURABLE_COVERAGE_GAP",
      });
    }
  }
  const kindOrder = new Map([["coverage", 0], ["overlap", 1], ["gap", 2]]);
  descriptors.sort((left, right) => kindOrder.get(left.segmentKind) - kindOrder.get(right.segmentKind)
    || left.periodStart.localeCompare(right.periodStart)
    || left.periodEnd.localeCompare(right.periodEnd)
    || left.reasonCode.localeCompare(right.reasonCode));
  const segments = [];
  for (const descriptor of descriptors) {
    segments.push(Object.freeze({
      id: await deterministicId("bank-coverage", stableStringify({ batchId, ...descriptor })),
      ...descriptor,
    }));
  }
  return Object.freeze({ segments: Object.freeze(segments), gaps: Object.freeze(gaps) });
}

function indexById(values, field) {
  const result = new Map();
  for (const value of Array.isArray(values) ? values : []) {
    const id = value?.[field];
    if (!id || result.has(id)) fail("BANK_CONTRACT_COMMAND_ID_DUPLICATE", "#105 command ids must be unique");
    result.set(id, value);
  }
  return result;
}

function validateRowTrace(row, index) {
  const value = object(row, "BANK_CONTRACT_ROW_RESULT_INVALID", `rowResults[${index}]`);
  if (value.sourceRowOrdinal !== index) {
    fail("BANK_CONTRACT_ROW_ORDINAL_INVALID", "#105 rowResults must be ordered and contiguous", 409, {
      expected: index,
      actual: value.sourceRowOrdinal,
    });
  }
  const sourceRowHash = hash(
    value.sourceRowHash,
    "BANK_CONTRACT_ROW_HASH_REQUIRED",
    `rowResults[${index}].sourceRowHash`,
  );
  const effectDisposition = value.effectDisposition;
  if (!SOURCE_EFFECT_DISPOSITIONS.includes(effectDisposition)) {
    fail("BANK_CONTRACT_EFFECT_DISPOSITION_INVALID", "#105 effect disposition is unsupported", 409);
  }
  if (!Array.isArray(value.reviewDispositions)) {
    fail("BANK_CONTRACT_REVIEW_DISPOSITIONS_REQUIRED", "#105 reviewDispositions must be ordered", 409);
  }
  return {
    source: value,
    sourceRowOrdinal: index,
    sourceRowKey: optionalString(
      value.sourceRowKey,
      "BANK_CONTRACT_ROW_KEY_INVALID",
      `rowResults[${index}].sourceRowKey`,
      512,
    ),
    sourceRowHash,
    sourceIdentityKey: optionalString(
      value.sourceIdentityKey,
      "BANK_CONTRACT_SOURCE_IDENTITY_INVALID",
      `rowResults[${index}].sourceIdentityKey`,
      512,
    ),
    sourceFingerprint: value.sourceFingerprint == null
      ? null
      : hash(
        value.sourceFingerprint,
        "BANK_CONTRACT_SOURCE_FINGERPRINT_INVALID",
        `rowResults[${index}].sourceFingerprint`,
      ),
    sourceEffectDisposition: effectDisposition,
    reviewDispositions: value.reviewDispositions,
  };
}

function effectReason(row) {
  if (row.sourceEffectDisposition === "accepted") return "BANK_ROW_ACCEPTED";
  if (row.sourceEffectDisposition === "duplicate") {
    return string(
      row.source.duplicateProof?.reason,
      "BANK_CONTRACT_DUPLICATE_REASON_REQUIRED",
      "duplicateProof.reason",
      128,
    ).toUpperCase();
  }
  return row.reviewDispositions[0]?.code || "BANK_ROW_NOT_PROCESSED";
}

async function buildReviewItems(result, rows, batchId, coverageGaps) {
  const queue = Array.isArray(result.queue) ? result.queue : [];
  const rowByOrdinal = new Map(rows.map((row) => [row.sourceRowOrdinal, row]));
  const matchedReviewKeys = new Set();
  const sourceScopeOrdinals = new Map();
  const items = [];
  for (const disposition of queue) {
    const payloadJson = stableStringify(disposition);
    const ordinal = disposition?.sourceRowOrdinal;
    let scope = "import";
    let importRowId = null;
    let sourceReviewOrdinal = sourceScopeOrdinals.get("import") || 0;
    if (Number.isSafeInteger(ordinal) && rowByOrdinal.has(ordinal)) {
      const row = rowByOrdinal.get(ordinal);
      const reviewIndex = row.reviewDispositions.findIndex((review, index) => (
        !matchedReviewKeys.has(`${ordinal}:${index}`)
        && stableStringify(review) === payloadJson
      ));
      if (reviewIndex < 0) {
        fail("BANK_CONTRACT_ROW_REVIEW_ORDER_MISMATCH", "#105 queue must preserve row reviewDispositions", 409);
      }
      matchedReviewKeys.add(`${ordinal}:${reviewIndex}`);
      scope = "row";
      importRowId = row.id;
      sourceReviewOrdinal = reviewIndex;
    } else {
      sourceScopeOrdinals.set("import", sourceReviewOrdinal + 1);
    }
    items.push({ scope, importRowId, sourceReviewOrdinal, payloadJson });
  }
  for (const row of rows) {
    row.reviewDispositions.forEach((unused, index) => {
      if (!matchedReviewKeys.has(`${row.sourceRowOrdinal}:${index}`)) {
        fail("BANK_CONTRACT_ROW_REVIEW_MISSING_FROM_QUEUE", "#105 row review is missing from its ordered queue", 409);
      }
    });
  }
  let financeReviewOrdinal = sourceScopeOrdinals.get("import") || 0;
  for (const gap of coverageGaps) {
    items.push({
      scope: "import",
      importRowId: null,
      sourceReviewOrdinal: financeReviewOrdinal,
      payloadJson: stableStringify({
        scope: "import",
        disposition: "review_required",
        code: "STATEMENT_COVERAGE_GAP",
        from: gap.from,
        through: gap.through,
      }),
    });
    financeReviewOrdinal += 1;
  }
  const normalized = [];
  for (let itemOrdinal = 0; itemOrdinal < items.length; itemOrdinal += 1) {
    const item = items[itemOrdinal];
    const payload = JSON.parse(item.payloadJson);
    normalized.push(Object.freeze({
      id: await deterministicId("bank-review", stableStringify({ batchId, itemOrdinal, ...item })),
      itemOrdinal,
      sourceReviewOrdinal: item.sourceReviewOrdinal,
      scope: item.scope,
      importRowId: item.importRowId,
      reasonCode: string(
        payload.code,
        "BANK_CONTRACT_REVIEW_CODE_REQUIRED",
        `reviewItems[${itemOrdinal}].reasonCode`,
        128,
      ),
      reviewPayloadJson: item.payloadJson,
      reviewPayloadHash: await sha256(item.payloadJson),
    }));
  }
  return Object.freeze(normalized);
}

function deriveOutcome(result, rows, reviewItems, coverageSegments) {
  const acceptedCount = rows.filter((row) => row.effectDisposition === "accepted").length;
  const duplicateCount = rows.filter((row) => row.effectDisposition === "duplicate").length;
  if (result.accountResolution?.state === "ambiguous" && acceptedCount === 0 && duplicateCount === 0) {
    return "ambiguous";
  }
  if (reviewItems.length > 0) return "review_required";
  if (rows.length === 0) return "zero_row";
  if (coverageSegments.some((segment) => segment.segmentKind === "overlap")) return "overlap";
  if (duplicateCount === rows.length) return "duplicate";
  return "accepted";
}

async function adaptSuccessfulIngestion({
  result,
  source,
  artifactReference,
  authSubjectId,
  idempotencyKey,
  requestFingerprint,
  priorCoverage,
}) {
  if (result?.contractVersion !== BANK_CONTRACT_VERSION) {
    fail("BANK_CONTRACT_VERSION_UNSUPPORTED", "#105 returned an unsupported rowResults contract", 409);
  }
  const rawArtifact = object(result.rawArtifact, "BANK_CONTRACT_RAW_ARTIFACT_REQUIRED", "result.rawArtifact");
  const artifactHash = hash(
    rawArtifact.artifactHash,
    "BANK_CONTRACT_ARTIFACT_HASH_REQUIRED",
    "result.rawArtifact.artifactHash",
  );
  const expectedArtifactHash = await sha256(source.rawBytes);
  if (artifactHash !== expectedArtifactHash) {
    fail("BANK_CONTRACT_ARTIFACT_HASH_MISMATCH", "#105 artifact hash differs from the source bytes", 409);
  }
  if (!Array.isArray(result.rowResults)
    || result.rowResults.length !== rawArtifact.sourceDataRowCount) {
    fail("BANK_CONTRACT_ROW_COUNT_MISMATCH", "#105 must return one rowResults item per source row", 409);
  }
  const receiptId = await deterministicId("finance-receipt", idempotencyKey);
  const batchId = await deterministicId("bank-import", idempotencyKey);
  const receipts = indexById(result.commands?.idempotencyReceipts, "id");
  const facts = indexById(result.commands?.bankFacts, "id");
  const evidence = indexById(result.commands?.evidence, "id");
  const rows = [];
  for (let index = 0; index < result.rowResults.length; index += 1) {
    const row = validateRowTrace(result.rowResults[index], index);
    const normalized = {
      id: await deterministicId("bank-import-row", stableStringify({ batchId, sourceRowOrdinal: index })),
      rowOrdinal: index,
      sourceRowKey: row.sourceRowKey,
      sourceRowHash: row.sourceRowHash,
      sourceIdentityKey: row.sourceIdentityKey,
      sourceFingerprint: row.sourceFingerprint,
      sourceEffectDisposition: row.sourceEffectDisposition,
      effectDisposition: ["accepted", "duplicate"].includes(row.sourceEffectDisposition)
        ? row.sourceEffectDisposition
        : "not_processed",
      effectReasonCode: effectReason(row),
      reviewState: row.reviewDispositions.length > 0 ? "required" : "not_required",
      accepted: null,
      duplicateProof: null,
      reviewDispositions: row.reviewDispositions,
      sourceRowOrdinal: row.sourceRowOrdinal,
    };
    if (row.sourceEffectDisposition === "accepted") {
      const mapping = object(
        row.source.bankFactMapping,
        "BANK_CONTRACT_FACT_MAPPING_REQUIRED",
        `rowResults[${index}].bankFactMapping`,
      );
      const fact = facts.get(mapping.bankFactId);
      const factReceipt = receipts.get(mapping.idempotencyReceiptId);
      const factEvidence = evidence.get(mapping.evidenceId);
      if (!fact || !factReceipt || !factEvidence
        || fact.idempotencyReceiptId !== factReceipt.id
        || factEvidence.bankFactId !== fact.id
        || fact.sourceRowOrdinal !== index
        || fact.sourceRowKey !== row.sourceRowKey
        || fact.sourceRowHash !== row.sourceRowHash
        || fact.sourceIdentityKey !== row.sourceIdentityKey
        || fact.sourceFingerprint !== row.sourceFingerprint) {
        fail("BANK_CONTRACT_FACT_MAPPING_MISMATCH", "#105 Bank Fact mapping is not lossless", 409, {
          sourceRowOrdinal: index,
        });
      }
      const mappingJson = stableStringify(mapping);
      normalized.bankFactMappingJson = mappingJson;
      normalized.bankFactMappingHash = await sha256(mappingJson);
      normalized.accepted = {
        receipt: factReceipt,
        bankFact: fact,
        evidence: factEvidence,
        auditEventId: await deterministicId("bank-audit", stableStringify({ batchId, bankFactId: fact.id })),
        auditReasonCode: "BANK_STATEMENT_ROW_ACCEPTED",
      };
    } else if (row.sourceEffectDisposition === "duplicate") {
      const proof = object(
        row.source.duplicateProof,
        "BANK_CONTRACT_DUPLICATE_PROOF_REQUIRED",
        `rowResults[${index}].duplicateProof`,
      );
      const matchedBankFactId = string(
        proof.matchedBankFactId,
        "BANK_CONTRACT_MATCHED_FACT_REQUIRED",
        `rowResults[${index}].duplicateProof.matchedBankFactId`,
        256,
      );
      if (!Object.hasOwn(proof, "effectiveBankFactId")) {
        fail("BANK_CONTRACT_EFFECTIVE_FACT_REQUIRED", "#105 duplicate proof must preserve nullable effectiveBankFactId", 409);
      }
      const effectiveBankFactId = optionalString(
        proof.effectiveBankFactId,
        "BANK_CONTRACT_EFFECTIVE_FACT_INVALID",
        `rowResults[${index}].duplicateProof.effectiveBankFactId`,
        256,
      );
      if (proof.sourceRowOrdinal !== index
        || proof.sourceRowHash !== row.sourceRowHash
        || proof.sourceIdentityKey !== row.sourceIdentityKey
        || proof.sourceFingerprint !== row.sourceFingerprint) {
        fail("BANK_CONTRACT_DUPLICATE_PROOF_MISMATCH", "#105 duplicate proof does not match its source row", 409);
      }
      const proofJson = stableStringify(proof);
      normalized.duplicateProof = {
        matchedBankFactId,
        effectiveBankFactId,
        proofJson,
        proofHash: await sha256(proofJson),
      };
    } else if (row.source.bankFactMapping || row.source.duplicateProof) {
      fail("BANK_CONTRACT_NOT_PROCESSED_EFFECT_FORBIDDEN", "review/not_processed rows cannot carry an effect", 409);
    }
    rows.push(normalized);
  }
  const coverage = await deriveCoverageSegments(result, priorCoverage, batchId);
  const reviewItems = await buildReviewItems(result, rows, batchId, coverage.gaps);
  for (const row of rows) {
    row.reviewState = reviewItems.some((item) => item.importRowId === row.id)
      ? "required"
      : "not_required";
    delete row.reviewDispositions;
    delete row.sourceRowOrdinal;
  }
  const account = result.accountResolution?.state === "resolved"
    ? result.accountResolution.account
    : null;
  const outcome = deriveOutcome(result, rows, reviewItems, coverage.segments);
  return {
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    commandType: COMMAND_TYPE,
    idempotencyKey,
    requestFingerprint,
    receiptId,
    batch: {
      id: batchId,
      sourceType: "bank_statement",
      financialAccountId: account?.financialAccountId || null,
      accountIdentifierFingerprint: rawArtifact.accountIdentifierFingerprint || null,
      accountResolutionState: result.accountResolution?.state || "unavailable",
      artifactHash,
      sourceReference: source.sourceReference,
      parserName: rawArtifact.parserName || null,
      parserVersion: rawArtifact.parserVersion || null,
      statementPeriodStart: rawArtifact.statementPeriod?.start || null,
      statementPeriodEnd: rawArtifact.statementPeriod?.end || null,
      privacyClass: account?.privacyClass || "unresolved",
      attachmentId: artifactReference.attachmentId,
      storageReference: artifactReference.storageReference,
      outcome,
      outcomeReasonCode: outcome === "review_required"
        ? "BANK_IMPORT_REVIEW_REQUIRED"
        : `BANK_IMPORT_${outcome.toUpperCase()}`,
      reviewState: reviewItems.length > 0 ? "required" : "not_required",
      declaredSourceRowCount: rawArtifact.sourceDataRowCount,
      priorCoverageSegmentCount: priorCoverage.segmentCount,
      priorCoverageWatermark: priorCoverage.watermark,
      createdBySubjectId: authSubjectId,
      receivedAt: source.receivedAt,
    },
    rows,
    reviewItems,
    coverageSegments: coverage.segments,
  };
}

async function adaptRejectedIngestion({
  error,
  source,
  artifactHash,
  artifactReference,
  authSubjectId,
  idempotencyKey,
  requestFingerprint,
}) {
  if (error?.details?.artifactHash && error.details.artifactHash !== artifactHash) {
    fail("BANK_REJECTION_ARTIFACT_HASH_MISMATCH", "#105 rejection referenced another artifact", 409);
  }
  const receiptId = await deterministicId("finance-receipt", idempotencyKey);
  const batchId = await deterministicId("bank-import", idempotencyKey);
  const reviewPayloadJson = stableStringify({
    scope: "import",
    disposition: "review_required",
    code: string(error?.code, "BANK_REJECTION_CODE_REQUIRED", "error.code", 128),
    artifactHash,
    details: error?.details || null,
  });
  return {
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    commandType: COMMAND_TYPE,
    idempotencyKey,
    requestFingerprint,
    receiptId,
    batch: {
      id: batchId,
      sourceType: "bank_statement",
      financialAccountId: null,
      accountIdentifierFingerprint: null,
      accountResolutionState: "unavailable",
      artifactHash,
      sourceReference: source.sourceReference,
      parserName: null,
      parserVersion: null,
      statementPeriodStart: null,
      statementPeriodEnd: null,
      privacyClass: "unresolved",
      attachmentId: artifactReference.attachmentId,
      storageReference: artifactReference.storageReference,
      outcome: "rejected",
      outcomeReasonCode: error.code,
      reviewState: "required",
      declaredSourceRowCount: null,
      priorCoverageSegmentCount: 0,
      priorCoverageWatermark: 0,
      createdBySubjectId: authSubjectId,
      receivedAt: source.receivedAt,
    },
    rows: [],
    reviewItems: [{
      id: await deterministicId("bank-review", stableStringify({ batchId, itemOrdinal: 0, reviewPayloadJson })),
      itemOrdinal: 0,
      sourceReviewOrdinal: 0,
      scope: "import",
      importRowId: null,
      reasonCode: error.code,
      reviewPayloadJson,
      reviewPayloadHash: await sha256(reviewPayloadJson),
    }],
    coverageSegments: [],
  };
}

function replayResult(receipt) {
  return Object.freeze({
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    state: "replay",
    batchId: receipt.target_id,
    resultHash: receipt.result_hash,
    internalTransferCandidates: Object.freeze({
      state: "not_evaluated_on_replay",
      persisted: false,
    }),
  });
}

export async function applyBankStatementImport(database, input, dependencyInput) {
  databaseRequired(database);
  const source = validateRequest(input);
  const dependencies = validateDependencies(dependencyInput);
  const repository = createFinanceBankImportRepository(database);
  const authSubjectId = await authenticate(
    dependencies.securityBoundary,
    source.securityContext,
  );
  const unresolvedResource = Object.freeze({
    kind: "finance_account_lineage",
    financialAccountId: null,
    privacyClass: "unresolved",
    sourceIdentityKeys: Object.freeze([]),
  });
  await authorize(
    dependencies.securityBoundary,
    source.securityContext,
    authSubjectId,
    unresolvedResource,
    Object.freeze([IMPORT_CAPABILITY]),
  );
  const artifactHash = await sha256(source.rawBytes);
  const idempotencyKey = await physicalIdempotencyKey(
    authSubjectId,
    source.logicalIdempotencyKey,
  );
  const requestFingerprint = await sha256(stableStringify({
    contractVersion: FINANCE_BANK_SOURCE_INTEGRATION_CONTRACT_VERSION,
    commandType: COMMAND_TYPE,
    artifactHash,
    byteLength: source.rawBytes.byteLength,
    mediaType: source.mediaType,
    receivedAt: source.receivedAt,
    sourceReference: source.sourceReference,
  }));

  const previous = await repository.loadImportReceipt(idempotencyKey);
  if (previous) {
    const resource = await repository.loadReceiptResource(previous);
    await authorize(
      dependencies.securityBoundary,
      source.securityContext,
      authSubjectId,
      resource,
    );
    if (previous.request_fingerprint !== requestFingerprint) {
      fail("IDEMPOTENCY_KEY_REUSED", "logical idempotency key was reused with changed normalized content", 409);
    }
    if (previous.state !== "completed") {
      fail("IDEMPOTENCY_RECEIPT_NOT_COMPLETED", "a prior bank import is not completed", 409, {
        state: previous.state,
      });
    }
    return replayResult(previous);
  }

  const accountMappings = await repository.loadCurrentBankAccountMappings();
  let ingestionResult = null;
  let ingestionError = null;
  try {
    ingestionResult = await dependencies.bankIngestion({
      rawSource: source.rawSource,
      sourceReference: source.sourceReference,
      mediaType: source.mediaType,
      receivedAt: source.receivedAt,
      createdBySubjectId: authSubjectId,
      accountMappings,
      existingFacts: Object.freeze([]),
    });
  } catch (error) {
    if (error?.disposition !== "reject_import" || !error?.code) throw error;
    ingestionError = error;
  }

  if (ingestionResult) validateResolvedAccount(ingestionResult, accountMappings);

  let resource = ingestionResult ? resourceFromIngestion(ingestionResult) : unresolvedResource;
  await authorize(
    dependencies.securityBoundary,
    source.securityContext,
    authSubjectId,
    resource,
  );
  if (ingestionResult && resource.financialAccountId) {
    const existingFacts = await repository.loadAuthoritativeBankFacts([resource.financialAccountId]);
    const authoritativeResult = await dependencies.bankIngestion({
      rawSource: source.rawSource,
      sourceReference: source.sourceReference,
      mediaType: source.mediaType,
      receivedAt: source.receivedAt,
      createdBySubjectId: authSubjectId,
      accountMappings,
      existingFacts,
    });
    validateResolvedAccount(authoritativeResult, accountMappings);
    const authoritativeResource = resourceFromIngestion(authoritativeResult);
    if (authoritativeResource.financialAccountId !== resource.financialAccountId
      || authoritativeResource.privacyClass !== resource.privacyClass) {
      fail("BANK_ACCOUNT_RESOLUTION_DRIFT", "#105 account resolution changed during authoritative lineage load", 409);
    }
    ingestionResult = authoritativeResult;
    resource = authoritativeResource;
  }
  const artifactReference = await resolveArtifact(
    dependencies.sourceArtifactResolver,
    source,
    artifactHash,
  );
  const priorCoverage = resource.financialAccountId
    ? await repository.loadPriorCoverage(resource.financialAccountId)
    : Object.freeze({ segmentCount: 0, watermark: 0, segments: Object.freeze([]) });
  const command = ingestionError
    ? await adaptRejectedIngestion({
      error: ingestionError,
      source,
      artifactHash,
      artifactReference,
      authSubjectId,
      idempotencyKey,
      requestFingerprint,
    })
    : await adaptSuccessfulIngestion({
      result: ingestionResult,
      source,
      artifactReference,
      authSubjectId,
      idempotencyKey,
      requestFingerprint,
      priorCoverage,
    });
  const applied = await applyPreparedBankStatementImport(database, command, {
    actorSubjectId: authSubjectId,
    d1BatchStatementLimit: dependencies.d1BatchStatementLimit,
  });
  return Object.freeze({
    ...applied,
    bankContractVersion: ingestionResult?.contractVersion || null,
    internalTransferCandidates: Object.freeze({
      state: "separate_application_service_required",
      sourceCandidateCount: Array.isArray(ingestionResult?.factCandidates)
        ? ingestionResult.factCandidates.length
        : 0,
      persisted: false,
    }),
  });
}

export const FINANCE_BANK_SECURITY_REQUIREMENTS = Object.freeze({
  importCapability: IMPORT_CAPABILITY,
  managerPrivateCapability: PRIVATE_MUTATE_CAPABILITY,
  resourceKind: "finance_account_lineage",
  idempotencyFramingVersion: "finance-subject-idempotency.v1",
});
