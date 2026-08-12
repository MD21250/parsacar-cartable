import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker-v18.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [migration, workerSource, formsHtml, formsJs, voiceHtml, voiceJs] = await Promise.all([
  readFile(path.join(root, "drizzle", "0017_structured_business_forms.sql"), "utf8"),
  readFile(path.join(root, "src", "worker-v18.js"), "utf8"),
  readFile(path.join(root, "dist", "client", "forms-v18.html"), "utf8"),
  readFile(path.join(root, "dist", "client", "forms-v18.js"), "utf8"),
  readFile(path.join(root, "dist", "client", "voice-v18.html"), "utf8"),
  readFile(path.join(root, "dist", "client", "voice-v18.js"), "utf8"),
]);

let checks = 0;
const match = (source, pattern, label) => { assert.match(source, pattern, label); checks += 1; };

match(migration, /CREATE TABLE IF NOT EXISTS `business_forms`/, "migration creates the structured form ledger");
match(migration, /INSERT OR IGNORE INTO `business_forms`[\s\S]*FROM daily_reports/, "legacy daily reports are preserved in the new center");
match(migration, /FROM inventory_movements m[\s\S]*JOIN inventory_items i/, "legacy parts movements are preserved in the new center");
match(migration, /FROM vehicle_intakes i/, "legacy intake checklists are preserved in the handover form history");
assert.doesNotMatch(migration, /DROP\s+TABLE|DELETE\s+FROM|UPDATE\s+(?:vehicles|daily_reports|finance_transactions)/i, "migration is additive"); checks += 1;

for (const type of ["daily_almanac", "parts_movement", "manager_transaction", "supplier_invoice", "purchase_contract", "vehicle_handover"]) {
  match(workerSource, new RegExp(type), `worker defines ${type}`);
  match(formsJs, new RegExp(type), `client renders ${type}`);
}

for (const title of ["سالنامه و گزارش روزانه", "گردش روزانه قطعات", "تراکنش‌های نوشته‌شده توسط مهندس", "فاکتور تأمین‌کنندگان", "قولنامه خرید و فروش", "ورود، خروج و تحویل خودرو"]) {
  match(workerSource, new RegExp(title), `server catalog includes ${title}`);
}

match(workerSource, /INSERT INTO financial_claims[\s\S]*نیازمند تطبیق/, "manager notes remain unverified claims until bank reconciliation");
match(workerSource, /allowedFormTypes\(profile, "create"\)/, "server enforces form creation permissions");
match(workerSource, /entity_type='business_form'/, "attachments are scoped to business forms");
match(formsHtml, /شش مسیر یکپارچه و قابل حسابرسی/, "form center explains the six integrated process launchers");
match(formsJs, /15\*1024\*1024/, "client enforces the attachment size boundary");
match(voiceHtml, /انتقال متن به یکی از شش فرم/, "voice can transfer its corrected text to the form center");
match(voiceJs, /parsacar_voice_form_draft/, "corrected voice text is passed without automatic registration");

function envFor(personId) {
  const prepared = [];
  const batches = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql: String(sql).replace(/\s+/g, " ").trim(), args: [],
        bind(...args) { this.args = args; return this; },
        async first() { if (this.sql.includes("FROM auth_sessions")) return { person_id: personId }; return null; },
        async run() { prepared.push(this); return { success: true, meta: { changes: 1 } }; },
        async all() { return { results: [] }; },
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) { batches.push(statements); return statements.map(() => ({ success: true })); },
  };
  return { DB, prepared, batches, ASSETS: { fetch: async () => new Response("asset") } };
}

const origin = "https://cartable.example";
function postForm(personId, body) {
  return new Request(`${origin}/api/forms`, { method: "POST", headers: { cookie: `parsacar_session=test-${personId}`, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
}

const managerEnv = envFor("pejman");
const dailyResponse = await worker.fetch(postForm("pejman", { formType: "daily_almanac", entryDate: "2026-08-09", payload: { workDone: "پیگیری ورود خودرو و کنترل مدارک" } }), managerEnv, {});
assert.equal(dailyResponse.status, 201, "manager can create a daily almanac form"); checks += 1;
assert.ok(managerEnv.batches.flat().some(s => s.sql.startsWith("INSERT INTO business_forms")), "new form is stored in business_forms"); checks += 1;
assert.ok(managerEnv.batches.flat().some(s => s.sql.startsWith("INSERT INTO daily_events")), "daily form creates one canonical daily event"); checks += 1;
assert.ok(managerEnv.batches.flat().some(s => s.sql.startsWith("INSERT INTO domain_submission_routes")), "source submission is routed to its canonical domain record"); checks += 1;

const alirezaEnv = envFor("alireza");
const forbiddenFinancial = await worker.fetch(postForm("alireza", { formType: "manager_transaction", entryDate: "2026-08-09", payload: { transactionType: "پرداخت", amountToman: 1000 } }), alirezaEnv, {});
assert.equal(forbiddenFinancial.status, 403, "operations role cannot create the engineer financial form"); checks += 1;
assert.equal(alirezaEnv.batches.length, 0, "forbidden financial form creates no database batch"); checks += 1;

console.log(`Release 18.2 structured form checks passed: ${checks}`);
