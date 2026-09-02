import { changeVehiclePlate } from "./vehicle-intake-v21.js";

const PREFIX = "/api/p0";
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_INTAKE_PHOTO_BYTES = 15 * 1024 * 1024;
// The immutable pilot migration caps p0_operation_files.size_bytes at 50 MiB.
const MAX_INTAKE_VIDEO_BYTES = MAX_FILE_BYTES;
const MAX_INTAKE_MEDIA_BYTES = 250 * 1024 * 1024;
const MAX_DERIVATIVE_BYTES = 256 * 1024;
const FILE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav",
  "application/pdf",
]);
const INTAKE_PHOTO_CATEGORIES = new Set(["front", "rear", "driver_side", "passenger_side", "engine_bay", "front_cabin", "rear_cabin"]);
const INTAKE_DERIVATIVE_KINDS = new Set(["thumbnail", "poster"]);

function mp4DurationSeconds(buffer) {
  const view = new DataView(buffer);
  const typeAt = (offset) => String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3),
  );
  const boxAt = (offset, end) => {
    if (offset + 8 > end) return null;
    let size = view.getUint32(offset);
    const type = typeAt(offset + 4);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) return null;
      const extended = view.getBigUint64(offset + 8);
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      size = Number(extended);
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) return null;
    return { type, size, headerSize };
  };
  const movieHeaderDuration = (offset, end) => {
    if (offset + 20 > end) return null;
    const version = view.getUint8(offset);
    if (version !== 0 && version !== 1) return null;
    const timeScaleOffset = version === 1 ? offset + 20 : offset + 12;
    const durationOffset = version === 1 ? offset + 24 : offset + 16;
    if (durationOffset + (version === 1 ? 8 : 4) > end) return null;
    const timeScale = view.getUint32(timeScaleOffset);
    const duration = version === 1 ? Number(view.getBigUint64(durationOffset)) : view.getUint32(durationOffset);
    return timeScale > 0 && duration > 0 ? duration / timeScale : null;
  };
  const findDuration = (start, end, insideMovie = false) => {
    for (let offset = start; offset + 8 <= end;) {
      const box = boxAt(offset, end);
      if (!box) return null;
      const payloadStart = offset + box.headerSize;
      const boxEnd = offset + box.size;
      if (box.type === "mvhd" && (insideMovie || start === 0)) return movieHeaderDuration(payloadStart, boxEnd);
      if (box.type === "moov") {
        const duration = findDuration(payloadStart, boxEnd, true);
        if (duration != null) return duration;
      }
      offset = boxEnd;
    }
    return null;
  };
  try {
    return findDuration(0, buffer.byteLength);
  } catch {
    return null;
  }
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

function hasMediaSignature(buffer, contentType) {
  const bytes = new Uint8Array(buffer);
  if (contentType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.length >= 8
    && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte);
  if (contentType === "image/webp") return bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (["image/heic", "image/heif"].includes(contentType)) {
    const brand = bytes.length >= 12 ? String.fromCharCode(...bytes.slice(8, 12)) : "";
    return ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand);
  }
  if (["video/mp4", "video/quicktime"].includes(contentType)) {
    return bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === "ftyp";
  }
  if (contentType === "video/webm") return bytes.length >= 4
    && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  return true;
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
  return sha256(stableJson(value));
}

