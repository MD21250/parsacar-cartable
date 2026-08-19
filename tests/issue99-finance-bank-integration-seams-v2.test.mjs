import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
  FinanceBankStatementApplicationError,
} from "../src/application/finance/index.js";
import {
  applyPreparedBankStatementImport,
} from "../src/application/finance/bank-statement-application-service.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const migrationName = "0035_finance_bank_integration_seams_v2.sql";
const actor = "subject-finance-integration-test";
const receivedAt = "2026-08-19T14:30:00+03:30";
const executionContext = Object.freeze({
  actorSubjectId: actor,
  d1BatchStatementLimit: 500,
});

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function stableJson(value) {
  return JSON.stringify(canonicalize(value));
}

function prepareTrustedCommand(database, input) {
  const commandInput = structuredClone(input);
  commandInput.idempotencyKey = digest(`subject:${actor}:${input.idempotencyKey}`);
  commandInput.requestFingerprint = digest(stableJson({
    artifactHash: input.batch.artifactHash,
    mediaType: "text/csv",
    receivedAt: input.batch.receivedAt,
    sourceReference: input.batch.sourceReference,
  }));
  const coverageSnapshot = commandInput.batch.financialAccountId
    ? database.raw.prepare(`SELECT COUNT(*) AS segment_count,COALESCE(MAX(coverage.rowid),0) AS watermark
      FROM finance_bank_coverage_segments_v2 coverage
      JOIN finance_bank_import_batches_v2 batch ON batch.id=coverage.batch_id
      WHERE coverage.financial_account_id=? AND coverage.segment_kind='coverage'
        AND batch.finalization_state='completed'`).get(commandInput.batch.financialAccountId)
    : { segment_count: 0, watermark: 0 };
  commandInput.batch.priorCoverageSegmentCount = coverageSnapshot.segment_count;
  commandInput.batch.priorCoverageWatermark = coverageSnapshot.watermark;
  for (const row of commandInput.rows) {
    row.sourceEffectDisposition ??= row.effectDisposition;
    if (row.accepted) {
      const mapping = {
        bankFactId: row.accepted.bankFact.id,
        idempotencyReceiptId: row.accepted.receipt.id,
        evidenceId: row.accepted.evidence.id,
      };
      row.bankFactMappingJson = stableJson(mapping);
      row.bankFactMappingHash = digest(row.bankFactMappingJson);
    }
    if (row.duplicateProof) {
      row.duplicateProof.proofJson = stableJson(row.duplicateProof.sourceProof);
      row.duplicateProof.proofHash = digest(row.duplicateProof.proofJson);
      delete row.duplicateProof.sourceProof;
    }
  }
  const sourceReviewOrdinals = new Map();
  for (const item of commandInput.reviewItems) {
    const key = item.importRowId || "import";
    item.sourceReviewOrdinal = sourceReviewOrdinals.get(key) || 0;
    sourceReviewOrdinals.set(key, item.sourceReviewOrdinal + 1);
    item.reviewPayloadJson = stableJson({
      scope: item.scope,
      disposition: "review_required",
      code: item.reasonCode,
    });
    item.reviewPayloadHash = digest(item.reviewPayloadJson);
  }
  return commandInput;
}

function applyBankStatementImport(database, input, context = executionContext) {
  return applyPreparedBankStatementImport(
    database,
    prepareTrustedCommand(database, input),
    context,
  );
}

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8")
    .replaceAll("--> statement-breakpoint", ";");
}

function rawDatabase({ through0034 = false } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    if (through0034 && file >= "0035_") continue;
    db.exec(migrationSql(file));
  }
  return db;
}

class D1Statement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }

  bind(...values) {
    return new D1Statement(this.database, this.sql, values);
  }

  first() {
    return this.database.raw.prepare(this.sql).get(...this.values) ?? null;
  }

  all() {
    return { results: this.database.raw.prepare(this.sql).all(...this.values) };
  }

  run() {
    const result = this.database.raw.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes) } };
  }
}

class AtomicD1Database {
  constructor(raw) {
    this.raw = raw;
  }

  prepare(sql) {
    return new D1Statement(this, sql);
  }

  batch(statements) {
    this.raw.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.run());
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }
}

function fullDb() {
  const raw = rawDatabase();
  return { raw, database: new AtomicD1Database(raw) };
}

function digest(seed) {
  return `sha256:${createHash("sha256").update(String(seed)).digest("hex")}`;
}

function receipt(raw, id) {
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?, 'completed',?)`).run(id, `test.${id}`, `idem:${id}`, digest(id), actor);
  return id;
}

function seedAccount(raw, id, privacyClass = "financial") {
  const partyId = `party:${id}`;
  raw.prepare(`INSERT INTO contact_entities
    (id,display_name,entity_group,identity_status,active)
    VALUES (?,?,'طرف حساب مصنوعی','تأییدشده',1)`).run(partyId, partyId);
  const receiptId = receipt(raw, `receipt:${id}`);
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,
     identifier_fingerprint,privacy_class,status,idempotency_receipt_id,source_type,
     source_reference,created_by_subject_id)
    VALUES (?,'bank',?,?,?, ?,?,'active',?,'synthetic','synthetic-account',?)`)
    .run(id, id, partyId, `canonical:${id}`, digest(`account:${id}`), privacyClass, receiptId, actor);
  return id;
}

