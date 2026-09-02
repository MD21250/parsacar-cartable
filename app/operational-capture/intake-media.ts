"use client";

export const INTAKE_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const INTAKE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const INTAKE_TOTAL_MAX_BYTES = 250 * 1024 * 1024;
export const INTAKE_VIDEO_MAX_SECONDS = 90;
export const INTAKE_PREPROCESS_TIMEOUT_MS = 12_000;

const INTAKE_PHOTO_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const INTAKE_VIDEO_CONTENT_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export type IntakeMediaKind = "image" | "video";
export type IntakeMediaValidationCode =
  | "FILE_SIZE_UNAVAILABLE"
  | "FILE_EMPTY"
  | "FILE_TYPE_UNAVAILABLE"
  | "FILE_TYPE_INVALID"
  | "FILE_TOO_LARGE"
  | "TOTAL_SIZE_UNAVAILABLE"
  | "TOTAL_TOO_LARGE"
  | "VIDEO_DURATION_UNAVAILABLE"
  | "VIDEO_TOO_LONG";

export class IntakeMediaValidationError extends Error {
  readonly code: IntakeMediaValidationCode;

  constructor(code: IntakeMediaValidationCode, message: string) {
    super(message);
    this.name = "IntakeMediaValidationError";
    this.code = code;
  }
}

export class IntakeUploadError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = "UPLOAD_FAILED", status = 0) {
    super(message);
    this.name = "IntakeUploadError";
    this.code = code;
    this.status = status;
  }
}

type IntakeMediaFileMetadata = { size?: unknown; type?: unknown };

function safeByteCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function validateIntakeMediaSelection(
  file: IntakeMediaFileMetadata,
  kind: IntakeMediaKind,
  currentTotalBytes = 0,
  replacingBytes = 0,
) {
  const sizeBytes = safeByteCount(file?.size);
  if (sizeBytes == null) {
    throw new IntakeMediaValidationError("FILE_SIZE_UNAVAILABLE", "حجم فایل قابل بررسی نیست؛ فایل را دوباره انتخاب کنید");
  }
  if (sizeBytes === 0) {
    throw new IntakeMediaValidationError("FILE_EMPTY", "فایل انتخاب‌شده خالی است");
  }
  const contentType = typeof file?.type === "string" ? file.type.split(";", 1)[0].trim().toLowerCase() : "";
  if (!contentType) {
    throw new IntakeMediaValidationError("FILE_TYPE_UNAVAILABLE", "نوع فایل قابل بررسی نیست؛ فایل را دوباره انتخاب کنید");
  }
  const allowedTypes = kind === "image" ? INTAKE_PHOTO_CONTENT_TYPES : INTAKE_VIDEO_CONTENT_TYPES;
  if (!allowedTypes.has(contentType)) {
    throw new IntakeMediaValidationError(
      "FILE_TYPE_INVALID",
      kind === "image" ? "یک فایل تصویری JPG، PNG یا WebP معتبر انتخاب کنید" : "یک فایل ویدئویی MP4، WebM یا MOV معتبر انتخاب کنید",
    );
  }
  const perFileLimit = kind === "image" ? INTAKE_PHOTO_MAX_BYTES : INTAKE_VIDEO_MAX_BYTES;
  if (sizeBytes > perFileLimit) {
    throw new IntakeMediaValidationError(
      "FILE_TOO_LARGE",
      kind === "image" ? "حجم عکس نباید بیشتر از ۱۵ مگابایت باشد" : "حجم فیلم نباید بیشتر از ۵۰ مگابایت باشد",
    );
  }
  const safeCurrentTotal = safeByteCount(currentTotalBytes);
  const safeReplacing = safeByteCount(replacingBytes);
  if (safeCurrentTotal == null || safeReplacing == null) {
    throw new IntakeMediaValidationError("TOTAL_SIZE_UNAVAILABLE", "حجم رسانه‌های پیش‌نویس قابل بررسی نیست؛ پیش‌نویس را دوباره باز کنید");
  }
  const nextTotalBytes = Math.max(0, safeCurrentTotal - safeReplacing) + sizeBytes;
  if (!Number.isSafeInteger(nextTotalBytes)) {
    throw new IntakeMediaValidationError("TOTAL_SIZE_UNAVAILABLE", "حجم رسانه‌های پیش‌نویس قابل بررسی نیست؛ پیش‌نویس را دوباره باز کنید");
  }
  if (nextTotalBytes > INTAKE_TOTAL_MAX_BYTES) {
    throw new IntakeMediaValidationError("TOTAL_TOO_LARGE", "مجموع رسانه‌های پذیرش نباید بیشتر از ۲۵۰ مگابایت باشد");
  }
  return { sizeBytes, contentType, nextTotalBytes };
}

