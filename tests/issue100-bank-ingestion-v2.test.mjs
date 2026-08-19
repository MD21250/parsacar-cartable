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
  sha256,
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

const syntheticHeaders = [
  "source_row_id",
  "posting_at",
  "direction",
  "amount_rial",
  "bank_reference",
  "description",
  "counterparty_account_type",
  "counterparty_account_reference",
  "transfer_link_reference",
  "lineage_action",
  "related_source_row_id",
].join(",");

function syntheticStatement({
  accountReference = "SYNTH-A-0001",
  periodStart,
  periodEnd = periodStart,
  rows,
}) {
  return [
    "# format=parsacar-redacted-bank-statement-v1",
    "# account_reference_type=synthetic_account",
    `# account_reference=${accountReference}`,
    `# period_start=${periodStart}`,
    `# period_end=${periodEnd}`,
    syntheticHeaders,
    ...rows.map((row) => [
      row.sourceRowId,
      row.postingAt,
      row.direction,
      row.amountRial,
      row.bankReference || "",
      row.description || "synthetic row",
      row.counterpartyAccountReference ? "synthetic_account" : "",
      row.counterpartyAccountReference || "",
      row.transferLinkReference || "",
      row.lineageAction,
      row.relatedSourceRowId || "",
    ].join(",")),
    "",
  ].join("\n");
}

async function ingestRaw(name, rawSource, options = {}) {
  return ingestBankStatement({
    rawSource,
    sourceReference: `synthetic-inline:${name}`,
    receivedAt,
    createdBySubjectId,
    accountMappings: options.accountMappings || await mappingDirectory(),
    existingFacts: options.existingFacts || [],
  });
}

async function twoCorrectionLineage() {
  const originalRaw = syntheticStatement({
    periodStart: "2026-07-10",
    rows: [{
      sourceRowId: "LINEAGE-001",
      postingAt: "2026-07-10T09:00:00+03:30",
      direction: "inflow",
      amountRial: 1_000,
      bankReference: "LINEAGE-ORIGINAL",
      lineageAction: "posting",
    }],
  });
  const correctionOneRaw = syntheticStatement({
    periodStart: "2026-07-11",
    rows: [{
      sourceRowId: "LINEAGE-001",
      postingAt: "2026-07-11T09:00:00+03:30",
      direction: "inflow",
      amountRial: 1_100,
      bankReference: "LINEAGE-CORRECTION-1",
      lineageAction: "correction",
      relatedSourceRowId: "LINEAGE-001",
    }],
  });
  const correctionTwoRaw = syntheticStatement({
    periodStart: "2026-07-12",
    rows: [{
      sourceRowId: "LINEAGE-001",
      postingAt: "2026-07-12T09:00:00+03:30",
      direction: "inflow",
      amountRial: 1_200,
      bankReference: "LINEAGE-CORRECTION-2",
      lineageAction: "correction",
      relatedSourceRowId: "LINEAGE-001",
    }],
  });
  const original = await ingestRaw("lineage-original.csv", originalRaw);
  const correctionOne = await ingestRaw("lineage-correction-1.csv", correctionOneRaw, {
    existingFacts: original.commands.bankFacts,
  });
  const correctionTwo = await ingestRaw("lineage-correction-2.csv", correctionTwoRaw, {
    existingFacts: [...original.commands.bankFacts, ...correctionOne.commands.bankFacts],
  });
  return {
    originalRaw,
    correctionOneRaw,
    correctionTwoRaw,
    original,
    correctionOne,
    correctionTwo,
    facts: [
      ...original.commands.bankFacts,
      ...correctionOne.commands.bankFacts,
      ...correctionTwo.commands.bankFacts,
    ],
  };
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
  assert.deepEqual(replay.duplicates.map((item) => item.sourceRowOrdinal), [0, 1]);
  assert.deepEqual(new Set(replay.duplicates.map((item) => item.reason)), new Set(["exact_file_reimport"]));
  assert.deepEqual(
    replay.duplicates.map((item) => item.matchedBankFactId),
    first.commands.bankFacts.map((fact) => fact.id),
  );
  assert.deepEqual(
    replay.duplicates.map((item) => item.effectiveBankFactId),
    first.commands.bankFacts.map((fact) => fact.id),
  );
  assert.deepEqual(
    replay.duplicates.map((item) => item.existingBankFactId),
    replay.duplicates.map((item) => item.matchedBankFactId),
  );
});