function stableJson(value) {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(",")}]`;
  return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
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
    JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id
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
  const contentType = String(row.content_type);
  const fileKey = String(row.id);
  return {
    fileKey, fileName: String(row.file_name), contentType,
    sizeBytes: Number(row.size_bytes), sha256: String(row.content_sha256), createdAt: String(row.created_at),
    downloadHref: `${PREFIX}/operation-files/${encodeURIComponent(fileKey)}/content`,
    thumbnailHref: contentType.toLowerCase().startsWith("image/")
      ? `${PREFIX}/operation-files/${encodeURIComponent(fileKey)}/thumbnail` : null,
    posterHref: contentType.toLowerCase().startsWith("video/")
      ? `${PREFIX}/operation-files/${encodeURIComponent(fileKey)}/poster` : null,
    mediaCategory: row.media_category ? String(row.media_category) : null,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
    verified: true,
  };
}

async function operationFileSource(db, actor, sourceKind, sourceId, { write = true } = {}) {
  if (sourceKind === "vehicle_intake") {
    requireCapability(actor, write ? "p0.intake.details.write" : "p0.intake.details.read");
    const row = await first(db, `SELECT id,vehicle_id,ownership_cycle_id FROM p0_vehicle_intakes_v2
      WHERE id=? AND organization_id=? AND deleted_at IS NULL`, sourceId, actor.organizationId);
    if (!row || !hasScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id))) {
      throw new PilotOpsV2Error("P0_OBJECT_SCOPE_DENIED", 403, "پذیرش انتخاب‌شده خارج از محدوده شماست");
    }
    return { vehicleId: String(row.vehicle_id), cycleId: String(row.ownership_cycle_id) };
  }
  if (sourceKind === "quick_report") {
    requireCapability(actor, write ? "p0.quick_report.write" : "p0.quick_report.read");
    if (write) {
      await reportForWrite(db, actor, sourceId);
    } else {
      const report = await first(db, `SELECT author_subject_id FROM p0_quick_reports
        WHERE id=? AND organization_id=? AND deleted_at IS NULL`, sourceId, actor.organizationId);
      const organizationWide = actor.scopes.some((scope) => scope.kind === "organization" && scope.objectId === actor.organizationId);
      if (!report || (!organizationWide && String(report.author_subject_id) !== actor.subjectId)) {
        throw new PilotOpsV2Error("P0_OBJECT_SCOPE_DENIED", 403, "این فایل خارج از محدوده شماست");
      }
    }
    return { vehicleId: null, cycleId: null };
  }
  throw new PilotOpsV2Error("P0_OPERATION_FILE_SOURCE_INVALID", 400, "محل اتصال فایل معتبر نیست");
}

function stableClientKey(value, label) {
  const key = required(value, label, 180);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,179}$/.test(key)) {
    throw new PilotOpsV2Error("P0_IDEMPOTENCY_KEY_INVALID", 400, `${label} معتبر نیست`);
  }
  return key;
}

function baseContentType(value) {
  return clean(value, 100).toLowerCase().split(";", 1)[0].trim();
}

function validatedFileSize(file) {
  if (typeof file?.size !== "number" || !Number.isSafeInteger(file.size) || file.size < 0) {
    throw new PilotOpsV2Error("P0_FILE_SIZE_METADATA_INVALID", 400, "اطلاعات حجم فایل معتبر یا قابل خواندن نیست");
  }
  if (file.size === 0) {
    throw new PilotOpsV2Error("P0_FILE_SIZE_INVALID", 400, "فایل انتخاب‌شده خالی است");
  }
  return file.size;
}

export function validateStagedIntakeMediaMetadata(file, mediaCategoryInput) {
  const sizeBytes = validatedFileSize(file);
  const contentType = baseContentType(file?.type);
  const mediaCategory = required(mediaCategoryInput, "دسته فایل پذیرش", 40);
  if (!FILE_TYPES.has(contentType)) {
    throw new PilotOpsV2Error("P0_FILE_TYPE_INVALID", 415, "نوع این فایل مجاز نیست");
  }
  if (contentType.startsWith("image/")) {
    if (!INTAKE_PHOTO_CATEGORIES.has(mediaCategory)) {
      throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته عکس پذیرش معتبر نیست");
    }
    if (sizeBytes > MAX_INTAKE_PHOTO_BYTES) {
      throw new PilotOpsV2Error("P0_INTAKE_PHOTO_SIZE_INVALID", 413, "حجم هر عکس پذیرش باید حداکثر ۱۵ مگابایت باشد");
    }
    return { kind: "image", contentType, mediaCategory, sizeBytes };
  }
  if (contentType.startsWith("video/")) {
    if (mediaCategory !== "intake_video") {
      throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته فیلم پذیرش معتبر نیست");
    }
    if (sizeBytes > MAX_INTAKE_VIDEO_BYTES) {
      throw new PilotOpsV2Error("P0_INTAKE_VIDEO_SIZE_INVALID", 413, "فیلم پذیرش باید حداکثر ۵۰ مگابایت باشد");
    }
    return { kind: "video", contentType, mediaCategory, sizeBytes };
  }
  throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TYPE_INVALID", 415, "در صف پذیرش فقط عکس یا فیلم مجاز است");
}

function decodeMetadataText(value, fallback = "") {
  try { return decodeURIComponent(String(value || fallback)); } catch { return String(fallback); }
}

async function draftObjectPaths(actor, submissionKey, uploadKey) {
  const draftId = await stableId("P0-INTAKE-DRAFT", `${actor.organizationId}:${actor.subjectId}:${submissionKey}`);
  const uploadId = await stableId("P0-INTAKE-UPLOAD", `${draftId}:${uploadKey}`);
  const prefix = ["pilot-real", actor.organizationId, "vehicle_intake_draft", actor.subjectId, draftId]
    .map((part) => encodeURIComponent(String(part))).join("/");
  const original = `${prefix}/${encodeURIComponent(uploadId)}/original`;
  return {
    draftId, uploadId, prefix, original,
    thumbnail: `${original}.thumbnail.webp`,
    poster: `${original}.poster.webp`,
  };
}

const STAGED_FILE_LIFECYCLE_COMMAND = "p0.operation_file.staged_lifecycle";

async function acquireStagedFileLifecycle(env, actor, paths, intent) {
  const lifecycleKey = paths.uploadId;
  const requestFingerprint = await fingerprint({ draftId: paths.draftId, uploadId: paths.uploadId, ...intent });
  let existing = await receipt(env.DB, actor, STAGED_FILE_LIFECYCLE_COMMAND, lifecycleKey, requestFingerprint);
  if (!existing) {
    const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${STAGED_FILE_LIFECYCLE_COMMAND}:${lifecycleKey}`);
    try {
      await receiptInsert(env.DB, receiptId, actor, STAGED_FILE_LIFECYCLE_COMMAND, lifecycleKey, requestFingerprint).run();
      existing = { id: receiptId, state: "pending", request_fingerprint: requestFingerprint };
    } catch (error) {
      existing = await receipt(env.DB, actor, STAGED_FILE_LIFECYCLE_COMMAND, lifecycleKey, requestFingerprint);
      if (!existing) throw error;
    }
  }
  return { receipt: existing, result: replay(existing), requestFingerprint };
}

function replacementKeys(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) {
    throw new PilotOpsV2Error("P0_REPLACEMENT_FILES_INVALID", 400, "فایل‌های جایگزین‌شونده معتبر نیستند");
  }
  const result = [...new Set(value.map((item) => clean(item, 120)).filter(Boolean))];
  if (result.length !== value.length || result.length > 20) {
    throw new PilotOpsV2Error("P0_REPLACEMENT_FILES_INVALID", 400, "فایل‌های جایگزین‌شونده معتبر نیستند");
  }
  return result;
}

async function listedDraftOriginalBytes(bucket, prefix, excludeKey = "") {
  if (!bucket?.list) throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "بررسی ظرفیت فضای نگهداری در دسترس نیست");
  let cursor;
  let total = 0;
  do {
    const page = await bucket.list({ prefix: `${prefix}/`, limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const object of page?.objects || []) {
      if (String(object.key) !== excludeKey && String(object.key).endsWith("/original")) total += Number(object.size || 0);
    }
    cursor = page?.truncated ? String(page.cursor || "") : "";
  } while (cursor);
  return total;
}

function stagedFilePayload(metadata, paths, { replayed = false, derivativeKind = null } = {}) {
  const contentType = String(metadata.contentType || "application/octet-stream");
  return {
    draftFile: {
      uploadKey: String(metadata.uploadKey || ""),
      fileName: decodeMetadataText(metadata.fileNameEncoded, "file"),
      contentType,
      sizeBytes: Number(metadata.sizeBytes || 0),
      sha256: String(metadata.sha256 || ""),
      mediaCategory: metadata.mediaCategory ? String(metadata.mediaCategory) : null,
      durationSeconds: metadata.durationSeconds ? Number(metadata.durationSeconds) : null,
      state: derivativeKind ? "derivative_staged" : "staged",
      derivativeKind,
      thumbnailStaged: derivativeKind === "thumbnail",
      posterStaged: derivativeKind === "poster",
      objectIdentity: paths.uploadId,
    },
    replayed,
  };
}

