import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const migrationName = "0034_finance_core_v2_foundation.sql";

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8")
    .replaceAll("--> statement-breakpoint", ";");
}

function fullDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    db.exec(migrationSql(file));
  }
  return db;
}

function receipt(db, id) {
  db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?, 'completed','subject-test')`).run(id, `test.${id}`, `idem:${id}`, `sha256:${id}`);
  return id;
}

function party(db, id) {
  db.prepare(`INSERT INTO contact_entities
    (id,display_name,entity_group,identity_status,active)
    VALUES (?,?, 'طرف حساب تست','تأییدشده',1)`).run(id, id);
  return id;
}

function vehicleCycle(db, vehicleId, cycleId, number = 1) {
  db.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES (?,?,?,'ورود','موجود','green','داخل مجموعه',0)`).run(vehicleId, vehicleId, `TEMP-${vehicleId}`);
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES (?,?,?,'مالکیتی','2026-08-01','فعال','test')`).run(cycleId, vehicleId, number);
}

function account(db, id, ownerPartyId, privacyClass = "financial") {
  const receiptId = receipt(db, `receipt-${id}`);
  db.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,privacy_class,idempotency_receipt_id,
     source_type,source_reference,created_by_subject_id)
    VALUES (?,'bank',?,?,?,?,?,?,'subject-test')`)
    .run(id, id, ownerPartyId, privacyClass, receiptId, "synthetic", `account:${id}`);
  return id;
}

