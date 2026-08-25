const PREFIX = "/api/r1/g01";
const ACQUISITION_SCHEMA_VERSION = "r1-g01-acquisition-command-v1";
const DOSSIER_SCHEMA_VERSION = "r1-g01-lifetime-dossier-v1";
const ACQUIRE_COMMAND_TYPE = "r1_g01.cycle.acquire";

const R1_G01_ROLES = Object.freeze({
  MANAGEMENT: "ROLE-MANAGEMENT",
  FINANCE: "ROLE-FINANCE",
  OPERATIONS: "ROLE-OPERATIONS",
});

const ENABLED_ROLES = new Set(Object.values(R1_G01_ROLES));

export const R1_G01_CAPABILITIES = Object.freeze({
  ACCESS: "r1.g01.access",
  ASSET_ACQUIRE: "r1.g01.asset.acquire",
  DOSSIER_READ: "r1.g01.dossier.read",
});

const CLIENT_AUTHORITY_FIELDS = new Set([
  "vehicleId",
  "ownershipCycleId",
  "cycleNumber",
  "status",
  "closedOn",
  "priorOwnershipCycleId",
  "priorCloseoutId",
  "actorSubjectId",
  "membershipId",
  "organizationId",
  "capabilities",
  "scope",
]);

class ApiError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function isR1G01Path(pathname) {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

export async function handleR1G01Api(request, env, profile) {
  const url = new URL(request.url);
  if (!isR1G01Path(url.pathname)) return null;
  if (!env?.DB?.prepare) return internalError();

  try {
    const subjectId = text(profile?.id);
    if (!subjectId) return unavailable();
    const db = primaryDb(env.DB);
    const authorization = await effectiveAuthorization(db, subjectId, new Date().toISOString());
    if (!authorization || !ENABLED_ROLES.has(authorization.role)
      || !authorization.capabilities.has(R1_G01_CAPABILITIES.ACCESS)) return unavailable();
    const actor = Object.freeze({
      subjectId,
      fullName: text(profile?.fullName) || text(profile?.full_name) || subjectId,
      ...authorization,
    });

    if (url.pathname === `${PREFIX}/vehicle-assets` && request.method === "POST") {
      requireManagementAcquisition(actor);
      return json(await acquireVehicleAsset(request, db, actor), 201);
    }

    const dossierRoute = url.pathname.match(/^\/api\/r1\/g01\/vehicles\/([^/]+)\/dossier$/);
    if (dossierRoute && request.method === "GET") {
      requireCapability(actor, R1_G01_CAPABILITIES.DOSSIER_READ);
      const vehicleId = decodedResourceId(dossierRoute[1]);
      if (!vehicleId) return unavailable();
      await requireObjectScope(db, actor, "vehicle", vehicleId);
      const dossier = await loadLifetimeDossier(db, actor, vehicleId);
      if (!dossier) return unavailable();
      return json(dossier);
    }

    return unavailable();
  } catch (error) {
    if (error instanceof ApiError) return apiError(error);
    const mapped = mappedDatabaseError(error);
    if (mapped) return apiError(mapped);
    return internalError();
  }
}

async function acquireVehicleAsset(request, db, actor) {
  const body = await jsonBody(request);
  rejectUnexpectedFields(body);
  const fullVin = requiredVin(body.fullVin);
  const name = requiredText(body.name, "name", 160);
  const openedOn = requiredBusinessDate(body.openedOn, "openedOn");
  const key = idempotencyKey(request);
  const fingerprint = await objectHash({ fullVin, name, openedOn });

  const existingAsset = await findAssetByVin(db, fullVin);
  const prospectiveVehicleId = existingAsset?.vehicle_id
    ? String(existingAsset.vehicle_id)
    : await stableId("vehicle", fullVin);
  const scope = await requireObjectScope(db, actor,
    existingAsset ? "vehicle" : "organization",
    existingAsset ? prospectiveVehicleId : actor.organizationId);

  const retry = await commandRetry(db, ACQUIRE_COMMAND_TYPE, key, fingerprint);
  if (retry) return acquisitionResult(db, retry.target_id, true);

  const latestCycle = existingAsset ? await loadLatestCycle(db, prospectiveVehicleId) : null;
  if (existingAsset) assertReacquisitionAllowed(latestCycle, openedOn);

  const cycleNumber = latestCycle ? Number(latestCycle.cycle_number) + 1 : 1;
  const priorOwnershipCycleId = latestCycle ? String(latestCycle.id) : null;
  const priorCloseoutId = latestCycle ? String(latestCycle.closeout_id) : null;
  const entryKind = latestCycle ? "reacquisition" : "initial_acquisition";
  const receiptId = await stableId("command", `${ACQUIRE_COMMAND_TYPE}:${key}`);
  const ownershipCycleId = await stableId("cycle", `${ACQUIRE_COMMAND_TYPE}:${key}`);
  const vehicleScopeId = await stableId("scope", `${receiptId}:vehicle:${prospectiveVehicleId}`);
  const cycleScopeId = await stableId("scope", `${receiptId}:ownership_cycle:${ownershipCycleId}`);
  const placeholderPlate = `R1-G01-${(await sha256Hex(fullVin)).slice(0, 20)}`;
  const recordedAt = new Date().toISOString();
  const resultHash = await objectHash({
    schemaVersion: ACQUISITION_SCHEMA_VERSION,
    vehicleId: prospectiveVehicleId,
    ownershipCycleId,
    cycleNumber,
    openedOn,
    entryKind,
  });

  const statements = [
    guardedCommandReceiptInsert(db, receiptId, key, fingerprint, actor, scope, ownershipCycleId),
  ];

  if (!existingAsset) {
    statements.push(db.prepare(`INSERT INTO vehicles
      (id,name,plate,lifecycle_stage,status,status_tone,current_location,current_responsible,
       open_action,follow_up_at,sold)
      SELECT ?,?,?,'ورود','پرونده جدید','blue','داخل مجموعه',?,
        'تکمیل پذیرش و مدارک','بدون مهلت',0
      WHERE EXISTS (SELECT 1 FROM r1_g01_command_receipts receipt
        WHERE receipt.id=? AND receipt.state='pending')`)
      .bind(prospectiveVehicleId, name, placeholderPlate, actor.subjectId, receiptId));
    statements.push(db.prepare(`INSERT INTO vehicle_asset_identities
      (vehicle_id,full_vin,vin_last9,identity_status,identity_source,
       confirmed_by_user_id,confirmed_by,confirmed_at)
      SELECT ?,?,?, 'تأییدشده','r1-g01-canonical-intake',?,?,?
      WHERE EXISTS (SELECT 1 FROM r1_g01_command_receipts receipt
        WHERE receipt.id=? AND receipt.state='pending')`)
      .bind(prospectiveVehicleId, fullVin, fullVin.slice(-9), actor.subjectId,
        actor.fullName, recordedAt, receiptId));
  } else {
    statements.push(db.prepare(`UPDATE vehicles
      SET name=?,lifecycle_stage='ورود',status='ورود مجدد؛ چرخه جدید',status_tone='blue',
        current_location='داخل مجموعه',current_responsible=?,
        open_action='تکمیل پذیرش و مدارک',follow_up_at='بدون مهلت',sold=0,
        updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND EXISTS (SELECT 1 FROM r1_g01_command_receipts receipt
        WHERE receipt.id=? AND receipt.state='pending')`)
      .bind(name, actor.subjectId, prospectiveVehicleId, receiptId));
  }

  statements.push(db.prepare(`INSERT INTO vehicle_ownership_cycles
    (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by_user_id,created_by)
    SELECT ?,?,?,'مالکیتی',?,'فعال',?,?
    WHERE EXISTS (SELECT 1 FROM r1_g01_command_receipts receipt
      WHERE receipt.id=? AND receipt.state='pending')`)
    .bind(ownershipCycleId, prospectiveVehicleId, cycleNumber, openedOn,
      actor.subjectId, actor.fullName, receiptId));
  statements.push(db.prepare(`INSERT INTO r1_g01_cycle_entries
    (ownership_cycle_id,vehicle_id,cycle_number,full_vin,entry_kind,opened_on,
     prior_ownership_cycle_id,prior_closeout_id,command_receipt_id,created_by_subject_id)
    SELECT ?,?,?,?,?,?,?,?,?,?
    WHERE EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
      WHERE cycle.id=? AND cycle.vehicle_id=? AND cycle.cycle_number=?)
      AND EXISTS (SELECT 1 FROM r1_g01_command_receipts receipt
        WHERE receipt.id=? AND receipt.state='pending')`)
    .bind(ownershipCycleId, prospectiveVehicleId, cycleNumber, fullVin, entryKind, openedOn,
      priorOwnershipCycleId, priorCloseoutId, receiptId, actor.subjectId,
      ownershipCycleId, prospectiveVehicleId, cycleNumber, receiptId));
  statements.push(objectScopeInsert(db, vehicleScopeId, actor, "vehicle",
    prospectiveVehicleId, recordedAt, receiptId, prospectiveVehicleId));
  statements.push(objectScopeInsert(db, cycleScopeId, actor, "ownership_cycle",
    ownershipCycleId, recordedAt, receiptId, ownershipCycleId));
  statements.push(db.prepare(`INSERT INTO audit_logs
    (actor,action,entity_type,entity_id,after_json,requires_approval,approved_by)
    SELECT ?,?,'vehicle_ownership_cycle',?,?,0,?
    WHERE EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
      WHERE entry.ownership_cycle_id=? AND entry.command_receipt_id=?)`)
    .bind(actor.subjectId,
      latestCycle ? "R1_G01_REACQUISITION" : "R1_G01_INITIAL_ACQUISITION",
      ownershipCycleId,
      JSON.stringify({
        vehicleId: prospectiveVehicleId,
        ownershipCycleId,
        cycleNumber,
        entryKind,
        openedOn,
      }),
      actor.subjectId, ownershipCycleId, receiptId));
  statements.push(db.prepare(`UPDATE r1_g01_command_receipts
    SET state='completed',target_kind='ownership_cycle',target_id=?,result_hash=?,
      completed_at=CURRENT_TIMESTAMP
    WHERE id=? AND state='pending'
      AND EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
        WHERE entry.ownership_cycle_id=? AND entry.command_receipt_id=?)`)
    .bind(ownershipCycleId, resultHash, receiptId, ownershipCycleId, receiptId));

  try {
    await db.batch(statements);
  } catch (error) {
    const concurrentRetry = await commandRetryIfCompleted(
      primaryDb(db), ACQUIRE_COMMAND_TYPE, key, fingerprint);
    if (concurrentRetry) return acquisitionResult(primaryDb(db), concurrentRetry.target_id, true);
    throw error;
  }

  const completed = await commandRetry(primaryDb(db), ACQUIRE_COMMAND_TYPE, key, fingerprint);
  if (!completed) {
    await requireCurrentAcquisitionAuthorization(primaryDb(db), actor, scope);
    throw new ApiError("R1_COMMAND_NOT_COMMITTED", 409, "فرمان پذیرش در مرز اتمیک ثبت نشد");
  }
  return acquisitionResult(primaryDb(db), completed.target_id, false);
}

function guardedCommandReceiptInsert(db, receiptId, key, fingerprint, actor, scope, ownershipCycleId) {
  return db.prepare(`INSERT INTO r1_g01_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,created_by_subject_id)
    SELECT ?,?,?,?,'pending','ownership_cycle',?,?
    WHERE ${currentAcquisitionAuthorizationSql()}`)
    .bind(receiptId, ACQUIRE_COMMAND_TYPE, key, fingerprint, ownershipCycleId, actor.subjectId,
      ...currentAcquisitionAuthorizationBindings(actor, scope));
}

function objectScopeInsert(db, id, actor, kind, objectId, validFrom, receiptId, requiredObjectId) {
  const objectTable = kind === "vehicle" ? "vehicles" : "vehicle_ownership_cycles";
  return db.prepare(`INSERT OR IGNORE INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    SELECT ?,?,?,?,?,?,'R1 G01 acquisition command'
    WHERE EXISTS (SELECT 1 FROM r1_g01_command_receipts receipt
      WHERE receipt.id=? AND receipt.state='pending')
      AND EXISTS (SELECT 1 FROM ${objectTable} object WHERE object.id=?)`)
    .bind(id, actor.membershipId, kind, objectId, validFrom, actor.subjectId,
      receiptId, requiredObjectId);
}

function assertReacquisitionAllowed(latestCycle, openedOn) {
  if (latestCycle?.closed_on == null && String(latestCycle?.status) === "فعال") {
    throw new ApiError("R1_ACTIVE_CYCLE_EXISTS", 409, "این VIN هم‌اکنون چرخه فعال دارد");
  }
  if (!latestCycle || latestCycle.closed_on == null || String(latestCycle.status) !== "بسته") {
    throw new ApiError("R1_PRIOR_CLOSEOUT_REQUIRED", 409, "چرخه قبلی باید پیش از ورود مجدد بسته شده باشد");
  }
  if (!latestCycle.closeout_id) {
    throw new ApiError("R1_PRIOR_CLOSEOUT_REQUIRED", 409, "رسید بستن مالی G05 برای چرخه قبلی الزامی است");
  }
  if (openedOn <= String(latestCycle.closed_on)) {
    throw new ApiError("R1_CYCLE_SEQUENCE_INVALID", 409, "تاریخ ورود مجدد باید پس از تاریخ بستن چرخه قبلی باشد");
  }
}

async function acquisitionResult(db, ownershipCycleId, idempotentReplay) {
  const row = await first(db, `SELECT
      entry.vehicle_id,entry.full_vin,entry.entry_kind,
      cycle.id AS ownership_cycle_id,cycle.cycle_number,cycle.opened_on,cycle.closed_on,cycle.status,
      vehicle.name
    FROM r1_g01_cycle_entries entry
    JOIN vehicle_ownership_cycles cycle ON cycle.id=entry.ownership_cycle_id
      AND cycle.vehicle_id=entry.vehicle_id AND cycle.cycle_number=entry.cycle_number
    JOIN vehicles vehicle ON vehicle.id=entry.vehicle_id
    WHERE entry.ownership_cycle_id=?`, ownershipCycleId);
  if (!row) throw new ApiError("R1_CANONICAL_INTEGRITY_FAILED", 500, "نتیجه canonical فرمان پذیرش در دسترس نیست");
  return {
    schemaVersion: ACQUISITION_SCHEMA_VERSION,
    vehicle: {
      id: String(row.vehicle_id),
      name: String(row.name),
      fullVin: String(row.full_vin),
    },
    cycle: {
      id: String(row.ownership_cycle_id),
      number: Number(row.cycle_number),
      openedOn: String(row.opened_on),
      closedOn: nullableString(row.closed_on),
      status: String(row.status),
    },
    reacquiredExistingAsset: String(row.entry_kind) === "reacquisition",
    idempotentReplay,
  };
}

async function loadLifetimeDossier(db, actor, vehicleId) {
  const vehicle = await first(db, `SELECT vehicle.id,vehicle.name,identity.full_vin
    FROM vehicles vehicle
    JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id
    WHERE vehicle.id=? AND identity.full_vin IS NOT NULL`, vehicleId);
  if (!vehicle) return null;

  const cycles = await all(db, `SELECT cycle.id,cycle.cycle_number,cycle.opened_on,cycle.closed_on,cycle.status
    FROM vehicle_ownership_cycles cycle
    WHERE cycle.vehicle_id=?
      AND EXISTS (
        SELECT 1 FROM r1_g05_membership_object_scopes scope
        WHERE scope.membership_id=? AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)
           AND ((scope.scope_kind='organization' AND scope.object_id=?)
            OR (scope.scope_kind='vehicle' AND scope.object_id=cycle.vehicle_id)
            OR (scope.scope_kind='ownership_cycle' AND scope.object_id=cycle.id))
      )
    ORDER BY cycle.cycle_number ASC,cycle.id ASC`,
  vehicleId, actor.membershipId, actor.authorizedAt, actor.authorizedAt,
  actor.authorizedAt, actor.organizationId);

  return {
    schemaVersion: DOSSIER_SCHEMA_VERSION,
    vehicle: {
      id: String(vehicle.id),
      name: String(vehicle.name),
      fullVin: String(vehicle.full_vin),
    },
    cycles: cycles.map((cycle) => {
      const id = String(cycle.id);
      const encodedId = encodeURIComponent(id);
      return {
        id,
        number: Number(cycle.cycle_number),
        openedOn: String(cycle.opened_on),
        closedOn: nullableString(cycle.closed_on),
        status: String(cycle.status),
        operationalSummaryUrl: `/api/r1/g05/cycles/${encodedId}/operational-summary`,
        financialSpineUrl: `/api/r1/g05/cycles/${encodedId}/financial-spine`,
        closeoutReceiptUrl: `/api/r1/g05/cycles/${encodedId}/closeout-receipt`,
      };
    }),
  };
}

async function findAssetByVin(db, fullVin) {
  return first(db, `SELECT identity.vehicle_id,vehicle.name
    FROM vehicle_asset_identities identity
    JOIN vehicles vehicle ON vehicle.id=identity.vehicle_id
    WHERE upper(trim(identity.full_vin))=?`, fullVin);
}

async function loadLatestCycle(db, vehicleId) {
  return first(db, `SELECT cycle.id,cycle.cycle_number,cycle.opened_on,cycle.closed_on,cycle.status,
      receipt.id AS closeout_id
    FROM vehicle_ownership_cycles cycle
    LEFT JOIN r1_g05_closeout_receipts receipt ON receipt.ownership_cycle_id=cycle.id
    WHERE cycle.vehicle_id=?
    ORDER BY cycle.cycle_number DESC,cycle.id DESC
    LIMIT 1`, vehicleId);
}

async function effectiveAuthorization(db, subjectId, at) {
  const result = await db.prepare(`SELECT membership.id AS membership_id,membership.organization_id,
      assignment.id AS role_assignment_id,assignment.role_id
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    WHERE membership.subject_id=? AND membership.valid_from<=?
      AND (membership.valid_to IS NULL OR ?<membership.valid_to)
      AND (membership.disabled_at IS NULL OR ?<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR ?<membership.revoked_at)
      AND assignment.valid_from<=?
      AND (assignment.valid_to IS NULL OR ?<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR ?<assignment.revoked_at)
    ORDER BY membership.valid_from DESC,assignment.valid_from DESC,membership.id,assignment.id`)
    .bind(subjectId, at, at, at, at, at, at, at).all();
  const rows = result.results ?? [];
  if (rows.length !== 1) return null;
  const row = rows[0];
  const capabilities = await all(db, `SELECT grant_row.capability_id
    FROM authorization_role_capabilities grant_row
    JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id
    WHERE grant_row.role_id=? ORDER BY grant_row.capability_id`, row.role_id);
  return Object.freeze({
    membershipId: String(row.membership_id),
    organizationId: String(row.organization_id),
    roleAssignmentId: String(row.role_assignment_id),
    role: String(row.role_id),
    capabilities: new Set(capabilities.map((entry) => String(entry.capability_id))),
    authorizedAt: at,
  });
}

function requireManagementAcquisition(actor) {
  if (actor.role !== R1_G01_ROLES.MANAGEMENT) {
    throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403, "این نقش مجوز پذیرش یا ورود مجدد خودرو را ندارد");
  }
  requireCapability(actor, R1_G01_CAPABILITIES.ASSET_ACQUIRE);
}

