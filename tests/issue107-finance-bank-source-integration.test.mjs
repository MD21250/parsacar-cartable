import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  FINANCE_BANK_SECURITY_REQUIREMENTS,
  FinanceBankStatementApplicationError,
  applyBankStatementImport,
} from "../src/application/finance/index.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const fixturePath = path.join(
  import.meta.dirname,
  "fixtures",
  "finance-bank-integration",
  "golden-scenarios.json",
);
const scenarios = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const receivedAt = "2026-08-19T16:00:00+03:30";
const trustedActor = "auth-subject-finance-bank-writer";

function digest(value) {
  return `sha256:${createHash("sha256").update(String(value)).digest("hex")}`;
}

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8")
    .replaceAll("--> statement-breakpoint", ";");
}

function rawDatabase({ through0034 = false } = {}) {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    if (through0034 && file >= "0035_") continue;
    database.exec(migrationSql(file));
  }
  return database;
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

function insertReceipt(raw, id, state = "completed") {
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?,?,?)`).run(
    id,
    `test.${id}`,
    `logical:${id}`,
    digest(id),
    state,
    trustedActor,
  );
  return id;
}

function seedAccount(raw, scenario) {
  const partyId = `party:${scenario.accountId}`;
  raw.prepare(`INSERT INTO contact_entities
    (id,display_name,entity_group,identity_status,active)
    VALUES (?,?,'طرف حساب مصنوعی','تأییدشده',1)`).run(partyId, partyId);
  const receiptId = insertReceipt(raw, `receipt:${scenario.accountId}`);
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,
     identifier_fingerprint,privacy_class,status,idempotency_receipt_id,source_type,
     source_reference,created_by_subject_id)
    VALUES (?,'bank',?,?,?,?,?,'active',?,'synthetic','golden-fixture',?)`).run(
    scenario.accountId,
    scenario.accountId,
    partyId,
    `canonical:${scenario.accountId}`,
    digest(`account:${scenario.accountId}`),
    scenario.privacyClass,
    receiptId,
    trustedActor,
  );
}

function seedBankFact(raw, {
  id,
  accountId,
  sourceIdentityKey,
  sourceFingerprint,
  sourceRowHash,
  amountRial = 1_000,
  direction = "inflow",
  effectType = "posting",
  supersedesBankFactId = null,
  reversalOfBankFactId = null,
  privacyClass = "financial",
}) {
  const receiptId = insertReceipt(raw, `receipt:${id}`);
  const lineageSourceReference = `golden-lineage:${sourceIdentityKey}`;
  const lineageArtifactHash = digest(`artifact:${sourceIdentityKey}`);
  raw.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,
     source_type,source_reference,source_artifact_hash,source_row_key,source_row_hash,
     source_identity_key,source_fingerprint,parser_name,parser_version,privacy_class,
     record_state,idempotency_receipt_id,reversal_of_bank_fact_id,supersedes_bank_fact_id,
     created_by_subject_id,recorded_at)
    VALUES (?,?,?,?,?,'IRR','2026-07-10T10:00:00+03:30','bank_statement',?,?,?,?,?,?,
      'golden.parser','1.0.0',?,'active',?,?,?,?,?)`).run(
    id,
    accountId,
    direction,
    effectType,
    amountRial,
    lineageSourceReference,
    lineageArtifactHash,
    "LINEAGE-001",
    sourceRowHash,
    sourceIdentityKey,
    sourceFingerprint,
    privacyClass,
    receiptId,
    reversalOfBankFactId,
    supersedesBankFactId,
    trustedActor,
    receivedAt,
  );
}

function seedPriorCoverage(raw, scenario, periods) {
  periods.forEach(([periodStart, periodEnd], index) => {
    const snapshot = raw.prepare(`SELECT COUNT(*) AS segment_count,
        COALESCE(MAX(coverage.rowid),0) AS watermark
      FROM finance_bank_coverage_segments_v2 coverage
      JOIN finance_bank_import_batches_v2 batch ON batch.id=coverage.batch_id
      WHERE coverage.financial_account_id=? AND coverage.segment_kind='coverage'
        AND batch.finalization_state='completed'`).get(scenario.accountId);
    const receiptId = `prior-coverage-receipt:${scenario.id}:${index}`;
    const batchId = `prior-coverage-batch:${scenario.id}:${index}`;
    const fingerprint = digest(`prior-coverage:${scenario.id}:${index}`);
    raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
      (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id,created_at)
      VALUES (?,'test.prior-coverage',?,?,'pending',?,?)`).run(
      receiptId,
      `prior-coverage:${scenario.id}:${index}`,
      fingerprint,
      trustedActor,
      receivedAt,
    );
    raw.prepare(`INSERT INTO finance_bank_import_batches_v2
      (id,command_receipt_id,normalized_batch_fingerprint,source_type,financial_account_id,
       account_identifier_fingerprint,account_resolution_state,artifact_hash,source_reference,
       parser_name,parser_version,statement_period_start,statement_period_end,privacy_class,
       storage_reference,outcome,outcome_reason_code,review_state,declared_source_row_count,
       prior_coverage_segment_count,prior_coverage_watermark,created_by_subject_id,received_at)
      VALUES (?,?,?,'bank_statement',?,?,'resolved',?,?,'golden.parser','1.0.0',?,?,?,?,'zero_row',
        'PRIOR_ZERO_ROW','not_required',0,?,?,?,?)`).run(
      batchId,
      receiptId,
      fingerprint,
      scenario.accountId,
      digest(`account:${scenario.accountId}`),
      digest(`prior-artifact:${scenario.id}:${index}`),
      `prior:${scenario.id}:${index}`,
      periodStart,
      periodEnd,
      scenario.privacyClass,
      `opaque-prior:${scenario.id}:${index}`,
      snapshot.segment_count,
      snapshot.watermark,
      trustedActor,
      receivedAt,
    );
    raw.prepare(`INSERT INTO finance_bank_coverage_segments_v2
      (id,batch_id,financial_account_id,segment_kind,period_start,period_end,quality,reason_code)
      VALUES (?,?,?,'coverage',?,?,'parsed','PRIOR_STATEMENT_PERIOD_PARSED')`).run(
      `prior-coverage:${scenario.id}:${index}`,
      batchId,
      scenario.accountId,
      periodStart,
      periodEnd,
    );
    raw.prepare(`UPDATE finance_bank_import_batches_v2
      SET finalization_state='completed',completed_at=? WHERE id=?`).run(receivedAt, batchId);
    raw.prepare(`UPDATE finance_idempotency_receipts_v2
      SET state='completed',target_kind='bank_import_batch',target_id=?,target_revision=0,
        result_hash=?,completed_at=? WHERE id=?`).run(
      batchId,
      fingerprint,
      receivedAt,
      receiptId,
    );
  });
}

