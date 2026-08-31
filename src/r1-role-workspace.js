import { validFullVin } from "./vehicle-identity-v21.js";

const PREFIX = "/api/r1/workspace";
const CONTRACT_VERSION = "r1-role-workspace-v1";
const WORKSPACE_CAPABILITY = "r1.workspace.access";

const ROLE_LANDINGS = Object.freeze({
  "ROLE-MANAGEMENT": Object.freeze({ label: "داشبورد مدیریت", href: "/manager-v18" }),
  "ROLE-FINANCE": Object.freeze({ label: "داشبورد مالی", href: "/finance-v18" }),
  "ROLE-OPERATIONS": Object.freeze({ label: "داشبورد فروش و عملیات", href: "/operations-v18" }),
  "ROLE-TECH-ASSIGNED": Object.freeze({ label: "میز کار فنی", href: "/technical-v19" }),
  "ROLE-SELF-SERVICE": Object.freeze({ label: "میز کار شخصی", href: "/employee-v18" }),
});

const FEATURE_NAVIGATION = Object.freeze([
  Object.freeze({ id: "operations-center", label: "مرکز اقدام خودرو", href: "/operations-v18", capability: "p0.workspace.access", context: "none" }),
  Object.freeze({ id: "g01", label: "پرونده و چرخه‌های مالکیت", href: "/r1-g01-v1", capability: "r1.g01.dossier.read", context: "vehicle" }),
  Object.freeze({ id: "g02", label: "دریافت، نصب و برگشت قطعه", href: "/r1-g02-v1", capability: "r1.g02.inventory.read", context: "ownership_cycle" }),
  Object.freeze({ id: "g03", label: "پرداخت‌کننده ثالث و برگشت مالی", href: "/r1-g03-v1", capability: "r1.g03.finance.read", context: "ownership_cycle" }),
  Object.freeze({ id: "g04", label: "انتقال داخلی بانک", href: "/r1-g04-v1", capability: "r1.g04.transfer.read", context: "none" }),
  Object.freeze({ id: "g05", label: "ستون مالی و بستن چرخه", href: "/r1-g05-v20", capability: "r1.g05.event.read", context: "ownership_cycle" }),
]);

function rows(result) {
  return Array.isArray(result && result.results) ? result.results : [];
}

async function queryAll(db, sql, ...bindings) {
  return rows(await db.prepare(sql).bind(...bindings).all());
}

function noStore(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "cache-control": "no-store", "content-type": "application/json; charset=utf-8" },
  });
}

function unavailable() {
  return noStore({ error: { code: "R1_WORKSPACE_UNAVAILABLE", message: "فضای کاری مجاز برای این حساب فعال نیست" } }, 403);
}

function labelForVehicle(row) {
  const parts = [String(row.vehicle_name || "خودرو")];
  if (row.plate_display) parts.push("پلاک " + String(row.plate_display));
  return parts.join(" · ");
}

function labelForCycle(row) {
  const state = String(row.status || "");
  const opened = String(row.opened_on || "");
  return "چرخه " + String(row.cycle_number) + (state ? " · " + state : "") + (opened ? " · شروع " + opened : "");
}

