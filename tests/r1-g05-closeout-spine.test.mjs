import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const candidateRoot = path.resolve(import.meta.dirname, "..");
const root = process.env.R1_G05_IMPLEMENTATION_ROOT
  ? path.resolve(process.env.R1_G05_IMPLEMENTATION_ROOT)
  : candidateRoot;
const implementation = await import(pathToFileURL(path.join(root, "src", "r1-g05-closeout-spine.js")).href);
const g01Implementation = await import(pathToFileURL(path.join(root, "src", "r1-g01-two-cycle.js")).href);

async function importTypeScriptEntrypoint(file) {
  const transpiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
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
const { handleR1G05Api, R1_G05_CAPABILITIES, R1_G05_ROLES } = implementation;
const { handleR1G01Api, R1_G01_CAPABILITIES } = g01Implementation;
const drizzleDir = path.join(root, "drizzle");
const candidateMigrations = [
  "0036_r1_g05_closeout_spine.sql",
  "0037_r1_g01_two_cycle_isolation.sql",
  "0038_r1_g02_inventory_return.sql",
  "0039_r1_g03_third_party_reversal.sql",
];
const baseMigrations = fs.readdirSync(drizzleDir)
  .filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 34)
  .sort();
const ORGANIZATION_ID = "synthetic-parsacar-r1";

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function baseDb(databasePath = ":memory:") {
  const raw = new DatabaseSync(databasePath);
  raw.exec("PRAGMA foreign_keys=ON");
  for (const file of baseMigrations) raw.exec(migrationSql(file));
  return raw;
}

function candidateDb(databasePath = ":memory:") {
  const raw = baseDb(databasePath);
  for (const migration of candidateMigrations) raw.exec(migrationSql(migration));
  return { raw, DB: new D1Database(raw) };
}

class D1Statement {
  constructor(owner, sql, args = []) { this.owner = owner; this.raw = owner.raw; this.sql = sql; this.args = args; }
  bind(...args) { return new D1Statement(this.owner, this.sql, args); }
  async first(column) {
    const row = this.raw.prepare(this.sql).get(...this.args) ?? null;
    return column == null ? row : row?.[column] ?? null;
  }
  async all() {
    const rows = this.raw.prepare(this.sql).all(...this.args);
    return { results: this.owner.resultTransform ? this.owner.resultTransform(this.sql, rows) : rows };
  }
  async run() {
    if (/^\s*(?:\/\*[\s\S]*?\*\/\s*)?(?:SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(this.sql)) {
      const rows = this.raw.prepare(this.sql).all(...this.args);
      return { success: true, results: this.owner.resultTransform ? this.owner.resultTransform(this.sql, rows) : rows };
    }
    const result = this.raw.prepare(this.sql).run(...this.args);
    return {
      success: true,
      results: [],
      meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
    };
  }
}

class D1Database {
  constructor(raw) {
    this.raw = raw;
    this.beforeBatch = null;
    this.beforeBatchMatching = null;
    this.afterBatchStatement = null;
    this.batchFailure = null;
    this.resultTransform = null;
    this.preparedSql = [];
    this.batchSql = [];
  }
  prepare(sql) {
    this.preparedSql.push(sql);
    return new D1Statement(this, sql);
  }
  withSession(bookmark) {
    assert.equal(bookmark, "first-primary");
    return this;
  }
  failNextBatchContaining(fragment, message = "injected D1 batch failure") {
    this.batchFailure = { fragment, message };
  }
  beforeNextBatchContaining(fragment, hook) {
    assert.equal(typeof fragment, "string");
    assert.equal(typeof hook, "function");
    this.beforeBatchMatching = { fragment, hook };
  }
  async batch(statements) {
    this.batchSql.push(statements.map((statement) => statement.sql));
    const matchingHook = this.beforeBatchMatching;
    if (matchingHook && statements.some((statement) => statement.sql.includes(matchingHook.fragment))) {
      this.beforeBatchMatching = null;
      await matchingHook.hook({ statements });
    }
    const hook = this.beforeBatch;
    this.beforeBatch = null;
    if (hook) await hook();
    if (this.batchFailure && statements.some((statement) => statement.sql.includes(this.batchFailure.fragment))) {
      const failure = this.batchFailure;
      this.batchFailure = null;
      throw new Error(failure.message);
    }
    const afterStatement = this.afterBatchStatement;
    this.afterBatchStatement = null;
    this.raw.exec("BEGIN");
    try {
      const results = [];
      for (const [index, statement] of statements.entries()) {
        results.push(await statement.run());
        if (afterStatement) await afterStatement({ index, statement });
      }
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }
}

class SyntheticR2Bucket {
  constructor() {
    this.objects = new Map();
    this.putCount = 0;
    this.sequence = 0;
    this.failNextPut = false;
  }
  async put(key, value, options = {}) {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error("injected R2 put failure");
    }
    const body = new Uint8Array(value);
    const version = `synthetic-version-${++this.sequence}`;
    const etag = createHash("md5").update(body).digest("hex");
    const sha256Bytes = options.sha256 ? new Uint8Array(options.sha256).slice() : createHash("sha256").update(body).digest();
    this.putCount += 1;
    this.objects.set(key, {
      body: body.slice(), size: body.byteLength, version, etag,
      httpMetadata: options.httpMetadata ?? {}, customMetadata: options.customMetadata ?? {},
      checksums: { sha256: sha256Bytes.buffer.slice(sha256Bytes.byteOffset, sha256Bytes.byteOffset + sha256Bytes.byteLength) },
    });
    return this.head(key);
  }
  async head(key) {
    const object = this.objects.get(key);
    if (!object) return null;
    return {
      size: object.size, version: object.version, etag: object.etag,
      httpMetadata: object.httpMetadata, customMetadata: object.customMetadata,
      checksums: object.checksums,
    };
  }
  async get(key) {
    const object = this.objects.get(key);
    if (!object) return null;
    return {
      ...(await this.head(key)),
      bytes: async () => object.body.slice(),
      arrayBuffer: async () => object.body.slice().buffer,
    };
  }
}

function profile(id, fullName) {
  return { id, fullName };
}

function seedAuthorizationFoundation(raw) {
  const roles = [
    R1_G05_ROLES.MANAGEMENT, R1_G05_ROLES.FINANCE, R1_G05_ROLES.OPERATIONS,
    R1_G05_ROLES.TECH_ASSIGNED, R1_G05_ROLES.SELF_SERVICE,
  ];
  for (const role of roles) {
    raw.prepare("INSERT INTO authorization_roles (id,label_fa,is_active) VALUES (?,?,1)").run(role, `نقش مصنوعی ${role}`);
  }
  for (const capability of [...Object.values(R1_G05_CAPABILITIES), ...Object.values(R1_G01_CAPABILITIES)]) {
    const sensitivity = capability.includes("finance") || capability.includes("financial") || capability.includes("closeout") ? "financial" : "normal";
    raw.prepare("INSERT OR IGNORE INTO authorization_capabilities (id,description,sensitivity) VALUES (?,?,?)")
      .run(capability, `قابلیت مصنوعی ${capability}`, sensitivity);
  }
  const grants = new Map([
    [R1_G05_ROLES.MANAGEMENT, [...Object.values(R1_G05_CAPABILITIES), ...Object.values(R1_G01_CAPABILITIES)]],
    [R1_G05_ROLES.FINANCE, [
      R1_G05_CAPABILITIES.ACCESS, R1_G05_CAPABILITIES.EVENT_READ,
      R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
      R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_READ,
      R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_WRITE,
      R1_G05_CAPABILITIES.FINANCE_READ, R1_G05_CAPABILITIES.FINANCE_WRITE,
      R1_G01_CAPABILITIES.ACCESS, R1_G01_CAPABILITIES.DOSSIER_READ,
    ]],
    [R1_G05_ROLES.OPERATIONS, [
      R1_G05_CAPABILITIES.ACCESS, R1_G05_CAPABILITIES.EVENT_CREATE,
      R1_G05_CAPABILITIES.EVENT_READ, R1_G05_CAPABILITIES.EVENT_CORRECT,
      R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
      R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_WRITE,
      R1_G01_CAPABILITIES.ACCESS, R1_G01_CAPABILITIES.DOSSIER_READ,
    ]],
    [R1_G05_ROLES.TECH_ASSIGNED, []],
    [R1_G05_ROLES.SELF_SERVICE, []],
  ]);
  for (const [role, capabilities] of grants) {
    for (const capability of capabilities) {
      raw.prepare("INSERT INTO authorization_role_capabilities (role_id,capability_id) VALUES (?,?)").run(role, capability);
    }
  }
}

function seedIdentity(raw, id, fullName, roleId, scopes = []) {
  raw.prepare(`INSERT OR IGNORE INTO people (id,full_name,role,access_level,active)
    VALUES (?,?,?,'test',1)`).run(id, fullName, roleId);
  const membershipId = `membership-${id}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','test-authority','synthetic membership')`)
    .run(membershipId, ORGANIZATION_ID, id);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','test-authority','synthetic role assignment')`)
    .run(`role-assignment-${id}`, membershipId, roleId);
  for (const [kind, objectId] of scopes) grantScope(raw, membershipId, kind, objectId);
  return profile(id, fullName);
}

function grantScope(raw, membershipId, kind, objectId) {
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,?, '2026-01-01T00:00:00.000Z','test-authority','synthetic object scope')`)
    .run(`scope-${membershipId}-${kind}-${objectId}`, membershipId, kind, objectId);
}

function seedCanonicalFixture(raw) {
  for (const [id, name, plate, vin, last9, cycleId] of [
    ["vehicle-g05", "خودروی مصنوعی G05", "R1-G05-TEST", "1HGCM82633A004352", "33A004352", "cycle-g05"],
    ["vehicle-other", "خودروی مصنوعی خارج از scope", "R1-G05-OTHER", "1HGCM82633A004353", "33A004353", "cycle-other"],
  ]) {
    raw.prepare(`INSERT INTO vehicles
      (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
      VALUES (?, ?, ?,'ورود','موجود','green','آزمایشگاه',0)`).run(id, name, plate);
    raw.prepare(`INSERT INTO vehicle_asset_identities
      (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
      VALUES (?,?,?,'تأییدشده','synthetic-g05')`).run(id, vin, last9);
    raw.prepare(`INSERT INTO vehicle_ownership_cycles
      (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
      VALUES (?,?,1,'مالکیتی','2026-08-01','فعال','synthetic-g05')`).run(cycleId, id);
  }
  for (const [id, name] of [
    ["party-owner", "مالک حساب مصنوعی"], ["party-seller", "فروشنده مصنوعی"],
    ["party-parts", "قطعه‌فروش مصنوعی"], ["party-buyer", "خریدار مصنوعی"],
  ]) {
    raw.prepare(`INSERT INTO contact_entities
      (id,display_name,entity_group,identity_status,active) VALUES (?,?,'آزمایشی','تأییدشده',1)`).run(id, name);
  }
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,result_hash,created_by_subject_id,completed_at)
    VALUES ('seed-account-receipt','test.account.seed','seed-account','seed-account-hash','completed','account','account-pb01',0,'seed-account-hash','subject-finance',CURRENT_TIMESTAMP)`).run();
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,bank_name,masked_identifier,
     identifier_fingerprint,privacy_class,currency,status,revision,idempotency_receipt_id,source_type,
     source_reference,source_hash,created_by_subject_id)
    VALUES ('account-pb01','bank','حساب مصنوعی PB-01','party-owner','synthetic:pb01','Synthetic Bank',
      '****0001','sha256:synthetic-pb01','financial','IRR','active',0,'seed-account-receipt',
      'synthetic_fixture','PB-01','sha256:synthetic-account','subject-finance')`).run();
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,result_hash,created_by_subject_id,completed_at)
    VALUES ('seed-other-account-receipt','test.account.seed','seed-other-account','seed-other-account-hash',
      'completed','account','account-other',0,'seed-other-account-hash','subject-finance',CURRENT_TIMESTAMP)`).run();
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,bank_name,masked_identifier,
     identifier_fingerprint,privacy_class,currency,status,revision,idempotency_receipt_id,source_type,
     source_reference,source_hash,created_by_subject_id)
    VALUES ('account-other','bank','حساب مصنوعی غیر PB-01','party-owner','synthetic:other-account','Synthetic Other Bank',
      '****0099','sha256:synthetic-other','financial','IRR','active',0,'seed-other-account-receipt',
      'synthetic_fixture','OTHER-01','sha256:synthetic-other-account','subject-finance')`).run();
  raw.prepare(`INSERT INTO inventory_items (id,name,unit,quantity,minimum_quantity)
    VALUES (9001,'قطعه مصنوعی نصب‌شده','عدد',0,0)`).run();
  raw.prepare(`INSERT INTO inventory_movements
    (id,item_id,vehicle_id,movement_type,quantity,performed_by,note)
    VALUES (9101,9001,'vehicle-g05','install',1,'عملیات مصنوعی','G05 direct installed part')`).run();
  raw.prepare(`INSERT INTO inventory_movements
    (id,item_id,vehicle_id,movement_type,quantity,performed_by,note)
    VALUES (9102,9001,'vehicle-g05','install',1,'عملیات مصنوعی','G05 second direct installed part source')`).run();
  raw.prepare(`INSERT INTO inventory_movement_cycles (movement_id,ownership_cycle_id)
    VALUES (9101,'cycle-g05')`).run();
  raw.prepare(`INSERT INTO inventory_movement_cycles (movement_id,ownership_cycle_id)
    VALUES (9102,'cycle-g05')`).run();
}

function setup({ databasePath = ":memory:" } = {}) {
  const { raw, DB } = candidateDb(databasePath);
  seedAuthorizationFoundation(raw);
  seedCanonicalFixture(raw);
  const management = seedIdentity(raw, "subject-management", "مدیر مصنوعی", R1_G05_ROLES.MANAGEMENT,
    [["organization", ORGANIZATION_ID]]);
  const finance = seedIdentity(raw, "subject-finance", "مالی مصنوعی", R1_G05_ROLES.FINANCE,
    [["organization", ORGANIZATION_ID]]);
  const operations = seedIdentity(raw, "subject-operations", "عملیات مصنوعی", R1_G05_ROLES.OPERATIONS,
    [["vehicle", "vehicle-g05"], ["ownership_cycle", "cycle-g05"]]);
  const tech = seedIdentity(raw, "subject-tech-assigned", "فنی مصنوعی", R1_G05_ROLES.TECH_ASSIGNED);
  const selfService = seedIdentity(raw, "subject-self-service", "خودخدمت مصنوعی", R1_G05_ROLES.SELF_SERVICE);
  const bucket = new SyntheticR2Bucket();
  return { raw, DB, bucket, env: { DB, BUCKET: bucket }, management, finance, operations, tech, selfService };
}

async function callJson(env, actor, method, pathname, body, key) {
  const headers = new Headers();
  let requestBody;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (key) headers.set("idempotency-key", key);
  const handler = pathname.startsWith("/api/r1/g01/") ? handleR1G01Api : handleR1G05Api;
  const response = await handler(new Request(`https://candidate.test${pathname}`, { method, headers, body: requestBody }), env, actor);
  const text = await response.text();
  let payload = null;
  if (text && response.headers.get("content-type")?.includes("json")) payload = JSON.parse(text);
  return { status: response.status, text, payload, headers: response.headers };
}

