import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker-v18.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [migration, workerSource, formsSource] = await Promise.all([
  readFile(path.join(root, "drizzle", "0021_domain_event_core.sql"), "utf8"),
  readFile(path.join(root, "src", "worker-v18.js"), "utf8"),
  readFile(path.join(root, "public", "forms-v18.js"), "utf8"),
]);

let checks = 0;
const match = (source, pattern, label) => { assert.match(source, pattern, label); checks += 1; };

for (const table of [
  "domain_records", "domain_submission_routes", "daily_events", "inventory_movement_sources",
  "financial_claims", "supplier_invoices", "supplier_invoice_lines", "vehicle_deals",
  "deal_payment_schedules", "deal_checks", "deal_obligations", "vehicle_movement_snapshots",
]) match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS \\\`${table}\\\``), `migration creates ${table}`);

assert.doesNotMatch(migration, /DROP\s+TABLE|DELETE\s+FROM|ALTER\s+TABLE|UPDATE\s+(?:vehicles|business_forms)/i, "migration is additive and retry-safe"); checks += 1;
match(migration, /legacy_review','نیازمند بازبینی'/, "existing generic forms enter controlled review");
match(workerSource, /INSERT INTO daily_events/, "daily form routes to daily_events");
match(workerSource, /INSERT INTO inventory_movements/, "parts form routes to inventory_movements");
match(workerSource, /INSERT INTO financial_claims/, "manager note routes to a claim rather than a bank transaction");
match(workerSource, /INSERT INTO supplier_invoices/, "supplier form routes to invoices");
match(workerSource, /INSERT INTO vehicle_deals/, "contract form routes to vehicle deals");
match(workerSource, /INSERT INTO vehicle_movements/, "handover form routes to vehicle movements");
assert.doesNotMatch(workerSource.slice(workerSource.indexOf('if (formType === "manager_transaction")'), workerSource.indexOf('if (formType === "supplier_invoice")')), /INSERT INTO finance_transactions/, "manager note never creates a confirmed finance transaction"); checks += 1;
match(formsSource, /sourceSubmissionId:state\.currentSubmissionId/, "client reuses an idempotency key on retry");
match(workerSource, /duplicatePrevented: true/, "server returns an existing submission instead of duplicating it");

function envFor(personId) {
  const batches = [];
  const DB = {
    prepare(sql) {
      const statement = {
        sql: String(sql).replace(/\s+/g, " ").trim(), args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (this.sql.includes("FROM auth_sessions")) return { person_id: personId };
          if (this.sql.includes("FROM vehicles WHERE id")) return { id:"VEH-TEST", current_location:"داخل مجموعه" };
          return null;
        },
        async run() { return { success: true, meta: { changes: 1 } }; },
        async all() { return { results: [] }; },
      };
      return statement;
    },
    async batch(statements) { batches.push(statements); return statements.map(() => ({ success: true })); },
  };
  return { DB, batches, ASSETS: { fetch: async () => new Response("asset") } };
}

const origin = "https://cartable.example";
async function create(personId, body) {
  const env = envFor(personId);
  const request = new Request(`${origin}/api/forms`, {
    method: "POST",
    headers: { cookie: `parsacar_session=test-${personId}`, origin, "content-type": "application/json" },
    body: JSON.stringify({ entryDate: "1405-05-21", sourceSubmissionId: crypto.randomUUID(), ...body }),
  });
  const response = await worker.fetch(request, env, {});
  return { response, statements: env.batches.flat() };
}

const cases = [
  ["pejman", { formType: "daily_almanac", payload: { workDone: "کنترل خودرو", nextAction: "پیگیری مدارک" } }, "INSERT INTO daily_events"],
  ["pejman", { formType: "parts_movement", payload: { itemName: "فیلتر آزمایشی", movementType: "ورود انبار", quantity: 2, unit: "عدد" } }, "INSERT INTO inventory_movements"],
  ["pejman", { formType: "manager_transaction", payload: { transactionType: "پرداخت", amountToman: 1000 } }, "INSERT INTO financial_claims"],
  ["zahra", { formType: "supplier_invoice", payload: { supplierName: "تأمین‌کننده آزمایشی", amountToman: 2000 } }, "INSERT INTO supplier_invoices"],
  ["pejman", { formType: "purchase_contract", vehicleId: "VEH-TEST", payload: { contractKind: "خرید خودرو", counterparty: "طرف آزمایشی", totalPriceToman: 3000 } }, "INSERT INTO vehicle_deals"],
];

for (const [personId, body, expectedSql] of cases) {
  const { response, statements } = await create(personId, body);
  assert.equal(response.status, 201, `${body.formType} is accepted`); checks += 1;
  assert.ok(statements.some((statement) => statement.sql.startsWith(expectedSql)), `${body.formType} creates its domain record`); checks += 1;
  assert.ok(statements.some((statement) => statement.sql.startsWith("INSERT INTO domain_submission_routes")), `${body.formType} has one source route`); checks += 1;
}

console.log(`Release 22 domain event routing checks passed: ${checks}`);
