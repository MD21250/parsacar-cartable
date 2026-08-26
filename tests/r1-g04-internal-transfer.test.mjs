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
const g04 = await import(pathToFileURL(path.join(root, "src", "r1-g04-internal-transfer.js")).href);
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
const ORGANIZATION_ID = "synthetic-parsacar-r1-g04";
const OTHER_ORGANIZATION_ID = "synthetic-other-r1-g04";
const AMOUNT_RIAL = 425_000_000;

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir)
    .filter((name) => name.endsWith(".sql") && Number(name.slice(0, 4)) <= 40).sort()) {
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
    if (this.owner.failPattern?.test(this.sql)) {
      this.owner.failPattern = null;
      throw new Error("synthetic G04 batch failure");
    }
    if (/^\s*(?:\/\*[\s\S]*?\*\/\s*)?(?:SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(this.sql)) {
      return { success: true, results: this.raw.prepare(this.sql).all(...this.args) };
    }
    const result = this.raw.prepare(this.sql).run(...this.args);
    return { success: true, results: [], meta: { changes: Number(result.changes),
      last_row_id: Number(result.lastInsertRowid) } };
  }
}

class D1Database {
  constructor(raw) { this.raw = raw; this.beforeBatch = null; this.failPattern = null; }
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
    ...Object.values(g04.R1_G04_CAPABILITIES)])];
  for (const capability of capabilities) raw.prepare(`INSERT OR IGNORE INTO authorization_capabilities
    (id,description,sensitivity) VALUES (?,?,?)`).run(capability, capability,
    capability.includes("finance") || capability.includes("transfer") ? "financial" : "normal");
  const grants = new Map([
    [g05.R1_G05_ROLES.MANAGEMENT, [g04.R1_G04_CAPABILITIES.READ,
      g04.R1_G04_CAPABILITIES.RECONCILE]],
    [g05.R1_G05_ROLES.FINANCE, Object.values(g04.R1_G04_CAPABILITIES)],
    [g05.R1_G05_ROLES.OPERATIONS, []],
    [g05.R1_G05_ROLES.TECH_ASSIGNED, []],
    [g05.R1_G05_ROLES.SELF_SERVICE, []],
  ]);
  for (const [role, values] of grants) {
    for (const capability of values) raw.prepare(`INSERT INTO authorization_role_capabilities
      (role_id,capability_id) VALUES (?,?)`).run(role, capability);
  }
}

function seedActor(raw, id, role, organizationId = ORGANIZATION_ID) {
  raw.prepare(`INSERT INTO people (id,full_name,role,access_level,active)
    VALUES (?,?,?,'synthetic-test',1)`).run(id, `کاربر مصنوعی ${id}`, role);
  const membershipId = `membership-${id}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G04')`)
    .run(membershipId, organizationId, id);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G04')`)
    .run(`role-assignment-${id}`, membershipId, role);
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,'organization',?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G04')`)
    .run(`scope-${id}-organization`, membershipId, organizationId);
  return { id, fullName: `کاربر مصنوعی ${id}`, membershipId };
}

function seedAccount(raw, id, suffix, actorId, organizationId = ORGANIZATION_ID) {
  const ownerId = `party-owner-${suffix}`;
  raw.prepare(`INSERT INTO contact_entities
    (id,display_name,entity_group,identity_status,active)
    VALUES (?,?,'آزمایشی','تأییدشده',1)`).run(ownerId, `مالک مصنوعی ${suffix}`);
  const receiptId = `seed-account-${suffix}`;
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,
     target_revision,result_hash,created_by_subject_id,completed_at)
    VALUES (?,'synthetic.account.seed',?,?, 'completed','account',?,0,?,?,CURRENT_TIMESTAMP)`)
    .run(receiptId, receiptId, `${receiptId}-hash`, id, `${receiptId}-hash`, actorId);
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,bank_name,
     masked_identifier,identifier_fingerprint,privacy_class,currency,status,revision,
     idempotency_receipt_id,source_type,source_reference,source_hash,created_by_subject_id)
    VALUES (?,'bank',?,?,?,'Synthetic Bank',?,?,'financial','IRR','active',0,
      ?,'synthetic_fixture',?,?,?)`).run(id, `${suffix} مصنوعی`, ownerId,
    `synthetic:${suffix.toLowerCase()}`, `****${suffix.slice(-2)}`, `sha256:${suffix}`,
    receiptId, suffix, `sha256:${suffix}:account`, actorId);
  raw.prepare(`INSERT INTO r1_g04_organization_accounts
    (organization_id,financial_account_id,valid_from,created_by_subject_id,reason)
    VALUES (?,?,'2026-01-01T00:00:00.000Z',?,'synthetic G04 account')`)
    .run(organizationId, id, actorId);
}

