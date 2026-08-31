import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const g02 = await import(pathToFileURL(path.join(root, "src", "r1-g02-inventory-return.js")).href);
const g05 = await import(pathToFileURL(path.join(root, "src", "r1-g05-closeout-spine.js")).href);
const g01 = await import(pathToFileURL(path.join(root, "src", "r1-g01-two-cycle.js")).href);
const ORGANIZATION_ID = "synthetic-parsacar-r1";

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir)
    .filter((name) => name.endsWith(".sql") && Number(name.slice(0, 4)) <= 38).sort()) {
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
    return { success: true, results: [], meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}

class D1Database {
  constructor(raw) { this.raw = raw; this.beforeBatch = null; this.batchCount = 0; }
  prepare(sql) { return new D1Statement(this, sql); }
  withSession(bookmark) {
    assert.equal(bookmark, "first-primary");
    return this;
  }
  async batch(statements) {
    this.batchCount += 1;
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
      throw error;
    }
  }
}

class SyntheticR2Bucket {
  constructor() { this.objects = new Map(); this.sequence = 0; }
  async put(key, value, options = {}) {
    const body = new Uint8Array(value);
    const version = `synthetic-version-${++this.sequence}`;
    const etag = createHash("md5").update(body).digest("hex");
    const sha256Bytes = options.sha256 ? new Uint8Array(options.sha256).slice()
      : createHash("sha256").update(body).digest();
    this.objects.set(key, {
      body: body.slice(), size: body.byteLength, version, etag,
      httpMetadata: options.httpMetadata ?? {}, customMetadata: options.customMetadata ?? {},
      checksums: { sha256: sha256Bytes.buffer.slice(sha256Bytes.byteOffset,
        sha256Bytes.byteOffset + sha256Bytes.byteLength) },
    });
    return this.head(key);
  }
  async head(key) {
    const object = this.objects.get(key);
    if (!object) return null;
    return { size: object.size, version: object.version, etag: object.etag,
      httpMetadata: object.httpMetadata, customMetadata: object.customMetadata,
      checksums: object.checksums };
  }
  async get(key) {
    const object = this.objects.get(key);
    if (!object) return null;
    return { ...(await this.head(key)), bytes: async () => object.body.slice(),
      arrayBuffer: async () => object.body.slice().buffer };
  }
}

function seedAuthorization(raw) {
  const roles = Object.values(g05.R1_G05_ROLES);
  for (const role of roles) {
    raw.prepare("INSERT INTO authorization_roles (id,label_fa,is_active) VALUES (?,?,1)").run(role, `نقش ${role}`);
  }
  const capabilities = [...new Set([...Object.values(g05.R1_G05_CAPABILITIES),
    ...Object.values(g01.R1_G01_CAPABILITIES), ...Object.values(g02.R1_G02_CAPABILITIES)])];
  for (const capability of capabilities) {
    raw.prepare("INSERT OR IGNORE INTO authorization_capabilities (id,description,sensitivity) VALUES (?,?,?)")
      .run(capability, capability, capability.includes("finance") || capability.includes("closeout") ? "financial" : "normal");
  }
  const grants = new Map([
    [g05.R1_G05_ROLES.MANAGEMENT, [...Object.values(g05.R1_G05_CAPABILITIES),
      g02.R1_G02_CAPABILITIES.READ]],
    [g05.R1_G05_ROLES.FINANCE, [
      g05.R1_G05_CAPABILITIES.ACCESS, g05.R1_G05_CAPABILITIES.EVENT_READ,
      g05.R1_G05_CAPABILITIES.FINANCE_READ, g05.R1_G05_CAPABILITIES.FINANCE_WRITE,
      g05.R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_WRITE,
      g05.R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_READ,
      g02.R1_G02_CAPABILITIES.READ,
    ]],
    [g05.R1_G05_ROLES.OPERATIONS, [
      g05.R1_G05_CAPABILITIES.ACCESS, g05.R1_G05_CAPABILITIES.EVENT_CREATE,
      g05.R1_G05_CAPABILITIES.EVENT_READ, g05.R1_G05_CAPABILITIES.EVENT_CORRECT,
      g05.R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_WRITE,
      g05.R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
      ...Object.values(g02.R1_G02_CAPABILITIES),
    ]],
    [g05.R1_G05_ROLES.TECH_ASSIGNED, []],
    [g05.R1_G05_ROLES.SELF_SERVICE, []],
  ]);
  for (const [role, values] of grants) {
    for (const capability of values) {
      raw.prepare("INSERT INTO authorization_role_capabilities (role_id,capability_id) VALUES (?,?)").run(role, capability);
    }
  }
}