function bankFact(db, {
  id,
  accountId,
  direction,
  amount,
  privacyClass = "financial",
  effectType = "posting",
  reversalOf = null,
  supersedes = null,
}) {
  const receiptId = receipt(db, `receipt-${id}`);
  db.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,posting_at,source_type,source_reference,
     source_artifact_hash,source_row_key,source_row_hash,source_fingerprint,parser_name,parser_version,
     privacy_class,idempotency_receipt_id,reversal_of_bank_fact_id,supersedes_bank_fact_id,created_by_subject_id)
    VALUES (?,?,?,?,?,'2026-08-19T08:00:00+03:30','synthetic-bank','fixture',?,?,?,?,?,?,?, ?,?,?,'subject-test')`)
    .run(id, accountId, direction, effectType, amount, `artifact-${id}`, `row-${id}`, `rowhash-${id}`,
      `fingerprint-${id}`, "fixture-parser", "1.0.0", privacyClass, receiptId, reversalOf, supersedes);
  return id;
}

function obligation(db, {
  id,
  direction,
  amount,
  sensitivity = "financial",
  kind = "obligation",
  effectType = "recognition",
  obligationType = "synthetic",
  recognitionState = "confirmed",
  reversalOf = null,
  supersedes = null,
}) {
  const receiptId = receipt(db, `receipt-${id}`);
  db.prepare(`INSERT INTO finance_obligations_v2
    (id,record_kind,direction,effect_type,obligation_type,amount_rial,recognition_state,
     party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,idempotency_receipt_id,
     source_type,source_reference,reversal_of_obligation_id,supersedes_obligation_id,created_by_subject_id)
    VALUES (?,?,?,?, ?,?,?,'linked','not_applicable','2026-08-19T08:00:00+03:30',?,?,
      'synthetic','fixture',?,?, 'subject-test')`)
    .run(id, kind, direction, effectType, obligationType, amount, recognitionState, sensitivity, receiptId, reversalOf, supersedes);
  return id;
}

function openCommitment(db, {
  id,
  amount,
  amountState = "confirmed",
  partyId = null,
  sensitivity = "financial",
  commitmentType = "synthetic_commitment",
  status = "open",
  supersedes = null,
  reversalOf = null,
}) {
  const receiptId = receipt(db, `receipt-${id}`);
  db.prepare(`INSERT INTO finance_open_commitments_v2
    (id,commitment_type,amount_state,amount_rial,party_id,party_resolution_state,cycle_scope_state,
     business_occurred_at,follow_up_owner_subject_id,follow_up_due_at,status,sensitivity,
     idempotency_receipt_id,source_type,source_reference,supersedes_commitment_id,
     reversal_of_commitment_id,created_by_subject_id)
    VALUES (?,?,?,?,?,?,'not_applicable','2026-08-19T08:00:00+03:30','subject-finance',
      '2026-08-26',?,?,?,'synthetic','fixture',?,?,'subject-test')`)
    .run(id, commitmentType, amountState, amount, partyId, partyId == null ? "unresolved" : "linked",
      status, sensitivity, receiptId, supersedes, reversalOf);
  return id;
}

function linkCurrentAccountParty(db, obligationId, partyId) {
  db.prepare(`INSERT INTO finance_obligation_parties_v2
    (obligation_id,party_id,party_role) VALUES (?,?,'current_account_party')`).run(obligationId, partyId);
}

function allocation(db, { id, bankFactId, obligationId, amount, effectType = "apply", reversalOf = null }) {
  const receiptId = receipt(db, `receipt-${id}`);
  db.prepare(`INSERT INTO finance_allocations_v2
    (id,bank_fact_id,obligation_id,effect_type,amount_rial,reversal_of_allocation_id,
     idempotency_receipt_id,created_by_subject_id)
    VALUES (?,?,?,?,?,?,?,'subject-test')`)
    .run(id, bankFactId, obligationId, effectType, amount, reversalOf, receiptId);
  return id;
}

function plain(row) {
  return row == null ? row : { ...row };
}

test("0034 is additive, replay-safe, and leaves legacy finance rows untouched", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  const files = fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
  for (const file of files.filter((name) => name !== migrationName)) db.exec(migrationSql(file));
  db.prepare(`INSERT INTO financial_entries
    (vehicle_id,entry_type,amount_rial,counterparty,created_by)
    VALUES (NULL,'legacy-test',123456,'legacy party','test')`).run();
  db.prepare(`INSERT INTO finance_transactions
    (transaction_type,amount_rial,occurred_at,created_by,updated_by)
    VALUES ('پرداخت',654321,'2026-08-19','test','test')`).run();
  const before = {
    entries: db.prepare("SELECT COUNT(*) c FROM financial_entries").get().c,
    transactions: db.prepare("SELECT COUNT(*) c FROM finance_transactions").get().c,
  };
  const sql = migrationSql(migrationName);
  db.exec(sql);
  db.exec(sql);
  assert.deepEqual({
    entries: db.prepare("SELECT COUNT(*) c FROM financial_entries").get().c,
    transactions: db.prepare("SELECT COUNT(*) c FROM finance_transactions").get().c,
  }, before);
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("bank facts persist movement truth only and reject float, negative, Toman, and duplicate source identity", () => {
  const db = fullDb();
  const owner = party(db, "party-owner");
  const accountId = account(db, "account-main", owner);
  bankFact(db, { id: "bank-valid", accountId, direction: "inflow", amount: 1_005_000 });
  const columns = db.prepare("PRAGMA table_info(finance_bank_facts_v2)").all().map((row) => row.name);
  for (const forbidden of [
    "business_purpose",
    "private_purpose",
    "private_note",
    "private_relationship_context",
    "ownership_cycle_id",
    "party_id",
    "amount_toman",
  ]) {
    assert.equal(columns.includes(forbidden), false, `bank fact must not contain ${forbidden}`);
  }
  assert.throws(() => bankFact(db, { id: "bank-float", accountId, direction: "inflow", amount: 12.5 }), /CHECK constraint failed/);
  assert.throws(() => bankFact(db, { id: "bank-negative", accountId, direction: "outflow", amount: -1 }), /CHECK constraint failed/);
  const duplicateReceipt = receipt(db, "receipt-bank-duplicate");
  assert.throws(() => db.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,source_reference,
     source_artifact_hash,source_row_key,source_fingerprint,privacy_class,idempotency_receipt_id,created_by_subject_id)
    VALUES ('bank-duplicate',?,'inflow','posting',100,'IRR','2026-08-19','synthetic','fixture',
      'artifact-bank-valid','row-bank-valid','different-fingerprint','financial',?,'subject-test')`)
    .run(accountId, duplicateReceipt), /UNIQUE constraint failed/);
  assert.throws(() => {
    const r = receipt(db, "receipt-bank-toman");
    db.prepare(`INSERT INTO finance_bank_facts_v2
      (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,source_reference,
       source_fingerprint,privacy_class,idempotency_receipt_id,created_by_subject_id)
      VALUES ('bank-toman',?,'inflow','posting',100,'TOMAN','2026-08-19','synthetic','fixture',
       'fingerprint-toman','financial',?,'subject-test')`).run(accountId, r);
  }, /CHECK constraint failed/);
});

