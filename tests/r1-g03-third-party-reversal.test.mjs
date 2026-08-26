import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const g03 = await import(pathToFileURL(path.join(root, "src", "r1-g03-third-party-reversal.js")).href);
const g05 = await import(pathToFileURL(path.join(root, "src", "r1-g05-closeout-spine.js")).href);

async function importTypeScriptEntrypoint(file) {
  const transpiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? [])
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  assert.deepEqual(errors, [], `TypeScript loader diagnostics for ${file}`);
  const output = transpiled.outputText.replace(/\bfrom\s+(["'])(\.\.?\/[^"']+)\1/g,
    (_match, _quote, specifier) => `from ${JSON.stringify(new URL(specifier, pathToFileURL(file)).href)}`);
  return import(`data:text/javascript;base64,${Buffer.from(output).toString("base64")}`);
}

const worker = (await importTypeScriptEntrypoint(path.join(root, "worker", "index.ts"))).default;
const ORGANIZATION_ID = "synthetic-parsacar-r1-g03";
const AMOUNT_RIAL = 300_000_000;

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir)
    .filter((name) => name.endsWith(".sql") && Number(name.slice(0, 4)) <= 39).sort()) {
    raw.exec(migrationSql(file));
  }
  return { raw, DB: new D1Database(raw) };
}

class D1Statement {
  constructor(owner, sql, args = []) { this.owner = owner; this.raw = owner.raw; this.sql = sql; this.args = args; }
  bind(...args) { return new D1Statement(this.owner, this.sql, args); }
  async first(column) {
    const row = this.raw.prepare(this.sql).get(...this.args) ?? null;
    return column == null ? row : row?.[column] ?? null;
  }
  async all() { return { results: this.raw.prepare(this.sql).all(...this.args) }; }
  async run() {
    if (/^\s*(?:\/\*[\s\S]*?\*\/\s*)?(?:SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(this.sql)) {
      return { success: true, results: this.raw.prepare(this.sql).all(...this.args) };
    }
    const result = this.raw.prepare(this.sql).run(...this.args);
    return { success: true, results: [], meta: { changes: Number(result.changes),
      last_row_id: Number(result.lastInsertRowid) } };
  }
}

class D1Database {
  constructor(raw) { this.raw = raw; this.beforeBatch = null; }
  prepare(sql) { return new D1Statement(this, sql); }
  async batch(statements) {
    const hook = this.beforeBatch;
    this.beforeBatch = null;
    if (hook) await hook();
    this.raw.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      this.lastError = error;
      throw error;
    }
  }
}

function seedAuthorization(raw) {
  for (const role of Object.values(g05.R1_G05_ROLES)) {
    raw.prepare("INSERT INTO authorization_roles (id,label_fa,is_active) VALUES (?,?,1)")
      .run(role, `نقش مصنوعی ${role}`);
  }
  const capabilities = [...new Set([...Object.values(g05.R1_G05_CAPABILITIES),
    ...Object.values(g03.R1_G03_CAPABILITIES)])];
  for (const capability of capabilities) {
    raw.prepare(`INSERT OR IGNORE INTO authorization_capabilities
      (id,description,sensitivity) VALUES (?,?,?)`).run(capability, capability,
      capability.includes("finance") || capability.includes("closeout") ? "financial" : "normal");
  }
  const grants = new Map([
    [g05.R1_G05_ROLES.MANAGEMENT, [g05.R1_G05_CAPABILITIES.ACCESS,
      g05.R1_G05_CAPABILITIES.EVENT_READ, g03.R1_G03_CAPABILITIES.READ]],
    [g05.R1_G05_ROLES.FINANCE, [g05.R1_G05_CAPABILITIES.ACCESS,
      g05.R1_G05_CAPABILITIES.EVENT_READ, g05.R1_G05_CAPABILITIES.FINANCE_READ,
      g05.R1_G05_CAPABILITIES.FINANCE_WRITE, g03.R1_G03_CAPABILITIES.READ,
      g03.R1_G03_CAPABILITIES.WRITE]],
    [g05.R1_G05_ROLES.OPERATIONS, [g05.R1_G05_CAPABILITIES.ACCESS]],
    [g05.R1_G05_ROLES.TECH_ASSIGNED, []],
    [g05.R1_G05_ROLES.SELF_SERVICE, []],
  ]);
  for (const [role, values] of grants) {
    for (const capability of values) raw.prepare(`INSERT INTO authorization_role_capabilities
      (role_id,capability_id) VALUES (?,?)`).run(role, capability);
  }
}

