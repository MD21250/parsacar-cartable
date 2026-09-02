import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { handleP0Api } from "../src/p0-operational-capture.js";
import { validateStagedIntakeMediaMetadata } from "../src/pilot-operations-v2.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

class D1Statement {
  constructor(raw, sql, args = []) { this.raw = raw; this.sql = sql; this.args = args; }
  bind(...args) { return new D1Statement(this.raw, this.sql, args); }
  async first(column) { const row = this.raw.prepare(this.sql).get(...this.args) ?? null; return column == null ? row : row?.[column] ?? null; }
  async all() { return { results: this.raw.prepare(this.sql).all(...this.args) }; }
  async run() { const result = this.raw.prepare(this.sql).run(...this.args); return { success: true, meta: { changes: Number(result.changes || 0) } }; }
}

class D1Database {
  constructor(raw) { this.raw = raw; }
  prepare(sql) { return new D1Statement(this.raw, sql); }
  async batch(statements) {
    this.raw.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }
}

class MemoryR2 {
  constructor() { this.objects = new Map(); this.drafts = new Map(); }
  async put(key, value, options = {}) {
    const bytes = Buffer.from(value);
    const object = {
      key,
      body: bytes,
      size: bytes.length,
      version: `version-${this.objects.size + 1}`,
      etag: `etag-${this.objects.size + 1}`,
      customMetadata: options.customMetadata || {},
      httpMetadata: options.httpMetadata || {},
    };
    const store = key.includes("/vehicle_intake_draft/") ? this.drafts : this.objects;
    store.set(key, object);
    return object;
  }
  async head(key) { return this.objects.get(key) || this.drafts.get(key) || null; }
  async get(key, options = {}) {
    const object = this.objects.get(key) || this.drafts.get(key);
    if (!object) return null;
    const range = options?.range;
    if (!range) return object;
    const body = object.body.subarray(range.offset, range.offset + range.length);
    return { ...object, body, size: body.length };
  }
  async list({ prefix = "" } = {}) {
    return {
      objects: [...this.objects.values(), ...this.drafts.values()].filter((object) => object.key.startsWith(prefix)),
      truncated: false,
    };
  }
  async delete(key) {
    this.objects.delete(key);
    this.drafts.delete(key);
  }
  totalObjects() { return this.objects.size + this.drafts.size; }
}

function applyMigrations(raw) {
  for (const file of fs.readdirSync(drizzleDir).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    raw.exec(fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";"));
  }
  for (const file of fs.readdirSync(path.join(drizzleDir, "pilot")).filter((name) => /^000[345]_.*\.sql$/.test(name)).sort()) {
    raw.exec(fs.readFileSync(path.join(drizzleDir, "pilot", file), "utf8"));
  }
}

function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyMigrations(raw);
  return { raw, DB: new D1Database(raw), FILES: new MemoryR2() };
}

function seedSubject(raw, subjectId, roleId, scopeKind = "organization", objectId = "synthetic-org", organizationId = "synthetic-org") {
  raw.prepare("INSERT INTO people (id,full_name,role,access_level,active) VALUES (?,?,?,?,1)")
    .run(subjectId, `کاربر مصنوعی ${roleId}`, "نقش مصنوعی", "synthetic");
  const membershipId = `membership-${subjectId}`;
  raw.prepare(`INSERT INTO r1_g05_organization_memberships
    (id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-owner','synthetic-test')`)
    .run(membershipId, organizationId, subjectId);
  raw.prepare(`INSERT INTO r1_g05_membership_role_assignments
    (id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)
    VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-owner','synthetic-test')`)
    .run(`assignment-${subjectId}`, membershipId, roleId);
  raw.prepare(`INSERT INTO r1_g05_membership_object_scopes
    (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
    VALUES (?,?,?,?,?,'synthetic-owner','synthetic-test')`)
    .run(`scope-${subjectId}`, membershipId, scopeKind, objectId, "2026-01-01T00:00:00.000Z");
}

async function call(env, subjectId, pathname, { method = "GET", body, key, form, rawBody, requestHeaders } = {}) {
  if (pathname === "/api/p0/vehicles" && method === "POST" && body && key) {
    const staged = [];
    for (const [index, item] of (Array.isArray(body.media) ? body.media : []).entries()) {
      if (!item || !["image", "video"].includes(item.kind) || (item.uploadKey && Number(item.sizeBytes) > 0)) {
        staged.push(item);
        continue;
      }
      const image = item.kind === "image";
      const validType = image ? ["image/jpeg", "image/png", "image/webp"].includes(item.contentType)
        : ["video/mp4", "video/webm", "video/quicktime"].includes(item.contentType);
      const validCategory = image ? ["front", "rear", "driver_side", "passenger_side", "engine_bay", "front_cabin", "rear_cabin"].includes(item.category)
        : item.category === "intake_video";
      if (!validType || !validCategory) { staged.push(item); continue; }
      const uploadKey = `${key}-media-${index}`;
      const original = await call(env, subjectId, "/api/p0/operation-files/stage", {
        method: "PUT",
        form: stagedOperationFileForm(key, uploadKey, item.contentType,
          image ? `synthetic-${index}.jpg` : `synthetic-${index}.mp4`, {
            mediaCategory: item.category,
            durationSeconds: item.durationSeconds,
          }),
      });
      if (original.status < 200 || original.status >= 300) throw new Error(`fixture media staging failed: ${JSON.stringify(original.body)}`);
      const derivativeKind = image ? "thumbnail" : "poster";
      const derivative = await call(env, subjectId, "/api/p0/operation-files/stage", {
        method: "PUT", form: stagedDerivativeForm(key, uploadKey, derivativeKind),
      });
      if (derivative.status < 200 || derivative.status >= 300) throw new Error(`fixture derivative staging failed: ${JSON.stringify(derivative.body)}`);
      staged.push({ ...item, uploadKey, sizeBytes: original.body.draftFile.sizeBytes });
    }
    body = { ...body, media: staged };
  }
  const headers = new Headers(requestHeaders);
  let requestBody;
  if (form) requestBody = form;
  else if (rawBody != null) requestBody = rawBody;
  else if (body != null) { headers.set("content-type", "application/json"); requestBody = JSON.stringify(body); }
  if (key) headers.set("idempotency-key", key);
  const response = await handleP0Api(new Request(`https://staging.example.test${pathname}`, { method, headers, body: requestBody }), env, { id: subjectId, fullName: `کاربر مصنوعی ${subjectId}` });
  const type = response.headers.get("content-type") || "";
  const payload = type.includes("application/json") ? await response.json() : await response.text();
  return { status: response.status, headers: response.headers, body: payload };
}

function uploadForm(sourceKind, sourceKey, name = "synthetic-proof.pdf") {
  const form = new FormData();
  form.set("sourceKind", sourceKind);
  form.set("sourceKey", sourceKey);
  form.set("file", new Blob(["%PDF-1.4 synthetic evidence"], { type: "application/pdf" }), name);
  return form;
}

function syntheticMp4(durationSeconds = 30) {
  const bytes = Buffer.alloc(64);
  bytes.writeUInt32BE(16, 0);
  bytes.write("ftyp", 4, "ascii");
  bytes.write("isom", 8, "ascii");
  bytes.writeUInt32BE(44, 16);
  bytes.write("mvhd", 20, "ascii");
  bytes.writeUInt8(0, 24);
  bytes.writeUInt32BE(1000, 36);
  bytes.writeUInt32BE(durationSeconds * 1000, 40);
  return bytes;
}

function syntheticJpeg(variant = 0) {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, variant, 0xff, 0xd9]);
}

function syntheticPng() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
}

function syntheticWebp() {
  const bytes = Buffer.alloc(20);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(12, 4);
  bytes.write("WEBP", 8, "ascii");
  bytes.write("VP8 ", 12, "ascii");
  return bytes;
}

function sizedJpeg(sizeBytes) {
  const bytes = Buffer.alloc(sizeBytes);
  syntheticJpeg().copy(bytes, 0);
  return bytes;
}

function sizedMp4(sizeBytes, durationSeconds = 45) {
  const bytes = Buffer.alloc(sizeBytes);
  syntheticMp4(durationSeconds).copy(bytes, 0);
  return bytes;
}

function mp4Box(type, payload) {
  const bytes = Buffer.alloc(8 + payload.length);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write(type, 4, "ascii");
  payload.copy(bytes, 8);
  return bytes;
}

function boxedMp4WithMdatDecoy(actualDurationSeconds) {
  const ftyp = mp4Box("ftyp", Buffer.from("isom\0\0\0\0", "binary"));
  const decoy = Buffer.alloc(24);
  decoy.write("mvhd", 0, "ascii");
  decoy.writeUInt8(0, 4);
  decoy.writeUInt32BE(1000, 16);
  decoy.writeUInt32BE(30 * 1000, 20);
  const movieHeaderPayload = Buffer.alloc(20);
  movieHeaderPayload.writeUInt8(0, 0);
  movieHeaderPayload.writeUInt32BE(1000, 12);
  movieHeaderPayload.writeUInt32BE(actualDurationSeconds * 1000, 16);
  return Buffer.concat([ftyp, mp4Box("mdat", decoy), mp4Box("moov", mp4Box("mvhd", movieHeaderPayload))]);
}

test("staged media metadata accepts exact byte boundaries and distinguishes missing size from oversize", () => {
  const photoCases = [171, 43 * 1024, 996 * 1024, Math.round(1.8 * 1024 * 1024), 15 * 1024 * 1024];
  for (const size of photoCases) {
    assert.deepEqual(validateStagedIntakeMediaMetadata({ size, type: "image/jpeg" }, "front"), {
      kind: "image", contentType: "image/jpeg", mediaCategory: "front", sizeBytes: size,
    });
  }
  const fortyMiB = 40 * 1024 * 1024;
  assert.deepEqual(validateStagedIntakeMediaMetadata({ size: fortyMiB, type: "video/mp4" }, "intake_video"), {
    kind: "video", contentType: "video/mp4", mediaCategory: "intake_video", sizeBytes: fortyMiB,
  });
  const fiftyMiB = 50 * 1024 * 1024;
  assert.equal(validateStagedIntakeMediaMetadata({ size: fiftyMiB, type: "video/mp4" }, "intake_video").sizeBytes, fiftyMiB);

  assert.throws(
    () => validateStagedIntakeMediaMetadata({ size: 15 * 1024 * 1024 + 1, type: "image/jpeg" }, "front"),
    (error) => error?.code === "P0_INTAKE_PHOTO_SIZE_INVALID" && error.status === 413,
  );
  assert.throws(
    () => validateStagedIntakeMediaMetadata({ size: fiftyMiB + 1, type: "video/mp4" }, "intake_video"),
    (error) => error?.code === "P0_INTAKE_VIDEO_SIZE_INVALID" && error.status === 413,
  );
  for (const size of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, 1.5, -1]) {
    assert.throws(
      () => validateStagedIntakeMediaMetadata({ size, type: "image/jpeg" }, "front"),
      (error) => error?.code === "P0_FILE_SIZE_METADATA_INVALID" && error.status === 400,
    );
  }
  assert.throws(
    () => validateStagedIntakeMediaMetadata({ size: 171, type: "" }, "front"),
    (error) => error?.code === "P0_FILE_TYPE_INVALID" && error.status === 415,
  );
  assert.throws(
    () => validateStagedIntakeMediaMetadata({ size: 0, type: "image/jpeg" }, "front"),
    (error) => error?.code === "P0_FILE_SIZE_INVALID" && error.status === 400,
  );
});

test("intake manifest rejects a total above 250 MiB before any D1 or R2 mutation", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-total-limit", "ROLE-OPERATIONS");
  const media = Array.from({ length: 6 }, (_, index) => ({
    kind: "video", category: "intake_video", contentType: "video/mp4", durationSeconds: 45,
    uploadKey: `synthetic-total-upload-${index}`, sizeBytes: 50 * 1024 * 1024,
  }));
  const response = await call(env, "synthetic-total-limit", "/api/p0/vehicles", {
    method: "POST", key: "synthetic-total-limit", body: completeIntake({ media }),
  });
  assert.equal(response.status, 413);
  assert.equal(response.body.error.code, "P0_INTAKE_MEDIA_TOTAL_INVALID");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 0);
  assert.equal(env.FILES.totalObjects(), 0);
  env.raw.close();
});

function operationFileForm(sourceKind, sourceKey, type = "audio/webm", name = "synthetic-audio.webm", options = {}) {
  const form = new FormData();
  form.set("sourceKind", sourceKind);
  form.set("sourceKey", sourceKey);
  if (options.mediaCategory) form.set("mediaCategory", options.mediaCategory);
  if (options.durationSeconds) form.set("durationSeconds", String(options.durationSeconds));
  form.set("file", new Blob([type.startsWith("video/") ? syntheticMp4(options.encodedDurationSeconds || options.durationSeconds || 30) : "synthetic operation file"], { type }), name);
  return form;
}

function stagedOperationFileForm(submissionKey, uploadKey, type, name, options = {}) {
  const form = new FormData();
  form.set("submissionKey", submissionKey);
  form.set("uploadKey", uploadKey);
  form.set("mediaCategory", options.mediaCategory || (type.startsWith("video/") ? "intake_video" : "front"));
  if (options.durationSeconds) form.set("durationSeconds", String(options.durationSeconds));
  const content = options.content ?? (type.startsWith("video/")
    ? syntheticMp4(options.encodedDurationSeconds || options.durationSeconds || 30)
    : type === "image/jpeg" ? syntheticJpeg(options.variant || 0)
      : type === "image/png" ? syntheticPng()
        : type === "image/webp" ? syntheticWebp() : `synthetic staged ${name}`);
  form.set("file", new Blob([content], { type }), name);
  return form;
}

function stagedDerivativeForm(submissionKey, uploadKey, derivativeKind, content = syntheticWebp()) {
  const form = new FormData();
  form.set("submissionKey", submissionKey);
  form.set("uploadKey", `${uploadKey}-${derivativeKind}`);
  form.set("parentUploadKey", uploadKey);
  form.set("derivativeKind", derivativeKind);
  form.set("file", new Blob([content], { type: "image/webp" }), `${derivativeKind}.webp`);
  return form;
}

function rawStageHeaders(submissionKey, uploadKey, type, name, options = {}) {
  const headers = {
    "content-type": type,
    "x-p0-upload-format": "raw-binary-v1",
    "x-p0-submission-key": submissionKey,
    "x-p0-upload-key": uploadKey,
    "x-p0-file-name": encodeURIComponent(name),
    "x-p0-media-category": options.mediaCategory || (type.startsWith("video/") ? "intake_video" : "front"),
  };
  if (options.durationSeconds != null) headers["x-p0-duration-seconds"] = String(options.durationSeconds);
  if (options.derivativeKind) headers["x-p0-derivative-kind"] = options.derivativeKind;
  if (options.parentUploadKey) headers["x-p0-parent-upload-key"] = options.parentUploadKey;
  return headers;
}

