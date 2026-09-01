import { changeVehiclePlate } from "./vehicle-intake-v21.js";

const PREFIX = "/api/p0";
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const FILE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav",
  "application/pdf",
]);
const INTAKE_PHOTO_CATEGORIES = new Set(["front", "rear", "driver_side", "passenger_side", "engine_bay", "front_cabin", "rear_cabin"]);

function mp4DurationSeconds(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  for (let index = 4; index + 32 <= bytes.length; index += 1) {
    if (bytes[index] !== 0x6d || bytes[index + 1] !== 0x76 || bytes[index + 2] !== 0x68 || bytes[index + 3] !== 0x64) continue;
    const version = bytes[index + 4];
    const timeScaleOffset = version === 1 ? index + 24 : index + 16;
    const durationOffset = version === 1 ? index + 28 : index + 20;
    if (durationOffset + (version === 1 ? 8 : 4) > bytes.length) return null;
    const timeScale = view.getUint32(timeScaleOffset);
    const duration = version === 1 ? Number(view.getBigUint64(durationOffset)) : view.getUint32(durationOffset);
    return timeScale > 0 && duration > 0 ? duration / timeScale : null;
  }
  return null;
}

function ebmlValue(bytes, index) {
  if (index >= bytes.length) return null;
  let mask = 0x80;
  let width = 1;
  while (width <= 8 && !(bytes[index] & mask)) { mask >>= 1; width += 1; }
  if (width > 8 || index + width > bytes.length) return null;
  let value = bytes[index] & (mask - 1);
  for (let offset = 1; offset < width; offset += 1) value = value * 256 + bytes[index + offset];
  return { value, width };
}

function webmDurationSeconds(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let timecodeScale = 1_000_000;
  let duration = null;
  for (let index = 0; index < bytes.length - 4; index += 1) {
    if (bytes[index] === 0x2a && bytes[index + 1] === 0xd7 && bytes[index + 2] === 0xb1) {
      const size = ebmlValue(bytes, index + 3);
      if (size && size.value > 0 && size.value <= 8 && index + 3 + size.width + size.value <= bytes.length) {
        let value = 0;
        for (let offset = 0; offset < size.value; offset += 1) value = value * 256 + bytes[index + 3 + size.width + offset];
        timecodeScale = value;
      }
    }
    if (bytes[index] === 0x44 && bytes[index + 1] === 0x89) {
      const size = ebmlValue(bytes, index + 2);
      if (!size) continue;
      const offset = index + 2 + size.width;
      if (size.value === 4 && offset + 4 <= bytes.length) duration = view.getFloat32(offset);
      if (size.value === 8 && offset + 8 <= bytes.length) duration = view.getFloat64(offset);
    }
  }
  return Number.isFinite(duration) && duration > 0 && timecodeScale > 0 ? duration * timecodeScale / 1_000_000_000 : null;
}

function videoDurationSeconds(buffer, contentType) {
  return contentType === "video/webm" ? webmDurationSeconds(buffer) : mp4DurationSeconds(buffer);
}

export class PilotOpsV2Error extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "PilotOpsV2Error";
    this.code = code;
    this.status = status;
  }
}

function clean(value, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}

function rows(result) {
  return Array.isArray(result?.results) ? result.results : [];
}

async function all(db, sql, ...bindings) {
  return rows(await db.prepare(sql).bind(...bindings).all());
}

async function first(db, sql, ...bindings) {
  return db.prepare(sql).bind(...bindings).first();
}