function acceptedRow({ suffix, accountId, artifactHash, parserName, parserVersion, privacyClass, ordinal = 0 }) {
  const rowHash = digest(`row:${suffix}`);
  const sourceFingerprint = digest(`fingerprint:${suffix}`);
  const factId = `bank-fact:${suffix}`;
  const receiptId = `fact-receipt:${suffix}`;
  return {
    id: `import-row:${suffix}`,
    rowOrdinal: ordinal,
    sourceRowKey: `ROW-${suffix}`,
    sourceRowHash: rowHash,
    sourceIdentityKey: `bank-statement:${suffix}`,
    sourceFingerprint,
    effectDisposition: "accepted",
    effectReasonCode: "BANK_ROW_ACCEPTED",
    reviewState: "not_required",
    accepted: {
      receipt: {
        id: receiptId,
        commandType: "finance.bank_fact.ingest.v2",
        idempotencyKey: `bank-ingest:${suffix}`,
        requestFingerprint: sourceFingerprint,
        state: "pending",
        createdBySubjectId: actor,
      },
      bankFact: {
        id: factId,
        financialAccountId: accountId,
        direction: ordinal % 2 === 0 ? "inflow" : "outflow",
        effectType: "posting",
        amountRial: 1_000_000 + ordinal,
        currency: "IRR",
        postingAt: `2026-07-${String(ordinal + 1).padStart(2, "0")}T10:00:00+03:30`,
        sourceType: "bank_statement",
        sourceReference: `synthetic-storage:${suffix}`,
        sourceArtifactHash: artifactHash,
        sourceRowKey: `ROW-${suffix}`,
        sourceRowHash: rowHash,
        sourceIdentityKey: `bank-statement:${suffix}`,
        sourceFingerprint,
        parserName,
        parserVersion,
        privacyClass,
        recordState: "active",
        idempotencyReceiptId: receiptId,
        reversalOfBankFactId: null,
        supersedesBankFactId: null,
        createdBySubjectId: actor,
        recordedAt: receivedAt,
      },
      evidence: {
        id: `bank-evidence:${suffix}`,
        bankFactId: factId,
        attachmentId: null,
        evidenceType: "bank_statement",
        evidenceReference: `synthetic-storage:${suffix}#row=ROW-${suffix}`,
        evidenceHash: artifactHash,
        sensitivity: privacyClass,
      },
      auditEventId: `bank-audit:${suffix}`,
      auditReasonCode: "BANK_STATEMENT_ROW_ACCEPTED",
    },
  };
}

function command({
  suffix,
  accountId,
  outcome = "accepted",
  rows = null,
  reviewItems = [],
  coverageSegments = null,
  privacyClass = "financial",
  accountResolutionState = "resolved",
  accountIdentifierFingerprint = digest(`account-identifier:${accountId}`),
  parserName = "parsacar.redacted-delimited-statement",
  parserVersion = "1.0.0",
  statementPeriodStart = "2026-07-01",
  statementPeriodEnd = "2026-07-05",
  declaredSourceRowCount = undefined,
  reviewState = reviewItems.length > 0 ? "required" : "not_required",
}) {
  const artifactHash = digest(`artifact:${suffix}`);
  const effectiveRows = rows ?? [acceptedRow({
    suffix,
    accountId,
    artifactHash,
    parserName,
    parserVersion,
    privacyClass,
  })];
  const effectiveCoverage = coverageSegments ?? (["accepted", "review_required", "zero_row", "overlap"].includes(outcome)
    && statementPeriodStart
    ? [{
      id: `coverage:${suffix}`,
      segmentKind: "coverage",
      periodStart: statementPeriodStart,
      periodEnd: statementPeriodEnd,
      quality: outcome === "review_required" ? "review_required" : "parsed",
      reasonCode: outcome === "zero_row" ? "VALID_ZERO_ROW_STATEMENT" : "STATEMENT_PERIOD_PARSED",
    }]
    : []);
  return {
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    commandType: "finance.bank_statement.apply.v2",
    idempotencyKey: `bank-statement-application:${suffix}`,
    requestFingerprint: digest(`request:${suffix}`),
    receiptId: `batch-receipt:${suffix}`,
    batch: {
      id: `bank-import:${suffix}`,
      sourceType: "bank_statement",
      financialAccountId: accountId,
      accountIdentifierFingerprint,
      accountResolutionState,
      artifactHash,
      sourceReference: `synthetic-fixture:${suffix}.csv`,
      parserName,
      parserVersion,
      statementPeriodStart,
      statementPeriodEnd,
      privacyClass,
      attachmentId: null,
      storageReference: `opaque-storage-reference:${suffix}`,
      outcome,
      outcomeReasonCode: `${outcome.toUpperCase()}_IMPORT_OUTCOME`,
      reviewState,
      declaredSourceRowCount: declaredSourceRowCount === undefined
        ? effectiveRows.length
        : declaredSourceRowCount,
      receivedAt,
    },
    rows: effectiveRows,
    reviewItems,
    coverageSegments: effectiveCoverage,
  };
}