export async function verifyStagedIntakeMedia(env, actor, submissionKeyInput, manifest) {
  if (!env.FILES?.head) throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  const submissionKey = stableClientKey(submissionKeyInput, "کلید پیش‌نویس");
  let totalBytes = 0;
  for (const item of manifest.filter((entry) => entry.kind === "image" || entry.kind === "video")) {
    const uploadKey = stableClientKey(item.uploadKey, "کلید فایل");
    const paths = await draftObjectPaths(actor, submissionKey, uploadKey);
    const original = await env.FILES.head(paths.original);
    const metadata = original?.customMetadata || {};
    const contentType = baseContentType(metadata.baseContentType || metadata.contentType || "");
    const sizeBytes = Number(original?.size || 0);
    if (!original || !original.version || !(original.etag || original.httpEtag)
      || metadata.draftId !== paths.draftId || metadata.uploadKey !== uploadKey
      || metadata.createdBySubjectId !== actor.subjectId || metadata.organizationId !== actor.organizationId
      || contentType !== item.contentType || String(metadata.mediaCategory || "") !== item.category
      || sizeBytes !== item.sizeBytes) {
      throw new PilotOpsV2Error("P0_STAGED_MEDIA_REQUIRED", 409, "فایل پذیرش باید پیش از ثبت به‌طور کامل ارسال و تأیید شود");
    }
    const expectedDerivative = item.kind === "image" ? "thumbnail" : "poster";
    const derivative = await env.FILES.head(paths[expectedDerivative]);
    if (!derivative || !derivative.version || !(derivative.etag || derivative.httpEtag)
      || derivative.customMetadata?.derivativeKind !== expectedDerivative
      || derivative.customMetadata?.parentSha256 !== metadata.sha256) {
      throw new PilotOpsV2Error("P0_MEDIA_DERIVATIVE_REQUIRED", 409, "پیش‌نمایش سبک رسانه پذیرش کامل نشده است");
    }
    totalBytes += sizeBytes;
  }
  if (totalBytes > MAX_INTAKE_MEDIA_BYTES) {
    throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TOTAL_INVALID", 413, "مجموع رسانه‌های هر پذیرش باید حداکثر ۲۵۰ مگابایت باشد");
  }
  return true;
}

const RAW_STAGE_FORMAT = "raw-binary-v1";

function rawStageHeader(request, name, maxLength, label, { optional = false } = {}) {
  const value = request.headers.get(name);
  if (value == null || value === "") {
    if (optional) return "";
    throw new PilotOpsV2Error("P0_RAW_UPLOAD_HEADER_REQUIRED", 400, `${label} در درخواست فایل ارسال نشده است`);
  }
  if (value.length > maxLength || /[\r\n\u0000]/.test(value)) {
    throw new PilotOpsV2Error("P0_RAW_UPLOAD_HEADER_INVALID", 400, `${label} در درخواست فایل معتبر نیست`);
  }
  return value;
}

function decodedRawFileName(value) {
  let decoded;
  try { decoded = decodeURIComponent(value); } catch {
    throw new PilotOpsV2Error("P0_RAW_UPLOAD_HEADER_INVALID", 400, "نام فایل در درخواست معتبر نیست");
  }
  return safeFileName(decoded);
}

async function stagedUploadInput(request) {
  const rawFormat = request.headers.get("x-p0-upload-format");
  if (rawFormat == null) {
    let form;
    try { form = await request.formData(); } catch {
      throw new PilotOpsV2Error("P0_MULTIPART_REQUIRED", 400, "فایل ارسال نشده است");
    }
    return {
      submissionKey: form.get("submissionKey"), uploadKey: form.get("uploadKey"),
      file: form.get("file"), mediaCategory: form.get("mediaCategory"),
      durationSeconds: form.get("durationSeconds"), derivativeKind: form.get("derivativeKind"),
      parentUploadKey: form.get("parentUploadKey"),
    };
  }
  if (rawFormat !== RAW_STAGE_FORMAT) {
    throw new PilotOpsV2Error("P0_RAW_UPLOAD_FORMAT_INVALID", 400, "نسخه ارسال مستقیم فایل پشتیبانی نمی‌شود");
  }
  const contentTypeHeader = request.headers.get("content-type");
  if (!contentTypeHeader) {
    throw new PilotOpsV2Error("P0_FILE_TYPE_REQUIRED", 400, "نوع فایل در درخواست ارسال نشده است");
  }
  if (contentTypeHeader.length > 100) {
    throw new PilotOpsV2Error("P0_FILE_TYPE_INVALID", 415, "نوع این فایل مجاز نیست");
  }
  const contentType = baseContentType(contentTypeHeader);
  if (!contentType) {
    throw new PilotOpsV2Error("P0_FILE_TYPE_REQUIRED", 400, "نوع فایل در درخواست ارسال نشده است");
  }
  const submissionKey = rawStageHeader(request, "x-p0-submission-key", 180, "کلید پیش‌نویس");
  const uploadKey = rawStageHeader(request, "x-p0-upload-key", 180, "کلید فایل");
  const fileName = decodedRawFileName(rawStageHeader(request, "x-p0-file-name", 2048, "نام فایل"));
  const mediaCategory = rawStageHeader(request, "x-p0-media-category", 40, "دسته فایل پذیرش");
  const durationSeconds = rawStageHeader(request, "x-p0-duration-seconds", 30, "مدت فیلم", { optional: true });
  const derivativeKind = rawStageHeader(request, "x-p0-derivative-kind", 20, "نوع پیش‌نمایش", { optional: true });
  const parentUploadKey = rawStageHeader(request, "x-p0-parent-upload-key", 180, "کلید فایل اصلی", { optional: true });
  // A single materialization keeps the 50 MiB ceiling safely below the Worker
  // memory budget; wrapping request.blob() and then copying to ArrayBuffer would
  // retain two complete representations while hashing and writing to R2.
  const bytes = await request.arrayBuffer();
  const file = {
    name: fileName,
    type: contentType,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes,
  };
  return {
    submissionKey, uploadKey, file, mediaCategory, durationSeconds, derivativeKind, parentUploadKey,
  };
}