function scenarioDatabase(scenario) {
  const raw = rawDatabase({ through0034: true });
  seedAccount(raw, scenario);
  const lineageIdentity = "bank-statement:golden-lineage-001";
  const replayRowHash = digest(`${scenario.rawSource}:row:0`);
  if (scenario.kind === "historical_replay") {
    seedBankFact(raw, {
      id: "bank-fact:BANK-001:A",
      accountId: scenario.accountId,
      sourceIdentityKey: lineageIdentity,
      sourceFingerprint: digest("BANK-001:fingerprint:A"),
      sourceRowHash: replayRowHash,
    });
    seedBankFact(raw, {
      id: "bank-fact:BANK-001:B",
      accountId: scenario.accountId,
      sourceIdentityKey: lineageIdentity,
      sourceFingerprint: digest("BANK-001:fingerprint:B"),
      sourceRowHash: digest("BANK-001:row:B"),
      amountRial: 1_100,
      supersedesBankFactId: "bank-fact:BANK-001:A",
    });
    seedBankFact(raw, {
      id: "bank-fact:BANK-001:C",
      accountId: scenario.accountId,
      sourceIdentityKey: lineageIdentity,
      sourceFingerprint: digest("BANK-001:fingerprint:C"),
      sourceRowHash: digest("BANK-001:row:C"),
      amountRial: 1_200,
      supersedesBankFactId: "bank-fact:BANK-001:B",
    });
  }
  if (scenario.kind === "identity_ambiguity") {
    seedBankFact(raw, {
      id: "bank-fact:BANK-002:A",
      accountId: scenario.accountId,
      sourceIdentityKey: lineageIdentity,
      sourceFingerprint: digest("BANK-002:fingerprint:A"),
      sourceRowHash: replayRowHash,
    });
    raw.exec("DROP TRIGGER finance_bank_facts_v2_source_identity_insert_guard");
    seedBankFact(raw, {
      id: "bank-fact:BANK-002:B",
      accountId: scenario.accountId,
      sourceIdentityKey: lineageIdentity,
      sourceFingerprint: digest("BANK-002:fingerprint:B"),
      sourceRowHash: digest("BANK-002:row:B"),
      amountRial: 1_001,
    });
    raw.exec(migrationSql("0034_finance_core_v2_foundation.sql"));
  }
  raw.exec(migrationSql("0035_finance_bank_integration_seams_v2.sql"));
  if (scenario.priorCoverage) seedPriorCoverage(raw, scenario, scenario.priorCoverage);
  return { raw, database: new AtomicD1Database(raw) };
}

