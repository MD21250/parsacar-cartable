import {
  BANK_INGESTION_CONTRACT_VERSION,
  fingerprintAccountIdentifier,
  rejectImport,
  requireNonEmptyString,
  requireOffsetInstant,
  sha256,
  stableStringify,
} from "./contracts.js";
import { redactedDelimitedStatementV1 } from "./adapters/redacted-delimited-v1.js";

const DEFAULT_ADAPTERS = Object.freeze([redactedDelimitedStatementV1]);
const PRIVACY_CLASSES = Object.freeze(["financial", "manager_private"]);

function decodeRawSource(rawSource) {
  if (typeof rawSource === "string") {
    return { rawText: rawSource, rawBytes: new TextEncoder().encode(rawSource) };
  }
  if (rawSource instanceof Uint8Array || rawSource instanceof ArrayBuffer) {
    const rawBytes = rawSource instanceof Uint8Array ? rawSource : new Uint8Array(rawSource);
    try {
      return { rawText: new TextDecoder("utf-8", { fatal: true }).decode(rawBytes), rawBytes };
    } catch {
      rejectImport("RAW_SOURCE_ENCODING_INVALID", "raw statement must be valid UTF-8");
    }
  }
  rejectImport("RAW_SOURCE_TYPE_UNSUPPORTED", "raw statement must be text or bytes");
}

function normalizeAccountMappings(accountMappings) {
  if (!Array.isArray(accountMappings) || accountMappings.length === 0) {
    rejectImport("ACCOUNT_MAPPING_DIRECTORY_REQUIRED", "account mapping directory is required");
  }
  return accountMappings.map((mapping, index) => {
    const financialAccountId = requireNonEmptyString(
      mapping?.financialAccountId,
      "ACCOUNT_MAPPING_ID_REQUIRED",
      `accountMappings[${index}].financialAccountId`,
      256,
    );
    const privacyClass = mapping?.privacyClass || "financial";
    if (!PRIVACY_CLASSES.includes(privacyClass)) {
      rejectImport("ACCOUNT_MAPPING_PRIVACY_INVALID", "account mapping privacy class is invalid", {
        financialAccountId,
      });
    }
    const identifierFingerprints = Array.isArray(mapping?.identifierFingerprints)
      ? [...new Set(mapping.identifierFingerprints)]
      : [];
    if (identifierFingerprints.length === 0
      || identifierFingerprints.some((fingerprint) => !/^sha256:[a-f0-9]{64}$/.test(fingerprint))) {
      rejectImport("ACCOUNT_MAPPING_FINGERPRINT_INVALID", "account mapping requires SHA-256 identifier fingerprints", {
        financialAccountId,
      });
    }
    return Object.freeze({ financialAccountId, privacyClass, identifierFingerprints: Object.freeze(identifierFingerprints) });
  });
}

function resolveAccount(identifierFingerprint, mappings) {
  const matches = mappings.filter((mapping) => mapping.identifierFingerprints.includes(identifierFingerprint));
  if (matches.length === 1) return Object.freeze({ state: "resolved", account: matches[0] });
  return Object.freeze({
    state: matches.length === 0 ? "unmapped" : "ambiguous",
    account: null,
    candidateAccountIds: Object.freeze(matches.map((mapping) => mapping.financialAccountId).sort()),
  });
}