function requireCapability(actor, capability) {
  if (!actor.capabilities.has(capability)) {
    throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403, "این نقش مجوز انجام این عملیات را ندارد");
  }
}

async function requireObjectScope(db, actor, scopeKind, objectId) {
  const scoped = await first(db, `SELECT scope.id,scope.scope_kind,scope.object_id
    FROM r1_g05_membership_object_scopes scope
    WHERE scope.membership_id=? AND scope.valid_from<=?
      AND (scope.valid_to IS NULL OR ?<scope.valid_to)
      AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)
      AND ((scope.scope_kind='organization' AND scope.object_id=?)
        OR (scope.scope_kind=? AND scope.object_id=?))
    ORDER BY CASE WHEN scope.scope_kind=? AND scope.object_id=? THEN 0 ELSE 1 END,scope.id
    LIMIT 1`, actor.membershipId, actor.authorizedAt, actor.authorizedAt, actor.authorizedAt,
  actor.organizationId, scopeKind, objectId, scopeKind, objectId);
  if (!scoped) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  return Object.freeze({
    id: String(scoped.id),
    kind: String(scoped.scope_kind),
    objectId: String(scoped.object_id),
  });
}

function currentAcquisitionAuthorizationSql() {
  return `EXISTS (
    SELECT 1
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    JOIN r1_g05_membership_object_scopes scope ON scope.membership_id=membership.id
    WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
      AND assignment.id=? AND assignment.role_id='ROLE-MANAGEMENT'
      AND scope.id=? AND scope.scope_kind=? AND scope.object_id=?
      AND EXISTS (SELECT 1 FROM authorization_role_capabilities grant_row
        WHERE grant_row.role_id=assignment.role_id AND grant_row.capability_id=?)
      AND EXISTS (SELECT 1 FROM authorization_role_capabilities grant_row
        WHERE grant_row.role_id=assignment.role_id AND grant_row.capability_id=?)
      AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
      AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
      AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
      AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
      AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
  )`;
}

