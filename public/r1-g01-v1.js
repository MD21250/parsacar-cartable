import {
  R1_G05_ROLES,
  deriveSpineView,
} from "./r1-g05-view-model.js";

const ROLE_URL = "/api/r1/g05/role";
const VEHICLE_ASSET_URL = "/api/r1/g01/vehicle-assets";
const DOSSIER_SCHEMA_VERSION = "r1-g01-lifetime-dossier-v1";
const FINANCE_ROLES = new Set([R1_G05_ROLES.MANAGEMENT, R1_G05_ROLES.FINANCE]);
const ENABLED_ROLES = new Set([...FINANCE_ROLES, R1_G05_ROLES.OPERATIONS]);
const DENIAL_CODES = new Set(["R1_CAPABILITY_FORBIDDEN", "R1_RESOURCE_UNAVAILABLE", "R1_AUTHENTICATION_REQUIRED"]);
const VEHICLE_KEYS = new Set(["id", "name", "fullVin"]);
const CYCLE_STATUSES = new Set(["فعال", "بسته"]);
const CYCLE_KEYS = new Set([
  "id", "number", "openedOn", "closedOn", "status",
  "operationalSummaryUrl", "financialSpineUrl", "closeoutReceiptUrl",
]);
const TRACE_SOURCE_FIELDS = Object.freeze([
  ["economic", "economicSourceIdentity"],
  ["event", "eventId"],
  ["task", "taskId"],
  ["obligation", "obligationId"],
  ["bank", "bankFactId"],
  ["allocation", "allocationId"],
  ["inventory-movement", "inventoryMovementId"],
  ["evidence", "evidenceAttachmentId"],
  ["sale", "saleId"],
]);

const HTML_ESCAPE = Object.freeze({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;",
});

export class R1G01RequestError extends Error {
  constructor(code, { status = 0 } = {}) {
    super(code);
    this.name = "R1G01RequestError";
    this.code = code;
    this.status = status;
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => HTML_ESCAPE[character]);
}

function attr(value) {
  return escapeHtml(value);
}

function hasText(value, maxLength = 240) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function requiredText(value, field, maxLength = 240) {
  const text = String(value ?? "").trim();
  if (!text || text.length > maxLength) throw new R1G01RequestError(`R1_G01_${field}_INVALID`);
  return text;
}

function explicitDate(value, field = "DATE") {
  const text = requiredText(value, field, 40);
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!dateOnly) throw new R1G01RequestError(`R1_G01_${field}_INVALID`);
  const date = new Date(`${text}T00:00:00Z`);
  if (!Number.isFinite(date.valueOf()) || date.getUTCFullYear() !== Number(dateOnly[1])
    || date.getUTCMonth() + 1 !== Number(dateOnly[2])
    || date.getUTCDate() !== Number(dateOnly[3])) {
    throw new R1G01RequestError(`R1_G01_${field}_INVALID`);
  }
  return text;
}

function fullVin(value) {
  const vin = requiredText(value, "VIN", 17).toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) throw new R1G01RequestError("R1_G01_VIN_INVALID");
  return vin;
}

function ensureOnlyKeys(value, allowed, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new R1G01RequestError(code);
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new R1G01RequestError(code);
}

function expectedCycleUrls(cycleId) {
  const encoded = encodeURIComponent(cycleId);
  return Object.freeze({
    operationalSummaryUrl: `/api/r1/g05/cycles/${encoded}/operational-summary`,
    financialSpineUrl: `/api/r1/g05/cycles/${encoded}/financial-spine`,
    closeoutReceiptUrl: `/api/r1/g05/cycles/${encoded}/closeout-receipt`,
  });
}