async function resolveAuthority(db, subjectId, now) {
  const authorityRows = await queryAll(db, [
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
  if (authorityRows.length !== 1) return null;
  return authorityRows[0];
}

async function readCapabilities(db, roleId) {
  const capabilityRows = await queryAll(db, [
    "SELECT grant_row.capability_id",
    "FROM authorization_role_capabilities grant_row",
    "JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id",
    "WHERE grant_row.role_id=? ORDER BY grant_row.capability_id",
  ].join(" "), roleId);
  return new Set(capabilityRows.map((row) => String(row.capability_id)));
}

async function readVehicleOptions(db, authority, capabilities, now) {
  if (!capabilities.has("r1.g01.dossier.read")) return [];
  const projectionRows = await queryAll(db, [
    "SELECT vehicle.id AS vehicle_id,vehicle.name AS vehicle_name,",
    "identity.full_vin,cycle.id AS ownership_cycle_id,cycle.cycle_number,cycle.opened_on,",
    "cycle.closed_on,cycle.status,CASE WHEN EXISTS (",
    "SELECT 1 FROM r1_g01_cycle_entries entry",
    "WHERE entry.vehicle_id=vehicle.id AND entry.ownership_cycle_id=cycle.id",
    "AND entry.cycle_number=cycle.cycle_number) THEN 1 ELSE 0 END AS dossier_eligible,",
    "COALESCE((",
    "SELECT plate.plate_display FROM vehicle_plate_assignments plate",
    "WHERE plate.vehicle_id=vehicle.id",
    "AND (plate.ownership_cycle_id=cycle.id OR plate.ownership_cycle_id IS NULL)",
    "AND plate.valid_from<=? AND (plate.valid_to IS NULL OR plate.valid_to>=?)",
    "ORDER BY plate.ownership_cycle_id IS NULL,",
    "plate.valid_from DESC LIMIT 1),vehicle.plate,'') AS plate_display",
    "FROM vehicles vehicle",
    "JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id",
    "JOIN vehicle_ownership_cycles cycle ON cycle.vehicle_id=vehicle.id",
    "WHERE EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes scope",
    "WHERE scope.membership_id=? AND scope.valid_from<=?",
    "AND (scope.valid_to IS NULL OR scope.valid_to>?) AND scope.revoked_at IS NULL",
    "AND ((scope.scope_kind='organization' AND scope.object_id=?)",
    "OR (scope.scope_kind='vehicle' AND scope.object_id=vehicle.id)",
    "OR (scope.scope_kind='ownership_cycle' AND scope.object_id=cycle.id)))",
    "ORDER BY vehicle.name,cycle.cycle_number,cycle.id",
  ].join(" "), now, now, authority.membership_id, now, now, authority.organization_id);
  const vehicles = new Map();
  const cyclesByVehicle = new Map();
  for (const row of projectionRows) {
    const vehicleId = String(row.vehicle_id);
    let vehicle = vehicles.get(vehicleId);
    if (!vehicle) {
      vehicle = {
        id: vehicleId,
        label: labelForVehicle(row),
        cycles: [],
        dossierEligible: false,
        identityReady: false,
      };
      vehicles.set(vehicleId, vehicle);
      cyclesByVehicle.set(vehicleId, new Map());
    }
    const cycleId = String(row.ownership_cycle_id);
    const dossierEligible = Number(row.dossier_eligible) === 1;
    const identityReady = validFullVin(row.full_vin);
    const cycleById = cyclesByVehicle.get(vehicleId);
    const existingCycle = cycleById.get(cycleId);
    if (existingCycle) {
      if (dossierEligible) existingCycle.dossierEligible = true;
      if (identityReady) existingCycle.identityReady = true;
      vehicle.dossierEligible ||= dossierEligible;
      vehicle.identityReady ||= identityReady;
      continue;
    }
    const cycle = {
      id: cycleId,
      label: labelForCycle(row),
      cycleNumber: Number(row.cycle_number),
      status: String(row.status || ""),
      isClosed: Boolean(row.closed_on),
      dossierEligible,
      identityReady,
    };
    cycleById.set(cycleId, cycle);
    vehicle.cycles.push(cycle);
    vehicle.dossierEligible ||= dossierEligible;
    vehicle.identityReady ||= identityReady;
  }
  return [...vehicles.values()];
}

export function isR1WorkspacePath(pathname) {
  return pathname === PREFIX;
}

export async function handleR1WorkspaceApi(request, env, profile) {
  const url = new URL(request.url);
  if (!isR1WorkspacePath(url.pathname)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return noStore({ error: { code: "R1_METHOD_NOT_ALLOWED", message: "روش درخواست مجاز نیست" } }, 405);
  }
  try {
    const db = env && env.DB;
    if (!profile || !profile.id || !db || typeof db.prepare !== "function") return unavailable();
    const now = new Date().toISOString();
    const authority = await resolveAuthority(db, String(profile.id), now);
    if (!authority) return unavailable();
    const capabilities = await readCapabilities(db, String(authority.role_id));
    if (!capabilities.has(WORKSPACE_CAPABILITY)) return unavailable();
    const landing = ROLE_LANDINGS[String(authority.role_id)];
    if (!landing) return unavailable();
    const navigation = [
      { id: "home", label: landing.label, href: landing.href, context: "none" },
      ...FEATURE_NAVIGATION
        .filter((item) => capabilities.has(item.capability))
        .map((item) => ({
          id: item.id,
          label: item.label,
          href: item.href,
          context: item.context,
        })),
    ];
    const vehicles = await readVehicleOptions(db, authority, capabilities, now);
    return noStore({
      contractVersion: CONTRACT_VERSION,
      role: {
        id: String(authority.role_id),
        label: String(authority.role_label),
      },
      membershipId: String(authority.membership_id),
      organizationId: String(authority.organization_id),
      navigation,
      vehicles,
    });
  } catch (error) {
    console.log(JSON.stringify({
      event: "r1_workspace_error",
      message: String(error && error.message ? error.message : error),
    }));
    return noStore({ error: { code: "R1_WORKSPACE_INTERNAL_ERROR", message: "فضای کاری در دسترس نیست" } }, 500);
  }
}
