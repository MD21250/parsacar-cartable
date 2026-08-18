import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const migrationFiles = fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort();

function sql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function vehicleInsert(db, id, name, plate, createdAt = "2026-03-21T08:00:00Z") {
  db.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold,created_at,updated_at)
    VALUES (?,?,?,'ورود','موجود در مجموعه','green','داخل مجموعه',0,?,?)`)
    .run(id, name, plate, createdAt, createdAt);
}

function databaseBefore0028() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of migrationFiles.filter((name) => name < "0028_")) db.exec(sql(file));
  return db;
}

test("0028 backfills legacy vehicles without promoting chassis to VIN", () => {
  const db = databaseBefore0028();
  vehicleInsert(db, "VEH-LEGACY-1", "پیکاپ میراثی", "11 ایران 111 الف 11");
  db.prepare(`INSERT INTO vehicle_identity_details
    (vehicle_id,chassis_number,engine_number,ownership_type,entry_date,created_by)
    VALUES (?,?,?,?,?,?)`)
    .run("VEH-LEGACY-1", "CHASSIS-ONLY-001", "ENGINE-001", "مالکیتی", "2026-03-21", "migration-test");

  db.exec(sql("0028_vehicle_identity_cycles.sql"));

  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  const identity = db.prepare("SELECT * FROM vehicle_asset_identities WHERE vehicle_id=?").get("VEH-LEGACY-1");
  assert.equal(identity.full_vin, null);
  assert.equal(identity.legacy_chassis_number, "CHASSIS-ONLY-001");
  assert.match(identity.identity_status, /VIN/);

  const cycle = db.prepare("SELECT * FROM vehicle_ownership_cycles WHERE vehicle_id=?").get("VEH-LEGACY-1");
  assert.equal(cycle.cycle_number, 1);
  const plate = db.prepare("SELECT * FROM vehicle_plate_assignments WHERE vehicle_id=?").get("VEH-LEGACY-1");
  assert.equal(plate.plate_display, "11 ایران 111 الف 11");
});

test("full VIN is case-insensitively unique while the same physical asset supports three ownership cycles", () => {
  const db = databaseBefore0028();
  db.exec(sql("0028_vehicle_identity_cycles.sql"));
  vehicleInsert(db, "VEH-CYCLE-A", "پیکاپ چرخه‌ای", "11 ایران 345 الف 11");
  vehicleInsert(db, "VEH-OTHER", "پیکاپ دیگر", "22 ایران 999 ب 22");

  db.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES (?,?,?,?,?)`)
    .run("VEH-CYCLE-A", "TESTVIN0000000001", "000000001", "تأییدشده", "test");

  for (const [n, opened, closed] of [
    [1, "2026-03-24", "2026-04-14"],
    [2, "2026-05-10", "2026-06-01"],
    [3, "2026-07-05", null],
  ]) {
    db.prepare(`INSERT INTO vehicle_ownership_cycles
      (id,vehicle_id,cycle_number,cycle_type,opened_on,closed_on,status,created_by)
      VALUES (?,?,?,?,?,?,?,?)`)
      .run(`CYCLE-A-${n}`, "VEH-CYCLE-A", n, "مالکیتی", opened, closed, closed ? "بسته" : "فعال", "test");
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicle_ownership_cycles WHERE vehicle_id=?").get("VEH-CYCLE-A").c, 3);

  assert.throws(() => db.prepare(`INSERT INTO vehicle_asset_identities
    (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
    VALUES (?,?,?,?,?)`)
    .run("VEH-OTHER", "testvin0000000001", "000000001", "تأییدشده", "test"), /UNIQUE/);

  assert.throws(() => db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by)
    VALUES (?,?,?,?,?,'فعال',?)`)
    .run("CYCLE-A-4", "VEH-CYCLE-A", 4, "مالکیتی", "2026-08-01", "test"), /UNIQUE/);
});

test("one plate can move between different vehicles in non-overlapping time windows", () => {
  const db = databaseBefore0028();
  db.exec(sql("0028_vehicle_identity_cycles.sql"));
  vehicleInsert(db, "VEH-PLATE-A", "خودروی فروردین", "TEMP-A");
  vehicleInsert(db, "VEH-PLATE-B", "خودروی اردیبهشت", "TEMP-B");

  for (const [vehicleId, vin] of [["VEH-PLATE-A", "TESTVIN0000000002"], ["VEH-PLATE-B", "TESTVIN0000000003"]]) {
    db.prepare(`INSERT INTO vehicle_asset_identities
      (vehicle_id,full_vin,vin_last9,identity_status,identity_source)
      VALUES (?,?,?,?,?)`).run(vehicleId, vin, vin.slice(-9), "تأییدشده", "test");
  }
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by) VALUES (?,?,?,?,?,'فعال',?)`)
    .run("CYCLE-PA", "VEH-PLATE-A", 1, "مالکیتی", "2026-03-24", "test");
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by) VALUES (?,?,?,?,?,'فعال',?)`)
    .run("CYCLE-PB", "VEH-PLATE-B", 1, "مالکیتی", "2026-04-25", "test");

  const insertPlate = db.prepare(`INSERT INTO vehicle_plate_assignments
    (id,vehicle_id,ownership_cycle_id,plate_display,normalized_plate,middle_three,iran_code,plate_letter,valid_from,valid_to,status,assignment_reason,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  insertPlate.run("PA-A", "VEH-PLATE-A", "CYCLE-PA", "33 ایران 636 و 75", "33ایران636و75", "636", "33", "و", "2026-04-09", "2026-04-19", "فک‌شده", "تعویض پلاک", "test");
  insertPlate.run("PA-B", "VEH-PLATE-B", "CYCLE-PB", "33 ایران 636 و 75", "33ایران636و75", "636", "33", "و", "2026-04-30", null, "فعال", "تخصیص مجدد راهور", "test");

  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicle_plate_assignments WHERE normalized_plate=?").get("33ایران636و75").c, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicle_active_plate_conflicts_v21").get().c, 0);

  const historical = db.prepare(`SELECT vehicle_id FROM vehicle_plate_assignments
    WHERE normalized_plate=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?)`).get("33ایران636و75", "2026-04-12", "2026-04-12");
  const current = db.prepare(`SELECT vehicle_id FROM vehicle_plate_assignments
    WHERE normalized_plate=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?)`).get("33ایران636و75", "2026-05-10", "2026-05-10");
  assert.equal(historical.vehicle_id, "VEH-PLATE-A");
  assert.equal(current.vehicle_id, "VEH-PLATE-B");
});

