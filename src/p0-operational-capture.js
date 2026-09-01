import { createOrReopenVehicleAsset, prepareVehiclePlateChange } from "./vehicle-intake-v21.js";
import { normalizeIdentityDigits, normalizeVin, parseIranianPlate, validFullVin } from "./vehicle-identity-v21.js";
import { handlePilotOpsV2, intakeDetails, PilotOpsV2Error, verifyStagedIntakeMedia } from "./pilot-operations-v2.js";

const PREFIX = "/api/p0";
const WORKSPACE_CAPABILITY = "p0.workspace.access";
const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
const EVIDENCE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

class P0Error extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function cleanText(value, maxLength = 1000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

const WINDOWS_1252_BYTES = new Map([
  ["€", 0x80], ["‚", 0x82], ["ƒ", 0x83], ["„", 0x84], ["…", 0x85], ["†", 0x86], ["‡", 0x87],
  ["ˆ", 0x88], ["‰", 0x89], ["Š", 0x8a], ["‹", 0x8b], ["Œ", 0x8c], ["Ž", 0x8e], ["‘", 0x91],
  ["’", 0x92], ["“", 0x93], ["”", 0x94], ["•", 0x95], ["–", 0x96], ["—", 0x97], ["˜", 0x98],
  ["™", 0x99], ["š", 0x9a], ["›", 0x9b], ["œ", 0x9c], ["ž", 0x9e], ["Ÿ", 0x9f],
]);

function cleanPersianText(value, maxLength = 3000) {
  const text = cleanText(value, maxLength);
  if (!/[ØÙÛÚ]/.test(text)) return text;
  const bytes = [];
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code <= 0xff) bytes.push(code);
    else if (WINDOWS_1252_BYTES.has(character)) bytes.push(WINDOWS_1252_BYTES.get(character));
    else return text;
  }
  try {
    const repaired = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)).trim();
    return /[\u0600-\u06ff]/.test(repaired) ? repaired.slice(0, maxLength) : text;
  } catch {
    return text;
  }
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
  return Response.json(payload, {
    status,
    headers: {
      "cache-control": "private, no-store, max-age=0",
      "content-type": "application/json; charset=utf-8",
      vary: "cookie",
    },
  });
}

function errorResponse(error) {
  if (error instanceof P0Error || error instanceof PilotOpsV2Error) {
    return noStore({ error: { code: error.code, message: error.message } }, error.status);
  }
  console.log(JSON.stringify({
    event: "p0_operational_capture_error",
    message: String(error?.message || error),
  }));
  return noStore({ error: { code: "P0_INTERNAL_ERROR", message: "فضای عملیاتی موقتاً در دسترس نیست" } }, 500);
}

function requireValue(value, field, maxLength = 1000) {
  const result = cleanText(value, maxLength);
  if (!result) throw new P0Error("P0_VALIDATION_ERROR", 400, `${field} الزامی است`);
  return result;
}

function instant(value, field) {
  const raw = requireValue(value, field, 50);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new P0Error("P0_VALIDATION_ERROR", 400, `${field} معتبر نیست`);
  return parsed.toISOString();
}

async function bodyJson(request) {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return value;
  } catch {
    throw new P0Error("P0_INVALID_JSON", 400, "اطلاعات ارسال‌شده معتبر نیست");
  }
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

async function objectHash(value) {
  const ordered = stableJson(value);
  return sha256(ordered);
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

function idempotencyKey(request) {
  const key = cleanText(request.headers.get("idempotency-key"), 180);
  if (!key) throw new P0Error("P0_IDEMPOTENCY_KEY_REQUIRED", 400, "برای ثبت امن، کلید تکرارناپذیر درخواست لازم است");
  return key;
}

async function authorityFor(db, subjectId, now) {
  const authorityRows = await all(db, [
    "SELECT membership.id AS membership_id,membership.organization_id,",
    "assignment.id AS assignment_id,role.id AS role_id,role.label_fa AS role_label",
    "FROM r1_g05_organization_memberships membership",
    "JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id",
    "JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1",
    "JOIN authorization_role_capabilities workspace_grant",
    "ON workspace_grant.role_id=role.id AND workspace_grant.capability_id=?",
    "WHERE membership.subject_id=? AND membership.valid_from<=?",
    "AND (membership.valid_to IS NULL OR membership.valid_to>?)",
    "AND membership.disabled_at IS NULL AND membership.revoked_at IS NULL",
    "AND assignment.valid_from<=? AND (assignment.valid_to IS NULL OR assignment.valid_to>?)",
    "AND assignment.revoked_at IS NULL",
    "ORDER BY membership.valid_from DESC,assignment.valid_from DESC LIMIT 2",
  ].join(" "), WORKSPACE_CAPABILITY, subjectId, now, now, now, now);
  if (authorityRows.length !== 1) throw new P0Error("P0_AUTHORIZATION_DENIED", 403, "دسترسی عملیاتی برای این حساب فعال نیست");
  const authority = authorityRows[0];
  const capabilities = new Set((await all(db, [
    "SELECT grant_row.capability_id FROM authorization_role_capabilities grant_row",
    "JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id",
    "WHERE grant_row.role_id=? ORDER BY grant_row.capability_id",
  ].join(" "), authority.role_id)).map((row) => String(row.capability_id)));
  const scopes = await all(db, [
    "SELECT scope_kind,object_id FROM r1_g05_membership_object_scopes",
    "WHERE membership_id=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>?)",
    "AND revoked_at IS NULL ORDER BY scope_kind,object_id",
  ].join(" "), authority.membership_id, now, now);
  if (!capabilities.has(WORKSPACE_CAPABILITY) || scopes.length === 0) {
    throw new P0Error("P0_AUTHORIZATION_DENIED", 403, "محدوده دسترسی عملیاتی برای این حساب فعال نیست");
  }
  return {
    subjectId: String(subjectId),
    membershipId: String(authority.membership_id),
    organizationId: String(authority.organization_id),
    roleId: String(authority.role_id),
    roleLabel: String(authority.role_label),
    capabilities,
    scopes: scopes.map((scope) => ({ kind: String(scope.scope_kind), objectId: String(scope.object_id) })),
    now,
  };
}

function requireCapability(actor, capability) {
  if (!actor.capabilities.has(capability)) {
    throw new P0Error("P0_AUTHORIZATION_DENIED", 403, "این اقدام در دسترسی فعلی شما مجاز نیست");
  }
}

function hasObjectScope(actor, vehicleId, cycleId) {
  return actor.scopes.some((scope) =>
    (scope.kind === "organization" && scope.objectId === actor.organizationId)
    || (scope.kind === "vehicle" && scope.objectId === vehicleId)
    || (scope.kind === "ownership_cycle" && scope.objectId === cycleId));
}

async function vehicleCycle(db, actor, vehicleId, cycleId, { allowAssigned = false } = {}) {
  const row = await first(db, [
    "SELECT vehicle.id AS vehicle_id,vehicle.name AS vehicle_name,vehicle.plate,vehicle.model_year,vehicle.color,vehicle.status AS vehicle_status,",
    "identity.full_vin,identity.identity_status,cycle.id AS cycle_id,cycle.cycle_number,cycle.cycle_type,",
    "cycle.opened_on,cycle.closed_on,cycle.status AS cycle_status,intake.operational_reference,profile.plate_type_code",
    "FROM vehicles vehicle JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id",
    "JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id AND intake.ownership_cycle_id=cycle.id",
    "AND intake.organization_id=? AND intake.deleted_at IS NULL",
    "LEFT JOIN vehicle_plate_assignments plate_assignment ON plate_assignment.vehicle_id=vehicle.id",
    "AND plate_assignment.ownership_cycle_id=cycle.id AND plate_assignment.valid_to IS NULL AND plate_assignment.status='فعال'",
    "LEFT JOIN vehicle_plate_assignment_profiles profile ON profile.plate_assignment_id=plate_assignment.id",
    "WHERE vehicle.id=? AND cycle.id=?",
  ].join(" "), actor.organizationId, vehicleId, cycleId);
  if (!row) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "خودرو یا چرخه انتخاب‌شده پیدا نشد");
  if (actor.roleId === "ROLE-OPERATIONS" && (row.closed_on || String(row.cycle_status) !== "فعال")) {
    throw new P0Error("P0_CURRENT_CYCLE_REQUIRED", 403, "فقط پرونده دوره فعال و جاری در دسترس عملیات است");
  }
  if (!hasObjectScope(actor, String(row.vehicle_id), String(row.cycle_id))) {
    const assigned = allowAssigned && await first(db, [
      "SELECT 1 AS allowed FROM p0_work_orders WHERE vehicle_id=? AND ownership_cycle_id=?",
      "AND organization_id=? AND assignee_subject_id=? LIMIT 1",
    ].join(" "), vehicleId, cycleId, actor.organizationId, actor.subjectId);
    if (!assigned) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این پرونده خارج از محدوده دسترسی شماست");
  }
  return row;
}

function vehicleLabel(row) {
  const reference = row.plate ? `پلاک ${row.plate}` : cleanText(row.operational_reference, 100) || "بدون پلاک";
  return [cleanText(row.vehicle_name, 160) || "خودرو", reference].filter(Boolean).join(" · ");
}

function cycleLabel(row) {
  const formatter = new Intl.NumberFormat("fa-IR");
  return `دوره مالکیت ${formatter.format(Number(row.cycle_number || 1))} · ${cleanText(row.cycle_status || row.status, 80) || "نامشخص"}`;
}

function vehicleOption(row, includeVin = false) {
  return {
    vehicleKey: String(row.vehicle_id),
    name: cleanText(row.vehicle_name, 160) || "خودرو",
    label: vehicleLabel(row),
    plate: cleanText(row.plate, 80) || null,
    plateType: cleanText(row.plate_type_code, 40) || null,
    modelYear: row.model_year == null ? null : Number(row.model_year),
    color: cleanText(row.color, 60) || null,
    operationalReference: cleanText(row.operational_reference, 100) || null,
    ...(includeVin ? { vin: cleanText(row.full_vin, 17) || null } : {}),
    currentStatus: cleanText(row.vehicle_status, 100) || "نامشخص",
    openActionCount: Number(row.open_action_count || 0),
    urgentActionCount: Number(row.urgent_action_count || 0),
    thumbnailHref: row.thumbnail_file_id ? `/api/p0/operation-files/${encodeURIComponent(String(row.thumbnail_file_id))}/thumbnail` : null,
    cycles: [{
      cycleKey: String(row.cycle_id),
      label: cycleLabel(row),
      number: Number(row.cycle_number || 1),
      status: cleanText(row.cycle_status, 80),
      openedOn: cleanText(row.opened_on, 30),
      closedOn: row.closed_on ? String(row.closed_on) : null,
    }],
  };
}

async function scopedVehicles(db, actor, filters = {}) {
  requireCapability(actor, "p0.vehicle.read");
  if (typeof filters === "string") filters = { legacy: filters };
  const by = cleanText(filters.by, 30);
  const clauses = ["COALESCE(vehicle.sold,0)=0"];
  const bindings = [actor.organizationId];
  const legacy = cleanText(filters.legacy, 120);
  if (legacy) {
    const pattern = `%${legacy}%`;
    clauses.push("(vehicle.name LIKE ? OR vehicle.plate LIKE ? OR intake.operational_reference LIKE ? OR upper(identity.full_vin) LIKE upper(?))");
    bindings.push(pattern, pattern, pattern, pattern);
  } else if (by === "vin") {
    const vin = normalizeVin(filters.query);
    if (!vin) throw new P0Error("P0_VEHICLE_SEARCH_REQUIRED", 400, "بخشی از VIN را وارد کنید");
    clauses.push("upper(identity.full_vin) LIKE ?");
    bindings.push(`%${vin}%`);
  } else if (by === "vehicle_type") {
    const vehicleType = cleanText(filters.vehicleType, 40);
    if (!VEHICLE_TYPES.has(vehicleType)) throw new P0Error("P0_VEHICLE_TYPE_INVALID", 400, "نوع خودرو معتبر نیست");
    clauses.push("detail.vehicle_type_code=?");
    bindings.push(vehicleType);
  } else if (by === "plate") {
    const serial = normalizeIdentityDigits(filters.serial).replace(/\D/g, "").slice(0, 2);
    const middle = normalizeIdentityDigits(filters.middle).replace(/\D/g, "").slice(0, 3);
    const iranCode = normalizeIdentityDigits(filters.iranCode).replace(/\D/g, "").slice(0, 2);
    const letter = cleanText(filters.letter, 10).replace(/[يى]/g, "ی").replace(/ك/g, "ک").toUpperCase();
    if (![serial, middle, iranCode, letter].some(Boolean)) throw new P0Error("P0_VEHICLE_SEARCH_REQUIRED", 400, "حداقل یک بخش پلاک را وارد کنید");
    if (serial) { clauses.push("substr(plate_assignment.normalized_plate,-2)=?"); bindings.push(serial); }
    if (middle) { clauses.push("plate_assignment.middle_three LIKE ?"); bindings.push(`%${middle}%`); }
    if (iranCode) { clauses.push("plate_assignment.iran_code=?"); bindings.push(iranCode); }
    if (letter) { clauses.push("upper(plate_assignment.plate_letter)=?"); bindings.push(letter); }
  } else if (by) {
    throw new P0Error("P0_VEHICLE_SEARCH_KIND_INVALID", 400, "روش جست‌وجوی خودرو معتبر نیست");
  }
  const result = await all(db, [
    "SELECT vehicle.id AS vehicle_id,vehicle.name AS vehicle_name,vehicle.plate,vehicle.model_year,vehicle.color,vehicle.status AS vehicle_status,",
    "identity.full_vin,cycle.id AS cycle_id,cycle.cycle_number,cycle.opened_on,cycle.closed_on,cycle.status AS cycle_status,",
    "intake.operational_reference,profile.plate_type_code,",
    `(SELECT COUNT(*) FROM p0_work_orders action WHERE action.organization_id=intake.organization_id
      AND action.vehicle_id=vehicle.id AND action.ownership_cycle_id=cycle.id
      AND action.status NOT IN ('تأیید شده','لغو شده')) AS open_action_count,`,
    `(SELECT COUNT(*) FROM p0_work_orders action WHERE action.organization_id=intake.organization_id
      AND action.vehicle_id=vehicle.id AND action.ownership_cycle_id=cycle.id AND action.priority='فوری'
      AND action.status NOT IN ('تأیید شده','لغو شده')) AS urgent_action_count,`,
    `(SELECT file.id FROM p0_operation_files file WHERE file.organization_id=intake.organization_id
      AND file.source_kind='vehicle_intake' AND file.source_id=intake.id AND file.state='available'
      AND file.deleted_at IS NULL AND file.content_type LIKE 'image/%' ORDER BY file.created_at LIMIT 1) AS thumbnail_file_id`,
    "FROM vehicles vehicle JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id AND cycle.status='فعال' AND cycle.closed_on IS NULL",
    "JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id AND intake.ownership_cycle_id=cycle.id",
    "AND intake.organization_id=? AND intake.deleted_at IS NULL",
    "LEFT JOIN p0_vehicle_intake_details detail ON detail.intake_id=intake.id AND detail.organization_id=intake.organization_id",
    "LEFT JOIN vehicle_plate_assignments plate_assignment ON plate_assignment.vehicle_id=vehicle.id",
    "AND plate_assignment.ownership_cycle_id=cycle.id AND plate_assignment.valid_to IS NULL AND plate_assignment.status='فعال'",
    "LEFT JOIN vehicle_plate_assignment_profiles profile ON profile.plate_assignment_id=plate_assignment.id",
    `WHERE ${clauses.join(" AND ")}`,
    "ORDER BY vehicle.name,cycle.cycle_number DESC",
  ].join(" "), ...bindings);
  const includeVin = actor.roleId === "ROLE-MANAGEMENT" || actor.roleId === "ROLE-OPERATIONS";
  const options = new Map();
  for (const row of result) {
    if (!hasObjectScope(actor, String(row.vehicle_id), String(row.cycle_id))) continue;
    const key = String(row.vehicle_id);
    const current = options.get(key);
    const cycle = vehicleOption(row, includeVin).cycles[0];
    if (current) current.cycles.push(cycle);
    else options.set(key, vehicleOption(row, includeVin));
  }
  return [...options.values()];
}

async function assigneeChoices(db, actor) {
  if (!actor.capabilities.has("p0.work_order.create")) return [];
  const result = await all(db, [
    "SELECT person.id AS subject_id,person.full_name,role.label_fa AS role_label",
    "FROM r1_g05_organization_memberships membership",
    "JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id",
    "JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1",
    "JOIN people person ON person.id=membership.subject_id AND person.active=1",
    "WHERE membership.organization_id=? AND role.id='ROLE-TECH-ASSIGNED'",
    "AND membership.valid_from<=? AND (membership.valid_to IS NULL OR membership.valid_to>?)",
    "AND membership.disabled_at IS NULL AND membership.revoked_at IS NULL",
    "AND assignment.valid_from<=? AND (assignment.valid_to IS NULL OR assignment.valid_to>?)",
    "AND assignment.revoked_at IS NULL ORDER BY person.full_name",
  ].join(" "), actor.organizationId, actor.now, actor.now, actor.now, actor.now);
  return result.map((row) => ({ subjectKey: String(row.subject_id), label: String(row.full_name), role: String(row.role_label) }));
}