test("raw-binary-v1 staging accepts a 171-byte image and replays the same verified object identity", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-raw-small", "ROLE-OPERATIONS");
  const bytes = Buffer.concat([syntheticPng(), Buffer.alloc(171 - syntheticPng().length)]);
  const headers = rawStageHeaders("raw-small-submission", "raw-small-upload", "image/png", "tiny-camera.png");
  const first = await call(env, "synthetic-raw-small", "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: bytes, requestHeaders: headers,
  });
  assert.equal(first.status, 201);
  assert.equal(first.body.draftFile.sizeBytes, 171);
  assert.equal(first.body.draftFile.contentType, "image/png");
  assert.equal(first.body.draftFile.fileName, "tiny-camera.png");
  assert.equal(first.body.draftFile.uploadKey, "raw-small-upload");
  assert.match(first.body.draftFile.objectIdentity, /^P0-INTAKE-UPLOAD-[0-9a-f]{32}$/);
  assert.equal(env.FILES.drafts.size, 1);

  const replay = await call(env, "synthetic-raw-small", "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: bytes, requestHeaders: headers,
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  assert.equal(replay.body.draftFile.objectIdentity, first.body.draftFile.objectIdentity);
  assert.equal(env.FILES.drafts.size, 1);

  const derivative = await call(env, "synthetic-raw-small", "/api/p0/operation-files/stage", {
    method: "PUT",
    rawBody: syntheticWebp(),
    requestHeaders: rawStageHeaders("raw-small-submission", "raw-small-upload-thumbnail", "image/webp", "tiny-camera-thumb.webp", {
      mediaCategory: "front", derivativeKind: "thumbnail", parentUploadKey: "raw-small-upload",
    }),
  });
  assert.equal(derivative.status, 201);
  assert.equal(derivative.body.draftFile.derivativeKind, "thumbnail");
  assert.equal(derivative.body.draftFile.objectIdentity, first.body.draftFile.objectIdentity);
  assert.equal(env.FILES.drafts.size, 2);
  env.raw.close();
});

test("raw-binary-v1 staging enforces exact photo and video byte boundaries", async () => {
  const subjectId = "synthetic-raw-boundaries";

  const photoEnv = database();
  seedSubject(photoEnv.raw, subjectId, "ROLE-OPERATIONS");
  const exactPhoto = await call(photoEnv, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: sizedJpeg(15 * 1024 * 1024),
    requestHeaders: rawStageHeaders("raw-photo-boundary", "raw-photo-exact", "image/jpeg", "exact.jpg"),
  });
  assert.equal(exactPhoto.status, 201);
  assert.equal(exactPhoto.body.draftFile.sizeBytes, 15 * 1024 * 1024);
  const oversizedPhoto = await call(photoEnv, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: sizedJpeg(15 * 1024 * 1024 + 1),
    requestHeaders: rawStageHeaders("raw-photo-boundary", "raw-photo-over", "image/jpeg", "over.jpg"),
  });
  assert.equal(oversizedPhoto.status, 413);
  assert.equal(oversizedPhoto.body.error.code, "P0_INTAKE_PHOTO_SIZE_INVALID");
  assert.equal(photoEnv.FILES.drafts.size, 1);
  photoEnv.FILES.drafts.clear();
  photoEnv.raw.close();

  const videoEnv = database();
  seedSubject(videoEnv.raw, subjectId, "ROLE-OPERATIONS");
  const fortyMiBVideo = await call(videoEnv, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: sizedMp4(40 * 1024 * 1024, 45),
    requestHeaders: rawStageHeaders("raw-video-forty", "raw-video-forty", "video/mp4", "forty.mp4", { durationSeconds: 45 }),
  });
  assert.equal(fortyMiBVideo.status, 201);
  assert.equal(fortyMiBVideo.body.draftFile.sizeBytes, 40 * 1024 * 1024);
  assert.equal(fortyMiBVideo.body.draftFile.durationSeconds, 45);
  videoEnv.FILES.drafts.clear();

  const exactVideo = await call(videoEnv, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: sizedMp4(50 * 1024 * 1024, 45),
    requestHeaders: rawStageHeaders("raw-video-boundary", "raw-video-exact", "video/mp4", "exact.mp4", { durationSeconds: 45 }),
  });
  assert.equal(exactVideo.status, 201);
  assert.equal(exactVideo.body.draftFile.sizeBytes, 50 * 1024 * 1024);
  videoEnv.FILES.drafts.clear();

  const oversizedVideo = await call(videoEnv, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: sizedMp4(50 * 1024 * 1024 + 1, 45),
    requestHeaders: rawStageHeaders("raw-video-boundary", "raw-video-over", "video/mp4", "over.mp4", { durationSeconds: 45 }),
  });
  assert.equal(oversizedVideo.status, 413);
  assert.equal(oversizedVideo.body.error.code, "P0_INTAKE_VIDEO_SIZE_INVALID");
  assert.equal(videoEnv.FILES.drafts.size, 0);
  videoEnv.raw.close();
});

test("raw-binary-v1 staging differentiates missing headers, missing MIME, invalid MIME, and empty data", async () => {
  const env = database();
  const subjectId = "synthetic-raw-errors";
  seedSubject(env.raw, subjectId, "ROLE-OPERATIONS");
  const base = rawStageHeaders("raw-errors-submission", "raw-errors-upload", "image/png", "errors.png");

  const missingHeader = { ...base };
  delete missingHeader["x-p0-upload-key"];
  const missingHeaderResponse = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: syntheticPng(), requestHeaders: missingHeader,
  });
  assert.equal(missingHeaderResponse.status, 400);
  assert.equal(missingHeaderResponse.body.error.code, "P0_RAW_UPLOAD_HEADER_REQUIRED");

  const missingType = { ...base };
  delete missingType["content-type"];
  const missingTypeResponse = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: syntheticPng(), requestHeaders: missingType,
  });
  assert.equal(missingTypeResponse.status, 400);
  assert.equal(missingTypeResponse.body.error.code, "P0_FILE_TYPE_REQUIRED");

  const invalidTypeResponse = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: syntheticPng(), requestHeaders: { ...base, "content-type": "application/pdf" },
  });
  assert.equal(invalidTypeResponse.status, 415);
  assert.equal(invalidTypeResponse.body.error.code, "P0_INTAKE_MEDIA_TYPE_INVALID");

  const emptyResponse = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", rawBody: Buffer.alloc(0), requestHeaders: base,
  });
  assert.equal(emptyResponse.status, 400);
  assert.equal(emptyResponse.body.error.code, "P0_FILE_SIZE_INVALID");
  assert.equal(env.FILES.totalObjects(), 0);
  env.raw.close();
});

test("raw video duration ignores mvhd-like bytes inside mdat and validates the real movie header", async () => {
  const env = database();
  const subjectId = "synthetic-raw-mp4-boxes";
  seedSubject(env.raw, subjectId, "ROLE-OPERATIONS");
  const response = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT",
    rawBody: boxedMp4WithMdatDecoy(91),
    requestHeaders: rawStageHeaders("raw-boxes-submission", "raw-boxes-upload", "video/mp4", "duration.mp4", {
      mediaCategory: "intake_video",
    }),
  });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, "P0_INTAKE_VIDEO_DURATION_INVALID");
  assert.equal(env.FILES.totalObjects(), 0);
  env.raw.close();
});

async function stageVisualFixture(env, subjectId, submissionKey, uploadKey, {
  kind = "image", contentType = "image/jpeg", category = "front", durationSeconds = null, variant = 0,
} = {}) {
  const original = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT",
    form: stagedOperationFileForm(submissionKey, uploadKey, contentType,
      kind === "video" ? `${uploadKey}.mp4` : `${uploadKey}.jpg`, {
        mediaCategory: category, durationSeconds, variant,
      }),
  });
  assert.ok(original.status >= 200 && original.status < 300, JSON.stringify(original.body));
  const derivativeKind = kind === "video" ? "poster" : "thumbnail";
  const derivative = await call(env, subjectId, "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedDerivativeForm(submissionKey, uploadKey, derivativeKind),
  });
  assert.ok(derivative.status >= 200 && derivative.status < 300, JSON.stringify(derivative.body));
  return {
    kind, contentType, category, durationSeconds,
    uploadKey, sizeBytes: original.body.draftFile.sizeBytes,
  };
}

function completeIntake(overrides = {}) {
  return {
    vehicleType: "nissan_pickup",
    fullVin: "1N6AD0EV9FN700001",
    plate: "12 ایران 345 ب 67",
    businessDate: "2026-09-01",
    occurredAt: null,
    timeProvided: false,
    modelYear: 1404,
    color: "white",
    documents: ["none"],
    belongings: ["none"],
    media: [{ kind: "image", category: "front", contentType: "image/jpeg", durationSeconds: null }],
    ...overrides,
  };
}

test("new intake retry recovers its deterministic canonical vehicle without creating a second cycle", async () => {
  const env = database();
  seedSubject(env.raw, "retry-operator", "ROLE-OPERATIONS");
  const key = "synthetic-intake-recovery-key";
  const body = completeIntake({ fullVin: "1N6AD0EV9FN700099", plate: "19 ایران 841 ب 62" });
  const originalBatch = env.DB.batch.bind(env.DB);
  let batchCalls = 0;
  env.DB.batch = async (statements) => {
    batchCalls += 1;
    if (batchCalls === 2) throw new Error("synthetic post-canonical batch failure");
    return originalBatch(statements);
  };

  const interrupted = await call(env, "retry-operator", "/api/p0/vehicles", { method: "POST", key, body: structuredClone(body) });
  assert.equal(interrupted.status, 500);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicle_ownership_cycles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count, 0);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_command_receipts").get().count, 0);

  env.DB.batch = originalBatch;
  const recovered = await call(env, "retry-operator", "/api/p0/vehicles", { method: "POST", key, body: structuredClone(body) });
  assert.equal(recovered.status, 201);
  assert.equal(recovered.body.created, true);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicle_ownership_cycles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_command_receipts").get().count, 1);
});

test("pilot operations v2 requires a plate, follows up a missing VIN, filters active vehicles, and persists scoped reports and R2 files", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-v2", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-finance-v2", "ROLE-FINANCE");

  const intakeBody = completeIntake({
    fullVin: "",
    plate: "12 ایران 345 ب 67",
    documents: ["vehicle_card"],
    belongings: ["main_key", "spare_tire"],
  });
  const intake = await call(env, "synthetic-operations-v2", "/api/p0/vehicles", {
    method: "POST", body: intakeBody, key: "pilot-v2-intake-one",
  });
  assert.equal(intake.status, 201);
  assert.equal(intake.body.vehicle.plate, "12 ایران 345 ب 67");
  assert.equal(intake.body.vehicle.vin, null);
  assert.ok(intake.body.intakeKey);
  assert.equal(env.raw.prepare("SELECT time_provided FROM p0_vehicle_intakes_v2 WHERE id=?").get(intake.body.intakeKey).time_provided, 0);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intake_items WHERE intake_id=?").get(intake.body.intakeKey).count, 3);

  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_work_orders WHERE title='تکمیل شماره VIN'").get().count, 1);

  const intakeMedia = await call(env, "synthetic-operations-v2", "/api/p0/operation-files", {
    method: "POST", key: "pilot-v2-intake-media", form: operationFileForm("vehicle_intake", intake.body.intakeKey, "video/mp4", "synthetic-intake.mp4", { mediaCategory: "intake_video", durationSeconds: 30 }),
  });
  assert.equal(intakeMedia.status, 201);
  assert.match(intakeMedia.body.file.sha256, /^[0-9a-f]{64}$/);

  const report = await call(env, "synthetic-operations-v2", "/api/p0/quick-reports", {
    method: "POST", key: "pilot-v2-report-one", body: {
      businessDate: "2026-09-01", occurredAt: null, timeProvided: false, text: "گزارش سریع کاملاً مصنوعی",
    },
  });
  assert.equal(report.status, 201);
  assert.equal(report.body.report.status, "نیازمند تکمیل");
  const reportKey = report.body.report.reportKey;
  const audio = await call(env, "synthetic-operations-v2", "/api/p0/operation-files", {
    method: "POST", key: "pilot-v2-report-audio", form: operationFileForm("quick_report", reportKey),
  });
  assert.equal(audio.status, 201);
  assert.equal(env.FILES.objects.size, 2);

  const link = await call(env, "synthetic-operations-v2", `/api/p0/quick-reports/${encodeURIComponent(reportKey)}/links`, {
    method: "POST", key: "pilot-v2-report-link", body: { kind: "vehicle", entityKey: intake.body.vehicle.vehicleKey },
  });
  assert.equal(link.status, 200);
  assert.equal(link.body.status, "تکمیل‌شده");

  const persisted = await call(env, "synthetic-operations-v2", "/api/p0/quick-reports");
  assert.equal(persisted.status, 200);
  assert.equal(persisted.body.reports[0].status, "تکمیل‌شده");
  assert.equal(persisted.body.reports[0].files.length, 1);

  const forbidden = await call(env, "synthetic-finance-v2", "/api/p0/quick-reports");
  assert.equal(forbidden.status, 403);

  const workspace = await call(env, "synthetic-operations-v2", "/api/p0/workspace");
  assert.equal(workspace.status, 200);
  assert.equal(workspace.body.vehicles.length, 1);
  const cycleKey = workspace.body.vehicles[0].cycles[0].cycleKey;
  env.raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-09-02' WHERE id=?").run(cycleKey);
  const closedWorkspace = await call(env, "synthetic-operations-v2", "/api/p0/workspace");
  assert.equal(closedWorkspace.body.vehicles.length, 0);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("vehicle intake backend rejects incomplete plates, missing visual media, and audio-only media before mutation", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-intake-validation", "ROLE-OPERATIONS");
  const cases = [
    ["missing-plate", completeIntake({ plate: "" }), "P0_INVALID_PLATE"],
    ["incomplete-plate", completeIntake({ plate: "12 ب 34 ایران 5" }), "P0_INVALID_PLATE"],
    ["missing-media", completeIntake({ media: [] }), "P0_INTAKE_MEDIA_REQUIRED"],
    ["audio-only", completeIntake({ media: [{ kind: "audio", category: "intake_audio", contentType: "audio/webm" }] }), "P0_INTAKE_MEDIA_REQUIRED"],
    ["other-type-without-name", completeIntake({ vehicleType: "other", otherVehicleType: "" }), "P0_VALIDATION_ERROR"],
  ];
  for (const [key, body, code] of cases) {
    const response = await call(env, "synthetic-intake-validation", "/api/p0/vehicles", { method: "POST", key, body });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, code);
  }
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 0);
  env.raw.close();
});

