import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("G03 page is Persian RTL and exposes only the frozen G03 drill-down components", () => {
  const html = read("public/r1-g03-v1.html");
  const script = read("public/r1-g03-v1.js");
  assert.match(html, /<html lang="fa" dir="rtl"(?:\s[^>]*)?>/);
  assert.match(html, /r1-friendly-context/);
  assert.match(html, /r1-g03-v1\.js/);
  assert.match(html, /r1-g03-v1\.css/);
  for (const component of ["FIN-Q-BANK-001", "FIN-Q-ALLOC-001", "FIN-Q-PARTY-001",
    "FTR-T-OBL-001", "FTR-T-BANK-001", "FTR-T-PARTY-001", "PG-PARTY-001"]) {
    assert.match(script, new RegExp(component), component);
  }
  assert.doesNotMatch(script, /G04|PB-02|transfer/i);
});

test("G03 UI submits only server-selected sequence and explicit confirmed state revisions", () => {
  const script = read("public/r1-g03-v1.js");
  assert.match(script, /state\.data\.action\.next/);
  assert.match(script, /state\.data\.capabilities|data\.capabilities\.write/);
  assert.match(script, /expectedStateRevision = state\.data\.stateRevision/);
  assert.match(script, /confirm\(/);
  assert.match(script, /crypto\.randomUUID\(\)/);
  for (const pathName of ["payer-relationships", "erroneous-bank-facts", "reversal",
    "valid-bank-facts", "allocations", "parties"]) assert.match(script, new RegExp(pathName));
  assert.doesNotMatch(script, /actorSubjectId\s*:/);
  assert.doesNotMatch(script, /ROLE-(?:FINANCE|MANAGEMENT)/);
});

test("G03 Worker routing uses active session plus backend role and capability authorization", () => {
  const worker = read("worker/index.ts");
  const legacy = read("src/worker-v18.js");
  const api = read("src/r1-g03-third-party-reversal.js");
  assert.match(worker, /isR1G03Path/);
  assert.match(worker, /handleR1G03Api/);
  assert.match(legacy, /R1_G03_PAGE_PATHS/);
  assert.match(legacy, /currentActiveSubjectId\(request, env\.DB\)/);
  assert.match(api, /effectiveAuthorization/);
  assert.match(api, /commandReceiptInsertGuarded/);
  assert.match(api, /r1\.g03\.finance\.write/);
  assert.match(api, /R1_RESOURCE_UNAVAILABLE/);
});

test("G03 presentation keeps buyer, payer and recipient explicit and reversal visible", () => {
  const script = read("public/r1-g03-v1.js");
  for (const token of ["buyerPartyId", "payerPartyId", "recipientPartyId",
    "erroneousBankFactId", "reversalOfBankFactId", "erroneous_original", "valid",
    "originalReversalNetRial", "reasonCode", "recordedAt"]) assert.match(script, new RegExp(token));
  assert.match(script, /خریدار \/ بدهکار/);
  assert.match(script, /پرداخت‌کننده شخص ثالث/);
  assert.match(script, /صاحب حساب دریافت/);
});
