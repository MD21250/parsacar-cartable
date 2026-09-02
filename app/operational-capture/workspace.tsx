"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { formatJalaliDateTime, jalaliDateTimeToIso, jalaliDateToIsoDate, PersianDateTimeField, toLatinDigits } from "./persian-date";
import { IranianPlateField, iranianPlatePartsFromForm, iranianPlateValue, parseIranianPlateParts } from "./iranian-plate";
import { deleteIntakeDraft, loadIntakeDraft, saveIntakeDraft, type DraftMediaItem, type IntakeDraft, type IntakeDraftScope } from "./intake-draft";
import {
  discardStagedIntakeFile, prepareIntakeMedia, stageIntakeFile, validateIntakeMediaSelection,
  type IntakeUploadProgress,
} from "./intake-media";

type VehicleCycle = { cycleKey: string; label: string; number: number; status: string; openedOn: string; closedOn: string | null };
type VehicleOption = { vehicleKey: string; name?: string; label: string; plate: string | null; plateType?: string | null; operationalReference?: string | null; vin?: string | null; modelYear?: number | null; color?: string | null; colorCode?: string | null; currentStatus: string; cycles: VehicleCycle[]; openActionCount?: number; urgentActionCount?: number; thumbnailHref?: string | null };
type Task = { taskKey: string; title: string; description: string; status: string; priority: string; dueAt: string; vehicleKey: string; cycleKey: string; vehicleLabel: string; cycleLabel: string; assignee: string; latestUpdateKey: string | null; progress: number | null; result: string | null; performedAt: string | null; reviewDecision: string | null; reviewNote: string | null; evidenceCount: number };
type ProviderWork = { providerWorkKey: string; provider: string; title: string; description: string; status: string; performedAt: string; referredAt: string; expectedCompletionAt: string | null; recordedAt: string; amountState: "known" | "unpriced"; financialReview: string; amountRial?: number | null; reportedAmountRial?: number | null; completionReport?: string | null; vehicleKey: string; cycleKey: string; vehicleLabel: string; cycleLabel: string };
type Attachment = { attachmentKey: string; fileName: string; contentType: string; sizeBytes: number; sha256: string; sourceKind: string; createdAt: string; downloadHref: string; lifecycleState?: "active" | "replaced" | "deleted" };
type QuickReport = { reportKey: string; businessDate: string; occurredAt: string | null; timeProvided: boolean; text: string; status: string; createdAt: string; links: Array<{ kind: string; entityKey: string; vehicleKey?: string | null }>; files: Array<{ fileKey: string; fileName: string; contentType: string; sizeBytes: number; downloadHref: string }> };
type IntakeFile = { fileKey: string; fileName: string; contentType: string; sizeBytes: number; createdAt?: string; downloadHref: string; thumbnailHref?: string | null; posterHref?: string | null; mediaCategory?: string | null; durationSeconds?: number | null; verified?: boolean };
type IntakeItem = { code: string; label: string; note?: string | null };
type Intake = { intakeKey: string; operationalReference: string; businessDate: string; occurredAt: string | null; timeProvided: boolean; vehicleType?: { code: string; label: string } | null; description?: string | null; insuranceExpiresOn?: string | null; technicalInspectionExpiresOn?: string | null; fuelCardPinSet?: boolean; documentFollowUps?: string[]; documents: IntakeItem[]; belongings: IntakeItem[]; files: IntakeFile[] };
type WorkspaceData = {
  draftScope: IntakeDraftScope;
  role: { id: string; label: string };
  permissions: { intake: boolean; createWorkOrder: boolean; progressAssignedWork: boolean; reviewWork: boolean; recordProviderWork: boolean; recordKnownAmount: boolean; financialReview: boolean; createProvider: boolean; manageEvidence: boolean; quickReports: boolean; archiveVehicle: boolean };
  vehicles: VehicleOption[];
  assignees: Array<{ subjectKey: string; label: string; role: string }>;
  providers: Array<{ providerKey: string; label: string; group: string }>;
  actionCenter: { myTasks: Task[]; tasks: Task[]; overdue: Task[]; pendingReviews: Task[]; blockedWork: ProviderWork[]; vehiclesRequiringAction: Array<{ vehicleKey: string; label: string; cycleKey: string; cycleLabel: string }> };
};
type DossierTimelineItem = { action: string; entityKind: string; recordedAt: string; detail?: { photoCount?: number; videoCount?: number; files?: Array<{ fileName?: string; mediaCategory?: string }> } | null };
type Dossier = { vehicle: { vehicleKey: string; label: string; plate: string | null; plateType?: string | null; operationalReference?: string | null; vin?: string | null; modelYear?: number | null; color?: string | null; colorCode?: string | null; status: string }; cycle: VehicleCycle; intake: Intake | null; tasks: Task[]; providerWork: ProviderWork[]; attachments: Attachment[]; timeline: DossierTimelineItem[]; currentStatus: string };
type Tab = "actions" | "reports" | "vehicles" | "inventory" | "search" | "tasks" | "providers" | "dossier";
type SearchBy = "vin" | "plate" | "vehicle_type";
type SearchState = { by: SearchBy; vin: string; vehicleType: string; plate: { serial: string; letter: string; middle: string; iranCode: string }; result: VehicleOption[] | null; error: string };
type CaptureIconName = "home" | "car" | "search" | "task" | "provider" | "file" | "refresh" | "alert" | "check" | "menu" | "logout";

const fa = new Intl.NumberFormat("fa-IR");
const faDate = { format: (date: Date) => formatJalaliDateTime(date) };
const futureDate = (hours: number) => new Date(Date.now() + hours * 3_600_000);
const PROVIDER_DIALOG_HISTORY_KEY = "p0ProviderDialog";
const VEHICLE_TYPE_OPTIONS = [
  ["nissan_pickup", "نیسان پیکاپ"], ["roniz", "رونیز"], ["zamyad_rich", "زامیاد ریچ"],
  ["foton_tunland_automatic", "فوتون تونلند اتوماتیک"], ["kmc_t8", "KMC T8"], ["kmc_t9", "KMC T9"],
  ["nissan_single_cab_4wd", "نیسان تک‌کابین دودیفرانسیل"], ["other", "سایر"],
] as const;
const VEHICLE_COLOR_OPTIONS = [
  ["white", "سفید"], ["black", "مشکی"], ["charcoal", "نوک‌مدادی"], ["gray", "خاکستری"],
  ["silver", "نقره‌ای"], ["red", "قرمز"], ["orange", "نارنجی"], ["other", "سایر"],
] as const;
type PhotoGroupKey = "exterior" | "interior";
const INTAKE_PHOTO_GROUPS: ReadonlyArray<readonly [PhotoGroupKey, string, ReadonlyArray<readonly [string, string]>]> = [
  ["exterior", "بیرون خودرو", [
    ["front", "نمای جلو"], ["rear", "نمای پشت"], ["driver_side", "سمت راننده"],
    ["passenger_side", "سمت شاگرد"], ["engine_bay", "داخل موتور"],
  ]],
  ["interior", "داخل خودرو", [
    ["front_cabin", "داخل کابین جلو"], ["rear_cabin", "داخل کابین عقب"],
  ]],
];
type IntakeMediaItem = DraftMediaItem & { kind: "image" | "video" };
type OperationUpload = { file: File; mediaCategory?: string; durationSeconds?: number | null; submissionKey?: string; idempotencyKey?: string };

function contextHref(pathname: string, vehicleKey: string, cycleKey: string) {
  const params = new URLSearchParams();
  if (vehicleKey) params.set("vehicle", vehicleKey);
  if (cycleKey) params.set("cycle", cycleKey);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function Icon({ name }: { name: CaptureIconName }) {
  const paths: Record<string, ReactNode> = {
    home: <><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M9 20v-6h6v6"/></>,
    car: <><path d="m5 16-1 3m15-3 1 3M3 13l2-6h14l2 6v5H3z"/><circle cx="7" cy="16" r="1"/><circle cx="17" cy="16" r="1"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></>,
    task: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></>,
    provider: <><circle cx="12" cy="8" r="3"/><path d="M5 20c.5-4 3-6 7-6s6.5 2 7 6M4 9h3M17 9h3"/></>,
    file: <><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M18.5 11A7 7 0 0 0 6 7.5L4 10M5.5 13A7 7 0 0 0 18 16.5l2-2.5"/></>,
    alert: <><path d="M12 3 2.8 20h18.4z"/><path d="M12 9v5M12 17h.01"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
    logout: <><path d="M10 5H5v14h5M14 8l4 4-4 4M18 12H9"/></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init });
  const contentType = response.headers.get("content-type") || "";
  const payload: unknown = contentType.includes("application/json") ? await response.json() : null;
  const errorMessage = payload && typeof payload === "object" && "error" in payload
    ? typeof payload.error === "string"
      ? payload.error
      : payload.error && typeof payload.error === "object" && "message" in payload.error
        ? String(payload.error.message || "")
        : ""
    : "";
  if (!response.ok) throw new Error(errorMessage || "انجام درخواست کامل نشد");
  return payload as T;
}

function command(body: unknown): RequestInit {
  const signature = JSON.stringify(body);
  let hash = 2166136261;
  for (let index = 0; index < signature.length; index += 1) hash = Math.imul(hash ^ signature.charCodeAt(index), 16777619);
  const storageKey = `parsacar:operation:${new Date().toISOString().slice(0, 10)}:${(hash >>> 0).toString(16)}`;
  let key = crypto.randomUUID();
  try {
    key = window.sessionStorage.getItem(storageKey) || key;
    window.sessionStorage.setItem(storageKey, key);
  } catch {}
  return {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify(body),
  };
}

function commandWithKey(body: unknown, key: string): RequestInit {
  return { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(body) };
}

function compactPlate(value: string | null) {
  if (!value) return "بدون پلاک";
  return value.replace(/\s+/g, " ").trim();
}

function vehicleColorSwatch(code?: string | null, label?: string | null) {
  const colors: Record<string, string> = { white: "#f7f7f4", black: "#242424", charcoal: "#4c5053", gray: "#85898b", silver: "#bcc1c4", red: "#ba3630", orange: "#e96b2c" };
  const labels: Record<string, string> = { سفید: "white", مشکی: "black", "نوک‌مدادی": "charcoal", خاکستری: "gray", "نقره‌ای": "silver", قرمز: "red", نارنجی: "orange" };
  return colors[String(code || "")] || colors[labels[String(label || "")]] || "#d7d5cf";
}

function daysPresent(openedOn: string) {
  const start = new Date(`${openedOn.slice(0, 10)}T00:00:00+03:30`).getTime();
  return Number.isFinite(start) ? Math.max(1, Math.floor((Date.now() - start) / 86_400_000) + 1) : 1;
}

function mediaCategoryLabel(category?: string | null) {
  const labels: Record<string, string> = {
    front: "نمای جلو", rear: "نمای پشت", driver_side: "سمت راننده", passenger_side: "سمت شاگرد",
    engine_bay: "داخل موتور", front_cabin: "داخل کابین جلو", rear_cabin: "داخل کابین عقب",
    intake_video: "فیلم پذیرش", intake_audio: "صدای توضیحات",
  };
  return category ? labels[category] || "فایل پذیرش" : "فایل پذیرش";
}

function formatFileBytes(value: number) {
  if (value < 1024) return `${fa.format(Math.max(0, Math.round(value)))} بایت`;
  if (value >= 1024 * 1024) return `${fa.format(Math.round(value / 1024 / 1024 * 10) / 10)} مگابایت`;
  return `${fa.format(Math.round(value / 1024 * 10) / 10)} کیلوبایت`;
}

function formatUploadSpeed(value?: number | null) {
  if (!value || value <= 0) return "در حال محاسبه سرعت…";
  if (value < 1024) return `${fa.format(Math.max(1, Math.round(value)))} بایت بر ثانیه`;
  return value >= 1024 * 1024
    ? `${fa.format(Math.round(value / 1024 / 1024 * 10) / 10)} مگابایت بر ثانیه`
    : `${fa.format(Math.max(1, Math.round(value / 1024)))} کیلوبایت بر ثانیه`;
}

function uploadStatusLabel(item: IntakeMediaItem | null, kind: "image" | "video") {
  if (!item) return kind === "video" ? "حداکثر ۵۰ مگابایت و ۹۰ ثانیه" : "حداکثر ۱۵ مگابایت";
  if (item.status === "preparing") return "در حال آماده‌سازی";
  if (item.status === "uploading") return `در حال آپلود — ${fa.format(item.progress)}٪`;
  if (item.status === "verifying") return "در حال تأیید";
  if (item.status === "staged") return "آپلود شد؛ آماده اتصال به پذیرش";
  if (item.status === "confirmed") return "آپلود کامل و تأیید شد ✓";
  if (item.status === "failed") return "ناموفق — تلاش مجدد";
  return item.queueReason === "offline" ? "در صف ارسال — آفلاین" : "در صف ارسال — محدودیت هم‌زمانی";
}

async function discardDraftMedia(submissionKey: string, item: DraftMediaItem, reason: string) {
  if (!item.stageKey || item.status === "confirmed") return;
  await discardStagedIntakeFile({ submissionKey, uploadKey: item.idempotencyKey, reason });
}

function optionalTehranDate(value: FormDataEntryValue | null, label: string) {
  const raw = String(value || "").trim();
  const datePart = raw.split(/\s+/)[0];
  const timeProvided = /\s+\d{1,2}:\d{2}$/.test(toLatinDigits(raw));
  return {
    businessDate: jalaliDateToIsoDate(datePart, label),
    occurredAt: timeProvided ? jalaliDateTimeToIso(raw, label) : null,
    timeProvided,
  };
}

async function uploadOperationFiles(sourceKind: "vehicle_intake" | "quick_report", sourceKey: string, files: Array<File | OperationUpload>) {
  for (const entry of files) {
    const upload = entry instanceof File ? { file: entry } : entry;
    const body = new FormData();
    body.set("sourceKind", sourceKind);
    body.set("sourceKey", sourceKey);
    body.set("file", upload.file);
    if (upload.mediaCategory) body.set("mediaCategory", upload.mediaCategory);
    if (upload.durationSeconds) body.set("durationSeconds", String(upload.durationSeconds));
    if (upload.submissionKey) body.set("submissionKey", upload.submissionKey);
    await api("/api/p0/operation-files", { method: "POST", headers: { "idempotency-key": upload.idempotencyKey || crypto.randomUUID() }, body });
  }
}

function Panel({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return <section className="capture-panel"><header><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>{action}</header>{children}</section>;
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-state"><span><Icon name="file" /></span><p>{children}</p></div>;
}

function Status({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warning" | "danger" }) {
  return <span className={`capture-status ${tone}`}>{children}</span>;
}

function CollapsibleIntakeHeading({ title, summary, icon, open, onToggle }: {
  title: string; summary: string; icon: CaptureIconName; open: boolean; onToggle: () => void;
}) {
  return <button type="button" className="collapsible-heading" aria-expanded={open} onClick={onToggle}>
    <span className="collapsible-heading-copy"><span className="section-heading-icon"><Icon name={icon}/></span><span><b>{title}</b><small>{summary}</small></span></span>
    <b aria-hidden="true">{open ? "−" : "+"}</b>
  </button>;
}

function PersianFileField({ name, label, required = false, hint }: { name: string; label: string; required?: boolean; hint?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  return <label className="persian-file-field"><span>{label}</span><span className="persian-file-control"><input ref={input} name={name} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required={required} onChange={(event) => setFileName(event.target.files?.[0]?.name || "")}/><button type="button" className="secondary" onClick={() => input.current?.click()}>{fileName ? "تغییر فایل" : "انتخاب تصویر یا سند"}</button><b>{fileName || "فایلی انتخاب نشده است"}</b>{fileName ? <button type="button" className="file-clear" onClick={() => { if (input.current) input.current.value = ""; setFileName(""); }}>حذف انتخاب</button> : null}</span>{hint ? <small>{hint}</small> : null}</label>;
}

function MultiFileField({ name, label, accept, files, onChange, hint }: { name: string; label: string; accept: string; files: File[]; onChange: (files: File[]) => void; hint?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const choose = (next: FileList | null) => onChange(next ? Array.from(next) : []);
  return <div className="multi-file-field wide"><span>{label}</span><input ref={input} name={name} type="file" multiple accept={accept} onChange={(event) => choose(event.target.files)}/><button type="button" className="secondary" onClick={() => input.current?.click()}>انتخاب از دوربین یا گالری</button>{hint ? <small>{hint}</small> : null}{files.length ? <div className="file-preview-grid">{files.map((file, index) => { const previewable = file.type.startsWith("image/") || file.type.startsWith("video/"); const url = previewable ? URL.createObjectURL(file) : ""; return <article key={`${file.name}:${file.lastModified}:${index}`}>{file.type.startsWith("image/") ? <Image src={url} alt="پیش‌نمایش فایل" width={96} height={96} unoptimized/> : file.type.startsWith("video/") ? <video src={url} muted/> : <span className="list-icon"><Icon name="file"/></span>}<b>{file.name}</b><button type="button" className="danger" onClick={() => onChange(files.filter((_, itemIndex) => itemIndex !== index))}>حذف</button></article>; })}</div> : null}</div>;
}

function LocalMediaPreview({ previewFile, kind, label }: { previewFile?: File; kind: "image" | "video"; label: string }) {
  const url = useMemo(() => previewFile ? URL.createObjectURL(previewFile) : "", [previewFile]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!url) {
    return <span className="local-media-placeholder" role="status" aria-label={`در حال آماده‌سازی پیش‌نمایش ${label}`}><Icon name={kind === "video" ? "file" : "car"}/></span>;
  }
  return <Image src={url} alt={`پیش‌نمایش ${label}`} width={320} height={180} unoptimized decoding="async"/>;
}

function IntakeMediaSection({ category, label, kind, open, item, totalBytes, onToggle, onSelect, onRemove, onError }: {
  category: string; label: string; kind: "image" | "video"; open: boolean; item: IntakeMediaItem | null;
  totalBytes: number;
  onToggle: () => void; onSelect: (item: IntakeMediaItem) => void | Promise<void>; onRemove: () => void; onError: (message: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const accept = kind === "image" ? "image/jpeg,image/png,image/webp" : "video/mp4,video/webm,video/quicktime";
  const select = async (file: File | undefined) => {
    if (!file) return;
    onError("");
    const localId = crypto.randomUUID();
    const uploadKey = crypto.randomUUID();
    try {
      const replacingBytes = item?.file.size || 0;
      const metadata = validateIntakeMediaSelection(file, kind, totalBytes, replacingBytes);
      const base: IntakeMediaItem = {
        localId, idempotencyKey: uploadKey, category, kind, file, durationSeconds: null,
        status: "queued", progress: 0, loadedBytes: 0, totalBytes: metadata.sizeBytes,
        queueReason: navigator.onLine ? "concurrency" : "offline", preparationStatus: "pending",
        networkInFlight: false, derivativeInFlight: false,
      };
      await onSelect(base);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "فایل انتخاب‌شده معتبر نیست");
    }
  };
  const choose = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    void select(file);
  };
  const statusLabel = uploadStatusLabel(item, kind);
  const locked = Boolean(item && (item.networkInFlight || item.derivativeInFlight || item.preparationStatus === "pending"));
  return <article className={`intake-media-section${open ? " is-open" : ""}${item ? " is-complete" : ""}`}>
    <button type="button" className="intake-media-heading" onClick={onToggle} aria-expanded={open}>
      <span>{label}</span><small>{statusLabel}</small><b aria-hidden="true">{open ? "−" : item ? "✓" : "+"}</b>
    </button>
    {open ? <div className="intake-media-body">
      <strong className="media-destination">ثبت {kind === "image" ? "عکس" : "فیلم"} برای: {label}</strong>
      <input ref={camera} type="file" accept={accept} capture="environment" disabled={locked} onChange={(event) => choose(event.currentTarget)}/>
      <input ref={gallery} type="file" accept={accept} disabled={locked} onChange={(event) => choose(event.currentTarget)}/>
      <div className="intake-media-actions">
        <button type="button" className="secondary" disabled={locked} onClick={() => camera.current?.click()}>+ گرفتن {kind === "image" ? `عکس ${label}` : "فیلم پذیرش"}</button>
        <button type="button" className="secondary" disabled={locked} onClick={() => gallery.current?.click()}>انتخاب از Gallery</button>
        {item ? <button type="button" className="danger" disabled={locked} onClick={onRemove}>حذف</button> : null}
      </div>
      {item ? <><div className="intake-media-preview"><LocalMediaPreview previewFile={item.previewFile} kind={item.kind} label={label}/><span><b>{label}</b><small>{formatFileBytes(item.file.size)}{item.durationSeconds ? ` · ${fa.format(Math.ceil(item.durationSeconds))} ثانیه` : ""}</small><small>{statusLabel}</small></span><button type="button" className="secondary" disabled={locked} onClick={() => gallery.current?.click()}>جایگزینی</button></div>{["uploading", "verifying"].includes(item.status) ? <div className="measured-upload"><progress value={item.progress} max="100">{item.progress}%</progress><b>{formatFileBytes(item.loadedBytes || 0)} از {formatFileBytes(item.totalBytes || item.file.size)} — {fa.format(item.progress)}٪</b><small>{formatUploadSpeed(item.bytesPerSecond)} • {item.etaSeconds == null ? "در حال محاسبه زمان…" : `حدود ${fa.format(Math.max(1, Math.ceil(item.etaSeconds)))} ثانیه باقی‌مانده`}</small></div> : null}</> : null}
    </div> : null}
  </article>;
}

function AudioRecorder({ file, onChange, label = "گزارش صوتی (اختیاری)" }: { file: File | null; onChange: (file: File | null) => void; label?: string }) {
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const stopTracks = () => { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => () => stopTracks(), []);
  const start = async () => {
    setError(""); onChange(null); setSeconds(0);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError("ضبط صدا در این مرورگر پشتیبانی نمی‌شود؛ می‌توانید فایل صوتی انتخاب کنید."); return; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const next = new MediaRecorder(stream.current, preferred ? { mimeType: preferred } : undefined);
      chunks.current = [];
      next.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data); };
      next.onstop = () => { const type = next.mimeType || "audio/webm"; const blob = new Blob(chunks.current, { type }); onChange(new File([blob], `گزارش-صوتی-${Date.now()}.${type.includes("mp4") ? "m4a" : "webm"}`, { type })); stopTracks(); };
      recorder.current = next; next.start(500); setRecording(true);
      timer.current = setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch { setError("دسترسی میکروفن داده نشد؛ از انتخاب فایل صوتی استفاده کنید."); stopTracks(); }
  };
  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); setRecording(false); };
  const audioUrl = file ? URL.createObjectURL(file) : "";
  return <div className="audio-recorder wide"><span>{label}</span><div><button type="button" className={recording ? "danger" : "secondary"} onClick={recording ? stop : start}>{recording ? "توقف ضبط" : file ? "ضبط مجدد" : "شروع ضبط"}</button><b>{recording ? `زمان ضبط ${fa.format(seconds)} ثانیه` : file ? file.name : "ضبطی انجام نشده است"}</b>{file ? <button type="button" className="danger" onClick={() => onChange(null)}>حذف</button> : null}</div>{file ? <audio controls src={audioUrl}/> : null}{error ? <small role="alert">{error}</small> : null}</div>;
}