async function callAttachment(env, actor, eventId, bytes, key, authorizationClass) {
  const headers = new Headers({
    "content-type": "image/jpeg",
    "x-file-name": `synthetic-${key}.jpg`,
    "idempotency-key": key,
  });
  if (authorizationClass) headers.set("x-authorization-class", authorizationClass);
  const response = await handleR1G05Api(new Request(`https://candidate.test/api/r1/g05/events/${eventId}/attachments`, {
    method: "POST", headers, body: bytes,
  }), env, actor);
  const text = await response.text();
  return { status: response.status, text, payload: JSON.parse(text), headers: response.headers };
}

async function readEndpoint(env, actor, pathname) {
  const response = await handleR1G05Api(new Request(`https://candidate.test${pathname}`), env, actor);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  const payload = response.headers.get("content-type")?.includes("json") && text ? JSON.parse(text) : null;
  return { status: response.status, headers: response.headers, bytes, text, payload };
}

async function readFinancialSpine(state, actor = state.finance) {
  return readFinancialSpineForCycle(state, "cycle-g05", actor);
}

async function readFinancialSpineForCycle(state, cycleId, actor = state.finance) {
  const result = await callJson(state.env, actor, "GET", `/api/r1/g05/cycles/${cycleId}/financial-spine`);
  assert.equal(result.status, 200, result.text);
  return result;
}

function financialAction(spineResult, actionKind) {
  const action = spineResult.payload?.actionContext?.[actionKind];
  assert.ok(action, `missing financial action context: ${actionKind}`);
  assert.ok(action.precondition, `missing decision precondition: ${actionKind}`);
  return action;
}

async function callFreshFinance(state, actionKind, pathname, body, key, actor = state.finance, options = {}) {
  const read = await readFinancialSpine(state, actor);
  const action = financialAction(read, actionKind);
  if (!options.allowDisabled) assert.equal(action.enabled, true, `${actionKind} disabled: ${JSON.stringify(action.blockers)}`);
  const result = await callJson(state.env, actor, "POST", pathname, {
    ...body,
    expectedDecision: action.precondition,
  }, key);
  return { read, action, result };
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertNoProtectedLeak(result, protectedValues = []) {
  const text = result.text.toLowerCase();
  for (const token of [
    "amountrial", "count", "bankfact", "obligation", "allocation", "contentsha256", "objectkey",
    ...protectedValues.map(String),
  ]) assert.equal(text.includes(token.toLowerCase()), false, `protected token leaked: ${token} in ${result.text}`);
}

async function createFinancialEvent(state, key = "event-create-001") {
  const body = {
    vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05", occurredOn: "2026-08-10",
    eventType: "installed_part", title: "نصب قطعه مستقیم مصنوعی", description: "رویداد کنترل‌شده G05",
    status: "OPEN", performerSubjectId: state.operations.id, assigneeSubjectId: state.operations.id, dueAt: "2026-08-11",
  };
  const result = await callJson(state.env, state.operations, "POST", "/api/r1/g05/events", body, key);
  assert.equal(result.status, 201, result.text);
  return { body, result, eventId: result.payload.event.id };
}

async function prepareReadyFixture() {
  const state = setup();
  const { eventId } = await createFinancialEvent(state);
  const evidenceBytes = new TextEncoder().encode("SYNTHETIC G05 INSTALLED PART EVIDENCE\n");
  const attachment = await callAttachment(state.env, state.finance, eventId, evidenceBytes, "attachment-create-001");
  assert.equal(attachment.status, 201, attachment.text);
  const attachmentId = attachment.payload.attachment.id;
  const inputs = [
    ["acquisition", { obligationType: "vehicle_acquisition", amountRial: 1_000_000_000, partyId: "party-seller", sourceReference: "SYNTHETIC-G05-ACQUISITION" }],
    ["direct", { obligationType: "direct_installed_part", amountRial: 20_000_000, partyId: "party-parts", sourceReference: "SYNTHETIC-G05-PART", evidenceAttachmentId: attachmentId, inventoryMovementId: 9101 }],
    ["sale", { obligationType: "vehicle_sale", amountRial: 1_300_000_000, partyId: "party-buyer", sourceReference: "SYNTHETIC-G05-SALE" }],
  ];
  const obligations = {};
  for (const [name, input] of inputs) {
    const { result } = await callFreshFinance(state, "obligationCreate", "/api/r1/g05/finance/obligations", {
      eventId, businessOccurredAt: "2026-08-10", ...input,
    }, `obligation-${name}-001`);
    assert.equal(result.status, 201, result.text);
    obligations[name] = result.payload.obligation.obligationId;
  }
  const { result: blocked } = await callFreshFinance(state, "closeout", "/api/r1/g05/cycles/cycle-g05/closeout",
    { closedOn: "2026-08-12" }, "blocked-closeout-001", state.management, { allowDisabled: true });
  assert.equal(blocked.status, 409, blocked.text);
  assert.equal(blocked.payload.error.code, "R1_CLOSEOUT_BLOCKED");

  const bankInputs = [
    ["acquisition", "outflow", 1_000_000_000], ["direct", "outflow", 20_000_000], ["sale", "inflow", 1_300_000_000],
  ];
  const bankFacts = {};
  for (const [name, direction, amountRial] of bankInputs) {
    const { result } = await callFreshFinance(state, "syntheticPb01BankFactCreate", "/api/r1/g05/finance/bank-facts", {
      sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction,
      amountRial, postingAt: "2026-08-11", sourceReference: `PB-01-SYNTHETIC-${name}`,
    }, `bank-${name}-001`);
    assert.equal(result.status, 201, result.text);
    bankFacts[name] = result.payload.bankFact.id;
  }
  const overflowRead = await readFinancialSpine(state);
  const overflowAction = financialAction(overflowRead, "allocationCreate");
  const overflowCandidate = overflowAction.candidates.find((entry) => entry.bankFactId === bankFacts.direct
    && entry.obligationId === obligations.direct);
  assert.ok(overflowCandidate);
  const overflow = await callJson(state.env, state.finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId: bankFacts.direct, obligationId: obligations.direct, amountRial: 20_000_001, reason: "must fail",
    allocationCandidateRef: overflowCandidate.candidateRef,
    expectedDecision: overflowAction.precondition,
  }, "allocation-overflow-001");
  assert.equal(overflow.status, 409, overflow.text);
  assert.equal(overflow.payload.error.code, "R1_ALLOCATION_EXCEEDS_RESIDUAL");
  const amounts = { acquisition: 1_000_000_000, direct: 20_000_000, sale: 1_300_000_000 };
  const allocations = {};
  for (const name of Object.keys(amounts)) {
    const allocationRead = await readFinancialSpine(state);
    const allocationAction = financialAction(allocationRead, "allocationCreate");
    const candidate = allocationAction.candidates.find((entry) => entry.bankFactId === bankFacts[name]
      && entry.obligationId === obligations[name]);
    assert.ok(candidate, `missing allocation pair for ${name}`);
    const result = await callJson(state.env, state.finance, "POST", "/api/r1/g05/finance/allocations", {
      bankFactId: bankFacts[name], obligationId: obligations[name], amountRial: amounts[name], reason: "تسویه مصنوعی G05",
      allocationCandidateRef: candidate.candidateRef,
      expectedDecision: allocationAction.precondition,
    }, `allocation-${name}-001`);
    assert.equal(result.status, 201, result.text);
    assert.equal(result.payload.allocation.obligationResidualRial, 0);
    assert.equal(result.payload.allocation.bankFactResidualRial, 0);
    allocations[name] = result.payload.allocation.id;
  }
  return { ...state, eventId, evidenceBytes, attachmentId, obligations, bankFacts, allocations };
}

test("D1 runtime remediation batches all 12 snapshot components without contract or fail-closed regression", async () => {
  const expectedSections = [
    "clock", "state", "spine", "trace", "event", "party",
    "attachment", "inventory", "obligation", "bank", "account", "receipt",
  ];
  const state = setup();
  const authorized = await callJson(state.env, state.finance, "GET",
    "/api/r1/g05/cycles/cycle-g05/financial-spine");
  assert.equal(authorized.status, 200, authorized.text);
  assert.deepEqual(Object.keys(authorized.payload).sort(), [
    "actionContext", "completeness", "decisionContext", "ownershipCycleId", "readContractVersion",
    "schemaVersion", "totals", "trace", "vehicleId",
  ]);
  assert.deepEqual(Object.keys(authorized.payload.decisionContext).sort(), [
    "asOf", "authorization", "businessReadiness", "closeoutReadiness", "databaseSchemaVersion",
    "object", "readContractVersion", "readIntegrity", "snapshotId", "stateRevision",
  ]);
  assert.deepEqual(Object.keys(authorized.payload.actionContext).sort(), [
    "allocationCreate", "closeout", "obligationCreate", "syntheticPb01BankFactCreate",
  ]);
  assert.equal(authorized.payload.schemaVersion, "r1-g05-financial-spine-v2");
  assert.equal(authorized.payload.readContractVersion, "r1-g05-financial-spine-read-v4");

  const snapshotBatches = state.DB.batchSql.filter((batch) => (
    batch.some((sql) => sql.includes("r1-g05-decision-snapshot:"))
  ));
  assert.equal(snapshotBatches.length, 1, "the logical snapshot must execute in exactly one D1 batch");
  const snapshotBatch = snapshotBatches[0];
  assert.equal(snapshotBatch.length, expectedSections.length);
  assert.deepEqual(snapshotBatch.map((sql) => (
    sql.match(/r1-g05-decision-snapshot:([a-z]+)/)?.[1]
  )), expectedSections);
  assert.equal(snapshotBatch.every((sql) => (sql.match(/\bUNION\s+ALL\b/gi) ?? []).length === 0), true);
  assert.equal(state.DB.preparedSql.some((sql) => (sql.match(/\bUNION\s+ALL\b/gi) ?? []).length >= 11), false,
    "no 12-term compound snapshot statement may be prepared");

  const deniedExisting = await callJson(state.env, state.tech, "GET",
    "/api/r1/g05/cycles/cycle-g05/financial-spine");
  const deniedMissing = await callJson(state.env, state.tech, "GET",
    "/api/r1/g05/cycles/missing-cycle/financial-spine");
  assert.equal(deniedExisting.status, 404);
  assert.equal(deniedMissing.status, 404);
  assert.equal(deniedExisting.text, deniedMissing.text);
  assertNoProtectedLeak(deniedExisting, ["cycle-g05", "vehicle-g05", "12"]);

  state.DB.failNextBatchContaining("r1-g05-decision-snapshot:trace", "injected snapshot component failure");
  const failed = await callJson(state.env, state.finance, "GET",
    "/api/r1/g05/cycles/cycle-g05/financial-spine");
  assert.equal(failed.status, 500, failed.text);
  assert.deepEqual(failed.payload, { error: { code: "R1_INTERNAL_ERROR", message: "خطای داخلی سامانه" } });
  assertNoProtectedLeak(failed, ["cycle-g05", "vehicle-g05", "injected snapshot component failure"]);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "r1-g05-d1-snapshot-"));
  let peer;
  let diskState;
  try {
    const databasePath = path.join(tempDir, "snapshot.sqlite");
    diskState = setup({ databasePath });
    diskState.raw.exec("PRAGMA journal_mode=WAL");
    const { eventId } = await createFinancialEvent(diskState, "snapshot-consistency-event-001");
    diskState.bucket.failNextPut = true;
    const pending = await callAttachment(diskState.env, diskState.finance, eventId,
      new TextEncoder().encode("pending attachment for snapshot consistency"), "snapshot-consistency-attachment-001");
    assert.equal(pending.status, 503, pending.text);
    const pendingId = diskState.raw.prepare("SELECT attachment_id FROM r1_g05_attachment_intents").get().attachment_id;
    peer = new DatabaseSync(databasePath);
    peer.exec("PRAGMA journal_mode=WAL");
    peer.exec("PRAGMA foreign_keys=ON");
    let interleaved = false;
    diskState.DB.afterBatchStatement = async ({ statement }) => {
      if (!interleaved && statement.sql.includes("r1-g05-decision-snapshot:state")) {
        peer.prepare(`UPDATE r1_g05_attachment_intents
          SET state='available',r2_version='interleaved-version',r2_etag='interleaved-etag',available_at=CURRENT_TIMESTAMP
          WHERE attachment_id=? AND state='pending_r2'`).run(pendingId);
        interleaved = true;
      }
    };
    const stableSnapshot = await callJson(diskState.env, diskState.finance, "GET",
      "/api/r1/g05/cycles/cycle-g05/financial-spine");
    assert.equal(interleaved, true, "external write must commit between snapshot component reads");
    assert.equal(stableSnapshot.status, 200, stableSnapshot.text);
    assert.equal(stableSnapshot.payload.completeness, "COMPLETE");
    assert.equal(stableSnapshot.payload.totals.pendingAttachmentCount, 1,
      "all components must retain the pre-interleave transaction snapshot");
    const nextSnapshot = await callJson(diskState.env, diskState.finance, "GET",
      "/api/r1/g05/cycles/cycle-g05/financial-spine");
    assert.equal(nextSnapshot.status, 200, nextSnapshot.text);
    assert.equal(nextSnapshot.payload.completeness, "COMPLETE");
    assert.equal(nextSnapshot.payload.totals.pendingAttachmentCount, 0);
    assert.notEqual(nextSnapshot.payload.decisionContext.snapshotId,
      stableSnapshot.payload.decisionContext.snapshotId);
  } finally {
    peer?.close();
    diskState?.raw.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("BE-SEAM-02/03/04 returns server authority, separates read integrity, and keeps safe Finance actions usable", async () => {
  const state = setup();
  const { raw, DB, env, finance } = state;
  const initial = await readFinancialSpine(state);
  const decision = initial.payload.decisionContext;
  assert.equal(initial.payload.schemaVersion, "r1-g05-financial-spine-v2");
  assert.equal(initial.payload.readContractVersion, "r1-g05-financial-spine-read-v4");
  assert.equal(decision.readContractVersion, initial.payload.readContractVersion);
  assert.notEqual(decision.databaseSchemaVersion, decision.readContractVersion);
  assert.ok(Number.isFinite(Date.parse(decision.asOf)), decision.asOf);
  assert.match(decision.stateRevision, /^sha256:[0-9a-f]{64}$/);
  assert.match(decision.snapshotId, /^r1-g05-snapshot-[0-9a-f]{64}$/);
  assert.deepEqual(decision.object, {
    kind: "ownership_cycle", vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05",
  });
  assert.match(decision.authorization.decisionRef, /^r1-g05-authz-[0-9a-f]{64}$/);
  for (const protectedIdentity of [finance.id, "membership-subject-finance", ORGANIZATION_ID]) {
    assert.equal(JSON.stringify(decision.authorization).includes(protectedIdentity), false);
  }
  assert.deepEqual(decision.readIntegrity, { status: "COMPLETE", issues: [] });
  assert.equal(initial.payload.completeness, "COMPLETE");
  assert.equal(decision.businessReadiness.status, "BLOCKED");
  assert.ok(decision.businessReadiness.blockers.includes("ACQUISITION_OBLIGATION_REQUIRED"));
  assert.equal(initial.payload.actionContext.syntheticPb01BankFactCreate.enabled, true);
  assert.equal(initial.payload.actionContext.obligationCreate.enabled, false);
  assert.equal(initial.payload.actionContext.allocationCreate.enabled, false);
  assert.equal(initial.payload.actionContext.closeout.enabled, false);

  const noPrecondition = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
    amountRial: 1, postingAt: "2026-08-11", sourceReference: "MISSING-DECISION-PRECONDITION",
  }, "missing-decision-precondition-001");
  assert.equal(noPrecondition.status, 428, noPrecondition.text);
  assert.equal(noPrecondition.payload.error.code, "R1_DECISION_PRECONDITION_REQUIRED");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 0);

  const { eventId } = await createFinancialEvent(state, "be-seam-authority-event-001");
  const actionable = await readFinancialSpine(state);
  assert.equal(actionable.payload.decisionContext.readIntegrity.status, "COMPLETE");
  assert.equal(actionable.payload.decisionContext.businessReadiness.status, "BLOCKED");
  assert.equal(financialAction(actionable, "obligationCreate").enabled, true);
  assert.equal(financialAction(actionable, "syntheticPb01BankFactCreate").enabled, true);
  assert.notEqual(financialAction(actionable, "obligationCreate").actionRef,
    financialAction(actionable, "syntheticPb01BankFactCreate").actionRef);

  const spoofedMetadata = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", {
    eventId, obligationType: "vehicle_acquisition", amountRial: 1_000,
    businessOccurredAt: "2026-08-10", partyId: "party-seller", sourceReference: "SPOOF-MUST-FAIL",
    expectedDecision: financialAction(actionable, "obligationCreate").precondition,
    asOf: "1999-01-01T00:00:00.000Z",
  }, "spoof-server-metadata-001");
  assert.equal(spoofedMetadata.status, 400, spoofedMetadata.text);
  assert.equal(spoofedMetadata.payload.error.code, "R1_SERVER_METADATA_READ_ONLY");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, 0);

  const { result: acquisition } = await callFreshFinance(state, "obligationCreate", "/api/r1/g05/finance/obligations", {
    eventId, obligationType: "vehicle_acquisition", amountRial: 1_000,
    businessOccurredAt: "2026-08-10", partyId: "party-seller", sourceReference: "PARTIAL-PROBE-ACQUISITION",
  }, "partial-probe-obligation-001");
  assert.equal(acquisition.status, 201, acquisition.text);
  DB.resultTransform = (sql, rows) => sql.includes("r1-g05-decision-snapshot:trace") ? [] : rows;
  let partial;
  let partialAttempt;
  try {
    partial = await readFinancialSpine(state);
    const partialBankAction = financialAction(partial, "syntheticPb01BankFactCreate");
    partialAttempt = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", {
      sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
      amountRial: 1, postingAt: "2026-08-11", sourceReference: "PARTIAL-MUST-NOT-WRITE",
      expectedDecision: partialBankAction.precondition,
    }, "partial-read-command-001");
  } finally {
    DB.resultTransform = null;
  }
  assert.equal(partial.payload.completeness, "PARTIAL");
  assert.equal(partial.payload.decisionContext.readIntegrity.status, "PARTIAL");
  assert.ok(partial.payload.decisionContext.readIntegrity.issues.includes("TRACE_TOTAL_MISMATCH"));
  assert.equal(partial.payload.decisionContext.businessReadiness.status, "UNKNOWN");
  assert.equal(partial.payload.totals, null);
  assert.deepEqual(partial.payload.trace, []);
  for (const action of Object.values(partial.payload.actionContext)) assert.equal(action.enabled, false);
  assert.equal(partialAttempt.status, 409, partialAttempt.text);
  assert.equal(partialAttempt.payload.error.code, "R1_ACTION_NOT_AVAILABLE");
  const recoveredAttempt = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
    amountRial: 1, postingAt: "2026-08-11", sourceReference: "PARTIAL-MUST-NOT-WRITE",
    expectedDecision: financialAction(partial, "syntheticPb01BankFactCreate").precondition,
  }, "recovered-partial-read-command-001");
  assert.equal(recoveredAttempt.status, 409, recoveredAttempt.text);
  assert.equal(recoveredAttempt.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 0);
});