async function providerChoices(db, actor) {
  if (!actor.capabilities.has("p0.provider.read")) return [];
  const result = await all(db, [
    "SELECT id,display_name,entity_group FROM contact_entities",
    "WHERE active=1 AND entity_group IN ('پیمانکار','تامین‌کننده','ارائه‌دهنده خدمت')",
    "ORDER BY display_name LIMIT 100",
  ].join(" "));
  return result.map((row) => ({ providerKey: String(row.id), label: String(row.display_name), group: String(row.entity_group) }));
}

function publicTask(row, { includeAssigneeKey = false } = {}) {
  return {
    taskKey: String(row.id),
    title: String(row.title),
    description: String(row.description || ""),
    status: String(row.status),
    priority: String(row.priority),
    dueAt: String(row.due_at),
    vehicleKey: String(row.vehicle_id),
    cycleKey: String(row.ownership_cycle_id),
    vehicleLabel: vehicleLabel(row),
    cycleLabel: cycleLabel(row),
    assignee: String(row.assignee_name || ""),
    ...(includeAssigneeKey ? { assigneeKey: String(row.assignee_subject_id) } : {}),
    latestUpdateKey: row.latest_update_id ? String(row.latest_update_id) : null,
    progress: row.progress_percent == null ? null : Number(row.progress_percent),
    result: row.result_text == null ? null : String(row.result_text),
    performedAt: row.performed_at == null ? null : String(row.performed_at),
    reviewDecision: row.review_decision == null ? null : String(row.review_decision),
    reviewNote: row.review_note == null ? null : String(row.review_note),
    evidenceCount: Number(row.evidence_count || 0),
  };
}

async function workOrders(db, actor, { vehicleId = null, cycleId = null, includeAssigneeKey = false } = {}) {
  if (!actor.capabilities.has("p0.work_order.read") && !actor.capabilities.has("p0.work_order.assigned.read")) return [];
  const result = await all(db, [
    "SELECT work_order.*,person.full_name AS assignee_name,vehicle.name AS vehicle_name,vehicle.plate,",
    "cycle.cycle_number,cycle.status AS cycle_status,cycle.closed_on,update_row.id AS latest_update_id,",
    "update_row.progress_percent,update_row.result_text,update_row.performed_at,review.decision AS review_decision,",
    "review.note AS review_note,(SELECT COUNT(*) FROM p0_attachment_intents intent",
    "JOIN p0_work_order_updates evidence_update ON evidence_update.id=intent.source_id",
    "WHERE intent.source_kind='work_order_update' AND intent.state='available'",
    "AND evidence_update.work_order_id=work_order.id) AS evidence_count",
    "FROM p0_work_orders work_order JOIN people person ON person.id=work_order.assignee_subject_id",
    "JOIN vehicles vehicle ON vehicle.id=work_order.vehicle_id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.id=work_order.ownership_cycle_id",
    "LEFT JOIN p0_work_order_updates update_row ON update_row.id=(SELECT latest.id FROM p0_work_order_updates latest",
    "WHERE latest.work_order_id=work_order.id ORDER BY latest.recorded_at DESC,latest.id DESC LIMIT 1)",
    "LEFT JOIN p0_work_order_reviews review ON review.update_id=update_row.id",
    "WHERE work_order.organization_id=? AND (? IS NULL OR work_order.vehicle_id=?)",
    "AND (? IS NULL OR work_order.ownership_cycle_id=?) ORDER BY work_order.created_at DESC LIMIT 100",
  ].join(" "), actor.organizationId, vehicleId, vehicleId, cycleId, cycleId);
  return result.filter((row) => {
    if (actor.roleId === "ROLE-OPERATIONS" && (row.closed_on || String(row.cycle_status) !== "فعال")) return false;
    return actor.roleId === "ROLE-TECH-ASSIGNED"
      ? String(row.assignee_subject_id) === actor.subjectId
      : hasObjectScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id));
  }).map((row) => publicTask(row, { includeAssigneeKey }));
}

function providerCompletionReport(row) {
  if (!row.completion_detail_json) return null;
  try {
    return cleanText(JSON.parse(String(row.completion_detail_json)).completionReport, 3000) || null;
  } catch {
    return null;
  }
}

function publicProviderWork(row, financial) {
  const completionReport = providerCompletionReport(row);
  return {
    providerWorkKey: String(row.id),
    provider: String(row.provider_name),
    title: cleanText(row.work_title, 180) || "کار بیرونی",
    description: String(row.work_description),
    status: String(row.operational_status),
    performedAt: String(row.performed_at),
    referredAt: cleanText(row.referred_at, 50) || String(row.performed_at),
    expectedCompletionAt: cleanText(row.expected_completion_at, 50) || null,
    recordedAt: String(row.recorded_at),
    amountState: String(row.amount_state),
    financialReview: String(row.financial_review_state),
    vehicleKey: String(row.vehicle_id),
    cycleKey: String(row.ownership_cycle_id),
    vehicleLabel: vehicleLabel(row),
    cycleLabel: cycleLabel(row),
    ...(completionReport ? { completionReport } : {}),
    ...(financial ? {
      amountRial: row.amount_rial == null ? null : Number(row.amount_rial),
      reportedAmountRial: row.reported_amount_rial == null ? null : Number(row.reported_amount_rial),
    } : {}),
  };
}

async function providerWorkRows(db, actor, { vehicleId = null, cycleId = null } = {}) {
  if (!actor.capabilities.has("p0.provider_work.read")) return [];
  const result = await all(db, [
    "SELECT provider_work.*,provider.display_name AS provider_name,vehicle.name AS vehicle_name,vehicle.plate,",
    "cycle.cycle_number,cycle.status AS cycle_status,cycle.closed_on,detail.work_title,detail.referred_at,",
    "detail.expected_completion_at,detail.reported_amount_rial,",
    "(SELECT audit.detail_json FROM p0_audit_events audit WHERE audit.entity_kind='provider_work'",
    "AND audit.entity_id=provider_work.id AND audit.action='provider_work_completed' ORDER BY audit.recorded_at DESC LIMIT 1) AS completion_detail_json",
    "FROM p0_provider_work provider_work JOIN contact_entities provider ON provider.id=provider_work.provider_party_id",
    "JOIN vehicles vehicle ON vehicle.id=provider_work.vehicle_id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.id=provider_work.ownership_cycle_id",
    "LEFT JOIN p0_provider_work_details detail ON detail.provider_work_id=provider_work.id",
    "WHERE provider_work.organization_id=? AND (? IS NULL OR provider_work.vehicle_id=?)",
    "AND (? IS NULL OR provider_work.ownership_cycle_id=?) ORDER BY provider_work.recorded_at DESC LIMIT 100",
  ].join(" "), actor.organizationId, vehicleId, vehicleId, cycleId, cycleId);
  const financial = actor.capabilities.has("p0.financial_review.read");
  return result.filter((row) => !(actor.roleId === "ROLE-OPERATIONS" && (row.closed_on || String(row.cycle_status) !== "فعال"))
    && hasObjectScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id)))
    .map((row) => publicProviderWork(row, financial));
}

async function attachmentRows(db, actor, vehicleId, cycleId) {
  const result = await all(db, [
    "SELECT intent.attachment_id,intent.file_name,intent.content_type,intent.expected_size_bytes,",
    "intent.expected_content_sha256,intent.source_kind,intent.source_id,intent.created_at,intent.created_by_subject_id,",
    "COALESCE(lifecycle.lifecycle_state,'active') AS lifecycle_state",
    "FROM p0_attachment_intents intent LEFT JOIN p0_attachment_lifecycle lifecycle",
    "ON lifecycle.attachment_id=intent.attachment_id WHERE intent.organization_id=? AND intent.vehicle_id=?",
    "AND intent.ownership_cycle_id=? AND intent.state='available' ORDER BY intent.created_at DESC",
  ].join(" "), actor.organizationId, vehicleId, cycleId);
  const active = result.filter((row) => String(row.lifecycle_state) === "active");
  if (actor.roleId !== "ROLE-TECH-ASSIGNED") {
    return active.map(publicAttachment);
  }
  const ownUpdates = new Set((await all(db, [
    "SELECT update_row.id FROM p0_work_order_updates update_row",
    "JOIN p0_work_orders work_order ON work_order.id=update_row.work_order_id",
    "WHERE work_order.vehicle_id=? AND work_order.ownership_cycle_id=?",
    "AND work_order.organization_id=? AND work_order.assignee_subject_id=?",
  ].join(" "), vehicleId, cycleId, actor.organizationId, actor.subjectId)).map((row) => String(row.id)));
  return active.filter((row) => row.source_kind === "work_order_update" && ownUpdates.has(String(row.source_id))).map(publicAttachment);
}

function publicAttachment(row) {
  return {
    attachmentKey: String(row.attachment_id),
    fileName: String(row.file_name),
    contentType: String(row.content_type),
    sizeBytes: Number(row.expected_size_bytes),
    sha256: String(row.expected_content_sha256),
    sourceKind: String(row.source_kind),
    lifecycleState: String(row.lifecycle_state || "active"),
    createdAt: String(row.created_at),
    downloadHref: `${PREFIX}/evidence/${encodeURIComponent(String(row.attachment_id))}/content`,
  };
}

async function actionCenter(db, actor) {
  const internalTasks = await workOrders(db, actor, { includeAssigneeKey: true });
  const withoutAssigneeKey = (task) => {
    const publicValue = { ...task };
    delete publicValue.assigneeKey;
    return publicValue;
  };
  const tasks = internalTasks.map(withoutAssigneeKey);
  const nowMs = Date.parse(actor.now);
  const providerWork = actor.capabilities.has("p0.provider_work.read") ? await providerWorkRows(db, actor) : [];
  const pendingReviews = tasks.filter((task) => task.status === "منتظر بررسی");
  const overdue = tasks.filter((task) => !["تأیید شده", "لغو شده"].includes(task.status) && Date.parse(task.dueAt) < nowMs);
  const blocked = providerWork.filter((item) => item.amountState === "unpriced" && item.financialReview === "pending" && item.status !== "لغو شده");
  const actionVehicles = new Map();
  for (const item of [...tasks.filter((task) => !["تأیید شده", "لغو شده"].includes(task.status)), ...blocked]) {
    actionVehicles.set(item.vehicleKey, { vehicleKey: item.vehicleKey, label: item.vehicleLabel, cycleKey: item.cycleKey, cycleLabel: item.cycleLabel });
  }
  return {
    myTasks: (actor.roleId === "ROLE-TECH-ASSIGNED"
      ? internalTasks
      : internalTasks.filter((task) => task.assigneeKey === actor.subjectId)).map(withoutAssigneeKey),
    tasks,
    overdue,
    pendingReviews: actor.capabilities.has("p0.work_order.review") ? pendingReviews : [],
    blockedWork: actor.capabilities.has("p0.provider_work.read") ? blocked : [],
    vehiclesRequiringAction: [...actionVehicles.values()],
  };
}

async function workspacePayload(db, actor) {
  const vehicles = actor.capabilities.has("p0.vehicle.read") ? await scopedVehicles(db, actor) : [];
  return {
    contractVersion: "p0-operational-capture-v1",
    role: { id: actor.roleId, label: actor.roleLabel },
    draftScope: {
      scopeKey: await stableId("P0-DRAFT-SCOPE", `${actor.organizationId}:${actor.subjectId}`),
    },
    permissions: {
      intake: actor.capabilities.has("p0.vehicle.intake"),
      createWorkOrder: actor.capabilities.has("p0.work_order.create"),
      progressAssignedWork: actor.capabilities.has("p0.work_order.progress"),
      reviewWork: actor.capabilities.has("p0.work_order.review"),
      recordProviderWork: actor.capabilities.has("p0.provider_work.write"),
      recordKnownAmount: actor.capabilities.has("p0.provider_work.amount.write"),
      financialReview: actor.capabilities.has("p0.financial_review.read"),
      createProvider: actor.capabilities.has("p0.provider.write"),
      manageEvidence: actor.capabilities.has("p0.evidence.write"),
      quickReports: actor.capabilities.has("p0.quick_report.write"),
      archiveVehicle: actor.roleId === "ROLE-MANAGEMENT",
    },
    vehicles,
    assignees: await assigneeChoices(db, actor),
    providers: await providerChoices(db, actor),
    actionCenter: await actionCenter(db, actor),
  };
}

async function loadReceipt(db, actor, commandType, key, fingerprint) {
  const receipt = await first(db, [
    "SELECT * FROM p0_command_receipts WHERE organization_id=? AND command_type=? AND idempotency_key=?",
  ].join(" "), actor.organizationId, commandType, key);
  if (!receipt) return null;
  if (String(receipt.request_fingerprint) !== fingerprint) {
    throw new P0Error("P0_IDEMPOTENCY_CONFLICT", 409, "این کلید قبلاً برای درخواست متفاوتی استفاده شده است");
  }
  return receipt;
}

function receiptInsert(db, id, actor, commandType, key, fingerprint) {
  return db.prepare(`INSERT INTO p0_command_receipts
    (id,organization_id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?,?,'pending',?)`).bind(id, actor.organizationId, commandType, key, fingerprint, actor.subjectId);
}

function receiptComplete(db, id, targetKind, targetId, result) {
  return db.prepare(`UPDATE p0_command_receipts SET state='completed',target_kind=?,target_id=?,result_json=?,completed_at=?
    WHERE id=? AND state='pending'`).bind(targetKind, targetId, JSON.stringify(result), new Date().toISOString(), id);
}