export function normalizeDossierEnvelope(payload, { financeAllowed = false } = {}) {
  if (!payload || payload.schemaVersion !== DOSSIER_SCHEMA_VERSION) {
    throw new R1G01RequestError("R1_G01_DOSSIER_SCHEMA_INVALID");
  }
  ensureOnlyKeys(payload.vehicle, VEHICLE_KEYS, "R1_G01_DOSSIER_VEHICLE_INVALID");
  const vehicle = Object.freeze({
    id: requiredText(payload.vehicle.id, "VEHICLE_ID", 180),
    name: requiredText(payload.vehicle.name, "VEHICLE_NAME", 160),
    fullVin: fullVin(payload.vehicle.fullVin),
  });
  if (!Array.isArray(payload.cycles) || payload.cycles.length === 0) {
    throw new R1G01RequestError("R1_G01_DOSSIER_CYCLES_INVALID");
  }
  const identities = new Set();
  const cycles = payload.cycles.map((entry, index) => {
    ensureOnlyKeys(entry, CYCLE_KEYS, "R1_G01_DOSSIER_CYCLE_INVALID");
    const id = requiredText(entry.id, "CYCLE_ID", 180);
    if (identities.has(id) || !Number.isSafeInteger(entry.number) || entry.number !== index + 1) {
      throw new R1G01RequestError("R1_G01_DOSSIER_SEQUENCE_INVALID");
    }
    identities.add(id);
    const openedOn = explicitDate(entry.openedOn, "OPENED_ON");
    const closedOn = entry.closedOn == null ? null : explicitDate(entry.closedOn, "CLOSED_ON");
    if (closedOn && Date.parse(closedOn) < Date.parse(openedOn)) {
      throw new R1G01RequestError("R1_G01_DOSSIER_TEMPORAL_INVALID");
    }
    const urls = expectedCycleUrls(id);
    for (const [key, expected] of Object.entries(urls)) {
      if (entry[key] !== expected) throw new R1G01RequestError("R1_G01_DOSSIER_URL_INVALID");
    }
    const status = requiredText(entry.status, "CYCLE_STATUS", 80);
    if (!CYCLE_STATUSES.has(status) || (status === "بسته") !== Boolean(closedOn)) {
      throw new R1G01RequestError("R1_G01_DOSSIER_STATUS_INVALID");
    }
    const common = {
      id,
      number: entry.number,
      openedOn,
      closedOn,
      status,
      operationalSummaryUrl: urls.operationalSummaryUrl,
    };
    return Object.freeze(financeAllowed ? { ...common, financialSpineUrl: urls.financialSpineUrl,
      closeoutReceiptUrl: urls.closeoutReceiptUrl } : common);
  });
  for (let index = 0; index < cycles.length - 1; index += 1) {
    const prior = cycles[index];
    const next = cycles[index + 1];
    if (prior.status !== "بسته" || !prior.closedOn || next.openedOn <= prior.closedOn) {
      throw new R1G01RequestError("R1_G01_DOSSIER_TEMPORAL_INVALID");
    }
  }
  return Object.freeze({ schemaVersion: DOSSIER_SCHEMA_VERSION, vehicle, cycles: Object.freeze(cycles) });
}

function receiptFromPayload(payload) {
  if (payload == null) return null;
  const receipt = payload.receipt;
  if (!receipt || typeof receipt !== "object") throw new R1G01RequestError("R1_G01_CLOSEOUT_RECEIPT_INVALID");
  return receipt;
}

function sourceIdentity(type, value) {
  return `${type}:${String(value)}`;
}

function traceSourceIds(trace, receipt) {
  const result = [];
  const seen = new Set();
  const append = (type, value) => {
    if (value == null || value === "") return;
    const identity = sourceIdentity(type, value);
    if (!seen.has(identity)) {
      seen.add(identity);
      result.push(identity);
    }
  };
  for (const row of trace) {
    for (const [type, field] of TRACE_SOURCE_FIELDS) append(type, row?.[field]);
  }
  append("closeout", receipt?.id);
  return Object.freeze(result);
}

function validateTraceSources(trace) {
  for (const row of trace) {
    if (!Number.isSafeInteger(row?.taskId) || row.taskId <= 0) {
      throw new R1G01RequestError("R1_G01_TRACE_TASK_INVALID");
    }
    if (row?.economicRole === "sale_revenue") {
      if (!hasText(row.saleId, 180)) throw new R1G01RequestError("R1_G01_TRACE_SALE_INVALID");
    } else if (row?.saleId != null) {
      throw new R1G01RequestError("R1_G01_TRACE_SALE_INVALID");
    }
  }
}

export function deriveCycleFinanceView({ vehicle, cycle, spine, receiptPayload, observedAt = null }) {
  const receipt = receiptFromPayload(receiptPayload);
  if (!spine || spine.vehicleId !== vehicle.id || spine.ownershipCycleId !== cycle.id) {
    throw new R1G01RequestError("R1_G01_FINANCIAL_SCOPE_INVALID");
  }
  if (receipt && (String(receipt.vehicleId) !== vehicle.id || String(receipt.ownershipCycleId) !== cycle.id
    || !hasText(receipt.id, 180))) {
    throw new R1G01RequestError("R1_G01_CLOSEOUT_SCOPE_INVALID");
  }
  if (receipt) {
    const receiptClosedOn = explicitDate(receipt.closedOn, "RECEIPT_CLOSED_ON");
    if (cycle.status !== "بسته" || !cycle.closedOn || receiptClosedOn !== cycle.closedOn) {
      throw new R1G01RequestError("R1_G01_CLOSEOUT_SCOPE_INVALID");
    }
  } else if (cycle.status !== "فعال" || cycle.closedOn != null) {
    throw new R1G01RequestError("R1_G01_CLOSEOUT_SCOPE_INVALID");
  }
  const trace = Array.isArray(spine.trace) ? spine.trace : [];
  validateTraceSources(trace);
  const spineView = deriveSpineView(spine, observedAt, receipt);
  const sources = traceSourceIds(trace, receipt);
  return Object.freeze({
    cycleId: cycle.id,
    spine,
    spineView,
    receipt,
    directResultRial: spineView.profitReady ? spineView.totals.vehicleProfitRial : null,
    sourceIds: sources,
    closeoutState: receipt ? "بسته‌شده با رسید تغییرناپذیر"
      : cycle.closedOn ? "ناموجود — رسید بستن در دسترس نیست" : "باز",
  });
}

