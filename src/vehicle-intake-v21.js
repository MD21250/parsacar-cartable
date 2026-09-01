import {
  chooseOperationalAlias,
  normalizeVin,
  parseIranianPlate,
  resolveVehicleReference,
  validFullVin,
} from "./vehicle-identity-v21.js";

function cleanText(value, maxLength = 1000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function jsonError(error, status = 400, extra = {}) {
  return Response.json({ error, ...extra }, { status, headers: { "cache-control": "no-store" } });
}

function normalizeInstant(value) {
  const raw = cleanText(value, 40);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function canRegister(profile) {
  return Boolean(profile?.canRegisterVehicle || profile?.isManager || profile?.canOperate);
}

async function findAssetByVin(db, vin) {
  return db.prepare(`SELECT v.*,ai.full_vin,ai.vin_last9
    FROM vehicle_asset_identities ai JOIN vehicles v ON v.id=ai.vehicle_id
    WHERE upper(trim(ai.full_vin))=?`).bind(vin).first();
}

async function activeCycle(db, vehicleId) {
  return db.prepare(`SELECT * FROM vehicle_ownership_cycles
    WHERE vehicle_id=? AND status='فعال' AND closed_on IS NULL
    ORDER BY cycle_number DESC LIMIT 1`).bind(vehicleId).first();
}

async function nextCycleNumber(db, vehicleId) {
  const row = await db.prepare("SELECT COALESCE(MAX(cycle_number),0)+1 AS n FROM vehicle_ownership_cycles WHERE vehicle_id=?").bind(vehicleId).first();
  return Number(row?.n || 1);
}

async function overlappingPlate(db, normalizedPlate, instant, excludedVehicleId = null) {
  return db.prepare(`SELECT p.vehicle_id,p.plate_display,p.valid_from,p.valid_to,v.name AS vehicle_name
    FROM vehicle_plate_assignments p JOIN vehicles v ON v.id=p.vehicle_id
    WHERE p.normalized_plate=? AND p.valid_from<=? AND (p.valid_to IS NULL OR p.valid_to>?)
      AND (? IS NULL OR p.vehicle_id<>?) LIMIT 1`)
    .bind(normalizedPlate, instant, instant, excludedVehicleId, excludedVehicleId).first();
}

function cycleType(value) {
  const normalized = cleanText(value, 40) || "مالکیتی";
  return ["مالکیتی", "امانی", "مشارکتی"].includes(normalized) ? normalized : null;
}

export async function createOrReopenVehicleAsset(env, profile, payload) {
  if (!canRegister(profile)) return jsonError("اجازه ثبت یا ورود مجدد خودرو ندارید", 403);
  const vin = normalizeVin(payload.fullVin);
  if (vin && !validFullVin(vin)) return jsonError("VIN در صورت ثبت باید ۱۷ کاراکتر معتبر باشد", 400);
  const plateParts = parseIranianPlate(payload.plate);
  if (!plateParts) return jsonError("پلاک ایرانی کامل و قابل تشخیص الزامی است", 400);
  const openedAt = normalizeInstant(payload.openedAt || payload.entryDate);
  if (!openedAt) return jsonError("تاریخ/زمان ورود معتبر نیست", 400);
  const openedBusinessDate = cleanText(payload.businessDate, 10) || openedAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(openedBusinessDate)) return jsonError("تاریخ کسب‌وکار ورود معتبر نیست", 400);
  const type = cycleType(payload.cycleType);
  if (!type) return jsonError("نوع چرخه خودرو نامعتبر است", 400);
  const name = cleanText(payload.name, 160);
  if (!name) return jsonError("نام/شرح خودرو الزامی است", 400);

  let vehicle = vin ? await findAssetByVin(env.DB, vin) : null;
  let isReopened = false;
  let vehicleId;
  if (vehicle) {
    const g01Managed = await env.DB.prepare(`SELECT 1 AS managed
      FROM r1_g01_cycle_entries WHERE vehicle_id=? LIMIT 1`).bind(vehicle.id).first();
    if (g01Managed) {
      return jsonError("چرخه بعدی این دارایی فقط از مسیر کنترل‌شده G01 ساخته می‌شود", 409, {
        code: "R1_G01_COMMAND_REQUIRED",
      });
    }
    const current = await activeCycle(env.DB, vehicle.id);
    if (current) return jsonError("این VIN هم‌اکنون یک چرخه فعال در مجموعه دارد", 409, { vehicleId: vehicle.id, ownershipCycleId: current.id });
    vehicleId = vehicle.id;
    isReopened = true;
  } else {
    const requestedId = cleanText(payload.vehicleId, 60);
    vehicleId = requestedId || `VEH-${crypto.randomUUID()}`;
    const collision = await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first();
    if (collision) return jsonError("شناسه داخلی خودرو قبلاً استفاده شده است", 409);
  }

  const plateConflict = await overlappingPlate(env.DB, plateParts.normalized, openedAt, vehicleId);
  if (plateConflict) return jsonError("این پلاک در این بازه زمانی روی خودروی دیگری فعال است", 409, { conflict: plateConflict });

  const cycleNumber = await nextCycleNumber(env.DB, vehicleId);
  const cycleId = `CYCLE-${crypto.randomUUID()}`;
  const plateAssignmentId = `PLATE-${crypto.randomUUID()}`;
  const aliasChoice = await chooseOperationalAlias(env.DB, { plate: plateParts, occurredOn: openedAt, vehicleId });
  if (aliasChoice.status !== "available") return jsonError("شناسه عملیاتی یکتا برای این خودرو پیدا نشد؛ نیازمند بررسی دستی است", 409, { aliasChoice });
  const aliasId = `ALIAS-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  const statements = [];
  if (!vehicle) {
    statements.push(env.DB.prepare(`INSERT INTO vehicles
      (id,name,plate,model_year,color,lifecycle_stage,status,status_tone,current_location,current_responsible,open_action,follow_up_at,sold,created_at,updated_at)
      VALUES (?,?,?,?,?,'ورود','پرونده جدید','blue','داخل مجموعه',?,'تکمیل پذیرش و مدارک','بدون مهلت',0,?,?)`)
      .bind(vehicleId, name, plateParts.display, Number(payload.modelYear) || null, cleanText(payload.color, 60) || null, profile.fullName, now, now));
    statements.push(env.DB.prepare(`INSERT INTO vehicle_asset_identities
      (vehicle_id,full_vin,vin_last9,identity_status,identity_source,confirmed_by_user_id,confirmed_by,confirmed_at)
      VALUES (?,?,?,?,?,?,?,?)`)
      .bind(vehicleId, vin || null, vin ? vin.slice(-9) : null, vin ? "تأییدشده" : "نیازمند تکمیل",
        "canonical-intake-v21", vin ? profile.id : null, vin ? profile.fullName : null, vin ? now : null));
  } else {
    statements.push(env.DB.prepare(`UPDATE vehicles SET name=?,plate=?,model_year=COALESCE(?,model_year),color=COALESCE(?,color),
      lifecycle_stage='ورود',status='ورود مجدد؛ چرخه جدید',status_tone='blue',current_location='داخل مجموعه',
      current_responsible=?,open_action='تکمیل پذیرش و مدارک',follow_up_at='بدون مهلت',sold=0,updated_at=? WHERE id=?`)
      .bind(name, plateParts.display, Number(payload.modelYear) || null, cleanText(payload.color, 60) || null, profile.fullName, now, vehicleId));
  }

  statements.push(env.DB.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,notes,created_by_user_id,created_by)
    VALUES (?,?,?,?,?,'فعال',?,?,?)`)
    .bind(cycleId, vehicleId, cycleNumber, type, openedBusinessDate, cleanText(payload.notes, 1000) || null, profile.id, profile.fullName));
  statements.push(env.DB.prepare(`INSERT INTO vehicle_plate_assignments
    (id,vehicle_id,ownership_cycle_id,plate_display,normalized_plate,middle_three,iran_code,plate_letter,valid_from,status,assignment_reason,created_by_user_id,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,'فعال',?,?,?)`)
    .bind(plateAssignmentId, vehicleId, cycleId, plateParts.display, plateParts.normalized, plateParts.middleThree, plateParts.iranCode, plateParts.plateLetter, openedAt, cleanText(payload.plateReason, 160) || "ورود خودرو", profile.id, profile.fullName));
  statements.push(env.DB.prepare(`INSERT INTO vehicle_plate_assignment_profiles
    (plate_assignment_id,plate_type_code,plate_type_label,jurisdiction_code,created_by_subject_id)
    VALUES (?,?,?,'IR',?)`)
    .bind(plateAssignmentId, plateParts.plateTypeCode, plateParts.plateTypeLabel, profile.id));
  statements.push(env.DB.prepare(`INSERT INTO vehicle_operational_aliases
    (id,vehicle_id,ownership_cycle_id,plate_assignment_id,alias,alias_kind,valid_from,status,created_by_user_id,created_by)
    VALUES (?,?,?,?,?,?,?,'فعال',?,?)`)
    .bind(aliasId, vehicleId, cycleId, plateAssignmentId, aliasChoice.alias, aliasChoice.kind, openedAt, profile.id, profile.fullName));
  statements.push(env.DB.prepare(`INSERT INTO audit_logs
    (actor,action,entity_type,entity_id,after_json,requires_approval,approved_by)
    VALUES (?,?,?,?,?,0,?)`)
    .bind(profile.fullName, isReopened ? "بازگشایی خودرو در چرخه جدید" : "ایجاد Asset خودرو", "vehicle_ownership_cycle", cycleId,
      JSON.stringify({ vehicleId, fullVin: vin || null, vinPending: !vin, cycleId, cycleNumber, cycleType: type, plate: plateParts.display, alias: aliasChoice.alias, openedAt, openedBusinessDate }), profile.fullName));

  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (String(error?.message || error).includes("R1_G01_LEGACY_CYCLE_CREATION_FORBIDDEN")) {
      return jsonError("چرخه بعدی این دارایی فقط از مسیر کنترل‌شده G01 ساخته می‌شود", 409, {
        code: "R1_G01_COMMAND_REQUIRED",
      });
    }
    throw error;
  }
  vehicle = await env.DB.prepare("SELECT * FROM vehicles WHERE id=?").bind(vehicleId).first();
  return Response.json({ vehicle, vehicleId, fullVin: vin || null, ownershipCycleId: cycleId, cycleNumber, operationalAlias: aliasChoice.alias, plate: plateParts.display, reopenedExistingAsset: isReopened }, { status: 201, headers: { "cache-control": "no-store" } });
}