test("vehicle intake accepts one photo, optional insurance expiry, custom vehicle type, and selectable other color without exposing the fuel PIN", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-photo-intake", "ROLE-OPERATIONS");
  const missingConditional = await call(env, "synthetic-photo-intake", "/api/p0/vehicles", {
    method: "POST", key: "photo-conditional-missing", body: completeIntake({
      fullVin: "1N6AD0EV9FN700110", plate: "11 ایران 344 ب 66", documents: ["insurance"],
    }),
  });
  assert.equal(missingConditional.status, 201, JSON.stringify(missingConditional.body));
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_work_orders WHERE vehicle_id=? AND title='اقدام فوری'")
    .get(missingConditional.body.vehicle.vehicleKey).count, 1);

  const pin = ["1", "2", "3", "4"].join("");
  const created = await call(env, "synthetic-photo-intake", "/api/p0/vehicles", {
    method: "POST", key: "photo-only-valid", body: completeIntake({
      fullVin: "1N6AD0EV9FN700111", vehicleType: "other", otherVehicleType: "خودروی سفارشی مصنوعی", color: "other",
      documents: ["insurance", "fuel_card", "technical_inspection"], insuranceExpiresOn: "2027-09-01",
      fuelCardPin: pin, technicalInspectionExpiresOn: "2027-08-01",
    }),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const detail = env.raw.prepare(`SELECT vehicle_type_code,vehicle_type_label,insurance_expires_on,
    length(fuel_card_pin) AS pin_length,technical_inspection_expires_on FROM p0_vehicle_intake_details WHERE intake_id=?`).get(created.body.intakeKey);
  assert.equal(detail.vehicle_type_code, "other");
  assert.equal(detail.vehicle_type_label, "خودروی سفارشی مصنوعی");
  assert.equal(detail.pin_length, 4);
  const photoUpload = await call(env, "synthetic-photo-intake", "/api/p0/operation-files", {
    method: "POST", key: "photo-only-upload", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "image/jpeg", "synthetic-intake-photo.jpg", { mediaCategory: "front" }),
  });
  assert.equal(photoUpload.status, 201);
  const recordedAudio = await call(env, "synthetic-photo-intake", "/api/p0/operation-files", {
    method: "POST", key: "intake-recorded-audio", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "audio/webm;codecs=opus", "synthetic-intake-audio.webm", { mediaCategory: "intake_audio" }),
  });
  assert.equal(recordedAudio.status, 201);
  assert.equal(env.FILES.objects.size, 2);
  const cycle = created.body.vehicle.cycles[0].cycleKey;
  const dossier = await call(env, "synthetic-photo-intake", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(created.body.vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle)}`);
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.intake.vehicleType.code, "other");
  assert.equal(dossier.body.intake.documents.find((item) => item.code === "fuel_card").note, "رمز ثبت شده: ••••");
  assert.equal("fuelCardPin" in dossier.body.intake, false);
  assert.equal(dossier.body.intake.files.find((item) => item.contentType.startsWith("image/")).mediaCategory, "front");
  assert.equal(dossier.body.intake.files.find((item) => item.contentType.startsWith("audio/")).mediaCategory, "intake_audio");
  assert.equal(dossier.body.intake.files.every((item) => item.verified), true);
  env.raw.close();
});

test("vehicle intake accepts one video without a photo and rejects an actual video longer than 90 seconds", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-video-intake", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-video-intake", "/api/p0/vehicles", {
    method: "POST", key: "video-only-valid", body: completeIntake({
      fullVin: "1N6AD0EV9FN700222", plate: "22 ایران 456 ج 78",
      media: [{ kind: "video", category: "intake_video", contentType: "video/mp4", durationSeconds: 30 }],
    }),
  });
  assert.equal(created.status, 201);
  const uploaded = await call(env, "synthetic-video-intake", "/api/p0/operation-files", {
    method: "POST", key: "video-only-upload", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "video/mp4", "synthetic-30-seconds.mp4", { mediaCategory: "intake_video", durationSeconds: 30 }),
  });
  assert.equal(uploaded.status, 201);
  const rejected = await call(env, "synthetic-video-intake", "/api/p0/operation-files", {
    method: "POST", key: "video-too-long-upload", form: operationFileForm("vehicle_intake", created.body.intakeKey,
      "video/mp4", "synthetic-too-long.mp4", { mediaCategory: "intake_video", durationSeconds: 90, encodedDurationSeconds: 91 }),
  });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body.error.code, "P0_INTAKE_VIDEO_DURATION_INVALID");
  assert.equal(env.FILES.objects.size, 1);
  env.raw.close();
});

test("vehicle intake enforces document and belonging choices and their none-received exclusivity", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-intake-selections", "ROLE-OPERATIONS");
  const cases = [
    ["documents-required", completeIntake({ documents: [] }), "P0_INTAKE_SELECTION_REQUIRED"],
    ["documents-exclusive", completeIntake({ documents: ["none", "vehicle_card"] }), "P0_INTAKE_NONE_CONFLICT"],
    ["belongings-required", completeIntake({ belongings: [] }), "P0_INTAKE_SELECTION_REQUIRED"],
    ["belongings-exclusive", completeIntake({ belongings: ["none", "main_key"] }), "P0_INTAKE_NONE_CONFLICT"],
  ];
  for (const [key, body, code] of cases) {
    const response = await call(env, "synthetic-intake-selections", "/api/p0/vehicles", { method: "POST", key, body });
    assert.equal(response.status, 400, key);
    assert.equal(response.body.error.code, code, key);
  }
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 0);
  env.raw.close();
});

test("special Iranian plates persist extensible types and canonical search returns active current cycles only", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-special-plates", "ROLE-OPERATIONS");
  const diplomatic = await call(env, "synthetic-special-plates", "/api/p0/vehicles", {
    method: "POST", key: "special-diplomatic", body: completeIntake({
      fullVin: "1N6AD0EV9FN700301", plate: "12 D 345 ایران 22", vehicleType: "kmc_t8",
    }),
  });
  const government = await call(env, "synthetic-special-plates", "/api/p0/vehicles", {
    method: "POST", key: "special-government", body: completeIntake({
      fullVin: "1N6AD0EV9FN700302", plate: "13 الف 456 ایران 33", vehicleType: "kmc_t9",
    }),
  });
  const military = await call(env, "synthetic-special-plates", "/api/p0/vehicles", {
    method: "POST", key: "special-military", body: completeIntake({
      fullVin: "1N6AD0EV9FN700303", plate: "14 ش 567 ایران 44", vehicleType: "roniz",
    }),
  });
  assert.equal(diplomatic.status, 201);
  assert.equal(government.status, 201);
  assert.equal(military.status, 201);
  const profiles = env.raw.prepare("SELECT plate_type_code FROM vehicle_plate_assignment_profiles ORDER BY plate_type_code").all();
  assert.deepEqual(profiles.map((row) => row.plate_type_code), ["diplomatic", "government", "military"]);

  const vin = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=vin&q=fn70030");
  assert.equal(vin.status, 200);
  assert.equal(vin.body.vehicles.length, 3);
  assert.equal(vin.body.vehicles[0].vin, vin.body.vehicles[0].vin.toUpperCase());
  const plateCode = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=plate&iranCode=22");
  assert.equal(plateCode.body.vehicles.length, 1);
  assert.equal(plateCode.body.vehicles[0].plateType, "diplomatic");
  const type = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=vehicle_type&vehicleType=kmc_t9");
  assert.equal(type.body.vehicles.length, 1);
  assert.equal(type.body.vehicles[0].vehicleKey, government.body.vehicle.vehicleKey);

  const closedCycle = diplomatic.body.vehicle.cycles[0].cycleKey;
  env.raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-09-02' WHERE id=?").run(closedCycle);
  const closedSearch = await call(env, "synthetic-special-plates", "/api/p0/vehicles/search?by=vin&q=FN700301");
  assert.equal(closedSearch.body.vehicles.length, 0);
  const closedDossier = await call(env, "synthetic-special-plates", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(diplomatic.body.vehicle.vehicleKey)}&cycle=${encodeURIComponent(closedCycle)}`);
  assert.equal(closedDossier.status, 403);
  env.raw.close();
});

test("insurance follow-up is urgent, cycle-scoped, and idempotent", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-insurance-follow-up", "ROLE-OPERATIONS");
  const body = completeIntake({
    fullVin: "1N6AD0EV9FN700401", plate: "15 ش 568 ایران 45", documents: ["insurance"],
    documentFollowUps: ["insurance"],
  });
  const first = await call(env, "synthetic-insurance-follow-up", "/api/p0/vehicles", { method: "POST", key: "insurance-idempotent", body });
  const replay = await call(env, "synthetic-insurance-follow-up", "/api/p0/vehicles", { method: "POST", key: "insurance-idempotent", body });
  assert.equal(first.status, 201);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  const task = env.raw.prepare("SELECT title,priority,vehicle_id,ownership_cycle_id FROM p0_work_orders WHERE title='اقدام فوری'").all();
  assert.equal(task.length, 1);
  assert.equal(task[0].priority, "فوری");
  assert.equal(task[0].vehicle_id, first.body.vehicle.vehicleKey);
  assert.equal(task[0].ownership_cycle_id, first.body.vehicle.cycles[0].cycleKey);
  const commandStatus = await call(env, "synthetic-insurance-follow-up", "/api/p0/commands/status?type=p0.vehicle.find_or_create&key=insurance-idempotent");
  assert.equal(commandStatus.status, 200);
  assert.equal(commandStatus.body.state, "completed");
  assert.equal(commandStatus.body.result.intakeKey, first.body.intakeKey);
  const workspace = await call(env, "synthetic-insurance-follow-up", "/api/p0/workspace");
  assert.equal(workspace.body.vehicles[0].openActionCount, 1);
  assert.equal(workspace.body.vehicles[0].urgentActionCount, 1);
  env.raw.close();
});

