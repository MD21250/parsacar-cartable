const app = document.querySelector("#r1-g02-app");
const main = document.querySelector("#r1g02-main");
const params = new URLSearchParams(location.search);
let cycleId = (params.get("cycle") || "").trim();
const vehicleContextId = (params.get("vehicle") || "").trim();
const state = { authority: null, data: null, busy: false };

const esc = (value) => String(value ?? "").replace(/[&<>"]/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
})[character]);
const id = (value) => `<bdi class="r1g05-id" dir="ltr">${esc(value)}</bdi>`;
const number = (value) => value == null ? "نامشخص"
  : new Intl.NumberFormat("fa-IR").format(Number(value));
const money = (value) => value == null ? "نامشخص"
  : `${new Intl.NumberFormat("fa-IR").format(Number(value))} ریال`;
const faDigits = "۰۱۲۳۴۵۶۷۸۹";
const toFa = (value) => String(value).replace(/\d/g, (digit) => faDigits[Number(digit)]);
const toLatin = (value) => String(value ?? "").replace(/[۰-۹]/g, (digit) => String(faDigits.indexOf(digit)))
  .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
const persianParts = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: "Asia/Tehran", year: "numeric", month: "numeric", day: "numeric",
});

function jalaliParts(date) {
  const values = Object.fromEntries(persianParts.formatToParts(date).filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)]));
  return { year: values.year, month: values.month, day: values.day };
}

function gregorianForJalali(year, month, day) {
  const start = Date.UTC(year + 621, 1, 20, 12);
  for (let offset = 0; offset < 400; offset += 1) {
    const candidate = new Date(start + offset * 86400000);
    const parts = jalaliParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === day) return candidate;
  }
  return null;
}

function jalaliToIsoDate(value, field = "تاریخ") {
  const match = toLatin(value).trim().replace(/[-.]/g, "/").match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) throw new Error(`${field} را به شکل ۱۴۰۵/۰۶/۰۹ وارد کنید`);
  const date = gregorianForJalali(Number(match[1]), Number(match[2]), Number(match[3]));
  if (!date) throw new Error(`${field} معتبر نیست`);
  return date.toISOString().slice(0, 10);
}

function formatJalaliDate(value) {
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return "ثبت نشده";
  const parts = jalaliParts(date);
  return toFa(`${parts.year}/${String(parts.month).padStart(2, "0")}/${String(parts.day).padStart(2, "0")}`);
}

function todayJalali() {
  const parts = jalaliParts(new Date());
  return toFa(`${parts.year}/${String(parts.month).padStart(2, "0")}/${String(parts.day).padStart(2, "0")}`);
}

function dateField(name, label) {
  return `<label>${esc(label)}<span class="persian-date-control"><input name="${esc(name)}" class="persian-date-input" value="${todayJalali()}" inputmode="numeric" dir="ltr" required><button type="button" class="r1g05-button r1g05-button--secondary" data-date-picker="${esc(name)}">تقویم</button></span><small>تاریخ شمسی</small></label>`;
}

function balanceLabel(value) {
  return ({ RECONCILED: "متوازن", DRIFTED: "نیازمند بررسی", UNKNOWN: "نامشخص" })[String(value)] || "نیازمند بررسی";
}

function inventoryEffect(value) {
  const effect = Number(value);
  if (!Number.isFinite(effect)) return "نامشخص";
  if (effect > 0) return `+${number(effect)} · افزایش موجودی`;
  if (effect < 0) return `−${number(Math.abs(effect))} · کاهش موجودی`;
  return `${number(0)} · بدون تغییر موجودی`;
}

