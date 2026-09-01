import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { handleP0Api } from "../src/p0-operational-capture.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

class D1Statement {
  constructor(raw, sql, args = []) { this.raw = raw; this.sql = sql; this.args = args; }
  bind(...args) { return new D1Statement(this.raw, this.sql, args); }
  async first(column) { const row = this.raw.prepare(this.sql).get(...this.args) ?? null; return column == null ? row : row?.[column] ?? null; }
  async all() { return { results: this.raw.prepare(this.sql).all(...this.args) }; }
  async run() { const result = this.raw.prepare(this.sql).run(...this.args); return { success: true, meta: { changes: Number(result.changes || 0) } }; }
}

class D1Database {
  constructor(raw) { this.raw = raw; }
  prepare(sql) { return new D1Statement(this.raw, sql); }
  async batch(statements) {
    this.raw.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }
}

class MemoryR2 {
  constructor() { this.objects = new Map(); }
  async put(key, value, options = {}) {
    const bytes = Buffer.from(value);
    const object = {
      key,
      body: bytes,
      size: bytes.length,
      version: `version-${this.objects.size + 1}`,
      etag: `etag-${this.objects.size + 1}`,
      customMetadata: options.customMetadata || {},
      httpMetadata: options.httpMetadata || {},
    };
    this.objects.set(key, object);
    return object;
  }
  async head(key) { return this.objects.get(key) || null; }
  async get(key) { return this.objects.get(key) || null; }
}

function applyMigrations(raw) {
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    raw.exec(fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";"));
  }
  for (const file of fs.readdirSync(path.join(drizzleDir, "pilot")).filter((name) => /^000[345]_.*\.sql$/.test(name)).sort()) {
    raw.exec(fs.readFileSync(path.join(drizzleDir, "pilot", file), "utf8"));
  }
}

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyMigrations(raw);
  return { raw, DB: new D1Database(raw), FILES: new MemoryR2() };
}

function seedSubject(raw, subjectId, roleId, scopeKind = "organization", objectId = "synthetic-org") {
  raw.prepare("INSERT INTO people (id,full_name,role,access_level,active) VALUES (?,?,?,?,1)")
    .run(subjectId, `کاربر مصنوعی ${roleId}`, "نقش مصنوعی", "synthetic");
  const membershipId = `membership-${subjectId}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-owner','synthetic-test')`)
    .run(membershipId, "synthetic-org", subjectId);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-owner','synthetic-test')`)
    .run(`assignment-${subjectId}`, membershipId, roleId);
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,?,?,'synthetic-owner','synthetic-test')`)
    .run(`scope-${subjectId}`, membershipId, scopeKind, objectId, "2026-01-01T00:00:00.000Z");
}

async function call(env, subjectId, pathname, { method = "GET", body, key, form } = {}) {
  const headers = new Headers();
  let requestBody;
  if (form) requestBody = form;
  else if (body != null) { headers.set("content-type", "application/json"); requestBody = JSON.stringify(body); }
  if (key) headers.set("idempotency-key", key);
  const response = await handleP0Api(new Request(`https://staging.example.test${pathname}`, { method, headers, body: requestBody }), env, { id: subjectId, fullName: `کاربر مصنوعی ${subjectId}` });
  const type = response.headers.get("content-type") || "";
  const payload = type.includes("application/json") ? await response.json() : await response.text();
  return { status: response.status, headers: response.headers, body: payload };
}

function uploadForm(sourceKind, sourceKey, name = "synthetic-proof.pdf") {
  const form = new FormData();
  form.set("sourceKind", sourceKind);
  form.set("sourceKey", sourceKey);
  form.set("file", new Blob(["%PDF-1.4 synthetic evidence"], { type: "application/pdf" }), name);
  return form;
}

function syntheticMp4(durationSeconds = 30) {
  const bytes = Buffer.alloc(40);
  bytes.writeUInt32BE(40, 0);
  bytes.write("mvhd", 4, "ascii");
  bytes.writeUInt8(0, 8);
  bytes.writeUInt32BE(1000, 20);
  bytes.writeUInt32BE(durationSeconds * 1000, 24);
  return bytes;
}

function operationFileForm(sourceKind, sourceKey, type = "audio/webm", name = "synthetic-audio.webm", options = {}) {
  const form = new FormData();
  form.set("sourceKind", sourceKind);
  form.set("sourceKey", sourceKey);
  if (options.mediaCategory) form.set("mediaCategory", options.mediaCategory);
  if (options.durationSeconds) form.set("durationSeconds", String(options.durationSeconds));
  form.set("file", new Blob([type.startsWith("video/") ? syntheticMp4(options.encodedDurationSeconds || options.durationSeconds || 30) : "synthetic operation file"], { type }), name);
  return form;
}

function completeIntake(overrides = {}) {
  return {
    vehicleType: "nissan_pickup",
    fullVin: "1N6AD0EV9FN700001",
    plate: "12 ایران 345 ب 67",
    businessDate: "2026-09-01",
    occurredAt: null,
    timeProvided: false,
    modelYear: 1404,
    color: "white",
    documents: ["none"],
    belongings: ["none"],
    media: [{ kind: "image", category: "front", contentType: "image/jpeg", durationSeconds: null }],
    ...overrides,
  };
}

