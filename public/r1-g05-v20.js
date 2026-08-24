import {
  R1_G05_ROLES,
  deriveSpineView,
  isEnabledRole,
  renderApp,
  sha256Hex,
  verifyAttachmentBytes,
} from "./r1-g05-view-model.js";

const API_ROOT = "/api/r1/g05";
const DENIAL_CODES = new Set(["R1_CAPABILITY_FORBIDDEN", "R1_RESOURCE_UNAVAILABLE"]);
const FINANCE_ROLES = new Set([R1_G05_ROLES.MANAGEMENT, R1_G05_ROLES.FINANCE]);

export class R1G05RequestError extends Error {
  constructor(message, { status = 0, code = "R1_UI_REQUEST_FAILED" } = {}) {
    super(message);
    this.name = "R1G05RequestError";
    this.status = status;
    this.code = code;
  }
}

export function positiveSafeInteger(value, fieldLabel = "مبلغ") {
  const text = String(value ?? "").trim();
  if (!/^[1-9][0-9]*$/.test(text)) {
    throw new R1G05RequestError(`${fieldLabel} باید عدد صحیح مثبت باشد`, { code: "R1_VALIDATION_FAILED" });
  }
  const number = Number(text);
  if (!Number.isSafeInteger(number)) {
    throw new R1G05RequestError(`${fieldLabel} از محدوده عدد صحیح مجاز خارج است`, { code: "R1_VALIDATION_FAILED" });
  }
  return number;
}

export function explicitBusinessDate(value, fieldLabel = "تاریخ") {
  const text = String(value ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const parsed = match ? new Date(`${text}T00:00:00Z`) : null;
  const exact = parsed && !Number.isNaN(parsed.valueOf())
    && parsed.getUTCFullYear() === Number(match[1])
    && parsed.getUTCMonth() + 1 === Number(match[2])
    && parsed.getUTCDate() === Number(match[3]);
  if (!exact) {
    throw new R1G05RequestError(`${fieldLabel} باید صریح و معتبر باشد`, { code: "R1_BUSINESS_DATE_REQUIRED" });
  }
  return text;
}

export function newIdempotencyKey(randomUUID = crypto.randomUUID.bind(crypto)) {
  return `r1-g05-ui-${randomUUID()}`;
}

export function materialReviewText({ title, target, effect, evidence, revision, freshness }) {
  const line = (value) => String(value ?? "ناموجود").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 320);
  return [
    line(title),
    `هدف canonical: ${line(target)}`,
    `اثر فرمان: ${line(effect)}`,
    `نیاز شاهد: ${line(evidence)}`,
    `نسخه هدف: ${line(revision)}`,
    `تازگی/مدل: ${line(freshness)}`,
    "با «تأیید» فرمان idempotent ارسال می‌شود؛ «انصراف» هیچ تغییری ایجاد نمی‌کند.",
  ].join("\n");
}

export function attachmentTransportFileName(contentType, contentSha256) {
  const extension = new Map([
    ["image/jpeg", ".jpg"],
    ["image/png", ".png"],
    ["image/webp", ".webp"],
    ["application/pdf", ".pdf"],
  ]).get(contentType);
  const digest = String(contentSha256 || "").toLowerCase();
  if (!extension || !/^[0-9a-f]{64}$/.test(digest)) {
    throw new R1G05RequestError("هویت امن فایل قابل ساخت نیست", { code: "R1_ATTACHMENT_INTEGRITY_FAILED" });
  }
  return `r1-g05-${digest}${extension}`;
}

function safeText(value, maxLength, fieldLabel) {
  const text = String(value ?? "").trim();
  if (!text || text.length > maxLength) {
    throw new R1G05RequestError(`${fieldLabel} لازم است`, { code: "R1_VALIDATION_FAILED" });
  }
  return text;
}

function optionalText(value, maxLength) {
  const text = String(value ?? "").trim();
  if (!text) return undefined;
  if (text.length > maxLength) {
    throw new R1G05RequestError("طول ورودی بیش از حد مجاز است", { code: "R1_VALIDATION_FAILED" });
  }
  return text;
}

function invalidReadModel() {
  return new R1G05RequestError("مدل خواندن قابل تأیید نیست", { code: "R1_UI_READ_MODEL_INVALID" });
}