export function assertDisjointCycleSources(financeViews) {
  const ownerBySource = new Map();
  for (const view of financeViews) {
    for (const source of view.sourceIds) {
      const existing = ownerBySource.get(source);
      if (existing && existing !== view.cycleId) {
        throw new R1G01RequestError("R1_G01_CROSS_CYCLE_SOURCE_LEAKAGE");
      }
      ownerBySource.set(source, view.cycleId);
    }
  }
  return true;
}

function validateOperationalSummary(payload, vehicle, cycle) {
  const summary = payload?.summary;
  if (payload?.schemaVersion !== "r1-g05-operational-summary-v1" || !summary
    || String(summary.vehicleId) !== vehicle.id || String(summary.ownershipCycleId) !== cycle.id
    || String(summary.cycleStatus) !== cycle.status) {
    throw new R1G01RequestError("R1_G01_OPERATIONAL_SCOPE_INVALID");
  }
  return payload;
}

function machine(value, label = "شناسه") {
  return `<bdi class="r1g05-machine" dir="ltr" aria-label="${attr(label)}">${escapeHtml(value)}</bdi>`;
}

function formatInteger(value) {
  if (!Number.isSafeInteger(value)) return "ناموجود";
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(value);
}

function money(value) {
  return `<bdi class="r1g05-money" dir="ltr">${formatInteger(value)} ریال</bdi>`;
}

function stateTag(kind, text) {
  return `<span class="r1g05-state r1g05-state--${attr(kind)}">${escapeHtml(text)}</span>`;
}

function unavailable(text = "ناموجود — داده ناقص") {
  return `<span class="r1g05-unavailable" role="status">${escapeHtml(text)}</span>`;
}

function panel(id, title, body, badge = "") {
  return `<section id="${attr(id)}" class="r1g05-panel" aria-labelledby="${attr(id)}-title">
    <div class="r1g05-panel__head"><div><p class="r1g05-component-id">${machine(id, "شناسه مؤلفه")}</p>
      <h2 id="${attr(id)}-title">${escapeHtml(title)}</h2></div>${badge}</div>${body}</section>`;
}

function dataItem(label, value, { machineValue = false } = {}) {
  return `<div class="r1g05-data-item"><dt>${escapeHtml(label)}</dt><dd>${machineValue ? machine(value, label) : escapeHtml(value)}</dd></div>`;
}

function roleLabel(role) {
  if (role === R1_G05_ROLES.MANAGEMENT) return "مدیریت";
  if (role === R1_G05_ROLES.FINANCE) return "مالی";
  if (role === R1_G05_ROLES.OPERATIONS) return "عملیات";
  return "نامشخص";
}

function renderHeader(model) {
  return `<header class="r1g05-header"><div class="r1g05-brand">
    <img src="/parsacar-logo.jpg" alt="پارساکار" width="52" height="52">
    <div><p class="r1g05-eyebrow">پرونده و چرخه مالکیت</p><h1>پرونده عمر خودرو و دوره‌های مالکیت</h1></div>
  </div><div class="r1g05-session">${stateTag("role", `نقش ${roleLabel(model.role)}`)}
    <span>Subject ${machine(model.subjectId || "—", "شناسه Subject")}</span><a href="/">میز کار اصلی</a></div></header>`;
}

function renderAcquisitionForm(model) {
  if (model.role !== R1_G05_ROLES.MANAGEMENT) return "";
  return panel("G01-A-ACQUIRE-001", "ثبت خرید یا خرید مجدد با VIN ثابت", `<form class="r1g05-form" data-form="vehicle-acquire" novalidate>
    <label>VIN کامل ۱۷ کاراکتری <input name="fullVin" dir="ltr" minlength="17" maxlength="17" required></label>
    <label>نام نمایشی خودرو <input name="name" maxlength="160" required></label>
    <label>تاریخ صریح شروع دوره <input name="openedOn" type="date" required></label>
    <button class="r1g05-button" type="submit">بازبینی و ثبت دارایی / دوره بعدی</button>
  </form><p class="r1g05-help">VIN موجود، دارایی دوم نمی‌سازد؛ Backend فقط پس از بسته‌بودن دوره قبلی دوره بعدی را ایجاد می‌کند.</p>`);
}

