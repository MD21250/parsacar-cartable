import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

function fullDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    db.exec(fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";"));
  }
  return db;
}

function insertVehicle(db, id) {
  db.prepare(`INSERT INTO vehicles
    (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold)
    VALUES (?,?,?,'ورود','موجود','green','داخل مجموعه',0)`).run(id, id, `TEMP-${id}`);
}

function insertClosedCycle(db, id, vehicleId, number, type, opened, closed) {
  db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,closed_on,status,created_by)
    VALUES (?,?,?,?,?,?,'بسته','test')`).run(id, vehicleId, number, type, opened, closed);
}

function insertExpense(db, vehicleId, title, amount, date) {
  const result = db.prepare(`INSERT INTO vehicle_expenses
    (vehicle_id,title,expense_type,amount_rial,expense_date,counterparty,payment_status,document_status,description,created_by)
    VALUES (?,?,'خدمات',?,?,?,'ثبت‌شده','تستی','', 'test')`)
    .run(vehicleId, title, amount, date, "پیمانکار تست");
  return Number(result.lastInsertRowid);
}

test("expenses from repeated ownership cycles never leak into each other", () => {
  const db = fullDb();
  insertVehicle(db, "VEH-ECON-A");
  insertClosedCycle(db, "ECON-CYCLE-1", "VEH-ECON-A", 1, "مالکیتی", "2026-03-21", "2026-04-20");
  insertClosedCycle(db, "ECON-CYCLE-2", "VEH-ECON-A", 2, "مالکیتی", "2026-06-01", "2026-07-01");

  const expense1 = insertExpense(db, "VEH-ECON-A", "هزینه دوره اول", 100_000_000, "2026-04-01");
  const expense2 = insertExpense(db, "VEH-ECON-A", "هزینه دوره دوم", 250_000_000, "2026-06-10");
  db.prepare("INSERT INTO vehicle_expense_cycles (expense_id,ownership_cycle_id) VALUES (?,?)").run(expense1, "ECON-CYCLE-1");
  db.prepare("INSERT INTO vehicle_expense_cycles (expense_id,ownership_cycle_id) VALUES (?,?)").run(expense2, "ECON-CYCLE-2");

  const first = db.prepare("SELECT * FROM vehicle_cycle_profit_summary_v21 WHERE ownership_cycle_id='ECON-CYCLE-1'").get();
  const second = db.prepare("SELECT * FROM vehicle_cycle_profit_summary_v21 WHERE ownership_cycle_id='ECON-CYCLE-2'").get();
  assert.equal(first.direct_cost_rial, 100_000_000);
  assert.equal(second.direct_cost_rial, 250_000_000);
  assert.equal(first.provisional_profit_rial, -100_000_000);
  assert.equal(second.provisional_profit_rial, -250_000_000);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM vehicle_cycle_link_gaps_v21 WHERE entity_type='vehicle_expense'").get().c, 0);
});

test("an unlinked vehicle expense is surfaced as an integrity gap instead of silently entering a cycle", () => {
  const db = fullDb();
  insertVehicle(db, "VEH-GAP");
  insertClosedCycle(db, "GAP-CYCLE", "VEH-GAP", 1, "مالکیتی", "2026-03-21", "2026-04-20");
  const expenseId = insertExpense(db, "VEH-GAP", "هزینه بدون چرخه", 90_000_000, "2026-04-01");
  const gap = db.prepare("SELECT * FROM vehicle_cycle_link_gaps_v21 WHERE entity_type='vehicle_expense' AND entity_id=?").get(String(expenseId));
  assert.equal(gap.vehicle_id, "VEH-GAP");
});

test("consignment cycles do not fabricate owned-vehicle profit", () => {
  const db = fullDb();
  insertVehicle(db, "VEH-CONSIGN");
  insertClosedCycle(db, "CONSIGN-CYCLE", "VEH-CONSIGN", 1, "امانی", "2026-03-21", "2026-04-20");
  const expenseId = insertExpense(db, "VEH-CONSIGN", "آماده‌سازی امانی", 50_000_000, "2026-04-01");
  db.prepare("INSERT INTO vehicle_expense_cycles (expense_id,ownership_cycle_id) VALUES (?,?)").run(expenseId, "CONSIGN-CYCLE");
  const row = db.prepare("SELECT * FROM vehicle_cycle_profit_summary_v21 WHERE ownership_cycle_id='CONSIGN-CYCLE'").get();
  assert.equal(row.direct_cost_rial, 50_000_000);
  assert.equal(row.provisional_profit_rial, null);
});

test("cycle bridge migration leaves no FK damage", () => {
  const db = fullDb();
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
});
