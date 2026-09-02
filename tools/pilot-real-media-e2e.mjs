#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { access, chmod, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://parsacar-operations-pilot-real-v1.pejmanaghmian.workers.dev";
const INTAKE_URL = `${ORIGIN}/operations-v18?view=vehicles`;
const WORKER_NAME = "parsacar-operations-pilot-real-v1";
const D1_ID = "7f843a3d-9fe3-4c4e-9038-ee599476c468";
const R2_BUCKET = "parsacar-operations-pilot-real-v1-files";
const WRANGLER_CONFIG = path.join(ROOT, "wrangler.pilot-real.jsonc");
const WRANGLER_VERSION = "4.126.0";
const PLAYWRIGHT_PATH = process.env.PILOT_PLAYWRIGHT_PATH
  || "/home/parsacar/.cache/parsacar-p0-browser-runtime/pw/node_modules/playwright/index.mjs";
const CHROME_PATH = process.env.PILOT_CHROME_PATH
  || "/home/parsacar/.cache/parsacar-p0-browser-runtime/chrome/opt/google/chrome/chrome";
const ACTIVE_RUN_PATH = path.join(os.tmpdir(), "parsacar-pilot-real-media-e2e-active.json");
const NETWORK_STOP_MESSAGE = "ارسال یا دریافت فایل در تلاش اول ناموفق بود؛ لطفاً IP را تغییر دهید و پس از انجام اعلام کنید تا همان عملیات را دوباره ادامه بدهم.";
const IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
const TOTAL_MEDIA_MAX_BYTES = 250 * 1024 * 1024;
const VIDEO_MAX_DURATION_SECONDS = 90;
const FULL_VIDEO_BYTES = Math.floor(39.5 * 1024 * 1024);
const NETWORK_ERROR = /fetch failed|timed? ?out|timeout|econnreset|econnrefused|enetwork|socket hang up|connection reset|net::err_(?:connection|timed_out|name_not_resolved|internet_disconnected|network_changed)/i;
const PHOTO_SLOTS = ["نمای جلو", "نمای پشت", "سمت راننده", "سمت شاگرد", "داخل موتور"];

class NetworkTransferError extends Error {}

function fail(message) {
  throw new Error(message);
}

function assert(value, message) {
  if (!value) fail(message);
}

function safeErrorText(error) {
  let value = error instanceof Error ? error.stack || error.message : String(error);
  for (const name of ["PILOT_REAL_USERNAME", "PILOT_REAL_PASSWORD"]) {
    const secret = process.env[name];
    if (secret) value = value.split(secret).join("[REDACTED]");
  }
  return value.replace(/\b(?:authorization|cookie|set-cookie|token)\b[^\r\n]*/gi, "[REDACTED]");
}

function safeRunId(value) {
  const normalized = String(value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 72);
  if (!normalized) fail("PILOT_MEDIA_E2E_RUN_ID is invalid");
  return normalized;
}

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function stableId(prefix, seed) {
  return `${prefix}-${sha256(seed).slice(0, 32)}`;
}

async function fileSha256(filePath) {
  return sha256(await readFile(filePath));
}

function parseMp4Duration(buffer) {
  for (let index = 4; index + 40 <= buffer.length; index += 1) {
    if (buffer.toString("ascii", index, index + 4) !== "mvhd") continue;
    const version = buffer[index + 4];
    const scaleOffset = version === 1 ? index + 24 : index + 16;
    const durationOffset = version === 1 ? index + 28 : index + 20;
    const timeScale = buffer.readUInt32BE(scaleOffset);
    const duration = version === 1
      ? Number(buffer.readBigUInt64BE(durationOffset))
      : buffer.readUInt32BE(durationOffset);
    return timeScale > 0 && duration > 0 ? duration / timeScale : null;
  }
  return null;
}

function patchMp4DurationAndSize(buffer, durationSeconds, targetBytes) {
  let patched = false;
  for (let index = 4; index + 40 <= buffer.length; index += 1) {
    if (buffer.toString("ascii", index, index + 4) !== "mvhd") continue;
    const version = buffer[index + 4];
    const scaleOffset = version === 1 ? index + 24 : index + 16;
    const durationOffset = version === 1 ? index + 28 : index + 20;
    const timeScale = buffer.readUInt32BE(scaleOffset);
    assert(timeScale > 0, "Generated MP4 has an invalid movie timescale");
    const duration = Math.round(durationSeconds * timeScale);
    if (version === 1) buffer.writeBigUInt64BE(BigInt(duration), durationOffset);
    else buffer.writeUInt32BE(duration, durationOffset);
    patched = true;
    break;
  }
  assert(patched, "Generated MP4 does not contain an mvhd box");
  if (targetBytes == null) return buffer;
  assert(buffer.length + 8 <= targetBytes, "Generated MP4 is already larger than the target fixture size");
  const result = Buffer.alloc(targetBytes);
  buffer.copy(result);
  const freeBytes = targetBytes - buffer.length;
  result.writeUInt32BE(freeBytes, buffer.length);
  result.write("free", buffer.length + 4, "ascii");
  return result;
}

async function importPlaywright() {
  await access(PLAYWRIGHT_PATH);
  await access(CHROME_PATH);
  return import(pathToFileURL(PLAYWRIGHT_PATH).href);
}

async function launchBrowser(chromium) {
  return chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: ["--no-sandbox"],
  });
}

