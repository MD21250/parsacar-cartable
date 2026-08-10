import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(root, file), "utf8");
const [migration, worker, financeHtml, financeJs, managerHtml, managerJs, managerCss, appCss, appJs, favicon] = await Promise.all([
  read("drizzle/0020_finance_inquiries.sql"), read("src/worker-v18.js"),
  read("public/finance-v18.html"), read("public/finance-v18.js"), read("public/manager-v18.html"), read("public/manager-v18.js"), read("public/manager-v18.css"),
  read("public/app-v18.css"), read("public/app-v18.js"), read("public/favicon.svg"),
]);

assert.match(migration, /CREATE TABLE IF NOT EXISTS `finance_inquiries`/, "independent inquiry ledger is additive");
assert.match(migration, /`vehicle_id` text/, "vehicle reference remains optional");
assert.match(migration, /`transaction_id` integer/, "transaction reference remains optional");
assert.doesNotMatch(migration, /\b(?:DROP|TRUNCATE)\b|DELETE\s+FROM/i, "migration cannot remove production data");

assert.match(worker, /FINANCE_INQUIRY_RECIPIENTS = new Set\(\["pejman",\s*"mobin"\]\)/, "responses are limited to approved managers");
assert.match(worker, /\/api\/finance\/inquiries/, "independent inquiry create and thread APIs exist");
assert.match(worker, /finance-inquiries\/\$\{inquiryId\}/, "inquiry evidence is isolated in R2");
assert.match(worker, /financeInquiryAccessRow/, "every thread and file read checks access");
assert.match(worker, /ابهام مالی جدید/, "submitting a question generates a notification");
assert.match(worker, /\/api\/management\/employee-performance/, "manager-only performance API exists");
assert.match(worker, /if \(!profile\.isManager\).*403/s, "performance API enforces manager access");
assert.match(worker, /minimumAssignedTasks:\s*3/, "performance scores require a minimum evidence sample");
assert.match(managerHtml, /سنجش عملکرد کارکنان/, "manager dashboard exposes performance evidence");
assert.match(managerJs, /renderPerformance/, "manager dashboard renders employee indicators");
assert.match(managerCss, /\.performance-grid/, "performance cards have responsive styling");
assert.match(worker, /entity_type='vehicle'/, "vehicle dossier history is restricted to vehicle audit events");

const structuredFormsHandler = worker.slice(
  worker.indexOf("async function handleStructuredForms"),
  worker.indexOf("async function financeInquiryAccessRow"),
);
assert.ok(structuredFormsHandler.length > 0, "structured forms handler is present");
assert.doesNotMatch(structuredFormsHandler, /\binquiries\.results\b/, "forms bootstrap cannot reference finance inquiry query state");

assert.match(financeHtml, /فضای امن برای اطلاعات ناقص/, "finance UI explains data isolation");
assert.match(financeHtml, /ثبت پرسش مستقل/, "Zahra can ask without an existing ledger row");
assert.match(financeJs, /renderInquiries/, "independent questions render as their own cases");
assert.match(financeJs, /inquiry-files/, "evidence files use the protected endpoint");
assert.match(financeJs, /data-inquiry-reply/, "each case keeps a conversation thread");

for (const source of [financeJs, managerJs]) {
  assert.match(source, /dossier-tabbar/, "authorized vehicle dossiers expose structured tabs");
  assert.match(source, /data-dossier-pane="history"/, "vehicle dossier includes its audit history");
}
assert.match(appJs, /ParsacarDossier/, "shared dossier tabs are activated without navigation reload");
assert.match(appCss, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important.*dossier-facts/s, "mobile dossier tabs wrap instead of scrolling sideways");
assert.match(appCss, /Release 21 visual system/, "warmer high-contrast visual system is installed");
assert.match(favicon, /#ff7a35|#e74b14/, "favicon uses Parsacar orange instead of the default blue squares");
assert.doesNotMatch(favicon, /#0C79D8|#2E9EFF/, "old default blue icon is gone");

console.log("Release 21 finance inquiry, visual redesign, dossier, and icon checks passed");