function seedActor(raw, id, role, scopes = []) {
  raw.prepare(`INSERT INTO people (id,full_name,role,access_level,active) VALUES (?,?,?,'test',1)`)
    .run(id, `کاربر ${id}`, role);
  const membershipId = `membership-${id}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','test-authority','synthetic')`)
    .run(membershipId, ORGANIZATION_ID, id);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','test-authority','synthetic')`)
    .run(`role-assignment-${id}`, membershipId, role);
  for (const [kind, objectId] of scopes) {
    raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
      (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
      VALUES (?,?,?,?, '2026-01-01T00:00:00.000Z','test-authority','synthetic')`)
      .run(`scope-${id}-${kind}-${objectId}`, membershipId, kind, objectId);
  }
  return { id, fullName: `کاربر ${id}` };
}

function setup() {
  const { raw, DB } = database();
  seedAuthorization(raw);
  raw.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES ('vehicle-g02','خودروی مصنوعی G02','R1-G02-TEST','ورود','موجود','green','آزمایشگاه',0)`).run();
  raw.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES ('vehicle-g02','1HGCM82633A004354','33A004354','تأییدشده','synthetic-g02')`).run();
  raw.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES ('cycle-g02','vehicle-g02',1,'مالکیتی','2026-08-01','فعال','synthetic-g02')`).run();
  raw.prepare(`INSERT INTO r1_g01_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,result_hash,
     created_by_subject_id,completed_at)
    VALUES ('seed-g01-cycle-receipt','r1_g01.cycle.acquire','seed-g01-cycle','seed-g01-cycle-hash',
      'completed','ownership_cycle','cycle-g02','seed-g01-cycle-hash','subject-management',CURRENT_TIMESTAMP)`).run();
  raw.prepare(`INSERT INTO r1_g01_cycle_entries
    (ownership_cycle_id,vehicle_id,cycle_number,full_vin,entry_kind,opened_on,command_receipt_id,
     created_by_subject_id)
    VALUES ('cycle-g02','vehicle-g02',1,'1HGCM82633A004354','initial_acquisition','2026-08-01',
      'seed-g01-cycle-receipt','subject-management')`).run();
  for (const [id, name] of [["party-owner", "مالک PB-01"], ["party-supplier", "تأمین‌کننده قطعه"],
    ["party-seller", "فروشنده خودرو"], ["party-buyer", "خریدار خودرو"]]) {
    raw.prepare(`INSERT INTO contact_entities
      (id,display_name,entity_group,identity_status,active) VALUES (?,?,'آزمایشی','تأییدشده',1)`).run(id, name);
  }
  raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,target_revision,result_hash,created_by_subject_id,completed_at)
    VALUES ('seed-account-receipt','test.account.seed','seed-account','seed-account-hash','completed',
      'account','account-pb01',0,'seed-account-hash','subject-finance',CURRENT_TIMESTAMP)`).run();
  raw.prepare(`INSERT INTO finance_accounts_v2
    (id,account_kind,display_name,legal_owner_party_id,canonical_identity_key,bank_name,masked_identifier,
     identifier_fingerprint,privacy_class,currency,status,revision,idempotency_receipt_id,source_type,
     source_reference,source_hash,created_by_subject_id)
    VALUES ('account-pb01','bank','حساب مصنوعی PB-01','party-owner','synthetic:pb01','Synthetic Bank',
      '****0001','sha256:synthetic-pb01','financial','IRR','active',0,'seed-account-receipt',
      'synthetic_fixture','PB-01','sha256:synthetic-account','subject-finance')`).run();
  const management = seedActor(raw, "subject-management", g05.R1_G05_ROLES.MANAGEMENT,
    [["organization", ORGANIZATION_ID]]);
  const finance = seedActor(raw, "subject-finance", g05.R1_G05_ROLES.FINANCE,
    [["organization", ORGANIZATION_ID]]);
  const operations = seedActor(raw, "subject-operations", g05.R1_G05_ROLES.OPERATIONS,
    [["ownership_cycle", "cycle-g02"]]);
  const tech = seedActor(raw, "subject-tech", g05.R1_G05_ROLES.TECH_ASSIGNED);
  const selfService = seedActor(raw, "subject-self", g05.R1_G05_ROLES.SELF_SERVICE);
  return { raw, DB, env: { DB, BUCKET: new SyntheticR2Bucket() }, management, finance,
    operations, tech, selfService };
}

async function call(env, actor, method, pathname, body, key) {
  const headers = new Headers();
  let requestBody;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (key) headers.set("idempotency-key", key);
  const response = await g02.handleR1G02Api(new Request(`https://candidate.test${pathname}`, {
    method, headers, body: requestBody,
  }), env, actor);
  const text = await response.text();
  return { status: response.status, text, payload: text ? JSON.parse(text) : null };
}

async function callG05(env, actor, method, pathname, body, key) {
  const headers = new Headers();
  let requestBody;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (key) headers.set("idempotency-key", key);
  const response = await g05.handleR1G05Api(new Request(`https://candidate.test${pathname}`, {
    method, headers, body: requestBody,
  }), env, actor);
  const text = await response.text();
  return { status: response.status, text, payload: text ? JSON.parse(text) : null };
}

async function uploadG05Attachment(env, actor, eventId, bytes, key) {
  const response = await g05.handleR1G05Api(new Request(
    `https://candidate.test/api/r1/g05/events/${encodeURIComponent(eventId)}/attachments`, {
      method: "POST",
      headers: {
        "content-type": "application/pdf",
        "x-file-name": "synthetic-g02-valuation.pdf",
        "x-authorization-class": "financial",
        "idempotency-key": key,
      },
      body: bytes,
    }), env, actor);
  const text = await response.text();
  return { status: response.status, text, payload: text ? JSON.parse(text) : null };
}

async function readG05Spine(state, actor = state.finance) {
  const result = await callG05(state.env, actor, "GET", "/api/r1/g05/cycles/cycle-g02/financial-spine");
  assert.equal(result.status, 200, result.text);
  return result;
}

async function freshG05Action(state, kind, pathName, body, key, actor = state.finance) {
  const read = await readG05Spine(state, actor);
  const action = read.payload.actionContext[kind];
  assert.ok(action?.precondition, `missing G05 ${kind} precondition`);
  const result = await callG05(state.env, actor, "POST", pathName,
    { ...body, expectedDecision: action.precondition }, key);
  return { read, action, result };
}

const receiptBody = Object.freeze({
  vehicleId: "vehicle-g02",
  occurredOn: "2026-08-10",
  itemName: "فیلتر مصنوعی G02",
  unit: "عدد",
  quantity: 5,
  sourceReference: "SYNTHETIC-G02-LOT-5X10M",
});

async function createLotEvidence(state, prefix) {
  const receipt = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/receipts", receiptBody, `${prefix}-receipt`);
  assert.equal(receipt.status, 201, receipt.text);
  const lotId = receipt.payload.lot.lotId;
  const event = await call(state.env, state.finance, "POST",
    `/api/r1/g02/lots/${lotId}/valuation-events`, {
      occurredOn: "2026-08-10", sourceReference: `${prefix}-VALUATION-EVENT`,
    }, `${prefix}-valuation-event`);
  assert.equal(event.status, 201, event.text);
  const valuationEventId = event.payload.valuationEvent.eventId;
  const attachment = await uploadG05Attachment(state.env, state.finance, valuationEventId,
    new TextEncoder().encode(`%PDF-1.4 ${prefix} synthetic valuation evidence`),
    `${prefix}-attachment`);
  assert.equal(attachment.status, 201, attachment.text);
  return { lotId, valuationEventId, attachmentId: attachment.payload.attachment.id };
}