function assertCycleReadModels({ requestedCycle, operational, event, spine, receipt, financeExpected }) {
  const summary = operational?.summary;
  if (operational?.schemaVersion !== "r1-g05-operational-summary-v1"
    || !summary || String(summary.ownershipCycleId) !== requestedCycle
    || !safeIdentity(summary.vehicleId) || !safeIdentity(summary.cycleStatus)) {
    throw invalidReadModel();
  }
  const currentEventId = summary.currentEvent?.id == null ? null : String(summary.currentEvent.id);
  if (currentEventId && (!event || String(event.id) !== currentEventId
    || String(event.ownershipCycleId) !== requestedCycle
    || String(event.vehicleId) !== String(summary.vehicleId))) {
    throw invalidReadModel();
  }
  if (financeExpected && (!spine || String(spine.ownershipCycleId) !== requestedCycle
    || String(spine.vehicleId) !== String(summary.vehicleId))) {
    throw invalidReadModel();
  }
  if (financeExpected && !deriveSpineView(spine, null, receipt).decisionValid) throw invalidReadModel();
  if (receipt && String(receipt.ownershipCycleId) !== requestedCycle) throw invalidReadModel();
}

async function errorFromResponse(response) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {}
  const code = payload?.error?.code || `HTTP_${response.status}`;
  const message = payload?.error?.message || "پاسخ سرور قابل تأیید نبود";
  return new R1G05RequestError(message, { status: response.status, code });
}

export async function requestJson(path, options = {}) {
  const {
    method = "GET",
    body,
    rawBody,
    headers = {},
    idempotencyKey,
    allowNotFound = false,
    fetchImpl = fetch,
    timeoutMs = 30_000,
  } = options;
  const requestHeaders = new Headers({ Accept: "application/json", ...headers });
  let requestBody = rawBody;
  if (body !== undefined) {
    requestHeaders.set("Content-Type", "application/json");
    requestBody = JSON.stringify(body);
  }
  if (idempotencyKey) requestHeaders.set("Idempotency-Key", idempotencyKey);
  const response = await boundedFetch(fetchImpl, path, {
    method,
    headers: requestHeaders,
    body: requestBody,
    credentials: "same-origin",
    cache: "no-store",
  }, timeoutMs);
  if (allowNotFound && response.status === 404) return null;
  if (!response.ok) throw await errorFromResponse(response);
  return response.status === 204 ? null : response.json();
}

export async function requestAttachmentBytes(attachmentId, fetchImpl = fetch) {
  const response = await boundedFetch(fetchImpl, `${API_ROOT}/attachments/${encodeURIComponent(attachmentId)}/content`, {
    method: "GET",
    headers: { Accept: "application/octet-stream" },
    credentials: "same-origin",
    cache: "no-store",
  }, 45_000);
  if (!response.ok) throw await errorFromResponse(response);
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    etag: response.headers.get("etag"),
    contentType: response.headers.get("content-type") || "application/octet-stream",
  };
}

