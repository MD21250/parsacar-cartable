import assert from "node:assert/strict";
import worker from "../src/worker-v18.js";

function makeEnv(personId) {
  const batches = [];
  let mutations = 0;
  return {
    get batches() { return batches; },
    get mutations() { return mutations; },
    DB: {
      prepare(sql) {
        const normalized = String(sql).replace(/\s+/g, " ").trim();
        return {
          bind(...values) {
            return {
              sql:normalized,
              values,
              async first() {
                if (normalized.includes("FROM auth_sessions")) return { person_id:personId };
                if (normalized === "SELECT id FROM finance_transactions WHERE id=?") return Number(values[0]) === 42 ? { id:42 } : null;
                if (normalized === "SELECT * FROM finance_transaction_details WHERE transaction_id=?") return { transaction_id:42, economic_purpose:null, document_status:"بدون سند" };
                throw new Error(`Unexpected first query: ${normalized}`);
              },
            };
          },
        };
      },
      async batch(statements) {
        mutations += statements.length;
        batches.push(statements.map((item) => ({ sql:item.sql, values:item.values })));
        return statements.map(() => ({ success:true, meta:{ changes:1 } }));
      },
    },
  };
}

function patch(body, personId = "zahra") {
  return new Request("https://cartable.example/api/finance/transactions/42/details", {
    method:"PATCH",
    headers:{ cookie:`parsacar_session=${personId}-test`, origin:"https://cartable.example", "content-type":"application/json; charset=utf-8" },
    body:JSON.stringify(body),
  });
}

const validPayload = {
  economicPurpose:"تسویه خدمات بدنه خودرو",
  serviceCategory:"بدنه و رنگ",
  settlementPeriod:"مرداد ۱۴۰۵",
  paymentMethod:"انتقال بانکی",
  documentStatus:"سند پیوست شد",
  supplierMessageRef:"پیام پورآذر ۱۴۰۵/۰۵/۱۰",
  sepidarAccountCode:"610101",
  sepidarPartyCode:"SUP-24",
  rawDescription:"شرح خام بدون حذف نگهداری شود",
};

let checks = 0;
const financeEnv = makeEnv("zahra");
const response = await worker.fetch(patch(validPayload), financeEnv, {});
assert.equal(response.status, 200); checks += 1;
const body = await response.json();
assert.equal(body.transactionId, 42); checks += 1;
assert.equal(body.details.economicPurpose, validPayload.economicPurpose); checks += 1;
assert.equal(financeEnv.batches.length, 1); checks += 1;
assert.match(financeEnv.batches[0][0].sql, /ON CONFLICT\(transaction_id\) DO UPDATE/); checks += 1;
assert.match(financeEnv.batches[0][1].sql, /INSERT INTO audit_logs/); checks += 1;

const forbiddenEnv = makeEnv("alireza");
const forbidden = await worker.fetch(patch(validPayload, "alireza"), forbiddenEnv, {});
assert.equal(forbidden.status, 403); checks += 1;
assert.equal(forbiddenEnv.mutations, 0, "non-finance role cannot mutate finance details"); checks += 1;

const invalidEnv = makeEnv("zahra");
const invalid = await worker.fetch(patch({ ...validPayload, economicPurpose:"" }), invalidEnv, {});
assert.equal(invalid.status, 400); checks += 1;
assert.equal(invalidEnv.mutations, 0, "missing economic purpose is rejected before mutation"); checks += 1;

console.log(`Release 18 finance detail checks passed: ${checks}`);