function renderDossierLookup(model) {
  return `<form class="r1g05-cycle-selector" data-form="dossier-load" novalidate>
    <label for="r1g01-vehicle-id">شناسه دقیق Vehicle Asset</label><div class="r1g05-inline-form">
      <input id="r1g01-vehicle-id" name="vehicleId" dir="ltr" maxlength="180" value="${attr(model.vehicleId || "")}" required>
      <button class="r1g05-button" type="submit">نمایش پرونده عمر خودرو</button>
    </div><p class="r1g05-help">پرونده با شناسه پایدار خودرو خوانده می‌شود؛ VIN و پلاک مسیر ناوبری نیستند.</p>
  </form>`;
}

function financeForCycle(model, cycleId) {
  return model.financeViews?.find((entry) => entry.cycleId === cycleId) || null;
}

function renderSourceList(view) {
  if (!view?.sourceIds?.length) return unavailable("شناسه‌های منبع این دوره کامل نیست");
  return `<details><summary>شناسه‌های منبع همین دوره</summary><ul class="r1g05-evidence-list">
    ${view.sourceIds.map((identity) => `<li>${machine(identity, "شناسه منبع چرخه")}</li>`).join("")}</ul></details>`;
}

function renderDossierRows(model) {
  const financial = FINANCE_ROLES.has(model.role);
  return model.dossier.cycles.map((cycle) => {
    const view = financial ? financeForCycle(model, cycle.id) : null;
    const result = financial
      ? (view?.directResultRial == null ? unavailable() : `${money(view.directResultRial)}${renderSourceList(view)}`)
      : "";
    const close = financial ? (view ? escapeHtml(view.closeoutState) : unavailable()) : "";
    return `<tr data-cycle-row="${attr(cycle.id)}">
      <td data-label="ترتیب دوره">${formatInteger(cycle.number)}</td>
      <td data-label="شناسه دوره">${machine(cycle.id, "شناسه دوره مالکیت")}</td>
      <td data-label="وضعیت دوره">${escapeHtml(cycle.status)}</td>
      <td data-label="شروع">${machine(cycle.openedOn, "تاریخ شروع دوره")}</td>
      <td data-label="بستن">${cycle.closedOn ? machine(cycle.closedOn, "تاریخ بستن دوره") : "باز"}</td>
      ${financial ? `<td data-label="نتیجه مستقیم">${result}</td><td data-label="وضعیت بستن">${close}</td>` : ""}
      <td data-label="اقدام"><button type="button" class="r1g05-button r1g05-button--secondary" data-action="open-cycle" data-cycle-id="${attr(cycle.id)}">${financial ? "بازکردن ردگیری همین دوره" : "بازکردن کارهای مجاز دوره"}</button></td>
    </tr>`;
  }).join("");
}

function renderDossier(model) {
  if (!model.dossier) return "";
  const financial = FINANCE_ROLES.has(model.role);
  const table = `<section id="DOS-T-CYCLES-001" aria-labelledby="DOS-T-CYCLES-001-title">
    <h3 id="DOS-T-CYCLES-001-title">دوره‌های متوالی همین خودرو</h3><div class="r1g05-table-wrap"><table>
      <thead><tr><th>ترتیب</th><th>شناسه دوره</th><th>وضعیت</th><th>شروع</th><th>بستن</th>${financial ? "<th>نتیجه مستقیم</th><th>وضعیت بستن</th>" : ""}<th>اقدام</th></tr></thead>
      <tbody>${renderDossierRows(model)}</tbody></table></div>
      <p class="r1g05-help">${financial
        ? "هر نتیجه فقط از زنجیره همان ownership_cycle_id مشتق می‌شود؛ جمع عمر خودرو در این صفحه ساخته نمی‌شود."
        : "هر ردیف فقط وضعیت و کار مجاز همان ownership_cycle_id را نشان می‌دهد."}</p>
    </section>`;
  const body = `<dl class="r1g05-data-grid">${dataItem("شناسه خودرو", model.dossier.vehicle.id, { machineValue: true })}
    ${dataItem("VIN کامل", model.dossier.vehicle.fullVin, { machineValue: true })}${dataItem("خودرو", model.dossier.vehicle.name)}</dl>${table}`;
  const dossier = panel("PG-DOS-001", "پرونده عمر خودرو", body, stateTag("success", "یک Vehicle Asset"));
  if (model.role === R1_G05_ROLES.MANAGEMENT) return panel("MGT-T-CYCLE-001", "دوره‌های مجاز برای تصمیم مدیریت", dossier);
  if (model.role === R1_G05_ROLES.OPERATIONS) return panel("OPS-T-CYCLE-001", "دوره‌های مجاز عملیات", dossier);
  return dossier;
}