function noStore(payload, status = 200) {
  return Response.json(payload, { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
}

function requireCapability(actor, capability) {
  if (!actor.capabilities.has(capability)) {
    throw new PilotOpsV2Error("P0_AUTHORIZATION_DENIED", 403, "این اقدام در دسترسی فعلی شما مجاز نیست");
  }
}

function hasScope(actor, vehicleId, cycleId) {
  return actor.scopes.some((scope) =>
    (scope.kind === "organization" && scope.objectId === actor.organizationId)
    || (scope.kind === "vehicle" && scope.objectId === vehicleId)
    || (scope.kind === "ownership_cycle" && scope.objectId === cycleId));
}

function required(value, label, max = 1000) {
  const result = clean(value, max);
  if (!result) throw new PilotOpsV2Error("P0_VALIDATION_ERROR", 400, `${label} الزامی است`);
  return result;
}

function idempotencyKey(request) {
  return required(request.headers.get("idempotency-key"), "کلید ثبت امن", 180);
}

async function jsonBody(request) {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return value;
  } catch {
    throw new PilotOpsV2Error("P0_INVALID_JSON", 400, "اطلاعات ارسال‌شده معتبر نیست");
  }
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

async function fingerprint(value) {
  return sha256(JSON.stringify(value, Object.keys(value).sort()));
}

async function stableId(prefix, seed) {
  return `${prefix}-${(await sha256(seed)).slice(0, 32)}`;
}

async function activeVehicle(db, actor, vehicleId) {
  const row = await first(db, `SELECT vehicle.id AS vehicle_id,vehicle.name AS vehicle_name,vehicle.plate,
    identity.full_vin,cycle.id AS cycle_id,cycle.status AS cycle_status,cycle.closed_on,
    intake.operational_reference
    FROM vehicles vehicle JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id
    JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id AND cycle.status='فعال' AND cycle.closed_on IS NULL
    LEFT JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id
      AND intake.ownership_cycle_id=cycle.id AND intake.organization_id=? AND intake.deleted_at IS NULL
    WHERE vehicle.id=? AND COALESCE(vehicle.sold,0)=0`, actor.organizationId, vehicleId);
  if (!row) throw new PilotOpsV2Error("P0_ACTIVE_VEHICLE_REQUIRED", 404, "خودروی فعال پیدا نشد");
  if (!hasScope(actor, String(row.vehicle_id), String(row.cycle_id))) {
    throw new PilotOpsV2Error("P0_OBJECT_SCOPE_DENIED", 403, "این خودرو خارج از محدوده دسترسی شماست");
  }
  return row;
}

async function receipt(db, actor, commandType, key, requestFingerprint) {
  const row = await first(db, `SELECT * FROM p0_command_receipts
    WHERE organization_id=? AND command_type=? AND idempotency_key=?`, actor.organizationId, commandType, key);
  if (row && String(row.request_fingerprint) !== requestFingerprint) {
    throw new PilotOpsV2Error("P0_IDEMPOTENCY_CONFLICT", 409, "این کلید قبلاً برای درخواست متفاوتی استفاده شده است");
  }
  return row;
}

function replay(row) {
  if (row?.state !== "completed" || !row.result_json) return null;
  try { return JSON.parse(String(row.result_json)); } catch { return null; }
}

function receiptInsert(db, id, actor, commandType, key, requestFingerprint) {
  return db.prepare(`INSERT INTO p0_command_receipts
    (id,organization_id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?,?,'pending',?)`).bind(id, actor.organizationId, commandType, key, requestFingerprint, actor.subjectId);
}

function receiptComplete(db, id, targetKind, targetId, result) {
  return db.prepare(`UPDATE p0_command_receipts SET state='completed',target_kind=?,target_id=?,result_json=?,completed_at=?
    WHERE id=? AND state='pending'`).bind(targetKind, targetId, JSON.stringify(result), new Date().toISOString(), id);
}

function audit(db, id, actor, action, entityKind, entityId, requestFingerprint, detail = {}, vehicleId = null, cycleId = null) {
  return db.prepare(`INSERT INTO p0_audit_events
    (id,organization_id,actor_subject_id,action,entity_kind,entity_id,vehicle_id,ownership_cycle_id,
     request_fingerprint,detail_json,recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, actor.organizationId, actor.subjectId, action, entityKind, entityId,
      vehicleId, cycleId, requestFingerprint, JSON.stringify(detail), new Date().toISOString());
}

function validateBusinessDate(value) {
  const result = required(value, "تاریخ", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(`${result}T12:00:00Z`))) {
    throw new PilotOpsV2Error("P0_BUSINESS_DATE_INVALID", 400, "تاریخ شمسی تبدیل‌شده معتبر نیست");
  }
  return result;
}

function optionalInstant(value, timeProvided) {
  if (!timeProvided) return null;
  const raw = required(value, "ساعت گزارش", 50);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new PilotOpsV2Error("P0_TIME_INVALID", 400, "ساعت واردشده معتبر نیست");
  return parsed.toISOString();
}

function publicReport(row, links = [], files = []) {
  return {
    reportKey: String(row.id),
    businessDate: String(row.business_date),
    occurredAt: row.occurred_at_utc ? String(row.occurred_at_utc) : null,
    timeProvided: Boolean(Number(row.time_provided)),
    text: String(row.report_text),
    status: String(row.status),
    createdAt: String(row.created_at),
    links,
    files,
  };
}

async function quickReports(env, actor) {
  requireCapability(actor, "p0.quick_report.read");
  const organizationWide = actor.scopes.some((scope) => scope.kind === "organization" && scope.objectId === actor.organizationId);
  const reports = await all(env.DB, `SELECT * FROM p0_quick_reports WHERE organization_id=? AND deleted_at IS NULL
    AND (?=1 OR author_subject_id=?) ORDER BY created_at DESC LIMIT 100`, actor.organizationId, organizationWide ? 1 : 0, actor.subjectId);
  const result = [];
  for (const report of reports) {
    const links = await all(env.DB, `SELECT entity_kind,entity_id,vehicle_id,ownership_cycle_id,created_at
      FROM p0_quick_report_links WHERE report_id=? AND organization_id=? AND deleted_at IS NULL ORDER BY created_at`, report.id, actor.organizationId);
    const files = await all(env.DB, `SELECT id,file_name,content_type,size_bytes,content_sha256,created_at
      FROM p0_operation_files WHERE source_kind='quick_report' AND source_id=? AND organization_id=?
        AND state='available' AND deleted_at IS NULL ORDER BY created_at`, report.id, actor.organizationId);
    result.push(publicReport(report, links.map((link) => ({
      kind: String(link.entity_kind), entityKey: String(link.entity_id),
      vehicleKey: link.vehicle_id ? String(link.vehicle_id) : null,
    })), files.map(publicFile)));
  }
  return noStore({ reports: result });
}

async function createQuickReport(request, env, actor) {
  requireCapability(actor, "p0.quick_report.write");
  const body = await jsonBody(request);
  const timeProvided = Boolean(body.timeProvided);
  const normalized = {
    businessDate: validateBusinessDate(body.businessDate),
    occurredAt: optionalInstant(body.occurredAt, timeProvided),
    timeProvided,
    text: required(body.text, "متن گزارش", 5000),
  };
  const key = idempotencyKey(request);
  const commandType = "p0.quick_report.create";
  const requestFingerprint = await fingerprint(normalized);
  const existing = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const reportId = await stableId("P0-REPORT", `${actor.organizationId}:${actor.subjectId}:${key}`);
  const now = new Date().toISOString();
  const result = { report: publicReport({
    id: reportId, business_date: normalized.businessDate, occurred_at_utc: normalized.occurredAt,
    time_provided: normalized.timeProvided ? 1 : 0, report_text: normalized.text,
    status: "نیازمند تکمیل", created_at: now,
  }) };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint),
    env.DB.prepare(`INSERT INTO p0_quick_reports
      (id,organization_id,author_subject_id,business_date,occurred_at_utc,time_provided,report_text,status,
       created_by_subject_id,updated_by_subject_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,'نیازمند تکمیل',?,?,?,?)`).bind(reportId, actor.organizationId, actor.subjectId,
        normalized.businessDate, normalized.occurredAt, normalized.timeProvided ? 1 : 0, normalized.text,
        actor.subjectId, actor.subjectId, now, now),
    audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:report`), actor,
      "quick_report_created", "quick_report", reportId, requestFingerprint,
      { status: "نیازمند تکمیل", timeProvided: normalized.timeProvided }),
    receiptComplete(env.DB, receiptId, "quick_report", reportId, result),
  ]);
  return noStore(result, 201);
}