test("BE-SEAM-05/06 binds both residuals to one snapshot and invalidates it without breaking exact retry", async () => {
  const state = setup();
  const { raw, env, finance } = state;
  const { eventId } = await createFinancialEvent(state, "be-seam-allocation-event-001");
  const { result: obligationResult } = await callFreshFinance(state, "obligationCreate", "/api/r1/g05/finance/obligations", {
    eventId, obligationType: "vehicle_acquisition", amountRial: 1_000,
    businessOccurredAt: "2026-08-10", partyId: "party-seller", sourceReference: "BE-SEAM-ALLOCATION-OBLIGATION",
  }, "be-seam-allocation-obligation-001");
  assert.equal(obligationResult.status, 201, obligationResult.text);
  const obligationId = obligationResult.payload.obligation.obligationId;
  const { result: bankResult } = await callFreshFinance(state, "syntheticPb01BankFactCreate", "/api/r1/g05/finance/bank-facts", {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
    amountRial: 1_000, postingAt: "2026-08-11", sourceReference: "BE-SEAM-ALLOCATION-BANK",
  }, "be-seam-allocation-bank-001");
  assert.equal(bankResult.status, 201, bankResult.text);
  const bankFactId = bankResult.payload.bankFact.id;
  const allocationRead = await readFinancialSpine(state);
  const allocationAction = financialAction(allocationRead, "allocationCreate");
  assert.equal(allocationAction.enabled, true, JSON.stringify(allocationAction.blockers));
  const candidate = allocationAction.candidates.find((entry) => entry.bankFactId === bankFactId
    && entry.obligationId === obligationId);
  assert.ok(candidate);
  assert.equal(candidate.bankFactResidualRial, 1_000);
  assert.equal(candidate.obligationResidualRial, 1_000);
  assert.equal(candidate.maxAllocationRial, 1_000);
  assert.equal(candidate.snapshotId, allocationAction.precondition.snapshotId);
  assert.equal(candidate.stateRevision, allocationAction.precondition.stateRevision);

  const missing = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: candidate.candidateRef,
    amountRial: 1_000, reason: "missing precondition",
  }, "be-seam-allocation-missing-precondition-001");
  assert.equal(missing.status, 428, missing.text);
  const overflow = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: candidate.candidateRef,
    amountRial: 1_001, reason: "over residual", expectedDecision: allocationAction.precondition,
  }, "be-seam-allocation-overflow-001");
  assert.equal(overflow.status, 409, overflow.text);
  assert.equal(overflow.payload.error.code, "R1_ALLOCATION_EXCEEDS_RESIDUAL");

  const bankAction = financialAction(allocationRead, "syntheticPb01BankFactCreate");
  const invalidator = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "inflow",
    amountRial: 1, postingAt: "2026-08-11", sourceReference: "BE-SEAM-SNAPSHOT-INVALIDATOR",
    expectedDecision: bankAction.precondition,
  }, "be-seam-snapshot-invalidator-001");
  assert.equal(invalidator.status, 201, invalidator.text);
  const stale = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: candidate.candidateRef,
    amountRial: 1_000, reason: "stale snapshot", expectedDecision: allocationAction.precondition,
  }, "be-seam-stale-allocation-001");
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 0);

  const freshRead = await readFinancialSpine(state);
  const freshAction = financialAction(freshRead, "allocationCreate");
  assert.equal(freshAction.candidates.some((entry) => entry.bankFactId === invalidator.payload.bankFact.id
    && entry.obligationId === obligationId), false, "inflow fact must not pair with a payable obligation");
  const freshCandidate = freshAction.candidates.find((entry) => entry.bankFactId === bankFactId
    && entry.obligationId === obligationId);
  assert.ok(freshCandidate);
  const crossSnapshotPair = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: candidate.candidateRef,
    amountRial: 1_000, reason: "old pair under new snapshot", expectedDecision: freshAction.precondition,
  }, "be-seam-cross-snapshot-pair-001");
  assert.equal(crossSnapshotPair.status, 409, crossSnapshotPair.text);
  assert.equal(crossSnapshotPair.payload.error.code, "R1_ALLOCATION_CANDIDATE_MISMATCH");

  const validBody = {
    bankFactId, obligationId, allocationCandidateRef: freshCandidate.candidateRef,
    amountRial: 600, reason: "same snapshot valid allocation", expectedDecision: freshAction.precondition,
  };
  const valid = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", validBody,
    "be-seam-valid-allocation-001");
  assert.equal(valid.status, 201, valid.text);
  assert.equal(valid.payload.allocation.bankFactResidualRial, 400);
  assert.equal(valid.payload.allocation.obligationResidualRial, 400);
  assert.equal(valid.payload.decisionInvalidation.invalidatedSnapshotId, freshAction.precondition.snapshotId);
  const retry = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", validBody,
    "be-seam-valid-allocation-001");
  assert.equal(retry.status, 201, retry.text);
  assert.equal(retry.payload.idempotentReplay, true);
  assert.deepEqual(retry.payload.allocation, valid.payload.allocation);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 1);
  const after = await readFinancialSpine(state);
  assert.notEqual(after.payload.decisionContext.snapshotId, freshAction.precondition.snapshotId);
  const oldSnapshotNewKey = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", validBody,
    "be-seam-old-snapshot-new-key-001");
  assert.equal(oldSnapshotNewKey.status, 409, oldSnapshotNewKey.text);
  assert.equal(oldSnapshotNewKey.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 1);
  const laterAction = financialAction(after, "allocationCreate");
  const laterCandidate = laterAction.candidates.find((entry) => entry.bankFactId === bankFactId
    && entry.obligationId === obligationId);
  assert.ok(laterCandidate);
  const later = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: laterCandidate.candidateRef,
    amountRial: 100, reason: "later valid allocation", expectedDecision: laterAction.precondition,
  }, "be-seam-later-allocation-001");
  assert.equal(later.status, 201, later.text);
  assert.equal(later.payload.allocation.bankFactResidualRial, 300);
  assert.equal(later.payload.allocation.obligationResidualRial, 300);
  const replayAfterLaterMutation = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", validBody,
    "be-seam-valid-allocation-001");
  assert.equal(replayAfterLaterMutation.status, 201, replayAfterLaterMutation.text);
  assert.equal(replayAfterLaterMutation.payload.idempotentReplay, true);
  assert.deepEqual(replayAfterLaterMutation.payload.allocation, valid.payload.allocation);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 2);
});

test("BE-SEAM-05 rejects existing cross-cycle targets and rechecks snapshot plus authorization inside the batch", async () => {
  const state = setup();
  const { raw, DB, env, management, finance } = state;
  const { eventId } = await createFinancialEvent(state, "be-seam-atomic-event-001");
  const { result: obligationResult } = await callFreshFinance(state, "obligationCreate", "/api/r1/g05/finance/obligations", {
    eventId, obligationType: "vehicle_acquisition", amountRial: 500,
    businessOccurredAt: "2026-08-10", partyId: "party-seller", sourceReference: "BE-SEAM-ATOMIC-OBLIGATION",
  }, "be-seam-atomic-obligation-001");
  const obligationId = obligationResult.payload.obligation.obligationId;
  const { result: bankResult } = await callFreshFinance(state, "syntheticPb01BankFactCreate", "/api/r1/g05/finance/bank-facts", {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
    amountRial: 500, postingAt: "2026-08-11", sourceReference: "BE-SEAM-ATOMIC-BANK",
  }, "be-seam-atomic-bank-001");
  const bankFactId = bankResult.payload.bankFact.id;

  const otherEvent = await callJson(env, management, "POST", "/api/r1/g05/events", {
    vehicleId: "vehicle-other", ownershipCycleId: "cycle-other", occurredOn: "2026-08-10",
    eventType: "vehicle_acquisition", title: "existing cross-cycle event",
    performerSubjectId: management.id, assigneeSubjectId: management.id,
  }, "be-seam-other-cycle-event-001");
  assert.equal(otherEvent.status, 201, otherEvent.text);
  const otherRead = await readFinancialSpineForCycle(state, "cycle-other");
  const otherAction = financialAction(otherRead, "obligationCreate");
  const otherObligation = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", {
    eventId: otherEvent.payload.event.id, obligationType: "vehicle_acquisition", amountRial: 200,
    businessOccurredAt: "2026-08-10", partyId: "party-seller", sourceReference: "BE-SEAM-OTHER-OBLIGATION",
    expectedDecision: otherAction.precondition,
  }, "be-seam-other-obligation-001");
  assert.equal(otherObligation.status, 201, otherObligation.text);
  const otherObligationId = otherObligation.payload.obligation.obligationId;

  const crossRead = await readFinancialSpine(state);
  const crossAction = financialAction(crossRead, "allocationCreate");
  const crossCandidate = crossAction.candidates.find((entry) => entry.bankFactId === bankFactId
    && entry.obligationId === obligationId);
  assert.ok(crossCandidate);
  const crossCycle = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId: otherObligationId, allocationCandidateRef: crossCandidate.candidateRef,
    amountRial: 200, reason: "cross-cycle must fail", expectedDecision: crossAction.precondition,
  }, "be-seam-cross-cycle-allocation-001");
  assert.equal(crossCycle.status, 409, crossCycle.text);
  assert.equal(crossCycle.payload.error.code, "R1_ALLOCATION_CANDIDATE_MISMATCH");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 0);

  const atomicRead = await readFinancialSpine(state);
  const atomicAction = financialAction(atomicRead, "allocationCreate");
  const bankAction = financialAction(atomicRead, "syntheticPb01BankFactCreate");
  const atomicCandidate = atomicAction.candidates.find((entry) => entry.bankFactId === bankFactId
    && entry.obligationId === obligationId);
  let injected;
  DB.beforeBatch = async () => {
    injected = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", {
      sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
      amountRial: 1, postingAt: "2026-08-11", sourceReference: "BE-SEAM-ATOMIC-INTERLEAVE",
      expectedDecision: bankAction.precondition,
    }, "be-seam-atomic-interleave-001");
  };
  const atomicStale = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: atomicCandidate.candidateRef,
    amountRial: 500, reason: "interleaved mutation", expectedDecision: atomicAction.precondition,
  }, "be-seam-atomic-allocation-001");
  assert.equal(injected.status, 201, injected.text);
  assert.equal(atomicStale.status, 409, atomicStale.text);
  assert.equal(atomicStale.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 0);

  const authorizationRead = await readFinancialSpine(state);
  const authorizationAction = financialAction(authorizationRead, "allocationCreate");
  const authorizationCandidate = authorizationAction.candidates.find((entry) => entry.bankFactId === bankFactId
    && entry.obligationId === obligationId);
  DB.beforeBatch = async () => {
    raw.prepare("UPDATE r1_g05_organization_memberships SET revoked_at='2026-08-20T00:00:00.000Z' WHERE subject_id=?")
      .run(finance.id);
  };
  const unauthorized = await callJson(env, finance, "POST", "/api/r1/g05/finance/allocations", {
    bankFactId, obligationId, allocationCandidateRef: authorizationCandidate.candidateRef,
    amountRial: 500, reason: "authorization revoked before batch", expectedDecision: authorizationAction.precondition,
  }, "be-seam-atomic-authorization-001");
  assert.equal(unauthorized.status, 404, unauthorized.text);
  assert.equal(unauthorized.payload.error.code, "R1_RESOURCE_UNAVAILABLE");
  assertNoProtectedLeak(unauthorized, [bankFactId, obligationId, otherObligationId, "500"]);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 0);
});

