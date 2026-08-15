function cleanText(value, maxLength = 200) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export function normalizeIdentityDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

export function normalizeVin(value) {
  return normalizeIdentityDigits(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function validFullVin(value) {
  const vin = normalizeVin(value);
  // VINs are 17 characters and conventionally exclude I/O/Q to avoid digit ambiguity.
  return vin.length === 17 && !/[IOQ]/.test(vin);
}

function normalizePlateLetter(value) {
  return String(value ?? "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .trim();
}

export function parseIranianPlate(value) {
  const raw = normalizeIdentityDigits(value)
    .replace(/[–—_]/g, "-")
    .replace(/[،,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return null;

  // Common Parsacar notation: «33 ایران 636 و 75» / «66 ایران 316 ل 73».
  let match = raw.match(/^(\d{2})\s*ایران\s*(\d{3})\s*([\u0600-\u06FF])\s*(\d{2})$/u);
  if (match) {
    const [, iranCode, middleThree, letterRaw, serial] = match;
    const plateLetter = normalizePlateLetter(letterRaw);
    return {
      display: `${iranCode} ایران ${middleThree} ${plateLetter} ${serial}`,
      normalized: `${iranCode}ایران${middleThree}${plateLetter}${serial}`,
      iranCode,
      middleThree,
      plateLetter,
      serial,
    };
  }

  // Alternate visual notation sometimes copied from the physical plate: «75 و 636 ایران 33».
  match = raw.match(/^(\d{2})\s*([\u0600-\u06FF])\s*(\d{3})\s*ایران\s*(\d{2})$/u);
  if (match) {
    const [, serial, letterRaw, middleThree, iranCode] = match;
    const plateLetter = normalizePlateLetter(letterRaw);
    return {
      display: `${iranCode} ایران ${middleThree} ${plateLetter} ${serial}`,
      normalized: `${iranCode}ایران${middleThree}${plateLetter}${serial}`,
      iranCode,
      middleThree,
      plateLetter,
      serial,
    };
  }

  return null;
}

export function normalizePlate(value) {
  const parsed = parseIranianPlate(value);
  if (parsed) return parsed.normalized;
  return normalizeIdentityDigits(value)
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[\s\-_–—]/g, "")
    .trim();
}

export function operationalAliasCandidates(plateOrParts) {
  const parts = typeof plateOrParts === "string" ? parseIranianPlate(plateOrParts) : plateOrParts;
  if (!parts?.middleThree) return [];
  const candidates = [{ alias: parts.middleThree, kind: "سه رقم وسط" }];
  if (parts.iranCode) candidates.push({ alias: `${parts.middleThree}-${parts.iranCode}`, kind: "سه رقم + کد ایران" });
  if (parts.iranCode && parts.plateLetter) candidates.push({ alias: `${parts.middleThree}-${parts.iranCode}-${parts.plateLetter}`, kind: "سه رقم + کد ایران + حرف" });
  if (parts.normalized) candidates.push({ alias: parts.normalized, kind: "پلاک کامل" });
  return candidates;
}

function asD1Rows(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.results)) return result.results;
  return [];
}

async function rows(db, sql, args = []) {
  const statement = db.prepare(sql).bind(...args);
  return asD1Rows(await statement.all());
}

function dateKey(value) {
  const date = cleanText(value, 30);
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(date)) return null;
  return date.slice(0, 10);
}

function uniqueVehicleCandidates(sourceRows, matchedBy) {
  const map = new Map();
  for (const row of sourceRows) {
    const vehicleId = String(row.vehicle_id || "");
    if (!vehicleId) continue;
    const existing = map.get(vehicleId) || {
      vehicleId,
      vehicleName: row.vehicle_name || null,
      fullVin: row.full_vin || null,
      cycleId: row.ownership_cycle_id || null,
      plate: row.plate_display || row.current_plate || null,
      alias: row.alias || null,
      matchedBy,
    };
    map.set(vehicleId, existing);
  }
  return [...map.values()];
}

function resolution(candidates, matchedBy, reference, occurredOn) {
  return {
    status: candidates.length === 1 ? "resolved" : candidates.length > 1 ? "ambiguous" : "not_found",
    matchedBy,
    reference,
    occurredOn,
    vehicleId: candidates.length === 1 ? candidates[0].vehicleId : null,
    cycleId: candidates.length === 1 ? candidates[0].cycleId : null,
    candidates,
    requiresConfirmation: candidates.length !== 1,
  };
}

export async function resolveVehicleReference(db, { reference, occurredOn }) {
  const rawReference = cleanText(reference, 120);
  const day = dateKey(occurredOn);
  if (!rawReference || !day) return resolution([], "invalid", rawReference, day);

  const vin = normalizeVin(rawReference);
  if (validFullVin(vin)) {
    const found = await rows(db, `SELECT ai.vehicle_id,v.name AS vehicle_name,ai.full_vin,
      oc.id AS ownership_cycle_id,v.plate AS current_plate
      FROM vehicle_asset_identities ai
      JOIN vehicles v ON v.id=ai.vehicle_id
      LEFT JOIN vehicle_ownership_cycles oc ON oc.vehicle_id=ai.vehicle_id
        AND oc.opened_on<=? AND (oc.closed_on IS NULL OR oc.closed_on>=?)
      WHERE upper(trim(ai.full_vin))=?`, [day, day, vin]);
    const candidates = uniqueVehicleCandidates(found, "full_vin");
    return resolution(candidates, "full_vin", rawReference, day);
  }

  const parsedPlate = parseIranianPlate(rawReference);
  if (parsedPlate) {
    const found = await rows(db, `SELECT pa.vehicle_id,v.name AS vehicle_name,ai.full_vin,
      pa.ownership_cycle_id,pa.plate_display
      FROM vehicle_plate_assignments pa
      JOIN vehicles v ON v.id=pa.vehicle_id
      LEFT JOIN vehicle_asset_identities ai ON ai.vehicle_id=pa.vehicle_id
      WHERE pa.normalized_plate=?
        AND pa.valid_from<=? AND (pa.valid_to IS NULL OR pa.valid_to>=?)`, [parsedPlate.normalized, day, day]);
    const candidates = uniqueVehicleCandidates(found, "plate_at_date");
    return resolution(candidates, "plate_at_date", parsedPlate.display, day);
  }

  const normalizedAlias = normalizeIdentityDigits(rawReference)
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\s+/g, "")
    .trim();
  const found = await rows(db, `SELECT oa.vehicle_id,v.name AS vehicle_name,ai.full_vin,
    oa.ownership_cycle_id,oa.alias,pa.plate_display
    FROM vehicle_operational_aliases oa
    JOIN vehicles v ON v.id=oa.vehicle_id
    LEFT JOIN vehicle_asset_identities ai ON ai.vehicle_id=oa.vehicle_id
    LEFT JOIN vehicle_plate_assignments pa ON pa.id=oa.plate_assignment_id
    WHERE replace(oa.alias,' ','')=?
      AND oa.valid_from<=? AND (oa.valid_to IS NULL OR oa.valid_to>=?)`, [normalizedAlias, day, day]);
  const candidates = uniqueVehicleCandidates(found, "operational_alias_at_date");
  return resolution(candidates, "operational_alias_at_date", normalizedAlias, day);
}

export async function chooseOperationalAlias(db, { plate, occurredOn, vehicleId = null }) {
  const parts = typeof plate === "string" ? parseIranianPlate(plate) : plate;
  const day = dateKey(occurredOn);
  if (!parts || !day) return { status: "invalid", alias: null, kind: null, conflicts: [] };

  for (const candidate of operationalAliasCandidates(parts)) {
    const conflicts = await rows(db, `SELECT DISTINCT vehicle_id FROM vehicle_operational_aliases
      WHERE replace(alias,' ','')=replace(?,' ','')
        AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?)
        AND (? IS NULL OR vehicle_id<>?)`, [candidate.alias, day, day, vehicleId, vehicleId]);
    if (!conflicts.length) return { status: "available", ...candidate, conflicts: [] };
  }

  const exact = operationalAliasCandidates(parts).at(-1) || null;
  return {
    status: "conflict",
    alias: exact?.alias || null,
    kind: exact?.kind || null,
    conflicts: await rows(db, `SELECT DISTINCT vehicle_id FROM vehicle_plate_assignments
      WHERE normalized_plate=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?)
        AND (? IS NULL OR vehicle_id<>?)`, [parts.normalized, day, day, vehicleId, vehicleId]),
  };
}