async function stageOperationFile(request, env, actor) {
  requireCapability(actor, "p0.operation_file.write");
  requireCapability(actor, "p0.intake.details.write");
  if (!env.FILES?.put || !env.FILES?.head || !env.FILES?.list) {
    throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  }
  const input = await stagedUploadInput(request);
  const submissionKey = stableClientKey(input.submissionKey, "کلید پیش‌نویس");
  const uploadKey = stableClientKey(input.uploadKey, "کلید فایل");
  const derivativeKind = clean(input.derivativeKind, 20).toLowerCase() || null;
  const parentUploadKey = derivativeKind
    ? stableClientKey(input.parentUploadKey, "کلید فایل اصلی") : uploadKey;
  if (derivativeKind && !INTAKE_DERIVATIVE_KINDS.has(derivativeKind)) {
    throw new PilotOpsV2Error("P0_DERIVATIVE_KIND_INVALID", 400, "نوع پیش‌نمایش فایل معتبر نیست");
  }
  const file = input.file;
  if (!file || typeof file.arrayBuffer !== "function") throw new PilotOpsV2Error("P0_FILE_REQUIRED", 400, "یک فایل انتخاب کنید");
  const fileSize = validatedFileSize(file);
  const paths = await draftObjectPaths(actor, submissionKey, parentUploadKey);
  const contentType = baseContentType(file.type);

  if (derivativeKind) {
    if (contentType !== "image/webp" || fileSize > MAX_DERIVATIVE_BYTES) {
      throw new PilotOpsV2Error("P0_DERIVATIVE_INVALID", 413, "پیش‌نمایش باید WebP و حداکثر ۲۵۶ کیلوبایت باشد");
    }
    const bytes = await file.arrayBuffer();
    if (!hasMediaSignature(bytes, contentType)) {
      throw new PilotOpsV2Error("P0_DERIVATIVE_INVALID", 415, "محتوای پیش‌نمایش با نوع فایل مطابقت ندارد");
    }
    const contentSha256 = await sha256(bytes);
    const original = await env.FILES.head(paths.original);
    if (!original) throw new PilotOpsV2Error("P0_STAGED_ORIGINAL_REQUIRED", 409, "ابتدا فایل اصلی را ارسال کنید");
    const originalType = String(original.customMetadata?.contentType || "");
    if ((derivativeKind === "thumbnail" && !originalType.startsWith("image/"))
      || (derivativeKind === "poster" && !originalType.startsWith("video/"))) {
      throw new PilotOpsV2Error("P0_DERIVATIVE_KIND_MISMATCH", 400, "پیش‌نمایش با نوع فایل اصلی سازگار نیست");
    }
    const derivativeKey = paths[derivativeKind];
    const requestFingerprint = await fingerprint({ derivativeKind, parentUploadKey, contentType, size: fileSize, contentSha256 });
    const existing = await env.FILES.head(derivativeKey);
    if (existing) {
      if (Number(existing.size) !== fileSize || existing.customMetadata?.fingerprint !== requestFingerprint) {
        throw new PilotOpsV2Error("P0_IDEMPOTENCY_CONFLICT", 409, "این کلید پیش‌نمایش قبلاً برای فایل متفاوتی استفاده شده است");
      }
      return noStore(stagedFilePayload({ ...existing.customMetadata, sizeBytes: existing.size }, paths,
        { replayed: true, derivativeKind }));
    }
    await env.FILES.put(derivativeKey, bytes, {
      httpMetadata: { contentType: "image/webp" },
      customMetadata: {
        fingerprint: requestFingerprint, sha256: contentSha256, contentType: "image/webp",
        sizeBytes: String(fileSize), derivativeKind, parentSha256: String(original.customMetadata?.sha256 || ""),
        fileNameEncoded: encodeURIComponent(safeFileName(file.name)), uploadKey: parentUploadKey,
      },
      sha256: contentSha256,
    });
    const verified = await env.FILES.head(derivativeKey);
    if (!verified || !verified.version || !(verified.etag || verified.httpEtag)
      || Number(verified.size) !== fileSize || verified.customMetadata?.fingerprint !== requestFingerprint) {
      throw new PilotOpsV2Error("P0_FILE_STORAGE_FAILED", 502, "ثبت و تأیید پیش‌نمایش کامل نشد");
    }
    return noStore(stagedFilePayload({ ...verified.customMetadata, sizeBytes: verified.size }, paths, { derivativeKind }), 201);
  }

  const metadata = validateStagedIntakeMediaMetadata(file, input.mediaCategory);
  const { mediaCategory } = metadata;
  const declaredDurationText = metadata.kind === "video" ? clean(input.durationSeconds, 30) : "";
  const declaredDuration = declaredDurationText ? Number(declaredDurationText) : null;
  if (declaredDuration != null
    && (!Number.isFinite(declaredDuration) || declaredDuration <= 0 || declaredDuration > 90)) {
    throw new PilotOpsV2Error("P0_INTAKE_VIDEO_DURATION_INVALID", 400, "فیلم پذیرش باید قابل بررسی و حداکثر ۹۰ ثانیه باشد");
  }
  const bytes = await file.arrayBuffer();
  let durationSeconds = null;
  if (metadata.kind === "image") {
    if (!hasMediaSignature(bytes, contentType)) throw new PilotOpsV2Error("P0_INTAKE_MEDIA_SIGNATURE_INVALID", 415, "محتوای عکس با نوع فایل مطابقت ندارد");
  } else {
    durationSeconds = videoDurationSeconds(bytes, contentType);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 90
      || (declaredDuration != null && Math.abs(durationSeconds - declaredDuration) > 2)) {
      throw new PilotOpsV2Error("P0_INTAKE_VIDEO_DURATION_INVALID", 400, "فیلم پذیرش باید قابل بررسی و حداکثر ۹۰ ثانیه باشد");
    }
    if (!hasMediaSignature(bytes, contentType)) throw new PilotOpsV2Error("P0_INTAKE_MEDIA_SIGNATURE_INVALID", 415, "محتوای فیلم با نوع فایل مطابقت ندارد");
  }
  const contentSha256 = await sha256(bytes);
  const fileName = safeFileName(file.name);
  const requestFingerprint = await fingerprint({ submissionKey, uploadKey, fileName, contentType, size: fileSize,
    contentSha256, mediaCategory, durationSeconds });
  const existing = await env.FILES.head(paths.original);
  if (existing) {
    if (Number(existing.size) !== fileSize || existing.customMetadata?.fingerprint !== requestFingerprint) {
      throw new PilotOpsV2Error("P0_IDEMPOTENCY_CONFLICT", 409, "این کلید فایل قبلاً برای محتوای متفاوتی استفاده شده است");
    }
    return noStore(stagedFilePayload({ ...existing.customMetadata, sizeBytes: existing.size }, paths, { replayed: true }));
  }
  const currentDraftBytes = await listedDraftOriginalBytes(env.FILES, paths.prefix, paths.original);
  if (currentDraftBytes + fileSize > MAX_INTAKE_MEDIA_BYTES) {
    throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TOTAL_INVALID", 413, "مجموع رسانه‌های هر پذیرش باید حداکثر ۲۵۰ مگابایت باشد");
  }
  await env.FILES.put(paths.original, bytes, {
    httpMetadata: { contentType: file.type },
    customMetadata: {
      fingerprint: requestFingerprint, sha256: contentSha256, contentType: file.type,
      baseContentType: contentType, sizeBytes: String(fileSize), mediaCategory,
      ...(durationSeconds ? { durationSeconds: String(durationSeconds) } : {}),
      fileNameEncoded: encodeURIComponent(fileName), uploadKey, draftId: paths.draftId,
      createdBySubjectId: actor.subjectId, organizationId: actor.organizationId,
    },
    sha256: contentSha256,
  });
  const verified = await env.FILES.head(paths.original);
  if (!verified || !verified.version || !(verified.etag || verified.httpEtag)
    || Number(verified.size) !== fileSize || verified.customMetadata?.fingerprint !== requestFingerprint) {
    throw new PilotOpsV2Error("P0_FILE_STORAGE_FAILED", 502, "ثبت و تأیید فایل کامل نشد");
  }
  return noStore(stagedFilePayload({ ...verified.customMetadata, sizeBytes: verified.size }, paths), 201);
}