export function validateIntakeVideoDuration(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new IntakeMediaValidationError("VIDEO_DURATION_UNAVAILABLE", "مدت فیلم قابل بررسی نیست");
  }
  if (value > INTAKE_VIDEO_MAX_SECONDS) {
    throw new IntakeMediaValidationError("VIDEO_TOO_LONG", "فیلم پذیرش نباید بیشتر از ۹۰ ثانیه باشد");
  }
  return value;
}

export type IntakeUploadProgress = {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSecond: number | null;
  etaSeconds: number | null;
};

export function intakeUploadProgress(loadedRequestBytes: number, totalRequestBytes: number, fileSizeBytes: number) {
  const requestLoaded = Math.max(0, Number.isFinite(loadedRequestBytes) ? loadedRequestBytes : 0);
  const requestTotal = Math.max(0, Number.isFinite(totalRequestBytes) ? totalRequestBytes : 0);
  const fileTotal = safeByteCount(fileSizeBytes);
  if (fileTotal == null || fileTotal === 0) {
    return { loadedBytes: 0, totalBytes: fileTotal || 0, percent: 0 };
  }
  // The request body is the raw File, so XHR reports actual file bytes. The
  // request total is retained only as a sanity ceiling for browser variance.
  const loadedBytes = Math.min(fileTotal, Math.floor(requestTotal > 0 ? Math.min(requestLoaded, requestTotal) : requestLoaded));
  return {
    loadedBytes,
    totalBytes: fileTotal,
    percent: loadedBytes >= fileTotal ? 100 : Math.min(99, Math.round((loadedBytes / fileTotal) * 100)),
  };
}

export type StagedIntakeFile = {
  stageKey: string;
  sizeBytes: number;
  contentType: string;
  durationSeconds?: number | null;
  derivativeKind?: "thumbnail" | "poster" | null;
};

type StageOptions = {
  submissionKey: string;
  uploadKey: string;
  file: File;
  mediaCategory: string;
  durationSeconds?: number | null;
  derivativeKind?: "thumbnail" | "poster";
  parentUploadKey?: string;
};

type DiscardOptions = {
  submissionKey: string;
  uploadKey: string;
  reason: string;
};

function responseError(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object" || !("error" in payload)) return fallback;
  const error = payload.error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message || fallback);
  return fallback;
}

function responseErrorCode(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("error" in payload)) return "UPLOAD_FAILED";
  const error = payload.error;
  return error && typeof error === "object" && "code" in error ? String(error.code || "UPLOAD_FAILED") : "UPLOAD_FAILED";
}

function normalizedContentType(value: unknown) {
  return typeof value === "string" ? value.split(";", 1)[0].trim().toLowerCase() : "";
}

