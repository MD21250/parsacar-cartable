import assert from "node:assert/strict";
import test from "node:test";

import {
  INTAKE_PHOTO_MAX_BYTES,
  INTAKE_TOTAL_MAX_BYTES,
  INTAKE_VIDEO_MAX_BYTES,
  IntakeMediaValidationError,
  IntakeUploadError,
  intakeUploadProgress,
  stageIntakeFile,
  validateIntakeMediaSelection,
  validateIntakeVideoDuration,
} from "../app/operational-capture/intake-media.ts";

function metadata(size, type) {
  return { size, type };
}

function expectCode(work, code) {
  assert.throws(work, (error) => {
    assert.ok(error instanceof IntakeMediaValidationError);
    assert.equal(error.code, code);
    return true;
  });
}

class FakeXMLHttpRequest {
  static instances = [];

  constructor() {
    this.upload = { onprogress: null };
    this.headers = new Map();
    this.status = 0;
    this.responseText = "";
    FakeXMLHttpRequest.instances.push(this);
  }

  open(method, url) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name, value) {
    this.headers.set(name.toLowerCase(), value);
  }

  send(body) {
    this.body = body;
  }

  progress(loaded, total) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }

  respond(draftFile, status = 201) {
    this.status = status;
    this.responseText = JSON.stringify({ draftFile });
    this.onload?.();
  }

  failNetwork() {
    this.onerror?.();
  }
}

function installFakeXmlHttpRequest(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
  FakeXMLHttpRequest.instances = [];
  Object.defineProperty(globalThis, "XMLHttpRequest", {
    configurable: true,
    writable: true,
    value: FakeXMLHttpRequest,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "XMLHttpRequest", previous);
    else delete globalThis.XMLHttpRequest;
  });
}

test("small and boundary-sized intake photos are accepted using exact byte values", () => {
  for (const [size, type] of [
    [171, "image/png"],
    [43 * 1024, "image/jpeg"],
    [996 * 1024, "image/jpeg"],
    [Math.round(1.8 * 1024 * 1024), "image/jpeg"],
    [INTAKE_PHOTO_MAX_BYTES, "image/webp"],
  ]) {
    const result = validateIntakeMediaSelection(metadata(size, type), "image");
    assert.equal(result.sizeBytes, size);
    assert.equal(result.contentType, type);
  }
  expectCode(
    () => validateIntakeMediaSelection(metadata(INTAKE_PHOTO_MAX_BYTES + 1, "image/jpeg"), "image"),
    "FILE_TOO_LARGE",
  );
});

test("39-40 MiB and boundary-sized videos are accepted while one extra byte is rejected", () => {
  for (const size of [39 * 1024 * 1024, 40 * 1024 * 1024, INTAKE_VIDEO_MAX_BYTES]) {
    assert.equal(validateIntakeMediaSelection(metadata(size, "video/mp4"), "video").sizeBytes, size);
  }
  expectCode(
    () => validateIntakeMediaSelection(metadata(INTAKE_VIDEO_MAX_BYTES + 1, "video/mp4"), "video"),
    "FILE_TOO_LARGE",
  );
});

test("the aggregate cap accounts for replacement bytes without rejecting the exact 250 MiB boundary", () => {
  assert.equal(
    validateIntakeMediaSelection(
      metadata(INTAKE_VIDEO_MAX_BYTES, "video/mp4"),
      "video",
      INTAKE_TOTAL_MAX_BYTES,
      INTAKE_VIDEO_MAX_BYTES,
    ).nextTotalBytes,
    INTAKE_TOTAL_MAX_BYTES,
  );
  expectCode(
    () => validateIntakeMediaSelection(
      metadata(1, "image/png"),
      "image",
      INTAKE_TOTAL_MAX_BYTES,
      0,
    ),
    "TOTAL_TOO_LARGE",
  );
});

test("missing, non-finite, fractional and empty sizes are distinct from oversize errors", () => {
  for (const invalidSize of [undefined, Number.NaN, Number.POSITIVE_INFINITY, 1.5, "171"]) {
    expectCode(() => validateIntakeMediaSelection(metadata(invalidSize, "image/png"), "image"), "FILE_SIZE_UNAVAILABLE");
  }
  expectCode(() => validateIntakeMediaSelection(metadata(0, "image/png"), "image"), "FILE_EMPTY");
  expectCode(() => validateIntakeMediaSelection(metadata(171, undefined), "image"), "FILE_TYPE_UNAVAILABLE");
  expectCode(() => validateIntakeMediaSelection(metadata(171, "application/pdf"), "image"), "FILE_TYPE_INVALID");
  expectCode(() => validateIntakeMediaSelection(metadata(171, "image/png"), "image", Number.NaN), "TOTAL_SIZE_UNAVAILABLE");
});

test("video duration accepts 90 seconds and rejects unavailable metadata and 91 seconds separately", () => {
  assert.equal(validateIntakeVideoDuration(90), 90);
  expectCode(() => validateIntakeVideoDuration(undefined), "VIDEO_DURATION_UNAVAILABLE");
  expectCode(() => validateIntakeVideoDuration(Number.NaN), "VIDEO_DURATION_UNAVAILABLE");
  expectCode(() => validateIntakeVideoDuration(91), "VIDEO_TOO_LONG");
});