function auditInsert(db, id, actor, action, entityKind, entityId, vehicleId, cycleId, fingerprint, detail = {}) {
  return db.prepare(`INSERT INTO p0_audit_events
    (id,organization_id,actor_subject_id,action,entity_kind,entity_id,vehicle_id,ownership_cycle_id,
     request_fingerprint,detail_json,recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, actor.organizationId, actor.subjectId, action, entityKind, entityId,
      vehicleId || null, cycleId || null, fingerprint, JSON.stringify(detail), new Date().toISOString());
}

function auditInsertIgnore(db, id, actor, action, entityKind, entityId, vehicleId, cycleId, fingerprint, detail = {}) {
  return db.prepare(`INSERT OR IGNORE INTO p0_audit_events
    (id,organization_id,actor_subject_id,action,entity_kind,entity_id,vehicle_id,ownership_cycle_id,
     request_fingerprint,detail_json,recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, actor.organizationId, actor.subjectId, action, entityKind, entityId,
      vehicleId || null, cycleId || null, fingerprint, JSON.stringify(detail), new Date().toISOString());
}

async function followUpAuditInsert(db, receiptId, actor, transition, taskId, vehicleId, cycleId, fingerprint, detail) {
  const action = transition === "created" ? "follow_up_created"
    : transition === "reopened" ? "follow_up_reopened" : "follow_up_closed";
  return auditInsert(db, await stableId("P0-AUDIT", `${receiptId}:${action}:${taskId}`), actor,
    action, "work_order", taskId, vehicleId, cycleId, fingerprint, {
      source: "vehicle_intake",
      ...detail,
    });
}

function completedResult(receipt) {
  if (receipt?.state !== "completed" || !receipt.result_json) return null;
  try { return JSON.parse(String(receipt.result_json)); } catch { return null; }
}

async function findVinContext(db, vin, organizationId) {
  return first(db, [
    "SELECT vehicle.id AS vehicle_id,vehicle.name AS vehicle_name,vehicle.plate,vehicle.model_year,vehicle.color,vehicle.status AS vehicle_status,",
    "identity.full_vin,cycle.id AS cycle_id,cycle.cycle_number,cycle.opened_on,cycle.closed_on,cycle.status AS cycle_status,",
    "intake.id AS intake_id,intake.operational_reference",
    "FROM vehicle_asset_identities identity JOIN vehicles vehicle ON vehicle.id=identity.vehicle_id",
    "LEFT JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id AND cycle.closed_on IS NULL AND cycle.status='فعال'",
    "LEFT JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id AND intake.ownership_cycle_id=cycle.id",
    "AND intake.organization_id=? AND intake.deleted_at IS NULL",
    "WHERE upper(trim(identity.full_vin))=? AND intake.id IS NOT NULL ORDER BY cycle.cycle_number DESC LIMIT 1",
  ].join(" "), organizationId, vin);
}

async function findVehicleContext(db, vehicleId, organizationId) {
  return first(db, [
    "SELECT vehicle.id AS vehicle_id,vehicle.name AS vehicle_name,vehicle.plate,vehicle.model_year,vehicle.color,vehicle.status AS vehicle_status,",
    "identity.full_vin,cycle.id AS cycle_id,cycle.cycle_number,cycle.opened_on,cycle.closed_on,cycle.status AS cycle_status,",
    "intake.id AS intake_id,intake.operational_reference",
    "FROM vehicles vehicle JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id",
    "LEFT JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id AND cycle.closed_on IS NULL AND cycle.status='فعال'",
    "LEFT JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id AND intake.ownership_cycle_id=cycle.id",
    "AND intake.organization_id=? AND intake.deleted_at IS NULL WHERE vehicle.id=?",
    "ORDER BY cycle.cycle_number DESC LIMIT 1",
  ].join(" "), organizationId, vehicleId);
}

const INTAKE_DOCUMENTS = new Map([
  ["vehicle_card", "کارت خودرو"], ["green_title", "برگ سبز"], ["insurance", "بیمه‌نامه"],
  ["fuel_card", "کارت سوخت"], ["technical_inspection", "معاینه فنی"],
  ["contract", "وکالت‌نامه یا مبایعه‌نامه"], ["none", "هیچ مدرکی دریافت نشد"],
]);
const INTAKE_BELONGINGS = new Map([
  ["main_key", "کلید اصلی"], ["spare_key", "کلید یدک"], ["remote", "دزدگیر"],
  ["spare_tire", "لاستیک زاپاس"], ["jack", "جک"], ["rod", "میله"], ["wheel_wrench", "آچار چرخ"],
  ["none", "هیچ اقلامی دریافت نشد"],
]);
const VEHICLE_TYPES = new Map([
  ["nissan_pickup", "نیسان پیکاپ"], ["roniz", "رونیز"], ["zamyad_rich", "زامیاد ریچ"],
  ["foton_tunland_automatic", "فوتون تونلند اتوماتیک"], ["kmc_t8", "KMC T8"], ["kmc_t9", "KMC T9"],
  ["nissan_single_cab_4wd", "نیسان تک‌کابین دودیفرانسیل"], ["other", "سایر"],
]);
const VEHICLE_COLORS = new Map([
  ["white", "سفید"], ["black", "مشکی"], ["charcoal", "نوک‌مدادی"], ["gray", "خاکستری"],
  ["silver", "نقره‌ای"], ["red", "قرمز"], ["orange", "نارنجی"], ["other", "سایر"],
]);
const VEHICLE_COLOR_CODES_BY_LABEL = new Map([...VEHICLE_COLORS].map(([code, label]) => [label, code]));
const INTAKE_PHOTO_CATEGORIES = new Set(["front", "rear", "driver_side", "passenger_side", "engine_bay", "front_cabin", "rear_cabin"]);
const INTAKE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const INTAKE_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

function owns(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function parsedJson(value) {
  try {
    const parsed = JSON.parse(String(value || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function businessDate(value) {
  const result = requireValue(value, "تاریخ ورود", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(`${result}T12:00:00Z`))) {
    throw new P0Error("P0_BUSINESS_DATE_INVALID", 400, "تاریخ ورود معتبر نیست");
  }
  return result;
}

function selectedIntakeItems(value, allowed, category) {
  const selected = Array.isArray(value) ? [...new Set(value.map((item) => cleanText(item, 40)).filter(Boolean))] : [];
  if (!selected.length) throw new P0Error("P0_INTAKE_SELECTION_REQUIRED", 400,
    category === "document" ? "حداقل یک وضعیت برای مدارک دریافتی انتخاب کنید" : "حداقل یک وضعیت برای اقلام همراه انتخاب کنید");
  if (selected.includes("none") && selected.length > 1) throw new P0Error("P0_INTAKE_NONE_CONFLICT", 400,
    category === "document" ? "هیچ مدرکی دریافت نشد با مدارک دیگر ناسازگار است" : "هیچ اقلامی دریافت نشد با اقلام دیگر ناسازگار است");
  return selected.map((code) => {
    const label = allowed.get(code);
    if (!label) throw new P0Error("P0_INTAKE_ITEM_INVALID", 400, "یکی از گزینه‌های پذیرش معتبر نیست");
    return { category, code, label, note: null };
  });
}

function optionalBusinessDate(value, code, label) {
  const raw = cleanText(value, 10);
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T12:00:00Z`))) {
    throw new P0Error(code, 400, `${label} معتبر نیست`);
  }
  return raw;
}

function intakeMediaManifest(value) {
  const media = Array.isArray(value) ? value : [];
  const normalized = media.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new P0Error("P0_INTAKE_MEDIA_INVALID", 400, "مشخصات فایل پذیرش معتبر نیست");
    }
    const kind = cleanText(item.kind, 20);
    const contentType = cleanText(item.contentType, 80).toLowerCase();
    const category = cleanText(item.category, 40);
    if (kind === "audio") return { kind, contentType, category: "intake_audio", durationSeconds: null };
    if (kind === "image") {
      if (!INTAKE_IMAGE_TYPES.has(contentType) || !INTAKE_PHOTO_CATEGORIES.has(category)) {
        throw new P0Error("P0_INTAKE_MEDIA_INVALID", 400, "نوع یا دسته عکس پذیرش معتبر نیست");
      }
      const sizeBytes = Number(item.sizeBytes);
      const uploadKey = cleanText(item.uploadKey, 180);
      if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 15 * 1024 * 1024 || !uploadKey) {
        throw new P0Error("P0_INTAKE_MEDIA_INVALID", 400, "عکس پذیرش باید ارسال‌شده و حداکثر ۱۵ مگابایت باشد");
      }
      return { kind, contentType, category, durationSeconds: null, sizeBytes, uploadKey };
    }
    if (kind === "video") {
      const durationSeconds = Number(item.durationSeconds);
      if (!INTAKE_VIDEO_TYPES.has(contentType) || category !== "intake_video" || !Number.isFinite(durationSeconds)
        || durationSeconds <= 0 || durationSeconds > 90) {
        throw new P0Error("P0_INTAKE_VIDEO_DURATION_INVALID", 400, "فیلم پذیرش باید حداکثر ۹۰ ثانیه باشد");
      }
      const sizeBytes = Number(item.sizeBytes);
      const uploadKey = cleanText(item.uploadKey, 180);
      if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 50 * 1024 * 1024 || !uploadKey) {
        throw new P0Error("P0_INTAKE_MEDIA_INVALID", 400, "فیلم پذیرش باید ارسال‌شده و حداکثر ۵۰ مگابایت باشد");
      }
      return { kind, contentType, category, durationSeconds, sizeBytes, uploadKey };
    }
    throw new P0Error("P0_INTAKE_MEDIA_INVALID", 400, "نوع فایل پذیرش معتبر نیست");
  });
  if (!normalized.some((item) => item.kind === "image" || item.kind === "video")) {
    throw new P0Error("P0_INTAKE_MEDIA_REQUIRED", 400, "حداقل یک عکس یا یک فیلم پذیرش الزامی است");
  }
  const totalBytes = normalized.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0);
  if (totalBytes > 250 * 1024 * 1024) {
    throw new P0Error("P0_INTAKE_MEDIA_TOTAL_INVALID", 413, "مجموع رسانه‌های پذیرش باید حداکثر ۲۵۰ مگابایت باشد");
  }
  return normalized;
}

async function createVehicle(request, env, actor) {
  requireCapability(actor, "p0.vehicle.intake");
  const body = await bodyJson(request);
  const fullVin = normalizeVin(body.fullVin);
  if (fullVin && !validFullVin(fullVin)) throw new P0Error("P0_INVALID_VIN", 400, "VIN در صورت ثبت باید ۱۷ کاراکتر معتبر باشد");
  const plate = parseIranianPlate(body.plate);
  if (!plate) throw new P0Error("P0_INVALID_PLATE", 400, "پلاک ایران باید کامل و معتبر ثبت شود");
  const vehicleTypeCode = cleanText(body.vehicleType, 40);
  const baseVehicleTypeLabel = VEHICLE_TYPES.get(vehicleTypeCode);
  if (!baseVehicleTypeLabel) throw new P0Error("P0_VEHICLE_TYPE_INVALID", 400, "نوع خودرو معتبر نیست");
  const vehicleTypeLabel = vehicleTypeCode === "other"
    ? requireValue(body.otherVehicleType, "نوع خودرو در گزینه سایر", 160)
    : baseVehicleTypeLabel;
  const colorCode = cleanText(body.color, 40);
  const colorLabel = VEHICLE_COLORS.get(colorCode);
  if (!colorLabel) throw new P0Error("P0_VEHICLE_COLOR_INVALID", 400, "رنگ خودرو معتبر نیست");
  const modelYearText = normalizeIdentityDigits(body.modelYear).trim();
  if (!/^\d{4}$/.test(modelYearText)) throw new P0Error("P0_MODEL_YEAR_INVALID", 400, "سال تولید باید عدد صحیح چهاررقمی باشد");
  const modelYear = Number(modelYearText);
  const commandType = "p0.vehicle.find_or_create";
  const key = idempotencyKey(request);
  const legacyOccurredAt = cleanText(body.occurredAt || body.openedAt, 50) || null;
  const timeProvided = body.timeProvided == null ? Boolean(legacyOccurredAt) : Boolean(body.timeProvided);
  const documents = selectedIntakeItems(body.documents, INTAKE_DOCUMENTS, "document");
  const documentCodes = new Set(documents.map((item) => item.code));
  const belongings = selectedIntakeItems(body.belongings, INTAKE_BELONGINGS, "belonging");
  const requestedDocumentFollowUps = Array.isArray(body.documentFollowUps)
    ? [...new Set(body.documentFollowUps.map((item) => cleanText(item, 40)).filter(Boolean))]
    : [];
  for (const code of requestedDocumentFollowUps) {
    if (!INTAKE_DOCUMENTS.has(code) || code === "none") {
      throw new P0Error("P0_DOCUMENT_FOLLOW_UP_INVALID", 400, "درخواست پیگیری مدرک معتبر نیست");
    }
  }
  const insuranceExpiresOn = optionalBusinessDate(body.insuranceExpiresOn, "P0_INSURANCE_EXPIRY_INVALID", "تاریخ پایان بیمه‌نامه");
  const technicalInspectionExpiresOn = optionalBusinessDate(body.technicalInspectionExpiresOn, "P0_TECHNICAL_INSPECTION_EXPIRY_INVALID", "تاریخ پایان معاینه فنی");
  const fuelCardPin = normalizeIdentityDigits(body.fuelCardPin).trim();
  if (!documentCodes.has("insurance") && insuranceExpiresOn) {
    throw new P0Error("P0_INSURANCE_EXPIRY_INVALID", 400, "تاریخ بیمه‌نامه فقط همراه انتخاب بیمه‌نامه ثبت می‌شود");
  }
  if (documentCodes.has("technical_inspection") !== Boolean(technicalInspectionExpiresOn)) {
    throw new P0Error("P0_TECHNICAL_INSPECTION_EXPIRY_REQUIRED", 400, "برای معاینه فنی انتخاب‌شده، تاریخ پایان الزامی است");
  }
  if (documentCodes.has("fuel_card") && !/^\d{4}$/.test(fuelCardPin)) {
    throw new P0Error("P0_FUEL_CARD_PIN_INVALID", 400, "رمز کارت سوخت باید چهاررقمی باشد");
  }
  if (!documentCodes.has("fuel_card") && fuelCardPin) {
    throw new P0Error("P0_FUEL_CARD_PIN_INVALID", 400, "رمز کارت سوخت فقط همراه انتخاب کارت سوخت ثبت می‌شود");
  }
  const media = intakeMediaManifest(body.media);
  const normalized = {
    fullVin: fullVin || null,
    name: vehicleTypeLabel,
    vehicleTypeCode,
    vehicleTypeLabel,
    plate: plate.display,
    businessDate: businessDate(body.businessDate || (legacyOccurredAt ? new Date(legacyOccurredAt).toISOString().slice(0, 10) : null)),
    occurredAt: timeProvided ? instant(legacyOccurredAt, "ساعت ورود") : null,
    timeProvided,
    cycleType: "مالکیتی",
    modelYear,
    color: colorLabel,
    colorCode,
    description: cleanPersianText(body.description, 3000) || null,
    documents,
    belongings,
    documentFollowUps: [...new Set([
      ...requestedDocumentFollowUps,
      ...(!documentCodes.has("insurance") || !insuranceExpiresOn ? ["insurance"] : []),
    ])].sort(),
    insuranceExpiresOn,
    fuelCardPin: documentCodes.has("fuel_card") ? fuelCardPin : null,
    technicalInspectionExpiresOn,
    media,
  };
  const fingerprint = await objectHash(normalized);
  const existingReceipt = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existingReceipt);
  if (replay) return noStore({ ...replay, replayed: true });
  await verifyStagedIntakeMedia(env, actor, key, normalized.media);

  const reservedVehicleId = await stableId("VEH-P0", `${actor.organizationId}:${commandType}:${key}`);
  let context = fullVin ? await findVinContext(env.DB, fullVin, actor.organizationId) : null;
  let created = false;
  if (context?.vehicle_id) {
    const currentPlate = parseIranianPlate(context.plate);
    if (!currentPlate || currentPlate.normalized !== plate.normalized) {
      throw new P0Error("P0_VEHICLE_IDENTITY_CONFLICT", 409, "VIN و پلاک به یک خودروی فعال اشاره نمی‌کنند؛ بررسی دستی لازم است");
    }
    if (context.intake_id) {
      throw new P0Error("P0_ACTIVE_INTAKE_EDIT_REQUIRED", 409,
        "این خودرو پذیرش فعال دارد؛ تغییر اطلاعات فقط از مسیر ویرایش پرونده جاری مجاز است");
    }
  }
  if (!context) {
    const recovery = await findVehicleContext(env.DB, reservedVehicleId, actor.organizationId);
    if (recovery?.vehicle_id && recovery?.cycle_id && !recovery.intake_id) {
      const recoveryPlate = parseIranianPlate(recovery.plate);
      const recoveryVin = normalizeVin(recovery.full_vin);
      if (!recoveryPlate || recoveryPlate.normalized !== plate.normalized || recoveryVin !== fullVin) {
        throw new P0Error("P0_IDEMPOTENCY_RECOVERY_CONFLICT", 409,
          "پرونده نیمه‌تمام با اطلاعات این درخواست سازگار نیست؛ بررسی دستی لازم است");
      }
      context = recovery;
      created = true;
    }
  }
  if (!context?.cycle_id) {
    if (context?.vehicle_id) {
      throw new P0Error("P0_ACTIVE_CONTEXT_REQUIRED", 409, "این خودرو سابقه دارد اما پرونده فعال ندارد؛ بازگشایی باید از مسیر کنترل‌شده انجام شود");
    }
    const canonicalInput = {
      ...normalized,
      vehicleId: reservedVehicleId,
      openedAt: normalized.occurredAt || `${normalized.businessDate}T12:00:00+03:30`,
      businessDate: normalized.businessDate,
    };
    const response = await createOrReopenVehicleAsset(env, {
      id: actor.subjectId, fullName: "عملیات", canRegisterVehicle: true, canOperate: true,
    }, canonicalInput);
    const payload = await response.json();
    if (!response.ok) throw new P0Error(payload?.code || "P0_VEHICLE_INTAKE_FAILED", response.status, payload?.error || "ثبت خودرو کامل نشد");
    created = true;
    context = await findVehicleContext(env.DB, payload.vehicleId, actor.organizationId);
  }
  if (!context?.vehicle_id || !context?.cycle_id) {
    throw new P0Error("P0_OWNERSHIP_CYCLE_REQUIRED", 409, "خودرو پیدا شد اما چرخه فعال ندارد؛ ایجاد چرخه باید از مسیر کنترل‌شده انجام شود");
  }
  if (!hasObjectScope(actor, String(context.vehicle_id), String(context.cycle_id))) {
    throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "خودروی پیدا‌شده خارج از محدوده دسترسی شماست");
  }
  const generatedReference = `پذیرش-${(await sha256(`${actor.organizationId}:${context.vehicle_id}`)).slice(0, 8).toUpperCase()}`;
  const intakeId = context.intake_id || await stableId("P0-INTAKE", `${actor.organizationId}:${context.vehicle_id}:${context.cycle_id}`);
  const operationalReference = cleanText(context.operational_reference, 100) || generatedReference;
  const result = { vehicle: vehicleOption({ ...context, operational_reference: operationalReference }, true), intakeKey: intakeId, created, duplicateVinPrevented: Boolean(fullVin) && !created };
  const receiptId = existingReceipt?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  if (!existingReceipt) {
    const statements = [
      receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    ];
    if (!context.intake_id) {
      statements.push(env.DB.prepare(`INSERT INTO p0_vehicle_intakes_v2
        (id,organization_id,vehicle_id,ownership_cycle_id,operational_reference,business_date,occurred_at_utc,
         time_provided,other_document_note,other_belonging_note,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(intakeId, actor.organizationId, context.vehicle_id, context.cycle_id,
          operationalReference, normalized.businessDate, normalized.occurredAt, normalized.timeProvided ? 1 : 0,
          null, null, actor.subjectId));
      for (const item of [...normalized.documents, ...normalized.belongings]) {
        const itemId = await stableId("P0-INTAKE-ITEM", `${intakeId}:${item.category}:${item.code}`);
        statements.push(env.DB.prepare(`INSERT INTO p0_vehicle_intake_items
          (id,intake_id,organization_id,category,item_code,item_label,note,created_by_subject_id)
          VALUES (?,?,?,?,?,?,?,?)`).bind(itemId, intakeId, actor.organizationId, item.category,
            item.code, item.label, item.note, actor.subjectId));
      }
      statements.push(env.DB.prepare(`INSERT INTO p0_vehicle_intake_details
        (intake_id,organization_id,vehicle_type_code,vehicle_type_label,description,insurance_expires_on,
         fuel_card_pin,technical_inspection_expires_on,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?)`).bind(intakeId, actor.organizationId, normalized.vehicleTypeCode,
          normalized.vehicleTypeLabel, normalized.description, normalized.insuranceExpiresOn,
          normalized.fuelCardPin, normalized.technicalInspectionExpiresOn, actor.subjectId));
      if (!fullVin) {
        const followUpId = await stableId("P0-WORK", `${intakeId}:complete-vin`);
        statements.push(env.DB.prepare(`INSERT INTO p0_work_orders
          (id,organization_id,vehicle_id,ownership_cycle_id,title,description,assignee_subject_id,due_at,
           priority,status,created_by_subject_id)
          VALUES (?,?,?,?,?,?,?,?,?,'واگذار شده',?)`).bind(followUpId, actor.organizationId,
            context.vehicle_id, context.cycle_id, "تکمیل شماره VIN",
            "VIN هنگام پذیرش ثبت نشده است؛ شماره کامل را از خودرو یا مدارک تکمیل کنید.", actor.subjectId,
            new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), "مهم", actor.subjectId));
        statements.push(await followUpAuditInsert(env.DB, receiptId, actor, "created", followUpId,
          String(context.vehicle_id), String(context.cycle_id), fingerprint, {
            title: "تکمیل شماره VIN", automatic: true,
          }));
      }
      for (const code of normalized.documentFollowUps) {
        const label = INTAKE_DOCUMENTS.get(code);
        const followUpId = await stableId("P0-WORK", `${intakeId}:document-follow-up:${code}`);
        const insurance = code === "insurance";
        statements.push(env.DB.prepare(`INSERT OR IGNORE INTO p0_work_orders
          (id,organization_id,vehicle_id,ownership_cycle_id,title,description,assignee_subject_id,due_at,
           priority,status,created_by_subject_id)
          VALUES (?,?,?,?,?,?,?,?,?,'واگذار شده',?)`).bind(followUpId, actor.organizationId,
            context.vehicle_id, context.cycle_id, insurance ? "اقدام فوری" : `پیگیری ${label}`,
            insurance
              ? "بیمه‌نامه دریافت نشده یا تاریخ پایان آن هنگام پذیرش ثبت نشده است؛ فوراً پیگیری و تکمیل شود."
              : `${label} هنگام پذیرش برای پیگیری علامت‌گذاری شده است؛ نتیجه را در همین پرونده ثبت کنید.`,
            actor.subjectId, new Date(Date.now() + (insurance ? 4 : 24) * 60 * 60 * 1000).toISOString(),
            insurance ? "فوری" : "مهم", actor.subjectId));
        statements.push(await followUpAuditInsert(env.DB, receiptId, actor, "created", followUpId,
          String(context.vehicle_id), String(context.cycle_id), fingerprint, {
            title: insurance ? "اقدام فوری" : `پیگیری ${label}`,
            documentCode: code,
            automatic: insurance && !requestedDocumentFollowUps.includes(code),
          }));
      }
    }
    statements.push(
      auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:vehicle`), actor,
        created ? "vehicle_created" : "duplicate_vin_resolved", "vehicle", String(context.vehicle_id),
        String(context.vehicle_id), String(context.cycle_id), fingerprint, {
          created, duplicateVinPrevented: Boolean(fullVin) && !created, intakeKey: intakeId, operationalReference,
          plateProvided: true, timeProvided: normalized.timeProvided, vinFollowUpCreated: !fullVin,
          documentFollowUps: normalized.documentFollowUps,
          visualMediaCount: normalized.media.filter((item) => item.kind === "image" || item.kind === "video").length,
        }),
      receiptComplete(env.DB, receiptId, "vehicle", String(context.vehicle_id), result),
    );
    await env.DB.batch(statements);
  }
  return noStore(result, created ? 201 : 200);
}

async function createProvider(request, env, actor) {
  requireCapability(actor, "p0.provider.write");
  const body = await bodyJson(request);
  const displayName = requireValue(body.displayName, "نام ارائه‌دهنده", 180);
  const mobile = cleanText(body.mobile, 30) || null;
  const group = "ارائه‌دهنده خدمت";
  const key = idempotencyKey(request);
  const commandType = "p0.provider.create";
  const fingerprint = await objectHash({ displayName, mobile, group });
  const existingReceipt = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existingReceipt);
  if (replay) return noStore({ ...replay, replayed: true });
  const existing = await first(env.DB, `SELECT id,display_name,entity_group FROM contact_entities
    WHERE lower(trim(display_name))=lower(trim(?)) AND entity_group IN ('پیمانکار','تامین‌کننده','ارائه‌دهنده خدمت')
    LIMIT 1`, displayName);
  const providerId = existing?.id || await stableId("P0-PARTY", `${displayName}:${mobile || ""}`);
  const result = { provider: { providerKey: String(providerId), label: existing?.display_name || displayName, group: existing?.entity_group || group }, created: !existing };
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const statements = [receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint)];
  if (!existing) statements.push(env.DB.prepare(`INSERT INTO contact_entities
    (id,display_name,entity_group,mobile,identity_status,notes,active)
    VALUES (?,?,?,?,'ثبت اولیه','ایجادشده از جریان عملیاتی کنترل‌شده',1)`)
    .bind(providerId, displayName, group, mobile));
  statements.push(
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:provider`), actor,
      existing ? "provider_selected" : "provider_created", "provider", String(providerId), null, null, fingerprint),
    receiptComplete(env.DB, receiptId, "provider", String(providerId), result),
  );
  await env.DB.batch(statements);
  return noStore(result, existing ? 200 : 201);
}

async function createWorkOrder(request, env, actor) {
  requireCapability(actor, "p0.work_order.create");
  const body = await bodyJson(request);
  const normalized = {
    vehicleId: requireValue(body.vehicleKey, "خودرو", 100),
    cycleId: requireValue(body.cycleKey, "چرخه", 100),
    title: requireValue(body.title, "عنوان", 180),
    description: cleanText(body.description, 3000),
    assigneeSubjectId: requireValue(body.assigneeKey, "مسئول انجام", 100),
    dueAt: instant(body.dueAt, "موعد"),
    priority: ["عادی", "مهم", "فوری"].includes(body.priority) ? body.priority : "عادی",
  };
  await vehicleCycle(env.DB, actor, normalized.vehicleId, normalized.cycleId);
  const assignee = await first(env.DB, [
    "SELECT person.id,person.full_name FROM people person",
    "JOIN r1_g05_organization_memberships membership ON membership.subject_id=person.id",
    "JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id",
    "WHERE person.id=? AND person.active=1 AND membership.organization_id=?",
    "AND membership.valid_from<=? AND (membership.valid_to IS NULL OR membership.valid_to>?)",
    "AND membership.disabled_at IS NULL AND membership.revoked_at IS NULL",
    "AND assignment.role_id='ROLE-TECH-ASSIGNED' AND assignment.valid_from<=?",
    "AND (assignment.valid_to IS NULL OR assignment.valid_to>?) AND assignment.revoked_at IS NULL LIMIT 1",
  ].join(" "), normalized.assigneeSubjectId, actor.organizationId, actor.now, actor.now, actor.now, actor.now);
  if (!assignee) throw new P0Error("P0_ASSIGNEE_NOT_ALLOWED", 409, "مسئول فنی مجاز در این سازمان پیدا نشد");
  const key = idempotencyKey(request);
  const commandType = "p0.work_order.create";
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const workOrderId = await stableId("P0-WORK", `${actor.organizationId}:${key}`);
  const result = { workOrder: {
    taskKey: workOrderId,
    title: normalized.title,
    description: normalized.description,
    status: "واگذار شده",
    priority: normalized.priority,
    dueAt: normalized.dueAt,
    vehicleKey: normalized.vehicleId,
    cycleKey: normalized.cycleId,
    assignee: String(assignee.full_name),
  } };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`INSERT INTO p0_work_orders
      (id,organization_id,vehicle_id,ownership_cycle_id,title,description,assignee_subject_id,due_at,priority,status,created_by_subject_id)
      VALUES (?,?,?,?,?,?,?,?,?,'واگذار شده',?)`)
      .bind(workOrderId, actor.organizationId, normalized.vehicleId, normalized.cycleId, normalized.title,
        normalized.description, normalized.assigneeSubjectId, normalized.dueAt, normalized.priority, actor.subjectId),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:work-order`), actor,
      "work_order_assigned", "work_order", workOrderId, normalized.vehicleId, normalized.cycleId,
      fingerprint, { assigneeSubjectId: normalized.assigneeSubjectId, dueAt: normalized.dueAt }),
    receiptComplete(env.DB, receiptId, "work_order", workOrderId, result),
  ]);
  return noStore(result, 201);
}

async function assignedWorkOrder(db, actor, workOrderId, { reviewer = false } = {}) {
  const row = await first(db, [
    "SELECT work_order.*,vehicle.name AS vehicle_name,vehicle.plate,cycle.cycle_number,cycle.status AS cycle_status",
    "FROM p0_work_orders work_order JOIN vehicles vehicle ON vehicle.id=work_order.vehicle_id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.id=work_order.ownership_cycle_id",
    "WHERE work_order.id=? AND work_order.organization_id=?",
  ].join(" "), workOrderId, actor.organizationId);
  if (!row) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "دستورکار پیدا نشد");
  if (reviewer) {
    if (!hasObjectScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id))) {
      throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این دستورکار خارج از محدوده دسترسی شماست");
    }
  } else if (String(row.assignee_subject_id) !== actor.subjectId) {
    throw new P0Error("P0_ASSIGNED_WORK_ONLY", 403, "فقط مسئول تعیین‌شده می‌تواند این گزارش را ثبت کند");
  }
  return row;
}

async function recordWorkProgress(request, env, actor, workOrderId) {
  requireCapability(actor, "p0.work_order.progress");
  const workOrder = await assignedWorkOrder(env.DB, actor, workOrderId);
  if (["تأیید شده", "لغو شده"].includes(String(workOrder.status))) {
    throw new P0Error("P0_WORK_ORDER_FINAL", 409, "این دستورکار دیگر قابل گزارش نیست");
  }
  const body = await bodyJson(request);
  const normalized = {
    workOrderId,
    progressPercent: Math.trunc(Number(body.progressPercent)),
    resultText: requireValue(body.result, "نتیجه کار", 3000),
    performedAt: instant(body.performedAt, "زمان انجام"),
  };
  if (!Number.isInteger(normalized.progressPercent) || normalized.progressPercent < 0 || normalized.progressPercent > 100) {
    throw new P0Error("P0_VALIDATION_ERROR", 400, "درصد پیشرفت باید بین صفر تا صد باشد");
  }
  const key = idempotencyKey(request);
  const commandType = "p0.work_order.progress";
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const updateId = await stableId("P0-UPDATE", `${workOrderId}:${key}`);
  const recordedAt = new Date().toISOString();
  const nextStatus = normalized.progressPercent === 100 ? "منتظر بررسی" : "در حال انجام";
  const result = { update: {
    updateKey: updateId,
    taskKey: workOrderId,
    progress: normalized.progressPercent,
    result: normalized.resultText,
    performedAt: normalized.performedAt,
    recordedAt,
    status: nextStatus,
  } };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`INSERT INTO p0_work_order_updates
      (id,work_order_id,progress_percent,result_text,performed_at,recorded_at,created_by_subject_id)
      VALUES (?,?,?,?,?,?,?)`).bind(updateId, workOrderId, normalized.progressPercent, normalized.resultText,
      normalized.performedAt, recordedAt, actor.subjectId),
    env.DB.prepare("UPDATE p0_work_orders SET status=?,updated_at=? WHERE id=?")
      .bind(nextStatus, recordedAt, workOrderId),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:progress`), actor,
      "work_order_progress_recorded", "work_order_update", updateId, String(workOrder.vehicle_id),
      String(workOrder.ownership_cycle_id), fingerprint, { progressPercent: normalized.progressPercent, status: nextStatus }),
    receiptComplete(env.DB, receiptId, "work_order_update", updateId, result),
  ]);
  return noStore(result, 201);
}

