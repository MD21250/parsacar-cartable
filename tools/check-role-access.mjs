import { emitKeypressEvents } from "node:readline";

const base = (process.env.PARSACAR_BASE_URL || "https://parsacar-cartable.pejmanaghmian.workers.dev").replace(/\/$/, "");

const tests = [
  { username: "alireza", home: "/alireza-v18", allowed: ["/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/finance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/employee/bootstrap"], forbiddenPages: ["/manager-v18.html", "/finance-v18.html", "/voice-v18.html", "/employee-v18.html"] },
  { username: "zahra", home: "/finance-v18", allowed: ["/api/finance/bootstrap", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/vehicles", "/api/tasks", "/api/reports", "/api/work-orders", "/api/voice-notes", "/api/pilot/metrics", "/api/employee/bootstrap"], forbiddenPages: ["/manager-v18.html", "/alireza-v18.html", "/operations-v18.html", "/compliance-v18.html", "/voice-v18.html", "/employee-v18.html"] },
  { username: "amir", home: "/employee-v18", allowed: ["/api/employee/bootstrap", "/api/tasks", "/api/reports", "/api/vehicles", "/api/work-orders", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/finance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/contacts", "/api/inventory"], forbiddenPages: ["/manager-v18.html", "/alireza-v18.html", "/operations-v18.html", "/compliance-v18.html", "/finance-v18.html", "/voice-v18.html"] },
  { username: "dariush", home: "/employee-v18", allowed: ["/api/employee/bootstrap", "/api/tasks", "/api/reports", "/api/vehicles", "/api/work-orders", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/finance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/contacts", "/api/inventory"], forbiddenPages: ["/manager-v18.html", "/alireza-v18.html", "/operations-v18.html", "/compliance-v18.html", "/finance-v18.html", "/voice-v18.html"] },
  { username: "abolfazl", home: "/employee-v18", allowed: ["/api/employee/bootstrap", "/api/tasks", "/api/reports", "/api/vehicles", "/api/work-orders", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/finance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/contacts", "/api/inventory"], forbiddenPages: ["/manager-v18.html", "/alireza-v18.html", "/operations-v18.html", "/compliance-v18.html", "/finance-v18.html", "/voice-v18.html"] },
  { username: "yousef", home: "/employee-v18", allowed: ["/api/employee/bootstrap", "/api/tasks", "/api/reports", "/api/vehicles", "/api/work-orders", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/finance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/contacts", "/api/inventory"], forbiddenPages: ["/manager-v18.html", "/alireza-v18.html", "/operations-v18.html", "/compliance-v18.html", "/finance-v18.html", "/voice-v18.html"] },
  { username: "moslem", home: "/technical-v19", forms: false, allowed: ["/api/technical/bootstrap", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: ["/api/employee/bootstrap", "/api/tasks", "/api/reports", "/api/vehicles", "/api/work-orders", "/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/finance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/contacts", "/api/inventory", "/api/forms/bootstrap"], forbiddenPages: ["/manager-v18.html", "/alireza-v18.html", "/employee-v18.html", "/operations-v18.html", "/compliance-v18.html", "/finance-v18.html", "/voice-v18.html", "/forms-v18.html"] },
  { username: "mobin", home: "/manager-v18", allowed: ["/api/finance/bootstrap", "/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/employee/bootstrap", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: [], forbiddenPages: [] },
  { username: "pejman", home: "/manager-v18", allowed: ["/api/finance/bootstrap", "/api/alireza/bootstrap", "/api/operations/bootstrap", "/api/compliance/bootstrap", "/api/voice-notes", "/api/pilot/metrics", "/api/employee/bootstrap", "/api/notifications", "/api/push/status", "/api/finance/questions/inbox"], forbidden: [], forbiddenPages: [] },
];

function readSecret(label) {
  return new Promise((resolveSecret, rejectSecret) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
      rejectSecret(new Error("A real interactive terminal is required."));
      return;
    }
    const characters = [];
    const wasRaw = Boolean(process.stdin.isRaw);
    const cleanup = () => {
      process.stdin.off("keypress", onKeypress);
      process.stdin.setRawMode(wasRaw);
      if (!wasRaw) process.stdin.pause();
    };
    const onKeypress = (text, key = {}) => {
      if (key.ctrl && key.name === "c") {
        process.stdout.write("\n");
        cleanup();
        rejectSecret(new Error("Check cancelled."));
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        process.stdout.write("\n");
        cleanup();
        resolveSecret(characters.join(""));
        return;
      }
      if (key.name === "backspace") {
        if (characters.length) {
          characters.pop();
          process.stdout.write("\b \b");
        }
        return;
      }
      if (key.ctrl || key.meta || !text) return;
      for (const character of text) {
        if (character >= " " && character !== "\u007f") {
          characters.push(character);
          process.stdout.write("*");
        }
      }
    };
    emitKeypressEvents(process.stdin);
    process.stdin.on("keypress", onKeypress);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdout.write(label);
  });
}

async function request(path, { method = "GET", cookie, body } = {}) {
  const headers = { accept: "application/json" };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) {
    headers["content-type"] = "application/json; charset=utf-8";
    headers.origin = base;
  }
  return fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
}

let failed = false;
let checksRun = 0;
function check(label, actual, expected) {
  checksRun += 1;
  if (actual === expected) {
    console.log(` OK   ${label} -> ${actual}`);
  } else {
    failed = true;
    console.error(` FAIL ${label} -> ${actual}; expected ${expected}`);
  }
}

console.log("============================================================");
console.log(" Parsacar Release 19 - SERVER-SIDE ROUTING + RBAC TEST");
console.log(` All ${tests.length} users are checked; one failure does not close the program.`);
console.log(" Passwords are hidden and are never saved.");
console.log("============================================================");

for (let index = 0; index < tests.length; index += 1) {
  const test = tests[index];
  console.log(`\n[${index + 1}/${tests.length}] ${test.username.toUpperCase()}`);
  try {
    const password = await readSecret(`Password for ${test.username}: `);
    const login = await request("/api/auth/login", { method: "POST", body: { username: test.username, password } });
    check(`login ${test.username}`, login.status, 200);
    if (login.status !== 200) {
      console.error(` Continuing with the next user after ${test.username} login failure.`);
      continue;
    }

    const setCookie = login.headers.get("set-cookie") || "";
    const cookie = setCookie.split(";", 1)[0];
    if (!cookie.startsWith("parsacar_session=")) {
      failed = true;
      console.error(` FAIL ${test.username} login cookie was not returned.`);
      continue;
    }

    const home = await request(test.home, { cookie });
    check(`${test.username} home ${test.home}`, home.status, 200);

    const notificationsPage = await request("/notifications-v18", { cookie });
    check(`${test.username} notifications page`, notificationsPage.status, 200);

    if (test.forms !== false) {
      const formsPage = await request("/forms-v18", { cookie });
      check(`${test.username} structured forms page`, formsPage.status, 200);
      const formsBootstrap = await request("/api/forms/bootstrap", { cookie });
      check(`${test.username} structured forms API`, formsBootstrap.status, 200);
    }

    const root = await request("/?full=1", { cookie });
    check(`${test.username} root redirect`, root.status, 302);
    check(`${test.username} role home`, new URL(root.headers.get("location"), base).pathname, test.home);

    for (const path of test.allowed) {
      const response = await request(path, { cookie });
      check(`${test.username} ${path}`, response.status, 200);
    }
    for (const path of test.forbidden) {
      const response = await request(path, { cookie });
      check(`${test.username} ${path}`, response.status, 403);
    }
    for (const path of test.forbiddenPages) {
      const response = await request(path, { cookie });
      check(`${test.username} page ${path}`, response.status, 302);
    }
    const logout = await request("/api/auth/logout", { method: "POST", cookie, body: {} });
    check(`logout ${test.username}`, logout.status, 200);
  } catch (error) {
    failed = true;
    console.error(` ERROR ${test.username}: ${error instanceof Error ? error.message : String(error)}`);
    console.error(" Continuing with the next user.");
  }
}

console.log(`\nChecks completed: ${checksRun}`);
if (failed) {
  console.error("ROLE ACCESS CHECK FAILED. Do not hand out accounts yet; send a screenshot of this window.");
  process.exitCode = 1;
} else {
  console.log(`ROLE ACCESS CHECK PASSED for all ${tests.length} active accounts.`);
  console.log("No operational vehicle, finance, task, report, or work-order records were created.");
}