function currentAcquisitionAuthorizationBindings(actor, scope) {
  return [
    actor.membershipId,
    actor.subjectId,
    actor.organizationId,
    actor.roleAssignmentId,
    scope.id,
    scope.kind,
    scope.objectId,
    R1_G01_CAPABILITIES.ACCESS,
    R1_G01_CAPABILITIES.ASSET_ACQUIRE,
  ];
}

async function requireCurrentAcquisitionAuthorization(db, actor, scope) {
  const current = await first(db, `SELECT 1 AS authorized WHERE ${currentAcquisitionAuthorizationSql()}`,
    ...currentAcquisitionAuthorizationBindings(actor, scope));
  if (!current) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
}

async function commandRetry(db, commandType, key, fingerprint) {
  const row = await first(db, `SELECT request_fingerprint,state,target_kind,target_id
    FROM r1_g01_command_receipts WHERE command_type=? AND idempotency_key=?`, commandType, key);
  if (!row) return null;
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ApiError("R1_IDEMPOTENCY_KEY_REUSED", 409, "کلید تکرار با درخواست دیگری استفاده شده است");
  }
  if (String(row.state) !== "completed" || row.target_id == null
    || String(row.target_kind) !== "ownership_cycle") {
    throw new ApiError("R1_COMMAND_IN_PROGRESS", 409, "فرمان هم‌اکنون در حال ثبت است");
  }
  return row;
}

