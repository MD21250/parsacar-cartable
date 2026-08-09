import assert from "node:assert/strict";
import worker from "../src/worker-v18.js";

const homes = {
  pejman: "/manager-v18",
  mobin: "/manager-v18",
  alireza: "/alireza-v18",
  zahra: "/finance-v18",
  amir: "/employee-v18",
  dariush: "/employee-v18",
};

const allowed = {
  pejman: ["/manager-v18", "/alireza-v18", "/finance-v18", "/employee-v18", "/operations-v18", "/compliance-v18", "/voice-v18", "/notifications-v18", "/forms-v18"],
  mobin: ["/manager-v18", "/alireza-v18", "/finance-v18", "/employee-v18", "/operations-v18", "/compliance-v18", "/voice-v18", "/notifications-v18", "/forms-v18"],
  alireza: ["/alireza-v18", "/operations-v18", "/compliance-v18", "/notifications-v18", "/forms-v18"],
  zahra: ["/finance-v18", "/notifications-v18", "/forms-v18"],
  amir: ["/employee-v18", "/notifications-v18", "/forms-v18"],
  dariush: ["/employee-v18", "/notifications-v18", "/forms-v18"],
};

const protectedPages = ["/manager-v18", "/alireza-v18", "/finance-v18", "/employee-v18", "/operations-v18", "/compliance-v18", "/voice-v18", "/notifications-v18", "/forms-v18"];
const encoder = new TextEncoder();

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function tokenHash(token) {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))));
}

const sessions = new Map();
for (const userId of Object.keys(homes)) sessions.set(await tokenHash(`token-${userId}`), userId);

let dbReads = 0;
const env = {
  DB: {
    prepare(sql) {
      assert.match(sql, /auth_sessions/);
      return {
        bind(hash) {
          return {
            async first() {
              dbReads += 1;
              const person_id = sessions.get(hash);
              return person_id ? { person_id } : null;
            },
          };
        },
      };
    },
  },
  ASSETS: {
    async fetch(request) {
      const pathname = new URL(request.url).pathname;
      return new Response(`asset:${pathname}`, {
        status: 200,
        headers: { "content-type": pathname.endsWith(".html") ? "text/html; charset=utf-8" : "text/plain" },
      });
    },
  },
};

function request(path, userId) {
  return new Request(`https://cartable.example${path}`, {
    headers: userId ? { cookie: `parsacar_session=token-${userId}` } : {},
    redirect: "manual",
  });
}

let checks = 0;
function equal(actual, expected, label) {
  checks += 1;
  assert.equal(actual, expected, label);
}

const unauthenticatedRoot = await worker.fetch(request("/"), env, {});
equal(unauthenticatedRoot.status, 200, "unauthenticated root serves login");
equal(await unauthenticatedRoot.text(), "asset:/login-v18.html", "root uses clean login asset");
equal(unauthenticatedRoot.headers.get("cache-control"), "no-store, max-age=0", "login is never cached");

for (const page of protectedPages) {
  const response = await worker.fetch(request(page), env, {});
  equal(response.status, 302, `unauthenticated ${page} redirects`);
  equal(new URL(response.headers.get("location")).pathname, "/", `unauthenticated ${page} redirects to login`);
}

for (const [userId, home] of Object.entries(homes)) {
  const root = await worker.fetch(request("/?full=1", userId), env, {});
  equal(root.status, 302, `${userId} root redirects server-side`);
  equal(new URL(root.headers.get("location")).pathname, home, `${userId} root has correct home`);

  for (const page of protectedPages) {
    const response = await worker.fetch(request(page, userId), env, {});
    if (allowed[userId].includes(page)) {
      equal(response.status, 200, `${userId} may open ${page}`);
      equal(response.headers.get("cache-control"), "no-store, max-age=0", `${page} is never cached`);
      equal(response.headers.get("x-frame-options"), "DENY", `${page} has security headers`);
    } else {
      equal(response.status, 302, `${userId} is redirected from ${page}`);
      equal(new URL(response.headers.get("location")).pathname, home, `${userId} forbidden route returns to own home`);
    }
  }
}

const beforeStatic = dbReads;
const staticResponse = await worker.fetch(request("/manager-v18.js"), env, {});
equal(staticResponse.status, 200, "versioned static asset is served");
equal(dbReads, beforeStatic, "static assets do not query D1 sessions");

const oldDirectPage = await worker.fetch(request("/unknown-sensitive.html", "pejman"), env, {});
equal(oldDirectPage.status, 404, "unknown direct HTML is blocked");

const oldAlirezaAlias = await worker.fetch(request("/alireza-v16.html", "alireza"), env, {});
equal(oldAlirezaAlias.status, 200, "old Alireza route remains compatible");
equal(await oldAlirezaAlias.text(), "asset:/alireza-v18.html", "old route serves new versioned page");

const delegatedSession = await worker.fetch(request("/api/session", "pejman"), env, {});
equal(delegatedSession.status, 200, "validated legacy API is delegated through clean worker");
const delegatedBody = await delegatedSession.json();
equal(delegatedBody.user.id, "pejman", "delegated API preserves authenticated identity");
equal(delegatedSession.headers.get("cache-control"), "no-store, max-age=0", "API responses are never cached");
equal(delegatedSession.headers.get("x-content-type-options"), "nosniff", "delegated API receives security headers");

const delegatedUnauthenticated = await worker.fetch(request("/api/session"), env, {});
equal(delegatedUnauthenticated.status, 401, "delegated API keeps authentication enforcement");

console.log(`Release 18 routing checks passed: ${checks}`);