test("BE-SEAM-09 base migration chain through 0034 and collision-checked 0036/0037/0038/0039 replay cleanly without excluded 0035", () => {
  assert.equal(baseMigrations.at(-1), "0034_finance_core_v2_foundation.sql");
  assert.equal(fs.existsSync(path.join(drizzleDir, "0035_finance_bank_integration_seams_v2.sql")), false);
  const raw = baseDb();
  for (const migration of candidateMigrations) assert.doesNotThrow(() => raw.exec(migrationSql(migration)));
  for (const migration of candidateMigrations) assert.doesNotThrow(() => raw.exec(migrationSql(migration)));
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(raw.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name='r1_g05_subject_roles'").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='r1_g05_event_envelopes'").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='index' AND name='r1_g05_finance_event_links_source_unique'").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='r1_g01_cycle_entries'").get().count, 1);
});

test("R-01 preserves distinct recorder/performer identities, business/recorded time and exactly-once correction projections", async () => {
  const state = setup();
  const { raw, env, management, operations } = state;
  const invalid = await callJson(env, management, "POST", "/api/r1/g05/events", {
    vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05", occurredOn: "2026-08-09",
    eventType: "vehicle_work", title: "انجام‌دهنده نامعتبر", performerSubjectId: "subject-missing",
  }, "event-invalid-performer-001");
  assert.equal(invalid.status, 409, invalid.text);
  assert.equal(invalid.payload.error.code, "R1_PERFORMER_UNAVAILABLE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_envelopes").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_revisions").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_projection_heads").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_command_receipts WHERE command_type='r1_g05.event.create'").get().count, 0);

  const spoofedRecorder = await callJson(env, management, "POST", "/api/r1/g05/events", {
    vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05", occurredOn: "2026-08-09",
    eventType: "vehicle_work", title: "ثبت‌کننده جعلی", recorderSubjectId: operations.id,
    performerSubjectId: operations.id,
  }, "event-spoofed-recorder-001");
  assert.equal(spoofedRecorder.status, 409, spoofedRecorder.text);
  assert.equal(spoofedRecorder.payload.error.code, "R1_RECORDER_ASSERTION_MISMATCH");

  const createBody = {
    vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05", occurredOn: "2026-08-10",
    eventType: "vehicle_work", title: "ثبت کار انجام‌شده توسط Subject دیگر", status: "OPEN",
    performerSubjectId: operations.id, assigneeSubjectId: operations.id,
  };
  const created = await callJson(env, management, "POST", "/api/r1/g05/events", createBody, "event-distinct-actors-001");
  assert.equal(created.status, 201, created.text);
  const eventId = created.payload.event.id;
  const original = created.payload.event;
  assert.equal(original.recorderSubjectId, management.id);
  assert.equal(original.performerSubjectId, operations.id);
  assert.notEqual(original.recorderSubjectId, original.performerSubjectId);
  assert.equal(original.businessOccurredOn, "2026-08-10");
  assert.equal(original.occurredOn, original.businessOccurredOn);
  assert.equal(original.task.assigneeSubjectId, operations.id);
  assert.equal(original.revisionActorSubjectId, management.id);
  assert.equal(original.revisionRecordedAt, original.recordedAt);
  assert.ok(Date.parse(original.recordedAt) > Date.parse("2026-08-10T23:59:59.999Z"));
  assert.deepEqual({ ...raw.prepare(`SELECT business_occurred_on,recorder_subject_id,performer_subject_id
    FROM r1_g05_event_envelopes WHERE event_id=?`).get(eventId) }, {
    business_occurred_on: "2026-08-10", recorder_subject_id: management.id, performer_subject_id: operations.id,
  });
  assert.equal(raw.prepare("SELECT assignee_subject_id FROM r1_g05_event_task_links WHERE event_id=?").get(eventId).assignee_subject_id, operations.id);
  grantScope(raw, "membership-subject-operations", "event", eventId);

  const createRetry = await callJson(env, management, "POST", "/api/r1/g05/events", createBody, "event-distinct-actors-001");
  assert.equal(createRetry.status, 201, createRetry.text);
  assert.equal(createRetry.payload.idempotentReplay, true);
  assert.equal(createRetry.payload.event.id, eventId);
  assert.equal(createRetry.payload.event.recordedAt, original.recordedAt);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_envelopes WHERE event_id=?").get(eventId).count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_projection_heads WHERE event_id=?").get(eventId).count, 3);

  const mutationAttempt = await callJson(env, operations, "POST", `/api/r1/g05/events/${eventId}/corrections`, {
    expectedRevision: 1, title: "تلاش تغییر انجام‌دهنده", correctionReason: "must fail",
    performerSubjectId: management.id,
  }, "event-envelope-mutation-001");
  assert.equal(mutationAttempt.status, 409, mutationAttempt.text);
  assert.equal(mutationAttempt.payload.error.code, "R1_EVENT_ENVELOPE_IMMUTABLE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_revisions WHERE event_id=?").get(eventId).count, 1);

  const correctionBody = {
    expectedRevision: 1, title: "متن اصلاح‌شده با هویت‌های ثابت", status: "CONFIRMED",
    correctionReason: "اصلاح متن بدون تغییر حقیقت actor/time",
  };
  const corrected = await callJson(env, operations, "POST", `/api/r1/g05/events/${eventId}/corrections`, correctionBody,
    "event-distinct-correction-001");
  assert.equal(corrected.status, 200, corrected.text);
  assert.equal(corrected.payload.event.revisionActorSubjectId, operations.id);
  assert.notEqual(corrected.payload.event.revisionActorSubjectId, corrected.payload.event.recorderSubjectId);
  for (const field of ["recorderSubjectId", "performerSubjectId", "businessOccurredOn", "recordedAt"]) {
    assert.equal(corrected.payload.event[field], original[field]);
  }
  const hashesBeforeRetry = raw.prepare(`SELECT projection_kind,payload_hash,source_revision
    FROM r1_g05_event_projection_heads WHERE event_id=? ORDER BY projection_kind`).all(eventId).map((row) => ({ ...row }));
  const correctionRetry = await callJson(env, operations, "POST", `/api/r1/g05/events/${eventId}/corrections`, correctionBody,
    "event-distinct-correction-001");
  assert.equal(correctionRetry.status, 200, correctionRetry.text);
  assert.equal(correctionRetry.payload.idempotentReplay, true);
  for (const field of ["recorderSubjectId", "performerSubjectId", "businessOccurredOn", "recordedAt"]) {
    assert.equal(correctionRetry.payload.event[field], original[field]);
  }
  assert.equal(correctionRetry.payload.event.task.assigneeSubjectId, original.task.assigneeSubjectId);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_revisions WHERE event_id=?").get(eventId).count, 2);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_projection_heads WHERE event_id=?").get(eventId).count, 3);
  assert.deepEqual(raw.prepare(`SELECT projection_kind,payload_hash,source_revision
    FROM r1_g05_event_projection_heads WHERE event_id=? ORDER BY projection_kind`).all(eventId).map((row) => ({ ...row })), hashesBeforeRetry);
  assert.deepEqual([...new Set(hashesBeforeRetry.map((row) => row.source_revision))], [2]);
  assert.throws(() => raw.prepare("UPDATE r1_g05_event_envelopes SET performer_subject_id=? WHERE event_id=?").run(management.id, eventId), /immutable/);
  assert.throws(() => raw.prepare("UPDATE domain_records SET occurred_on='2026-08-11' WHERE id=?").run(eventId), /business date is immutable/);
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
});

test("R-03 binds PB-01 to server-owned canonical provenance and rejects a falsely labeled active account with zero effect", async () => {
  const state = setup();
  const { raw, env, finance } = state;
  const { result: falseLabel } = await callFreshFinance(state, "syntheticPb01BankFactCreate", "/api/r1/g05/finance/bank-facts", {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-other", direction: "outflow",
    amountRial: 123, postingAt: "2026-08-11", sourceReference: "FALSE-PB01",
  }, "false-pb01-account-001");
  assert.equal(falseLabel.status, 409, falseLabel.text);
  assert.equal(falseLabel.payload.error.code, "R1_BANK_ACCOUNT_NOT_SYNTHETIC_PB01");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 0);
  assert.equal(raw.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'inflow' THEN amount_rial ELSE -amount_rial END),0) AS effect
    FROM finance_bank_fact_effective_states_v2 WHERE effective_state='active'`).get().effect, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_audit_events_v2 WHERE target_kind='bank_fact'").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2 WHERE command_type='r1_g05.finance.synthetic_pb01.create'").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, 0);

  const body = {
    sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01", direction: "outflow",
    amountRial: 123, postingAt: "2026-08-11", sourceReference: "PB-01-PROVENANCE-POSITIVE",
  };
  const validRead = await readFinancialSpine(state);
  const validAction = financialAction(validRead, "syntheticPb01BankFactCreate");
  const validBody = { ...body, expectedDecision: validAction.precondition };
  const valid = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", validBody, "valid-pb01-account-001");
  assert.equal(valid.status, 201, valid.text);
  assert.equal(valid.payload.bankFact.financialAccountId, "account-pb01");
  assert.match(valid.payload.bankFact.sourceIdentity, /^r1-g05:synthetic-pb01:[0-9a-f]{64}$/);
  assert.deepEqual({ ...raw.prepare("SELECT financial_account_id,source_type,source_reference FROM finance_bank_facts_v2").get() }, {
    financial_account_id: "account-pb01", source_type: "synthetic_pb01", source_reference: body.sourceReference,
  });
  const retry = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", validBody, "valid-pb01-account-001");
  assert.equal(retry.status, 201, retry.text);
  assert.equal(retry.payload.idempotentReplay, true);
  assert.equal(retry.payload.bankFact.id, valid.payload.bankFact.id);
  const alternateRead = await readFinancialSpine(state);
  const alternateAction = financialAction(alternateRead, "syntheticPb01BankFactCreate");
  const alternateKey = await callJson(env, finance, "POST", "/api/r1/g05/finance/bank-facts", {
    ...body, expectedDecision: alternateAction.precondition,
  }, "alternate-pb01-source-001");
  assert.equal(alternateKey.status, 409, alternateKey.text);
  assert.equal(alternateKey.payload.error.code, "R1_BANK_SOURCE_ALREADY_RECORDED");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2 WHERE command_type='r1_g05.finance.synthetic_pb01.create'").get().count, 1);
});

test("R-02 rejects alternate-key canonical economic sources and preserves one 280,000,000 IRR effect", async () => {
  const state = await prepareReadyFixture();
  const { raw, env, finance, eventId, attachmentId } = state;
  const before = {
    obligations: raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count,
    links: raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_finance_event_links").get().count,
    receipts: raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2").get().count,
    audits: raw.prepare("SELECT COUNT(*) AS count FROM finance_audit_events_v2").get().count,
  };
  const attempts = [
    ["duplicate-acquisition-source-001", {
      eventId, businessOccurredAt: "2026-08-10", obligationType: "vehicle_acquisition",
      amountRial: 1_000_000_000, partyId: "party-seller", sourceReference: "SYNTHETIC-G05-ACQUISITION",
    }],
    ["duplicate-direct-source-001", {
      eventId, businessOccurredAt: "2026-08-10", obligationType: "direct_installed_part",
      amountRial: 21_000_000, partyId: "party-parts", sourceReference: "CHANGED-REFERENCE-CANNOT-BYPASS",
      evidenceAttachmentId: attachmentId, inventoryMovementId: 9101,
    }],
    ["duplicate-sale-source-001", {
      eventId, businessOccurredAt: "2026-08-10", obligationType: "vehicle_sale",
      amountRial: 1_300_000_000, partyId: "party-buyer", sourceReference: "SYNTHETIC-G05-SALE",
    }],
  ];
  const duplicateRead = await readFinancialSpine(state);
  const duplicateAction = financialAction(duplicateRead, "obligationCreate");
  for (const [key, body] of attempts) {
    const duplicate = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", {
      ...body, expectedDecision: duplicateAction.precondition,
    }, key);
    assert.equal(duplicate.status, 409, duplicate.text);
    assert.equal(duplicate.payload.error.code, "R1_ECONOMIC_SOURCE_DUPLICATE");
  }
  assert.deepEqual({
    obligations: raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count,
    links: raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_finance_event_links").get().count,
    receipts: raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2").get().count,
    audits: raw.prepare("SELECT COUNT(*) AS count FROM finance_audit_events_v2").get().count,
  }, before);
  assert.deepEqual(raw.prepare(`SELECT economic_role,economic_source_identity
    FROM r1_g05_finance_event_links ORDER BY economic_role`).all().map((row) => ({ ...row })), [
    { economic_role: "acquisition_cost", economic_source_identity: "r1-g05:ownership-cycle:cycle-g05:acquisition_cost" },
    { economic_role: "direct_installed_part_cost", economic_source_identity: "r1-g05:inventory-movement:9101:direct_installed_part_cost" },
    { economic_role: "sale_revenue", economic_source_identity: "r1-g05:ownership-cycle:cycle-g05:sale_revenue" },
  ]);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS count FROM r1_g05_finance_event_links
    WHERE inventory_movement_id=9101 AND economic_role='direct_installed_part_cost'`).get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_inventory_effect_v1 WHERE inventory_movement_id=9101").get().count, 1);
  const independent = raw.prepare(`SELECT
      SUM(CASE WHEN link.economic_role='sale_revenue' THEN obligation.effective_amount_rial ELSE 0 END) AS sale,
      SUM(CASE WHEN link.economic_role='acquisition_cost' THEN obligation.effective_amount_rial ELSE 0 END) AS acquisition,
      SUM(CASE WHEN link.economic_role='direct_installed_part_cost' THEN obligation.effective_amount_rial ELSE 0 END) AS direct_cost,
      SUM(CASE WHEN link.economic_role='sale_revenue' THEN obligation.effective_amount_rial ELSE 0 END)
        - SUM(CASE WHEN link.economic_role='acquisition_cost' THEN obligation.effective_amount_rial ELSE 0 END)
        - SUM(CASE WHEN link.economic_role='direct_installed_part_cost' THEN obligation.effective_amount_rial ELSE 0 END) AS profit
    FROM r1_g05_finance_event_links link
    JOIN finance_obligation_effective_states_v2 obligation ON obligation.id=link.obligation_id
    WHERE link.ownership_cycle_id='cycle-g05' AND obligation.lineage_state='active'`).get();
  assert.deepEqual({ ...independent }, { sale: 1_300_000_000, acquisition: 1_000_000_000, direct_cost: 20_000_000, profit: 280_000_000 });
  const spine = await callJson(env, finance, "GET", "/api/r1/g05/cycles/cycle-g05/financial-spine");
  assert.equal(spine.status, 200, spine.text);
  assert.deepEqual(new Set(spine.payload.trace.map((row) => row.economicSourceIdentity)), new Set([
    "r1-g05:ownership-cycle:cycle-g05:acquisition_cost",
    "r1-g05:inventory-movement:9101:direct_installed_part_cost",
    "r1-g05:ownership-cycle:cycle-g05:sale_revenue",
  ]));
});

