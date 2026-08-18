import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker-v18.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "drizzle");

function replaySchema(db) {
  db.exec("PRAGMA foreign_keys=ON;");
  for (const file of fs.readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), "utf8"));
  }
}

class D1Statement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new D1Statement(this.db, this.sql, args); }
  _statement() { return this.db.prepare(this.sql); }
  async first(column) {
    const row = this._statement().get(...this.args);
    if (column) return row == null ? null : row[column];
    return row ?? null;
  }
  async all() { return { results: this._statement().all(...this.args) }; }
  async run() {
    const result = this._statement().run(...this.args);
    return { success: true, meta: { changes: Number(result.changes || 0), last_row_id: Number(result.lastInsertRowid || 0) } };
  }
}

class D1Database {
  constructor(db) { this.db = db; }
  prepare(sql) { return new D1Statement(this.db, sql); }
  async batch(statements) {
    this.db.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function sessionHash(token) {
  return createHash("sha256").update(token).digest("base64url");
}

function seedIdentity(db, id, fullName, role, accessLevel, token) {
  db.prepare(`INSERT INTO people (id,full_name,role,access_level,active)
    VALUES (?,?,?,?,1)
    ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name,role=excluded.role,access_level=excluded.access_level,active=1`).run(id, fullName, role, accessLevel);
  db.prepare(`INSERT INTO auth_sessions (token_hash,person_id,expires_at)
    VALUES (?,?,?)
    ON CONFLICT(token_hash) DO UPDATE SET person_id=excluded.person_id,expires_at=excluded.expires_at`).run(sessionHash(token), id, "2099-01-01 00:00:00");
}

async function callApi(env, token, method, pathname, body) {
  const headers = new Headers({ origin: "https://parsacar.test", cookie: `parsacar_session=${token}` });
  let requestBody;
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    requestBody = JSON.stringify(body);
  }
  const waits = [];
  const response = await worker.fetch(new Request(`https://parsacar.test${pathname}`, { method, headers, body: requestBody }), env, {
    waitUntil(promise) { waits.push(Promise.resolve(promise)); },
  });
  await Promise.all(waits);
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
  return { status: response.status, payload };
}

function assertCreated(result, label) {
  assert.equal(result.status, 201, `${label}: ${JSON.stringify(result.payload)}`);
  return result.payload;
}

function insertBankFixture(db, { vehicleId, type, amountRial, sourceAccount, destinationAccount, trackingRef, counterparty }) {
  return Number(db.prepare(`INSERT INTO finance_transactions
    (transaction_type,amount_rial,vehicle_id,counterparty,source_account,destination_account,occurred_at,tracking_ref,bank_status,source_type,confidence,review_status,description,created_by,updated_by)
    VALUES (?,?,?,?,?,?,?,?,'نیازمند تطبیق','صورت‌حساب بانکی','قطعی','نیازمند بررسی','ردیف مصنوعی کنترل مسیر API','پژمان آقمیان','پژمان آقمیان')
    RETURNING id`).get(type, amountRial, vehicleId, counterparty, sourceAccount, destinationAccount, "2026-08-14", trackingRef).id);
}

test("five disposable vehicles persist canonical Worker/API effects through handover and bank reconciliation", async () => {
  const raw = new DatabaseSync(":memory:");
  replaySchema(raw);
  const db = new D1Database(raw);

  const managerToken = "phase3-manager-token";
  const alirezaToken = "phase3-alireza-token";
  seedIdentity(raw, "pejman", "پژمان آقمیان", "مدیر مجموعه", "full", managerToken);
  seedIdentity(raw, "zahra", "زهرا نوعی", "کنترل و گزارش مالی", "finance", "phase3-zahra-token");
  seedIdentity(raw, "alireza", "علیرضا محمودی", "مسئول فروش و عملیات", "operations_no_finance", alirezaToken);

  const env = { DB: db, BUCKET: { async put() {}, async get() { return null; } } };

  for (let index = 1; index <= 5; index += 1) {
    const vehicleId = `E2E-API-${index}`;
    const seller = `فروشنده آزمایشی ${index}`;
    const buyer = `خریدار آزمایشی ${index}`;
    const part = `قطعه آزمایشی ${index}`;
    const purchaseToman = 100_000_000 + (index * 1_000_000);
    const saleToman = purchaseToman + 20_000_000;
    const invoiceToman = 5_000_000;

    const vehicle = assertCreated(await callApi(env, managerToken, "POST", "/api/vehicles", {
      id: vehicleId, name: `خودروی آزمایشی API ${index}`, plate: `TEST-${index}-IR`, modelYear: 1405, color: "آزمایشی",
    }), `vehicle ${index}`);
    assert.equal(vehicle.vehicle.id, vehicleId);

    const buy = assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "purchase_contract", entryDate: "2026-08-14", vehicleId,
      payload: { contractKind: "خرید خودرو", counterparty: seller, totalPriceToman: purchaseToman, depositToman: 10_000_000, paymentPlan: "تسویه طبق بانک", obligations: "کنترل مدارک و دیون", deliveryStatus: "تحویل کامل" },
    }), `purchase ${index}`).form;

    assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "vehicle_handover", entryDate: "2026-08-14", vehicleId,
      payload: { direction: "ورود خودرو", counterparty: seller, location: "داخل مجموعه", odometer: 1000 + index, fuelLevel: "نصف", registrationDocument: true, vehicleCard: true, insuranceDocument: true, jack: true, spareTire: true, bodyCondition: "ورود کنترل‌شده آزمایشی" },
    }), `intake ${index}`);

    const dailySource = randomUUID();
    assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: dailySource, formType: "daily_almanac", entryDate: "2026-08-14", vehicleId,
      payload: { dayStatus: "روز کاری", activityType: "تعمیر و آماده‌سازی", performedBy: "پژمان آقمیان", costStatus: "نیازمند فاکتور", paymentStatus: "بدون پرداخت", returnStatus: "موضوع بازگشت ندارد", workDone: "بازدید و آماده‌سازی اولیه", problems: "کنترل قطعه و فاکتور", nextAction: `پیگیری آماده‌سازی ${vehicleId}`, followUpAt: "2026-08-15" },
    }), `yearbook ${index}`);
    const duplicate = await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: dailySource, formType: "daily_almanac", entryDate: "2026-08-14", vehicleId,
      payload: { dayStatus: "روز کاری", activityType: "تعمیر و آماده‌سازی", workDone: "این تکرار نباید رویداد دوم بسازد" },
    });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.payload.duplicatePrevented, true);

    assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "parts_movement", entryDate: "2026-08-14", vehicleId,
      payload: { itemName: part, movementType: "ورود انبار", quantity: 2, unit: "عدد", sourceOrDestination: `تأمین‌کننده ${index}`, note: "ورود آزمایشی" },
    }), `part in ${index}`);
    assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "parts_movement", entryDate: "2026-08-14", vehicleId,
      payload: { itemName: part, movementType: "خروج برای نصب", quantity: 1, unit: "عدد", sourceOrDestination: vehicleId, note: "مصرف روی خودرو" },
    }), `part out ${index}`);

    const invoice = assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "supplier_invoice", entryDate: "2026-08-14", vehicleId,
      payload: { supplierName: `تأمین‌کننده ${index}`, invoiceNumber: `INV-${index}`, lineItems: `خدمت آزمایشی | 1 | ${invoiceToman}`, subtotalToman: invoiceToman, vatToman: 0, discountToman: 0, amountToman: invoiceToman, paymentStatus: "پرداخت‌نشده", allocationScope: "خودرو انتخاب‌شده", description: "فاکتور آزمایشی مسیر واقعی" },
    }), `invoice ${index}`).form;

    assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "manager_transaction", entryDate: "2026-08-14", vehicleId,
      payload: { transactionType: "پرداخت", amountToman: invoiceToman, counterparty: `تأمین‌کننده ${index}`, sourceAccount: "IR-TEST-MAIN", trackingRef: `NOTE-${index}`, description: "یادداشت مدیر؛ باید claim بماند تا بانک تأیید شود" },
    }), `financial claim ${index}`);

    const sale = assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "purchase_contract", entryDate: "2026-08-14", vehicleId,
      payload: { contractKind: "فروش خودرو", counterparty: buyer, totalPriceToman: saleToman, depositToman: 20_000_000, paymentPlan: "وصول طبق بانک", obligations: "تعویض پلاک و تحویل", deliveryStatus: "تعویض پلاک باز" },
    }), `sale ${index}`).form;

    assertCreated(await callApi(env, managerToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "vehicle_handover", entryDate: "2026-08-14", vehicleId,
      payload: { direction: "تحویل به مشتری", counterparty: buyer, location: `تحویل مشتری ${index}`, odometer: 2000 + index, fuelLevel: "نصف", registrationDocument: true, vehicleCard: true, insuranceDocument: true, saleContract: true, jack: true, spareTire: true, bodyCondition: "تحویل آزمایشی کنترل‌شده" },
    }), `customer handover ${index}`);

    const openSaleObligationIds = raw.prepare("SELECT id FROM deal_obligations WHERE deal_id=? AND status NOT IN ('تکمیل‌شده','لغوشده') ORDER BY id").all(sale.domainRecordId).map((row) => String(row.id));
    if (index === 1) {
      const prematureArchive = await callApi(env, managerToken, "POST", `/api/vehicles/${vehicleId}/archive`, { plateTransferStatus: "انجام‌شده", resolvedDealObligationIds: openSaleObligationIds, closureNote: "نباید قبل از وصول بانکی بسته شود" });
      assert.equal(prematureArchive.status, 409);
      assert.equal(raw.prepare("SELECT sold FROM vehicles WHERE id=?").get(vehicleId).sold, 0);
      assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM deal_obligations WHERE deal_id=? AND status='باز'").get(sale.domainRecordId).c, openSaleObligationIds.length);
    }

    const directLegacyClose = await callApi(env, managerToken, "POST", "/api/sales-operations", { vehicleId, buyerName: buyer, status: "بسته‌شده", plateTransferStatus: "انجام‌شده", deliveryStatus: "تحویل‌شده" });
    assert.equal(directLegacyClose.status, 409);

    const bankRows = [
      [insertBankFixture(raw, { vehicleId, type: "پرداخت", amountRial: purchaseToman * 10, sourceAccount: "IR-TEST-MAIN", destinationAccount: `SELLER-${index}`, trackingRef: `BANK-BUY-${index}`, counterparty: seller }), "vehicle_deal", buy.domainRecordId, purchaseToman * 10],
      [insertBankFixture(raw, { vehicleId, type: "پرداخت", amountRial: invoiceToman * 10, sourceAccount: "IR-TEST-MAIN", destinationAccount: `SUPPLIER-${index}`, trackingRef: `BANK-INV-${index}`, counterparty: `تأمین‌کننده ${index}` }), "supplier_invoice", invoice.domainRecordId, invoiceToman * 10],
      [insertBankFixture(raw, { vehicleId, type: "دریافت", amountRial: saleToman * 10, sourceAccount: `BUYER-${index}`, destinationAccount: "IR-TEST-MAIN", trackingRef: `BANK-SALE-${index}`, counterparty: buyer }), "vehicle_deal", sale.domainRecordId, saleToman * 10],
    ];

    for (const [transactionId, sourceEntityType, sourceEntityId, amount] of bankRows) {
      const confirmed = await callApi(env, managerToken, "PATCH", `/api/finance/transactions/${transactionId}`, { bankStatus: "قطعی طبق بانک", reviewStatus: "تأییدشده" });
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.payload));
      assert.equal(confirmed.payload.transaction.bank_status, "قطعی طبق بانک");
      const reconciled = assertCreated(await callApi(env, managerToken, "POST", "/api/finance/reconciliations", { transactionId, sourceEntityType, sourceEntityId, appliedAmountRial: amount, reason: "تطبیق آزمایشی مسیر API" }), `reconciliation ${index}`);
      assert.equal(reconciled.reconciliation.matchState, "تأییدشده");
    }

    const archive = assertCreated(await callApi(env, managerToken, "POST", `/api/vehicles/${vehicleId}/archive`, {
      plateTransferStatus: "انجام‌شده",
      resolvedDealObligationIds: openSaleObligationIds,
      closureNote: "وصول، تحویل و تعویض پلاک در سناریوی مصنوعی کنترل شد",
    }), `archive ${index}`);
    assert.equal(archive.vehicle.lifecycle_stage, "بایگانی");
    assert.equal(Number(archive.vehicle.sold), 1);

    const archiveRetry = await callApi(env, managerToken, "POST", `/api/vehicles/${vehicleId}/archive`, {
      plateTransferStatus: "انجام‌شده", resolvedDealObligationIds: openSaleObligationIds, closureNote: "تکرار"
    });
    assert.equal(archiveRetry.status, 200);
    assert.equal(archiveRetry.payload.duplicatePrevented, true);

    const dossier = await callApi(env, managerToken, "GET", `/api/vehicles/${vehicleId}/dossier`);
    assert.equal(dossier.status, 200, JSON.stringify(dossier.payload));
    assert.equal(dossier.payload.vehicle.lifecycle_stage, "بایگانی");
    assert.equal(dossier.payload.vehicle.status, "فروخته و چرخه بسته‌شده");
    assert.equal(Number(dossier.payload.vehicle.sold), 1);
    assert.equal(dossier.payload.finance.transactions.length, 3);

    const forbiddenArchive = await callApi(env, alirezaToken, "POST", `/api/vehicles/${vehicleId}/archive`, { plateTransferStatus: "انجام‌شده" });
    assert.equal(forbiddenArchive.status, 403);

    const alirezaDossier = await callApi(env, alirezaToken, "GET", `/api/vehicles/${vehicleId}/dossier`);
    assert.equal(alirezaDossier.status, 200, JSON.stringify(alirezaDossier.payload));
    assert.equal(alirezaDossier.payload.finance, null);
    const forbiddenFinanceForm = await callApi(env, alirezaToken, "POST", "/api/forms", {
      sourceSubmissionId: randomUUID(), formType: "manager_transaction", entryDate: "2026-08-14", vehicleId,
      payload: { transactionType: "پرداخت", amountToman: 1_000_000 },
    });
    assert.equal(forbiddenFinanceForm.status, 403);
  }

  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM vehicles WHERE id LIKE 'E2E-API-%'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM vehicle_cycle_closures_v21 WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM vehicles WHERE id LIKE 'E2E-API-%' AND sold=1 AND lifecycle_stage='بایگانی'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM daily_events WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM tasks WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM inventory_movements WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 10);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM supplier_invoices WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM vehicle_deals WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 10);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM financial_claims WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM finance_transactions WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 15);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM bank_transaction_fingerprints f JOIN finance_transactions t ON t.id=f.finance_transaction_id WHERE t.vehicle_id LIKE 'E2E-API-%'").get().c, 15);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM financial_reconciliation_links l JOIN finance_transactions t ON t.id=l.finance_transaction_id WHERE t.vehicle_id LIKE 'E2E-API-%' AND l.match_state<>'لغوشده'").get().c, 15);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM business_forms WHERE vehicle_id LIKE 'E2E-API-%'").get().c, 45);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM domain_submission_routes r JOIN business_forms b ON b.id=r.source_submission_id WHERE b.vehicle_id LIKE 'E2E-API-%'").get().c, 45);
  assert.equal(raw.prepare("PRAGMA foreign_key_check").all().length, 0);
});