function acceptedMapping(scenario, options, index, account) {
  const sourceRowKey = options.sourceRowKey || `${scenario.id}-ROW-${index}`;
  const sourceRowHash = options.sourceRowHash || digest(`${options.rawSource}:row:${index}`);
  const sourceIdentityKey = options.sourceIdentityKey || `bank-statement:${scenario.id.toLowerCase()}:${index}`;
  const sourceFingerprint = options.sourceFingerprint || digest(`${scenario.id}:fingerprint:${index}`);
  const factId = `bank-fact:${scenario.id}:${index}`;
  const receiptId = `bank-fact-receipt:${scenario.id}:${index}`;
  const evidenceId = `bank-evidence:${scenario.id}:${index}`;
  const fact = Object.freeze({
    id: factId,
    financialAccountId: account.financialAccountId,
    direction: index % 2 === 0 ? "inflow" : "outflow",
    effectType: "posting",
    amountRial: 10_000 + index,
    currency: "IRR",
    postingAt: `${scenario.periodStart}T10:${String(index).padStart(2, "0")}:00+03:30`,
    sourceType: "bank_statement",
    sourceReference: `golden:${scenario.id}`,
    sourceArtifactHash: options.artifactHash,
    sourceRowKey,
    sourceRowHash,
    sourceRowOrdinal: index,
    sourceIdentityKey,
    sourceFingerprint,
    parserName: "golden.parser",
    parserVersion: "1.0.0",
    privacyClass: account.privacyClass,
    recordState: "active",
    idempotencyReceiptId: receiptId,
    reversalOfBankFactId: null,
    supersedesBankFactId: null,
    createdBySubjectId: options.createdBySubjectId,
    recordedAt: receivedAt,
  });
  return Object.freeze({
    trace: Object.freeze({
      sourceRowOrdinal: index,
      lineNumber: index + 2,
      sourceRowKey,
      sourceRowHash,
      sourceIdentityKey,
      sourceFingerprint,
    }),
    receipt: Object.freeze({
      id: receiptId,
      commandType: "finance.bank_fact.ingest.v2",
      idempotencyKey: `bank-ingest:${scenario.id}:${index}`,
      requestFingerprint: sourceFingerprint,
      state: "pending",
      createdBySubjectId: options.createdBySubjectId,
    }),
    fact,
    evidence: Object.freeze({
      id: evidenceId,
      bankFactId: factId,
      attachmentId: null,
      evidenceType: "bank_statement",
      evidenceReference: `golden:${scenario.id}#row=${sourceRowKey}`,
      evidenceHash: options.artifactHash,
      sensitivity: account.privacyClass,
    }),
    mapping: Object.freeze({
      bankFactId: factId,
      idempotencyReceiptId: receiptId,
      evidenceId,
    }),
  });
}