test("R-02 database uniqueness resolves a stale alternate-key source race to exactly one obligation", async () => {
  const state = setup();
  const { raw, DB, env, finance } = state;
  const { eventId } = await createFinancialEvent(state, "event-source-race-001");
  const body = {
    eventId, businessOccurredAt: "2026-08-10", obligationType: "vehicle_acquisition",
    amountRial: 1_000_000_000, partyId: "party-seller", sourceReference: "RACE-WINNER-SOURCE",
  };
  const raceRead = await readFinancialSpine(state);
  const raceAction = financialAction(raceRead, "obligationCreate");
  const raceBody = { ...body, expectedDecision: raceAction.precondition };
  let winner;
  DB.beforeBatch = async () => {
    winner = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", raceBody, "source-race-winner-001");
  };
  const loser = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", raceBody, "source-race-loser-001");
  assert.equal(winner.status, 201, winner.text);
  assert.equal(loser.status, 409, loser.text);
  assert.equal(loser.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_finance_event_links").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_audit_events_v2 WHERE target_kind='obligation'").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2 WHERE command_type='r1_g05.finance.obligation.create'").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_idempotency_receipts_v2 WHERE idempotency_key='source-race-loser-001'").get().count, 0);
  assert.equal(raw.prepare("SELECT economic_source_identity FROM r1_g05_finance_event_links").get().economic_source_identity,
    "r1-g05:ownership-cycle:cycle-g05:acquisition_cost");
});

test("BE-SEAM-07 membership-capability-object scope denies cross-object access and the real Worker boundary authenticates", async () => {
  const state = setup();
  const { raw, env, management, finance, operations, tech, selfService } = state;
  assert.throws(() => raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES ('overlap-membership',?,?,'2026-06-01T00:00:00.000Z','test-authority','must fail')`)
    .run(ORGANIZATION_ID, operations.id), /only one effective membership/);
  assert.throws(() => raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES ('overlap-role','membership-subject-operations','ROLE-FINANCE','2026-06-01T00:00:00.000Z','test-authority','must fail')`).run(),
  /only one effective role/);

  for (const [actor, role] of [[management, R1_G05_ROLES.MANAGEMENT], [finance, R1_G05_ROLES.FINANCE], [operations, R1_G05_ROLES.OPERATIONS]]) {
    const probe = await callJson(env, actor, "GET", "/api/r1/g05/role");
    assert.equal(probe.status, 200, probe.text);
    assert.equal(probe.payload.role, role);
  }

  const financeCreateDenied = await callJson(env, finance, "POST", "/api/r1/g05/events", {
    vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05", occurredOn: "2026-08-10",
    eventType: "vehicle_work", title: "Finance must remain read-only", performerSubjectId: finance.id,
  }, "finance-event-create-denied-001");
  assert.equal(financeCreateDenied.status, 403, financeCreateDenied.text);
  assert.equal(financeCreateDenied.payload.error.code, "R1_CAPABILITY_FORBIDDEN");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_revisions").get().count, 0);

  const { eventId } = await createFinancialEvent(state);
  const financeCorrectionDenied = await callJson(env, finance, "POST", `/api/r1/g05/events/${eventId}/corrections`, {
    expectedRevision: 1, title: "Finance must not correct Events", correctionReason: "read-only capability probe",
  }, "finance-event-correct-denied-001");
  assert.equal(financeCorrectionDenied.status, 403, financeCorrectionDenied.text);
  assert.equal(financeCorrectionDenied.payload.error.code, "R1_CAPABILITY_FORBIDDEN");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_revisions WHERE event_id=?").get(eventId).count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_projection_heads WHERE event_id=?").get(eventId).count, 3);
  const correctionBody = {
    expectedRevision: 1, title: "نصب قطعه مستقیم مصنوعی — اصلاح‌شده",
    description: "اصلاح بدون ساخت projection تکراری", status: "CONFIRMED", correctionReason: "اصلاح متن آزمایشی",
  };
  const correction = await callJson(env, operations, "POST", `/api/r1/g05/events/${eventId}/corrections`, correctionBody, "event-correct-001");
  assert.equal(correction.status, 200, correction.text);
  assert.equal(correction.payload.event.revision, 2);
  const correctionRetry = await callJson(env, operations, "POST", `/api/r1/g05/events/${eventId}/corrections`, correctionBody, "event-correct-001");
  assert.equal(correctionRetry.status, 200, correctionRetry.text);
  assert.equal(correctionRetry.payload.idempotentReplay, true);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_revisions WHERE event_id=?").get(eventId).count, 2);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_event_projection_heads WHERE event_id=?").get(eventId).count, 3);
  assert.deepEqual(raw.prepare("SELECT DISTINCT source_revision FROM r1_g05_event_projection_heads WHERE event_id=?").all(eventId).map((row) => row.source_revision), [2]);
  const otherEvent = await callJson(env, management, "POST", "/api/r1/g05/events", {
    vehicleId: "vehicle-other", ownershipCycleId: "cycle-other", occurredOn: "2026-08-10",
    eventType: "vehicle_work", title: "رویداد خارج از scope", status: "OPEN",
    performerSubjectId: management.id, assigneeSubjectId: management.id,
  }, "event-other-001");
  assert.equal(otherEvent.status, 201, otherEvent.text);
  const otherEventId = otherEvent.payload.event.id;
  assert.equal((await callJson(env, operations, "GET", `/api/r1/g05/events/${eventId}`)).status, 200);
  assert.equal((await callJson(env, operations, "GET", "/api/r1/g05/cycles/cycle-g05/operational-summary")).status, 200);

  const crossObject = [
    await callJson(env, operations, "GET", `/api/r1/g05/events/${otherEventId}`),
    await callJson(env, operations, "GET", "/api/r1/g05/events/missing-event"),
    await callJson(env, operations, "GET", "/api/r1/g05/cycles/cycle-other/operational-summary"),
    await callJson(env, operations, "GET", "/api/r1/g05/cycles/missing-cycle/operational-summary"),
  ];
  for (const result of crossObject) {
    assert.equal(result.status, 404);
    assert.equal(result.text, crossObject[0].text);
    assertNoProtectedLeak(result, [otherEventId, "vehicle-other", "cycle-other"]);
  }
  const crossCorrection = await callJson(env, operations, "POST", `/api/r1/g05/events/${otherEventId}/corrections`, {
    expectedRevision: 1, title: "نباید اصلاح شود", correctionReason: "cross object",
  }, "cross-correction-001");
  assert.equal(crossCorrection.status, 404, crossCorrection.text);
  const crossUpload = await callAttachment(env, operations, otherEventId, new TextEncoder().encode("cross"), "cross-upload-001");
  assert.equal(crossUpload.status, 404, crossUpload.text);

  const operationsFinancialUpload = await callAttachment(env, operations, eventId, new TextEncoder().encode("financial"), "operations-financial-001");
  assert.equal(operationsFinancialUpload.status, 403, operationsFinancialUpload.text);
  const downgrade = await callAttachment(env, finance, eventId, new TextEncoder().encode("downgrade"), "downgrade-001", "operational");
  assert.equal(downgrade.status, 409, downgrade.text);
  assert.equal(downgrade.payload.error.code, "R1_ATTACHMENT_CLASS_DOWNGRADE_FORBIDDEN");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_attachment_intents").get().count, 0);

  const evidenceBytes = new TextEncoder().encode("authorized financial evidence");
  const evidence = await callAttachment(env, finance, eventId, evidenceBytes, "authorized-evidence-001");
  assert.equal(evidence.status, 201, evidence.text);
  const attachmentId = evidence.payload.attachment.id;
  const inheritedFinancialDeny = await callJson(env, operations, "GET", `/api/r1/g05/attachments/${attachmentId}/metadata`);
  assert.equal(inheritedFinancialDeny.status, 404, inheritedFinancialDeny.text);
  assertNoProtectedLeak(inheritedFinancialDeny, [attachmentId, sha256(evidenceBytes)]);

  const negativeResults = [
    await callJson(env, tech, "GET", "/api/r1/g05/cycles/cycle-g05/financial-spine"),
    await callJson(env, tech, "GET", "/api/r1/g05/cycles/missing/financial-spine"),
    await callJson(env, selfService, "GET", `/api/r1/g05/attachments/${attachmentId}/metadata`),
    await callJson(env, selfService, "GET", "/api/r1/g05/attachments/missing/metadata"),
  ];
  for (const result of negativeResults) {
    assert.equal(result.status, 404);
    assert.equal(result.text, negativeResults[0].text);
    assertNoProtectedLeak(result, [attachmentId, sha256(evidenceBytes), "280000000"]);
  }

  const unauthenticated = await worker.fetch(new Request("https://candidate.test/api/r1/g05/role"), env, { waitUntil() {} });
  assert.equal(unauthenticated.status, 401);
  const token = "synthetic-worker-session-token";
  const tokenHash = createHash("sha256").update(token).digest("base64url");
  raw.prepare("INSERT INTO auth_sessions (token_hash,person_id,expires_at) VALUES (?,?,?)")
    .run(tokenHash, operations.id, "2099-01-01T00:00:00.000Z");
  const authenticated = await worker.fetch(new Request("https://candidate.test/api/r1/g05/role", {
    headers: { cookie: `parsacar_session=${token}` },
  }), env, { waitUntil() {} });
  assert.equal(authenticated.status, 200);
  assert.equal((await authenticated.json()).role, R1_G05_ROLES.OPERATIONS);
  const authenticatedEvent = await worker.fetch(new Request(`https://candidate.test/api/r1/g05/events/${eventId}`, {
    headers: { cookie: `parsacar_session=${token}` },
  }), env, { waitUntil() {} });
  assert.equal(authenticatedEvent.status, 200);
  assertNoProtectedLeak({ text: await authenticatedEvent.text() }, [attachmentId, "280000000"]);
  const financeToken = "synthetic-worker-finance-session-token";
  raw.prepare("INSERT INTO auth_sessions (token_hash,person_id,expires_at) VALUES (?,?,?)")
    .run(createHash("sha256").update(financeToken).digest("base64url"), finance.id, "2099-01-01T00:00:00.000Z");
  const workerFinancialSpine = await worker.fetch(new Request("https://candidate.test/api/r1/g05/cycles/cycle-g05/financial-spine", {
    headers: { cookie: `parsacar_session=${financeToken}` },
  }), env, { waitUntil() {} });
  assert.equal(workerFinancialSpine.status, 200);
  const workerSpinePayload = await workerFinancialSpine.json();
  assert.equal(workerSpinePayload.readContractVersion, "r1-g05-financial-spine-read-v4");
  assert.match(workerSpinePayload.decisionContext.snapshotId, /^r1-g05-snapshot-[0-9a-f]{64}$/);
  assert.equal(workerSpinePayload.decisionContext.authorization.decisionRef.includes(finance.id), false);
  const crossOriginMutation = await worker.fetch(new Request("https://candidate.test/api/r1/g05/events", {
    method: "POST",
    headers: { cookie: `parsacar_session=${token}`, origin: "https://cross-origin.invalid", "content-type": "application/json" },
    body: "{}",
  }), env, { waitUntil() {} });
  assert.equal(crossOriginMutation.status, 403);
  assert.equal((await crossOriginMutation.json()).error.code, "R1_INVALID_ORIGIN");

  const boundaryNegative = [];
  for (const [actor, suffix, pathname] of [
    [tech, "tech-existing", "/api/r1/g05/cycles/cycle-g05/financial-spine"],
    [tech, "tech-missing", "/api/r1/g05/cycles/missing/financial-spine"],
    [selfService, "self-existing", `/api/r1/g05/attachments/${attachmentId}/metadata`],
    [selfService, "self-missing", "/api/r1/g05/attachments/missing/metadata"],
  ]) {
    const negativeToken = `synthetic-worker-session-${suffix}`;
    raw.prepare("INSERT INTO auth_sessions (token_hash,person_id,expires_at) VALUES (?,?,?)")
      .run(createHash("sha256").update(negativeToken).digest("base64url"), actor.id, "2099-01-01T00:00:00.000Z");
    const response = await worker.fetch(new Request(`https://candidate.test${pathname}`, {
      headers: { cookie: `parsacar_session=${negativeToken}` },
    }), env, { waitUntil() {} });
    boundaryNegative.push({ status: response.status, text: await response.text() });
  }
  for (const result of boundaryNegative) {
    assert.equal(result.status, 404);
    assert.equal(result.text, boundaryNegative[0].text);
    assertNoProtectedLeak(result, [attachmentId, sha256(evidenceBytes), "280000000"]);
  }
});

