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
import { handleR1G05Api, isR1G05Path } from "../src/r1-g05-closeout-spine.js";
import { handleR1G01Api, isR1G01Path } from "../src/r1-g01-two-cycle.js";
import { handleR1G02Api, isR1G02Path } from "../src/r1-g02-inventory-return.js";
import { handleR1G03Api, isR1G03Path } from "../src/r1-g03-third-party-reversal.js";
import { handleR1G04Api, isR1G04Path } from "../src/r1-g04-internal-transfer.js";

type RuntimeEnv = Record<string, unknown>;
type RuntimeContext = Record<string, unknown> & { waitUntil(promise: Promise<unknown>): void };
type D1AuthStatement = {
  bind(...values: unknown[]): D1AuthStatement;
  first(): Promise<unknown>;
};
type D1AuthBinding = { prepare(sql: string): D1AuthStatement };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function canonicalProfile(request: Request, env: RuntimeEnv, ctx: RuntimeContext) {
  const sessionUrl = new URL("/api/session", request.url);
  const sessionRequest = new Request(sessionUrl, {
    method: "GET",
    headers: request.headers,
  });
  const response = await parsacarWorker.fetch(sessionRequest, env, ctx);
  if (!response.ok) return null;
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !isRecord(payload.user) || !payload.user.id) return null;
  const user = payload.user;
  return {
    ...user,
    id: String(user.id),
    fullName: String(user.fullName || user.full_name || ""),
    isManager: Boolean(user.isManager),
    canOperate: Boolean(user.canOperate),
    canRegisterVehicle: Boolean(user.canRegisterVehicle),
  };
}

function sessionToken(request: Request) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === "parsacar_session") return value.join("=") || null;
  }
  return null;
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function r1G05Profile(request: Request, env: RuntimeEnv) {
  const token = sessionToken(request);
  const database = env.DB as D1AuthBinding | undefined;
  if (!token || !database?.prepare) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const row = await database.prepare(`SELECT session.person_id,person.full_name
    FROM auth_sessions session
    JOIN people person ON person.id=session.person_id AND person.active=1
    WHERE session.token_hash=? AND session.expires_at>CURRENT_TIMESTAMP`)
    .bind(base64Url(new Uint8Array(digest))).first();
  if (!isRecord(row) || !row.person_id) return null;
  return { id: String(row.person_id), fullName: String(row.full_name || row.person_id) };
}

function requestHasValidOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function isCanonicalVehiclePath(pathname: string) {
  return pathname === "/api/vehicle-assets"
    || pathname === "/api/vehicle-identity/resolve"
    || /^\/api\/vehicle-assets\/[^/]+\/plate-assignments$/.test(pathname);
}

const worker = {
  async fetch(request: Request, env: RuntimeEnv, ctx: RuntimeContext) {
    const url = new URL(request.url);
    if (isR1G05Path(url.pathname) || isR1G01Path(url.pathname)
      || isR1G02Path(url.pathname) || isR1G03Path(url.pathname) || isR1G04Path(url.pathname)) {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !requestHasValidOrigin(request)) {
        return Response.json({ error: { code: "R1_INVALID_ORIGIN", message: "درخواست نامعتبر است" } }, { status: 403, headers: { "cache-control": "no-store" } });
      }
      const profile = await r1G05Profile(request, env);
      if (!profile) return Response.json({ error: { code: "R1_AUTHENTICATION_REQUIRED", message: "برای ادامه وارد حساب کاربری شوید" } }, { status: 401, headers: { "cache-control": "no-store" } });
      const response = isR1G01Path(url.pathname)
        ? await handleR1G01Api(request, env, profile)
        : isR1G02Path(url.pathname)
          ? await handleR1G02Api(request, env, profile)
          : isR1G03Path(url.pathname)
            ? await handleR1G03Api(request, env, profile)
            : isR1G04Path(url.pathname)
              ? await handleR1G04Api(request, env, profile)
              : await handleR1G05Api(request, env, profile);
      if (response) return response;
    }
    let useCanonical = isCanonicalVehiclePath(url.pathname);

    // Transitional compatibility: new clients may keep POST /api/vehicles but
    // opt into canonical identity by sending fullVin. VIN-less clients remain
    // on the legacy path until their UI/forms are migrated and then blocked.
    if (!useCanonical && url.pathname === "/api/vehicles" && request.method === "POST") {
      try {
        const payload: unknown = await request.clone().json();
        useCanonical = isRecord(payload) && Boolean(String(payload.fullVin || "").trim());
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

export default worker;