async function reviewWork(request, env, actor, workOrderId) {
  requireCapability(actor, "p0.work_order.review");
  const workOrder = await assignedWorkOrder(env.DB, actor, workOrderId, { reviewer: true });
  if (String(workOrder.status) !== "منتظر بررسی") {
    throw new P0Error("P0_REVIEW_NOT_PENDING", 409, "نتیجه‌ای برای بررسی نهایی در انتظار نیست");
  }
  const body = await bodyJson(request);
  const decision = body.decision === "accepted" ? "accepted" : body.decision === "rejected" ? "rejected" : null;
  if (!decision) throw new P0Error("P0_VALIDATION_ERROR", 400, "تصمیم بررسی معتبر نیست");
  const latest = await first(env.DB, `SELECT id FROM p0_work_order_updates WHERE work_order_id=?
    ORDER BY recorded_at DESC,id DESC LIMIT 1`, workOrderId);
  if (!latest) throw new P0Error("P0_REVIEW_NOT_PENDING", 409, "گزارش قابل بررسی پیدا نشد");
  const note = cleanText(body.note, 2000);
  if (decision === "rejected" && !note) {
    throw new P0Error("P0_REVIEW_NOTE_REQUIRED", 400, "یادداشت بازگشت برای اصلاح الزامی است");
  }
  const normalized = { workOrderId, updateId: String(latest.id), decision, note };
  const key = idempotencyKey(request);
  const commandType = "p0.work_order.review";
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const reviewId = await stableId("P0-REVIEW", `${workOrderId}:${key}`);
  const reviewedAt = new Date().toISOString();
  const status = decision === "accepted" ? "تأیید شده" : "برگشت برای اصلاح";
  const result = { review: { taskKey: workOrderId, decision, note: normalized.note, reviewedAt, status } };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`INSERT INTO p0_work_order_reviews
      (id,work_order_id,update_id,decision,note,reviewed_by_subject_id,reviewed_at)
      VALUES (?,?,?,?,?,?,?)`).bind(reviewId, workOrderId, latest.id, decision, normalized.note, actor.subjectId, reviewedAt),
    env.DB.prepare("UPDATE p0_work_orders SET status=?,updated_at=? WHERE id=?")
      .bind(status, reviewedAt, workOrderId),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:review`), actor,
      decision === "accepted" ? "work_order_accepted" : "work_order_rejected", "work_order_review", reviewId,
      String(workOrder.vehicle_id), String(workOrder.ownership_cycle_id), fingerprint, { decision, status }),
    receiptComplete(env.DB, receiptId, "work_order_review", reviewId, result),
  ]);
  return noStore(result, 201);
}

async function recordProviderWork(request, env, actor) {
  requireCapability(actor, "p0.provider_work.write");
  const body = await bodyJson(request);
  const amountState = body.amountState === "known" ? "known" : body.amountState === "unpriced" ? "unpriced" : null;
  if (!amountState) throw new P0Error("P0_VALIDATION_ERROR", 400, "وضعیت مبلغ باید مشخص یا قیمت‌گذاری‌نشده باشد");
  if (amountState === "known") requireCapability(actor, "p0.provider_work.amount.write");
  const amountRial = amountState === "known" ? Math.trunc(Number(body.amountRial)) : null;
  if (amountState === "known" && (!Number.isSafeInteger(amountRial) || amountRial < 0)) {
    throw new P0Error("P0_VALIDATION_ERROR", 400, "مبلغ ریالی معتبر نیست");
  }
  if (amountState === "unpriced" && body.amountRial != null && cleanText(body.amountRial) !== "") {
    throw new P0Error("P0_UNPRICED_AMOUNT_MUST_BE_NULL", 400, "کار قیمت‌گذاری‌نشده نباید مبلغ ساختگی داشته باشد");
  }
  const reportedAmountInput = cleanText(body.reportedAmountRial, 30);
  const reportedAmountRial = reportedAmountInput ? Math.trunc(Number(reportedAmountInput)) : null;
  if (reportedAmountRial != null && (!Number.isSafeInteger(reportedAmountRial) || reportedAmountRial <= 0)) {
    throw new P0Error("P0_VALIDATION_ERROR", 400, "مبلغ اعلامی باید عدد صحیح مثبت باشد");
  }
  if (amountState === "known" && reportedAmountRial != null) {
    throw new P0Error("P0_VALIDATION_ERROR", 400, "مبلغ قطعی و مبلغ اعلامی هم‌زمان ثبت نمی‌شوند");
  }
  const referredAt = instant(body.referredAt || body.performedAt, "زمان ارجاع یا شروع");
  const expectedCompletionAt = instant(body.expectedCompletionAt || body.performedAt, "زمان مورد انتظار تکمیل");
  if (Date.parse(expectedCompletionAt) < Date.parse(referredAt)) {
    throw new P0Error("P0_EXPECTED_COMPLETION_BEFORE_REFERRAL", 400, "زمان مورد انتظار تکمیل نباید پیش از زمان ارجاع باشد");
  }
  const normalized = {
    vehicleId: requireValue(body.vehicleKey, "خودرو", 100),
    cycleId: requireValue(body.cycleKey, "چرخه", 100),
    providerId: requireValue(body.providerKey, "ارائه‌دهنده", 100),
    title: requireValue(body.title || body.description, "عنوان کار", 180),
    description: requireValue(body.description, "شرح کار", 3000),
    operationalStatus: ["برنامه‌ریزی شده", "در حال انجام", "انجام شده", "لغو شده"].includes(body.status)
      ? body.status : "انجام شده",
    referredAt,
    expectedCompletionAt,
    performedAt: referredAt,
    amountState,
    amountRial,
    reportedAmountRial,
  };
  await vehicleCycle(env.DB, actor, normalized.vehicleId, normalized.cycleId);
  const provider = await first(env.DB, "SELECT id,display_name FROM contact_entities WHERE id=? AND active=1", normalized.providerId);
  if (!provider) throw new P0Error("P0_PROVIDER_NOT_FOUND", 404, "ارائه‌دهنده انتخاب‌شده پیدا نشد");
  const key = idempotencyKey(request);
  const commandType = "p0.provider_work.create";
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const providerWorkId = await stableId("P0-PROVIDER-WORK", `${actor.organizationId}:${key}`);
  const recordedAt = new Date().toISOString();
  const financialReviewState = amountState === "unpriced" ? "pending" : "not_required";
  const row = {
    id: providerWorkId, provider_name: provider.display_name, work_description: normalized.description,
    work_title: normalized.title, referred_at: normalized.referredAt,
    expected_completion_at: normalized.expectedCompletionAt, reported_amount_rial: normalized.reportedAmountRial,
    operational_status: normalized.operationalStatus, performed_at: normalized.performedAt, recorded_at: recordedAt,
    amount_state: amountState, amount_rial: amountRial, financial_review_state: financialReviewState,
    vehicle_id: normalized.vehicleId, ownership_cycle_id: normalized.cycleId,
    vehicle_name: "", plate: "", cycle_number: 1, cycle_status: "",
  };
  const context = await vehicleCycle(env.DB, actor, normalized.vehicleId, normalized.cycleId);
  Object.assign(row, context);
  const result = { providerWork: publicProviderWork(row, actor.capabilities.has("p0.financial_review.read")) };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`INSERT INTO p0_provider_work
      (id,organization_id,vehicle_id,ownership_cycle_id,provider_party_id,work_description,operational_status,
       performed_at,recorded_at,amount_state,amount_rial,financial_review_state,created_by_subject_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(providerWorkId, actor.organizationId, normalized.vehicleId,
      normalized.cycleId, normalized.providerId, normalized.description, normalized.operationalStatus,
      normalized.performedAt, recordedAt, amountState, amountRial, financialReviewState, actor.subjectId),
    env.DB.prepare(`INSERT INTO p0_provider_work_details
      (provider_work_id,work_title,referred_at,expected_completion_at,reported_amount_rial)
      VALUES (?,?,?,?,?)`).bind(providerWorkId, normalized.title, normalized.referredAt,
      normalized.expectedCompletionAt, normalized.reportedAmountRial),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:provider-work`), actor,
      "provider_work_recorded", "provider_work", providerWorkId, normalized.vehicleId, normalized.cycleId,
      fingerprint, { title: normalized.title, amountState, financialReviewState,
        operationalStatus: normalized.operationalStatus, referredAt: normalized.referredAt,
        expectedCompletionAt: normalized.expectedCompletionAt }),
    receiptComplete(env.DB, receiptId, "provider_work", providerWorkId, result),
  ]);
  return noStore(result, 201);
}

async function providerWorkRecord(db, actor, providerWorkId) {
  const providerWork = await first(db, [
    "SELECT provider_work.*,provider.display_name AS provider_name,vehicle.name AS vehicle_name,vehicle.plate,",
    "cycle.cycle_number,cycle.status AS cycle_status,detail.work_title,detail.referred_at,",
    "detail.expected_completion_at,detail.reported_amount_rial,",
    "(SELECT audit.detail_json FROM p0_audit_events audit WHERE audit.entity_kind='provider_work'",
    "AND audit.entity_id=provider_work.id AND audit.action='provider_work_completed' ORDER BY audit.recorded_at DESC LIMIT 1) AS completion_detail_json",
    "FROM p0_provider_work provider_work JOIN contact_entities provider ON provider.id=provider_work.provider_party_id",
    "JOIN vehicles vehicle ON vehicle.id=provider_work.vehicle_id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.id=provider_work.ownership_cycle_id",
    "LEFT JOIN p0_provider_work_details detail ON detail.provider_work_id=provider_work.id",
    "WHERE provider_work.id=? AND provider_work.organization_id=?",
  ].join(" "), providerWorkId, actor.organizationId);
  if (!providerWork) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "کار ارائه‌دهنده پیدا نشد");
  await vehicleCycle(db, actor, String(providerWork.vehicle_id), String(providerWork.ownership_cycle_id));
  return providerWork;
}

async function providerWorkDetail(env, actor, providerWorkId) {
  requireCapability(actor, "p0.provider_work.write");
  const providerWork = await providerWorkRecord(env.DB, actor, providerWorkId);
  return noStore({ providerWork: publicProviderWork(providerWork, true) });
}

async function transitionProviderWork(request, env, actor, providerWorkId) {
  requireCapability(actor, "p0.provider_work.write");
  const body = await bodyJson(request);
  const transition = body.transition === "start" || body.transition === "complete" ? body.transition : null;
  if (!transition) throw new P0Error("P0_VALIDATION_ERROR", 400, "انتقال وضعیت کار معتبر نیست");
  const completionReport = transition === "complete"
    ? requireValue(body.completionReport, "گزارش پایان کار", 3000)
    : null;
  if (completionReport && completionReport.length < 2) {
    throw new P0Error("P0_VALIDATION_ERROR", 400, "گزارش پایان کار باید حداقل دو نویسه باشد");
  }
  const providerWork = await providerWorkRecord(env.DB, actor, providerWorkId);
  const currentStatus = String(providerWork.operational_status);
  const nextStatus = transition === "start" ? "در حال انجام" : "انجام شده";
  const expectedStatus = transition === "start" ? "برنامه‌ریزی شده" : "در حال انجام";
  const normalized = { providerWorkId, transition, completionReport };
  const key = idempotencyKey(request);
  const commandType = "p0.provider_work.status";
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  if (currentStatus !== expectedStatus) {
    throw new P0Error("P0_PROVIDER_WORK_STATUS_CONFLICT", 409,
      transition === "start" ? "فقط کار برنامه‌ریزی‌شده قابل شروع است" : "فقط کار در حال انجام قابل تکمیل است");
  }
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const changedAt = new Date().toISOString();
  const completedAt = transition === "complete" ? changedAt : String(providerWork.performed_at);
  const resultRow = {
    ...providerWork,
    operational_status: nextStatus,
    performed_at: completedAt,
    updated_at: changedAt,
    completion_detail_json: completionReport ? JSON.stringify({ completionReport }) : providerWork.completion_detail_json,
  };
  const result = {
    providerWork: publicProviderWork(resultRow, true),
    financialEffect: "none",
  };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`UPDATE p0_provider_work SET operational_status=?,performed_at=?,updated_at=?
      WHERE id=? AND organization_id=? AND operational_status=?`).bind(nextStatus, completedAt, changedAt,
      providerWorkId, actor.organizationId, expectedStatus),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:provider-status`), actor,
      transition === "start" ? "provider_work_started" : "provider_work_completed", "provider_work", providerWorkId,
      String(providerWork.vehicle_id), String(providerWork.ownership_cycle_id), fingerprint,
      { fromStatus: currentStatus, toStatus: nextStatus, completionReport, financialEffect: "none" }),
    receiptComplete(env.DB, receiptId, "provider_work", providerWorkId, result),
  ]);
  return noStore(result);
}