async function reportForWrite(db, actor, reportId) {
  const row = await first(db, `SELECT * FROM p0_quick_reports WHERE id=? AND organization_id=? AND deleted_at IS NULL`, reportId, actor.organizationId);
  if (!row) throw new PilotOpsV2Error("P0_RESOURCE_NOT_FOUND", 404, "گزارش پیدا نشد");
  const organizationWide = actor.scopes.some((scope) => scope.kind === "organization" && scope.objectId === actor.organizationId);
  if (!organizationWide && String(row.author_subject_id) !== actor.subjectId) {
    throw new PilotOpsV2Error("P0_OBJECT_SCOPE_DENIED", 403, "این گزارش خارج از محدوده دسترسی شماست");
  }
  return row;
}

async function resolveLink(db, actor, kind, entityId) {
  if (kind === "vehicle") {
    const row = await activeVehicle(db, actor, entityId);
    return { vehicleId: String(row.vehicle_id), cycleId: String(row.cycle_id) };
  }
  if (kind === "work_order") {
    const row = await first(db, `SELECT vehicle_id,ownership_cycle_id FROM p0_work_orders
      WHERE id=? AND organization_id=?`, entityId, actor.organizationId);
    if (!row || !hasScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id))) {
      throw new PilotOpsV2Error("P0_LINK_SCOPE_DENIED", 403, "دستورکار انتخاب‌شده در محدوده سازمان نیست");
    }
    return { vehicleId: String(row.vehicle_id), cycleId: String(row.ownership_cycle_id) };
  }
  if (kind === "person") {
    const row = await first(db, `SELECT person.id FROM people person
      JOIN r1_g05_organization_memberships membership ON membership.subject_id=person.id
      WHERE person.id=? AND person.active=1 AND membership.organization_id=?
        AND membership.disabled_at IS NULL AND membership.revoked_at IS NULL LIMIT 1`, entityId, actor.organizationId);
    if (!row) throw new PilotOpsV2Error("P0_LINK_SCOPE_DENIED", 403, "شخص انتخاب‌شده در محدوده سازمان نیست");
    return { vehicleId: null, cycleId: null };
  }
  if (kind === "provider") {
    const row = await first(db, `SELECT id FROM contact_entities WHERE id=? AND active=1
      AND entity_group IN ('پیمانکار','تامین‌کننده','ارائه‌دهنده خدمت')`, entityId);
    if (!row) throw new PilotOpsV2Error("P0_LINK_SCOPE_DENIED", 403, "ارائه‌دهنده انتخاب‌شده معتبر نیست");
    return { vehicleId: null, cycleId: null };
  }
  throw new PilotOpsV2Error("P0_LINK_KIND_INVALID", 400, "نوع اتصال گزارش معتبر نیست");
}

