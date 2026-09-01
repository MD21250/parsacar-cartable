"use client";

export const INTAKE_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const INTAKE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const INTAKE_TOTAL_MAX_BYTES = 250 * 1024 * 1024;
export const INTAKE_VIDEO_MAX_SECONDS = 90;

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
        derivativeKind: "derivativeKind" in stage ? stage.derivativeKind as "thumbnail" | "poster" | null : null,
      });
    };
    request.send(body);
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

export async function createImageThumbnail(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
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

export function createVideoPoster(file: File) {
  return new Promise<File>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    video.playsInline = true;
    const finish = () => URL.revokeObjectURL(url);
    video.onerror = () => { finish(); reject(new Error("Poster فیلم قابل ساخت نیست؛ یک فیلم MP4 یا WebM معتبر انتخاب کنید")); };
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(Math.max(0.1, video.duration / 3), Math.max(0.1, video.duration - 0.1));
    };
    video.onseeked = async () => {
      try {
        const scale = Math.min(1, 480 / Math.max(1, video.videoWidth));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Poster فیلم ساخته نشد");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await compactWebp(canvas);
        resolve(new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "intake"}-poster.webp`, { type: "image/webp" }));
      } catch (error) {
        reject(error);
      } finally {
        finish();
      }
    };
    video.src = url;
  });
}