test("intake edits are audited and vehicle archive is backend-restricted and non-destructive", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-archive-operations", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-archive-management", "ROLE-MANAGEMENT");
  const created = await call(env, "synthetic-archive-operations", "/api/p0/vehicles", {
    method: "POST", key: "archive-intake", body: completeIntake({ fullVin: "1N6AD0EV9FN700501", plate: "16 ب 569 ایران 46" }),
  });
  const edit = await call(env, "synthetic-archive-operations", `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
    method: "POST", key: "intake-edit", body: { description: "توضیح ویرایش‌شده مصنوعی" },
  });
  assert.equal(edit.status, 200);
  assert.equal(env.raw.prepare("SELECT description FROM p0_vehicle_intake_details WHERE intake_id=?").get(created.body.intakeKey).description, "توضیح ویرایش‌شده مصنوعی");
  const forbidden = await call(env, "synthetic-archive-operations", `/api/p0/vehicles/${encodeURIComponent(created.body.vehicle.vehicleKey)}/archive`, {
    method: "POST", key: "archive-forbidden", body: { reason: "آزمون مصنوعی" },
  });
  assert.equal(forbidden.status, 403);
  const archived = await call(env, "synthetic-archive-management", `/api/p0/vehicles/${encodeURIComponent(created.body.vehicle.vehicleKey)}/archive`, {
    method: "POST", key: "archive-allowed", body: { reason: "آزمون مصنوعی بایگانی" },
  });
  assert.equal(archived.status, 200);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles WHERE id=?").get(created.body.vehicle.vehicleKey).count, 1);
  assert.equal(env.raw.prepare("SELECT sold FROM vehicles WHERE id=?").get(created.body.vehicle.vehicleKey).sold, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action IN ('vehicle_intake_updated','vehicle_archived')").get().count, 2);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("staged intake media is immediate, derivative-gated, idempotent, range-readable, and timeline-grouped", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-staged-media", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-staged-media", "/api/p0/vehicles", {
    method: "POST", key: "staged-media-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700601", plate: "61 ب 601 ایران 61",
    }),
  });
  assert.equal(created.status, 201);
  const submissionKey = "synthetic-staged-submission";
  const baselineDraftObjects = env.FILES.drafts.size;

  const photoStage = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "photo-front", "image/jpeg", "front.jpg"),
  });
  assert.equal(photoStage.status, 201);
  assert.equal(photoStage.body.draftFile.state, "staged");
  assert.equal(photoStage.body.draftFile.mediaCategory, "front");
  assert.match(photoStage.body.draftFile.sha256, /^[0-9a-f]{64}$/);
  assert.equal(env.FILES.drafts.size, baselineDraftObjects + 1);

  const photoReplay = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "photo-front", "image/jpeg", "front.jpg"),
  });
  assert.equal(photoReplay.status, 200);
  assert.equal(photoReplay.body.replayed, true);
  assert.equal(env.FILES.drafts.size, baselineDraftObjects + 1);

  const collision = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "photo-front", "image/jpeg", "front.jpg", {
      content: Buffer.concat([syntheticJpeg(), Buffer.from([1])]),
    }),
  });
  assert.equal(collision.status, 409);
  assert.equal(collision.body.error.code, "P0_IDEMPOTENCY_CONFLICT");

  const prematureFinalize = await call(env, "synthetic-staged-media", "/api/p0/operation-files/finalize", {
    method: "POST", key: "finalize-photo", body: {
      submissionKey, uploadKey: "photo-front", sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(prematureFinalize.status, 409);
  assert.equal(prematureFinalize.body.error.code, "P0_MEDIA_DERIVATIVE_REQUIRED");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_operation_files").get().count, 0);

  const thumbnail = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedDerivativeForm(submissionKey, "photo-front", "thumbnail"),
  });
  assert.equal(thumbnail.status, 201);
  assert.equal(thumbnail.body.draftFile.derivativeKind, "thumbnail");
  const photoFinalize = await call(env, "synthetic-staged-media", "/api/p0/operation-files/finalize", {
    method: "POST", key: "finalize-photo", body: {
      submissionKey, uploadKey: "photo-front", sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(photoFinalize.status, 201);
  assert.match(photoFinalize.body.file.thumbnailHref, /\/thumbnail$/);
  assert.equal(photoFinalize.body.file.posterHref, null);

  const videoStage = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "intake-video", "video/mp4", "intake.mp4", {
      mediaCategory: "intake_video", durationSeconds: 30,
    }),
  });
  assert.equal(videoStage.status, 201);
  const poster = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedDerivativeForm(submissionKey, "intake-video", "poster"),
  });
  assert.equal(poster.status, 201);
  const videoFinalize = await call(env, "synthetic-staged-media", "/api/p0/operation-files/finalize", {
    method: "POST", key: "finalize-video", body: {
      submissionKey, uploadKey: "intake-video", sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(videoFinalize.status, 201);
  assert.match(videoFinalize.body.file.posterHref, /\/poster$/);
  assert.equal(videoFinalize.body.file.thumbnailHref, null);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_operation_files WHERE deleted_at IS NULL").get().count, 2);
  assert.equal(env.FILES.drafts.size, baselineDraftObjects + 4);

  const finalReplay = await call(env, "synthetic-staged-media", "/api/p0/operation-files/finalize", {
    method: "POST", key: "finalize-video", body: {
      submissionKey, uploadKey: "intake-video", sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(finalReplay.status, 200);
  assert.equal(finalReplay.body.replayed, true);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_operation_files").get().count, 2);

  const thumbnailRange = await call(env, "synthetic-staged-media", photoFinalize.body.file.thumbnailHref, {
    requestHeaders: { range: "bytes=0-3" },
  });
  assert.equal(thumbnailRange.status, 206);
  assert.equal(thumbnailRange.headers.get("accept-ranges"), "bytes");
  assert.equal(thumbnailRange.headers.get("content-range"), "bytes 0-3/20");
  assert.equal(thumbnailRange.body, "RIFF");
  const invalidRange = await call(env, "synthetic-staged-media", photoFinalize.body.file.downloadHref, {
    requestHeaders: { range: "bytes=999-1000" },
  });
  assert.equal(invalidRange.status, 416);
  assert.match(invalidRange.headers.get("content-range"), /^bytes \*\//);

  const inventory = await call(env, "synthetic-staged-media", "/api/p0/workspace");
  assert.equal(inventory.status, 200);
  assert.equal(inventory.body.vehicles.length, 1);
  assert.match(inventory.body.vehicles[0].thumbnailHref, /\/thumbnail$/);

  const dossier = await call(env, "synthetic-staged-media", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(created.body.vehicle.vehicleKey)}&cycle=${encodeURIComponent(created.body.vehicle.cycles[0].cycleKey)}`);
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.intake.files.length, 2);
  assert.equal(dossier.body.intake.files.every((file) => file.downloadHref.endsWith("/content")), true);
  assert.equal(dossier.body.intake.files.find((file) => file.contentType.startsWith("image/")).thumbnailHref.endsWith("/thumbnail"), true);
  assert.equal(dossier.body.intake.files.find((file) => file.contentType.startsWith("video/")).posterHref.endsWith("/poster"), true);
  const mediaEvents = dossier.body.timeline.filter((event) => event.action === "intake_media_recorded");
  assert.equal(mediaEvents.length, 1);
  assert.equal(mediaEvents[0].detail.photoCount, 1);
  assert.equal(mediaEvents[0].detail.videoCount, 1);
  assert.equal(mediaEvents[0].detail.fileCount, 2);
  assert.equal(dossier.body.timeline.some((event) => event.action === "operation_file_available"), false);

  const beforeDeleteObjects = env.FILES.totalObjects();
  const archivedFile = await call(env, "synthetic-staged-media", `/api/p0/operation-files/${encodeURIComponent(photoFinalize.body.file.fileKey)}/delete`, {
    method: "POST", key: "archive-staged-photo", body: { reason: "fixture replacement" },
  });
  assert.equal(archivedFile.status, 200);
  assert.equal(archivedFile.body.r2Preserved, true);
  assert.equal(env.FILES.totalObjects(), beforeDeleteObjects);
  assert.ok(env.raw.prepare("SELECT deleted_at FROM p0_operation_files WHERE id=?").get(photoFinalize.body.file.fileKey).deleted_at);

  const oversizedPhoto = await call(env, "synthetic-staged-media", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "oversized-photo", "image/jpeg", "oversized.jpg", {
      content: Buffer.alloc(15 * 1024 * 1024 + 1, 1),
    }),
  });
  assert.equal(oversizedPhoto.status, 413);
  assert.equal(oversizedPhoto.body.error.code, "P0_INTAKE_PHOTO_SIZE_INVALID");
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("vehicle creation rejects unstaged and forged visual manifests before any D1 vehicle mutation", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-forged-manifest", "ROLE-OPERATIONS");
  const unstaged = await call(env, "synthetic-forged-manifest", "/api/p0/vehicles", {
    method: "POST", key: "unstaged-manifest-create", body: completeIntake({
      fullVin: "1N6AD0EV9FN700610", plate: "10 ب 610 ایران 10",
      media: [{ kind: "image", category: "front", contentType: "image/jpeg", durationSeconds: null,
        uploadKey: "forged-upload-key", sizeBytes: syntheticJpeg().length }],
    }),
  });
  assert.equal(unstaged.status, 409);
  assert.equal(unstaged.body.error.code, "P0_STAGED_MEDIA_REQUIRED");
  for (const table of ["vehicles", "vehicle_ownership_cycles", "p0_vehicle_intakes_v2", "p0_command_receipts"]) {
    assert.equal(env.raw.prepare(`SELECT COUNT(*) count FROM ${table}`).get().count, 0, table);
  }

  const submissionKey = "forged-size-create";
  const staged = await stageVisualFixture(env, "synthetic-forged-manifest", submissionKey, "forged-size-upload");
  const forgedSize = await call(env, "synthetic-forged-manifest", "/api/p0/vehicles", {
    method: "POST", key: submissionKey, body: completeIntake({
      fullVin: "1N6AD0EV9FN700611", plate: "11 ب 611 ایران 11",
      media: [{ ...staged, sizeBytes: staged.sizeBytes + 1 }],
    }),
  });
  assert.equal(forgedSize.status, 409);
  assert.equal(forgedSize.body.error.code, "P0_STAGED_MEDIA_REQUIRED");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 0);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count, 0);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_command_receipts").get().count, 0);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("staging accepts valid image and video signatures but rejects content-type spoofing", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-media-signature", "ROLE-OPERATIONS");
  const submissionKey = "signature-validation-submission";
  const jpeg = await stageVisualFixture(env, "synthetic-media-signature", submissionKey, "valid-jpeg-upload");
  assert.equal(jpeg.contentType, "image/jpeg");
  const png = await call(env, "synthetic-media-signature", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "valid-png-upload", "image/png", "valid.png", {
      content: Buffer.concat([syntheticPng(), Buffer.alloc(171 - syntheticPng().length)]),
    }),
  });
  assert.equal(png.status, 201);
  assert.equal(png.body.draftFile.sizeBytes, 171);
  const video = await call(env, "synthetic-media-signature", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "valid-video-upload", "video/mp4", "valid.mp4", {
      mediaCategory: "intake_video", durationSeconds: 37,
    }),
  });
  assert.equal(video.status, 201);
  assert.equal(video.body.draftFile.durationSeconds, 37);

  const tooLongVideo = await call(env, "synthetic-media-signature", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "too-long-video-upload", "video/mp4", "too-long.mp4", {
      mediaCategory: "intake_video", durationSeconds: 91,
    }),
  });
  assert.equal(tooLongVideo.status, 400);
  assert.equal(tooLongVideo.body.error.code, "P0_INTAKE_VIDEO_DURATION_INVALID");

  const objectsBeforeSpoof = env.FILES.totalObjects();
  const spoofed = await call(env, "synthetic-media-signature", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm(submissionKey, "spoofed-jpeg-upload", "image/jpeg", "spoofed.jpg", {
      content: Buffer.from("GIF89a-not-a-jpeg", "ascii"),
    }),
  });
  assert.equal(spoofed.status, 415);
  assert.equal(spoofed.body.error.code, "P0_INTAKE_MEDIA_SIGNATURE_INVALID");
  assert.equal(env.FILES.totalObjects(), objectsBeforeSpoof);
  env.raw.close();
});

test("soft deletion refuses the final visual intake file and permits replacement without deleting R2", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-last-visual", "ROLE-OPERATIONS");
  const submissionKey = "last-visual-intake";
  const created = await call(env, "synthetic-last-visual", "/api/p0/vehicles", {
    method: "POST", key: submissionKey, body: completeIntake({
      fullVin: "1N6AD0EV9FN700620", plate: "20 ب 620 ایران 20",
    }),
  });
  assert.equal(created.status, 201);
  const first = await call(env, "synthetic-last-visual", "/api/p0/operation-files/finalize", {
    method: "POST", key: "last-visual-finalize", body: {
      submissionKey, uploadKey: `${submissionKey}-media-0`, sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(first.status, 201);
  const objectCount = env.FILES.totalObjects();
  const rejected = await call(env, "synthetic-last-visual", `/api/p0/operation-files/${encodeURIComponent(first.body.file.fileKey)}/delete`, {
    method: "POST", key: "reject-last-visual-delete", body: { reason: "fixture must retain one visual" },
  });
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.error.code, "P0_INTAKE_MEDIA_REQUIRED");
  assert.equal(env.raw.prepare("SELECT deleted_at FROM p0_operation_files WHERE id=?").get(first.body.file.fileKey).deleted_at, null);
  assert.equal(env.FILES.totalObjects(), objectCount);

  const replacementSubmission = "last-visual-replacement-submission";
  await stageVisualFixture(env, "synthetic-last-visual", replacementSubmission, "replacement-rear-upload", {
    category: "rear", variant: 1,
  });
  const replacement = await call(env, "synthetic-last-visual", "/api/p0/operation-files/finalize", {
    method: "POST", key: "replacement-rear-finalize", body: {
      submissionKey: replacementSubmission, uploadKey: "replacement-rear-upload", sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(replacement.status, 201);
  const beforeAllowedDelete = env.FILES.totalObjects();
  const allowed = await call(env, "synthetic-last-visual", `/api/p0/operation-files/${encodeURIComponent(first.body.file.fileKey)}/delete`, {
    method: "POST", key: "allow-replaced-visual-delete", body: { reason: "fixture replacement confirmed" },
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.r2Preserved, true);
  assert.equal(env.FILES.totalObjects(), beforeAllowedDelete);
  assert.equal(env.raw.prepare(`SELECT COUNT(*) count FROM p0_operation_files WHERE source_id=?
    AND deleted_at IS NULL AND (content_type LIKE 'image/%' OR content_type LIKE 'video/%')`).get(created.body.intakeKey).count, 1);
  env.raw.close();
});

test("organization-scoped workspace and dossier cannot disclose another organization's intake", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-tenant-a", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-tenant-b", "ROLE-OPERATIONS", "organization", "synthetic-other-org", "synthetic-other-org");
  const created = await call(env, "synthetic-tenant-a", "/api/p0/vehicles", {
    method: "POST", key: "tenant-a-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700630", plate: "30 ب 630 ایران 30",
      description: "محرمانه سازمان الف",
    }),
  });
  assert.equal(created.status, 201);
  const vehicleKey = created.body.vehicle.vehicleKey;
  const cycleKey = created.body.vehicle.cycles[0].cycleKey;

  const otherWorkspace = await call(env, "synthetic-tenant-b", "/api/p0/workspace");
  assert.equal(otherWorkspace.status, 200);
  assert.deepEqual(otherWorkspace.body.vehicles, []);
  assert.equal(otherWorkspace.body.actionCenter.tasks.length, 0);
  assert.equal(otherWorkspace.body.actionCenter.vehiclesRequiringAction.length, 0);
  assert.doesNotMatch(JSON.stringify(otherWorkspace.body), new RegExp(vehicleKey));
  assert.doesNotMatch(JSON.stringify(otherWorkspace.body), /محرمانه سازمان الف/);

  const otherDossier = await call(env, "synthetic-tenant-b", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}`);
  assert.equal(otherDossier.status, 404);
  assert.equal(otherDossier.body.error.code, "P0_RESOURCE_NOT_FOUND");
  assert.doesNotMatch(JSON.stringify(otherDossier.body), /محرمانه سازمان الف/);
  env.raw.close();
});

test("create idempotency fingerprints reject nested document and staged-media changes under one key", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-nested-idempotency", "ROLE-OPERATIONS");
  const key = "nested-create-idempotency";
  const initialBody = completeIntake({
    fullVin: "1N6AD0EV9FN700640", plate: "40 ب 640 ایران 40", documents: ["none"],
  });
  const first = await call(env, "synthetic-nested-idempotency", "/api/p0/vehicles", {
    method: "POST", key, body: initialBody,
  });
  assert.equal(first.status, 201);
  const documentConflict = await call(env, "synthetic-nested-idempotency", "/api/p0/vehicles", {
    method: "POST", key, body: { ...initialBody, documents: ["vehicle_card"] },
  });
  assert.equal(documentConflict.status, 409);
  assert.equal(documentConflict.body.error.code, "P0_IDEMPOTENCY_CONFLICT");

  const alternate = await stageVisualFixture(env, "synthetic-nested-idempotency", key, "alternate-rear-media", {
    category: "rear", variant: 2,
  });
  const mediaConflict = await call(env, "synthetic-nested-idempotency", "/api/p0/vehicles", {
    method: "POST", key, body: { ...initialBody, media: [alternate] },
  });
  assert.equal(mediaConflict.status, 409);
  assert.equal(mediaConflict.body.error.code, "P0_IDEMPOTENCY_CONFLICT");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_command_receipts WHERE command_type='p0.vehicle.find_or_create'").get().count, 1);
  assert.deepEqual(env.raw.prepare(`SELECT item_code FROM p0_vehicle_intake_items
    WHERE intake_id=? AND category='document' AND deleted_at IS NULL`).all(first.body.intakeKey).map((row) => row.item_code), ["none"]);
  env.raw.close();
});

test("a full intake edit without optional-time fields preserves the existing Tehran entry instant", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-preserve-edit-time", "ROLE-OPERATIONS");
  const occurredAt = "2026-09-01T17:37:00.000Z";
  const created = await call(env, "synthetic-preserve-edit-time", "/api/p0/vehicles", {
    method: "POST", key: "preserve-time-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700650", plate: "50 ب 650 ایران 50", occurredAt, timeProvided: true,
    }),
  });
  assert.equal(created.status, 201);
  const edited = await call(env, "synthetic-preserve-edit-time", `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
    method: "POST", key: "preserve-time-edit", body: { color: "red", description: "زمان قبلی باید حفظ شود" },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.timeProvided, true);
  assert.equal(edited.body.occurredAt, occurredAt);
  const stored = env.raw.prepare("SELECT occurred_at_utc,time_provided FROM p0_vehicle_intakes_v2 WHERE id=?").get(created.body.intakeKey);
  assert.equal(stored.occurred_at_utc, occurredAt);
  assert.equal(stored.time_provided, 1);
  env.raw.close();
});

