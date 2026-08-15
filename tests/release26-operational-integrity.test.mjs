import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker, { bankReconciliationSummary } from "../src/worker-v18.js";
import { formDraftsFromVoiceText } from "../src/voice-parser-v18.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [migration, workerSource, legacySource, formsSource, voiceSource, managerSource, financeSource, bankPrintSource, alirezaSource] = await Promise.all([
  readFile(path.join(root, "drizzle", "0025_operational_integrity.sql"), "utf8"),
  readFile(path.join(root, "src", "worker-v18.js"), "utf8"),
  readFile(path.join(root, "src", "legacy-core.js"), "utf8"),
  readFile(path.join(root, "public", "forms-v18.js"), "utf8"),
  readFile(path.join(root, "public", "voice-v18.js"), "utf8"),
  readFile(path.join(root, "public", "manager-v18.js"), "utf8"),
  readFile(path.join(root, "public", "finance-v18.js"), "utf8"),
  readFile(path.join(root, "public", "bank-print-v20.js"), "utf8"),
  readFile(path.join(root, "public", "alireza-v18.js"), "utf8"),
]);

for (const table of ["daily_event_contexts", "inventory_balance_audits", "vehicle_movement_contexts", "supplier_invoice_controls", "supplier_invoice_amount_details", "financial_reconciliation_links", "bank_transaction_fingerprints", "vehicle_identity_details"]) {
  assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS \`${table}\``), table);
}
assert.doesNotMatch(migration, /DROP\s+TABLE|DELETE\s+FROM|ALTER\s+TABLE/i);
assert.match(migration, /CREATE VIEW IF NOT EXISTS `vehicle_profit_summary_v19`/);
assert.match(workerSource, /UPDATE inventory_items SET quantity=/);
assert.match(workerSource, /موجودی کافی نیست/);
assert.match(workerSource, /همگام‌سازی وضعیت خودرو با فرم ورود\/خروج/);
assert.match(workerSource, /تأیید بانکی فقط برای ردیف صورت‌حساب/);
assert.match(workerSource, /bank_transaction_fingerprints/);
assert.match(workerSource, /مبلغ تخصیص از مانده تراکنش بانکی بیشتر است/);
assert.match(workerSource, /لغو غیرحذفی تطبیق مالی/);
assert.match(workerSource, /unallocated_amount_rial/);
assert.match(workerSource, /link\.match_state!==["']لغوشده["']/);
assert.match(financeSource, /مانده بانکی تخصیص‌نیافته/);
assert.match(financeSource, /تطبیق بانکی:/);
assert.match(bankPrintSource, /مانده تخصیص‌نیافته/);
assert.match(bankPrintSource, /بیش‌تخصیص/);
assert.match(legacySource, /confirmedBankTransactions/);
assert.match(legacySource, /provisionalVehicleProfit/);
assert.match(formsSource, /روز کاری.*تعطیل رسمی.*تعطیل مجموعه/);
assert.match(formsSource, /شرح \| تعداد \| مبلغ واحد تومان/);
assert.match(financeSource, /reconciliationForm/);
assert.match(financeSource, /لغو غیرحذفی/);
assert.match(formsSource, /سطح سوخت/);
assert.match(voiceSource, /\/api\/voice\/form-drafts/);
for (const dossierSource of [managerSource, financeSource, alirezaSource]) {
  assert.match(dossierSource, /شماره شاسی/);
  assert.match(dossierSource, /شماره موتور/);
}

const partialBankAllocation = bankReconciliationSummary(1_005_000, 1_000_000);
assert.deepEqual(partialBankAllocation, {
  allocated_amount_rial: 1_000_000,
  unallocated_amount_rial: 5_000,
  overallocated_amount_rial: 0,
  fully_reconciled: false,
  reconciliation_status: "تطبیق بخشی؛ مانده نیازمند بررسی",
});
const exactBankAllocation = bankReconciliationSummary(1_005_000, 1_005_000);
assert.equal(exactBankAllocation.unallocated_amount_rial, 0);
assert.equal(exactBankAllocation.fully_reconciled, true);
assert.equal(exactBankAllocation.reconciliation_status, "تطبیق کامل");

const transcript = "امروز داریوش پیکاپ با شناسه خودرو VEH-31666 را برای تعویض روغن برد؛ قطعه فیلتر روغن تعداد دو عدد برای نصب خروج شد؛ فاکتور از فروشگاه میلاد به مبلغ پنج میلیون تومان؛ تراکنش پرداخت به شهبازی مبلغ دو میلیون تومان؛ قولنامه فروش خودرو شناسه خودرو VEH-31666 به حسین مبلغ سه میلیارد تومان؛ تحویل خودرو شناسه خودرو VEH-31666 به مشتری حسین";
const drafts = formDraftsFromVoiceText(transcript);
assert.deepEqual(drafts.map((draft) => draft.formType), ["daily_almanac", "parts_movement", "supplier_invoice", "manager_transaction", "purchase_contract", "vehicle_handover"]);
assert.equal(drafts[1].payload.quantity, 2);
assert.equal(drafts[1].payload.itemName, "فیلتر روغن");
assert.equal(drafts[2].payload.supplierName, "فروشگاه میلاد");
assert.equal(drafts[2].payload.amountToman, 5_000_000);
assert.equal(drafts[2].payload.paymentStatus, "پرداخت‌نشده");
assert.equal(drafts[3].payload.amountToman, 2_000_000);
assert.equal(drafts[4].payload.totalPriceToman, 3_000_000_000);
assert.equal(drafts[4].vehicleId, "VEH-31666");
assert.equal(drafts[5].payload.counterparty, "حسین");

function envFor(personId) {
  const batches = [];
  const prepared = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql:String(sql).replace(/\s+/g, " ").trim(), args:[],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (this.sql.includes("FROM auth_sessions")) return { person_id:personId };
          if (this.sql.startsWith("SELECT current_location FROM vehicles")) return { current_location:"داخل مجموعه" };
          if (this.sql.startsWith("SELECT id FROM vehicles WHERE id")) return { id:"VEH-31666" };
          return null;
        },
        async all() { return { results:[] }; },
        async run() { prepared.push(this); return { success:true, meta:{ changes:1 } }; },
      };
      return statement;
    },
    async batch(statements) { batches.push(statements); return statements.map(() => ({ success:true })); },
  };
  return { DB, batches, prepared, ASSETS:{ fetch:async () => new Response("asset") } };
}