function plain(row) {
  return row == null ? row : { ...row };
}

test("0035 is additive, retry-safe, and preserves legacy Finance counts", () => {
  const raw = rawDatabase({ through0034: true });
  raw.prepare(`INSERT INTO financial_entries
    (vehicle_id,entry_type,amount_rial,counterparty,created_by)
    VALUES (NULL,'legacy-test',123456,'legacy party','test')`).run();
  raw.prepare(`INSERT INTO finance_transactions
    (transaction_type,amount_rial,occurred_at,created_by,updated_by)
    VALUES ('پرداخت',654321,'2026-08-19','test','test')`).run();
  const before = {
    entries: raw.prepare("SELECT COUNT(*) c FROM financial_entries").get().c,
    transactions: raw.prepare("SELECT COUNT(*) c FROM finance_transactions").get().c,
  };
  const sql = migrationSql(migrationName);
  raw.exec(sql);
  raw.exec(sql);
  assert.deepEqual({
    entries: raw.prepare("SELECT COUNT(*) c FROM financial_entries").get().c,
    transactions: raw.prepare("SELECT COUNT(*) c FROM finance_transactions").get().c,
  }, before);
  assert.equal(raw.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  raw.close();
});

test("accepted import atomically persists receipt, Bank Fact, evidence, audit, row, batch, and coverage", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-a");
  const input = command({ suffix: "accepted-a", accountId });
  const result = await applyBankStatementImport(database, input);

  assert.equal(result.contractVersion, FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION);
  assert.equal(result.state, "applied");
  assert.equal(result.batchId, "bank-import:accepted-a");
  assert.match(result.resultHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(
    {
      rowCount: result.rowCount,
      acceptedRowCount: result.acceptedRowCount,
      duplicateRowCount: result.duplicateRowCount,
      notProcessedRowCount: result.notProcessedRowCount,
      reviewItemCount: result.reviewItemCount,
      coverageSegmentCount: result.coverageSegmentCount,
      d1StatementCount: result.d1StatementCount,
    },
    {
      rowCount: 1,
      acceptedRowCount: 1,
      duplicateRowCount: 0,
      notProcessedRowCount: 0,
      reviewItemCount: 0,
      coverageSegmentCount: 1,
      d1StatementCount: 11,
    },
  );
  assert.deepEqual(
    plain(raw.prepare(`SELECT outcome,review_state,declared_source_row_count,persisted_row_count,
      accepted_row_count,duplicate_row_count,not_processed_row_count,review_item_count,
      finalization_state,normalized_batch_fingerprint,artifact_hash,parser_name,parser_version,
      financial_account_id,privacy_class,attachment_id,storage_reference,created_by_subject_id
      FROM finance_bank_import_batches_v2 WHERE id=?`).get(input.batch.id)),
    {
      outcome: "accepted",
      review_state: "not_required",
      declared_source_row_count: 1,
      persisted_row_count: 1,
      accepted_row_count: 1,
      duplicate_row_count: 0,
      not_processed_row_count: 0,
      review_item_count: 0,
      finalization_state: "completed",
      normalized_batch_fingerprint: result.resultHash,
      artifact_hash: input.batch.artifactHash,
      parser_name: input.batch.parserName,
      parser_version: input.batch.parserVersion,
      financial_account_id: accountId,
      privacy_class: "financial",
      attachment_id: null,
      storage_reference: "opaque-storage-reference:accepted-a",
      created_by_subject_id: actor,
    },
  );
  assert.deepEqual(
    plain(raw.prepare(`SELECT effect_disposition,review_state,source_row_key,source_row_hash,
      source_identity_key,source_fingerprint,bank_fact_id
      FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(input.batch.id)),
    {
      effect_disposition: "accepted",
      review_state: "not_required",
      source_row_key: "ROW-accepted-a",
      source_row_hash: digest("row:accepted-a"),
      source_identity_key: "bank-statement:accepted-a",
      source_fingerprint: digest("fingerprint:accepted-a"),
      bank_fact_id: "bank-fact:accepted-a",
    },
  );
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_fact_evidence_v2 WHERE bank_fact_id=?")
    .get("bank-fact:accepted-a").c, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_audit_events_v2 WHERE target_kind='bank_fact' AND target_id=?")
    .get("bank-fact:accepted-a").c, 1);
  assert.equal(raw.prepare("SELECT state FROM finance_idempotency_receipts_v2 WHERE id=?")
    .get(input.receiptId).state, "completed");
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_coverage_segments_v2 WHERE batch_id=?")
    .get(input.batch.id).c, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_statement_application_gaps_v2").get().c, 0);
  assert.throws(() => raw.prepare(`UPDATE finance_bank_import_batches_v2
    SET outcome_reason_code='MUTATED' WHERE id=?`).run(input.batch.id),
  /completed bank import batch is immutable/);
  assert.throws(() => raw.prepare(`UPDATE finance_idempotency_receipts_v2
    SET result_hash=? WHERE id=?`).run(digest("mutated"), input.receiptId),
  /completed bank import receipt is immutable/);
  assert.throws(() => raw.prepare(`INSERT INTO finance_bank_import_rows_v2
    (id,batch_id,row_ordinal,source_effect_disposition,effect_disposition,effect_reason_code,review_state)
    VALUES ('late-row',?,1,'not_processed','not_processed','LATE_ROW','not_required')`).run(input.batch.id),
  /bank import row requires pending batch/);
  assert.equal(raw.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  raw.close();
});

test("exact replay returns the completed batch and key reuse with different content conflicts", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-replay");
  const input = command({ suffix: "replay", accountId });
  const applied = await applyBankStatementImport(database, input);
  const replay = await applyBankStatementImport(database, input);
  assert.deepEqual(replay, {
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    state: "replay",
    batchId: input.batch.id,
    resultHash: applied.resultHash,
  });
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_import_batches_v2").get().c, 1);

  await assert.rejects(
    () => applyBankStatementImport(database, {
      ...input,
      batch: { ...input.batch, sourceReference: "synthetic-fixture:changed.csv" },
    }),
    (error) => error instanceof FinanceBankStatementApplicationError
      && error.code === "IDEMPOTENCY_KEY_REUSED"
      && error.status === 409,
  );
  raw.close();
});

test("batch fingerprint and persisted actor are server-owned normalized values", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-server-owned");
  const input = command({ suffix: "server-owned", accountId });
  input.requestFingerprint = digest("untrusted-client-fingerprint");
  input.batch.createdBySubjectId = "untrusted-web-subject";
  input.rows[0].accepted.receipt.createdBySubjectId = "untrusted-web-subject";
  input.rows[0].accepted.bankFact.createdBySubjectId = "untrusted-web-subject";

  const result = await applyBankStatementImport(database, input);
  assert.notEqual(result.resultHash, input.requestFingerprint);
  assert.deepEqual(
    plain(raw.prepare(`SELECT request_fingerprint,created_by_subject_id
      FROM finance_idempotency_receipts_v2 WHERE id=?`).get(input.receiptId)),
    { request_fingerprint: result.resultHash, created_by_subject_id: actor },
  );
  assert.equal(raw.prepare("SELECT created_by_subject_id FROM finance_bank_import_batches_v2 WHERE id=?")
    .get(input.batch.id).created_by_subject_id, actor);
  assert.equal(raw.prepare("SELECT created_by_subject_id FROM finance_bank_facts_v2 WHERE id=?")
    .get(input.rows[0].accepted.bankFact.id).created_by_subject_id, actor);
  assert.equal(raw.prepare("SELECT actor_subject_id FROM finance_audit_events_v2 WHERE target_id=?")
    .get(input.rows[0].accepted.bankFact.id).actor_subject_id, actor);
  raw.close();
});

test("D1 statement-count preflight fails before the first write", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-preflight");
  const input = command({ suffix: "preflight", accountId });
  const beforeReceipts = raw.prepare("SELECT COUNT(*) c FROM finance_idempotency_receipts_v2").get().c;

  await assert.rejects(
    () => applyBankStatementImport(database, input, {
      actorSubjectId: actor,
      d1BatchStatementLimit: 10,
    }),
    (error) => error instanceof FinanceBankStatementApplicationError
      && error.code === "BANK_IMPORT_D1_BATCH_LIMIT_EXCEEDED"
      && error.status === 413
      && error.details.statementCount === 11,
  );
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_idempotency_receipts_v2").get().c, beforeReceipts);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_import_batches_v2").get().c, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_facts_v2").get().c, 0);
  raw.close();
});

test("service and database finalization both enforce contiguous source ordinals", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-ordinal");
  const invalid = command({ suffix: "ordinal-service", accountId });
  invalid.rows[0].rowOrdinal = 1;
  await assert.rejects(
    () => applyBankStatementImport(database, invalid),
    (error) => error.code === "BANK_IMPORT_ROW_ORDINAL_SEQUENCE_INVALID",
  );

  const receiptId = "batch-receipt:ordinal-database";
  const fingerprint = digest("ordinal-database");
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id,created_at)
    VALUES (?,'finance.bank_statement.apply.v2','ordinal-database',?,'pending',?,?)`)
    .run(receiptId, fingerprint, actor, receivedAt);
  raw.prepare(`INSERT INTO finance_bank_import_batches_v2
    (id,command_receipt_id,normalized_batch_fingerprint,source_type,account_resolution_state,
     artifact_hash,source_reference,privacy_class,storage_reference,outcome,outcome_reason_code,
     review_state,declared_source_row_count,created_by_subject_id,received_at)
    VALUES ('bank-import:ordinal-database',?,?,'bank_statement','unavailable',?,
      'synthetic:ordinal-database','unresolved','opaque:ordinal-database','rejected',
      'ORDINAL_DATABASE_REJECTED','not_required',2,?,?)`)
    .run(receiptId, fingerprint, digest("artifact:ordinal-database"), actor, receivedAt);
  for (const [id, ordinal] of [["row:ordinal-zero", 0], ["row:ordinal-two", 2]]) {
    raw.prepare(`INSERT INTO finance_bank_import_rows_v2
      (id,batch_id,row_ordinal,source_effect_disposition,effect_disposition,effect_reason_code,review_state)
      VALUES (?,'bank-import:ordinal-database',?,'not_processed','not_processed','ROW_NOT_PROCESSED','not_required')`)
      .run(id, ordinal);
  }
  assert.throws(() => raw.prepare(`UPDATE finance_bank_import_batches_v2
    SET persisted_row_count=1,not_processed_row_count=1,finalization_state='completed',completed_at=?
    WHERE id='bank-import:ordinal-database'`).run(receivedAt), /batch counts do not reconcile/);
  assert.throws(() => raw.prepare(`UPDATE finance_bank_import_batches_v2
    SET persisted_row_count=2,not_processed_row_count=2,finalization_state='completed',completed_at=?
    WHERE id='bank-import:ordinal-database'`).run(receivedAt), /row ordinals must be contiguous/);
  assert.throws(() => raw.prepare(`UPDATE finance_idempotency_receipts_v2
    SET state='completed',target_kind='bank_import_batch',target_id='bank-import:ordinal-database',
      target_revision=0,result_hash=?,completed_at=? WHERE id=?`)
    .run(fingerprint, receivedAt, receiptId), /receipt completion requires reconciled batch/);
  assert.deepEqual(
    raw.prepare(`SELECT gap_code FROM finance_bank_statement_application_gaps_v2
      WHERE target_id='bank-import:ordinal-database' ORDER BY gap_code`).all().map((row) => row.gap_code),
    ["batch_count_mismatch", "batch_not_completed", "non_contiguous_row_ordinals", "receipt_not_completed_or_mismatched"],
  );
  raw.close();
});

test("mandatory bank-statement provenance and exact posting precision are frozen before persistence", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-contract");
  const base = command({ suffix: "contract", accountId });
  const badParser = structuredClone(base);
  badParser.batch.parserName = "";
  await assert.rejects(
    () => applyBankStatementImport(database, badParser),
    (error) => error.code === "BANK_IMPORT_PARSER_NAME_INVALID",
  );

  const dateOnlyPosting = structuredClone(base);
  dateOnlyPosting.rows[0].accepted.bankFact.postingAt = "2026-07-01";
  await assert.rejects(
    () => applyBankStatementImport(database, dateOnlyPosting),
    (error) => error.code === "BANK_FACT_POSTING_TIME_INVALID",
  );

  const missingRowHash = structuredClone(base);
  missingRowHash.rows[0].sourceRowHash = null;
  await assert.rejects(
    () => applyBankStatementImport(database, missingRowHash),
    (error) => error.code === "BANK_IMPORT_EFFECT_LINEAGE_REQUIRED",
  );

  const zeroAmount = structuredClone(base);
  zeroAmount.rows[0].accepted.bankFact.amountRial = 0;
  await assert.rejects(
    () => applyBankStatementImport(database, zeroAmount),
    (error) => error.code === "BANK_FACT_AMOUNT_INVALID",
  );

  const inferredPurpose = structuredClone(base);
  inferredPurpose.rows[0].accepted.bankFact.businessPurpose = "must not be inferred";
  await assert.rejects(
    () => applyBankStatementImport(database, inferredPurpose),
    (error) => error.code === "BANK_FACT_INFERENCE_FORBIDDEN",
  );

  const wrongAccount = command({ suffix: "wrong-account", accountId: "not-an-exact-account" });
  await assert.rejects(
    () => applyBankStatementImport(database, wrongAccount),
    (error) => error.code === "FINANCE_BANK_STATEMENT_TRANSACTION_FAILED",
  );
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_import_batches_v2").get().c, 0);

  const directReceipt = receipt(raw, "direct-bank-statement-receipt");
  assert.throws(() => raw.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
     source_reference,source_identity_key,source_fingerprint,privacy_class,idempotency_receipt_id,
     created_by_subject_id)
    VALUES ('invalid-direct-statement',?,'inflow','posting',1,'IRR','2026-07-01','bank_statement',
      'invalid','identity',?,'financial',?,?)`)
    .run(accountId, digest("invalid-direct"), directReceipt, actor),
  /bank statement fact requires immutable artifact hash/);

  assert.throws(() => raw.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
     source_reference,source_artifact_hash,source_row_key,source_row_hash,source_identity_key,
     source_fingerprint,parser_name,parser_version,privacy_class,idempotency_receipt_id,
     created_by_subject_id)
    VALUES ('invalid-zero-statement',?,'inflow','posting',0,'IRR','2026-07-01T10:00:00+03:30',
      'bank_statement','invalid',?,'ROW-ZERO',?,'identity-zero',?,'parser','1.0.0',
      'financial',?,?)`)
    .run(accountId,digest("artifact-zero"),digest("row-zero"),digest("fingerprint-zero"),directReceipt,actor),
  /bank statement fact requires positive integer amount/);
  raw.close();
});