export async function prepareVehiclePlateChange(env, profile, vehicleId, payload) {
  if (!canRegister(profile)) return { response: jsonError("اجازه ثبت تعویض پلاک ندارید", 403) };
  const cycle = await activeCycle(env.DB, vehicleId);
  if (!cycle) return { response: jsonError("چرخه فعال خودرو پیدا نشد", 409) };
  const parts = parseIranianPlate(payload.plate);
  if (!parts) return { response: jsonError("پلاک جدید معتبر نیست", 400) };
  const occurredAt = normalizeInstant(payload.occurredAt);
  if (!occurredAt) return { response: jsonError("زمان تعویض پلاک معتبر نیست", 400) };
  const conflict = await overlappingPlate(env.DB, parts.normalized, occurredAt, vehicleId);
  if (conflict) return { response: jsonError("پلاک جدید در این زمان روی خودروی دیگری فعال است", 409, { conflict }) };
  const aliasChoice = await chooseOperationalAlias(env.DB, { plate: parts, occurredOn: occurredAt, vehicleId });
  if (aliasChoice.status !== "available") return { response: jsonError("شناسه عملیاتی جدید مبهم است", 409, { aliasChoice }) };

  const currentPlate = await env.DB.prepare(`SELECT * FROM vehicle_plate_assignments
    WHERE vehicle_id=? AND valid_to IS NULL AND status='فعال' ORDER BY valid_from DESC LIMIT 1`).bind(vehicleId).first();
  const now = new Date().toISOString();
  const plateId = `PLATE-${crypto.randomUUID()}`;
  const aliasId = `ALIAS-${crypto.randomUUID()}`;
  const statements = [];
  if (currentPlate) {
    statements.push(env.DB.prepare("UPDATE vehicle_plate_assignments SET valid_to=?,status='فک‌شده' WHERE id=?").bind(occurredAt, currentPlate.id));
    statements.push(env.DB.prepare("UPDATE vehicle_operational_aliases SET valid_to=?,status='پایان‌یافته' WHERE plate_assignment_id=? AND valid_to IS NULL").bind(occurredAt, currentPlate.id));
  }
  statements.push(env.DB.prepare(`INSERT INTO vehicle_plate_assignments
    (id,vehicle_id,ownership_cycle_id,plate_display,normalized_plate,middle_three,iran_code,plate_letter,valid_from,status,assignment_reason,created_by_user_id,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,'فعال',?,?,?)`)
    .bind(plateId, vehicleId, cycle.id, parts.display, parts.normalized, parts.middleThree, parts.iranCode, parts.plateLetter, occurredAt, cleanText(payload.reason, 160) || "تعویض پلاک", profile.id, profile.fullName));
  statements.push(env.DB.prepare(`INSERT INTO vehicle_plate_assignment_profiles
    (plate_assignment_id,plate_type_code,plate_type_label,jurisdiction_code,created_by_subject_id)
    VALUES (?,?,?,'IR',?)`)
    .bind(plateId, parts.plateTypeCode, parts.plateTypeLabel, profile.id));
  statements.push(env.DB.prepare(`INSERT INTO vehicle_operational_aliases
    (id,vehicle_id,ownership_cycle_id,plate_assignment_id,alias,alias_kind,valid_from,status,created_by_user_id,created_by)
    VALUES (?,?,?,?,?,?,?,'فعال',?,?)`)
    .bind(aliasId, vehicleId, cycle.id, plateId, aliasChoice.alias, aliasChoice.kind, occurredAt, profile.id, profile.fullName));
  statements.push(env.DB.prepare("UPDATE vehicles SET plate=?,updated_at=? WHERE id=?").bind(parts.display, now, vehicleId));
  statements.push(env.DB.prepare(`INSERT INTO audit_logs
    (actor,action,entity_type,entity_id,before_json,after_json,requires_approval,approved_by)
    VALUES (?,?,?,?,?,?,0,?)`)
    .bind(profile.fullName, "تعویض پلاک خودرو", "vehicle_plate_assignment", plateId, JSON.stringify(currentPlate || null), JSON.stringify({ plate: parts.display, alias: aliasChoice.alias, occurredAt, cycleId: cycle.id }), profile.fullName));
  return {
    statements,
    result: { vehicleId, ownershipCycleId: cycle.id, previousPlate: currentPlate?.plate_display || null,
      plate: parts.display, operationalAlias: aliasChoice.alias, occurredAt },
  };
}