const origin = "https://cartable.example";
function postForm(body, personId = "pejman") {
  return new Request(`${origin}/api/forms`, { method:"POST", headers:{ cookie:`parsacar_session=test-${personId}`, origin, "content-type":"application/json" }, body:JSON.stringify({ entryDate:"2026-08-12", sourceSubmissionId:crypto.randomUUID(), ...body }) });
}

const stockEnv = envFor("pejman");
const inbound = await worker.fetch(postForm({ formType:"parts_movement", vehicleId:"VEH-31666", payload:{ itemName:"فیلتر تست", movementType:"ورود انبار", quantity:3, unit:"عدد" } }), stockEnv, {});
assert.equal(inbound.status, 201);
assert.ok(stockEnv.batches.flat().some((statement) => statement.sql.startsWith("UPDATE inventory_items SET quantity=")));
assert.ok(stockEnv.batches.flat().some((statement) => statement.sql.startsWith("INSERT INTO inventory_balance_audits")));

const negativeEnv = envFor("pejman");
const negative = await worker.fetch(postForm({ formType:"parts_movement", vehicleId:"VEH-31666", payload:{ itemName:"قطعه بدون موجودی", movementType:"خروج برای نصب", quantity:1, unit:"عدد" } }), negativeEnv, {});
assert.equal(negative.status, 409);
assert.equal(negativeEnv.batches.length, 0);

const movementEnv = envFor("pejman");
const movement = await worker.fetch(postForm({ formType:"vehicle_handover", vehicleId:"VEH-31666", payload:{ direction:"تحویل به پیمانکار", counterparty:"مسلم چگینی", location:"تعمیرگاه", fuelLevel:"نصف" } }), movementEnv, {});
assert.equal(movement.status, 201);
assert.ok(movementEnv.batches.flat().some((statement) => statement.sql.startsWith("UPDATE vehicles SET status=")));
assert.ok(movementEnv.batches.flat().some((statement) => statement.sql.startsWith("INSERT INTO vehicle_movement_contexts")));