function buildBankResult(scenario, input) {
  if (scenario.kind === "pre_parser_rejection") {
    const error = new Error("unsupported golden format");
    error.code = "FORMAT_UNSUPPORTED";
    error.disposition = "reject_import";
    error.details = { artifactHash: digest(input.rawSource) };
    throw error;
  }
  const account = input.accountMappings.find((mapping) => mapping.financialAccountId === scenario.accountId);
  assert.ok(account, `${scenario.id} must receive its Finance-owned account mapping`);
  const artifactHash = digest(input.rawSource);
  const rowCount = scenario.rowCount || 1;
  const rows = [];
  const queue = [];
  const receipts = [];
  const facts = [];
  const evidence = [];
  for (let index = 0; index < rowCount; index += 1) {
    if (scenario.kind === "historical_replay") {
      const trace = {
        sourceRowOrdinal: 0,
        lineNumber: 2,
        sourceRowKey: "LINEAGE-001",
        sourceRowHash: digest(`${scenario.rawSource}:row:0`),
        sourceIdentityKey: "bank-statement:golden-lineage-001",
        sourceFingerprint: digest("BANK-001:fingerprint:A"),
      };
      const proof = Object.freeze({
        ...trace,
        matchedBankFactId: "bank-fact:BANK-001:A",
        effectiveBankFactId: "bank-fact:BANK-001:C",
        existingBankFactId: "bank-fact:BANK-001:A",
        matchingBankFactIds: Object.freeze(["bank-fact:BANK-001:A"]),
        reason: "historical_lineage_replay",
      });
      rows.push(Object.freeze({
        ...trace,
        effectDisposition: "duplicate",
        reviewDispositions: Object.freeze([]),
        duplicateProof: proof,
        bankFactMapping: null,
      }));
      break;
    }
    if (scenario.kind === "identity_ambiguity") {
      const trace = {
        sourceRowOrdinal: 0,
        lineNumber: 2,
        sourceRowKey: "LINEAGE-001",
        sourceRowHash: digest(`${scenario.rawSource}:row:0`),
        sourceIdentityKey: "bank-statement:golden-lineage-001",
        sourceFingerprint: digest("BANK-002:fingerprint:current"),
      };
      const review = Object.freeze({
        scope: "row",
        disposition: "review_required",
        code: "SOURCE_IDENTITY_AMBIGUOUS",
        artifactHash,
        ...trace,
        candidateBankFactIds: Object.freeze(["bank-fact:BANK-002:A", "bank-fact:BANK-002:B"]),
      });
      queue.push(review);
      rows.push(Object.freeze({
        ...trace,
        effectDisposition: "review_required",
        reviewDispositions: Object.freeze([review]),
        duplicateProof: null,
        bankFactMapping: null,
      }));
      break;
    }
    if (scenario.kind === "not_processed") {
      const trace = {
        sourceRowOrdinal: 0,
        lineNumber: 2,
        sourceRowKey: "MALFORMED-001",
        sourceRowHash: digest(`${scenario.rawSource}:row:0`),
        sourceIdentityKey: "bank-statement:bank-006:0",
        sourceFingerprint: null,
      };
      const review = Object.freeze({
        scope: "row",
        disposition: "review_required",
        code: "ROW_MALFORMED_OR_AMBIGUOUS",
        artifactHash,
        ...trace,
        violations: Object.freeze(["direction"]),
      });
      queue.push(review);
      rows.push(Object.freeze({
        ...trace,
        effectDisposition: "review_required",
        reviewDispositions: Object.freeze([review]),
        duplicateProof: null,
        bankFactMapping: null,
      }));
      break;
    }
    const mapped = acceptedMapping(scenario, {
      rawSource: input.rawSource,
      artifactHash,
      createdBySubjectId: input.createdBySubjectId,
    }, index, account);
    const reviewDispositions = [];
    if (scenario.kind === "accepted_counterparty_review") {
      const review = Object.freeze({
        scope: "row",
        disposition: "review_required",
        code: "COUNTERPARTY_ACCOUNT_MAPPING_MISSING",
        artifactHash,
        ...mapped.trace,
        counterpartyIdentifierFingerprint: digest("BANK-003:counterparty"),
      });
      queue.push(review);
      reviewDispositions.push(review);
    }
    rows.push(Object.freeze({
      ...mapped.trace,
      effectDisposition: "accepted",
      reviewDispositions: Object.freeze(reviewDispositions),
      duplicateProof: null,
      bankFactMapping: mapped.mapping,
    }));
    receipts.push(mapped.receipt);
    facts.push(mapped.fact);
    evidence.push(mapped.evidence);
  }
  return Object.freeze({
    contractVersion: "bank-ingestion.v2.slice-1",
    state: queue.length > 0 ? "needs_review" : "ready",
    rawArtifact: Object.freeze({
      artifactHash,
      sourceReference: input.sourceReference,
      evidenceType: "bank_statement_raw_file",
      mediaType: input.mediaType,
      byteLength: Buffer.byteLength(input.rawSource),
      receivedAt: input.receivedAt,
      parserName: "golden.parser",
      parserVersion: "1.0.0",
      accountIdentifierFingerprint: digest(`account:${scenario.accountId}`),
      statementPeriod: Object.freeze({
        start: scenario.periodStart,
        end: scenario.periodEnd,
      }),
      sourceDataRowCount: rows.length,
    }),
    accountResolution: Object.freeze({ state: "resolved", account }),
    queue: Object.freeze(queue),
    duplicates: Object.freeze(rows.map((row) => row.duplicateProof).filter(Boolean)),
    rowResults: Object.freeze(rows),
    commands: Object.freeze({
      idempotencyReceipts: Object.freeze(receipts),
      bankFacts: Object.freeze(facts),
      evidence: Object.freeze(evidence),
    }),
    factCandidates: Object.freeze(facts.map((fact) => Object.freeze({ fact }))),
    coverageSegment: Object.freeze({
      financialAccountId: scenario.accountId,
      artifactHash,
      periodStart: scenario.periodStart,
      periodEnd: scenario.periodEnd,
      quality: queue.length > 0 ? "review_required" : "parsed",
      sourceRowCount: rows.length,
      parsedRowCount: facts.length,
      queuedRowCount: queue.length,
    }),
  });
}

function dependenciesFor(scenario, options = {}) {
  const calls = { authentication: [], authorization: [], ingestion: [], artifact: [] };
  const actor = options.actor || trustedActor;
  const dependencies = {
    d1BatchStatementLimit: options.d1BatchStatementLimit || 500,
    securityBoundary: {
      authenticate(input) {
        calls.authentication.push(input);
        return { authSubjectId: actor };
      },
      authorize(input) {
        calls.authorization.push(input);
        return { authorized: true, authSubjectId: actor };
      },
    },
    sourceArtifactResolver: {
      resolve(input) {
        calls.artifact.push(input);
        return {
          artifactHash: input.artifactHash,
          attachmentId: null,
          storageReference: `opaque-test-reference:${scenario.id}:${input.artifactHash}`,
        };
      },
    },
    bankIngestion(input) {
      calls.ingestion.push(input);
      return buildBankResult(scenario, input);
    },
  };
  return { dependencies, calls };
}