function seedActor(raw, id, role, scopes = []) {
  raw.prepare(`INSERT INTO people (id,full_name,role,access_level,active)
    VALUES (?,?,?,'synthetic-test',1)`).run(id, `کاربر مصنوعی ${id}`, role);
  const membershipId = `membership-${id}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G03')`)
    .run(membershipId, ORGANIZATION_ID, id);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G03')`)
    .run(`role-assignment-${id}`, membershipId, role);
  for (const [kind, objectId] of scopes) {
    raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
      (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
      VALUES (?,?,?,?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G03')`)
      .run(`scope-${id}-${kind}-${objectId}`, membershipId, kind, objectId);
  }
  return { id, fullName: `کاربر مصنوعی ${id}` };
}

function seedSaleEvent(raw, actorId, cycleId = "cycle-g03", vehicleId = "vehicle-g03",
  eventId = "event-g03-sale", occurredOn = "2026-08-10") {
  const receiptId = `receipt-${eventId}`;
  raw.prepare(`INSERT INTO r1_g05_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,
     result_hash,created_by_subject_id,completed_at)
    VALUES (?,'synthetic.event.seed',?,?,'completed','event',?,?,?,CURRENT_TIMESTAMP)`)
    .run(receiptId, receiptId, `${receiptId}-hash`, eventId, `${receiptId}-hash`, actorId);
  raw.prepare(`INSERT INTO domain_records
    (id,domain_type,status,vehicle_id,created_by_user_id,created_by,occurred_on)
    VALUES (?,'r1_g05_closeout_event','OPEN',?,?,?,?)`)
    .run(eventId, vehicleId, actorId, `کاربر مصنوعی ${actorId}`, occurredOn);
  raw.prepare(`INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id) VALUES (?,?)`)
    .run(eventId, cycleId);
  raw.prepare(`INSERT INTO r1_g05_event_envelopes
    (event_id,business_occurred_on,recorded_at,recorder_subject_id,performer_subject_id)
    VALUES (?,?,CURRENT_TIMESTAMP,?,?)`).run(eventId, occurredOn, actorId, actorId);
  raw.prepare(`INSERT INTO r1_g05_event_revisions
    (id,event_id,revision,event_type,attachment_authorization_class,title,description,status,
     command_receipt_id,created_by_subject_id)
    VALUES (?,?,1,'vehicle_sale','financial','فروش مصنوعی G03','Golden flow G03','OPEN',?,?)`)
    .run(`revision-${eventId}`, eventId, receiptId, actorId);
}

function seedCycle(raw, actorId, suffix = "") {
  const vehicleId = `vehicle-g03${suffix}`;
  const cycleId = `cycle-g03${suffix}`;
  const vin = suffix ? "2HGCM82633A004355" : "1HGCM82633A004354";
  raw.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES (?,?,?,'ورود','موجود','green','آزمایشگاه ایزوله',0)`)
    .run(vehicleId, `خودروی مصنوعی G03${suffix}`, `G03-${suffix || "A"}`);
  raw.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES (?,?,?,'تأییدشده','synthetic-g03')`).run(vehicleId, vin, vin.slice(-9));
  raw.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES (?,?,1,'مالکیتی','2026-08-01','فعال','synthetic-g03')`).run(cycleId, vehicleId);
  const receiptId = `seed-cycle-receipt${suffix}`;
  raw.prepare(`INSERT INTO r1_g01_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,result_hash,
     created_by_subject_id,completed_at)
    VALUES (?,'r1_g01.cycle.acquire',?,?,'completed','ownership_cycle',?,?,?,CURRENT_TIMESTAMP)`)
    .run(receiptId, receiptId, `${receiptId}-hash`, cycleId, `${receiptId}-hash`, actorId);
  raw.prepare(`INSERT INTO r1_g01_cycle_entries
    (ownership_cycle_id,vehicle_id,cycle_number,full_vin,entry_kind,opened_on,command_receipt_id,
     created_by_subject_id) VALUES (?,?,1,?,'initial_acquisition','2026-08-01',?,?)`)
    .run(cycleId, vehicleId, vin, receiptId, actorId);
  return { vehicleId, cycleId };
}

function setup() {
  const { raw, DB } = database();
  seedAuthorization(raw);
  const management = seedActor(raw, "subject-management-g03", g05.R1_G05_ROLES.MANAGEMENT,
    [["organization", ORGANIZATION_ID]]);
  const finance = seedActor(raw, "subject-finance-g03", g05.R1_G05_ROLES.FINANCE,
    [["organization", ORGANIZATION_ID]]);
  const operations = seedActor(raw, "subject-operations-g03", g05.R1_G05_ROLES.OPERATIONS,
    [["organization", ORGANIZATION_ID]]);
  const tech = seedActor(raw, "subject-tech-g03", g05.R1_G05_ROLES.TECH_ASSIGNED,
    [["organization", ORGANIZATION_ID]]);
  const selfService = seedActor(raw, "subject-self-g03", g05.R1_G05_ROLES.SELF_SERVICE,
    [["organization", ORGANIZATION_ID]]);
  const { cycleId, vehicleId } = seedCycle(raw, management.id);
  seedSaleEvent(raw, management.id, cycleId, vehicleId);
  for (const [id, name] of [["party-g03-buyer", "Party A مصنوعی"],
    ["party-g03-payer", "Party C مصنوعی"], ["party-g03-owner", "صاحب حساب مصنوعی"]]) {
    raw.prepare(`INSERT INTO contact_entities
      (id,display_name,entity_group,identity_status,active)
      VALUES (?,?,'آزمایشی','تأییدشده',1)`).run(id, name);
  }
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,
     result_hash,created_by_subject_id,completed_at)
    VALUES ('seed-g03-account','synthetic.account.seed','seed-g03-account','seed-g03-account-hash',
      'completed','account','account-pb01',0,'seed-g03-account-hash',?,CURRENT_TIMESTAMP)`)
    .run(finance.id);
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,bank_name,
     masked_identifier,identifier_fingerprint,privacy_class,currency,status,revision,
     idempotency_receipt_id,source_type,source_reference,source_hash,created_by_subject_id)
    VALUES ('account-pb01','bank','PB-01 مصنوعی','party-g03-owner','synthetic:pb01',
      'Synthetic Bank','****0001','sha256:g03-pb01','financial','IRR','active',0,
      'seed-g03-account','synthetic_fixture','PB-01','sha256:g03-account',?)`).run(finance.id);
  return { raw, DB, env: { DB }, management, finance, operations, tech, selfService,
    cycleId, vehicleId };
}

async function call(state, actor, method, pathname, body, key) {
  const headers = new Headers();
  let requestBody;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (key) headers.set("idempotency-key", key);
  const response = await g03.handleR1G03Api(new Request(`https://candidate.test${pathname}`, {
    method, headers, body: requestBody,
  }), state.env, actor);
  const text = await response.text();
  return { status: response.status, text, payload: text ? JSON.parse(text) : null };
}

