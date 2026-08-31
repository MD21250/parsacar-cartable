import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

import { activatePilotAccount, deactivatePilotAccounts, queryPilotRows } from "./pilot-account-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const origin = "https://parsacar-operations-pilot-uat-v1.pejmanaghmian.workers.dev";
const database = "parsacar-operations-pilot-uat-v1";
const config = path.join(root, "wrangler.pilot-uat.jsonc");
const organizationId = "parsacar-operations-pilot-uat";
const operationsId = "pilot-uat-operations";
const technicalId = "pilot-uat-technical";
const taskTitle = "بازبینی فنی UAT پایلوت عملیات";
const providerTitle = "کار بیرونی UAT پایلوت عملیات";
const vin = "TESTPLTREAL000001";
const widths = [360, 390, 423, 430];

function fail(message) { throw new Error(message); }
function assert(value, message) { if (!value) fail(message); }

async function login(browser, username, password, nextPassword, viewport = { width: 430, height: 920 }) {
  const context = await browser.newContext({ viewport, locale: "fa-IR", timezoneId: "Asia/Tehran" });
  const page = await context.newPage();
  await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
  assert(new URL(page.url()).origin === origin, "Login redirected outside the UAT origin");
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "ورود به میز کار" }).click();
  await page.waitForURL((url) => url.origin === origin && ["/change-password", "/operations-v18"].includes(url.pathname));
  if (new URL(page.url()).pathname === "/change-password") {
    if (!nextPassword) fail("First-login password change was required without an in-memory replacement");
    await page.locator('input[name="currentPassword"]').fill(password);
    await page.locator('input[name="nextPassword"]').fill(nextPassword);
    await page.locator('input[name="repeatPassword"]').fill(nextPassword);
    const changeButton = page.getByRole("button", { name: "ثبت رمز و ورود به عملیات" });
    await changeButton.waitFor({ state: "visible" });
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll("button")].find((entry) => entry.textContent?.includes("ثبت رمز و ورود به عملیات"));
      return button instanceof HTMLButtonElement && !button.disabled;
    });
    const changeResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/auth/password");
    await changeButton.click();
    const changeResponse = await changeResponsePromise;
    const changePayload = await changeResponse.json().catch(() => ({}));
    if (!changeResponse.ok()) fail(`Password change failed: ${changePayload?.error || changeResponse.status()}`);
    await page.waitForURL((url) => url.origin === origin && url.pathname === "/operations-v18", {
      waitUntil: "domcontentloaded", timeout: 15_000,
    }).catch(() => undefined);
    if (new URL(page.url()).pathname !== "/operations-v18") {
      await page.goto(`${origin}${changePayload?.landingPath || "/operations-v18"}`, { waitUntil: "domcontentloaded" });
    }
    if (new URL(page.url()).pathname !== "/operations-v18") fail("Password change gate remained active after a successful update");
  }
  await page.getByText("فضای کاری").waitFor();
  return { context, page };
}

async function api(page, pathname, init = {}) {
  return page.evaluate(async ({ pathname, init }) => {
    const response = await fetch(pathname, { credentials: "same-origin", cache: "no-store", ...init });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  }, { pathname, init });
}

function nav(page, label) {
  return page.locator(".capture-sidebar nav button").filter({ hasText: label }).first();
}