async function valueLot(state, evidence, prefix) {
  return call(state.env, state.finance, "POST",
    `/api/r1/g02/lots/${evidence.lotId}/valuation`, {
      valuationEventId: evidence.valuationEventId,
      evidenceAttachmentId: evidence.attachmentId,
      unitCostRial: 10_000_000,
      supplierPartyId: "party-supplier",
      sourceReference: `${prefix}-5X10M-VALUATION`,
    }, `${prefix}-valuation`);
}

function seedSecondCycle(state) {
  state.raw.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES ('vehicle-g02-b','خودروی مصنوعی G02 دوم','R1-G02-B','ورود','موجود','green','آزمایشگاه',0)`).run();
  state.raw.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES ('vehicle-g02-b','2HGCM82633A004355','33A004355','تأییدشده','synthetic-g02')`).run();
  state.raw.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES ('cycle-g02-b','vehicle-g02-b',1,'مالکیتی','2026-08-01','فعال','synthetic-g02')`).run();
  state.raw.prepare(`INSERT INTO r1_g01_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,result_hash,
     created_by_subject_id,completed_at)
    VALUES ('seed-g01-cycle-b-receipt','r1_g01.cycle.acquire','seed-g01-cycle-b','seed-g01-cycle-b-hash',
      'completed','ownership_cycle','cycle-g02-b','seed-g01-cycle-b-hash','subject-management',CURRENT_TIMESTAMP)`).run();
  state.raw.prepare(`INSERT INTO r1_g01_cycle_entries
    (ownership_cycle_id,vehicle_id,cycle_number,full_vin,entry_kind,opened_on,command_receipt_id,
     created_by_subject_id)
    VALUES ('cycle-g02-b','vehicle-g02-b',1,'2HGCM82633A004355','initial_acquisition','2026-08-01',
      'seed-g01-cycle-b-receipt','subject-management')`).run();
  state.raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES ('scope-operations-cycle-g02-b','membership-subject-operations','ownership_cycle','cycle-g02-b',
      '2026-01-01T00:00:00.000Z','test-authority','synthetic')`).run();
}

test("G02 migration is replay-safe and exposes the canonical reconciliation views", () => {
  const { raw } = database();
  assert.doesNotThrow(() => raw.exec(migrationSql("0038_r1_g02_inventory_return.sql")));
  for (const name of ["r1_g02_inventory_item_baselines", "r1_g02_inventory_lots", "r1_g02_inventory_movement_effects",
    "r1_g02_lot_reconciliation_v1", "r1_g02_cycle_cost_v1", "r1_g05_cycle_financial_spine_v1"]) {
    assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name=?").get(name).count, 1);
  }
});

test("G02 reconciles a registered item against its immutable pre-G02 stock baseline", async () => {
  const state = setup();
  const itemId = 9_002;
  const normalizedKey = `${receiptBody.itemName.toLocaleLowerCase("fa-IR")}|${receiptBody.unit.toLocaleLowerCase("fa-IR")}`;
  state.raw.prepare(`INSERT INTO inventory_items (id,name,unit,quantity,minimum_quantity)
    VALUES (?,?,?,?,0)`).run(itemId, receiptBody.itemName, receiptBody.unit, 7);
  state.raw.prepare("INSERT INTO inventory_item_registry (normalized_key,item_id) VALUES (?,?)")
    .run(normalizedKey, itemId);

  const receipt = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/receipts",
    receiptBody, "g02-existing-stock-receipt");
  assert.equal(receipt.status, 201, receipt.text);
  assert.equal(receipt.payload.lot.baselineQuantity, 7);
  assert.equal(receipt.payload.lot.onHandQuantity, 5);
  assert.equal(receipt.payload.lot.legacyItemQuantity, 12);
  assert.equal(receipt.payload.lot.balanceState, "RECONCILED");
  assert.equal(receipt.payload.lot.sourceReference, receiptBody.sourceReference);
  assert.equal(state.raw.prepare("SELECT baseline_quantity FROM r1_g02_inventory_item_baselines WHERE item_id=?")
    .get(itemId).baseline_quantity, 7);

  const reconciliation = await call(state.env, state.operations, "GET", "/api/r1/g02/cycles/cycle-g02/reconciliation");
  assert.equal(reconciliation.status, 200, reconciliation.text);
  assert.equal(reconciliation.payload.lots[0].balanceState, "RECONCILED");
  assert.equal(reconciliation.payload.lots[0].sourceReference, receiptBody.sourceReference);
  assert.deepEqual({
    movementKind: reconciliation.payload.movements[0].movementKind,
    stockEffect: reconciliation.payload.movements[0].stockEffect,
    sourceReference: reconciliation.payload.movements[0].sourceReference,
  }, { movementKind: "receipt", stockEffect: 5, sourceReference: receiptBody.sourceReference });
  assert.equal(Object.hasOwn(reconciliation.payload, "financialSpine"), false);
  assert.throws(() => state.raw.prepare("UPDATE r1_g02_inventory_item_baselines SET baseline_quantity=0 WHERE item_id=?")
    .run(itemId), /immutable/);
});

test("G02 rejects missing or corrupt canonical R2 evidence before creating financial facts", async () => {
  for (const failureMode of ["missing", "corrupt"]) {
    const state = setup();
    const evidence = await createLotEvidence(state, `g02-r2-${failureMode}`);
    const resumable = await call(state.env, state.finance, "GET",
      "/api/r1/g02/cycles/cycle-g02/reconciliation");
    assert.equal(resumable.status, 200, resumable.text);
    assert.equal(resumable.payload.lots[0].valuationEventId, evidence.valuationEventId,
      "Finance can resume an evidence upload after a page or network interruption");
    const integrity = state.raw.prepare(`SELECT object_key FROM r1_g05_attachment_integrity
      WHERE attachment_id=?`).get(evidence.attachmentId);
    assert.ok(integrity?.object_key);
    if (failureMode === "missing") {
      state.env.BUCKET.objects.delete(integrity.object_key);
    } else {
      state.env.BUCKET.objects.get(integrity.object_key).body = new TextEncoder().encode("corrupt");
    }

    const valuation = await valueLot(state, evidence, `g02-r2-${failureMode}`);
    assert.equal(valuation.status, 500, valuation.text);
    assert.equal(valuation.payload.error.code, "R1_ATTACHMENT_INTEGRITY_FAILED");
    assert.equal(state.raw.prepare(`SELECT COUNT(*) AS count FROM finance_obligations_v2
      WHERE source_type='r1_g02_inventory_valuation'`).get().count, 0);
    assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g02_inventory_lot_valuations").get().count, 0);
  }
});