function grantAccount(raw, actor, accountId, permissions) {
  for (const permission of permissions) raw.prepare(`INSERT INTO r1_g04_membership_account_scopes
    (membership_id,financial_account_id,permission,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-authority','synthetic G04 scope')`)
    .run(actor.membershipId, accountId, permission);
}

function setup() {
  const { raw, DB } = database();
  seedAuthorization(raw);
  const management = seedActor(raw, "subject-management-g04", g05.R1_G05_ROLES.MANAGEMENT);
  const finance = seedActor(raw, "subject-finance-g04", g05.R1_G05_ROLES.FINANCE);
  const operations = seedActor(raw, "subject-operations-g04", g05.R1_G05_ROLES.OPERATIONS);
  const tech = seedActor(raw, "subject-tech-g04", g05.R1_G05_ROLES.TECH_ASSIGNED);
  const selfService = seedActor(raw, "subject-self-g04", g05.R1_G05_ROLES.SELF_SERVICE);
  const foreignFinance = seedActor(raw, "subject-foreign-g04", g05.R1_G05_ROLES.FINANCE,
    OTHER_ORGANIZATION_ID);
  seedAccount(raw, "account-pb01", "PB-01", finance.id);
  seedAccount(raw, "account-pb02", "PB-02", finance.id);
  seedAccount(raw, "account-foreign", "PB-X", foreignFinance.id, OTHER_ORGANIZATION_ID);
  for (const accountId of ["account-pb01", "account-pb02"]) {
    grantAccount(raw, finance, accountId, ["read", "debit", "credit"]);
    grantAccount(raw, management, accountId, ["read"]);
  }
  grantAccount(raw, foreignFinance, "account-foreign", ["read", "debit", "credit"]);
  return { raw, DB, env: { DB }, management, finance, operations, tech, selfService,
    foreignFinance };
}

async function call(state, actor, method, pathname, body, key) {
  const headers = new Headers();
  let requestBody;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (key) headers.set("idempotency-key", key);
  const response = await g04.handleR1G04Api(new Request(`https://candidate.test${pathname}`, {
    method, headers, body: requestBody,
  }), state.env, actor);
  const text = await response.text();
  return { status: response.status, text, payload: text ? JSON.parse(text) : null };
}

const transferBody = Object.freeze({
  sourceAccountId: "account-pb01",
  destinationAccountId: "account-pb02",
  amountRial: AMOUNT_RIAL,
  postingAt: "2026-08-20",
  sourceReference: "SYNTHETIC-G04-PB01-OUT",
  destinationReference: "SYNTHETIC-G04-PB02-IN",
});

async function createTransfer(state, key = "g04-transfer-001") {
  const result = await call(state, state.finance, "POST", "/api/r1/g04/transfers",
    transferBody, key);
  assert.equal(result.status, 201, `${result.text}\n${state.DB.lastError?.stack || ""}`);
  return result;
}

test("G04 migration is additive, replay-safe and exposes account scope plus immutable transfer views", () => {
  const state = setup();
  assert.doesNotThrow(() => state.raw.exec(migrationSql("0040_r1_g04_internal_transfer.sql")));
  for (const name of ["r1_g04_organization_accounts", "r1_g04_membership_account_scopes",
    "r1_g04_command_receipts", "r1_g04_internal_transfers", "r1_g04_transfer_effects",
    "r1_g04_reconciliations", "r1_g04_audit_events", "r1_g04_transfer_effect_states_v1",
    "r1_g04_current_transfers_v1", "r1_g04_integrity_violations_v1"]) {
    assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name=?")
      .get(name).count, 1, name);
  }
  assert.deepEqual(state.raw.prepare("PRAGMA foreign_key_check").all(), []);
});