async function mobileAudit(page, pathname, width) {
  await page.setViewportSize({ width, height: 900 });
  const target = `${origin}${pathname}`;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await page.goto(target, { waitUntil: "domcontentloaded" });
      break;
    } catch (error) {
      const atTarget = new URL(page.url()).pathname === new URL(target).pathname;
      if (atTarget) {
        await page.waitForLoadState("domcontentloaded").catch(() => undefined);
        break;
      }
      if (!String(error).includes("ERR_ABORTED") || attempt === 3) throw error;
      await page.waitForTimeout(250);
    }
  }
  if (new URL(target).pathname === "/r1-g02-v1") {
    await page.locator('form[data-form="receipt"]').waitFor();
  } else {
    await page.getByText("فضای کاری").waitFor();
  }
  const result = await page.evaluate(() => {
    const rootWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    const nested = [...document.querySelectorAll("body *")].filter((element) => {
      const style = getComputedStyle(element);
      const visible = style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
      return visible && /(auto|scroll|overlay)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
    }).map((element) => `${element.tagName.toLowerCase()}.${element.className}`);
    const shortTargets = [...document.querySelectorAll("button,a,input:not([type=hidden]),select,textarea")].filter((element) => {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none"
        || Number(style.opacity) === 0 || element.getClientRects().length === 0) return false;
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && rect.height < 47.5;
    }).map((element) => `${element.tagName.toLowerCase()}:${(element.textContent || element.getAttribute("name") || "").trim().slice(0, 30)}`);
    return {
      horizontal: rootWidth > window.innerWidth + 1,
      nested,
      shortTargets,
      gregorianInputs: document.querySelectorAll('input[type="date"],input[type="datetime-local"]').length,
      timezoneMarker: document.body.innerText.includes("Asia/Tehran"),
    };
  });
  assert(!result.horizontal, `Horizontal scroll at ${width}px on ${pathname}`);
  assert(result.nested.length === 0, `Nested scroll at ${width}px on ${pathname}: ${result.nested.join(", ")}`);
  assert(result.shortTargets.length === 0, `Touch targets below 48px at ${width}px on ${pathname}: ${result.shortTargets.join(", ")}`);
  assert(result.gregorianInputs === 0, `Gregorian input remains at ${width}px on ${pathname}`);
  return result;
}

function dataCounts() {
  return queryPilotRows({ config, database, sql: `SELECT
    (SELECT COUNT(*) FROM vehicles) AS vehicles,
    (SELECT COUNT(*) FROM vehicle_asset_identities) AS identities,
    (SELECT COUNT(*) FROM vehicle_ownership_cycles) AS cycles,
    (SELECT COUNT(*) FROM p0_work_orders) AS work_orders,
    (SELECT COUNT(*) FROM p0_work_order_updates) AS work_updates,
    (SELECT COUNT(*) FROM p0_attachment_intents WHERE state='available') AS attachments,
    (SELECT COUNT(*) FROM p0_provider_work) AS provider_work,
    (SELECT COUNT(*) FROM r1_g02_inventory_lots) AS inventory_lots,
    (SELECT COUNT(*) FROM r1_g02_inventory_movement_effects) AS inventory_effects,
    (SELECT COUNT(*) FROM p0_audit_events) AS p0_audit_events,
    (SELECT COUNT(*) FROM r1_g02_audit_events) AS inventory_audit_events,
    (SELECT COUNT(*) FROM pragma_foreign_key_check) AS foreign_key_violations;` })[0];
}

function redeployUat() {
  const result = spawnSync(process.execPath, [path.join(root, "node_modules", "wrangler", "bin", "wrangler.js"),
    "deploy", "--config", config], { cwd: root, encoding: "utf8", maxBuffer: 30 * 1024 * 1024 });
  if (result.error || result.status !== 0) fail("UAT redeploy failed");
}

const playwrightPath = process.env.PILOT_PLAYWRIGHT_PATH
  || "/tmp/parsacar-pilot-playwright/node_modules/playwright/index.mjs";
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const result = {
  browserEngine: "Playwright Chromium",
  roleHandoff: false,
  statePreservedAfterRedeploy: false,
  duplicateVin: false,
  unauthorizedDenial: false,
  inventoryLifecycle: false,
  mobile: {},
  cleanup: null,
};
let browser;
let operations;
let technical;
let flowError;
let cleanupError;