test("zero-row, duplicate, ambiguous, review-required, and overlap outcomes remain explicit", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-outcomes");
  const original = command({ suffix: "outcome-original", accountId });
  await applyBankStatementImport(database, original);

  const zero = command({ suffix: "zero", accountId, outcome: "zero_row", rows: [] });
  await applyBankStatementImport(database, zero);

  const duplicate = command({
    suffix: "duplicate",
    accountId,
    outcome: "duplicate",
    rows: [{
      id: "import-row:duplicate",
      rowOrdinal: 0,
      sourceRowKey: "ROW-outcome-original",
      sourceRowHash: digest("row:outcome-original"),
      sourceIdentityKey: "bank-statement:outcome-original",
      sourceFingerprint: digest("fingerprint:outcome-original"),
      effectDisposition: "duplicate",
      effectReasonCode: "EXACT_FILE_REIMPORT",
      reviewState: "not_required",
      duplicateProof: {
        matchedBankFactId: "bank-fact:outcome-original",
        effectiveBankFactId: "bank-fact:outcome-original",
        sourceProof: {
          matchedBankFactId: "bank-fact:outcome-original",
          effectiveBankFactId: "bank-fact:outcome-original",
          reason: "exact_file_reimport",
        },
      },
    }],
  });
  await applyBankStatementImport(database, duplicate);

  const ambiguous = command({
    suffix: "ambiguous",
    accountId: null,
    outcome: "ambiguous",
    privacyClass: "unresolved",
    accountResolutionState: "ambiguous",
    accountIdentifierFingerprint: digest("ambiguous-account-identifier"),
    rows: [{
      id: "import-row:ambiguous",
      rowOrdinal: 0,
      sourceRowKey: null,
      sourceRowHash: null,
      sourceIdentityKey: null,
      sourceFingerprint: null,
      effectDisposition: "not_processed",
      effectReasonCode: "ACCOUNT_MAPPING_AMBIGUOUS",
      reviewState: "required",
    }],
    reviewItems: [{
      id: "review-item:ambiguous-account",
      itemOrdinal: 0,
      scope: "row",
      importRowId: "import-row:ambiguous",
      reasonCode: "ACCOUNT_MAPPING_AMBIGUOUS",
    }],
  });
  await applyBankStatementImport(database, ambiguous);

  const rejected = command({
    suffix: "rejected",
    accountId: null,
    outcome: "rejected",
    rows: [],
    privacyClass: "unresolved",
    accountResolutionState: "unavailable",
    accountIdentifierFingerprint: null,
    parserName: null,
    parserVersion: null,
    statementPeriodStart: null,
    statementPeriodEnd: null,
    declaredSourceRowCount: null,
    reviewItems: [{
      id: "review-item:pre-parser-rejection",
      itemOrdinal: 0,
      scope: "import",
      importRowId: null,
      reasonCode: "FORMAT_CHANGED_BEFORE_PARSER_SELECTION",
    }],
  });
  await applyBankStatementImport(database, rejected);

  const reviewArtifact = digest("artifact:review");
  const reviewAccepted = acceptedRow({
    suffix: "review-accepted",
    accountId,
    artifactHash: reviewArtifact,
    parserName: "parsacar.redacted-delimited-statement",
    parserVersion: "1.0.0",
    privacyClass: "financial",
    ordinal: 0,
  });
  reviewAccepted.reviewState = "required";
  const review = command({
    suffix: "review",
    accountId,
    outcome: "review_required",
    rows: [
      reviewAccepted,
      {
        id: "import-row:review-required",
        rowOrdinal: 1,
        sourceRowKey: "ROW-REVIEW",
        sourceRowHash: digest("row:review-required"),
        sourceIdentityKey: "bank-statement:review-required",
        sourceFingerprint: digest("fingerprint:review-required"),
        effectDisposition: "not_processed",
        effectReasonCode: "ROW_NOT_PROCESSED",
        reviewState: "required",
      },
    ],
    reviewItems: [
      {
        id: "review-item:accepted-counterparty",
        itemOrdinal: 0,
        scope: "row",
        importRowId: "import-row:review-accepted",
        reasonCode: "COUNTERPARTY_ACCOUNT_MAPPING_MISSING",
      },
      {
        id: "review-item:accepted-secondary",
        itemOrdinal: 1,
        scope: "row",
        importRowId: "import-row:review-accepted",
        reasonCode: "COUNTERPARTY_REFERENCE_AMBIGUOUS",
      },
      {
        id: "review-item:not-processed",
        itemOrdinal: 2,
        scope: "row",
        importRowId: "import-row:review-required",
        reasonCode: "ROW_MALFORMED_OR_AMBIGUOUS",
      },
    ],
  });
  await applyBankStatementImport(database, review);

  const overlapArtifact = digest("artifact:overlap");
  const overlap = command({
    suffix: "overlap",
    accountId,
    outcome: "overlap",
    rows: [
      {
        id: "import-row:overlap-duplicate",
        rowOrdinal: 0,
        sourceRowKey: "ROW-outcome-original",
        sourceRowHash: digest("row:outcome-original"),
        sourceIdentityKey: "bank-statement:outcome-original",
        sourceFingerprint: digest("fingerprint:outcome-original"),
        effectDisposition: "duplicate",
        effectReasonCode: "OVERLAPPING_STATEMENT_ROW",
        reviewState: "not_required",
        duplicateProof: {
          matchedBankFactId: "bank-fact:outcome-original",
          effectiveBankFactId: "bank-fact:outcome-original",
          sourceProof: {
            matchedBankFactId: "bank-fact:outcome-original",
            effectiveBankFactId: "bank-fact:outcome-original",
            reason: "overlapping_statement_row",
          },
        },
      },
      acceptedRow({
        suffix: "overlap-new",
        accountId,
        artifactHash: overlapArtifact,
        parserName: "parsacar.redacted-delimited-statement",
        parserVersion: "1.0.0",
        privacyClass: "financial",
        ordinal: 1,
      }),
    ],
    coverageSegments: [
      {
        id: "coverage:overlap",
        segmentKind: "coverage",
        periodStart: "2026-07-01",
        periodEnd: "2026-07-05",
        quality: "parsed",
        reasonCode: "STATEMENT_PERIOD_PARSED",
      },
      {
        id: "coverage:overlap-window",
        segmentKind: "overlap",
        periodStart: "2026-07-01",
        periodEnd: "2026-07-03",
        quality: "parsed",
        reasonCode: "OVERLAPS_PRIOR_STATEMENT",
      },
      {
        id: "coverage:gap-window",
        segmentKind: "gap",
        periodStart: "2026-06-29",
        periodEnd: "2026-06-30",
        quality: "review_required",
        reasonCode: "EXPECTED_COVERAGE_GAP",
      },
    ],
  });
  await applyBankStatementImport(database, overlap);

  assert.deepEqual(
    raw.prepare(`SELECT outcome,persisted_row_count,accepted_row_count,duplicate_row_count,
      not_processed_row_count,review_item_count FROM finance_bank_import_batches_v2 ORDER BY id`)
      .all().map(plain),
    [
      { outcome: "ambiguous", persisted_row_count: 1, accepted_row_count: 0, duplicate_row_count: 0, not_processed_row_count: 1, review_item_count: 1 },
      { outcome: "duplicate", persisted_row_count: 1, accepted_row_count: 0, duplicate_row_count: 1, not_processed_row_count: 0, review_item_count: 0 },
      { outcome: "accepted", persisted_row_count: 1, accepted_row_count: 1, duplicate_row_count: 0, not_processed_row_count: 0, review_item_count: 0 },
      { outcome: "overlap", persisted_row_count: 2, accepted_row_count: 1, duplicate_row_count: 1, not_processed_row_count: 0, review_item_count: 0 },
      { outcome: "rejected", persisted_row_count: 0, accepted_row_count: 0, duplicate_row_count: 0, not_processed_row_count: 0, review_item_count: 1 },
      { outcome: "review_required", persisted_row_count: 2, accepted_row_count: 1, duplicate_row_count: 0, not_processed_row_count: 1, review_item_count: 3 },
      { outcome: "zero_row", persisted_row_count: 0, accepted_row_count: 0, duplicate_row_count: 0, not_processed_row_count: 0, review_item_count: 0 },
    ],
  );
  assert.deepEqual(
    raw.prepare(`SELECT effect_disposition,review_state FROM finance_bank_import_rows_v2
      WHERE batch_id='bank-import:review' ORDER BY row_ordinal`).all().map(plain),
    [
      { effect_disposition: "accepted", review_state: "required" },
      { effect_disposition: "not_processed", review_state: "required" },
    ],
  );
  assert.deepEqual(
    plain(raw.prepare(`SELECT scope,import_row_id,reason_code
      FROM finance_bank_import_review_items_v2 WHERE batch_id='bank-import:rejected'`).get()),
    {
      scope: "import",
      import_row_id: null,
      reason_code: "FORMAT_CHANGED_BEFORE_PARSER_SELECTION",
    },
  );
  assert.deepEqual(
    raw.prepare(`SELECT import_row_id,reason_code FROM finance_bank_import_review_items_v2
      WHERE batch_id='bank-import:review' ORDER BY item_ordinal`).all().map(plain),
    [
      { import_row_id: "import-row:review-accepted", reason_code: "COUNTERPARTY_ACCOUNT_MAPPING_MISSING" },
      { import_row_id: "import-row:review-accepted", reason_code: "COUNTERPARTY_REFERENCE_AMBIGUOUS" },
      { import_row_id: "import-row:review-required", reason_code: "ROW_MALFORMED_OR_AMBIGUOUS" },
    ],
  );
  assert.deepEqual(
    plain(raw.prepare(`SELECT parser_name,parser_version,statement_period_start,statement_period_end,
      declared_source_row_count FROM finance_bank_import_batches_v2 WHERE id='bank-import:rejected'`).get()),
    {
      parser_name: null,
      parser_version: null,
      statement_period_start: null,
      statement_period_end: null,
      declared_source_row_count: null,
    },
  );
  assert.deepEqual(
    raw.prepare("SELECT segment_kind FROM finance_bank_coverage_segments_v2 WHERE batch_id='bank-import:overlap' ORDER BY segment_kind")
      .all().map((row) => row.segment_kind),
    ["coverage", "gap", "overlap"],
  );
  raw.close();
});