function renderCycleCore(model) {
  if (!model.selectedCycleId) return "";
  const cycle = model.dossier?.cycles.find((entry) => entry.id === model.selectedCycleId);
  if (!cycle || !model.operational?.summary) return "";
  const summary = model.operational.summary;
  const event = summary.currentEvent;
  const body = `<dl class="r1g05-data-grid">${dataItem("شناسه خودرو", model.dossier.vehicle.id, { machineValue: true })}
    ${dataItem("شناسه دوره", cycle.id, { machineValue: true })}${dataItem("شماره دوره", String(cycle.number))}
    ${dataItem("وضعیت دوره", cycle.status)}${dataItem("شروع", cycle.openedOn, { machineValue: true })}
    ${dataItem("بستن", cycle.closedOn || "باز", { machineValue: Boolean(cycle.closedOn) })}</dl>
    ${event ? `<article class="r1g05-row-card"><div><strong>${escapeHtml(event.title)}</strong><p>${machine(event.id, "شناسه رویداد جاری")}</p></div>${stateTag("info", event.status)}</article>`
      : `<p class="r1g05-unavailable">در دامنه مجاز، رویداد جاری نمایش‌پذیر نیست.</p>`}`;
  return panel("PG-CYC-001", `دوره مالکیت ${formatInteger(cycle.number)}`, body, stateTag("closed", cycle.status));
}

function renderSelectedFinancialTrace(model) {
  if (!FINANCE_ROLES.has(model.role) || !model.selectedCycleId) return "";
  const view = financeForCycle(model, model.selectedCycleId);
  if (!view) return panel("PG-FTRACE-001", "ردگیری مالی همین دوره", unavailable());
  const totals = view.spineView.totals;
  const cost = view.directResultRial == null ? unavailable("فرمول یا Trace همین دوره کامل نیست") : `<div class="r1g05-table-wrap"><table>
    <thead><tr><th>ورودی همین دوره</th><th>مبلغ</th></tr></thead><tbody>
      <tr><td data-label="ورودی">فروش مؤثر</td><td data-label="مبلغ">${money(totals.effectiveSaleRevenueRial)}</td></tr>
      <tr><td data-label="ورودی">خرید / خرید مجدد</td><td data-label="مبلغ">${money(totals.acquisitionCostRial)}</td></tr>
      <tr><td data-label="ورودی">قطعه نصب‌شده</td><td data-label="مبلغ">${money(totals.directCostRial)}</td></tr>
      <tr><td data-label="ورودی">نتیجه مستقیم</td><td data-label="مبلغ">${money(view.directResultRial)}</td></tr>
    </tbody></table></div><p class="r1g05-formula">نتیجه دوره = فروش مؤثر − خرید / خرید مجدد − قطعه نصب‌شده</p>`;
  const body = `${panel("FTR-T-COST-001", "اقتصاد مستقل دوره", cost)}
    ${panel("FTR-D-EVID-001", "شناسه‌های منبع همین دوره", renderSourceList(view))}`;
  const trace = panel("PG-FTRACE-001", "ردگیری مالی همین دوره", body,
    stateTag(view.directResultRial == null ? "partial" : "success", view.directResultRial == null ? "ناموجود" : "قابل ردگیری"));
  if (model.role !== R1_G05_ROLES.MANAGEMENT) return trace;
  const closeBody = view.receipt ? `<dl class="r1g05-data-grid">${dataItem("شناسه رسید", view.receipt.id, { machineValue: true })}
    ${dataItem("شناسه دوره", view.cycleId, { machineValue: true })}${dataItem("وضعیت", view.closeoutState)}</dl>` : unavailable(view.closeoutState);
  return `${trace}${panel("PG-CLOSE-001", "وضعیت بستن مستقل دوره", closeBody, stateTag(view.receipt ? "closed" : "partial", view.receipt ? "بسته‌شده" : "ناموجود"))}`;
}

function renderNotice(model) {
  if (!model.notice) return "";
  return `<div class="r1g05-notice r1g05-notice--${model.notice.kind === "success" ? "success" : "info"}" role="status">${escapeHtml(model.notice.text)}</div>`;
}

function renderLoading(text) {
  return `<div class="r1g05-loading" role="status"><span class="r1g05-spinner" aria-hidden="true"></span><span>${escapeHtml(text)}</span></div>`;
}

