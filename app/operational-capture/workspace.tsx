"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { formatJalaliDateTime, jalaliDateTimeToIso, jalaliDateToIsoDate, PersianDateTimeField, toLatinDigits } from "./persian-date";
import { IranianPlateDisplay, IranianPlateField, iranianPlatePartsFromForm, iranianPlateValue } from "./iranian-plate";

type VehicleCycle = { cycleKey: string; label: string; number: number; status: string; openedOn: string; closedOn: string | null };
type VehicleOption = { vehicleKey: string; name?: string; label: string; plate: string | null; plateType?: string | null; operationalReference?: string | null; vin?: string | null; currentStatus: string; cycles: VehicleCycle[] };
type Task = { taskKey: string; title: string; description: string; status: string; priority: string; dueAt: string; vehicleKey: string; cycleKey: string; vehicleLabel: string; cycleLabel: string; assignee: string; latestUpdateKey: string | null; progress: number | null; result: string | null; performedAt: string | null; reviewDecision: string | null; reviewNote: string | null; evidenceCount: number };
type ProviderWork = { providerWorkKey: string; provider: string; title: string; description: string; status: string; performedAt: string; referredAt: string; expectedCompletionAt: string | null; recordedAt: string; amountState: "known" | "unpriced"; financialReview: string; amountRial?: number | null; reportedAmountRial?: number | null; completionReport?: string | null; vehicleKey: string; cycleKey: string; vehicleLabel: string; cycleLabel: string };
type Attachment = { attachmentKey: string; fileName: string; contentType: string; sizeBytes: number; sha256: string; sourceKind: string; createdAt: string; downloadHref: string; lifecycleState?: "active" | "replaced" | "deleted" };
type QuickReport = { reportKey: string; businessDate: string; occurredAt: string | null; timeProvided: boolean; text: string; status: string; createdAt: string; links: Array<{ kind: string; entityKey: string; vehicleKey?: string | null }>; files: Array<{ fileKey: string; fileName: string; contentType: string; sizeBytes: number; downloadHref: string }> };
type Intake = { intakeKey: string; operationalReference: string; businessDate: string; occurredAt: string | null; timeProvided: boolean; vehicleType?: { code: string; label: string } | null; description?: string | null; documents: Array<{ code: string; label: string; note?: string | null }>; belongings: Array<{ code: string; label: string; note?: string | null }>; files: Array<{ fileKey: string; fileName: string; contentType: string; sizeBytes: number; downloadHref: string }> };
type WorkspaceData = {
  role: { id: string; label: string };
  permissions: { intake: boolean; createWorkOrder: boolean; progressAssignedWork: boolean; reviewWork: boolean; recordProviderWork: boolean; recordKnownAmount: boolean; financialReview: boolean; createProvider: boolean; manageEvidence: boolean; quickReports: boolean };
  vehicles: VehicleOption[];
  assignees: Array<{ subjectKey: string; label: string; role: string }>;
  providers: Array<{ providerKey: string; label: string; group: string }>;
  actionCenter: { myTasks: Task[]; tasks: Task[]; overdue: Task[]; pendingReviews: Task[]; blockedWork: ProviderWork[]; vehiclesRequiringAction: Array<{ vehicleKey: string; label: string; cycleKey: string; cycleLabel: string }> };
};
type Dossier = { vehicle: { vehicleKey: string; label: string; plate: string | null; plateType?: string | null; operationalReference?: string | null; vin?: string | null; status: string }; cycle: VehicleCycle; intake: Intake | null; tasks: Task[]; providerWork: ProviderWork[]; attachments: Attachment[]; timeline: Array<{ action: string; entityKind: string; recordedAt: string }>; currentStatus: string };
type Tab = "actions" | "reports" | "vehicles" | "tasks" | "providers" | "dossier";
type CaptureIconName = "home" | "car" | "task" | "provider" | "file" | "refresh" | "alert" | "check" | "menu" | "logout";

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
const INTAKE_PHOTO_GROUPS = [
  ["exterior", "بیرون خودرو", [
    ["front", "نمای جلو"], ["rear", "نمای پشت"], ["driver_side", "سمت راننده"],
    ["passenger_side", "سمت شاگرد"], ["engine_bay", "داخل موتور"],
  ]],
  ["interior", "داخل خودرو", [
    ["front_cabin", "داخل کابین جلو"], ["rear_cabin", "داخل کابین عقب"],
  ]],
] as const;
type IntakeMediaItem = { category: string; kind: "image" | "video"; file: File; durationSeconds: number | null };
type OperationUpload = { file: File; mediaCategory?: string; durationSeconds?: number | null };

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
    await api("/api/p0/operation-files", { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body });
  }
}

function Panel({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return <section className="capture-panel"><header><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>{action}</header>{children}</section>;
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-state"><span><Icon name="check" /></span><p>{children}</p></div>;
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

function LocalMediaPreview({ file, kind, label }: { file: File; kind: "image" | "video"; label: string }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return kind === "image"
    ? <Image src={url} alt={`پیش‌نمایش ${label}`} width={320} height={180} unoptimized/>
    : <video src={url} controls preload="metadata" aria-label={`پیش‌نمایش ${label}`}/>;
}

function readVideoDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(duration) || duration <= 0) reject(new Error("مدت فیلم قابل بررسی نیست"));
      else resolve(duration);
    };
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error("فیلم انتخاب‌شده قابل خواندن نیست")); };
    video.src = url;
  });
}