export function stageIntakeFile(options: StageOptions, onProgress: (progress: IntakeUploadProgress) => void) {
  return new Promise<StagedIntakeFile>((resolve, reject) => {
    const sizeBytes = safeByteCount(options.file?.size);
    const contentType = normalizedContentType(options.file?.type);
    if (sizeBytes == null) {
      reject(new IntakeUploadError("حجم فایل قابل بررسی نیست؛ فایل را دوباره انتخاب کنید", "FILE_SIZE_UNAVAILABLE"));
      return;
    }
    if (sizeBytes === 0) {
      reject(new IntakeUploadError("فایل انتخاب‌شده خالی است", "FILE_EMPTY"));
      return;
    }
    if (!contentType) {
      reject(new IntakeUploadError("نوع فایل قابل بررسی نیست؛ فایل را دوباره انتخاب کنید", "FILE_TYPE_UNAVAILABLE"));
      return;
    }

    const request = new XMLHttpRequest();
    const samples: Array<{ at: number; loaded: number }> = [{ at: performance.now(), loaded: 0 }];
    request.open("PUT", "/api/p0/operation-files/stage");
    request.withCredentials = true;
    request.timeout = 180_000;
    request.setRequestHeader("content-type", contentType);
    request.setRequestHeader("x-p0-upload-format", "raw-binary-v1");
    request.setRequestHeader("x-p0-submission-key", options.submissionKey);
    request.setRequestHeader("x-p0-upload-key", options.uploadKey);
    request.setRequestHeader("x-p0-file-name", encodeURIComponent(options.file.name || "file"));
    request.setRequestHeader("x-p0-media-category", options.mediaCategory);
    if (options.durationSeconds != null) request.setRequestHeader("x-p0-duration-seconds", String(options.durationSeconds));
    if (options.derivativeKind) request.setRequestHeader("x-p0-derivative-kind", options.derivativeKind);
    if (options.parentUploadKey) request.setRequestHeader("x-p0-parent-upload-key", options.parentUploadKey);
    request.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const now = performance.now();
      const measured = intakeUploadProgress(event.loaded, event.total, options.file.size);
      samples.push({ at: now, loaded: measured.loadedBytes });
      while (samples.length > 2 && now - samples[0].at > 5_000) samples.shift();
      const first = samples[0];
      const seconds = first ? (now - first.at) / 1_000 : 0;
      const speed = seconds >= 0.25 ? Math.max(0, (measured.loadedBytes - first.loaded) / seconds) : null;
      const remaining = Math.max(0, measured.totalBytes - measured.loadedBytes);
      onProgress({
        ...measured,
        bytesPerSecond: speed && Number.isFinite(speed) ? speed : null,
        etaSeconds: speed && speed > 0 ? remaining / speed : null,
      });
    };
    request.onerror = () => reject(new IntakeUploadError("ارتباط هنگام آپلود قطع شد", "UPLOAD_NETWORK_FAILED"));
    request.ontimeout = () => reject(new IntakeUploadError("زمان آپلود به پایان رسید", "UPLOAD_TIMEOUT"));
    request.onload = () => {
      let payload: unknown = null;
      try { payload = JSON.parse(request.responseText || "null"); } catch {}
      if (request.status < 200 || request.status >= 300 || !payload || typeof payload !== "object" || !("draftFile" in payload)) {
        reject(new IntakeUploadError(
          responseError(payload, "ثبت موقت و تأیید فایل کامل نشد"),
          responseErrorCode(payload),
          request.status,
        ));
        return;
      }
      const stage = payload.draftFile;
      if (!stage || typeof stage !== "object" || !("objectIdentity" in stage)) {
        reject(new IntakeUploadError("پاسخ تأیید فایل قابل بررسی نیست", "UPLOAD_VERIFICATION_FAILED", request.status));
        return;
      }
      const verifiedSize = Number("sizeBytes" in stage ? stage.sizeBytes : NaN);
      const verifiedType = normalizedContentType("contentType" in stage ? stage.contentType : "");
      if (!Number.isSafeInteger(verifiedSize) || verifiedSize !== sizeBytes || verifiedType !== contentType) {
        reject(new IntakeUploadError("تأیید اندازه یا نوع فایل در فضای نگهداری کامل نشد", "UPLOAD_VERIFICATION_FAILED", request.status));
        return;
      }
      resolve({
        stageKey: String(stage.objectIdentity),
        sizeBytes: verifiedSize,
        contentType: verifiedType,
        durationSeconds: "durationSeconds" in stage && stage.durationSeconds != null ? Number(stage.durationSeconds) : null,
        derivativeKind: "derivativeKind" in stage ? stage.derivativeKind as "thumbnail" | "poster" | null : null,
      });
    };
    request.send(options.file);
  });
}

export async function discardStagedIntakeFile(options: DiscardOptions) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch("/api/p0/operation-files/stage/discard", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
      headers: { "content-type": "application/json", "idempotency-key": `discard-${options.uploadKey}` },
      body: JSON.stringify(options),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok || !payload || typeof payload !== "object" || !("discarded" in payload)) {
      throw new Error(responseError(payload, "پاک‌سازی فایل موقت کامل نشد"));
    }
    return payload as { discarded: true; uploadKey: string; deletedObjects: number; replayed?: boolean };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new Error("زمان پاک‌سازی فایل موقت به پایان رسید");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

function withDeadline<T>(work: Promise<T>, timeoutMs: number, message: string, onLateValue?: (value: T) => void) {
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    const timeout = window.setTimeout(() => {
      finished = true;
      reject(new Error(message));
    }, timeoutMs);
    work.then((value) => {
      if (finished) {
        onLateValue?.(value);
        return;
      }
      finished = true;
      window.clearTimeout(timeout);
      resolve(value);
    }, (error) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      reject(error);
    });
  });
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("پیش‌نمایش تصویر ساخته نشد")), "image/webp", quality));
}