function renderForbidden() {
  return `<main class="r1g05-safe-page" id="r1g01-main" tabindex="-1"><section id="PG-FORBID-001" class="r1g05-forbidden">
    <h1>دسترسی به این بخش مجاز نیست</h1><p>حساب جاری امکان مشاهده این ناحیه را ندارد.</p>
    <p>این درخواست بدون نمایش جزئیات داخلی ثبت و رد شده است.</p><a class="r1g05-button" href="/">بازگشت به میز کار مجاز</a></section></main>`;
}

function renderError() {
  return `<main class="r1g05-safe-page" id="r1g01-main" tabindex="-1"><section class="r1g05-error" role="alert">
    <h1>داده پرونده قابل تأیید نیست</h1><p>اطلاعات دوره‌ها پاک شد. دریافت تازه لازم است.</p>
    <p>برای دریافت نسخه تازه پرونده دوباره تلاش کنید.</p><button class="r1g05-button" type="button" data-action="retry-last">تلاش دوباره</button></section></main>`;
}

export function renderR1G01App(model) {
  if (model.phase === "forbidden") return renderForbidden();
  if (model.phase === "error") return renderError();
  if (!ENABLED_ROLES.has(model.role)) {
    return `<main class="r1g05-safe-page" id="r1g01-main" tabindex="-1">${renderLoading("در حال دریافت نقش و دامنه مجاز از سرور…")}</main>`;
  }
  const busy = model.phase === "loading-dossier" || model.phase === "loading-cycle" || model.phase === "submitting";
  return `<a class="r1g05-skip" href="#r1g01-critical">پرش به پرونده خودرو</a>${renderHeader(model)}
    <main id="r1g01-main" class="r1g05-main" tabindex="-1">${renderNotice(model)}
      <section class="r1g05-workspace" aria-labelledby="r1g01-title"><div class="r1g05-workspace__intro">
        <div><p class="r1g05-component-id">${machine("G01-PG-001", "شناسه صفحه")}</p><h2 id="r1g01-title">یک خودرو، دو دوره مستقل</h2></div>
        <p>${FINANCE_ROLES.has(model.role)
          ? "پرونده عمر فقط دوره‌ها را کنار هم نشان می‌دهد؛ نتیجه و منابع هر دوره جدا می‌ماند."
          : "پرونده عمر فقط دوره‌های مجاز و کارهای همان دوره را کنار هم نشان می‌دهد."}</p></div>
        ${renderDossierLookup(model)}<div id="r1g01-critical" class="r1g05-layout r1g05-layout--single"><div class="r1g05-layout__main">
          ${renderAcquisitionForm(model)}${busy ? renderLoading(model.phase === "loading-cycle" ? "در حال دریافت دوره مجاز…" : "در حال دریافت پرونده و ردگیری‌های مستقل…") : ""}
          ${renderDossier(model)}${renderCycleCore(model)}${renderSelectedFinancialTrace(model)}
        </div></div></section></main>`;
}

async function responseError(response) {
  let code = `HTTP_${response.status}`;
  try {
    const payload = await response.json();
    if (hasText(payload?.error?.code, 120)) code = payload.error.code;
  } catch {}
  return new R1G01RequestError(code, { status: response.status });
}

export async function requestR1G01Json(path, options = {}) {
  const { method = "GET", body, idempotencyKey, allowNotFound = false, fetchImpl = fetch, timeoutMs = 30_000 } = options;
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin", cache: "no-store", signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new R1G01RequestError("R1_G01_REQUEST_TIMEOUT");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  if (allowNotFound && response.status === 404) return null;
  if (!response.ok) throw await responseError(response);
  return response.status === 204 ? null : response.json();
}

function initialState() {
  return {
    phase: "loading-role",
    role: null,
    subjectId: null,
    membershipId: null,
    organizationId: null,
    vehicleId: null,
    dossier: null,
    financeViews: [],
    selectedCycleId: null,
    operational: null,
    notice: null,
    retryAction: null,
  };
}

function validateAuthority(payload) {
  if (!payload || !ENABLED_ROLES.has(payload.role) || !hasText(payload.subjectId, 180)
    || !hasText(payload.membershipId, 180) || !hasText(payload.organizationId, 180)) {
    throw new R1G01RequestError("R1_CAPABILITY_FORBIDDEN", { status: 403 });
  }
  return payload;
}

function acquisitionPayload(input) {
  return Object.freeze({
    fullVin: fullVin(input.fullVin),
    name: requiredText(input.name, "VEHICLE_NAME", 160),
    openedOn: explicitDate(input.openedOn, "OPENED_ON"),
  });
}