async function discardStagedOperationFile(request, env, actor) {
  requireCapability(actor, "p0.operation_file.write");
  requireCapability(actor, "p0.intake.details.write");
  if (!env.FILES?.head || !env.FILES?.delete) {
    throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  }
  const body = await jsonBody(request);
  const submissionKey = stableClientKey(body.submissionKey, "کلید پیش‌نویس");
  const uploadKey = stableClientKey(body.uploadKey, "کلید فایل");
  const reason = required(body.reason, "دلیل حذف فایل موقت", 500);
  const key = idempotencyKey(request);
  const commandType = "p0.operation_file.stage.discard";
  // Discard is a terminal operation for one staged upload. A repeated UI path may
  // supply a different human-readable reason, but it must still replay safely.
  const requestFingerprint = await fingerprint({ submissionKey, uploadKey });
  const existingReceipt = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existingReceipt);
  if (previous) return noStore({ ...previous, replayed: true });

  const paths = await draftObjectPaths(actor, submissionKey, uploadKey);
  const linkedFile = await first(env.DB, `SELECT id FROM p0_operation_files WHERE object_key=? LIMIT 1`, paths.original);
  if (linkedFile) {
    throw new PilotOpsV2Error("P0_STAGED_FILE_ALREADY_CONFIRMED", 409,
      "این فایل به پرونده متصل شده است و از مسیر پاک‌سازی پیش‌نویس حذف نمی‌شود");
  }
  const lifecycle = await acquireStagedFileLifecycle(env, actor, paths, { action: "discard" });
  const linkedAfterLock = await first(env.DB, `SELECT id FROM p0_operation_files WHERE object_key=? LIMIT 1`, paths.original);
  if (linkedAfterLock) {
    throw new PilotOpsV2Error("P0_STAGED_FILE_ALREADY_CONFIRMED", 409,
      "این فایل به پرونده متصل شده است و از مسیر پاک‌سازی پیش‌نویس حذف نمی‌شود");
  }

  const original = await env.FILES.head(paths.original);
  if (original && (original.customMetadata?.draftId !== paths.draftId
    || original.customMetadata?.uploadKey !== uploadKey
    || original.customMetadata?.createdBySubjectId !== actor.subjectId
    || original.customMetadata?.organizationId !== actor.organizationId)) {
    throw new PilotOpsV2Error("P0_OBJECT_SCOPE_DENIED", 403, "این فایل موقت خارج از محدوده شماست");
  }
  const candidates = [paths.original, paths.thumbnail, paths.poster];
  const existingObjects = [];
  for (const objectKey of candidates) if (await env.FILES.head(objectKey)) existingObjects.push(objectKey);
  for (const objectKey of existingObjects) await env.FILES.delete(objectKey);

  const result = { discarded: true, uploadKey, deletedObjects: existingObjects.length, reason };
  const receiptId = existingReceipt?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const statements = [];
  if (!existingReceipt) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
  statements.push(
    receiptComplete(env.DB, String(lifecycle.receipt.id), "staged_file", paths.uploadId, result),
    receiptComplete(env.DB, receiptId, "staged_file", paths.uploadId, result),
  );
  await env.DB.batch(statements);
  return noStore({ ...result, replayed: Boolean(lifecycle.result) });
}