test("pilot operations v2 requires a plate, follows up a missing VIN, filters active vehicles, and persists scoped reports and R2 files", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-v2", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-finance-v2", "ROLE-FINANCE");

  const intakeBody = completeIntake({
    fullVin: "",
    plate: "12 ایران 345 ب 67",
    documents: ["vehicle_card"],
    belongings: ["main_key", "spare_tire"],
  });
  const intake = await call(env, "synthetic-operations-v2", "/api/p0/vehicles", {
    method: "POST", body: intakeBody, key: "pilot-v2-intake-one",
  });
  assert.equal(intake.status, 201);
  assert.equal(intake.body.vehicle.plate, "12 ایران 345 ب 67");
  assert.equal(intake.body.vehicle.vin, null);
  assert.ok(intake.body.intakeKey);
  assert.equal(env.raw.prepare("SELECT time_provided FROM p0_vehicle_intakes_v2 WHERE id=?").get(intake.body.intakeKey).time_provided, 0);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intake_items WHERE intake_id=?").get(intake.body.intakeKey).count, 3);

  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_work_orders WHERE title='تکمیل شماره VIN'").get().count, 1);

  const intakeMedia = await call(env, "synthetic-operations-v2", "/api/p0/operation-files", {
    method: "POST", key: "pilot-v2-intake-media", form: operationFileForm("vehicle_intake", intake.body.intakeKey, "video/mp4", "synthetic-intake.mp4", { mediaCategory: "intake_video", durationSeconds: 30 }),
  });
  assert.equal(intakeMedia.status, 201);
  assert.match(intakeMedia.body.file.sha256, /^[0-9a-f]{64}$/);

  const report = await call(env, "synthetic-operations-v2", "/api/p0/quick-reports", {
    method: "POST", key: "pilot-v2-report-one", body: {
      businessDate: "2026-09-01", occurredAt: null, timeProvided: false, text: "گزارش سریع کاملاً مصنوعی",
    },
  });
  assert.equal(report.status, 201);
  assert.equal(report.body.report.status, "نیازمند تکمیل");
  const reportKey = report.body.report.reportKey;
  const audio = await call(env, "synthetic-operations-v2", "/api/p0/operation-files", {
    method: "POST", key: "pilot-v2-report-audio", form: operationFileForm("quick_report", reportKey),
  });
  assert.equal(audio.status, 201);
  assert.equal(env.FILES.objects.size, 2);

  const link = await call(env, "synthetic-operations-v2", `/api/p0/quick-reports/${encodeURIComponent(reportKey)}/links`, {
    method: "POST", key: "pilot-v2-report-link", body: { kind: "vehicle", entityKey: intake.body.vehicle.vehicleKey },
  });
  assert.equal(link.status, 200);
  assert.equal(link.body.status, "تکمیل‌شده");

  const persisted = await call(env, "synthetic-operations-v2", "/api/p0/quick-reports");
  assert.equal(persisted.status, 200);
  assert.equal(persisted.body.reports[0].status, "تکمیل‌شده");
  assert.equal(persisted.body.reports[0].files.length, 1);

  const forbidden = await call(env, "synthetic-finance-v2", "/api/p0/quick-reports");
  assert.equal(forbidden.status, 403);

  const workspace = await call(env, "synthetic-operations-v2", "/api/p0/workspace");
  assert.equal(workspace.status, 200);
  assert.equal(workspace.body.vehicles.length, 1);
  const cycleKey = workspace.body.vehicles[0].cycles[0].cycleKey;
  env.raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-09-02' WHERE id=?").run(cycleKey);
  const closedWorkspace = await call(env, "synthetic-operations-v2", "/api/p0/workspace");
  assert.equal(closedWorkspace.body.vehicles.length, 0);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("vehicle intake backend rejects incomplete plates, missing visual media, and audio-only media before mutation", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-intake-validation", "ROLE-OPERATIONS");
  const cases = [
    ["missing-plate", completeIntake({ plate: "" }), "P0_INVALID_PLATE"],
    ["incomplete-plate", completeIntake({ plate: "12 ب 34 ایران 5" }), "P0_INVALID_PLATE"],
    ["missing-media", completeIntake({ media: [] }), "P0_INTAKE_MEDIA_REQUIRED"],
    ["audio-only", completeIntake({ media: [{ kind: "audio", category: "intake_audio", contentType: "audio/webm" }] }), "P0_INTAKE_MEDIA_REQUIRED"],
    ["other-type-without-name", completeIntake({ vehicleType: "other", otherVehicleType: "" }), "P0_VALIDATION_ERROR"],
  ];
  for (const [key, body, code] of cases) {
    const response = await call(env, "synthetic-intake-validation", "/api/p0/vehicles", { method: "POST", key, body });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, code);
  }
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 0);
  env.raw.close();
});

test("vehicle intake accepts one photo, optional insurance expiry, custom vehicle type, and selectable other color without exposing the fuel PIN", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-photo-intake", "ROLE-OPERATIONS");
  const missingConditional = await call(env, "synthetic-photo-intake", "/api/p0/vehicles", {
    method: "POST", key: "photo-conditional-missing", body: completeIntake({
      fullVin: "1N6AD0EV9FN700110", plate: "11 ایران 344 ب 66", documents: ["insurance"],
    }),
  });
  assert.equal(missingConditional.status, 201);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_work_orders WHERE vehicle_id=? AND title='اقدام فوری'")
    .get(missingConditional.body.vehicle.vehicleKey).count, 1);

  const pin = ["1", "2", "3", "4"].join("");
  const created = await call(env, "synthetic-photo-intake", "/api/p0/vehicles", {
    method: "POST", key: "photo-only-valid", body: completeIntake({
      fullVin: "1N6AD0EV9FN700111", vehicleType: "other", otherVehicleType: "خودروی سفارشی مصنوعی", color: "other",
      documents: ["insurance", "fuel_card", "technical_inspection"], insuranceExpiresOn: "2027-09-01",
      fuelCardPin: pin, technicalInspectionExpiresOn: "2027-08-01",
    }),
  });
  assert.equal(created.status, 201);
  const detail = env.raw.prepare(`SELECT vehicle_type_code,vehicle_type_label,insurance_expires_on,
    length(fuel_card_pin) AS pin_length,technical_inspection_expires_on FROM p0_vehicle_intake_details WHERE intake_id=?`).get(created.body.intakeKey);
  assert.equal(detail.vehicle_type_code, "other");
  assert.equal(detail.vehicle_type_label, "خودروی سفارشی مصنوعی");
  assert.equal(detail.pin_length, 4);
  const photoUpload = await call(env, "synthetic-photo-intake", "/api/p0/operation-files", {
    method: "POST", key: "photo-only-upload", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "image/jpeg", "synthetic-intake-photo.jpg", { mediaCategory: "front" }),
  });
  assert.equal(photoUpload.status, 201);
  const recordedAudio = await call(env, "synthetic-photo-intake", "/api/p0/operation-files", {
    method: "POST", key: "intake-recorded-audio", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "audio/webm;codecs=opus", "synthetic-intake-audio.webm", { mediaCategory: "intake_audio" }),
  });
  assert.equal(recordedAudio.status, 201);
  assert.equal(env.FILES.objects.size, 2);
  const cycle = created.body.vehicle.cycles[0].cycleKey;
  const dossier = await call(env, "synthetic-photo-intake", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(created.body.vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle)}`);
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.intake.vehicleType.code, "other");
  assert.equal(dossier.body.intake.documents.find((item) => item.code === "fuel_card").note, "رمز ثبت شده: ••••");
  assert.equal("fuelCardPin" in dossier.body.intake, false);
  assert.equal(dossier.body.intake.files.find((item) => item.contentType.startsWith("image/")).mediaCategory, "front");
  assert.equal(dossier.body.intake.files.find((item) => item.contentType.startsWith("audio/")).mediaCategory, "intake_audio");
  assert.equal(dossier.body.intake.files.every((item) => item.verified), true);
  env.raw.close();
});

test("vehicle intake accepts one video without a photo and rejects an actual video longer than 90 seconds", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-video-intake", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-video-intake", "/api/p0/vehicles", {
    method: "POST", key: "video-only-valid", body: completeIntake({
      fullVin: "1N6AD0EV9FN700222", plate: "22 ایران 456 ج 78",
      media: [{ kind: "video", category: "intake_video", contentType: "video/mp4", durationSeconds: 30 }],
    }),
  });
  assert.equal(created.status, 201);
  const uploaded = await call(env, "synthetic-video-intake", "/api/p0/operation-files", {
    method: "POST", key: "video-only-upload", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "video/mp4", "synthetic-30-seconds.mp4", { mediaCategory: "intake_video", durationSeconds: 30 }),
  });
  assert.equal(uploaded.status, 201);
  const rejected = await call(env, "synthetic-video-intake", "/api/p0/operation-files", {
    method: "POST", key: "video-too-long-upload", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "video/mp4", "synthetic-too-long.mp4", { mediaCategory: "intake_video", durationSeconds: 90, encodedDurationSeconds: 91 }),
  });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body.error.code, "P0_INTAKE_VIDEO_DURATION_INVALID");
  assert.equal(env.FILES.objects.size, 1);
  env.raw.close();
});

test("vehicle intake enforces document and belonging choices and their none-received exclusivity", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-intake-selections", "ROLE-OPERATIONS");
  const cases = [
    ["documents-required", completeIntake({ documents: [] }), "P0_INTAKE_SELECTION_REQUIRED"],
    ["documents-exclusive", completeIntake({ documents: ["none", "vehicle_card"] }), "P0_INTAKE_NONE_CONFLICT"],
    ["belongings-required", completeIntake({ belongings: [] }), "P0_INTAKE_SELECTION_REQUIRED"],
    ["belongings-exclusive", completeIntake({ belongings: ["none", "main_key"] }), "P0_INTAKE_NONE_CONFLICT"],
  ];
  for (const [key, body, code] of cases) {
    const response = await call(env, "synthetic-intake-selections", "/api/p0/vehicles", { method: "POST", key, body });
    assert.equal(response.status, 400, key);
    assert.equal(response.body.error.code, code, key);
  }
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 0);
  env.raw.close();
});

test("special Iranian plates persist extensible types and canonical search returns active current cycles only", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-special-plates", "ROLE-OPERATIONS");
  const diplomatic = await call(env, "synthetic-special-plates", "/api/p0/vehicles", {
    method: "POST", key: "special-diplomatic", body: completeIntake({
      fullVin: "1N6AD0EV9FN700301", plate: "12 D 345 ایران 22", vehicleType: "kmc_t8",
    }),
  });
  const government = await call(env, "synthetic-special-plates", "/api/p0/vehicles", {
    method: "POST", key: "special-government", body: completeIntake({
      fullVin: "1N6AD0EV9FN700302", plate: "13 الف 456 ایران 33", vehicleType: "kmc_t9",
    }),
  });
  const military = await call(env, "synthetic-special-plates", "/api/p0/vehicles", {
    method: "POST", key: "special-military", body: completeIntake({
      fullVin: "1N6AD0EV9FN700303", plate: "14 ش 567 ایران 44", vehicleType: "roniz",
    }),
  });
  assert.equal(diplomatic.status, 201);
  assert.equal(government.status, 201);
  assert.equal(military.status, 201);
  const profiles = env.raw.prepare("SELECT plate_type_code FROM vehicle_plate_assignment_profiles ORDER BY plate_type_code").all();
  assert.deepEqual(profiles.map((row) => row.plate_type_code), ["diplomatic", "government", "military"]);

  const vin = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=vin&q=fn70030");
  assert.equal(vin.status, 200);
  assert.equal(vin.body.vehicles.length, 3);
  assert.equal(vin.body.vehicles[0].vin, vin.body.vehicles[0].vin.toUpperCase());
  const plateCode = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=plate&iranCode=22");
  assert.equal(plateCode.body.vehicles.length, 1);
  assert.equal(plateCode.body.vehicles[0].plateType, "diplomatic");
  const type = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=vehicle_type&vehicleType=kmc_t9");
  assert.equal(type.body.vehicles.length, 1);
  assert.equal(type.body.vehicles[0].vehicleKey, government.body.vehicle.vehicleKey);

  const closedCycle = diplomatic.body.vehicle.cycles[0].cycleKey;
  env.raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-09-02' WHERE id=?").run(closedCycle);
  const closedSearch = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=vin&q=FN700301");
  assert.equal(closedSearch.body.vehicles.length, 0);
  const closedDossier = await call(env, "synthetic-special-plates", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(diplomatic.body.vehicle.vehicleKey)}&cycle=${encodeURIComponent(closedCycle)}`);
  assert.equal(closedDossier.status, 403);
  env.raw.close();
});