async function linkQuickReport(request, env, actor, reportId) {
  requireCapability(actor, "p0.quick_report.link");
  await reportForWrite(env.DB, actor, reportId);
  const body = await jsonBody(request);
  const kind = required(body.kind, "نوع اتصال", 40);
  const entityId = required(body.entityKey, "مورد مرتبط", 120);
  const context = await resolveLink(env.DB, actor, kind, entityId);
  const normalized = { reportId, kind, entityId };
  const key = idempotencyKey(request);
  const commandType = "p0.quick_report.link";
  const requestFingerprint = await fingerprint(normalized);
  const existing = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const linkId = await stableId("P0-REPORT-LINK", `${reportId}:${kind}:${entityId}`);
  const now = new Date().toISOString();
  const result = { reportKey: reportId, status: "تکمیل‌شده", link: { kind, entityKey: entityId, vehicleKey: context.vehicleId } };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint),
    env.DB.prepare(`INSERT OR IGNORE INTO p0_quick_report_links
      (id,report_id,organization_id,entity_kind,entity_id,vehicle_id,ownership_cycle_id,linked_by_subject_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(linkId, reportId, actor.organizationId, kind, entityId,
        context.vehicleId, context.cycleId, actor.subjectId, now, now),
    env.DB.prepare(`UPDATE p0_quick_reports SET status='تکمیل‌شده',updated_by_subject_id=?,updated_at=?
      WHERE id=? AND organization_id=? AND deleted_at IS NULL`).bind(actor.subjectId, now, reportId, actor.organizationId),
    audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:link`), actor,
      "quick_report_linked", "quick_report", reportId, requestFingerprint, { kind, entityId }, context.vehicleId, context.cycleId),
    receiptComplete(env.DB, receiptId, "quick_report", reportId, result),
  ]);
  return noStore(result);
}

function safeFileName(value) {
  return required(value, "نام فایل", 180).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-") || "file";
}

function publicFile(row) {
  return {
    fileKey: String(row.id), fileName: String(row.file_name), contentType: String(row.content_type),
    sizeBytes: Number(row.size_bytes), sha256: String(row.content_sha256), createdAt: String(row.created_at),
    downloadHref: `${PREFIX}/operation-files/${encodeURIComponent(String(row.id))}/content`,
    mediaCategory: row.media_category ? String(row.media_category) : null,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
    verified: true,
  };
}

