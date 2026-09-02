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
import { handleR1WorkspaceApi, isR1WorkspacePath } from "../src/r1-role-workspace.js";
import { redirectLegacyCompatibilityRoute } from "../src/legacy-route-compatibility.js";
import { handleP0Api, isP0Path } from "../src/p0-operational-capture.js";
import {
  handlePilotAuth,
  isPilotOperationsEnvironment,
  pilotApiAllowed,
  pilotForbiddenApi,
  pilotForbiddenPage,
  pilotPasswordChangeRequired,
} from "../src/pilot-operations-runtime.js";
import vinextApp from "../src/vinext-app-entry.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function canonicalProfile(request: Request, env: Env, ctx: ExecutionContext) {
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

async function r1Profile(request: Request, env: Env) {
  const token = sessionToken(request);
  const database = env.DB;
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

function legacyEnvironment(env: Env): Env {
  return {
    ...env,
    ASSETS: {
      fetch(input: RequestInfo | URL, init?: RequestInit) {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.pathname.endsWith(".html")) {
          url.pathname = url.pathname.slice(0, -5);
          return env.ASSETS.fetch(new Request(url, request));
        }
        return env.ASSETS.fetch(request);
      },
      connect() {
        throw new Error("ASSETS connect is unavailable");
      },
    },
  };
}