async function resolveProviderWorkAmount(request, env, actor, providerWorkId) {
  requireCapability(actor, "p0.provider_work.amount.write");
  requireCapability(actor, "p0.financial_review.read");
  const body = await bodyJson(request);
  const declaredAmountRial = Number(body.declaredAmountRial);
  if (!Number.isSafeInteger(declaredAmountRial) || declaredAmountRial <= 0) {
    throw new P0Error("P0_VALIDATION_ERROR", 400, "مبلغ اعلامی باید عدد صحیح مثبت باشد");
  }
  const providerWork = await providerWorkRecord(env.DB, actor, providerWorkId);
  if (String(providerWork.operational_status) === "لغو شده") {
    throw new P0Error("P0_PROVIDER_WORK_CANCELLED", 409, "کار لغوشده قابل تعیین مبلغ نیست");
  }
  const normalized = { providerWorkId, declaredAmountRial };
  const key = idempotencyKey(request);
  const commandType = "p0.provider_work.financial_review";
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  if (String(providerWork.amount_state) !== "unpriced" || providerWork.amount_rial != null
    || String(providerWork.financial_review_state) !== "pending") {
    throw new P0Error("P0_PROVIDER_WORK_ALREADY_PRICED", 409, "مبلغ این کار قبلاً تعیین تکلیف شده است");
  }
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const resolvedAt = new Date().toISOString();
  const resolvedRow = {
    ...providerWork,
    amount_state: "known",
    amount_rial: declaredAmountRial,
    reported_amount_rial: declaredAmountRial,
    financial_review_state: "resolved",
    updated_at: resolvedAt,
  };
  const result = {
    providerWork: publicProviderWork(resolvedRow, true),
    accountingEffect: "none",
    paymentEffect: "none",
  };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`UPDATE p0_provider_work
      SET amount_state='known',amount_rial=?,financial_review_state='resolved',updated_at=?
      WHERE id=? AND organization_id=? AND amount_state='unpriced' AND amount_rial IS NULL
        AND financial_review_state='pending'`).bind(declaredAmountRial, resolvedAt, providerWorkId, actor.organizationId),
    env.DB.prepare(`UPDATE p0_provider_work_details SET reported_amount_rial=?,updated_at=?
      WHERE provider_work_id=?`).bind(declaredAmountRial, resolvedAt, providerWorkId),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:financial-review`), actor,
      "provider_work_amount_resolved", "provider_work", providerWorkId, String(providerWork.vehicle_id),
      String(providerWork.ownership_cycle_id), fingerprint,
      { amountRial: declaredAmountRial, financialReviewState: "resolved", accountingEffect: "none", paymentEffect: "none" }),
    receiptComplete(env.DB, receiptId, "provider_work", providerWorkId, result),
  ]);
  return noStore(result);
}

async function evidenceSource(db, actor, sourceKind, sourceId, { write = false } = {}) {
  if (sourceKind === "work_order_update") {
    const row = await first(db, [
      "SELECT update_row.id,work_order.id AS work_order_id,work_order.organization_id,work_order.vehicle_id,",
      "work_order.ownership_cycle_id,work_order.assignee_subject_id",
      "FROM p0_work_order_updates update_row JOIN p0_work_orders work_order ON work_order.id=update_row.work_order_id",
      "WHERE update_row.id=? AND work_order.organization_id=?",
    ].join(" "), sourceId, actor.organizationId);
    if (!row) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "گزارش کار پیدا نشد");
    if (actor.roleId === "ROLE-TECH-ASSIGNED") {
      if (String(row.assignee_subject_id) !== actor.subjectId) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این مدرک خارج از کار واگذارشده شماست");
    } else {
      if (write) requireCapability(actor, "p0.evidence.write"); else requireCapability(actor, "p0.evidence.read");
      if (!hasObjectScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id))) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این مدرک خارج از محدوده شماست");
    }
    return row;
  }
  if (sourceKind === "provider_work") {
    if (write) requireCapability(actor, "p0.provider_work.write"); else requireCapability(actor, "p0.provider_work.read");
    const row = await first(db, `SELECT id,organization_id,vehicle_id,ownership_cycle_id FROM p0_provider_work
      WHERE id=? AND organization_id=?`, sourceId, actor.organizationId);
    if (!row) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "کار ارائه‌دهنده پیدا نشد");
    if (!hasObjectScope(actor, String(row.vehicle_id), String(row.ownership_cycle_id))) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این مدرک خارج از محدوده شماست");
    return row;
  }
  throw new P0Error("P0_EVIDENCE_SOURCE_INVALID", 400, "نوع مدرک معتبر نیست");
}

function safeFileName(value) {
  const normalized = requireValue(value, "نام فایل", 180).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-");
  return normalized || "evidence";
}

async function uploadEvidence(request, env, actor) {
  requireCapability(actor, "p0.evidence.write");
  if (!env.FILES?.put || !env.FILES?.get) throw new P0Error("P0_EVIDENCE_STORAGE_UNAVAILABLE", 503, "فضای نگهداری مدرک در دسترس نیست");
  let form;
  try { form = await request.formData(); } catch { throw new P0Error("P0_MULTIPART_REQUIRED", 400, "فایل مدرک ارسال نشده است"); }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new P0Error("P0_EVIDENCE_REQUIRED", 400, "یک تصویر یا سند انتخاب کنید");
  if (file.size < 1 || file.size > MAX_EVIDENCE_BYTES) throw new P0Error("P0_EVIDENCE_SIZE_INVALID", 413, "حجم مدرک باید کمتر از ۱۰ مگابایت باشد");
  if (!EVIDENCE_TYPES.has(file.type)) throw new P0Error("P0_EVIDENCE_TYPE_INVALID", 415, "فقط تصویر یا PDF مجاز است");
  const sourceKind = requireValue(form.get("sourceKind"), "نوع مدرک", 40);
  const sourceId = requireValue(form.get("sourceKey"), "رکورد مرتبط", 120);
  const source = await evidenceSource(env.DB, actor, sourceKind, sourceId, { write: true });
  const bytes = await file.arrayBuffer();
  const contentSha256 = await sha256(bytes);
  const fileName = safeFileName(file.name);
  const key = idempotencyKey(request);
  const commandType = "p0.evidence.upload";
  const normalized = { sourceKind, sourceId, fileName, contentType: file.type, size: file.size, contentSha256 };
  const fingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const attachmentId = await stableId("P0-ATTACHMENT", `${actor.organizationId}:${sourceKind}:${sourceId}:${key}`);
  const objectKey = ["p0", actor.organizationId, String(source.vehicle_id), String(source.ownership_cycle_id),
    sourceKind, sourceId, attachmentId, fileName].map((part) => encodeURIComponent(part)).join("/");
  if (!existing) {
    await env.DB.batch([
      receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
      env.DB.prepare(`INSERT INTO p0_attachment_intents
        (attachment_id,command_receipt_id,organization_id,source_kind,source_id,vehicle_id,ownership_cycle_id,
         object_key,file_name,content_type,expected_size_bytes,expected_content_sha256,state,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'pending_r2',?)`).bind(attachmentId, receiptId, actor.organizationId,
        sourceKind, sourceId, source.vehicle_id, source.ownership_cycle_id, objectKey, fileName, file.type,
        file.size, contentSha256, actor.subjectId),
    ]);
  }
  let stored = await env.FILES.head?.(objectKey);
  if (!stored || stored.size !== file.size || stored.customMetadata?.sha256 !== contentSha256) {
    stored = await env.FILES.put(objectKey, bytes, {
      httpMetadata: { contentType: file.type },
      customMetadata: { sha256: contentSha256, sourceKind, sourceId },
      sha256: contentSha256,
    });
  }
  if (!stored?.version || !stored?.etag) throw new P0Error("P0_EVIDENCE_STORAGE_FAILED", 502, "ثبت پایدار مدرک کامل نشد");
  const availableAt = new Date().toISOString();
  const result = { attachment: {
    attachmentKey: attachmentId,
    fileName,
    contentType: file.type,
    sizeBytes: file.size,
    sha256: contentSha256,
    sourceKind,
    createdAt: availableAt,
    downloadHref: `${PREFIX}/evidence/${encodeURIComponent(attachmentId)}/content`,
  } };
  const finalized = await first(env.DB, "SELECT state FROM p0_attachment_intents WHERE attachment_id=?", attachmentId);
  if (finalized?.state !== "available") {
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO attachments
        (id,entity_type,entity_id,vehicle_id,object_key,file_name,content_type,size_bytes,uploaded_by)
        VALUES (?,?,?,?,?,?,?,?,?)`).bind(attachmentId, sourceKind, sourceId, source.vehicle_id, objectKey,
        fileName, file.type, file.size, actor.subjectId),
      env.DB.prepare(`INSERT OR IGNORE INTO p0_attachment_integrity
        (attachment_id,content_sha256,object_key,r2_version,r2_etag,verified_size_bytes,verified_at)
        VALUES (?,?,?,?,?,?,?)`).bind(attachmentId, contentSha256, objectKey, stored.version, stored.etag, file.size, availableAt),
      env.DB.prepare(`UPDATE p0_attachment_intents SET state='available',r2_version=?,r2_etag=?,available_at=?
        WHERE attachment_id=? AND state='pending_r2'`).bind(stored.version, stored.etag, availableAt, attachmentId),
      env.DB.prepare(`INSERT OR IGNORE INTO p0_attachment_lifecycle
        (attachment_id,lifecycle_state,created_by_subject_id,updated_by_subject_id,created_at,updated_at)
        VALUES (?,'active',?,?,?,?)`).bind(attachmentId, actor.subjectId, actor.subjectId, availableAt, availableAt),
      auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:attachment`), actor,
        "evidence_available", "attachment", attachmentId, String(source.vehicle_id),
        String(source.ownership_cycle_id), fingerprint, { sourceKind, contentSha256, sizeBytes: file.size }),
      receiptComplete(env.DB, receiptId, "attachment", attachmentId, result),
    ]);
  }
  return noStore(result, 201);
}

async function replaceEvidence(request, env, actor, attachmentId) {
  requireCapability(actor, "p0.evidence.write");
  const current = await first(env.DB, [
    "SELECT intent.*,COALESCE(lifecycle.lifecycle_state,'active') AS lifecycle_state",
    "FROM p0_attachment_intents intent LEFT JOIN p0_attachment_lifecycle lifecycle",
    "ON lifecycle.attachment_id=intent.attachment_id",
    "WHERE intent.attachment_id=? AND intent.state='available'",
  ].join(" "), attachmentId);
  if (!current || String(current.lifecycle_state) !== "active") {
    throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "مدرک فعال برای جایگزینی پیدا نشد");
  }
  await evidenceSource(env.DB, actor, String(current.source_kind), String(current.source_id), { write: true });
  let incoming;
  try { incoming = await request.formData(); } catch { throw new P0Error("P0_MULTIPART_REQUIRED", 400, "فایل جایگزین ارسال نشده است"); }
  const file = incoming.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new P0Error("P0_EVIDENCE_REQUIRED", 400, "فایل جایگزین را انتخاب کنید");
  const forwarded = new FormData();
  forwarded.set("sourceKind", String(current.source_kind));
  forwarded.set("sourceKey", String(current.source_id));
  forwarded.set("file", file);
  const uploadRequest = new Request(request.url, {
    method: "POST",
    headers: { "idempotency-key": idempotencyKey(request) },
    body: forwarded,
  });
  const uploadResponse = await uploadEvidence(uploadRequest, env, actor);
  const uploadPayload = await uploadResponse.clone().json();
  if (!uploadResponse.ok || !uploadPayload?.attachment?.attachmentKey) return uploadResponse;
  const nextAttachmentId = String(uploadPayload.attachment.attachmentKey);
  const changedAt = new Date().toISOString();
  const fingerprint = await objectHash({ attachmentId, nextAttachmentId, action: "replace" });
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO p0_attachment_lifecycle
      (attachment_id,lifecycle_state,created_by_subject_id,updated_by_subject_id,created_at,updated_at)
      VALUES (?,'active',?,?,?,?)`).bind(attachmentId, current.created_by_subject_id, actor.subjectId,
        String(current.created_at), changedAt),
    env.DB.prepare(`UPDATE p0_attachment_lifecycle SET lifecycle_state='replaced',updated_by_subject_id=?,
      updated_at=?,replaced_by_attachment_id=? WHERE attachment_id=? AND lifecycle_state='active'`)
      .bind(actor.subjectId, changedAt, nextAttachmentId, attachmentId),
    env.DB.prepare(`UPDATE p0_attachment_lifecycle SET supersedes_attachment_id=?,updated_by_subject_id=?,updated_at=?
      WHERE attachment_id=? AND lifecycle_state='active'`).bind(attachmentId, actor.subjectId, changedAt, nextAttachmentId),
    auditInsertIgnore(env.DB, await stableId("P0-AUDIT", `evidence-replaced:${attachmentId}:${nextAttachmentId}`), actor,
      "evidence_replaced", "attachment", nextAttachmentId, String(current.vehicle_id),
      String(current.ownership_cycle_id), fingerprint, { replacedAttachmentId: attachmentId }),
  ]);
  return noStore({ attachment: uploadPayload.attachment, replaced: true });
}