test("complete intake editing preserves the vehicle and cycle, masks secrets, and keeps follow-ups idempotent", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-full-edit", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-full-edit", "/api/p0/vehicles", {
    method: "POST", key: "full-edit-intake", body: completeIntake({
      fullVin: "", plate: "62 ج 602 ایران 62", documents: ["none"], belongings: ["none"],
      description: "توضیح اولیه",
    }),
  });
  assert.equal(created.status, 201);
  const vehicleKey = created.body.vehicle.vehicleKey;
  const cycleKey = created.body.vehicle.cycles[0].cycleKey;
  const before = {
    vehicles: env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count,
    cycles: env.raw.prepare("SELECT COUNT(*) count FROM vehicle_ownership_cycles").get().count,
    intakes: env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count,
  };
  const body = {
    vehicleType: "other",
    otherVehicleType: "خودروی ویرایش‌شده مصنوعی",
    fullVin: "1n6ad0ev9fn700777",
    plate: "77 D 321 ایران 12",
    modelYear: 1402,
    color: "red",
    businessDate: "2026-09-02",
    occurredAt: "2026-09-02T17:37:00.000Z",
    timeProvided: true,
    documents: ["insurance", "fuel_card"],
    belongings: ["main_key", "jack"],
    documentFollowUps: ["vehicle_card"],
    insuranceExpiresOn: "2027-09-02",
    fuelCardPin: "9876",
    technicalInspectionExpiresOn: null,
    description: "توضیحات فارسی سالم؛ بدون خرابی نویسه‌ها",
  };
  const updated = await call(env, "synthetic-full-edit", `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
    method: "POST", key: "full-intake-edit", body,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.vehicleKey, vehicleKey);
  assert.equal(updated.body.cycleKey, cycleKey);
  assert.equal(updated.body.fullVin, "1N6AD0EV9FN700777");
  assert.equal(updated.body.timeProvided, true);
  assert.deepEqual({
    vehicles: env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count,
    cycles: env.raw.prepare("SELECT COUNT(*) count FROM vehicle_ownership_cycles").get().count,
    intakes: env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count,
  }, before);

  const storedVehicle = env.raw.prepare("SELECT name,plate,model_year,color FROM vehicles WHERE id=?").get(vehicleKey);
  assert.equal(storedVehicle.name, body.otherVehicleType);
  assert.equal(storedVehicle.plate, "12 ایران 321 D 77");
  assert.equal(storedVehicle.model_year, 1402);
  assert.equal(storedVehicle.color, "قرمز");
  const storedIdentity = env.raw.prepare("SELECT full_vin,identity_status FROM vehicle_asset_identities WHERE vehicle_id=?").get(vehicleKey);
  assert.equal(storedIdentity.full_vin, "1N6AD0EV9FN700777");
  assert.equal(storedIdentity.identity_status, "تأییدشده");
  const storedIntake = env.raw.prepare("SELECT business_date,occurred_at_utc,time_provided FROM p0_vehicle_intakes_v2 WHERE id=?").get(created.body.intakeKey);
  assert.equal(storedIntake.business_date, body.businessDate);
  assert.equal(storedIntake.occurred_at_utc, body.occurredAt);
  assert.equal(storedIntake.time_provided, 1);
  const detail = env.raw.prepare(`SELECT vehicle_type_code,vehicle_type_label,description,insurance_expires_on,
    fuel_card_pin,technical_inspection_expires_on FROM p0_vehicle_intake_details WHERE intake_id=?`).get(created.body.intakeKey);
  assert.equal(detail.vehicle_type_code, "other");
  assert.equal(detail.vehicle_type_label, body.otherVehicleType);
  assert.equal(detail.description, body.description);
  assert.equal(detail.insurance_expires_on, body.insuranceExpiresOn);
  assert.equal(detail.fuel_card_pin, body.fuelCardPin);
  assert.equal(detail.technical_inspection_expires_on, null);
  const itemCodes = env.raw.prepare(`SELECT category,item_code FROM p0_vehicle_intake_items
    WHERE intake_id=? AND deleted_at IS NULL ORDER BY category,item_code`).all(created.body.intakeKey);
  assert.deepEqual(itemCodes.map((item) => `${item.category}:${item.item_code}`), [
    "belonging:jack", "belonging:main_key", "document:fuel_card", "document:insurance",
  ]);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_work_orders WHERE vehicle_id=? AND title='پیگیری کارت خودرو'").get(vehicleKey).count, 1);
  assert.equal(env.raw.prepare("SELECT status FROM p0_work_orders WHERE vehicle_id=? AND title='اقدام فوری'").get(vehicleKey).status, "لغو شده");

  const replay = await call(env, "synthetic-full-edit", `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
    method: "POST", key: "full-intake-edit", body,
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_work_orders WHERE vehicle_id=? AND title='پیگیری کارت خودرو'").get(vehicleKey).count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE entity_id=? AND action='vehicle_intake_updated'").get(created.body.intakeKey).count, 1);

  const dossier = await call(env, "synthetic-full-edit", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}`);
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.vehicle.vehicleKey, vehicleKey);
  assert.equal(dossier.body.vehicle.vin, "1N6AD0EV9FN700777");
  assert.equal(dossier.body.vehicle.modelYear, 1402);
  assert.equal(dossier.body.vehicle.color, "قرمز");
  assert.equal(dossier.body.intake.description, body.description);
  assert.equal(dossier.body.intake.insuranceExpiresOn, body.insuranceExpiresOn);
  assert.equal(dossier.body.intake.fuelCardPinSet, true);
  assert.deepEqual(dossier.body.intake.documentFollowUps, ["vehicle_card"]);
  assert.doesNotMatch(JSON.stringify(dossier.body), /9876/);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("new-intake rejects an already-active VIN and preserves the current intake for explicit editing", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-active-intake", "ROLE-OPERATIONS");
  const original = completeIntake({
    fullVin: "1N6AD0EV9FN700881", plate: "81 ب 881 ایران 81",
    documents: ["vehicle_card"], description: "پذیرش جاری مصنوعی",
  });
  const created = await call(env, "synthetic-active-intake", "/api/p0/vehicles", {
    method: "POST", key: "active-intake-original", body: original,
  });
  assert.equal(created.status, 201);

  const duplicate = await call(env, "synthetic-active-intake", "/api/p0/vehicles", {
    method: "POST", key: "active-intake-duplicate", body: {
      ...original, documents: ["green_title"], description: "نباید روی پذیرش جاری نوشته شود",
    },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, "P0_ACTIVE_INTAKE_EDIT_REQUIRED");
  assert.deepEqual({
    vehicles: env.raw.prepare("SELECT COUNT(*) count FROM vehicles").get().count,
    cycles: env.raw.prepare("SELECT COUNT(*) count FROM vehicle_ownership_cycles").get().count,
    intakes: env.raw.prepare("SELECT COUNT(*) count FROM p0_vehicle_intakes_v2").get().count,
  }, { vehicles: 1, cycles: 1, intakes: 1 });
  assert.equal(env.raw.prepare("SELECT description FROM p0_vehicle_intake_details WHERE intake_id=?")
    .get(created.body.intakeKey).description, original.description);
  assert.deepEqual(env.raw.prepare(`SELECT item_code FROM p0_vehicle_intake_items
    WHERE intake_id=? AND category='document' AND deleted_at IS NULL ORDER BY item_code`)
    .all(created.body.intakeKey).map((row) => row.item_code), ["vehicle_card"]);
  env.raw.close();
});

test("nested intake changes conflict when an idempotency key is reused", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-nested-fingerprint", "ROLE-OPERATIONS");
  const key = "nested-intake-fingerprint";
  const original = completeIntake({
    fullVin: "1N6AD0EV9FN700882", plate: "82 ج 882 ایران 82", documents: ["vehicle_card"],
  });
  const created = await call(env, "synthetic-nested-fingerprint", "/api/p0/vehicles", {
    method: "POST", key, body: original,
  });
  assert.equal(created.status, 201);
  const conflict = await call(env, "synthetic-nested-fingerprint", "/api/p0/vehicles", {
    method: "POST", key, body: { ...original, documents: ["green_title"] },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, "P0_IDEMPOTENCY_CONFLICT");
  assert.deepEqual(env.raw.prepare(`SELECT item_code FROM p0_vehicle_intake_items
    WHERE intake_id=? AND category='document' AND deleted_at IS NULL`)
    .all(created.body.intakeKey).map((row) => row.item_code), ["vehicle_card"]);
  env.raw.close();
});

test("confirmed automatic and manual intake follow-ups reopen idempotently while their condition remains", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-follow-up-reopen", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-follow-up-reopen", "/api/p0/vehicles", {
    method: "POST", key: "follow-up-reopen-intake", body: completeIntake({
      fullVin: "", plate: "83 د 883 ایران 83", documents: ["none"], belongings: ["none"],
      documentFollowUps: ["vehicle_card"],
    }),
  });
  assert.equal(created.status, 201);
  const before = env.raw.prepare("SELECT id,title,status FROM p0_work_orders WHERE vehicle_id=? ORDER BY id")
    .all(created.body.vehicle.vehicleKey);
  assert.deepEqual(new Set(before.map((row) => row.title)), new Set(["تکمیل شماره VIN", "اقدام فوری", "پیگیری کارت خودرو"]));
  env.raw.prepare("UPDATE p0_work_orders SET status='تأیید شده' WHERE vehicle_id=?")
    .run(created.body.vehicle.vehicleKey);

  const updated = await call(env, "synthetic-follow-up-reopen",
    `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
      method: "POST", key: "follow-up-reopen-edit", body: { documentFollowUps: ["vehicle_card"] },
    });
  assert.equal(updated.status, 200);
  const after = env.raw.prepare("SELECT id,title,status FROM p0_work_orders WHERE vehicle_id=? ORDER BY id")
    .all(created.body.vehicle.vehicleKey);
  assert.equal(after.length, before.length);
  assert.deepEqual(after.map((row) => row.id), before.map((row) => row.id));
  assert.ok(after.every((row) => row.status === "واگذار شده"));
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("legacy archive route cannot mutate an active vehicle owned by another organization", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-org-a-operations", "ROLE-OPERATIONS", "organization", "synthetic-org-a", "synthetic-org-a");
  seedSubject(env.raw, "synthetic-org-b-management", "ROLE-MANAGEMENT", "organization", "synthetic-org-b", "synthetic-org-b");
  const created = await call(env, "synthetic-org-a-operations", "/api/p0/vehicles", {
    method: "POST", key: "cross-org-archive-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700884", plate: "84 س 884 ایران 84",
    }),
  });
  assert.equal(created.status, 201);
  const vehicleKey = created.body.vehicle.vehicleKey;
  const cycleKey = created.body.vehicle.cycles[0].cycleKey;
  const denied = await call(env, "synthetic-org-b-management",
    `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/archive`, {
      method: "POST", key: "cross-org-archive-denied", body: { reason: "نباید مجاز باشد" },
    });
  assert.equal(denied.status, 404);
  assert.equal(env.raw.prepare("SELECT sold FROM vehicles WHERE id=?").get(vehicleKey).sold, 0);
  assert.equal(env.raw.prepare("SELECT status FROM vehicle_ownership_cycles WHERE id=?").get(cycleKey).status, "فعال");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE entity_id=? AND action='vehicle_archived'")
    .get(vehicleKey).count, 0);
  env.raw.close();
});

test("workspace scopes offline drafts opaquely and computes my tasks from assignee identity without disclosing it", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-my-task-owner", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-other-operator", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-my-task-owner", "/api/p0/vehicles", {
    method: "POST", key: "my-task-intake", body: completeIntake({
      fullVin: "", plate: "91 ب 191 ایران 91", documents: ["none"], belongings: ["none"],
    }),
  });
  assert.equal(created.status, 201);

  const ownerWorkspace = await call(env, "synthetic-my-task-owner", "/api/p0/workspace");
  assert.equal(ownerWorkspace.status, 200);
  assert.ok(ownerWorkspace.body.actionCenter.myTasks.length >= 2);
  assert.ok(ownerWorkspace.body.actionCenter.myTasks.every((task) => task.vehicleKey === created.body.vehicle.vehicleKey));
  assert.doesNotMatch(JSON.stringify(ownerWorkspace.body.actionCenter), /assigneeKey/);
  assert.match(ownerWorkspace.body.draftScope.scopeKey, /^P0-DRAFT-SCOPE-[0-9a-f]{32}$/);
  assert.doesNotMatch(ownerWorkspace.body.draftScope.scopeKey, /synthetic-my-task-owner|synthetic-org/);

  const otherWorkspace = await call(env, "synthetic-other-operator", "/api/p0/workspace");
  assert.notEqual(otherWorkspace.body.draftScope.scopeKey, ownerWorkspace.body.draftScope.scopeKey);
  assert.equal(otherWorkspace.body.actionCenter.myTasks.length, 0);
  env.raw.close();
});

test("intake follow-up lifecycle emits deduplicated created, closed, and reopened business events", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-follow-up-events", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-follow-up-events", "/api/p0/vehicles", {
    method: "POST", key: "follow-up-events-intake", body: completeIntake({
      fullVin: "", plate: "92 ج 292 ایران 92", documents: ["none"], belongings: ["none"],
      documentFollowUps: ["vehicle_card"],
    }),
  });
  assert.equal(created.status, 201);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='follow_up_created'").get().count, 3);

  const closed = await call(env, "synthetic-follow-up-events",
    `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
      method: "POST", key: "follow-up-events-close", body: {
        fullVin: "1N6AD0EV9FN700992", documentFollowUps: [],
      },
    });
  assert.equal(closed.status, 200);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='follow_up_closed'").get().count, 2);

  const insuranceTask = env.raw.prepare("SELECT id FROM p0_work_orders WHERE vehicle_id=? AND title='اقدام فوری'")
    .get(created.body.vehicle.vehicleKey);
  env.raw.prepare("UPDATE p0_work_orders SET status='تأیید شده' WHERE id=?").run(insuranceTask.id);
  const reopened = await call(env, "synthetic-follow-up-events",
    `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
      method: "POST", key: "follow-up-events-reopen", body: { documentFollowUps: [] },
    });
  assert.equal(reopened.status, 200);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='follow_up_reopened'").get().count, 1);
  const replayed = await call(env, "synthetic-follow-up-events",
    `/api/p0/vehicle-intakes/${encodeURIComponent(created.body.intakeKey)}`, {
      method: "POST", key: "follow-up-events-reopen", body: { documentFollowUps: [] },
    });
  assert.equal(replayed.status, 200);
  assert.equal(replayed.body.replayed, true);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='follow_up_reopened'").get().count, 1);

  const dossier = await call(env, "synthetic-follow-up-events",
    `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(created.body.vehicle.vehicleKey)}&cycle=${encodeURIComponent(created.body.vehicle.cycles[0].cycleKey)}`);
  assert.equal(dossier.status, 200);
  const lifecycleActions = dossier.body.timeline.map((item) => item.action).filter((action) => action.startsWith("follow_up_"));
  assert.ok(lifecycleActions.includes("follow_up_created"));
  assert.ok(lifecycleActions.includes("follow_up_closed"));
  assert.ok(lifecycleActions.includes("follow_up_reopened"));
  env.raw.close();
});

test("staged draft cleanup is actor-scoped, idempotent, and cannot delete a confirmed original", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-draft-owner", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-draft-other", "ROLE-OPERATIONS");
  const submissionKey = "synthetic-cleanup-submission";
  const uploadKey = "synthetic-cleanup-photo";
  await stageVisualFixture(env, "synthetic-draft-owner", submissionKey, uploadKey);
  assert.equal(env.FILES.drafts.size, 2);

  const otherActor = await call(env, "synthetic-draft-other", "/api/p0/operation-files/stage/discard", {
    method: "POST", key: "cleanup-other-actor", body: { submissionKey, uploadKey, reason: "synthetic actor-scope check" },
  });
  assert.equal(otherActor.status, 200);
  assert.equal(otherActor.body.deletedObjects, 0);
  assert.equal(env.FILES.drafts.size, 2);

  const discarded = await call(env, "synthetic-draft-owner", "/api/p0/operation-files/stage/discard", {
    method: "POST", key: "cleanup-owner", body: { submissionKey, uploadKey, reason: "synthetic explicit discard" },
  });
  assert.equal(discarded.status, 200);
  assert.equal(discarded.body.deletedObjects, 2);
  assert.equal(env.FILES.drafts.size, 0);
  const replay = await call(env, "synthetic-draft-owner", "/api/p0/operation-files/stage/discard", {
    method: "POST", key: "cleanup-owner", body: { submissionKey, uploadKey, reason: "synthetic repeated discard path" },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  assert.equal(env.FILES.drafts.size, 0);

  const created = await call(env, "synthetic-draft-owner", "/api/p0/vehicles", {
    method: "POST", key: "cleanup-confirmed-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700993", plate: "93 د 393 ایران 93",
    }),
  });
  const confirmedSubmission = "synthetic-confirmed-submission";
  const confirmedUpload = "synthetic-confirmed-photo";
  await stageVisualFixture(env, "synthetic-draft-owner", confirmedSubmission, confirmedUpload);
  const finalized = await call(env, "synthetic-draft-owner", "/api/p0/operation-files/finalize", {
    method: "POST", key: "cleanup-confirmed-finalize", body: {
      submissionKey: confirmedSubmission, uploadKey: confirmedUpload, sourceKey: created.body.intakeKey,
    },
  });
  assert.equal(finalized.status, 201);
  const objectsBeforeDeniedCleanup = env.FILES.drafts.size;
  const denied = await call(env, "synthetic-draft-owner", "/api/p0/operation-files/stage/discard", {
    method: "POST", key: "cleanup-confirmed-denied", body: {
      submissionKey: confirmedSubmission, uploadKey: confirmedUpload, reason: "must not delete confirmed media",
    },
  });
  assert.equal(denied.status, 409);
  assert.equal(denied.body.error.code, "P0_STAGED_FILE_ALREADY_CONFIRMED");
  assert.equal(env.FILES.drafts.size, objectsBeforeDeniedCleanup);
  env.raw.close();
});

