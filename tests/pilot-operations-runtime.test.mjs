import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import {
  isPilotOperationsEnvironment,
  pilotApiAllowed,
  pilotForbiddenApi,
  pilotForbiddenPage,
} from "../src/pilot-operations-runtime.js";

const root = path.resolve(import.meta.dirname, "..");

test("pilot runtime is enabled only for the isolated UAT and real pilot environments", () => {
  assert.equal(isPilotOperationsEnvironment({ RUNTIME_ENVIRONMENT: "pilot-uat" }), true);
  assert.equal(isPilotOperationsEnvironment({ RUNTIME_ENVIRONMENT: "pilot-real" }), true);
  assert.equal(isPilotOperationsEnvironment({ RUNTIME_ENVIRONMENT: "restore-rehearsal" }), true);
  assert.equal(isPilotOperationsEnvironment({ RUNTIME_ENVIRONMENT: "production" }), false);
  assert.equal(isPilotOperationsEnvironment({ RUNTIME_ENVIRONMENT: "isolated-synthetic-staging" }), false);
});

test("pilot API boundary allows only authentication, operational capture, and physical inventory", () => {
  for (const pathname of [
    "/api/auth/login", "/api/auth/logout", "/api/auth/password", "/api/session",
    "/api/p0/workspace", "/api/p0/vehicles", "/api/p0/evidence/example/content",
    "/api/r1/g02/role", "/api/r1/g02/cycles/example/reconciliation",
  ]) {
    assert.equal(pilotApiAllowed(pathname), true, pathname);
    assert.equal(pilotForbiddenApi(pathname), false, pathname);
  }
  for (const pathname of [
    "/api/r1/g01/dossiers", "/api/r1/g03/payments", "/api/r1/g04/transfers",
    "/api/r1/g05/finance", "/api/banks", "/api/finance/transactions", "/api/sepidar/export",
    "/api/users", "/api/roles", "/api/settings", "/api/vehicles/example/hard-delete",
  ]) {
    assert.equal(pilotForbiddenApi(pathname), true, pathname);
  }
});

test("management and financial pages fail closed in the Operations pilot", () => {
  for (const pathname of [
    "/manager-v18", "/finance-v18", "/r1-g01-v1", "/r1-g03-v1", "/r1-g04-v1",
    "/r1-g05-v20", "/users", "/settings", "/sepidar",
  ]) assert.equal(pilotForbiddenPage(pathname), true, pathname);
  assert.equal(pilotForbiddenPage("/operations-v18"), false);
  assert.equal(pilotForbiddenPage("/r1-g02-v1"), false);
});

