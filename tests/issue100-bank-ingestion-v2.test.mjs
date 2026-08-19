import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  BankIngestionError,
  buildCoverageReport,
  fingerprintAccountIdentifier,
  generateInternalTransferCandidates,
  ingestBankStatement,
} from "../src/platform/finance/bank-ingestion/index.js";

const root = path.resolve(import.meta.dirname, "..");
const fixtureDir = path.join(import.meta.dirname, "fixtures", "bank-ingestion");
const receivedAt = "2026-08-19T12:00:00+03:30";
const createdBySubjectId = "subject-synthetic-finance-tester";

function fixture(name) {
  return fs.readFileSync(path.join(fixtureDir, name));
}

async function mappingDirectory() {
  const accountA = await fingerprintAccountIdentifier({
    type: "synthetic_account",
    value: "SYNTH-A-0001",
  });
  const accountB = await fingerprintAccountIdentifier({
    type: "synthetic_account",
    value: "SYNTH-B-0001",
  });
  return [
    {
      financialAccountId: "finance-account-synthetic-a",
      privacyClass: "financial",
      identifierFingerprints: [accountA],
    },
    {
      financialAccountId: "finance-account-synthetic-b",
      privacyClass: "financial",
      identifierFingerprints: [accountB],
    },
  ];
}

async function ingest(name, options = {}) {
  return ingestBankStatement({
    rawSource: fixture(name),
    sourceReference: `synthetic-fixture:${name}`,
    receivedAt,
    createdBySubjectId,
    accountMappings: options.accountMappings || await mappingDirectory(),
    existingFacts: options.existingFacts || [],
  });
}

function migrationSql(file) {
  return fs.readFileSync(path.join(root, "drizzle", file), "utf8")
    .replaceAll("--> statement-breakpoint", ";");
}

function fullDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(path.join(root, "drizzle")).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    db.exec(migrationSql(file));
  }
  return db;
}

function seedFinanceAccount(db, id) {
  const partyId = `party:${id}`;
  const receiptId = `receipt:${id}`;
  db.prepare(`INSERT INTO contact_entities
    (id,display_name,entity_group,identity_status,active)
    VALUES (?,?,'طرف حساب مصنوعی','تأییدشده',1)`).run(partyId, partyId);
  db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,'test.account',?,?,'completed',?)`)
    .run(receiptId, `idem:${id}`, `sha256:${id}`, createdBySubjectId);
  db.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,identifier_fingerprint,
     privacy_class,status,idempotency_receipt_id,source_type,source_reference,created_by_subject_id)
    VALUES (?,'bank',?,?,?,?,'financial','active',?,'synthetic','synthetic-fixture',?)`)
    .run(id, id, partyId, `canonical:${id}`, `identifier:${id}`, receiptId, createdBySubjectId);
}