test("G04 enforces role, organization, capability and account scope with uniform non-leaking denials", async () => {
  const state = setup();
  const finance = await call(state, state.finance, "GET", "/api/r1/g04/workspace");
  assert.equal(finance.status, 200, finance.text);
  assert.equal(finance.payload.accounts.length, 2);
  assert.equal(finance.payload.authority.capabilities.create, true);
  const management = await call(state, state.management, "GET", "/api/r1/g04/workspace");
  assert.equal(management.status, 200, management.text);
  assert.equal(management.payload.authority.capabilities.create, false);
  assert.equal(management.payload.authority.capabilities.reconcile, true);
  const denialBodies = [];
  for (const actor of [state.operations, state.tech, state.selfService]) {
    const denied = await call(state, actor, "GET", "/api/r1/g04/workspace");
    assert.equal(denied.status, 404, denied.text);
    denialBodies.push(denied.text);
    for (const token of ["PB-01", "PB-02", "account", "transfer", String(AMOUNT_RIAL)]) {
      assert.equal(denied.text.toLowerCase().includes(token.toLowerCase()), false, denied.text);
    }
  }
  assert.equal(new Set(denialBodies).size, 1);
  const managementWrite = await call(state, state.management, "POST", "/api/r1/g04/transfers",
    transferBody, "g04-management-denied");
  assert.equal(managementWrite.status, 403, managementWrite.text);
  const foreignAccount = await call(state, state.finance, "POST", "/api/r1/g04/transfers",
    { ...transferBody, destinationAccountId: "account-foreign" }, "g04-foreign-account");
  assert.equal(foreignAccount.status, 404, foreignAccount.text);
  assert.equal(foreignAccount.text.includes("PB-X"), false);
});

test("G04 creates exactly two inseparable facts under one identity, retries safely and has zero P&L", async () => {
  const state = setup();
  const first = await createTransfer(state, "g04-replay-key");
  const transfer = first.payload.transfer;
  assert.equal(transfer.id, transfer.immutableTransferIdentity);
  assert.equal(transfer.current.revision, 1);
  assert.equal(transfer.current.kind, "original");
  assert.equal(transfer.current.sourceBankFact.direction, "outflow");
  assert.equal(transfer.current.destinationBankFact.direction, "inflow");
  assert.equal(transfer.current.sourceBankFact.accountEffectRial, -AMOUNT_RIAL);
  assert.equal(transfer.current.destinationBankFact.accountEffectRial, AMOUNT_RIAL);
  assert.deepEqual(transfer.current.profitAndLoss,
    { vehicleCostEffectRial: 0, revenueEffectRial: 0, profitLossEffectRial: 0 });
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 2);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_internal_transfer_pairs_v2").get().count, 1);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_transfer_effects").get().count, 1);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_integrity_violations_v1").get().count, 0);

  const replay = await call(state, state.finance, "POST", "/api/r1/g04/transfers",
    transferBody, "g04-replay-key");
  assert.equal(replay.status, 201, replay.text);
  assert.equal(replay.payload.idempotentReplay, true);
  assert.equal(replay.payload.transfer.id, transfer.id);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 2);
  const changed = await call(state, state.finance, "POST", "/api/r1/g04/transfers",
    { ...transferBody, amountRial: AMOUNT_RIAL + 1 }, "g04-replay-key");
  assert.equal(changed.status, 409, changed.text);
  assert.equal(changed.payload.error.code, "R1_IDEMPOTENCY_KEY_REUSED");

  const sourceFactId = transfer.current.sourceBankFact.id;
  state.raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,
     result_hash,created_by_subject_id,completed_at)
    VALUES ('g04-obligation-receipt','synthetic.g04.obligation','g04-obligation','g04-obligation-hash',
      'completed','obligation','g04-obligation',0,'g04-obligation-hash',?,CURRENT_TIMESTAMP)`)
    .run(state.finance.id);
  state.raw.prepare(`INSERT INTO finance_obligations_v2
    (id,record_kind,direction,effect_type,obligation_type,amount_rial,currency,recognition_state,
     party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,revision,
     idempotency_receipt_id,source_type,source_reference,created_by_subject_id)
    VALUES ('g04-obligation','obligation','payable','recognition','overhead',?,'IRR','confirmed',
      'unresolved','not_applicable','2026-08-20','financial',0,'g04-obligation-receipt',
      'synthetic','G04-ALLOCATION-PROBE',?)`).run(AMOUNT_RIAL, state.finance.id);
  state.raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES ('g04-allocation-receipt','synthetic.g04.allocation','g04-allocation',
      'g04-allocation-hash','pending',?)`).run(state.finance.id);
  assert.throws(() => state.raw.prepare(`INSERT INTO finance_allocations_v2
    (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,revision,
     idempotency_receipt_id,created_by_subject_id)
    VALUES ('g04-allocation',?,'g04-obligation','apply',?,'IRR','active',0,
      'g04-allocation-receipt',?)`).run(sourceFactId, AMOUNT_RIAL, state.finance.id),
  /R1_G04_INTERNAL_TRANSFER_ALLOCATION_FORBIDDEN/);
  assert.throws(() => state.raw.prepare("UPDATE r1_g04_internal_transfers SET source_reference='x'").run(),
    /R1_G04_TRANSFER_IMMUTABLE/);
  assert.throws(() => state.raw.prepare("DELETE FROM r1_g04_transfer_effects").run(),
    /R1_G04_EFFECT_IMMUTABLE/);
});

