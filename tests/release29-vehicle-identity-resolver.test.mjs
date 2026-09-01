import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  chooseOperationalAlias,
  normalizePlate,
  normalizeVin,
  operationalAliasCandidates,
  parseIranianPlate,
  resolveVehicleReference,
  validFullVin,
} from "../src/vehicle-identity-v21.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

function sql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function fullDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) sqlite.exec(sql(file));
  return sqlite;
}

function d1Adapter(sqlite) {
  return {
    prepare(query) {
      return {
        args: [],
        bind(...args) { this.args = args; return this; },
        async all() { return { results: sqlite.prepare(query).all(...this.args) }; },
        async first() { return sqlite.prepare(query).get(...this.args) || null; },
      };
    },
  };
}

function insertVehicle(db, id, plate = `TEMP-${id}`) {
  db.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES (?,?,?,'ورود','موجود','green','داخل مجموعه',0)`).run(id, id, plate);
}

function insertIdentity(db, vehicleId, vin) {
  db.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES (?,?,?,?,?)`).run(vehicleId, vin, vin.slice(-9), "تأییدشده", "test");
}

function insertCycle(db, id, vehicleId, openedOn) {
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES (?,?,1,'مالکیتی',?,'فعال','test')`).run(id, vehicleId, openedOn);
}

test("Iranian plate parser normalizes Persian digits and both display orders", () => {
  const normal = parseIranianPlate("۳۳ ایران ۶۳۶ و ۷۵");
  assert.deepEqual(normal, {
    display: "33 ایران 636 و 75",
    normalized: "33ایران636و75",
    iranCode: "33",
    middleThree: "636",
    plateLetter: "و",
    serial: "75",
    plateTypeCode: "personal",
    plateTypeLabel: "شخصی",
  });
  assert.equal(normalizePlate("75 و 636 ایران 33"), "33ایران636و75");
  assert.deepEqual(operationalAliasCandidates(normal).map((x) => x.alias), ["636", "636-33", "636-33-و", "33ایران636و75"]);
  assert.equal(parseIranianPlate("12 الف 345 ایران 22").plateTypeCode, "government");
  assert.equal(parseIranianPlate("12 d 345 ایران 22").plateTypeCode, "diplomatic");
  assert.equal(parseIranianPlate("12 ش 345 ایران 22").plateTypeCode, "personal");
});

test("VIN normalization is strict enough for canonical identity", () => {
  assert.equal(normalizeVin("jn1-cpud22-z0123456"), "JN1CPUD22Z0123456");
  assert.equal(validFullVin("JN1CPUD22Z0123456"), true);
  assert.equal(validFullVin("TOO-SHORT"), false);
  assert.equal(validFullVin("JN1CPUI22Z0123456"), false);
});

test("resolver maps a recycled exact plate to the correct vehicle by event date", async () => {
  const sqlite = fullDb();
  insertVehicle(sqlite, "VEH-A");
  insertVehicle(sqlite, "VEH-B");
  insertIdentity(sqlite, "VEH-A", "JN1CPUD22Z0123456");
  insertIdentity(sqlite, "VEH-B", "JN1CPUD22Z0654321");
  insertCycle(sqlite, "CYCLE-A", "VEH-A", "2026-03-24");
  insertCycle(sqlite, "CYCLE-B", "VEH-B", "2026-04-25");

  const insert = sqlite.prepare(`INSERT INTO vehicle_plate_assignments
    (id,vehicle_id,ownership_cycle_id,plate_display,normalized_plate,middle_three,iran_code,plate_letter,valid_from,valid_to,status,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  insert.run("PLATE-A", "VEH-A", "CYCLE-A", "33 ایران 636 و 75", "33ایران636و75", "636", "33", "و", "2026-04-09", "2026-04-19", "فک‌شده", "test");
  insert.run("PLATE-B", "VEH-B", "CYCLE-B", "33 ایران 636 و 75", "33ایران636و75", "636", "33", "و", "2026-04-30", null, "فعال", "test");

  const db = d1Adapter(sqlite);
  const farvardin = await resolveVehicleReference(db, { reference: "۳۳ ایران ۶۳۶ و ۷۵", occurredOn: "2026-04-12" });
  const ordibehesht = await resolveVehicleReference(db, { reference: "33 ایران 636 و 75", occurredOn: "2026-05-10" });
  assert.equal(farvardin.status, "resolved");
  assert.equal(farvardin.vehicleId, "VEH-A");
  assert.equal(ordibehesht.status, "resolved");
  assert.equal(ordibehesht.vehicleId, "VEH-B");
});

test("resolver finds the same asset by full VIN regardless of plate history", async () => {
  const sqlite = fullDb();
  insertVehicle(sqlite, "VEH-VIN");
  insertIdentity(sqlite, "VEH-VIN", "JNKCP01D7PT100001");
  insertCycle(sqlite, "CYCLE-VIN", "VEH-VIN", "2026-03-21");
  const result = await resolveVehicleReference(d1Adapter(sqlite), { reference: "jnk-cp01d7-pt100001", occurredOn: "2026-05-01" });
  assert.equal(result.status, "resolved");
  assert.equal(result.vehicleId, "VEH-VIN");
  assert.equal(result.matchedBy, "full_vin");
});

test("staff alias selection escalates from three digits to Iran code on ambiguity", async () => {
  const sqlite = fullDb();
  insertVehicle(sqlite, "VEH-345-A");
  insertVehicle(sqlite, "VEH-345-B");
  insertCycle(sqlite, "CYCLE-345-A", "VEH-345-A", "2026-03-21");
  insertCycle(sqlite, "CYCLE-345-B", "VEH-345-B", "2026-03-21");

  sqlite.prepare(`INSERT INTO vehicle_operational_aliases
    (id,vehicle_id,ownership_cycle_id,alias,alias_kind,valid_from,status,created_by)
    VALUES (?,?,?,?,?,?,'فعال','test')`)
    .run("ALIAS-345-A", "VEH-345-A", "CYCLE-345-A", "345", "سه رقم وسط", "2026-03-21");

  const selected = await chooseOperationalAlias(d1Adapter(sqlite), {
    plate: "66 ایران 345 ل 73",
    occurredOn: "2026-04-10",
    vehicleId: "VEH-345-B",
  });
  assert.equal(selected.status, "available");
  assert.equal(selected.alias, "345-66");
  assert.equal(selected.kind, "سه رقم + کد ایران");
});

test("ambiguous staff alias never auto-resolves", async () => {
  const sqlite = fullDb();
  for (const id of ["VEH-X", "VEH-Y"]) {
    insertVehicle(sqlite, id);
    insertCycle(sqlite, `CYCLE-${id}`, id, "2026-03-21");
    sqlite.prepare(`INSERT INTO vehicle_operational_aliases
      (id,vehicle_id,ownership_cycle_id,alias,alias_kind,valid_from,valid_to,status,created_by)
      VALUES (?,?,?,?,?,?,?,'پایان‌یافته','test')`)
      .run(`AL-${id}`, id, `CYCLE-${id}`, "345", "سه رقم وسط", "2026-03-21", "2026-05-01");
  }
  const result = await resolveVehicleReference(d1Adapter(sqlite), { reference: "345", occurredOn: "2026-04-10" });
  assert.equal(result.status, "ambiguous");
  assert.equal(result.vehicleId, null);
  assert.equal(result.requiresConfirmation, true);
  assert.equal(result.candidates.length, 2);
});