function insertReceipt(db, receipt) {
  db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?,?,?)`).run(
    receipt.id,
    receipt.commandType,
    receipt.idempotencyKey,
    receipt.requestFingerprint,
    receipt.state,
    receipt.createdBySubjectId,
  );
}

function insertBankFact(db, fact) {
  db.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,source_reference,
     source_artifact_hash,source_row_key,source_row_hash,source_identity_key,source_fingerprint,parser_name,parser_version,
     privacy_class,record_state,idempotency_receipt_id,reversal_of_bank_fact_id,supersedes_bank_fact_id,
     created_by_subject_id,recorded_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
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
    fact.reversalOfBankFactId,
    fact.supersedesBankFactId,
    fact.createdBySubjectId,
    fact.recordedAt,
  );
}

function insertEvidence(db, evidence) {
  db.prepare(`INSERT INTO finance_bank_fact_evidence_v2
    (id,bank_fact_id,attachment_id,evidence_type,evidence_reference,evidence_hash,sensitivity)
    VALUES (?,?,?,?,?,?,?)`).run(
    evidence.id,
    evidence.bankFactId,
    evidence.attachmentId,
    evidence.evidenceType,
    evidence.evidenceReference,
    evidence.evidenceHash,
    evidence.sensitivity,
  );
}

function persistIngestion(db, result) {
  for (const receipt of result.commands.idempotencyReceipts) insertReceipt(db, receipt);
  for (const fact of result.commands.bankFacts) insertBankFact(db, fact);
  for (const evidence of result.commands.evidence) insertEvidence(db, evidence);
}

function persistTransferCandidates(db, result) {
  for (const receipt of result.commands.idempotencyReceipts) insertReceipt(db, receipt);
  for (const pair of result.commands.internalTransferPairs) {
    db.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
      (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,fee_obligation_id,
       supersedes_transfer_pair_id,reversal_of_transfer_pair_id,revision,idempotency_receipt_id,
       created_by_subject_id,recorded_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      pair.id,
      pair.outflowBankFactId,
      pair.inflowBankFactId,
      pair.pairState,
      pair.feeObligationId,
      pair.supersedesTransferPairId,
      pair.reversalOfTransferPairId,
      pair.revision,
      pair.idempotencyReceiptId,
      pair.createdBySubjectId,
      pair.recordedAt,
    );
  }
}

test("exact-file reimport is idempotent and retains raw evidence metadata", async () => {
  const first = await ingest("statement-a.csv");
  const replay = await ingest("statement-a.csv", { existingFacts: first.commands.bankFacts });

  assert.equal(first.state, "ready");
  assert.equal(first.commands.bankFacts.length, 2);
  assert.match(first.rawArtifact.artifactHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(first.rawArtifact.parserName, "parsacar.redacted-delimited-statement");
  assert.equal(first.rawArtifact.parserVersion, "1.0.0");
  assert.equal(first.commands.evidence.every((item) => item.evidenceHash === first.rawArtifact.artifactHash), true);
  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 2);
  assert.deepEqual(new Set(replay.duplicates.map((item) => item.reason)), new Set(["exact_file_reimport"]));
});

test("overlapping statements dedupe shared identities but retain similar distinct rows", async () => {
  const first = await ingest("statement-a.csv");
  const overlap = await ingest("statement-a-overlap.csv", { existingFacts: first.commands.bankFacts });
  const originalSimilar = first.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-002");
  const distinctSimilar = overlap.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-003");

  assert.equal(overlap.state, "ready");
  assert.deepEqual(overlap.duplicates.map((item) => item.sourceRowKey), ["A-002"]);
  assert.equal(overlap.duplicates[0].reason, "overlapping_statement_row");
  assert.ok(distinctSimilar);
  assert.notEqual(originalSimilar.sourceIdentityKey, distinctSimilar.sourceIdentityKey);
  assert.notEqual(originalSimilar.sourceFingerprint, distinctSimilar.sourceFingerprint);
  assert.equal(originalSimilar.amountRial, distinctSimilar.amountRial);
  assert.equal(originalSimilar.postingAt, distinctSimilar.postingAt);

  const coverage = buildCoverageReport({
    financialAccountId: "finance-account-synthetic-a",
    segments: [first.coverageSegment, overlap.coverageSegment],
    expectedFrom: "2026-07-01",
    expectedThrough: "2026-07-04",
  });
  assert.equal(coverage.status, "complete");
  assert.equal(coverage.overlapCount, 1);
  assert.deepEqual(coverage.gaps, []);
  assert.equal(coverage.stale, false);
});

test("malformed format changes are rejected before any finance command is built", async () => {
  await assert.rejects(
    () => ingest("statement-malformed.csv"),
    (error) => {
      assert.equal(error instanceof BankIngestionError, true);
      assert.equal(error.code, "FORMAT_CHANGED");
      assert.equal(error.disposition, "reject_import");
      return true;
    },
  );
});

test("malformed rows and unknown or ambiguous accounts use explicit review queues", async () => {
  const mappings = await mappingDirectory();
  const raw = fixture("statement-a.csv").toString("utf8").replace(
    ",outflow,900000,",
    ",sideways,900000,",
  );
  const malformedRow = await ingestBankStatement({
    rawSource: raw,
    sourceReference: "synthetic-fixture:row-malformed.csv",
    receivedAt,
    createdBySubjectId,
    accountMappings: mappings,
  });
  assert.equal(malformedRow.state, "needs_review");
  assert.equal(malformedRow.commands.bankFacts.length, 1);
  assert.equal(malformedRow.queue[0].code, "ROW_MALFORMED_OR_AMBIGUOUS");

  const missing = await ingest("statement-a.csv", { accountMappings: [mappings[1]] });
  assert.equal(missing.state, "needs_review");
  assert.equal(missing.queue[0].code, "ACCOUNT_MAPPING_MISSING");
  assert.equal(missing.commands.bankFacts.length, 0);

  const ambiguous = await ingest("statement-a.csv", {
    accountMappings: [
      mappings[0],
      { ...mappings[0], financialAccountId: "finance-account-synthetic-a-shadow" },
    ],
  });
  assert.equal(ambiguous.state, "needs_review");
  assert.equal(ambiguous.queue[0].code, "ACCOUNT_MAPPING_AMBIGUOUS");
  assert.equal(ambiguous.commands.bankFacts.length, 0);
});

test("explicit correction and reversal lineage maps to Finance Core without destructive replacement", async () => {
  const first = await ingest("statement-a.csv");
  const overlap = await ingest("statement-a-overlap.csv", { existingFacts: first.commands.bankFacts });
  const effectiveBeforeLineage = [...first.commands.bankFacts, ...overlap.commands.bankFacts];
  const lineage = await ingest("statement-a-lineage.csv", { existingFacts: effectiveBeforeLineage });
  const correction = lineage.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-003");
  const reversal = lineage.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-REV-001");
  const originalCorrection = overlap.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-003");
  const originalReversal = first.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-001");

  assert.equal(lineage.state, "ready");
  assert.equal(correction.supersedesBankFactId, originalCorrection.id);
  assert.equal(correction.sourceIdentityKey, originalCorrection.sourceIdentityKey);
  assert.equal(correction.sourceReference, originalCorrection.sourceReference);
  assert.equal(correction.sourceArtifactHash, originalCorrection.sourceArtifactHash);
  assert.notEqual(correction.sourceRowHash, originalCorrection.sourceRowHash);
  assert.equal(correction.amountRial, 800000);
  assert.equal(reversal.effectType, "reversal");
  assert.equal(reversal.reversalOfBankFactId, originalReversal.id);
  assert.equal(reversal.direction, "outflow");
  assert.equal(reversal.amountRial, originalReversal.amountRial);
  assert.equal(lineage.commands.evidence.find((item) => item.bankFactId === correction.id).evidenceHash,
    lineage.rawArtifact.artifactHash);

  const db = fullDb();
  seedFinanceAccount(db, "finance-account-synthetic-a");
  persistIngestion(db, first);
  persistIngestion(db, overlap);
  persistIngestion(db, lineage);
  db.prepare("UPDATE finance_bank_facts_v2 SET record_state='superseded',revision=1 WHERE id=?")
    .run(originalCorrection.id);
  assert.deepEqual(
    db.prepare(`SELECT id,effective_state FROM finance_bank_fact_effective_states_v2
      WHERE id IN (?,?) ORDER BY id`).all(originalCorrection.id, correction.id).map((row) => ({ ...row })),
    [
      { id: correction.id, effective_state: "active" },
      { id: originalCorrection.id, effective_state: "superseded" },
    ].sort((left, right) => left.id.localeCompare(right.id)),
  );
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("coverage contracts expose gaps and qualify incomplete totals", async () => {
  const first = await ingest("statement-a.csv");
  const coverage = buildCoverageReport({
    financialAccountId: "finance-account-synthetic-a",
    segments: [first.coverageSegment],
    expectedFrom: "2026-07-01",
    expectedThrough: "2026-07-05",
  });
  assert.equal(coverage.status, "qualified");
  assert.equal(coverage.qualifier, "incomplete_or_review_required_statement_coverage");
  assert.equal(coverage.coveredThrough, "2026-07-03");
  assert.equal(coverage.stale, true);
  assert.deepEqual(coverage.gaps, [{ from: "2026-07-04", through: "2026-07-05" }]);
});

test("internal-transfer generation creates candidates only from explicit mutual account evidence", async () => {
  const outflow = await ingest("transfer-out-a.csv");
  const inflow = await ingest("transfer-in-b.csv");
  const transfer = await generateInternalTransferCandidates({
    factCandidates: [...outflow.factCandidates, ...inflow.factCandidates],
    createdBySubjectId,
    recordedAt: receivedAt,
  });

  assert.equal(transfer.state, "ready");
  assert.equal(transfer.commands.internalTransferPairs.length, 1);
  const pair = transfer.commands.internalTransferPairs[0];
  assert.equal(pair.pairState, "candidate");
  assert.equal(pair.feeObligationId, null);
  for (const forbidden of [
    "businessPurpose",
    "profitLossClassification",
    "incomeCategory",
    "expenseCategory",
    "obligationId",
    "vehicleId",
    "ownershipCycleId",
    "partyId",
  ]) {
    assert.equal(Object.hasOwn(pair, forbidden), false);
  }

  const db = fullDb();
  seedFinanceAccount(db, "finance-account-synthetic-a");
  seedFinanceAccount(db, "finance-account-synthetic-b");
  persistIngestion(db, outflow);
  persistIngestion(db, inflow);
  persistTransferCandidates(db, transfer);
  assert.equal(
    db.prepare("SELECT pair_state FROM finance_internal_transfer_pairs_v2 WHERE id=?").get(pair.id).pair_state,
    "candidate",
  );
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();

  const descriptionOnly = await ingest("statement-a.csv");
  const noGuess = await generateInternalTransferCandidates({
    factCandidates: descriptionOnly.factCandidates,
    createdBySubjectId,
    recordedAt: receivedAt,
  });
  assert.equal(noGuess.commands.internalTransferPairs.length, 0);
});

test("bank fact commands contain movement truth and provenance, never guessed business purpose", async () => {
  const outflow = await ingest("transfer-out-a.csv");
  const serialized = JSON.stringify(outflow.commands);
  assert.equal(serialized.includes("خرید خودرو آزمایشی"), false);
  for (const fact of outflow.commands.bankFacts) {
    assert.equal(fact.sourceType, "bank_statement");
    assert.equal(fact.currency, "IRR");
    assert.match(fact.sourceIdentityKey, /^bank-statement:[a-f0-9]{64}$/);
    assert.match(fact.sourceFingerprint, /^sha256:[a-f0-9]{64}$/);
    for (const forbidden of [
      "businessPurpose",
      "profitLossClassification",
      "obligationId",
      "vehicleId",
      "ownershipCycleId",
      "partyId",
    ]) {
      assert.equal(Object.hasOwn(fact, forbidden), false);
    }
  }
});