function requestFor(scenario, overrides = {}) {
  return {
    rawSource: scenario.rawSource,
    sourceReference: `golden-fixture:${scenario.id}`,
    mediaType: "text/plain",
    receivedAt,
    logicalIdempotencyKey: `logical:${scenario.id}`,
    requestFingerprint: digest(`untrusted-diagnostic:${scenario.id}`),
    securityContext: Object.freeze({ opaqueSession: `security-context:${scenario.id}` }),
    ...overrides,
  };
}

function importCounts(raw) {
  return {
    batches: raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_batches_v2").get().count,
    rows: raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_rows_v2").get().count,
    facts: raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count,
  };
}

assert.deepEqual(scenarios.map((scenario) => scenario.id), [
  "BANK-001",
  "BANK-002",
  "BANK-003",
  "BANK-004",
  "BANK-005",
  "BANK-006",
  "BANK-007",
  "BANK-008",
  "BANK-009",
  "BANK-010",
]);

for (const scenario of scenarios) {
  test(`${scenario.id}: ${scenario.description}`, async () => {
    const { raw, database } = scenarioDatabase(scenario);
    const { dependencies, calls } = dependenciesFor(scenario, {
      d1BatchStatementLimit: scenario.kind === "oversized" ? 25 : 500,
    });
    const before = importCounts(raw);

    if (scenario.kind === "oversized") {
      await assert.rejects(
        () => applyBankStatementImport(database, requestFor(scenario), dependencies),
        (error) => error instanceof FinanceBankStatementApplicationError
          && error.code === "BANK_IMPORT_D1_BATCH_LIMIT_EXCEEDED"
          && error.status === 413,
      );
      assert.deepEqual(importCounts(raw), before);
      assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2 WHERE command_type=?")
        .get("finance.bank_statement.import.v2").count, 0);
      raw.close();
      return;
    }

    const result = await applyBankStatementImport(database, requestFor(scenario), dependencies);
    assert.equal(result.state, "applied");
    assert.equal(result.internalTransferCandidates.persisted, false);
    assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_internal_transfer_pairs_v2").get().count, 0);
    assert.equal(calls.authentication.length, 1);
    assert.equal(calls.authorization.length, 2);
    assert.equal(calls.ingestion[0]?.createdBySubjectId, trustedActor);
    assert.equal(Object.hasOwn(calls.ingestion[0] || {}, "privacyClass"), false);
    assert.equal(calls.ingestion.at(-1)?.existingFacts.length, scenario.kind === "historical_replay"
      ? 3
      : (scenario.kind === "identity_ambiguity" ? 2 : 0));
    assert.deepEqual(calls.authorization[0].requiredCapabilities, ["finance.bank_statement.import"]);
    assert.deepEqual(
      calls.authorization.at(-1).requiredCapabilities,
      scenario.privacyClass === "manager_private" || scenario.kind === "pre_parser_rejection"
        ? ["finance.bank_statement.import", "manager_private.mutate"]
        : ["finance.bank_statement.import"],
    );
    assert.equal(JSON.stringify(calls.authorization).includes("finance.write"), false);
    assert.equal(JSON.stringify(calls.authorization).includes("manager_private.bank_statement.import"), false);

    if (scenario.kind === "historical_replay") {
      assert.deepEqual({ ...raw.prepare(`SELECT source_effect_disposition,effect_disposition,
          matched_bank_fact_id,effective_bank_fact_id
        FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(result.batchId) }, {
        source_effect_disposition: "duplicate",
        effect_disposition: "duplicate",
        matched_bank_fact_id: "bank-fact:BANK-001:A",
        effective_bank_fact_id: "bank-fact:BANK-001:C",
      });
    }
    if (scenario.kind === "identity_ambiguity") {
      assert.deepEqual({ ...raw.prepare(`SELECT source_effect_disposition,effect_disposition,review_state
        FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(result.batchId) }, {
        source_effect_disposition: "review_required",
        effect_disposition: "not_processed",
        review_state: "required",
      });
    }
    if (scenario.kind === "accepted_counterparty_review") {
      assert.deepEqual({ ...raw.prepare(`SELECT effect_disposition,review_state,bank_fact_id,
          bank_fact_receipt_id,bank_fact_evidence_id
        FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(result.batchId) }, {
        effect_disposition: "accepted",
        review_state: "required",
        bank_fact_id: "bank-fact:BANK-003:0",
        bank_fact_receipt_id: "bank-fact-receipt:BANK-003:0",
        bank_fact_evidence_id: "bank-evidence:BANK-003:0",
      });
      assert.equal(raw.prepare("SELECT created_by_subject_id FROM finance_bank_facts_v2 WHERE id=?")
        .get("bank-fact:BANK-003:0").created_by_subject_id, trustedActor);
    }
    if (scenario.kind === "overlap") {
      assert.equal(raw.prepare("SELECT outcome FROM finance_bank_import_batches_v2 WHERE id=?")
        .get(result.batchId).outcome, "overlap");
      assert.deepEqual(raw.prepare(`SELECT segment_kind,period_start,period_end
        FROM finance_bank_coverage_segments_v2 WHERE batch_id=? ORDER BY segment_kind,period_start`)
        .all(result.batchId).map((row) => ({ ...row })), [
        { segment_kind: "coverage", period_start: "2026-07-02", period_end: "2026-07-04" },
        { segment_kind: "overlap", period_start: "2026-07-02", period_end: "2026-07-03" },
      ]);
    }
    if (scenario.kind === "pre_parser_rejection") {
      assert.deepEqual({ ...raw.prepare(`SELECT outcome,parser_name,parser_version,statement_period_start,
          statement_period_end,declared_source_row_count,financial_account_id
        FROM finance_bank_import_batches_v2 WHERE id=?`).get(result.batchId) }, {
        outcome: "rejected",
        parser_name: null,
        parser_version: null,
        statement_period_start: null,
        statement_period_end: null,
        declared_source_row_count: null,
        financial_account_id: null,
      });
      assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_rows_v2 WHERE batch_id=?")
        .get(result.batchId).count, 0);
      assert.equal(calls.authorization.at(-1).requiredCapabilities.includes("manager_private.mutate"), true);
    }
    if (scenario.kind === "not_processed") {
      assert.deepEqual({ ...raw.prepare(`SELECT source_effect_disposition,effect_disposition,review_state
        FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(result.batchId) }, {
        source_effect_disposition: "review_required",
        effect_disposition: "not_processed",
        review_state: "required",
      });
    }
    if (scenario.kind === "prior_coverage_gap_overlap") {
      assert.deepEqual(raw.prepare(`SELECT segment_kind,period_start,period_end
        FROM finance_bank_coverage_segments_v2 WHERE batch_id=? ORDER BY segment_kind,period_start`)
        .all(result.batchId).map((row) => ({ ...row })), [
        { segment_kind: "coverage", period_start: "2026-07-02", period_end: "2026-07-04" },
        { segment_kind: "gap", period_start: "2026-07-05", period_end: "2026-07-05" },
        { segment_kind: "overlap", period_start: "2026-07-02", period_end: "2026-07-02" },
      ]);
      assert.equal(raw.prepare(`SELECT COUNT(*) AS count FROM finance_bank_import_review_items_v2
        WHERE batch_id=? AND reason_code='STATEMENT_COVERAGE_GAP'`).get(result.batchId).count, 1);
    }
    if (scenario.kind === "exact_replay") {
      const replay = await applyBankStatementImport(database, requestFor(scenario, {
        requestFingerprint: digest("different-untrusted-diagnostic"),
      }), dependencies);
      assert.equal(replay.state, "replay");
      assert.equal(replay.batchId, result.batchId);
      assert.equal(calls.ingestion.length, 2);
      assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_batches_v2 WHERE id=?")
        .get(result.batchId).count, 1);
    }
    if (scenario.kind === "idempotency_conflict") {
      await assert.rejects(
        () => applyBankStatementImport(database, requestFor(scenario, {
          rawSource: scenario.changedRawSource,
        }), dependencies),
        (error) => error instanceof FinanceBankStatementApplicationError
          && error.code === "IDEMPOTENCY_KEY_REUSED"
          && error.status === 409,
      );
      assert.equal(calls.ingestion.length, 2);
    }

    const sourceRowCount = scenario.kind === "pre_parser_rejection" ? 0 : (scenario.rowCount || 1);
    assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_rows_v2 WHERE batch_id=?")
      .get(result.batchId).count, sourceRowCount);
    assert.match(raw.prepare("SELECT idempotency_key FROM finance_idempotency_receipts_v2 WHERE id=(SELECT command_receipt_id FROM finance_bank_import_batches_v2 WHERE id=?)")
      .get(result.batchId).idempotency_key, /^sha256:[a-f0-9]{64}$/);
    assert.equal(raw.prepare("PRAGMA quick_check").get().quick_check, "ok");
    assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
    raw.close();
  });
}

