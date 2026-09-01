"use client";

export const INTAKE_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const INTAKE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const INTAKE_TOTAL_MAX_BYTES = 250 * 1024 * 1024;
export const INTAKE_VIDEO_MAX_SECONDS = 90;
export const INTAKE_PREPROCESS_TIMEOUT_MS = 12_000;

export type IntakeUploadProgress = {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSecond: number | null;
  etaSeconds: number | null;
};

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

export function stageIntakeFile(options: StageOptions, onProgress: (progress: IntakeUploadProgress) => void) {
  return new Promise<StagedIntakeFile>((resolve, reject) => {
    const body = new FormData();
    body.set("submissionKey", options.submissionKey);
    body.set("uploadKey", options.uploadKey);
    body.set("file", options.file);
    body.set("mediaCategory", options.mediaCategory);
    if (options.durationSeconds) body.set("durationSeconds", String(options.durationSeconds));
    if (options.derivativeKind) body.set("derivativeKind", options.derivativeKind);
    if (options.parentUploadKey) body.set("parentUploadKey", options.parentUploadKey);

    const request = new XMLHttpRequest();
    const samples: Array<{ at: number; loaded: number }> = [];
    request.open("PUT", "/api/p0/operation-files/stage");
    request.withCredentials = true;
    request.timeout = 180_000;
    request.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const now = performance.now();
      samples.push({ at: now, loaded: event.loaded });
      while (samples.length > 2 && now - samples[0].at > 5_000) samples.shift();
      const first = samples[0];
      const seconds = first ? (now - first.at) / 1_000 : 0;
      const speed = seconds >= 0.25 ? Math.max(0, (event.loaded - first.loaded) / seconds) : null;
      const remaining = Math.max(0, event.total - event.loaded);
      onProgress({
        loadedBytes: event.loaded,
        totalBytes: event.total,
        percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
        bytesPerSecond: speed && Number.isFinite(speed) ? speed : null,
        etaSeconds: speed && speed > 0 ? remaining / speed : null,
      });
    };
    request.onerror = () => reject(new Error("ارتباط هنگام آپلود قطع شد"));
    request.ontimeout = () => reject(new Error("زمان آپلود به پایان رسید"));
    request.onload = () => {
      let payload: unknown = null;
      try { payload = JSON.parse(request.responseText || "null"); } catch {}
      if (request.status < 200 || request.status >= 300 || !payload || typeof payload !== "object" || !("draftFile" in payload)) {
        reject(new Error(responseError(payload, "ثبت موقت و تأیید فایل کامل نشد")));
        return;
      }
      const stage = payload.draftFile;
      if (!stage || typeof stage !== "object" || !("objectIdentity" in stage)) {
        reject(new Error("پاسخ تأیید فایل قابل بررسی نیست"));
        return;
      }
      resolve({
        stageKey: String(stage.objectIdentity),
        sizeBytes: Number("sizeBytes" in stage ? stage.sizeBytes : options.file.size),
        contentType: String("contentType" in stage ? stage.contentType : options.file.type),
        durationSeconds: "durationSeconds" in stage && stage.durationSeconds != null ? Number(stage.durationSeconds) : null,
        derivativeKind: "derivativeKind" in stage ? stage.derivativeKind as "thumbnail" | "poster" | null : null,
      });
    };
    request.send(body);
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

export function createVideoPoster(file: File) {
  return new Promise<File>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    let timeout = 0;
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
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        fail(new Error("مدت فیلم قابل بررسی نیست"));
        return;
      }
      video.currentTime = Math.min(Math.max(0.1, video.duration / 3), Math.max(0.1, video.duration - 0.1));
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
        resolve(new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "intake"}-poster.webp`, { type: "image/webp" }));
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

export function readVideoDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    let timeout = 0;
    const finish = () => {
      window.clearTimeout(timeout);
      video.onerror = null;
      video.onloadedmetadata = null;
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
    timeout = window.setTimeout(() => fail(new Error("زمان بررسی مدت فیلم به پایان رسید؛ فیلم را دوباره انتخاب کنید")), INTAKE_PREPROCESS_TIMEOUT_MS);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = Number(video.duration);
      if (!Number.isFinite(duration) || duration <= 0) {
        fail(new Error("مدت فیلم قابل بررسی نیست"));
        return;
      }
      settled = true;
      finish();
      resolve(duration);
    };
    video.onerror = () => fail(new Error("فیلم انتخاب‌شده قابل خواندن نیست"));
    video.src = url;
  });
}

export async function prepareIntakeMedia(file: File, kind: "image" | "video") {
  if (kind === "image") return { durationSeconds: null, previewFile: await createImageThumbnail(file) };
  const [durationSeconds, previewFile] = await Promise.all([readVideoDuration(file), createVideoPoster(file)]);
  if (durationSeconds > INTAKE_VIDEO_MAX_SECONDS) throw new Error("فیلم پذیرش نباید بیشتر از ۹۰ ثانیه باشد");
  return { durationSeconds, previewFile };
}