test("canonical Finance failure rolls the entire import application back", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-atomic");
  const existing = command({ suffix: "atomic-existing", accountId });
  await applyBankStatementImport(database, existing);

  const failed = command({ suffix: "atomic-failed", accountId });
  const second = acceptedRow({
    suffix: "atomic-conflict",
    accountId,
    artifactHash: failed.batch.artifactHash,
    parserName: failed.batch.parserName,
    parserVersion: failed.batch.parserVersion,
    privacyClass: "financial",
    ordinal: 1,
  });
  second.sourceIdentityKey = "bank-statement:atomic-existing";
  second.accepted.bankFact.sourceIdentityKey = "bank-statement:atomic-existing";
  failed.rows.push(second);
  failed.batch.declaredSourceRowCount = 2;

  await assert.rejects(
    () => applyBankStatementImport(database, failed),
    (error) => error instanceof FinanceBankStatementApplicationError
      && error.code === "FINANCE_BANK_STATEMENT_TRANSACTION_FAILED",
  );
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_import_batches_v2 WHERE id=?")
    .get(failed.batch.id).c, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_facts_v2 WHERE id='bank-fact:atomic-failed'").get().c, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_idempotency_receipts_v2 WHERE id=?")
    .get(failed.receiptId).c, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_facts_v2 WHERE id='bank-fact:atomic-existing'").get().c, 1);
  raw.close();
});