test("many-to-many allocation preserves exact residuals and prevents over-allocation", () => {
  const db = fullDb();
  const owner = party(db, "party-m2m");
  const accountId = account(db, "account-m2m", owner);
  bankFact(db, { id: "bank-a", accountId, direction: "inflow", amount: 1_005_000 });
  bankFact(db, { id: "bank-b", accountId, direction: "inflow", amount: 300_000 });
  obligation(db, { id: "obl-a", direction: "receivable", amount: 800_000 });
  obligation(db, { id: "obl-b", direction: "receivable", amount: 505_000 });
  allocation(db, { id: "alloc-a1", bankFactId: "bank-a", obligationId: "obl-a", amount: 600_000 });
  allocation(db, { id: "alloc-a2", bankFactId: "bank-a", obligationId: "obl-b", amount: 400_000 });
  allocation(db, { id: "alloc-b1", bankFactId: "bank-b", obligationId: "obl-a", amount: 200_000 });
  assert.deepEqual(
    plain(db.prepare(`SELECT gross_amount_rial,allocated_amount_rial,unallocated_amount_rial,reconciliation_state
      FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id='bank-a'`).get()),
    { gross_amount_rial: 1_005_000, allocated_amount_rial: 1_000_000, unallocated_amount_rial: 5_000, reconciliation_state: "partially_allocated" },
  );
  assert.equal(db.prepare("SELECT allocated_amount_rial FROM finance_obligation_balances_v2 WHERE obligation_id='obl-a'").get().allocated_amount_rial, 800_000);
  assert.throws(() => allocation(db, { id: "alloc-over", bankFactId: "bank-b", obligationId: "obl-b", amount: 200_000 }), /bank fact overallocation/);
});

test("allocation reversal is positive, auditable, non-destructive, and restores residual", () => {
  const db = fullDb();
  const owner = party(db, "party-reversal");
  const accountId = account(db, "account-reversal", owner);
  bankFact(db, { id: "bank-reversal", accountId, direction: "outflow", amount: 500_000 });
  obligation(db, { id: "obl-reversal", direction: "payable", amount: 500_000 });
  allocation(db, { id: "alloc-original", bankFactId: "bank-reversal", obligationId: "obl-reversal", amount: 500_000 });
  allocation(db, { id: "alloc-reversal", bankFactId: "bank-reversal", obligationId: "obl-reversal", amount: 500_000, effectType: "reversal", reversalOf: "alloc-original" });
  db.prepare(`INSERT INTO finance_audit_events_v2
    (id,target_kind,target_id,action,from_revision,to_revision,actor_subject_id,reason_code)
    VALUES ('audit-reversal','allocation','alloc-original','reverse',0,0,'subject-test','synthetic-correction')`).run();
  const residual = plain(db.prepare("SELECT allocated_amount_rial,unallocated_amount_rial FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id='bank-reversal'").get());
  assert.deepEqual(residual, { allocated_amount_rial: 0, unallocated_amount_rial: 500_000 });
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_allocations_v2").get().c, 2);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_audit_events_v2").get().c, 1);
  assert.throws(() => db.prepare("DELETE FROM finance_allocations_v2 WHERE id='alloc-original'").run(), /hard delete forbidden/);
  assert.throws(
    () => db.prepare("UPDATE finance_allocations_v2 SET amount_rial=1,revision=1 WHERE id='alloc-original'").run(),
    /allocation correction requires reversal/,
  );
});

test("obligation settlement and terminal truth are derived from allocations and canonical lineage", () => {
  const db = fullDb();
  const owner = party(db, "party-state-owner");
  const accountId = account(db, "account-state", owner);
  bankFact(db, { id: "bank-state", accountId, direction: "outflow", amount: 100_000 });
  obligation(db, { id: "obl-state", direction: "payable", amount: 100_000 });

  assert.throws(
    () => db.prepare("UPDATE finance_obligations_v2 SET recognition_state='settled',revision=1 WHERE id='obl-state'").run(),
    /obligation settlement requires zero outstanding/,
  );
  assert.throws(
    () => db.prepare("UPDATE finance_obligations_v2 SET recognition_state='reversed',revision=1 WHERE id='obl-state'").run(),
    /reversed obligation state requires canonical reversal/,
  );
  assert.throws(
    () => db.prepare("UPDATE finance_obligations_v2 SET recognition_state='superseded',revision=1 WHERE id='obl-state'").run(),
    /superseded obligation state requires canonical successor/,
  );
  assert.deepEqual(
    plain(db.prepare("SELECT effective_state,outstanding_amount_rial FROM finance_obligation_effective_states_v2 WHERE id='obl-state'").get()),
    { effective_state: "confirmed", outstanding_amount_rial: 100_000 },
  );

  allocation(db, { id: "alloc-state", bankFactId: "bank-state", obligationId: "obl-state", amount: 100_000 });
  assert.equal(db.prepare("SELECT effective_state FROM finance_obligation_effective_states_v2 WHERE id='obl-state'").get().effective_state, "settled");
  db.prepare("UPDATE finance_obligations_v2 SET recognition_state='settled',revision=1 WHERE id='obl-state'").run();
  assert.throws(
    () => allocation(db, {
      id: "alloc-state-reversal",
      bankFactId: "bank-state",
      obligationId: "obl-state",
      amount: 100_000,
      effectType: "reversal",
      reversalOf: "alloc-state",
    }),
    /settled obligation must retain zero outstanding/,
  );
});