const falseBankEnv = envFor("zahra");
const falseBank = await worker.fetch(new Request(`${origin}/api/finance/transactions`, { method:"POST", headers:{ cookie:"parsacar_session=test-zahra", origin, "content-type":"application/json" }, body:JSON.stringify({ transactionType:"پرداخت", amountRial:1000, occurredAt:"2026-08-12T10:00", bankStatus:"قطعی طبق بانک", sourceType:"اظهار شخص", economicPurpose:"تست" }) }), falseBankEnv, {});
assert.equal(falseBank.status, 400);

const invoiceEnv = envFor("zahra");
const invoice = await worker.fetch(postForm({ formType:"supplier_invoice", payload:{ supplierName:"فروشگاه تست", lineItems:"فیلتر روغن | 2 | 450000\nروغن | 1 | 100000", subtotalToman:1_000_000, vatToman:100_000, discountToman:50_000, amountToman:1_050_000, allocationScope:"هزینه عمومی", paymentStatus:"پرداخت‌نشده" } }, "zahra"), invoiceEnv, {});
assert.equal(invoice.status, 201);
assert.equal(invoiceEnv.batches.flat().filter((statement) => statement.sql.startsWith("INSERT INTO supplier_invoice_lines")).length, 2);
assert.ok(invoiceEnv.batches.flat().some((statement) => statement.sql.startsWith("INSERT INTO supplier_invoice_amount_details")));
const mismatchedInvoice = await worker.fetch(postForm({ formType:"supplier_invoice", payload:{ supplierName:"فروشگاه تست", lineItems:"فیلتر | 2 | 450000", subtotalToman:900_000, vatToman:100_000, amountToman:999_000, allocationScope:"هزینه عمومی" } }, "zahra"), envFor("zahra"), {});
assert.equal(mismatchedInvoice.status, 400);

function reconciliationEnv() {
  const batches = [];
  return {
    batches,
    DB: {
      prepare(sql) {
        const statement = { sql:String(sql).replace(/\s+/g, " ").trim(), args:[], bind(...args) { this.args=args; return this; },
          async first() {
            if (this.sql.includes("FROM auth_sessions")) return { person_id:"zahra" };
            if (this.sql.startsWith("SELECT id,transaction_type,amount_rial,bank_status")) return { id:91, transaction_type:"پرداخت", amount_rial:1_000_000, bank_status:"قطعی طبق بانک", review_status:"تأییدشده" };
            if (this.sql.startsWith("SELECT id,total_amount_rial FROM supplier_invoices")) return { id:"inv-1", total_amount_rial:1_000_000 };
            if (this.sql.startsWith("SELECT id,match_state FROM financial_reconciliation_links")) return null;
            if (this.sql.startsWith("SELECT COALESCE(SUM(applied_amount_rial),0)")) return { total:0 };
            return null;
          }, async all() { return { results:[] }; }, async run() { return { success:true }; } };
        return statement;
      },
      async batch(statements) { batches.push(statements); return statements.map(() => ({ success:true })); },
    },
  };
}
const reconciliation = reconciliationEnv();
const linked = await worker.fetch(new Request(`${origin}/api/finance/reconciliations`, { method:"POST", headers:{ cookie:"parsacar_session=test-zahra", origin, "content-type":"application/json" }, body:JSON.stringify({ transactionId:91, sourceEntityType:"supplier_invoice", sourceEntityId:"inv-1", appliedAmountRial:600_000, reason:"تسویه بخشی" }) }), reconciliation, {});
assert.equal(linked.status, 201);
assert.ok(reconciliation.batches.flat().some((statement) => statement.sql.startsWith("INSERT INTO financial_reconciliation_links")));
assert.ok(reconciliation.batches.flat().some((statement) => statement.sql.startsWith("INSERT INTO supplier_invoice_controls")));
const overAllocated = await worker.fetch(new Request(`${origin}/api/finance/reconciliations`, { method:"POST", headers:{ cookie:"parsacar_session=test-zahra", origin, "content-type":"application/json" }, body:JSON.stringify({ transactionId:91, sourceEntityType:"supplier_invoice", sourceEntityId:"inv-1", appliedAmountRial:1_100_000 }) }), reconciliationEnv(), {});
assert.equal(overAllocated.status, 409);

console.log("Release 26 operational integrity checks passed");
