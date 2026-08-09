import assert from "node:assert/strict";
import worker from "../src/worker-v18.js";

const origin = "https://cartable.example";

function makeEnv(personId) {
  let mutationPrepared = false;
  return {
    get mutationPrepared() { return mutationPrepared; },
    ASSETS: { fetch: async () => new Response("asset") },
    DB: {
      prepare(sql) {
        const normalized = String(sql).replace(/\s+/g, " ").trim();
        if (/^(INSERT|UPDATE|DELETE)\b/i.test(normalized)) mutationPrepared = true;
        return {
          bind(...args) {
            return {
              async first() {
                if (normalized.includes("FROM auth_sessions")) return { person_id: personId };
                if (normalized === "SELECT id FROM vehicles WHERE id=?") return { id: args[0] };
                if (normalized.includes("SELECT id FROM vehicles WHERE id=? AND (") && normalized.includes("current_responsible")) return null;
                if (normalized === "SELECT * FROM work_orders WHERE id=?") return {
                  id: Number(args[0]),
                  vehicle_id: "vehicle-assigned",
                  contractor: "امیر ذوالفقاری",
                  delivered_by: "امیر ذوالفقاری",
                  status: "در حال انجام",
                };
                throw new Error(`Unexpected D1 first(): ${normalized}`);
              },
              async run() { throw new Error(`Mutation must not run: ${normalized}`); },
              async all() { throw new Error(`Unexpected D1 all(): ${normalized}`); },
            };
          },
        };
      },
    },
  };
}

function post(path, body, personId) {
  return new Request(origin + path, {
    method: "POST",
    headers: {
      cookie: `parsacar_session=test-${personId}`,
      origin,
      "content-type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  });
}

function patch(path, body, personId) {
  return new Request(origin + path, {
    method: "PATCH",
    headers: {
      cookie: `parsacar_session=test-${personId}`,
      origin,
      "content-type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  });
}

const unrelatedReportEnv = makeEnv("amir");
const unrelatedReport = await worker.fetch(post("/api/reports", {
  vehicleId: "vehicle-unrelated",
  rawText: "گزارش آزمایشی که نباید ثبت شود",
  reportDate: "2026-08-08",
}, "amir"), unrelatedReportEnv, {});
assert.equal(unrelatedReport.status, 403, "employee cannot report against an unrelated vehicle");
assert.equal(unrelatedReportEnv.mutationPrepared, false, "unrelated report is rejected before any mutation");

const bankContactEnv = makeEnv("alireza");
const bankContact = await worker.fetch(post("/api/contacts", {
  displayName: "حساب آزمایشی",
  entityGroup: "صاحب حساب یا شبا",
}, "alireza"), bankContactEnv, {});
assert.equal(bankContact.status, 403, "non-financial operations user cannot create a bank-account contact");
assert.equal(bankContactEnv.mutationPrepared, false, "bank contact is rejected before any mutation");

const cancelWorkEnv = makeEnv("amir");
const cancelWork = await worker.fetch(patch("/api/operations/work-orders/42", {
  status: "لغوشده",
  note: "درخواست آزمایشی که نباید ثبت شود",
}, "amir"), cancelWorkEnv, {});
assert.equal(cancelWork.status, 403, "employee cannot cancel an assigned work order by direct API call");
assert.equal(cancelWorkEnv.mutationPrepared, false, "forbidden work-order status is rejected before any mutation");

const missingOriginEnv = makeEnv("pejman");
const missingOrigin = await worker.fetch(new Request(`${origin}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ username:"pejman", password:"never-evaluated" }),
}), missingOriginEnv, {});
assert.equal(missingOrigin.status, 403, "state-changing request without Origin or same-origin Referer is rejected");
assert.equal(missingOriginEnv.mutationPrepared, false, "missing-origin request is rejected before authentication mutation");

console.log("Release 18 API hardening checks passed: 8");