async function generatePhoto(page, filePath, seed) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.setContent("<canvas width=1600 height=1000></canvas>");
  await page.evaluate((photoSeed) => {
    const canvas = document.querySelector("canvas");
    const gl = canvas.getContext("webgl");
    if (!gl) throw new Error("WebGL is unavailable for synthetic photo generation");
    const shader = (type, source) => {
      const value = gl.createShader(type);
      gl.shaderSource(value, source);
      gl.compileShader(value);
      if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) throw new Error("Synthetic photo shader did not compile");
      return value;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float;uniform float s;
      float r(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+s)*43758.5453);}
      void main(){vec2 p=gl_FragCoord.xy;gl_FragColor=vec4(r(p),r(p+17.0),r(p+41.0),1.);}`));
    gl.linkProgram(program);
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(gl.getUniformLocation(program, "s"), photoSeed);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }, seed);
  await page.screenshot({ path: filePath, type: "jpeg", quality: 91 });
  const bytes = await readFile(filePath);
  assert(bytes.length > 0 && bytes.length <= IMAGE_MAX_BYTES, "Generated photo is outside the 15 MiB intake limit");
  assert(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff, "Generated photo is not a JPEG");
}

async function generateVideo(page, rawPath, filePath, durationSeconds, targetBytes) {
  assert(await page.evaluate(() => MediaRecorder.isTypeSupported("video/mp4;codecs=avc1")),
    "Chrome cannot encode the required synthetic MP4 fixture");
  const downloadPromise = page.waitForEvent("download");
  await page.evaluate(async (seconds) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    document.body.replaceChildren(canvas);
    const gl = canvas.getContext("webgl");
    if (!gl) throw new Error("WebGL is unavailable for synthetic video generation");
    const shader = (type, source) => {
      const value = gl.createShader(type);
      gl.shaderSource(value, source);
      gl.compileShader(value);
      if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) throw new Error("Synthetic video shader did not compile");
      return value;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float;uniform float t;
      float r(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+t)*43758.5453);}
      void main(){vec2 p=gl_FragCoord.xy;gl_FragColor=vec4(r(p),r(p+17.0),r(p+41.0),1.);}`));
    gl.linkProgram(program);
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const time = gl.getUniformLocation(program, "t");
    let frame = 0;
    const draw = () => {
      gl.uniform1f(time, frame += 1);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    draw();
    const timer = window.setInterval(draw, 33);
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/mp4;codecs=avc1",
      videoBitsPerSecond: 10_000_000,
    });
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = () => reject(new Error("Synthetic MP4 recording failed"));
    });
    recorder.start(1_000);
    await new Promise((resolve) => window.setTimeout(resolve, seconds * 1_000));
    recorder.stop();
    await stopped;
    window.clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    const href = URL.createObjectURL(new Blob(chunks, { type: "video/mp4" }));
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "synthetic-intake.mp4";
    anchor.click();
  }, durationSeconds);
  const download = await downloadPromise;
  await download.saveAs(rawPath);
  const encoded = await readFile(rawPath);
  assert(encoded.length > 0 && encoded.length < (targetBytes || VIDEO_MAX_BYTES), "Generated MP4 size is invalid");
  const result = patchMp4DurationAndSize(encoded, durationSeconds, targetBytes);
  await writeFile(filePath, result, { mode: 0o600 });
  assert(result.length <= VIDEO_MAX_BYTES, "Generated MP4 exceeds the 50 MiB intake limit");
  assert(parseMp4Duration(result) === durationSeconds, "Generated MP4 duration metadata is invalid");
}

async function verifyVideoInChrome(page, filePath, expectedDuration) {
  await page.setContent('<input id="fixture" type="file"><video muted playsinline preload="metadata"></video>');
  await page.locator("#fixture").setInputFiles(filePath);
  const metadata = await page.evaluate(async () => {
    const file = document.querySelector("input").files[0];
    const video = document.querySelector("video");
    const href = URL.createObjectURL(file);
    try {
      const loaded = new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error("Synthetic MP4 is not decodable"));
      });
      video.src = href;
      await loaded;
      return { duration: video.duration, width: video.videoWidth, height: video.videoHeight };
    } finally {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(href);
    }
  });
  assert(Number.isFinite(metadata.duration) && Math.abs(metadata.duration - expectedDuration) < 1.5,
    `Synthetic MP4 decoded duration ${metadata.duration} does not match ${expectedDuration}`);
  assert(metadata.width > 0 && metadata.height > 0, "Synthetic MP4 has no decodable video frame");
  return metadata;
}

async function loadJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function writePrivateJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await chmod(filePath, 0o600);
}

async function existingActiveManifest() {
  try {
    const pointer = await loadJson(ACTIVE_RUN_PATH);
    return loadJson(pointer.manifestPath);
  } catch {
    return null;
  }
}