function pilotQuickReportManifest() {
  return Response.json({
    name: "کارتابل پارساکار",
    short_name: "کارتابل پارساکار",
    description: "ثبت گزارش روزانه و عملیات خودرو در پارساکار",
    lang: "fa",
    dir: "rtl",
    start_url: "/operations-v18?view=reports",
    scope: "/",
    display: "standalone",
    background_color: "#f3f5f5",
    theme_color: "#f56a2a",
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/pwa/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }, { headers: { "cache-control": "private, no-store", "content-type": "application/manifest+json; charset=utf-8" } });
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const compatibilityRedirect = redirectLegacyCompatibilityRoute(request);
    if (compatibilityRedirect) return compatibilityRedirect;
    const pilotEnvironment = isPilotOperationsEnvironment(env);
    if (pilotEnvironment) {
      if (["/manifest-v18.webmanifest", "/manifest.webmanifest"].includes(url.pathname)
        && ["GET", "HEAD"].includes(request.method)) {
        const manifest = pilotQuickReportManifest();
        return request.method === "HEAD" ? new Response(null, { status: manifest.status, headers: manifest.headers }) : manifest;
      }
      if (["GET", "HEAD"].includes(request.method)
        && (url.pathname === "/sw-v18.js" || url.pathname.startsWith("/pwa/"))) {
        const assetResponse = await env.ASSETS.fetch(request);
        if (url.pathname !== "/sw-v18.js") return assetResponse;
        const headers = new Headers(assetResponse.headers);
        headers.set("cache-control", "no-cache, no-store, must-revalidate");
        return new Response(request.method === "HEAD" ? null : assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers,
        });
      }
      const authResponse = await handlePilotAuth(request, env,
        (authRequest: Request) => parsacarWorker.fetch(authRequest, legacyEnvironment(env), ctx));
      if (authResponse) return authResponse;
      if (pilotForbiddenApi(url.pathname)) {
        return Response.json({ error: { code: "PILOT_ROLE_FORBIDDEN", message: "این بخش در دسترسی عملیات مجاز نیست" } }, {
          status: 403, headers: { "cache-control": "private, no-store" },
        });
      }
      if (pilotForbiddenPage(url.pathname)) {
        return new Response("این بخش در دسترسی عملیات مجاز نیست", {
          status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" },
        });
      }
      if (pilotApiAllowed(url.pathname) && !["/api/auth/login", "/api/auth/logout", "/api/session", "/api/auth/password"].includes(url.pathname)) {
        const pilotProfile = await r1Profile(request, env);
        if (pilotProfile && await pilotPasswordChangeRequired(request, env)) {
          return Response.json({ error: { code: "PILOT_PASSWORD_CHANGE_REQUIRED", message: "پیش از ادامه رمز موقت را تغییر دهید" } }, {
            status: 428, headers: { "cache-control": "private, no-store" },
          });
        }
      }
    }
    const requiredContext = new Map([
      ["/r1-g01-v1", "vehicle"],
      ["/r1-g02-v1", "cycle"],
      ["/r1-g03-v1", "cycle"],
      ["/r1-g05-v20", "cycle"],
    ]).get(url.pathname.replace(/\/+$/, ""));
    if (request.method === "GET" && requiredContext && !url.searchParams.get(requiredContext)?.trim()) {
      return Response.redirect(new URL("/workspace-v1", request.url), 302);
    }

    if (isR1WorkspacePath(url.pathname)) {
      const profile = await r1Profile(request, env);
      if (!profile) return Response.json({ error: { code: "R1_AUTHENTICATION_REQUIRED", message: "برای ادامه وارد حساب کاربری شوید" } }, { status: 401, headers: { "cache-control": "no-store" } });
      const response = await handleR1WorkspaceApi(request, env, profile);
      if (response) return response;
    }

    if (isP0Path(url.pathname)) {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !requestHasValidOrigin(request)) {
        return Response.json({ error: { code: "P0_INVALID_ORIGIN", message: "درخواست نامعتبر است" } }, {
          status: 403,
          headers: { "cache-control": "private, no-store" },
        });
      }
      const profile = await r1Profile(request, env);
      if (!profile) {
        return Response.json({ error: { code: "P0_AUTHENTICATION_REQUIRED", message: "برای ادامه وارد حساب کاربری شوید" } }, {
          status: 401,
          headers: { "cache-control": "private, no-store" },
        });
      }
      const response = await handleP0Api(request, env, profile);
      if (response) return response;
    }

    if ((url.pathname === "/" || url.pathname === "/index.html") && request.method === "GET") {
      const profile = await r1Profile(request, env);
      if (profile) {
        if (pilotEnvironment) {
          return Response.redirect(new URL(await pilotPasswordChangeRequired(request, env)
            ? "/change-password" : "/operations-v18", request.url), 302);
        }
        const workspaceRequest = new Request(new URL("/api/r1/workspace", request.url), {
          method: "GET",
          headers: request.headers,
        });
        const workspaceResponse = await handleR1WorkspaceApi(workspaceRequest, env, profile);
        if (workspaceResponse?.ok) return Response.redirect(new URL("/workspace-v1", request.url), 302);
      }
    }

    if (url.pathname === "/workspace-v1" || url.pathname === "/workspace-v1/") {
      const profile = await r1Profile(request, env);
      if (!profile) return Response.redirect(new URL("/", request.url), 302);
      if (pilotEnvironment) {
        const destination = new URL(await pilotPasswordChangeRequired(request, env)
          ? "/change-password" : "/operations-v18", request.url);
        if (destination.pathname === "/operations-v18") destination.search = url.search;
        return Response.redirect(destination, 302);
      }
      return env.ASSETS.fetch(request);
    }

    const runtimeEnvironment = String((env as Env & { RUNTIME_ENVIRONMENT?: string }).RUNTIME_ENVIRONMENT || "");
    const isScopedOperationsWorkspace = (runtimeEnvironment === "isolated-synthetic-staging" || pilotEnvironment)
      && ["/operations-v18", "/operations-v18/"].includes(url.pathname);
    if (pilotEnvironment && ["/change-password", "/change-password/"].includes(url.pathname)) {
      const profile = await r1Profile(request, env);
      if (!profile) return Response.redirect(new URL("/", request.url), 302);
      return vinextApp.fetch(request, env, ctx);
    }
    if (isScopedOperationsWorkspace || ["/operational-capture", "/operational-capture/", "/vehicle-action-center", "/vehicle-action-center/", "/vehicle-workspace", "/vehicle-workspace/", "/operations-center-v1", "/operations-center-v1/"].includes(url.pathname)) {
      const profile = await r1Profile(request, env);
      if (!profile) return Response.redirect(new URL("/", request.url), 302);
      if (pilotEnvironment && await pilotPasswordChangeRequired(request, env)) {
        return Response.redirect(new URL("/change-password", request.url), 302);
      }
      if (isScopedOperationsWorkspace) {
        return vinextApp.fetch(request, env, ctx);
      }
      return env.ASSETS.fetch(request);
    }

    if (isR1G05Path(url.pathname) || isR1G01Path(url.pathname)
      || isR1G02Path(url.pathname) || isR1G03Path(url.pathname) || isR1G04Path(url.pathname)) {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !requestHasValidOrigin(request)) {
        return Response.json({ error: { code: "R1_INVALID_ORIGIN", message: "درخواست نامعتبر است" } }, { status: 403, headers: { "cache-control": "no-store" } });
      }
      const profile = await r1Profile(request, env);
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

    return parsacarWorker.fetch(request, legacyEnvironment(env), ctx);
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    return parsacarWorker.scheduled(controller, env, ctx);
  },
} satisfies ExportedHandler<Env>;

export default worker;