async function operationFileSource(db, actor, sourceKind, sourceId) {
  if (sourceKind === "vehicle_intake") {
    requireCapability(actor, "p0.intake.details.write");
    const row = await first(db, `SELECT id,vehicle_id,ownership_cycle_id FROM p0_vehicle_intakes_v2
      WHERE id=? AND organization_id=? AND deleted_at IS NULL`, sourceId, actor.organizationId);
    if (!row || !hasScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id))) {
      throw new PilotOpsV2Error("P0_OBJECT_SCOPE_DENIED", 403, "پذیرش انتخاب‌شده خارج از محدوده شماست");
    }
    return { vehicleId: String(row.vehicle_id), cycleId: String(row.ownership_cycle_id) };
  }
  if (sourceKind === "quick_report") {
    requireCapability(actor, "p0.quick_report.write");
    await reportForWrite(db, actor, sourceId);
    return { vehicleId: null, cycleId: null };
  }
  throw new PilotOpsV2Error("P0_OPERATION_FILE_SOURCE_INVALID", 400, "محل اتصال فایل معتبر نیست");
}

async function uploadOperationFile(request, env, actor) {
  requireCapability(actor, "p0.operation_file.write");
  if (!env.FILES?.put || !env.FILES?.get) throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  let form;
  try { form = await request.formData(); } catch { throw new PilotOpsV2Error("P0_MULTIPART_REQUIRED", 400, "فایل ارسال نشده است"); }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new PilotOpsV2Error("P0_FILE_REQUIRED", 400, "یک فایل انتخاب کنید");
  if (file.size < 1 || file.size > MAX_FILE_BYTES) throw new PilotOpsV2Error("P0_FILE_SIZE_INVALID", 413, "حجم هر فایل باید کمتر از ۵۰ مگابایت باشد");
  const baseContentType = clean(file.type, 100).toLowerCase().split(";", 1)[0].trim();
  if (!FILE_TYPES.has(baseContentType)) throw new PilotOpsV2Error("P0_FILE_TYPE_INVALID", 415, "نوع این فایل مجاز نیست");
  const sourceKind = required(form.get("sourceKind"), "نوع فایل", 40);
  const sourceId = required(form.get("sourceKey"), "رکورد مرتبط", 120);
  const source = await operationFileSource(env.DB, actor, sourceKind, sourceId);
  const bytes = await file.arrayBuffer();
  let mediaCategory = null;
  let durationSeconds = null;
  if (sourceKind === "vehicle_intake") {
    mediaCategory = required(form.get("mediaCategory"), "دسته فایل پذیرش", 40);
    if (baseContentType.startsWith("image/")) {
      if (!INTAKE_PHOTO_CATEGORIES.has(mediaCategory)) throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته عکس پذیرش معتبر نیست");
    } else if (baseContentType.startsWith("video/")) {
      if (mediaCategory !== "intake_video") throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته فیلم پذیرش معتبر نیست");
      const declaredDuration = Number(form.get("durationSeconds"));
      durationSeconds = videoDurationSeconds(bytes, baseContentType);
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 90
        || !Number.isFinite(declaredDuration) || declaredDuration <= 0 || declaredDuration > 90
        || Math.abs(durationSeconds - declaredDuration) > 2) {
        throw new PilotOpsV2Error("P0_INTAKE_VIDEO_DURATION_INVALID", 400, "فیلم پذیرش باید قابل بررسی و حداکثر ۹۰ ثانیه باشد");
      }
    } else if (baseContentType.startsWith("audio/")) {
      if (mediaCategory !== "intake_audio") throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته صدای پذیرش معتبر نیست");
    } else {
      throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TYPE_INVALID", 415, "در پذیرش فقط عکس، فیلم یا صدای توضیحات مجاز است");
    }
  }
  const contentSha256 = await sha256(bytes);
  const fileName = safeFileName(file.name);
  const key = idempotencyKey(request);
  const commandType = "p0.operation_file.upload";
  const requestFingerprint = await fingerprint({ sourceKind, sourceId, fileName, contentType: file.type, size: file.size,
    contentSha256, mediaCategory, durationSeconds });
  const existing = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const fileId = await stableId("P0-FILE", `${actor.organizationId}:${sourceKind}:${sourceId}:${key}`);
  const objectKey = ["pilot-real", actor.organizationId, sourceKind, sourceId, fileId, fileName]
    .map((part) => encodeURIComponent(String(part))).join("/");
  if (!existing) {
    await env.DB.batch([
      receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint),
      env.DB.prepare(`INSERT INTO p0_operation_files
        (id,command_receipt_id,organization_id,source_kind,source_id,vehicle_id,ownership_cycle_id,object_key,
         file_name,content_type,size_bytes,content_sha256,state,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending_r2',?)`).bind(fileId, receiptId, actor.organizationId,
          sourceKind, sourceId, source.vehicleId, source.cycleId, objectKey, fileName, file.type,
          file.size, contentSha256, actor.subjectId),
    ]);
  }
  let stored = await env.FILES.head?.(objectKey);
  if (!stored || stored.size !== file.size || stored.customMetadata?.sha256 !== contentSha256) {
    stored = await env.FILES.put(objectKey, bytes, {
      httpMetadata: { contentType: file.type },
      customMetadata: { sha256: contentSha256, sourceKind, sourceId, ...(mediaCategory ? { mediaCategory } : {}),
        ...(durationSeconds ? { durationSeconds: String(durationSeconds) } : {}) },
      sha256: contentSha256,
    });
  }
  if (!stored?.version || !stored?.etag) throw new PilotOpsV2Error("P0_FILE_STORAGE_FAILED", 502, "ثبت پایدار فایل کامل نشد");
  const availableAt = new Date().toISOString();
  const result = { file: publicFile({ id: fileId, file_name: fileName, content_type: file.type,
    size_bytes: file.size, content_sha256: contentSha256, created_at: availableAt }) };
  const current = await first(env.DB, "SELECT state FROM p0_operation_files WHERE id=?", fileId);
  if (current?.state !== "available") {
    await env.DB.batch([
      env.DB.prepare(`UPDATE p0_operation_files SET state='available',r2_version=?,r2_etag=?,available_at=?,updated_at=?
        WHERE id=? AND state='pending_r2'`).bind(stored.version, stored.etag, availableAt, availableAt, fileId),
      audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:file`), actor,
        "operation_file_available", "operation_file", fileId, requestFingerprint,
        { sourceKind, contentSha256, sizeBytes: file.size, mediaCategory, durationSeconds }, source.vehicleId, source.cycleId),
      receiptComplete(env.DB, receiptId, "operation_file", fileId, result),
    ]);
  }
  return noStore(result, 201);
}

async function downloadOperationFile(request, env, actor, fileId) {
  requireCapability(actor, "p0.operation_file.read");
  const row = await first(env.DB, `SELECT * FROM p0_operation_files WHERE id=? AND organization_id=?
    AND state='available' AND deleted_at IS NULL`, fileId, actor.organizationId);
  if (!row) throw new PilotOpsV2Error("P0_RESOURCE_NOT_FOUND", 404, "فایل پیدا نشد");
  await operationFileSource(env.DB, actor, String(row.source_kind), String(row.source_id));
  const object = await env.FILES?.get(String(row.object_key));
  if (!object) throw new PilotOpsV2Error("P0_FILE_STORAGE_MISSING", 404, "فایل در فضای نگهداری پیدا نشد");
  return new Response(request.method === "HEAD" ? null : object.body, { headers: {
    "content-type": String(row.content_type),
    "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(String(row.file_name))}`,
    "cache-control": "private, no-store, max-age=0", "x-content-type-options": "nosniff", vary: "cookie",
  } });
}