async function read(state, actor = state.finance) {
  return call(state, actor, "GET", `/api/r1/g03/cycles/${state.cycleId}/reconciliation`);
}

const relationshipBody = Object.freeze({
  eventId: "event-g03-sale",
  buyerPartyId: "party-g03-buyer",
  payerPartyId: "party-g03-payer",
  recipientPartyId: "party-g03-owner",
  accountId: "account-pb01",
  amountRial: AMOUNT_RIAL,
  businessOccurredOn: "2026-08-10",
  authorizationReference: "SYNTHETIC-G03-THIRD-PARTY-AUTHORIZATION",
  sourceReference: "SYNTHETIC-G03-SALE-RECEIVABLE",
  expectedStateRevision: "g03:0:0:0:0:0",
});

async function createRelationship(state, key = "g03-relationship-001") {
  const result = await call(state, state.finance, "POST",
    `/api/r1/g03/cycles/${state.cycleId}/payer-relationships`, relationshipBody, key);
  assert.equal(result.status, 201, `${result.text}\n${state.DB.lastError?.stack || ""}`);
  return result;
}

async function completeG03(state) {
  const relationship = await createRelationship(state);
  const relationshipId = relationship.payload.reconciliation.relationship.id;
  const original = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationshipId}/erroneous-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-11",
      sourceReference: "SYNTHETIC-G03-ERRONEOUS-PB01",
      expectedStateRevision: "g03:1:0:0:0:0",
    }, "g03-original-001");
  assert.equal(original.status, 201, original.text);
  const originalId = original.payload.reconciliation.relationship.erroneousBankFactId;
  const reversal = await call(state, state.finance, "POST",
    `/api/r1/g03/bank-facts/${originalId}/reversal`, {
      postingAt: "2026-08-12", sourceReference: "SYNTHETIC-G03-REVERSAL-PB01",
      reasonCode: "ERRONEOUS_PAYER_EFFECT_CORRECTION",
      expectedStateRevision: "g03:1:1:0:0:0",
    }, "g03-reversal-001");
  assert.equal(reversal.status, 201, reversal.text);
  const valid = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationshipId}/valid-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-13",
      sourceReference: "SYNTHETIC-G03-VALID-THIRD-PARTY-PB01",
      expectedStateRevision: "g03:1:1:1:0:0",
    }, "g03-valid-001");
  assert.equal(valid.status, 201, valid.text);
  const allocation = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationshipId}/allocations`, {
      amountRial: AMOUNT_RIAL, reason: "SYNTHETIC G03 VALID THIRD PARTY SETTLEMENT",
      expectedStateRevision: "g03:1:1:1:1:0",
    }, "g03-allocation-001");
  assert.equal(allocation.status, 201, allocation.text);
  return allocation;
}

test("G03 migration is additive, replay-safe and exposes immutable reconciliation views", () => {
  const { raw } = database();
  assert.doesNotThrow(() => raw.exec(migrationSql("0039_r1_g03_third_party_reversal.sql")));
  for (const name of ["r1_g03_payer_relationships", "r1_g03_bank_fact_contexts",
    "r1_g03_allocation_links", "r1_g03_audit_events", "r1_g03_cycle_state_v1",
    "r1_g03_bank_effect_trace_v1", "r1_g03_reconciliation_v1"]) {
    assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name=?")
      .get(name).count, 1, name);
  }
});

test("G03 keeps buyer, third-party payer and recipient distinct while hiding finance existence from other roles", async () => {
  const state = setup();
  const role = await call(state, state.finance, "GET", "/api/r1/g03/role");
  assert.equal(role.status, 200, role.text);
  assert.equal(role.payload.capabilities.write, true);
  const management = await call(state, state.management, "GET", "/api/r1/g03/role");
  assert.equal(management.status, 200, management.text);
  assert.equal(management.payload.capabilities.write, false);
  for (const actor of [state.operations, state.tech, state.selfService]) {
    const denied = await call(state, actor, "GET", `/api/r1/g03/cycles/${state.cycleId}/reconciliation`);
    assert.equal(denied.status, 404, denied.text);
    for (const token of ["amount", "bank", "obligation", "party-g03", String(AMOUNT_RIAL)]) {
      assert.equal(denied.text.toLowerCase().includes(token.toLowerCase()), false, denied.text);
    }
  }
  const readRevoked = setup();
  readRevoked.DB.beforeBatch = () => readRevoked.raw.prepare(`UPDATE r1_g05_membership_role_assignments
    SET revoked_at=CURRENT_TIMESTAMP WHERE id='role-assignment-subject-finance-g03'`).run();
  const deniedAtSnapshot = await read(readRevoked);
  assert.equal(deniedAtSnapshot.status, 404, deniedAtSnapshot.text);
  assert.equal(deniedAtSnapshot.text.includes(String(AMOUNT_RIAL)), false);

  const created = await createRelationship(state);
  const relation = created.payload.reconciliation.relationship;
  assert.equal(relation.buyerPartyId, "party-g03-buyer");
  assert.equal(relation.payerPartyId, "party-g03-payer");
  assert.equal(relation.recipientPartyId, "party-g03-owner");
  assert.notEqual(relation.buyerPartyId, relation.payerPartyId);
  assert.equal(created.payload.reconciliation.totals.receivableAmountRial, AMOUNT_RIAL);
  assert.equal(created.payload.reconciliation.totals.vehicleProfitRial, AMOUNT_RIAL);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_cycle_sales").get().count, 1);
  assert.equal(state.raw.prepare(`SELECT COUNT(*) AS count FROM finance_obligation_parties_v2
    WHERE party_role='debtor'`).get().count, 1);
  assert.equal(state.raw.prepare(`SELECT COUNT(*) AS count FROM finance_obligation_parties_v2
    WHERE party_role='payer'`).get().count, 0);

  const managementRead = await read(state, state.management);
  assert.equal(managementRead.status, 200, managementRead.text);
  assert.equal(managementRead.payload.capabilities.write, false);
  const deniedWrite = await call(state, state.management, "POST",
    `/api/r1/g03/relationships/${relation.id}/erroneous-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-11", sourceReference: "DENIED",
      expectedStateRevision: "g03:1:0:0:0:0",
    }, "g03-management-denied");
  assert.equal(deniedWrite.status, 403, deniedWrite.text);
});