function normalizeExistingFact(fact) {
  const value = (camel, snake) => fact?.[camel] ?? fact?.[snake] ?? null;
  return Object.freeze({
    id: value("id", "id"),
    financialAccountId: value("financialAccountId", "financial_account_id"),
    direction: value("direction", "direction"),
    effectType: value("effectType", "effect_type"),
    amountRial: value("amountRial", "amount_rial"),
    currency: value("currency", "currency") || "IRR",
    postingAt: value("postingAt", "posting_at"),
    sourceType: value("sourceType", "source_type"),
    sourceReference: value("sourceReference", "source_reference"),
    sourceArtifactHash: value("sourceArtifactHash", "source_artifact_hash"),
    sourceRowKey: value("sourceRowKey", "source_row_key"),
    sourceRowHash: value("sourceRowHash", "source_row_hash"),
    sourceIdentityKey: value("sourceIdentityKey", "source_identity_key"),
    sourceFingerprint: value("sourceFingerprint", "source_fingerprint"),
    parserName: value("parserName", "parser_name"),
    parserVersion: value("parserVersion", "parser_version"),
    privacyClass: value("privacyClass", "privacy_class"),
    recordState: value("recordState", "record_state") || "active",
    effectiveState: value("effectiveState", "effective_state"),
    reversalOfBankFactId: value("reversalOfBankFactId", "reversal_of_bank_fact_id"),
    supersedesBankFactId: value("supersedesBankFactId", "supersedes_bank_fact_id"),
  });
}

function reviewIssue(code, artifactHash, details = {}) {
  return Object.freeze({
    scope: Number.isSafeInteger(details.sourceRowOrdinal) ? "row" : "import",
    disposition: "review_required",
    code,
    artifactHash,
    ...details,
  });
}

function createSourceRowResultBuilders(parsed, parserIssues) {
  const issueByOrdinal = new Map(parserIssues.map((issue) => [issue.sourceRowOrdinal, issue]));
  const sourceRows = [
    ...parsed.rows.map((row) => ({
      sourceRowOrdinal: row.sourceRowOrdinal,
      lineNumber: row.lineNumber,
      sourceRowKey: row.sourceRowId,
      sourceRowHash: row.sourceRowHash,
    })),
    ...parserIssues.map((issue) => ({
      sourceRowOrdinal: issue.sourceRowOrdinal,
      lineNumber: issue.lineNumber,
      sourceRowKey: issue.sourceRowKey,
      sourceRowHash: issue.sourceRowHash,
    })),
  ].sort((left, right) => left.sourceRowOrdinal - right.sourceRowOrdinal);
  return new Map(sourceRows.map((sourceRow) => {
    const parserIssue = issueByOrdinal.get(sourceRow.sourceRowOrdinal) || null;
    return [sourceRow.sourceRowOrdinal, {
      ...sourceRow,
      sourceIdentityKey: null,
      sourceFingerprint: null,
      effectDisposition: parserIssue ? "review_required" : "not_processed",
      reviewDispositions: parserIssue ? [parserIssue] : [],
      duplicateProof: null,
      bankFactMapping: null,
    }];
  }));
}

function sourceRowTrace(rowResult) {
  return {
    sourceRowOrdinal: rowResult.sourceRowOrdinal,
    lineNumber: rowResult.lineNumber,
    sourceRowKey: rowResult.sourceRowKey,
    sourceRowHash: rowResult.sourceRowHash,
    sourceIdentityKey: rowResult.sourceIdentityKey,
    sourceFingerprint: rowResult.sourceFingerprint,
  };
}

function addSourceRowReview(queue, rowResult, code, artifactHash, details = {}) {
  const issue = reviewIssue(code, artifactHash, {
    ...sourceRowTrace(rowResult),
    ...details,
  });
  queue.push(issue);
  rowResult.reviewDispositions.push(issue);
  if (!rowResult.bankFactMapping && !rowResult.duplicateProof) {
    rowResult.effectDisposition = "review_required";
  }
  return issue;
}

function freezeSourceRowResults(rowResultsByOrdinal) {
  return Object.freeze([...rowResultsByOrdinal.values()].map((rowResult) => Object.freeze({
    ...rowResult,
    reviewDispositions: Object.freeze([...rowResult.reviewDispositions]),
  })));
}

function indexBy(values, key) {
  const result = new Map();
  for (const value of values) {
    const itemKey = value[key];
    if (!itemKey) continue;
    const matches = result.get(itemKey) || [];
    matches.push(value);
    result.set(itemKey, matches);
  }
  return result;
}