async function assignPlate(request, env, actor, vehicleId) {
  requireCapability(actor, "p0.vehicle.intake");
  await activeVehicle(env.DB, actor, vehicleId);
  const body = await jsonBody(request);
  const normalized = { vehicleId, plate: required(body.plate, "پلاک", 100), occurredAt: required(body.occurredAt, "زمان ثبت پلاک", 50) };
  const key = idempotencyKey(request);
  const commandType = "p0.vehicle.plate.assign";
  const requestFingerprint = await fingerprint(normalized);
  const existing = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  const response = await changeVehiclePlate(env, {
    id: actor.subjectId, fullName: actor.roleLabel, canRegisterVehicle: true, canOperate: true,
  }, vehicleId, normalized);
  const payload = await response.json();
  if (!response.ok) throw new PilotOpsV2Error(payload?.code || "P0_PLATE_ASSIGN_FAILED", response.status, payload?.error || "ثبت پلاک کامل نشد");
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const result = { vehicleKey: vehicleId, plate: payload.plate, operationalReference: payload.operationalAlias };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint),
    audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:plate`), actor,
      "vehicle_plate_assigned", "vehicle", vehicleId, requestFingerprint, { plate: payload.plate }, vehicleId, payload.ownershipCycleId),
    receiptComplete(env.DB, receiptId, "vehicle", vehicleId, result),
  ]);
  return noStore(result, 201);
}

export async function intakeDetails(db, actor, vehicleId, cycleId) {
  if (!actor.capabilities.has("p0.intake.details.read")) return null;
  const intake = await first(db, `SELECT * FROM p0_vehicle_intakes_v2 WHERE organization_id=? AND vehicle_id=?
    AND ownership_cycle_id=? AND deleted_at IS NULL`, actor.organizationId, vehicleId, cycleId);
  if (!intake) return null;
  const details = await first(db, `SELECT vehicle_type_code,vehicle_type_label,description,insurance_expires_on,
    CASE WHEN fuel_card_pin IS NULL THEN 0 ELSE 1 END AS fuel_card_pin_set,technical_inspection_expires_on
    FROM p0_vehicle_intake_details WHERE intake_id=? AND organization_id=?`, intake.id, actor.organizationId);
  const items = await all(db, `SELECT category,item_code,item_label,note FROM p0_vehicle_intake_items
    WHERE intake_id=? AND organization_id=? AND deleted_at IS NULL ORDER BY category,item_label`, intake.id, actor.organizationId);
  const files = await all(db, `SELECT file.id,file.file_name,file.content_type,file.size_bytes,file.content_sha256,file.created_at,
      json_extract(audit.detail_json,'$.mediaCategory') AS media_category,
      json_extract(audit.detail_json,'$.durationSeconds') AS duration_seconds
    FROM p0_operation_files file LEFT JOIN p0_audit_events audit
      ON audit.organization_id=file.organization_id AND audit.entity_kind='operation_file'
      AND audit.entity_id=file.id AND audit.action='operation_file_available'
    WHERE file.source_kind='vehicle_intake' AND file.source_id=? AND file.organization_id=?
      AND file.state='available' AND file.deleted_at IS NULL ORDER BY file.created_at`, intake.id, actor.organizationId);
  return {
    intakeKey: String(intake.id), operationalReference: String(intake.operational_reference),
    businessDate: String(intake.business_date), occurredAt: intake.occurred_at_utc ? String(intake.occurred_at_utc) : null,
    timeProvided: Boolean(Number(intake.time_provided)),
    vehicleType: details ? { code: String(details.vehicle_type_code), label: String(details.vehicle_type_label) } : null,
    description: details?.description ? String(details.description) : null,
    documents: items.filter((item) => item.category === "document").map((item) => ({
      code: item.item_code, label: item.item_label,
      note: item.item_code === "insurance" && details?.insurance_expires_on
        ? `پایان اعتبار: ${details.insurance_expires_on}`
        : item.item_code === "technical_inspection" && details?.technical_inspection_expires_on
          ? `پایان اعتبار: ${details.technical_inspection_expires_on}`
          : item.item_code === "fuel_card" && Number(details?.fuel_card_pin_set) === 1 ? "رمز ثبت شده: ••••" : item.note,
    })),
    belongings: items.filter((item) => item.category === "belonging").map((item) => ({ code: item.item_code, label: item.item_label, note: item.note })),
    files: files.map(publicFile),
  };
}

export async function handlePilotOpsV2(request, env, actor) {
  const url = new URL(request.url);
  if (url.pathname === `${PREFIX}/quick-reports` && ["GET", "HEAD"].includes(request.method)) return quickReports(env, actor);
  if (url.pathname === `${PREFIX}/quick-reports` && request.method === "POST") return createQuickReport(request, env, actor);
  const linkMatch = url.pathname.match(/^\/api\/p0\/quick-reports\/([^/]+)\/links$/);
  if (linkMatch && request.method === "POST") return linkQuickReport(request, env, actor, decodeURIComponent(linkMatch[1]));
  if (url.pathname === `${PREFIX}/operation-files` && request.method === "POST") return uploadOperationFile(request, env, actor);
  const fileMatch = url.pathname.match(/^\/api\/p0\/operation-files\/([^/]+)\/content$/);
  if (fileMatch && ["GET", "HEAD"].includes(request.method)) return downloadOperationFile(request, env, actor, decodeURIComponent(fileMatch[1]));
  const plateMatch = url.pathname.match(/^\/api\/p0\/vehicles\/([^/]+)\/plate$/);
  if (plateMatch && request.method === "POST") return assignPlate(request, env, actor, decodeURIComponent(plateMatch[1]));
  return null;
}