async function commandRetryIfCompleted(db, commandType, key, fingerprint) {
  try {
    return await commandRetry(db, commandType, key, fingerprint);
  } catch (error) {
    if (error instanceof ApiError && error.code === "R1_COMMAND_IN_PROGRESS") return null;
    throw error;
  }
}

function rejectUnexpectedFields(body) {
  for (const field of Object.keys(body)) {
    if (["fullVin", "name", "openedOn"].includes(field)) continue;
    if (CLIENT_AUTHORITY_FIELDS.has(field)) {
      throw new ApiError("R1_SERVER_METADATA_READ_ONLY", 400, "شناسه، وضعیت و اختیار فقط توسط سرور تعیین می‌شود");
    }
    throw new ApiError("R1_VALIDATION_FAILED", 400, `${field} در قرارداد پذیرش G01 تعریف نشده است`);
  }
}

async function jsonBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError("R1_JSON_REQUIRED", 415, "بدنه JSON لازم است");
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError("R1_JSON_INVALID", 400, "بدنه JSON معتبر نیست");
  }
  return body;
}

function idempotencyKey(request) {
  return requiredText(request.headers.get("idempotency-key"), "idempotency-key", 180);
}

function requiredVin(value) {
  const vin = typeof value === "string" ? value : "";
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
    throw new ApiError("R1_VALIDATION_FAILED", 400, "fullVin باید VIN بزرگ‌نویسی‌شده و دقیقاً ۱۷ کاراکتری باشد");
  }
  return vin;
}