async function boundedFetch(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new R1G05RequestError("مهلت پاسخ سرور پایان یافت", { code: "R1_UI_REQUEST_TIMEOUT" });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function initialState() {
  return {
    phase: "loading-role",
    role: null,
    subjectId: null,
    membershipId: null,
    organizationId: null,
    cycleId: null,
    operational: null,
    event: null,
    spine: null,
    receipt: null,
    attachment: null,
    attachmentPreview: null,
    attachmentIntegrity: null,
    recentFinance: null,
    transportReceivedAt: null,
    stale: false,
    notice: null,
    errorCode: null,
    retryAction: null,
  };
}

export function createR1G05Controller({
  root,
  fetchImpl = fetch,
  now = () => new Date().toISOString(),
  randomUUID = crypto.randomUUID.bind(crypto),
  createObjectURL = URL.createObjectURL.bind(URL),
  revokeObjectURL = URL.revokeObjectURL.bind(URL),
  confirmImpl = (message) => globalThis.confirm?.(message) === true,
} = {}) {
  if (!root) throw new TypeError("root is required");
  const state = initialState();
  let requestGeneration = 0;
  let busy = false;

  function reviewMaterial(details) {
    return confirmImpl(materialReviewText(details)) === true;
  }

  function currentFreshness() {
    const decision = state.spine?.decisionContext;
    if (decision) {
      return `${state.spine.readContractVersion || "ناموجود"}; asOf=${decision.asOf || "ناموجود"}; state=${decision.stateRevision || "ناموجود"}; snapshot=${decision.snapshotId || "ناموجود"}; authz=${decision.authorization?.decisionRef || "ناموجود"}`;
    }
    return `${state.operational?.schemaVersion || "مدل عملیاتی ناموجود"}; receipt=${state.transportReceivedAt || "پیش از دریافت"}`;
  }

  function requireFreshFinanceCommand(kind, allocationCandidateRef = null) {
    const actionKind = {
      obligation: "obligationCreate",
      bank: "syntheticPb01BankFactCreate",
      allocation: "allocationCreate",
      closeout: "closeout",
    }[kind];
    const spineView = deriveSpineView(state.spine, state.transportReceivedAt, state.receipt);
    const actionState = actionKind ? spineView.actionReadiness?.[actionKind] : null;
    if (state.stale || state.receipt || !spineView.decisionValid || !actionState?.ready) {
      throw new R1G05RequestError("فرمان مالی به actionContext فعال و precondition دقیقِ snapshot تازه Backend نیاز دارد", { code: "R1_VALIDATION_FAILED" });
    }
    if (kind === "closeout" && !spineView.closeReady) {
      throw new R1G05RequestError("Gate بستن کامل و تازه نیست", { code: "R1_VALIDATION_FAILED" });
    }
    let candidate = null;
    if (kind === "allocation") {
      candidate = actionState.action.candidates?.find((entry) => entry.candidateRef === allocationCandidateRef) || null;
      if (!candidate || candidate.snapshotId !== spineView.snapshotId || candidate.stateRevision !== spineView.stateRevision) {
        throw new R1G05RequestError("زوج تخصیص canonical همان snapshot نیست", { code: "R1_VALIDATION_FAILED" });
      }
    }
    return { action: actionState.action, candidate, spineView };
  }

  function requireFreshOperationalCommand() {
    if (state.stale || !state.operational || !state.transportReceivedAt) {
      throw new R1G05RequestError("فرمان عملیاتی به مدل خواندن تازه نیاز دارد", { code: "R1_VALIDATION_FAILED" });
    }
  }

  function revokePreview() {
    if (state.attachmentPreview?.url) revokeObjectURL(state.attachmentPreview.url);
    state.attachmentPreview = null;
  }

  function clearProtected({ clearCycle = true } = {}) {
    revokePreview();
    if (clearCycle) state.cycleId = null;
    state.operational = null;
    state.event = null;
    state.spine = null;
    state.receipt = null;
    state.attachment = null;
    state.attachmentIntegrity = null;
    state.recentFinance = null;
    state.transportReceivedAt = null;
    state.stale = false;
  }

  function clearAuthority() {
    clearProtected();
    state.role = null;
    state.subjectId = null;
    state.membershipId = null;
    state.organizationId = null;
    state.retryAction = null;
  }

  function render({ focus = false } = {}) {
    root.innerHTML = renderApp(state);
    root.setAttribute("aria-busy", String(state.phase === "loading-role" || state.phase === "loading-data" || busy));
    if (focus) root.querySelector("#r1g05-main")?.focus({ preventScroll: true });
  }

  function forbidden(error) {
    requestGeneration += 1;
    clearAuthority();
    state.phase = error?.status === 401 || error?.code === "R1_AUTHENTICATION_REQUIRED"
      ? "authentication-required"
      : "forbidden";
    state.errorCode = null;
    render({ focus: true });
  }

  function isDenial(error) {
    return error instanceof R1G05RequestError
      && (error.status === 401 || error.status === 403 || error.status === 404 || DENIAL_CODES.has(error.code));
  }

  function showError(error, retryAction = null) {
    if (isDenial(error)) {
      forbidden(error);
      return;
    }
    if (error?.code === "R1_ATTACHMENT_FINALIZE_PENDING") {
      revokePreview();
      state.attachmentIntegrity = "pending";
      state.phase = "ready";
      state.stale = true;
      state.retryAction = retryAction;
      state.notice = { kind: "warning", text: "ثبت پیوست در وضعیت بازیابی است؛ فقط همان فرمان با همان کلید قابل تکرار است." };
      render({ focus: true });
      return;
    }
    if (error?.code === "R1_ATTACHMENT_INTEGRITY_FAILED" && state.attachment) {
      revokePreview();
      state.attachmentIntegrity = "failed";
      state.phase = "ready";
      state.retryAction = retryAction;
      state.notice = { kind: "warning", text: "صحت فایل تأیید نشد؛ هیچ بایتی برای نمایش نگه داشته نشد." };
      render({ focus: true });
      return;
    }
    revokePreview();
    state.attachmentIntegrity = error?.code === "R1_ATTACHMENT_INTEGRITY_FAILED" ? "failed" : state.attachmentIntegrity;
    state.phase = "error";
    state.errorCode = error?.code || "R1_UI_REQUEST_FAILED";
    state.stale = true;
    state.retryAction = retryAction;
    state.notice = null;
    render({ focus: true });
  }

  function assertAuthorityPayload(payload) {
    if (!payload || !isEnabledRole(payload.role)
      || !safeIdentity(payload.subjectId) || !safeIdentity(payload.membershipId)
      || !safeIdentity(payload.organizationId)) {
      throw new R1G05RequestError("تصمیم نقش قابل استفاده نیست", { status: 403, code: "R1_CAPABILITY_FORBIDDEN" });
    }
    return payload;
  }

  async function readAuthority() {
    return assertAuthorityPayload(await requestJson(`${API_ROOT}/role`, { fetchImpl }));
  }

  async function start() {
    state.phase = "loading-role";
    render();
    try {
      const authority = await readAuthority();
      state.role = authority.role;
      state.subjectId = String(authority.subjectId);
      state.membershipId = String(authority.membershipId);
      state.organizationId = String(authority.organizationId);
      state.phase = "ready";
      render({ focus: true });
    } catch (error) {
      showError(error, start);
    }
  }

  async function confirmAuthority() {
    const authority = await readAuthority();
    const matches = authority.role === state.role
      && String(authority.subjectId) === state.subjectId
      && String(authority.membershipId) === state.membershipId
      && String(authority.organizationId) === state.organizationId;
    if (!matches) {
      throw new R1G05RequestError("تصمیم نقش تغییر کرده است", { status: 403, code: "R1_CAPABILITY_FORBIDDEN" });
    }
  }

  async function loadCycle(cycleId = state.cycleId) {
    if (busy) return;
    const requestedCycle = safeText(cycleId, 160, "شناسه دوره");
    const retainedFinanceResult = requestedCycle === state.cycleId ? state.recentFinance : null;
    const generation = ++requestGeneration;
    clearProtected();
    state.cycleId = requestedCycle;
    state.phase = "loading-data";
    state.notice = null;
    state.errorCode = null;
    state.retryAction = null;
    render();
    try {
      await confirmAuthority();
      const cyclePath = `${API_ROOT}/cycles/${encodeURIComponent(requestedCycle)}`;
      const operational = await requestJson(`${cyclePath}/operational-summary`, { fetchImpl });
      let event = null;
      if (operational?.summary?.currentEvent?.id) {
        const eventPayload = await requestJson(`${API_ROOT}/events/${encodeURIComponent(operational.summary.currentEvent.id)}`, { fetchImpl });
        event = eventPayload?.event || null;
      }
      let receipt = null;
      let spine = null;
      if (FINANCE_ROLES.has(state.role)) {
        const receiptPayload = await requestJson(`${cyclePath}/closeout-receipt`, { fetchImpl, allowNotFound: true });
        receipt = receiptPayload?.receipt || null;
        spine = await requestJson(`${cyclePath}/financial-spine`, { fetchImpl });
      }
      if (generation !== requestGeneration) return;
      assertCycleReadModels({
        requestedCycle,
        operational,
        event,
        spine,
        receipt,
        financeExpected: FINANCE_ROLES.has(state.role),
      });
      state.operational = operational;
      state.event = event;
      state.receipt = receipt;
      state.spine = spine;
      state.recentFinance = retainedFinanceResult;
      state.transportReceivedAt = now();
      state.stale = false;
      state.phase = "ready";
      state.notice = { kind: "success", text: "داده مجاز دوره از Backend/API تازه دریافت شد." };
      render({ focus: true });
    } catch (error) {
      if (generation !== requestGeneration) return;
      showError(error, () => loadCycle(requestedCycle));
    }
  }

  async function runMutation(command, applyResult, successText, allowStaleRetry = false) {
    if (busy || (state.stale && !allowStaleRetry)) return;
    busy = true;
    state.notice = { kind: "info", text: "در حال ثبت فرمان idempotent در Backend/API…" };
    render();
    const retry = () => runMutation(command, applyResult, successText, true);
    try {
      await confirmAuthority();
      const result = await requestJson(command.path, {
        method: "POST",
        body: command.body,
        rawBody: command.rawBody,
        headers: command.headers,
        idempotencyKey: command.idempotencyKey,
        fetchImpl,
      });
      applyResult(result);
      state.phase = "ready";
      state.errorCode = null;
      state.retryAction = null;
      state.notice = { kind: "success", text: successText };
      render({ focus: true });
    } catch (error) {
      const needsFreshRead = error?.code === "R1_EVENT_CONCURRENT_CORRECTION"
        || error?.code === "R1_CLOSEOUT_BLOCKED_CURRENT_STATE"
        || error?.code === "R1_DECISION_SNAPSHOT_STALE"
        || error?.code === "R1_DECISION_SCOPE_MISMATCH"
        || error?.code === "R1_ALLOCATION_CANDIDATE_MISMATCH"
        || error?.code === "R1_ACTION_NOT_AVAILABLE"
        || error?.code === "R1_POST_CLOSE_MUTATION_FORBIDDEN";
      showError(error, needsFreshRead ? () => loadCycle() : retry);
    } finally {
      busy = false;
      root.setAttribute("aria-busy", "false");
    }
  }

  function command(path, body, extras = {}) {
    return { path, body, idempotencyKey: newIdempotencyKey(randomUUID), ...extras };
  }

  function expectedDecision(action) {
    const value = action?.precondition;
    const fields = ["readContractVersion", "snapshotId", "stateRevision", "authorizationDecisionRef",
      "ownershipCycleId", "vehicleId", "actionRef"];
    if (!value || fields.some((field) => !safeIdentity(value[field]))) throw invalidReadModel();
    return Object.fromEntries(fields.map((field) => [field, value[field]]));
  }

  function assertDecisionInvalidation(payload, precondition) {
    const invalidation = payload?.decisionInvalidation;
    if (!invalidation || invalidation.invalidatedSnapshotId !== precondition.snapshotId
      || invalidation.invalidatedStateRevision !== precondition.stateRevision
      || invalidation.requiresFreshFinancialSpineRead !== true) throw invalidReadModel();
  }

  async function loadAttachment(attachmentId) {
    if (busy) return;
    const id = safeText(attachmentId, 180, "شناسه پیوست");
    busy = true;
    revokePreview();
    state.attachment = null;
    state.attachmentIntegrity = null;
    state.notice = { kind: "info", text: "در حال دریافت فراداده مجاز پیوست…" };
    render();
    try {
      await confirmAuthority();
      const payload = await requestJson(`${API_ROOT}/attachments/${encodeURIComponent(id)}/metadata`, { fetchImpl });
      state.attachment = payload?.attachment || null;
      state.phase = "ready";
      state.notice = { kind: "success", text: "فراداده مجاز دریافت شد؛ بایت‌ها هنوز درخواست نشده‌اند." };
      render({ focus: true });
    } catch (error) {
      showError(error, () => loadAttachment(id));
    } finally {
      busy = false;
      root.setAttribute("aria-busy", "false");
    }
  }

  async function verifyAttachment(attachmentId) {
    if (busy) return;
    const metadata = state.attachment;
    if (!metadata || String(metadata.id) !== String(attachmentId)) return;
    busy = true;
    revokePreview();
    state.attachmentIntegrity = "checking";
    state.notice = { kind: "info", text: "در حال دریافت صریح بایت و محاسبه SHA-256 محلی…" };
    render();
    try {
      await confirmAuthority();
      const downloaded = await requestAttachmentBytes(metadata.id, fetchImpl);
      const verification = await verifyAttachmentBytes(downloaded.bytes, metadata.contentSha256, downloaded.etag);
      const contentTypeMatches = normalizedMediaType(downloaded.contentType) === normalizedMediaType(metadata.contentType);
      if (!verification.ok || !contentTypeMatches || downloaded.bytes.byteLength !== Number(metadata.sizeBytes)) {
        state.attachmentIntegrity = "failed";
        state.notice = { kind: "warning", text: "صحت فایل تأیید نشد؛ بایت‌ها کنار گذاشته شدند." };
        render({ focus: true });
        return;
      }
      const blob = new Blob([downloaded.bytes], { type: metadata.contentType });
      state.attachmentPreview = {
        url: createObjectURL(blob),
        contentType: metadata.contentType,
        computedHash: verification.computedHash,
      };
      state.attachmentIntegrity = "verified";
      state.notice = { kind: "success", text: "اندازه، نوع محتوا، SHA-256 فراداده و ETag با بایت محلی برابر است." };
      render({ focus: true });
    } catch (error) {
      state.attachmentIntegrity = error?.code === "R1_ATTACHMENT_INTEGRITY_FAILED" ? "failed" : null;
      showError(error, () => verifyAttachment(metadata.id));
    } finally {
      busy = false;
      root.setAttribute("aria-busy", "false");
    }
  }

  function formValue(form, name) {
    return new FormData(form).get(name);
  }

  function requireValidForm(form) {
    if (!form.reportValidity()) {
      throw new R1G05RequestError("ورودی‌های لازم را کامل کنید", { code: "R1_VALIDATION_FAILED" });
    }
  }

  function submitEventCreate(form) {
    requireValidForm(form);
    requireFreshOperationalCommand();
    const body = {
      vehicleId: safeText(formValue(form, "vehicleId"), 120, "شناسه خودرو"),
      ownershipCycleId: safeText(formValue(form, "ownershipCycleId"), 160, "شناسه دوره"),
      occurredOn: explicitBusinessDate(formValue(form, "occurredOn"), "تاریخ وقوع"),
      title: safeText(formValue(form, "title"), 240, "عنوان"),
      description: optionalText(formValue(form, "description"), 4000),
      status: optionalText(formValue(form, "status"), 80),
      performerSubjectId: state.subjectId,
    };
    if (!reviewMaterial({
      title: "بازبینی ثبت رویداد canonical",
      target: body.ownershipCycleId,
      effect: `ایجاد رویداد «${body.title}» بدون ایجاد اثر مالی ضمنی`,
      evidence: "پیوست، در صورت نیاز، با فرمان جداگانه و رده مشتق‌شده از رویداد ثبت می‌شود",
      revision: "رویداد جدید",
      freshness: currentFreshness(),
    })) return;
    return runMutation(command(`${API_ROOT}/events`, body), (payload) => {
      state.event = payload?.event || null;
      state.stale = true;
    }, "رویداد ثبت شد؛ برای همگام‌سازی خلاصه و Projectionها «دریافت تازه» را بزنید.");
  }

  function submitEventCorrection(form) {
    requireValidForm(form);
    requireFreshOperationalCommand();
    const eventId = safeText(formValue(form, "eventId"), 180, "شناسه رویداد");
    const body = {
      expectedRevision: positiveSafeInteger(formValue(form, "expectedRevision"), "نسخه مورد انتظار"),
      title: safeText(formValue(form, "title"), 240, "عنوان"),
      description: optionalText(formValue(form, "description"), 4000),
      status: optionalText(formValue(form, "status"), 80),
      correctionReason: safeText(formValue(form, "correctionReason"), 500, "دلیل اصلاح"),
    };
    if (!reviewMaterial({
      title: "بازبینی اصلاح غیرمخرب رویداد",
      target: eventId,
      effect: `ثبت نسخه اصلاحی با دلیل «${body.correctionReason}»؛ نسخه اولیه حذف نمی‌شود`,
      evidence: "Envelope و Projectionهای canonical با همان هویت منبع نسخه‌بندی می‌شوند",
      revision: body.expectedRevision,
      freshness: currentFreshness(),
    })) return;
    return runMutation(command(`${API_ROOT}/events/${encodeURIComponent(eventId)}/corrections`, body), (payload) => {
      state.event = payload?.event || null;
      state.stale = true;
    }, "نسخه اصلاحی ثبت شد و envelope اولیه تغییر نکرد؛ داده دوره را تازه کنید.");
  }

  function submitObligation(form) {
    requireValidForm(form);
    const gate = requireFreshFinanceCommand("obligation");
    const canonical = gate.action.canonical;
    const obligationType = safeText(formValue(form, "obligationType"), 80, "نوع تعهد");
    const type = canonical.obligationTypes?.find((entry) => entry.id === obligationType);
    const eventId = safeText(formValue(form, "eventId"), 180, "شناسه رویداد");
    const eventCandidate = canonical.eventCandidates?.find((entry) => entry.id === eventId);
    const partyId = safeText(formValue(form, "partyId"), 160, "شناسه طرف حساب");
    const partyCandidate = canonical.partyCandidates?.find((entry) => entry.id === partyId);
    const evidenceAttachmentId = optionalText(formValue(form, "evidenceAttachmentId"), 180);
    const inventoryMovementText = String(formValue(form, "inventoryMovementId") ?? "").trim();
    const inventoryMovementId = inventoryMovementText
      ? positiveSafeInteger(inventoryMovementText, "شناسه حرکت انبار") : null;
    const evidenceCandidate = evidenceAttachmentId
      ? canonical.evidenceCandidates?.find((entry) => entry.id === evidenceAttachmentId) : null;
    const inventoryCandidate = inventoryMovementId != null
      ? canonical.inventoryMovementCandidates?.find((entry) => entry.id === inventoryMovementId) : null;
    if (!type || !eventCandidate || !partyCandidate
      || (evidenceAttachmentId && !evidenceCandidate) || (inventoryMovementId != null && !inventoryCandidate)) {
      throw new R1G05RequestError("گزینه مالی از candidateهای canonical snapshot جاری نیست", { code: "R1_VALIDATION_FAILED" });
    }
    if (obligationType === "direct_installed_part" && (!evidenceAttachmentId || !inventoryMovementText)) {
      throw new R1G05RequestError("هزینه مستقیم به پیوست مالی و حرکت انبار نیاز دارد", { code: "R1_VALIDATION_FAILED" });
    }
    const precondition = expectedDecision(gate.action);
    const body = {
      eventId,
      obligationType,
      amountRial: positiveSafeInteger(formValue(form, "amountRial")),
      businessOccurredAt: explicitBusinessDate(formValue(form, "businessOccurredAt"), "تاریخ کسب‌وکار"),
      partyId,
      sourceReference: safeText(formValue(form, "sourceReference"), 300, "مرجع منبع"),
      ...(evidenceAttachmentId ? { evidenceAttachmentId } : {}),
      ...(inventoryMovementId != null ? { inventoryMovementId } : {}),
      expectedDecision: precondition,
    };
    if (!reviewMaterial({
      title: "بازبینی ثبت تعهد مالی",
      target: body.eventId,
      effect: `${body.obligationType}; ${body.amountRial} ریال؛ Party ${body.partyId}`,
      evidence: body.obligationType === "direct_installed_part"
        ? `پیوست ${body.evidenceAttachmentId} و حرکت انبار ${body.inventoryMovementId}`
        : `مرجع canonical ${body.sourceReference}`,
      revision: eventCandidate.revision,
      freshness: currentFreshness(),
    })) return;
    return runMutation(command(`${API_ROOT}/finance/obligations`, body), (payload) => {
      assertDecisionInvalidation(payload, precondition);
      state.recentFinance = {
        kind: "obligation",
        id: safeText(payload?.obligation?.obligationId, 180, "شناسه تعهد بازگشتی"),
      };
      state.stale = true;
    }, "تعهد canonical ثبت شد؛ پیش از اقدام بعدی Financial Spine را تازه کنید.");
  }

  function submitBankFact(form) {
    requireValidForm(form);
    const gate = requireFreshFinanceCommand("bank");
    const canonical = gate.action.canonical;
    const direction = safeText(formValue(form, "direction"), 20, "جهت");
    if (canonical?.account?.id !== "account-pb01" || canonical?.sourceKind !== "SYNTHETIC_PB01"
      || !canonical?.directions?.includes(direction)) throw invalidReadModel();
    const precondition = expectedDecision(gate.action);
    const body = {
      sourceKind: canonical.sourceKind,
      synthetic: true,
      accountId: canonical.account.id,
      direction,
      amountRial: positiveSafeInteger(formValue(form, "amountRial")),
      postingAt: explicitBusinessDate(formValue(form, "postingAt"), "تاریخ ثبت بانک"),
      sourceReference: safeText(formValue(form, "sourceReference"), 300, "مرجع مصنوعی"),
      expectedDecision: precondition,
    };
    if (!reviewMaterial({
      title: "بازبینی ثبت واقعیت بانکی مصنوعی PB-01",
      target: "account-pb01",
      effect: `${body.direction}; ${body.amountRial} ریال؛ بدون هدف کسب‌وکار ضمنی`,
      evidence: `مرجع مصنوعی canonical ${body.sourceReference}`,
      revision: "واقعیت بانکی جدید و تغییرناپذیر",
      freshness: currentFreshness(),
    })) return;
    return runMutation(command(`${API_ROOT}/finance/bank-facts`, body), (payload) => {
      assertDecisionInvalidation(payload, precondition);
      state.recentFinance = {
        kind: "bankFact",
        id: safeText(payload?.bankFact?.id, 180, "شناسه واقعیت بانکی بازگشتی"),
      };
      state.stale = true;
    }, "واقعیت بانکی مصنوعی PB-01 ثبت شد؛ Financial Spine را تازه کنید.");
  }

  function submitAllocation(form) {
    requireValidForm(form);
    const allocationCandidateRef = safeText(formValue(form, "allocationCandidateRef"), 180, "مرجع زوج تخصیص");
    const gate = requireFreshFinanceCommand("allocation", allocationCandidateRef);
    const candidate = gate.candidate;
    const amountRial = positiveSafeInteger(formValue(form, "amountRial"));
    if (amountRial > candidate.maxAllocationRial || amountRial > candidate.bankFactResidualRial
      || amountRial > candidate.obligationResidualRial) {
      throw new R1G05RequestError("مبلغ پیشنهادی از یکی از دو مانده snapshot بیشتر است", { code: "R1_ALLOCATION_EXCEEDS_RESIDUAL" });
    }
    const precondition = expectedDecision(gate.action);
    const body = {
      bankFactId: candidate.bankFactId,
      obligationId: candidate.obligationId,
      allocationCandidateRef: candidate.candidateRef,
      amountRial,
      reason: safeText(formValue(form, "reason"), 500, "دلیل"),
      expectedDecision: precondition,
    };
    if (!reviewMaterial({
      title: "بازبینی تخصیص مالی",
      target: `${body.bankFactId} ← ${body.obligationId}`,
      effect: `${body.amountRial} ریال؛ مانده بانکی ${candidate.bankFactResidualRial} و مانده تعهد ${candidate.obligationResidualRial} از همان snapshot؛ Backend اتمیک دوباره کنترل می‌کند`,
      evidence: `دلیل ثبت‌شده ${body.reason}`,
      revision: `${candidate.stateRevision}; ${candidate.snapshotId}`,
      freshness: currentFreshness(),
    })) return;
    return runMutation(command(`${API_ROOT}/finance/allocations`, body), (payload) => {
      assertDecisionInvalidation(payload, precondition);
      state.recentFinance = {
        kind: "allocation",
        id: safeText(payload?.allocation?.id, 180, "شناسه تخصیص بازگشتی"),
      };
      state.stale = true;
    }, "تخصیص در مرز اتمیک سرور ثبت شد؛ هر دو مانده را تازه کنید.");
  }

  function submitCloseout(form) {
    requireValidForm(form);
    const gate = requireFreshFinanceCommand("closeout");
    const precondition = expectedDecision(gate.action);
    const body = {
      closedOn: explicitBusinessDate(formValue(form, "closedOn"), "تاریخ بستن"),
      expectedDecision: precondition,
    };
    if (!reviewMaterial({
      title: "بازبینی نهایی بستن دوره",
      target: state.cycleId,
      effect: `ثبت رسید تغییرناپذیر و بستن دوره در تاریخ کسب‌وکار ${body.closedOn}`,
      evidence: "Gate کامل، Trace مالی، صفر بودن هشت مانع و snapshot هش‌شده؛ Backend همه شروط را اتمیک دوباره کنترل می‌کند",
      revision: `${precondition.stateRevision}; ${precondition.snapshotId}`,
      freshness: currentFreshness(),
    })) return;
    return runMutation(command(`${API_ROOT}/cycles/${encodeURIComponent(state.cycleId)}/closeout`, body), (payload) => {
      assertDecisionInvalidation(payload, precondition);
      state.receipt = payload?.receipt || null;
      state.stale = false;
    }, "رسید تغییرناپذیر بستن دوره از Backend/API دریافت شد.");
  }

  async function submitAttachment(form) {
    requireValidForm(form);
    requireFreshOperationalCommand();
    const file = formValue(form, "file");
    if (!(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024) {
      throw new R1G05RequestError("حجم فایل باید بین یک بایت و ده مگابایت باشد", { code: "R1_ATTACHMENT_SIZE_INVALID" });
    }
    const allowed = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    if (!allowed.has(file.type)) {
      throw new R1G05RequestError("نوع فایل پشتیبانی نمی‌شود", { code: "R1_ATTACHMENT_TYPE_INVALID" });
    }
    const eventId = safeText(formValue(form, "eventId"), 180, "شناسه رویداد");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const contentSha256 = await sha256Hex(bytes);
    const transportFileName = attachmentTransportFileName(file.type, contentSha256);
    if (!reviewMaterial({
      title: "بازبینی پیوست شاهد",
      target: eventId,
      effect: `ثبت ${file.type} با اندازه ${file.size} بایت؛ نام محلی ارسال نمی‌شود`,
      evidence: `SHA-256 ${contentSha256}`,
      revision: state.event?.revision || state.operational?.summary?.currentEvent?.revision || "ناموجود",
      freshness: currentFreshness(),
    })) return;
    revokePreview();
    state.attachment = null;
    state.attachmentIntegrity = null;
    const upload = command(`${API_ROOT}/events/${encodeURIComponent(eventId)}/attachments`, undefined, {
      rawBody: bytes,
      headers: { "Content-Type": file.type, "X-File-Name": transportFileName },
    });
    return runMutation(upload, (payload) => {
      revokePreview();
      state.attachment = payload?.attachment || null;
      state.attachmentIntegrity = null;
      state.stale = true;
    }, "پیوست ثبت شد؛ پیش از نمایش بایت، داده دوره را تازه کنید.");
  }

  async function onSubmit(event) {
    const form = event.target.closest("form[data-form]");
    if (!form) return;
    event.preventDefault();
    try {
      const kind = form.dataset.form;
      if (kind === "cycle-select") return await loadCycle(formValue(form, "cycleId"));
      if (kind === "event-create") return await submitEventCreate(form);
      if (kind === "event-correct") return await submitEventCorrection(form);
      if (kind === "attachment-load") return await loadAttachment(formValue(form, "attachmentId"));
      if (kind === "attachment-upload") return await submitAttachment(form);
      if (kind === "obligation-create") return await submitObligation(form);
      if (kind === "bank-fact-create") return await submitBankFact(form);
      if (kind === "allocation-create") return await submitAllocation(form);
      if (kind === "closeout-create") return await submitCloseout(form);
    } catch (error) {
      showError(error, null);
    }
  }

  async function onClick(event) {
    const trigger = event.target.closest("[data-action]");
    if (!trigger) return;
    const action = trigger.dataset.action;
    if (action === "refresh-cycle" || action === "reload-event") return loadCycle();
    if (action === "retry-last") {
      const retry = state.retryAction;
      if (retry) return retry();
      return state.cycleId ? loadCycle() : start();
    }
    if (action === "verify-attachment") return verifyAttachment(trigger.dataset.attachmentId);
    if (action === "load-evidence-attachment") return loadAttachment(trigger.dataset.attachmentId);
  }

  async function onVisibilityChange() {
    if (document.visibilityState !== "visible" || !state.role || busy) return;
    try {
      if (state.cycleId) await loadCycle(state.cycleId);
      else await confirmAuthority();
    } catch (error) {
      showError(error, start);
    }
  }

  root.addEventListener("submit", onSubmit);
  root.addEventListener("click", onClick);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    state,
    start,
    loadCycle,
    loadAttachment,
    verifyAttachment,
    destroy() {
      requestGeneration += 1;
      revokePreview();
      root.removeEventListener("submit", onSubmit);
      root.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}

function safeIdentity(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 180;
}

function normalizedMediaType(value) {
  return String(value || "").split(";", 1)[0].trim().toLowerCase();
}

if (typeof document !== "undefined") {
  const root = document.querySelector("#r1-g05-app");
  if (root) createR1G05Controller({ root }).start();
}