test("G02 blocks cross-cycle lot and install leakage even when Operations can access both cycles", async () => {
  const state = setup();
  seedSecondCycle(state);
  const receipt = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/receipts", receiptBody, "g02-cross-cycle-receipt");
  assert.equal(receipt.status, 201, receipt.text);
  const lotId = receipt.payload.lot.lotId;

  const crossCycleInstall = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02-b/installations", {
      lotId, quantity: 1, occurredOn: "2026-08-11", reasonCode: "INSTALL_ON_VEHICLE",
      sourceReference: "SYNTHETIC-CROSS-CYCLE-INSTALL",
    }, "g02-cross-cycle-install");
  assert.equal(crossCycleInstall.status, 404, crossCycleInstall.text);
  assert.equal(crossCycleInstall.payload.error.code, "R1_RESOURCE_UNAVAILABLE");

  const install = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/installations", {
      lotId, quantity: 1, occurredOn: "2026-08-11", reasonCode: "INSTALL_ON_VEHICLE",
      sourceReference: "SYNTHETIC-SAME-CYCLE-INSTALL",
    }, "g02-same-cycle-install");
  assert.equal(install.status, 201, install.text);
  const crossCycleReturn = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02-b/returns", {
      installMovementId: install.payload.movement.movementId,
      quantity: 1, occurredOn: "2026-08-12", reasonCode: "REMOVED_UNUSED",
      sourceReference: "SYNTHETIC-CROSS-CYCLE-RETURN", note: "برگشت آزمایشی بین چرخه‌ای",
    }, "g02-cross-cycle-return");
  assert.equal(crossCycleReturn.status, 404, crossCycleReturn.text);
  assert.equal(crossCycleReturn.payload.error.code, "R1_RESOURCE_UNAVAILABLE");
  assert.equal(state.raw.prepare(`SELECT COUNT(*) AS count FROM r1_g02_inventory_movement_effects
    WHERE ownership_cycle_id='cycle-g02-b'`).get().count, 0);
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?")
    .get(receipt.payload.lot.itemId).quantity, 4);
});

test("G02 restores cost only against the exact parent install across multiple installs", async () => {
  const state = setup();
  const evidence = await createLotEvidence(state, "g02-exact-parent");
  const valuation = await valueLot(state, evidence, "g02-exact-parent");
  assert.equal(valuation.status, 201, valuation.text);
  const installs = [];
  for (const [quantity, suffix] of [[2, "a"], [1, "b"]]) {
    const install = await call(state.env, state.operations, "POST",
      "/api/r1/g02/cycles/cycle-g02/installations", {
        lotId: evidence.lotId, quantity, occurredOn: "2026-08-11",
        reasonCode: "INSTALL_ON_VEHICLE", sourceReference: `SYNTHETIC-INSTALL-${suffix}`,
      }, `g02-exact-parent-install-${suffix}`);
    assert.equal(install.status, 201, install.text);
    installs.push(install.payload.movement.movementId);
  }
  const returned = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/returns", {
      installMovementId: installs[0], quantity: 1, occurredOn: "2026-08-12",
      reasonCode: "REMOVED_UNUSED", sourceReference: "SYNTHETIC-RETURN-ONLY-INSTALL-A",
      note: "برگشت فقط از نصب مادر اول",
    }, "g02-exact-parent-return");
  assert.equal(returned.status, 201, returned.text);

  const beforeReadBatches = state.DB.batchCount;
  const reconciliation = await call(state.env, state.finance, "GET",
    "/api/r1/g02/cycles/cycle-g02/reconciliation");
  assert.equal(reconciliation.status, 200, reconciliation.text);
  assert.equal(state.DB.batchCount, beforeReadBatches + 1,
    "the financial reconciliation is read from one D1 batch snapshot");
  assert.equal(reconciliation.payload.cycleCosts.length, 2);
  const first = reconciliation.payload.cycleCosts.find((row) => row.installMovementId === installs[0]);
  const second = reconciliation.payload.cycleCosts.find((row) => row.installMovementId === installs[1]);
  assert.deepEqual({ quantity: first.netInstalledQuantity, cost: first.attributedCostRial },
    { quantity: 1, cost: 10_000_000 });
  assert.deepEqual({ quantity: second.netInstalledQuantity, cost: second.attributedCostRial },
    { quantity: 1, cost: 10_000_000 });
  assert.equal(reconciliation.payload.lots[0].netDirectCostRial, 20_000_000);

  const settlement = await call(state.env, state.finance, "POST",
    `/api/r1/g02/lots/${evidence.lotId}/settlement`, {
      accountId: "account-pb01", settledOn: "2026-08-13",
      sourceReference: "SYNTHETIC-EXACT-PARENT-PB01",
    }, "g02-exact-parent-settlement");
  assert.equal(settlement.status, 201, settlement.text);
  const { allocationId, bankFactId, purchaseObligationId, amountRial } = settlement.payload.settlement;
  for (const suffix of ["reversal", "replacement"]) {
    state.raw.prepare(`INSERT INTO finance_idempotency_receipts_v2
      (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,
       target_revision,result_hash,created_by_subject_id,completed_at)
      VALUES (?,?,?,?, 'completed','allocation',?,0,?,?,CURRENT_TIMESTAMP)`)
      .run(`receipt-${suffix}`, `test.${suffix}`, `test-${suffix}`, `hash-${suffix}`,
        `allocation-${suffix}`, `hash-${suffix}`, state.finance.id);
  }
  state.raw.prepare(`INSERT INTO finance_allocations_v2
    (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,
     reversal_of_allocation_id,reason,revision,idempotency_receipt_id,created_by_subject_id)
    VALUES ('allocation-reversal',?,?, 'reversal',?,'IRR','active',?,
      'synthetic Finance reversal',0,'receipt-reversal',?)`)
    .run(bankFactId, purchaseObligationId, amountRial, allocationId, state.finance.id);
  state.raw.prepare(`INSERT INTO finance_allocations_v2
    (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,
     reason,revision,idempotency_receipt_id,created_by_subject_id)
    VALUES ('allocation-replacement',?,?, 'apply',?,'IRR','active',
      'synthetic Finance reallocation',0,'receipt-replacement',?)`)
    .run(bankFactId, purchaseObligationId, amountRial, state.finance.id);

  const afterFinanceReallocation = await call(state.env, state.finance, "GET",
    "/api/r1/g02/cycles/cycle-g02/reconciliation");
  assert.equal(afterFinanceReallocation.status, 200, afterFinanceReallocation.text);
  assert.equal(afterFinanceReallocation.payload.cycleCosts.length, 2,
    "Finance allocation reversal/reapplication must not multiply physical return rows");
  assert.deepEqual(afterFinanceReallocation.payload.cycleCosts.map((row) => ({
    movementId: row.installMovementId,
    quantity: row.netInstalledQuantity,
    cost: row.attributedCostRial,
  })), [{ movementId: installs[0], quantity: 1, cost: 10_000_000 },
    { movementId: installs[1], quantity: 1, cost: 10_000_000 }]);
});