test("mixed source rows retain one ordered lossless result across effect and review dispositions", async () => {
  const duplicateRow = {
    sourceRowId: "MIXED-DUPLICATE-002",
    postingAt: "2026-07-15T09:01:00+03:30",
    direction: "outflow",
    amountRial: 2_000,
    bankReference: "MIXED-DUPLICATE",
    description: "mixed duplicate row",
    lineageAction: "posting",
  };
  const duplicateSeedRaw = syntheticStatement({
    periodStart: "2026-07-15",
    rows: [duplicateRow],
  });
  const duplicateSeed = await ingestRaw("mixed-duplicate-seed.csv", duplicateSeedRaw);
  const mixedRaw = syntheticStatement({
    periodStart: "2026-07-15",
    rows: [
      {
        sourceRowId: "MIXED-ACCEPTED-001",
        postingAt: "2026-07-15T09:00:00+03:30",
        direction: "inflow",
        amountRial: 1_000,
        bankReference: "MIXED-ACCEPTED",
        lineageAction: "posting",
      },
      duplicateRow,
      {
        sourceRowId: "MIXED-MALFORMED-003",
        postingAt: "2026-07-15T09:02:00+03:30",
        direction: "sideways",
        amountRial: 3_000,
        bankReference: "MIXED-MALFORMED",
        lineageAction: "posting",
      },
      {
        sourceRowId: "MIXED-COUNTERPARTY-004",
        postingAt: "2026-07-15T09:03:00+03:30",
        direction: "outflow",
        amountRial: 4_000,
        bankReference: "MIXED-COUNTERPARTY",
        counterpartyAccountReference: "SYNTH-UNMAPPED-0001",
        lineageAction: "posting",
      },
    ],
  }).replace(
    "# period_end=2026-07-15\n",
    "# period_end=2026-07-15\n# export_batch=SYNTH-MIXED-ORDINALS\n",
  );
  const result = await ingestRaw("mixed-row-dispositions.csv", mixedRaw, {
    existingFacts: duplicateSeed.commands.bankFacts,
  });
  const mixedLines = mixedRaw.trimEnd().split("\n");
  const sourceLines = mixedLines.slice(mixedLines.indexOf(syntheticHeaders) + 1);
  const expectedHashes = await Promise.all(sourceLines.map((line) => sha256(line)));

  assert.equal(result.state, "needs_review");
  assert.equal(result.rawArtifact.sourceDataRowCount, 4);
  assert.deepEqual(result.rowResults.map((row) => row.sourceRowOrdinal), [0, 1, 2, 3]);
  assert.deepEqual(result.rowResults.map((row) => row.lineNumber), [8, 9, 10, 11]);
  assert.deepEqual(result.rowResults.map((row) => row.sourceRowKey), [
    "MIXED-ACCEPTED-001",
    "MIXED-DUPLICATE-002",
    "MIXED-MALFORMED-003",
    "MIXED-COUNTERPARTY-004",
  ]);
  assert.deepEqual(result.rowResults.map((row) => row.sourceRowHash), expectedHashes);
  assert.deepEqual(result.rowResults.map((row) => row.effectDisposition), [
    "accepted",
    "duplicate",
    "review_required",
    "accepted",
  ]);

  const [accepted, duplicate, malformed, counterpartyReview] = result.rowResults;
  const acceptedFact = result.commands.bankFacts.find(
    (fact) => fact.id === accepted.bankFactMapping.bankFactId,
  );
  assert.equal(acceptedFact.sourceRowOrdinal, 0);
  assert.equal(acceptedFact.sourceRowHash, expectedHashes[0]);
  assert.equal(accepted.reviewDispositions.length, 0);

  assert.equal(duplicate.duplicateProof, result.duplicates[0]);
  assert.equal(duplicate.duplicateProof.sourceRowOrdinal, 1);
  assert.equal(duplicate.duplicateProof.sourceRowHash, expectedHashes[1]);
  assert.equal(duplicate.bankFactMapping, null);

  assert.equal(malformed.bankFactMapping, null);
  assert.equal(malformed.reviewDispositions.length, 1);
  assert.equal(malformed.reviewDispositions[0].code, "ROW_MALFORMED_OR_AMBIGUOUS");
  assert.equal(malformed.reviewDispositions[0].sourceRowOrdinal, 2);
  assert.equal(malformed.reviewDispositions[0].sourceRowHash, expectedHashes[2]);

  const counterpartyFact = result.commands.bankFacts.find(
    (fact) => fact.id === counterpartyReview.bankFactMapping.bankFactId,
  );
  assert.equal(counterpartyFact.sourceRowOrdinal, 3);
  assert.equal(counterpartyReview.reviewDispositions.length, 1);
  assert.equal(
    counterpartyReview.reviewDispositions[0].code,
    "COUNTERPARTY_ACCOUNT_MAPPING_MISSING",
  );
  assert.equal(counterpartyReview.reviewDispositions[0].sourceRowOrdinal, 3);
  assert.equal(result.rowResults.filter((row) => row.sourceRowOrdinal === 3).length, 1);
  assert.equal(result.coverageSegment.sourceRowCount, 4);
  assert.equal(result.coverageSegment.parsedRowCount, 3);
  assert.equal(result.coverageSegment.queuedRowCount, 2);
});