export async function changeVehiclePlate(env, profile, vehicleId, payload) {
  const prepared = await prepareVehiclePlateChange(env, profile, vehicleId, payload);
  if (prepared.response) return prepared.response;
  await env.DB.batch(prepared.statements);
  return Response.json(prepared.result, { status: 201, headers: { "cache-control": "no-store" } });
}

export async function handleCanonicalVehicleApi(request, env, profile) {
  const url = new URL(request.url);
  if (url.pathname === "/api/vehicle-assets" && request.method === "POST") {
    let payload; try { payload = await request.json(); } catch { return jsonError("بدنه درخواست معتبر نیست", 400); }
    return createOrReopenVehicleAsset(env, profile, payload);
  }
  const plateMatch = url.pathname.match(/^\/api\/vehicle-assets\/([^/]+)\/plate-assignments$/);
  if (plateMatch && request.method === "POST") {
    let payload; try { payload = await request.json(); } catch { return jsonError("بدنه درخواست معتبر نیست", 400); }
    return changeVehiclePlate(env, profile, decodeURIComponent(plateMatch[1]), payload);
  }
  if (url.pathname === "/api/vehicle-identity/resolve" && request.method === "GET") {
    const reference = url.searchParams.get("reference") || "";
    const occurredOn = url.searchParams.get("occurredOn") || "";
    return Response.json(await resolveVehicleReference(env.DB, { reference, occurredOn }), { headers: { "cache-control": "no-store" } });
  }
  return null;
}