function sortFacts(facts) {
  return [...facts].sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

function replacementSuccessors(fact, allFacts) {
  return sortFacts(allFacts.filter((candidate) => (
    candidate.supersedesBankFactId === fact.id || candidate.reversalOfBankFactId === fact.id
  )));
}

function isExplicitlyIneffective(fact) {
  return fact.recordState === "superseded"
    || ["superseded", "reversed", "lineage_reversal", "invalid_bank_lineage"]
      .includes(fact.effectiveState);
}

function resolveEffectiveLineage(identityFacts, allFacts) {
  const canonicalFacts = sortFacts(identityFacts.filter((fact) => (
    fact.effectType === "posting" || fact.effectType === "credit"
  )));
  if (canonicalFacts.length === 0) {
    return Object.freeze({ state: "not_found", fact: null, candidateBankFactIds: Object.freeze([]) });
  }

  const ambiguousIds = new Set();
  for (const fact of canonicalFacts) {
    const successors = replacementSuccessors(fact, allFacts);
    if (successors.length > 1) {
      ambiguousIds.add(fact.id);
      for (const successor of successors) ambiguousIds.add(successor.id);
    }
    for (const successor of successors) {
      if (successor.supersedesBankFactId === fact.id
        && successor.sourceIdentityKey !== fact.sourceIdentityKey) {
        ambiguousIds.add(fact.id);
        ambiguousIds.add(successor.id);
      }
    }
  }

  const activeLeaves = canonicalFacts.filter((fact) => (
    !isExplicitlyIneffective(fact) && replacementSuccessors(fact, allFacts).length === 0
  ));
  if (activeLeaves.length > 1) {
    for (const fact of activeLeaves) ambiguousIds.add(fact.id);
  }
  if (ambiguousIds.size > 0) {
    return Object.freeze({
      state: "ambiguous",
      fact: null,
      candidateBankFactIds: Object.freeze([...ambiguousIds].sort()),
    });
  }
  if (activeLeaves.length === 1) {
    return Object.freeze({
      state: "effective",
      fact: activeLeaves[0],
      candidateBankFactIds: Object.freeze([activeLeaves[0].id]),
    });
  }

  const reversalMarkers = sortFacts(allFacts.filter((fact) => (
    canonicalFacts.some((candidate) => candidate.id === fact.reversalOfBankFactId)
  )));
  return Object.freeze({
    state: reversalMarkers.length > 0 ? "reversed" : "ineffective",
    fact: null,
    candidateBankFactIds: Object.freeze(reversalMarkers.map((fact) => fact.id)),
  });
}

async function sourceIdentity(financialAccountId, sourceRowId) {
  const digest = await sha256(stableStringify({ financialAccountId, sourceRowId }));
  return `bank-statement:${digest.slice("sha256:".length)}`;
}

async function canonicalRowFingerprint(financialAccountId, row) {
  return sha256(stableStringify({
    financialAccountId,
    sourceRowId: row.sourceRowId,
    postingAt: row.postingAt,
    direction: row.direction,
    amountRial: row.amountRial,
    currency: row.currency,
    bankReference: row.bankReference,
    lineageAction: row.lineageAction,
    relatedSourceRowId: row.relatedSourceRowId,
  }));
}

async function deterministicId(prefix, value) {
  const digest = await sha256(value);
  return `${prefix}:${digest.slice("sha256:".length)}`;
}

async function mapBankFact({
  row,
  account,
  artifactHash,
  sourceReference,
  receivedAt,
  parser,
  predecessor,
  reversalOf,
  sourceIdentityKey,
  sourceFingerprint,
  createdBySubjectId,
}) {
  const isCorrection = Boolean(predecessor);
  const bankFactId = await deterministicId("bank-fact", stableStringify({
    sourceIdentityKey,
    sourceFingerprint,
    predecessorId: predecessor?.id || null,
    reversalOfId: reversalOf?.id || null,
  }));
  const effectiveSourceReference = predecessor?.sourceReference || sourceReference;
  const effectiveArtifactHash = predecessor?.sourceArtifactHash || artifactHash;
  const effectiveSourceRowKey = predecessor?.sourceRowKey || row.sourceRowId;
  const idempotencyKey = `bank-ingest:${bankFactId.slice("bank-fact:".length)}`;
  const receiptId = await deterministicId("finance-receipt", idempotencyKey);
  const bankFact = Object.freeze({
    id: bankFactId,
    financialAccountId: account.financialAccountId,
    direction: row.direction,
    effectType: reversalOf ? "reversal" : (predecessor?.effectType || "posting"),
    amountRial: row.amountRial,
    currency: "IRR",
    postingAt: row.postingAt,
    sourceType: "bank_statement",
    sourceReference: effectiveSourceReference,
    sourceArtifactHash: effectiveArtifactHash,
    sourceRowKey: effectiveSourceRowKey,
    sourceRowHash: row.sourceRowHash,
    sourceRowOrdinal: row.sourceRowOrdinal,
    sourceIdentityKey,
    sourceFingerprint,
    parserName: parser.name,
    parserVersion: parser.version,
    privacyClass: account.privacyClass,
    recordState: "active",
    idempotencyReceiptId: receiptId,
    reversalOfBankFactId: reversalOf?.id || null,
    supersedesBankFactId: predecessor?.id || null,
    createdBySubjectId,
    recordedAt: receivedAt,
  });
  const evidenceId = await deterministicId("bank-evidence", stableStringify({
    bankFactId,
    artifactHash,
    sourceRowHash: row.sourceRowHash,
  }));
  return Object.freeze({
    idempotencyReceipt: Object.freeze({
      id: receiptId,
      commandType: "finance.bank_fact.ingest.v2",
      idempotencyKey,
      requestFingerprint: sourceFingerprint,
      state: "pending",
      createdBySubjectId,
    }),
    bankFact,
    evidence: Object.freeze({
      id: evidenceId,
      bankFactId,
      attachmentId: null,
      evidenceType: "bank_statement",
      evidenceReference: `${sourceReference}#row=${encodeURIComponent(row.sourceRowId)}`,
      evidenceHash: artifactHash,
      sensitivity: account.privacyClass,
      sourceRowOrdinal: row.sourceRowOrdinal,
    }),
    correction: isCorrection,
  });
}

export async function ingestBankStatement({
  rawSource,
  sourceReference,
  mediaType = "text/csv",
  receivedAt,
  createdBySubjectId,
  accountMappings,
  existingFacts = [],
  parserAdapters = DEFAULT_ADAPTERS,
}) {
  const sourceRef = requireNonEmptyString(
    sourceReference,
    "SOURCE_REFERENCE_REQUIRED",
    "sourceReference",
    512,
  );
  const actor = requireNonEmptyString(
    createdBySubjectId,
    "CREATED_BY_SUBJECT_REQUIRED",
    "createdBySubjectId",
    256,
  );
  requireOffsetInstant(receivedAt, "RECEIVED_AT_INVALID", "receivedAt");
  const mappings = normalizeAccountMappings(accountMappings);
  const { rawText, rawBytes } = decodeRawSource(rawSource);
  const artifactHash = await sha256(rawBytes);
  const detected = parserAdapters.filter((adapter) => adapter.detect(rawText));
  if (detected.length === 0) {
    rejectImport("FORMAT_UNSUPPORTED", "no deterministic parser recognizes this statement", { artifactHash });
  }
  if (detected.length > 1) {
    rejectImport("PARSER_AMBIGUOUS", "multiple deterministic parsers recognize this statement", {
      artifactHash,
      parsers: detected.map((adapter) => `${adapter.name}@${adapter.version}`),
    });
  }
  const parser = detected[0];
  const parsed = await parser.parse(rawText);
  const accountIdentifierFingerprint = await fingerprintAccountIdentifier(parsed.accountReference);
  const accountResolution = resolveAccount(accountIdentifierFingerprint, mappings);
  const rawArtifact = Object.freeze({
    artifactHash,
    sourceReference: sourceRef,
    evidenceType: "bank_statement_raw_file",
    mediaType,
    byteLength: rawBytes.byteLength,
    receivedAt,
    parserName: parser.name,
    parserVersion: parser.version,
    accountIdentifierFingerprint,
    statementPeriod: parsed.statementPeriod,
    sourceDataRowCount: parsed.rows.length + parsed.issues.length,
  });
  const parserQueue = parsed.issues.map((issue) => Object.freeze({
    ...issue,
    artifactHash,
    financialAccountId: accountResolution.account?.financialAccountId || null,
  }));
  const rowResultsByOrdinal = createSourceRowResultBuilders(parsed, parserQueue);
  if (accountResolution.state !== "resolved") {
    const accountIssue = reviewIssue(
      accountResolution.state === "ambiguous" ? "ACCOUNT_MAPPING_AMBIGUOUS" : "ACCOUNT_MAPPING_MISSING",
      artifactHash,
      { candidateAccountIds: accountResolution.candidateAccountIds },
    );
    return Object.freeze({
      contractVersion: BANK_INGESTION_CONTRACT_VERSION,
      state: "needs_review",
      rawArtifact,
      accountResolution,
      queue: Object.freeze([accountIssue, ...parserQueue]),
      duplicates: Object.freeze([]),
      rowResults: freezeSourceRowResults(rowResultsByOrdinal),
      commands: Object.freeze({
        idempotencyReceipts: Object.freeze([]),
        bankFacts: Object.freeze([]),
        evidence: Object.freeze([]),
      }),
      factCandidates: Object.freeze([]),
      coverageSegment: null,
    });
  }

  const account = accountResolution.account;
  const normalizedExisting = existingFacts
    .map(normalizeExistingFact)
    .filter((fact) => fact.financialAccountId === account.financialAccountId);
  const workingFacts = [...normalizedExisting];
  const queue = [...parserQueue];
  const duplicates = [];
  const mapped = [];

  for (const rowResult of rowResultsByOrdinal.values()) {
    if (rowResult.sourceRowKey) {
      rowResult.sourceIdentityKey = await sourceIdentity(
        account.financialAccountId,
        rowResult.sourceRowKey,
      );
    }
  }

  for (const row of parsed.rows) {
    const rowResult = rowResultsByOrdinal.get(row.sourceRowOrdinal);
    const sourceIdentityKey = await sourceIdentity(account.financialAccountId, row.sourceRowId);
    const sourceFingerprint = await canonicalRowFingerprint(account.financialAccountId, row);
    rowResult.sourceIdentityKey = sourceIdentityKey;
    rowResult.sourceFingerprint = sourceFingerprint;
    const identityMatches = workingFacts.filter((fact) => fact.sourceIdentityKey === sourceIdentityKey);
    const identityResolution = resolveEffectiveLineage(identityMatches, workingFacts);
    if (identityResolution.state === "ambiguous") {
      addSourceRowReview(queue, rowResult, "SOURCE_IDENTITY_AMBIGUOUS", artifactHash, {
        candidateBankFactIds: identityResolution.candidateBankFactIds,
      });
      continue;
    }
    const fingerprintMatches = sortFacts(identityMatches.filter(
      (fact) => fact.sourceFingerprint === sourceFingerprint,
    ));
    if (fingerprintMatches.length > 0) {
      const matchingFact = fingerprintMatches[0];
      const historical = isExplicitlyIneffective(matchingFact)
        || replacementSuccessors(matchingFact, workingFacts).length > 0;
      const duplicateProof = Object.freeze({
        ...sourceRowTrace(rowResult),
        matchedBankFactId: matchingFact.id,
        effectiveBankFactId: identityResolution.state === "effective"
          ? identityResolution.fact.id
          : null,
        existingBankFactId: matchingFact.id,
        matchingBankFactIds: Object.freeze(fingerprintMatches.map((fact) => fact.id)),
        reason: historical
          ? "historical_lineage_replay"
          : (matchingFact.sourceArtifactHash === artifactHash
            ? "exact_file_reimport"
            : "overlapping_statement_row"),
      });
      duplicates.push(duplicateProof);
      rowResult.effectDisposition = "duplicate";
      rowResult.duplicateProof = duplicateProof;
      continue;
    }
    const foreignFingerprintMatches = sortFacts(workingFacts.filter((fact) => (
      fact.sourceFingerprint === sourceFingerprint && fact.sourceIdentityKey !== sourceIdentityKey
    )));
    if (foreignFingerprintMatches.length > 0) {
      addSourceRowReview(queue, rowResult, "SOURCE_FINGERPRINT_CONFLICT", artifactHash, {
        candidateBankFactIds: foreignFingerprintMatches.map((fact) => fact.id),
      });
      continue;
    }

    let predecessor = null;
    if (row.lineageAction === "correction") {
      if (identityMatches.length === 0) {
        addSourceRowReview(queue, rowResult, "CORRECTION_ORIGINAL_NOT_FOUND", artifactHash);
        continue;
      }
      if (identityResolution.state !== "effective") {
        addSourceRowReview(queue, rowResult, "CORRECTION_PREDECESSOR_INCOMPATIBLE", artifactHash, {
          candidateBankFactIds: identityResolution.candidateBankFactIds,
        });
        continue;
      }
      predecessor = identityResolution.fact;
    } else if (identityMatches.length > 0) {
      addSourceRowReview(queue, rowResult, "SOURCE_IDENTITY_CONFLICT", artifactHash, {
        existingBankFactId: identityResolution.fact?.id || null,
        candidateBankFactIds: identityResolution.candidateBankFactIds,
      });
      continue;
    }

    let reversalOf = null;
    if (row.lineageAction === "reversal") {
      const relatedIdentityKey = await sourceIdentity(
        account.financialAccountId,
        row.relatedSourceRowId,
      );
      const related = workingFacts.filter((fact) => fact.sourceIdentityKey === relatedIdentityKey);
      const relatedResolution = resolveEffectiveLineage(related, workingFacts);
      if (relatedResolution.state !== "effective") {
        addSourceRowReview(
          queue,
          rowResult,
          relatedResolution.state === "ambiguous"
            ? "REVERSAL_ORIGINAL_AMBIGUOUS"
            : "REVERSAL_ORIGINAL_NOT_FOUND",
          artifactHash,
          {
            relatedSourceRowKey: row.relatedSourceRowId,
            candidateBankFactIds: relatedResolution.candidateBankFactIds,
          },
        );
        continue;
      }
      reversalOf = relatedResolution.fact;
      if (!(reversalOf.effectType === "posting" || reversalOf.effectType === "credit")
        || reversalOf.amountRial !== row.amountRial
        || reversalOf.direction === row.direction
        || reversalOf.privacyClass !== account.privacyClass) {
        addSourceRowReview(queue, rowResult, "REVERSAL_LINEAGE_INCOMPATIBLE", artifactHash, {
          relatedBankFactId: reversalOf.id,
        });
        continue;
      }
    }

    const financeMapping = await mapBankFact({
      row,
      account,
      artifactHash,
      sourceReference: sourceRef,
      receivedAt,
      parser,
      predecessor,
      reversalOf,
      sourceIdentityKey,
      sourceFingerprint,
      createdBySubjectId: actor,
    });
    rowResult.effectDisposition = "accepted";
    rowResult.bankFactMapping = Object.freeze({
      bankFactId: financeMapping.bankFact.id,
      idempotencyReceiptId: financeMapping.idempotencyReceipt.id,
      evidenceId: financeMapping.evidence.id,
    });
    let counterpartyFinanceAccountId = null;
    if (row.counterpartyAccountReference) {
      const counterpartyFingerprint = await fingerprintAccountIdentifier(row.counterpartyAccountReference);
      const counterpartyResolution = resolveAccount(counterpartyFingerprint, mappings);
      if (counterpartyResolution.state === "resolved") {
        counterpartyFinanceAccountId = counterpartyResolution.account.financialAccountId;
      } else if (counterpartyResolution.state === "ambiguous") {
        addSourceRowReview(queue, rowResult, "COUNTERPARTY_ACCOUNT_AMBIGUOUS", artifactHash, {
          candidateAccountIds: counterpartyResolution.candidateAccountIds,
        });
      } else {
        addSourceRowReview(queue, rowResult, "COUNTERPARTY_ACCOUNT_MAPPING_MISSING", artifactHash, {
          counterpartyIdentifierFingerprint: counterpartyFingerprint,
        });
      }
    }
    const factCandidate = Object.freeze({
      fact: financeMapping.bankFact,
      sourceRowOrdinal: row.sourceRowOrdinal,
      bankReference: row.bankReference || null,
      transferLinkReference: row.transferLinkReference || null,
      counterpartyFinanceAccountId,
    });
    mapped.push(Object.freeze({ ...financeMapping, factCandidate }));
    workingFacts.push(normalizeExistingFact(financeMapping.bankFact));
  }

  const quality = queue.length > 0 ? "review_required" : "parsed";
  const rowResults = freezeSourceRowResults(rowResultsByOrdinal);
  return Object.freeze({
    contractVersion: BANK_INGESTION_CONTRACT_VERSION,
    state: queue.length > 0 ? "needs_review" : "ready",
    rawArtifact,
    accountResolution,
    queue: Object.freeze(queue),
    duplicates: Object.freeze(duplicates),
    rowResults,
    commands: Object.freeze({
      idempotencyReceipts: Object.freeze(mapped.map((item) => item.idempotencyReceipt)),
      bankFacts: Object.freeze(mapped.map((item) => item.bankFact)),
      evidence: Object.freeze(mapped.map((item) => item.evidence)),
    }),
    factCandidates: Object.freeze(mapped.map((item) => item.factCandidate)),
    coverageSegment: Object.freeze({
      financialAccountId: account.financialAccountId,
      artifactHash,
      periodStart: parsed.statementPeriod.start,
      periodEnd: parsed.statementPeriod.end,
      quality,
      sourceRowCount: rowResults.length,
      parsedRowCount: parsed.rows.length,
      queuedRowCount: rowResults.filter((rowResult) => rowResult.reviewDispositions.length > 0).length,
    }),
  });
}

export async function generateInternalTransferCandidates({
  factCandidates,
  createdBySubjectId,
  recordedAt,
}) {
  const actor = requireNonEmptyString(
    createdBySubjectId,
    "CREATED_BY_SUBJECT_REQUIRED",
    "createdBySubjectId",
    256,
  );
  requireOffsetInstant(recordedAt, "RECORDED_AT_INVALID", "recordedAt");
  const candidateByFactId = new Map();
  for (const candidate of Array.isArray(factCandidates) ? factCandidates : []) {
    const fact = normalizeExistingFact(candidate?.fact);
    if (!fact.id || candidateByFactId.has(fact.id)) continue;
    candidateByFactId.set(fact.id, Object.freeze({ candidate, fact }));
  }
  const normalizedCandidates = [...candidateByFactId.values()]
    .sort((left, right) => String(left.fact.id).localeCompare(String(right.fact.id)));
  const allFacts = normalizedCandidates.map((item) => item.fact);
  const byIdentity = indexBy(allFacts, "sourceIdentityKey");
  const effectiveFactIds = new Set();
  const queue = [];
  for (const [sourceIdentityKey, identityFacts] of [...byIdentity.entries()]
    .sort(([left], [right]) => left.localeCompare(right))) {
    const resolution = resolveEffectiveLineage(identityFacts, allFacts);
    if (resolution.state === "effective") {
      effectiveFactIds.add(resolution.fact.id);
    } else if (resolution.state === "ambiguous") {
      queue.push(Object.freeze({
        scope: "internal_transfer",
        disposition: "review_required",
        code: "BANK_FACT_LINEAGE_AMBIGUOUS",
        sourceIdentityKey,
        bankFactIds: resolution.candidateBankFactIds,
      }));
    }
  }
  const facts = normalizedCandidates
    .filter((item) => effectiveFactIds.has(item.fact.id))
    .map((item) => item.candidate)
    .filter((candidate) => candidate.transferLinkReference && candidate.counterpartyFinanceAccountId);
  const outflows = facts.filter((candidate) => candidate.fact.direction === "outflow");
  const inflows = facts.filter((candidate) => candidate.fact.direction === "inflow");
  const possible = [];
  for (const outflow of outflows) {
    for (const inflow of inflows) {
      if (outflow.fact.financialAccountId === inflow.fact.financialAccountId) continue;
      if (outflow.counterpartyFinanceAccountId !== inflow.fact.financialAccountId) continue;
      if (inflow.counterpartyFinanceAccountId !== outflow.fact.financialAccountId) continue;
      if (outflow.fact.amountRial !== inflow.fact.amountRial) continue;
      if (outflow.fact.currency !== inflow.fact.currency) continue;
      if (outflow.fact.privacyClass !== inflow.fact.privacyClass) continue;
      if (outflow.transferLinkReference !== inflow.transferLinkReference) continue;
      possible.push({ outflow, inflow });
    }
  }
  const matchCount = new Map();
  for (const match of possible) {
    for (const id of [match.outflow.fact.id, match.inflow.fact.id]) {
      matchCount.set(id, (matchCount.get(id) || 0) + 1);
    }
  }
  const ambiguousIds = [...matchCount.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id)
    .sort();
  if (ambiguousIds.length > 0) {
    queue.push(Object.freeze({
      scope: "internal_transfer",
      disposition: "review_required",
      code: "INTERNAL_TRANSFER_PAIR_AMBIGUOUS",
      bankFactIds: Object.freeze(ambiguousIds),
    }));
  }

  const mapped = [];
  for (const match of possible) {
    if (matchCount.get(match.outflow.fact.id) !== 1 || matchCount.get(match.inflow.fact.id) !== 1) continue;
    const pairFingerprint = await sha256(stableStringify({
      outflowBankFactId: match.outflow.fact.id,
      inflowBankFactId: match.inflow.fact.id,
      transferLinkReference: match.outflow.transferLinkReference,
    }));
    const pairId = `internal-transfer:${pairFingerprint.slice("sha256:".length)}`;
    const idempotencyKey = `transfer-candidate:${pairFingerprint.slice("sha256:".length)}`;
    const receiptId = await deterministicId("finance-receipt", idempotencyKey);
    mapped.push(Object.freeze({
      idempotencyReceipt: Object.freeze({
        id: receiptId,
        commandType: "finance.internal_transfer.candidate.v2",
        idempotencyKey,
        requestFingerprint: pairFingerprint,
        state: "pending",
        createdBySubjectId: actor,
      }),
      internalTransferPair: Object.freeze({
        id: pairId,
        outflowBankFactId: match.outflow.fact.id,
        inflowBankFactId: match.inflow.fact.id,
        pairState: "candidate",
        feeObligationId: null,
        supersedesTransferPairId: null,
        reversalOfTransferPairId: null,
        revision: 0,
        idempotencyReceiptId: receiptId,
        createdBySubjectId: actor,
        recordedAt,
      }),
    }));
  }
  return Object.freeze({
    contractVersion: BANK_INGESTION_CONTRACT_VERSION,
    state: queue.length > 0 ? "needs_review" : "ready",
    queue: Object.freeze(queue),
    commands: Object.freeze({
      idempotencyReceipts: Object.freeze(mapped.map((item) => item.idempotencyReceipt)),
      internalTransferPairs: Object.freeze(mapped.map((item) => item.internalTransferPair)),
    }),
  });
}