test("obligation, bank-fact, and commitment lineage rejects incompatible or conflicting replacements", () => {
  const db = fullDb();
  const owner = party(db, "party-lineage-owner");
  const otherOwner = party(db, "party-lineage-other-owner");
  const accountId = account(db, "account-lineage", owner);
  const otherAccountId = account(db, "account-lineage-other", otherOwner);

  obligation(db, { id: "obl-lineage", direction: "payable", amount: 100_000 });
  assert.throws(
    () => obligation(db, {
      id: "obl-lineage-bad-reversal",
      direction: "receivable",
      amount: 100_000,
      effectType: "reversal",
      reversalOf: "obl-lineage",
    }),
    /incompatible obligation reversal lineage/,
  );
  assert.throws(
    () => obligation(db, {
      id: "obl-lineage-self",
      direction: "payable",
      amount: 100_000,
      effectType: "reversal",
      reversalOf: "obl-lineage-self",
    }),
    /incompatible obligation reversal lineage|CHECK constraint failed/,
  );
  obligation(db, {
    id: "obl-lineage-correction",
    direction: "payable",
    amount: 120_000,
    effectType: "correction",
    supersedes: "obl-lineage",
  });
  assert.throws(
    () => obligation(db, {
      id: "obl-lineage-conflict",
      direction: "payable",
      amount: 100_000,
      effectType: "reversal",
      reversalOf: "obl-lineage",
    }),
    /obligation predecessor already has canonical replacement/,
  );
  db.prepare("UPDATE finance_obligations_v2 SET recognition_state='superseded',revision=1 WHERE id='obl-lineage'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_obligation_effective_states_v2 WHERE id='obl-lineage'").get().effective_state, "superseded");
  db.prepare("UPDATE finance_obligations_v2 SET recognition_state='confirmed',revision=2 WHERE id='obl-lineage'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_obligation_effective_states_v2 WHERE id='obl-lineage'").get().effective_state, "superseded");
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_obligation_balances_v2 WHERE obligation_id='obl-lineage'").get().c, 0);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_obligation_balances_v2 WHERE obligation_id='obl-lineage-correction'").get().c, 1);

  obligation(db, { id: "obl-lineage-reverse-source", direction: "payable", amount: 50_000 });
  obligation(db, {
    id: "obl-lineage-reversal",
    direction: "payable",
    amount: 50_000,
    effectType: "reversal",
    reversalOf: "obl-lineage-reverse-source",
  });
  db.prepare("UPDATE finance_obligations_v2 SET recognition_state='reversed',revision=1 WHERE id='obl-lineage-reverse-source'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_obligation_effective_states_v2 WHERE id='obl-lineage-reverse-source'").get().effective_state, "reversed");
  assert.equal(db.prepare("SELECT effective_state FROM finance_obligation_effective_states_v2 WHERE id='obl-lineage-reversal'").get().effective_state, "lineage_reversal");

  bankFact(db, { id: "bank-lineage", accountId, direction: "outflow", amount: 200_000 });
  assert.throws(
    () => db.prepare("UPDATE finance_bank_facts_v2 SET record_state='superseded',revision=1 WHERE id='bank-lineage'").run(),
    /superseded bank fact state requires canonical successor/,
  );
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id='bank-lineage'").get().c, 1);
  assert.throws(
    () => bankFact(db, {
      id: "bank-lineage-bad-reversal",
      accountId,
      direction: "outflow",
      amount: 200_000,
      effectType: "reversal",
      reversalOf: "bank-lineage",
    }),
    /incompatible bank fact reversal lineage/,
  );
  assert.throws(
    () => bankFact(db, {
      id: "bank-lineage-wrong-account",
      accountId: otherAccountId,
      direction: "outflow",
      amount: 210_000,
      supersedes: "bank-lineage",
    }),
    /incompatible bank fact supersession lineage/,
  );
  assert.throws(
    () => bankFact(db, {
      id: "bank-lineage-self",
      accountId,
      direction: "outflow",
      amount: 200_000,
      supersedes: "bank-lineage-self",
    }),
    /incompatible bank fact supersession lineage|CHECK constraint failed/,
  );
  bankFact(db, {
    id: "bank-lineage-reversal",
    accountId,
    direction: "inflow",
    amount: 200_000,
    effectType: "reversal",
    reversalOf: "bank-lineage",
  });
  assert.throws(
    () => bankFact(db, {
      id: "bank-lineage-conflict",
      accountId,
      direction: "outflow",
      amount: 210_000,
      supersedes: "bank-lineage",
    }),
    /bank fact predecessor already has canonical replacement/,
  );
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id IN ('bank-lineage','bank-lineage-reversal')").get().c, 2);

  bankFact(db, { id: "bank-supersede-source", accountId, direction: "outflow", amount: 300_000 });
  bankFact(db, { id: "bank-supersede-successor", accountId, direction: "outflow", amount: 310_000, supersedes: "bank-supersede-source" });
  db.prepare("UPDATE finance_bank_facts_v2 SET record_state='superseded',revision=1 WHERE id='bank-supersede-source'").run();
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id='bank-supersede-source'").get().c, 0);
  db.prepare("UPDATE finance_bank_facts_v2 SET record_state='active',revision=2 WHERE id='bank-supersede-source'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_bank_fact_effective_states_v2 WHERE id='bank-supersede-source'").get().effective_state, "superseded");
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id='bank-supersede-successor'").get().c, 1);

  const provider = party(db, "party-lineage-provider");
  openCommitment(db, { id: "commit-lineage", amount: 400_000, partyId: provider });
  assert.throws(
    () => db.prepare("UPDATE finance_open_commitments_v2 SET status='reversed',revision=1 WHERE id='commit-lineage'").run(),
    /reversed commitment state requires canonical reversal/,
  );
  assert.throws(
    () => db.prepare("UPDATE finance_open_commitments_v2 SET status='superseded',revision=1 WHERE id='commit-lineage'").run(),
    /superseded commitment state requires canonical successor/,
  );
  assert.throws(
    () => openCommitment(db, {
      id: "commit-lineage-bad-reversal",
      amount: 399_000,
      partyId: provider,
      reversalOf: "commit-lineage",
    }),
    /incompatible commitment reversal lineage/,
  );
  assert.throws(
    () => openCommitment(db, {
      id: "commit-lineage-self",
      amount: 400_000,
      partyId: provider,
      reversalOf: "commit-lineage-self",
    }),
    /incompatible commitment reversal lineage|CHECK constraint failed/,
  );
  openCommitment(db, { id: "commit-lineage-correction", amount: 450_000, partyId: provider, supersedes: "commit-lineage" });
  assert.throws(
    () => openCommitment(db, {
      id: "commit-lineage-conflict",
      amount: 400_000,
      partyId: provider,
      reversalOf: "commit-lineage",
    }),
    /commitment predecessor already has canonical replacement/,
  );
  db.prepare("UPDATE finance_open_commitments_v2 SET status='superseded',revision=1 WHERE id='commit-lineage'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_open_commitment_effective_states_v2 WHERE id='commit-lineage'").get().effective_state, "superseded");
  db.prepare("UPDATE finance_open_commitments_v2 SET status='open',revision=2 WHERE id='commit-lineage'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_open_commitment_effective_states_v2 WHERE id='commit-lineage'").get().effective_state, "superseded");
  assert.equal(db.prepare("SELECT effective_state FROM finance_open_commitment_effective_states_v2 WHERE id='commit-lineage-correction'").get().effective_state, "open");

  openCommitment(db, { id: "commit-reverse-source", amount: 50_000, partyId: provider });
  openCommitment(db, { id: "commit-reversal", amount: 50_000, partyId: provider, reversalOf: "commit-reverse-source" });
  db.prepare("UPDATE finance_open_commitments_v2 SET status='reversed',revision=1 WHERE id='commit-reverse-source'").run();
  assert.equal(db.prepare("SELECT effective_state FROM finance_open_commitment_effective_states_v2 WHERE id='commit-reverse-source'").get().effective_state, "reversed");
  assert.equal(db.prepare("SELECT effective_state FROM finance_open_commitment_effective_states_v2 WHERE id='commit-reversal'").get().effective_state, "lineage_reversal");
});

