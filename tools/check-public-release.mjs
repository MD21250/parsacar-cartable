const base = (process.env.PARSACAR_BASE_URL || "https://parsacar-cartable.pejmanaghmian.workers.dev").replace(/\/$/, "");
let checks = 0;
let failed = false;

function check(label, condition, detail = "") {
  checks += 1;
  if (condition) console.log(` OK   ${label}`);
  else {
    failed = true;
    console.error(` FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function get(path) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      return await fetch(base + path, {
        redirect: "manual",
        cache: "no-store",
        headers: { accept: "text/html,*/*" },
        signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      lastError = error;
      if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  throw lastError;
}

console.log("============================================================");
console.log(" Parsacar Release 18.2 - PUBLIC SHELL CHECK");
console.log(` ${base}`);
console.log("============================================================");

try {
  const root = await get("/");
  const rootBody = await root.text();
  check("unauthenticated root returns login", root.status === 200, `status ${root.status}`);
  check("clean Release 18 login is active", rootBody.includes("/login-v18.js"));
  check("HTML cache is disabled", /no-store/i.test(root.headers.get("cache-control") || ""), root.headers.get("cache-control") || "missing header");
  check("content security policy is active", /script-src 'self'/.test(root.headers.get("content-security-policy") || ""));

  for (const path of ["/manager-v18", "/alireza-v18", "/finance-v18", "/employee-v18", "/operations-v18", "/compliance-v18", "/voice-v18", "/notifications-v18", "/forms-v18", "/alireza-v16.html"]) {
    const response = await get(path);
    check(`unauthenticated ${path} is protected`, response.status === 302, `status ${response.status}`);
    check(`${path} redirects to login`, new URL(response.headers.get("location"), base).pathname === "/", response.headers.get("location") || "missing location");
  }

  const script = await get("/manager-v18.js");
  const scriptBody = await script.text();
  check("versioned manager script is published", script.status === 200 && scriptBody.includes("/manager-v18"), `status ${script.status}`);

  const shared = await get("/app-v18.css");
  const sharedBody = await shared.text();
  check("shared hidden-state fix is published", shared.status === 200 && sharedBody.includes("[hidden]{display:none!important}"), `status ${shared.status}`);

  const missing = await get("/not-a-real-sensitive-page.html");
  check("unknown direct HTML is blocked", missing.status === 404, `status ${missing.status}`);
} catch (error) {
  failed = true;
  console.error(` ERROR ${error instanceof Error ? error.message : String(error)}`);
}

console.log(`\nChecks completed: ${checks}`);
if (failed) {
  console.error("PUBLIC RELEASE CHECK FAILED. Do not hand out accounts.");
  process.exitCode = 1;
} else {
  console.log("PUBLIC RELEASE CHECK PASSED.");
}