test("attachment D1-first intent recovers R2 and D1 failures and detects missing or corrupt finalized bytes", async () => {
  const state = setup();
  const { raw, DB, bucket, env, finance } = state;
  const { eventId } = await createFinancialEvent(state);

  DB.failNextBatchContaining("INSERT INTO r1_g05_attachment_intents", "injected initial D1 intent failure");
  const initialD1Failure = await callAttachment(env, finance, eventId,
    new TextEncoder().encode("D1 must commit before R2"), "d1-intent-failure-001");
  assert.equal(initialD1Failure.status, 500, initialD1Failure.text);
  assert.equal(initialD1Failure.payload.error.code, "R1_INTERNAL_ERROR");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_attachment_intents").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_command_receipts WHERE command_type='r1_g05.attachment.create'").get().count, 0);
  assert.equal(bucket.putCount, 0, "R2 must not be called before the durable D1 intent commits");

  const bytesA = new TextEncoder().encode("R2 put failure then retry");
  bucket.failNextPut = true;
  const putFailure = await callAttachment(env, finance, eventId, bytesA, "r2-put-retry-001");
  assert.equal(putFailure.status, 503, putFailure.text);
  assert.equal(putFailure.payload.error.code, "R1_ATTACHMENT_STORE_UNAVAILABLE");
  assert.equal(raw.prepare("SELECT state FROM r1_g05_attachment_intents WHERE expected_content_sha256=?").get(sha256(bytesA)).state, "pending_r2");
  assert.equal(raw.prepare("SELECT recovery_action FROM r1_g05_attachment_reconciliation_v1 WHERE expected_content_sha256=?").get(sha256(bytesA)).recovery_action,
    "RETRY_WRITE_VERIFY_FINALIZE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM attachments").get().count, 0);
  const putRetry = await callAttachment(env, finance, eventId, bytesA, "r2-put-retry-001");
  assert.equal(putRetry.status, 201, putRetry.text);
  assert.equal(putRetry.payload.idempotentReplay, true);
  assert.equal(raw.prepare("SELECT state FROM r1_g05_attachment_intents WHERE attachment_id=?").get(putRetry.payload.attachment.id).state, "available");
  const exactCompletedRetry = await callAttachment(env, finance, eventId, bytesA, "r2-put-retry-001");
  assert.equal(exactCompletedRetry.status, 201, exactCompletedRetry.text);
  assert.equal(exactCompletedRetry.payload.attachment.id, putRetry.payload.attachment.id);
  assert.equal(exactCompletedRetry.payload.idempotentReplay, true);

  const conflict = await callAttachment(env, finance, eventId, new TextEncoder().encode("conflicting bytes"), "r2-put-retry-001");
  assert.equal(conflict.status, 409, conflict.text);
  assert.equal(conflict.payload.error.code, "R1_IDEMPOTENCY_KEY_REUSED");

  const bytesB = new TextEncoder().encode("R2 success then injected D1 finalize failure");
  DB.failNextBatchContaining("INSERT INTO attachments");
  const finalizeFailure = await callAttachment(env, finance, eventId, bytesB, "d1-finalize-retry-001");
  assert.equal(finalizeFailure.status, 503, finalizeFailure.text);
  assert.equal(finalizeFailure.payload.error.code, "R1_ATTACHMENT_FINALIZE_PENDING");
  const pending = raw.prepare("SELECT * FROM r1_g05_attachment_intents WHERE expected_content_sha256=?").get(sha256(bytesB));
  assert.equal(pending.state, "pending_r2");
  assert.equal(bucket.objects.has(pending.object_key), true);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM attachments WHERE id=?").get(pending.attachment_id).count, 0);
  const putsBeforeFinalizeRetry = bucket.putCount;
  const finalizeRetry = await callAttachment(env, finance, eventId, bytesB, "d1-finalize-retry-001");
  assert.equal(finalizeRetry.status, 201, finalizeRetry.text);
  assert.equal(finalizeRetry.payload.idempotentReplay, true);
  assert.equal(bucket.putCount, putsBeforeFinalizeRetry, "valid deterministic R2 object must not be rewritten on finalize retry");
  assert.equal(raw.prepare("SELECT state FROM r1_g05_attachment_intents WHERE attachment_id=?").get(pending.attachment_id).state, "available");

  const attachmentId = finalizeRetry.payload.attachment.id;
  const objectKey = finalizeRetry.payload.attachment.objectKey;
  assert.equal(finalizeRetry.payload.attachment.stableSourceKey,
    `canonical-event:${eventId}:sha256:${sha256(bytesB)}`);
  const saved = bucket.objects.get(objectKey);
  bucket.objects.delete(objectKey);
  const missing = await callJson(env, finance, "GET", `/api/r1/g05/attachments/${attachmentId}/metadata`);
  assert.equal(missing.status, 500, missing.text);
  assert.equal(missing.payload.error.code, "R1_ATTACHMENT_INTEGRITY_FAILED");
  bucket.objects.set(objectKey, { ...saved, body: new TextEncoder().encode("corrupt replacement with preserved metadata") });
  const corrupt = await readEndpoint(env, finance, `/api/r1/g05/attachments/${attachmentId}/content`);
  assert.equal(corrupt.status, 500, corrupt.text);
  assert.equal(corrupt.payload.error.code, "R1_ATTACHMENT_INTEGRITY_FAILED");
  assert.notDeepEqual(corrupt.bytes, bytesB);
  bucket.objects.set(objectKey, saved);
  const recovered = await readEndpoint(env, finance, `/api/r1/g05/attachments/${attachmentId}/content`);
  assert.equal(recovered.status, 200);
  assert.deepEqual(recovered.bytes, bytesB);
  bucket.objects.set(objectKey, { ...saved, customMetadata: { ...saved.customMetadata, source: "wrong-source" } });
  const wrongSource = await callJson(env, finance, "GET", `/api/r1/g05/attachments/${attachmentId}/metadata`);
  assert.equal(wrongSource.status, 500, wrongSource.text);
  assert.equal(wrongSource.payload.error.code, "R1_ATTACHMENT_INTEGRITY_FAILED");
  bucket.objects.set(objectKey, saved);
  raw.prepare("UPDATE r1_g05_organization_memberships SET revoked_at='2026-08-20T00:00:00.000Z' WHERE subject_id='subject-finance'").run();
  const revoked = await callJson(env, finance, "GET", "/api/r1/g05/role");
  assert.equal(revoked.status, 404, revoked.text);
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
});

test("BE-SEAM-08 recomputes Party balance, inventory effect, 280,000,000 IRR profit and preserves immutable close retry", async () => {
  const state = await prepareReadyFixture();
  const { raw, bucket, env, management, finance, operations, eventId, evidenceBytes, attachmentId, obligations, bankFacts, allocations } = state;

  const spine = await callJson(env, finance, "GET", "/api/r1/g05/cycles/cycle-g05/financial-spine");
  assert.equal(spine.status, 200, spine.text);
  assert.equal(spine.payload.completeness, "COMPLETE");
  assert.deepEqual(spine.payload.totals, {
    effectiveSaleRevenueRial: 1_300_000_000,
    acquisitionCostRial: 1_000_000_000,
    directCostRial: 20_000_000,
    vehicleProfitRial: 280_000_000,
    unresolvedMaterialCount: 0,
    evidenceGapCount: 0,
    inventoryEffectGapCount: 0,
    inventoryEffectCount: 1,
    partyBalanceResidualRial: 0,
    pendingAttachmentCount: 0,
    untracedFinanceCount: 0,
    bankFactResidualRial: 0,
  });
  const profit = raw.prepare(`SELECT
      SUM(CASE WHEN link.economic_role='sale_revenue' THEN obligation.effective_amount_rial ELSE 0 END)
      - SUM(CASE WHEN link.economic_role='acquisition_cost' THEN obligation.effective_amount_rial ELSE 0 END)
      - SUM(CASE WHEN link.economic_role='direct_installed_part_cost' THEN obligation.effective_amount_rial ELSE 0 END) AS profit_rial
    FROM r1_g05_finance_event_links link
    JOIN finance_obligation_effective_states_v2 obligation ON obligation.id=link.obligation_id
    WHERE link.ownership_cycle_id='cycle-g05' AND obligation.lineage_state='active'`).get().profit_rial;
  assert.equal(profit, 280_000_000);
  assert.deepEqual(raw.prepare(`SELECT party_id,party_balance_rial FROM r1_g05_party_balance_v1
    WHERE ownership_cycle_id='cycle-g05' ORDER BY party_id`).all().map((row) => ({ ...row })), [
    { party_id: "party-buyer", party_balance_rial: 0 },
    { party_id: "party-parts", party_balance_rial: 0 },
    { party_id: "party-seller", party_balance_rial: 0 },
  ]);
  assert.deepEqual({ ...raw.prepare(`SELECT inventory_movement_id,item_id,quantity_effect,direct_cost_rial
    FROM r1_g05_inventory_effect_v1 WHERE ownership_cycle_id='cycle-g05'`).get() }, {
    inventory_movement_id: 9101, item_id: 9001, quantity_effect: -1, direct_cost_rial: 20_000_000,
  });
  const directTrace = spine.payload.trace.find((row) => row.economicRole === "direct_installed_part_cost");
  assert.deepEqual({
    vehicleId: directTrace.vehicleId, cycleId: directTrace.ownershipCycleId, eventId: directTrace.eventId,
    obligationId: directTrace.obligationId, attachmentId: directTrace.evidenceAttachmentId,
    bankFactId: directTrace.bankFactId, allocationId: directTrace.allocationId,
    partyId: directTrace.partyId, partyRole: directTrace.contextualPartyRole,
    inventoryMovementId: directTrace.inventoryMovementId, inventoryQuantityEffect: directTrace.inventoryQuantityEffect,
  }, {
    vehicleId: "vehicle-g05", cycleId: "cycle-g05", eventId,
    obligationId: obligations.direct, attachmentId, bankFactId: bankFacts.direct, allocationId: allocations.direct,
    partyId: "party-parts", partyRole: "parts_provider", inventoryMovementId: 9101, inventoryQuantityEffect: -1,
  });
  assert.equal(directTrace.evidenceContentSha256, sha256(evidenceBytes));

  const operational = await callJson(env, operations, "GET", "/api/r1/g05/cycles/cycle-g05/operational-summary");
  assert.equal(operational.status, 200, operational.text);
  assertNoProtectedLeak(operational, [obligations.direct, bankFacts.direct, attachmentId, "280000000"]);
  const operationsFinance = await callJson(env, operations, "GET", "/api/r1/g05/cycles/cycle-g05/financial-spine");
  assert.equal(operationsFinance.status, 403, operationsFinance.text);
  assertNoProtectedLeak(operationsFinance, [obligations.direct, bankFacts.direct, attachmentId, "280000000"]);

  const objectKey = spine.payload.trace.find((row) => row.evidenceAttachmentId)?.evidenceAttachmentId === attachmentId
    ? raw.prepare("SELECT object_key FROM r1_g05_attachment_integrity WHERE attachment_id=?").get(attachmentId).object_key : null;
  const closeoutRead = await readFinancialSpine(state, management);
  const closeoutAction = financialAction(closeoutRead, "closeout");
  assert.equal(closeoutAction.enabled, true, JSON.stringify(closeoutAction.blockers));
  const closeBody = { closedOn: "2026-08-12", expectedDecision: closeoutAction.precondition };
  const saved = bucket.objects.get(objectKey);
  bucket.objects.set(objectKey, { ...saved, body: new TextEncoder().encode("corrupt before close") });
  const integrityBlockedClose = await callJson(env, management, "POST", "/api/r1/g05/cycles/cycle-g05/closeout",
    closeBody, "closeout-integrity-blocked-001");
  assert.equal(integrityBlockedClose.status, 500, integrityBlockedClose.text);
  assert.equal(integrityBlockedClose.payload.error.code, "R1_ATTACHMENT_INTEGRITY_FAILED");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts").get().count, 0);
  bucket.objects.set(objectKey, saved);

  const close = await callJson(env, management, "POST", "/api/r1/g05/cycles/cycle-g05/closeout",
    closeBody, "closeout-001");
  assert.equal(close.status, 201, close.text);
  assert.equal(close.payload.receipt.vehicleProfitRial, 280_000_000);
  const obligationCount = raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count;
  const bankFactCount = raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count;
  const allocationCount = raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count;
  const auditCount = raw.prepare("SELECT COUNT(*) AS count FROM finance_audit_events_v2").get().count;
  const closedRead = await readFinancialSpine(state);
  const closedObligationAction = financialAction(closedRead, "obligationCreate");
  const postCloseObligation = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", {
    eventId, businessOccurredAt: "2026-08-13", obligationType: "direct_installed_part", amountRial: 1,
    partyId: "party-parts", sourceReference: "POST-CLOSE-MUST-FAIL",
    evidenceAttachmentId: attachmentId, inventoryMovementId: 9102,
    expectedDecision: closedObligationAction.precondition,
  }, "post-close-obligation-001");
  assert.equal(postCloseObligation.status, 409, postCloseObligation.text);
  assert.equal(postCloseObligation.payload.error.code, "R1_POST_CLOSE_MUTATION_FORBIDDEN");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, obligationCount);
  const postCloseCorrection = await callJson(env, operations, "POST", `/api/r1/g05/events/${eventId}/corrections`, {
    expectedRevision: 1, title: "اصلاح پس از بستن", correctionReason: "must fail",
  }, "post-close-correction-001");
  assert.equal(postCloseCorrection.status, 409, postCloseCorrection.text);
  assert.equal(postCloseCorrection.payload.error.code, "R1_POST_CLOSE_MUTATION_FORBIDDEN");
  const postCloseAttachment = await callAttachment(env, finance, eventId,
    new TextEncoder().encode("post-close attachment must fail"), "post-close-attachment-001");
  assert.equal(postCloseAttachment.status, 409, postCloseAttachment.text);
  assert.equal(postCloseAttachment.payload.error.code, "R1_POST_CLOSE_MUTATION_FORBIDDEN");
  bucket.objects.set(objectKey, { ...saved, body: new TextEncoder().encode("external corruption after immutable close") });
  const retry = await callJson(env, management, "POST", "/api/r1/g05/cycles/cycle-g05/closeout",
    closeBody, "closeout-001");
  assert.equal(retry.status, 201, retry.text);
  assert.equal(retry.payload.receipt.id, close.payload.receipt.id);
  assert.equal(retry.payload.idempotentReplay, true);
  bucket.objects.set(objectKey, saved);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts").get().count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2").get().count, obligationCount);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_bank_facts_v2").get().count, bankFactCount);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2").get().count, allocationCount);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_audit_events_v2").get().count, auditCount);
  assert.throws(() => raw.prepare("UPDATE r1_g05_closeout_receipts SET vehicle_profit_rial=1").run(), /immutable/);
  assert.throws(() => raw.prepare("DELETE FROM r1_g05_closeout_receipts").run(), /cannot be deleted/);

  raw.prepare("UPDATE r1_g05_organization_memberships SET disabled_at='2026-08-20T00:00:00.000Z' WHERE subject_id='subject-operations'").run();
  const disabled = await callJson(env, operations, "GET", "/api/r1/g05/role");
  assert.equal(disabled.status, 404, disabled.text);
  assert.equal(raw.prepare("SELECT created_by_subject_id FROM r1_g05_event_revisions WHERE event_id=? AND revision=1").get(eventId).created_by_subject_id, operations.id);
  assert.throws(() => raw.prepare("DELETE FROM r1_g05_organization_memberships WHERE subject_id='subject-operations'").run(), /history cannot be deleted/);
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
});

test("closeout precedence separates pre-revalidation staleness from guarded-write current-state drift", async () => {
  {
    const state = await prepareReadyFixture();
    const { raw, DB, env, management, finance, eventId, attachmentId } = state;
    const decisionRead = await readFinancialSpine(state, management);
    const financeDecisionRead = await readFinancialSpine(state, finance);
    const closeoutAction = financialAction(decisionRead, "closeout");
    const obligationAction = financialAction(financeDecisionRead, "obligationCreate");
    let injectedResult;
    DB.beforeNextBatchContaining("r1-g05-decision-snapshot:clock", async ({ statements }) => {
      assert.equal(statements.some((statement) => statement.sql.includes("INSERT INTO r1_g05_closeout_receipts")), false);
      injectedResult = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", {
        eventId, businessOccurredAt: "2026-08-12", obligationType: "direct_installed_part", amountRial: 5_000_000,
        partyId: "party-parts", sourceReference: "EARLY-INTERLEAVED-SECOND-DIRECT-SOURCE",
        evidenceAttachmentId: attachmentId, inventoryMovementId: 9102,
        expectedDecision: obligationAction.precondition,
      }, "early-interleaved-obligation-001");
    });
    const close = await callJson(env, management, "POST", "/api/r1/g05/cycles/cycle-g05/closeout",
      { closedOn: "2026-08-12", expectedDecision: closeoutAction.precondition }, "early-interleaved-closeout-001");
    assert.equal(injectedResult.status, 201, injectedResult.text);
    assert.equal(close.status, 409, close.text);
    assert.equal(close.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
    assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts").get().count, 0);
    assert.equal(raw.prepare("SELECT closed_on FROM vehicle_ownership_cycles WHERE id='cycle-g05'").get().closed_on, null);
    assert.equal(raw.prepare(`SELECT COUNT(*) AS count FROM finance_obligation_cycles_v2 cycle_link
      WHERE cycle_link.ownership_cycle_id='cycle-g05'`).get().count, 4);
  }

  {
    const state = await prepareReadyFixture();
    const { raw, DB, env, management, finance, eventId, attachmentId } = state;
    const decisionRead = await readFinancialSpine(state, management);
    const financeDecisionRead = await readFinancialSpine(state, finance);
    const closeoutAction = financialAction(decisionRead, "closeout");
    const obligationAction = financialAction(financeDecisionRead, "obligationCreate");
    let injectedResult;
    DB.beforeNextBatchContaining("INSERT INTO r1_g05_closeout_receipts", async ({ statements }) => {
      assert.equal(statements.some((statement) => statement.sql.includes("r1-g05-decision-snapshot:")), false);
      assert.equal(statements.some((statement) => statement.sql.includes("INSERT INTO r1_g05_closeout_receipts")), true);
      injectedResult = await callJson(env, finance, "POST", "/api/r1/g05/finance/obligations", {
        eventId, businessOccurredAt: "2026-08-12", obligationType: "direct_installed_part", amountRial: 5_000_000,
        partyId: "party-parts", sourceReference: "WRITE-BOUNDARY-SECOND-DIRECT-SOURCE",
        evidenceAttachmentId: attachmentId, inventoryMovementId: 9102,
        expectedDecision: obligationAction.precondition,
      }, "write-boundary-obligation-001");
    });
    const close = await callJson(env, management, "POST", "/api/r1/g05/cycles/cycle-g05/closeout",
      { closedOn: "2026-08-12", expectedDecision: closeoutAction.precondition }, "write-boundary-closeout-001");
    assert.equal(injectedResult.status, 201, injectedResult.text);
    assert.equal(close.status, 409, close.text);
    assert.equal(close.payload.error.code, "R1_CLOSEOUT_BLOCKED_CURRENT_STATE");
    assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts").get().count, 0);
    assert.equal(raw.prepare("SELECT closed_on FROM vehicle_ownership_cycles WHERE id='cycle-g05'").get().closed_on, null);
    assert.equal(raw.prepare(`SELECT COUNT(*) AS count FROM finance_obligation_cycles_v2 cycle_link
      WHERE cycle_link.ownership_cycle_id='cycle-g05'`).get().count, 4);
  }
});