async function softDeleteEvidence(request, env, actor, attachmentId) {
  requireCapability(actor, "p0.evidence.write");
  const current = await first(env.DB, [
    "SELECT intent.*,COALESCE(lifecycle.lifecycle_state,'active') AS lifecycle_state",
    "FROM p0_attachment_intents intent LEFT JOIN p0_attachment_lifecycle lifecycle",
    "ON lifecycle.attachment_id=intent.attachment_id WHERE intent.attachment_id=? AND intent.state='available'",
  ].join(" "), attachmentId);
  if (!current) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "مدرک پیدا نشد");
  await evidenceSource(env.DB, actor, String(current.source_kind), String(current.source_id), { write: true });
  const body = await bodyJson(request);
  const reason = requireValue(body.reason, "دلیل حذف نرم", 500);
  const key = idempotencyKey(request);
  const commandType = "p0.evidence.soft_delete";
  const fingerprint = await objectHash({ attachmentId, reason });
  const existing = await loadReceipt(env.DB, actor, commandType, key, fingerprint);
  const replay = completedResult(existing);
  if (replay) return noStore({ ...replay, replayed: true });
  if (String(current.lifecycle_state) !== "active") {
    throw new P0Error("P0_EVIDENCE_NOT_ACTIVE", 409, "این مدرک دیگر در نسخه فعال پرونده نیست");
  }
  const receiptId = await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const changedAt = new Date().toISOString();
  const result = { attachmentKey: attachmentId, lifecycleState: "deleted", objectPreserved: true };
  await env.DB.batch([
    receiptInsert(env.DB, receiptId, actor, commandType, key, fingerprint),
    env.DB.prepare(`INSERT OR IGNORE INTO p0_attachment_lifecycle
      (attachment_id,lifecycle_state,created_by_subject_id,updated_by_subject_id,created_at,updated_at)
      VALUES (?,'active',?,?,?,?)`).bind(attachmentId, current.created_by_subject_id, actor.subjectId,
        String(current.created_at), changedAt),
    env.DB.prepare(`UPDATE p0_attachment_lifecycle SET lifecycle_state='deleted',updated_by_subject_id=?,
      updated_at=?,deleted_at=?,delete_reason=? WHERE attachment_id=? AND lifecycle_state='active'`)
      .bind(actor.subjectId, changedAt, changedAt, reason, attachmentId),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:soft-delete`), actor,
      "evidence_soft_deleted", "attachment", attachmentId, String(current.vehicle_id),
      String(current.ownership_cycle_id), fingerprint, { reason, objectPreserved: true }),
    receiptComplete(env.DB, receiptId, "attachment", attachmentId, result),
  ]);
  return noStore(result);
}

async function downloadEvidence(request, env, actor, attachmentId) {
  const intent = await first(env.DB, `SELECT intent.*,COALESCE(lifecycle.lifecycle_state,'active') AS lifecycle_state
    FROM p0_attachment_intents intent LEFT JOIN p0_attachment_lifecycle lifecycle
      ON lifecycle.attachment_id=intent.attachment_id
    WHERE intent.attachment_id=? AND intent.state='available'`, attachmentId);
  if (!intent) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "مدرک پیدا نشد");
  if (String(intent.lifecycle_state) !== "active") throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "این مدرک در نسخه فعال پرونده نیست");
  await evidenceSource(env.DB, actor, String(intent.source_kind), String(intent.source_id));
  const object = await env.FILES?.get(String(intent.object_key));
  if (!object) throw new P0Error("P0_EVIDENCE_STORAGE_MISSING", 404, "فایل مدرک در فضای نگهداری پیدا نشد");
  const headers = new Headers({
    "content-type": String(intent.content_type),
    "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(String(intent.file_name))}`,
    "cache-control": "private, no-store, max-age=0",
    "x-content-type-options": "nosniff",
    etag: String(intent.r2_etag),
    vary: "cookie",
  });
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

const BUSINESS_TIMELINE_ACTIONS = new Set([
  "vehicle_created", "duplicate_vin_resolved", "vehicle_intake_updated", "vehicle_archived",
  "follow_up_created", "follow_up_reopened", "follow_up_closed",
  "work_order_assigned", "work_order_progress_recorded", "work_order_accepted", "work_order_rejected",
  "provider_work_recorded", "provider_work_started", "provider_work_completed", "provider_work_amount_resolved",
]);

function businessTimeline(rowsInput) {
  const events = [];
  const mediaGroups = new Map();
  for (const row of rowsInput) {
    const action = String(row.action);
    const detail = parsedJson(row.detail_json);
    const recordedAt = String(row.recorded_at);
    if (action === "operation_file_available") {
      if (detail.sourceKind !== "vehicle_intake" || detail.fileRole === "derivative") continue;
      const category = cleanText(detail.mediaCategory, 40);
      if (!INTAKE_PHOTO_CATEGORIES.has(category) && !["intake_video", "intake_audio"].includes(category)) continue;
      const groupKey = cleanText(detail.submissionKey, 180) || cleanText(detail.sourceId, 120) || "legacy-current-intake";
      const group = mediaGroups.get(groupKey) || {
        action: "intake_media_recorded",
        entityKind: "vehicle_intake",
        recordedAt,
        detail: { photoCount: 0, videoCount: 0, audioCount: 0, fileCount: 0, files: [] },
      };
      if (recordedAt > group.recordedAt) group.recordedAt = recordedAt;
      if (INTAKE_PHOTO_CATEGORIES.has(category)) group.detail.photoCount += 1;
      else if (category === "intake_video") group.detail.videoCount += 1;
      else group.detail.audioCount += 1;
      group.detail.fileCount += 1;
      group.detail.files.push({ fileKey: String(row.entity_id), mediaCategory: category, sizeBytes: Number(detail.sizeBytes || 0) });
      mediaGroups.set(groupKey, group);
      continue;
    }
    if (!BUSINESS_TIMELINE_ACTIONS.has(action)) continue;
    events.push({ action, entityKind: String(row.entity_kind), recordedAt, detail });
  }
  return [...events, ...mediaGroups.values()]
    .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt));
}

async function enrichIntakeForEdit(db, intake, tasks) {
  if (!intake) return null;
  const details = await first(db, `SELECT insurance_expires_on,fuel_card_pin,technical_inspection_expires_on
    FROM p0_vehicle_intake_details WHERE intake_id=? AND organization_id=?`, intake.intakeKey, intake.organizationId);
  const activeTaskIds = new Set(tasks.filter((task) => !["لغو شده", "تأیید شده"].includes(task.status)).map((task) => task.taskKey));
  const documentFollowUps = [];
  for (const code of INTAKE_DOCUMENTS.keys()) {
    if (code === "none") continue;
    const taskId = await stableId("P0-WORK", `${intake.intakeKey}:document-follow-up:${code}`);
    if (activeTaskIds.has(taskId)) documentFollowUps.push(code);
  }
  return {
    ...intake,
    description: cleanPersianText(intake.description, 3000) || null,
    insuranceExpiresOn: details?.insurance_expires_on ? String(details.insurance_expires_on) : null,
    fuelCardPinSet: Boolean(cleanText(details?.fuel_card_pin, 10)),
    technicalInspectionExpiresOn: details?.technical_inspection_expires_on ? String(details.technical_inspection_expires_on) : null,
    documentFollowUps,
  };
}

async function vehicleWorkspace(env, actor, vehicleId, cycleId) {
  const technical = actor.roleId === "ROLE-TECH-ASSIGNED";
  if (!technical) requireCapability(actor, "p0.vehicle.read");
  const context = await vehicleCycle(env.DB, actor, vehicleId, cycleId, { allowAssigned: technical });
  const tasks = await workOrders(env.DB, actor, { vehicleId, cycleId });
  if (technical && tasks.length === 0) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این خودرو خارج از کار واگذارشده شماست");
  const providerWork = technical ? [] : await providerWorkRows(env.DB, actor, { vehicleId, cycleId });
  const attachments = await attachmentRows(env.DB, actor, vehicleId, cycleId);
  const rawIntake = technical ? null : await intakeDetails(env.DB, actor, vehicleId, cycleId);
  const intake = technical ? null : await enrichIntakeForEdit(env.DB,
    rawIntake ? { ...rawIntake, organizationId: actor.organizationId } : null, tasks);
  if (intake) delete intake.organizationId;
  const timeline = technical ? [] : businessTimeline(await all(env.DB, [
    "SELECT action,entity_kind,entity_id,recorded_at,detail_json FROM p0_audit_events",
    "WHERE organization_id=? AND vehicle_id=? AND ownership_cycle_id=?",
    `AND action IN ('vehicle_created','duplicate_vin_resolved','vehicle_intake_updated','vehicle_archived',
      'follow_up_created','follow_up_reopened','follow_up_closed',
      'work_order_assigned','work_order_progress_recorded','work_order_accepted','work_order_rejected',
      'provider_work_recorded','provider_work_started','provider_work_completed','provider_work_amount_resolved',
      'operation_file_available')`,
    "ORDER BY recorded_at DESC LIMIT 500",
  ].join(" "), actor.organizationId, vehicleId, cycleId));
  return noStore({
    vehicle: {
      vehicleKey: String(context.vehicle_id),
      label: vehicleLabel(context),
      plate: cleanText(context.plate, 80) || null,
      plateType: cleanText(context.plate_type_code, 40) || null,
      modelYear: context.model_year == null ? null : Number(context.model_year),
      color: cleanText(context.color, 60) || null,
      operationalReference: cleanText(context.operational_reference, 100) || intake?.operationalReference || null,
      ...(technical ? {} : { vin: cleanText(context.full_vin, 17) || null }),
      status: cleanText(context.vehicle_status, 100),
    },
    cycle: {
      cycleKey: String(context.cycle_id), label: cycleLabel(context), number: Number(context.cycle_number),
      type: cleanText(context.cycle_type, 80), status: cleanText(context.cycle_status, 80),
      openedOn: cleanText(context.opened_on, 30), closedOn: context.closed_on ? String(context.closed_on) : null,
    },
    tasks,
    providerWork,
    attachments,
    intake,
    timeline,
    currentStatus: tasks.some((task) => task.status === "منتظر بررسی") ? "در انتظار بررسی کار" :
      providerWork.some((item) => item.amountState === "unpriced" && item.financialReview === "pending")
        ? "نیازمند بررسی مالی کار بیرونی" : cleanText(context.vehicle_status, 100),
  });
}

async function commandStatus(env, actor, commandType, key) {
  requireCapability(actor, "p0.vehicle.intake");
  if (commandType !== "p0.vehicle.find_or_create") throw new P0Error("P0_COMMAND_STATUS_TYPE_INVALID", 400, "نوع درخواست قابل بررسی نیست");
  const normalizedKey = requireValue(key, "کلید ثبت", 200);
  const row = await first(env.DB, `SELECT state,target_kind,target_id,result_json FROM p0_command_receipts
    WHERE organization_id=? AND command_type=? AND idempotency_key=?`, actor.organizationId, commandType, normalizedKey);
  if (!row) return noStore({ state: "unknown", result: null });
  let result = null;
  if (row.state === "completed" && row.result_json) {
    try { result = JSON.parse(String(row.result_json)); } catch { result = null; }
  }
  return noStore({ state: String(row.state), targetKind: row.target_kind || null, targetId: row.target_id || null, result });
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

async function vehicleDeletionImpact(env, actor, vehicleId) {
  if (actor.roleId !== "ROLE-MANAGEMENT") throw new P0Error("P0_AUTHORIZATION_DENIED", 403, "بررسی حذف خودرو فقط برای نقش مجاز است");
  const vehicle = await first(env.DB, `SELECT vehicle.id,vehicle.name,vehicle.plate,vehicle.sold,
      identity.confirmed_by_user_id
    FROM vehicles vehicle LEFT JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id
    WHERE vehicle.id=?`, vehicleId);
  if (!vehicle) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "خودرو پیدا نشد");
  const cycles = await all(env.DB, `SELECT id,status,closed_on FROM vehicle_ownership_cycles
    WHERE vehicle_id=? ORDER BY cycle_number DESC`, vehicleId);
  const currentCycle = cycles.find((cycle) => String(cycle.status) === "فعال" && !cycle.closed_on) || null;
  const explicitlyScoped = actor.scopes.some((scope) =>
    (scope.kind === "vehicle" && scope.objectId === vehicleId)
    || (scope.kind === "ownership_cycle" && cycles.some((cycle) => String(cycle.id) === scope.objectId)));
  const organizationScoped = actor.scopes.some((scope) => scope.kind === "organization" && scope.objectId === actor.organizationId);
  if (organizationScoped && !explicitlyScoped) {
    const organizationBinding = await first(env.DB, `SELECT 1 AS allowed FROM (
      SELECT organization_id FROM p0_vehicle_intakes_v2 WHERE vehicle_id=?
      UNION ALL SELECT organization_id FROM p0_work_orders WHERE vehicle_id=?
      UNION ALL SELECT organization_id FROM p0_provider_work WHERE vehicle_id=?
      UNION ALL SELECT organization_id FROM p0_audit_events WHERE vehicle_id=?
    ) relation WHERE organization_id=? LIMIT 1`, vehicleId, vehicleId, vehicleId, vehicleId, actor.organizationId);
    if (!organizationBinding) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این خودرو به سازمان فعال متصل نیست");
  }
  if (!hasObjectScope(actor, vehicleId, currentCycle ? String(currentCycle.id) : "")) {
    throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این خودرو خارج از محدوده دسترسی شماست");
  }

  const tables = await all(env.DB, `SELECT name FROM sqlite_master
    WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`);
  const dependencies = [];
  for (const row of tables) {
    const table = String(row.name);
    if (["vehicles", "vehicle_asset_identities"].includes(table)) continue;
    const foreignKeys = await all(env.DB, `PRAGMA foreign_key_list(${quoteIdentifier(table)})`);
    const vehicleColumns = [...new Set(foreignKeys
      .filter((foreignKey) => String(foreignKey.table) === "vehicles" && String(foreignKey.to) === "id")
      .map((foreignKey) => String(foreignKey.from)))];
    if (!vehicleColumns.length) continue;
    const predicate = vehicleColumns.map((column) => `${quoteIdentifier(column)}=?`).join(" OR ");
    const countRow = await first(env.DB, `SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)} WHERE ${predicate}`,
      ...vehicleColumns.map(() => vehicleId));
    const count = Number(countRow?.count || 0);
    if (count > 0) dependencies.push({ kind: table, count });
  }
  const dependencyCount = dependencies.reduce((sum, item) => sum + item.count, 0);
  return {
    vehicle: { vehicleKey: String(vehicle.id), name: String(vehicle.name), plate: String(vehicle.plate), archived: Boolean(Number(vehicle.sold)) },
    currentCycleKey: currentCycle ? String(currentCycle.id) : null,
    dependencies,
    dependencyCount,
    canHardDelete: dependencyCount === 0,
    recommendedAction: dependencyCount === 0 ? "delete" : "archive",
  };
}

async function vehicleDeletionImpactResponse(env, actor, vehicleId) {
  return noStore(await vehicleDeletionImpact(env, actor, vehicleId));
}