test("G04 correction preserves the original lineage and requires a fresh reconciliation", async () => {
  const state = setup();
  const created = await createTransfer(state);
  const transferId = created.payload.transfer.id;
  const firstReconcile = await call(state, state.management, "POST",
    `/api/r1/g04/transfers/${transferId}/reconciliation`, {
      expectedRevision: 1, note: "تطبیق مصنوعی اولیه",
    }, "g04-reconcile-original");
  assert.equal(firstReconcile.status, 201, firstReconcile.text);
  assert.equal(firstReconcile.payload.transfer.current.reconciliation.result, "balanced");
  const corrected = await call(state, state.finance, "POST",
    `/api/r1/g04/transfers/${transferId}/corrections`, {
      expectedRevision: 1, amountRial: AMOUNT_RIAL + 25_000_000,
      postingAt: "2026-08-21", reasonCode: "SYNTHETIC_AMOUNT_CORRECTION",
    }, "g04-correction-001");
  assert.equal(corrected.status, 201, `${corrected.text}\n${state.DB.lastError?.stack || ""}`);
  const transfer = corrected.payload.transfer;
  assert.equal(transfer.id, transferId);
  assert.equal(transfer.effects.length, 2);
  assert.equal(transfer.effects[0].effectiveState, "superseded");
  assert.equal(transfer.effects[0].reconciliation.result, "balanced");
  assert.equal(transfer.current.kind, "correction");
  assert.equal(transfer.current.revision, 2);
  assert.equal(transfer.current.reconciliation, null);
  assert.equal(transfer.current.sourceBankFact.supersedesBankFactId,
    transfer.effects[0].sourceBankFact.id);
  assert.equal(transfer.current.destinationBankFact.supersedesBankFactId,
    transfer.effects[0].destinationBankFact.id);
  assert.equal(transfer.current.pairLineage.supersedesPairId, transfer.effects[0].pairId);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 4);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_integrity_violations_v1").get().count, 0);
  const reconciled = await call(state, state.management, "POST",
    `/api/r1/g04/transfers/${transferId}/reconciliation`, {
      expectedRevision: 2, note: "تطبیق اصلاح مصنوعی",
    }, "g04-reconcile-correction");
  assert.equal(reconciled.status, 201, reconciled.text);
  assert.equal(reconciled.payload.transfer.current.reconciliation.result, "balanced");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_reconciliations").get().count, 2);
});

test("G04 reversal appends opposite linked effects and leaves the immutable original trace", async () => {
  const state = setup();
  const created = await createTransfer(state);
  const transferId = created.payload.transfer.id;
  const reversed = await call(state, state.finance, "POST",
    `/api/r1/g04/transfers/${transferId}/reversal`, {
      expectedRevision: 1, postingAt: "2026-08-22", reasonCode: "SYNTHETIC_TRANSFER_REVERSAL",
    }, "g04-reversal-001");
  assert.equal(reversed.status, 201, `${reversed.text}\n${state.DB.lastError?.stack || ""}`);
  const transfer = reversed.payload.transfer;
  assert.equal(transfer.effects.length, 2);
  assert.equal(transfer.effects[0].effectiveState, "reversed");
  assert.equal(transfer.current.kind, "reversal");
  assert.equal(transfer.current.sourceBankFact.direction, "inflow");
  assert.equal(transfer.current.destinationBankFact.direction, "outflow");
  assert.equal(transfer.current.sourceBankFact.reversalOfBankFactId,
    transfer.effects[0].sourceBankFact.id);
  assert.equal(transfer.current.destinationBankFact.reversalOfBankFactId,
    transfer.effects[0].destinationBankFact.id);
  assert.equal(transfer.current.pairLineage.reversalOfPairId, transfer.effects[0].pairId);
  assert.equal(transfer.effects[0].sourceBankFact.accountEffectRial
    + transfer.current.sourceBankFact.accountEffectRial, 0);
  assert.equal(transfer.effects[0].destinationBankFact.accountEffectRial
    + transfer.current.destinationBankFact.accountEffectRial, 0);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 4);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_integrity_violations_v1").get().count, 0);
  const second = await call(state, state.finance, "POST",
    `/api/r1/g04/transfers/${transferId}/reversal`, {
      expectedRevision: 2, postingAt: "2026-08-23", reasonCode: "SECOND_REVERSAL",
    }, "g04-reversal-002");
  assert.equal(second.status, 409, second.text);
  assert.equal(second.payload.error.code, "R1_G04_TRANSFER_ALREADY_REVERSED");
});

