import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
  FinanceBankStatementApplicationError,
  applyBankStatementImport,
} from "../src/application/finance/index.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const migrationName = "0035_finance_bank_integration_seams_v2.sql";
const actor = "subject-finance-integration-test";
const receivedAt = "2026-08-19T14:30:00+03:30";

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
    outcome: "accepted",
    outcomeReasonCode: "BANK_ROW_ACCEPTED",
    relatedBankFactId: null,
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
  coverageSegments = null,
  privacyClass = "financial",
  accountResolutionState = "resolved",
  accountIdentifierFingerprint = digest(`account-identifier:${accountId}`),
  parserName = "parsacar.redacted-delimited-statement",
  parserVersion = "1.0.0",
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
    ? [{
      id: `coverage:${suffix}`,
      segmentKind: "coverage",
      periodStart: "2026-07-01",
      periodEnd: "2026-07-05",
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
      statementPeriodStart: "2026-07-01",
      statementPeriodEnd: "2026-07-05",
      privacyClass,
      attachmentId: null,
      storageReference: `opaque-storage-reference:${suffix}`,
      outcome,
      outcomeReasonCode: `${outcome.toUpperCase()}_IMPORT_OUTCOME`,
      createdBySubjectId: actor,
      receivedAt,
    },
    rows: effectiveRows,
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

  assert.deepEqual(result, {
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    state: "applied",
    batchId: "bank-import:accepted-a",
    resultHash: digest("request:accepted-a"),
    rowCount: 1,
    acceptedRowCount: 1,
    coverageSegmentCount: 1,
  });
  assert.deepEqual(
    plain(raw.prepare(`SELECT outcome,row_count,accepted_row_count,artifact_hash,parser_name,parser_version,
      financial_account_id,privacy_class,attachment_id,storage_reference
      FROM finance_bank_import_batches_v2 WHERE id=?`).get(input.batch.id)),
    {
      outcome: "accepted",
      row_count: 1,
      accepted_row_count: 1,
      artifact_hash: input.batch.artifactHash,
      parser_name: input.batch.parserName,
      parser_version: input.batch.parserVersion,
      financial_account_id: accountId,
      privacy_class: "financial",
      attachment_id: null,
      storage_reference: "opaque-storage-reference:accepted-a",
    },
  );
  assert.deepEqual(
    plain(raw.prepare(`SELECT outcome,source_row_key,source_row_hash,source_identity_key,bank_fact_id
      FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(input.batch.id)),
    {
      outcome: "accepted",
      source_row_key: "ROW-accepted-a",
      source_row_hash: digest("row:accepted-a"),
      source_identity_key: "bank-statement:accepted-a",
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
  assert.equal(raw.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  raw.close();
});

test("exact replay returns the completed batch and key reuse with different content conflicts", async () => {
  const { raw, database } = fullDb();
  const accountId = seedAccount(raw, "finance-account-replay");
  const input = command({ suffix: "replay", accountId });
  await applyBankStatementImport(database, input);
  const replay = await applyBankStatementImport(database, input);
  assert.deepEqual(replay, {
    contractVersion: FINANCE_BANK_STATEMENT_APPLICATION_CONTRACT_VERSION,
    state: "replay",
    batchId: input.batch.id,
    resultHash: input.requestFingerprint,
  });
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM finance_bank_import_batches_v2").get().c, 1);

  await assert.rejects(
    () => applyBankStatementImport(database, { ...input, requestFingerprint: digest("different-request") }),
    (error) => error instanceof FinanceBankStatementApplicationError
      && error.code === "IDEMPOTENCY_KEY_REUSED"
      && error.status === 409,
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
    (error) => error.code === "BANK_IMPORT_ACCEPTED_LINEAGE_REQUIRED",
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
      outcome: "duplicate",
      outcomeReasonCode: "EXACT_FILE_REIMPORT",
      relatedBankFactId: "bank-fact:outcome-original",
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
      outcome: "ambiguous",
      outcomeReasonCode: "ACCOUNT_MAPPING_AMBIGUOUS",
      relatedBankFactId: null,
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
  });
  await applyBankStatementImport(database, rejected);

  const reviewArtifact = digest("artifact:review");
  const review = command({
    suffix: "review",
    accountId,
    outcome: "review_required",
    rows: [
      acceptedRow({
        suffix: "review-accepted",
        accountId,
        artifactHash: reviewArtifact,
        parserName: "parsacar.redacted-delimited-statement",
        parserVersion: "1.0.0",
        privacyClass: "financial",
        ordinal: 0,
      }),
      {
        id: "import-row:review-required",
        rowOrdinal: 1,
        sourceRowKey: "ROW-REVIEW",
        sourceRowHash: digest("row:review-required"),
        sourceIdentityKey: "bank-statement:review-required",
        outcome: "review_required",
        outcomeReasonCode: "ROW_MALFORMED_OR_AMBIGUOUS",
        relatedBankFactId: null,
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
        outcome: "overlap",
        outcomeReasonCode: "OVERLAPPING_STATEMENT_ROW",
        relatedBankFactId: "bank-fact:outcome-original",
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
    raw.prepare("SELECT outcome,row_count,accepted_row_count FROM finance_bank_import_batches_v2 ORDER BY id")
      .all().map(plain),
    [
      { outcome: "ambiguous", row_count: 1, accepted_row_count: 0 },
      { outcome: "duplicate", row_count: 1, accepted_row_count: 0 },
      { outcome: "accepted", row_count: 1, accepted_row_count: 1 },
      { outcome: "overlap", row_count: 2, accepted_row_count: 1 },
      { outcome: "rejected", row_count: 0, accepted_row_count: 0 },
      { outcome: "review_required", row_count: 2, accepted_row_count: 1 },
      { outcome: "zero_row", row_count: 0, accepted_row_count: 0 },
    ],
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
  raw.close();
});