test("exact fingerprint replay does not conceal active source identity ambiguity", async () => {
  const raw = syntheticStatement({
    periodStart: "2026-07-09",
    rows: [{
      sourceRowId: "AMBIGUOUS-REPLAY-001",
      postingAt: "2026-07-09T09:00:00+03:30",
      direction: "inflow",
      amountRial: 1_000,
      bankReference: "AMBIGUOUS-REPLAY-A",
      lineageAction: "posting",
    }],
  });
  const original = await ingestRaw("ambiguous-replay.csv", raw);
  const factA = original.commands.bankFacts[0];
  const factB = {
    ...factA,
    id: "bank-fact:synthetic-ambiguous-replay-b",
    amountRial: factA.amountRial + 1,
    sourceFingerprint: `sha256:${"f".repeat(64)}`,
    sourceRowHash: `sha256:${"e".repeat(64)}`,
  };
  const replay = await ingestRaw("ambiguous-replay.csv", raw, {
    existingFacts: [factA, factB],
  });

  assert.notEqual(factA.id, factB.id);
  assert.notEqual(factA.amountRial, factB.amountRial);
  assert.equal(factA.recordState, "active");
  assert.equal(factB.recordState, "active");
  assert.equal(factA.sourceIdentityKey, factB.sourceIdentityKey);
  assert.equal(replay.state, "needs_review");
  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 0);
  assert.equal(replay.queue.length, 1);
  assert.equal(replay.queue[0].code, "SOURCE_IDENTITY_AMBIGUOUS");
  assert.equal(replay.queue[0].disposition, "review_required");
  assert.equal(replay.queue[0].sourceRowOrdinal, 0);
  assert.equal(replay.queue[0].sourceRowHash, factA.sourceRowHash);
  assert.equal(replay.rowResults[0].effectDisposition, "review_required");
  assert.equal(replay.rowResults[0].reviewDispositions[0], replay.queue[0]);
  assert.deepEqual(
    [...replay.queue[0].candidateBankFactIds].sort(),
    [factA.id, factB.id].sort(),
  );
  assert.equal(replay.coverageSegment.quality, "review_required");
  assert.equal(replay.coverageSegment.queuedRowCount, 1);
});