test("G04 stale commands, revoked account scope and mid-batch failure leave no orphan side", async () => {
  const state = setup();
  const created = await createTransfer(state);
  const transferId = created.payload.transfer.id;
  const corrected = await call(state, state.finance, "POST",
    `/api/r1/g04/transfers/${transferId}/corrections`, {
      expectedRevision: 1, amountRial: AMOUNT_RIAL + 1, postingAt: "2026-08-21",
      reasonCode: "FIRST_CORRECTION",
    }, "g04-first-correction");
  assert.equal(corrected.status, 201, corrected.text);
  const stale = await call(state, state.finance, "POST",
    `/api/r1/g04/transfers/${transferId}/corrections`, {
      expectedRevision: 1, amountRial: AMOUNT_RIAL + 2, postingAt: "2026-08-22",
      reasonCode: "STALE_CORRECTION",
    }, "g04-stale-correction");
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.payload.error.code, "R1_G04_STALE_REVISION");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 4);

  const revoked = setup();
  revoked.DB.beforeBatch = () => revoked.raw.prepare(`UPDATE r1_g04_membership_account_scopes
    SET revoked_at=CURRENT_TIMESTAMP WHERE membership_id=? AND financial_account_id='account-pb02'
      AND permission='credit'`).run(revoked.finance.membershipId);
  const denied = await call(revoked, revoked.finance, "POST", "/api/r1/g04/transfers",
    transferBody, "g04-revoked-at-batch");
  assert.equal(denied.status, 404, denied.text);
  assert.equal(revoked.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 0);
  assert.equal(revoked.raw.prepare("SELECT COUNT(*) AS count FROM finance_internal_transfer_pairs_v2").get().count, 0);
  assert.equal(revoked.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_internal_transfers").get().count, 0);

  const failed = setup();
  failed.DB.failPattern = /INSERT INTO finance_internal_transfer_pairs_v2/;
  const failure = await call(failed, failed.finance, "POST", "/api/r1/g04/transfers",
    transferBody, "g04-mid-batch-failure");
  assert.equal(failure.status, 500, failure.text);
  assert.equal(failed.raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 0);
  assert.equal(failed.raw.prepare("SELECT COUNT(*) AS count FROM finance_internal_transfer_pairs_v2").get().count, 0);
  assert.equal(failed.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_integrity_violations_v1").get().count, 0);
});

test("G04 real Worker boundary requires a session and rejects cross-origin mutations", async () => {
  const state = setup();
  const ctx = { waitUntil() {} };
  const anonymous = await worker.fetch(new Request("https://candidate.test/api/r1/g04/workspace"),
    state.env, ctx);
  assert.equal(anonymous.status, 401, await anonymous.text());
  const token = "synthetic-g04-worker-session";
  const tokenHash = createHash("sha256").update(token).digest("base64url");
  state.raw.prepare(`INSERT INTO auth_sessions (token_hash,person_id,expires_at)
    VALUES (?,?, '2027-01-01T00:00:00.000Z')`).run(tokenHash, state.finance.id);
  const authenticated = await worker.fetch(new Request("https://candidate.test/api/r1/g04/workspace", {
    headers: { cookie: `parsacar_session=${token}` },
  }), state.env, ctx);
  assert.equal(authenticated.status, 200, await authenticated.text());
  const crossOrigin = await worker.fetch(new Request("https://candidate.test/api/r1/g04/transfers", {
    method: "POST", headers: { cookie: `parsacar_session=${token}`,
      origin: "https://untrusted.invalid", "content-type": "application/json",
      "idempotency-key": "g04-cross-origin" }, body: JSON.stringify(transferBody),
  }), state.env, ctx);
  const denied = await crossOrigin.json();
  assert.equal(crossOrigin.status, 403, JSON.stringify(denied));
  assert.equal(denied.error.code, "R1_INVALID_ORIGIN");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g04_internal_transfers").get().count, 0);
});
