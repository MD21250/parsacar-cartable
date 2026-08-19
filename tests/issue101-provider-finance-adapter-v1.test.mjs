import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { ContractViolation } from "../src/contracts/party-event-money-time-v1.js";
import {
  createFinance0034Repository,
  createProviderFinanceGeneralAllocationAdapter,
} from "../src/providers/index.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const providerPartyId = "party-provider-chagini";
const providerProfileId = "provider-profile-chagini";
const eventTime = Object.freeze({
  precision: "instant",
  occurredAt: "2026-08-19T10:30:00+03:30",
  recordedAt: "2026-08-19T10:35:00+03:30",
  timezone: "Asia/Tehran",
});
const actors = Object.freeze([
  { role: "recorder", party: { partyId: "party-recorder" }, authSubjectId: "provider-payload-recorder" },
  { role: "approver", party: { partyId: "party-approver" }, authSubjectId: "provider-payload-approver" },
  { role: "performer", party: { partyId: providerPartyId } },
]);
const proposer = Object.freeze({
  party: { partyId: "party-proposer" },
  authSubjectId: "provider-payload-proposer",
});

function fullDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const filename of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    db.exec(fs.readFileSync(path.join(drizzleDir, filename), "utf8"));
  }
  return db;
}

function financeReceipt(db, id) {
  db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?, 'completed','subject-synthetic-seed')`)
    .run(`receipt-${id}`, `synthetic.${id}`, `synthetic-key:${id}`, `synthetic-fingerprint:${id}`);
  return `receipt-${id}`;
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
    VALUES (?,?,?,'ورود','موجود','green','داخل مجموعه',0)`).run(vehicleId, vehicleId, `TEST-${vehicleId}`);
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES (?,?,?,'مالکیتی','2026-08-01','فعال','synthetic-test')`).run(cycleId, vehicleId, number);
}

function account(db, id, privacyClass = "financial") {
  const owner = party(db, `party-owner-${id}`);
  db.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,identifier_fingerprint,
     privacy_class,status,idempotency_receipt_id,source_type,source_reference,created_by_subject_id)
    VALUES (?,'bank',?,?,?,?,?,'active',?,'synthetic',?,'subject-synthetic-seed')`)
    .run(
      id,
      id,
      owner,
      `canonical:${id}`,
      `identifier:${id}`,
      privacyClass,
      financeReceipt(db, `account-${id}`),
      `account:${id}`,
    );
  return id;
}