test("G02 rechecks physical and financial authority inside the mutation batch", async () => {
  const physical = setup();
  const receipt = await call(physical.env, physical.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/receipts", receiptBody, "g02-batch-auth-receipt");
  assert.equal(receipt.status, 201, receipt.text);
  physical.DB.beforeBatch = async () => {
    physical.raw.prepare(`DELETE FROM authorization_role_capabilities
      WHERE role_id=? AND capability_id=?`).run(g02.R1_G02_ROLES.OPERATIONS,
      g02.R1_G02_CAPABILITIES.INSTALL);
  };
  const deniedInstall = await call(physical.env, physical.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/installations", {
      lotId: receipt.payload.lot.lotId, quantity: 1, occurredOn: "2026-08-11",
      reasonCode: "INSTALL_ON_VEHICLE", sourceReference: "SYNTHETIC-REVOKED-INSTALL",
    }, "g02-batch-auth-install");
  assert.equal(deniedInstall.status, 404, deniedInstall.text);
  assert.equal(deniedInstall.payload.error.code, "R1_RESOURCE_UNAVAILABLE");
  assert.equal(physical.raw.prepare(`SELECT COUNT(*) AS count FROM r1_g02_inventory_movement_effects
    WHERE movement_kind='install'`).get().count, 0);
  assert.equal(physical.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?")
    .get(receipt.payload.lot.itemId).quantity, 5);

  const financial = setup();
  const evidence = await createLotEvidence(financial, "g02-batch-auth-finance");
  financial.DB.beforeBatch = async () => {
    financial.raw.prepare(`UPDATE r1_g05_organization_memberships
      SET revoked_at='2026-08-20T00:00:00.000Z' WHERE subject_id=?`).run(financial.finance.id);
  };
  const deniedValuation = await valueLot(financial, evidence, "g02-batch-auth-finance");
  assert.equal(deniedValuation.status, 404, deniedValuation.text);
  assert.equal(deniedValuation.payload.error.code, "R1_RESOURCE_UNAVAILABLE");
  assert.equal(financial.raw.prepare(`SELECT COUNT(*) AS count FROM finance_obligations_v2
    WHERE source_type='r1_g02_inventory_valuation'`).get().count, 0);
  assert.equal(financial.raw.prepare("SELECT COUNT(*) AS count FROM r1_g02_inventory_lot_valuations").get().count, 0);
});