function validateAcquisitionResult(payload, requestBody) {
  const vehicle = payload?.vehicle;
  const cycle = payload?.cycle;
  if (!vehicle || !cycle || !hasText(vehicle.id, 180) || vehicle.fullVin !== requestBody.fullVin
    || !hasText(vehicle.name, 160) || !hasText(cycle.id, 180) || !Number.isSafeInteger(cycle.number)
    || cycle.number < 1 || !hasText(cycle.status, 80) || !hasText(cycle.openedOn, 40)
    || ![true, false].includes(payload.reacquiredExistingAsset)
    || ![true, false].includes(payload.idempotentReplay)) {
    throw new R1G01RequestError("R1_G01_ACQUISITION_RESULT_INVALID");
  }
  return payload;
}

export function createR1G01Controller({
  root,
  fetchImpl = fetch,
  now = () => new Date().toISOString(),
  randomUUID = crypto.randomUUID.bind(crypto),
  confirmImpl = (message) => globalThis.confirm?.(message) === true,
} = {}) {
  if (!root) throw new TypeError("root is required");
  const state = initialState();
  let generation = 0;

  function clearSelected() {
    state.selectedCycleId = null;
    state.operational = null;
  }

  function clearProtected() {
    state.vehicleId = null;
    state.dossier = null;
    state.financeViews = [];
    clearSelected();
  }

  function clearAuthority() {
    clearProtected();
    state.role = null;
    state.subjectId = null;
    state.membershipId = null;
    state.organizationId = null;
  }

  function render({ focus = false } = {}) {
    root.innerHTML = renderR1G01App(state);
    root.setAttribute("aria-busy", String(["loading-role", "loading-dossier", "loading-cycle", "submitting"].includes(state.phase)));
    if (focus) root.querySelector?.("#r1g01-main")?.focus?.({ preventScroll: true });
  }

  function denial(error) {
    return error instanceof R1G01RequestError
      && (error.status === 401 || error.status === 403 || error.status === 404 || DENIAL_CODES.has(error.code));
  }

  function showError(error, retryAction = null) {
    generation += 1;
    clearProtected();
    state.retryAction = retryAction;
    state.notice = null;
    if (denial(error)) {
      clearAuthority();
      state.phase = "forbidden";
    } else {
      state.phase = "error";
    }
    render({ focus: true });
  }

  async function readAuthority() {
    return validateAuthority(await requestR1G01Json(ROLE_URL, { fetchImpl }));
  }

  async function confirmAuthority() {
    const current = await readAuthority();
    if (current.role !== state.role || String(current.subjectId) !== state.subjectId
      || String(current.membershipId) !== state.membershipId || String(current.organizationId) !== state.organizationId) {
      throw new R1G01RequestError("R1_CAPABILITY_FORBIDDEN", { status: 403 });
    }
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

  async function loadFinanceViews(dossier) {
    if (!FINANCE_ROLES.has(state.role)) return [];
    const views = await Promise.all(dossier.cycles.map(async (cycle) => {
      const [spine, receiptPayload] = await Promise.all([
        requestR1G01Json(cycle.financialSpineUrl, { fetchImpl }),
        requestR1G01Json(cycle.closeoutReceiptUrl, { fetchImpl, allowNotFound: true }),
      ]);
      return deriveCycleFinanceView({ vehicle: dossier.vehicle, cycle, spine, receiptPayload, observedAt: now() });
    }));
    assertDisjointCycleSources(views);
    return views;
  }

  async function readDossierBundle(vehicleId) {
    const payload = await requestR1G01Json(`/api/r1/g01/vehicles/${encodeURIComponent(vehicleId)}/dossier`, { fetchImpl });
    const dossier = normalizeDossierEnvelope(payload, { financeAllowed: FINANCE_ROLES.has(state.role) });
    if (dossier.vehicle.id !== vehicleId) throw new R1G01RequestError("R1_G01_DOSSIER_SCOPE_INVALID");
    const financeViews = await loadFinanceViews(dossier);
    return Object.freeze({ dossier, financeViews });
  }

  async function loadDossier(vehicleId) {
    const id = requiredText(vehicleId, "VEHICLE_ID", 180);
    const requestId = ++generation;
    clearProtected();
    state.vehicleId = id;
    state.phase = "loading-dossier";
    state.notice = null;
    state.retryAction = null;
    render();
    try {
      await confirmAuthority();
      const { dossier, financeViews } = await readDossierBundle(id);
      if (requestId !== generation) return;
      state.dossier = dossier;
      state.financeViews = financeViews;
      state.phase = "ready";
      state.notice = { kind: "success", text: "پرونده عمر و دوره‌های مجاز بدون ادغام اقتصاد دریافت شد." };
      state.retryAction = () => loadDossier(id);
      render({ focus: true });
    } catch (error) {
      if (requestId !== generation) return;
      showError(error, () => loadDossier(id));
    }
  }

  async function openCycle(cycleId) {
    const requestedCycleId = requiredText(cycleId, "CYCLE_ID", 180);
    if (!state.dossier?.cycles.some((entry) => entry.id === requestedCycleId)) {
      throw new R1G01RequestError("R1_G01_CYCLE_NOT_IN_DOSSIER");
    }
    const vehicleId = requiredText(state.vehicleId, "VEHICLE_ID", 180);
    const operationalUrl = expectedCycleUrls(requestedCycleId).operationalSummaryUrl;
    const requestId = ++generation;
    clearProtected();
    state.vehicleId = vehicleId;
    state.phase = "loading-cycle";
    state.notice = null;
    state.retryAction = null;
    render();
    try {
      await confirmAuthority();
      const [{ dossier, financeViews }, operationalPayload] = await Promise.all([
        readDossierBundle(vehicleId),
        requestR1G01Json(operationalUrl, { fetchImpl }),
      ]);
      const cycle = dossier.cycles.find((entry) => entry.id === requestedCycleId);
      if (!cycle) throw new R1G01RequestError("R1_G01_CYCLE_NOT_IN_DOSSIER");
      const operational = validateOperationalSummary(operationalPayload, dossier.vehicle, cycle);
      if (requestId !== generation) return;
      state.dossier = dossier;
      state.financeViews = financeViews;
      state.selectedCycleId = cycle.id;
      state.operational = operational;
      state.phase = "ready";
      state.notice = { kind: "success", text: `دوره ${cycle.number} با منابع مستقل خودش باز شد.` };
      state.retryAction = () => openCycle(cycle.id);
      render({ focus: true });
    } catch (error) {
      if (requestId !== generation) return;
      showError(error, () => loadDossier(vehicleId));
    }
  }

  async function acquireVehicle(input) {
    if (state.role !== R1_G05_ROLES.MANAGEMENT) {
      throw new R1G01RequestError("R1_CAPABILITY_FORBIDDEN", { status: 403 });
    }
    const body = acquisitionPayload(input);
    const approved = confirmImpl(`هدف canonical: VIN ${body.fullVin}\nاثر: ایجاد دارایی فقط اگر VIN تازه باشد؛ در غیر این صورت ایجاد دوره بعدی فقط پس از بسته‌بودن دوره قبلی\nتاریخ شروع: ${body.openedOn}\nانصراف هیچ تغییری ایجاد نمی‌کند.`);
    if (!approved) return null;
    state.phase = "submitting";
    state.notice = null;
    render();
    try {
      await confirmAuthority();
      const result = validateAcquisitionResult(await requestR1G01Json(VEHICLE_ASSET_URL, {
        method: "POST",
        body,
        idempotencyKey: `r1-g01-ui-${randomUUID()}`,
        fetchImpl,
      }), body);
      await loadDossier(result.vehicle.id);
      if (state.phase === "ready") {
        state.notice = { kind: "success", text: result.reacquiredExistingAsset
          ? `همان Vehicle Asset حفظ شد و دوره ${result.cycle.number} ایجاد شد.`
          : "Vehicle Asset و دوره نخست ایجاد شد." };
        render({ focus: true });
      }
      return result;
    } catch (error) {
      showError(error, null);
      return null;
    }
  }

  function formValue(form, name) {
    return new FormData(form).get(name);
  }

  async function onSubmit(event) {
    const form = event.target.closest?.("form[data-form]");
    if (!form) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    try {
      if (form.dataset.form === "dossier-load") return await loadDossier(formValue(form, "vehicleId"));
      if (form.dataset.form === "vehicle-acquire") return await acquireVehicle({
        fullVin: formValue(form, "fullVin"), name: formValue(form, "name"), openedOn: formValue(form, "openedOn"),
      });
    } catch (error) {
      showError(error, null);
    }
  }

  async function onClick(event) {
    const trigger = event.target.closest?.("[data-action]");
    if (!trigger) return;
    if (trigger.dataset.action === "open-cycle") {
      try { await openCycle(trigger.dataset.cycleId); } catch (error) { showError(error, null); }
    }
    if (trigger.dataset.action === "retry-last" && state.retryAction) await state.retryAction();
  }

  root.addEventListener("submit", onSubmit);
  root.addEventListener("click", onClick);

  return Object.freeze({
    state,
    start,
    loadDossier,
    openCycle,
    acquireVehicle,
    destroy() {
      generation += 1;
      root.removeEventListener("submit", onSubmit);
      root.removeEventListener("click", onClick);
    },
  });
}

if (typeof document !== "undefined") {
  const root = document.querySelector("#r1-g01-app");
  if (root) createR1G01Controller({ root }).start();
}