function bankFact(db, {
  id,
  accountId,
  amount,
  revision = 0,
  privacyClass = "financial",
  effectType = "posting",
}) {
  db.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,posting_at,source_type,source_reference,
     source_artifact_hash,source_row_key,source_row_hash,source_identity_key,source_fingerprint,
     privacy_class,revision,idempotency_receipt_id,created_by_subject_id)
    VALUES (?,?,'outflow',?,?,'2026-08-19T10:00:00+03:30','synthetic',?,?,?,?,?,?,?, ?,?,'subject-synthetic-seed')`)
    .run(
      id,
      accountId,
      effectType,
      amount,
      `bank:${id}`,
      `artifact:${id}`,
      `row:${id}`,
      `row-hash:${id}`,
      `identity:${id}`,
      `fingerprint:${id}`,
      privacyClass,
      revision,
      financeReceipt(db, `bank-${id}`),
    );
}

function obligation(db, {
  id,
  amount,
  vehicleId,
  cycleId,
  revision = 0,
  sensitivity = "financial",
  provider = providerPartyId,
}) {
  db.prepare(`INSERT INTO finance_obligations_v2
    (id,record_kind,direction,effect_type,obligation_type,amount_rial,recognition_state,
     party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,revision,
     idempotency_receipt_id,source_type,source_reference,created_by_subject_id)
    VALUES (?,'claim','payable','recognition','provider_service_claim',?,'confirmed',
      'linked','linked','2026-08-19T09:00:00+03:30',?,?,?,'synthetic',?,'subject-synthetic-seed')`)
    .run(id, amount, sensitivity, revision, financeReceipt(db, `obligation-${id}`), `provider-claim:${id}`);
  for (const role of ["provider", "creditor", "current_account_party"]) {
    db.prepare(`INSERT INTO finance_obligation_parties_v2
      (obligation_id,party_id,party_role) VALUES (?,?,?)`).run(id, provider, role);
  }
  db.prepare(`INSERT INTO finance_obligation_cycles_v2
    (obligation_id,ownership_cycle_id,attributed_amount_rial,attribution_state)
    VALUES (?,?,?,'linked')`).run(id, cycleId, amount);
  assert.equal(
    db.prepare("SELECT vehicle_id FROM vehicle_ownership_cycles WHERE id=?").get(cycleId).vehicle_id,
    vehicleId,
  );
}

function money(amount, inputUnit = "RIAL") {
  return { amount, currency: "IRR", inputUnit };
}

function target({ claimId, obligationId, serviceOrderId, vehicleId, cycleId }) {
  return {
    providerClaimId: claimId,
    approvalState: "approved",
    obligationId,
    serviceOrderRef: {
      serviceOrderId,
      vehicleAssetId: vehicleId,
      ownershipCycleId: cycleId,
      providerRef: {
        providerProfileId,
        providerParty: { partyId: providerPartyId },
      },
    },
    sensitivity: "financial",
  };
}

function allocation({ lineKey, claimId, bankFactId, obligationId, amount }) {
  return {
    allocationLineKey: lineKey,
    providerClaimId: claimId,
    bankFactId,
    obligationId,
    bankFactDirection: "outflow",
    obligationDirection: "payable",
    sensitivity: "financial",
    effectType: "apply",
    amount: money(amount),
  };
}

function settlement({
  id,
  targets,
  allocations,
  residuals,
  overrides = {},
}) {
  return {
    providerRef: {
      providerProfileId,
      providerParty: { partyId: providerPartyId },
    },
    providerParty: { partyId: providerPartyId },
    sensitivity: "financial",
    claimTargets: targets,
    residualExpectations: residuals.map((item) => ({
      bankFactId: item.bankFactId,
      expectedRevision: item.expectedRevision,
      expectedUnallocatedAmountBefore: money(item.before),
      expectedUnallocatedAmountAfter: money(item.after),
    })),
    allocations,
    actors,
    proposer,
    eventTime,
    command: {
      commandType: "provider.settlement.create",
      mutation: "create",
      idempotencyKey: `provider.settlement:${id}`,
    },
    ...overrides,
  };
}

function expectedObligations(items) {
  return items.map(({ obligationId, revision, outstanding }) => ({
    obligationId,
    expectedRevision: revision,
    expectedOutstandingAmount: money(outstanding),
  }));
}

function sqliteAtomicPort(db) {
  const client = {
    async readOne(sql, parameters = []) {
      return db.prepare(sql).get(...parameters);
    },
    async readAll(sql, parameters = []) {
      return db.prepare(sql).all(...parameters);
    },
    async run(sql, parameters = []) {
      return db.prepare(sql).run(...parameters);
    },
  };
  return {
    ...client,
    async transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await work(client);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function trustedSecurity(overrides = {}) {
  const state = {
    physicalKey: overrides.physicalKey ?? "security-physical-subject-a:provider-allocation-1",
    fingerprint: overrides.fingerprint ?? "security-request-fingerprint-1",
    canonicalSubjectId: overrides.canonicalSubjectId ?? "auth-subject-canonical-a",
    canonicalAuditActorSubjectId: overrides.canonicalAuditActorSubjectId ?? "audit-actor-canonical-a",
  };
  const calls = [];
  return {
    state,
    calls,
    boundary: {
      async authorizeGeneralFinanceRead(request) {
        calls.push({ method: "read", request });
        return Object.freeze({ scope: "general_finance", readAuthority: "granted" });
      },
      async authorizeGeneralProviderAllocation(request) {
        calls.push({ method: "allocation", request });
        return Object.freeze({
          scope: "general_finance",
          providerCommandAuthority: "granted",
          financeAllocationAuthority: "granted",
          canonicalSubjectId: state.canonicalSubjectId,
          canonicalAuditActorSubjectId: state.canonicalAuditActorSubjectId,
          idempotency: Object.freeze({
            physicalScopedIdempotencyKey: state.physicalKey,
            requestFingerprint: state.fingerprint,
          }),
        });
      },
    },
  };
}

function harness(db, security = trustedSecurity()) {
  let id = 0;
  const repository = createFinance0034Repository({
    financeAtomicPort: sqliteAtomicPort(db),
    idFactory(kind) {
      id += 1;
      return `provider-finance-test:${kind}:${id}`;
    },
  });
  return {
    repository,
    security,
    adapter: createProviderFinanceGeneralAllocationAdapter({
      repository,
      securityBoundary: security.boundary,
    }),
  };
}

function violation(code, status = undefined) {
  return (error) => error instanceof ContractViolation
    && error.code === code
    && (status === undefined || error.status === status);
}

function basicFixture({ bankAmount = 100, obligationAmount = 100, bankRevision = 3, obligationRevision = 2 } = {}) {
  const db = fullDb();
  party(db, providerPartyId);
  party(db, "party-recorder");
  party(db, "party-approver");
  party(db, "party-proposer");
  vehicleCycle(db, "vehicle-a", "cycle-a");
  account(db, "account-general");
  bankFact(db, { id: "bank-a", accountId: "account-general", amount: bankAmount, revision: bankRevision });
  obligation(db, {
    id: "obligation-a",
    amount: obligationAmount,
    vehicleId: "vehicle-a",
    cycleId: "cycle-a",
    revision: obligationRevision,
  });
  return db;
}

test("General projections consume only canonical 0034 residual and balance views", async () => {
  const db = basicFixture();
  try {
    const { adapter, security } = harness(db);
    const bank = await adapter.getCurrentBankFactResidualProjection({
      securityContext: { opaque: "SDR-v1.2" },
      bankFactId: "bank-a",
    });
    const obligationBalance = await adapter.getObligationBalanceProjection({
      securityContext: { opaque: "SDR-v1.2" },
      obligationId: "obligation-a",
      providerPartyId,
    });
    assert.equal(bank.source, "finance_bank_fact_residuals_general_v2");
    assert.equal(bank.grossAmount.amountRial, 100);
    assert.equal(bank.unallocatedAmount.amountRial, 100);
    assert.equal(obligationBalance.source, "finance_obligation_balances_general_v2");
    assert.equal(obligationBalance.outstandingAmount.amountRial, 100);
    assert.equal("paidAmount" in obligationBalance, false);
    assert.equal(security.calls.filter((call) => call.method === "read").length, 2);
    await assert.rejects(() => adapter.getObligationBalanceProjection({
      securityContext: { opaque: "SDR-v1.2" },
      obligationId: "obligation-a",
      providerPartyId: "party-wrong-provider",
    }), violation("GENERAL_FINANCE_RECORD_NOT_AVAILABLE", 404));
  } finally {
    db.close();
  }
});

test("one canonical Bank Fact allocates atomically to many Provider obligations", async () => {
  const db = fullDb();
  try {
    party(db, providerPartyId);
    party(db, "party-recorder");
    party(db, "party-approver");
    party(db, "party-proposer");
    vehicleCycle(db, "vehicle-a", "cycle-a");
    account(db, "account-general");
    bankFact(db, { id: "bank-many", accountId: "account-general", amount: 100, revision: 4 });
    obligation(db, { id: "obligation-60", amount: 60, vehicleId: "vehicle-a", cycleId: "cycle-a", revision: 1 });
    obligation(db, { id: "obligation-40", amount: 40, vehicleId: "vehicle-a", cycleId: "cycle-a", revision: 2 });
    const { adapter } = harness(db);
    const targets = [
      target({ claimId: "claim-60", obligationId: "obligation-60", serviceOrderId: "order-60", vehicleId: "vehicle-a", cycleId: "cycle-a" }),
      target({ claimId: "claim-40", obligationId: "obligation-40", serviceOrderId: "order-40", vehicleId: "vehicle-a", cycleId: "cycle-a" }),
    ];
    const result = await adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: "one-to-many",
        targets,
        allocations: [
          allocation({ lineKey: "line-60", claimId: "claim-60", bankFactId: "bank-many", obligationId: "obligation-60", amount: 60 }),
          allocation({ lineKey: "line-40", claimId: "claim-40", bankFactId: "bank-many", obligationId: "obligation-40", amount: 40 }),
        ],
        residuals: [{ bankFactId: "bank-many", expectedRevision: 4, before: 100, after: 0 }],
      }),
      expectedObligations: expectedObligations([
        { obligationId: "obligation-60", revision: 1, outstanding: 60 },
        { obligationId: "obligation-40", revision: 2, outstanding: 40 },
      ]),
    });
    assert.equal(result.state, "applied");
    assert.equal(result.allocations.length, 2);
    assert.equal(result.bankFactResiduals[0].unallocatedAmount.amountRial, 0);
    assert.deepEqual(result.obligationBalances.map((item) => item.outstandingAmount.amountRial).sort(), [0, 0]);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 2);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_audit_events_v2 WHERE target_kind='allocation'").get().count, 2);
  } finally {
    db.close();
  }
});

test("many canonical Bank Facts allocate to one obligation through sequential API sessions", async () => {
  const db = fullDb();
  try {
    party(db, providerPartyId);
    party(db, "party-recorder");
    party(db, "party-approver");
    party(db, "party-proposer");
    vehicleCycle(db, "vehicle-a", "cycle-a");
    account(db, "account-general");
    bankFact(db, { id: "bank-first", accountId: "account-general", amount: 30, revision: 1 });
    bankFact(db, { id: "bank-second", accountId: "account-general", amount: 70, revision: 1 });
    obligation(db, { id: "obligation-100", amount: 100, vehicleId: "vehicle-a", cycleId: "cycle-a", revision: 5 });
    const security = trustedSecurity();
    const { adapter } = harness(db, security);
    const onlyTarget = target({
      claimId: "claim-100",
      obligationId: "obligation-100",
      serviceOrderId: "order-100",
      vehicleId: "vehicle-a",
      cycleId: "cycle-a",
    });
    await adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "subject-a" },
      settlement: settlement({
        id: "many-to-one-first",
        targets: [onlyTarget],
        allocations: [allocation({
          lineKey: "first",
          claimId: "claim-100",
          bankFactId: "bank-first",
          obligationId: "obligation-100",
          amount: 30,
        })],
        residuals: [{ bankFactId: "bank-first", expectedRevision: 1, before: 30, after: 0 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-100", revision: 5, outstanding: 100 }]),
    });
    security.state.physicalKey = "security-physical-subject-a:provider-allocation-2";
    security.state.fingerprint = "security-request-fingerprint-2";
    const second = await adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "subject-a" },
      settlement: settlement({
        id: "many-to-one-second",
        targets: [onlyTarget],
        allocations: [allocation({
          lineKey: "second",
          claimId: "claim-100",
          bankFactId: "bank-second",
          obligationId: "obligation-100",
          amount: 70,
        })],
        residuals: [{ bankFactId: "bank-second", expectedRevision: 1, before: 70, after: 0 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-100", revision: 5, outstanding: 70 }]),
    });
    assert.equal(second.obligationBalances[0].outstandingAmount.amountRial, 0);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2 WHERE obligation_id='obligation-100'").get().count, 2);
  } finally {
    db.close();
  }
});

test("Finance over-allocation aborts and rolls back receipt, allocation, and audit together", async () => {
  const db = basicFixture({ bankAmount: 100, obligationAmount: 50 });
  try {
    const { adapter } = harness(db);
    const request = {
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: "rollback",
        targets: [target({ claimId: "claim-a", obligationId: "obligation-a", serviceOrderId: "order-a", vehicleId: "vehicle-a", cycleId: "cycle-a" })],
        allocations: [allocation({ lineKey: "too-much", claimId: "claim-a", bankFactId: "bank-a", obligationId: "obligation-a", amount: 60 })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 40 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 2, outstanding: 50 }]),
    };
    await assert.rejects(() => adapter.submitProviderAllocationIntent(request), violation("FINANCE_ALLOCATION_OVERALLOCATION", 409));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_audit_events_v2 WHERE target_kind='allocation'").get().count, 0);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_idempotency_receipts_v2 WHERE command_type='provider.finance.allocate.general.v1'").get().count, 0);
  } finally {
    db.close();
  }
});

test("stale Bank Fact revision/residual and stale obligation state create no Finance effect", async () => {
  const db = basicFixture();
  try {
    const { adapter } = harness(db);
    const targetA = target({ claimId: "claim-a", obligationId: "obligation-a", serviceOrderId: "order-a", vehicleId: "vehicle-a", cycleId: "cycle-a" });
    const base = {
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: "stale",
        targets: [targetA],
        allocations: [allocation({ lineKey: "line-a", claimId: "claim-a", bankFactId: "bank-a", obligationId: "obligation-a", amount: 10 })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 2, before: 100, after: 90 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 2, outstanding: 100 }]),
    };
    await assert.rejects(() => adapter.submitProviderAllocationIntent(base), violation("STALE_FINANCE_RESIDUAL", 409));
    const staleObligation = {
      ...base,
      settlement: settlement({
        id: "stale-obligation",
        targets: [targetA],
        allocations: [allocation({ lineKey: "line-b", claimId: "claim-a", bankFactId: "bank-a", obligationId: "obligation-a", amount: 10 })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 90 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 1, outstanding: 100 }]),
    };
    await assert.rejects(() => adapter.submitProviderAllocationIntent(staleObligation), violation("STALE_FINANCE_OBLIGATION", 409));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
  } finally {
    db.close();
  }
});

test("trusted subject-scoped replay is idempotent and conflicting retry is rejected", async () => {
  const db = basicFixture();
  try {
    const security = trustedSecurity();
    const { adapter } = harness(db, security);
    const request = {
      securityContext: { opaque: "canonical-session" },
      settlement: settlement({
        id: "replay",
        targets: [target({ claimId: "claim-a", obligationId: "obligation-a", serviceOrderId: "order-a", vehicleId: "vehicle-a", cycleId: "cycle-a" })],
        allocations: [allocation({ lineKey: "line-a", claimId: "claim-a", bankFactId: "bank-a", obligationId: "obligation-a", amount: 40 })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 60 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 2, outstanding: 100 }]),
    };
    const first = await adapter.submitProviderAllocationIntent(request);
    const replay = await adapter.submitProviderAllocationIntent(request);
    assert.equal(first.state, "applied");
    assert.equal(replay.state, "idempotent_replay");
    assert.equal(replay.allocations[0].financeAllocationId, first.allocations[0].financeAllocationId);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 1);
    security.state.fingerprint = "security-conflicting-fingerprint";
    await assert.rejects(() => adapter.submitProviderAllocationIntent(request), violation("IDEMPOTENCY_KEY_REUSED", 409));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 1);
  } finally {
    db.close();
  }
});

test("unallocated Bank Fact stays unchanged and caller residual context is ignored", async () => {
  const db = basicFixture();
  try {
    const { adapter } = harness(db);
    const result = await adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "SDR-v1.2" },
      financeContext: {
        source: "caller",
        currentResiduals: [{ bankFactId: "bank-a", unallocatedAmount: money(0) }],
      },
      settlement: settlement({
        id: "no-effect",
        targets: [target({ claimId: "claim-a", obligationId: "obligation-a", serviceOrderId: "order-a", vehicleId: "vehicle-a", cycleId: "cycle-a" })],
        allocations: [],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 100 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 2, outstanding: 100 }]),
    });
    assert.equal(result.state, "no_effect");
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
    assert.equal(db.prepare("SELECT unallocated_amount_rial FROM finance_bank_fact_residuals_v2 WHERE bank_fact_id='bank-a'").get().unallocated_amount_rial, 100);
  } finally {
    db.close();
  }
});

test("Provider Party, vehicle, and ownership cycle mismatches are rejected without inference", async () => {
  const db = fullDb();
  try {
    party(db, providerPartyId);
    party(db, "party-other-provider");
    party(db, "party-recorder");
    party(db, "party-approver");
    party(db, "party-proposer");
    vehicleCycle(db, "vehicle-a", "cycle-a");
    account(db, "account-general");
    bankFact(db, { id: "bank-a", accountId: "account-general", amount: 100, revision: 3 });
    obligation(db, {
      id: "obligation-other-provider",
      amount: 100,
      vehicleId: "vehicle-a",
      cycleId: "cycle-a",
      revision: 2,
      provider: "party-other-provider",
    });
    obligation(db, {
      id: "obligation-correct-provider",
      amount: 100,
      vehicleId: "vehicle-a",
      cycleId: "cycle-a",
      revision: 2,
    });
    const { adapter } = harness(db);
    const makeRequest = ({
      obligationId = "obligation-other-provider",
      ownershipCycleId = "cycle-a",
      vehicleAssetId = "vehicle-a",
      id = "provider",
    } = {}) => ({
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: `mismatch-${id}`,
        targets: [target({
          claimId: "claim-a",
          obligationId,
          serviceOrderId: "order-a",
          vehicleId: vehicleAssetId,
          cycleId: ownershipCycleId,
        })],
        allocations: [allocation({ lineKey: "line-a", claimId: "claim-a", bankFactId: "bank-a", obligationId, amount: 10 })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 90 }],
      }),
      expectedObligations: expectedObligations([{ obligationId, revision: 2, outstanding: 100 }]),
    });
    await assert.rejects(() => adapter.submitProviderAllocationIntent(makeRequest()), violation("GENERAL_FINANCE_RECORD_NOT_AVAILABLE", 404));
    await assert.rejects(() => adapter.submitProviderAllocationIntent(makeRequest({
      obligationId: "obligation-correct-provider",
      ownershipCycleId: "cycle-does-not-match",
      id: "cycle",
    })), violation("GENERAL_FINANCE_RECORD_NOT_AVAILABLE", 404));
    await assert.rejects(() => adapter.submitProviderAllocationIntent(makeRequest({
      obligationId: "obligation-correct-provider",
      vehicleAssetId: "vehicle-does-not-match",
      id: "vehicle",
    })), violation("GENERAL_FINANCE_RECORD_NOT_AVAILABLE", 404));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
  } finally {
    db.close();
  }
});

test("canonical audit Actor/Auth Subject come from Security and remain separate from Provider Party", async () => {
  const db = basicFixture();
  try {
    const security = trustedSecurity({
      canonicalSubjectId: "auth-subject-from-security",
      canonicalAuditActorSubjectId: "audit-actor-from-security",
    });
    const { adapter } = harness(db, security);
    await adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: "actor-separation",
        targets: [target({ claimId: "claim-a", obligationId: "obligation-a", serviceOrderId: "order-a", vehicleId: "vehicle-a", cycleId: "cycle-a" })],
        allocations: [allocation({ lineKey: "line-a", claimId: "claim-a", bankFactId: "bank-a", obligationId: "obligation-a", amount: 10 })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 90 }],
      }),
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 2, outstanding: 100 }]),
    });
    assert.equal(
      db.prepare("SELECT created_by_subject_id FROM finance_allocations_v2").get().created_by_subject_id,
      "auth-subject-from-security",
    );
    assert.equal(
      db.prepare("SELECT actor_subject_id FROM finance_audit_events_v2 WHERE target_kind='allocation'").get().actor_subject_id,
      "audit-actor-from-security",
    );
    assert.equal(
      db.prepare("SELECT party_id FROM finance_obligation_parties_v2 WHERE obligation_id='obligation-a' AND party_role='provider'").get().party_id,
      providerPartyId,
    );
    assert.notEqual(providerPartyId, "auth-subject-from-security");
    assert.notEqual(providerPartyId, "audit-actor-from-security");
  } finally {
    db.close();
  }
});

test("General adapter does not expose or accept Manager-Private Finance records", async () => {
  const db = fullDb();
  try {
    party(db, providerPartyId);
    party(db, "party-recorder");
    party(db, "party-approver");
    party(db, "party-proposer");
    vehicleCycle(db, "vehicle-private", "cycle-private");
    account(db, "account-private", "manager_private");
    bankFact(db, {
      id: "bank-private",
      accountId: "account-private",
      amount: 100,
      revision: 1,
      privacyClass: "manager_private",
    });
    obligation(db, {
      id: "obligation-private",
      amount: 100,
      vehicleId: "vehicle-private",
      cycleId: "cycle-private",
      revision: 1,
      sensitivity: "manager_private",
    });
    const { adapter } = harness(db);
    const privateError = await adapter.getCurrentBankFactResidualProjection({
      securityContext: { opaque: "SDR-v1.2" },
      bankFactId: "bank-private",
    }).then(() => null, (error) => error);
    const missingError = await adapter.getCurrentBankFactResidualProjection({
      securityContext: { opaque: "SDR-v1.2" },
      bankFactId: "bank-does-not-exist",
    }).then(() => null, (error) => error);
    assert.equal(privateError.code, "GENERAL_FINANCE_RECORD_NOT_AVAILABLE");
    assert.equal(privateError.status, 404);
    assert.deepEqual(
      { code: privateError.code, status: privateError.status, message: privateError.message, details: privateError.details },
      { code: missingError.code, status: missingError.status, message: missingError.message, details: missingError.details },
    );
    await assert.rejects(() => adapter.getObligationBalanceProjection({
      securityContext: { opaque: "SDR-v1.2" },
      obligationId: "obligation-private",
      providerPartyId,
    }), violation("GENERAL_FINANCE_RECORD_NOT_AVAILABLE", 404));
    await assert.rejects(() => adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: "private",
        targets: [target({
          claimId: "claim-private",
          obligationId: "obligation-private",
          serviceOrderId: "order-private",
          vehicleId: "vehicle-private",
          cycleId: "cycle-private",
        })],
        allocations: [allocation({
          lineKey: "private",
          claimId: "claim-private",
          bankFactId: "bank-private",
          obligationId: "obligation-private",
          amount: 10,
        })],
        residuals: [{ bankFactId: "bank-private", expectedRevision: 1, before: 100, after: 90 }],
        overrides: { sensitivity: "manager_private" },
      }),
      expectedObligations: expectedObligations([{
        obligationId: "obligation-private",
        revision: 1,
        outstanding: 100,
      }]),
    }), violation("GENERAL_FINANCE_RECORD_NOT_AVAILABLE", 404));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
  } finally {
    db.close();
  }
});

test("offset, credit, advance, non-bank, Toman, float, and payload authority are rejected", async () => {
  const db = basicFixture();
  try {
    const { adapter } = harness(db);
    const targetA = target({ claimId: "claim-a", obligationId: "obligation-a", serviceOrderId: "order-a", vehicleId: "vehicle-a", cycleId: "cycle-a" });
    const baseSettlement = settlement({
      id: "unsupported",
      targets: [targetA],
      allocations: [allocation({ lineKey: "line-a", claimId: "claim-a", bankFactId: "bank-a", obligationId: "obligation-a", amount: 10 })],
      residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 90 }],
    });
    const request = (value) => adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "SDR-v1.2" },
      settlement: value,
      expectedObligations: expectedObligations([{ obligationId: "obligation-a", revision: 2, outstanding: 100 }]),
    });
    for (const field of ["offsets", "credits", "advances", "nonBankSettlements"]) {
      await assert.rejects(() => request({ ...baseSettlement, [field]: [{}] }), violation("PROVIDER_NON_BANK_SETTLEMENT_UNSUPPORTED"));
    }
    await assert.rejects(() => request({
      ...baseSettlement,
      allocations: [{ ...baseSettlement.allocations[0], amount: money(1, "TOMAN") }],
    }), violation("FINANCE_ALLOCATION_CANONICAL_IRR_REQUIRED"));
    await assert.rejects(() => request({
      ...baseSettlement,
      allocations: [{ ...baseSettlement.allocations[0], amount: money(1.5) }],
    }), violation("FINANCE_ALLOCATION_CANONICAL_IRR_REQUIRED"));
    await assert.rejects(() => request({
      ...baseSettlement,
      canonicalSubjectId: "caller-subject",
    }), violation("PROVIDER_SERVER_AUTHORITY_FIELD_FORBIDDEN"));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
  } finally {
    db.close();
  }
});

test("Provider command authority alone cannot create an effective Finance allocation", async () => {
  const db = basicFixture();
  try {
    const security = trustedSecurity();
    security.boundary.authorizeGeneralProviderAllocation = async () => Object.freeze({
      scope: "general_finance",
      providerCommandAuthority: "granted",
      financeAllocationAuthority: "denied",
    });
    const { adapter } = harness(db, security);
    await assert.rejects(() => adapter.submitProviderAllocationIntent({
      securityContext: { opaque: "SDR-v1.2" },
      settlement: settlement({
        id: "provider-authority-only",
        targets: [target({
          claimId: "claim-a",
          obligationId: "obligation-a",
          serviceOrderId: "order-a",
          vehicleId: "vehicle-a",
          cycleId: "cycle-a",
        })],
        allocations: [allocation({
          lineKey: "line-a",
          claimId: "claim-a",
          bankFactId: "bank-a",
          obligationId: "obligation-a",
          amount: 10,
        })],
        residuals: [{ bankFactId: "bank-a", expectedRevision: 3, before: 100, after: 90 }],
      }),
      expectedObligations: expectedObligations([{
        obligationId: "obligation-a",
        revision: 2,
        outstanding: 100,
      }]),
    }), violation("GENERAL_FINANCE_ALLOCATION_NOT_AUTHORIZED", 403));
    assert.equal(db.prepare("SELECT COUNT(*) count FROM finance_allocations_v2").get().count, 0);
  } finally {
    db.close();
  }
});