function requiredBusinessDate(value, field) {
  const date = requiredText(value, field, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new ApiError("R1_BUSINESS_DATE_REQUIRED", 400, `${field} باید تاریخ صریح YYYY-MM-DD باشد`);
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new ApiError("R1_BUSINESS_DATE_REQUIRED", 400, `${field} باید تاریخ صریح YYYY-MM-DD باشد`);
  }
  return date;
}

function requiredText(value, field, maxLength) {
  const result = text(value);
  if (!result || result.length > maxLength) {
    throw new ApiError("R1_VALIDATION_FAILED", 400, `${field} نامعتبر است`);
  }
  return result;
}

function decodedResourceId(value) {
  try {
    const result = decodeURIComponent(value).trim();
    return result && result.length <= 180 ? result : null;
  } catch {
    return null;
  }
}

function mappedDatabaseError(error) {
  const message = String(error?.message || error);
  const triggerErrors = [
    ["R1_G01_ACTIVE_CYCLE_EXISTS", "R1_ACTIVE_CYCLE_EXISTS", "این VIN هم‌اکنون چرخه فعال دارد"],
    ["R1_G01_PRIOR_CLOSEOUT_REQUIRED", "R1_PRIOR_CLOSEOUT_REQUIRED", "چرخه قبلی رسید بستن مالی معتبر ندارد"],
    ["R1_G01_REACQUISITION_REQUIRES_CLOSED_PRIOR_CYCLE", "R1_PRIOR_CLOSEOUT_REQUIRED", "چرخه قبلی رسید بستن مالی معتبر ندارد"],
    ["R1_G01_CYCLE_SEQUENCE_INVALID", "R1_CYCLE_SEQUENCE_INVALID", "توالی چرخه‌های مالکیت نامعتبر است"],
    ["R1_G01_INITIAL_CYCLE_INVALID", "R1_CYCLE_SEQUENCE_INVALID", "چرخه نخست باید آغاز توالی مالکیت این خودرو باشد"],
    ["R1_G01_CYCLE_IDENTITY_INVALID", "R1_CYCLE_IDENTITY_MISMATCH", "چرخه مالکیت با خودرو، VIN و تاریخ ورود منطبق نیست"],
    ["R1_G01_CYCLE_STATE_INVALID", "R1_CYCLE_STATE_INVALID", "وضعیت چرخه مالکیت نامعتبر است"],
    ["R1_G01_CYCLE_CLOSE_TRANSITION_INVALID", "R1_CYCLE_CLOSE_STATE_INVALID", "تاریخ بستن باید همه حقایق همان چرخه را پوشش دهد"],
    ["R1_G01_CLOSED_CYCLE_IMMUTABLE", "R1_CLOSED_CYCLE_IMMUTABLE", "چرخه بسته قابل بازگشایی یا بازنویسی نیست"],
    ["R1_G01_VEHICLE_IDENTITY_IMMUTABLE", "R1_VEHICLE_IDENTITY_IMMUTABLE", "VIN دارایی ثبت‌شده قابل بازنویسی نیست"],
    ["R1_G01_LEGACY_CYCLE_CREATION_FORBIDDEN", "R1_G01_COMMAND_REQUIRED", "چرخه بعدی این دارایی فقط با فرمان G01 ساخته می‌شود"],
    ["R1_G01_CROSS_CYCLE_LINK_FORBIDDEN", "R1_CROSS_CYCLE_LINK_FORBIDDEN", "پیوند میان چرخه‌های مالکیت مجاز نیست"],
  ];
  for (const [marker, code, userMessage] of triggerErrors) {
    if (message.includes(marker)) return new ApiError(code, 409, userMessage);
  }
  if (message.includes("UNIQUE constraint failed") || message.includes("constraint failed")
    || message.includes("FOREIGN KEY constraint failed")) {
    return new ApiError("R1_CANONICAL_CONFLICT", 409, "ثبت با حقیقت پایدار موجود تعارض دارد");
  }
  return null;
}

async function stableId(kind, seed) {
  return `r1g01-${kind}-${(await sha256Hex(seed)).slice(0, 32)}`;
}

async function objectHash(value) {
  return sha256Hex(canonicalJson(value));
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256Hex(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function first(db, sql, ...params) {
  return db.prepare(sql).bind(...params).first();
}

async function all(db, sql, ...params) {
  const result = await db.prepare(sql).bind(...params).all();
  return result.results ?? [];
}

function primaryDb(db) {
  return typeof db.withSession === "function" ? db.withSession("first-primary") : db;
}

function nullableString(value) {
  return value == null ? null : String(value);
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function json(payload, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "private, no-store" } });
}

function apiError(error) {
  return json({ error: { code: error.code, message: error.message } }, error.status);
}

function unavailable() {
  return apiError(new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست"));
}

function internalError() {
  return apiError(new ApiError("R1_INTERNAL_ERROR", 500, "خطای داخلی سامانه"));
}