async function ensureFixtures(chromium, { smoke = false, isolated = false } = {}) {
  const existing = isolated ? null : await existingActiveManifest();
  if (existing && existing.mode === (smoke ? "smoke" : "full")) {
    for (const file of [...existing.photos, existing.video]) {
      assert(await fileSha256(file.path) === file.sha256, `Preserved fixture changed: ${path.basename(file.path)}`);
    }
    return existing;
  }
  const requestedRun = process.env.PILOT_MEDIA_E2E_RUN_ID
    || `${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${randomUUID().slice(0, 8)}`;
  const runId = safeRunId(requestedRun);
  const directory = isolated
    ? path.join(os.tmpdir(), `parsacar-pilot-media-e2e-self-${runId}`)
    : path.join(os.tmpdir(), `parsacar-pilot-media-e2e-${runId}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const browser = await launchBrowser(chromium);
  const page = await browser.newPage();
  try {
    const photos = [];
    for (let index = 0; index < PHOTO_SLOTS.length; index += 1) {
      const photoPath = path.join(directory, `photo-${index + 1}.jpg`);
      await generatePhoto(page, photoPath, 100 + index * 37);
      const info = await stat(photoPath);
      photos.push({ path: photoPath, sizeBytes: info.size, sha256: await fileSha256(photoPath), slot: PHOTO_SLOTS[index] });
    }
    const durationSeconds = smoke ? 2 : 20;
    const targetBytes = smoke ? 5 * 1024 * 1024 : FULL_VIDEO_BYTES;
    const rawPath = path.join(directory, "video-raw.mp4");
    const videoPath = path.join(directory, "video-intake.mp4");
    await generateVideo(page, rawPath, videoPath, durationSeconds, targetBytes);
    const decoded = await verifyVideoInChrome(page, videoPath, durationSeconds);
    const videoInfo = await stat(videoPath);
    const manifest = {
      version: 1,
      mode: smoke ? "smoke" : "full",
      runId,
      runTag: `PILOT-MEDIA-E2E-${runId}`,
      directory,
      manifestPath: path.join(directory, "manifest.json"),
      cleanupPath: path.join(directory, "cleanup.json"),
      photos,
      video: {
        path: videoPath,
        sizeBytes: videoInfo.size,
        sha256: await fileSha256(videoPath),
        durationSeconds,
        width: decoded.width,
        height: decoded.height,
      },
      createdAt: new Date().toISOString(),
    };
    await writePrivateJson(manifest.manifestPath, manifest);
    if (!isolated) await writePrivateJson(ACTIVE_RUN_PATH, { manifestPath: manifest.manifestPath });
    return manifest;
  } finally {
    await browser.close();
  }
}

async function validateRepositoryTarget() {
  const config = await readFile(WRANGLER_CONFIG, "utf8");
  assert(config.includes(`"name": "${WORKER_NAME}"`), "Pilot Wrangler config targets a different Worker");
  assert(config.includes('"PILOT_SCHEMA_VERSION": "pilot-operations-v2"'), "Pilot schema marker is missing");
  assert(INTAKE_URL === `${ORIGIN}/operations-v18?view=vehicles`, "Pilot route guard failed");
}

function credentials() {
  const username = process.env.PILOT_REAL_USERNAME;
  const password = process.env.PILOT_REAL_PASSWORD;
  assert(typeof username === "string" && username.length > 0, "PILOT_REAL_USERNAME is not set");
  assert(typeof password === "string" && password.length > 0, "PILOT_REAL_PASSWORD is not set");
  return { username, password };
}

async function login(page, username, password) {
  const response = await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  assert(response && response.status() < 500, "Pilot login page did not load");
  assert(new URL(page.url()).origin === ORIGIN, "Login left the exact Pilot origin");
  if (new URL(page.url()).pathname !== "/operations-v18") {
    await page.locator('input[name="username"]').fill(username);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "ورود به میز کار" }).click();
    await page.waitForURL((url) => url.origin === ORIGIN
      && ["/operations-v18", "/change-password"].includes(url.pathname), { timeout: 30_000 });
    if (new URL(page.url()).pathname === "/change-password") {
      fail("Pilot credential requires a password change; the E2E test will not mutate credentials");
    }
  }
  await page.goto(INTAKE_URL, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.getByRole("heading", { name: "پذیرش خودروی جدید" }).waitFor({ timeout: 30_000 });
  const workspace = await page.evaluate(async () => {
    const response = await fetch("/api/p0/workspace", { credentials: "same-origin", cache: "no-store" });
    return { status: response.status, body: await response.json().catch(() => null) };
  });
  assert(workspace.status === 200 && workspace.body?.role?.id === "ROLE-OPERATIONS",
    "Authenticated Pilot account is not ROLE-OPERATIONS");
  assert(workspace.body?.permissions?.intake === true, "Authenticated Pilot account cannot create an intake");
  return workspace.body;
}

async function fillCoreIntake(page, { vin, serial, middle, iranCode }) {
  const form = page.locator("form.intake-create-form");
  await form.locator('select[name="vehicleType"]').selectOption("nissan_pickup");
  await form.locator('input[name="vin"]').fill(vin);
  await form.locator('input[name="year"]').fill("1405");
  await form.locator('input[name="plateSerial"]').fill(serial);
  await form.locator('select[name="plateLetter"]').selectOption("ب");
  await form.locator('input[name="plateMiddle"]').fill(middle);
  await form.locator('input[name="plateIranCode"]').fill(iranCode);
  await form.locator('select[name="color"]').selectOption("white");
  return form;
}

async function chooseRequiredSelections(page) {
  await page.locator("button.collapsible-heading").filter({ hasText: "مدارک دریافتی" }).first().click();
  const insurance = page.locator("article.checklist-row").filter({ hasText: "بیمه‌نامه" });
  await insurance.locator('input[type="checkbox"]').check();
  await insurance.locator('input[name="insuranceExpiresOnEditor"]').fill("۱۴۰۶/۱۲/۲۹");
  await page.locator("button.collapsible-heading").filter({ hasText: "اقلام همراه خودرو" }).first().click();
  const none = page.locator("article.checklist-row").filter({ hasText: "هیچ اقلامی دریافت نشد" });
  await none.locator('input[type="checkbox"]').check();
}

async function ensureMediaBranch(page, group = "photos") {
  const mediaHeading = page.locator("button.collapsible-heading").filter({ hasText: "عکس و فیلم پذیرش" }).first();
  if (await mediaHeading.getAttribute("aria-expanded") !== "true") await mediaHeading.click();
  const branch = page.locator("button.collapsible-heading.nested").filter({ hasText: group === "photos" ? "تصاویر" : "فیلم پذیرش" }).first();
  if (await branch.getAttribute("aria-expanded") !== "true") await branch.click();
  if (group === "photos") {
    const exterior = page.locator("button.collapsible-heading.media-level").filter({ hasText: "بیرون خودرو" }).first();
    if (await exterior.getAttribute("aria-expanded") !== "true") await exterior.click();
  }
}

async function chooseSlotFile(page, label, filePath, kind = "image") {
  await ensureMediaBranch(page, kind === "image" ? "photos" : "video");
  const section = page.locator("article.intake-media-section").filter({ hasText: label }).first();
  const heading = section.locator("button.intake-media-heading");
  if (await heading.getAttribute("aria-expanded") !== "true") await heading.click();
  const input = section.locator('input[type="file"]:not([capture])');
  assert(await input.getAttribute("multiple") == null, `${label} file input incorrectly allows multiple files`);
  await input.setInputFiles(filePath);
}

async function waitForDraftSaved(page) {
  await page.locator(".draft-status").filter({ hasText: "ذخیره شد" }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
}

async function draftRefreshExercise(page, manifest) {
  const vin = `UATDR${manifest.runId.replace(/[^A-Z0-9]/gi, "").toUpperCase()}12345678901234567`.slice(0, 17).replace(/[IOQ]/g, "X");
  await fillCoreIntake(page, { vin, serial: "31", middle: "731", iranCode: "81" });
  await chooseRequiredSelections(page);
  await chooseSlotFile(page, "نمای جلو", manifest.photos[0].path);
  await page.locator("article.intake-media-section").filter({ hasText: "نمای جلو" })
    .locator("button.intake-media-heading").filter({ hasText: /آپلود شد|تأیید شد/ }).waitFor({ timeout: 180_000 });
  await waitForDraftSaved(page);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.getByText("پذیرش ناتمام پیدا شد").waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "ادامه پذیرش ناتمام" }).click();
  await page.waitForFunction((expected) => document.querySelector('input[name="vin"]')?.value === expected, vin);
  assert((await page.locator("button.collapsible-heading").filter({ hasText: "عکس و فیلم پذیرش" }).first().innerText()).includes("۱"),
    "Draft refresh did not preserve the selected photo");
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.getByText("پذیرش ناتمام پیدا شد").waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "حذف پیش‌نویس" }).click();
  await page.getByText("پذیرش ناتمام پیدا شد").waitFor({ state: "detached", timeout: 60_000 });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.getByRole("heading", { name: "پذیرش خودروی جدید" }).waitFor();
  assert(await page.locator('input[name="vin"]').inputValue() === "", "Discarded draft still repopulates VIN");
  return { restored: true, stagedPhotoDiscarded: true };
}

function installStageProbe(page) {
  const state = {
    inFlight: 0, peak: 0, requests: 0, responses: 0, failures: [], responseStatuses: [], stagedRequests: [],
  };
  const isStage = (request) => request.method() === "PUT"
    && new URL(request.url()).origin === ORIGIN
    && new URL(request.url()).pathname === "/api/p0/operation-files/stage";
  page.on("request", (request) => {
    if (!isStage(request)) return;
    state.requests += 1;
    state.inFlight += 1;
    state.peak = Math.max(state.peak, state.inFlight);
    const headers = request.headers();
    state.stagedRequests.push({
      submissionKey: headers["x-p0-submission-key"] || "",
      uploadKey: headers["x-p0-upload-key"] || "",
      parentUploadKey: headers["x-p0-parent-upload-key"] || "",
      derivativeKind: headers["x-p0-derivative-kind"] || "",
    });
  });
  page.on("requestfinished", (request) => { if (isStage(request)) state.inFlight = Math.max(0, state.inFlight - 1); });
  page.on("requestfailed", (request) => {
    if (!isStage(request)) return;
    state.inFlight = Math.max(0, state.inFlight - 1);
    state.failures.push(request.failure()?.errorText || "upload request failed");
  });
  page.on("response", (response) => {
    const request = response.request();
    if (!isStage(request)) return;
    state.responses += 1;
    state.responseStatuses.push(response.status());
  });
  return state;
}

async function discardUnlinkedStageUploads(page, stagedRequests) {
  const originals = [...new Map(stagedRequests
    .filter((request) => !request.derivativeKind && request.submissionKey && request.uploadKey)
    .map((request) => [`${request.submissionKey}:${request.uploadKey}`, request])).values()];
  const discarded = [];
  for (const request of originals) {
    const result = await page.evaluate(async ({ submissionKey, uploadKey }) => {
      const response = await fetch("/api/p0/operation-files/stage/discard", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `pilot-e2e-discard-${uploadKey}`,
        },
        body: JSON.stringify({ submissionKey, uploadKey, reason: "پاک‌سازی فایل مصنوعی تست خودکار پایلوت" }),
      });
      return { ok: response.ok, status: response.status };
    }, request);
    assert(result.ok, `Cleanup of an unlinked staged test file failed with HTTP ${result.status}`);
    discarded.push(request.uploadKey);
  }
  return discarded.length;
}

async function applyUploadThrottle(context, page) {
  const session = await context.newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 70,
    downloadThroughput: 16 * 1024 * 1024,
    uploadThroughput: 1024 * 1024,
    connectionType: "wifi",
  });
  return session;
}

async function observedProgress(page) {
  const handle = await page.waitForFunction(() => {
    for (const card of document.querySelectorAll(".measured-upload")) {
      const progress = Number(card.querySelector("progress")?.value || 0);
      const text = card.textContent || "";
      if (progress > 0 && progress < 100 && /از/.test(text) && /٪/.test(text)
        && /بر ثانیه/.test(text) && /(باقی‌مانده|در حال محاسبه زمان)/.test(text)) {
        return { progress, text };
      }
    }
    return null;
  }, null, { timeout: 120_000 });
  return handle.jsonValue();
}

async function assertResponsive(page, width, height) {
  await page.setViewportSize({ width, height });
  const result = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    frameworkOverlay: Boolean(document.querySelector("nextjs-portal, vite-error-overlay")),
  }));
  assert(result.scrollWidth <= result.innerWidth + 1, `Horizontal overflow at ${width}x${height}`);
  assert(!result.frameworkOverlay, `Framework error overlay at ${width}x${height}`);
  return result;
}

function uniqueIdentity(manifest) {
  const digits = createHash("sha256").update(manifest.runId).digest("hex").replace(/\D/g, "").padEnd(14, "7");
  const vin = `UAT${digits}ABCDEFGHJKLMNPRSTUVWXYZ`.slice(0, 17).replace(/[IOQ]/g, "X");
  return {
    vin,
    serial: digits.slice(0, 2).padStart(2, "7"),
    middle: digits.slice(2, 5).padStart(3, "7"),
    iranCode: digits.slice(5, 7).padStart(2, "7"),
  };
}

async function runIntakeFlow(context, page, manifest, probe, onCaptured) {
  const identity = uniqueIdentity(manifest);
  const workspace = await page.evaluate(async () => {
    const response = await fetch("/api/p0/workspace", { credentials: "same-origin", cache: "no-store" });
    return response.json();
  });
  const plateText = `${identity.serial} ب ${identity.middle} ایران ${identity.iranCode}`;
  assert(!workspace.vehicles.some((vehicle) => String(vehicle.vin || "") === identity.vin), "Synthetic VIN already exists in active Pilot inventory");
  assert(!workspace.vehicles.some((vehicle) => String(vehicle.plate || "").replace(/\s+/g, "") === plateText.replace(/\s+/g, "")),
    "Synthetic plate already exists in active Pilot inventory");
  await fillCoreIntake(page, identity);
  await chooseRequiredSelections(page);

  const throttle = await applyUploadThrottle(context, page);
  probe.inFlight = 0;
  probe.peak = 0;
  probe.requests = 0;
  probe.responses = 0;
  probe.failures.length = 0;
  probe.responseStatuses.length = 0;
  probe.stagedRequests.length = 0;

  for (let index = 0; index < PHOTO_SLOTS.length; index += 1) {
    await chooseSlotFile(page, PHOTO_SLOTS[index], manifest.photos[index].path);
  }
  const queuedObserved = await page.locator("button.intake-media-heading").filter({ hasText: "در صف ارسال" }).count() > 0;
  await chooseSlotFile(page, "فیلم پذیرش", manifest.video.path, "video");
  const progressPromise = observedProgress(page);
  await page.waitForFunction(() => [...document.querySelectorAll(".measured-upload progress")]
    .some((item) => Number(item.value) > 0 && Number(item.value) < 100), null, { timeout: 120_000 });

  const secondPage = await context.newPage();
  const navigationStarted = performance.now();
  const navigationResponse = await secondPage.goto(`${ORIGIN}/operations-v18?view=actions`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await secondPage.getByRole("heading", { name: /مرکز اقدام/ }).waitFor({ timeout: 30_000 });
  const navigationMs = Math.round(performance.now() - navigationStarted);
  assert(navigationResponse?.status() === 200, "Action Center did not return HTTP 200 during upload");
  assert(navigationMs < 5_000, `Action Center took ${navigationMs} ms while media was uploading`);
  await secondPage.close();

  const progress = await progressPromise;
  const submit = page.locator("button.sticky-submit");
  await page.waitForFunction(() => {
    const button = document.querySelector("button.sticky-submit");
    return button instanceof HTMLButtonElement && !button.disabled;
  }, null, { timeout: 300_000 });
  assert(probe.failures.length === 0, `A media upload request failed: ${probe.failures[0] || "unknown"}`);
  assert(probe.peak >= 2, `Concurrent slot upload peak was ${probe.peak}, expected at least 2`);
  assert(probe.responseStatuses.length >= 12 && probe.responseStatuses.every((status) => status >= 200 && status < 300),
    `Expected 12 successful original/derivative stage responses, got ${probe.responseStatuses.join(",")}`);

  let createdPayload = null;
  const createResponse = page.waitForResponse((response) => {
    const request = response.request();
    return request.method() === "POST" && new URL(response.url()).pathname === "/api/p0/vehicles";
  }, { timeout: 60_000 });
  await submit.click();
  const response = await createResponse;
  createdPayload = await response.json().catch(() => null);
  assert(response.ok() && createdPayload?.intakeKey && createdPayload?.vehicle?.vehicleKey,
    `Pilot intake creation failed with HTTP ${response.status()}`);
  const captured = {
    identity,
    intakeKey: String(createdPayload.intakeKey),
    vehicleKey: String(createdPayload.vehicle.vehicleKey),
    cycleKey: String(createdPayload.vehicle.cycles?.[0]?.cycleKey || ""),
    plateText,
    cleanupStagedRequests: structuredClone(probe.stagedRequests),
  };
  onCaptured(captured);
  await page.getByText("پذیرش خودرو با موفقیت ثبت شد").waitFor({ timeout: 180_000 });
  await throttle.detach();
  await page.getByRole("button", { name: "مشاهده پرونده" }).click();
  await page.getByRole("button", { name: "پذیرش", exact: true }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "پذیرش", exact: true }).click();

  const contentRequests = [];
  page.on("request", (request) => {
    const parsed = new URL(request.url());
    if (parsed.origin === ORIGIN && /\/api\/p0\/operation-files\/[^/]+\/content$/.test(parsed.pathname)) {
      contentRequests.push({ url: parsed.pathname, range: request.headers().range || null });
    }
  });
  await page.locator('img[src*="/thumbnail"]').first().waitFor({ timeout: 60_000 });
  assert(await page.locator('img[src*="/thumbnail"]').count() >= PHOTO_SLOTS.length, "Dossier did not render five thumbnails");
  assert(await page.locator('img[src*="/poster"]').count() >= 1, "Dossier did not render the video poster");
  await page.waitForTimeout(500);
  assert(contentRequests.length === 0, "Dossier downloaded an original media file before user interaction");

  const firstPhoto = page.locator("article").filter({ hasText: PHOTO_SLOTS[0] }).locator("button.media-preview-button").first();
  await firstPhoto.click();
  await page.locator('.media-viewer img[src*="/content"]').waitFor({ timeout: 30_000 });
  assert(contentRequests.length >= 1, "Opening a photo did not request its original");
  await page.locator(".media-viewer button.dialog-close").click();

  const videoCard = page.locator("article").filter({ hasText: "فیلم پذیرش" }).locator("button.media-preview-button").first();
  await videoCard.click();
  const video = page.locator(".media-viewer video");
  await video.waitFor({ timeout: 30_000 });
  assert(await video.getAttribute("preload") === "none", "Dossier video does not use preload=none");
  const videoResponse = page.waitForResponse((candidate) => {
    const parsed = new URL(candidate.url());
    return parsed.origin === ORIGIN && /\/api\/p0\/operation-files\/[^/]+\/content$/.test(parsed.pathname)
      && candidate.request().headers().range != null;
  }, { timeout: 60_000 });
  await video.evaluate((element) => element.play());
  const ranged = await videoResponse;
  assert([200, 206].includes(ranged.status()), `Video original returned HTTP ${ranged.status()}`);
  await video.evaluate((element) => element.pause());
  await page.locator(".media-viewer button.dialog-close").click();

  await assertResponsive(page, 390, 844);
  await assertResponsive(page, 1366, 768);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.getByRole("button", { name: "پذیرش", exact: true }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "پذیرش", exact: true }).click();
  await page.locator('img[src*="/thumbnail"]').first().waitFor({ timeout: 60_000 });
  assert(await page.locator('img[src*="/thumbnail"]').count() >= PHOTO_SLOTS.length, "Media thumbnails did not persist after refresh");
  assert(await page.locator('img[src*="/poster"]').count() >= 1, "Video poster did not persist after refresh");

  return {
    ...captured,
    cleanupExpectedFileCount: PHOTO_SLOTS.length + 1,
    progress,
    queuedObserved,
    concurrentPeak: probe.peak,
    stageRequestCount: probe.requests,
    stageResponseCount: probe.responses,
    navigationMs,
    thumbnailCount: await page.locator('img[src*="/thumbnail"]').count(),
    posterCount: await page.locator('img[src*="/poster"]').count(),
    originalRequestsAfterInteraction: contentRequests.length,
    rangeRequestObserved: contentRequests.some((item) => item.range),
  };
}

function collectRows(value) {
  if (Array.isArray(value)) return value.flatMap(collectRows);
  if (value && typeof value === "object" && Array.isArray(value.results)) return collectRows(value.results);
  if (value && typeof value === "object" && !Array.isArray(value) && !("success" in value)) return [value];
  return [];
}

function wranglerEnvironment() {
  const environment = { ...process.env, npm_config_offline: "true" };
  delete environment.PILOT_REAL_USERNAME;
  delete environment.PILOT_REAL_PASSWORD;
  return environment;
}

function runWrangler(args, { json = false } = {}) {
  const result = spawnSync("npx", ["--yes", `wrangler@${WRANGLER_VERSION}`, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: wranglerEnvironment(),
  });
  if (result.error) {
    if (NETWORK_ERROR.test(String(result.error))) throw new NetworkTransferError();
    throw result.error;
  }
  const output = `${result.stderr || ""}\n${result.stdout || ""}`;
  if (result.status !== 0) {
    if (NETWORK_ERROR.test(output)) throw new NetworkTransferError();
    throw new Error(`Wrangler command failed: ${output.replaceAll(/\x1b\[[0-9;]*m/g, "").slice(-1_200)}`);
  }
  if (!json) return [];
  return collectRows(JSON.parse(result.stdout || "[]"));
}

function d1Query(sql) {
  return runWrangler([
    "d1", "execute", D1_ID, "--remote", "--yes", "--json", "--command", sql,
    "--config", WRANGLER_CONFIG,
  ], { json: true });
}

function d1File(filePath) {
  return runWrangler([
    "d1", "execute", D1_ID, "--remote", "--yes", "--file", filePath,
    "--config", WRANGLER_CONFIG,
  ]);
}

async function captureCleanupState(manifest, flow) {
  const contexts = d1Query(`SELECT intake.organization_id,intake.created_by_subject_id,identity.full_vin,
      vehicle.sold,cycle.status AS cycle_status
    FROM p0_vehicle_intakes_v2 intake
    JOIN vehicles vehicle ON vehicle.id=intake.vehicle_id
    JOIN vehicle_asset_identities identity ON identity.vehicle_id=vehicle.id
    JOIN vehicle_ownership_cycles cycle ON cycle.id=intake.ownership_cycle_id
    WHERE intake.id=${sqlText(flow.intakeKey)} AND intake.vehicle_id=${sqlText(flow.vehicleKey)}
      AND intake.ownership_cycle_id=${sqlText(flow.cycleKey)};`);
  assert(contexts.length === 1, `Cleanup guard expected one exact synthetic intake, found ${contexts.length}`);
  const context = contexts[0];
  assert(context.full_vin === flow.identity.vin && Number(context.sold) === 0 && context.cycle_status === "فعال",
    "Cleanup guard rejected the captured vehicle identity or lifecycle");
  const rows = d1Query(`SELECT id AS file_id,object_key,content_type,deleted_at
    FROM p0_operation_files
    WHERE source_kind='vehicle_intake' AND source_id=${sqlText(flow.intakeKey)}
      AND vehicle_id=${sqlText(flow.vehicleKey)} AND ownership_cycle_id=${sqlText(flow.cycleKey)}
    ORDER BY id;`);
  assert(rows.length <= PHOTO_SLOTS.length + 1, `Cleanup guard found an unexpected ${rows.length} files on the synthetic intake`);
  if (flow.cleanupExpectedFileCount != null) {
    assert(rows.length === flow.cleanupExpectedFileCount,
      `Cleanup guard expected ${flow.cleanupExpectedFileCount} finalized files, found ${rows.length}`);
  }
  const linkedObjectKeys = rows.flatMap((row) => [
    String(row.object_key),
    `${String(row.object_key)}.${String(row.content_type).startsWith("image/") ? "thumbnail" : "poster"}.webp`,
  ]);
  const stagedObjectKeys = (flow.cleanupStagedRequests || []).flatMap((request) => {
    const uploadKey = request.derivativeKind ? request.parentUploadKey : request.uploadKey;
    if (!request.submissionKey || !uploadKey) return [];
    const draftId = stableId("P0-INTAKE-DRAFT", `${context.organization_id}:${context.created_by_subject_id}:${request.submissionKey}`);
    const uploadId = stableId("P0-INTAKE-UPLOAD", `${draftId}:${uploadKey}`);
    const prefix = ["pilot-real", context.organization_id, "vehicle_intake_draft", context.created_by_subject_id, draftId]
      .map((part) => encodeURIComponent(String(part))).join("/");
    const original = `${prefix}/${encodeURIComponent(uploadId)}/original`;
    return [request.derivativeKind ? `${original}.${request.derivativeKind}.webp` : original];
  });
  const objectKeys = [...new Set([...linkedObjectKeys, ...stagedObjectKeys])];
  assert(objectKeys.length <= (PHOTO_SLOTS.length + 1) * 2, "Cleanup guard derived too many R2 object keys");
  const state = {
    version: 1,
    runId: manifest.runId,
    runTag: manifest.runTag,
    vehicleKey: flow.vehicleKey,
    cycleKey: flow.cycleKey,
    intakeKey: flow.intakeKey,
    vin: flow.identity.vin,
    organizationId: String(context.organization_id),
    actorSubjectId: String(context.created_by_subject_id),
    fileIds: rows.map((row) => String(row.file_id)),
    objectKeys,
    deletedObjectKeys: [],
    d1SoftCleanupComplete: false,
    cleanupSqlPath: path.join(manifest.directory, "cleanup.sql"),
  };
  await writePrivateJson(manifest.cleanupPath, state);
  return state;
}

async function softCleanupD1(manifest, state) {
  if (state.d1SoftCleanupComplete) return state;
  const now = new Date().toISOString();
  const date = now.slice(0, 10);
  const auditId = `P0-AUDIT-UAT-CLEANUP-${sha256(state.runId).slice(0, 24)}`;
  const detail = JSON.stringify({ runTag: state.runTag, synthetic: true, r2CleanupPlanned: true });
  const sql = `UPDATE p0_operation_files
SET deleted_at=COALESCE(deleted_at,${sqlText(now)}),
    deleted_by_subject_id=COALESCE(deleted_by_subject_id,created_by_subject_id),updated_at=${sqlText(now)}
WHERE source_kind='vehicle_intake' AND source_id=${sqlText(state.intakeKey)}
  AND vehicle_id=${sqlText(state.vehicleKey)} AND ownership_cycle_id=${sqlText(state.cycleKey)};
UPDATE p0_vehicle_intake_items
SET deleted_at=COALESCE(deleted_at,${sqlText(now)}),
    deleted_by_subject_id=COALESCE(deleted_by_subject_id,created_by_subject_id),updated_at=${sqlText(now)}
WHERE intake_id=${sqlText(state.intakeKey)} AND organization_id=${sqlText(state.organizationId)};
UPDATE p0_vehicle_intakes_v2
SET deleted_at=COALESCE(deleted_at,${sqlText(now)}),
    deleted_by_subject_id=COALESCE(deleted_by_subject_id,created_by_subject_id),updated_at=${sqlText(now)}
WHERE id=${sqlText(state.intakeKey)} AND vehicle_id=${sqlText(state.vehicleKey)}
  AND ownership_cycle_id=${sqlText(state.cycleKey)} AND organization_id=${sqlText(state.organizationId)};
UPDATE vehicle_plate_assignments SET valid_to=COALESCE(valid_to,${sqlText(now)}),status='فک‌شده'
WHERE vehicle_id=${sqlText(state.vehicleKey)} AND ownership_cycle_id=${sqlText(state.cycleKey)} AND valid_to IS NULL;
UPDATE vehicle_operational_aliases SET valid_to=COALESCE(valid_to,${sqlText(now)}),status='پایان‌یافته'
WHERE vehicle_id=${sqlText(state.vehicleKey)} AND ownership_cycle_id=${sqlText(state.cycleKey)} AND valid_to IS NULL;
UPDATE vehicle_ownership_cycles SET status='بسته',closed_on=COALESCE(closed_on,${sqlText(date)}),updated_at=${sqlText(now)}
WHERE id=${sqlText(state.cycleKey)} AND vehicle_id=${sqlText(state.vehicleKey)} AND status='فعال' AND closed_on IS NULL;
UPDATE vehicles SET sold=1,status='بایگانی شده',updated_at=${sqlText(now)}
WHERE id=${sqlText(state.vehicleKey)} AND COALESCE(sold,0)=0;
INSERT OR IGNORE INTO p0_audit_events
  (id,organization_id,actor_subject_id,action,entity_kind,entity_id,vehicle_id,ownership_cycle_id,
   request_fingerprint,detail_json,recorded_at)
VALUES (${sqlText(auditId)},${sqlText(state.organizationId)},${sqlText(state.actorSubjectId)},
  'vehicle_archived','vehicle',${sqlText(state.vehicleKey)},${sqlText(state.vehicleKey)},${sqlText(state.cycleKey)},
  ${sqlText(sha256(`cleanup:${state.runId}`))},${sqlText(detail)},${sqlText(now)});`;
  await writeFile(state.cleanupSqlPath, sql, { mode: 0o600 });
  await chmod(state.cleanupSqlPath, 0o600);
  d1File(state.cleanupSqlPath);
  state.d1SoftCleanupComplete = true;
  await writePrivateJson(manifest.cleanupPath, state);
  return state;
}

async function deleteExactR2Objects(manifest, state) {
  for (const objectKey of state.objectKeys) {
    if (state.deletedObjectKeys.includes(objectKey)) continue;
    runWrangler([
      "r2", "object", "delete", `${R2_BUCKET}/${objectKey}`, "--remote", "--force",
      "--config", WRANGLER_CONFIG,
    ]);
    state.deletedObjectKeys.push(objectKey);
    await writePrivateJson(manifest.cleanupPath, state);
  }
  return state;
}

async function verifyCleanup(state) {
  const rows = d1Query(`SELECT
    (SELECT COUNT(*) FROM vehicles WHERE id=${sqlText(state.vehicleKey)}) AS retained_vehicle_rows,
    (SELECT COUNT(*) FROM vehicles WHERE id=${sqlText(state.vehicleKey)} AND COALESCE(sold,0)=0) AS active_vehicle_rows,
    (SELECT COUNT(*) FROM vehicle_asset_identities WHERE vehicle_id=${sqlText(state.vehicleKey)}) AS retained_identity_rows,
    (SELECT COUNT(*) FROM vehicle_ownership_cycles WHERE id=${sqlText(state.cycleKey)}) AS retained_cycle_rows,
    (SELECT COUNT(*) FROM vehicle_ownership_cycles WHERE id=${sqlText(state.cycleKey)} AND status='فعال' AND closed_on IS NULL) AS active_cycle_rows,
    (SELECT COUNT(*) FROM p0_vehicle_intakes_v2 WHERE id=${sqlText(state.intakeKey)}) AS retained_intake_rows,
    (SELECT COUNT(*) FROM p0_vehicle_intakes_v2 WHERE id=${sqlText(state.intakeKey)} AND deleted_at IS NULL) AS active_intake_rows,
    (SELECT COUNT(*) FROM p0_vehicle_intake_details WHERE intake_id=${sqlText(state.intakeKey)}) AS retained_detail_rows,
    (SELECT COUNT(*) FROM p0_vehicle_intake_items WHERE intake_id=${sqlText(state.intakeKey)}) AS retained_item_rows,
    (SELECT COUNT(*) FROM p0_operation_files WHERE source_id=${sqlText(state.intakeKey)}) AS retained_file_rows,
    (SELECT COUNT(*) FROM p0_operation_files WHERE source_id=${sqlText(state.intakeKey)} AND deleted_at IS NULL) AS active_file_rows,
    (SELECT COUNT(*) FROM p0_command_receipts WHERE target_id IN (
      ${[state.vehicleKey, state.intakeKey, ...state.fileIds].map(sqlText).join(",")})) AS retained_related_receipt_rows,
    (SELECT COUNT(*) FROM p0_audit_events WHERE vehicle_id=${sqlText(state.vehicleKey)}) AS retained_audit_rows,
    (SELECT COUNT(*) FROM pragma_foreign_key_check) AS foreign_key_violations;`);
  assert(rows.length === 1, "Cleanup verification did not return one row");
  const result = rows[0];
  assert(Number(result.active_vehicle_rows) === 0 && Number(result.active_cycle_rows) === 0
    && Number(result.active_intake_rows) === 0 && Number(result.active_file_rows) === 0,
  "Synthetic Pilot intake remains active after cleanup");
  assert(Number(result.foreign_key_violations) === 0, "D1 foreign-key violations exist after cleanup");
  assert(state.deletedObjectKeys.length === state.objectKeys.length, "Not all exact synthetic R2 objects were deleted");
  return {
    activeVehicleRows: Number(result.active_vehicle_rows),
    activeCycleRows: Number(result.active_cycle_rows),
    activeIntakeRows: Number(result.active_intake_rows),
    activeFileRows: Number(result.active_file_rows),
    r2ObjectsDeleted: state.deletedObjectKeys.length,
    retainedAppendOnlyOrArchivedRows: {
      vehicles: Number(result.retained_vehicle_rows),
      identities: Number(result.retained_identity_rows),
      cycles: Number(result.retained_cycle_rows),
      intakes: Number(result.retained_intake_rows),
      intakeDetails: Number(result.retained_detail_rows),
      intakeItems: Number(result.retained_item_rows),
      operationFiles: Number(result.retained_file_rows),
      relatedCommandReceipts: Number(result.retained_related_receipt_rows),
      auditEvents: Number(result.retained_audit_rows),
    },
    additionalStageDiscardReceiptsMayRemain: true,
    foreignKeyViolations: Number(result.foreign_key_violations),
  };
}

async function cleanupRecordedRun(manifest, flow) {
  let state;
  try {
    state = await loadJson(manifest.cleanupPath);
  } catch {
    assert(flow, "No captured exact-ID cleanup state exists");
    state = await captureCleanupState(manifest, flow);
  }
  await softCleanupD1(manifest, state);
  await deleteExactR2Objects(manifest, state);
  const result = await verifyCleanup(state);
  return result;
}

async function runSelfTest(chromium, { full = false } = {}) {
  const manifest = await ensureFixtures(chromium, { smoke: !full, isolated: true });
  try {
    assert(manifest.photos.length === 5, "Self-test did not generate five photos");
    assert(manifest.video.sizeBytes === (full ? FULL_VIDEO_BYTES : 5 * 1024 * 1024),
      "Self-test MP4 size is not deterministic");
    assert(manifest.video.durationSeconds > 0 && manifest.video.durationSeconds < VIDEO_MAX_DURATION_SECONDS,
      "Self-test MP4 duration is outside the intake limit");
    return {
      mode: full ? "FULL_FIXTURE_SELF_TEST_PASS" : "SELF_TEST_PASS",
      browserAvailability: "Browser plugin not available; regular Playwright fallback validated",
      photoCount: manifest.photos.length,
      videoBytes: manifest.video.sizeBytes,
      videoDurationSeconds: manifest.video.durationSeconds,
      limits: { IMAGE_MAX_BYTES, VIDEO_MAX_BYTES, TOTAL_MEDIA_MAX_BYTES, VIDEO_MAX_DURATION_SECONDS },
      networkUsed: false,
    };
  } finally {
    await rm(manifest.directory, { recursive: true, force: true });
  }
}

async function runLive(chromium, manifest) {
  const { username, password } = credentials();
  const browser = await launchBrowser(chromium);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "fa-IR",
    timezoneId: "Asia/Tehran",
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) consoleErrors.push({ type: message.type(), source: "browser-console" });
  });
  page.on("pageerror", () => consoleErrors.push({ type: "pageerror", source: "browser-runtime" }));
  const probe = installStageProbe(page);
  let flow = null;
  let draftResult = null;
  let runError = null;
  let unlinkedStageObjectsDiscarded = 0;
  try {
    await login(page, username, password);
    draftResult = await draftRefreshExercise(page, manifest);
    const completedFlow = await runIntakeFlow(context, page, manifest, probe, (captured) => {
      flow = captured;
    });
    flow = completedFlow;
    assert(consoleErrors.length === 0, `Browser console contains ${consoleErrors.length} relevant errors`);
  } catch (error) {
    runError = error;
  } finally {
    const transferFailed = probe.failures.some((error) => NETWORK_ERROR.test(error))
      || (runError && NETWORK_ERROR.test(String(runError)));
    if (runError && !transferFailed && !flow && probe.stagedRequests.length) {
      try {
        unlinkedStageObjectsDiscarded = await discardUnlinkedStageUploads(page, probe.stagedRequests);
      } catch (cleanupError) {
        if (NETWORK_ERROR.test(String(cleanupError))) runError = new NetworkTransferError();
        else runError = new AggregateError([runError, cleanupError], "Pilot E2E and exact staged-file cleanup both failed");
      }
    }
    const closeErrors = [];
    try { await context.close(); } catch (error) { closeErrors.push(error); }
    try { await browser.close(); } catch (error) { closeErrors.push(error); }
    if (closeErrors.length && !runError) {
      runError = new AggregateError(closeErrors, "Pilot E2E browser shutdown failed");
    }
  }
  if (probe.failures.some((error) => NETWORK_ERROR.test(error)) || (runError && NETWORK_ERROR.test(String(runError)))) {
    throw new NetworkTransferError();
  }
  let cleanup = null;
  if (flow) cleanup = await cleanupRecordedRun(manifest, flow);
  if (runError) throw runError;
  return {
    mode: manifest.mode === "smoke" ? "POST_DEPLOY_SMOKE_PASS" : "FULL_PILOT_E2E_PASS",
    target: { worker: WORKER_NAME, origin: ORIGIN, d1: D1_ID, r2: R2_BUCKET },
    browserAvailability: "Browser plugin not available; regular Playwright fallback used",
    credentials: "environment-only; values, lengths, cookies, tokens, and request bodies not logged",
    media: {
      photoCount: manifest.photos.length,
      photoBytes: manifest.photos.map((item) => item.sizeBytes),
      videoBytes: manifest.video.sizeBytes,
      videoDurationSeconds: manifest.video.durationSeconds,
      progressObserved: Boolean(flow.progress?.progress > 0 && flow.progress?.progress < 100),
      progressPercent: flow.progress?.progress,
      bytesSpeedEtaObserved: /از/.test(flow.progress?.text || "") && /بر ثانیه/.test(flow.progress?.text || "")
        && /(باقی‌مانده|در حال محاسبه زمان)/.test(flow.progress?.text || ""),
      concurrentPeak: flow.concurrentPeak,
      queuedForConcurrencyObserved: flow.queuedObserved,
      stageRequestCount: flow.stageRequestCount,
      stageResponseCount: flow.stageResponseCount,
      thumbnailsAfterRefresh: flow.thumbnailCount,
      postersAfterRefresh: flow.posterCount,
      originalOpenedOnlyAfterInteraction: flow.originalRequestsAfterInteraction > 0,
      rangeRequestObserved: flow.rangeRequestObserved,
    },
    responsiveness: { actionCenterNavigationDuringUploadMs: flow.navigationMs, mobile: "390x844 PASS", desktop: "1366x768 PASS" },
    draftRefresh: draftResult,
    consoleErrors,
    cleanup,
    unlinkedStageObjectsDiscarded,
    schemaMutation: false,
  };
}

async function main() {
  await validateRepositoryTarget();
  const { chromium } = await importPlaywright();
  if (process.argv.includes("--self-test-full")) return runSelfTest(chromium, { full: true });
  if (process.argv.includes("--self-test")) return runSelfTest(chromium);
  const smoke = process.argv.includes("--post-deploy-smoke");
  const manifest = await ensureFixtures(chromium, { smoke });
  if (process.argv.includes("--cleanup-only")) {
    const cleanup = await cleanupRecordedRun(manifest, null);
    await rm(manifest.directory, { recursive: true, force: true });
    await rm(ACTIVE_RUN_PATH, { force: true });
    return { mode: "CLEANUP_ONLY_PASS", cleanup, schemaMutation: false };
  }
  const result = await runLive(chromium, manifest);
  await rm(manifest.directory, { recursive: true, force: true });
  await rm(ACTIVE_RUN_PATH, { force: true });
  return result;
}

try {
  const result = await main();
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  if (error instanceof NetworkTransferError) {
    process.stdout.write(`${NETWORK_STOP_MESSAGE}\n`);
    process.exitCode = 75;
  } else {
    process.stderr.write(`${safeErrorText(error)}\n`);
    process.exitCode = 1;
  }
}
