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
};

export type IntakeDraft = {
  version: 1;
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
const KEY = "current-new-intake";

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

export async function loadIntakeDraft() {
  return transaction<IntakeDraft | undefined>("readonly", (store) => store.get(KEY));
}

export async function saveIntakeDraft(draft: IntakeDraft) {
  await transaction<IDBValidKey>("readwrite", (store) => store.put(draft, KEY));
}

export async function deleteIntakeDraft() {
  await transaction<undefined>("readwrite", (store) => store.delete(KEY));
}
