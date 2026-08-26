import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("G04 page is a Persian RTL external-script workbench with responsive scoped styling", () => {
  const html = read("public/r1-g04-v1.html");
  const css = read("public/r1-g04-v1.css");
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.match(html, /r1-g04-v1\.js/);
  assert.match(html, /r1-g04-v1\.css/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.match(css, /@media\(max-width:900px\)/);
  assert.match(css, /@media\(max-width:600px\)/);
  assert.match(css, /\.r1g04-grid>\*\{min-width:0\}/);
  assert.match(css, /\.r1g04-table-wrap\{max-width:100%;overflow:auto/);
});

test("G04 UI renders the shared transfer identity, exactly two Bank Fact sides and zero P&L", () => {
  const script = read("public/r1-g04-v1.js");
  for (const token of ["immutableTransferIdentity", "sourceBankFact", "destinationBankFact",
    "vehicleCostEffectRial", "revenueEffectRial", "profitLossEffectRial", "pairId",
    "predecessorEffectId", "reconciliation"]) assert.match(script, new RegExp(token));
  assert.match(script, /اثر هزینه خودرو، درآمد و سود و زیان: صفر/);
  assert.match(script, /تاریخچه immutable اثرها/);
});

test("G04 UI uses only server-returned capabilities and explicit current revisions for commands", () => {
  const script = read("public/r1-g04-v1.js");
  assert.match(script, /workspace\.authority\.capabilities|authority\.capabilities/);
  assert.match(script, /state\.selected\.current\.revision/);
  assert.match(script, /crypto\.randomUUID\(\)/);
  assert.match(script, /window\.confirm\(/);
  assert.match(script, /AbortController/);
  for (const route of ["workspace", "corrections", "reversal", "reconciliation"]) {
    assert.match(script, new RegExp(route));
  }
  assert.doesNotMatch(script, /actorSubjectId\s*:/);
  assert.doesNotMatch(script, /ROLE-(?:FINANCE|MANAGEMENT)/);
  assert.doesNotMatch(script, /localStorage|sessionStorage|javascript:/i);
});

test("G04 is reachable from Finance and Management while Worker authorization remains server-side", () => {
  const finance = read("public/finance-v18.html");
  const management = read("public/manager-v18.html");
  const legacy = read("src/worker-v18.js");
  const worker = read("worker/index.ts");
  const api = read("src/r1-g04-internal-transfer.js");
  assert.match(finance, /href="\/r1-g04-v1\.html"/);
  assert.match(management, /href="\/r1-g04-v1\.html"/);
  assert.match(legacy, /R1_G04_PAGE_PATHS/);
  assert.match(legacy, /currentActiveSubjectId\(request, env\.DB\)/);
  assert.match(worker, /isR1G04Path/);
  assert.match(worker, /handleR1G04Api/);
  assert.match(api, /effectiveAuthorization/);
  assert.match(api, /commandReceiptTransferGuarded/);
  assert.match(api, /r1\.g04\.transfer\.reconcile/);
  assert.match(api, /R1_RESOURCE_UNAVAILABLE/);
});