async function compactWebp(canvas: HTMLCanvasElement) {
  let quality = 0.78;
  let blob = await canvasBlob(canvas, quality);
  while (blob.size > 100 * 1024 && quality > 0.42) {
    quality -= 0.09;
    blob = await canvasBlob(canvas, quality);
  }
  if (blob.size <= 120 * 1024) return blob;
  const reduced = document.createElement("canvas");
  const ratio = Math.sqrt((100 * 1024) / blob.size);
  reduced.width = Math.max(240, Math.round(canvas.width * ratio));
  reduced.height = Math.max(160, Math.round(canvas.height * ratio));
  reduced.getContext("2d", { alpha: false })?.drawImage(canvas, 0, 0, reduced.width, reduced.height);
  return canvasBlob(reduced, 0.55);
}

async function buildImageThumbnail(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await withDeadline(
      createImageBitmap(file, { imageOrientation: "from-image" }),
      INTAKE_PREPROCESS_TIMEOUT_MS,
      "زمان آماده‌سازی پیش‌نمایش عکس به پایان رسید؛ فایل را دوباره انتخاب کنید",
      (lateBitmap) => lateBitmap.close(),
    );
  } catch {
    throw new Error("برای ساخت پیش‌نمایش سبک، عکس JPG، PNG یا WebP انتخاب کنید");
  }
  try {
    const scale = Math.min(1, 480 / Math.max(1, bitmap.width));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("پیش‌نمایش تصویر ساخته نشد");
    context.fillStyle = "#f2f1ee";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await compactWebp(canvas);
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "intake"}-thumb.webp`, { type: "image/webp" });
  } finally {
    bitmap.close();
  }
}

export function createImageThumbnail(file: File) {
  return withDeadline(
    buildImageThumbnail(file),
    INTAKE_PREPROCESS_TIMEOUT_MS,
    "زمان آماده‌سازی پیش‌نمایش عکس به پایان رسید؛ فایل را دوباره انتخاب کنید",
  );
}

function createVideoPreview(file: File) {
  return new Promise<{ durationSeconds: number; previewFile: File }>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    let timeout = 0;
    let durationSeconds = 0;
    video.muted = true;
    video.preload = "metadata";
    video.playsInline = true;
    const finish = () => {
      window.clearTimeout(timeout);
      video.onerror = null;
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      finish();
      reject(error);
    };
    timeout = window.setTimeout(() => fail(new Error("زمان آماده‌سازی Poster فیلم به پایان رسید؛ فیلم را دوباره انتخاب کنید")), INTAKE_PREPROCESS_TIMEOUT_MS);
    video.onerror = () => fail(new Error("Poster فیلم قابل ساخت نیست؛ یک فیلم MP4 یا WebM معتبر انتخاب کنید"));
    video.onloadedmetadata = () => {
      try {
        durationSeconds = validateIntakeVideoDuration(Number(video.duration));
        video.currentTime = Math.min(Math.max(0.1, durationSeconds / 3), Math.max(0.1, durationSeconds - 0.1));
      } catch (error) {
        fail(error instanceof Error ? error : new Error("مدت فیلم قابل بررسی نیست"));
      }
    };
    video.onseeked = async () => {
      if (settled) return;
      try {
        const scale = Math.min(1, 480 / Math.max(1, video.videoWidth));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Poster فیلم ساخته نشد");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await compactWebp(canvas);
        settled = true;
        resolve({
          durationSeconds,
          previewFile: new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "intake"}-poster.webp`, { type: "image/webp" }),
        });
      } catch (error) {
        if (!settled) {
          settled = true;
          reject(error);
        }
      } finally {
        finish();
      }
    };
    video.src = url;
  });
}

export async function createVideoPoster(file: File) {
  return (await createVideoPreview(file)).previewFile;
}

export async function readVideoDuration(file: File) {
  return (await createVideoPreview(file)).durationSeconds;
}

export async function prepareIntakeMedia(file: File, kind: "image" | "video") {
  if (kind === "image") return { durationSeconds: null, previewFile: await createImageThumbnail(file) };
  return createVideoPreview(file);
}