test("overlapping statements dedupe shared identities but retain similar distinct rows", async () => {
  const first = await ingest("statement-a.csv");
  const overlap = await ingest("statement-a-overlap.csv", { existingFacts: first.commands.bankFacts });
  const originalSimilar = first.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-002");
  const distinctSimilar = overlap.commands.bankFacts.find((fact) => fact.sourceRowKey === "A-003");

  assert.equal(overlap.state, "ready");
  assert.deepEqual(overlap.duplicates.map((item) => item.sourceRowKey), ["A-002"]);
  assert.equal(overlap.duplicates[0].reason, "overlapping_statement_row");
  assert.equal(overlap.duplicates[0].matchedBankFactId, originalSimilar.id);
  assert.equal(overlap.duplicates[0].effectiveBankFactId, originalSimilar.id);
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
  assert.equal(correction.sourceRowOrdinal, 0);
  assert.equal(correction.sourceIdentityKey, originalCorrection.sourceIdentityKey);
  assert.equal(correction.sourceReference, originalCorrection.sourceReference);
  assert.equal(correction.sourceArtifactHash, originalCorrection.sourceArtifactHash);
  assert.notEqual(correction.sourceRowHash, originalCorrection.sourceRowHash);
  assert.equal(correction.amountRial, 800000);
  assert.equal(reversal.effectType, "reversal");
  assert.equal(reversal.sourceRowOrdinal, 1);
  assert.equal(reversal.reversalOfBankFactId, originalReversal.id);
  assert.equal(reversal.direction, "outflow");
  assert.equal(reversal.amountRial, originalReversal.amountRial);
  assert.equal(lineage.commands.evidence.find((item) => item.bankFactId === correction.id).evidenceHash,
    lineage.rawArtifact.artifactHash);
  assert.deepEqual(lineage.rowResults.map((row) => row.sourceRowOrdinal), [0, 1]);
  assert.equal(lineage.rowResults.every((row) => row.effectDisposition === "accepted"), true);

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

test("posting to correction to correction resolves one effective leaf against actual 0034", async () => {
  const lineage = await twoCorrectionLineage();
  const original = lineage.original.commands.bankFacts[0];
  const correctionOne = lineage.correctionOne.commands.bankFacts[0];
  const correctionTwo = lineage.correctionTwo.commands.bankFacts[0];

  assert.equal(lineage.correctionOne.state, "ready");
  assert.equal(lineage.correctionTwo.state, "ready");
  assert.equal(correctionOne.supersedesBankFactId, original.id);
  assert.equal(correctionTwo.supersedesBankFactId, correctionOne.id);
  assert.equal(correctionTwo.sourceIdentityKey, original.sourceIdentityKey);

  const db = fullDb();
  seedFinanceAccount(db, "finance-account-synthetic-a");
  persistIngestion(db, lineage.original);
  persistIngestion(db, lineage.correctionOne);
  persistIngestion(db, lineage.correctionTwo);
  const effectiveStates = Object.fromEntries(db.prepare(`SELECT id,effective_state
    FROM finance_bank_fact_effective_states_v2 WHERE source_identity_key=?`)
    .all(original.sourceIdentityKey).map((row) => [row.id, row.effective_state]));
  assert.equal(effectiveStates[original.id], "superseded");
  assert.equal(effectiveStates[correctionOne.id], "superseded");
  assert.equal(effectiveStates[correctionTwo.id], "active");
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("replaying the original after two corrections is a historical duplicate", async () => {
  const lineage = await twoCorrectionLineage();
  const replay = await ingestRaw("lineage-original.csv", lineage.originalRaw, {
    existingFacts: lineage.facts,
  });
  const original = lineage.original.commands.bankFacts[0];
  const effective = lineage.correctionTwo.commands.bankFacts[0];
  const proof = replay.duplicates[0];

  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 1);
  assert.equal(proof.matchedBankFactId, original.id);
  assert.equal(proof.effectiveBankFactId, effective.id);
  assert.equal(proof.existingBankFactId, proof.matchedBankFactId);
  assert.notEqual(proof.matchedBankFactId, proof.effectiveBankFactId);
  assert.equal(proof.sourceRowOrdinal, 0);
  assert.equal(proof.sourceRowKey, original.sourceRowKey);
  assert.equal(proof.sourceRowHash, original.sourceRowHash);
  assert.equal(proof.sourceFingerprint, original.sourceFingerprint);
  assert.equal(proof.reason, "historical_lineage_replay");
});

test("replaying correction one after correction two is a historical duplicate", async () => {
  const lineage = await twoCorrectionLineage();
  const replay = await ingestRaw("lineage-correction-1.csv", lineage.correctionOneRaw, {
    existingFacts: lineage.facts,
  });

  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 1);
  assert.equal(replay.duplicates[0].matchedBankFactId, lineage.correctionOne.commands.bankFacts[0].id);
  assert.equal(replay.duplicates[0].effectiveBankFactId, lineage.correctionTwo.commands.bankFacts[0].id);
  assert.equal(replay.duplicates[0].existingBankFactId, lineage.correctionOne.commands.bankFacts[0].id);
  assert.equal(replay.duplicates[0].reason, "historical_lineage_replay");
});

test("replaying the effective correction reports the same matched and effective fact", async () => {
  const lineage = await twoCorrectionLineage();
  const effectiveCorrection = lineage.correctionOne.commands.bankFacts[0];
  const replay = await ingestRaw("lineage-correction-1.csv", lineage.correctionOneRaw, {
    existingFacts: [
      ...lineage.original.commands.bankFacts,
      ...lineage.correctionOne.commands.bankFacts,
    ],
  });

  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 1);
  assert.equal(replay.duplicates[0].matchedBankFactId, effectiveCorrection.id);
  assert.equal(replay.duplicates[0].effectiveBankFactId, effectiveCorrection.id);
  assert.equal(replay.duplicates[0].reason, "overlapping_statement_row");
});

test("posting to two corrections can reverse the effective leaf against actual 0034", async () => {
  const lineage = await twoCorrectionLineage();
  const effectiveLeaf = lineage.correctionTwo.commands.bankFacts[0];
  const reversalRaw = syntheticStatement({
    periodStart: "2026-07-13",
    rows: [{
      sourceRowId: "LINEAGE-REV-001",
      postingAt: "2026-07-13T09:00:00+03:30",
      direction: "outflow",
      amountRial: 1_200,
      bankReference: "LINEAGE-REVERSAL",
      lineageAction: "reversal",
      relatedSourceRowId: "LINEAGE-001",
    }],
  });
  const reversal = await ingestRaw("lineage-reversal.csv", reversalRaw, {
    existingFacts: lineage.facts,
  });
  const reversalFact = reversal.commands.bankFacts[0];

  assert.equal(reversal.state, "ready");
  assert.equal(reversalFact.effectType, "reversal");
  assert.equal(reversalFact.reversalOfBankFactId, effectiveLeaf.id);

  const db = fullDb();
  seedFinanceAccount(db, "finance-account-synthetic-a");
  persistIngestion(db, lineage.original);
  persistIngestion(db, lineage.correctionOne);
  persistIngestion(db, lineage.correctionTwo);
  persistIngestion(db, reversal);
  assert.equal(db.prepare(`SELECT effective_state FROM finance_bank_fact_effective_states_v2
    WHERE id=?`).get(effectiveLeaf.id).effective_state, "reversed");
  assert.equal(db.prepare(`SELECT effective_state FROM finance_bank_fact_effective_states_v2
    WHERE id=?`).get(reversalFact.id).effective_state, "lineage_reversal");
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("replaying a reversal after two corrections does not duplicate it", async () => {
  const lineage = await twoCorrectionLineage();
  const reversalRaw = syntheticStatement({
    periodStart: "2026-07-13",
    rows: [{
      sourceRowId: "LINEAGE-REV-REPLAY",
      postingAt: "2026-07-13T10:00:00+03:30",
      direction: "outflow",
      amountRial: 1_200,
      bankReference: "LINEAGE-REVERSAL-REPLAY",
      lineageAction: "reversal",
      relatedSourceRowId: "LINEAGE-001",
    }],
  });
  const reversal = await ingestRaw("lineage-reversal-replay.csv", reversalRaw, {
    existingFacts: lineage.facts,
  });
  const replay = await ingestRaw("lineage-reversal-replay.csv", reversalRaw, {
    existingFacts: [...lineage.facts, ...reversal.commands.bankFacts],
  });

  assert.equal(reversal.state, "ready");
  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 1);
  assert.equal(replay.duplicates[0].existingBankFactId, reversal.commands.bankFacts[0].id);
});

test("replaying a historical posting after reversal does not manufacture an effective fact", async () => {
  const lineage = await twoCorrectionLineage();
  const effectiveLeaf = lineage.correctionTwo.commands.bankFacts[0];
  const reversalRaw = syntheticStatement({
    periodStart: "2026-07-13",
    rows: [{
      sourceRowId: "LINEAGE-REV-HISTORICAL-REPLAY",
      postingAt: "2026-07-13T11:00:00+03:30",
      direction: "outflow",
      amountRial: 1_200,
      bankReference: "LINEAGE-REVERSAL-HISTORICAL-REPLAY",
      lineageAction: "reversal",
      relatedSourceRowId: "LINEAGE-001",
    }],
  });
  const reversal = await ingestRaw("lineage-reversal-historical-replay.csv", reversalRaw, {
    existingFacts: lineage.facts,
  });
  const replay = await ingestRaw("lineage-original.csv", lineage.originalRaw, {
    existingFacts: [...lineage.facts, ...reversal.commands.bankFacts],
  });

  assert.equal(reversal.commands.bankFacts[0].reversalOfBankFactId, effectiveLeaf.id);
  assert.equal(replay.commands.bankFacts.length, 0);
  assert.equal(replay.duplicates.length, 1);
  assert.equal(replay.duplicates[0].matchedBankFactId, lineage.original.commands.bankFacts[0].id);
  assert.equal(replay.duplicates[0].effectiveBankFactId, null);
  assert.equal(replay.duplicates[0].reason, "historical_lineage_replay");
});

test("legitimate multi-generation history does not emit SOURCE_IDENTITY_AMBIGUOUS", async () => {
  const lineage = await twoCorrectionLineage();

  assert.equal(lineage.correctionTwo.state, "ready");
  assert.equal(lineage.correctionTwo.queue.some(
    (item) => item.code === "SOURCE_IDENTITY_AMBIGUOUS",
  ), false);
});

test("two truly active conflicting leaves emit SOURCE_IDENTITY_AMBIGUOUS", async () => {
  const lineage = await twoCorrectionLineage();
  const original = lineage.original.commands.bankFacts[0];
  const conflictingLeaf = {
    ...original,
    id: "bank-fact:synthetic-conflicting-leaf",
    sourceFingerprint: `sha256:${"f".repeat(64)}`,
    sourceRowHash: `sha256:${"e".repeat(64)}`,
  };
  const result = await ingestRaw("lineage-conflicting-leaves.csv", lineage.correctionOneRaw, {
    existingFacts: [original, conflictingLeaf],
  });

  assert.equal(result.state, "needs_review");
  assert.equal(result.commands.bankFacts.length, 0);
  assert.equal(result.queue.length, 1);
  assert.equal(result.queue[0].code, "SOURCE_IDENTITY_AMBIGUOUS");
  assert.deepEqual(
    [...result.queue[0].candidateBankFactIds].sort(),
    [original.id, conflictingLeaf.id].sort(),
  );
  assert.equal(result.queue[0].sourceRowOrdinal, 0);
  assert.equal(result.rowResults[0].reviewDispositions[0], result.queue[0]);
});

test("source fingerprint conflicts retain the current source-row ordinal and proof", async () => {
  const raw = syntheticStatement({
    periodStart: "2026-07-16",
    rows: [{
      sourceRowId: "FINGERPRINT-CONFLICT-001",
      postingAt: "2026-07-16T09:00:00+03:30",
      direction: "inflow",
      amountRial: 1_000,
      bankReference: "FINGERPRINT-CONFLICT",
      lineageAction: "posting",
    }],
  });
  const original = await ingestRaw("fingerprint-conflict-original.csv", raw);
  const conflictingExistingFact = {
    ...original.commands.bankFacts[0],
    id: "bank-fact:synthetic-foreign-source-identity",
    sourceIdentityKey: `bank-statement:${"f".repeat(64)}`,
  };
  const result = await ingestRaw("fingerprint-conflict-current.csv", raw, {
    existingFacts: [conflictingExistingFact],
  });

  assert.equal(result.state, "needs_review");
  assert.equal(result.queue[0].code, "SOURCE_FINGERPRINT_CONFLICT");
  assert.equal(result.queue[0].sourceRowOrdinal, 0);
  assert.equal(result.queue[0].sourceRowHash, original.commands.bankFacts[0].sourceRowHash);
  assert.equal(result.queue[0].sourceFingerprint, conflictingExistingFact.sourceFingerprint);
  assert.equal(result.rowResults[0].effectDisposition, "review_required");
  assert.equal(result.rowResults[0].reviewDispositions[0], result.queue[0]);
});

test("correction and reversal review outcomes retain their source-row ordinals", async () => {
  const raw = syntheticStatement({
    periodStart: "2026-07-17",
    rows: [
      {
        sourceRowId: "MISSING-CORRECTION-001",
        postingAt: "2026-07-17T09:00:00+03:30",
        direction: "inflow",
        amountRial: 1_000,
        bankReference: "MISSING-CORRECTION",
        lineageAction: "correction",
        relatedSourceRowId: "MISSING-CORRECTION-001",
      },
      {
        sourceRowId: "MISSING-REVERSAL-002",
        postingAt: "2026-07-17T09:01:00+03:30",
        direction: "outflow",
        amountRial: 2_000,
        bankReference: "MISSING-REVERSAL",
        lineageAction: "reversal",
        relatedSourceRowId: "MISSING-ORIGINAL-002",
      },
    ],
  });
  const result = await ingestRaw("missing-lineage-review.csv", raw);

  assert.deepEqual(result.queue.map((item) => item.code), [
    "CORRECTION_ORIGINAL_NOT_FOUND",
    "REVERSAL_ORIGINAL_NOT_FOUND",
  ]);
  assert.deepEqual(result.queue.map((item) => item.sourceRowOrdinal), [0, 1]);
  assert.deepEqual(result.rowResults.map((row) => row.effectDisposition), [
    "review_required",
    "review_required",
  ]);
  assert.equal(result.rowResults[0].reviewDispositions[0], result.queue[0]);
  assert.equal(result.rowResults[1].reviewDispositions[0], result.queue[1]);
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

test("internal-transfer generation excludes a superseded predecessor leg", async () => {
  const outflow = await ingest("transfer-out-a.csv");
  const correctedOutflowRaw = syntheticStatement({
    accountReference: "SYNTH-A-0001",
    periodStart: "2026-07-07",
    rows: [{
      sourceRowId: "A-XFER-001",
      postingAt: "2026-07-07T09:00:00+03:30",
      direction: "outflow",
      amountRial: 5_000_000,
      bankReference: "REF-OUT-500-CORRECTED",
      counterpartyAccountReference: "SYNTH-B-0001",
      transferLinkReference: "TRACE-SYNTH-500",
      lineageAction: "correction",
      relatedSourceRowId: "A-XFER-001",
    }],
  });
  const correctedOutflow = await ingestRaw("transfer-out-a-correction.csv", correctedOutflowRaw, {
    existingFacts: outflow.commands.bankFacts,
  });
  const inflow = await ingest("transfer-in-b.csv");
  const transfer = await generateInternalTransferCandidates({
    factCandidates: [
      ...outflow.factCandidates,
      ...correctedOutflow.factCandidates,
      ...inflow.factCandidates,
    ],
    createdBySubjectId,
    recordedAt: receivedAt,
  });

  assert.equal(transfer.state, "ready");
  assert.equal(transfer.commands.internalTransferPairs.length, 1);
  assert.equal(
    transfer.commands.internalTransferPairs[0].outflowBankFactId,
    correctedOutflow.commands.bankFacts[0].id,
  );
  assert.notEqual(
    transfer.commands.internalTransferPairs[0].outflowBankFactId,
    outflow.commands.bankFacts[0].id,
  );
});

test("internal-transfer generation excludes a reversed leg and its reversal marker", async () => {
  const outflow = await ingest("transfer-out-a.csv");
  const reversalRaw = syntheticStatement({
    accountReference: "SYNTH-A-0001",
    periodStart: "2026-07-07",
    rows: [{
      sourceRowId: "A-XFER-REV-001",
      postingAt: "2026-07-07T09:00:00+03:30",
      direction: "inflow",
      amountRial: 5_000_000,
      bankReference: "REF-OUT-500-REVERSAL",
      counterpartyAccountReference: "SYNTH-B-0001",
      transferLinkReference: "TRACE-SYNTH-500",
      lineageAction: "reversal",
      relatedSourceRowId: "A-XFER-001",
    }],
  });
  const reversal = await ingestRaw("transfer-out-a-reversal.csv", reversalRaw, {
    existingFacts: outflow.commands.bankFacts,
  });
  const inflow = await ingest("transfer-in-b.csv");
  const transfer = await generateInternalTransferCandidates({
    factCandidates: [
      ...outflow.factCandidates,
      ...reversal.factCandidates,
      ...inflow.factCandidates,
    ],
    createdBySubjectId,
    recordedAt: receivedAt,
  });

  assert.equal(reversal.state, "ready");
  assert.equal(transfer.state, "ready");
  assert.equal(transfer.commands.internalTransferPairs.length, 0);
});

test("service-level review outcomes are reflected in coverage queuedRowCount", async () => {
  const raw = syntheticStatement({
    periodStart: "2026-07-14",
    rows: [{
      sourceRowId: "COUNTERPARTY-UNMAPPED-001",
      postingAt: "2026-07-14T09:00:00+03:30",
      direction: "outflow",
      amountRial: 2_000,
      bankReference: "COUNTERPARTY-UNMAPPED",
      counterpartyAccountReference: "SYNTH-UNMAPPED-0001",
      lineageAction: "posting",
    }],
  });
  const result = await ingestRaw("counterparty-unmapped.csv", raw);

  assert.equal(result.state, "needs_review");
  assert.equal(result.commands.bankFacts.length, 1);
  assert.equal(result.queue.length, 1);
  assert.equal(result.queue[0].code, "COUNTERPARTY_ACCOUNT_MAPPING_MISSING");
  assert.equal(result.queue[0].sourceRowOrdinal, 0);
  assert.equal(result.commands.bankFacts[0].sourceRowOrdinal, 0);
  assert.equal(result.rowResults.length, 1);
  assert.equal(result.rowResults[0].effectDisposition, "accepted");
  assert.equal(result.rowResults[0].reviewDispositions[0], result.queue[0]);
  assert.equal(result.coverageSegment.quality, "review_required");
  assert.equal(result.coverageSegment.parsedRowCount, 1);
  assert.equal(result.coverageSegment.queuedRowCount, 1);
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