test("G02 / GV-02 reconciles 5 - 2 + 1 = 4 and one 10,000,000 IRR cycle-cost effect", async () => {
  const state = setup();
  const receipt = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/receipts",
    receiptBody, "g02-receipt-001");
  assert.equal(receipt.status, 201, receipt.text);
  assert.equal(receipt.payload.lot.receivedQuantity, 5);
  assert.doesNotMatch(receipt.text, /Rial|Cost|cost|obligation|allocation|bankFact|supplier/);
  const lotId = receipt.payload.lot.lotId;
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?").get(receipt.payload.lot.itemId).quantity, 5);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2 WHERE source_type LIKE 'r1_g02%'").get().count, 0);

  const receiptReplay = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/receipts",
    receiptBody, "g02-receipt-001");
  assert.equal(receiptReplay.status, 201);
  assert.equal(receiptReplay.payload.idempotentReplay, true);
  assert.equal(receiptReplay.payload.lot.lotId, lotId);
  const changedReceipt = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/receipts",
    { ...receiptBody, quantity: 6 }, "g02-receipt-001");
  assert.equal(changedReceipt.status, 409);
  assert.equal(changedReceipt.payload.error.code, "R1_IDEMPOTENCY_KEY_REUSED");

  const valuationEvent = await call(state.env, state.finance, "POST",
    `/api/r1/g02/lots/${lotId}/valuation-events`, {
      occurredOn: "2026-08-10",
      sourceReference: "SYNTHETIC-G02-VALUATION-EVENT",
    }, "g02-valuation-event-001");
  assert.equal(valuationEvent.status, 201, valuationEvent.text);
  const valuationEventId = valuationEvent.payload.valuationEvent.eventId;
  const attachment = await uploadG05Attachment(state.env, state.finance, valuationEventId,
    new TextEncoder().encode("%PDF-1.4 synthetic G02 valuation evidence"),
    "g02-valuation-attachment-001");
  assert.equal(attachment.status, 201, attachment.text);
  const attachmentId = attachment.payload.attachment.id;
  const valuation = await call(state.env, state.finance, "POST",
    `/api/r1/g02/lots/${lotId}/valuation`, {
      valuationEventId,
      evidenceAttachmentId: attachmentId,
      unitCostRial: 10_000_000,
      supplierPartyId: "party-supplier",
      sourceReference: "SYNTHETIC-G02-5X10M-VALUATION",
    }, "g02-valuation-001");
  assert.equal(valuation.status, 201, valuation.text);
  assert.equal(valuation.payload.valuation.purchaseObligationAmountRial, 50_000_000);
  const purchaseObligationId = valuation.payload.valuation.purchaseObligationId;
  assert.equal(state.raw.prepare(`SELECT amount_rial FROM finance_obligations_v2
    WHERE id=?`).get(purchaseObligationId).amount_rial, 50_000_000);

  const predatedInstall = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/installations", {
      lotId, quantity: 2, occurredOn: "2026-08-09", reasonCode: "INSTALL_ON_VEHICLE",
      sourceReference: "SYNTHETIC-G02-PREDATED-INSTALL",
    }, "g02-predated-install-001");
  assert.equal(predatedInstall.status, 409, predatedInstall.text);
  assert.equal(predatedInstall.payload.error.code, "R1_G02_INSTALL_PREDATES_RECEIPT");
  assert.match(predatedInstall.payload.error.message, /پیش از تاریخ دریافت/);
  assert.equal(state.raw.prepare(`SELECT COUNT(*) AS count FROM r1_g02_inventory_movement_effects
    WHERE movement_kind='install'`).get().count, 0);
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?")
    .get(receipt.payload.lot.itemId).quantity, 5);

  const installBody = {
    lotId, quantity: 2, occurredOn: "2026-08-11", reasonCode: "INSTALL_ON_VEHICLE",
    sourceReference: "SYNTHETIC-G02-INSTALL-2", note: "نصب دو واحد روی GV-02",
  };
  const install = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/installations",
    installBody, "g02-install-001");
  assert.equal(install.status, 201, install.text);
  assert.doesNotMatch(install.text, /Rial|Cost|cost|obligation|allocation|bankFact/);
  const installMovementId = install.payload.movement.movementId;
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?").get(receipt.payload.lot.itemId).quantity, 3);

  const returnBody = {
    installMovementId, quantity: 1, occurredOn: "2026-08-12", reasonCode: "REMOVED_UNUSED",
    note: "یک واحد بازشده سالم به موجودی قابل استفاده برگشت",
    sourceReference: "SYNTHETIC-G02-RETURN-1",
  };
  const returned = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/returns",
    returnBody, "g02-return-001");
  assert.equal(returned.status, 201, returned.text);
  assert.equal(returned.payload.movement.parentMovementId, installMovementId);
  assert.doesNotMatch(returned.text, /Rial|Cost|cost|obligation|allocation|bankFact/);
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?").get(receipt.payload.lot.itemId).quantity, 4);

  const returnReplay = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/returns",
    returnBody, "g02-return-001");
  assert.equal(returnReplay.status, 201);
  assert.equal(returnReplay.payload.idempotentReplay, true);
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?").get(receipt.payload.lot.itemId).quantity, 4);

  const overReturn = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/returns",
    { ...returnBody, quantity: 2 }, "g02-return-over-001");
  assert.equal(overReturn.status, 409, overReturn.text);
  assert.equal(overReturn.payload.error.code, "R1_G02_RETURN_INVALID");
  const predatedReturn = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/returns",
    { ...returnBody, occurredOn: "2026-08-10" }, "g02-return-predated-001");
  assert.equal(predatedReturn.status, 409, predatedReturn.text);
  assert.equal(predatedReturn.payload.error.code, "R1_G02_RETURN_INVALID");
  const overIssue = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/installations",
    { ...installBody, quantity: 5 }, "g02-install-over-001");
  assert.equal(overIssue.status, 409, overIssue.text);
  assert.equal(overIssue.payload.error.code, "R1_G02_INSUFFICIENT_LOT_STOCK");
  assert.equal(state.raw.prepare("SELECT quantity FROM inventory_items WHERE id=?").get(receipt.payload.lot.itemId).quantity, 4);

  const settlement = await call(state.env, state.finance, "POST", `/api/r1/g02/lots/${lotId}/settlement`, {
    accountId: "account-pb01", settledOn: "2026-08-13", sourceReference: "SYNTHETIC-G02-PB01-OUTFLOW",
  }, "g02-settle-001");
  assert.equal(settlement.status, 201, settlement.text);
  assert.equal(settlement.payload.settlement.amountRial, 50_000_000);
  assert.equal(settlement.payload.settlement.outstandingAmountRial, 0);
  assert.equal(settlement.payload.settlement.settlementState, "settled");

  const full = await call(state.env, state.finance, "GET", "/api/r1/g02/cycles/cycle-g02/reconciliation");
  assert.equal(full.status, 200, full.text);
  assert.equal(full.payload.coherence, "COMPLETE");
  assert.equal(full.payload.completeness, "BLOCKED");
  assert.ok(full.payload.blockers.includes("FINANCIAL_SPINE_BLOCKED"));
  assert.deepEqual({
    received: full.payload.lots[0].receivedQuantity,
    installed: full.payload.lots[0].installedQuantity,
    returned: full.payload.lots[0].returnedQuantity,
    onHand: full.payload.lots[0].onHandQuantity,
    netInstalled: full.payload.lots[0].netInstalledQuantity,
    netDirectCost: full.payload.lots[0].netDirectCostRial,
    inventoryAsset: full.payload.lots[0].remainingInventoryAssetRial,
  }, { received: 5, installed: 2, returned: 1, onHand: 4, netInstalled: 1,
    netDirectCost: 10_000_000, inventoryAsset: 40_000_000 });
  assert.equal(full.payload.movements.length, 3);
  assert.equal(full.payload.movements.find((row) => row.movementKind === "install").movementId, installMovementId);
  assert.equal(full.payload.movements.find((row) => row.movementKind === "return").parentMovementId, installMovementId);

  const spine = state.raw.prepare("SELECT * FROM r1_g05_cycle_financial_spine_v1 WHERE ownership_cycle_id='cycle-g02'").get();
  assert.equal(spine.direct_cost_rial, 10_000_000);
  assert.equal(spine.inventory_effect_count, 1);
  assert.equal(spine.unresolved_material_count, 0);
  assert.equal(spine.party_balance_residual_rial, 0);
  assert.equal(spine.bank_fact_residual_rial, 0);
  const directTrace = state.raw.prepare(`SELECT * FROM r1_g05_financial_evidence_trace_v1
    WHERE ownership_cycle_id='cycle-g02' AND economic_role='direct_installed_part_cost'`).get();
  assert.equal(directTrace.obligation_id, purchaseObligationId);
  assert.equal(directTrace.effective_amount_rial, 50_000_000);
  assert.equal(directTrace.attributed_cost_rial, 10_000_000);
  assert.equal(directTrace.allocation_effect_rial, 50_000_000);
  assert.equal(directTrace.outstanding_amount_rial, 0);

  const g05RoleResponse = await g05.handleR1G05Api(new Request(
    "https://candidate.test/api/r1/g05/role"), state.env, state.finance);
  assert.equal(g05RoleResponse.status, 200, await g05RoleResponse.text());
  const g05Response = await g05.handleR1G05Api(new Request(
    "https://candidate.test/api/r1/g05/cycles/cycle-g02/financial-spine"), state.env, state.finance);
  const g05Payload = await g05Response.json();
  assert.equal(g05Response.status, 200, JSON.stringify(g05Payload));
  assert.equal(g05Payload.totals.directCostRial, 10_000_000);
  const g02Trace = g05Payload.trace.find((row) => row.economicRole === "direct_installed_part_cost");
  assert.equal(g02Trace.effectiveAmountRial, 50_000_000);
  assert.equal(g02Trace.attributedCostRial, 10_000_000);
  assert.equal(g02Trace.inventoryQuantityEffect, -1);

  const economicEvents = {};
  for (const [name, eventType, occurredOn] of [
    ["acquisition", "vehicle_acquisition", "2026-08-14"],
    ["sale", "vehicle_sale", "2026-08-16"],
  ]) {
    const event = await callG05(state.env, state.management, "POST", "/api/r1/g05/events", {
      vehicleId: "vehicle-g02", ownershipCycleId: "cycle-g02", occurredOn, eventType,
      title: `رویداد مصنوعی ${name}`, description: `G02 ${name}`,
      status: "OPEN", performerSubjectId: state.management.id, assigneeSubjectId: state.management.id,
    }, `g02-${name}-event-001`);
    assert.equal(event.status, 201, event.text);
    economicEvents[name] = { id: event.payload.event.id, occurredOn };
  }
  const obligations = {};
  for (const [name, obligationType, amountRial, partyId] of [
    ["acquisition", "vehicle_acquisition", 100_000_000, "party-seller"],
    ["sale", "vehicle_sale", 150_000_000, "party-buyer"],
  ]) {
    const { result } = await freshG05Action(state, "obligationCreate", "/api/r1/g05/finance/obligations", {
      eventId: economicEvents[name].id, obligationType, amountRial,
      businessOccurredAt: economicEvents[name].occurredOn, partyId,
      sourceReference: `SYNTHETIC-G02-${name.toUpperCase()}`,
    }, `g02-${name}-obligation-001`);
    assert.equal(result.status, 201, result.text);
    obligations[name] = result.payload.obligation.obligationId;
  }
  const bankFacts = {};
  for (const [name, direction, amountRial] of [
    ["acquisition", "outflow", 100_000_000], ["sale", "inflow", 150_000_000],
  ]) {
    const { result } = await freshG05Action(state, "syntheticPb01BankFactCreate", "/api/r1/g05/finance/bank-facts", {
      sourceKind: "SYNTHETIC_PB01", synthetic: true, accountId: "account-pb01",
      direction, amountRial, postingAt: "2026-08-17", sourceReference: `SYNTHETIC-G02-PB01-${name}`,
    }, `g02-${name}-bank-001`);
    assert.equal(result.status, 201, result.text);
    bankFacts[name] = result.payload.bankFact.id;
  }
  for (const [name, amountRial] of [["acquisition", 100_000_000], ["sale", 150_000_000]]) {
    const read = await readG05Spine(state);
    const action = read.payload.actionContext.allocationCreate;
    const candidate = action.candidates.find((entry) => entry.bankFactId === bankFacts[name]
      && entry.obligationId === obligations[name]);
    assert.ok(candidate, `missing ${name} allocation candidate`);
    const allocation = await callG05(state.env, state.finance, "POST", "/api/r1/g05/finance/allocations", {
      bankFactId: bankFacts[name], obligationId: obligations[name], amountRial,
      reason: `تسویه مصنوعی ${name}`, allocationCandidateRef: candidate.candidateRef,
      expectedDecision: action.precondition,
    }, `g02-${name}-allocation-001`);
    assert.equal(allocation.status, 201, allocation.text);
  }
  const ready = await readG05Spine(state, state.management);
  assert.equal(ready.payload.totals.directCostRial, 10_000_000);
  assert.equal(ready.payload.totals.vehicleProfitRial, 40_000_000);
  assert.equal(ready.payload.decisionContext.closeoutReadiness.status, "READY",
    JSON.stringify(ready.payload.decisionContext.closeoutReadiness.blockers));
  const closeAction = ready.payload.actionContext.closeout;
  assert.equal(closeAction.enabled, true, JSON.stringify(closeAction.blockers));
  const close = await callG05(state.env, state.management, "POST", "/api/r1/g05/cycles/cycle-g02/closeout", {
    closedOn: "2026-08-18", expectedDecision: closeAction.precondition,
  }, "g02-closeout-001");
  assert.equal(close.status, 201, close.text);
  assert.equal(close.payload.receipt.directCostRial, 10_000_000);
  assert.equal(close.payload.receipt.vehicleProfitRial, 40_000_000);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_closeout_receipts WHERE ownership_cycle_id='cycle-g02'").get().count, 1);
  const replayAfterClose = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/returns", returnBody, "g02-return-001");
  assert.equal(replayAfterClose.status, 201, replayAfterClose.text);
  assert.equal(replayAfterClose.payload.idempotentReplay, true);
  const postCloseReturn = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/returns",
    { ...returnBody, quantity: 1 }, "g02-post-close-return-001");
  assert.equal(postCloseReturn.status, 409);
  assert.equal(postCloseReturn.payload.error.code, "R1_POST_CLOSE_MUTATION_FORBIDDEN");

  const operational = await call(state.env, state.operations, "GET", "/api/r1/g02/cycles/cycle-g02/reconciliation");
  assert.equal(operational.status, 200, operational.text);
  assert.doesNotMatch(operational.text, /Rial|rial|Cost|cost|obligation|allocation|bankFact|supplier/);
  assert.equal(operational.payload.lots[0].onHandQuantity, 4);
  assert.equal(operational.payload.lots[0].receivedQuantity, 5);
  assert.equal(operational.payload.movements.length, 3);
  assert.equal(operational.payload.returnableInstalls[0].returnableQuantity, 1);

  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g02_audit_events").get().count, 6);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_obligations_v2 WHERE source_type='r1_g02_inventory_valuation'").get().count, 1);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM finance_allocations_v2 WHERE obligation_id=?")
    .get(purchaseObligationId).count, 1);
  assert.throws(() => state.raw.prepare("UPDATE r1_g02_inventory_movement_effects SET quantity=9 WHERE movement_id=?")
    .run(installMovementId), /immutable/);
  assert.throws(() => state.raw.prepare("DELETE FROM inventory_movements WHERE id=?").run(installMovementId), /cannot be deleted/);
  assert.equal(state.raw.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(state.raw.prepare("PRAGMA foreign_key_check").all(), []);
});