test("G03 preserves original and linked reversal, settles valid third-party payment exactly once and derives canonical totals", async () => {
  const state = setup();
  const result = await completeG03(state);
  const reconciliation = result.payload.reconciliation;
  assert.equal(reconciliation.stateRevision, "g03:1:1:1:1:1");
  assert.equal(reconciliation.action.next, "complete");
  assert.equal(reconciliation.totals.originalReversalNetRial, 0);
  assert.equal(reconciliation.totals.accountEffectRial, AMOUNT_RIAL);
  assert.equal(reconciliation.totals.allocatedAmountRial, AMOUNT_RIAL);
  assert.equal(reconciliation.totals.obligationResidualRial, 0);
  assert.equal(reconciliation.relationship.obligationEffectiveState, "settled");
  assert.equal(reconciliation.bankEffects.length, 3);
  const original = reconciliation.bankEffects.find((row) => row.kind === "erroneous_original");
  const reversal = reconciliation.bankEffects.find((row) => row.kind === "reversal");
  const valid = reconciliation.bankEffects.find((row) => row.kind === "valid");
  assert.equal(original.effectiveState, "reversed");
  assert.equal(reversal.reversalOfBankFactId, original.bankFactId);
  assert.equal(reversal.reasonCode, "ERRONEOUS_PAYER_EFFECT_CORRECTION");
  assert.equal(valid.effectiveState, "active");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, 1);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 3);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 1);
  assert.equal(state.raw.prepare(`SELECT outstanding_amount_rial FROM finance_obligation_effective_states_v2
    WHERE id=?`).get(reconciliation.relationship.obligationId).outstanding_amount_rial, 0);
  assert.throws(() => state.raw.prepare("DELETE FROM finance_bank_facts_v2 WHERE id=?").run(original.bankFactId),
    /hard delete forbidden/);
  assert.throws(() => state.raw.prepare("UPDATE r1_g03_payer_relationships SET source_reference='x'").run(),
    /R1_G03_RELATIONSHIP_IMMUTABLE/);
  assert.throws(() => state.raw.prepare("DELETE FROM r1_g03_bank_fact_contexts").run(),
    /R1_G03_BANK_CONTEXT_IMMUTABLE/);

  const partyPage = await call(state, state.finance, "GET", "/api/r1/g03/parties/party-g03-payer");
  assert.equal(partyPage.status, 200, partyPage.text);
  assert.equal(partyPage.payload.relationships[0].contextualRole, "third_party_payer");
  assert.equal(partyPage.payload.relationships[0].obligationResidualRial, 0);
});