test("Security subject frames physical idempotency without trusting caller actor or privacy", async () => {
  const scenario = scenarios.find((item) => item.id === "BANK-005");
  const { raw, database } = scenarioDatabase(scenario);
  const first = dependenciesFor(scenario, { actor: "auth-subject-one" });
  const second = dependenciesFor(scenario, { actor: "auth-subject-two" });
  const request = requestFor(scenario, { logicalIdempotencyKey: "shared-logical-key" });
  const firstResult = await applyBankStatementImport(database, request, first.dependencies);
  const secondResult = await applyBankStatementImport(database, request, second.dependencies);
  assert.notEqual(firstResult.batchId, secondResult.batchId);
  assert.deepEqual(raw.prepare(`SELECT DISTINCT created_by_subject_id
    FROM finance_bank_import_batches_v2 ORDER BY created_by_subject_id`).all().map((row) => ({ ...row })), [
    { created_by_subject_id: "auth-subject-one" },
    { created_by_subject_id: "auth-subject-two" },
  ]);
  assert.equal(raw.prepare(`SELECT COUNT(DISTINCT idempotency_key) AS count
    FROM finance_idempotency_receipts_v2 WHERE command_type='finance.bank_statement.import.v2'`).get().count, 2);
  raw.close();
});

test("caller-owned actor, privacy, account mappings, and lineage are rejected before Bank execution", async () => {
  const scenario = scenarios.find((item) => item.id === "BANK-003");
  const { raw, database } = scenarioDatabase(scenario);
  const { dependencies, calls } = dependenciesFor(scenario);
  for (const [field, value] of [
    ["createdBySubjectId", "caller-subject"],
    ["privacyClass", "financial"],
    ["accountMappings", []],
    ["existingFacts", []],
  ]) {
    await assert.rejects(
      () => applyBankStatementImport(database, requestFor(scenario, { [field]: value }), dependencies),
      (error) => error.code === "BANK_SOURCE_CALLER_AUTHORITY_FORBIDDEN",
    );
  }
  assert.equal(calls.ingestion.length, 0);
  raw.close();
});

