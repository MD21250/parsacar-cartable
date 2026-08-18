import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const worker = await readFile(new URL("../src/worker-v18.js", import.meta.url), "utf8");
const legacy = await readFile(new URL("../src/legacy-core.js", import.meta.url), "utf8");
const eventMigration = await readFile(new URL("../drizzle/0021_domain_event_core.sql", import.meta.url), "utf8");
const integrityMigration = await readFile(new URL("../drizzle/0025_operational_integrity.sql", import.meta.url), "utf8");
const audit = await readFile(new URL("../docs/issue-94-party-event-money-time-slice-1.md", import.meta.url), "utf8");

test("structured form writer keeps source, event route, and audit in one batch", () => {
  const start = worker.indexOf('if (url.pathname === "/api/forms" && request.method === "POST")');
  const batch = worker.indexOf("await env.DB.batch(statements)", start);
  const end = batch < 0 ? -1 : batch + "await env.DB.batch(statements)".length;
  assert.ok(start >= 0 && end > start, "structured form POST handler must remain discoverable");
  const handler = worker.slice(start, end);

  for (const required of [
    "INSERT INTO business_forms",
    "INSERT INTO domain_records",
    "INSERT INTO domain_submission_routes",
    '"business_form"',
    '"domain_record"',
    "await env.DB.batch(statements)",
  ]) assert.ok(handler.includes(required), `missing structured-form contract marker: ${required}`);
});

test("structured form source id supplies replay protection", () => {
  assert.match(worker, /validSourceSubmissionId\(requestedSourceId\)/);
  assert.match(worker, /duplicatePrevented:\s*true/);
  assert.match(eventMigration, /source_submission_id[^\n]+PRIMARY KEY/);
  assert.match(eventMigration, /domain_record_id[^\n]+UNIQUE/);
});

test("current event envelope separates business occurrence from recording time", () => {
  assert.match(eventMigration, /`occurred_on` text NOT NULL/);
  assert.match(eventMigration, /`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL/);
  assert.match(worker, /INSERT INTO domain_records \(id,domain_type,status,vehicle_id,created_by_user_id,created_by,occurred_on\)/);
});

test("current structured money writes name Rial and preserve claim-vs-bank distinction", () => {
  for (const column of ["amount_rial", "total_amount_rial", "deposit_rial", "commission_rial"]) {
    assert.ok(eventMigration.includes(column), `missing explicit Rial column: ${column}`);
  }
  assert.match(worker, /amountToman == null \? null : Math\.round\(amountToman \* 10\)/);
  assert.match(worker, /INSERT INTO financial_claims[\s\S]{0,500}نیازمند تطبیق/);
  assert.match(legacy, /وقوع بانکی فقط پس از تطبیق صورت‌حساب قطعی می‌شود/);
});

test("transitional Party and Actor debt stays explicit until the shared contract is frozen", () => {
  for (const [field, source] of [["supplier_name", eventMigration], ["counterparty", eventMigration], ["performed_by", integrityMigration], ["external_party", integrityMigration]]) {
    assert.ok(source.includes(field), `expected audited legacy field disappeared: ${field}`);
  }
  assert.match(worker, /payload\.performedBy \|\| profile\.fullName/);
  for (const phrase of [
    "free-text party fields",
    "performer defaulting to the legacy recorder",
    "must not silently mean “recorder”",
    "`created_by` maps only to recorder",
  ]) assert.ok(audit.includes(phrase), `audit must disclose transitional debt: ${phrase}`);
});

test("slice remains a schema-free proposal with locked downstream domains", () => {
  assert.match(audit, /no schema or runtime change/i);
  assert.match(audit, /No migration was authored\./);
  for (const locked of ["Finance V2", "Provider Ledger", "Inventory V2", "Partnership", "Payroll", "Tax\/VAT", "Reporting"]) {
    assert.ok(audit.includes(locked), `locked domain missing from scope guard: ${locked}`);
  }
});