async function disposeVehicle(request, env, actor, vehicleId) {
  const impact = await vehicleDeletionImpact(env, actor, vehicleId);
  const body = await bodyJson(request);
  const reason = requireValue(body.reason, "دلیل اقدام", 500);
  const confirmation = requireValue(body.confirmation, "تأیید پلاک یا شناسه خودرو", 160);
  const confirmedPlate = parseIranianPlate(confirmation);
  const storedPlate = parseIranianPlate(impact.vehicle.plate);
  if (confirmation !== vehicleId && (!confirmedPlate || !storedPlate || confirmedPlate.normalized !== storedPlate.normalized)) {
    throw new P0Error("P0_VEHICLE_CONFIRMATION_MISMATCH", 409, "پلاک یا شناسه واردشده با این خودرو مطابقت ندارد");
  }
  const action = body.action === "archive" ? "archive" : body.action === "delete" ? "delete" : null;
  if (!action) throw new P0Error("P0_VEHICLE_DISPOSITION_INVALID", 400, "اقدام حذف یا بایگانی را مشخص کنید");
  if (action === "delete" && !impact.canHardDelete) {
    throw new P0Error("P0_VEHICLE_ARCHIVE_REQUIRED", 409, "این خودرو رکورد وابسته دارد و فقط می‌تواند به‌صورت امن بایگانی شود");
  }
  const key = idempotencyKey(request);
  const commandType = action === "archive" ? "p0.vehicle.archive.confirmed" : "p0.vehicle.delete.controlled";
  const requestFingerprint = await objectHash({ vehicleId, action, reason, confirmation: confirmation === vehicleId ? "vehicle_id" : "plate" });
  const existing = await loadReceipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = completedResult(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  const now = new Date().toISOString();
  const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const cycleId = impact.currentCycleKey;
  const result = action === "archive"
    ? { vehicleKey: vehicleId, cycleKey: cycleId, archived: true, deleted: false }
    : { vehicleKey: vehicleId, archived: false, deleted: true };
  const statements = [];
  if (!existing) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
  if (action === "archive") {
    statements.push(
      env.DB.prepare("UPDATE vehicles SET sold=1,status='بایگانی شده',updated_at=? WHERE id=?").bind(now, vehicleId),
      env.DB.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on=? WHERE vehicle_id=? AND status='فعال' AND closed_on IS NULL")
        .bind(now.slice(0, 10), vehicleId),
      auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:archive`), actor, "vehicle_archived", "vehicle", vehicleId,
        vehicleId, cycleId, requestFingerprint, { reason, dependencyCount: impact.dependencyCount, confirmed: true }),
    );
  } else {
    statements.push(
      env.DB.prepare("DELETE FROM vehicle_asset_identities WHERE vehicle_id=?").bind(vehicleId),
      env.DB.prepare("DELETE FROM vehicles WHERE id=?").bind(vehicleId),
      auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:delete`), actor, "vehicle_hard_deleted", "vehicle", vehicleId,
        null, null, requestFingerprint, { reason, dependencyCount: 0, confirmed: true }),
    );
  }
  statements.push(receiptComplete(env.DB, receiptId, "vehicle", vehicleId, result));
  await env.DB.batch(statements);
  return noStore(result);
}

async function archiveVehicle(request, env, actor, vehicleId) {
  if (actor.roleId !== "ROLE-MANAGEMENT") throw new P0Error("P0_AUTHORIZATION_DENIED", 403, "بایگانی پرونده فقط برای نقش مجاز است");
  const body = await bodyJson(request);
  const reason = requireValue(body.reason, "دلیل بایگانی", 500);
  const context = await first(env.DB, `SELECT vehicle.id AS vehicle_id,cycle.id AS cycle_id FROM vehicles vehicle
    JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id AND cycle.status='فعال' AND cycle.closed_on IS NULL
    JOIN p0_vehicle_intakes_v2 intake ON intake.vehicle_id=vehicle.id AND intake.ownership_cycle_id=cycle.id
      AND intake.organization_id=? AND intake.deleted_at IS NULL
    WHERE vehicle.id=? AND COALESCE(vehicle.sold,0)=0`, actor.organizationId, vehicleId);
  if (!context) throw new P0Error("P0_RESOURCE_NOT_FOUND", 404, "پرونده فعال برای بایگانی پیدا نشد");
  if (!hasObjectScope(actor, String(context.vehicle_id), String(context.cycle_id))) throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این پرونده خارج از محدوده دسترسی شماست");
  const key = request.headers.get("idempotency-key") || "";
  const commandType = "p0.vehicle.archive";
  const requestFingerprint = await objectHash({ vehicleId, cycleId: context.cycle_id, reason });
  const existing = await loadReceipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = completedResult(existing);
  if (previous) return noStore({ ...previous, replayed: true });
  const now = new Date().toISOString();
  const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const result = { vehicleKey: vehicleId, cycleKey: String(context.cycle_id), archived: true };
  const statements = [];
  if (!existing) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
  statements.push(
    env.DB.prepare("UPDATE vehicles SET sold=1,status='بایگانی شده',updated_at=? WHERE id=? AND COALESCE(sold,0)=0").bind(now, vehicleId),
    env.DB.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on=? WHERE id=? AND status='فعال' AND closed_on IS NULL").bind(now.slice(0, 10), context.cycle_id),
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:archive`), actor, "vehicle_archived", "vehicle", vehicleId,
      vehicleId, String(context.cycle_id), requestFingerprint, { reason }),
    receiptComplete(env.DB, receiptId, "vehicle", vehicleId, result),
  );
  await env.DB.batch(statements);
  return noStore(result);
}

async function updateIntake(request, env, actor, intakeId) {
  requireCapability(actor, "p0.vehicle.intake");
  const intake = await first(env.DB, `SELECT intake.*,detail.vehicle_type_code,detail.vehicle_type_label,detail.description,
      detail.insurance_expires_on,detail.fuel_card_pin,detail.technical_inspection_expires_on,
      vehicle.name AS vehicle_name,vehicle.plate,vehicle.model_year,vehicle.color,
      identity.full_vin,cycle.opened_on,cycle.status AS cycle_status,cycle.closed_on
    FROM p0_vehicle_intakes_v2 intake
    JOIN vehicles vehicle ON vehicle.id=intake.vehicle_id
    JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id
    JOIN vehicle_ownership_cycles cycle ON cycle.id=intake.ownership_cycle_id AND cycle.vehicle_id=vehicle.id
    LEFT JOIN p0_vehicle_intake_details detail ON detail.intake_id=intake.id AND detail.organization_id=intake.organization_id
    WHERE intake.id=? AND intake.organization_id=? AND intake.deleted_at IS NULL`, intakeId, actor.organizationId);
  if (!intake || !hasObjectScope(actor, String(intake.vehicle_id), String(intake.ownership_cycle_id))) {
    throw new P0Error("P0_OBJECT_SCOPE_DENIED", 403, "این پذیرش خارج از محدوده دسترسی شماست");
  }
  await vehicleCycle(env.DB, actor, String(intake.vehicle_id), String(intake.ownership_cycle_id));
  const body = await bodyJson(request);
  const fullEditRequested = ["vehicleType", "otherVehicleType", "fullVin", "vin", "plate", "modelYear", "year", "color",
    "businessDate", "occurredAt", "openedAt", "timeProvided", "documents", "belongings", "documentFollowUps",
    "insuranceExpiresOn", "fuelCardPin", "technicalInspectionExpiresOn"].some((field) => owns(body, field));
  const key = idempotencyKey(request);
  const commandType = "p0.vehicle_intake.update";

  if (!fullEditRequested) {
    const description = cleanText(body.description, 3000);
    const requestFingerprint = await objectHash({ intakeId, description });
    const existing = await loadReceipt(env.DB, actor, commandType, key, requestFingerprint);
    const previous = completedResult(existing);
    if (previous) return noStore({ ...previous, replayed: true });
    const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
    const now = new Date().toISOString();
    const result = { intakeKey: intakeId, description };
    const statements = [];
    if (!existing) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
    statements.push(
      env.DB.prepare("UPDATE p0_vehicle_intake_details SET description=?,updated_at=? WHERE intake_id=? AND organization_id=?")
        .bind(description || null, now, intakeId, actor.organizationId),
      auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:intake-update`), actor, "vehicle_intake_updated",
        "vehicle_intake", intakeId, String(intake.vehicle_id), String(intake.ownership_cycle_id), requestFingerprint, { fields: ["description"] }),
      receiptComplete(env.DB, receiptId, "vehicle_intake", intakeId, result),
    );
    await env.DB.batch(statements);
    return noStore(result);
  }

  const itemRows = await all(env.DB, `SELECT category,item_code FROM p0_vehicle_intake_items
    WHERE intake_id=? AND organization_id=? AND deleted_at IS NULL`, intakeId, actor.organizationId);
  const currentDocumentCodes = itemRows.filter((item) => item.category === "document").map((item) => String(item.item_code));
  const currentBelongingCodes = itemRows.filter((item) => item.category === "belonging").map((item) => String(item.item_code));
  const workOrderRows = await all(env.DB, `SELECT id,status FROM p0_work_orders
    WHERE organization_id=? AND vehicle_id=? AND ownership_cycle_id=?`, actor.organizationId, intake.vehicle_id, intake.ownership_cycle_id);
  const workOrderStatuses = new Map(workOrderRows.map((row) => [String(row.id), String(row.status)]));
  const followUpTaskIds = new Map();
  const currentDocumentFollowUps = [];
  for (const code of INTAKE_DOCUMENTS.keys()) {
    if (code === "none") continue;
    const taskId = await stableId("P0-WORK", `${intakeId}:document-follow-up:${code}`);
    followUpTaskIds.set(code, taskId);
    if (workOrderStatuses.has(taskId) && !["لغو شده", "تأیید شده"].includes(workOrderStatuses.get(taskId))) {
      currentDocumentFollowUps.push(code);
    }
  }

  const fullVin = normalizeVin(owns(body, "fullVin") ? body.fullVin : owns(body, "vin") ? body.vin : intake.full_vin);
  if (fullVin && !validFullVin(fullVin)) throw new P0Error("P0_INVALID_VIN", 400, "VIN در صورت ثبت باید ۱۷ کاراکتر معتبر باشد");
  if (fullVin) {
    const vinConflict = await first(env.DB, `SELECT vehicle_id FROM vehicle_asset_identities
      WHERE vehicle_id<>? AND upper(trim(full_vin))=? LIMIT 1`, intake.vehicle_id, fullVin);
    if (vinConflict) throw new P0Error("P0_VEHICLE_IDENTITY_CONFLICT", 409, "این VIN به خودروی دیگری متصل است؛ بررسی هویت لازم است");
  }
  const plate = parseIranianPlate(owns(body, "plate") ? body.plate : intake.plate);
  if (!plate) throw new P0Error("P0_INVALID_PLATE", 400, "پلاک ایران باید کامل و معتبر ثبت شود");
  const currentPlate = parseIranianPlate(intake.plate);
  const vehicleTypeCode = cleanText(owns(body, "vehicleType") ? body.vehicleType : intake.vehicle_type_code, 40);
  const baseVehicleTypeLabel = VEHICLE_TYPES.get(vehicleTypeCode);
  if (!baseVehicleTypeLabel) throw new P0Error("P0_VEHICLE_TYPE_INVALID", 400, "نوع خودرو معتبر نیست");
  const vehicleTypeLabel = vehicleTypeCode === "other"
    ? requireValue(owns(body, "otherVehicleType") ? body.otherVehicleType : intake.vehicle_type_label, "نوع خودرو در گزینه سایر", 160)
    : baseVehicleTypeLabel;
  const requestedColorCode = cleanText(owns(body, "color") ? body.color : VEHICLE_COLOR_CODES_BY_LABEL.get(String(intake.color)) || "", 40);
  const colorLabel = VEHICLE_COLORS.get(requestedColorCode);
  if (!colorLabel) throw new P0Error("P0_VEHICLE_COLOR_INVALID", 400, "رنگ خودرو معتبر نیست");
  const modelYearText = normalizeIdentityDigits(owns(body, "modelYear") ? body.modelYear : owns(body, "year") ? body.year : intake.model_year).trim();
  if (!/^\d{4}$/.test(modelYearText)) throw new P0Error("P0_MODEL_YEAR_INVALID", 400, "سال تولید باید عدد صحیح چهاررقمی باشد");
  const modelYear = Number(modelYearText);
  const selectedDocuments = selectedIntakeItems(owns(body, "documents") ? body.documents : currentDocumentCodes, INTAKE_DOCUMENTS, "document");
  const documentCodes = new Set(selectedDocuments.map((item) => item.code));
  const selectedBelongings = selectedIntakeItems(owns(body, "belongings") ? body.belongings : currentBelongingCodes, INTAKE_BELONGINGS, "belonging");
  const requestedDocumentFollowUps = owns(body, "documentFollowUps")
    ? Array.isArray(body.documentFollowUps) ? [...new Set(body.documentFollowUps.map((item) => cleanText(item, 40)).filter(Boolean))] : []
    : currentDocumentFollowUps;
  for (const code of requestedDocumentFollowUps) {
    if (!INTAKE_DOCUMENTS.has(code) || code === "none") throw new P0Error("P0_DOCUMENT_FOLLOW_UP_INVALID", 400, "درخواست پیگیری مدرک معتبر نیست");
  }
  const submittedInsuranceExpiresOn = optionalBusinessDate(owns(body, "insuranceExpiresOn") ? body.insuranceExpiresOn : intake.insurance_expires_on,
    "P0_INSURANCE_EXPIRY_INVALID", "تاریخ پایان بیمه‌نامه");
  const submittedTechnicalInspectionExpiresOn = optionalBusinessDate(owns(body, "technicalInspectionExpiresOn")
    ? body.technicalInspectionExpiresOn : intake.technical_inspection_expires_on,
  "P0_TECHNICAL_INSPECTION_EXPIRY_INVALID", "تاریخ پایان معاینه فنی");
  const insuranceExpiresOn = documentCodes.has("insurance") ? submittedInsuranceExpiresOn : null;
  const technicalInspectionExpiresOn = documentCodes.has("technical_inspection") ? submittedTechnicalInspectionExpiresOn : null;
  const submittedFuelPin = owns(body, "fuelCardPin") ? normalizeIdentityDigits(body.fuelCardPin).trim() : "";
  const fuelCardPin = documentCodes.has("fuel_card") ? submittedFuelPin || cleanText(intake.fuel_card_pin, 10) : null;
  if (!documentCodes.has("insurance") && owns(body, "insuranceExpiresOn") && submittedInsuranceExpiresOn) {
    throw new P0Error("P0_INSURANCE_EXPIRY_INVALID", 400, "تاریخ بیمه‌نامه فقط همراه انتخاب بیمه‌نامه ثبت می‌شود");
  }
  if (!documentCodes.has("technical_inspection") && owns(body, "technicalInspectionExpiresOn") && submittedTechnicalInspectionExpiresOn) {
    throw new P0Error("P0_TECHNICAL_INSPECTION_EXPIRY_INVALID", 400, "تاریخ معاینه فنی فقط همراه انتخاب معاینه فنی ثبت می‌شود");
  }
  if (documentCodes.has("technical_inspection") !== Boolean(technicalInspectionExpiresOn)) {
    throw new P0Error("P0_TECHNICAL_INSPECTION_EXPIRY_REQUIRED", 400, "برای معاینه فنی انتخاب‌شده، تاریخ پایان الزامی است");
  }
  if (documentCodes.has("fuel_card") && !/^\d{4}$/.test(fuelCardPin || "")) {
    throw new P0Error("P0_FUEL_CARD_PIN_INVALID", 400, "رمز کارت سوخت باید چهاررقمی باشد");
  }
  if (!documentCodes.has("fuel_card") && submittedFuelPin) {
    throw new P0Error("P0_FUEL_CARD_PIN_INVALID", 400, "رمز کارت سوخت فقط همراه انتخاب کارت سوخت ثبت می‌شود");
  }
  const businessDateValue = owns(body, "businessDate") ? body.businessDate : intake.business_date;
  const nextBusinessDate = businessDate(businessDateValue);
  const occurredAtInput = owns(body, "occurredAt") ? body.occurredAt : owns(body, "openedAt") ? body.openedAt : intake.occurred_at_utc;
  const timeProvided = owns(body, "timeProvided") ? Boolean(body.timeProvided) : Boolean(Number(intake.time_provided));
  const occurredAt = timeProvided ? instant(occurredAtInput, "ساعت ورود") : null;
  const description = owns(body, "description") ? cleanPersianText(body.description, 3000) : cleanPersianText(intake.description, 3000);
  const documentFollowUps = [...new Set([
    ...requestedDocumentFollowUps,
    ...(!documentCodes.has("insurance") || !insuranceExpiresOn ? ["insurance"] : []),
  ])].sort();
  const normalized = {
    intakeId, vehicleId: String(intake.vehicle_id), cycleId: String(intake.ownership_cycle_id), fullVin: fullVin || null,
    plate: plate.display, vehicleTypeCode, vehicleTypeLabel, colorCode: requestedColorCode, color: colorLabel,
    modelYear, businessDate: nextBusinessDate, occurredAt, timeProvided, description: description || null,
    documents: selectedDocuments.map((item) => item.code).sort(), belongings: selectedBelongings.map((item) => item.code).sort(),
    documentFollowUps, insuranceExpiresOn,
    fuelCardPin: fuelCardPin || null, technicalInspectionExpiresOn,
  };
  const requestFingerprint = await objectHash(normalized);
  const existing = await loadReceipt(env.DB, actor, commandType, key, requestFingerprint);
  const previous = completedResult(existing);
  if (previous) return noStore({ ...previous, replayed: true });

  let preparedPlateChange = null;
  if (!currentPlate || currentPlate.normalized !== plate.normalized) {
    preparedPlateChange = await prepareVehiclePlateChange(env, {
      id: actor.subjectId, fullName: actor.roleLabel, canRegisterVehicle: true, canOperate: true,
    }, String(intake.vehicle_id), {
      plate: plate.display,
      occurredAt: occurredAt || `${nextBusinessDate}T12:00:00+03:30`,
      reason: "ویرایش اطلاعات پذیرش",
    });
    if (preparedPlateChange.response) {
      const platePayload = await preparedPlateChange.response.json();
      throw new P0Error(platePayload?.code || "P0_PLATE_ASSIGN_FAILED", preparedPlateChange.response.status,
        platePayload?.error || "ثبت پلاک کامل نشد");
    }
  }

  const receiptId = existing?.id || await stableId("P0-RECEIPT", `${actor.organizationId}:${commandType}:${key}`);
  const now = new Date().toISOString();
  const result = {
    intakeKey: intakeId, vehicleKey: String(intake.vehicle_id), cycleKey: String(intake.ownership_cycle_id),
    fullVin: normalized.fullVin, plate: normalized.plate, vehicleType: { code: vehicleTypeCode, label: vehicleTypeLabel },
    modelYear, color: colorLabel, businessDate: nextBusinessDate, occurredAt, timeProvided,
    documents: normalized.documents, belongings: normalized.belongings, documentFollowUps,
    insuranceExpiresOn: normalized.insuranceExpiresOn, fuelCardPinSet: Boolean(normalized.fuelCardPin),
    technicalInspectionExpiresOn, description: normalized.description,
  };
  const statements = [];
  if (!existing) statements.push(receiptInsert(env.DB, receiptId, actor, commandType, key, requestFingerprint));
  if (preparedPlateChange?.statements) statements.push(...preparedPlateChange.statements);
  statements.push(
    env.DB.prepare(`UPDATE vehicles SET name=?,plate=?,model_year=?,color=?,updated_at=? WHERE id=?`)
      .bind(vehicleTypeLabel, plate.display, modelYear, colorLabel, now, intake.vehicle_id),
    env.DB.prepare(`UPDATE vehicle_asset_identities SET full_vin=?,vin_last9=?,identity_status=?,identity_source=?,
      confirmed_by_user_id=?,confirmed_by=?,confirmed_at=?,updated_at=? WHERE vehicle_id=?`)
      .bind(fullVin || null, fullVin ? fullVin.slice(-9) : null, fullVin ? "تأییدشده" : "نیازمند تکمیل",
        "p0-intake-edit", fullVin ? actor.subjectId : null, fullVin ? actor.roleLabel : null,
        fullVin ? now : null, now, intake.vehicle_id),
    env.DB.prepare("UPDATE vehicle_ownership_cycles SET opened_on=?,updated_at=? WHERE id=? AND vehicle_id=?")
      .bind(nextBusinessDate, now, intake.ownership_cycle_id, intake.vehicle_id),
    env.DB.prepare(`UPDATE p0_vehicle_intakes_v2 SET business_date=?,occurred_at_utc=?,time_provided=?,updated_at=?
      WHERE id=? AND organization_id=? AND vehicle_id=? AND ownership_cycle_id=? AND deleted_at IS NULL`)
      .bind(nextBusinessDate, occurredAt, timeProvided ? 1 : 0, now, intakeId, actor.organizationId,
        intake.vehicle_id, intake.ownership_cycle_id),
    env.DB.prepare(`UPDATE p0_vehicle_intake_details SET vehicle_type_code=?,vehicle_type_label=?,description=?,
      insurance_expires_on=?,fuel_card_pin=?,technical_inspection_expires_on=?,updated_at=?
      WHERE intake_id=? AND organization_id=?`)
      .bind(vehicleTypeCode, vehicleTypeLabel, description || null, normalized.insuranceExpiresOn,
        normalized.fuelCardPin, technicalInspectionExpiresOn, now, intakeId, actor.organizationId),
  );

  const selectedItems = new Map([...selectedDocuments, ...selectedBelongings]
    .map((item) => [`${item.category}:${item.code}`, item]));
  for (const [category, allowed] of [["document", INTAKE_DOCUMENTS], ["belonging", INTAKE_BELONGINGS]]) {
    for (const [code, label] of allowed) {
      const selected = selectedItems.get(`${category}:${code}`);
      if (selected) {
        const itemId = await stableId("P0-INTAKE-ITEM", `${intakeId}:${category}:${code}`);
        statements.push(env.DB.prepare(`INSERT INTO p0_vehicle_intake_items
          (id,intake_id,organization_id,category,item_code,item_label,note,created_by_subject_id,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(intake_id,category,item_code) DO UPDATE SET item_label=excluded.item_label,note=excluded.note,
            updated_at=excluded.updated_at,deleted_at=NULL,deleted_by_subject_id=NULL`)
          .bind(itemId, intakeId, actor.organizationId, category, code, label, selected.note, actor.subjectId, now));
      } else {
        statements.push(env.DB.prepare(`UPDATE p0_vehicle_intake_items SET deleted_at=?,deleted_by_subject_id=?,updated_at=?
          WHERE intake_id=? AND organization_id=? AND category=? AND item_code=? AND deleted_at IS NULL`)
          .bind(now, actor.subjectId, now, intakeId, actor.organizationId, category, code));
      }
    }
  }

  const dueAt = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  for (const [code, taskId] of followUpTaskIds) {
    const previousStatus = workOrderStatuses.get(taskId) || null;
    const wasClosed = previousStatus && ["لغو شده", "تأیید شده"].includes(previousStatus);
    const label = INTAKE_DOCUMENTS.get(code);
    const insurance = code === "insurance";
    const title = insurance ? "اقدام فوری" : `پیگیری ${label}`;
    const auditDetail = {
      title,
      documentCode: code,
      automatic: insurance && !requestedDocumentFollowUps.includes(code),
    };
    if (documentFollowUps.includes(code)) {
      statements.push(env.DB.prepare(`INSERT INTO p0_work_orders
        (id,organization_id,vehicle_id,ownership_cycle_id,title,description,assignee_subject_id,due_at,
         priority,status,created_by_subject_id,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,'واگذار شده',?,?)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,due_at=excluded.due_at,
          priority=excluded.priority,status=CASE WHEN p0_work_orders.status IN ('لغو شده','تأیید شده') THEN 'واگذار شده' ELSE p0_work_orders.status END,
          updated_at=excluded.updated_at`)
        .bind(taskId, actor.organizationId, intake.vehicle_id, intake.ownership_cycle_id,
          insurance ? "اقدام فوری" : `پیگیری ${label}`,
          insurance
            ? "بیمه‌نامه دریافت نشده یا تاریخ پایان آن هنگام پذیرش ثبت نشده است؛ فوراً پیگیری و تکمیل شود."
            : `${label} هنگام پذیرش برای پیگیری علامت‌گذاری شده است؛ نتیجه را در همین پرونده ثبت کنید.`,
          actor.subjectId, dueAt(insurance ? 4 : 24), insurance ? "فوری" : "مهم", actor.subjectId, now));
      if (!previousStatus || wasClosed) {
        statements.push(await followUpAuditInsert(env.DB, receiptId, actor,
          wasClosed ? "reopened" : "created", taskId, String(intake.vehicle_id),
          String(intake.ownership_cycle_id), requestFingerprint, auditDetail));
      }
    } else {
      statements.push(env.DB.prepare(`UPDATE p0_work_orders SET status='لغو شده',updated_at=?
        WHERE id=? AND organization_id=? AND status NOT IN ('تأیید شده','لغو شده')`)
        .bind(now, taskId, actor.organizationId));
      if (previousStatus && !wasClosed) {
        statements.push(await followUpAuditInsert(env.DB, receiptId, actor, "closed", taskId,
          String(intake.vehicle_id), String(intake.ownership_cycle_id), requestFingerprint, auditDetail));
      }
    }
  }
  const vinTaskId = await stableId("P0-WORK", `${intakeId}:complete-vin`);
  const previousVinStatus = workOrderStatuses.get(vinTaskId) || null;
  const vinWasClosed = previousVinStatus && ["لغو شده", "تأیید شده"].includes(previousVinStatus);
  const vinAuditDetail = { title: "تکمیل شماره VIN", automatic: true };
  if (!fullVin) {
    statements.push(env.DB.prepare(`INSERT INTO p0_work_orders
      (id,organization_id,vehicle_id,ownership_cycle_id,title,description,assignee_subject_id,due_at,
       priority,status,created_by_subject_id,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,'واگذار شده',?,?)
      ON CONFLICT(id) DO UPDATE SET status=CASE WHEN p0_work_orders.status IN ('لغو شده','تأیید شده') THEN 'واگذار شده' ELSE p0_work_orders.status END,
        due_at=excluded.due_at,updated_at=excluded.updated_at`)
      .bind(vinTaskId, actor.organizationId, intake.vehicle_id, intake.ownership_cycle_id, "تکمیل شماره VIN",
        "VIN هنگام پذیرش ثبت نشده است؛ شماره کامل را از خودرو یا مدارک تکمیل کنید.", actor.subjectId,
        dueAt(24), "مهم", actor.subjectId, now));
    if (!previousVinStatus || vinWasClosed) {
      statements.push(await followUpAuditInsert(env.DB, receiptId, actor,
        vinWasClosed ? "reopened" : "created", vinTaskId, String(intake.vehicle_id),
        String(intake.ownership_cycle_id), requestFingerprint, vinAuditDetail));
    }
  } else {
    statements.push(env.DB.prepare(`UPDATE p0_work_orders SET status='لغو شده',updated_at=?
      WHERE id=? AND organization_id=? AND status NOT IN ('تأیید شده','لغو شده')`)
      .bind(now, vinTaskId, actor.organizationId));
    if (previousVinStatus && !vinWasClosed) {
      statements.push(await followUpAuditInsert(env.DB, receiptId, actor, "closed", vinTaskId,
        String(intake.vehicle_id), String(intake.ownership_cycle_id), requestFingerprint, vinAuditDetail));
    }
  }
  statements.push(
    auditInsert(env.DB, await stableId("P0-AUDIT", `${receiptId}:intake-update`), actor, "vehicle_intake_updated",
      "vehicle_intake", intakeId, String(intake.vehicle_id), String(intake.ownership_cycle_id), requestFingerprint, {
        fields: ["vehicleType", "vin", "modelYear", "plate", "color", "entryDateTime", "documents", "belongings", "documentFollowUps", "description"],
        plateChanged: !currentPlate || currentPlate.normalized !== plate.normalized,
        vinPending: !fullVin,
        documentFollowUps,
      }),
    receiptComplete(env.DB, receiptId, "vehicle_intake", intakeId, result),
  );
  await env.DB.batch(statements);
  return noStore(result);
}