export function OperationalCaptureWorkspace() {
  const router = useRouter();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [tab, setTab] = useState<Tab>("actions");
  const [vehicleKey, setVehicleKey] = useState("");
  const [cycleKey, setCycleKey] = useState("");
  const [focusedTaskKey, setFocusedTaskKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchState, setSearchState] = useState<SearchState>({ by: "vin", vin: "", vehicleType: "", plate: { serial: "", letter: "", middle: "", iranCode: "" }, result: null, error: "" });
  const [dossierReturnTab, setDossierReturnTab] = useState<Tab>("actions");
  const [intakeSession, setIntakeSession] = useState(0);
  const [isOnline, setIsOnline] = useState(true);

  const selectedVehicle = useMemo(() => data?.vehicles.find((vehicle) => vehicle.vehicleKey === vehicleKey) || null, [data, vehicleKey]);
  const selectedCycle = useMemo(() => selectedVehicle?.cycles.find((cycle) => cycle.cycleKey === cycleKey) || selectedVehicle?.cycles[0] || null, [selectedVehicle, cycleKey]);
  const workspaceHref = useMemo(() => contextHref("/workspace-v1", vehicleKey, selectedCycle?.cycleKey || cycleKey), [vehicleKey, cycleKey, selectedCycle]);

  const load = useCallback(async () => {
    const next = await api<WorkspaceData>("/api/p0/workspace");
    setData(next);
    if (!vehicleKey && next.vehicles[0]) {
      setVehicleKey(next.vehicles[0].vehicleKey);
      setCycleKey(next.vehicles[0].cycles[0]?.cycleKey || "");
    }
    return next;
  }, [vehicleKey]);

  const loadDossier = useCallback(async (vehicle = vehicleKey, cycle = cycleKey) => {
    if (!vehicle || !cycle) { setDossier(null); return; }
    const next = await api<Dossier>(`/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicle)}&cycle=${encodeURIComponent(cycle)}`);
    setDossier(next);
  }, [vehicleKey, cycleKey]);

  useEffect(() => {
    let active = true;
    api<WorkspaceData>("/api/p0/workspace").then((next) => {
      if (!active) return;
      setData(next);
      const context = new URLSearchParams(window.location.search);
      if (context.get("view") === "dossier" && next.role.id !== "ROLE-FINANCE") {
        setTab("dossier");
      } else if (context.get("view") === "search" && next.role.id !== "ROLE-FINANCE") {
        setTab("search");
      } else if (context.get("view") === "vehicles" && next.permissions.intake) {
        setTab("vehicles");
      } else if (context.get("view") === "reports" && next.permissions.quickReports) {
        setTab("reports");
      }
      const vehicle = next.vehicles.find((item) => item.vehicleKey === context.get("vehicle")) || next.vehicles[0];
      if (vehicle) {
        const requestedCycle = vehicle.cycles.find((cycle) => cycle.cycleKey === context.get("cycle"));
        const activeCycle = vehicle.cycles.find((cycle) => cycle.status === "فعال");
        setVehicleKey(vehicle.vehicleKey);
        setCycleKey((requestedCycle || activeCycle || vehicle.cycles[0])?.cycleKey || "");
      }
    }).catch((error) => {
      if (active) setMessage({ text: error.message, error: true });
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  useEffect(() => {
    let active = true;
    if (vehicleKey && cycleKey && data?.role.id !== "ROLE-FINANCE") {
      api<Dossier>(`/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}`)
        .then((next) => { if (active) setDossier(next); })
        .catch(() => { if (active) setDossier(null); });
    }
    return () => { active = false; };
  }, [vehicleKey, cycleKey, data?.role.id]);
  useEffect(() => {
    if (!data) return;
    const url = new URL(window.location.href);
    if (tab === "vehicles") {
      url.searchParams.delete("vehicle");
      url.searchParams.delete("cycle");
    } else if (selectedVehicle && selectedCycle) {
      url.searchParams.set("vehicle", selectedVehicle.vehicleKey);
      url.searchParams.set("cycle", selectedCycle.cycleKey);
    }
    url.searchParams.set("view", tab);
    const nextHref = url.pathname + url.search + url.hash;
    if (nextHref !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, "", nextHref);
    }
  }, [data, selectedVehicle, selectedCycle, tab]);
  useEffect(() => {
    const refreshOnReturn = () => { if (document.visibilityState === "visible") void load().then(() => loadDossier()).catch(() => undefined); };
    window.addEventListener("pageshow", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => { window.removeEventListener("pageshow", refreshOnReturn); document.removeEventListener("visibilitychange", refreshOnReturn); };
  }, [load, loadDossier]);

  const refresh = async (success?: string) => {
    await load();
    await loadDossier().catch(() => undefined);
    if (success) setMessage({ text: success });
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setMessage(null);
    try { await work(); } catch (error) { setMessage({ text: error instanceof Error ? error.message : "انجام درخواست کامل نشد", error: true }); }
    finally { setBusy(false); }
  };

  const logout = () => run(async () => {
    await api<null>("/api/auth/logout", { method: "POST" });
    router.replace("/");
    router.refresh();
  });

  const openTask = (task: Task) => {
    setVehicleKey(task.vehicleKey);
    setCycleKey(task.cycleKey);
    setFocusedTaskKey(task.taskKey);
    setTab("tasks");
    setMobileOpen(false);
  };

  const openDossier = (vehicle: string, cycle: string, returnTab: Tab = tab) => {
    setVehicleKey(vehicle);
    setCycleKey(cycle);
    setDossierReturnTab(returnTab);
    setTab("dossier");
    setMobileOpen(false);
  };

  const selectTab = (next: Tab) => {
    if (next === "vehicles" && tab !== "vehicles") setIntakeSession((value) => value + 1);
    setTab(next);
    setMobileOpen(false);
  };

  if (!data) return <main className="capture-loading"><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={64} height={64} unoptimized /><span className="loading-ring"/><h1>در حال آماده‌سازی میز کار…</h1>{message ? <p>{message.text}</p> : null}</main>;

  const tabs: Array<{ key: Tab; label: string; icon: Parameters<typeof Icon>[0]["name"] }> = [
    { key: "actions", label: "مرکز اقدام", icon: "home" },
    ...(data.permissions.quickReports ? [{ key: "reports" as const, label: "ثبت گزارش روزانه", icon: "file" as const }] : []),
    ...(data.permissions.intake ? [{ key: "vehicles" as const, label: "پذیرش خودروی جدید", icon: "car" as const }] : []),
    ...(data.role.id !== "ROLE-FINANCE" ? [{ key: "inventory" as const, label: "خودروهای موجود", icon: "car" as const }] : []),
    ...(data.role.id !== "ROLE-FINANCE" ? [{ key: "search" as const, label: "جست‌وجوی خودرو", icon: "search" as const }] : []),
    ...(data.permissions.createWorkOrder || data.permissions.progressAssignedWork || data.permissions.reviewWork ? [{ key: "tasks" as const, label: "دستورکارها", icon: "task" as const }] : []),
    ...(data.permissions.recordProviderWork || data.permissions.financialReview ? [{ key: "providers" as const, label: data.permissions.financialReview ? "بررسی کار بیرونی" : "کار بیرونی", icon: "provider" as const }] : []),
    ...(data.role.id !== "ROLE-FINANCE" ? [{ key: "dossier" as const, label: "پرونده خودرو", icon: "file" as const }] : []),
  ];
  const topbarMeta: Record<Tab, { title: string; count?: number }> = {
    actions: { title: "مرکز اقدام", count: data.actionCenter.vehiclesRequiringAction.length },
    reports: { title: "ثبت گزارش روزانه" },
    vehicles: { title: "پذیرش خودروی جدید" },
    inventory: { title: "خودروهای موجود", count: data.vehicles.length },
    search: { title: "جست‌وجوی خودرو", count: data.vehicles.length },
    tasks: { title: "دستورکارها", count: data.actionCenter.tasks.length },
    providers: { title: data.permissions.financialReview ? "بررسی کار بیرونی" : "کار بیرونی", count: data.actionCenter.blockedWork.length },
    dossier: { title: dossier?.intake?.vehicleType?.label || dossier?.vehicle.label || "پرونده خودرو" },
  };

  return <div className="capture-shell">
    <aside className={mobileOpen ? "capture-sidebar is-open" : "capture-sidebar"}>
      <div className="capture-brand"><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={46} height={46} unoptimized /><span><b>پارساکار</b><small>عملیات</small></span></div>
      <nav>{tabs.map((item) => <button type="button" key={item.key} className={tab === item.key ? "is-active" : ""} onClick={() => selectTab(item.key)}><Icon name={item.icon}/><span>{item.label}</span></button>)}</nav>
      <div className="capture-sidebar-foot"><a href={workspaceHref}><Icon name="home"/><span>بازگشت به میز اصلی</span></a><button type="button" onClick={logout} disabled={busy}><Icon name="logout"/><span>خروج امن</span></button></div>
    </aside>
    {mobileOpen ? <button type="button" className="capture-backdrop" aria-label="بستن منو" onClick={() => setMobileOpen(false)}/> : null}

    <div className="capture-content">
      <header className="capture-topbar"><button type="button" className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="باز کردن منو"><Icon name="menu"/></button><div><small>{topbarMeta[tab].count == null ? data.role.label : `${fa.format(topbarMeta[tab].count)} مورد`}</small><b>{topbarMeta[tab].title}</b></div><Status tone={isOnline ? "neutral" : "danger"}>{isOnline ? "همگام" : "آفلاین"}</Status>{data.role.id !== "ROLE-OPERATIONS" ? <button type="button" className="refresh-button" onClick={() => run(() => refresh("اطلاعات به‌روز شد"))} disabled={busy}><Icon name="refresh"/> به‌روزرسانی</button> : null}</header>

      {data.role.id !== "ROLE-FINANCE" && data.vehicles.length && ["tasks", "providers"].includes(tab) ? <section className="vehicle-context"><span className="context-car"><Icon name="car"/></span><label><small>فیلتر خودرو</small><select aria-label="فیلتر خودرو" value={vehicleKey} onChange={(event) => { const next = data.vehicles.find((vehicle) => vehicle.vehicleKey === event.target.value); setVehicleKey(event.target.value); setCycleKey(next?.cycles.find((cycle) => cycle.status === "فعال")?.cycleKey || next?.cycles[0]?.cycleKey || ""); }}><option value="">همه خودروها</option>{data.vehicles.map((vehicle) => <option value={vehicle.vehicleKey} key={vehicle.vehicleKey}>{vehicle.label}</option>)}</select></label>{data.role.id !== "ROLE-OPERATIONS" ? <label><small>پرونده فعال</small><select aria-label="انتخاب پرونده فعال" value={selectedCycle?.cycleKey || ""} onChange={(event) => setCycleKey(event.target.value)}>{selectedVehicle?.cycles.map((cycle) => <option value={cycle.cycleKey} key={cycle.cycleKey}>{cycle.label}</option>)}</select></label> : null}<span className="context-state"><small>وضعیت جاری</small><b>{dossier?.currentStatus || selectedVehicle?.currentStatus || "همه خودروها"}</b></span><button type="button" onClick={() => openDossier(vehicleKey, selectedCycle?.cycleKey || cycleKey, tab)}>باز کردن پرونده</button></section> : null}

      {message ? <div className={message.error ? "capture-message is-error" : "capture-message"} role={message.error ? "alert" : "status"}><Icon name={message.error ? "alert" : "check"}/><span>{message.text}</span><button type="button" onClick={() => setMessage(null)}>×</button></div> : null}

      <main className="capture-main">
        {tab === "actions" ? <ActionCenter data={data} onOpen={(vehicle, cycle) => openDossier(vehicle, cycle, "actions")} onOpenTask={openTask} onViewAll={() => selectTab("inventory")} /> : null}
        {tab === "reports" ? <QuickReports data={data} disabled={busy} run={run} refreshWorkspace={refresh}/> : null}
        {tab === "vehicles" ? <VehicleIntake key={intakeSession} draftScope={data.draftScope} disabled={busy} onCreated={(vehicle) => run(async () => { await refresh(); openDossier(vehicle.vehicleKey, vehicle.cycles[0].cycleKey, "vehicles"); })} onReturn={() => selectTab("actions")} /> : null}
        {tab === "inventory" ? <VehicleInventoryPage vehicles={data.vehicles} onOpen={(vehicle, cycle) => openDossier(vehicle, cycle, "inventory")}/> : null}
        {tab === "search" ? <VehicleSearch state={searchState} setState={setSearchState} vehicles={data.vehicles} onOpen={(vehicle, cycle) => openDossier(vehicle, cycle, "search")}/> : null}
        {tab === "tasks" ? <TaskDesk data={data} disabled={busy} vehicle={selectedVehicle} cycle={selectedCycle} focusedTaskKey={focusedTaskKey} run={run} refresh={refresh} /> : null}
        {tab === "providers" ? <ProviderDesk data={data} disabled={busy} vehicle={selectedVehicle} cycle={selectedCycle} run={run} refresh={refresh} onCreated={() => setTab("dossier")} /> : null}
        {tab === "dossier" ? <VehicleDossier dossier={dossier} loading={!dossier} onOpenTask={openTask} canIntake={data.permissions.intake} canArchive={data.permissions.archiveVehicle} canRecordProviderWork={data.permissions.recordProviderWork} canManageEvidence={data.permissions.manageEvidence} onRecordProviderWork={() => setTab("providers")} disabled={busy} run={run} refresh={refresh} vehicles={data.vehicles} onSelectVehicle={(vehicle, cycle) => openDossier(vehicle, cycle, dossierReturnTab)} onBack={() => selectTab(dossierReturnTab)} /> : null}
      </main>
    </div>
  </div>;
}

function VehicleInventoryGrid({ vehicles, onOpen, compact = false }: { vehicles: VehicleOption[]; onOpen: (vehicle: string, cycle: string) => void; compact?: boolean }) {
  return vehicles.length ? <div className={`inventory-grid${compact ? " is-compact" : ""}`}>{vehicles.map((vehicle) => {
    const cycle = vehicle.cycles[0];
    if (!cycle) return null;
    const urgent = Number(vehicle.urgentActionCount || 0) > 0;
    return <button type="button" className={urgent ? "is-urgent" : ""} key={vehicle.vehicleKey} onClick={() => onOpen(vehicle.vehicleKey, cycle.cycleKey)}>
      {vehicle.thumbnailHref ? <Image src={vehicle.thumbnailHref} alt="" width={72} height={56} unoptimized loading="lazy" decoding="async"/> : <span className="inventory-thumb"><Icon name="car"/></span>}
      <span className="inventory-card-copy"><b>{vehicle.name || vehicle.label}</b><small>{vehicle.modelYear ? `مدل ${fa.format(vehicle.modelYear)}` : "مدل ثبت نشده"} · <i className="color-swatch" style={{ background: vehicleColorSwatch(vehicle.colorCode, vehicle.color) }}/>{vehicle.color || "رنگ ثبت نشده"}</small><small>{compactPlate(vehicle.plate)} · {fa.format(daysPresent(cycle.openedOn))} روز حضور</small><span><Status tone={urgent ? "danger" : "neutral"}>{vehicle.currentStatus}</Status><em>{fa.format(vehicle.openActionCount || 0)} اقدام باز</em></span></span>
    </button>;
  })}</div> : <Empty>خودروی فعال و موجودی ثبت نشده است.</Empty>;
}

function VehicleInventoryPage({ vehicles, onOpen }: { vehicles: VehicleOption[]; onOpen: (vehicle: string, cycle: string) => void }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [year, setYear] = useState("");
  const [color, setColor] = useState("");
  const [status, setStatus] = useState("");
  const [presence, setPresence] = useState("");
  const [sort, setSort] = useState<"presence" | "entry" | "status">("presence");
  const options = (values: Array<string | number | null | undefined>) => [...new Set(values.filter((value): value is string | number => value != null && String(value).trim() !== ""))];
  const filtered = vehicles.filter((vehicle) => {
    const cycle = vehicle.cycles[0];
    const haystack = `${vehicle.name || ""} ${vehicle.label} ${vehicle.vin || ""} ${vehicle.plate || ""}`.toUpperCase();
    const days = cycle ? daysPresent(cycle.openedOn) : 0;
    return (!query.trim() || haystack.includes(query.trim().toUpperCase()))
      && (!type || (vehicle.name || "") === type)
      && (!year || String(vehicle.modelYear || "") === year)
      && (!color || vehicle.color === color)
      && (!status || vehicle.currentStatus === status)
      && (!presence || (presence === "week" ? days <= 7 : presence === "month" ? days > 7 && days <= 30 : days > 30));
  }).sort((left, right) => sort === "status" ? left.currentStatus.localeCompare(right.currentStatus, "fa")
    : sort === "entry" ? String(right.cycles[0]?.openedOn || "").localeCompare(String(left.cycles[0]?.openedOn || ""))
      : daysPresent(right.cycles[0]?.openedOn || "") - daysPresent(left.cycles[0]?.openedOn || ""));
  return <div className="screen-stack inventory-page"><div className="page-title"><h1>خودروهای موجود</h1><p>{fa.format(vehicles.length)} خودروی فعال در دوره جاری</p></div><section className="inventory-toolbar"><label className="inventory-search"><span>جست‌وجو</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="VIN، پلاک یا نوع خودرو"/></label><label><span>نوع / مدل</span><select value={type} onChange={(event) => setType(event.target.value)}><option value="">همه</option>{options(vehicles.map((item) => item.name)).map((item) => <option key={item} value={String(item)}>{item}</option>)}</select></label><label><span>سال</span><select value={year} onChange={(event) => setYear(event.target.value)}><option value="">همه</option>{options(vehicles.map((item) => item.modelYear)).map((item) => <option key={item} value={String(item)}>{fa.format(Number(item))}</option>)}</select></label><label><span>رنگ</span><select value={color} onChange={(event) => setColor(event.target.value)}><option value="">همه</option>{options(vehicles.map((item) => item.color)).map((item) => <option key={item} value={String(item)}>{item}</option>)}</select></label><label><span>وضعیت</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">همه</option>{options(vehicles.map((item) => item.currentStatus)).map((item) => <option key={item} value={String(item)}>{item}</option>)}</select></label><label><span>مدت حضور</span><select value={presence} onChange={(event) => setPresence(event.target.value)}><option value="">همه</option><option value="week">تا ۷ روز</option><option value="month">۸ تا ۳۰ روز</option><option value="older">بیش از ۳۰ روز</option></select></label><label><span>مرتب‌سازی</span><select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option value="presence">مدت حضور</option><option value="entry">تاریخ ورود</option><option value="status">وضعیت</option></select></label></section><Panel title={`${fa.format(filtered.length)} خودرو`}><VehicleInventoryGrid vehicles={filtered} onOpen={onOpen}/></Panel></div>;
}

function ActionCenter({ data, onOpen, onOpenTask, onViewAll }: { data: WorkspaceData; onOpen: (vehicle: string, cycle: string) => void; onOpenTask: (task: Task) => void; onViewAll: () => void }) {
  const center = data.actionCenter;
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [inventorySort, setInventorySort] = useState<"presence" | "entry" | "status">("presence");
  const [vehicleFilter, setVehicleFilter] = useState("");
  const matchesVehicle = (vehicleKey: string) => !vehicleFilter || vehicleKey === vehicleFilter;
  const visibleMyTasks = center.myTasks.filter((item) => matchesVehicle(item.vehicleKey));
  const visibleOverdue = center.overdue.filter((item) => matchesVehicle(item.vehicleKey));
  const visiblePendingReviews = center.pendingReviews.filter((item) => matchesVehicle(item.vehicleKey));
  const visibleBlockedWork = center.blockedWork.filter((item) => matchesVehicle(item.vehicleKey));
  const visibleTasks = center.tasks.filter((item) => matchesVehicle(item.vehicleKey));
  const visibleRequiringAction = center.vehiclesRequiringAction.filter((item) => matchesVehicle(item.vehicleKey));
  const visibleVehicles = data.vehicles.filter((item) => matchesVehicle(item.vehicleKey));
  const cards = [
    { label: "کارهای من", value: visibleMyTasks.length, tone: "blue" },
    { label: "عقب‌افتاده", value: visibleOverdue.length, tone: visibleOverdue.length ? "red" : "green" },
    { label: "منتظر بررسی", value: visiblePendingReviews.length, tone: visiblePendingReviews.length ? "orange" : "green" },
    { label: "کار مسدود", value: visibleBlockedWork.length, tone: visibleBlockedWork.length ? "red" : "green" },
  ];
  const actionContent = visibleRequiringAction.length ? <div className="action-list">{visibleRequiringAction.map((item) => <button type="button" key={`${item.vehicleKey}:${item.cycleKey}`} onClick={() => onOpen(item.vehicleKey, item.cycleKey)}><span className="list-icon"><Icon name="car"/></span><span><b>{item.label}</b><small>پرونده عملیاتی فعال</small></span><Status tone="warning">نیازمند پیگیری</Status></button>)}</div> : <Empty>خودرویی در انتظار اقدام نیست.</Empty>;
  const sortedInventory = [...visibleVehicles].sort((left, right) => inventorySort === "status"
    ? left.currentStatus.localeCompare(right.currentStatus, "fa")
    : inventorySort === "entry"
      ? String(right.cycles[0]?.openedOn || "").localeCompare(String(left.cycles[0]?.openedOn || ""))
      : daysPresent(right.cycles[0]?.openedOn || "") - daysPresent(left.cycles[0]?.openedOn || ""));
  const inventory = <section className="vehicle-inventory"><button type="button" className="collapsible-heading" aria-expanded={inventoryOpen} onClick={() => setInventoryOpen((value) => !value)}><span><b>موجودی خودروها</b><small>{fa.format(visibleVehicles.length)} خودروی فعال و موجود</small></span><b aria-hidden="true">{inventoryOpen ? "−" : "+"}</b></button>{inventoryOpen ? <><div className="inventory-summary-actions"><label className="inventory-sort"><span>مرتب‌سازی</span><select value={inventorySort} onChange={(event) => setInventorySort(event.target.value as typeof inventorySort)}><option value="presence">مدت حضور</option><option value="entry">تاریخ ورود</option><option value="status">وضعیت</option></select></label><button type="button" className="secondary" onClick={onViewAll}>مشاهده همه</button></div><VehicleInventoryGrid vehicles={sortedInventory.slice(0, 6)} onOpen={onOpen} compact/></> : null}</section>;
  return <div className="screen-stack"><div className="page-title action-center-header"><div><span>امروز در یک نگاه</span><h1>مرکز اقدام {data.role.label}</h1><p>کارهایی که به تصمیم یا پیگیری شما نیاز دارند، بدون نمایش اطلاعات خارج از دسترسی.</p></div><label className="action-vehicle-filter"><span>فیلتر خودرو</span><select value={vehicleFilter} onChange={(event) => setVehicleFilter(event.target.value)}><option value="">همه خودروها</option>{data.vehicles.map((vehicle) => <option value={vehicle.vehicleKey} key={vehicle.vehicleKey}>{vehicle.label}</option>)}</select></label></div><section className="metric-grid">{cards.map((card) => <article key={card.label} className={card.tone}><small>{card.label}</small><b>{fa.format(card.value)}</b><span>{card.value ? "نیازمند اقدام" : "مورد بازی نیست"}</span></article>)}</section><div className="dashboard-grid"><Panel title={data.role.id === "ROLE-TECH-ASSIGNED" ? "دستورکارهای واگذارشده" : "خودروهای نیازمند اقدام"} subtitle="از این فهرست مستقیماً وارد پرونده شوید">{data.role.id === "ROLE-TECH-ASSIGNED" ? <TaskList tasks={visibleTasks} onOpen={onOpenTask} /> : <>{actionContent}{inventory}</>}</Panel><Panel title="موعدهای نزدیک و عقب‌افتاده" subtitle="اولویت با موعدهای گذشته است">{visibleOverdue.length ? <TaskList tasks={visibleOverdue} onOpen={onOpenTask}/> : <Empty>موعد عقب‌افتاده‌ای در محدوده شما نیست.</Empty>}</Panel></div>{data.permissions.reviewWork && visiblePendingReviews.length ? <Panel title="نتایج منتظر بررسی" subtitle="برای تأیید یا بازگشت، دستورکار را باز کنید"><TaskList tasks={visiblePendingReviews} onOpen={onOpenTask}/></Panel> : null}{visibleBlockedWork.length ? <Panel title="نیازمند بررسی مالی" subtitle="کار انجام شده است اما مبلغ آن هنوز معلوم نیست"><ProviderList items={visibleBlockedWork} financial={data.permissions.financialReview}/></Panel> : null}</div>;
}

function ReportLinker({ report, data, disabled, run, reload }: { report: QuickReport; data: WorkspaceData; disabled: boolean; run: (work: () => Promise<void>) => Promise<void>; reload: () => Promise<void> }) {
  const [kind, setKind] = useState("vehicle");
  const options = kind === "vehicle" ? data.vehicles.map((item) => ({ key: item.vehicleKey, label: item.label }))
    : kind === "work_order" ? data.actionCenter.tasks.map((item) => ({ key: item.taskKey, label: `${item.title} · ${item.vehicleLabel}` }))
      : kind === "person" ? data.assignees.map((item) => ({ key: item.subjectKey, label: item.label }))
        : data.providers.map((item) => ({ key: item.providerKey, label: item.label }));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await api(`/api/p0/quick-reports/${encodeURIComponent(report.reportKey)}/links`, command({ kind, entityKey: form.get("entity") }));
    await reload();
  };
  return <form className="report-linker" onSubmit={(event) => run(() => submit(event))}><label><span>نوع اتصال</span><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="vehicle">خودرو</option><option value="work_order">دستورکار</option><option value="person">همکار</option><option value="provider">ارائه‌دهنده</option></select></label><label><span>مورد مرتبط</span><select name="entity" required defaultValue=""><option value="" disabled>انتخاب کنید</option>{options.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label><button className="primary" disabled={disabled || !options.length}>تکمیل اتصال</button></form>;
}

function QuickReports({ data, disabled, run, refreshWorkspace }: { data: WorkspaceData; disabled: boolean; run: (work: () => Promise<void>) => Promise<void>; refreshWorkspace: (message?: string) => Promise<void> }) {
  const [reports, setReports] = useState<QuickReport[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [audio, setAudio] = useState<File | null>(null);
  const [error, setError] = useState("");
  const loadReports = useCallback(async () => { const payload = await api<{ reports: QuickReport[] }>("/api/p0/quick-reports"); setReports(payload.reports); }, []);
  useEffect(() => {
    let active = true;
    api<{ reports: QuickReport[] }>("/api/p0/quick-reports")
      .then((payload) => { if (active) setReports(payload.reports); })
      .catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : "گزارش‌ها بارگذاری نشد"); });
    return () => { active = false; };
  }, []);
  const create = async (formElement: HTMLFormElement) => {
    const form = new FormData(formElement);
    const date = optionalTehranDate(form.get("reportDate"), "تاریخ گزارش");
    const payload = await api<{ report: QuickReport }>("/api/p0/quick-reports", command({ ...date, text: form.get("text") }));
    await uploadOperationFiles("quick_report", payload.report.reportKey, [...files, ...(audio ? [audio] : [])]);
    formElement.reset(); setFiles([]); setAudio(null); setError("");
    await Promise.all([loadReports(), refreshWorkspace("گزارش روزانه پایدار ثبت شد")]);
  };
  const incomplete = reports.filter((report) => report.status === "نیازمند تکمیل");
  return <div className="screen-stack"><div className="page-title"><span>ثبت سریع و ماندگار</span><h1>گزارش روزانه</h1><p>گزارش را فوراً ثبت کنید؛ اتصال به خودرو، همکار یا دستورکار را می‌توانید بعداً کامل کنید.</p></div><Panel title="ثبت گزارش جدید" subtitle="تاریخ شمسی؛ ساعت و اتصال اختیاری است"><form className="capture-form grid-form" onSubmit={(event) => { event.preventDefault(); const formElement = event.currentTarget; void run(() => create(formElement)); }}><PersianDateTimeField name="reportDate" label="تاریخ گزارش" initial={new Date()} optionalTime/><label className="wide"><span>شرح گزارش</span><textarea name="text" rows={5} required minLength={2} placeholder="شرح کوتاه و روشن فعالیت یا اتفاق امروز"/></label><AudioRecorder file={audio} onChange={setAudio}/><MultiFileField name="reportFiles" label="عکس، فیلم، PDF یا فایل مجاز (اختیاری)" accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/webm,video/quicktime,audio/webm,audio/mpeg,audio/mp4,application/pdf" files={files} onChange={setFiles} hint="چند فایل را می‌توانید هم‌زمان انتخاب کنید."/>{error ? <div className="wide" role="alert">{error}</div> : null}<button className="primary wide sticky-submit" disabled={disabled}><Icon name="check"/> ثبت سریع گزارش</button></form></Panel><Panel title="گزارش‌های تکمیل‌نشده" subtitle="گزارش بدون اتصال از بین نمی‌رود و بعداً قابل تکمیل است">{incomplete.length ? <div className="report-list">{incomplete.map((report) => <article key={report.reportKey}><header><Status tone="warning">{report.status}</Status><time>{formatJalaliDateTime(report.occurredAt || `${report.businessDate}T12:00:00+03:30`)}</time></header><p>{report.text}</p>{report.files.length ? <div className="report-files">{report.files.map((file) => <a key={file.fileKey} href={file.downloadHref} target="_blank" rel="noreferrer">{file.fileName}</a>)}</div> : null}<ReportLinker report={report} data={data} disabled={disabled} run={run} reload={loadReports}/></article>)}</div> : <Empty>گزارش تکمیل‌نشده‌ای وجود ندارد.</Empty>}</Panel><Panel title="گزارش‌های اخیر" subtitle="ثبت‌ها پس از تازه‌سازی و ورود دوباره باقی می‌مانند">{reports.length ? <div className="compact-list">{reports.slice(0, 20).map((report) => <article key={report.reportKey}><span className="list-icon"><Icon name="file"/></span><span><b>{report.text}</b><small>{formatJalaliDateTime(report.occurredAt || `${report.businessDate}T12:00:00+03:30`)}</small></span><Status tone={report.status === "تکمیل‌شده" ? "good" : "warning"}>{report.status}</Status></article>)}</div> : <Empty>هنوز گزارشی ثبت نشده است.</Empty>}</Panel></div>;
}

function VehicleSearch({ state, setState, vehicles, onOpen, compact = false }: { state: SearchState; setState: (value: SearchState | ((current: SearchState) => SearchState)) => void; vehicles: VehicleOption[]; onOpen: (vehicle: string, cycle: string) => void; compact?: boolean }) {
  const [searching, setSearching] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ by: state.by });
    const nextVin = String(form.get("searchVin") || "").toUpperCase();
    const nextType = String(form.get("searchVehicleType") || "");
    const nextPlate = iranianPlatePartsFromForm(form, "searchPlate");
    if (state.by === "vin") params.set("q", nextVin);
    if (state.by === "vehicle_type") params.set("vehicleType", nextType);
    if (state.by === "plate") {
      if (!Object.values(nextPlate).some(Boolean)) { setState((current) => ({ ...current, error: "حداقل یک بخش پلاک را وارد کنید", result: null })); return; }
      for (const [key, value] of Object.entries(nextPlate)) if (value) params.set(key, value);
    }
    setSearching(true);
    setState((current) => ({ ...current, vin: nextVin, vehicleType: nextType, plate: nextPlate, error: "", result: null }));
    try {
      const payload = await api<{ vehicles: VehicleOption[] }>(`/api/p0/vehicles/search?${params}`);
      setState((current) => ({ ...current, result: payload.vehicles, error: "" }));
    } catch (caught) {
      setState((current) => ({ ...current, result: null, error: caught instanceof Error ? caught.message : "جست‌وجوی خودرو کامل نشد" }));
    } finally { setSearching(false); }
  };
  const content = <Panel title="جست‌وجوی خودرو" subtitle="فقط خودروهای فعال، موجود و دوره جاری">
    <form className="capture-form vehicle-search-form" onSubmit={submit}>
      <label className="wide"><span>جست‌وجو براساس</span><select value={state.by} onChange={(event) => setState((current) => ({ ...current, by: event.target.value as SearchBy, result: null, error: "" }))}><option value="vin">بخشی از VIN</option><option value="plate">شماره پلاک</option><option value="vehicle_type">نوع خودرو</option></select></label>
      {state.by === "vin" ? <label className="wide"><span>بخشی از VIN</span><input name="searchVin" required dir="ltr" defaultValue={state.vin} placeholder="Ex: IRJC918S1AH002255" onInput={(event) => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }}/></label> : null}
      {state.by === "plate" ? <IranianPlateField prefix="searchPlate" required={false} legend="هر بخش معلوم پلاک" initial={state.plate}/> : null}
      {state.by === "vehicle_type" ? <label className="wide"><span>نوع خودرو</span><select name="searchVehicleType" required defaultValue={state.vehicleType}><option value="" disabled>انتخاب نوع خودرو</option>{VEHICLE_TYPE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label> : null}
      <button className="primary" disabled={searching}>{searching ? "در حال جست‌وجو…" : "جست‌وجو"}</button>
    </form>
    {searching ? <div className="search-state" role="status"><span className="loading-ring"/>در حال جست‌وجوی خودروهای فعال…</div> : null}
    {state.error ? <div className="search-state is-error" role="alert">{state.error}</div> : null}
    {state.result?.length ? <VehicleInventoryGrid vehicles={state.result} onOpen={onOpen} compact/> : state.result ? <Empty>خودروی فعال و موجودی با این مشخصات پیدا نشد.</Empty> : <div className="search-default-inventory"><b>همه خودروهای فعال</b><VehicleInventoryGrid vehicles={compact ? vehicles.slice(0, 6) : vehicles} onOpen={onOpen} compact/></div>}
  </Panel>;
  return compact ? content : <div className="screen-stack"><div className="page-title"><span>پرونده جاری، بدون اختلاط تاریخچه</span><h1>جست‌وجوی خودرو</h1><p>VIN، هر بخش پلاک یا نوع خودرو را جست‌وجو کنید؛ بازگشت از پرونده، همین فیلتر و نتیجه را حفظ می‌کند.</p></div>{content}</div>;
}