test("BE-SEAM-07 closeout batch-time authorization revocation returns the uniform unavailable envelope", async () => {
  const state = await prepareReadyFixture();
  const { raw, DB, env, management } = state;
  const decisionRead = await readFinancialSpine(state, management);
  const closeoutAction = financialAction(decisionRead, "closeout");
  assert.equal(closeoutAction.enabled, true, JSON.stringify(closeoutAction.blockers));
  DB.beforeNextBatchContaining("INSERT INTO r1_g05_closeout_receipts", async ({ statements }) => {
    assert.equal(statements.some((statement) => statement.sql.includes("r1-g05-decision-snapshot:")), false);
    raw.prepare("UPDATE r1_g05_organization_memberships SET revoked_at='2026-08-20T00:00:00.000Z' WHERE subject_id=?")
      .run(management.id);
  });
  const denied = await callJson(env, management, "POST", "/api/r1/g05/cycles/cycle-g05/closeout", {
    closedOn: "2026-08-12", expectedDecision: closeoutAction.precondition,
  }, "closeout-revoked-at-batch-001");
  assert.equal(denied.status, 404, denied.text);
  assert.equal(denied.payload.error.code, "R1_RESOURCE_UNAVAILABLE");
  assert.notEqual(denied.payload.error.code, "R1_DECISION_SNAPSHOT_STALE");
  assert.notEqual(denied.payload.error.code, "R1_CLOSEOUT_BLOCKED_CURRENT_STATE");
  assertNoProtectedLeak(denied, ["cycle-g05", "vehicle-g05", "280000000"]);
  const unavailableControl = await callJson(env, management, "GET",
    "/api/r1/g05/cycles/missing-cycle/financial-spine");
  assert.equal(unavailableControl.status, 404, unavailableControl.text);
  assert.equal(denied.text, unavailableControl.text);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts").get().count, 0);
  assert.equal(raw.prepare("SELECT closed_on FROM vehicle_ownership_cycles WHERE id='cycle-g05'").get().closed_on, null);
});

async function callFreshFinanceForCycle(state, cycleId, actionKind, pathname, body, key, actor = state.finance) {
  const read = await readFinancialSpineForCycle(state, cycleId, actor);
  const action = financialAction(read, actionKind);
  assert.equal(action.enabled, true, `${actionKind} disabled for ${cycleId}: ${JSON.stringify(action.blockers)}`);
  const result = await callJson(state.env, actor, "POST", pathname, {
    ...body,
    expectedDecision: action.precondition,
  }, key);
  return { read, action, result };
}

async function completeG01Cycle(state, {
  vehicleId, cycleId, cycleNumber, openedOn, directOn, soldOn, closedOn,
  purchaseRial, directRial, saleRial, inventoryMovementId,
  parties = { seller: "party-seller", parts: "party-parts", buyer: "party-buyer" },
}) {
  const suffix = `g01-c${cycleNumber}`;
  const eventInputs = [
    ["acquisition", "vehicle_acquisition", openedOn, `خرید چرخه ${cycleNumber}`],
    ["direct", "installed_part", directOn, `نصب قطعه چرخه ${cycleNumber}`],
    ["sale", "vehicle_sale", soldOn, `فروش چرخه ${cycleNumber}`],
  ];
  const events = {};
  for (const [kind, eventType, occurredOn, title] of eventInputs) {
    const created = await callJson(state.env, state.management, "POST", "/api/r1/g05/events", {
      vehicleId, ownershipCycleId: cycleId, occurredOn, eventType, title,
      description: `رویداد مصنوعی مستقل ${suffix}-${kind}`, status: "OPEN",
      performerSubjectId: state.management.id, assigneeSubjectId: state.management.id,
    }, `${suffix}-event-${kind}`);
    assert.equal(created.status, 201, created.text);
    events[kind] = created.payload.event;
    assert.equal(events[kind].ownershipCycleId, cycleId);
    assert.equal(events[kind].vehicleId, vehicleId);
  }

  const evidenceBytes = new TextEncoder().encode(`SYNTHETIC ${suffix} DIRECT COST EVIDENCE\n`);
  const attachment = await callAttachment(state.env, state.finance, events.direct.id,
    evidenceBytes, `${suffix}-attachment`);
  assert.equal(attachment.status, 201, attachment.text);
  const attachmentId = attachment.payload.attachment.id;

  state.raw.prepare(`INSERT INTO inventory_movements
    (id,item_id,vehicle_id,movement_type,quantity,performed_by,note)
    VALUES (?,9001,?,'install',1,'مدیریت مصنوعی',?)`)
    .run(inventoryMovementId, vehicleId, `G01 cycle ${cycleNumber} direct install`);
  state.raw.prepare(`INSERT INTO inventory_movement_cycles (movement_id,ownership_cycle_id)
    VALUES (?,?)`).run(inventoryMovementId, cycleId);

  if (cycleNumber === 1) {
    const { result: mismatched } = await callFreshFinanceForCycle(state, cycleId, "obligationCreate",
      "/api/r1/g05/finance/obligations", {
        eventId: events.acquisition.id, obligationType: "vehicle_sale", amountRial: saleRial,
        partyId: parties.buyer, businessOccurredAt: openedOn,
        sourceReference: `${suffix.toUpperCase()}-MISMATCH-MUST-FAIL`,
      }, `${suffix}-obligation-mismatch`);
    assert.equal(mismatched.status, 409, mismatched.text);
    assert.equal(mismatched.payload.error.code, "R1_CYCLE_ISOLATION_CONFLICT");
  }

  const obligationInputs = [
    ["acquisition", events.acquisition.id, "vehicle_acquisition", purchaseRial, parties.seller, openedOn, null, null],
    ["direct", events.direct.id, "direct_installed_part", directRial, parties.parts, directOn, attachmentId, inventoryMovementId],
    ["sale", events.sale.id, "vehicle_sale", saleRial, parties.buyer, soldOn, null, null],
  ];
  const obligations = {};
  for (const [kind, eventId, obligationType, amountRial, partyId, businessOccurredAt,
    evidenceAttachmentId, movementId] of obligationInputs) {
    const { result } = await callFreshFinanceForCycle(state, cycleId, "obligationCreate",
      "/api/r1/g05/finance/obligations", {
        eventId, obligationType, amountRial, partyId, businessOccurredAt,
        sourceReference: `${suffix.toUpperCase()}-${kind.toUpperCase()}`,
        ...(evidenceAttachmentId ? { evidenceAttachmentId, inventoryMovementId: movementId } : {}),
      }, `${suffix}-obligation-${kind}`);
    assert.equal(result.status, 201, result.text);
    obligations[kind] = result.payload.obligation.obligationId;
  }

  const bankInputs = [
    ["acquisition", "outflow", purchaseRial, obligations.acquisition],
    ["direct", "outflow", directRial, obligations.direct],
    ["sale", "inflow", saleRial, obligations.sale],
  ];
  const bankFacts = {};
  for (const [kind, direction, amountRial] of bankInputs) {
    const { result } = await callFreshFinanceForCycle(state, cycleId,
      "syntheticPb01BankFactCreate", "/api/r1/g05/finance/bank-facts", {
        sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01",
        direction, amountRial, postingAt: soldOn,
        sourceReference: `PB-01-${suffix.toUpperCase()}-${kind.toUpperCase()}`,
      }, `${suffix}-bank-${kind}`);
    assert.equal(result.status, 201, result.text);
    bankFacts[kind] = result.payload.bankFact.id;
  }

  const allocations = {};
  for (const [kind, , amountRial, obligationId] of bankInputs) {
    const read = await readFinancialSpineForCycle(state, cycleId, state.finance);
    const action = financialAction(read, "allocationCreate");
    const candidate = action.candidates.find((entry) => entry.bankFactId === bankFacts[kind]
      && entry.obligationId === obligationId);
    assert.ok(candidate, `missing same-cycle allocation candidate ${cycleId}/${kind}`);
    const result = await callJson(state.env, state.finance, "POST", "/api/r1/g05/finance/allocations", {
      bankFactId: bankFacts[kind], obligationId, allocationCandidateRef: candidate.candidateRef,
      amountRial, reason: `تسویه مستقل ${suffix}-${kind}`, expectedDecision: action.precondition,
    }, `${suffix}-allocation-${kind}`);
    assert.equal(result.status, 201, result.text);
    allocations[kind] = result.payload.allocation.id;
  }

  const ready = await readFinancialSpineForCycle(state, cycleId, state.management);
  assert.equal(ready.payload.totals.effectiveSaleRevenueRial, saleRial);
  assert.equal(ready.payload.totals.acquisitionCostRial, purchaseRial);
  assert.equal(ready.payload.totals.directCostRial, directRial);
  assert.equal(ready.payload.totals.vehicleProfitRial, saleRial - purchaseRial - directRial);
  const closeAction = financialAction(ready, "closeout");
  assert.equal(closeAction.enabled, true, JSON.stringify(closeAction.blockers));
  if (cycleNumber === 1) {
    const tooEarly = await callJson(state.env, state.management, "POST",
      `/api/r1/g05/cycles/${cycleId}/closeout`, {
        closedOn: directOn, expectedDecision: closeAction.precondition,
      }, `${suffix}-closeout-too-early`);
    assert.equal(tooEarly.status, 409, tooEarly.text);
    assert.equal(tooEarly.payload.error.code, "R1_CYCLE_CLOSE_STATE_INVALID");
    assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts WHERE ownership_cycle_id=?")
      .get(cycleId).count, 0);
  }
  const close = await callJson(state.env, state.management, "POST",
    `/api/r1/g05/cycles/${cycleId}/closeout`, {
      closedOn, expectedDecision: closeAction.precondition,
    }, `${suffix}-closeout`);
  assert.equal(close.status, 201, close.text);
  assert.equal(close.payload.receipt.ownershipCycleId, cycleId);
  assert.equal(close.payload.receipt.vehicleId, vehicleId);

  return {
    events, attachmentId, obligations, bankFacts, allocations,
    saleId: state.raw.prepare("SELECT id FROM r1_g01_cycle_sales WHERE ownership_cycle_id=?").get(cycleId).id,
    closeoutId: close.payload.receipt.id,
  };
}