test("raw XHR progress reports exact selected-file bytes", () => {
  assert.deepEqual(intakeUploadProgress(0, 1_000, 1_000), { loadedBytes: 0, totalBytes: 1_000, percent: 0 });
  assert.deepEqual(intakeUploadProgress(500, 1_000, 1_000), { loadedBytes: 500, totalBytes: 1_000, percent: 50 });
  assert.deepEqual(intakeUploadProgress(999, 1_000, 1_000), { loadedBytes: 999, totalBytes: 1_000, percent: 99 });
  assert.deepEqual(intakeUploadProgress(1_000, 1_000, 1_000), { loadedBytes: 1_000, totalBytes: 1_000, percent: 100 });
});

test("staging sends one raw File body with exact metadata headers and waits for server verification", async (t) => {
  installFakeXmlHttpRequest(t);
  const file = new File([new Uint8Array(171)], "front view.png", { type: "image/png" });
  const progress = [];
  const pending = stageIntakeFile({
    submissionKey: "submission-12345678",
    uploadKey: "upload-12345678",
    file,
    mediaCategory: "front",
  }, (value) => progress.push(value));

  assert.equal(FakeXMLHttpRequest.instances.length, 1);
  const request = FakeXMLHttpRequest.instances[0];
  assert.equal(request.method, "PUT");
  assert.equal(request.url, "/api/p0/operation-files/stage");
  assert.strictEqual(request.body, file, "the selected File must be the complete raw request body");
  assert.equal(request.headers.get("content-type"), "image/png");
  assert.equal(request.headers.get("x-p0-upload-format"), "raw-binary-v1");
  assert.equal(request.headers.get("x-p0-submission-key"), "submission-12345678");
  assert.equal(request.headers.get("x-p0-upload-key"), "upload-12345678");
  assert.equal(request.headers.get("x-p0-file-name"), "front%20view.png");
  assert.equal(request.headers.get("x-p0-media-category"), "front");

  request.progress(85, 171);
  assert.equal(progress.at(-1).loadedBytes, 85);
  assert.equal(progress.at(-1).totalBytes, 171);
  assert.equal(progress.at(-1).percent, 50);
  request.respond({ objectIdentity: "object-verified", sizeBytes: 171, contentType: "image/png" });
  assert.deepEqual(await pending, {
    stageKey: "object-verified",
    sizeBytes: 171,
    contentType: "image/png",
    durationSeconds: null,
    derivativeKind: null,
  });
});

test("staging rejects a successful response unless server-confirmed size and type match", async (t) => {
  installFakeXmlHttpRequest(t);
  const firstFile = new File([new Uint8Array(43 * 1024)], "first.jpg", { type: "image/jpeg" });
  const wrongSize = stageIntakeFile({
    submissionKey: "submission-size",
    uploadKey: "upload-size",
    file: firstFile,
    mediaCategory: "front",
  }, () => undefined);
  FakeXMLHttpRequest.instances[0].respond({ objectIdentity: "object-size", sizeBytes: firstFile.size + 1, contentType: firstFile.type });
  await assert.rejects(wrongSize, (error) => error instanceof IntakeUploadError && error.code === "UPLOAD_VERIFICATION_FAILED");

  const secondFile = new File([new Uint8Array(996 * 1024)], "second.jpg", { type: "image/jpeg" });
  const wrongType = stageIntakeFile({
    submissionKey: "submission-type",
    uploadKey: "upload-type",
    file: secondFile,
    mediaCategory: "rear",
  }, () => undefined);
  FakeXMLHttpRequest.instances[1].respond({ objectIdentity: "object-type", sizeBytes: secondFile.size, contentType: "image/png" });
  await assert.rejects(wrongType, (error) => error instanceof IntakeUploadError && error.code === "UPLOAD_VERIFICATION_FAILED");
});

test("two slot uploads keep progress and failure state independent", async (t) => {
  installFakeXmlHttpRequest(t);
  const front = new File([new Uint8Array(1_000)], "front.png", { type: "image/png" });
  const rear = new File([new Uint8Array(2_000)], "rear.png", { type: "image/png" });
  const frontProgress = [];
  const rearProgress = [];
  const frontPending = stageIntakeFile({
    submissionKey: "submission-concurrent",
    uploadKey: "upload-front",
    file: front,
    mediaCategory: "front",
  }, (value) => frontProgress.push(value));
  const rearPending = stageIntakeFile({
    submissionKey: "submission-concurrent",
    uploadKey: "upload-rear",
    file: rear,
    mediaCategory: "rear",
  }, (value) => rearProgress.push(value));

  assert.equal(FakeXMLHttpRequest.instances.length, 2);
  const frontFailure = assert.rejects(
    frontPending,
    (error) => error instanceof IntakeUploadError && error.code === "UPLOAD_NETWORK_FAILED",
  );
  FakeXMLHttpRequest.instances[0].progress(250, 1_000);
  FakeXMLHttpRequest.instances[1].progress(1_000, 2_000);
  FakeXMLHttpRequest.instances[0].failNetwork();
  FakeXMLHttpRequest.instances[1].respond({ objectIdentity: "rear-verified", sizeBytes: 2_000, contentType: "image/png" });

  const rearResult = await rearPending;
  await frontFailure;
  assert.equal(frontProgress.at(-1).percent, 25);
  assert.equal(rearProgress.at(-1).percent, 50);
  assert.equal(rearResult.stageKey, "rear-verified");
});