test("video staging derives duration server-side and replacement capacity subtracts only same-intake same-category files", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-replacement-cap", "ROLE-OPERATIONS");
  const created = await call(env, "synthetic-replacement-cap", "/api/p0/vehicles", {
    method: "POST", key: "replacement-cap-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700994", plate: "94 س 494 ایران 94",
    }),
  });
  assert.equal(created.status, 201);

  const videoStage = await call(env, "synthetic-replacement-cap", "/api/p0/operation-files/stage", {
    method: "PUT", form: stagedOperationFileForm("server-duration-submission", "server-duration-video",
      "video/mp4", "server-duration.mp4", { mediaCategory: "intake_video" }),
  });
  assert.equal(videoStage.status, 201);
  assert.equal(videoStage.body.draftFile.durationSeconds, 30);

  const categories = ["front", "rear", "driver_side", "passenger_side", "engine_bay"];
  const finalizedFiles = [];
  for (const [index, category] of categories.entries()) {
    const submissionKey = `replacement-existing-submission-${index}`;
    const uploadKey = `replacement-existing-upload-${index}`;
    await stageVisualFixture(env, "synthetic-replacement-cap", submissionKey, uploadKey, { category, variant: index });
    const finalized = await call(env, "synthetic-replacement-cap", "/api/p0/operation-files/finalize", {
      method: "POST", key: `replacement-existing-finalize-${index}`, body: {
        submissionKey, uploadKey, sourceKey: created.body.intakeKey,
      },
    });
    assert.equal(finalized.status, 201);
    finalizedFiles.push(finalized.body.file);
  }
  env.raw.prepare("UPDATE p0_operation_files SET size_bytes=? WHERE source_id=?")
    .run(50 * 1024 * 1024, created.body.intakeKey);

  const replacementSubmission = "replacement-new-submission";
  const replacementUpload = "replacement-new-upload";
  await stageVisualFixture(env, "synthetic-replacement-cap", replacementSubmission, replacementUpload, { category: "front", variant: 9 });
  const replacement = await call(env, "synthetic-replacement-cap", "/api/p0/operation-files/finalize", {
    method: "POST", key: "replacement-new-finalize", body: {
      submissionKey: replacementSubmission,
      uploadKey: replacementUpload,
      sourceKey: created.body.intakeKey,
      replaceFileKeys: [finalizedFiles[0].fileKey],
    },
  });
  assert.equal(replacement.status, 201);
  assert.deepEqual(replacement.body.replacedFileKeys, [finalizedFiles[0].fileKey]);
  assert.ok(env.raw.prepare("SELECT deleted_at FROM p0_operation_files WHERE id=?")
    .get(finalizedFiles[0].fileKey).deleted_at);
  const totalAfterAtomicReplacement = env.raw.prepare(`SELECT SUM(size_bytes) total FROM p0_operation_files
    WHERE source_id=? AND deleted_at IS NULL`).get(created.body.intakeKey).total;
  assert.ok(totalAfterAtomicReplacement <= 250 * 1024 * 1024);

  const wrongCategory = await stageVisualFixture(env, "synthetic-replacement-cap", "replacement-wrong-submission",
    "replacement-wrong-upload", { category: "rear", variant: 10 });
  const deniedWrongCategory = await call(env, "synthetic-replacement-cap", "/api/p0/operation-files/finalize", {
    method: "POST", key: "replacement-wrong-finalize", body: {
      submissionKey: "replacement-wrong-submission", uploadKey: wrongCategory.uploadKey,
      sourceKey: created.body.intakeKey, replaceFileKeys: [finalizedFiles[0].fileKey],
    },
  });
  assert.equal(deniedWrongCategory.status, 409);
  assert.equal(deniedWrongCategory.body.error.code, "P0_REPLACEMENT_FILES_INVALID");

  const removedOld = await call(env, "synthetic-replacement-cap",
    `/api/p0/operation-files/${encodeURIComponent(finalizedFiles[0].fileKey)}/delete`, {
      method: "POST", key: "replacement-old-soft-delete", body: { reason: "synthetic confirmed replacement" },
  });
  assert.equal(removedOld.status, 200);
  assert.equal(removedOld.body.replayed, true);
  const activeTotal = env.raw.prepare(`SELECT SUM(size_bytes) total FROM p0_operation_files
    WHERE source_id=? AND deleted_at IS NULL`).get(created.body.intakeKey).total;
  assert.ok(activeTotal <= 250 * 1024 * 1024);
  env.raw.close();
});

test("vehicle delete impact is management-only, dependency-aware, confirmable, audited, and safely archivable", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-dispose-operations", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-dispose-management", "ROLE-MANAGEMENT");
  const created = await call(env, "synthetic-dispose-operations", "/api/p0/vehicles", {
    method: "POST", key: "dispose-intake", body: completeIntake({
      fullVin: "1N6AD0EV9FN700701", plate: "71 ش 701 ایران 71",
    }),
  });
  assert.equal(created.status, 201);
  const vehicleKey = created.body.vehicle.vehicleKey;

  const deniedImpact = await call(env, "synthetic-dispose-operations", `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/delete-impact`);
  assert.equal(deniedImpact.status, 403);
  const impact = await call(env, "synthetic-dispose-management", `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/delete-impact`);
  assert.equal(impact.status, 200);
  assert.equal(impact.body.canHardDelete, false);
  assert.equal(impact.body.recommendedAction, "archive");
  assert.ok(impact.body.dependencyCount > 0);

  const deniedDelete = await call(env, "synthetic-dispose-management", `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/delete`, {
    method: "POST", key: "dispose-hard-delete-denied", body: {
      action: "delete", confirmation: vehicleKey, reason: "fixture dependency guard",
    },
  });
  assert.equal(deniedDelete.status, 409);
  assert.equal(deniedDelete.body.error.code, "P0_VEHICLE_ARCHIVE_REQUIRED");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles WHERE id=?").get(vehicleKey).count, 1);

  const mismatched = await call(env, "synthetic-dispose-management", `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/delete`, {
    method: "POST", key: "dispose-confirmation-mismatch", body: {
      action: "archive", confirmation: "00 ب 000 ایران 00", reason: "fixture mismatch",
    },
  });
  assert.equal(mismatched.status, 409);
  assert.equal(mismatched.body.error.code, "P0_VEHICLE_CONFIRMATION_MISMATCH");

  const archived = await call(env, "synthetic-dispose-management", `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/delete`, {
    method: "POST", key: "dispose-archive", body: {
      action: "archive", confirmation: "71 ش 701 ایران 71", reason: "fixture archive reason",
    },
  });
  assert.equal(archived.status, 200);
  assert.equal(archived.body.archived, true);
  assert.equal(archived.body.deleted, false);
  assert.equal(env.raw.prepare("SELECT sold FROM vehicles WHERE id=?").get(vehicleKey).sold, 1);
  assert.equal(env.raw.prepare("SELECT status FROM vehicle_ownership_cycles WHERE id=?").get(created.body.vehicle.cycles[0].cycleKey).status, "بسته");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE entity_id=? AND action='vehicle_archived'").get(vehicleKey).count, 1);
  const archiveReplay = await call(env, "synthetic-dispose-management", `/api/p0/vehicles/${encodeURIComponent(vehicleKey)}/delete`, {
    method: "POST", key: "dispose-archive", body: {
      action: "archive", confirmation: "71 ش 701 ایران 71", reason: "fixture archive reason",
    },
  });
  assert.equal(archiveReplay.status, 200);
  assert.equal(archiveReplay.body.replayed, true);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE entity_id=? AND action='vehicle_archived'").get(vehicleKey).count, 1);

  env.raw.prepare(`INSERT INTO vehicles (id,name,plate,status,current_location)
    VALUES ('synthetic-unattached-vehicle','خودروی بدون وابستگی مصنوعی','72 ب 702 ایران 72','فعال','آزمون')`).run();
  seedSubject(env.raw, "synthetic-dispose-explicit-management", "ROLE-MANAGEMENT", "vehicle", "synthetic-unattached-vehicle");
  const cleanImpact = await call(env, "synthetic-dispose-explicit-management", "/api/p0/vehicles/synthetic-unattached-vehicle/delete-impact");
  assert.equal(cleanImpact.status, 200, JSON.stringify(cleanImpact.body));
  assert.equal(cleanImpact.body.canHardDelete, true);
  const controlledDelete = await call(env, "synthetic-dispose-explicit-management", "/api/p0/vehicles/synthetic-unattached-vehicle/delete", {
    method: "POST", key: "dispose-clean-fixture", body: {
      action: "delete", confirmation: "synthetic-unattached-vehicle", reason: "fixture has no dependencies",
    },
  });
  assert.equal(controlledDelete.status, 200);
  assert.equal(controlledDelete.body.deleted, true);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM vehicles WHERE id='synthetic-unattached-vehicle'").get().count, 0);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE entity_id='synthetic-unattached-vehicle' AND action='vehicle_hard_deleted'").get().count, 1);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  env.raw.close();
});