test("internal-transfer candidate integrity rejects same-account pairing without inventing account ownership policy", () => {
  const { raw } = fullDb();
  const accountA = seedAccount(raw, "finance-account-transfer-a");
  const accountB = seedAccount(raw, "finance-account-transfer-b");
  function fact(id, accountId, direction, amount) {
    const factReceipt = receipt(raw, `receipt:${id}`);
    raw.prepare(`INSERT INTO finance_bank_facts_v2
      (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
       source_reference,source_identity_key,source_fingerprint,privacy_class,idempotency_receipt_id,
       created_by_subject_id)
      VALUES (?,?,?,'posting',?,'IRR','2026-08-19T10:00:00+03:30','synthetic',
        'synthetic-transfer',?,?,'financial',?,?)`)
      .run(id, accountId, direction, amount, `identity:${id}`, digest(`fingerprint:${id}`), factReceipt, actor);
  }
  fact("transfer-out-a", accountA, "outflow", 100_000);
  fact("transfer-in-a", accountA, "inflow", 100_000);
  const sameAccountReceipt = receipt(raw, "receipt:transfer-same-account");
  assert.throws(() => raw.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
    (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,idempotency_receipt_id,created_by_subject_id)
    VALUES ('transfer-same-account','transfer-out-a','transfer-in-a','candidate',?,?)`)
    .run(sameAccountReceipt, actor), /internal transfer requires distinct financial accounts/);

  fact("transfer-in-b", accountB, "inflow", 90_000);
  const reviewReceipt = receipt(raw, "receipt:transfer-review");
  raw.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
    (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,idempotency_receipt_id,created_by_subject_id)
    VALUES ('transfer-review','transfer-out-a','transfer-in-b','needs_review',?,?)`)
    .run(reviewReceipt, actor);
  assert.equal(raw.prepare("SELECT pair_state FROM finance_internal_transfer_pairs_v2 WHERE id='transfer-review'")
    .get().pair_state, "needs_review");
  raw.close();
});