test("open commitments preserve confirmed, estimated, and unpriced states without fake zero", () => {
  const db = fullDb();
  const provider = party(db, "party-provider");
  vehicleCycle(db, "VEH-COMMIT", "CYCLE-COMMIT");
  for (const row of [
    { id: "commit-confirmed", state: "confirmed", amount: 900_000 },
    { id: "commit-estimated", state: "estimated", amount: 700_000 },
    { id: "commit-unpriced", state: "unpriced", amount: null },
  ]) {
    const receiptId = receipt(db, `receipt-${row.id}`);
    db.prepare(`INSERT INTO finance_open_commitments_v2
      (id,commitment_type,amount_state,amount_rial,party_id,party_resolution_state,cycle_scope_state,
       business_occurred_at,follow_up_owner_subject_id,follow_up_due_at,idempotency_receipt_id,
       source_type,source_reference,created_by_subject_id)
      VALUES (?,'provider_work',?,?,?,'linked','linked','2026-08-19','subject-finance','2026-08-26',?,
       'provider-interface','provider-job-1','subject-test')`)
      .run(row.id, row.state, row.amount, provider, receiptId);
    db.prepare("INSERT INTO finance_commitment_cycles_v2 (commitment_id,ownership_cycle_id,reserved_amount_rial) VALUES (?,?,?)")
      .run(row.id, "CYCLE-COMMIT", row.amount);
  }
  assert.equal(db.prepare("SELECT amount_rial FROM finance_open_commitments_v2 WHERE id='commit-unpriced'").get().amount_rial, null);
  vehicleCycle(db, "VEH-COMMIT-SECOND", "CYCLE-COMMIT-SECOND");
  assert.throws(
    () => db.prepare("INSERT INTO finance_commitment_cycles_v2 (commitment_id,ownership_cycle_id,reserved_amount_rial) VALUES ('commit-unpriced','CYCLE-COMMIT-SECOND',0)").run(),
    /unpriced commitment cannot reserve a money amount/,
  );
  assert.throws(() => {
    const r = receipt(db, "receipt-fake-zero");
    db.prepare(`INSERT INTO finance_open_commitments_v2
      (id,commitment_type,amount_state,amount_rial,party_resolution_state,cycle_scope_state,
       business_occurred_at,follow_up_owner_subject_id,follow_up_due_at,idempotency_receipt_id,
       source_type,source_reference,created_by_subject_id)
      VALUES ('commit-invalid','provider_work','unpriced',0,'unresolved','unresolved','2026-08-19',
       'subject-finance','2026-08-26',?,'synthetic','fixture','subject-test')`).run(r);
  }, /CHECK constraint failed/);
});