test("G01 / GV-01 completes two immutable VIN-stable cycles with exact isolated economics and source IDs", async () => {
  const state = setup();
  const { raw, env, management, finance, operations } = state;
  const fullVin = "R1GLDNN0000000001";
  const acquisitionBody = { fullVin, name: "خودروی طلایی G01", openedOn: "2026-01-05" };

  const first = await callJson(env, management, "POST", "/api/r1/g01/vehicle-assets",
    acquisitionBody, "g01-acquire-cycle-1");
  assert.equal(first.status, 201, first.text);
  assert.equal(first.payload.reacquiredExistingAsset, false);
  assert.equal(first.payload.cycle.number, 1);
  const vehicleId = first.payload.vehicle.id;
  const cycle1Id = first.payload.cycle.id;

  const firstReplay = await callJson(env, management, "POST", "/api/r1/g01/vehicle-assets",
    acquisitionBody, "g01-acquire-cycle-1");
  assert.equal(firstReplay.status, 201, firstReplay.text);
  assert.equal(firstReplay.payload.idempotentReplay, true);
  assert.equal(firstReplay.payload.vehicle.id, vehicleId);
  assert.equal(firstReplay.payload.cycle.id, cycle1Id);

  const premature = await callJson(env, management, "POST", "/api/r1/g01/vehicle-assets", {
    fullVin, name: "خودروی طلایی G01", openedOn: "2026-02-01",
  }, "g01-premature-cycle-2");
  assert.equal(premature.status, 409, premature.text);
  assert.equal(premature.payload.error.code, "R1_ACTIVE_CYCLE_EXISTS");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM vehicle_asset_identities WHERE full_vin=?").get(fullVin).count, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_cycle_entries WHERE vehicle_id=?").get(vehicleId).count, 1);

  const cycle1 = await completeG01Cycle(state, {
    vehicleId, cycleId: cycle1Id, cycleNumber: 1,
    openedOn: "2026-01-05", directOn: "2026-01-06", soldOn: "2026-01-07", closedOn: "2026-01-10",
    purchaseRial: 1_000_000_000, directRial: 20_000_000, saleRial: 1_150_000_000,
    inventoryMovementId: 9201,
  });
  const cycle1ClosedRead = await readFinancialSpineForCycle(state, cycle1Id, finance);
  const cycle1Revision = cycle1ClosedRead.payload.decisionContext.stateRevision;

  const cycle2Parties = {
    seller: "party-cycle2-seller", parts: "party-cycle2-parts", buyer: "party-cycle2-buyer",
  };
  for (const [id, displayName] of [
    [cycle2Parties.seller, "فروشنده مستقل چرخه دوم"],
    [cycle2Parties.parts, "تأمین‌کننده مستقل چرخه دوم"],
    [cycle2Parties.buyer, "خریدار مستقل چرخه دوم"],
  ]) {
    raw.prepare(`INSERT INTO contact_entities
      (id,display_name,entity_group,identity_status,active)
      VALUES (?,?,'آزمایشی G01','تأییدشده',1)`).run(id, displayName);
  }

  const second = await callJson(env, management, "POST", "/api/r1/g01/vehicle-assets", {
    fullVin, name: "خودروی طلایی G01", openedOn: "2026-02-01",
  }, "g01-acquire-cycle-2");
  assert.equal(second.status, 201, second.text);
  assert.equal(second.payload.reacquiredExistingAsset, true);
  assert.equal(second.payload.vehicle.id, vehicleId);
  assert.equal(second.payload.cycle.number, 2);
  const cycle2Id = second.payload.cycle.id;
  assert.notEqual(cycle2Id, cycle1Id);

  const cycle2 = await completeG01Cycle(state, {
    vehicleId, cycleId: cycle2Id, cycleNumber: 2,
    openedOn: "2026-02-01", directOn: "2026-02-02", soldOn: "2026-02-03", closedOn: "2026-02-06",
    purchaseRial: 1_100_000_000, directRial: 30_000_000, saleRial: 1_300_000_000,
    inventoryMovementId: 9202, parties: cycle2Parties,
  });

  const economics = raw.prepare(`SELECT ownership_cycle_id,cycle_number,effective_sale_revenue_rial,
      acquisition_cost_rial,direct_cost_rial,vehicle_profit_rial,party_balance_residual_rial,
      inventory_effect_count,completeness_state,sale_id,closeout_id
    FROM r1_g01_cycle_economics_v1 WHERE vehicle_id=? ORDER BY cycle_number`).all(vehicleId);
  assert.deepEqual(economics.map((row) => ({ ...row })), [
    {
      ownership_cycle_id: cycle1Id, cycle_number: 1, effective_sale_revenue_rial: 1_150_000_000,
      acquisition_cost_rial: 1_000_000_000, direct_cost_rial: 20_000_000,
      vehicle_profit_rial: 130_000_000, party_balance_residual_rial: 0,
      inventory_effect_count: 1, completeness_state: "COMPLETE",
      sale_id: cycle1.saleId, closeout_id: cycle1.closeoutId,
    },
    {
      ownership_cycle_id: cycle2Id, cycle_number: 2, effective_sale_revenue_rial: 1_300_000_000,
      acquisition_cost_rial: 1_100_000_000, direct_cost_rial: 30_000_000,
      vehicle_profit_rial: 170_000_000, party_balance_residual_rial: 0,
      inventory_effect_count: 1, completeness_state: "COMPLETE",
      sale_id: cycle2.saleId, closeout_id: cycle2.closeoutId,
    },
  ]);

  const lifetime = raw.prepare(`SELECT vehicle_id,full_vin,ownership_cycle_id,cycle_number,status,sale_id,closeout_id
    FROM r1_g01_lifetime_dossier_v1 WHERE vehicle_id=? ORDER BY cycle_number`).all(vehicleId);
  assert.equal(new Set(lifetime.map((row) => row.vehicle_id)).size, 1);
  assert.deepEqual(lifetime.map((row) => [row.full_vin, row.ownership_cycle_id, row.cycle_number, row.status]), [
    [fullVin, cycle1Id, 1, "بسته"], [fullVin, cycle2Id, 2, "بسته"],
  ]);
  assert.equal(new Set(lifetime.map((row) => row.sale_id)).size, 2);
  assert.equal(new Set(lifetime.map((row) => row.closeout_id)).size, 2);

  const sourceRows = raw.prepare(`SELECT ownership_cycle_id,event_id,task_id,obligation_id,bank_fact_id,
      allocation_id,inventory_movement_id,evidence_attachment_id,sale_id,closeout_id,economic_source_identity
    FROM r1_g01_cycle_source_trace_v1 WHERE vehicle_id=? ORDER BY cycle_number,economic_role`).all(vehicleId);
  const sourceSets = new Map([cycle1Id, cycle2Id].map((cycleId) => [cycleId, new Set()]));
  for (const row of sourceRows) {
    for (const [kind, value] of Object.entries(row)) {
      if (kind === "ownership_cycle_id" || value == null) continue;
      sourceSets.get(row.ownership_cycle_id).add(`${kind}:${value}`);
    }
  }
  assert.equal(sourceRows.filter((row) => row.ownership_cycle_id === cycle1Id).length, 3);
  assert.equal(sourceRows.filter((row) => row.ownership_cycle_id === cycle2Id).length, 3);
  assert.deepEqual([...sourceSets.get(cycle1Id)].filter((value) => sourceSets.get(cycle2Id).has(value)), []);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_bank_fact_cycles WHERE ownership_cycle_id=?").get(cycle1Id).count, 3);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_bank_fact_cycles WHERE ownership_cycle_id=?").get(cycle2Id).count, 3);

  const cycle1AfterCycle2 = await readFinancialSpineForCycle(state, cycle1Id, finance);
  assert.equal(cycle1AfterCycle2.payload.totals.vehicleProfitRial, 130_000_000);
  assert.equal(cycle1AfterCycle2.payload.decisionContext.stateRevision, cycle1Revision);
  const cycle2Read = await readFinancialSpineForCycle(state, cycle2Id, finance);
  assert.equal(cycle2Read.payload.totals.vehicleProfitRial, 170_000_000);
  assert.deepEqual(new Set(cycle1AfterCycle2.payload.trace.map((row) => row.ownershipCycleId)), new Set([cycle1Id]));
  assert.deepEqual(new Set(cycle2Read.payload.trace.map((row) => row.ownershipCycleId)), new Set([cycle2Id]));
  assert.equal(cycle1AfterCycle2.payload.trace.find((row) => row.economicRole === "sale_revenue").saleId, cycle1.saleId);
  assert.equal(cycle2Read.payload.trace.find((row) => row.economicRole === "sale_revenue").saleId, cycle2.saleId);
  assert.ok(cycle1AfterCycle2.payload.trace.every((row) => Number.isSafeInteger(row.taskId)));
  assert.ok(cycle2Read.payload.trace.every((row) => Number.isSafeInteger(row.taskId)));

  assert.throws(() => raw.prepare(`UPDATE vehicle_ownership_cycles
    SET closed_on=NULL,status='فعال' WHERE id=?`).run(cycle1Id), /R1_G01_CLOSED_CYCLE_IMMUTABLE/);
  assert.throws(() => raw.prepare("UPDATE vehicle_asset_identities SET full_vin='R1GLDNN0000000002' WHERE vehicle_id=?")
    .run(vehicleId), /R1_G01_VEHICLE_IDENTITY_IMMUTABLE/);
  assert.throws(() => raw.prepare("DELETE FROM vehicle_asset_identities WHERE vehicle_id=?")
    .run(vehicleId), /R1_G01_VEHICLE_IDENTITY_IMMUTABLE/);
  assert.throws(() => raw.prepare("UPDATE task_cycles SET ownership_cycle_id=? WHERE task_id=?")
    .run(cycle2Id, cycle1.events.acquisition.task.id), /R1_G01_TASK_CYCLE_LINK_IMMUTABLE/);
  assert.throws(() => raw.prepare("UPDATE tasks SET status='REOPENED' WHERE id=?")
    .run(cycle1.events.acquisition.task.id), /R1_G05_POST_CLOSE_MUTATION_FORBIDDEN/);
  assert.throws(() => raw.prepare("UPDATE inventory_movements SET quantity=2 WHERE id=?")
    .run(9201), /R1_G05_POST_CLOSE_MUTATION_FORBIDDEN/);
  assert.throws(() => raw.prepare("UPDATE domain_records SET status='REOPENED' WHERE id=?")
    .run(cycle1.events.acquisition.id), /R1_G05_POST_CLOSE_MUTATION_FORBIDDEN/);
  assert.throws(() => raw.prepare("UPDATE r1_g01_bank_fact_cycles SET ownership_cycle_id=? WHERE bank_fact_id=?")
    .run(cycle2Id, cycle1.bankFacts.acquisition), /R1_G01_BANK_FACT_CYCLE_IMMUTABLE/);
  assert.throws(() => raw.prepare(`INSERT INTO finance_obligation_cycles_v2
    (obligation_id,ownership_cycle_id,attributed_amount_rial,attribution_state)
    VALUES (?,'cycle-other',NULL,'linked')`).run(cycle1.obligations.acquisition),
  /R1_G01_OBLIGATION_CROSS_CYCLE_FORBIDDEN/);
  assert.throws(() => raw.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by_user_id,created_by)
    VALUES ('g01-legacy-bypass-cycle',?,3,'مالکیتی','2026-03-01','فعال',?,?)`)
    .run(vehicleId, management.id, "مدیر مصنوعی"), /R1_G01_LEGACY_CYCLE_CREATION_FORBIDDEN/);

  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES ('g01-lineage-obligation-receipt','test.g01.lineage.obligation','g01-lineage-obligation',
      'g01-lineage-obligation','pending',?)`).run(finance.id);
  assert.throws(() => raw.prepare(`INSERT INTO finance_obligations_v2
    (id,record_kind,direction,effect_type,obligation_type,amount_rial,currency,recognition_state,
     party_resolution_state,cycle_scope_state,business_occurred_at,due_at,sensitivity,revision,
     idempotency_receipt_id,source_type,source_reference,source_hash,reversal_of_obligation_id,
     supersedes_obligation_id,correction_reason,created_by_subject_id)
    SELECT 'g01-post-close-obligation-reversal',record_kind,direction,'reversal',obligation_type,
      amount_rial,currency,'reversed',party_resolution_state,cycle_scope_state,business_occurred_at,
      due_at,sensitivity,0,'g01-lineage-obligation-receipt','test.g01.lineage',
      'post-close reversal must fail','g01-lineage-obligation',id,NULL,'post-close must fail',?
    FROM finance_obligations_v2 WHERE id=?`)
    .run(finance.id, cycle1.obligations.acquisition), /R1_G05_POST_CLOSE_MUTATION_FORBIDDEN/);

  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES ('g01-lineage-bank-receipt','test.g01.lineage.bank','g01-lineage-bank',
      'g01-lineage-bank','pending',?)`).run(finance.id);
  assert.throws(() => raw.prepare(`INSERT INTO finance_bank_facts_v2
    (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
     source_reference,source_artifact_hash,source_row_key,source_row_hash,source_identity_key,
     source_fingerprint,parser_name,parser_version,privacy_class,record_state,revision,
     idempotency_receipt_id,reversal_of_bank_fact_id,supersedes_bank_fact_id,created_by_subject_id)
    SELECT 'g01-post-close-bank-reversal',financial_account_id,
      CASE direction WHEN 'inflow' THEN 'outflow' ELSE 'inflow' END,'reversal',amount_rial,currency,
      posting_at,'test.g01.lineage','post-close reversal must fail',NULL,NULL,NULL,
      'g01:post-close-bank-reversal','g01-post-close-bank-reversal',NULL,NULL,privacy_class,'active',0,
      'g01-lineage-bank-receipt',id,NULL,?
    FROM finance_bank_facts_v2 WHERE id=?`)
    .run(finance.id, cycle1.bankFacts.acquisition), /R1_G05_POST_CLOSE_MUTATION_FORBIDDEN/);
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES ('g01-cross-cycle-receipt','test.g01.cross-cycle','g01-cross-cycle','g01-cross-cycle','pending',?)`)
    .run(finance.id);
  assert.throws(() => raw.prepare(`INSERT INTO finance_allocations_v2
    (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,reason,revision,
     idempotency_receipt_id,created_by_subject_id)
    VALUES ('g01-cross-cycle-allocation',?,?,'apply',1,'IRR','active','must fail',0,
      'g01-cross-cycle-receipt',?)`)
    .run(cycle1.bankFacts.acquisition, cycle2.obligations.acquisition, finance.id),
  /R1_G01_ALLOCATION_CROSS_CYCLE_FORBIDDEN/);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2 WHERE id='g01-cross-cycle-allocation'").get().count, 0);

  const dossier = await callJson(env, management, "GET", `/api/r1/g01/vehicles/${vehicleId}/dossier`);
  assert.equal(dossier.status, 200, dossier.text);
  assert.equal(dossier.payload.schemaVersion, "r1-g01-lifetime-dossier-v1");
  assert.equal(dossier.payload.vehicle.id, vehicleId);
  assert.deepEqual(dossier.payload.cycles.map((row) => [row.id, row.number]), [[cycle1Id, 1], [cycle2Id, 2]]);
  assert.equal(JSON.stringify(dossier.payload).includes("vehicleProfitRial"), false);
  assert.equal(JSON.stringify(dossier.payload).includes("amountRial"), false);

  grantScope(raw, "membership-subject-operations", "vehicle", vehicleId);
  const operationsDossier = await callJson(env, operations, "GET", `/api/r1/g01/vehicles/${vehicleId}/dossier`);
  assert.equal(operationsDossier.status, 200, operationsDossier.text);
  assert.equal(operationsDossier.text.includes("130000000"), false);
  assert.equal(operationsDossier.text.includes("170000000"), false);
  const operationsFinance = await callJson(env, operations, "GET", `/api/r1/g05/cycles/${cycle1Id}/financial-spine`);
  assert.equal(operationsFinance.status, 403, operationsFinance.text);
  assertNoProtectedLeak(operationsFinance, [cycle1Id, cycle1.saleId, "130000000"]);

  const vehicleFinance = seedIdentity(raw, "subject-finance-vehicle-g01", "مالی دامنه خودرو G01",
    R1_G05_ROLES.FINANCE, [["vehicle", vehicleId]]);
  const vehicleFinanceDossier = await callJson(env, vehicleFinance, "GET",
    `/api/r1/g01/vehicles/${vehicleId}/dossier`);
  assert.equal(vehicleFinanceDossier.status, 200, vehicleFinanceDossier.text);
  assert.equal(vehicleFinanceDossier.payload.cycles.length, 2);
  for (const cycle of vehicleFinanceDossier.payload.cycles) {
    const scopedSpine = await callJson(env, vehicleFinance, "GET", cycle.financialSpineUrl);
    assert.equal(scopedSpine.status, 200, scopedSpine.text);
    assert.equal(scopedSpine.payload.ownershipCycleId, cycle.id);
    const scopedReceipt = await callJson(env, vehicleFinance, "GET", cycle.closeoutReceiptUrl);
    assert.equal(scopedReceipt.status, 200, scopedReceipt.text);
    assert.equal(scopedReceipt.payload.receipt.ownershipCycleId, cycle.id);
  }

  const token = "synthetic-g01-management-session";
  raw.prepare("INSERT INTO auth_sessions (token_hash,person_id,expires_at) VALUES (?,?,?)")
    .run(createHash("sha256").update(token).digest("base64url"), management.id, "2099-01-01T00:00:00.000Z");
  const workerDossier = await worker.fetch(new Request(`https://candidate.test/api/r1/g01/vehicles/${vehicleId}/dossier`, {
    headers: { cookie: `parsacar_session=${token}` },
  }), env, { waitUntil() {} });
  assert.equal(workerDossier.status, 200);
  assert.equal((await workerDossier.json()).cycles.length, 2);
  const crossOrigin = await worker.fetch(new Request("https://candidate.test/api/r1/g01/vehicle-assets", {
    method: "POST", headers: {
      cookie: `parsacar_session=${token}`, origin: "https://cross-origin.invalid", "content-type": "application/json",
    }, body: JSON.stringify(acquisitionBody),
  }), env, { waitUntil() {} });
  assert.equal(crossOrigin.status, 403);
  assert.equal((await crossOrigin.json()).error.code, "R1_INVALID_ORIGIN");

  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(raw.prepare("PRAGMA quick_check").get().quick_check, "ok");
});