test("insurance follow-up is urgent, cycle-scoped, and idempotent", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-insurance-follow-up", "ROLE-OPERATIONS");
  const body = completeIntake({
    fullVin: "1N6AD0EV9FN700401", plate: "15 ش 568 ایران 45", documents: ["insurance"],
    documentFollowUps: ["insurance"],
  });
  const first = await call(env, "synthetic-insurance-follow-up", "/api/p0/vehicles", { method: "POST", key: "insurance-idempotent", body });
  const replay = await call(env, "synthetic-insurance-follow-up", "/api/p0/vehicles", { method: "POST", key: "insurance-idempotent", body });
  assert.equal(first.status, 201);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  const task = env.raw.prepare("SELECT title,priority,vehicle_id,ownership_cycle_id FROM p0_work_orders WHERE title='اقدام فوری'").all();
  assert.equal(task.length, 1);
  assert.equal(task[0].priority, "فوری");
  assert.equal(task[0].vehicle_id, first.body.vehicle.vehicleKey);
  assert.equal(task[0].ownership_cycle_id, first.body.vehicle.cycles[0].cycleKey);
  const commandStatus = await call(env, "synthetic-insurance-follow-up", "/api/p0/commands/status?type=p0.vehicle.find_or_create&key=insurance-idempotent");
  assert.equal(commandStatus.status, 200);
  assert.equal(commandStatus.body.state, "completed");
  assert.equal(commandStatus.body.result.intakeKey, first.body.intakeKey);
  const workspace = await call(env, "synthetic-insurance-follow-up", "/api/p0/workspace");
  assert.equal(workspace.body.vehicles[0].openActionCount, 1);
  assert.equal(workspace.body.vehicles[0].urgentActionCount, 1);
  env.raw.close();
});