test("G03 idempotency, stale-state and batch-bound authorization prevent duplicate effects", async () => {
  const state = setup();
  const first = await createRelationship(state, "g03-replay-key");
  const replay = await call(state, state.finance, "POST",
    `/api/r1/g03/cycles/${state.cycleId}/payer-relationships`, relationshipBody, "g03-replay-key");
  assert.equal(replay.status, 201, replay.text);
  assert.equal(replay.payload.idempotentReplay, true);
  assert.equal(first.payload.reconciliation.relationship.id, replay.payload.reconciliation.relationship.id);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, 1);
  const changed = await call(state, state.finance, "POST",
    `/api/r1/g03/cycles/${state.cycleId}/payer-relationships`,
    { ...relationshipBody, amountRial: AMOUNT_RIAL + 1 }, "g03-replay-key");
  assert.equal(changed.status, 409, changed.text);
  assert.equal(changed.payload.error.code, "R1_IDEMPOTENCY_KEY_REUSED");

  const relationId = first.payload.reconciliation.relationship.id;
  const stale = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationId}/erroneous-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-11", sourceReference: "STALE-G03",
      expectedStateRevision: "g03:0:0:0:0:0",
    }, "g03-stale-key");
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.payload.error.code, "R1_G03_STALE_STATE");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 0);

  const revoked = setup();
  revoked.DB.beforeBatch = () => revoked.raw.prepare(`UPDATE r1_g05_membership_role_assignments
    SET revoked_at=CURRENT_TIMESTAMP WHERE id='role-assignment-subject-finance-g03'`).run();
  const rejected = await call(revoked, revoked.finance, "POST",
    `/api/r1/g03/cycles/${revoked.cycleId}/payer-relationships`, relationshipBody, "g03-revoked-at-batch");
  assert.equal(rejected.status, 404, rejected.text);
  assert.equal(revoked.raw.prepare("SELECT COUNT(*) AS count FROM r1_g03_payer_relationships").get().count, 0);
  assert.equal(revoked.raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, 0);
  assert.equal(revoked.raw.prepare(`SELECT COUNT(*) AS count FROM r1_g05_command_receipts
    WHERE command_type='r1_g03.relationship.create'`).get().count, 0);
});

