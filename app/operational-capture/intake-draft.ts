export type DraftUploadStatus = "preparing" | "queued" | "uploading" | "verifying" | "staged" | "confirmed" | "failed";

export type DraftMediaItem = {
  localId: string;
  idempotencyKey: string;
  category: string;
  kind: "image" | "video" | "audio";
  file: File;
  durationSeconds: number | null;
  status: DraftUploadStatus;
  progress: number;
  loadedBytes?: number;
  totalBytes?: number;
  bytesPerSecond?: number | null;
  etaSeconds?: number | null;
  queueReason?: "offline" | "concurrency" | null;
  error?: string;
  stageKey?: string;
  fileKey?: string;
  downloadHref?: string;
  previewFile?: File;
  preparationStatus?: "pending" | "ready" | "failed";
  preparationError?: string;
  networkInFlight?: boolean;
  derivativeInFlight?: boolean;
};

export type IntakeDraftScope = { scopeKey: string };

export type IntakeDraft = {
  version: 2;
  scopeKey: string;
  savedAt: string;
  submissionKey: string;
  fields: Record<string, string>;
  vehicleType: string;
  description: string;
  documents: string[];
  belongings: string[];
  documentFollowUps: string[];
  insuranceExpiry: string;
  inspectionExpiry: string;
  fuelPin: string;
  media: DraftMediaItem[];
  audio: File | null;
  serverResult?: { intakeKey: string; vehicle: unknown };
};

const DATABASE = "parsacar-operations";
const STORE = "intake-drafts";
const LEGACY_UNSCOPED_KEY = "current-new-intake";

function storageKey(scope: IntakeDraftScope) {
  const scopeKey = String(scope?.scopeKey || "").trim();
  if (!scopeKey) throw new Error("محدوده امن پیش‌نویس در دسترس نیست");
  return `${LEGACY_UNSCOPED_KEY}:${encodeURIComponent(scopeKey)}`;
}

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("ذخیره محلی در دسترس نیست"));
  });
}

async function transaction<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("ذخیره محلی کامل نشد"));
      tx.onabort = () => reject(tx.error || new Error("ذخیره محلی متوقف شد"));
    });
  } finally {
    db.close();
  }
}

export async function loadIntakeDraft(scope: IntakeDraftScope) {
  const draft = await transaction<IntakeDraft | undefined>("readonly", (store) => store.get(storageKey(scope)));
  if (!draft || draft.version !== 2 || draft.scopeKey !== scope.scopeKey) return undefined;
  return draft;
}

export async function saveIntakeDraft(scope: IntakeDraftScope, draft: IntakeDraft) {
  if (draft.scopeKey !== scope.scopeKey) throw new Error("مالک پیش‌نویس با حساب فعال هم‌خوان نیست");
  await transaction<IDBValidKey>("readwrite", (store) => store.put(draft, storageKey(scope)));
}

export async function deleteIntakeDraft(scope: IntakeDraftScope) {
  await transaction<undefined>("readwrite", (store) => store.delete(storageKey(scope)));
}