test("P0 role handoff persists one scoped canonical workflow and denies unrelated roles", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-management", "ROLE-MANAGEMENT");
  seedSubject(env.raw, "synthetic-operations", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical", "ROLE-TECH-ASSIGNED");
  seedSubject(env.raw, "synthetic-finance", "ROLE-FINANCE");
  seedSubject(env.raw, "synthetic-self", "ROLE-SELF-SERVICE");

  const intakeBody = completeIntake({
    fullVin: "1N6AD0EV9FN712345",
    plate: "12 ایران 345 ب 67",
    openedAt: "2026-08-30T08:00:00.000Z",
    businessDate: "2026-08-30",
    modelYear: 1403,
  });
  const intake = await call(env, "synthetic-operations", "/api/p0/vehicles", { method: "POST", body: intakeBody, key: "intake-one" });
  assert.equal(intake.status, 201);
  assert.equal(intake.body.created, true);
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const duplicate = await call(env, "synthetic-operations", "/api/p0/vehicles", { method: "POST", body: intakeBody, key: "intake-duplicate" });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, "P0_ACTIVE_INTAKE_EDIT_REQUIRED");
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM vehicles").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM vehicle_asset_identities WHERE full_vin=?").get(intakeBody.fullVin).count, 1);
  const conflictingPlate = await call(env, "synthetic-operations", "/api/p0/vehicles", {
    method: "POST", key: "intake-conflicting-plate", body: { ...intakeBody, plate: "22 ایران 456 ج 78" },
  });
  assert.equal(conflictingPlate.status, 409);
  assert.equal(conflictingPlate.body.error.code, "P0_VEHICLE_IDENTITY_CONFLICT");
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM vehicles").get().count, 1);

  const provider = await call(env, "synthetic-operations", "/api/p0/providers", {
    method: "POST", key: "provider-one", body: { displayName: "ارائه‌دهنده کاملاً مصنوعی", mobile: "09000000000" },
  });
  assert.equal(provider.status, 201);

  const task = await call(env, "synthetic-management", "/api/p0/work-orders", {
    method: "POST", key: "work-one", body: {
      vehicleKey: vehicle.vehicleKey,
      cycleKey: cycle.cycleKey,
      title: "بازبینی کاملاً مصنوعی",
      description: "بازبینی و ثبت نتیجه بدون داده واقعی",
      assigneeKey: "synthetic-technical",
      dueAt: "2026-08-31T12:00:00.000Z",
      priority: "مهم",
    },
  });
  assert.equal(task.status, 201);
  const taskKey = task.body.workOrder.taskKey;

  const technicalWorkspace = await call(env, "synthetic-technical", "/api/p0/workspace");
  assert.equal(technicalWorkspace.status, 200);
  assert.equal(technicalWorkspace.body.vehicles.length, 0);
  assert.deepEqual(technicalWorkspace.body.actionCenter.tasks.map((item) => item.taskKey), [taskKey]);
  assert.equal("blockedWork" in technicalWorkspace.body.actionCenter, true);
  assert.deepEqual(technicalWorkspace.body.actionCenter.blockedWork, []);

  const update = await call(env, "synthetic-technical", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
    method: "POST", key: "progress-one", body: {
      progressPercent: 100,
      result: "بازبینی مصنوعی انجام شد و نتیجه مناسب بود",
      performedAt: "2026-08-30T09:00:00.000Z",
    },
  });
  assert.equal(update.status, 201);
  const updateKey = update.body.update.updateKey;
  const evidence = await call(env, "synthetic-technical", "/api/p0/evidence", {
    method: "POST", key: "evidence-work-one", form: uploadForm("work_order_update", updateKey),
  });
  assert.equal(evidence.status, 201);
  assert.match(evidence.body.attachment.sha256, /^[0-9a-f]{64}$/);
  assert.equal(env.FILES.objects.size, 1);

  const pending = await call(env, "synthetic-operations", "/api/p0/workspace");
  assert.equal(pending.body.actionCenter.pendingReviews.length, 1);
  const review = await call(env, "synthetic-operations", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/reviews`, {
    method: "POST", key: "review-one", body: { decision: "accepted", note: "نتیجه مصنوعی تأیید شد" },
  });
  assert.equal(review.status, 201);
  assert.equal(review.body.review.status, "تأیید شده");

  const providerWork = await call(env, "synthetic-operations", "/api/p0/provider-work", {
    method: "POST", key: "provider-work-one", body: {
      vehicleKey: vehicle.vehicleKey,
      cycleKey: cycle.cycleKey,
      providerKey: provider.body.provider.providerKey,
      description: "خدمت بیرونی کاملاً مصنوعی",
      status: "انجام شده",
      performedAt: "2026-08-30T10:00:00.000Z",
      amountState: "unpriced",
      amountRial: null,
    },
  });
  assert.equal(providerWork.status, 201);
  assert.equal(providerWork.body.providerWork.amountState, "unpriced");
  assert.equal("amountRial" in providerWork.body.providerWork, false);
  assert.equal(env.raw.prepare("SELECT amount_rial FROM p0_provider_work").get().amount_rial, null);
  const providerEvidence = await call(env, "synthetic-operations", "/api/p0/evidence", {
    method: "POST", key: "evidence-provider-one", form: uploadForm("provider_work", providerWork.body.providerWork.providerWorkKey, "synthetic-provider-proof.pdf"),
  });
  assert.equal(providerEvidence.status, 201);

  const finance = await call(env, "synthetic-finance", "/api/p0/workspace");
  assert.equal(finance.status, 200);
  assert.equal(finance.body.actionCenter.blockedWork.length, 1);
  assert.equal(finance.body.actionCenter.blockedWork[0].amountRial, null);
  assert.equal(finance.body.actionCenter.tasks.length, 0);
  const operations = await call(env, "synthetic-operations", "/api/p0/workspace");
  assert.equal("amountRial" in operations.body.actionCenter.blockedWork[0], false);
  const self = await call(env, "synthetic-self", "/api/p0/workspace");
  assert.equal(self.status, 403);
  assert.doesNotMatch(JSON.stringify(technicalWorkspace.body), /amountRial|providerWorkKey|financialReviewState/);

  const dossier = await call(env, "synthetic-management", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.tasks[0].status, "تأیید شده");
  assert.equal(dossier.body.providerWork.length, 1);
  assert.equal(dossier.body.attachments.length, 2);
  assert.equal(dossier.body.timeline.some((item) => item.action === "work_order_accepted"), true);
  assert.equal(dossier.body.timeline.some((item) => item.action === "provider_work_recorded"), true);

  const reloadedTech = await call(env, "synthetic-technical", "/api/p0/workspace");
  assert.equal(reloadedTech.body.actionCenter.tasks[0].status, "تأیید شده");
  const download = await call(env, "synthetic-technical", evidence.body.attachment.downloadHref);
  assert.equal(download.status, 200);
  assert.match(String(download.body), /synthetic evidence/);
  assert.equal(download.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Operations creates and reloads one scoped external provider job from the dossier", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-provider", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical-provider", "ROLE-TECH-ASSIGNED");
  const intake = await call(env, "synthetic-operations-provider", "/api/p0/vehicles", {
    method: "POST", key: "provider-dossier-intake", body: completeIntake({
      fullVin: "1HGCM82633A765432", plate: "33 ایران 456 ج 78",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-provider", "/api/p0/providers", {
    method: "POST", key: "provider-dossier-party", body: { displayName: "تعمیرگاه مصنوعی بیرونی" },
  });
  const body = {
    vehicleKey: vehicle.vehicleKey,
    cycleKey: cycle.cycleKey,
    providerKey: provider.body.provider.providerKey,
    title: "تعمیر جلوبندی مصنوعی",
    description: "رفع ایراد مصنوعی ثبت‌شده در بازبینی",
    referredAt: "2026-08-30T10:00:00.000Z",
    expectedCompletionAt: "2026-09-01T12:00:00.000Z",
    status: "برنامه‌ریزی شده",
    amountState: "unpriced",
    amountRial: null,
    reportedAmountRial: null,
  };
  const created = await call(env, "synthetic-operations-provider", "/api/p0/provider-work", {
    method: "POST", key: "provider-dossier-work", body,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.providerWork.title, body.title);
  assert.equal(created.body.providerWork.amountState, "unpriced");
  assert.equal("amountRial" in created.body.providerWork, false);

  const providerWorkKey = created.body.providerWork.providerWorkKey;
  const stored = env.raw.prepare(`SELECT provider_work.amount_rial,provider_work.amount_state,
    detail.work_title,detail.referred_at,detail.expected_completion_at,detail.reported_amount_rial
    FROM p0_provider_work provider_work JOIN p0_provider_work_details detail
    ON detail.provider_work_id=provider_work.id WHERE provider_work.id=?`).get(providerWorkKey);
  assert.equal(stored.amount_rial, null);
  assert.equal(stored.amount_state, "unpriced");
  assert.equal(stored.work_title, body.title);
  assert.equal(stored.reported_amount_rial, null);

  const reloaded = await call(env, "synthetic-operations-provider", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(reloaded.status, 200);
  assert.equal(reloaded.body.providerWork.length, 1);
  assert.equal(reloaded.body.providerWork[0].providerWorkKey, providerWorkKey);
  assert.equal(reloaded.body.providerWork[0].title, body.title);
  assert.equal(reloaded.body.providerWork[0].expectedCompletionAt, body.expectedCompletionAt);
  assert.equal(reloaded.body.providerWork[0].amountState, "unpriced");
  assert.equal(reloaded.body.timeline.some((event) => event.action === "provider_work_recorded"), true);

  const denied = await call(env, "synthetic-technical-provider", "/api/p0/provider-work", {
    method: "POST", key: "provider-dossier-denied", body,
  });
  assert.equal(denied.status, 403);

  const migration = fs.readFileSync(path.join(drizzleDir, "0043_p0_provider_work_details.sql"), "utf8");
  assert.doesNotThrow(() => env.raw.exec(migration));
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /action=\{canRecordProviderWork \? <button[^>]+>ثبت کار بیرونی<\/button>/);
  assert.match(ui, /name="title" required/);
  assert.match(ui, /name="referredAt"/);
  assert.match(ui, /name="expectedCompletionAt"/);
  assert.match(ui, /مبلغ نامعلوم \/ باز/);
  assert.doesNotMatch(ui, /name=["'](?:vehicleId|cycleId|providerId)["']/i);
});

test("Finance receives scoped P0 context and resolves one provider amount without a bank or settlement effect", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-finance-bridge", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-finance-bridge", "ROLE-FINANCE");
  const intake = await call(env, "synthetic-operations-finance-bridge", "/api/p0/vehicles", {
    method: "POST", key: "finance-bridge-intake", body: completeIntake({
      fullVin: "TESTPARSACAR00002", plate: "55 ایران 678 ه 90",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-finance-bridge", "/api/p0/providers", {
    method: "POST", key: "finance-bridge-provider", body: { displayName: "صافکاری مصنوعی پل مالی" },
  });
  const created = await call(env, "synthetic-operations-finance-bridge", "/api/p0/provider-work", {
    method: "POST", key: "finance-bridge-work", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      title: "صافکاری مصنوعی", description: "ترمیم مصنوعی بدنه", status: "برنامه‌ریزی شده",
      referredAt: "2026-08-30T10:00:00.000Z", expectedCompletionAt: "2026-09-01T12:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  const providerWorkKey = created.body.providerWork.providerWorkKey;
  const financeWorkspace = await call(env, "synthetic-finance-bridge", "/api/p0/workspace");
  assert.equal(financeWorkspace.status, 200);
  assert.equal(financeWorkspace.body.vehicles[0].vehicleKey, vehicle.vehicleKey);
  assert.equal(financeWorkspace.body.vehicles[0].cycles[0].cycleKey, cycle.cycleKey);
  assert.equal(financeWorkspace.body.actionCenter.blockedWork.length, 1);
  assert.equal(financeWorkspace.body.actionCenter.blockedWork[0].amountRial, null);
  const financeTransactionsBefore = env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count;

  const resolved = await call(env, "synthetic-finance-bridge", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "finance-bridge-review", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.providerWork.amountState, "known");
  assert.equal(resolved.body.providerWork.amountRial, 185000000);
  assert.equal(resolved.body.providerWork.financialReview, "resolved");
  assert.equal(resolved.body.accountingEffect, "none");
  assert.equal(resolved.body.paymentEffect, "none");
  const stored = env.raw.prepare(`SELECT amount_state,amount_rial,financial_review_state
    FROM p0_provider_work WHERE id=?`).get(providerWorkKey);
  assert.equal(stored.amount_state, "known");
  assert.equal(stored.amount_rial, 185000000);
  assert.equal(stored.financial_review_state, "resolved");
  assert.equal(env.raw.prepare("SELECT reported_amount_rial FROM p0_provider_work_details WHERE provider_work_id=?").get(providerWorkKey).reported_amount_rial, 185000000);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count, financeTransactionsBefore);

  const financeReload = await call(env, "synthetic-finance-bridge", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(financeReload.body.providerWork[0].amountRial, 185000000);
  assert.equal((await call(env, "synthetic-finance-bridge", "/api/p0/workspace")).body.actionCenter.blockedWork.length, 0);
  const operationsReload = await call(env, "synthetic-operations-finance-bridge", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(operationsReload.body.providerWork[0].amountState, "known");
  assert.equal("amountRial" in operationsReload.body.providerWork[0], false);
  assert.equal(operationsReload.body.timeline.some((item) => item.action === "provider_work_amount_resolved"), true);
  const replay = await call(env, "synthetic-finance-bridge", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "finance-bridge-review", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(replay.body.replayed, true);
  const denied = await call(env, "synthetic-operations-finance-bridge", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "finance-bridge-denied", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(denied.status, 403);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);

  const financeHtml = fs.readFileSync(path.join(root, "public", "finance-v18.html"), "utf8");
  const financeJs = fs.readFileSync(path.join(root, "public", "finance-v18.js"), "utf8");
  const operationsUi = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(financeHtml, /id="p0FinanceVehicleSelect"/);
  assert.match(financeHtml, /id="p0FinanceCycleSelect"/);
  assert.match(financeHtml, /id="providerReviewForm"/);
  assert.match(financeJs, /\/api\/p0\/workspace/);
  assert.match(financeJs, /\/api\/p0\/vehicle-workspace/);
  assert.match(financeJs, /\/financial-review/);
  assert.match(financeJs, /مبلغ نامعلوم \/ باز/);
  assert.match(operationsUi, /provider_work_amount_resolved: "مبلغ کار ارائه‌دهنده توسط مالی ثبت شد"/);
});

test("Operations opens and advances one preserved provider job without financial side effects", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-lifecycle", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-finance-lifecycle", "ROLE-FINANCE");
  seedSubject(env.raw, "synthetic-operations-outside", "ROLE-OPERATIONS", "vehicle", "outside-vehicle");
  const intake = await call(env, "synthetic-operations-lifecycle", "/api/p0/vehicles", {
    method: "POST", key: "lifecycle-intake", body: completeIntake({
      fullVin: "TESTPARSACAR00003", plate: "66 ایران 789 و 01",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-lifecycle", "/api/p0/providers", {
    method: "POST", key: "lifecycle-provider", body: { displayName: "صافکاری مصنوعی چرخه" },
  });
  const created = await call(env, "synthetic-operations-lifecycle", "/api/p0/provider-work", {
    method: "POST", key: "lifecycle-work", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      title: "صافکاری مصنوعی قابل پیگیری", description: "ترمیم مصنوعی بدنه", status: "برنامه‌ریزی شده",
      referredAt: "2026-08-30T10:00:00.000Z", expectedCompletionAt: "2026-09-01T12:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  const providerWorkKey = created.body.providerWork.providerWorkKey;
  const resolved = await call(env, "synthetic-finance-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/financial-review`, {
    method: "POST", key: "lifecycle-amount", body: { declaredAmountRial: 185000000 },
  });
  assert.equal(resolved.status, 200);
  const providerCount = env.raw.prepare("SELECT COUNT(*) count FROM p0_provider_work").get().count;
  const financeCount = env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count;

  const detail = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.providerWork.status, "برنامه‌ریزی شده");
  assert.equal(detail.body.providerWork.amountRial, 185000000);
  assert.equal(detail.headers.get("cache-control"), "private, no-store, max-age=0");

  const deniedDetail = await call(env, "synthetic-operations-outside", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}`);
  assert.equal(deniedDetail.status, 403);
  const deniedFinanceTransition = await call(env, "synthetic-finance-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-finance-denied", body: { transition: "start" },
  });
  assert.equal(deniedFinanceTransition.status, 403);
  const started = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-start", body: { transition: "start" },
  });
  assert.equal(started.status, 200);
  assert.equal(started.body.providerWork.status, "در حال انجام");
  assert.equal(started.body.providerWork.amountRial, 185000000);
  assert.equal(started.body.financialEffect, "none");
  const startReplay = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-start", body: { transition: "start" },
  });
  assert.equal(startReplay.body.replayed, true);

  const missingReport = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-complete-missing", body: { transition: "complete", completionReport: "" },
  });
  assert.equal(missingReport.status, 400);
  const completed = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}/status`, {
    method: "POST", key: "lifecycle-complete", body: { transition: "complete", completionReport: "صافکاری مصنوعی تکمیل و کنترل شد" },
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.providerWork.status, "انجام شده");
  assert.equal(completed.body.providerWork.completionReport, "صافکاری مصنوعی تکمیل و کنترل شد");
  assert.equal(completed.body.providerWork.amountRial, 185000000);
  assert.equal(completed.body.financialEffect, "none");
  const reload = await call(env, "synthetic-operations-lifecycle", `/api/p0/provider-work/${encodeURIComponent(providerWorkKey)}`);
  assert.equal(reload.body.providerWork.completionReport, "صافکاری مصنوعی تکمیل و کنترل شد");
  assert.equal(reload.body.providerWork.amountRial, 185000000);
  assert.equal(env.raw.prepare("SELECT operational_status FROM p0_provider_work WHERE id=?").get(providerWorkKey).operational_status, "انجام شده");
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_provider_work").get().count, providerCount);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM finance_transactions").get().count, financeCount);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='provider_work_started'").get().count, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) count FROM p0_audit_events WHERE action='provider_work_completed'").get().count, 1);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /aria-label=\{`باز کردن کار بیرونی/);
  assert.match(ui, /name="completionReport"[^>]+required/);
  assert.match(ui, /تصویر یا سند تکمیلی \(اختیاری\)/);
  assert.match(ui, /provider_work_started: "انجام کار ارائه‌دهنده آغاز شد"/);
  assert.match(ui, /provider_work_completed: "کار ارائه‌دهنده تکمیل شد"/);
  assert.match(ui, /فقط خواندنی؛ این مسیر هیچ تراکنش مالی ایجاد نمی‌کند/);
  assert.match(ui, /window\.history\.pushState/);
  assert.match(ui, /window\.history\.back\(\)/);
  assert.match(ui, /event\.key === "Escape"/);
  assert.match(ui, /event\.target === event\.currentTarget/);
  assert.match(ui, /href=\{workspaceHref\}/);
  assert.match(ui, /url\.searchParams\.set\("vehicle", selectedVehicle\.vehicleKey\)/);
  assert.match(ui, /url\.searchParams\.set\("cycle", selectedCycle\.cycleKey\)/);
  assert.match(ui, /url\.searchParams\.set\("view", tab\)/);
  const css = fs.readFileSync(path.join(root, "app", "operational-capture", "operational-capture.css"), "utf8");
  assert.match(css, /\.dialog-close \{[^}]*min-width: 48px;[^}]*min-height: 48px;/s);
  assert.match(css, /\.provider-dialog-backdrop \{[^}]*overflow: hidden;/s);
  assert.match(css, /\.provider-dialog \{[^}]*overflow: visible;/s);
  assert.match(css, /\.provider-detail-grid \{ padding: 8px 10px; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(css, /\.provider-dialog \{[^}]*overflow: auto;/s);
  assert.match(css, /\.capture-shell \{[^}]*overflow-x: clip;/s);
});

test("P0 provider amount rules fail closed, scope is isolated, and unpriced work blocks closeout", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-a", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-operations-b", "ROLE-OPERATIONS", "vehicle", "outside-vehicle");
  const intake = await call(env, "synthetic-operations-a", "/api/p0/vehicles", {
    method: "POST", key: "scope-intake", body: completeIntake({
      fullVin: "JH4KA9650MC012345", plate: "22 ایران 456 ج 78",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const outsider = await call(env, "synthetic-operations-b", `/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle.vehicleKey)}&cycle=${encodeURIComponent(cycle.cycleKey)}`);
  assert.equal(outsider.status, 403);

  const provider = await call(env, "synthetic-operations-a", "/api/p0/providers", {
    method: "POST", key: "scope-provider", body: { displayName: "پیمانکار مصنوعی محدوده" },
  });
  const fakeZero = await call(env, "synthetic-operations-a", "/api/p0/provider-work", {
    method: "POST", key: "scope-provider-work-zero", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      description: "کار با مبلغ نامعلوم", status: "انجام شده", performedAt: "2026-08-30T09:00:00.000Z",
      amountState: "unpriced", amountRial: 0,
    },
  });
  assert.equal(fakeZero.status, 400);
  const forbiddenKnown = await call(env, "synthetic-operations-a", "/api/p0/provider-work", {
    method: "POST", key: "scope-provider-work-known", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      description: "کار با مبلغ معلوم", status: "انجام شده", performedAt: "2026-08-30T09:00:00.000Z",
      amountState: "known", amountRial: 120000,
    },
  });
  assert.equal(forbiddenKnown.status, 403);
  const unpriced = await call(env, "synthetic-operations-a", "/api/p0/provider-work", {
    method: "POST", key: "scope-provider-work-unpriced", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      description: "کار بدون قیمت واقعی", status: "انجام شده", performedAt: "2026-08-30T09:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  assert.equal(unpriced.status, 201);

  const triggerNames = env.raw.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='r1_g05_closeout_receipts'").all();
  for (const { name } of triggerNames) if (name !== "p0_unpriced_provider_work_closeout_guard") env.raw.exec(`DROP TRIGGER "${name}"`);
  assert.throws(() => env.raw.prepare(`INSERT INTO r1_g05_closeout_receipts
    (id,ownership_cycle_id,idempotency_key,request_fingerprint,financial_snapshot_hash,
     effective_sale_revenue_rial,acquisition_cost_rial,direct_cost_rial,vehicle_profit_rial,
     party_balance_residual_rial,inventory_effect_count,closed_on,created_by_subject_id)
    VALUES ('synthetic-closeout',?,'closeout-key','fingerprint','snapshot',0,0,0,0,0,0,'2026-08-31','synthetic-operations-a')`)
    .run(cycle.cycleKey), /P0_UNPRICED_PROVIDER_WORK_BLOCKS_CLOSEOUT/);
});

test("Operations can open pending tasks and review with a required return note", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-review", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical-review", "ROLE-TECH-ASSIGNED");
  const intake = await call(env, "synthetic-operations-review", "/api/p0/vehicles", {
    method: "POST", key: "review-intake", body: completeIntake({
      fullVin: "1HGCM82633A123456", plate: "44 ایران 567 د 89",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const createPending = async (suffix, title) => {
    const task = await call(env, "synthetic-operations-review", "/api/p0/work-orders", {
      method: "POST", key: `review-task-${suffix}`, body: {
        vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, title,
        description: "نتیجه مصنوعی برای بررسی", assigneeKey: "synthetic-technical-review",
        dueAt: "2026-08-31T12:00:00.000Z", priority: "مهم",
      },
    });
    const taskKey = task.body.workOrder.taskKey;
    const update = await call(env, "synthetic-technical-review", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
      method: "POST", key: `review-progress-${suffix}`, body: {
        progressPercent: 100, result: "نتیجه مصنوعی ثبت شد", performedAt: "2026-08-30T09:00:00.000Z",
      },
    });
    assert.equal(update.status, 201);
    return taskKey;
  };

  const rejectedTaskKey = await createPending("return", "دستورکار نیازمند اصلاح");
  const missingNote = await call(env, "synthetic-operations-review", `/api/p0/work-orders/${encodeURIComponent(rejectedTaskKey)}/reviews`, {
    method: "POST", key: "review-return-missing-note", body: { decision: "rejected", note: "" },
  });
  assert.equal(missingNote.status, 400);
  assert.equal(missingNote.body.error.code, "P0_REVIEW_NOTE_REQUIRED");
  const returned = await call(env, "synthetic-operations-review", `/api/p0/work-orders/${encodeURIComponent(rejectedTaskKey)}/reviews`, {
    method: "POST", key: "review-return-with-note", body: { decision: "rejected", note: "لطفاً نتیجه اندازه‌گیری تکمیل شود" },
  });
  assert.equal(returned.status, 201);
  assert.equal(returned.body.review.status, "برگشت برای اصلاح");

  const acceptedTaskKey = await createPending("accept", "دستورکار آماده تأیید");
  const accepted = await call(env, "synthetic-operations-review", `/api/p0/work-orders/${encodeURIComponent(acceptedTaskKey)}/reviews`, {
    method: "POST", key: "review-accept-without-note", body: { decision: "accepted" },
  });
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.review.status, "تأیید شده");

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /نتایج منتظر بررسی/);
  assert.match(ui, /onOpenTask=\{openTask\}/);
  assert.match(ui, /aria-label=\{`باز کردن دستورکار/);
  assert.match(ui, /بازگشت برای اصلاح/);
  assert.match(ui, /تأیید نتیجه/);
  assert.match(ui, /disabled=\{disabled \|\| !reviewNote\.trim\(\)\}/);
  assert.doesNotMatch(ui, /name=["']taskKey["']/);
});