test("D1 transaction rechecks authoritative lineage after the Finance repository read", async () => {
  const scenario = scenarios.find((item) => item.id === "BANK-004");
  const raceScenario = { ...scenario, id: "BANK-RACE", priorCoverage: undefined };
  const { raw, database } = scenarioDatabase(raceScenario);
  const base = dependenciesFor(raceScenario);
  const originalBoundary = base.dependencies.bankIngestion;
  let ingestionInvocation = 0;
  base.dependencies.bankIngestion = (input) => {
    ingestionInvocation += 1;
    const result = originalBoundary(input);
    if (ingestionInvocation === 2) {
      const fact = result.commands.bankFacts[0];
      seedBankFact(raw, {
        id: "bank-fact:BANK-RACE:concurrent",
        accountId: raceScenario.accountId,
        sourceIdentityKey: fact.sourceIdentityKey,
        sourceFingerprint: digest("BANK-RACE:concurrent-fingerprint"),
        sourceRowHash: digest("BANK-RACE:concurrent-row"),
      });
    }
    return result;
  };
  const beforeBatches = raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_batches_v2").get().count;
  await assert.rejects(
    () => applyBankStatementImport(database, requestFor(raceScenario), base.dependencies),
    (error) => error.code === "FINANCE_BANK_STATEMENT_TRANSACTION_FAILED",
  );
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_batches_v2").get().count, beforeBatches);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2 WHERE id=?")
    .get("bank-fact:BANK-RACE:concurrent").count, 1);
  raw.close();
});

