import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { handleR1G01Api } from "../src/r1-g01-two-cycle.js";
import { handleR1WorkspaceApi } from "../src/r1-role-workspace.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

function applyMigrations(raw) {
  const files = fs.readdirSync(drizzleDir)
    .filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= 41)
    .sort();
  for (const file of files) {
    raw.exec(fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";"));
  }
}

class D1Statement {
  constructor(raw, sql, args = []) {
    this.raw = raw;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    return new D1Statement(this.raw, this.sql, args);
  }
  async first(column) {
    const row = this.raw.prepare(this.sql).get(...this.args) ?? null;
    return column == null ? row : row?.[column] ?? null;
  }
  async all() {
    return { results: this.raw.prepare(this.sql).all(...this.args) };
  }
}

class D1Database {
  constructor(raw) {
    this.raw = raw;
  }
  prepare(sql) {
    return new D1Statement(this.raw, sql);
  }
}

function createDatabase() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyMigrations(raw);
  return raw;
}

function seedActor(raw, subjectId, scopeKind = "organization", objectId = "parsacar") {
  raw.prepare("INSERT INTO people (id,full_name,role,access_level,active) VALUES (?,?,?,?,1)")
    .run(subjectId, "مدیر کاملا مصنوعی", "مدیر مصنوعی", "full");
  const membershipId = `membership-${subjectId}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-test','synthetic-test')`)
    .run(membershipId, "parsacar", subjectId);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-test','synthetic-test')`)
    .run(`assignment-${subjectId}`, membershipId, "ROLE-MANAGEMENT");
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,?,?,'synthetic-test','synthetic-test')`)
    .run(`scope-${subjectId}`, membershipId, scopeKind, objectId, "2026-01-01T00:00:00.000Z");
}

function seedVehicle(raw, suffix, { dossierEligible = false, identityReady = dossierEligible } = {}) {
  const vehicleId = `vehicle-${suffix}`;
  const cycleId = `cycle-${suffix}-1`;
  raw.prepare(`INSERT INTO vehicles
    (id,name,plate,status,current_location)
    VALUES (?,?,?,'فعال','پارکینگ مصنوعی')`)
    .run(vehicleId, `خودروی مصنوعی ${suffix}`, `TEST-${suffix}`);
  raw.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES (?,?,?,?,?)`)
    .run(vehicleId, identityReady ? `1HGCM82633A00435${suffix}` : null,
      identityReady ? `00000000${suffix}` : null,
      identityReady ? "تأییدشده" : "نیازمند تکمیل", "synthetic-test");
  raw.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,opened_on,status,created_by)
    VALUES (?,?,1,'2026-01-01','فعال','synthetic-test')`)
    .run(cycleId, vehicleId);
  if (dossierEligible) seedDossierEntry(raw, vehicleId, cycleId, 1, suffix);
  return { vehicleId, cycleId };
}

function seedDossierEntry(raw, vehicleId, cycleId, cycleNumber, suffix) {
  const receiptId = `receipt-${suffix}-${cycleNumber}`;
  raw.prepare(`INSERT INTO r1_g01_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,
     result_hash,created_by_subject_id,completed_at)
    VALUES (?,'r1_g01.cycle.acquire',?,?,'completed','ownership_cycle',?,?,?,
      '2026-01-01T00:00:00.000Z')`)
    .run(receiptId, receiptId, `fingerprint-${suffix}-${cycleNumber}`, cycleId,
      `result-${suffix}-${cycleNumber}`, "synthetic-test");
  raw.prepare(`INSERT INTO r1_g01_cycle_entries
    (ownership_cycle_id,vehicle_id,cycle_number,full_vin,entry_kind,opened_on,
     command_receipt_id,created_by_subject_id)
    SELECT ?,?,?,full_vin,'initial_acquisition','2026-01-01',?,'synthetic-test'
    FROM vehicle_asset_identities WHERE vehicle_id=?`)
    .run(cycleId, vehicleId, cycleNumber, receiptId, vehicleId);
}

async function readWorkspace(raw, subjectId) {
  const response = await handleR1WorkspaceApi(
    new Request("https://example.test/api/r1/workspace"),
    { DB: new D1Database(raw) },
    { id: subjectId },
  );
  assert.equal(response.status, 200);
  return response.json();
}

test("workspace compatibility projection preserves bridged vehicles and adds real unbridged cycles without writes", async () => {
  const raw = createDatabase();
  const bridged = seedVehicle(raw, "A", { dossierEligible: true });
  const p0Identity = seedVehicle(raw, "P", { identityReady: true });
  const unbridged = seedVehicle(raw, "U");
  seedActor(raw, "management-selector");
  const before = {
    identities: raw.prepare("SELECT COUNT(*) AS count FROM vehicle_asset_identities").get().count,
    entries: raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_cycle_entries").get().count,
    cycles: raw.prepare("SELECT COUNT(*) AS count FROM vehicle_ownership_cycles").get().count,
  };

  const payload = await readWorkspace(raw, "management-selector");
  assert.deepEqual(payload.vehicles.map((vehicle) => vehicle.id), [bridged.vehicleId, p0Identity.vehicleId, unbridged.vehicleId]);
  assert.equal(payload.vehicles[0].dossierEligible, true);
  assert.equal(payload.vehicles[0].cycles[0].dossierEligible, true);
  assert.equal(payload.vehicles[1].dossierEligible, false);
  assert.equal(payload.vehicles[1].cycles[0].dossierEligible, false);
  assert.equal(payload.vehicles[1].identityReady, true);
  assert.equal(payload.vehicles[1].cycles[0].identityReady, true);
  assert.equal(payload.vehicles[2].identityReady, false);
  assert.match(payload.vehicles[2].label, /خودروی مصنوعی U · پلاک TEST-U/);
  assert.doesNotMatch(payload.vehicles[1].label, /vehicle-|cycle-|VIN/i);
  assert.doesNotMatch(JSON.stringify(payload.vehicles), /fullVin|vinLast9/);
  assert.deepEqual({
    identities: raw.prepare("SELECT COUNT(*) AS count FROM vehicle_asset_identities").get().count,
    entries: raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_cycle_entries").get().count,
    cycles: raw.prepare("SELECT COUNT(*) AS count FROM vehicle_ownership_cycles").get().count,
  }, before);
});

test("workspace compatibility projection deduplicates canonical vehicles and preserves scope isolation", async () => {
  const raw = createDatabase();
  const bridged = seedVehicle(raw, "M", { dossierEligible: true });
  const unbridged = seedVehicle(raw, "U");
  seedVehicle(raw, "Z");
  seedActor(raw, "management-overlap");
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,?,?,'synthetic-test','overlapping synthetic scope')`)
    .run("scope-management-overlap-vehicle", "membership-management-overlap", "vehicle",
      bridged.vehicleId, "2026-01-01T00:00:00.000Z");
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,?,?,'synthetic-test','overlapping synthetic scope')`)
    .run("scope-management-overlap-cycle", "membership-management-overlap", "ownership_cycle",
      unbridged.cycleId, "2026-01-01T00:00:00.000Z");

  const mixedPayload = await readWorkspace(raw, "management-overlap");
  assert.equal(mixedPayload.vehicles.length, 3);
  assert.equal(new Set(mixedPayload.vehicles.map((vehicle) => vehicle.id)).size, 3);
  assert.equal(mixedPayload.vehicles.find((vehicle) => vehicle.id === bridged.vehicleId).dossierEligible, true);
  assert.equal(mixedPayload.vehicles.find((vehicle) => vehicle.id === unbridged.vehicleId).dossierEligible, false);

  seedActor(raw, "management-scoped", "vehicle", unbridged.vehicleId);
  const scopedPayload = await readWorkspace(raw, "management-scoped");
  assert.deepEqual(scopedPayload.vehicles.map((vehicle) => vehicle.id), [unbridged.vehicleId]);
});

test("unbridged selection remains fail-closed for G01 and exposes a short Persian VIN gate", async () => {
  const raw = createDatabase();
  const unbridged = seedVehicle(raw, "G");
  seedActor(raw, "management-g01-gate");
  const response = await handleR1G01Api(
    new Request(`https://example.test/api/r1/g01/vehicles/${unbridged.vehicleId}/dossier`),
    { DB: new D1Database(raw) },
    { id: "management-g01-gate", fullName: "مدیر کاملا مصنوعی" },
  );
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "R1_RESOURCE_UNAVAILABLE");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g01_cycle_entries").get().count, 0);

  const workspaceScript = fs.readFileSync(path.join(root, "public", "workspace-v1.js"), "utf8");
  const friendlyContext = fs.readFileSync(path.join(root, "public", "r1-friendly-context.js"), "utf8");
  for (const source of [workspaceScript, friendlyContext]) {
    assert.match(source, /ابتدا VIN معتبر این خودرو را تکمیل کنید/);
    assert.match(source, /dossierEligible/);
  }
  assert.match(workspaceScript, /VIN معتبر ثبت شده است؛ اتصال پرونده مالکیت این چرخه هنوز تکمیل نشده است/);
  assert.match(workspaceScript, /identityReady/);
  assert.match(workspaceScript, /\["\/finance-v18", "\/operations-v18"\]\.includes\(landing\.pathname\)/);
  assert.match(workspaceScript, /landing\.searchParams\.set\("vehicle", vehicle\.id\)/);
  assert.match(workspaceScript, /landing\.searchParams\.set\("cycle", cycle\.id\)/);
  assert.match(workspaceScript, /syncSelectedContext\(vehicle, cycle\)/);
  assert.match(workspaceScript, /window\.history\.replaceState/);
  assert.match(workspaceScript, /url\.searchParams\.set\("vehicle", vehicle\.id\)/);
  assert.match(workspaceScript, /url\.searchParams\.set\("cycle", cycle\.id\)/);
  assert.match(workspaceScript, /cycle\.status === "فعال"/);
  assert.match(workspaceScript, /link\.dataset\.feature === "g01"/);
  assert.doesNotMatch(workspaceScript, /localStorage|sessionStorage/);
});