test("current accounts are derived and repeated ownership cycles stay economically isolated", () => {
  const db = fullDb();
  const manager = party(db, "party-manager");
  const accountOwner = party(db, "party-account-owner");
  const accountId = account(db, "account-current", accountOwner);
  db.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES ('VEH-RETURN','Vehicle Return','TEMP-RETURN','ورود','موجود','green','داخل مجموعه',0)`).run();
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,closed_on,status,created_by)
    VALUES ('CYCLE-ONE','VEH-RETURN',1,'مالکیتی','2026-01-01','2026-03-01','بسته','test')`).run();
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES ('CYCLE-TWO','VEH-RETURN',2,'مالکیتی','2026-05-01','فعال','test')`).run();
  obligation(db, { id: "manager-funded-one", direction: "payable", amount: 400_000 });
  obligation(db, { id: "manager-funded-two", direction: "payable", amount: 600_000 });
  linkCurrentAccountParty(db, "manager-funded-one", manager);
  linkCurrentAccountParty(db, "manager-funded-two", manager);
  db.prepare("INSERT INTO finance_obligation_cycles_v2 (obligation_id,ownership_cycle_id,attributed_amount_rial) VALUES ('manager-funded-one','CYCLE-ONE',400000)").run();
  db.prepare("INSERT INTO finance_obligation_cycles_v2 (obligation_id,ownership_cycle_id,attributed_amount_rial) VALUES ('manager-funded-two','CYCLE-TWO',600000)").run();
  bankFact(db, { id: "manager-reimbursement", accountId, direction: "outflow", amount: 250_000 });
  allocation(db, { id: "manager-reimbursement-allocation", bankFactId: "manager-reimbursement", obligationId: "manager-funded-one", amount: 250_000 });
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='finance_current_accounts_general_v2'").get(), undefined);
  assert.deepEqual(
    plain(db.prepare("SELECT obligation_count,receivable_rial,payable_rial,net_position_rial FROM finance_current_accounts_general_v2 WHERE party_id=?").get(manager)),
    { obligation_count: 2, receivable_rial: 0, payable_rial: 750_000, net_position_rial: -750_000 },
  );
  const cycles = db.prepare(`SELECT ownership_cycle_id,SUM(attributed_amount_rial) amount
    FROM finance_cycle_economic_attribution_v2 GROUP BY ownership_cycle_id ORDER BY ownership_cycle_id`).all().map(plain);
  assert.deepEqual(cycles, [
    { ownership_cycle_id: "CYCLE-ONE", amount: 400_000 },
    { ownership_cycle_id: "CYCLE-TWO", amount: 600_000 },
  ]);
});

test("internal transfers create no income or expense and require a separately proven fee obligation", () => {
  const db = fullDb();
  const owner = party(db, "party-transfer-owner");
  const source = account(db, "account-transfer-source", owner);
  const destination = account(db, "account-transfer-destination", owner);
  bankFact(db, { id: "transfer-out", accountId: source, direction: "outflow", amount: 1_000_000 });
  bankFact(db, { id: "transfer-in", accountId: destination, direction: "inflow", amount: 1_000_000 });
  const transferReceipt = receipt(db, "receipt-transfer");
  db.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
    (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,idempotency_receipt_id,created_by_subject_id)
    VALUES ('transfer-pair','transfer-out','transfer-in','confirmed',?,'subject-test')`).run(transferReceipt);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_obligations_v2").get().c, 0);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM finance_current_accounts_general_v2").get().c, 0);

  bankFact(db, { id: "transfer-mismatch-out", accountId: source, direction: "outflow", amount: 1_000_000 });
  bankFact(db, { id: "transfer-mismatch-in", accountId: destination, direction: "inflow", amount: 900_000 });
  const candidateReceipt = receipt(db, "receipt-transfer-mismatch-candidate");
  db.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
    (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,idempotency_receipt_id,created_by_subject_id)
    VALUES ('transfer-mismatch-candidate','transfer-mismatch-out','transfer-mismatch-in','candidate',?,'subject-test')`)
    .run(candidateReceipt);
  assert.throws(
    () => db.prepare(`UPDATE finance_internal_transfer_pairs_v2
      SET pair_state='confirmed',revision=1 WHERE id='transfer-mismatch-candidate'`).run(),
    /confirmed internal transfer requires equal principal amounts/,
  );
  db.prepare(`UPDATE finance_internal_transfer_pairs_v2
    SET pair_state='needs_review',revision=1 WHERE id='transfer-mismatch-candidate'`).run();
  assert.equal(db.prepare("SELECT pair_state FROM finance_internal_transfer_pairs_v2 WHERE id='transfer-mismatch-candidate'").get().pair_state, "needs_review");

  bankFact(db, { id: "transfer-fee-mismatch-out", accountId: source, direction: "outflow", amount: 1_000_000 });
  bankFact(db, { id: "transfer-fee-mismatch-in", accountId: destination, direction: "inflow", amount: 800_000 });
  const validFee = obligation(db, {
    id: "transfer-proven-fee",
    direction: "payable",
    amount: 200_000,
    obligationType: "bank_fee",
  });
  const feeMismatchReceipt = receipt(db, "receipt-transfer-fee-mismatch");
  assert.throws(
    () => db.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
      (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,fee_obligation_id,idempotency_receipt_id,created_by_subject_id)
      VALUES ('transfer-fee-mismatch','transfer-fee-mismatch-out','transfer-fee-mismatch-in','confirmed',?,?,'subject-test')`)
      .run(validFee, feeMismatchReceipt),
    /confirmed internal transfer requires equal principal amounts/,
  );

  bankFact(db, { id: "transfer-invalid-fee-out", accountId: source, direction: "outflow", amount: 500_000 });
  bankFact(db, { id: "transfer-invalid-fee-in", accountId: destination, direction: "inflow", amount: 500_000 });
  assert.throws(() => {
    const invalidFee = obligation(db, { id: "not-a-fee", direction: "payable", amount: 1_000 });
    const r = receipt(db, "receipt-transfer-invalid-fee");
    db.prepare(`INSERT INTO finance_internal_transfer_pairs_v2
      (id,outflow_bank_fact_id,inflow_bank_fact_id,pair_state,fee_obligation_id,idempotency_receipt_id,created_by_subject_id)
      VALUES ('transfer-pair-invalid','transfer-invalid-fee-out','transfer-invalid-fee-in','confirmed',?,?,'subject-test')`).run(invalidFee, r);
  }, /internal transfer fee requires explicit bank-fee obligation/);
});