function VehicleIntake({ draftScope, disabled, onCreated, onReturn }: { draftScope: IntakeDraftScope; disabled: boolean; onCreated: (vehicle: VehicleOption) => void; onReturn: () => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeUploads = useRef(new Set<string>());
  const finalized = useRef(false);
  const draftReady = useRef(false);
  const latestDraft = useRef<IntakeDraft | null>(null);
  const postCreateEditKey = useRef<string | null>(null);
  const [error, setError] = useState("");
  const [media, setMedia] = useState<IntakeMediaItem[]>([]);
  const [audio, setAudio] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [restoredOpenedAt, setRestoredOpenedAt] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [selectedDocuments, setSelectedDocuments] = useState<Set<string>>(new Set());
  const [selectedBelongings, setSelectedBelongings] = useState<Set<string>>(new Set());
  const [documentFollowUps, setDocumentFollowUps] = useState<Set<string>>(new Set());
  const [insuranceExpiry, setInsuranceExpiry] = useState("");
  const [inspectionExpiry, setInspectionExpiry] = useState("");
  const [fuelPin, setFuelPin] = useState("");
  const [openSection, setOpenSection] = useState<"documents" | "belongings" | "media" | "description" | null>(null);
  const [openDocumentEditor, setOpenDocumentEditor] = useState<string | null>(null);
  const [openMediaGroup, setOpenMediaGroup] = useState<"photos" | "video" | null>(null);
  const [openPhotoGroup, setOpenPhotoGroup] = useState<PhotoGroupKey | null>(null);
  const [openMedia, setOpenMedia] = useState<string | null>(null);
  const [draftCandidate, setDraftCandidate] = useState<IntakeDraft | null>(null);
  const [draftStatus, setDraftStatus] = useState<"saved" | "offline" | "syncing" | "error">(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "saved");
  const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());
  const [serverResult, setServerResult] = useState<{ intakeKey: string; vehicle: VehicleOption } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<VehicleOption | null>(null);
  const [invalidSection, setInvalidSection] = useState<typeof openSection>(null);
  const mediaDraftCheckpoint = useMemo(() => media.map((item) => [
    item.localId, item.idempotencyKey, item.category, item.kind,
    item.file.name, item.file.type, item.file.size, item.file.lastModified,
    item.durationSeconds ?? "", item.status, item.stageKey ?? "", item.fileKey ?? "",
    item.previewFile?.name ?? "", item.previewFile?.size ?? "", item.previewFile?.lastModified ?? "",
    item.preparationStatus ?? "", item.error ?? "",
  ].join("\u001f")).join("\u001e"), [media]);

  const formFields = () => {
    if (!formRef.current) return {};
    const fields: Record<string, string> = {};
    for (const [key, value] of new FormData(formRef.current).entries()) if (typeof value === "string") fields[key] = value;
    return fields;
  };
  const draftValue = (fields = formFields()): IntakeDraft => ({
    version: 2, scopeKey: draftScope.scopeKey, savedAt: new Date().toISOString(), submissionKey, fields, vehicleType, description,
    documents: [...selectedDocuments], belongings: [...selectedBelongings], documentFollowUps: [...documentFollowUps],
    insuranceExpiry, inspectionExpiry, fuelPin, media, audio, ...(serverResult ? { serverResult } : {}),
  });
  const persistDraft = useCallback(async (draft: IntakeDraft) => {
    setDraftStatus(navigator.onLine ? "syncing" : "offline");
    await saveIntakeDraft(draftScope, draft);
    setDraftStatus(navigator.onLine ? "saved" : "offline");
  }, [draftScope]);
  const scheduleDraft = () => {
    if (finalized.current || !draftReady.current) return;
    if (serverResult && !submitting) postCreateEditKey.current = null;
    const snapshot = draftValue();
    latestDraft.current = snapshot;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => void persistDraft(snapshot).catch(() => setDraftStatus(navigator.onLine ? "error" : "offline")), 550);
  };
  useEffect(() => {
    void loadIntakeDraft(draftScope).then((draft) => { if (draft) setDraftCandidate(draft); }).catch(() => undefined).finally(() => { draftReady.current = true; });
    const online = () => setDraftStatus("syncing");
    const offline = () => setDraftStatus("offline");
    const flush = () => {
      if (!finalized.current && latestDraft.current) void saveIntakeDraft(draftScope, latestDraft.current).catch(() => undefined);
    };
    const flushWhenHidden = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("online", online); window.addEventListener("offline", offline);
    window.addEventListener("pagehide", flush); document.addEventListener("visibilitychange", flushWhenHidden);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offline); window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", flushWhenHidden); if (draftTimer.current) clearTimeout(draftTimer.current); };
  }, [draftScope]);
  // State changes are the debounce trigger; scheduleDraft intentionally remains outside dependencies.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { scheduleDraft(); }, [vehicleType, description, selectedDocuments, selectedBelongings, documentFollowUps, insuranceExpiry, inspectionExpiry, fuelPin, mediaDraftCheckpoint, audio, serverResult]);

  const restoreDraft = () => {
    if (!draftCandidate) return;
    setSubmissionKey(draftCandidate.submissionKey); setVehicleType(draftCandidate.vehicleType); setDescription(draftCandidate.description);
    setRestoredOpenedAt(draftCandidate.fields.openedAt || "");
    setSelectedDocuments(new Set(draftCandidate.documents)); setSelectedBelongings(new Set(draftCandidate.belongings));
    setDocumentFollowUps(new Set(draftCandidate.documentFollowUps)); setInsuranceExpiry(draftCandidate.insuranceExpiry);
    setInspectionExpiry(draftCandidate.inspectionExpiry); setFuelPin(draftCandidate.fuelPin); setMedia((draftCandidate.media as IntakeMediaItem[]).map((item) => {
      if (["staged", "confirmed"].includes(item.status)) return { ...item, networkInFlight: false, derivativeInFlight: false };
      return {
        ...item,
        status: item.stageKey && item.previewFile ? "verifying" : "queued",
        progress: item.stageKey ? 100 : 0,
        loadedBytes: item.stageKey ? item.file.size : 0,
        queueReason: navigator.onLine ? "concurrency" : "offline",
        preparationStatus: item.previewFile ? "ready" : "pending",
        preparationError: "",
        networkInFlight: false,
        derivativeInFlight: false,
      };
    }));
    setAudio(draftCandidate.audio || null);
    if (draftCandidate.serverResult) setServerResult(draftCandidate.serverResult as { intakeKey: string; vehicle: VehicleOption });
    requestAnimationFrame(() => {
      if (!formRef.current) return;
      for (const element of Array.from(formRef.current.elements)) {
        if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) || !element.name) continue;
        if (draftCandidate.fields[element.name] != null && element.type !== "file" && element.type !== "checkbox") element.value = draftCandidate.fields[element.name];
      }
    });
    setDraftCandidate(null); setDraftStatus(navigator.onLine ? "saved" : "offline");
  };
  const discardDraft = async () => {
    if (!draftCandidate) return;
    try {
      await Promise.all(draftCandidate.media.map((item) => discardDraftMedia(draftCandidate.submissionKey, item, "حذف صریح پیش‌نویس پذیرش")));
      await deleteIntakeDraft(draftScope);
      setDraftCandidate(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "پاک‌سازی فایل‌های پیش‌نویس کامل نشد");
    }
  };
  const documents = [["vehicle_card","کارت خودرو"],["green_title","برگ سبز"],["insurance","بیمه‌نامه"],["fuel_card","کارت سوخت"],["technical_inspection","معاینه فنی"],["contract","وکالت‌نامه یا مبایعه‌نامه"],["none","هیچ مدرکی دریافت نشد"]] as const;
  const belongings = [["main_key","کلید اصلی"],["spare_key","کلید یدک"],["remote","دزدگیر"],["spare_tire","لاستیک زاپاس"],["jack","جک"],["rod","میله"],["wheel_wrench","آچار چرخ"],["none","هیچ اقلامی دریافت نشد"]] as const;
  const toggleExclusive = (setter: (value: Set<string>) => void, current: Set<string>, code: string, checked: boolean) => {
    const next = new Set(current);
    if (checked && code === "none") { next.clear(); next.add("none"); }
    else if (checked) { next.delete("none"); next.add(code); }
    else next.delete(code);
    setter(next);
  };
  const toggleDocument = (code: string, checked: boolean) => {
    toggleExclusive(setSelectedDocuments, selectedDocuments, code, checked);
    if (checked && ["insurance", "fuel_card", "technical_inspection"].includes(code)) setOpenDocumentEditor(code);
    if (!checked && openDocumentEditor === code) setOpenDocumentEditor(null);
  };
  const toggleDocumentFollowUp = (code: string) => setDocumentFollowUps((current) => {
    const next = new Set(current);
    if (next.has(code)) next.delete(code); else next.add(code);
    return next;
  });
  const markMedia = useCallback((localId: string, changes: Partial<IntakeMediaItem>) => setMedia((current) => current.map((item) => item.localId === localId ? { ...item, ...changes } : item)), []);
  const processMedia = useCallback(async (item: IntakeMediaItem) => {
    if (!navigator.onLine) {
      markMedia(item.localId, { status: "queued", queueReason: "offline", networkInFlight: false, derivativeInFlight: false });
      return;
    }
    if (activeUploads.current.has(item.localId)) return;
    if (activeUploads.current.size >= 2) {
      markMedia(item.localId, { status: "queued", queueReason: "concurrency" });
      return;
    }
    activeUploads.current.add(item.localId);
    const hasOriginal = Boolean(item.stageKey);
    const hasPreview = Boolean(item.previewFile && item.preparationStatus !== "failed");
    markMedia(item.localId, {
      status: hasOriginal ? "preparing" : "uploading",
      progress: hasOriginal ? 100 : item.progress,
      loadedBytes: hasOriginal ? item.file.size : item.loadedBytes,
      totalBytes: item.file.size,
      bytesPerSecond: null,
      etaSeconds: null,
      queueReason: null,
      error: "",
      preparationError: "",
      preparationStatus: hasPreview ? "ready" : "pending",
      networkInFlight: !hasOriginal,
      derivativeInFlight: false,
    });
    try {
      // The original transfer and bounded local preprocessing deliberately start together.
      const original = hasOriginal
        ? Promise.resolve({ stageKey: item.stageKey!, durationSeconds: item.durationSeconds })
        : stageIntakeFile({
          submissionKey, uploadKey: item.idempotencyKey, file: item.file, mediaCategory: item.category,
        }, (progress: IntakeUploadProgress) => setMedia((current) => current.map((entry) => entry.localId === item.localId ? {
          ...entry,
          status: entry.preparationStatus === "failed" ? "failed" : progress.percent >= 100 ? "verifying" : "uploading",
          progress: progress.percent,
          loadedBytes: progress.loadedBytes,
          totalBytes: progress.totalBytes,
          bytesPerSecond: progress.bytesPerSecond,
          etaSeconds: progress.etaSeconds,
        } : entry))).then((staged) => {
          setMedia((current) => current.map((entry) => entry.localId === item.localId ? {
            ...entry,
            stageKey: staged.stageKey,
            durationSeconds: staged.durationSeconds ?? entry.durationSeconds,
            networkInFlight: false,
            progress: 100,
            loadedBytes: item.file.size,
            status: entry.preparationStatus === "failed" ? "failed" : "preparing",
          } : entry));
          return staged;
        });
      const preparation = hasPreview
        ? Promise.resolve({ durationSeconds: item.durationSeconds, previewFile: item.previewFile! })
        : prepareIntakeMedia(item.file, item.kind).then((prepared) => {
          setMedia((current) => current.map((entry) => entry.localId === item.localId ? {
            ...entry,
            ...prepared,
            preparationStatus: "ready",
            preparationError: "",
            status: entry.stageKey ? "verifying" : entry.status,
          } : entry));
          return prepared;
        }).catch((caught) => {
          const message = caught instanceof Error ? caught.message : "آماده‌سازی پیش‌نمایش کامل نشد";
          markMedia(item.localId, { status: "failed", preparationStatus: "failed", preparationError: message, error: message });
          throw caught;
        });
      const [originalResult, preparationResult] = await Promise.allSettled([original, preparation]);
      if (originalResult.status === "rejected" || preparationResult.status === "rejected") {
        const reason = originalResult.status === "rejected" ? originalResult.reason : preparationResult.status === "rejected" ? preparationResult.reason : null;
        markMedia(item.localId, { status: "failed", networkInFlight: false, derivativeInFlight: false, error: reason instanceof Error ? reason.message : "آپلود کامل نشد", bytesPerSecond: null, etaSeconds: null });
        return;
      }
      const previewFile = preparationResult.value.previewFile;
      markMedia(item.localId, { status: "verifying", derivativeInFlight: true, durationSeconds: originalResult.value.durationSeconds ?? preparationResult.value.durationSeconds });
      await stageIntakeFile({
        submissionKey, uploadKey: `${item.idempotencyKey}-${item.kind === "image" ? "thumbnail" : "poster"}`,
        parentUploadKey: item.idempotencyKey, derivativeKind: item.kind === "image" ? "thumbnail" : "poster",
        file: previewFile, mediaCategory: item.category,
      }, () => undefined);
      markMedia(item.localId, {
        status: "staged", progress: 100, stageKey: originalResult.value.stageKey,
        networkInFlight: false, derivativeInFlight: false, bytesPerSecond: null, etaSeconds: 0,
      });
    } catch (caught) {
      markMedia(item.localId, {
        status: "failed", networkInFlight: false, derivativeInFlight: false,
        error: caught instanceof Error ? caught.message : "آپلود کامل نشد", bytesPerSecond: null, etaSeconds: null,
      });
    } finally {
      activeUploads.current.delete(item.localId);
      setMedia((current) => [...current]);
      setDraftStatus(navigator.onLine ? "saved" : "offline");
    }
  }, [submissionKey, markMedia]);
  const setMediaItem = async (next: IntakeMediaItem) => {
    const previous = media.find((item) => item.category === next.category);
    if (previous && previous.localId !== next.localId) await discardDraftMedia(submissionKey, previous, "جایگزینی فایل پیش‌نویس پذیرش");
    setMedia((current) => [...current.filter((item) => item.category !== next.category), next]);
    setOpenMedia(null);
    const flat = INTAKE_PHOTO_GROUPS.flatMap(([, , categories]) => categories);
    const currentIndex = flat.findIndex(([category]) => category === next.category);
    const following = flat[currentIndex + 1];
    if (next.kind === "image" && following) {
      const group = INTAKE_PHOTO_GROUPS.find(([, , categories]) => categories.some(([category]) => category === following[0]));
      setOpenMediaGroup("photos"); setOpenPhotoGroup(group?.[0] || null);
    }
    void processMedia(next);
  };
  const removeMediaItem = async (category: string) => {
    const item = media.find((entry) => entry.category === category);
    if (!item || item.networkInFlight || item.derivativeInFlight || item.preparationStatus === "pending") return;
    try {
      await discardDraftMedia(submissionKey, item, "حذف فایل از پیش‌نویس پذیرش");
      setMedia((current) => current.filter((entry) => entry.localId !== item.localId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "پاک‌سازی فایل موقت کامل نشد");
    }
  };
  useEffect(() => {
    const setConnectivity = () => {
      if (!navigator.onLine) {
        setDraftStatus("offline");
        setMedia((current) => current.map((item) => item.status === "queued" ? { ...item, queueReason: "offline" } : item));
        return;
      }
      setDraftStatus("syncing");
      setMedia((current) => current.map((item) => item.status === "queued" ? { ...item, queueReason: "concurrency" } : item));
    };
    window.addEventListener("online", setConnectivity);
    window.addEventListener("offline", setConnectivity);
    return () => { window.removeEventListener("online", setConnectivity); window.removeEventListener("offline", setConnectivity); };
  }, []);
  useEffect(() => {
    if (!navigator.onLine) return;
    const candidates = media.filter((item) => ["queued", "preparing", "verifying"].includes(item.status) && !activeUploads.current.has(item.localId));
    const available = Math.max(0, 2 - activeUploads.current.size);
    for (const item of candidates.slice(0, available)) {
      void processMedia(item);
    }
  }, [media, processMedia]);
  const finalizePending = async (intakeKey: string, items: IntakeMediaItem[]) => {
    for (const item of items.filter((entry) => entry.status !== "confirmed")) {
      if (item.status !== "staged") throw new Error("آپلود فایل‌های الزامی هنوز کامل نشده است");
      markMedia(item.localId, { status: "verifying", progress: 100 });
      try {
        const payload = await api<{ file: IntakeFile }>("/api/p0/operation-files/finalize", commandWithKey({ submissionKey, uploadKey: item.idempotencyKey, sourceKey: intakeKey }, `${item.idempotencyKey}-finalize`));
        markMedia(item.localId, { status: "confirmed", progress: 100, fileKey: payload.file.fileKey, downloadHref: payload.file.downloadHref });
      } catch (caught) {
        markMedia(item.localId, { status: "failed", error: caught instanceof Error ? caught.message : "اتصال فایل به پذیرش کامل نشد" });
        throw caught;
      }
    }
  };
  const revealInvalid = (section: typeof openSection, message: string) => {
    setError(message); setInvalidSection(section); setOpenSection(section);
    requestAnimationFrame(() => document.querySelector(`.intake-form-card[data-section="${section}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const form = new FormData(event.currentTarget);
    setError(""); setInvalidSection(null); setSubmitting(true);
    try {
      if (!event.currentTarget.checkValidity()) {
        setError("اطلاعات الزامی یا قالب یکی از فیلدها کامل نیست");
        const firstInvalid = event.currentTarget.querySelector<HTMLElement>(":invalid");
        firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
        firstInvalid?.focus();
        return;
      }
      if (!selectedDocuments.size) { revealInvalid("documents", "حداقل یک وضعیت برای مدارک دریافتی انتخاب کنید"); return; }
      if (!selectedBelongings.size) { revealInvalid("belongings", "حداقل یک وضعیت برای اقلام همراه انتخاب کنید"); return; }
      if (!media.some((item) => item.kind === "image" || item.kind === "video")) { revealInvalid("media", "حداقل یک عکس یا یک فیلم پذیرش الزامی است"); return; }
      if (media.some((item) => !["staged", "confirmed"].includes(item.status))) { revealInvalid("media", "ابتدا آپلود فایل الزامی را کامل کنید؛ اطلاعات فرم حفظ شده است"); return; }
      if (selectedDocuments.has("fuel_card") && !/^\d{4}$/.test(toLatinDigits(fuelPin))) { revealInvalid("documents", "رمز کارت سوخت باید چهاررقمی باشد"); return; }
      if (selectedDocuments.has("technical_inspection") && !inspectionExpiry) { revealInvalid("documents", "تاریخ پایان معاینه فنی را ثبت کنید"); return; }
      const date = optionalTehranDate(form.get("openedAt"), "تاریخ ورود");
      const plate = iranianPlateValue(iranianPlatePartsFromForm(form));
      const requestBody = {
        fullVin: form.get("vin"), plate, vehicleType: form.get("vehicleType"), otherVehicleType: form.get("otherVehicleType"),
        color: form.get("color"), modelYear: toLatinDigits(form.get("year")), description, ...date,
        documents: [...selectedDocuments], belongings: [...selectedBelongings], documentFollowUps: [...documentFollowUps],
        insuranceExpiresOn: selectedDocuments.has("insurance") && insuranceExpiry ? jalaliDateToIsoDate(insuranceExpiry, "تاریخ پایان بیمه‌نامه") : null,
        fuelCardPin: selectedDocuments.has("fuel_card") ? fuelPin : null,
        technicalInspectionExpiresOn: selectedDocuments.has("technical_inspection") ? jalaliDateToIsoDate(inspectionExpiry, "تاریخ پایان معاینه فنی") : null,
        media: media.map((item) => ({ kind: item.kind, category: item.category, contentType: item.file.type,
          durationSeconds: item.durationSeconds, sizeBytes: item.file.size, uploadKey: item.idempotencyKey })),
      };
      let payload = serverResult;
      if (!payload) {
        try {
          payload = await api<{ vehicle: VehicleOption; intakeKey: string }>("/api/p0/vehicles", commandWithKey(requestBody, submissionKey));
        } catch (caught) {
          if (!navigator.onLine || caught instanceof TypeError) {
            const receipt = await api<{ state: string; result?: { vehicle: VehicleOption; intakeKey: string } | null }>(`/api/p0/commands/status?type=p0.vehicle.find_or_create&key=${encodeURIComponent(submissionKey)}`).catch(() => null);
            if (receipt?.state === "completed" && receipt.result) payload = receipt.result;
          }
          if (!payload) throw caught;
        }
        setServerResult(payload);
        await persistDraft({ ...draftValue(formFields()), serverResult: payload });
      } else {
        const editKey = postCreateEditKey.current || crypto.randomUUID();
        postCreateEditKey.current = editKey;
        await api(`/api/p0/vehicle-intakes/${encodeURIComponent(payload.intakeKey)}`, commandWithKey(requestBody, editKey));
      }
      await finalizePending(payload.intakeKey, media);
      if (audio) await uploadOperationFiles("vehicle_intake", payload.intakeKey, [{ file: audio, mediaCategory: "intake_audio",
        submissionKey, idempotencyKey: `${submissionKey}-audio` }]);
      finalized.current = true;
      if (draftTimer.current) clearTimeout(draftTimer.current);
      await deleteIntakeDraft(draftScope);
      setSuccess(payload.vehicle);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ثبت خودرو کامل نشد");
    } finally {
      setSubmitting(false);
    }
  };
  if (success) return <div className="screen-stack"><section className="intake-success"><span><Icon name="check"/></span><h1>پذیرش خودرو با موفقیت ثبت شد</h1><p>{success.name || success.label} · {compactPlate(success.plate)}</p><div><button type="button" className="primary" onClick={() => onCreated(success)}>مشاهده پرونده</button><button type="button" className="secondary" onClick={() => window.location.reload()}>پذیرش خودروی جدید</button><button type="button" className="secondary" onClick={onReturn}>بازگشت به مرکز اقدام</button></div></section></div>;
  return <div className="screen-stack">
    <div className="page-title intake-page-title"><h1>پذیرش خودروی جدید</h1><p>اطلاعات خودرو و پذیرش را ثبت کنید</p></div>
    <div className={`draft-status ${draftStatus}`} role="status"><span>{draftStatus === "offline" ? "آفلاین" : draftStatus === "syncing" ? "در حال همگام‌سازی" : draftStatus === "error" ? "خطای ذخیره" : "✓ ذخیره شد"}</span></div>
    {draftCandidate ? <section className="draft-resume"><div><b>پذیرش ناتمام پیدا شد</b><small>آخرین ذخیره: {formatJalaliDateTime(draftCandidate.savedAt)}</small></div><button type="button" className="primary" onClick={restoreDraft}>ادامه پذیرش ناتمام</button><button type="button" className="danger" onClick={() => void discardDraft()}>حذف پیش‌نویس</button></section> : null}
    <div className="intake-layout">
      <Panel title="اطلاعات پذیرش">
        <form ref={formRef} className="capture-form grid-form intake-create-form" noValidate onSubmit={create} onInput={scheduleDraft} onChange={scheduleDraft}>
          <fieldset className="intake-form-fields" disabled={submitting}>
          <label><span>نوع خودرو</span><select name="vehicleType" required value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}><option value="" disabled>انتخاب نوع خودرو</option>{VEHICLE_TYPE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          {vehicleType === "other" ? <label><span>نوع خودرو (سایر)</span><input name="otherVehicleType" required maxLength={160} placeholder="نوع خودرو را بنویسید"/></label> : null}
          <label><span>شماره VIN (اختیاری)</span><input name="vin" minLength={17} maxLength={17} dir="ltr" placeholder="Ex: IRJC918S1AH002255" onInput={(event) => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }}/></label>
          <label><span>سال تولید</span><input name="year" required inputMode="numeric" pattern="[0-9۰-۹٠-٩]{4}" maxLength={4} onInput={(event) => { event.currentTarget.value = event.currentTarget.value.replace(/[^0-9۰-۹٠-٩]/g, "").slice(0, 4); }} placeholder="۱۴۰۳"/></label>
          <IranianPlateField/>
          <label><span>رنگ خودرو</span><select name="color" required defaultValue=""><option value="" disabled>انتخاب رنگ</option>{VEHICLE_COLOR_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          <PersianDateTimeField key={`openedAt:${submissionKey}`} name="openedAt" label="تاریخ ورود" initial={new Date()}
            initialValue={restoredOpenedAt || undefined} initialTimeIncluded={/\s+\d{1,2}:\d{2}$/.test(toLatinDigits(restoredOpenedAt))}
            optionalTime onValueChange={() => window.setTimeout(scheduleDraft, 0)}/>
          <section data-section="documents" className={`collapsible-form-section intake-form-card wide${invalidSection === "documents" ? " is-invalid" : ""}`}>
            <CollapsibleIntakeHeading title="مدارک دریافتی" summary={selectedDocuments.size ? `${fa.format(selectedDocuments.size)} گزینه ثبت شده` : "انتخاب حداقل یک گزینه الزامی است"} icon="file" open={openSection === "documents"} onToggle={() => setOpenSection(openSection === "documents" ? null : "documents")}/>
            {openSection === "documents" ? <div className="checklist-rows">{documents.map(([code,label]) => <article key={code} className={`checklist-row${selectedDocuments.has(code) ? " is-selected" : ""}`}>
              <div className="checklist-row-main"><label><input type="checkbox" checked={selectedDocuments.has(code)} onChange={(event) => toggleDocument(code, event.target.checked)}/><span>{label}</span></label>{code !== "none" ? <button type="button" className={`follow-up-toggle${documentFollowUps.has(code) ? " is-active" : ""}`} aria-pressed={documentFollowUps.has(code)} aria-label={`${documentFollowUps.has(code) ? "حذف" : "افزودن"} پیگیری ${label}`} onClick={() => toggleDocumentFollowUp(code)}>{documentFollowUps.has(code) ? "− پیگیری" : "+ پیگیری"}</button> : null}</div>
              {selectedDocuments.has(code) && ["insurance", "fuel_card", "technical_inspection"].includes(code) ? openDocumentEditor === code ? <div className="document-inline-editor">
                {code === "insurance" ? <PersianDateTimeField name="insuranceExpiresOnEditor" label="تاریخ پایان بیمه‌نامه (در صورت معلوم بودن)" initial={new Date()} required={false} dateOnly startEmpty={!insuranceExpiry} onValueChange={setInsuranceExpiry} onConfirmed={() => setOpenDocumentEditor(null)}/> : null}
                {code === "technical_inspection" ? <PersianDateTimeField name="technicalInspectionExpiresOnEditor" label="تاریخ پایان معاینه فنی" initial={new Date()} dateOnly startEmpty={!inspectionExpiry} onValueChange={setInspectionExpiry} onConfirmed={() => setOpenDocumentEditor(null)}/> : null}
                {code === "fuel_card" ? <label><span>رمز چهاررقمی کارت سوخت</span><input name="fuelCardPin" type="password" value={fuelPin} required inputMode="numeric" pattern="[0-9۰-۹٠-٩]{4}" maxLength={4} autoComplete="off" onChange={(event) => { const next = toLatinDigits(event.target.value).replace(/\D/g, "").slice(0, 4); setFuelPin(next); if (next.length === 4) setOpenDocumentEditor(null); }}/></label> : null}
              </div> : <button type="button" className="document-summary" onClick={() => setOpenDocumentEditor(code)}>{code === "insurance" ? insuranceExpiry || "تاریخ ثبت نشده؛ برای ویرایش لمس کنید" : code === "technical_inspection" ? inspectionExpiry || "برای ثبت تاریخ لمس کنید" : fuelPin ? "رمز چهاررقمی ثبت شد؛ برای ویرایش لمس کنید" : "برای ثبت رمز لمس کنید"}</button> : null}
            </article>)}</div> : null}
          </section>
          <section data-section="belongings" className={`collapsible-form-section intake-form-card wide${invalidSection === "belongings" ? " is-invalid" : ""}`}>
            <CollapsibleIntakeHeading title="اقلام همراه خودرو" summary={selectedBelongings.size ? [...selectedBelongings].map((code) => belongings.find(([item]) => item === code)?.[1]).filter(Boolean).join("، ") : "انتخاب حداقل یک گزینه الزامی است"} icon="car" open={openSection === "belongings"} onToggle={() => setOpenSection(openSection === "belongings" ? null : "belongings")}/>
            {openSection === "belongings" ? <div className="checklist-rows">{belongings.map(([code,label]) => <article key={code} className={`checklist-row${selectedBelongings.has(code) ? " is-selected" : ""}`}><div className="checklist-row-main"><label><input type="checkbox" checked={selectedBelongings.has(code)} onChange={(event) => toggleExclusive(setSelectedBelongings, selectedBelongings, code, event.target.checked)}/><span>{label}</span></label></div></article>)}</div> : null}
          </section>
          <section data-section="media" className={`collapsible-form-section intake-form-card intake-media-accordion wide${invalidSection === "media" ? " is-invalid" : ""}`}>
            <CollapsibleIntakeHeading title="عکس و فیلم پذیرش" summary={media.length ? `${fa.format(media.filter((item) => ["staged", "confirmed"].includes(item.status)).length)} از ${fa.format(media.length)} فایل آپلود شد` : "حداقل یک عکس یا یک فیلم الزامی است"} icon="file" open={openSection === "media"} onToggle={() => setOpenSection(openSection === "media" ? null : "media")}/>
            {openSection === "media" ? <div className="nested-media">
              <p className="media-limits">عکس: حداکثر ۱۵ مگابایت · فیلم: حداکثر ۵۰ مگابایت و ۹۰ ثانیه · مجموع رسانه‌ها: حداکثر ۲۵۰ مگابایت</p>
              {openPhotoGroup && openMedia ? <div className="media-current-step">{INTAKE_PHOTO_GROUPS.find(([group]) => group === openPhotoGroup)?.[1]} ← {INTAKE_PHOTO_GROUPS.flatMap(([, , categories]) => categories).find(([category]) => category === openMedia)?.[1]}</div> : null}
              <button type="button" className="collapsible-heading nested" aria-expanded={openMediaGroup === "photos"} onClick={() => { const opening = openMediaGroup !== "photos"; setOpenMediaGroup(opening ? "photos" : null); setOpenPhotoGroup(null); setOpenMedia(null); }}><span><b>تصاویر</b><small>{fa.format(media.filter((item) => item.kind === "image").length)} عکس</small></span><b>{openMediaGroup === "photos" ? "−" : "+"}</b></button>
              {openMediaGroup === "photos" ? <div className="photo-groups">{INTAKE_PHOTO_GROUPS.map(([group, groupLabel, categories]) => <section className="photo-group" key={group}>
                <button type="button" className="collapsible-heading media-level" aria-expanded={openPhotoGroup === group} onClick={() => { setOpenPhotoGroup(openPhotoGroup === group ? null : group); setOpenMedia(null); }}><span><b>{groupLabel}</b><small>{fa.format(media.filter((item) => categories.some(([category]) => item.category === category)).length)} تصویر</small></span><b>{openPhotoGroup === group ? "−" : "+"}</b></button>
                {openPhotoGroup === group ? <div className="photo-categories">{categories.map(([category, label]) => <IntakeMediaSection key={category} category={category} label={label} kind="image" open={openMedia === category} item={media.find((item) => item.category === category) || null} totalBytes={media.reduce((sum, entry) => sum + entry.file.size, 0)} onToggle={() => setOpenMedia(openMedia === category ? null : category)} onSelect={setMediaItem} onRemove={() => removeMediaItem(category)} onError={setError}/>)}</div> : null}
              </section>)}</div> : null}
              <button type="button" className="collapsible-heading nested" aria-expanded={openMediaGroup === "video"} onClick={() => { const opening = openMediaGroup !== "video"; setOpenMediaGroup(opening ? "video" : null); setOpenPhotoGroup(null); setOpenMedia(opening ? "intake_video" : null); }}><span><b>فیلم پذیرش</b><small>{media.some((item) => item.kind === "video") ? "فیلم انتخاب شده" : "حداکثر ۹۰ ثانیه"}</small></span><b>{openMediaGroup === "video" ? "−" : "+"}</b></button>
              {openMediaGroup === "video" ? <IntakeMediaSection category="intake_video" label="فیلم پذیرش" kind="video" open={openMedia === "intake_video"} item={media.find((item) => item.category === "intake_video") || null} totalBytes={media.reduce((sum, entry) => sum + entry.file.size, 0)} onToggle={() => setOpenMedia(openMedia === "intake_video" ? null : "intake_video")} onSelect={setMediaItem} onRemove={() => removeMediaItem("intake_video")} onError={setError}/> : null}
            </div> : null}
          </section>
          <section className="collapsible-form-section intake-form-card intake-description-card wide">
            <CollapsibleIntakeHeading title="توضیحات" summary={description.trim() || audio ? "توضیحات ثبت شده" : "متن و صدای توضیحات اختیاری است"} icon="task" open={openSection === "description"} onToggle={() => setOpenSection(openSection === "description" ? null : "description")}/>
            <div className="intake-description-body" hidden={openSection !== "description"}>
              <label className="wide intake-description"><span>توضیحات</span><textarea name="description" rows={5} maxLength={3000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="توضیحات تکمیلی پذیرش"/><button type="button" className="speech-to-text" disabled title="به‌زودی فعال می‌شود">تبدیل گفتار به متن</button><small>به‌زودی فعال می‌شود</small></label>
              <AudioRecorder file={audio} onChange={setAudio} label="ضبط صدای توضیحات (اختیاری)"/>
            </div>
          </section>
          </fieldset>
          {error ? <div className="wide form-error" role="alert">{error}</div> : null}
          {media.some((item) => item.status === "failed") ? <div className="wide upload-failures">{media.filter((item) => item.status === "failed").map((item) => <span key={item.localId}><b>{item.file.name}</b><small>{item.error}</small><button type="button" className="secondary" onClick={() => { const retry = { ...item, status: "queued" as const, queueReason: navigator.onLine ? "concurrency" as const : "offline" as const, error: "", progress: item.stageKey ? 100 : 0, loadedBytes: item.stageKey ? item.file.size : 0, preparationStatus: item.previewFile ? "ready" as const : "pending" as const }; markMedia(item.localId, retry); void processMedia(retry); }}>تلاش مجدد</button><button type="button" className="danger" onClick={() => void removeMediaItem(item.category)}>حذف فایل</button></span>)}</div> : null}
          <button className="primary wide sticky-submit" disabled={disabled || submitting || media.some((item) => ["preparing", "queued", "uploading", "verifying"].includes(item.status))}>{submitting ? <><span className="button-spinner"/> در حال ثبت…</> : media.some((item) => ["preparing", "queued", "uploading", "verifying"].includes(item.status)) ? "در انتظار تکمیل آپلود…" : <><Icon name="check"/> ثبت و انتخاب خودرو</>}</button>
          {error ? <button type="submit" className="secondary wide" disabled={submitting}>تلاش مجدد</button> : null}
        </form>
      </Panel>
    </div>
  </div>;
}

function TaskDesk({ data, disabled, vehicle, cycle, focusedTaskKey, run, refresh }: { data: WorkspaceData; disabled: boolean; vehicle: VehicleOption | null; cycle: VehicleCycle | null; focusedTaskKey: string; run: (work: () => Promise<void>) => Promise<void>; refresh: (message?: string) => Promise<void> }) {
  const focusedTask = data.actionCenter.tasks.find((task) => task.taskKey === focusedTaskKey);
  const tasks = focusedTask ? [focusedTask, ...data.actionCenter.tasks.filter((task) => task.taskKey !== focusedTaskKey)] : data.actionCenter.tasks;
  const create = async (formElement: HTMLFormElement) => { if (!vehicle || !cycle) throw new Error("خودرو را انتخاب کنید"); const form = new FormData(formElement); await api("/api/p0/work-orders", command({ vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, title: form.get("title"), description: form.get("description"), assigneeKey: form.get("assignee"), dueAt: jalaliDateTimeToIso(form.get("dueAt"), "موعد"), priority: form.get("priority") })); if (formElement.isConnected) formElement.reset(); await refresh("دستورکار با موفقیت واگذار شد"); };
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const formElement = event.currentTarget; return run(() => create(formElement)); };
  return <div className="screen-stack"><div className="page-title"><span>مسئولیت و موعد روشن</span><h1>دستورکارها</h1><p>{data.permissions.progressAssignedWork ? "فقط کارهای واگذارشده به شما در این فهرست دیده می‌شود." : "ایجاد، واگذاری، گزارش نتیجه و بررسی نهایی در یک مسیر متصل."}</p></div>{data.permissions.createWorkOrder ? <Panel title="دستورکار جدید" subtitle={vehicle && cycle ? vehicle.label : "ابتدا خودرو را انتخاب کنید"}><form className="capture-form grid-form" onSubmit={submit}><label><span>عنوان</span><input name="title" required placeholder="مثلاً بازبینی سیستم ترمز"/></label><label><span>مسئول انجام</span><select name="assignee" required defaultValue=""><option value="" disabled>یک همکار فنی انتخاب کنید</option>{data.assignees.map((person) => <option value={person.subjectKey} key={person.subjectKey}>{person.label} · {person.role}</option>)}</select></label><label className="wide"><span>شرح کار</span><textarea name="description" rows={3} placeholder="نتیجه مورد انتظار و نکات لازم"/></label><PersianDateTimeField name="dueAt" label="موعد" initial={futureDate(24)}/><label><span>اولویت</span><select name="priority" defaultValue="عادی"><option>عادی</option><option>مهم</option><option>فوری</option></select></label><button className="primary wide" disabled={disabled || !vehicle || !cycle}><Icon name="task"/> ایجاد و واگذاری</button></form></Panel> : null}<Panel title={data.permissions.progressAssignedWork ? "کارهای من" : "کارهای جاری"} subtitle={`${fa.format(tasks.length)} دستورکار در محدوده دسترسی`}>{tasks.length ? <div className="task-desk-list">{tasks.map((task) => <TaskCard key={task.taskKey} task={task} focused={task.taskKey === focusedTaskKey} data={data} disabled={disabled} run={run} refresh={refresh}/>)}</div> : <Empty>دستورکاری برای نمایش وجود ندارد.</Empty>}</Panel></div>;
}

function TaskCard({ task, focused, data, disabled, run, refresh }: { task: Task; focused: boolean; data: WorkspaceData; disabled: boolean; run: (work: () => Promise<void>) => Promise<void>; refresh: (message?: string) => Promise<void> }) {
  const [reviewNote, setReviewNote] = useState("");
  const existingEvidenceCanBeReused = task.status === "برگشت برای اصلاح" && task.evidenceCount > 0;
  const progress = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const form = new FormData(event.currentTarget); const payload = await api<{ update: { updateKey: string } }>(`/api/p0/work-orders/${encodeURIComponent(task.taskKey)}/updates`, command({ progressPercent: form.get("progress"), result: form.get("result"), performedAt: jalaliDateTimeToIso(form.get("performedAt"), "زمان انجام") })); const file = form.get("evidence"); if (file instanceof File && file.size) { const upload = new FormData(); upload.set("sourceKind", "work_order_update"); upload.set("sourceKey", payload.update.updateKey); upload.set("file", file); await api("/api/p0/evidence", { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: upload }); } await refresh(file instanceof File && file.size ? "گزارش و مدرک کار ثبت شد" : "گزارش اصلاحی ثبت شد و مدرک قبلی حفظ شد"); };
  const review = async (decision: "accepted" | "rejected") => { const note = reviewNote.trim(); if (decision === "rejected" && !note) throw new Error("یادداشت بازگشت برای اصلاح الزامی است"); await api(`/api/p0/work-orders/${encodeURIComponent(task.taskKey)}/reviews`, command({ decision, note })); setReviewNote(""); await refresh(decision === "accepted" ? "نتیجه کار تأیید شد" : "نتیجه برای اصلاح برگشت داده شد"); };
  return <article className={focused ? "task-card is-focused" : "task-card"}><header><span><Status tone={task.status === "تأیید شده" ? "good" : task.status === "برگشت برای اصلاح" ? "danger" : task.status === "منتظر بررسی" ? "warning" : "neutral"}>{task.status}</Status><Status>{task.priority}</Status></span><time>{faDate.format(new Date(task.dueAt))}</time></header><h3>{task.title}</h3><p>{task.description || "شرح تکمیلی ثبت نشده است."}</p><div className="task-meta"><span><small>خودرو</small><b>{task.vehicleLabel}</b></span><span><small>پرونده عملیاتی</small><b>فعال</b></span><span><small>مسئول</small><b>{task.assignee}</b></span></div>{task.result ? <div className="recorded-result"><b>آخرین نتیجه</b><p>{task.result}</p><span>پیشرفت {fa.format(task.progress || 0)} درصد</span></div> : null}{data.permissions.progressAssignedWork && task.status === "برگشت برای اصلاح" && task.reviewNote ? <div className="review-surface"><b>یادداشت اصلاح عملیات</b><p>{task.reviewNote}</p></div> : null}{data.permissions.progressAssignedWork && !["تأیید شده", "لغو شده"].includes(task.status) ? <form className="inline-progress" onSubmit={(event) => run(() => progress(event))}><label><span>پیشرفت</span><input name="progress" type="number" min="0" max="100" defaultValue="100" required/></label><label className="wide"><span>نتیجه کار</span><textarea name="result" rows={2} required placeholder="کاری که انجام شد و نتیجه مشاهده‌شده"/></label><PersianDateTimeField name="performedAt" label="زمان انجام" initial={new Date()}/><PersianFileField name="evidence" label={existingEvidenceCanBeReused ? "تصویر یا سند جدید (اختیاری)" : "تصویر یا سند"} required={!existingEvidenceCanBeReused} hint={existingEvidenceCanBeReused ? "مدرک ثبت‌شده قبلی حفظ می‌شود؛ فقط در صورت نیاز فایل جدید اضافه کنید." : undefined}/><button className="primary wide" disabled={disabled}>{existingEvidenceCanBeReused ? "ثبت نتیجه اصلاحی" : "ثبت نتیجه و مدرک"}</button></form> : null}{data.permissions.reviewWork && task.status === "منتظر بررسی" ? <div className="review-surface"><label><span>یادداشت بررسی</span><textarea rows={3} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="برای تأیید اختیاری و برای بازگشت الزامی است"/><small>برای بازگشت نتیجه به همکار فنی، علت اصلاح را بنویسید.</small></label><div className="review-actions"><button type="button" className="danger" disabled={disabled || !reviewNote.trim()} onClick={() => run(() => review("rejected"))}>بازگشت برای اصلاح</button><button type="button" className="primary" disabled={disabled} onClick={() => run(() => review("accepted"))}><Icon name="check"/> تأیید نتیجه</button></div></div> : null}</article>;
}

function ProviderDesk({ data, disabled, vehicle, cycle, run, refresh, onCreated }: { data: WorkspaceData; disabled: boolean; vehicle: VehicleOption | null; cycle: VehicleCycle | null; run: (work: () => Promise<void>) => Promise<void>; refresh: (message?: string) => Promise<void>; onCreated: () => void }) {
  const items = data.actionCenter.blockedWork;
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!vehicle || !cycle) throw new Error("خودرو را انتخاب کنید");
    const form = new FormData(event.currentTarget);
    let providerKey = String(form.get("provider") || "");
    if (!providerKey) {
      const providerName = String(form.get("providerName") || "").trim();
      if (!providerName) throw new Error("ارائه‌دهنده را انتخاب یا ایجاد کنید");
      const providerPayload = await api<{ provider: { providerKey: string } }>("/api/p0/providers", command({ displayName: providerName, mobile: form.get("mobile") }));
      providerKey = providerPayload.provider.providerKey;
    }
    const amount = String(form.get("amount") || "").trim();
    const knownAmount = data.permissions.recordKnownAmount && amount ? amount : null;
    const reportedAmount = !data.permissions.recordKnownAmount && amount ? amount : null;
    const payload = await api<{ providerWork: { providerWorkKey: string } }>("/api/p0/provider-work", command({
      vehicleKey: vehicle.vehicleKey, cycleKey: cycle.cycleKey, providerKey,
      title: form.get("title"), description: form.get("description"), status: form.get("status"),
      referredAt: jalaliDateTimeToIso(form.get("referredAt"), "تاریخ ارجاع"), expectedCompletionAt: jalaliDateTimeToIso(form.get("expectedCompletionAt"), "موعد تکمیل"),
      amountState: knownAmount ? "known" : "unpriced", amountRial: knownAmount,
      reportedAmountRial: reportedAmount,
    }));
    const file = form.get("evidence");
    if (file instanceof File && file.size) {
      const upload = new FormData();
      upload.set("sourceKind", "provider_work");
      upload.set("sourceKey", payload.providerWork.providerWorkKey);
      upload.set("file", file);
      await api("/api/p0/evidence", { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: upload });
    }
    await refresh("کار بیرونی در پرونده خودرو ثبت شد");
    onCreated();
  };
  return <div className="screen-stack">
    <div className="page-title"><span>واقعیت عملیاتی، بدون مبلغ ساختگی</span><h1>{data.permissions.financialReview ? "بررسی کارهای بیرونی" : "ثبت کار ارائه‌دهنده"}</h1><p>{data.permissions.financialReview ? "کارهای دارای مبلغ باز تا تعیین تکلیف مالی در صف می‌مانند." : "اگر مبلغ هنوز معلوم نیست، فیلد مبلغ را خالی بگذارید تا باز بماند."}</p></div>
    {data.permissions.recordProviderWork ? <Panel title="ثبت کار بیرونی" subtitle={vehicle && cycle ? vehicle.label : "ابتدا خودرو را انتخاب کنید"}>
      <form className="capture-form grid-form" onSubmit={(event) => run(() => create(event))}>
        <label><span>ارائه‌دهنده موجود</span><select name="provider" defaultValue=""><option value="">ایجاد ارائه‌دهنده جدید</option>{data.providers.map((provider) => <option key={provider.providerKey} value={provider.providerKey}>{provider.label}</option>)}</select></label>
        <label><span>نام ارائه‌دهنده جدید</span><input name="providerName" placeholder="در صورت نبودن در فهرست"/></label>
        <label><span>شماره تماس اختیاری</span><input name="mobile" inputMode="tel" dir="ltr"/></label>
        <label><span>عنوان کار</span><input name="title" required placeholder="مثلاً تعمیر جلوبندی"/></label>
        <label className="wide"><span>شرح کار</span><textarea name="description" rows={3} required placeholder="شرح دقیق کار درخواستی"/></label>
        <PersianDateTimeField name="referredAt" label="تاریخ ارجاع / شروع" initial={new Date()}/>
        <PersianDateTimeField name="expectedCompletionAt" label="موعد مورد انتظار تکمیل" initial={futureDate(72)}/>
        <label><span>وضعیت</span><select name="status" defaultValue="برنامه‌ریزی شده"><option>برنامه‌ریزی شده</option><option>در حال انجام</option><option>انجام شده</option><option>لغو شده</option></select></label>
        <label><span>مبلغ اعلامی (اختیاری)</span><input name="amount" type="number" min="1" inputMode="numeric" placeholder="در صورت نامعلوم خالی بگذارید"/><small>فیلد خالی به‌صورت «مبلغ نامعلوم / باز» ثبت می‌شود.</small></label>
        <PersianFileField name="evidence" label="تصویر یا سند (اختیاری)"/>
        <button className="primary wide" disabled={disabled || !vehicle || !cycle}><Icon name="provider"/> ثبت کار بیرونی</button>
      </form>
    </Panel> : null}
    <Panel title="صف بررسی مالی" subtitle="مبلغ نامعلوم در سود خودرو محاسبه نمی‌شود">{items.length ? <ProviderList items={items} financial={data.permissions.financialReview}/> : <Empty>کار دارای مبلغ باز در محدوده شما نیست.</Empty>}</Panel>
  </div>;
}

function jalaliDateInput(value?: string | null) {
  return value ? formatJalaliDateTime(`${value.slice(0, 10)}T12:00:00+03:30`).split(" ")[0] : "";
}

function colorCodeForLabel(value?: string | null) {
  return VEHICLE_COLOR_OPTIONS.find(([, label]) => label === value)?.[0] || "other";
}

function IntakeEditDialog({ dossier, onClose, onSaved }: { dossier: Dossier; onClose: () => void; onSaved: () => Promise<void> }) {
  const intake = dossier.intake!;
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [vehicleType, setVehicleType] = useState(intake.vehicleType?.code || "other");
  const [documents, setDocuments] = useState(new Set(intake.documents.map((item) => item.code)));
  const [belongings, setBelongings] = useState(new Set(intake.belongings.map((item) => item.code)));
  const [followUps, setFollowUps] = useState(new Set(intake.documentFollowUps || []));
  const [insuranceExpiry, setInsuranceExpiry] = useState(jalaliDateInput(intake.insuranceExpiresOn));
  const [inspectionExpiry, setInspectionExpiry] = useState(jalaliDateInput(intake.technicalInspectionExpiresOn));
  const [fuelPin, setFuelPin] = useState("");
  const [description, setDescription] = useState(intake.description || "");
  const [filesToDelete, setFilesToDelete] = useState(new Set<string>());
  const [mediaCategory, setMediaCategory] = useState("front");
  const [newMedia, setNewMedia] = useState<IntakeMediaItem[]>([]);
  const submissionKey = useMemo(() => crypto.randomUUID(), []);
  const saveKeyRef = useRef<string | null>(null);
  const activeEditUploads = useRef(new Set<string>());
  const initialPlate = parseIranianPlateParts(dossier.vehicle.plate) || { serial: "", letter: "", middle: "", iranCode: "" };
  const documentOptions = [["vehicle_card","کارت خودرو"],["green_title","برگ سبز"],["insurance","بیمه‌نامه"],["fuel_card","کارت سوخت"],["technical_inspection","معاینه فنی"],["contract","وکالت‌نامه یا مبایعه‌نامه"],["none","هیچ مدرکی دریافت نشد"]] as const;
  const belongingOptions = [["main_key","کلید اصلی"],["spare_key","کلید یدک"],["remote","دزدگیر"],["spare_tire","لاستیک زاپاس"],["jack","جک"],["rod","میله"],["wheel_wrench","آچار چرخ"],["none","هیچ اقلامی دریافت نشد"]] as const;
  const visualFiles = intake.files.filter((file) => file.contentType.startsWith("image/") || file.contentType.startsWith("video/"));
  const markDirty = () => { setDirty(true); saveKeyRef.current = null; };
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const close = () => { if (!dirty || window.confirm("تغییرات ذخیره‌نشده کنار گذاشته شود؟")) onClose(); };
  const exclusive = (current: Set<string>, code: string, checked: boolean) => {
    const next = new Set(current);
    if (checked && code === "none") { next.clear(); next.add("none"); }
    else if (checked) { next.delete("none"); next.add(code); }
    else next.delete(code);
    markDirty();
    return next;
  };
  const updateNewMedia = (localId: string, changes: Partial<IntakeMediaItem>) => setNewMedia((current) => current.map((item) => item.localId === localId ? { ...item, ...changes } : item));
  const processEditMedia = async (item: IntakeMediaItem) => {
    if (activeEditUploads.current.has(item.localId)) return;
    activeEditUploads.current.add(item.localId);
    const hasOriginal = Boolean(item.stageKey);
    const hasPreview = Boolean(item.previewFile && item.preparationStatus !== "failed");
    updateNewMedia(item.localId, {
      status: hasOriginal ? "preparing" : "uploading", error: "", queueReason: null,
      networkInFlight: !hasOriginal, derivativeInFlight: false,
      preparationStatus: hasPreview ? "ready" : "pending", preparationError: "",
      progress: hasOriginal ? 100 : item.progress, loadedBytes: hasOriginal ? item.file.size : item.loadedBytes,
      totalBytes: item.file.size, bytesPerSecond: null, etaSeconds: null,
    });
    try {
      // Start the original request before awaiting metadata, thumbnail, or poster work.
      const original = hasOriginal
        ? Promise.resolve({ stageKey: item.stageKey!, durationSeconds: item.durationSeconds })
        : stageIntakeFile({ submissionKey, uploadKey: item.idempotencyKey, file: item.file, mediaCategory: item.category }, (progress) => {
          setNewMedia((current) => current.map((entry) => entry.localId === item.localId ? {
            ...entry,
            status: entry.preparationStatus === "failed" ? "failed" : progress.percent >= 100 ? "verifying" : "uploading",
            progress: progress.percent, loadedBytes: progress.loadedBytes, totalBytes: progress.totalBytes,
            bytesPerSecond: progress.bytesPerSecond, etaSeconds: progress.etaSeconds,
          } : entry));
        }).then((staged) => {
          setNewMedia((current) => current.map((entry) => entry.localId === item.localId ? {
            ...entry, stageKey: staged.stageKey, durationSeconds: staged.durationSeconds ?? entry.durationSeconds,
            networkInFlight: false, progress: 100, loadedBytes: item.file.size,
            status: entry.preparationStatus === "failed" ? "failed" : "preparing",
          } : entry));
          return staged;
        });
      const preparation = hasPreview
        ? Promise.resolve({ durationSeconds: item.durationSeconds, previewFile: item.previewFile! })
        : prepareIntakeMedia(item.file, item.kind).then((prepared) => {
          setNewMedia((current) => current.map((entry) => entry.localId === item.localId ? {
            ...entry, ...prepared, preparationStatus: "ready", preparationError: "",
            status: entry.stageKey ? "verifying" : entry.status,
          } : entry));
          return prepared;
        }).catch((caught) => {
          const message = caught instanceof Error ? caught.message : "آماده‌سازی پیش‌نمایش کامل نشد";
          updateNewMedia(item.localId, { status: "failed", preparationStatus: "failed", preparationError: message, error: message });
          throw caught;
        });
      const [originalResult, preparationResult] = await Promise.allSettled([original, preparation]);
      if (originalResult.status === "rejected" || preparationResult.status === "rejected") {
        const reason = originalResult.status === "rejected" ? originalResult.reason : preparationResult.status === "rejected" ? preparationResult.reason : null;
        updateNewMedia(item.localId, { status: "failed", networkInFlight: false, derivativeInFlight: false,
          error: reason instanceof Error ? reason.message : "آپلود کامل نشد", bytesPerSecond: null, etaSeconds: null });
        return;
      }
      updateNewMedia(item.localId, { status: "verifying", derivativeInFlight: true,
        durationSeconds: originalResult.value.durationSeconds ?? preparationResult.value.durationSeconds });
      await stageIntakeFile({ submissionKey, uploadKey: `${item.idempotencyKey}-${item.kind === "image" ? "thumbnail" : "poster"}`,
        parentUploadKey: item.idempotencyKey, derivativeKind: item.kind === "image" ? "thumbnail" : "poster",
        file: preparationResult.value.previewFile, mediaCategory: item.category }, () => undefined);
      updateNewMedia(item.localId, { status: "staged", progress: 100, loadedBytes: item.file.size,
        stageKey: originalResult.value.stageKey, networkInFlight: false, derivativeInFlight: false, bytesPerSecond: null, etaSeconds: 0 });
    } catch (caught) {
      updateNewMedia(item.localId, { status: "failed", networkInFlight: false, derivativeInFlight: false,
        error: caught instanceof Error ? caught.message : "آپلود کامل نشد", bytesPerSecond: null, etaSeconds: null });
    } finally {
      activeEditUploads.current.delete(item.localId);
    }
  };
  const removeNewMedia = async (item: IntakeMediaItem) => {
    if (item.networkInFlight || item.derivativeInFlight || item.preparationStatus === "pending") return;
    try {
      await discardDraftMedia(submissionKey, item, "حذف رسانه موقت از ویرایش پذیرش");
      setNewMedia((current) => current.filter((entry) => entry.localId !== item.localId));
      setFilesToDelete((current) => {
        const next = new Set(current);
        for (const existing of visualFiles.filter((entry) => entry.mediaCategory === item.category)) next.delete(existing.fileKey);
        return next;
      });
      markDirty();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "پاک‌سازی فایل موقت کامل نشد");
    }
  };
  const addMedia = async (file?: File) => {
    if (!file) return;
    setError("");
    const contentType = typeof file.type === "string" ? file.type.split(";", 1)[0].trim().toLowerCase() : "";
    const kind = contentType.startsWith("image/") ? "image" : contentType.startsWith("video/") ? "video" : null;
    if (!kind) { setError(contentType ? "فقط عکس یا فیلم پذیرش انتخاب کنید" : "نوع فایل قابل بررسی نیست؛ فایل را دوباره انتخاب کنید"); return; }
    const category = kind === "video" ? "intake_video" : mediaCategory;
    const activeBytes = visualFiles.filter((item) => !filesToDelete.has(item.fileKey) && item.mediaCategory !== category).reduce((sum, item) => sum + item.sizeBytes, 0);
    const newBytes = newMedia.filter((item) => item.category !== category).reduce((sum, item) => sum + item.file.size, 0);
    let sizeBytes = 0;
    try { sizeBytes = validateIntakeMediaSelection(file, kind, activeBytes + newBytes).sizeBytes; }
    catch (caught) { setError(caught instanceof Error ? caught.message : "فایل انتخاب‌شده معتبر نیست"); return; }
    const localId = crypto.randomUUID();
    const uploadKey = crypto.randomUUID();
    const previous = newMedia.find((entry) => entry.category === category);
    if (previous) {
      try { await discardDraftMedia(submissionKey, previous, "جایگزینی رسانه موقت در ویرایش پذیرش"); }
      catch (caught) { setError(caught instanceof Error ? caught.message : "پاک‌سازی فایل قبلی کامل نشد"); return; }
    }
    const item: IntakeMediaItem = { localId, idempotencyKey: uploadKey, category, kind, file, durationSeconds: null,
      status: "uploading", progress: 0, totalBytes: sizeBytes, loadedBytes: 0, preparationStatus: "pending",
      networkInFlight: false, derivativeInFlight: false };
    markDirty(); setError(""); setNewMedia((current) => [...current.filter((entry) => entry.category !== category), item]);
    setFilesToDelete((current) => new Set([...current, ...visualFiles.filter((entry) => entry.mediaCategory === category).map((entry) => entry.fileKey)]));
    void processEditMedia(item);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!documents.size || !belongings.size) { setError("حداقل یک وضعیت برای مدارک و اقلام همراه انتخاب کنید"); return; }
    if (newMedia.some((item) => item.status !== "staged" && item.status !== "confirmed")) { setError("آپلود رسانه جدید هنوز کامل نشده است"); return; }
    const retainedVisualCount = visualFiles.filter((file) => !filesToDelete.has(file.fileKey)).length + newMedia.length;
    if (retainedVisualCount < 1) { setError("حداقل یک عکس یا یک فیلم باید در پذیرش باقی بماند"); return; }
    const form = new FormData(event.currentTarget);
    setSaving(true); setError("");
    try {
      const date = optionalTehranDate(form.get("openedAtEdit"), "تاریخ ورود");
      const body = {
        vehicleType, otherVehicleType: form.get("otherVehicleType"), fullVin: form.get("vin"),
        plate: iranianPlateValue(iranianPlatePartsFromForm(form, "editPlate")), modelYear: toLatinDigits(form.get("year")),
        color: form.get("color"), ...date, documents: [...documents], belongings: [...belongings],
        documentFollowUps: [...followUps], insuranceExpiresOn: documents.has("insurance") && insuranceExpiry ? jalaliDateToIsoDate(insuranceExpiry, "تاریخ پایان بیمه‌نامه") : null,
        ...(documents.has("fuel_card") && fuelPin ? { fuelCardPin: fuelPin } : {}),
        technicalInspectionExpiresOn: documents.has("technical_inspection") && inspectionExpiry ? jalaliDateToIsoDate(inspectionExpiry, "تاریخ پایان معاینه فنی") : null,
        description,
      };
      const saveKey = saveKeyRef.current || crypto.randomUUID();
      saveKeyRef.current = saveKey;
      await api(`/api/p0/vehicle-intakes/${encodeURIComponent(intake.intakeKey)}`, commandWithKey(body, saveKey));
      const replacedByFinalize = new Set<string>();
      for (const item of newMedia) {
        const replaceFileKeys = visualFiles.filter((file) => file.mediaCategory === item.category && filesToDelete.has(file.fileKey)).map((file) => file.fileKey);
        for (const fileKey of replaceFileKeys) replacedByFinalize.add(fileKey);
        if (item.status === "confirmed") continue;
        const result = await api<{ file: IntakeFile }>("/api/p0/operation-files/finalize", commandWithKey({
          submissionKey, uploadKey: item.idempotencyKey, sourceKey: intake.intakeKey, replaceFileKeys,
        }, `${item.idempotencyKey}-finalize`));
        updateNewMedia(item.localId, { status: "confirmed", fileKey: result.file.fileKey, downloadHref: result.file.downloadHref });
      }
      for (const fileKey of filesToDelete) if (!replacedByFinalize.has(fileKey)) {
        await api(`/api/p0/operation-files/${encodeURIComponent(fileKey)}/delete`,
          commandWithKey({ reason: "حذف رسانه در ویرایش پذیرش" }, `intake-media-delete-${fileKey}`));
      }
      setDirty(false);
      saveKeyRef.current = null;
      await onSaved();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ذخیره ویرایش کامل نشد");
    } finally { setSaving(false); }
  };
  return <div className="full-screen-editor-backdrop"><section className="full-screen-editor" role="dialog" aria-modal="true" aria-label="ویرایش اطلاعات پذیرش"><header><div><small>دوره جاری</small><h2>ویرایش اطلاعات پذیرش</h2></div><button type="button" className="dialog-close" onClick={close}>×</button></header><form className="capture-form grid-form intake-edit-form" onSubmit={save} onChange={markDirty}><fieldset className="intake-form-fields" disabled={saving}>
    <label><span>نوع خودرو</span><select name="vehicleType" required value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}>{VEHICLE_TYPE_OPTIONS.map(([code,label]) => <option value={code} key={code}>{label}</option>)}</select></label>
    {vehicleType === "other" ? <label><span>نوع خودرو (سایر)</span><input name="otherVehicleType" required defaultValue={intake.vehicleType?.label || dossier.vehicle.label}/></label> : null}
    <label><span>شماره VIN (اختیاری)</span><input name="vin" dir="ltr" minLength={17} maxLength={17} defaultValue={dossier.vehicle.vin || ""} placeholder="Ex: IRJC918S1AH002255" onInput={(event) => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }}/></label>
    <label><span>سال تولید</span><input name="year" required inputMode="numeric" pattern="[0-9۰-۹٠-٩]{4}" maxLength={4} defaultValue={dossier.vehicle.modelYear || ""}/></label>
    <IranianPlateField prefix="editPlate" initial={initialPlate}/>
    <label><span>رنگ خودرو</span><select name="color" required defaultValue={colorCodeForLabel(dossier.vehicle.color)}>{VEHICLE_COLOR_OPTIONS.map(([code,label]) => <option value={code} key={code}>{label}</option>)}</select></label>
    <PersianDateTimeField name="openedAtEdit" label="تاریخ و ساعت ورود" initial={intake.occurredAt || `${intake.businessDate}T12:00:00+03:30`}
      initialTimeIncluded={intake.timeProvided} optionalTime onValueChange={markDirty}/>
    <fieldset className="checklist edit-checklist wide"><legend>مدارک دریافتی</legend>{documentOptions.map(([code,label]) => <div className="edit-checklist-row" key={code}><div className="edit-checklist-main"><label><input type="checkbox" checked={documents.has(code)} onChange={(event) => setDocuments(exclusive(documents, code, event.target.checked))}/><span>{label}</span></label>{code !== "none" ? <button type="button" className={`follow-up-toggle${followUps.has(code) ? " is-active" : ""}`} aria-pressed={followUps.has(code)} aria-label={`${followUps.has(code) ? "حذف" : "افزودن"} پیگیری ${label}`} onClick={() => { const next = new Set(followUps); if (next.has(code)) next.delete(code); else next.add(code); setFollowUps(next); markDirty(); }}>{followUps.has(code) ? "− پیگیری" : "+ پیگیری"}</button> : null}</div>{documents.has(code) && code === "insurance" ? <PersianDateTimeField name="insuranceEdit" label="تاریخ پایان بیمه‌نامه" initial={intake.insuranceExpiresOn || new Date()} initialValue={insuranceExpiry || undefined} dateOnly required={false} startEmpty={!insuranceExpiry} onValueChange={(value) => { setInsuranceExpiry(value); markDirty(); }}/> : null}{documents.has(code) && code === "fuel_card" ? <label className="wide"><span>رمز جدید کارت سوخت</span><input type="password" inputMode="numeric" maxLength={4} value={fuelPin} onChange={(event) => setFuelPin(toLatinDigits(event.target.value).replace(/\D/g, "").slice(0, 4))} placeholder={intake.fuelCardPinSet ? "برای حفظ رمز فعلی خالی بگذارید" : "چهار رقم"}/></label> : null}{documents.has(code) && code === "technical_inspection" ? <PersianDateTimeField name="inspectionEdit" label="تاریخ پایان معاینه فنی" initial={intake.technicalInspectionExpiresOn || new Date()} initialValue={inspectionExpiry || undefined} dateOnly startEmpty={!inspectionExpiry} onValueChange={(value) => { setInspectionExpiry(value); markDirty(); }}/> : null}</div>)}</fieldset>
    <fieldset className="checklist wide"><legend>اقلام همراه خودرو</legend>{belongingOptions.map(([code,label]) => <label key={code}><input type="checkbox" checked={belongings.has(code)} onChange={(event) => setBelongings(exclusive(belongings, code, event.target.checked))}/><span>{label}</span></label>)}</fieldset>
    <section className="edit-media wide"><h3>عکس‌ها و فیلم‌ها</h3><div className="edit-existing-media">{visualFiles.map((file) => <article className={filesToDelete.has(file.fileKey) ? "is-removed" : ""} key={file.fileKey}><span><b>{mediaCategoryLabel(file.mediaCategory)}</b><small>{formatFileBytes(file.sizeBytes)}</small></span><button type="button" className="danger" onClick={() => { markDirty(); setFilesToDelete((current) => { const next = new Set(current); if (next.has(file.fileKey)) next.delete(file.fileKey); else next.add(file.fileKey); return next; }); }}>{filesToDelete.has(file.fileKey) ? "برگرداندن" : "حذف از پرونده"}</button></article>)}</div><div className="edit-media-picker"><label><span>دسته رسانه</span><select value={mediaCategory} onChange={(event) => setMediaCategory(event.target.value)}>{INTAKE_PHOTO_GROUPS.flatMap(([, , categories]) => categories).map(([code,label]) => <option value={code} key={code}>{label}</option>)}<option value="intake_video">فیلم پذیرش</option></select></label><label className="secondary">افزودن یا جایگزینی<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={(event) => { const input = event.currentTarget; const file = input.files?.[0]; input.value = ""; void addMedia(file); }}/></label></div>{newMedia.map((item) => <div className="edit-upload-progress" key={item.localId}><LocalMediaPreview previewFile={item.previewFile} kind={item.kind} label={mediaCategoryLabel(item.category)}/><span><b>{mediaCategoryLabel(item.category)} · {formatFileBytes(item.file.size)}</b><small>{uploadStatusLabel(item, item.kind)}</small>{["uploading","verifying"].includes(item.status) ? <><small>{formatFileBytes(item.loadedBytes || 0)} از {formatFileBytes(item.totalBytes || item.file.size)} — {fa.format(item.progress)}٪</small><small>{formatUploadSpeed(item.bytesPerSecond)} • {item.etaSeconds == null ? "در حال محاسبه زمان…" : `حدود ${fa.format(Math.max(1, Math.ceil(item.etaSeconds)))} ثانیه باقی‌مانده`}</small></> : null}</span><progress max="100" value={item.progress}/><div>{item.status === "failed" ? <button type="button" className="secondary" onClick={() => void processEditMedia(item)}>تلاش مجدد</button> : null}<button type="button" className="danger" disabled={Boolean(item.networkInFlight || item.derivativeInFlight || item.preparationStatus === "pending")} onClick={() => void removeNewMedia(item)}>حذف فایل</button></div>{item.status === "failed" ? <small className="form-error">{item.error}</small> : null}</div>)}</section>
    <label className="wide"><span>توضیحات پذیرش</span><textarea rows={5} maxLength={3000} value={description} onChange={(event) => setDescription(event.target.value)}/></label></fieldset>
    {error ? <div className="form-error wide" role="alert">{error}</div> : null}<footer className="editor-actions wide"><button type="button" className="secondary" onClick={close}>انصراف</button><button className="primary" disabled={saving || newMedia.some((item) => !["staged","confirmed"].includes(item.status))}>{saving ? "در حال ذخیره…" : "ذخیره تغییرات"}</button></footer>
  </form></section></div>;
}

function DossierMediaGallery({ files, onView }: { files: IntakeFile[]; onView: (file: IntakeFile) => void }) {
  return files.length ? <div className="intake-gallery">{files.map((file) => {
    const image = file.contentType.startsWith("image/");
    const video = file.contentType.startsWith("video/");
    const audio = file.contentType.startsWith("audio/");
    const preview = image ? file.thumbnailHref : video ? file.posterHref : null;
    return <article key={file.fileKey}><button type="button" className="media-preview-button" onClick={() => onView(file)}>{preview ? <Image src={preview} alt={mediaCategoryLabel(file.mediaCategory)} width={480} height={300} unoptimized loading="lazy" decoding="async"/> : <span className="media-placeholder"><Icon name={audio ? "file" : image || video ? "car" : "file"}/><small>{video ? "پخش فیلم" : audio ? "پخش صدا" : "مشاهده اصل تصویر"}</small></span>}</button><span><b>{mediaCategoryLabel(file.mediaCategory)}</b><small>{formatFileBytes(file.sizeBytes)}{file.durationSeconds ? ` · ${fa.format(Math.ceil(file.durationSeconds))} ثانیه` : ""}</small><small>{file.createdAt ? formatJalaliDateTime(file.createdAt) : "زمان پذیرش"} · {file.verified ? "تأیید شده" : "فایل ثبت‌شده"}</small></span></article>;
  })}</div> : <Empty>رسانه‌ای برای این پذیرش ثبت نشده است.</Empty>;
}

function DeleteVehicleDialog({ dossier, onClose, onDisposed }: { dossier: Dossier; onClose: () => void; onDisposed: () => Promise<void> }) {
  type Impact = { vehicle: { vehicleKey: string; name: string; plate: string; archived: boolean }; dependencies: Array<{ kind: string; count: number }>; dependencyCount: number; canHardDelete: boolean; recommendedAction: "delete" | "archive" };
  const [impact, setImpact] = useState<Impact | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    let active = true;
    api<Impact>(`/api/p0/vehicles/${encodeURIComponent(dossier.vehicle.vehicleKey)}/delete-impact`).then((value) => { if (active) setImpact(value); }).catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : "بررسی وابستگی‌ها کامل نشد"); });
    return () => { active = false; };
  }, [dossier.vehicle.vehicleKey]);
  const action = impact?.canHardDelete ? "delete" : "archive";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSubmitting(true); setError("");
    try {
      await api(`/api/p0/vehicles/${encodeURIComponent(dossier.vehicle.vehicleKey)}/delete`, command({ action, confirmation, reason }));
      await onDisposed();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "اقدام کامل نشد"); }
    finally { setSubmitting(false); }
  };
  return <div className="vehicle-delete-backdrop"><section className="vehicle-delete-dialog" role="dialog" aria-modal="true" aria-label="حذف یا بایگانی خودرو"><header><div><small>اقدام کنترل‌شده</small><h2>حذف خودرو</h2></div><button type="button" className="dialog-close" onClick={onClose}>×</button></header>{impact ? <form onSubmit={submit}><div className="delete-impact"><b>{impact.canHardDelete ? "حذف کنترل‌شده ممکن است" : "این پرونده باید بایگانی شود"}</b><p>{impact.dependencyCount ? `${fa.format(impact.dependencyCount)} وابستگی ثبت‌شده وجود دارد؛ هیچ سابقه یا فایلی حذف نخواهد شد.` : "وابستگی ثبت‌شده‌ای پیدا نشد."}</p><ul>{impact.dependencies.filter((item) => item.count > 0).map((item) => <li key={item.kind}>{item.kind}: {fa.format(item.count)}</li>)}</ul></div><label><span>دلیل اقدام</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} required minLength={2} rows={3}/></label><label><span>برای تأیید، پلاک یا شناسه خودرو را وارد کنید</span><input dir="ltr" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required placeholder={dossier.vehicle.plate || dossier.vehicle.vehicleKey}/></label>{error ? <div className="form-error" role="alert">{error}</div> : null}<footer><button type="button" className="secondary" onClick={onClose}>انصراف</button><button className="danger" disabled={submitting}>{submitting ? "در حال بررسی…" : impact.canHardDelete ? "حذف خودرو" : "لغو و بایگانی خودرو"}</button></footer></form> : <div className="delete-impact">{error || "در حال بررسی وابستگی‌ها…"}</div>}</section></div>;
}

function VehicleDossier({ dossier, loading, onOpenTask, canIntake, canArchive, canRecordProviderWork, canManageEvidence, onRecordProviderWork, disabled, run, refresh, vehicles, onSelectVehicle, onBack }: { dossier: Dossier | null; loading: boolean; onOpenTask: (task: Task) => void; canIntake: boolean; canArchive: boolean; canRecordProviderWork: boolean; canManageEvidence: boolean; onRecordProviderWork: () => void; disabled: boolean; run: (work: () => Promise<void>) => Promise<void>; refresh: (message?: string) => Promise<void>; vehicles: VehicleOption[]; onSelectVehicle: (vehicle: string, cycle: string) => void; onBack: () => void }) {
  const [focusedProvider, setFocusedProvider] = useState<ProviderWork | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [chooserSearch, setChooserSearch] = useState<SearchState>({ by: "vin", vin: "", vehicleType: "", plate: { serial: "", letter: "", middle: "", iranCode: "" }, result: null, error: "" });
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"summary" | "intake" | "work" | "timeline">("summary");
  const [viewerFile, setViewerFile] = useState<IntakeFile | null>(null);
  const closeProvider = useCallback(() => {
    if (window.history.state?.[PROVIDER_DIALOG_HISTORY_KEY]) {
      window.history.back();
      return;
    }
    setFocusedProvider(null);
  }, []);
  const openProvider = (item: ProviderWork) => {
    const state = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState({ ...state, [PROVIDER_DIALOG_HISTORY_KEY]: item.providerWorkKey }, "", window.location.href);
    setFocusedProvider(item);
    void run(async () => {
      const payload = await api<{ providerWork: ProviderWork }>(`/api/p0/provider-work/${encodeURIComponent(item.providerWorkKey)}`);
      setFocusedProvider(payload.providerWork);
    });
  };
  useEffect(() => {
    if (!focusedProvider) return;
    const onPopState = () => setFocusedProvider(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeProvider();
      }
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [focusedProvider, closeProvider]);
  const transition = async (kind: "start" | "complete", formElement?: HTMLFormElement) => {
    if (!focusedProvider) return;
    const form = formElement ? new FormData(formElement) : null;
    const payload = await api<{ providerWork: ProviderWork }>(`/api/p0/provider-work/${encodeURIComponent(focusedProvider.providerWorkKey)}/status`, command({
      transition: kind,
      completionReport: form?.get("completionReport") || null,
    }));
    const file = form?.get("evidence");
    if (file instanceof File && file.size) {
      const upload = new FormData();
      upload.set("sourceKind", "provider_work");
      upload.set("sourceKey", focusedProvider.providerWorkKey);
      upload.set("file", file);
      await api("/api/p0/evidence", { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: upload });
    }
    setFocusedProvider(payload.providerWork);
    await refresh(kind === "start" ? "کار بیرونی وارد مرحله انجام شد" : "کار بیرونی تکمیل و گزارش پایان کار ثبت شد");
  };
  const replaceEvidence = async (attachment: Attachment, file: File) => {
    const upload = new FormData();
    upload.set("file", file);
    await api(`/api/p0/evidence/${encodeURIComponent(attachment.attachmentKey)}/replace`, {
      method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: upload,
    });
    await refresh("مدرک جدید جایگزین شد و نسخه قبلی در تاریخچه حسابرسی باقی ماند");
  };
  const softDeleteEvidence = async (attachment: Attachment) => {
    if (!window.confirm(`مدرک «${attachment.fileName}» از نمایش فعال حذف شود؟ فایل و سابقه حسابرسی حفظ می‌شود.`)) return;
    await api(`/api/p0/evidence/${encodeURIComponent(attachment.attachmentKey)}`, command({ reason: "حذف نرم توسط عملیات" }));
    await refresh("مدرک از نمایش فعال حذف شد و سابقه آن حفظ شد");
  };
  if (loading || !dossier) return <Panel title="پرونده خودرو"><Empty>برای مشاهده پرونده، خودرو را انتخاب کنید.</Empty></Panel>;
  const intakeMedia = dossier.intake?.files || [];
  const entryDate = dossier.intake?.businessDate || dossier.cycle.openedOn;
  const openTasks = dossier.tasks.filter((task) => !["تأیید شده", "لغو شده"].includes(task.status));
  const tabs = [["summary", "خلاصه"], ["intake", "پذیرش"], ["work", "کارها و پیگیری‌ها"], ["timeline", "خط زمانی"]] as const;
  const dossierFacts = <section className="dossier-facts"><span><small>VIN</small><b dir="ltr">{dossier.vehicle.vin || "نیازمند تکمیل"}</b></span><span><small>تاریخ ورود</small><b>{formatJalaliDateTime(`${entryDate}T12:00:00+03:30`).split(" ").slice(0, 3).join(" ")}</b></span><span><small>مدت حضور</small><b>{fa.format(daysPresent(entryDate))} روز</b></span><span><small>پیگیری‌های باز</small><b>{fa.format(openTasks.length)}</b></span></section>;
  return <div className="dossier-screen">
    <header className="dossier-sticky-header"><button type="button" className="dossier-back" onClick={onBack}>بازگشت</button><span className="hero-car"><Icon name="car"/></span><div className="dossier-title"><small>پرونده دوره جاری</small><h1>{dossier.intake?.vehicleType?.label || dossier.vehicle.label}</h1><p>{compactPlate(dossier.vehicle.plate)} · دوره {fa.format(dossier.cycle.number)} · {fa.format(daysPresent(entryDate))} روز حضور</p></div><Status tone={dossier.cycle.closedOn ? "neutral" : "warning"}>{dossier.currentStatus}</Status><button type="button" className="secondary choose-vehicle" onClick={() => setChooserOpen(true)}>انتخاب خودروی دیگر</button><div className="dossier-menu"><button type="button" aria-label="اقدامات پرونده" aria-expanded={actionsOpen} onClick={() => setActionsOpen((value) => !value)}>⋮</button>{actionsOpen ? <div><a href={contextHref("/r1-g02-v1", dossier.vehicle.vehicleKey, dossier.cycle.cycleKey)}>عملیات قطعات</a>{canIntake && dossier.intake ? <button type="button" onClick={() => { setActionsOpen(false); setEditOpen(true); }}>ویرایش اطلاعات پذیرش</button> : null}{canArchive ? <button type="button" className="is-danger" onClick={() => { setActionsOpen(false); setDeleteOpen(true); }}>حذف خودرو</button> : null}</div> : null}</div><nav className="dossier-tabs" aria-label="بخش‌های پرونده">{tabs.map(([key,label]) => <button type="button" key={key} className={activeTab === key ? "is-active" : ""} aria-current={activeTab === key ? "page" : undefined} onClick={() => setActiveTab(key)}>{label}</button>)}</nav></header>
    <div className="dossier-master-detail"><aside className="dossier-summary-rail">{dossierFacts}<section><small>نوع و مدل</small><b>{dossier.intake?.vehicleType?.label || dossier.vehicle.label}</b><span>{dossier.vehicle.modelYear ? `مدل ${fa.format(dossier.vehicle.modelYear)}` : "سال مدل ثبت نشده"} · {dossier.vehicle.color || "رنگ ثبت نشده"}</span></section><section><small>وضعیت جاری</small><Status tone={openTasks.some((task) => task.priority === "فوری") ? "danger" : "warning"}>{dossier.currentStatus}</Status><span>{fa.format(openTasks.length)} اقدام یا پیگیری باز</span></section><button type="button" className="secondary" onClick={() => setChooserOpen(true)}>انتخاب خودروی دیگر</button></aside><main className="dossier-tab-panel">
      {activeTab === "summary" ? <div className="dossier-tab-content dossier-summary-tab"><div className="mobile-only-facts">{dossierFacts}</div><Panel title="خلاصه پرونده"><div className="dossier-overview"><span><small>خودرو</small><b>{dossier.intake?.vehicleType?.label || dossier.vehicle.label}</b></span><span><small>پلاک</small><b>{compactPlate(dossier.vehicle.plate)}</b></span><span><small>دستورکارها</small><b>{fa.format(dossier.tasks.length)}</b></span><span><small>کار بیرونی</small><b>{fa.format(dossier.providerWork.length)}</b></span></div></Panel>{openTasks.length ? <Panel title="اقدامات باز"><TaskList tasks={openTasks.slice(0, 5)} onOpen={onOpenTask}/></Panel> : <div className="inline-empty">اقدام بازی برای این دوره وجود ندارد.</div>}</div> : null}
      {activeTab === "intake" ? dossier.intake ? <div className="dossier-tab-content"><Panel title="اطلاعات پذیرش" action={canIntake ? <button type="button" className="secondary" onClick={() => setEditOpen(true)}>ویرایش اطلاعات پذیرش</button> : null}><div className="intake-summary"><section><h3>مشخصات پذیرش</h3><p>{dossier.intake.vehicleType?.label || "نوع ثبت نشده"} · {dossier.vehicle.modelYear ? `مدل ${fa.format(dossier.vehicle.modelYear)}` : "سال نامشخص"} · {dossier.vehicle.color || "رنگ نامشخص"}</p><small>{dossier.intake.operationalReference}</small></section><section><h3>توضیحات پذیرش</h3><p>{dossier.intake.description || "توضیحی ثبت نشده است."}</p></section><section><h3>مدارک دریافتی</h3>{dossier.intake.documents.length ? <ul>{dossier.intake.documents.map((item) => <li key={item.code}>{item.label}{item.note ? ` — ${item.note}` : ""}</li>)}</ul> : <p>وضعیت مدرک ثبت نشده است.</p>}</section><section><h3>اقلام همراه خودرو</h3>{dossier.intake.belongings.length ? <ul>{dossier.intake.belongings.map((item) => <li key={item.code}>{item.label}{item.note ? ` — ${item.note}` : ""}</li>)}</ul> : <p>وضعیت اقلام ثبت نشده است.</p>}</section><section className="wide"><h3>تصاویر و فیلم پذیرش</h3><DossierMediaGallery files={intakeMedia} onView={setViewerFile}/></section></div></Panel></div> : <div className="inline-empty">اطلاعات پذیرش برای این دوره ثبت نشده است.</div> : null}
      {activeTab === "work" ? <div className="dossier-tab-content"><div className="dossier-work-grid"><Panel title="دستورکارها">{dossier.tasks.length ? <TaskList tasks={dossier.tasks} onOpen={onOpenTask}/> : <div className="inline-empty">دستورکاری ثبت نشده است.</div>}</Panel><Panel title="کارهای ارائه‌دهندگان" action={canRecordProviderWork ? <button type="button" className="secondary" onClick={onRecordProviderWork}>ثبت کار بیرونی</button> : null}>{dossier.providerWork.length ? <ProviderList items={dossier.providerWork} financial={dossier.providerWork.some((item) => "amountRial" in item)} onOpen={canRecordProviderWork ? openProvider : undefined}/> : <div className="inline-empty">کار بیرونی ثبت نشده است.</div>}</Panel></div><a className="parts-operation-card" href={contextHref("/r1-g02-v1", dossier.vehicle.vehicleKey, dossier.cycle.cycleKey)}><Icon name="car"/><span><b>دریافت، نصب و برگشت قطعه</b><small>عملیات قطعات همین پرونده و دوره جاری</small></span></a>{dossier.attachments.length ? <Panel title="مدارک کار"><div className="attachment-grid">{dossier.attachments.map((file) => <article key={file.attachmentKey}><a href={file.downloadHref} target="_blank" rel="noreferrer"><span className="list-icon"><Icon name="file"/></span><span><b>{file.fileName}</b><small>{formatFileBytes(file.sizeBytes)} · {faDate.format(new Date(file.createdAt))}</small></span></a>{canManageEvidence ? <div className="attachment-actions"><label className="secondary">جایگزینی<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { const next = event.target.files?.[0]; if (next) void run(() => replaceEvidence(file, next)); }}/></label><button type="button" className="danger" onClick={() => run(() => softDeleteEvidence(file))}>حذف نرم</button></div> : null}</article>)}</div></Panel> : null}</div> : null}
      {activeTab === "timeline" ? <div className="dossier-tab-content"><Panel title="خط زمانی"><div className="timeline">{dossier.timeline.length ? dossier.timeline.map((item, index) => <article key={`${item.recordedAt}:${item.action}:${index}`}><span/><div><b>{timelineLabel(item.action)}</b>{item.action === "intake_media_recorded" && item.detail ? <details><summary>{fa.format(item.detail.photoCount || 0)} عکس و {fa.format(item.detail.videoCount || 0)} فیلم</summary>{item.detail.files?.length ? <ul>{item.detail.files.map((file, fileIndex) => <li key={`${file.mediaCategory}:${fileIndex}`}>{mediaCategoryLabel(file.mediaCategory)}</li>)}</ul> : null}</details> : null}<small>{faDate.format(new Date(item.recordedAt))}</small></div></article>) : <div className="inline-empty">رویداد عملیاتی ثبت نشده است.</div>}</div></Panel></div> : null}
    </main></div>
    {editOpen && dossier.intake ? <IntakeEditDialog dossier={dossier} onClose={() => setEditOpen(false)} onSaved={() => refresh("اطلاعات پذیرش به‌روزرسانی شد")}/> : null}
    {deleteOpen ? <DeleteVehicleDialog dossier={dossier} onClose={() => setDeleteOpen(false)} onDisposed={async () => { setDeleteOpen(false); await refresh("پرونده به‌صورت امن بایگانی شد"); onBack(); }}/> : null}
    {viewerFile ? <div className="media-viewer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setViewerFile(null); }}><section className="media-viewer" role="dialog" aria-modal="true" aria-label={mediaCategoryLabel(viewerFile.mediaCategory)}><header><b>{mediaCategoryLabel(viewerFile.mediaCategory)}</b><button type="button" className="dialog-close" onClick={() => setViewerFile(null)}>×</button></header>{viewerFile.contentType.startsWith("image/") ? <Image src={viewerFile.downloadHref} alt={mediaCategoryLabel(viewerFile.mediaCategory)} width={1400} height={1000} unoptimized/> : viewerFile.contentType.startsWith("video/") ? <video src={viewerFile.downloadHref} poster={viewerFile.posterHref || undefined} controls preload="none"/> : viewerFile.contentType.startsWith("audio/") ? <audio src={viewerFile.downloadHref} controls preload="none"/> : <a href={viewerFile.downloadHref} target="_blank" rel="noreferrer">باز کردن فایل</a>}</section></div> : null}
    {chooserOpen ? <div className="vehicle-chooser-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setChooserOpen(false); }}><section className="vehicle-chooser" role="dialog" aria-modal="true" aria-label="انتخاب خودروی دیگر"><header><div><h2>انتخاب خودروی دیگر</h2><small>{fa.format(vehicles.length)} خودروی فعال و موجود</small></div><button type="button" className="dialog-close" onClick={() => setChooserOpen(false)}>×</button></header><div className="chooser-active-list detailed">{vehicles.slice(0, 8).map((vehicle) => { const current = vehicle.vehicleKey === dossier.vehicle.vehicleKey; const cycle = vehicle.cycles[0]; return <button type="button" className={current ? "is-current" : ""} key={vehicle.vehicleKey} onClick={() => { setChooserOpen(false); onSelectVehicle(vehicle.vehicleKey, cycle.cycleKey); }}>{vehicle.thumbnailHref ? <Image src={vehicle.thumbnailHref} alt="" width={64} height={52} unoptimized loading="lazy" decoding="async"/> : <span className="inventory-thumb"><Icon name="car"/></span>}<span><b>{vehicle.name || vehicle.label}</b><small>{vehicle.modelYear ? `مدل ${fa.format(vehicle.modelYear)}` : "مدل نامشخص"} · {vehicle.color || "رنگ نامشخص"} · {fa.format(daysPresent(cycle.openedOn))} روز حضور</small><small>{compactPlate(vehicle.plate)} · {vehicle.currentStatus}</small></span><em>{current ? "خودروی فعلی" : `${fa.format(vehicle.openActionCount || 0)} اقدام باز`}</em></button>; })}</div><VehicleSearch compact state={chooserSearch} setState={setChooserSearch} vehicles={vehicles} onOpen={(vehicle, cycle) => { setChooserOpen(false); onSelectVehicle(vehicle, cycle); }}/></section></div> : null}
    {focusedProvider ? <div className="provider-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeProvider(); }}>
      <section className="provider-dialog" role="dialog" aria-modal="true" aria-labelledby="provider-dialog-title">
        <header><div><small>جزئیات کار بیرونی</small><h2 id="provider-dialog-title">{focusedProvider.title}</h2></div><button type="button" className="dialog-close" aria-label="بستن جزئیات" onClick={closeProvider}>×</button></header>
        <div className="provider-detail-grid">
          <span><small>ارائه‌دهنده</small><b>{focusedProvider.provider}</b></span>
          <span><small>وضعیت</small><Status tone={focusedProvider.status === "انجام شده" ? "good" : focusedProvider.status === "در حال انجام" ? "warning" : "neutral"}>{providerStatusLabel(focusedProvider.status)}</Status></span>
          <span><small>تاریخ ارجاع / شروع</small><b>{faDate.format(new Date(focusedProvider.referredAt))}</b></span>
          <span><small>موعد مورد انتظار</small><b>{focusedProvider.expectedCompletionAt ? faDate.format(new Date(focusedProvider.expectedCompletionAt)) : "ثبت نشده"}</b></span>
          <span className="wide"><small>شرح کار</small><p>{focusedProvider.description}</p></span>
          <span className="wide amount-readonly"><small>مبلغ ثبت‌شده توسط مالی</small><b>{focusedProvider.amountState === "known" ? focusedProvider.amountRial != null ? `${fa.format(focusedProvider.amountRial / 10)} تومان` : "در حال دریافت مبلغ ثبت‌شده…" : "مبلغ نامعلوم / باز"}</b><em>فقط خواندنی؛ این مسیر هیچ تراکنش مالی ایجاد نمی‌کند.</em></span>
          {focusedProvider.completionReport ? <span className="wide completion-report"><small>گزارش پایان کار</small><p>{focusedProvider.completionReport}</p></span> : null}
        </div>
        {focusedProvider.status === "برنامه‌ریزی شده" ? <footer><button type="button" className="primary" disabled={disabled} onClick={() => run(() => transition("start"))}>شروع کار</button></footer> : null}
        {focusedProvider.status === "در حال انجام" ? <form className="provider-completion-form" onSubmit={(event) => { event.preventDefault(); const formElement = event.currentTarget; return run(() => transition("complete", formElement)); }}>
          <label><span>گزارش پایان کار</span><textarea name="completionReport" rows={4} required minLength={2} placeholder="کار انجام‌شده و نتیجه نهایی را ثبت کنید"/></label>
          <PersianFileField name="evidence" label="تصویر یا سند تکمیلی (اختیاری)"/>
          <button className="primary" disabled={disabled}><Icon name="check"/> ثبت تکمیل کار</button>
        </form> : null}
      </section>
    </div> : null}
  </div>;
}

function TaskList({ tasks, onOpen }: { tasks: Task[]; onOpen?: (task: Task) => void }) {
  return tasks.length ? <div className="compact-list">{tasks.map((task) => onOpen ? <button type="button" key={task.taskKey} onClick={() => onOpen(task)} aria-label={`باز کردن دستورکار ${task.title}`}><span className="list-icon"><Icon name="task"/></span><span><b>{task.title}</b><small>{task.vehicleLabel} · موعد {faDate.format(new Date(task.dueAt))}</small></span><Status tone={task.status === "تأیید شده" ? "good" : task.status === "منتظر بررسی" ? "warning" : "neutral"}>{task.status}</Status></button> : <article key={task.taskKey}><span className="list-icon"><Icon name="task"/></span><span><b>{task.title}</b><small>{task.vehicleLabel} · موعد {faDate.format(new Date(task.dueAt))}</small></span><Status tone={task.status === "تأیید شده" ? "good" : task.status === "منتظر بررسی" ? "warning" : "neutral"}>{task.status}</Status></article>)}</div> : <Empty>موردی برای نمایش وجود ندارد.</Empty>;
}

function ProviderList({ items, financial, onOpen }: { items: ProviderWork[]; financial: boolean; onOpen?: (item: ProviderWork) => void }) {
  const content = (item: ProviderWork) => <><span className="list-icon"><Icon name="provider"/></span><span><b>{item.title}</b><small>{item.provider} · {item.description}</small><small>ارجاع {faDate.format(new Date(item.referredAt))}{item.expectedCompletionAt ? ` · موعد ${faDate.format(new Date(item.expectedCompletionAt))}` : ""}</small></span><span className="provider-amount"><Status>{providerStatusLabel(item.status)}</Status>{item.amountState === "unpriced" ? <Status tone="danger">مبلغ نامعلوم / باز</Status> : financial && item.amountRial != null ? <b>{fa.format(item.amountRial / 10)} تومان</b> : <Status tone="good">مبلغ ثبت شده</Status>}</span></>;
  return <div className="compact-list">{items.map((item) => onOpen
    ? <button type="button" key={item.providerWorkKey} onClick={() => onOpen(item)} aria-label={`باز کردن کار بیرونی ${item.title}`}>{content(item)}</button>
    : <article key={item.providerWorkKey}>{content(item)}</article>)}</div>;
}

function providerStatusLabel(status: string) {
  return status === "انجام شده" ? "تکمیل‌شده" : status;
}

function timelineLabel(action: string) {
  const labels: Record<string, string> = { vehicle_created: "پذیرش و پرونده خودرو ایجاد شد", duplicate_vin_resolved: "خودروی موجود با VIN تأیید شد", vehicle_plate_assigned: "پلاک خودرو ثبت شد", vehicle_intake_updated: "اطلاعات پذیرش ویرایش شد", vehicle_archived: "پرونده خودرو بایگانی شد", intake_media_recorded: "تصاویر و فیلم پذیرش ثبت شد", follow_up_created: "پیگیری ایجاد شد", follow_up_reopened: "پیگیری دوباره باز شد", follow_up_closed: "پیگیری بسته شد", work_order_assigned: "دستورکار واگذار شد", work_order_progress_recorded: "گزارش انجام کار ثبت شد", work_order_accepted: "نتیجه کار تأیید شد", work_order_rejected: "نتیجه برای اصلاح برگشت داده شد", provider_work_recorded: "کار ارائه‌دهنده ثبت شد", provider_work_started: "انجام کار ارائه‌دهنده آغاز شد", provider_work_completed: "کار ارائه‌دهنده تکمیل شد", provider_work_amount_resolved: "مبلغ کار ارائه‌دهنده توسط مالی ثبت شد", evidence_available: "مدرک کار ثبت شد", evidence_replaced: "مدرک کار جایگزین شد", evidence_soft_deleted: "مدرک از نمایش فعال حذف شد", quick_report_created: "گزارش روزانه ثبت شد", quick_report_linked: "گزارش روزانه تکمیل شد", provider_created: "ارائه‌دهنده جدید ثبت شد", provider_selected: "ارائه‌دهنده موجود انتخاب شد" };
  return labels[action] || "رویداد عملیاتی ثبت شد";
}