test("intake edits are audited and vehicle archive is backend-restricted and non-destructive", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-archive-operations", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-archive-management", "ROLE-MANAGEMENT");
  const created = await call(env, "synthetic-archive-operations", "/api/p0/vehicles", {
    method: "POST", key: "archive-intake", body: completeIntake({ fullVin: "1N6AD0EV9FN700501", plate: "16 ب 569 ایران 46" }),
  });
  const edit = await call(env, "synthetic-archive-operations", `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
    method: "POST", key: "intake-edit", body: { description: "توضیح ویرایش‌شده مصنوعی" },
  });
  assert.equal(edit.status, 200);
  assert.equal(env.raw.prepare("SELECT description FROM p0_vehicle_intake_details WHERE intake_id=?").get(created.body.intakeKey).description, "توضیح ویرایش‌شده مصنوعی");
  const forbidden = await call(env, "synthetic-archive-operations", `/api/p0/vehicles/${encodeURIComponent(created.body.vehicle.vehicleKey)}/archive`, {
    method: "POST", key: "archive-forbidden", body: { reason: "آزمون مصنوعی" },
  });
  assert.equal(forbidden.status, 403);
  const archived = await call(env, "synthetic-archive-management", `/api/p0/vehicles/${encodeURIComponent(created.body.vehicle.vehicleKey)}/archive`, {
    method: "POST", key: "archive-allowed", body: { reason: "آزمون مصنوعی بایگانی" },
  });
  assert.equal(archived.status, 200);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles WHERE id=?").get(created.body.vehicle.vehicleKey).count, 1);
  assert.equal(env.raw.prepare("SELECT sold FROM vehicles WHERE id=?").get(created.body.vehicle.vehicleKey).sold, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action IN ('vehicle_intake_updated','vehicle_archived')").get().count, 2);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("P0 role handoff persists one scoped canonical workflow and denies unrelated roles", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-management", "ROLE-MANAGEMENT");
  seedSubject(env.raw, "synthetic-operations", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical", "ROLE-TECH-ASSIGNED");
  seedSubject(env.raw, "synthetic-finance", "ROLE-FINANCE");
  seedSubject(env.raw, "synthetic-self", "ROLE-SELF-SERVICE");

  const intakeBody = completeIntake({
    fullVin: "1N6AD0EV9FN712345",
    plate: "12 ایران 345 ب 67",
    openedAt: "2026-08-30T08:00:00.000Z",
    businessDate: "2026-08-30",
    modelYear: 1403,
  });
  const intake = await call(env, "synthetic-operations", "/api/p0/vehicles", { method: "POST", body: intakeBody, key: "intake-one" });
  assert.equal(intake.status, 201);
  assert.equal(intake.body.created, true);
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const duplicate = await call(env, "synthetic-operations", "/api/p0/vehicles", { method: "POST", body: intakeBody, key: "intake-duplicate" });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicateVinPrevented, true);
  assert.equal(duplicate.body.vehicle.vehicleKey, vehicle.vehicleKey);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM vehicle_asset_identities WHERE full_vin=?").get(intakeBody.fullVin).count, 1);
  const conflictingPlate = await call(env, "synthetic-operations", "/api/p0/vehicles", {
    method: "POST", key: "intake-conflicting-plate", body: { ...intakeBody, plate: "22 ایران 456 ج 78" },
  });
  assert.equal(conflictingPlate.status, 409);
  assert.equal(conflictingPlate.body.error.code, "P0_VEHICLE_IDENTITY_CONFLICT");
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM vehicles").get().count, 1);

  const provider = await call(env, "synthetic-operations", "/api/p0/providers", {
    method: "POST", key: "provider-one", body: { displayName: "ارائه‌دهنده کاملاً مصنوعی", mobile: "09000000000" },
  });
  assert.equal(provider.status, 201);

  const task = await call(env, "synthetic-management", "/api/p0/work-orders", {
    method: "POST", key: "work-one", body: {
      vehicleKey: vehicle.vehicleKey,
      cycleKey: cycle.cycleKey,
      title: "بازبینی کاملاً مصنوعی",
      description: "بازبینی و ثبت نتیجه بدون داده واقعی",
      assigneeKey: "synthetic-technical",
      dueAt: "2026-08-31T12:00:00.000Z",
      priority: "مهم",
    },
  });
  assert.equal(task.status, 201);
  const taskKey = task.body.workOrder.taskKey;

  const technicalWorkspace = await call(env, "synthetic-technical", "/api/p0/workspace");
  assert.equal(technicalWorkspace.status, 200);
  assert.equal(technicalWorkspace.body.vehicles.length, 0);
  assert.deepEqual(technicalWorkspace.body.actionCenter.tasks.map((item) => item.taskKey), [taskKey]);
  assert.equal("blockedWork" in technicalWorkspace.body.actionCenter, true);
  assert.deepEqual(technicalWorkspace.body.actionCenter.blockedWork, []);

  const update = await call(env, "synthetic-technical", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
    method: "POST", key: "progress-one", body: {
      progressPercent: 100,
      result: "بازبینی مصنوعی انجام شد و نتیجه مناسب بود",
      performedAt: "2026-08-30T09:00:00.000Z",
    },
  });
  assert.equal(update.status, 201);
  const updateKey = update.body.update.updateKey;
  const evidence = await call(env, "synthetic-technical", "/api/p0/evidence", {
    method: "POST", key: "evidence-work-one", form: uploadForm("work_order_update", updateKey),
  });
  assert.equal(evidence.status, 201);
  assert.match(evidence.body.attachment.sha256, /^[0-9a-f]{64}$/);
  assert.equal(env.FILES.objects.size, 1);

  const pending = await call(env, "synthetic-operations", "/api/p0/workspace");
  assert.equal(pending.body.actionCenter.pendingReviews.length, 1);
  const review = await call(env, "synthetic-operations", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/reviews`, {
    method: "POST", key: "review-one", body: { decision: "accepted", note: "نتیجه مصنوعی تأیید شد" },
  });
  assert.equal(review.status, 201);
  assert.equal(review.body.review.status, "تأیید شده");

  const providerWork = await call(env, "synthetic-operations", "/api/p0/provider-work", {
    method: "POST", key: "provider-work-one", body: {
      vehicleKey: vehicle.vehicleKey,
      cycleKey: cycle.cycleKey,
      providerKey: provider.body.provider.providerKey,
      description: "خدمت بیرونی کاملاً مصنوعی",
      status: "انجام شده",
      performedAt: "2026-08-30T10:00:00.000Z",
      amountState: "unpriced",
      amountRial: null,
    },
  });
  assert.equal(providerWork.status, 201);
  assert.equal(providerWork.body.providerWork.amountState, "unpriced");
  assert.equal("amountRial" in providerWork.body.providerWork, false);
  assert.equal(env.raw.prepare("SELECT amount_rial FROM p0_provider_work").get().amount_rial, null);
  const providerEvidence = await call(env, "synthetic-operations", "/api/p0/evidence", {
    method: "POST", key: "evidence-provider-one", form: uploadForm("provider_work", providerWork.body.providerWork.providerWorkKey, "synthetic-provider-proof.pdf"),
  });
  assert.equal(providerEvidence.status, 201);

  const finance = await call(env, "synthetic-finance", "/api/p0/workspace");
  assert.equal(finance.status, 200);
  assert.equal(finance.body.actionCenter.blockedWork.length, 1);
  assert.equal(finance.body.actionCenter.blockedWork[0].amountRial, null);
  assert.equal(finance.body.actionCenter.tasks.length, 0);
  const operations = await call(env, "synthetic-operations", "/api/p0/workspace");
  assert.equal("amountRial" in operations.body.actionCenter.blockedWork[0], false);
  const self = await call(env, "synthetic-self", "/api/p0/workspace");
  assert.equal(self.status, 403);
  assert.doesNotMatch(JSON.stringify(technicalWorkspace.body), /amountRial|providerWorkKey|financialReviewState/);

  const dossier = await call(env, "synthetic-management", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.tasks[0].status, "تأیید شده");
  assert.equal(dossier.body.providerWork.length, 1);
  assert.equal(dossier.body.attachments.length, 2);
  assert.equal(dossier.body.timeline.some((item) => item.action === "work_order_accepted"), true);
  assert.equal(dossier.body.timeline.some((item) => item.action === "provider_work_recorded"), true);

  const reloadedTech = await call(env, "synthetic-technical", "/api/p0/workspace");
  assert.equal(reloadedTech.body.actionCenter.tasks[0].status, "تأیید شده");
  const download = await call(env, "synthetic-technical", evidence.body.attachment.downloadHref);
  assert.equal(download.status, 200);
  assert.match(String(download.body), /synthetic evidence/);
  assert.equal(download.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Operations creates and reloads one scoped external provider job from the dossier", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-provider", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical-provider", "ROLE-TECH-ASSIGNED");
  const intake = await call(env, "synthetic-operations-provider", "/api/p0/vehicles", {
    method: "POST", key: "provider-dossier-intake", body: completeIntake({
      fullVin: "1HGCM82633A765432", plate: "33 ایران 456 ج 78",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-provider", "/api/p0/providers", {
    method: "POST", key: "provider-dossier-party", body: { displayName: "تعمیرگاه مصنوعی بیرونی" },
  });
  const body = {
    vehicleKey: vehicle.vehicleKey,
    cycleKey: cycle.cycleKey,
    providerKey: provider.body.provider.providerKey,
    title: "تعمیر جلوبندی مصنوعی",
    description: "رفع ایراد مصنوعی ثبت‌شده در بازبینی",
    referredAt: "2026-08-30T10:00:00.000Z",
    expectedCompletionAt: "2026-09-01T12:00:00.000Z",
    status: "برنامه‌ریزی شده",
    amountState: "unpriced",
    amountRial: null,
    reportedAmountRial: null,
  };
  const created = await call(env, "synthetic-operations-provider", "/api/p0/provider-work", {
    method: "POST", key: "provider-dossier-work", body,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.providerWork.title, body.title);
  assert.equal(created.body.providerWork.amountState, "unpriced");
  assert.equal("amountRial" in created.body.providerWork, false);

  const providerWorkKey = created.body.providerWork.providerWorkKey;
  const stored = env.raw.prepare(`SELECT provider_work.amount_rial,provider_work.amount_state,
    detail.work_title,detail.referred_at,detail.expected_completion_at,detail.reported_amount_rial
    FROM p0_provider_work provider_work JOIN p0_provider_work_details detail
    ON detail.provider_work_id=provider_work.id WHERE provider_work.id=?`).get(providerWorkKey);
  assert.equal(stored.amount_rial, null);
  assert.equal(stored.amount_state, "unpriced");
  assert.equal(stored.work_title, body.title);
  assert.equal(stored.reported_amount_rial, null);

  const reloaded = await call(env, "synthetic-operations-provider", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(reloaded.status, 200);
  assert.equal(reloaded.body.providerWork.length, 1);
  assert.equal(reloaded.body.providerWork[0].providerWorkKey, providerWorkKey);
  assert.equal(reloaded.body.providerWork[0].title, body.title);
  assert.equal(reloaded.body.providerWork[0].expectedCompletionAt, body.expectedCompletionAt);
  assert.equal(reloaded.body.providerWork[0].amountState, "unpriced");
  assert.equal(reloaded.body.timeline.some((event) => event.action === "provider_work_recorded"), true);

  const denied = await call(env, "synthetic-technical-provider", "/api/p0/provider-work", {
    method: "POST", key: "provider-dossier-denied", body,
  });
  assert.equal(denied.status, 403);

  const migration = fs.readFileSync(path.join(drizzleDir, "0043_p0_provider_work_details.sql"), "utf8");
  assert.doesNotThrow(() => env.raw.exec(migration));
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /action=\{canRecordProviderWork \? <button[^>]+>ثبت کار بیرونی<\/button>/);
  assert.match(ui, /name="title" required/);
  assert.match(ui, /name="referredAt"/);
  assert.match(ui, /name="expectedCompletionAt"/);
  assert.match(ui, /مبلغ نامعلوم \/ باز/);
  assert.doesNotMatch(ui, /name=["'](?:vehicleId|cycleId|providerId)["']/i);
});

test("Finance receives scoped P0 context and resolves one provider amount without a bank or settlement effect", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-finance-bridge", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-finance-bridge", "ROLE-FINANCE");
  const intake = await call(env, "synthetic-operations-finance-bridge", "/api/p0/vehicles", {
    method: "POST", key: "finance-bridge-intake", body: completeIntake({
      fullVin: "TESTPARSACAR00002", plate: "55 ایران 678 ه 90",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-finance-bridge", "/api/p0/providers", {
    method: "POST", key: "finance-bridge-provider", body: { displayName: "صافکاری مصنوعی پل مالی" },
  });
  const created = await call(env, "synthetic-operations-finance-bridge", "/api/p0/provider-work", {
    method: "POST", key: "finance-bridge-work", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      title: "صافکاری مصنوعی", description: "ترمیم مصنوعی بدنه", status: "برنامه‌ریزی شده",
      referredAt: "2026-08-30T10:00:00.000Z", expectedCompletionAt: "2026-09-01T12:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  const providerWorkKey = created.body.providerWork.providerWorkKey;
  const financeWorkspace = await call(env, "synthetic-finance-bridge", "/api/p0/workspace");
  assert.equal(financeWorkspace.status, 200);
  assert.equal(financeWorkspace.body.vehicles[0].vehicleKey, vehicle.vehicleKey);
  assert.equal(financeWorkspace.body.vehicles[0].cycles[0].cycleKey, cycle.cycleKey);
  assert.equal(financeWorkspace.body.actionCenter.blockedWork.length, 1);
  assert.equal(financeWorkspace.body.actionCenter.blockedWork[0].amountRial, null);
  const financeTransactionsBefore = env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count;

  const resolved = await call(env, "synthetic-finance-bridge", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "finance-bridge-review", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.providerWork.amountState, "known");
  assert.equal(resolved.body.providerWork.amountRial, 185000000);
  assert.equal(resolved.body.providerWork.financialReview, "resolved");
  assert.equal(resolved.body.accountingEffect, "none");
  assert.equal(resolved.body.paymentEffect, "none");
  const stored = env.raw.prepare(`SELECT amount_state,amount_rial,financial_review_state
    FROM p0_provider_work WHERE id=?`).get(providerWorkKey);
  assert.equal(stored.amount_state, "known");
  assert.equal(stored.amount_rial, 185000000);
  assert.equal(stored.financial_review_state, "resolved");
  assert.equal(env.raw.prepare("SELECT reported_amount_rial FROM p0_provider_work_details WHERE provider_work_id=?").get(providerWorkKey).reported_amount_rial, 185000000);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count, financeTransactionsBefore);

  const financeReload = await call(env, "synthetic-finance-bridge", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(financeReload.body.providerWork[0].amountRial, 185000000);
  assert.equal((await call(env, "synthetic-finance-bridge", "/api/p0/workspace")).body.actionCenter.blockedWork.length, 0);
  const operationsReload = await call(env, "synthetic-operations-finance-bridge", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(operationsReload.body.providerWork[0].amountState, "known");
  assert.equal("amountRial" in operationsReload.body.providerWork[0], false);
  assert.equal(operationsReload.body.timeline.some((item) => item.action === "provider_work_amount_resolved"), true);
  const replay = await call(env, "synthetic-finance-bridge", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "finance-bridge-review", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(replay.body.replayed, true);
  const denied = await call(env, "synthetic-operations-finance-bridge", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "finance-bridge-denied", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(denied.status, 403);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);

  const financeHtml = fs.readFileSync(path.join(root, "public", "finance-v18.html"), "utf8");
  const financeJs = fs.readFileSync(path.join(root, "public", "finance-v18.js"), "utf8");
  const operationsUi = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(financeHtml, /id="p0FinanceVehicleSelect"/);
  assert.match(financeHtml, /id="p0FinanceCycleSelect"/);
  assert.match(financeHtml, /id="providerReviewForm"/);
  assert.match(financeJs, /\/api\/p0\/workspace/);
  assert.match(financeJs, /\/api\/p0\/vehicle-workspace/);
  assert.match(financeJs, /\/financial-review/);
  assert.match(financeJs, /مبلغ نامعلوم \/ باز/);
  assert.match(operationsUi, /provider_work_amount_resolved: "مبلغ کار ارائه‌دهنده توسط مالی ثبت شد"/);
});

test("Operations opens and advances one preserved provider job without financial side effects", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-lifecycle", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-finance-lifecycle", "ROLE-FINANCE");
  seedSubject(env.raw, "synthetic-operations-outside", "ROLE-OPERATIONS", "vehicle", "outside-vehicle");
  const intake = await call(env, "synthetic-operations-lifecycle", "/api/p0/vehicles", {
    method: "POST", key: "lifecycle-intake", body: completeIntake({
      fullVin: "TESTPARSACAR00003", plate: "66 ایران 789 و 01",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-lifecycle", "/api/p0/providers", {
    method: "POST", key: "lifecycle-provider", body: { displayName: "صافکاری مصنوعی چرخه" },
  });
  const created = await call(env, "synthetic-operations-lifecycle", "/api/p0/provider-work", {
    method: "POST", key: "lifecycle-work", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      title: "صافکاری مصنوعی قابل پیگیری", description: "ترمیم مصنوعی بدنه", status: "برنامه‌ریزی شده",
      referredAt: "2026-08-30T10:00:00.000Z", expectedCompletionAt: "2026-09-01T12:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  const providerWorkKey = created.body.providerWork.providerWorkKey;
  const resolved = await call(env, "synthetic-finance-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "lifecycle-amount", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(resolved.status, 200);
  const providerCount = env.raw.prepare("SELECT COUNT(*) count FROM p0_provider_work").get().count;
  const financeCount = env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count;

  const detail = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.providerWork.status, "برنامه‌ریزی شده");
  assert.equal(detail.body.providerWork.amountRial, 185000000);
  assert.equal(detail.headers.get("cache-control"), "private, no-store, max-age=0");

  const deniedDetail = await call(env, "synthetic-operations-outside", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}`);
  assert.equal(deniedDetail.status, 403);
  const deniedFinanceTransition = await call(env, "synthetic-finance-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-finance-denied", body: { transition: "start" },
  });
  assert.equal(deniedFinanceTransition.status, 403);
  const started = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-start", body: { transition: "start" },
  });
  assert.equal(started.status, 200);
  assert.equal(started.body.providerWork.status, "در حال انجام");
  assert.equal(started.body.providerWork.amountRial, 185000000);
  assert.equal(started.body.financialEffect, "none");
  const startReplay = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-start", body: { transition: "start" },
  });
  assert.equal(startReplay.body.replayed, true);

  const missingReport = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-complete-missing", body: { transition: "complete", completionReport: "" },
  });
  assert.equal(missingReport.status, 400);
  const completed = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-complete", body: { transition: "complete", completionReport: "صافکاری مصنوعی تکمیل و کنترل شد" },
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.providerWork.status, "انجام شده");
  assert.equal(completed.body.providerWork.completionReport, "صافکاری مصنوعی تکمیل و کنترل شد");
  assert.equal(completed.body.providerWork.amountRial, 185000000);
  assert.equal(completed.body.financialEffect, "none");
  const reload = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}`);
  assert.equal(reload.body.providerWork.completionReport, "صافکاری مصنوعی تکمیل و کنترل شد");
  assert.equal(reload.body.providerWork.amountRial, 185000000);
  assert.equal(env.raw.prepare("SELECT operational_status FROM p0_provider_work WHERE id=?").get(providerWorkKey).operational_status, "انجام شده");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_provider_work").get().count, providerCount);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count, financeCount);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='provider_work_started'").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='provider_work_completed'").get().count, 1);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /aria-label=\{`باز کردن کار بیرونی/);
  assert.match(ui, /name="completionReport"[^>]+required/);
  assert.match(ui, /تصویر یا سند تکمیلی \(اختیاری\)/);
  assert.match(ui, /provider_work_started: "انجام کار ارائه‌دهنده آغاز شد"/);
  assert.match(ui, /provider_work_completed: "کار ارائه‌دهنده تکمیل شد"/);
  assert.match(ui, /فقط خواندنی؛ این مسیر هیچ تراکنش مالی ایجاد نمی‌کند/);
  assert.match(ui, /window\.history\.pushState/);
  assert.match(ui, /window\.history\.back\(\)/);
  assert.match(ui, /event\.key === "Escape"/);
  assert.match(ui, /event\.target === event\.currentTarget/);
  assert.match(ui, /href=\{workspaceHref\}/);
  assert.match(ui, /url\.searchParams\.set\("vehicle", selectedVehicle\.vehicleKey\)/);
  assert.match(ui, /url\.searchParams\.set\("cycle", selectedCycle\.cycleKey\)/);
  assert.match(ui, /url\.searchParams\.set\("view", tab\)/);
  const css = fs.readFileSync(path.join(root, "app", "operational-capture", "operational-capture.css"), "utf8");
  assert.match(css, /\.dialog-close \{[^}]*min-width: 48px;[^}]*min-height: 48px;/s);
  assert.match(css, /\.provider-dialog-backdrop \{[^}]*overflow: hidden;/s);
  assert.match(css, /\.provider-dialog \{[^}]*overflow: visible;/s);
  assert.match(css, /\.provider-detail-grid \{ padding: 8px 10px; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(css, /\.provider-dialog \{[^}]*overflow: auto;/s);
  assert.match(css, /\.capture-shell \{[^}]*overflow-x: clip;/s);
});

test("P0 provider amount rules fail closed, scope is isolated, and unpriced work blocks closeout", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-a", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-operations-b", "ROLE-OPERATIONS", "vehicle", "outside-vehicle");
  const intake = await call(env, "synthetic-operations-a", "/api/p0/vehicles", {
    method: "POST", key: "scope-intake", body: completeIntake({
      fullVin: "JH4KA9650MC012345", plate: "22 ایران 456 ج 78",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const outsider = await call(env, "synthetic-operations-b", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(outsider.status, 403);

  const provider = await call(env, "synthetic-operations-a", "/api/p0/providers", {
    method: "POST", key: "scope-provider", body: { displayName: "پیمانکار مصنوعی محدوده" },
  });
  const fakeZero = await call(env, "synthetic-operations-a", "/api/p0/provider-work", {
    method: "POST", key: "scope-provider-work-zero", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      description: "کار با مبلغ نامعلوم", status: "انجام شده", performedAt: "2026-08-30T09:00:00.000Z",
      amountState: "unpriced", amountRial: 0,
    },
  });
  assert.equal(fakeZero.status, 400);
  const forbiddenKnown = await call(env, "synthetic-operations-a", "/api/p0/provider-work", {
    method: "POST", key: "scope-provider-work-known", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      description: "کار با مبلغ معلوم", status: "انجام شده", performedAt: "2026-08-30T09:00:00.000Z",
      amountState: "known", amountRial: 120000,
    },
  });
  assert.equal(forbiddenKnown.status, 403);
  const unpriced = await call(env, "synthetic-operations-a", "/api/p0/provider-work", {
    method: "POST", key: "scope-provider-work-unpriced", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      description: "کار بدون قیمت واقعی", status: "انجام شده", performedAt: "2026-08-30T09:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  assert.equal(unpriced.status, 201);

  const triggerNames = env.raw.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='r1_g05_closeout_receipts'").all();
  for (const { name } of triggerNames) if (name !== "p0_unpriced_provider_work_closeout_guard") env.raw.exec(`DROP TRIGGER "${name}"`);
  assert.throws(() => env.raw.prepare(`INSERT INTO r1_g05_closeout_receipts
    (id,ownership_cycle_id,idempotency_key,request_fingerprint,financial_snapshot_hash,
     effective_sale_revenue_rial,acquisition_cost_rial,direct_cost_rial,vehicle_profit_rial,
     party_balance_residual_rial,inventory_effect_count,closed_on,created_by_subject_id)
    VALUES ('synthetic-closeout',?,'closeout-key','fingerprint','snapshot',0,0,0,0,0,0,'2026-08-31','synthetic-operations-a')`)
    .run(cycle.cycleKey), /P0_UNPRICED_PROVIDER_WORK_BLOCKS_CLOSEOUT/);
});

test("Operations can open pending tasks and review with a required return note", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-review", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical-review", "ROLE-TECH-ASSIGNED");
  const intake = await call(env, "synthetic-operations-review", "/api/p0/vehicles", {
    method: "POST", key: "review-intake", body: completeIntake({
      fullVin: "1HGCM82633A123456", plate: "44 ایران 567 د 89",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const createPending = async (suffix, title) => {
    const task = await call(env, "synthetic-operations-review", "/api/p0/work-orders", {
      method: "POST", key: `review-task-${suffix}`, body: {
        vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, title,
        description: "نتیجه مصنوعی برای بررسی", assigneeKey: "synthetic-technical-review",
        dueAt: "2026-08-31T12:00:00.000Z", priority: "مهم",
      },
    });
    const taskKey = task.body.workOrder.taskKey;
    const update = await call(env, "synthetic-technical-review", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
      method: "POST", key: `review-progress-${suffix}`, body: {
        progressPercent: 100, result: "نتیجه مصنوعی ثبت شد", performedAt: "2026-08-30T09:00:00.000Z",
      },
    });
    assert.equal(update.status, 201);
    return taskKey;
  };

  const rejectedTaskKey = await createPending("return", "دستورکار نیازمند اصلاح");
  const missingNote = await call(env, "synthetic-operations-review", `/api/p0/work-orders/${encodeURIComponent(rejectedTaskKey)}/reviews`, {
    method: "POST", key: "review-return-missing-note", body: { decision: "rejected", note: "" },
  });
  assert.equal(missingNote.status, 400);
  assert.equal(missingNote.body.error.code, "P0_REVIEW_NOTE_REQUIRED");
  const returned = await call(env, "synthetic-operations-review", `/api/p0/work-orders/${encodeURIComponent(rejectedTaskKey)}/reviews`, {
    method: "POST", key: "review-return-with-note", body: { decision: "rejected", note: "لطفاً نتیجه اندازه‌گیری تکمیل شود" },
  });
  assert.equal(returned.status, 201);
  assert.equal(returned.body.review.status, "برگشت برای اصلاح");

  const acceptedTaskKey = await createPending("accept", "دستورکار آماده تأیید");
  const accepted = await call(env, "synthetic-operations-review", `/api/p0/work-orders/${encodeURIComponent(acceptedTaskKey)}/reviews`, {
    method: "POST", key: "review-accept-without-note", body: { decision: "accepted" },
  });
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.review.status, "تأیید شده");

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /نتایج منتظر بررسی/);
  assert.match(ui, /onOpenTask=\{openTask\}/);
  assert.match(ui, /aria-label=\{`باز کردن دستورکار/);
  assert.match(ui, /بازگشت برای اصلاح/);
  assert.match(ui, /تأیید نتیجه/);
  assert.match(ui, /disabled=\{disabled \|\| !reviewNote\.trim\(\)\}/);
  assert.doesNotMatch(ui, /name=["']taskKey["']/);
});

test("task submit captures its form before async work and resets only while connected", () => {
  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  const taskDesk = ui.slice(ui.indexOf("function TaskDesk"), ui.indexOf("function TaskCard"));
  assert.match(taskDesk, /const formElement = event\.currentTarget/);
  assert.match(taskDesk, /run\(\(\) => create\(formElement\)\)/);
  assert.match(taskDesk, /if \(formElement\.isConnected\) formElement\.reset\(\)/);
  assert.doesNotMatch(taskDesk, /event\.currentTarget\.reset\(\)/);
});

test("returned work can be resubmitted without replacing persisted evidence", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-correction", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical-correction", "ROLE-TECH-ASSIGNED");
  const intake = await call(env, "synthetic-operations-correction", "/api/p0/vehicles", {
    method: "POST", key: "correction-intake", body: completeIntake({
      fullVin: "1HGCM82633A654321", plate: "22 ایران 345 ب 67",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const created = await call(env, "synthetic-operations-correction", "/api/p0/work-orders", {
    method: "POST", key: "correction-task", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, title: "بازبینی مصنوعی",
      description: "مسیر اصلاح و ارسال مجدد", assigneeKey: "synthetic-technical-correction",
      dueAt: "2026-08-31T12:00:00.000Z", priority: "مهم",
    },
  });
  const taskKey = created.body.workOrder.taskKey;
  const initial = await call(env, "synthetic-technical-correction", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
    method: "POST", key: "correction-initial-update", body: {
      progressPercent: 100, result: "نتیجه نخست", performedAt: "2026-08-30T09:00:00.000Z",
    },
  });
  const evidence = await call(env, "synthetic-technical-correction", "/api/p0/evidence", {
    method: "POST", key: "correction-evidence", form: uploadForm("work_order_update", initial.body.update.updateKey, "synthetic-correction-proof.pdf"),
  });
  assert.equal(evidence.status, 201);
  const returned = await call(env, "synthetic-operations-correction", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/reviews`, {
    method: "POST", key: "correction-return", body: { decision: "rejected", note: "نتیجه اندازه‌گیری تکمیل شود" },
  });
  assert.equal(returned.status, 201);

  const beforeResubmit = await call(env, "synthetic-technical-correction", "/api/p0/workspace");
  const returnedTask = beforeResubmit.body.actionCenter.tasks.find((task) => task.taskKey === taskKey);
  assert.equal(returnedTask.status, "برگشت برای اصلاح");
  assert.equal(returnedTask.reviewNote, "نتیجه اندازه‌گیری تکمیل شود");
  assert.equal(returnedTask.evidenceCount, 1);

  const corrected = await call(env, "synthetic-technical-correction", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
    method: "POST", key: "correction-resubmit-without-file", body: {
      progressPercent: 100, result: "نتیجه اصلاح‌شده", performedAt: "2026-08-30T10:00:00.000Z",
    },
  });
  assert.equal(corrected.status, 201);
  const afterResubmit = await call(env, "synthetic-technical-correction", "/api/p0/workspace");
  const pendingTask = afterResubmit.body.actionCenter.tasks.find((task) => task.taskKey === taskKey);
  assert.equal(pendingTask.status, "منتظر بررسی");
  assert.equal(pendingTask.result, "نتیجه اصلاح‌شده");
  assert.equal(pendingTask.evidenceCount, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM p0_attachment_intents WHERE state='available'").get().count, 1);

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /task\.status === "برگشت برای اصلاح" && task\.evidenceCount > 0/);
  assert.match(ui, /required=\{!existingEvidenceCanBeReused\}/);
  assert.match(ui, /یادداشت اصلاح عملیات/);
  assert.match(ui, /مدرک ثبت‌شده قبلی حفظ می‌شود/);
});

test("0042 replays safely and the user workflow contains no raw identifier entry", () => {
  const env = database();
  const migration = fs.readFileSync(path.join(drizzleDir, "0042_p0_operational_capture.sql"), "utf8");
  assert.doesNotThrow(() => env.raw.exec(migration));
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM authorization_capabilities WHERE id LIKE 'p0.%'").get().count, 23);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.doesNotMatch(ui, /name=["'](?:vehicleId|cycleId|taskId|providerId)["']/i);
  assert.doesNotMatch(ui, />\s*(?:R1|G0[1-5]|P0|Release|شناسه داخلی)\s*</i);
  assert.doesNotMatch(ui, /علیرضا|پژمان|مبین|زهرا|مسلم/);
  const worker = fs.readFileSync(path.join(root, "worker", "index.ts"), "utf8");
  assert.match(worker, /handleP0Api/);
  assert.match(worker, /operational-capture/);
  assert.match(worker, /vehicle-action-center/);
  assert.match(worker, /vehicle-workspace/);
  assert.match(worker, /operations-center-v1/);
  assert.match(worker, /\.\.\/src\/vinext-app-entry\.js/);
  assert.match(worker, /vinextApp\.fetch\(request, env, ctx\)/);
  const vinextEntry = fs.readFileSync(path.join(root, "src", "vinext-app-entry.js"), "utf8");
  assert.match(vinextEntry, /vinext\/server\/app-router-entry/);
  assert.doesNotMatch(worker, /assetUrl\.pathname\s*=\s*["']\/operations-center-v1["']/);
  const roleWorkspace = fs.readFileSync(path.join(root, "src", "r1-role-workspace.js"), "utf8");
  assert.match(roleWorkspace, /مرکز اقدام خودرو/);
  assert.match(roleWorkspace, /href: "\/operations-v18"/);
  assert.match(worker, /isolated-synthetic-staging/);
  assert.equal(fs.existsSync(path.join(root, "app", "operations-v18", "page.tsx")), true);
});

test("Operations replaces and soft-deletes evidence without deleting immutable D1 or R2 records", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-evidence", "ROLE-OPERATIONS");
  const intake = await call(env, "synthetic-operations-evidence", "/api/p0/vehicles", {
    method: "POST", key: "evidence-lifecycle-intake", body: completeIntake({
      fullVin: "1N4AL3AP8JC654321", plate: "44 ایران 456 د 78",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-evidence", "/api/p0/providers", {
    method: "POST", key: "evidence-lifecycle-provider", body: { displayName: "ارائه‌دهنده مصنوعی مدرک" },
  });
  const work = await call(env, "synthetic-operations-evidence", "/api/p0/provider-work", {
    method: "POST", key: "evidence-lifecycle-work", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      title: "کار مصنوعی مدرک", description: "فقط برای آزمون چرخه مدرک", status: "برنامه‌ریزی شده",
      referredAt: "2026-08-30T10:00:00.000Z", expectedCompletionAt: "2026-09-01T12:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  assert.equal(work.status, 201);
  const original = await call(env, "synthetic-operations-evidence", "/api/p0/evidence", {
    method: "POST", key: "evidence-lifecycle-original",
    form: uploadForm("provider_work", work.body.providerWork.providerWorkKey, "original-proof.pdf"),
  });
  const originalKey = original.body.attachment.attachmentKey;
  const replacementForm = new FormData();
  replacementForm.set("file", new Blob(["%PDF-1.4 replacement evidence"], { type: "application/pdf" }), "replacement-proof.pdf");
  const replacement = await call(env, "synthetic-operations-evidence",
    `/api/p0/evidence/${encodeURIComponent(originalKey)}/replace`, {
      method: "POST", key: "evidence-lifecycle-replace", form: replacementForm,
    });
  assert.equal(replacement.status, 200);
  const replacementKey = replacement.body.attachment.attachmentKey;
  assert.notEqual(replacementKey, originalKey);
  assert.equal(env.raw.prepare("SELECT lifecycle_state FROM p0_attachment_lifecycle WHERE attachment_id=?")
    .get(originalKey).lifecycle_state, "replaced");
  assert.equal(env.raw.prepare("SELECT supersedes_attachment_id FROM p0_attachment_lifecycle WHERE attachment_id=?")
    .get(replacementKey).supersedes_attachment_id, originalKey);
  assert.equal((await call(env, "synthetic-operations-evidence", original.body.attachment.downloadHref)).status, 404);
  assert.equal((await call(env, "synthetic-operations-evidence", replacement.body.attachment.downloadHref)).status, 200);

  const deleted = await call(env, "synthetic-operations-evidence",
    `/api/p0/evidence/${encodeURIComponent(replacementKey)}`, {
      method: "POST", key: "evidence-lifecycle-delete", body: { reason: "نسخه نهایی دیگری در آینده ثبت می‌شود" },
    });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.objectPreserved, true);
  assert.equal(env.raw.prepare("SELECT lifecycle_state FROM p0_attachment_lifecycle WHERE attachment_id=?")
    .get(replacementKey).lifecycle_state, "deleted");
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM attachments").get().count, 2);
  assert.equal(env.FILES.objects.size, 2);
  assert.equal((await call(env, "synthetic-operations-evidence", replacement.body.attachment.downloadHref)).status, 404);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM p0_audit_events WHERE action IN ('evidence_replaced','evidence_soft_deleted')")
    .get().count, 2);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
});