try {
  const operationsAccount = activatePilotAccount({
    config, database, environment: "pilot-uat", organizationId,
    personId: operationsId, username: operationsId, fullName: "کاربر مصنوعی عملیات پایلوت",
    roleId: "ROLE-OPERATIONS",
  });
  const technicalAccount = activatePilotAccount({
    config, database, environment: "pilot-uat", organizationId,
    personId: technicalId, username: technicalId, fullName: "همکار مصنوعی فنی پایلوت",
    roleId: "ROLE-TECH-ASSIGNED",
  });
  const operationsPassword = `N${operationsAccount.password}x7!`;
  const technicalPassword = `N${technicalAccount.password}x7!`;
  browser = await chromium.launch({ headless: true });
  operations = await login(browser, operationsId, operationsAccount.password, operationsPassword, { width: 1440, height: 1000 });
  const operationsPage = operations.page;
  operationsPage.on("dialog", (dialog) => dialog.accept());

  await nav(operationsPage, "پذیرش خودرو").click();
  const intake = operationsPage.locator("form").filter({ has: operationsPage.locator('input[name="vin"]') });
  await intake.locator('input[name="name"]').fill("خودروی کاملاً مصنوعی UAT پایلوت");
  await intake.locator('input[name="vin"]').fill(vin);
  await intake.locator('input[name="plate"]').fill("۸۸ ایران ۸۸۸ ی ۸۸");
  await intake.locator('input[name="year"]').fill("۱۴۰۵");
  await intake.locator('input[name="color"]').fill("سفید آزمایشی");
  assert(await intake.evaluate((form) => form instanceof HTMLFormElement && form.checkValidity()),
    "Vehicle intake form failed browser validation");
  const intakeResponsePromise = operationsPage.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/p0/vehicles" && response.request().method() === "POST";
  });
  await intake.getByRole("button", { name: "ثبت و انتخاب خودرو" }).click();
  const intakeResponse = await intakeResponsePromise;
  const intakePayload = await intakeResponse.json().catch(() => ({}));
  if (!intakeResponse.ok()) fail(`Vehicle intake API failed: ${intakePayload?.error?.message || intakePayload?.error || intakeResponse.status()}`);
  await operationsPage.getByText("خودرو و چرخه آماده استفاده است").waitFor();
  const initialWorkspace = await api(operationsPage, "/api/p0/workspace");
  assert(initialWorkspace.status === 200 && initialWorkspace.body.vehicles.length === 1, "Vehicle intake did not persist");
  const vehicleKey = initialWorkspace.body.vehicles[0].vehicleKey;
  const cycleKey = initialWorkspace.body.vehicles[0].cycles[0].cycleKey;
  const existingTask = initialWorkspace.body.actionCenter.tasks.find((task) => task.title === taskTitle);
  const taskAlreadyExists = Boolean(existingTask);
  const providerAlreadyExists = initialWorkspace.body.actionCenter.blockedWork.some((work) => work.title === providerTitle);

  await nav(operationsPage, "پذیرش خودرو").click();
  const duplicateForm = operationsPage.locator("form").filter({ has: operationsPage.locator('input[name="vin"]') });
  await duplicateForm.locator('input[name="name"]').fill("نسخه تکراری نباید ساخته شود");
  await duplicateForm.locator('input[name="vin"]').fill(vin);
  await duplicateForm.locator('input[name="plate"]').fill("۸۸ ایران ۸۸۸ ی ۸۸");
  const duplicateButton = duplicateForm.getByRole("button", { name: "ثبت و انتخاب خودرو" });
  await operationsPage.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((entry) => entry.textContent?.includes("ثبت و انتخاب خودرو"));
    return button instanceof HTMLButtonElement && !button.disabled;
  });
  await duplicateButton.click();
  await operationsPage.getByText("پرونده یکپارچه خودرو").waitFor();
  result.duplicateVin = (await api(operationsPage, "/api/p0/workspace")).body.vehicles.length === 1;
  assert(result.duplicateVin, "Duplicate VIN created another vehicle");

  await nav(operationsPage, "دستورکارها").click();
  if (!taskAlreadyExists) {
    const taskForm = operationsPage.locator("form").filter({ has: operationsPage.locator('input[name="title"]') }).first();
    await taskForm.locator('input[name="title"]').fill(taskTitle);
    await taskForm.locator('textarea[name="description"]').fill("بازبینی فنی و ثبت نتیجه پایدار برای UAT");
    await taskForm.locator('select[name="assignee"]').selectOption(technicalId);
    await taskForm.getByRole("button", { name: "ایجاد و واگذاری" }).click();
    await operationsPage.getByText(taskTitle).waitFor();
  }

  technical = await login(browser, technicalId, technicalAccount.password, technicalPassword, { width: 390, height: 900 });
  const technicalPage = technical.page;
  const technicalWorkspace = await api(technicalPage, "/api/p0/workspace");
  const technicalTask = technicalWorkspace.body.actionCenter.tasks.find((task) => task.title === taskTitle);
  assert(technicalWorkspace.status === 200 && technicalTask, "Technical assignee cannot see the assigned task");
  if (technicalTask.status !== "تأیید شده" && technicalTask.status !== "منتظر بررسی") {
    await technicalPage.getByRole("button", { name: new RegExp(taskTitle) }).click();
    const technicalCard = technicalPage.locator(".task-card").filter({ hasText: taskTitle });
    await technicalCard.locator('textarea[name="result"]').fill("نتیجه بازبینی مصنوعی با موفقیت ثبت شد");
    await technicalCard.locator('input[name="evidence"]').setInputFiles({
      name: "uat-technical-evidence.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 UAT technical evidence"),
    });
    await technicalCard.getByRole("button", { name: "ثبت نتیجه و مدرک" }).click();
    await technicalPage.getByText("گزارش و مدرک کار ثبت شد").waitFor();
  }

  await operationsPage.reload({ waitUntil: "domcontentloaded" });
  await operationsPage.getByText("فضای کاری").waitFor();
  const operationsWorkspace = await api(operationsPage, "/api/p0/workspace");
  const operationsTask = operationsWorkspace.body.actionCenter.tasks.find((task) => task.title === taskTitle);
  if (operationsTask.status !== "تأیید شده") {
    await nav(operationsPage, "دستورکارها").click();
    const reviewCard = operationsPage.locator(".task-card").filter({ hasText: taskTitle });
    await reviewCard.getByRole("button", { name: "تأیید نتیجه" }).click();
    await operationsPage.getByText("نتیجه کار تأیید شد").waitFor();
  }

  if (!providerAlreadyExists) {
    await nav(operationsPage, "کار بیرونی").click();
    const providerForm = operationsPage.locator("form").filter({ has: operationsPage.locator('input[name="providerName"]') });
    await providerForm.locator('input[name="providerName"]').fill("ارائه‌دهنده کاملاً مصنوعی UAT");
    await providerForm.locator('input[name="title"]').fill(providerTitle);
    await providerForm.locator('textarea[name="description"]').fill("خدمت بیرونی مصنوعی برای اثبات چرخه عملیاتی");
    await providerForm.getByRole("button", { name: "ثبت کار بیرونی" }).click();
    await operationsPage.getByText("کارهای ارائه‌دهندگان").waitFor();
    await operationsPage.getByRole("button", { name: new RegExp(providerTitle) }).click();
    await operationsPage.getByRole("button", { name: "شروع کار" }).click();
    await operationsPage.locator('textarea[name="completionReport"]').fill("گزارش پایان کار مصنوعی ثبت و بازبینی شد");
    await operationsPage.getByRole("button", { name: "ثبت تکمیل کار" }).click();
    await operationsPage.getByText("کار بیرونی تکمیل و گزارش پایان کار ثبت شد").waitFor();
    await operationsPage.keyboard.press("Escape");
    await operationsPage.locator(".provider-dialog").waitFor({ state: "detached" });
  }

  const partsHref = await operationsPage.locator("a.parts-route").getAttribute("href");
  const partsUrl = new URL(partsHref || "", origin);
  assert(partsUrl.pathname === "/r1-g02-v1" && partsUrl.searchParams.get("vehicle") === vehicleKey
    && partsUrl.searchParams.get("cycle") === cycleKey, "Parts route lost vehicle or cycle context");
  await operationsPage.goto(partsUrl.toString(), { waitUntil: "domcontentloaded" });
  assert(new URL(operationsPage.url()).pathname === "/r1-g02-v1", "Parts route redirected away from the authorized context");
  const receipt = operationsPage.locator('form[data-form="receipt"]');
  await receipt.locator('input[name="itemName"]').fill("قطعه مصنوعی UAT");
  await receipt.locator('input[name="unit"]').fill("عدد");
  await receipt.locator('input[name="quantity"]').fill("2");
  await receipt.locator('input[name="sourceReference"]').fill("UAT-RECEIPT-001");
  await receipt.getByRole("button", { name: "بازبینی و ثبت دریافت" }).click();
  await operationsPage.getByText("UAT-RECEIPT-001").waitFor();
  const install = operationsPage.locator('form[data-form="install"]');
  await install.locator('select[name="lotId"]').selectOption({ index: 1 });
  await install.locator('input[name="quantity"]').fill("2");
  await install.locator('input[name="note"]').fill("نصب مصنوعی UAT");
  await install.locator('input[name="sourceReference"]').fill("UAT-INSTALL-001");
  await install.getByRole("button", { name: "بازبینی و ثبت نصب" }).click();
  await operationsPage.getByText("UAT-INSTALL-001").waitFor();
  const returned = operationsPage.locator('form[data-form="return"]');
  await returned.locator('select[name="installMovementId"]').selectOption({ index: 1 });
  await returned.locator('input[name="quantity"]').fill("1");
  await returned.locator('input[name="note"]').fill("برگشت مصنوعی UAT");
  await returned.locator('input[name="sourceReference"]').fill("UAT-RETURN-001");
  await returned.getByRole("button", { name: "بازبینی و ثبت برگشت" }).click();
  await operationsPage.getByText("UAT-RETURN-001").waitFor();
  result.inventoryLifecycle = true;

  const forbiddenPaths = ["/api/r1/g01/role", "/api/r1/g03/role", "/api/r1/g04/role", "/api/r1/g05/role",
    "/api/finance/transactions", "/api/banks", "/api/sepidar/export", "/api/users", "/api/roles", "/api/settings"];
  for (const pathname of forbiddenPaths) {
    const denial = await api(operationsPage, pathname);
    assert(denial.status === 403, `${pathname} did not return 403`);
  }
  result.unauthorizedDenial = true;

  await operationsPage.goto(`${origin}/operations-v18?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}&view=dossier`, { waitUntil: "domcontentloaded" });
  await operationsPage.getByText("فضای کاری").waitFor();
  await operationsPage.getByRole("button", { name: new RegExp(providerTitle) }).click();
  const dialogBox = await operationsPage.locator(".provider-dialog").boundingBox();
  const dialogViewport = operationsPage.viewportSize();
  assert(dialogBox && dialogViewport && dialogBox.x >= 0 && dialogBox.y >= 0
    && dialogBox.x + dialogBox.width <= dialogViewport.width + 0.5
    && dialogBox.y + dialogBox.height <= dialogViewport.height + 0.5,
  "Provider sheet escapes the mobile viewport");
  await operationsPage.keyboard.press("Escape");
  await operationsPage.locator(".provider-dialog").waitFor({ state: "detached" });

  for (const width of widths) {
    await mobileAudit(operationsPage, `/operations-v18?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}&view=dossier`, width);
    await mobileAudit(operationsPage, `/r1-g02-v1?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}`, width);
    result.mobile[width] = "PASS";
  }

  const beforeRedeploy = dataCounts();
  assert(beforeRedeploy.vehicles === 1 && beforeRedeploy.cycles === 1 && beforeRedeploy.work_orders === 1
    && beforeRedeploy.attachments >= 1 && beforeRedeploy.provider_work === 1
    && beforeRedeploy.inventory_lots === 1 && beforeRedeploy.inventory_effects === 3
    && beforeRedeploy.foreign_key_violations === 0, "UAT data counts are incomplete before redeploy");
  await operations.context.close(); operations = null;
  await technical.context.close(); technical = null;
  redeployUat();
  const afterRedeploy = dataCounts();
  assert(JSON.stringify(beforeRedeploy) === JSON.stringify(afterRedeploy), "D1 row counts changed across Worker redeploy");

  operations = await login(browser, operationsId, operationsPassword, null, { width: 390, height: 900 });
  const reloadedWorkspace = await api(operations.page, "/api/p0/workspace");
  assert(reloadedWorkspace.status === 200 && reloadedWorkspace.body.vehicles[0].vehicleKey === vehicleKey,
    "Vehicle context was not preserved after redeploy and re-login");
  const reloadedDossier = await api(operations.page,
    `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}`);
  assert(reloadedDossier.status === 200 && reloadedDossier.body.tasks[0].status === "تأیید شده"
    && reloadedDossier.body.providerWork[0].status === "انجام شده" && reloadedDossier.body.attachments.length >= 1,
    "Vehicle dossier records were not preserved after redeploy");
  result.statePreservedAfterRedeploy = true;
  result.roleHandoff = true;
  result.counts = afterRedeploy;
} catch (error) {
  flowError = error;
} finally {
  if (operations?.context) await operations.context.close().catch(() => undefined);
  if (technical?.context) await technical.context.close().catch(() => undefined);
  if (browser) await browser.close().catch(() => undefined);
  try {
    result.cleanup = deactivatePilotAccounts({
      config, database, organizationId, personIds: [operationsId, technicalId],
    });
  } catch (error) {
    cleanupError = error;
  }
}

if (flowError) throw flowError;
if (cleanupError) throw cleanupError;
assert(result.cleanup && Number(result.cleanup.active_accounts) === 0 && Number(result.cleanup.active_sessions) === 0
  && Number(result.cleanup.active_memberships) === 0 && Number(result.cleanup.foreign_key_violations) === 0,
"UAT credential cleanup did not reach zero");
process.stdout.write(JSON.stringify(result));
