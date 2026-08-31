import { handleP0Api, isP0Path } from "../src/p0-operational-capture.js";

type LabEnv = {
  DB: D1Database;
  FILES: R2Bucket;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  RUNTIME_ENVIRONMENT?: string;
};

const LAB_SUBJECT = Object.freeze({
  id: "lab-alireza-operations",
  fullName: "علیرضا — آزمایشگاه مستقل",
});

const CANONICAL_PATH = "/operations-v18";
const ALIASES = new Set([
  "/operational-capture",
  "/vehicle-action-center",
  "/operations-center-v1",
]);

function labHeaders(headers?: HeadersInit) {
  const result = new Headers(headers);
  result.set("x-parsacar-environment", "alireza-unified-lab-20260831");
  result.set("cache-control", "no-store");
  return result;
}

function redirectCanonical(request: Request, dossier = false) {
  const source = new URL(request.url);
  const target = new URL(CANONICAL_PATH, source.origin);
  for (const [key, value] of source.searchParams) target.searchParams.append(key, value);
  if (dossier) target.searchParams.set("view", "dossier");
  return Response.redirect(target, 302);
}

function validWriteOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

async function renderVinext(request: Request, env: LabEnv, ctx: ExecutionContext) {
  const module = await import("vinext/server/app-router-entry");
  return module.default.fetch(request, env, ctx);
}

export default {
  async fetch(request: Request, env: LabEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/__lab") {
      return Response.json({
        environment: "alireza-unified-lab-20260831",
        canonicalWorkspace: CANONICAL_PATH,
        dataPolicy: "synthetic-only",
        productionConnected: false,
      }, { headers: labHeaders({ "content-type": "application/json; charset=utf-8" }) });
    }

    if (["/", "/index.html", "/workspace-v1", "/workspace-v1/"].includes(url.pathname)) {
      return redirectCanonical(request);
    }

    if (ALIASES.has(url.pathname.replace(/\/$/, ""))) {
      return redirectCanonical(request);
    }

    if (["/vehicle-workspace", "/vehicle-workspace/"].includes(url.pathname)) {
      return redirectCanonical(request, true);
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      return new Response(null, { status: 204, headers: labHeaders() });
    }

    if (isP0Path(url.pathname)) {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !validWriteOrigin(request)) {
        return Response.json({ error: { code: "LAB_INVALID_ORIGIN", message: "درخواست نامعتبر است" } }, {
          status: 403,
          headers: labHeaders({ "content-type": "application/json; charset=utf-8" }),
        });
      }
      const response = await handleP0Api(request, env, LAB_SUBJECT);
      if (response) {
        const headers = new Headers(response.headers);
        headers.set("x-parsacar-environment", "alireza-unified-lab-20260831");
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
    }

    if ([CANONICAL_PATH, `${CANONICAL_PATH}/`].includes(url.pathname)) {
      return renderVinext(request, env, ctx);
    }

    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;

    return redirectCanonical(request);
  },
};
