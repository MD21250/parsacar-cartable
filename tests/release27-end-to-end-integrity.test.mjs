import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { formDraftsFromVoiceText } from "../src/voice-parser-v18.js";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function fullDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(path.join(root, "drizzle")).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    db.exec(read(`drizzle/${file}`).replaceAll("--> statement-breakpoint", ";"));
  }
  return db;
}

test("isolated five-car archive closes every lifecycle without touching live tables", () => {
  const db = fullDatabase();
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM integrity_test_vehicles").get().count, 5);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM integrity_test_vehicle_events").get().count, 45);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM integrity_test_documents WHERE status='کامل و تأییدشده'").get().count, 25);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM integrity_test_vehicles WHERE case_status='بسته‌شده' AND archive_status='بایگانی‌شده'").get().count, 5);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM integrity_test_checks WHERE result='PASS'").get().count, 10);
  assert.equal(db.prepare("SELECT SUM(profit_rial) AS total FROM integrity_test_vehicle_profit_v20").get().total, 4_100_000_000);
  assert.deepEqual({ ...db.prepare("SELECT incoming_rial,outgoing_rial,closing_balance_rial FROM integrity_test_bank_summary_v20").get() }, { incoming_rial:62_900_000_000, outgoing_rial:58_800_000_000, closing_balance_rial:14_100_000_000 });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM vehicles WHERE id LIKE 'TEST-%'").get().count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM people WHERE id LIKE 'EMP-TEST-%'").get().count, 0);
});

test("master import gates cover every sheet and relationship domain", () => {
  const worker = read("src/worker-v18.js");
  const client = read("public/master-data-v19.js");
  const migration = read("drizzle/0026_end_to_end_integrity.sql");
  assert.match(worker, /پوشش شیت‌ها ناقص است/);
  assert.match(worker, /master_row_dispositions/);
  assert.match(worker, /bank_identifier_directory/);
  assert.match(worker, /voice_master_lexicon/);
  assert.match(worker, /\["vehicles","events","people","parts","parties","bankIdentifiers","booklet"\]/);
  assert.match(client, /actualSheets\.size!==expectedSheets/);
  assert.match(client, /33_HAMIVANDI_DESTINATIONS/);
  assert.match(client, /C12_REZA207_PARTIES/);
  assert.match(worker, /sample31666/);
  assert.match(migration, /CREATE VIEW IF NOT EXISTS `master_relationship_edges_v20`/);
});

test("bank print resolves exact identifiers and voice remains confirmation-only", () => {
  const worker = read("src/worker-v18.js");
  const finance = read("public/finance-v18.js");
  const printPage = read("public/bank-print-v20.html");
  assert.match(worker, /normalizeBankIdentifier\(row\.destination_account\)===normalized/);
  assert.match(worker, /ownerNames\.length===1/);
  assert.match(worker, /تعارض مالک؛ اتصال خودکار متوقف/);
  assert.match(worker, /requiresConfirmation:true/);
  assert.match(worker, /enrichVoiceDraftsFromMaster/);
  assert.match(finance, /bankPrintIdentifier/);
  assert.match(printPage, /گزارش بانک و تخصیص هزینه/);
});

test("voice parser recognizes every operational form with Persian and numeric data", () => {
  const cases = new Map([
    ["daily_almanac", "سالنامه امروز کارهای انجام شده توسط امیر روی پیکاپ ثبت شد"],
    ["parts_movement", "قطعه فیلتر روغن تعداد دو عدد برای نصب روی خودرو شناسه VEH-31666 از انبار خروج شد"],
    ["manager_transaction", "پرداخت به فروشگاه به مبلغ صد میلیون تومان با پایا انجام شد"],
    ["supplier_invoice", "فاکتور تامین کننده فول اسپورت به مبلغ پانزده میلیون تومان برای خودرو شناسه VEH-31666"],
    ["purchase_contract", "قرارداد خرید خودرو شناسه VEH-31666 از فروشنده احمد به مبلغ سه میلیارد تومان"],
    ["vehicle_handover", "تحویل خودرو شناسه VEH-31666 به مشتری رضا در محل نمایشگاه"],
  ]);
  for (const [expected, transcript] of cases) {
    const drafts = formDraftsFromVoiceText(transcript);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].formType, expected, transcript);
  }
});