test("Manager-Private facts, details, evidence, obligations, and allocations do not change general result cardinality", () => {
  const db = fullDb();
  const owner = party(db, "party-private-owner");
  const currentParty = party(db, "party-private-current");
  const generalAccount = account(db, "account-general", owner);
  const privateAccount = account(db, "account-private", owner, "manager_private");
  bankFact(db, { id: "bank-general", accountId: generalAccount, direction: "outflow", amount: 100_000 });
  obligation(db, { id: "obl-general", direction: "payable", amount: 100_000 });
  linkCurrentAccountParty(db, "obl-general", currentParty);
  const before = {
    financialAccounts: db.prepare("SELECT COUNT(*) c FROM finance_accounts_general_v2").get().c,
    bankRows: db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_residuals_general_v2").get().c,
    accountRows: db.prepare("SELECT COUNT(*) c FROM finance_current_accounts_general_v2").get().c,
    evidenceRows: db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_evidence_general_v2").get().c,
  };
  bankFact(db, { id: "bank-private", accountId: privateAccount, direction: "outflow", amount: 900_000, privacyClass: "manager_private" });
  db.prepare(`INSERT INTO finance_bank_fact_evidence_v2
    (id,bank_fact_id,evidence_type,evidence_reference,evidence_hash,sensitivity)
    VALUES ('private-evidence','bank-private','statement','private-ref','private-hash','manager_private')`).run();
  obligation(db, { id: "obl-private", direction: "payable", amount: 900_000, sensitivity: "manager_private" });
  assert.throws(
    () => db.prepare(`INSERT INTO finance_obligation_private_details_v2
      (obligation_id,private_purpose,created_by_subject_id)
      VALUES ('obl-general','must fail','subject-manager')`).run(),
    /private finance detail requires manager-private obligation/,
  );
  db.prepare(`INSERT INTO finance_obligation_private_details_v2
    (obligation_id,private_purpose,private_note,private_relationship_context,created_by_subject_id)
    VALUES ('obl-private','private purpose','private note','private relationship','subject-manager')`).run();
  assert.throws(
    () => db.prepare(`UPDATE finance_obligation_private_details_v2
      SET obligation_id='obl-general',revision=1 WHERE obligation_id='obl-private'`).run(),
    /private finance detail requires manager-private obligation/,
  );
  assert.throws(
    () => db.prepare(`UPDATE finance_obligations_v2
      SET sensitivity='financial',revision=1 WHERE id='obl-private'`).run(),
    /manager-private obligation has private finance detail/,
  );
  linkCurrentAccountParty(db, "obl-private", currentParty);
  allocation(db, { id: "alloc-private", bankFactId: "bank-private", obligationId: "obl-private", amount: 900_000 });
  assert.throws(
    () => bankFact(db, { id: "bank-private-account-leak", accountId: privateAccount, direction: "inflow", amount: 1 }),
    /bank fact privacy must match financial account/,
  );
  obligation(db, { id: "obl-private-unallocated", direction: "payable", amount: 10, sensitivity: "manager_private" });
  assert.throws(
    () => allocation(db, { id: "alloc-privacy-leak", bankFactId: "bank-general", obligationId: "obl-private-unallocated", amount: 1 }),
    /allocation privacy boundary mismatch/,
  );
  assert.deepEqual({
    financialAccounts: db.prepare("SELECT COUNT(*) c FROM finance_accounts_general_v2").get().c,
    bankRows: db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_residuals_general_v2").get().c,
    accountRows: db.prepare("SELECT COUNT(*) c FROM finance_current_accounts_general_v2").get().c,
    evidenceRows: db.prepare("SELECT COUNT(*) c FROM finance_bank_fact_evidence_general_v2").get().c,
  }, before);
  const generalColumns = db.prepare("PRAGMA table_info(finance_bank_fact_residuals_general_v2)").all().map((row) => row.name);
  for (const privateColumn of ["private_purpose", "private_note", "private_relationship_context", "privacy_class"]) {
    assert.equal(generalColumns.includes(privateColumn), false);
  }
  assert.deepEqual(
    plain(db.prepare("SELECT obligation_count,payable_rial FROM finance_current_accounts_general_v2 WHERE party_id=?").get(currentParty)),
    { obligation_count: 1, payable_rial: 100_000 },
  );
});

test("idempotency keys conflict deterministically and revisions cannot skip", () => {
  const db = fullDb();
  receipt(db, "receipt-idempotency");
  assert.throws(() => db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES ('receipt-conflict','test.receipt-idempotency','idem:receipt-idempotency','sha256:different','completed','subject-test')`).run(), /UNIQUE constraint failed/);
  const owner = party(db, "party-revision-owner");
  account(db, "account-revision", owner);
  assert.throws(() => db.prepare("UPDATE finance_accounts_v2 SET revision=2 WHERE id='account-revision'").run(), /revision must increment by one/);
  db.prepare("UPDATE finance_accounts_v2 SET status='suspended',revision=1,updated_at=CURRENT_TIMESTAMP WHERE id='account-revision'").run();
  assert.equal(db.prepare("SELECT revision FROM finance_accounts_v2 WHERE id='account-revision'").get().revision, 1);
  assert.throws(
    () => db.prepare("UPDATE finance_accounts_v2 SET legal_owner_party_id='party-revision-owner',revision=2 WHERE id='account-revision'").run(),
    /financial account identity requires supersede/,
  );
});