test("staff aliases are temporal and ambiguity is surfaced instead of auto-merging", () => {
  const db = databaseBefore0028();
  db.exec(sql("0028_vehicle_identity_cycles.sql"));
  for (const id of ["VEH-ALIAS-A", "VEH-ALIAS-B", "VEH-ALIAS-C"]) vehicleInsert(db, id, id, `TEMP-${id}`);

  const insertAlias = db.prepare(`INSERT INTO vehicle_operational_aliases
    (id,vehicle_id,alias,alias_kind,valid_from,valid_to,status,created_by)
    VALUES (?,?,?,?,?,?,?,?)`);
  insertAlias.run("AL-A", "VEH-ALIAS-A", "345", "سه رقم وسط", "2026-03-21", "2026-04-20", "پایان‌یافته", "test");
  insertAlias.run("AL-B", "VEH-ALIAS-B", "345", "سه رقم وسط", "2026-06-01", null, "فعال", "test");

  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicle_active_alias_conflicts_v21").get().c, 0);
  const oldResolution = db.prepare(`SELECT vehicle_id FROM vehicle_operational_aliases
    WHERE alias=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?)`).get("345", "2026-04-10", "2026-04-10");
  assert.equal(oldResolution.vehicle_id, "VEH-ALIAS-A");

  insertAlias.run("AL-C", "VEH-ALIAS-C", "345", "سه رقم وسط", "2026-06-15", null, "فعال", "test");
  const conflict = db.prepare("SELECT * FROM vehicle_active_alias_conflicts_v21 WHERE alias='345'").get();
  assert.equal(conflict.active_alias_count, 2);
  assert.match(conflict.vehicle_ids, /VEH-ALIAS-B/);
  assert.match(conflict.vehicle_ids, /VEH-ALIAS-C/);
});

test("one physical vehicle can close multiple ownership cycles without a second vehicle row", () => {
  const db = databaseBefore0028();
  db.exec(sql("0028_vehicle_identity_cycles.sql"));
  vehicleInsert(db, "VEH-REPEAT-CLOSE", "پیکاپ برگشتی", "TEMP-CLOSE");
  for (const [n, opened, closed] of [[1, "2026-03-21", "2026-04-21"], [2, "2026-06-01", "2026-07-01"]]) {
    db.prepare(`INSERT INTO vehicle_ownership_cycles
      (id,vehicle_id,cycle_number,cycle_type,opened_on,closed_on,status,created_by)
      VALUES (?,?,?,?,?,?,'بسته',?)`).run(`CYCLE-CLOSE-${n}`, "VEH-REPEAT-CLOSE", n, "مالکیتی", opened, closed, "test");
    db.prepare(`INSERT INTO vehicle_cycle_closures_v21
      (id,vehicle_id,ownership_cycle_id,sale_price_rial,reconciled_rial,plate_transfer_status,close_reason,snapshot_json,closed_by,closed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(`CLOSE-${n}`, "VEH-REPEAT-CLOSE", `CYCLE-CLOSE-${n}`, 4_000_000_000 + n, 4_000_000_000 + n, "انجام‌شده", "فروش", "{}", "پژمان آقمیان", `${closed}T12:00:00Z`);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicles WHERE id='VEH-REPEAT-CLOSE'").get().c, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicle_cycle_closures_v21 WHERE vehicle_id='VEH-REPEAT-CLOSE'").get().c, 2);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
});

test("legacy global plate uniqueness is removed only after temporal identity tables exist", () => {
  const db = databaseBefore0028();
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='vehicles_plate_unique'").get());
  db.exec(sql("0028_vehicle_identity_cycles.sql"));
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='vehicles_plate_unique'").get(), undefined);
  for (const table of ["vehicle_asset_identities", "vehicle_ownership_cycles", "vehicle_plate_assignments", "vehicle_operational_aliases", "vehicle_deal_cycles", "vehicle_closure_cycles", "vehicle_cycle_closures_v21"]) {
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table), table);
  }
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
});