test("G03 valid Bank Fact cannot leak into a foreign obligation or receive a second effect", async () => {
  const state = setup();
  const relationship = await createRelationship(state);
  const relationId = relationship.payload.reconciliation.relationship.id;
  const original = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationId}/erroneous-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-11", sourceReference: "G03-CROSS-ORIGINAL",
      expectedStateRevision: "g03:1:0:0:0:0",
    }, "g03-cross-original");
  assert.equal(original.status, 201, original.text);
  const originalId = original.payload.reconciliation.relationship.erroneousBankFactId;
  const reversal = await call(state, state.finance, "POST", `/api/r1/g03/bank-facts/${originalId}/reversal`, {
    postingAt: "2026-08-12", sourceReference: "G03-CROSS-REVERSAL", reasonCode: "WRONG_EFFECT",
    expectedStateRevision: "g03:1:1:0:0:0",
  }, "g03-cross-reversal");
  assert.equal(reversal.status, 201, reversal.text);
  const valid = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationId}/valid-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-13", sourceReference: "G03-CROSS-VALID",
      expectedStateRevision: "g03:1:1:1:0:0",
    }, "g03-cross-valid");
  assert.equal(valid.status, 201, valid.text);
  const validId = valid.payload.reconciliation.relationship.validBankFactId;

  const second = seedCycle(state.raw, state.management.id, "-b");
  state.raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,
     result_hash,created_by_subject_id,completed_at)
    VALUES ('foreign-obligation-receipt','synthetic.foreign.obligation','foreign-obligation',
      'foreign-obligation-hash','completed','obligation','foreign-obligation',0,
      'foreign-obligation-hash',?,CURRENT_TIMESTAMP)`).run(state.finance.id);
  state.raw.prepare(`INSERT INTO finance_obligations_v2
    (id,record_kind,direction,effect_type,obligation_type,amount_rial,currency,recognition_state,
     party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,revision,
     idempotency_receipt_id,source_type,source_reference,source_hash,created_by_subject_id)
    VALUES ('foreign-obligation','obligation','receivable','recognition','vehicle_sale',?,'IRR',
      'confirmed','linked','linked','2026-08-10','financial',0,'foreign-obligation-receipt',
      'synthetic_foreign','FOREIGN','foreign-hash',?)`).run(AMOUNT_RIAL, state.finance.id);
  state.raw.prepare(`INSERT INTO finance_obligation_parties_v2
    (obligation_id,party_id,party_role) VALUES ('foreign-obligation','party-g03-buyer','debtor')`).run();
  state.raw.prepare(`INSERT INTO finance_obligation_cycles_v2
    (obligation_id,ownership_cycle_id,attributed_amount_rial,attribution_state)
    VALUES ('foreign-obligation',?,?,'linked')`).run(second.cycleId, AMOUNT_RIAL);
  state.raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES ('foreign-allocation-receipt','synthetic.foreign.allocation','foreign-allocation',
      'foreign-allocation-hash','pending',?)`).run(state.finance.id);
  assert.throws(() => state.raw.prepare(`INSERT INTO finance_allocations_v2
    (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,reason,revision,
     idempotency_receipt_id,created_by_subject_id)
    VALUES ('foreign-allocation',?,'foreign-obligation','apply',?,'IRR','active','cross-cycle',0,
      'foreign-allocation-receipt',?)`).run(validId, AMOUNT_RIAL, state.finance.id),
  /R1_G0[13]_ALLOCATION_CROSS_CYCLE_FORBIDDEN/);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 0);

  const duplicateValid = await call(state, state.finance, "POST",
    `/api/r1/g03/relationships/${relationId}/valid-bank-facts`, {
      amountRial: AMOUNT_RIAL, postingAt: "2026-08-14", sourceReference: "G03-SECOND-VALID",
      expectedStateRevision: "g03:1:1:1:1:0",
    }, "g03-second-valid");
  assert.equal(duplicateValid.status, 409, duplicateValid.text);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 3);
});