test("duplicate plus ordered review persists one physical source row", async () => {
  const scenario = scenarios.find((item) => item.id === "BANK-001");
  const { raw, database } = scenarioDatabase(scenario);
  const boundary = dependenciesFor(scenario);
  const originalBoundary = boundary.dependencies.bankIngestion;
  boundary.dependencies.bankIngestion = (input) => {
    const result = originalBoundary(input);
    const row = result.rowResults[0];
    const review = Object.freeze({
      scope: "row",
      disposition: "review_required",
      code: "DUPLICATE_COUNTERPARTY_REVIEW",
      artifactHash: result.rawArtifact.artifactHash,
      sourceRowOrdinal: row.sourceRowOrdinal,
      lineNumber: row.lineNumber,
      sourceRowKey: row.sourceRowKey,
      sourceRowHash: row.sourceRowHash,
      sourceIdentityKey: row.sourceIdentityKey,
      sourceFingerprint: row.sourceFingerprint,
    });
    return Object.freeze({
      ...result,
      state: "needs_review",
      queue: Object.freeze([review]),
      rowResults: Object.freeze([Object.freeze({
        ...row,
        reviewDispositions: Object.freeze([review]),
      })]),
      coverageSegment: Object.freeze({ ...result.coverageSegment, quality: "review_required" }),
    });
  };
  const result = await applyBankStatementImport(database, requestFor(scenario, {
    logicalIdempotencyKey: "BANK-001-duplicate-plus-review",
  }), boundary.dependencies);
  assert.deepEqual({ ...raw.prepare(`SELECT effect_disposition,review_state
    FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(result.batchId) }, {
    effect_disposition: "duplicate",
    review_state: "required",
  });
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_rows_v2 WHERE batch_id=?")
    .get(result.batchId).count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_import_review_items_v2 WHERE batch_id=?")
    .get(result.batchId).count, 1);
  raw.close();
});

test("terminal reversed lineage preserves matched fact with nullable effective fact", async () => {
  const base = scenarios.find((item) => item.id === "BANK-001");
  const scenario = {
    ...base,
    id: "BANK-TERMINAL",
    accountId: "finance-account-bank-terminal",
    rawSource: "terminal lineage historical replay source",
  };
  const raw = rawDatabase({ through0034: true });
  seedAccount(raw, scenario);
  const identity = "bank-statement:terminal-original";
  const rowHash = digest(`${scenario.rawSource}:row:0`);
  seedBankFact(raw, {
    id: "bank-fact:terminal:A",
    accountId: scenario.accountId,
    sourceIdentityKey: identity,
    sourceFingerprint: digest("terminal:fingerprint:A"),
    sourceRowHash: rowHash,
  });
  seedBankFact(raw, {
    id: "bank-fact:terminal:R",
    accountId: scenario.accountId,
    sourceIdentityKey: "bank-statement:terminal-reversal",
    sourceFingerprint: digest("terminal:fingerprint:R"),
    sourceRowHash: digest("terminal:row:R"),
    direction: "outflow",
    effectType: "reversal",
    reversalOfBankFactId: "bank-fact:terminal:A",
  });
  raw.exec(migrationSql("0035_finance_bank_integration_seams_v2.sql"));
  const database = new AtomicD1Database(raw);
  const boundary = dependenciesFor(scenario);
  boundary.dependencies.bankIngestion = (input) => {
    boundary.calls.ingestion.push(input);
    const account = input.accountMappings.find((mapping) => mapping.financialAccountId === scenario.accountId);
    const artifactHash = digest(input.rawSource);
    const trace = Object.freeze({
      sourceRowOrdinal: 0,
      lineNumber: 2,
      sourceRowKey: "LINEAGE-001",
      sourceRowHash: rowHash,
      sourceIdentityKey: identity,
      sourceFingerprint: digest("terminal:fingerprint:A"),
    });
    const proof = Object.freeze({
      ...trace,
      matchedBankFactId: "bank-fact:terminal:A",
      effectiveBankFactId: null,
      existingBankFactId: "bank-fact:terminal:A",
      matchingBankFactIds: Object.freeze(["bank-fact:terminal:A"]),
      reason: "historical_lineage_replay",
    });
    return Object.freeze({
      contractVersion: "bank-ingestion.v2.slice-1",
      state: "ready",
      rawArtifact: Object.freeze({
        artifactHash,
        sourceReference: input.sourceReference,
        mediaType: input.mediaType,
        byteLength: Buffer.byteLength(input.rawSource),
        receivedAt: input.receivedAt,
        parserName: "golden.parser",
        parserVersion: "1.0.0",
        accountIdentifierFingerprint: digest(`account:${scenario.accountId}`),
        statementPeriod: Object.freeze({ start: scenario.periodStart, end: scenario.periodEnd }),
        sourceDataRowCount: 1,
      }),
      accountResolution: Object.freeze({ state: "resolved", account }),
      queue: Object.freeze([]),
      duplicates: Object.freeze([proof]),
      rowResults: Object.freeze([Object.freeze({
        ...trace,
        effectDisposition: "duplicate",
        reviewDispositions: Object.freeze([]),
        duplicateProof: proof,
        bankFactMapping: null,
      })]),
      commands: Object.freeze({
        idempotencyReceipts: Object.freeze([]),
        bankFacts: Object.freeze([]),
        evidence: Object.freeze([]),
      }),
      factCandidates: Object.freeze([]),
      coverageSegment: Object.freeze({
        financialAccountId: scenario.accountId,
        artifactHash,
        periodStart: scenario.periodStart,
        periodEnd: scenario.periodEnd,
        quality: "parsed",
        sourceRowCount: 1,
        parsedRowCount: 1,
        queuedRowCount: 0,
      }),
    });
  };
  const result = await applyBankStatementImport(database, requestFor(scenario), boundary.dependencies);
  assert.deepEqual({ ...raw.prepare(`SELECT matched_bank_fact_id,effective_bank_fact_id
    FROM finance_bank_import_rows_v2 WHERE batch_id=?`).get(result.batchId) }, {
    matched_bank_fact_id: "bank-fact:terminal:A",
    effective_bank_fact_id: null,
  });
  raw.close();
});

test("canonical Security requirement names remain exact", () => {
  assert.deepEqual(FINANCE_BANK_SECURITY_REQUIREMENTS, {
    importCapability: "finance.bank_statement.import",
    managerPrivateCapability: "manager_private.mutate",
    resourceKind: "finance_account_lineage",
    idempotencyFramingVersion: "finance-subject-idempotency.v1",
  });
});
