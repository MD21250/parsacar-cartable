/**
 * Parsacar Cartable production worker.
 *
 * Vinext owns the build pipeline. The proven Release 18.2 compatibility layer
 * owns legacy routing while v21 canonical vehicle identity is introduced in
 * front of it. Legacy vehicle creation remains temporarily available only for
 * clients that have not yet been migrated to submit full VIN.
 */
import parsacarWorker from "../src/worker-v18.js";
import { handleCanonicalVehicleApi } from "../src/vehicle-intake-v21.js";

const MANAGERS = new Set(["pejman", "mobin"]);
const OPERATIONS = new Set(["pejman", "mobin", "alireza"]);

async function canonicalProfile(request: Request, env: any, ctx: any) {
  const sessionUrl = new URL("/api/session", request.url);
  const sessionRequest = new Request(sessionUrl, {
    method: "GET",
    headers: request.headers,
  });
  const response = await parsacarWorker.fetch(sessionRequest, env, ctx);
  if (!response.ok) return null;
  const payload: any = await response.json();
  const user = payload?.user;
  if (!user?.id) return null;
  return {
    ...user,
    id: String(user.id),
    fullName: String(user.fullName || user.full_name || ""),
    isManager: MANAGERS.has(String(user.id)),
    canOperate: OPERATIONS.has(String(user.id)),
    canRegisterVehicle: Boolean(user.canRegisterVehicle || OPERATIONS.has(String(user.id)) || String(user.id) === "amir"),
  };
}

function isCanonicalVehiclePath(pathname: string) {
  return pathname === "/api/vehicle-assets"
    || pathname === "/api/vehicle-identity/resolve"
    || /^\/api\/vehicle-assets\/[^/]+\/plate-assignments$/.test(pathname);
}

export default {
  async fetch(request: Request, env: any, ctx: any) {
    const url = new URL(request.url);
    let useCanonical = isCanonicalVehiclePath(url.pathname);

    // Transitional compatibility: new clients may keep POST /api/vehicles but
    // opt into canonical identity by sending fullVin. VIN-less clients remain
    // on the legacy path until their UI/forms are migrated and then blocked.
    if (!useCanonical && url.pathname === "/api/vehicles" && request.method === "POST") {
      try {
        const payload: any = await request.clone().json();
        useCanonical = Boolean(String(payload?.fullVin || "").trim());
      } catch {}
    }

    if (useCanonical) {
      const profile = await canonicalProfile(request, env, ctx);
      if (!profile) return Response.json({ error: "برای ادامه وارد حساب کاربری شوید" }, { status: 401, headers: { "cache-control": "no-store" } });
      const canonicalRequest = url.pathname === "/api/vehicles"
        ? new Request(new URL("/api/vehicle-assets", request.url), request)
        : request;
      const response = await handleCanonicalVehicleApi(canonicalRequest, env, profile);
      if (response) return response;
    }

    return parsacarWorker.fetch(request, env, ctx);
  },
};