async function uploadOperationFile(request, env, actor) {
  requireCapability(actor, "p0.operation_file.write");
  if (!env.FILES?.put || !env.FILES?.get) throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  let form;
  try { form = await request.formData(); } catch { throw new PilotOpsV2Error("P0_MULTIPART_REQUIRED", 400, "فایل ارسال نشده است"); }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new PilotOpsV2Error("P0_FILE_REQUIRED", 400, "یک فایل انتخاب کنید");
  if (file.size < 1 || file.size > MAX_FILE_BYTES) throw new PilotOpsV2Error("P0_FILE_SIZE_INVALID", 413, "حجم هر فایل باید کمتر از ۵۰ مگابایت باشد");
  const normalizedContentType = baseContentType(file.type);
  if (!FILE_TYPES.has(normalizedContentType)) throw new PilotOpsV2Error("P0_FILE_TYPE_INVALID", 415, "نوع این فایل مجاز نیست");
  const sourceKind = required(form.get("sourceKind"), "نوع فایل", 40);
  const sourceId = required(form.get("sourceKey"), "رکورد مرتبط", 120);
  const submissionKey = clean(form.get("submissionKey"), 180) || null;
  const source = await operationFileSource(env.DB, actor, sourceKind, sourceId);
  const bytes = await file.arrayBuffer();
  let mediaCategory = null;
  let durationSeconds = null;
  if (sourceKind === "vehicle_intake") {
    mediaCategory = required(form.get("mediaCategory"), "دسته فایل پذیرش", 40);
    if (normalizedContentType.startsWith("image/")) {
      if (!INTAKE_PHOTO_CATEGORIES.has(mediaCategory)) throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته عکس پذیرش معتبر نیست");
      if (file.size > MAX_INTAKE_PHOTO_BYTES) throw new PilotOpsV2Error("P0_INTAKE_PHOTO_SIZE_INVALID", 413, "حجم هر عکس پذیرش باید حداکثر ۱۵ مگابایت باشد");
    } else if (normalizedContentType.startsWith("video/")) {
      if (mediaCategory !== "intake_video") throw new PilotOpsV2Error("P0_INTAKE_MEDIA_CATEGORY_INVALID", 400, "دسته فیلم پذیرش معتبر نیست");
      const declaredDuration = Number(form.get("durationSeconds"));
      durationSeconds = videoDurationSeconds(bytes, normalizedContentType);
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 90
        || !Number.isFinite(declaredDuration) || declaredDuration <= 0 || declaredDuration > 90
        || Math.abs(durationSeconds - declaredDuration) > 2) {
        throw new PilotOpsV2Error("P0_INTAKE_VIDEO_DURATION_INVALID", 400, "فیلم پذیرش باید قابل بررسی و حداکثر ۹۰ ثانیه باشد");
      }
    } else if (normalizedContentType.startsWith("audio/")) {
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
    contentSha256, mediaCategory, durationSeconds, submissionKey });
  const existing = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  if (sourceKind === "vehicle_intake") {
    const total = await first(env.DB, `SELECT COALESCE(SUM(size_bytes),0) AS total_bytes FROM p0_operation_files
      WHERE organization_id=? AND source_kind='vehicle_intake' AND source_id=? AND deleted_at IS NULL`, actor.organizationId, sourceId);
    if (Number(total?.total_bytes || 0) + file.size > MAX_INTAKE_MEDIA_BYTES) {
      throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TOTAL_INVALID", 413, "مجموع رسانه‌های هر پذیرش باید حداکثر ۲۵۰ مگابایت باشد");
    }
  }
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
        ...(submissionKey ? { submissionKey } : {}),
        ...(durationSeconds ? { durationSeconds: String(durationSeconds) } : {}) },
      sha256: contentSha256,
    });
  }
  if (!stored?.version || !stored?.etag) throw new PilotOpsV2Error("P0_FILE_STORAGE_FAILED", 502, "ثبت پایدار فایل کامل نشد");
  const availableAt = new Date().toISOString();
  const result = { file: publicFile({ id: fileId, file_name: fileName, content_type: file.type,
    size_bytes: file.size, content_sha256: contentSha256, created_at: availableAt,
    media_category: mediaCategory, duration_seconds: durationSeconds }) };
  const current = await first(env.DB, "SELECT state FROM p0_operation_files WHERE id=?", fileId);
  if (current?.state !== "available") {
    await env.DB.batch([
      env.DB.prepare(`UPDATE p0_operation_files SET state='available',r2_version=?,r2_etag=?,available_at=?,updated_at=?
        WHERE id=? AND state='pending_r2'`).bind(stored.version, stored.etag, availableAt, availableAt, fileId),
      audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:file`), actor,
        "operation_file_available", "operation_file", fileId, requestFingerprint,
        { sourceKind, sourceId, submissionKey, contentSha256, sizeBytes: file.size, mediaCategory, durationSeconds }, source.vehicleId, source.cycleId),
      receiptComplete(env.DB, receiptId, "operation_file", fileId, result),
    ]);
  }
  return noStore(result, 201);
}

async function finalizeOperationFile(request, env, actor) {
  requireCapability(actor, "p0.operation_file.write");
  if (!env.FILES?.head) throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  const body = await jsonBody(request);
  const submissionKey = stableClientKey(body.submissionKey, "کلید پیش‌نویس");
  const uploadKey = stableClientKey(body.uploadKey, "کلید فایل");
  const sourceId = required(body.sourceKey, "پذیرش مرتبط", 120);
  const replaceFileKeys = replacementKeys(body.replaceFileKeys);
  const source = await operationFileSource(env.DB, actor, "vehicle_intake", sourceId, { write: true });
  const paths = await draftObjectPaths(actor, submissionKey, uploadKey);
  const original = await env.FILES.head(paths.original);
  const metadata = original?.customMetadata || {};
  if (!original || !original.version || !(original.etag || original.httpEtag)
    || metadata.draftId !== paths.draftId || metadata.createdBySubjectId !== actor.subjectId
    || metadata.organizationId !== actor.organizationId || metadata.uploadKey !== uploadKey) {
    throw new PilotOpsV2Error("P0_STAGED_FILE_NOT_FOUND", 404, "فایل ارسال‌شده برای این پیش‌نویس پیدا نشد");
  }
  const contentType = String(metadata.contentType || "");
  const normalizedContentType = baseContentType(metadata.baseContentType || contentType);
  const sizeBytes = Number(original.size || metadata.sizeBytes || 0);
  const contentSha256 = String(metadata.sha256 || "");
  const mediaCategory = required(metadata.mediaCategory, "دسته فایل پذیرش", 40);
  const durationSeconds = metadata.durationSeconds ? Number(metadata.durationSeconds) : null;
  if (!/^[0-9a-f]{64}$/.test(contentSha256) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
    throw new PilotOpsV2Error("P0_STAGED_FILE_INTEGRITY_FAILED", 409, "هویت فایل ارسال‌شده قابل تأیید نیست");
  }
  let derivativeKind;
  if (normalizedContentType.startsWith("image/")) {
    if (!INTAKE_PHOTO_CATEGORIES.has(mediaCategory) || sizeBytes > MAX_INTAKE_PHOTO_BYTES) {
      throw new PilotOpsV2Error("P0_INTAKE_PHOTO_SIZE_INVALID", 413, "عکس پذیرش معتبر نیست");
    }
    derivativeKind = "thumbnail";
  } else if (normalizedContentType.startsWith("video/")) {
    if (mediaCategory !== "intake_video" || sizeBytes > MAX_INTAKE_VIDEO_BYTES
      || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 90) {
      throw new PilotOpsV2Error("P0_INTAKE_VIDEO_DURATION_INVALID", 400, "فیلم پذیرش معتبر نیست");
    }
    derivativeKind = "poster";
  } else {
    throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TYPE_INVALID", 415, "نوع رسانه پذیرش معتبر نیست");
  }
  const derivative = await env.FILES.head(paths[derivativeKind]);
  if (!derivative || !derivative.version || !(derivative.etag || derivative.httpEtag)
    || Number(derivative.size || 0) < 1 || Number(derivative.size) > MAX_DERIVATIVE_BYTES
    || derivative.customMetadata?.derivativeKind !== derivativeKind
    || derivative.customMetadata?.parentSha256 !== contentSha256) {
    throw new PilotOpsV2Error("P0_MEDIA_DERIVATIVE_REQUIRED", 409,
      derivativeKind === "thumbnail" ? "پیش‌نمایش سبک عکس کامل نشده است" : "پوستر سبک فیلم کامل نشده است");
  }
  const fileId = await stableId("P0-FILE", `${actor.organizationId}:vehicle_intake:${sourceId}:${paths.draftId}:${paths.uploadId}`);
  const existingFile = await first(env.DB, `SELECT file.*,
      json_extract(audit.detail_json,'$.mediaCategory') AS media_category,
      json_extract(audit.detail_json,'$.durationSeconds') AS duration_seconds
    FROM p0_operation_files file LEFT JOIN p0_audit_events audit
      ON audit.organization_id=file.organization_id AND audit.entity_kind='operation_file'
      AND audit.entity_id=file.id AND audit.action='operation_file_available'
    WHERE file.id=? AND file.organization_id=?`, fileId, actor.organizationId);
  if (existingFile) {
    if (String(existingFile.source_id) !== sourceId || String(existingFile.object_key) !== paths.original) {
      throw new PilotOpsV2Error("P0_IDEMPOTENCY_CONFLICT", 409, "فایل قبلاً به پذیرش متفاوتی متصل شده است");
    }
    if (existingFile.deleted_at) throw new PilotOpsV2Error("P0_OPERATION_FILE_ARCHIVED", 409, "فایل قبلاً از پرونده بایگانی شده است");
    return noStore({ file: publicFile({ ...existingFile, thumbnail_available: derivativeKind === "thumbnail",
      poster_available: derivativeKind === "poster" }), replayed: true });
  }
  let replacements = [];
  let replacementBytes = 0;
  if (replaceFileKeys.length) {
    replacements = await all(env.DB, `SELECT file.id,file.size_bytes,
        json_extract(audit.detail_json,'$.mediaCategory') AS media_category
      FROM p0_operation_files file LEFT JOIN p0_audit_events audit
        ON audit.organization_id=file.organization_id AND audit.entity_kind='operation_file'
        AND audit.entity_id=file.id AND audit.action='operation_file_available'
      WHERE file.organization_id=? AND file.source_kind='vehicle_intake' AND file.source_id=?
        AND file.deleted_at IS NULL AND file.state='available'
        AND file.id IN (${replaceFileKeys.map(() => "?").join(",")})`,
    actor.organizationId, sourceId, ...replaceFileKeys);
    if (replacements.length !== replaceFileKeys.length
      || replacements.some((item) => String(item.media_category || "") !== mediaCategory)) {
      throw new PilotOpsV2Error("P0_REPLACEMENT_FILES_INVALID", 409,
        "فایل جایگزین باید متعلق به همین پذیرش و همان دسته رسانه باشد");
    }
    replacementBytes = replacements.reduce((sum, item) => sum + Number(item.size_bytes || 0), 0);
  }
  const currentTotal = await first(env.DB, `SELECT COALESCE(SUM(size_bytes),0) AS total_bytes FROM p0_operation_files
    WHERE organization_id=? AND source_kind='vehicle_intake' AND source_id=? AND deleted_at IS NULL`, actor.organizationId, sourceId);
  if (Math.max(0, Number(currentTotal?.total_bytes || 0) - replacementBytes) + sizeBytes > MAX_INTAKE_MEDIA_BYTES) {
    throw new PilotOpsV2Error("P0_INTAKE_MEDIA_TOTAL_INVALID", 413, "مجموع رسانه‌های هر پذیرش باید حداکثر ۲۵۰ مگابایت باشد");
  }
  const key = idempotencyKey(request);
  const commandType = "p0.operation_file.finalize";
  const requestFingerprint = await fingerprint({ submissionKey, uploadKey, sourceId, objectKey: paths.original,
    contentSha256, sizeBytes, mediaCategory, durationSeconds, derivativeKind, replaceFileKeys });
  const existingReceipt = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existingReceipt);
  if (previous) return noStore({ ...previous, replayed: true });
  const lifecycle = await acquireStagedFileLifecycle(env, actor, paths, {
    action: "finalize", sourceId, replaceFileKeys,
  });
  const receiptId = existingReceipt?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const availableAt = new Date().toISOString();
  const fileName = decodeMetadataText(metadata.fileNameEncoded, "intake-media");
  const result = { file: publicFile({
    id: fileId, file_name: fileName, content_type: contentType, size_bytes: sizeBytes,
    content_sha256: contentSha256, created_at: availableAt, media_category: mediaCategory,
    duration_seconds: durationSeconds, thumbnail_available: derivativeKind === "thumbnail",
    poster_available: derivativeKind === "poster",
  }), replacedFileKeys: replacements.map((item) => String(item.id)) };
  const statements = [];
  if (!existingReceipt) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
  statements.push(
    env.DB.prepare(`INSERT INTO p0_operation_files
      (id,command_receipt_id,organization_id,source_kind,source_id,vehicle_id,ownership_cycle_id,object_key,
       file_name,content_type,size_bytes,content_sha256,state,r2_version,r2_etag,created_by_subject_id,available_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'available',?,?,?,?,?)`).bind(fileId, receiptId, actor.organizationId,
      "vehicle_intake", sourceId, source.vehicleId, source.cycleId, paths.original, fileName, contentType,
      sizeBytes, contentSha256, String(original.version), String(original.etag || original.httpEtag),
      actor.subjectId, availableAt, availableAt),
    audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:file`), actor,
      "operation_file_available", "operation_file", fileId, requestFingerprint,
      { sourceKind: "vehicle_intake", sourceId, submissionKey, contentSha256, sizeBytes, mediaCategory, durationSeconds,
        previewKind: derivativeKind, derivativeSizeBytes: Number(derivative.size), fileRole: "original", replaceFileKeys }, source.vehicleId, source.cycleId),
  );
  for (const replacement of replacements) {
    const replacementId = String(replacement.id);
    statements.push(
      env.DB.prepare(`UPDATE p0_operation_files SET deleted_at=?,deleted_by_subject_id=?,updated_at=?
        WHERE id=? AND organization_id=? AND source_kind='vehicle_intake' AND source_id=? AND deleted_at IS NULL`)
        .bind(availableAt, actor.subjectId, availableAt, replacementId, actor.organizationId, sourceId),
      audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:replacement:${replacementId}`), actor,
        "operation_file_archived", "operation_file", replacementId, requestFingerprint,
        { reason: "جایگزینی با رسانه تأییدشده", replacementFileId: fileId, r2Preserved: true }, source.vehicleId, source.cycleId),
    );
  }
  statements.push(
    receiptComplete(env.DB, String(lifecycle.receipt.id), "operation_file", fileId, result),
    receiptComplete(env.DB, receiptId, "operation_file", fileId, result),
  );
  await env.DB.batch(statements);
  return noStore(result, 201);
}

async function softDeleteOperationFile(request, env, actor, fileId) {
  requireCapability(actor, "p0.operation_file.write");
  const row = await first(env.DB, `SELECT * FROM p0_operation_files WHERE id=? AND organization_id=?`, fileId, actor.organizationId);
  if (!row) throw new PilotOpsV2Error("P0_RESOURCE_NOT_FOUND", 404, "فایل پیدا نشد");
  await operationFileSource(env.DB, actor, String(row.source_kind), String(row.source_id), { write: true });
  const body = await jsonBody(request);
  const reason = required(body.reason, "دلیل حذف فایل", 500);
  if (String(row.source_kind) === "vehicle_intake" && /^(image|video)\//i.test(String(row.content_type))) {
    const remaining = await first(env.DB, `SELECT COUNT(*) AS count FROM p0_operation_files
      WHERE organization_id=? AND source_kind='vehicle_intake' AND source_id=? AND id<>?
        AND deleted_at IS NULL AND state='available' AND (content_type LIKE 'image/%' OR content_type LIKE 'video/%')`,
    actor.organizationId, row.source_id, fileId);
    if (Number(remaining?.count || 0) < 1) {
      throw new PilotOpsV2Error("P0_INTAKE_MEDIA_REQUIRED", 409, "حداقل یک عکس یا یک فیلم باید در پذیرش باقی بماند");
    }
  }
  const key = idempotencyKey(request);
  const commandType = "p0.operation_file.soft_delete";
  const requestFingerprint = await fingerprint({ fileId, reason });
  const existing = await receipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = replay(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  if (row.deleted_at) return noStore({ fileKey: fileId, deleted: true, r2Preserved: true, replayed: true });
  const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const deletedAt = new Date().toISOString();
  const result = { fileKey: fileId, deleted: true, r2Preserved: true };
  const statements = [];
  if (!existing) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
  statements.push(
    env.DB.prepare(`UPDATE p0_operation_files SET deleted_at=?,deleted_by_subject_id=?,updated_at=?
      WHERE id=? AND organization_id=? AND deleted_at IS NULL`).bind(deletedAt, actor.subjectId, deletedAt, fileId, actor.organizationId),
    audit(env.DB, await stableId("P0-AUDIT", `${receiptId}:file-archived`), actor,
      "operation_file_archived", "operation_file", fileId, requestFingerprint,
      { reason, r2Preserved: true }, row.vehicle_id ? String(row.vehicle_id) : null,
      row.ownership_cycle_id ? String(row.ownership_cycle_id) : null),
    receiptComplete(env.DB, receiptId, "operation_file", fileId, result),
  );
  await env.DB.batch(statements);
  return noStore(result);
}

function requestedByteRange(value, totalBytes) {
  if (!value) return { offset: 0, length: totalBytes, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(value).trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalBytes - suffix);
    end = totalBytes - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : totalBytes - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= totalBytes) return null;
    end = Math.min(end, totalBytes - 1);
  }
  return { offset: start, length: end - start + 1, partial: true };
}

async function downloadOperationFile(request, env, actor, fileId, representation = "content") {
  requireCapability(actor, "p0.operation_file.read");
  const row = await first(env.DB, `SELECT * FROM p0_operation_files WHERE id=? AND organization_id=?
    AND state='available' AND deleted_at IS NULL`, fileId, actor.organizationId);
  if (!row) throw new PilotOpsV2Error("P0_RESOURCE_NOT_FOUND", 404, "فایل پیدا نشد");
  await operationFileSource(env.DB, actor, String(row.source_kind), String(row.source_id), { write: false });
  if (!env.FILES?.head || !env.FILES?.get) throw new PilotOpsV2Error("P0_FILE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری فایل در دسترس نیست");
  const originalKey = String(row.object_key);
  const objectKey = representation === "thumbnail" ? `${originalKey}.thumbnail.webp`
    : representation === "poster" ? `${originalKey}.poster.webp` : originalKey;
  if (representation === "thumbnail" && !String(row.content_type).toLowerCase().startsWith("image/")) {
    throw new PilotOpsV2Error("P0_RESOURCE_NOT_FOUND", 404, "پیش‌نمایش عکس پیدا نشد");
  }
  if (representation === "poster" && !String(row.content_type).toLowerCase().startsWith("video/")) {
    throw new PilotOpsV2Error("P0_RESOURCE_NOT_FOUND", 404, "پوستر فیلم پیدا نشد");
  }
  const head = await env.FILES.head(objectKey);
  if (!head) {
    throw new PilotOpsV2Error("P0_FILE_STORAGE_MISSING", 404,
      representation === "content" ? "فایل در فضای نگهداری پیدا نشد" : "پیش‌نمایش سبک فایل هنوز ایجاد نشده است");
  }
  const totalBytes = Number(head.size || (representation === "content" ? row.size_bytes : 0));
  const range = requestedByteRange(request.headers.get("range"), totalBytes);
  if (!range) {
    return new Response(null, { status: 416, headers: {
      "accept-ranges": "bytes", "content-range": `bytes */${totalBytes}`, "cache-control": "private, no-store, max-age=0",
    } });
  }
  const contentType = representation === "content" ? String(row.content_type) : "image/webp";
  const headers = new Headers({
    "content-type": contentType,
    "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(representation === "content"
      ? String(row.file_name) : `${String(row.file_name)}.${representation}.webp`)}`,
    "content-length": String(range.length), "accept-ranges": "bytes",
    "cache-control": "private, no-store, max-age=0", "x-content-type-options": "nosniff", vary: "cookie",
  });
  const etag = head.httpEtag || (head.etag ? `"${String(head.etag).replace(/^"|"$/g, "")}"` : "");
  if (etag) headers.set("etag", etag);
  if (range.partial) headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${totalBytes}`);
  if (request.method === "HEAD") return new Response(null, { status: range.partial ? 206 : 200, headers });
  const object = await env.FILES.get(objectKey, range.partial ? { range: { offset: range.offset, length: range.length } } : undefined);
  if (!object) throw new PilotOpsV2Error("P0_FILE_STORAGE_MISSING", 404, "فایل در فضای نگهداری پیدا نشد");
  return new Response(object.body, { status: range.partial ? 206 : 200, headers });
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
  if (url.pathname === `${PREFIX}/operation-files/stage` && request.method === "PUT") return stageOperationFile(request, env, actor);
  if (url.pathname === `${PREFIX}/operation-files/stage/discard` && request.method === "POST") return discardStagedOperationFile(request, env, actor);
  if (url.pathname === `${PREFIX}/operation-files/finalize` && request.method === "POST") return finalizeOperationFile(request, env, actor);
  if (url.pathname === `${PREFIX}/operation-files` && request.method === "POST") return uploadOperationFile(request, env, actor);
  const fileMatch = url.pathname.match(/^\/api\/p0\/operation-files\/([^/]+)\/(content|thumbnail|poster)$/);
  if (fileMatch && ["GET", "HEAD"].includes(request.method)) {
    return downloadOperationFile(request, env, actor, decodeURIComponent(fileMatch[1]), fileMatch[2]);
  }
  const deleteMatch = url.pathname.match(/^\/api\/p0\/operation-files\/([^/]+)\/delete$/);
  if (deleteMatch && request.method === "POST") return softDeleteOperationFile(request, env, actor, decodeURIComponent(deleteMatch[1]));
  const plateMatch = url.pathname.match(/^\/api\/p0\/vehicles\/([^/]+)\/plate$/);
  if (plateMatch && request.method === "POST") return assignPlate(request, env, actor, decodeURIComponent(plateMatch[1]));
  return null;
}