test("task submit captures its form before async work and resets only while connected", () => {
  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  const taskDesk = ui.slice(ui.indexOf("function TaskDesk"), ui.indexOf("function TaskCard"));
  assert.match(taskDesk, /const formElement = event\.currentTarget/);
  assert.match(taskDesk, /run\(\(\) => create\(formElement\)\)/);
  assert.match(taskDesk, /if \(formElement\.isConnected\) formElement\.reset\(\)/);
  assert.doesNotMatch(taskDesk, /event\.currentTarget\.reset\(\)/);
});

test("returned work can be resubmitted without replacing persisted evidence", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-correction", "ROLE-OPERATIONS");
  seedSubject(env.raw, "synthetic-technical-correction", "ROLE-TECH-ASSIGNED");
  const intake = await call(env, "synthetic-operations-correction", "/api/p0/vehicles", {
    method: "POST", key: "correction-intake", body: completeIntake({
      fullVin: "1HGCM82633A654321", plate: "22 ایران 345 ب 67",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const created = await call(env, "synthetic-operations-correction", "/api/p0/work-orders", {
    method: "POST", key: "correction-task", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, title: "بازبینی مصنوعی",
      description: "مسیر اصلاح و ارسال مجدد", assigneeKey: "synthetic-technical-correction",
      dueAt: "2026-08-31T12:00:00.000Z", priority: "مهم",
    },
  });
  const taskKey = created.body.workOrder.taskKey;
  const initial = await call(env, "synthetic-technical-correction", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
    method: "POST", key: "correction-initial-update", body: {
      progressPercent: 100, result: "نتیجه نخست", performedAt: "2026-08-30T09:00:00.000Z",
    },
  });
  const evidence = await call(env, "synthetic-technical-correction", "/api/p0/evidence", {
    method: "POST", key: "correction-evidence", form: uploadForm("work_order_update", initial.body.update.updateKey, "synthetic-correction-proof.pdf"),
  });
  assert.equal(evidence.status, 201);
  const returned = await call(env, "synthetic-operations-correction", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/reviews`, {
    method: "POST", key: "correction-return", body: { decision: "rejected", note: "نتیجه اندازه‌گیری تکمیل شود" },
  });
  assert.equal(returned.status, 201);

  const beforeResubmit = await call(env, "synthetic-technical-correction", "/api/p0/workspace");
  const returnedTask = beforeResubmit.body.actionCenter.tasks.find((task) => task.taskKey === taskKey);
  assert.equal(returnedTask.status, "برگشت برای اصلاح");
  assert.equal(returnedTask.reviewNote, "نتیجه اندازه‌گیری تکمیل شود");
  assert.equal(returnedTask.evidenceCount, 1);

  const corrected = await call(env, "synthetic-technical-correction", `/api/p0/work-orders/${encodeURIComponent(taskKey)}/updates`, {
    method: "POST", key: "correction-resubmit-without-file", body: {
      progressPercent: 100, result: "نتیجه اصلاح‌شده", performedAt: "2026-08-30T10:00:00.000Z",
    },
  });
  assert.equal(corrected.status, 201);
  const afterResubmit = await call(env, "synthetic-technical-correction", "/api/p0/workspace");
  const pendingTask = afterResubmit.body.actionCenter.tasks.find((task) => task.taskKey === taskKey);
  assert.equal(pendingTask.status, "منتظر بررسی");
  assert.equal(pendingTask.result, "نتیجه اصلاح‌شده");
  assert.equal(pendingTask.evidenceCount, 1);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM p0_attachment_intents WHERE state='available'").get().count, 1);

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.match(ui, /task\.status === "برگشت برای اصلاح" && task\.evidenceCount > 0/);
  assert.match(ui, /required=\{!existingEvidenceCanBeReused\}/);
  assert.match(ui, /یادداشت اصلاح عملیات/);
  assert.match(ui, /مدرک ثبت‌شده قبلی حفظ می‌شود/);
});

test("0042 replays safely and the user workflow contains no raw identifier entry", () => {
  const env = database();
  const migration = fs.readFileSync(path.join(drizzleDir, "0042_p0_operational_capture.sql"), "utf8");
  assert.doesNotThrow(() => env.raw.exec(migration));
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM authorization_capabilities WHERE id LIKE 'p0.%'").get().count, 23);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);

  const ui = fs.readFileSync(path.join(root, "app", "operational-capture", "workspace.tsx"), "utf8");
  assert.doesNotMatch(ui, /name=["'](?:vehicleId|cycleId|taskId|providerId)["']/i);
  assert.doesNotMatch(ui, />\s*(?:R1|G0[1-5]|P0|Release|شناسه داخلی)\s*</i);
  assert.doesNotMatch(ui, /علیرضا|پژمان|مبین|زهرا|مسلم/);
  const worker = fs.readFileSync(path.join(root, "worker", "index.ts"), "utf8");
  assert.match(worker, /handleP0Api/);
  assert.match(worker, /operational-capture/);
  assert.match(worker, /vehicle-action-center/);
  assert.match(worker, /vehicle-workspace/);
  assert.match(worker, /operations-center-v1/);
  assert.match(worker, /\.\.\/src\/vinext-app-entry\.js/);
  assert.match(worker, /vinextApp\.fetch\(request, env, ctx\)/);
  const vinextEntry = fs.readFileSync(path.join(root, "src", "vinext-app-entry.js"), "utf8");
  assert.match(vinextEntry, /vinext\/server\/app-router-entry/);
  assert.doesNotMatch(worker, /assetUrl\.pathname\s*=\s*["']\/operations-center-v1["']/);
  const roleWorkspace = fs.readFileSync(path.join(root, "src", "r1-role-workspace.js"), "utf8");
  assert.match(roleWorkspace, /مرکز اقدام خودرو/);
  assert.match(roleWorkspace, /href: "\/operations-v18"/);
  assert.match(worker, /isolated-synthetic-staging/);
  assert.equal(fs.existsSync(path.join(root, "app", "operations-v18", "page.tsx")), true);
});

test("Operations replaces and soft-deletes evidence without deleting immutable D1 or R2 records", async () => {
  const env = database();
  seedSubject(env.raw, "synthetic-operations-evidence", "ROLE-OPERATIONS");
  const intake = await call(env, "synthetic-operations-evidence", "/api/p0/vehicles", {
    method: "POST", key: "evidence-lifecycle-intake", body: completeIntake({
      fullVin: "1N4AL3AP8JC654321", plate: "44 ایران 456 د 78",
      openedAt: "2026-08-30T08:00:00.000Z", businessDate: "2026-08-30",
    }),
  });
  const vehicle = intake.body.vehicle;
  const cycle = vehicle.cycles[0];
  const provider = await call(env, "synthetic-operations-evidence", "/api/p0/providers", {
    method: "POST", key: "evidence-lifecycle-provider", body: { displayName: "ارائه‌دهنده مصنوعی مدرک" },
  });
  const work = await call(env, "synthetic-operations-evidence", "/api/p0/provider-work", {
    method: "POST", key: "evidence-lifecycle-work", body: {
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey: provider.body.provider.providerKey,
      title: "کار مصنوعی مدرک", description: "فقط برای آزمون چرخه مدرک", status: "برنامه‌ریزی شده",
      referredAt: "2026-08-30T10:00:00.000Z", expectedCompletionAt: "2026-09-01T12:00:00.000Z",
      amountState: "unpriced", amountRial: null,
    },
  });
  assert.equal(work.status, 201);
  const original = await call(env, "synthetic-operations-evidence", "/api/p0/evidence", {
    method: "POST", key: "evidence-lifecycle-original",
    form: uploadForm("provider_work", work.body.providerWork.providerWorkKey, "original-proof.pdf"),
  });
  const originalKey = original.body.attachment.attachmentKey;
  const replacementForm = new FormData();
  replacementForm.set("file", new Blob(["%PDF-1.4 replacement evidence"], { type: "application/pdf" }), "replacement-proof.pdf");
  const replacement = await call(env, "synthetic-operations-evidence",
    `/api/p0/evidence/${encodeURIComponent(originalKey)}/replace`, {
      method: "POST", key: "evidence-lifecycle-replace", form: replacementForm,
    });
  assert.equal(replacement.status, 200);
  const replacementKey = replacement.body.attachment.attachmentKey;
  assert.notEqual(replacementKey, originalKey);
  assert.equal(env.raw.prepare("SELECT lifecycle_state FROM p0_attachment_lifecycle WHERE attachment_id=?")
    .get(originalKey).lifecycle_state, "replaced");
  assert.equal(env.raw.prepare("SELECT supersedes_attachment_id FROM p0_attachment_lifecycle WHERE attachment_id=?")
    .get(replacementKey).supersedes_attachment_id, originalKey);
  assert.equal((await call(env, "synthetic-operations-evidence", original.body.attachment.downloadHref)).status, 404);
  assert.equal((await call(env, "synthetic-operations-evidence", replacement.body.attachment.downloadHref)).status, 200);

  const deleted = await call(env, "synthetic-operations-evidence",
    `/api/p0/evidence/${encodeURIComponent(replacementKey)}`, {
      method: "POST", key: "evidence-lifecycle-delete", body: { reason: "نسخه نهایی دیگری در آینده ثبت می‌شود" },
    });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.objectPreserved, true);
  assert.equal(env.raw.prepare("SELECT lifecycle_state FROM p0_attachment_lifecycle WHERE attachment_id=?")
    .get(replacementKey).lifecycle_state, "deleted");
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM attachments").get().count, 2);
  assert.equal(env.FILES.objects.size, 2);
  assert.equal((await call(env, "synthetic-operations-evidence", replacement.body.attachment.downloadHref)).status, 404);
  assert.equal(env.raw.prepare("SELECT COUNT(*) AS count FROM p0_audit_events WHERE action IN ('evidence_replaced','evidence_soft_deleted')")
    .get().count, 2);
  assert.equal(env.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
});