test("G02 enforces role, object scope, current authorization, and uniform non-leaking denial", async () => {
  const state = setup();
  for (const actor of [state.tech, state.selfService]) {
    const denied = await call(state.env, actor, "GET", "/api/r1/g02/cycles/cycle-g02/reconciliation");
    assert.equal(denied.status, 404);
    assert.deepEqual(denied.payload,
      { error: { code: "R1_RESOURCE_UNAVAILABLE", message: "منبع در دسترس نیست" } });
    assert.doesNotMatch(denied.text, /cycle-g02|vehicle-g02|50000000|party-supplier/);
  }

  state.raw.prepare(`INSERT INTO authorization_role_capabilities (role_id,capability_id)
    VALUES (?,?)`).run(g02.R1_G02_ROLES.OPERATIONS, g05.R1_G05_CAPABILITIES.FINANCE_READ);
  const operationsRole = await call(state.env, state.operations, "GET", "/api/r1/g02/role");
  assert.equal(operationsRole.status, 200, operationsRole.text);
  assert.equal(operationsRole.payload.capabilities.financeRead, false,
    "an accidental G05 finance-read grant cannot override the Operations disclosure boundary");
  const operationsRead = await call(state.env, state.operations, "GET",
    "/api/r1/g02/cycles/cycle-g02/reconciliation");
  assert.equal(operationsRead.status, 200, operationsRead.text);
  assert.equal(Object.hasOwn(operationsRead.payload, "financialSpine"), false);
  assert.doesNotMatch(operationsRead.text, /Rial|rial|Cost|cost|obligation|allocation|bankFact|supplier/);

  for (const role of [g02.R1_G02_ROLES.FINANCE, g02.R1_G02_ROLES.MANAGEMENT]) {
    state.raw.prepare(`INSERT INTO authorization_role_capabilities (role_id,capability_id)
      VALUES (?,?)`).run(role, g02.R1_G02_CAPABILITIES.RECEIVE);
  }
  for (const actor of [state.finance, state.management]) {
    const denied = await call(state.env, actor, "POST", "/api/r1/g02/cycles/cycle-g02/receipts",
      receiptBody, `g02-role-denied-${actor.id}`);
    assert.equal(denied.status, 403, denied.text);
    assert.equal(denied.payload.error.code, "R1_CAPABILITY_FORBIDDEN");
  }

  const operationsFinancialDenied = await call(state.env, state.operations, "POST",
    "/api/r1/g02/lots/nonexistent/valuation-events", {
      occurredOn: "2026-08-10", sourceReference: "SYNTHETIC-DENIED",
    }, "g02-operations-finance-denied");
  assert.equal(operationsFinancialDenied.status, 403, operationsFinancialDenied.text);
  assert.equal(operationsFinancialDenied.payload.error.code, "R1_CAPABILITY_FORBIDDEN");

  const clientAuthority = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/receipts", {
      ...receiptBody, performerSubjectId: state.finance.id,
    }, "g02-client-authority-denied");
  assert.equal(clientAuthority.status, 400, clientAuthority.text);
  assert.equal(clientAuthority.payload.error.code, "R1_CLIENT_AUTHORITY_FIELD_FORBIDDEN");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g02_inventory_lots").get().count, 0);

  const impossibleDate = await call(state.env, state.operations, "POST",
    "/api/r1/g02/cycles/cycle-g02/receipts", {
      ...receiptBody, occurredOn: "2026-02-30",
    }, "g02-impossible-date-denied");
  assert.equal(impossibleDate.status, 400, impossibleDate.text);
  assert.equal(impossibleDate.payload.error.code, "R1_BUSINESS_DATE_INVALID");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g02_inventory_lots").get().count, 0);

  state.DB.beforeBatch = async () => {
    state.raw.prepare("UPDATE r1_g05_organization_memberships SET revoked_at='2026-08-20T00:00:00.000Z' WHERE subject_id=?")
      .run(state.operations.id);
  };
  const revoked = await call(state.env, state.operations, "POST", "/api/r1/g02/cycles/cycle-g02/receipts",
    receiptBody, "g02-revoked-001");
  assert.equal(revoked.status, 404, revoked.text);
  assert.equal(revoked.payload.error.code, "R1_RESOURCE_UNAVAILABLE");
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM r1_g02_inventory_lots").get().count, 0);
  assert.equal(state.raw.prepare("SELECT COUNT(*) AS count FROM domain_records WHERE domain_type='r1_g05_closeout_event'").get().count, 0);
});
