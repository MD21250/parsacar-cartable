import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const html = fs.readFileSync(path.join(root, "public", "r1-g02-v1.html"), "utf8");
const client = fs.readFileSync(path.join(root, "public", "r1-g02-v1.js"), "utf8");
const styles = fs.readFileSync(path.join(root, "public", "r1-g02-v1.css"), "utf8");
const worker = fs.readFileSync(path.join(root, "worker", "index.ts"), "utf8");
const legacyRouter = fs.readFileSync(path.join(root, "src", "worker-v18.js"), "utf8");
const headers = fs.readFileSync(path.join(root, "public", "_headers"), "utf8");
const friendlyContext = fs.readFileSync(path.join(root, "public", "r1-friendly-context.js"), "utf8");

test("G02 shell is a minimal authenticated Persian RTL surface", () => {
  assert.match(html, /<html lang="fa" dir="rtl"(?:\s[^>]*)?>/);
  assert.match(html, /r1-friendly-context/);
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /<script type="module" src="\/r1-g02-v1\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/r1-g02-v1\.css">/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /FIN-Q-COST-001|FTR-T-INV-001|FTR-T-COST-001|CLOSE-G-GATE-001/,
    "protected component identities are rendered only after server authority resolves");
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /noindex,nofollow,noarchive/);
  assert.match(styles, /\.r1g05-grid--metrics\s*\{/);
  assert.match(styles, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(styles, /@media \(max-width: 480px\)/);
  assert.match(styles, /grid-template-columns: 1fr/);
});

test("G02 client renders the frozen capability flow and fail-closed states without client-side authority", () => {
  for (const component of ["FIN-Q-COST-001", "FTR-T-INV-001", "FTR-T-COST-001", "CLOSE-G-GATE-001"]) {
    assert.match(client, new RegExp(component));
  }
  for (const state of ["loading", "empty", "error", "stale", "partial", "forbidden"]) {
    assert.match(client, new RegExp(`(?:data-state|statePanel).*${state}|${state}.*(?:data-state|statePanel)`, "s"));
  }
  assert.match(client, /state\.authority\.capabilities\.financeRead \? financialView\(state\.data\) : operationsView\(state\.data\)/);
  assert.match(client, /state\.authority\.capabilities\.financeWrite \? renderFinanceForms\(lots\) : ""/);
  assert.match(client, /if \(capabilities\.receive\)/);
  assert.match(client, /if \(capabilities\.install\)/);
  assert.match(client, /if \(capabilities\.return\)/);
  assert.doesNotMatch(client, /ROLE-(?:OPERATIONS|FINANCE|MANAGEMENT)/,
    "the UI consumes server capabilities rather than rebuilding the role matrix");
  assert.match(client, /اطلاعات مالی فقط در فضای مجاز مالی نمایش داده می‌شود/);
  assert.match(client, /freshnessState === "STALE"/);
  assert.doesNotMatch(client, /Date\.now|300000|5 \* 60/,
    "freshness is declared by the canonical server snapshot, not guessed by the browser clock");
  assert.match(client, /AbortController/);
  assert.match(client, /credentials: "same-origin"/);
  assert.match(client, /cache: "no-store"/);
  assert.match(client, /window\.confirm\(/, "each mutation requires a final user review");
  assert.match(client, /\/api\/r1\/g05\/events\/\$\{encodeURIComponent\(eventId\)\}\/attachments/);
  assert.match(client, /"x-authorization-class": "financial"/);
  assert.match(client, /awaitingEvent = unvalued\.filter\(\(lot\) => !lot\.valuationEventId\)/);
  assert.match(client, /awaitingValuation = unvalued\.filter\(\(lot\) => lot\.valuationEventId\)/);
  assert.match(client, /data-event-id=/);
  assert.match(client, /await load\(\);\s*return showMessage\("success", `رویداد مالی ساخته شد و برای ادامه آماده است:/s);
  assert.match(client, /sumKnown\(/, "unknown finance values are not coerced into a reassuring zero");
  assert.match(client, /function inventoryEffect\(value\)/);
  assert.match(client, /\+\$\{number\(effect\)\} · افزایش موجودی/);
  assert.match(client, /−\$\{number\(Math\.abs\(effect\)\)\} · کاهش موجودی/);
  assert.match(client, /row\.sourceReference \|\| "ثبت نشده"/);
  assert.match(client, /lots\.filter\(\(lot\) => lot\.onHandQuantity > 0\)\.map\(lotOption\)/,
    "a reconciled positive-balance lot remains selectable for installation");
  assert.match(client, /data-received-on=/);
  assert.match(client, /occurredOn < receivedOn/,
    "the browser rejects a pre-receipt installation before final confirmation");
  assert.match(client, /data-form-message aria-live="polite"/);
  assert.match(client, /showFormMessage\(form, "error", error\.message/,
    "a failed install stays in place and renders its server error beside the form");
  assert.doesNotMatch(client, /localStorage|sessionStorage|javascript:/i);
  assert.match(client, /crypto\.subtle\.digest\("SHA-256"/,
    "the Operations idempotency key survives refresh as a deterministic digest without browser persistence");
  assert.match(client, /JSON\.stringify\(\{ cycleId, kind, data \}\)/);
  assert.doesNotMatch(client, /actorId|performerSubjectId|assigneeSubjectId|authorityRole|roleName/,
    "the client cannot nominate its own actor, assignee, or authority");
  assert.doesNotMatch(client, /\b(pejman|mobin|alireza|zahra|amir|dariush|abolfazl|yousef|moslem)\b/i);
  assert.match(client, /data-label=/, "tables carry mobile card labels");
  assert.match(client, /dir="ltr"/, "machine identities remain isolated LTR");
  assert.match(client, /fa-IR-u-ca-persian/);
  assert.match(client, /timeZone: "Asia\/Tehran"/);
  assert.match(client, /function openDatePicker\(input\)/);

  const operationsView = client.slice(
    client.indexOf("function operationsView"),
    client.indexOf("function renderOperationsForms"),
  );
  assert.doesNotMatch(operationsView, /money\(|AmountRial|financialSpine|partyBalance/i,
    "the Operations view does not render financial facts");
});

test("G02 routes use the authenticated canonical Worker boundary and protected page router", () => {
  assert.match(worker, /handleR1G02Api, isR1G02Path/);
  assert.match(worker, /isR1G02Path\(url\.pathname\)/);
  assert.match(worker, /await handleR1G02Api\(request, env, profile\)/);
  assert.match(legacyRouter, /const R1_G02_PAGE_PATHS = new Set/);
  assert.match(legacyRouter, /currentActiveSubjectId\(request, env\.DB\)/);
  assert.match(legacyRouter, /assetResponse\(request, env, "\/r1-g02-v1\.html", true\)/);
  assert.match(headers, /\/r1-g02-v1\.html\s+Cache-Control: no-cache, no-store, must-revalidate/s);
  assert.match(headers, /\/r1-g02-v1\.js\s+Cache-Control: public, max-age=300, must-revalidate/s);
  assert.match(friendlyContext, /page === "\/r1-g02-v1"/);
  assert.match(friendlyContext, /fetch\("\/api\/p0\/workspace"/);
  assert.match(friendlyContext, /cycle\.cycleKey === value/);
  assert.match(friendlyContext, /vehicleId: vehicle\.vehicleKey/,
    "the pilot Operations workspace bridges its server-scoped vehicle and cycle into G02 without local state");
});