async function apiJson(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, {
      credentials: "same-origin", cache: "no-store", signal: controller.signal,
      ...options,
      headers: { "content-type": "application/json", ...(options.headers || {}) },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw requestError(response, body);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadAttachment(eventId, file, idempotencyKey) {
  const response = await fetch(`/api/r1/g05/events/${encodeURIComponent(eventId)}/attachments`, {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-file-name": file.name,
      "x-authorization-class": "financial",
      "idempotency-key": idempotencyKey,
    },
    body: file,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw requestError(response, body);
  return body;
}

function requestError(response, body) {
  const error = new Error(body?.error?.message || "پاسخ معتبر از سرور دریافت نشد");
  error.code = body?.error?.code || "R1_REQUEST_FAILED";
  error.status = response.status;
  return error;
}

function shell(content) {
  main.innerHTML = `<div class="r1g05-shell">
    <header class="r1g05-header">
      <div><p class="r1g05-eyebrow">گردش موجودی و قطعات</p><h1>دریافت، نصب و برگشت موجودی</h1>
      <p>دریافت، نصب و برگشت قطعه با منشأ و سابقه قابل پیگیری ثبت می‌شود.</p></div>
      <nav class="r1g05-actions" aria-label="پیوندهای پرونده">
        <a class="r1g05-button r1g05-button--secondary" href="/operations-v18?${new URLSearchParams({ ...(vehicleContextId ? { vehicle: vehicleContextId } : {}), ...(cycleId ? { cycle: cycleId } : {}), view: "dossier" }).toString()}">بازگشت به عملیات</a>
        ${cycleId && state.authority?.capabilities?.financeRead
          ? `<span class="r1g05-meta">اطلاعات مالی فقط در فضای مجاز مالی نمایش داده می‌شود</span>` : ""}
      </nav>
    </header><div id="r1g02-message" aria-live="polite"></div>${content}</div>`;
  app.setAttribute("aria-busy", "false");
}

function statePanel(kind, title, detail, retry = false) {
  const className = kind === "forbidden" ? "r1g05-forbidden" : "r1g05-panel";
  return `<section class="${className}" data-state="${esc(kind)}"><h2>${esc(title)}</h2>
    <p>${esc(detail || "")}</p>${retry
      ? '<button class="r1g05-button" type="button" data-action="refresh">تلاش دوباره</button>' : ""}</section>`;
}

function freshnessPanel(data) {
  if (data.freshnessState === "STALE") {
    return statePanel("stale", "سرور خوانش را قدیمی اعلام کرده است",
      "پیش از تصمیم یا ثبت، اطلاعات را تازه‌سازی کنید.", true);
  }
  if (data.coherence && data.coherence !== "COMPLETE") {
    return statePanel("partial", "خوانش همدوس نیست",
      "جمع‌ها و اقدام‌ها تا خوانش همدوس بعدی نمایش داده نمی‌شوند.", true);
  }
  return "";
}

function cycleChooser() {
  return `<section class="r1g05-panel"><h2>ابتدا خودرو و دوره مالکیت را انتخاب کنید</h2>
    <p>برای جلوگیری از خطا، انتخاب از فضای عملیات انجام می‌شود و نیازی به وارد کردن شناسه فنی نیست.</p>
    <a class="r1g05-button" href="/operations-v18">بازگشت به عملیات</a></section>`;
}

function physicalTable(data) {
  const lots = data.lots || [];
  const movements = data.movements || [];
  const lotRows = lots.map((lot, index) => `<tr>
    <td data-label="سری دریافت">سری ${number(index + 1)}</td><td data-label="قلم">${esc(lot.itemName)}</td>
    <td data-label="معادله">${number(lot.receivedQuantity)} − ${number(lot.installedQuantity)} + ${number(lot.returnedQuantity)} = <strong>${number(lot.onHandQuantity)}</strong></td>
    <td data-label="نصب خالص">${number(lot.netInstalledQuantity)}</td>
    <td data-label="تطبیق">${balanceLabel(lot.balanceState)}</td></tr>`).join("");
  const movementRows = movements.map((row, index) => `<tr>
    <td data-label="ردیف">${number(index + 1)}</td><td data-label="نوع">${esc(labelKind(row.movementKind))}</td>
    <td data-label="تعداد">${number(row.quantity)}</td><td data-label="اثر موجودی">${inventoryEffect(row.stockEffect)}</td>
    <td data-label="رکورد مرتبط">${row.parentMovementId == null ? "—" : "نصب اصلی مرتبط"}</td>
    <td data-label="مرجع منبع فیزیکی"><bdi dir="ltr">${esc(row.sourceReference || "ثبت نشده")}</bdi></td><td data-label="تاریخ">${formatJalaliDate(row.businessOccurredOn)}</td></tr>`).join("");
  return `<section class="r1g05-panel" id="FTR-T-INV-001">
    <div class="r1g05-panel__heading"><div><p class="r1g05-eyebrow">سابقه قطعات</p>
      <h2>دفتر دریافت، نصب و برگشت</h2></div>
      <button class="r1g05-button r1g05-button--secondary" data-action="refresh" type="button">تازه‌سازی</button></div>
    ${lots.length ? `<div class="r1g05-table-wrap"><table><thead><tr><th>سری دریافت</th><th>قلم</th><th>معادله</th><th>نصب خالص</th><th>تطبیق</th></tr></thead><tbody>${lotRows}</tbody></table></div>`
      : statePanel("empty", "گردشی ثبت نشده", "برای این دوره مالکیت هنوز دریافت فیزیکی ثبت نشده است.")}
    ${movements.length ? `<div class="r1g05-table-wrap"><table><thead><tr><th>ردیف</th><th>نوع</th><th>تعداد</th><th>اثر موجودی</th><th>رکورد مرتبط</th><th>مرجع منبع فیزیکی</th><th>تاریخ</th></tr></thead><tbody>${movementRows}</tbody></table></div>` : ""}
  </section>`;
}

function financialView(data) {
  const lots = data.lots || [];
  const costs = data.cycleCosts || [];
  const coherent = data.coherence === "COMPLETE";
  const summary = coherent ? `<section class="r1g05-grid r1g05-grid--metrics" id="FIN-Q-COST-001">
    <article class="r1g05-card"><span>موجودی نهایی</span><strong>${sumKnown(lots, "onHandQuantity", number)}</strong></article>
    <article class="r1g05-card"><span>نصب خالص</span><strong>${sumKnown(lots, "netInstalledQuantity", number)}</strong></article>
    <article class="r1g05-card"><span>هزینه مستقیم خالص</span><strong>${sumKnown(lots, "netDirectCostRial", money)}</strong></article>
    <article class="r1g05-card"><span>دارایی موجودی</span><strong>${sumKnown(lots, "remainingInventoryAssetRial", money)}</strong></article>
  </section>` : "";
  const costRows = costs.map((row) => `<tr><td data-label="نصب">${id(row.installMovementId)}</td>
    <td data-label="تعهد خرید">${id(row.purchaseObligationId)}</td>
    <td data-label="مبلغ کامل تعهد">${money(row.sourceObligationAmountRial)}</td>
    <td data-label="نصب خالص">${number(row.netInstalledQuantity)}</td>
    <td data-label="هزینه منتسب">${money(row.attributedCostRial)}</td>
    <td data-label="تسویه">${esc(row.sourceSettlementState)}</td></tr>`).join("");
  const blockers = data.completeness === "COMPLETE" ? ""
    : statePanel("partial", "چرخه هنوز آماده بستن نیست", (data.blockers || []).join(" · "));
  const financeForms = state.authority.capabilities.financeWrite ? renderFinanceForms(lots) : "";
  const spine = data.financialSpine;
  return `${freshnessPanel(data)}${blockers}${summary}${financeForms}${physicalTable(data)}
    <section class="r1g05-panel" id="FTR-T-COST-001"><p class="r1g05-eyebrow">FTR-T-COST-001</p>
      <h2>ردیابی بهای منتسب به نصب</h2>
      <p>مبلغ کامل تعهد خرید ثابت می‌ماند؛ فقط مقدار نصب خالص هزینه چرخه است.</p>
      ${coherent && costRows ? `<div class="r1g05-table-wrap"><table><thead><tr><th>نصب</th><th>تعهد خرید</th><th>مبلغ کامل تعهد</th><th>نصب خالص</th><th>هزینه منتسب</th><th>تسویه</th></tr></thead><tbody>${costRows}</tbody></table></div>`
        : statePanel("empty", "هزینه منتسبی وجود ندارد", "پس از قیمت‌گذاری و نصب، ردیف بهای همان نصب ساخته می‌شود.")}
    </section>
    <section class="r1g05-panel" id="CLOSE-G-GATE-001"><p class="r1g05-eyebrow">CLOSE-G-GATE-001</p><h2>دروازه بستن</h2>
      ${coherent && spine ? `<dl class="r1g05-data-list"><div><dt>وضعیت</dt><dd>${esc(spine.completenessState)}</dd></div>
        <div><dt>هزینه مستقیم</dt><dd>${money(spine.directCostRial)}</dd></div>
        <div><dt>مانده Party</dt><dd>${money(spine.partyBalanceResidualRial)}</dd></div>
        <div><dt>اثر انبار</dt><dd>${number(spine.inventoryEffectCount)}</dd></div></dl>`
        : "<p>جمع قابل اتکا از سرور دریافت نشده است.</p>"}
      <p class="r1g05-meta">as_of: ${id(data.asOf)} · مدل خوانش: ${id(data.readModelVersion)}</p></section>`;
}

function operationsView(data) {
  const capabilities = state.authority.capabilities;
  const forms = renderOperationsForms(data, capabilities);
  return `${freshnessPanel(data)}<section class="r1g05-panel"><p class="r1g05-eyebrow">اختیار فیزیکی</p>
    <h2>موجودی همین سازمان و دوره مالکیت</h2>
    <p>دسترسی از سمت سرور کنترل می‌شود و این صفحه اطلاعات مالی را دریافت نمی‌کند.</p></section>
    ${forms}${physicalTable(data)}`;
}

function renderOperationsForms(data, capabilities) {
  const lots = data.lots || [];
  const installs = data.returnableInstalls || [];
  const forms = [];
  if (capabilities.receive) forms.push(`<article class="r1g05-panel"><h2>دریافت فیزیکی</h2>
    <form class="r1g05-form" data-form="receipt"><input name="vehicleId" type="hidden" value="${esc(data.object?.vehicleId || "")}">
      <label>نام قطعه<input name="itemName" required></label><label>واحد<input name="unit" value="عدد" required></label>
      <label>تعداد<input name="quantity" type="number" min="1" step="1" required></label>
      ${dateField("occurredOn", "تاریخ دریافت")}
      <label>مرجع منبع فیزیکی<input name="sourceReference" required></label>
      <button class="r1g05-button" type="submit">بازبینی و ثبت دریافت</button></form></article>`);
  if (capabilities.install) forms.push(`<article class="r1g05-panel"><h2>نصب روی دوره مالکیت</h2>
    <form class="r1g05-form" data-form="install"><label>سری دریافت<select name="lotId" required><option value="">انتخاب کنید</option>
      ${lots.filter((lot) => lot.onHandQuantity > 0).map(lotOption).join("")}</select></label>
      <label>تعداد<input name="quantity" type="number" min="1" step="1" required></label>
      ${dateField("occurredOn", "تاریخ نصب")}
      <label>مرجع منبع نصب<input name="sourceReference" required></label><label>یادداشت<input name="note"></label>
      <div data-form-message aria-live="polite"></div>
      <button class="r1g05-button" type="submit">بازبینی و ثبت نصب</button></form></article>`);
  if (capabilities.return) forms.push(`<article class="r1g05-panel"><h2>برگشت به موجودی قابل استفاده</h2>
    <form class="r1g05-form" data-form="return"><label>نصب اصلی<select name="installMovementId" required>
      <option value="">انتخاب کنید</option>${installs.map((row) => `<option value="${esc(row.movementId)}">${esc(row.itemName)} · قابل برگشت ${number(row.returnableQuantity)}</option>`).join("")}</select></label>
      <label>تعداد<input name="quantity" type="number" min="1" step="1" required></label>
      <label>دلیل<select name="reasonCode" required><option value="REMOVED_UNUSED">بازشده و استفاده‌نشده</option>
        <option value="FITMENT_CORRECTION">اصلاح نصب</option><option value="VEHICLE_WORK_REWORK">بازکاری خودرو</option></select></label>
      <label>شرح دلیل<input name="note" required></label>${dateField("occurredOn", "تاریخ برگشت")}
      <label>مرجع منبع برگشت<input name="sourceReference" required></label>
      <button class="r1g05-button" type="submit">بازبینی و ثبت برگشت</button></form></article>`);
  return forms.length ? `<section class="r1g05-grid r1g05-grid--two">${forms.join("")}</section>` : "";
}

function renderFinanceForms(lots) {
  const unvalued = lots.filter((lot) => lot.valuationState === "UNVALUED");
  const awaitingEvent = unvalued.filter((lot) => !lot.valuationEventId);
  const awaitingValuation = unvalued.filter((lot) => lot.valuationEventId);
  const unsettled = lots.filter((lot) => lot.valuationState === "VALUED"
    && lot.settlementState !== "settled");
  const forms = [];
  if (awaitingEvent.length) forms.push(`<article class="r1g05-panel"><h2>۱. ساخت رویداد مدرک مالی</h2>
      <form class="r1g05-form" data-form="valuation-event"><label>lot<select name="lotId" required>
        <option value="">انتخاب کنید</option>${awaitingEvent.map(lotOption).join("")}</select></label>
        <label>تاریخ کسب‌وکار<input name="occurredOn" type="date" required></label>
        <label>مرجع منبع رویداد<input name="sourceReference" required></label>
        <button class="r1g05-button" type="submit">ساخت رویداد مالی</button></form></article>`);
  if (awaitingValuation.length) forms.push(`<article class="r1g05-panel"><h2>۲. آپلود و ثبت قیمت‌گذاری</h2>
      <form class="r1g05-form" data-form="valuation"><label>lot<select name="lotId" required>
        <option value="">انتخاب کنید</option>${awaitingValuation.map(valuationLotOption).join("")}</select></label>
        <label>شناسه رویداد مرحله ۱<input name="valuationEventId" value="${esc(awaitingValuation.length === 1 ? awaitingValuation[0].valuationEventId : "")}" required readonly dir="ltr"></label>
        <label>مدرک مالی PDF یا تصویر<input name="evidence" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required></label>
        <label>بهای واحد (ریال)<input name="unitCostRial" type="number" min="1" step="1" required></label>
        <label>Party تأمین‌کننده<input name="supplierPartyId" required dir="ltr"></label>
        <label>مرجع منبع قیمت‌گذاری<input name="sourceReference" required></label>
        <button class="r1g05-button" type="submit">آپلود، بازبینی و ثبت قیمت‌گذاری</button></form></article>`);
  if (unsettled.length) forms.push(`<article class="r1g05-panel"><h2>تسویه تعهد خرید</h2>
      <form class="r1g05-form" data-form="settlement"><label>lot<select name="lotId" required>
        <option value="">انتخاب کنید</option>${unsettled.map(lotOption).join("")}</select></label>
        <label>تاریخ تسویه<input name="settledOn" type="date" required></label>
        <label>مرجع PB-01 مصنوعی<input name="sourceReference" required></label>
        <button class="r1g05-button" type="submit">بازبینی و ثبت Bank Fact / Allocation</button></form></article>`);
  return forms.length ? `<section class="r1g05-grid r1g05-grid--two">${forms.join("")}</section>` : "";
}

function lotOption(lot) {
  return `<option value="${esc(lot.lotId)}" data-received-on="${esc(lot.receivedOn)}">${esc(lot.itemName)} · موجودی ${number(lot.onHandQuantity)} · دریافت ${formatJalaliDate(lot.receivedOn)}</option>`;
}

function valuationLotOption(lot) {
  return `<option value="${esc(lot.lotId)}" data-event-id="${esc(lot.valuationEventId)}">${esc(lot.itemName)} · ${esc(lot.lotId)}</option>`;
}

function sumKnown(rows, field, formatter) {
  if (!rows.length || rows.some((row) => row[field] == null)) return "نامشخص";
  return formatter(rows.reduce((sum, row) => sum + Number(row[field]), 0));
}

function labelKind(kind) {
  return ({ receipt: "دریافت", install: "نصب", return: "برگشت" })[kind] || "گردش قطعه";
}

async function load() {
  app.setAttribute("aria-busy", "true");
  main.innerHTML = '<div class="r1g05-loading" role="status"><span class="r1g05-spinner" aria-hidden="true"></span><span>در حال دریافت موجودی و دسترسی…</span></div>';
  try {
    state.authority = await apiJson("/api/r1/g02/role");
    if (!cycleId) return shell(cycleChooser());
    state.data = await apiJson(`/api/r1/g02/cycles/${encodeURIComponent(cycleId)}/reconciliation`);
    shell(state.authority.capabilities.financeRead ? financialView(state.data) : operationsView(state.data));
  } catch (error) {
    const forbidden = error.status === 403 || error.status === 404;
    shell(statePanel(forbidden ? "forbidden" : "error",
      forbidden ? "دسترسی به این بخش مجاز نیست" : "دریافت اطلاعات قطعات انجام نشد",
      forbidden ? "حساب جاری اجازه مشاهده این منبع را ندارد." : error.message, !forbidden));
  }
}

function installValidationMessage(form, data) {
  if (form.dataset.form !== "install") return "";
  const receivedOn = String(form.elements.lotId?.selectedOptions?.[0]?.dataset.receivedOn || "");
  let occurredOn = "";
  try { occurredOn = jalaliToIsoDate(data.occurredOn, "تاریخ نصب"); } catch (error) { return error.message; }
  return receivedOn && occurredOn && occurredOn < receivedOn
    ? `تاریخ نصب نمی‌تواند پیش از تاریخ دریافت قطعه (${formatJalaliDate(receivedOn)}) باشد.` : "";
}

function normalizedBusinessDate(formKind, data) {
  if (data.occurredOn) data.occurredOn = jalaliToIsoDate(data.occurredOn,
    formKind === "receipt" ? "تاریخ دریافت" : formKind === "install" ? "تاریخ نصب" : "تاریخ برگشت");
  if (data.settledOn) data.settledOn = jalaliToIsoDate(data.settledOn, "تاریخ تسویه");
}

async function operationKey(kind, data) {
  const payload = JSON.stringify({ cycleId, kind, data });
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)));
  return `r1g02-${[...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function submit(form) {
  if (state.busy || !cycleId) return;
  const data = Object.fromEntries(new FormData(form));
  showFormMessage(form, "", "");
  const validationMessage = installValidationMessage(form, data);
  if (validationMessage) return showFormMessage(form, "error", validationMessage);
  try { normalizedBusinessDate(form.dataset.form, data); } catch (error) {
    return showFormMessage(form, "error", error.message || "تاریخ واردشده معتبر نیست");
  }
  if (!confirmReview(form.dataset.form, data)) return;
  state.busy = true;
  const button = form.querySelector("button[type=submit]");
  if (button) button.disabled = true;
  try {
    const key = await operationKey(form.dataset.form, data);
    let result;
    if (form.dataset.form === "receipt") {
      result = await apiJson(`/api/r1/g02/cycles/${encodeURIComponent(cycleId)}/receipts`, {
        method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify({
          vehicleId: data.vehicleId, itemName: data.itemName, unit: data.unit,
          quantity: Number(data.quantity), occurredOn: data.occurredOn,
          sourceReference: data.sourceReference,
        }),
      });
    } else if (form.dataset.form === "install") {
      result = await apiJson(`/api/r1/g02/cycles/${encodeURIComponent(cycleId)}/installations`, {
        method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify({
          lotId: data.lotId, quantity: Number(data.quantity), occurredOn: data.occurredOn,
          sourceReference: data.sourceReference, note: data.note,
        }),
      });
    } else if (form.dataset.form === "return") {
      result = await apiJson(`/api/r1/g02/cycles/${encodeURIComponent(cycleId)}/returns`, {
        method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify({
          installMovementId: Number(data.installMovementId), quantity: Number(data.quantity),
          occurredOn: data.occurredOn, reasonCode: data.reasonCode, note: data.note,
          sourceReference: data.sourceReference,
        }),
      });
    } else if (form.dataset.form === "valuation-event") {
      result = await apiJson(`/api/r1/g02/lots/${encodeURIComponent(data.lotId)}/valuation-events`, {
        method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify({
          occurredOn: data.occurredOn, sourceReference: data.sourceReference,
        }),
      });
      const eventId = result.valuationEvent.eventId;
      await load();
      return showMessage("success", `رویداد مالی ساخته شد و برای ادامه آماده است: ${eventId}`);
    } else if (form.dataset.form === "valuation") {
      const file = form.elements.evidence.files[0];
      if (!file) throw new Error("مدرک مالی انتخاب نشده است");
      const uploaded = await uploadAttachment(data.valuationEventId, file, `${key}-attachment`);
      result = await apiJson(`/api/r1/g02/lots/${encodeURIComponent(data.lotId)}/valuation`, {
        method: "POST", headers: { "idempotency-key": `${key}-valuation` }, body: JSON.stringify({
          valuationEventId: data.valuationEventId,
          evidenceAttachmentId: uploaded.attachment.id,
          unitCostRial: Number(data.unitCostRial), supplierPartyId: data.supplierPartyId,
          sourceReference: data.sourceReference,
        }),
      });
    } else if (form.dataset.form === "settlement") {
      result = await apiJson(`/api/r1/g02/lots/${encodeURIComponent(data.lotId)}/settlement`, {
        method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify({
          settledOn: data.settledOn, sourceReference: data.sourceReference,
          accountId: "account-pb01",
        }),
      });
    }
    if (result) await load();
  } catch (error) {
    showFormMessage(form, "error", error.message || "درخواست انجام نشد.");
  } finally {
    state.busy = false;
    if (button?.isConnected) button.disabled = false;
  }
}

function confirmReview(kind, data) {
  const labels = {
    receipt: `دریافت فیزیکی ${data.quantity} واحد`,
    install: `نصب ${data.quantity} واحد از سری دریافت انتخاب‌شده`,
    return: `برگشت ${data.quantity} واحد از نصب انتخاب‌شده`,
    "valuation-event": "ساخت رویداد مدرک مالی",
    valuation: `قیمت‌گذاری سری دریافت با بهای واحد ${data.unitCostRial} ریال`,
    settlement: "تسویه کامل تعهد خرید",
  };
  return window.confirm(`بازبینی نهایی\n${labels[kind] || kind}\nمنبع: ${data.sourceReference || "—"}`);
}

function showMessage(kind, detail) {
  const target = document.querySelector("#r1g02-message");
  if (target) target.innerHTML = statePanel(kind, kind === "success" ? "ثبت شد" : "ثبت انجام نشد", detail);
}

function showFormMessage(form, kind, detail) {
  const target = form.querySelector("[data-form-message]") || document.querySelector("#r1g02-message");
  if (!target) return;
  target.innerHTML = detail ? statePanel(kind, kind === "success" ? "ثبت شد" : "ثبت انجام نشد", detail) : "";
}

function jalaliMonthLength(year, month) {
  for (let day = 31; day >= 29; day -= 1) if (gregorianForJalali(year, month, day)) return day;
  return month <= 6 ? 31 : 30;
}

function openDatePicker(input) {
  const current = toLatin(input.value).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  const now = jalaliParts(new Date());
  let year = Number(current?.[1] || now.year);
  let month = Number(current?.[2] || now.month);
  let selectedDay = Number(current?.[3] || now.day);
  const monthNames = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
  const overlay = document.createElement("div");
  overlay.className = "persian-calendar-backdrop";
  const escape = (event) => { if (event.key === "Escape") close(); };
  const close = () => { overlay.remove(); document.removeEventListener("keydown", escape); };
  const render = () => {
    const first = gregorianForJalali(year, month, 1);
    const offset = first ? (first.getUTCDay() + 1) % 7 : 0;
    const days = Array.from({ length: jalaliMonthLength(year, month) }, (_, index) => index + 1);
    overlay.innerHTML = `<section class="persian-calendar" role="dialog" aria-modal="true" aria-label="انتخاب تاریخ شمسی"><header><button type="button" data-month="-1">ماه قبل</button><b>${monthNames[month - 1]} ${toFa(year)}</b><button type="button" data-month="1">ماه بعد</button></header><div class="persian-weekdays">${["ش", "ی", "د", "س", "چ", "پ", "ج"].map((day) => `<span>${day}</span>`).join("")}</div><div class="persian-days">${Array.from({ length: offset }, () => "<span></span>").join("")}${days.map((day) => `<button type="button" data-day="${day}" class="${day === selectedDay ? "is-selected" : ""}">${toFa(day)}</button>`).join("")}</div><footer><button type="button" class="r1g05-button r1g05-button--secondary" data-close>انصراف</button><button type="button" class="r1g05-button" data-confirm>انتخاب تاریخ</button></footer></section>`;
  };
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest("[data-close]")) return close();
    const monthButton = event.target.closest("[data-month]");
    if (monthButton) {
      const next = month + Number(monthButton.dataset.month);
      if (next < 1) { year -= 1; month = 12; } else if (next > 12) { year += 1; month = 1; } else month = next;
      selectedDay = 1; render(); return;
    }
    const dayButton = event.target.closest("[data-day]");
    if (dayButton) { selectedDay = Number(dayButton.dataset.day); render(); return; }
    if (event.target.closest("[data-confirm]")) {
      input.value = toFa(`${year}/${String(month).padStart(2, "0")}/${String(selectedDay).padStart(2, "0")}`);
      input.dispatchEvent(new Event("change", { bubbles: true }));
      close();
    }
  });
  document.addEventListener("keydown", escape);
  render(); document.body.append(overlay);
}

document.addEventListener("click", (event) => {
  if (event.target.closest("[data-action]")?.dataset.action === "refresh") load();
  const dateButton = event.target.closest("[data-date-picker]");
  if (dateButton) {
    const input = dateButton.closest("form")?.elements?.[dateButton.dataset.datePicker];
    if (input) openDatePicker(input);
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "cycle") {
    const next = String(new FormData(form).get("cycle") || "").trim();
    if (!next) return;
    cycleId = next;
    const target = new URL(location.href);
    target.pathname = "/r1-g02-v1";
    target.search = new URLSearchParams({ cycle: next }).toString();
    history.replaceState(null, "", target);
    load();
    return;
  }
  submit(form);
});

document.addEventListener("change", (event) => {
  const select = event.target.closest('form[data-form="valuation"] select[name="lotId"]');
  if (!select) return;
  const target = select.form.elements.valuationEventId;
  if (target) target.value = select.selectedOptions[0]?.dataset.eventId || "";
});

load();