export function isP0Path(pathname) {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

export async function handleP0Api(request, env, profile) {
  const url = new URL(request.url);
  if (!isP0Path(url.pathname)) return null;
  try {
    if (!profile?.id || !env?.DB?.prepare) throw new P0Error("P0_AUTHENTICATION_REQUIRED", 401, "برای ادامه وارد حساب کاربری شوید");
    const actor = await authorityFor(env.DB, String(profile.id), new Date().toISOString());
    const pilotV2Response = await handlePilotOpsV2(request, env, actor);
    if (pilotV2Response) return pilotV2Response;
    if (url.pathname === `${PREFIX}/workspace` && ["GET", "HEAD"].includes(request.method)) {
      return noStore(await workspacePayload(env.DB, actor));
    }
    if (url.pathname === `${PREFIX}/vehicles/search` && request.method === "GET") {
      return noStore({ vehicles: await scopedVehicles(env.DB, actor, {
        by: url.searchParams.get("by") || "",
        query: url.searchParams.get("q") || "",
        vehicleType: url.searchParams.get("vehicleType") || "",
        serial: url.searchParams.get("serial") || "",
        letter: url.searchParams.get("letter") || "",
        middle: url.searchParams.get("middle") || "",
        iranCode: url.searchParams.get("iranCode") || "",
      }) });
    }
    if (url.pathname === `${PREFIX}/commands/status` && request.method === "GET") {
      return await commandStatus(env, actor, url.searchParams.get("type") || "", url.searchParams.get("key") || "");
    }
    if (url.pathname === `${PREFIX}/vehicles` && request.method === "POST") return await createVehicle(request, env, actor);
    const deleteImpactMatch = url.pathname.match(/^\/api\/p0\/vehicles\/([^/]+)\/delete-impact$/);
    if (deleteImpactMatch && ["GET", "HEAD"].includes(request.method)) {
      return await vehicleDeletionImpactResponse(env, actor, decodeURIComponent(deleteImpactMatch[1]));
    }
    const deleteMatch = url.pathname.match(/^\/api\/p0\/vehicles\/([^/]+)\/delete$/);
    if (deleteMatch && request.method === "POST") return await disposeVehicle(request, env, actor, decodeURIComponent(deleteMatch[1]));
    const archiveMatch = url.pathname.match(/^\/api\/p0\/vehicles\/([^/]+)\/archive$/);
    if (archiveMatch && request.method === "POST") return await archiveVehicle(request, env, actor, decodeURIComponent(archiveMatch[1]));
    const intakeUpdateMatch = url.pathname.match(/^\/api\/p0\/vehicle-intakes\/([^/]+)$/);
    if (intakeUpdateMatch && request.method === "POST") return await updateIntake(request, env, actor, decodeURIComponent(intakeUpdateMatch[1]));
    if (url.pathname === `${PREFIX}/providers` && request.method === "POST") return await createProvider(request, env, actor);
    if (url.pathname === `${PREFIX}/work-orders` && request.method === "POST") return await createWorkOrder(request, env, actor);
    const progressMatch = url.pathname.match(/^\/api\/p0\/work-orders\/([^/]+)\/updates$/);
    if (progressMatch && request.method === "POST") return await recordWorkProgress(request, env, actor, decodeURIComponent(progressMatch[1]));
    const reviewMatch = url.pathname.match(/^\/api\/p0\/work-orders\/([^/]+)\/reviews$/);
    if (reviewMatch && request.method === "POST") return await reviewWork(request, env, actor, decodeURIComponent(reviewMatch[1]));
    if (url.pathname === `${PREFIX}/provider-work` && request.method === "POST") return await recordProviderWork(request, env, actor);
    const providerDetailMatch = url.pathname.match(/^\/api\/p0\/provider-work\/([^/]+)$/);
    if (providerDetailMatch && ["GET", "HEAD"].includes(request.method)) {
      return await providerWorkDetail(env, actor, decodeURIComponent(providerDetailMatch[1]));
    }
    const providerStatusMatch = url.pathname.match(/^\/api\/p0\/provider-work\/([^/]+)\/status$/);
    if (providerStatusMatch && request.method === "POST") {
      return await transitionProviderWork(request, env, actor, decodeURIComponent(providerStatusMatch[1]));
    }
    const providerReviewMatch = url.pathname.match(/^\/api\/p0\/provider-work\/([^/]+)\/financial-review$/);
    if (providerReviewMatch && request.method === "POST") {
      return await resolveProviderWorkAmount(request, env, actor, decodeURIComponent(providerReviewMatch[1]));
    }
    if (url.pathname === `${PREFIX}/evidence` && request.method === "POST") return await uploadEvidence(request, env, actor);
    const evidenceReplaceMatch = url.pathname.match(/^\/api\/p0\/evidence\/([^/]+)\/replace$/);
    if (evidenceReplaceMatch && request.method === "POST") {
      return await replaceEvidence(request, env, actor, decodeURIComponent(evidenceReplaceMatch[1]));
    }
    const evidenceLifecycleMatch = url.pathname.match(/^\/api\/p0\/evidence\/([^/]+)$/);
    if (evidenceLifecycleMatch && request.method === "POST") {
      return await softDeleteEvidence(request, env, actor, decodeURIComponent(evidenceLifecycleMatch[1]));
    }
    const evidenceMatch = url.pathname.match(/^\/api\/p0\/evidence\/([^/]+)\/content$/);
    if (evidenceMatch && ["GET", "HEAD"].includes(request.method)) return await downloadEvidence(request, env, actor, decodeURIComponent(evidenceMatch[1]));
    if (url.pathname === `${PREFIX}/vehicle-workspace` && request.method === "GET") {
      return await vehicleWorkspace(env, actor, requireValue(url.searchParams.get("vehicle"), "خودرو", 100),
        requireValue(url.searchParams.get("cycle"), "چرخه", 100));
    }
    throw new P0Error("P0_ROUTE_NOT_FOUND", 404, "مسیر عملیاتی پیدا نشد");
  } catch (error) {
    return errorResponse(error);
  }
}

export async function pendingUnpricedProviderWork(db, ownershipCycleId) {
  const table = await first(db, "SELECT 1 AS available FROM sqlite_master WHERE type='table' AND name='p0_provider_work'");
  if (!table) return 0;
  const row = await first(db, `SELECT COUNT(*) AS count FROM p0_provider_work
    WHERE ownership_cycle_id=? AND amount_state='unpriced' AND financial_review_state='pending'
      AND operational_status<>'لغو شده'`, ownershipCycleId);
  return Number(row?.count || 0);
}