test("migration remains Finance-owned and non-destructive", () => {
  const migration = migrationSql(migrationName);
  for (const table of [
    "finance_bank_import_batches_v2",
    "finance_bank_import_rows_v2",
    "finance_bank_import_review_items_v2",
    "finance_bank_coverage_segments_v2",
  ]) {
    assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS `" + table + "`"));
  }
  assert.doesNotMatch(migration, /\b(?:DROP|TRUNCATE)\b|DELETE\s+FROM|UPDATE\s+(?:finance_transactions|financial_entries|inventory|provider)/i);
  assert.doesNotMatch(migration, /CREATE TABLE[^;]*(?:provider|inventory)/i);
  const raw = rawDatabase();
  const batchColumns = raw.prepare("PRAGMA table_info(finance_bank_import_batches_v2)").all()
    .map((column) => column.name);
  for (const forbidden of ["raw_bytes", "raw_content", "raw_payload", "business_purpose", "party_id", "vehicle_id"]) {
    assert.equal(batchColumns.includes(forbidden), false, `0035 must not add ${forbidden}`);
  }
  const rowColumns = raw.prepare("PRAGMA table_info(finance_bank_import_rows_v2)").all()
    .map((column) => column.name);
  assert.equal(rowColumns.includes("outcome"), false);
  assert.equal(rowColumns.includes("effect_disposition"), true);
  assert.equal(rowColumns.includes("review_state"), true);
  assert.equal(rowColumns.includes("source_fingerprint"), true);
  raw.close();
});