function IntakeMediaSection({ category, label, kind, open, item, onToggle, onSelect, onRemove, onError }: {
  category: string; label: string; kind: "image" | "video"; open: boolean; item: IntakeMediaItem | null;
  onToggle: () => void; onSelect: (item: IntakeMediaItem) => void; onRemove: () => void; onError: (message: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const accept = kind === "image" ? "image/jpeg,image/png,image/webp,image/heic,image/heif" : "video/mp4,video/webm,video/quicktime";
  const select = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (kind === "image" && !file.type.startsWith("image/")) throw new Error("یک فایل تصویری معتبر انتخاب کنید");
      if (kind === "video" && !file.type.startsWith("video/")) throw new Error("یک فایل ویدئویی معتبر انتخاب کنید");
      const durationSeconds = kind === "video" ? await readVideoDuration(file) : null;
      if (durationSeconds && durationSeconds > 90) throw new Error("فیلم پذیرش نباید بیشتر از ۹۰ ثانیه باشد");
      onError("");
      onSelect({ category, kind, file, durationSeconds });
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "فایل انتخاب‌شده معتبر نیست");
    }
  };
  return <article className={`intake-media-section${open ? " is-open" : ""}`}>
    <button type="button" className="intake-media-heading" onClick={onToggle} aria-expanded={open}>
      <span>{label}</span><small>{item ? "فایل انتخاب شده" : kind === "video" ? "حداکثر ۹۰ ثانیه" : "اختیاری"}</small><b aria-hidden="true">{open ? "−" : "+"}</b>
    </button>
    {open ? <div className="intake-media-body">
      <input ref={camera} type="file" accept={accept} capture="environment" onChange={(event) => void select(event.target.files?.[0])}/>
      <input ref={gallery} type="file" accept={accept} onChange={(event) => void select(event.target.files?.[0])}/>
      <div className="intake-media-actions">
        <button type="button" className="secondary" onClick={() => camera.current?.click()}>{kind === "image" ? "دوربین" : "ضبط فیلم"}</button>
        <button type="button" className="secondary" onClick={() => gallery.current?.click()}>انتخاب از Gallery</button>
        {item ? <button type="button" className="danger" onClick={onRemove}>حذف</button> : null}
      </div>
      {item ? <div className="intake-media-preview"><LocalMediaPreview file={item.file} kind={item.kind} label={label}/><span><b>{item.file.name}</b>{item.durationSeconds ? <small>{fa.format(Math.ceil(item.durationSeconds))} ثانیه</small> : null}</span><button type="button" className="secondary" onClick={() => gallery.current?.click()}>جایگزینی</button></div> : null}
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
    let active = true;
    if (vehicleKey && cycleKey && data?.role.id !== "ROLE-FINANCE") {
      api<Dossier>(`/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(vehicleKey)}&cycle=${encodeURIComponent(cycleKey)}`)
        .then((next) => { if (active) setDossier(next); })
        .catch(() => { if (active) setDossier(null); });
    }
    return () => { active = false; };
  }, [vehicleKey, cycleKey, data?.role.id]);
  useEffect(() => {
    if (!data || !selectedVehicle || !selectedCycle) return;
    const url = new URL(window.location.href);
    url.searchParams.set("vehicle", selectedVehicle.vehicleKey);
    url.searchParams.set("cycle", selectedCycle.cycleKey);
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

  if (!data) return <main className="capture-loading"><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={64} height={64} unoptimized /><span className="loading-ring"/><h1>در حال آماده‌سازی میز کار…</h1>{message ? <p>{message.text}</p> : null}</main>;

  const tabs: Array<{ key: Tab; label: string; icon: Parameters<typeof Icon>[0]["name"] }> = [
    { key: "actions", label: "مرکز اقدام", icon: "home" },
    ...(data.permissions.quickReports ? [{ key: "reports" as const, label: "ثبت گزارش روزانه", icon: "file" as const }] : []),
    ...(data.permissions.intake ? [{ key: "vehicles" as const, label: "پذیرش خودرو", icon: "car" as const }] : []),
    ...(data.permissions.createWorkOrder || data.permissions.progressAssignedWork || data.permissions.reviewWork ? [{ key: "tasks" as const, label: "دستورکارها", icon: "task" as const }] : []),
    ...(data.permissions.recordProviderWork || data.permissions.financialReview ? [{ key: "providers" as const, label: data.permissions.financialReview ? "بررسی کار بیرونی" : "کار بیرونی", icon: "provider" as const }] : []),
    ...(data.role.id !== "ROLE-FINANCE" ? [{ key: "dossier" as const, label: "پرونده خودرو", icon: "file" as const }] : []),
  ];

  return <div className="capture-shell">
    <aside className={mobileOpen ? "capture-sidebar is-open" : "capture-sidebar"}>
      <div className="capture-brand"><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={46} height={46} unoptimized /><span><b>پارساکار</b><small>عملیات</small></span></div>
      <nav>{tabs.map((item) => <button type="button" key={item.key} className={tab === item.key ? "is-active" : ""} onClick={() => { setTab(item.key); setMobileOpen(false); }}><Icon name={item.icon}/><span>{item.label}</span></button>)}</nav>
      <div className="capture-sidebar-foot"><a href={workspaceHref}><Icon name="home"/><span>بازگشت به میز اصلی</span></a><button type="button" onClick={logout} disabled={busy}><Icon name="logout"/><span>خروج امن</span></button></div>
    </aside>
    {mobileOpen ? <button type="button" className="capture-backdrop" aria-label="بستن منو" onClick={() => setMobileOpen(false)}/> : null}

    <div className="capture-content">
      <header className="capture-topbar"><button type="button" className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="باز کردن منو"><Icon name="menu"/></button><div><small>فضای کاری</small><b>{data.role.label}</b></div>{data.role.id !== "ROLE-OPERATIONS" ? <button type="button" className="refresh-button" onClick={() => run(() => refresh("اطلاعات به‌روز شد"))} disabled={busy}><Icon name="refresh"/> به‌روزرسانی</button> : null}</header>

      {data.role.id !== "ROLE-FINANCE" && data.vehicles.length ? <section className="vehicle-context"><span className="context-car"><Icon name="car"/></span><label><small>خودروی انتخاب‌شده</small><select aria-label="انتخاب خودرو" value={vehicleKey} onChange={(event) => { const next = data.vehicles.find((vehicle) => vehicle.vehicleKey === event.target.value); setVehicleKey(event.target.value); setCycleKey(next?.cycles.find((cycle) => cycle.status === "فعال")?.cycleKey || next?.cycles[0]?.cycleKey || ""); }}><option value="">یک خودرو انتخاب کنید</option>{data.vehicles.map((vehicle) => <option value={vehicle.vehicleKey} key={vehicle.vehicleKey}>{vehicle.label}</option>)}</select></label>{data.role.id !== "ROLE-OPERATIONS" ? <label><small>پرونده فعال</small><select aria-label="انتخاب پرونده فعال" value={selectedCycle?.cycleKey || ""} onChange={(event) => setCycleKey(event.target.value)}>{selectedVehicle?.cycles.map((cycle) => <option value={cycle.cycleKey} key={cycle.cycleKey}>{cycle.label}</option>)}</select></label> : null}<span className="context-state"><small>وضعیت جاری</small><b>{dossier?.currentStatus || selectedVehicle?.currentStatus || "در حال بررسی"}</b></span><button type="button" onClick={() => setTab("dossier")}>باز کردن پرونده</button><a className="parts-route" href={contextHref("/r1-g02-v1", vehicleKey, selectedCycle?.cycleKey || cycleKey)}>دریافت، نصب و برگشت قطعه</a></section> : null}

      {message ? <div className={message.error ? "capture-message is-error" : "capture-message"} role={message.error ? "alert" : "status"}><Icon name={message.error ? "alert" : "check"}/><span>{message.text}</span><button type="button" onClick={() => setMessage(null)}>×</button></div> : null}

      <main className="capture-main">
        {tab === "actions" ? <ActionCenter data={data} onOpen={(vehicle, cycle) => { setVehicleKey(vehicle); setCycleKey(cycle); setTab("dossier"); }} onOpenTask={openTask} /> : null}
        {tab === "reports" ? <QuickReports data={data} disabled={busy} run={run} refreshWorkspace={refresh}/> : null}
        {tab === "vehicles" ? <VehicleIntake disabled={busy} onCreated={(vehicle) => run(async () => { await refresh("خودرو آماده استفاده است"); setVehicleKey(vehicle.vehicleKey); setCycleKey(vehicle.cycles[0].cycleKey); setTab("dossier"); })} /> : null}
        {tab === "tasks" ? <TaskDesk data={data} disabled={busy} vehicle={selectedVehicle} cycle={selectedCycle} focusedTaskKey={focusedTaskKey} run={run} refresh={refresh} /> : null}
        {tab === "providers" ? <ProviderDesk data={data} disabled={busy} vehicle={selectedVehicle} cycle={selectedCycle} run={run} refresh={refresh} onCreated={() => setTab("dossier")} /> : null}
        {tab === "dossier" ? <VehicleDossier dossier={dossier} loading={!dossier} onOpenTask={openTask} canIntake={data.permissions.intake} canRecordProviderWork={data.permissions.recordProviderWork} canManageEvidence={data.permissions.manageEvidence} onRecordProviderWork={() => setTab("providers")} disabled={busy} run={run} refresh={refresh} /> : null}
      </main>
    </div>
  </div>;
}

function ActionCenter({ data, onOpen, onOpenTask }: { data: WorkspaceData; onOpen: (vehicle: string, cycle: string) => void; onOpenTask: (task: Task) => void }) {
  const center = data.actionCenter;
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const cards = [
    { label: "کارهای من", value: center.myTasks.length, tone: "blue" },
    { label: "عقب‌افتاده", value: center.overdue.length, tone: center.overdue.length ? "red" : "green" },
    { label: "منتظر بررسی", value: center.pendingReviews.length, tone: center.pendingReviews.length ? "orange" : "green" },
    { label: "کار مسدود", value: center.blockedWork.length, tone: center.blockedWork.length ? "red" : "green" },
  ];
  const actionContent = center.vehiclesRequiringAction.length ? <div className="action-list">{center.vehiclesRequiringAction.map((item) => <button type="button" key={`${item.vehicleKey}:${item.cycleKey}`} onClick={() => onOpen(item.vehicleKey, item.cycleKey)}><span className="list-icon"><Icon name="car"/></span><span><b>{item.label}</b><small>پرونده عملیاتی فعال</small></span><Status tone="warning">نیازمند پیگیری</Status></button>)}</div> : <Empty>خودرویی در انتظار اقدام نیست.</Empty>;
  const inventory = <section className="vehicle-inventory"><button type="button" className="collapsible-heading" aria-expanded={inventoryOpen} onClick={() => setInventoryOpen((value) => !value)}><span><b>موجودی خودروها</b><small>{fa.format(data.vehicles.length)} خودروی فعال و موجود</small></span><b aria-hidden="true">{inventoryOpen ? "−" : "+"}</b></button>{inventoryOpen ? data.vehicles.length ? <div className="action-list">{data.vehicles.map((vehicle) => <button type="button" key={vehicle.vehicleKey} onClick={() => onOpen(vehicle.vehicleKey, vehicle.cycles[0].cycleKey)}><span className="list-icon"><Icon name="car"/></span><span><b>{vehicle.name || vehicle.label}</b><small>{vehicle.currentStatus}</small></span><IranianPlateDisplay value={vehicle.plate}/></button>)}</div> : <Empty>خودروی فعال و موجودی ثبت نشده است.</Empty> : null}</section>;
  return <div className="screen-stack"><div className="page-title"><span>امروز در یک نگاه</span><h1>مرکز اقدام {data.role.label}</h1><p>کارهایی که به تصمیم یا پیگیری شما نیاز دارند، بدون نمایش اطلاعات خارج از دسترسی.</p></div><section className="metric-grid">{cards.map((card) => <article key={card.label} className={card.tone}><small>{card.label}</small><b>{fa.format(card.value)}</b><span>{card.value ? "نیازمند اقدام" : "مورد بازی نیست"}</span></article>)}</section><div className="dashboard-grid"><Panel title={data.role.id === "ROLE-TECH-ASSIGNED" ? "دستورکارهای واگذارشده" : "خودروهای نیازمند اقدام"} subtitle="از این فهرست مستقیماً وارد پرونده شوید">{data.role.id === "ROLE-TECH-ASSIGNED" ? <TaskList tasks={center.tasks} onOpen={onOpenTask} /> : <>{actionContent}{inventory}</>}</Panel><Panel title="موعدهای نزدیک و عقب‌افتاده" subtitle="اولویت با موعدهای گذشته است">{center.overdue.length ? <TaskList tasks={center.overdue} onOpen={onOpenTask}/> : <Empty>موعد عقب‌افتاده‌ای در محدوده شما نیست.</Empty>}</Panel></div>{data.permissions.reviewWork && center.pendingReviews.length ? <Panel title="نتایج منتظر بررسی" subtitle="برای تأیید یا بازگشت، دستورکار را باز کنید"><TaskList tasks={center.pendingReviews} onOpen={onOpenTask}/></Panel> : null}{center.blockedWork.length ? <Panel title="نیازمند بررسی مالی" subtitle="کار انجام شده است اما مبلغ آن هنوز معلوم نیست"><ProviderList items={center.blockedWork} financial={data.permissions.financialReview}/></Panel> : null}</div>;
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

function VehicleIntake({ disabled, onCreated }: { disabled: boolean; onCreated: (vehicle: VehicleOption) => void }) {
  const [result, setResult] = useState<VehicleOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchBy, setSearchBy] = useState<"vin" | "plate" | "vehicle_type">("vin");
  const [error, setError] = useState("");
  const [media, setMedia] = useState<IntakeMediaItem[]>([]);
  const [audio, setAudio] = useState<File | null>(null);
  const [description, setDescription] = useState("");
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
  const [openPhotoGroup, setOpenPhotoGroup] = useState<"exterior" | "interior" | null>(null);
  const [openMedia, setOpenMedia] = useState<string | null>(null);
  const submitSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ by: searchBy });
    if (searchBy === "vin") params.set("q", String(form.get("searchVin") || "").toUpperCase());
    if (searchBy === "vehicle_type") params.set("vehicleType", String(form.get("searchVehicleType") || ""));
    if (searchBy === "plate") {
      const parts = iranianPlatePartsFromForm(form, "searchPlate");
      if (!Object.values(parts).some(Boolean)) { setSearchError("حداقل یک بخش پلاک را وارد کنید"); setResult(null); return; }
      for (const [key, value] of Object.entries(parts)) if (value) params.set(key, value);
    }
    setSearching(true); setSearchError(""); setResult(null);
    try {
      const payload = await api<{ vehicles: VehicleOption[] }>(`/api/p0/vehicles/search?${params}`);
      setResult(payload.vehicles);
    } catch (caught) {
      setSearchError(caught instanceof Error ? caught.message : "جست‌وجوی خودرو کامل نشد");
    } finally { setSearching(false); }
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
  const setMediaItem = (next: IntakeMediaItem) => {
    setMedia((current) => [...current.filter((item) => item.category !== next.category), next]);
    setOpenMedia(null);
  };
  const removeMediaItem = (category: string) => setMedia((current) => current.filter((item) => item.category !== category));
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const date = optionalTehranDate(form.get("openedAt"), "تاریخ ورود");
    setError("");
    try {
      if (!selectedDocuments.size) throw new Error("حداقل یک وضعیت برای مدارک دریافتی انتخاب کنید");
      if (!selectedBelongings.size) throw new Error("حداقل یک وضعیت برای اقلام همراه انتخاب کنید");
      if (!media.length) throw new Error("حداقل یک عکس یا یک فیلم پذیرش الزامی است");
      if (selectedDocuments.has("fuel_card") && !/^\d{4}$/.test(toLatinDigits(fuelPin))) throw new Error("رمز کارت سوخت باید چهاررقمی باشد");
      if (selectedDocuments.has("technical_inspection") && !inspectionExpiry) throw new Error("تاریخ پایان معاینه فنی را ثبت کنید");
      const plate = iranianPlateValue(iranianPlatePartsFromForm(form));
      const payload = await api<{ vehicle: VehicleOption; intakeKey: string }>("/api/p0/vehicles", command({
        fullVin: form.get("vin"), plate, vehicleType: form.get("vehicleType"), otherVehicleType: form.get("otherVehicleType"),
        color: form.get("color"), modelYear: toLatinDigits(form.get("year")), description, ...date,
        documents: [...selectedDocuments], belongings: [...selectedBelongings], documentFollowUps: [...documentFollowUps],
        insuranceExpiresOn: selectedDocuments.has("insurance") && insuranceExpiry ? jalaliDateToIsoDate(insuranceExpiry, "تاریخ پایان بیمه‌نامه") : null,
        fuelCardPin: selectedDocuments.has("fuel_card") ? fuelPin : null,
        technicalInspectionExpiresOn: selectedDocuments.has("technical_inspection") ? jalaliDateToIsoDate(inspectionExpiry, "تاریخ پایان معاینه فنی") : null,
        media: media.map((item) => ({ kind: item.kind, category: item.category, contentType: item.file.type, durationSeconds: item.durationSeconds })),
      }));
      await uploadOperationFiles("vehicle_intake", payload.intakeKey, [
        ...media.map((item) => ({ file: item.file, mediaCategory: item.category, durationSeconds: item.durationSeconds })),
        ...(audio ? [{ file: audio, mediaCategory: "intake_audio" }] : []),
      ]);
      setMedia([]); setAudio(null); setDescription(""); setSelectedDocuments(new Set()); setSelectedBelongings(new Set());
      setDocumentFollowUps(new Set()); setFuelPin(""); setVehicleType("");
      onCreated(payload.vehicle);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ثبت خودرو کامل نشد");
    }
  };
  return <div className="screen-stack">
    <div className="page-title"><span>پذیرش کنترل‌شده</span><h1>یافتن یا ورود خودرو</h1><p>جست‌وجو و پرونده هر خودرو فقط در دوره فعال و جاری انجام می‌شود.</p></div>
    <div className="two-column intake-layout">
      <Panel title="جست‌وجوی خودرو" subtitle="فقط خودروهای فعال و موجود فعلی">
        <form className="capture-form vehicle-search-form" onSubmit={submitSearch}>
          <label className="wide"><span>جست‌وجو براساس</span><select value={searchBy} onChange={(event) => { setSearchBy(event.target.value as typeof searchBy); setResult(null); setSearchError(""); }}><option value="vin">شماره VIN</option><option value="plate">شماره پلاک</option><option value="vehicle_type">نوع خودرو</option></select></label>
          {searchBy === "vin" ? <label className="wide"><span>بخشی از VIN</span><input name="searchVin" required dir="ltr" placeholder="Ex: IRJC918S1AH002255" onInput={(event) => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }}/></label> : null}
          {searchBy === "plate" ? <IranianPlateField prefix="searchPlate" required={false} legend="بخش‌های معلوم پلاک"/> : null}
          {searchBy === "vehicle_type" ? <label className="wide"><span>نوع خودرو</span><select name="searchVehicleType" required defaultValue=""><option value="" disabled>انتخاب نوع خودرو</option>{VEHICLE_TYPE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label> : null}
          <button className="secondary" disabled={searching}>{searching ? "در حال جست‌وجو…" : "جست‌وجو"}</button>
        </form>
        {searching ? <div className="search-state" role="status"><span className="loading-ring"/>در حال جست‌وجوی خودروهای فعال…</div> : null}
        {searchError ? <div className="search-state is-error" role="alert">{searchError}</div> : null}
        {result?.length ? <div className="search-cards">{result.map((vehicle) => <button type="button" key={vehicle.vehicleKey} onClick={() => onCreated(vehicle)}><span className="list-icon"><Icon name="car"/></span><span><b>{vehicle.name || vehicle.label}</b><small>{vehicle.vin ? vehicle.vin.toUpperCase() : vehicle.currentStatus}</small></span><IranianPlateDisplay value={vehicle.plate}/></button>)}</div> : result ? <Empty>خودروی فعال و موجودی با این مشخصات پیدا نشد.</Empty> : null}
      </Panel>
      <Panel title="ورود خودروی جدید" subtitle="پرونده فعال به‌صورت خودکار ساخته و نگهداری می‌شود">
        <form className="capture-form grid-form intake-create-form" onSubmit={create}>
          <label><span>نوع خودرو</span><select name="vehicleType" required value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}><option value="" disabled>انتخاب نوع خودرو</option>{VEHICLE_TYPE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          {vehicleType === "other" ? <label><span>نوع خودرو (سایر)</span><input name="otherVehicleType" required maxLength={160} placeholder="نوع خودرو را بنویسید"/></label> : null}
          <label><span>شماره VIN (اختیاری)</span><input name="vin" minLength={17} maxLength={17} dir="ltr" placeholder="Ex: IRJC918S1AH002255" onInput={(event) => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }}/></label>
          <label><span>سال تولید</span><input name="year" required inputMode="numeric" pattern="[0-9۰-۹٠-٩]{4}" maxLength={4} onInput={(event) => { event.currentTarget.value = event.currentTarget.value.replace(/[^0-9۰-۹٠-٩]/g, "").slice(0, 4); }} placeholder="۱۴۰۳"/></label>
          <IranianPlateField/>
          <label><span>رنگ خودرو</span><select name="color" required defaultValue=""><option value="" disabled>انتخاب رنگ</option>{VEHICLE_COLOR_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          <PersianDateTimeField name="openedAt" label="تاریخ ورود" initial={new Date()} optionalTime/>
          <section className="collapsible-form-section intake-form-card wide">
            <CollapsibleIntakeHeading title="مدارک دریافتی" summary={selectedDocuments.size ? `${fa.format(selectedDocuments.size)} گزینه ثبت شده` : "انتخاب حداقل یک گزینه الزامی است"} icon="file" open={openSection === "documents"} onToggle={() => setOpenSection(openSection === "documents" ? null : "documents")}/>
            {openSection === "documents" ? <div className="checklist-rows">{documents.map(([code,label]) => <article key={code} className={`checklist-row${selectedDocuments.has(code) ? " is-selected" : ""}`}>
              <div className="checklist-row-main"><label><input type="checkbox" checked={selectedDocuments.has(code)} onChange={(event) => toggleDocument(code, event.target.checked)}/><span>{label}</span></label>{code !== "none" ? <button type="button" className={`follow-up-toggle${documentFollowUps.has(code) ? " is-active" : ""}`} aria-pressed={documentFollowUps.has(code)} onClick={() => toggleDocumentFollowUp(code)}>{documentFollowUps.has(code) ? "− پیگیری" : "+ پیگیری"}</button> : null}</div>
              {selectedDocuments.has(code) && ["insurance", "fuel_card", "technical_inspection"].includes(code) ? openDocumentEditor === code ? <div className="document-inline-editor">
                {code === "insurance" ? <PersianDateTimeField name="insuranceExpiresOnEditor" label="تاریخ پایان بیمه‌نامه (در صورت معلوم بودن)" initial={new Date()} required={false} dateOnly startEmpty={!insuranceExpiry} onValueChange={setInsuranceExpiry} onConfirmed={() => setOpenDocumentEditor(null)}/> : null}
                {code === "technical_inspection" ? <PersianDateTimeField name="technicalInspectionExpiresOnEditor" label="تاریخ پایان معاینه فنی" initial={new Date()} dateOnly startEmpty={!inspectionExpiry} onValueChange={setInspectionExpiry} onConfirmed={() => setOpenDocumentEditor(null)}/> : null}
                {code === "fuel_card" ? <label><span>رمز چهاررقمی کارت سوخت</span><input name="fuelCardPin" type="password" value={fuelPin} required inputMode="numeric" pattern="[0-9۰-۹٠-٩]{4}" maxLength={4} autoComplete="off" onChange={(event) => { const next = toLatinDigits(event.target.value).replace(/\D/g, "").slice(0, 4); setFuelPin(next); if (next.length === 4) setOpenDocumentEditor(null); }}/></label> : null}
              </div> : <button type="button" className="document-summary" onClick={() => setOpenDocumentEditor(code)}>{code === "insurance" ? insuranceExpiry || "تاریخ ثبت نشده؛ برای ویرایش لمس کنید" : code === "technical_inspection" ? inspectionExpiry || "برای ثبت تاریخ لمس کنید" : fuelPin ? "رمز چهاررقمی ثبت شد؛ برای ویرایش لمس کنید" : "برای ثبت رمز لمس کنید"}</button> : null}
            </article>)}</div> : null}
          </section>
          <section className="collapsible-form-section intake-form-card wide">
            <CollapsibleIntakeHeading title="اقلام همراه خودرو" summary={selectedBelongings.size ? `${fa.format(selectedBelongings.size)} گزینه ثبت شده` : "انتخاب حداقل یک گزینه الزامی است"} icon="car" open={openSection === "belongings"} onToggle={() => setOpenSection(openSection === "belongings" ? null : "belongings")}/>
            {openSection === "belongings" ? <div className="checklist-rows">{belongings.map(([code,label]) => <article key={code} className={`checklist-row${selectedBelongings.has(code) ? " is-selected" : ""}`}><div className="checklist-row-main"><label><input type="checkbox" checked={selectedBelongings.has(code)} onChange={(event) => toggleExclusive(setSelectedBelongings, selectedBelongings, code, event.target.checked)}/><span>{label}</span></label></div></article>)}</div> : null}
          </section>
          <section className="collapsible-form-section intake-form-card intake-media-accordion wide">
            <CollapsibleIntakeHeading title="عکس و فیلم پذیرش" summary={media.length ? `${fa.format(media.length)} فایل انتخاب شده` : "حداقل یک عکس یا یک فیلم الزامی است"} icon="file" open={openSection === "media"} onToggle={() => setOpenSection(openSection === "media" ? null : "media")}/>
            {openSection === "media" ? <div className="nested-media">
              <button type="button" className="collapsible-heading nested" aria-expanded={openMediaGroup === "photos"} onClick={() => { const opening = openMediaGroup !== "photos"; setOpenMediaGroup(opening ? "photos" : null); setOpenPhotoGroup(null); setOpenMedia(null); }}><span><b>تصاویر</b><small>{fa.format(media.filter((item) => item.kind === "image").length)} عکس</small></span><b>{openMediaGroup === "photos" ? "−" : "+"}</b></button>
              {openMediaGroup === "photos" ? <div className="photo-groups">{INTAKE_PHOTO_GROUPS.map(([group, groupLabel, categories]) => <section className="photo-group" key={group}>
                <button type="button" className="collapsible-heading media-level" aria-expanded={openPhotoGroup === group} onClick={() => { setOpenPhotoGroup(openPhotoGroup === group ? null : group); setOpenMedia(null); }}><span><b>{groupLabel}</b><small>{fa.format(media.filter((item) => categories.some(([category]) => item.category === category)).length)} تصویر</small></span><b>{openPhotoGroup === group ? "−" : "+"}</b></button>
                {openPhotoGroup === group ? <div className="photo-categories">{categories.map(([category, label]) => <IntakeMediaSection key={category} category={category} label={label} kind="image" open={openMedia === category} item={media.find((item) => item.category === category) || null} onToggle={() => setOpenMedia(openMedia === category ? null : category)} onSelect={setMediaItem} onRemove={() => removeMediaItem(category)} onError={setError}/>)}</div> : null}
              </section>)}</div> : null}
              <button type="button" className="collapsible-heading nested" aria-expanded={openMediaGroup === "video"} onClick={() => { const opening = openMediaGroup !== "video"; setOpenMediaGroup(opening ? "video" : null); setOpenPhotoGroup(null); setOpenMedia(opening ? "intake_video" : null); }}><span><b>فیلم پذیرش</b><small>{media.some((item) => item.kind === "video") ? "فیلم انتخاب شده" : "حداکثر ۹۰ ثانیه"}</small></span><b>{openMediaGroup === "video" ? "−" : "+"}</b></button>
              {openMediaGroup === "video" ? <IntakeMediaSection category="intake_video" label="انتخاب یا ضبط فیلم" kind="video" open={openMedia === "intake_video"} item={media.find((item) => item.category === "intake_video") || null} onToggle={() => setOpenMedia(openMedia === "intake_video" ? null : "intake_video")} onSelect={setMediaItem} onRemove={() => removeMediaItem("intake_video")} onError={setError}/> : null}
            </div> : null}
          </section>
          <section className="collapsible-form-section intake-form-card intake-description-card wide">
            <CollapsibleIntakeHeading title="توضیحات" summary={description.trim() || audio ? "توضیحات ثبت شده" : "متن و صدای توضیحات اختیاری است"} icon="task" open={openSection === "description"} onToggle={() => setOpenSection(openSection === "description" ? null : "description")}/>
            <div className="intake-description-body" hidden={openSection !== "description"}>
              <label className="wide intake-description"><span>توضیحات</span><textarea name="description" rows={5} maxLength={3000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="توضیحات تکمیلی پذیرش"/><button type="button" className="speech-to-text" disabled title="به‌زودی فعال می‌شود">تبدیل گفتار به متن</button><small>به‌زودی فعال می‌شود</small></label>
              <AudioRecorder file={audio} onChange={setAudio} label="ضبط صدای توضیحات (اختیاری)"/>
            </div>
          </section>
          {error ? <div className="wide form-error" role="alert">{error}</div> : null}
          <button className="primary wide sticky-submit" disabled={disabled}><Icon name="check"/> ثبت و انتخاب خودرو</button>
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

function VehicleDossier({ dossier, loading, onOpenTask, canIntake, canRecordProviderWork, canManageEvidence, onRecordProviderWork, disabled, run, refresh }: { dossier: Dossier | null; loading: boolean; onOpenTask: (task: Task) => void; canIntake: boolean; canRecordProviderWork: boolean; canManageEvidence: boolean; onRecordProviderWork: () => void; disabled: boolean; run: (work: () => Promise<void>) => Promise<void>; refresh: (message?: string) => Promise<void> }) {
  const [focusedProvider, setFocusedProvider] = useState<ProviderWork | null>(null);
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
  const assignPlate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dossier) return;
    const form = new FormData(event.currentTarget);
    await api(`/api/p0/vehicles/${encodeURIComponent(dossier.vehicle.vehicleKey)}/plate`, command({ plate: iranianPlateValue(iranianPlatePartsFromForm(form, "dossierPlate")), occurredAt: new Date().toISOString() }));
    await refresh("پلاک خودرو ثبت شد");
  };
  if (loading || !dossier) return <Panel title="پرونده خودرو"><Empty>برای مشاهده پرونده، خودرو را انتخاب کنید.</Empty></Panel>;
  return <div className="screen-stack">
    <header className="dossier-hero"><span className="hero-car"><Icon name="car"/></span><div><small>پرونده عملیاتی خودرو</small><h1>{dossier.vehicle.label}</h1><p>{dossier.currentStatus}</p></div><Status tone={dossier.cycle.closedOn ? "neutral" : "good"}>{dossier.cycle.status}</Status></header>
    <section className="dossier-facts"><span><small>پلاک یا شناسه پذیرش</small>{dossier.vehicle.plate ? <IranianPlateDisplay value={dossier.vehicle.plate}/> : <b>{dossier.intake?.operationalReference || dossier.vehicle.operationalReference || "ثبت نشده"}</b>}</span>{"vin" in dossier.vehicle ? <span><small>VIN</small><b dir="ltr">{dossier.vehicle.vin || "نیازمند تکمیل"}</b></span> : null}<span><small>تاریخ ورود</small><b>{formatJalaliDateTime(`${dossier.intake?.businessDate || dossier.cycle.openedOn}T12:00:00+03:30`).split(" ").slice(0, 3).join(" ")}</b></span><span><small>وضعیت جاری</small><b>{dossier.currentStatus}</b></span></section>
    {!dossier.vehicle.plate && canIntake ? <Panel title="ثبت پلاک خودرو" subtitle="این خودرو با شناسه پذیرش ثبت شده و پلاک را می‌توانید اکنون اضافه کنید"><form className="capture-form" onSubmit={(event) => run(() => assignPlate(event))}><IranianPlateField prefix="dossierPlate"/><button className="primary" disabled={disabled}>ثبت پلاک</button></form></Panel> : null}
    {dossier.intake ? <Panel title="اطلاعات پذیرش" subtitle="مدارک و اقلام ثبت‌شده در زمان ورود"><div className="intake-summary">{dossier.intake.vehicleType || dossier.intake.description ? <section className="wide"><h3>{dossier.intake.vehicleType?.label || "توضیحات پذیرش"}</h3><p>{dossier.intake.description || "توضیح تکمیلی ثبت نشده است."}</p></section> : null}<section><h3>مدارک دریافتی</h3>{dossier.intake.documents.length ? <ul>{dossier.intake.documents.map((item) => <li key={item.code}>{item.label}{item.note ? ` — ${item.note}` : ""}</li>)}</ul> : <p>مدرکی انتخاب نشده است.</p>}</section><section><h3>اقلام همراه خودرو</h3>{dossier.intake.belongings.length ? <ul>{dossier.intake.belongings.map((item) => <li key={item.code}>{item.label}{item.note ? ` — ${item.note}` : ""}</li>)}</ul> : <p>قلمی انتخاب نشده است.</p>}</section></div></Panel> : null}
    <div className="dashboard-grid">
      <Panel title="دستورکارها" subtitle="برای مشاهده نتیجه و اقدام، دستورکار را باز کنید">{dossier.tasks.length ? <TaskList tasks={dossier.tasks} onOpen={onOpenTask}/> : <Empty>دستورکاری ثبت نشده است.</Empty>}</Panel>
      <Panel title="کارهای ارائه‌دهندگان" subtitle="برای مشاهده جزئیات و به‌روزرسانی وضعیت، کارت را باز کنید" action={canRecordProviderWork ? <button type="button" className="secondary" onClick={onRecordProviderWork}>ثبت کار بیرونی</button> : null}>{dossier.providerWork.length ? <ProviderList items={dossier.providerWork} financial={dossier.providerWork.some((item) => "amountRial" in item)} onOpen={canRecordProviderWork ? openProvider : undefined}/> : <Empty>کار بیرونی ثبت نشده است.</Empty>}</Panel>
    </div>
    <Panel title="تصاویر و مدارک" subtitle="فایل‌های پذیرش و مدارک کار با دسترسی کنترل‌شده نگهداری می‌شوند"><div className="attachment-grid">{[...(dossier.intake?.files || []).map((file) => ({ ...file, attachmentKey: file.fileKey, createdAt: dossier.intake?.occurredAt || new Date().toISOString(), lifecycleState: "active" as const })), ...dossier.attachments].length ? [...(dossier.intake?.files || []).map((file) => ({ ...file, attachmentKey: file.fileKey, createdAt: dossier.intake?.occurredAt || new Date().toISOString(), lifecycleState: "active" as const })), ...dossier.attachments].map((file) => <article key={file.attachmentKey}><a href={file.downloadHref} target="_blank" rel="noreferrer"><span className="list-icon"><Icon name="file"/></span><span><b>{file.fileName}</b><small>{fa.format(Math.ceil(file.sizeBytes / 1024))} کیلوبایت · ثبت {faDate.format(new Date(file.createdAt))}</small></span></a>{canManageEvidence && "sourceKind" in file ? <div className="attachment-actions"><label className="secondary">جایگزینی<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { const next = event.target.files?.[0]; if (next) void run(() => replaceEvidence(file as Attachment, next)); }}/></label><button type="button" className="danger" onClick={() => run(() => softDeleteEvidence(file as Attachment))}>حذف نرم</button></div> : null}</article>) : <Empty>مدرکی برای این پرونده ثبت نشده است.</Empty>}</div></Panel>
    <Panel title="خط زمانی" subtitle="رویدادهای ثبت‌شده در همین پرونده"><div className="timeline">{dossier.timeline.length ? dossier.timeline.map((item, index) => <article key={`${item.recordedAt}:${index}`}><span/><div><b>{timelineLabel(item.action)}</b><small>{faDate.format(new Date(item.recordedAt))}</small></div></article>) : <Empty>رویداد عملیاتی ثبت نشده است.</Empty>}</div></Panel>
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
  const labels: Record<string, string> = { vehicle_created: "خودرو پذیرش و پرونده فعال ایجاد شد", duplicate_vin_resolved: "VIN موجود بدون ایجاد خودروی تکراری انتخاب شد", vehicle_plate_assigned: "پلاک خودرو ثبت شد", work_order_assigned: "دستورکار واگذار شد", work_order_progress_recorded: "گزارش انجام کار ثبت شد", work_order_accepted: "نتیجه کار تأیید شد", work_order_rejected: "نتیجه برای اصلاح برگشت داده شد", provider_work_recorded: "کار ارائه‌دهنده ثبت شد", provider_work_started: "انجام کار ارائه‌دهنده آغاز شد", provider_work_completed: "کار ارائه‌دهنده تکمیل شد", provider_work_amount_resolved: "مبلغ کار ارائه‌دهنده توسط مالی ثبت شد", evidence_available: "مدرک پایدار شد", evidence_replaced: "مدرک با نسخه جدید جایگزین شد", evidence_soft_deleted: "مدرک از نمایش فعال حذف شد", operation_file_available: "فایل پذیرش یا گزارش پایدار شد", quick_report_created: "گزارش روزانه ثبت شد", quick_report_linked: "گزارش روزانه تکمیل شد", provider_created: "ارائه‌دهنده جدید ثبت شد", provider_selected: "ارائه‌دهنده موجود انتخاب شد" };
  return labels[action] || "رویداد عملیاتی ثبت شد";
}