test("pilot UI is role-named, Persian, Jalali-aware, and contains no person-named navigation", () => {
  const workspace = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  const layout = fs.readFileSync(path.join(root, "app", "operations-v18", "layout.tsx"), "utf8");
  const inventory = fs.readFileSync(path.join(root, "public", "r1-g02-v1.js"), "utf8");
  const combined = `${workspace}\n${layout}\n${inventory}`;
  assert.match(combined, /عملیات/);
  assert.match(combined, /fa-IR-u-ca-persian/);
  assert.match(combined, /Asia\/Tehran/);
  assert.doesNotMatch(combined, /علیرضا|alireza/i);
  assert.doesNotMatch(workspace, /name=["'](?:vehicleId|cycleId|taskId|providerId)["']/i);
  assert.match(workspace, /PersianFileField/);
  assert.match(workspace, /MediaRecorder/);
  assert.match(workspace, /حداقل یک عکس یا یک فیلم الزامی است/);
  assert.match(workspace, /name="fuelCardPin" type="password"/);
  assert.match(workspace, /vehicleType === "other"/);
  assert.match(workspace, /\["other", "سایر"\]/);
  assert.match(workspace, /تبدیل گفتار به متن/);
  assert.match(workspace, /className="speech-to-text" disabled title="به‌زودی فعال می‌شود"/);
  assert.doesNotMatch(workspace, /ضبط یا مانیتور|>ریموت</);
  assert.match(workspace, /ثبت گزارش روزانه/);
  assert.match(workspace, /optionalTime/);
  assert.doesNotMatch(workspace, /نوع دوره مالکیت|شروع دوره مالکیت/);
});

test("pilot intake UI separates cards, follow-ups, media branches, and plate placeholders", () => {
  const workspace = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  const plate = fs.readFileSync(path.join(root, "app", "operational-capture", "iranian-plate.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "app", "operational-capture", "operational-capture.css"), "utf8");

  for (const title of ["مدارک دریافتی", "اقلام همراه خودرو", "عکس و فیلم پذیرش", "توضیحات"]) {
    assert.match(workspace, new RegExp(`CollapsibleIntakeHeading title="${title}"`));
  }
  assert.match(workspace, /className=\{`follow-up-toggle/);
  assert.match(workspace, /\? "− پیگیری" : "\+ پیگیری"/);
  assert.doesNotMatch(workspace, /follow-up-choice|پیگیری ثبت می‌شود/);
  for (const branch of ["تصاویر", "بیرون خودرو", "داخل خودرو", "فیلم پذیرش"]) assert.match(workspace, new RegExp(branch));
  for (const placeholder of ["دو رقم", "سه رقم", "ایران"]) assert.match(plate, new RegExp(`placeholder="${placeholder}"`));
  assert.match(plate, /<option value="">حرف<\/option>/);
  assert.doesNotMatch(plate, /<label><span>(?:دو رقم|حرف|سه رقم)<\/span>/);
  assert.match(css, /\.intake-form-card/);
  assert.match(css, /input\[type="checkbox"\]:focus-visible/);
  assert.match(css, /\.follow-up-toggle\.is-active/);
  assert.match(workspace, /<h1>پذیرش خودروی جدید<\/h1>/);
  assert.match(workspace, /key=\{intakeSession\}/);
  assert.match(workspace, /tab === "search"/);
  assert.match(workspace, /در حال آپلود —/);
  assert.match(workspace, /آپلود کامل و تأیید شد ✓/);
  assert.match(workspace, /p0\/commands\/status/);
  assert.match(css, /\.inventory-grid/);
  const draft = fs.readFileSync(path.join(root, "app", "operational-capture", "intake-draft.ts"), "utf8");
  assert.match(draft, /indexedDB\.open/);
  assert.match(draft, /intake-drafts/);
});

test("pilot real config pins the existing durable D1 and R2 resources and quick-report start URL", () => {
  const config = fs.readFileSync(path.join(root, "wrangler.pilot-real.jsonc"), "utf8");
  const worker = fs.readFileSync(path.join(root, "worker", "index.ts"), "utf8");
  assert.match(config, /7f843a3d-9fe3-4c4e-9038-ee599476c468/);
  assert.match(config, /parsacar-operations-pilot-real-v1-files/g);
  assert.match(config, /"RUNTIME_ENVIRONMENT": "pilot-real"/);
  assert.match(worker, /name:\s*"کارتابل پارساکار"/);
  assert.match(worker, /short_name:\s*"کارتابل پارساکار"/);
  assert.match(worker, /start_url:\s*"\/operations-v18\?view=reports"/);
  assert.match(worker, /src:\s*"\/pwa\/icon-192\.png"[\s\S]*purpose:\s*"any"/);
  assert.match(worker, /src:\s*"\/pwa\/icon-512\.png"[\s\S]*purpose:\s*"any"/);
  assert.match(worker, /src:\s*"\/pwa\/icon-maskable-192\.png"[\s\S]*purpose:\s*"maskable"/);
  assert.match(worker, /src:\s*"\/pwa\/icon-maskable-512\.png"[\s\S]*purpose:\s*"maskable"/);
  const publicPwaRoute = worker.indexOf('url.pathname.startsWith("/pwa/")');
  const pilotAuth = worker.indexOf("const authResponse = await handlePilotAuth");
  assert.ok(publicPwaRoute >= 0 && publicPwaRoute < pilotAuth, "PWA icons are served before Pilot authentication");
  assert.ok(worker.indexOf('url.pathname === "/sw-v18.js"') < pilotAuth,
    "the service worker is served before Pilot authentication");
  assert.match(worker, /headers\.set\("cache-control", "no-cache, no-store, must-revalidate"\)/);
});

test("pilot v2 migration is additive, retry-safe, and keeps report and file rows soft-delete only", () => {
  const sql = fs.readFileSync(path.join(root, "drizzle", "pilot", "0003_pilot_operations_intake_and_quick_reports.sql"), "utf8");
  assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE)\b/i);
  for (const table of ["p0_vehicle_intakes_v2", "p0_vehicle_intake_items", "p0_quick_reports", "p0_quick_report_links", "p0_operation_files"]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.match(sql, /p0_quick_reports_no_delete/);
  assert.match(sql, /p0_operation_files_no_delete/);
});

test("pilot intake requirements migration is additive, retry-safe, and protects private intake details", () => {
  const sql = fs.readFileSync(path.join(root, "drizzle", "pilot", "0004_pilot_vehicle_intake_requirements.sql"), "utf8");
  assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE)\b/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS p0_vehicle_intake_details/);
  assert.match(sql, /p0_vehicle_intake_details_no_delete/);
  assert.match(sql, /fuel_card_pin/);
});

test("pilot plate profile migration is additive, retry-safe, and preserves assignment history", () => {
  const sql = fs.readFileSync(path.join(root, "drizzle", "pilot", "0005_pilot_vehicle_plate_profiles.sql"), "utf8");
  assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE)\b/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS vehicle_plate_assignment_profiles/);
  assert.match(sql, /vehicle_plate_assignment_profiles_no_delete/);
});

test("pilot safety migration is additive and records evidence lifecycle without destructive SQL", () => {
  const sql = fs.readFileSync(path.join(root, "drizzle", "0044_pilot_operations_data_safety.sql"), "utf8");
  assert.doesNotMatch(sql, /\b(?:DROP|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE[^;]+RENAME)\b/i);
  for (const table of ["p0_attachment_lifecycle", "p0_record_lifecycle", "pilot_account_security", "pilot_release_receipts"]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.match(sql, /p0_attachment_lifecycle_no_delete/);
  assert.match(sql, /pilot_release_receipts_immutable_delete/);
});

test("pilot baseline and reference authorization replay without historical or synthetic business rows", () => {
  const baseline = fs.readFileSync(path.join(root, "drizzle", "pilot", "0001_pilot_schema_baseline.sql"), "utf8");
  const authorization = fs.readFileSync(path.join(root, "drizzle", "pilot", "0002_pilot_operations_authorization.sql"), "utf8");
  const enhancements = fs.readFileSync(path.join(root, "drizzle", "pilot", "0003_pilot_operations_intake_and_quick_reports.sql"), "utf8");
  const intakeRequirements = fs.readFileSync(path.join(root, "drizzle", "pilot", "0004_pilot_vehicle_intake_requirements.sql"), "utf8");
  const plateProfiles = fs.readFileSync(path.join(root, "drizzle", "pilot", "0005_pilot_vehicle_plate_profiles.sql"), "utf8");
  assert.doesNotMatch(baseline, /\b(?:DROP|TRUNCATE|DELETE\s+FROM)\b/i);
  assert.doesNotMatch(baseline, /INSERT\s+INTO\s+(?:people|vehicles|auth_users|p0_work_orders)\b/i);
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys=ON");
  database.exec(baseline);
  database.exec(authorization);
  database.exec(authorization);
  database.exec(enhancements);
  database.exec(enhancements);
  database.exec(intakeRequirements);
  database.exec(intakeRequirements);
  database.exec(plateProfiles);
  database.exec(plateProfiles);
  assert.equal(database.prepare("SELECT COUNT(*) count FROM authorization_roles").get().count, 2);
  assert.equal(database.prepare("SELECT COUNT(*) count FROM authorization_capabilities").get().count, 25);
  assert.equal(database.prepare("SELECT COUNT(*) count FROM authorization_role_capabilities WHERE role_id='ROLE-OPERATIONS'").get().count, 24);
  assert.equal(database.prepare("SELECT COUNT(*) count FROM authorization_role_capabilities WHERE role_id='ROLE-TECH-ASSIGNED'").get().count, 5);
  for (const table of ["people", "auth_users", "auth_sessions", "vehicles", "vehicle_ownership_cycles",
    "p0_work_orders", "p0_provider_work", "p0_vehicle_intakes_v2", "p0_vehicle_intake_details", "vehicle_plate_assignment_profiles", "p0_quick_reports", "p0_operation_files",
    "r1_g02_inventory_lots", "r1_g02_inventory_movement_effects"]) {
    assert.equal(database.prepare(`SELECT COUNT(*) count FROM ${table}`).get().count, 0, table);
  }
  assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
  database.close();
});
