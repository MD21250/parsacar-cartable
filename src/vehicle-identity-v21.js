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
  return vin.length === 17 && !/[IOQ]/.test(vin);
}

function normalizePlateLetter(value) {
  return String(value ?? "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .trim()
    .toUpperCase();
}

const IRANIAN_PLATE_LETTERS = new Set(["ب", "ج", "د", "س", "ش", "ص", "ط", "ع", "ق", "ل", "م", "ن", "و", "ه", "ی", "الف", "D"]);
export const IRANIAN_PLATE_TYPES = new Map([
  ["personal", "شخصی"], ["government", "دولتی"], ["military", "نظامی"], ["diplomatic", "دیپلماتیک"],
]);

function validPlateLetter(value) {
  return IRANIAN_PLATE_LETTERS.has(value);
}

export function iranianPlateType(letter) {
  const normalized = normalizePlateLetter(letter);
  const code = normalized === "D" ? "diplomatic" : normalized === "الف" ? "government" : normalized === "ش" ? "military" : "personal";
  return { code, label: IRANIAN_PLATE_TYPES.get(code) };
}

export function parseIranianPlate(value) {
  const raw = normalizeIdentityDigits(value)
    .replace(/[–—_]/g, "-")
    .replace(/[،,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return null;

  let match = raw.match(/^(\d{2})\s*ایران\s*(\d{3})\s*([\u0600-\u06FF]+|[A-Za-z])\s*(\d{2})$/u);
  if (match) {
    const [, iranCode, middleThree, letterRaw, serial] = match;
    const plateLetter = normalizePlateLetter(letterRaw);
    if (!validPlateLetter(plateLetter)) return null;
    const plateType = iranianPlateType(plateLetter);
    return {
      display: `${iranCode} ایران ${middleThree} ${plateLetter} ${serial}`,
      normalized: `${iranCode}ایران${middleThree}${plateLetter}${serial}`,
      iranCode,
      middleThree,
      plateLetter,
      serial,
      plateTypeCode: plateType.code,
      plateTypeLabel: plateType.label,
    };
  }

  match = raw.match(/^(\d{2})\s*([\u0600-\u06FF]+|[A-Za-z])\s*(\d{3})\s*ایران\s*(\d{2})$/u);
  if (match) {
    const [, serial, letterRaw, middleThree, iranCode] = match;
    const plateLetter = normalizePlateLetter(letterRaw);
    if (!validPlateLetter(plateLetter)) return null;
    const plateType = iranianPlateType(plateLetter);
    return {
      display: `${iranCode} ایران ${middleThree} ${plateLetter} ${serial}`,
      normalized: `${iranCode}ایران${middleThree}${plateLetter}${serial}`,
      iranCode,
      middleThree,
      plateLetter,
      serial,
      plateTypeCode: plateType.code,
      plateTypeLabel: plateType.label,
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

function temporalScope(value) {
  const raw = cleanText(value, 40);
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(raw)) return null;
  if (raw.includes("T")) {
    const instant = new Date(raw);
    if (Number.isNaN(instant.getTime())) return null;
    return { mode: "instant", value: instant.toISOString(), occurredOn: raw };
  }
  return {
    mode: "day",
    start: `${raw}T00:00:00.000Z`,
    end: `${raw}T24:00:00.000Z`,
    occurredOn: raw,
  };
}

function temporalPredicate(columnFrom, columnTo, scope) {
  if (scope.mode === "instant") {
    return {
      sql: `${columnFrom}<=? AND (${columnTo} IS NULL OR ${columnTo}>?)`,
      args: [scope.value, scope.value],
    };
  }
  // Date-only reports represent the entire calendar day. Any assignment that overlaps
  // that day is a candidate. If a plate moved twice that day, ambiguity is intentional.
  return {
    sql: `${columnFrom}<? AND (${columnTo} IS NULL OR ${columnTo}>?)`,
    args: [scope.end, scope.start],
  };
}

function cyclePredicate(scope) {
  if (scope.mode === "instant") {
    const day = scope.value.slice(0, 10);
    return { sql: `oc.opened_on<=? AND (oc.closed_on IS NULL OR oc.closed_on>=?)`, args: [day, day] };
  }
  const day = scope.occurredOn.slice(0, 10);
  return { sql: `oc.opened_on<=? AND (oc.closed_on IS NULL OR oc.closed_on>=?)`, args: [day, day] };
}

function uniqueVehicleCandidates(sourceRows, matchedBy) {
  const map = new Map();
  for (const row of sourceRows) {
    const vehicleId = String(row.vehicle_id || "");
    if (!vehicleId) continue;
    const key = `${vehicleId}:${row.ownership_cycle_id || ""}`;
    if (!map.has(key)) {
      map.set(key, {
        vehicleId,
        vehicleName: row.vehicle_name || null,
        fullVin: row.full_vin || null,
        cycleId: row.ownership_cycle_id || null,
        plate: row.plate_display || row.current_plate || null,
        alias: row.alias || null,
        matchedBy,
      });
    }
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
  const scope = temporalScope(occurredOn);
  if (!rawReference || !scope) return resolution([], "invalid", rawReference, occurredOn || null);

  const vin = normalizeVin(rawReference);
  if (validFullVin(vin)) {
    const cycle = cyclePredicate(scope);
    const found = await rows(db, `SELECT ai.vehicle_id,v.name AS vehicle_name,ai.full_vin,
      oc.id AS ownership_cycle_id,v.plate AS current_plate
      FROM vehicle_asset_identities ai
      JOIN vehicles v ON v.id=ai.vehicle_id
      LEFT JOIN vehicle_ownership_cycles oc ON oc.vehicle_id=ai.vehicle_id AND ${cycle.sql}
      WHERE upper(trim(ai.full_vin))=?`, [...cycle.args, vin]);
    return resolution(uniqueVehicleCandidates(found, "full_vin"), "full_vin", rawReference, scope.occurredOn);
  }

  const parsedPlate = parseIranianPlate(rawReference);
  if (parsedPlate) {
    const temporal = temporalPredicate("pa.valid_from", "pa.valid_to", scope);
    const found = await rows(db, `SELECT pa.vehicle_id,v.name AS vehicle_name,ai.full_vin,
      pa.ownership_cycle_id,pa.plate_display
      FROM vehicle_plate_assignments pa
      JOIN vehicles v ON v.id=pa.vehicle_id
      LEFT JOIN vehicle_asset_identities ai ON ai.vehicle_id=pa.vehicle_id
      WHERE pa.normalized_plate=? AND ${temporal.sql}`,
      [parsedPlate.normalized, ...temporal.args]);
    return resolution(uniqueVehicleCandidates(found, "plate_at_time"), "plate_at_time", parsedPlate.display, scope.occurredOn);
  }

  const normalizedAlias = normalizeIdentityDigits(rawReference)
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\s+/g, "")
    .trim();
  const temporal = temporalPredicate("oa.valid_from", "oa.valid_to", scope);
  const found = await rows(db, `SELECT oa.vehicle_id,v.name AS vehicle_name,ai.full_vin,
    oa.ownership_cycle_id,oa.alias,pa.plate_display
    FROM vehicle_operational_aliases oa
    JOIN vehicles v ON v.id=oa.vehicle_id
    LEFT JOIN vehicle_asset_identities ai ON ai.vehicle_id=oa.vehicle_id
    LEFT JOIN vehicle_plate_assignments pa ON pa.id=oa.plate_assignment_id
    WHERE replace(oa.alias,' ','')=? AND ${temporal.sql}`,
    [normalizedAlias, ...temporal.args]);
  return resolution(uniqueVehicleCandidates(found, "operational_alias_at_time"), "operational_alias_at_time", normalizedAlias, scope.occurredOn);
}

export async function chooseOperationalAlias(db, { plate, occurredOn, vehicleId = null }) {
  const parts = typeof plate === "string" ? parseIranianPlate(plate) : plate;
  const scope = temporalScope(occurredOn);
  if (!parts || !scope) return { status: "invalid", alias: null, kind: null, conflicts: [] };
  const temporal = temporalPredicate("valid_from", "valid_to", scope);

  for (const candidate of operationalAliasCandidates(parts)) {
    const conflicts = await rows(db, `SELECT DISTINCT vehicle_id FROM vehicle_operational_aliases
      WHERE replace(alias,' ','')=replace(?,' ','') AND ${temporal.sql}
        AND (? IS NULL OR vehicle_id<>?)`, [candidate.alias, ...temporal.args, vehicleId, vehicleId]);
    if (!conflicts.length) return { status: "available", ...candidate, conflicts: [] };
  }

  const exact = operationalAliasCandidates(parts).at(-1) || null;
  const plateTemporal = temporalPredicate("valid_from", "valid_to", scope);
  return {
    status: "conflict",
    alias: exact?.alias || null,
    kind: exact?.kind || null,
    conflicts: await rows(db, `SELECT DISTINCT vehicle_id FROM vehicle_plate_assignments
      WHERE normalized_plate=? AND ${plateTemporal.sql}
        AND (? IS NULL OR vehicle_id<>?)`, [parts.normalized, ...plateTemporal.args, vehicleId, vehicleId]),
  };
}