test("G03 real Worker boundary requires a session and rejects cross-origin mutations before any effect", async () => {
  const state = setup();
  const ctx = { waitUntil() {} };
  const anonymous = await worker.fetch(new Request("https://candidate.test/api/r1/g03/role"),
    state.env, ctx);
  assert.equal(anonymous.status, 401, await anonymous.text());

  const token = "synthetic-g03-worker-session";
  const tokenHash = createHash("sha256").update(token).digest("base64url");
  state.raw.prepare(`INSERT INTO auth_sessions (token_hash,person_id,expires_at)
    VALUES (?,?, '2027-01-01T00:00:00.000Z')`).run(tokenHash, state.finance.id);
  const authenticated = await worker.fetch(new Request("https://candidate.test/api/r1/g03/role", {
    headers: { cookie: `parsacar_session=${token}` },
  }), state.env, ctx);
  assert.equal(authenticated.status, 200, await authenticated.text());

  const crossOrigin = await worker.fetch(new Request(
    `https://candidate.test/api/r1/g03/cycles/${state.cycleId}/payer-relationships`, {
      method: "POST", headers: { cookie: `parsacar_session=${token}`,
        origin: "https://untrusted.invalid", "content-type": "application/json",
        "idempotency-key": "g03-cross-origin" }, body: JSON.stringify(relationshipBody),
    }), state.env, ctx);
  const denied = await crossOrigin.json();
  assert.equal(crossOrigin.status, 403, JSON.stringify(denied));
  assert.equal(denied.error.code, "R1_INVALID_ORIGIN");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g03_payer_relationships").get().count, 0);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, 0);
});
