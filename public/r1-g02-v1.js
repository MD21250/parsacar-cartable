const app = document.querySelector("#r1-g02-app");
const main = document.querySelector("#r1g02-main");
const params = new URLSearchParams(location.search);
let cycleId = (params.get("cycle") || "").trim();
const state = { authority: null, data: null, busy: false };

const esc = (value) => String(value ?? "").replace(/[&<>"]/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
})[character]);
const id = (value) => `<bdi class="r1g05-id" dir="ltr">${esc(value)}</bdi>`;
const number = (value) => value == null ? "نامشخص"
  : new Intl.NumberFormat("fa-IR").format(Number(value));
const money = (value) => value == null ? "نامشخص"
  : `${new Intl.NumberFormat("fa-IR").format(Number(value))} ریال`;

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
      <p>حقیقت فیزیکی در اختیار عملیات است؛ قیمت‌گذاری و تسویه فقط از ستون مالی canonical می‌آید.</p></div>
      <nav class="r1g05-actions" aria-label="پیوندهای پرونده">
        <a class="r1g05-button r1g05-button--secondary" href="/">میز کار</a>
        ${cycleId && state.authority?.capabilities?.financeRead
          ? `<a class="r1g05-button r1g05-button--secondary" href="/r1-g05-v20?cycle=${encodeURIComponent(cycleId)}">ستون مالی G05</a>` : ""}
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
      "پیش از تصمیم یا ثبت، داده canonical را تازه‌سازی کنید.", true);
  }
  if (data.coherence && data.coherence !== "COMPLETE") {
    return statePanel("partial", "خوانش همدوس نیست",
      "جمع‌ها و اقدام‌ها تا خوانش همدوس بعدی نمایش داده نمی‌شوند.", true);
  }
  return "";
}

function cycleChooser() {
  return `<section class="r1g05-panel"><h2>انتخاب چرخه canonical</h2>
    <p>شناسه دقیق Ownership Cycle را وارد کنید؛ نام یا پلاک جایگزین هویت چرخه نیست.</p>
    <form class="r1g05-form" data-form="cycle"><label>شناسه چرخه
      <input name="cycle" required autocomplete="off" dir="ltr"></label>
      <button class="r1g05-button" type="submit">باز کردن گردش</button></form></section>`;
}

function physicalTable(data) {
  const lots = data.lots || [];
  const movements = data.movements || [];
  const lotRows = lots.map((lot) => `<tr>
    <td data-label="lot">${id(lot.lotId)}</td><td data-label="قلم">${esc(lot.itemName)}</td>
    <td data-label="معادله">${number(lot.receivedQuantity)} − ${number(lot.installedQuantity)} + ${number(lot.returnedQuantity)} = <strong>${number(lot.onHandQuantity)}</strong></td>
    <td data-label="نصب خالص">${number(lot.netInstalledQuantity)}</td>
    <td data-label="تطبیق">${esc(lot.balanceState)}</td></tr>`).join("");
  const movementRows = movements.map((row) => `<tr>
    <td data-label="حرکت">${id(row.movementId)}</td><td data-label="نوع">${esc(labelKind(row.movementKind))}</td>
    <td data-label="تعداد">${number(row.quantity)}</td><td data-label="اثر موجودی">${inventoryEffect(row.stockEffect)}</td>
    <td data-label="حرکت مادر">${row.parentMovementId == null ? "—" : id(row.parentMovementId)}</td>
    <td data-label="مرجع منبع فیزیکی">${id(row.sourceReference ?? "ثبت نشده")}</td><td data-label="تاریخ">${esc(row.businessOccurredOn)}</td></tr>`).join("");
  return `<section class="r1g05-panel" id="FTR-T-INV-001">
    <div class="r1g05-panel__heading"><div><p class="r1g05-eyebrow">FTR-T-INV-001</p>
      <h2>دفتر فیزیکی receipt / install / return</h2></div>
      <button class="r1g05-button r1g05-button--secondary" data-action="refresh" type="button">تازه‌سازی</button></div>
    ${lots.length ? `<div class="r1g05-table-wrap"><table><thead><tr><th>lot</th><th>قلم</th><th>معادله</th><th>نصب خالص</th><th>تطبیق</th></tr></thead><tbody>${lotRows}</tbody></table></div>`
      : statePanel("empty", "گردشی ثبت نشده", "برای این چرخه هنوز رسید فیزیکی canonical وجود ندارد.")}
    ${movements.length ? `<div class="r1g05-table-wrap"><table><thead><tr><th>حرکت</th><th>نوع</th><th>تعداد</th><th>اثر موجودی</th><th>حرکت مادر</th><th>مرجع منبع فیزیکی</th><th>تاریخ</th></tr></thead><tbody>${movementRows}</tbody></table></div>` : ""}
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
    <h2>موجودی همین سازمان و Ownership Cycle</h2>
    <p>Worker دامنه و اختیار را تعیین کرده است؛ این نما هیچ مبلغ، تعهد، Party یا Bank Fact دریافت نمی‌کند.</p></section>
    ${forms}${physicalTable(data)}<p class="r1g05-meta">as_of: ${id(data.asOf)} · مدل خوانش: ${id(data.readModelVersion)}</p>`;
}

function renderOperationsForms(data, capabilities) {
  const lots = data.lots || [];
  const installs = data.returnableInstalls || [];
  const forms = [];
  if (capabilities.receive) forms.push(`<article class="r1g05-panel"><h2>دریافت فیزیکی</h2>
    <form class="r1g05-form" data-form="receipt"><label>شناسه خودرو<input name="vehicleId" required dir="ltr"></label>
      <label>نام قلم<input name="itemName" required></label><label>واحد<input name="unit" value="عدد" required></label>
      <label>تعداد<input name="quantity" type="number" min="1" step="1" required></label>
      <label>تاریخ کسب‌وکار<input name="occurredOn" type="date" required></label>
      <label>مرجع منبع فیزیکی<input name="sourceReference" required></label>
      <button class="r1g05-button" type="submit">بازبینی و ثبت دریافت</button></form></article>`);
  if (capabilities.install) forms.push(`<article class="r1g05-panel"><h2>نصب روی Ownership Cycle</h2>
    <form class="r1g05-form" data-form="install"><label>lot<select name="lotId" required><option value="">انتخاب کنید</option>
      ${lots.filter((lot) => lot.onHandQuantity > 0).map(lotOption).join("")}</select></label>
      <label>تعداد<input name="quantity" type="number" min="1" step="1" required></label>
      <label>تاریخ کسب‌وکار<input name="occurredOn" type="date" required></label>
      <label>مرجع منبع نصب<input name="sourceReference" required></label><label>یادداشت<input name="note"></label>
      <div data-form-message aria-live="polite"></div>
      <button class="r1g05-button" type="submit">بازبینی و ثبت نصب</button></form></article>`);
  if (capabilities.return) forms.push(`<article class="r1g05-panel"><h2>برگشت به موجودی قابل استفاده</h2>
    <form class="r1g05-form" data-form="return"><label>نصب اصلی<select name="installMovementId" required>
      <option value="">انتخاب کنید</option>${installs.map((row) => `<option value="${esc(row.movementId)}">${esc(row.itemName)} · ${esc(row.movementId)} · قابل برگشت ${number(row.returnableQuantity)}</option>`).join("")}</select></label>
      <label>تعداد<input name="quantity" type="number" min="1" step="1" required></label>
      <label>دلیل<select name="reasonCode" required><option value="REMOVED_UNUSED">بازشده و استفاده‌نشده</option>
        <option value="FITMENT_CORRECTION">اصلاح نصب</option><option value="VEHICLE_WORK_REWORK">بازکاری خودرو</option></select></label>
      <label>شرح دلیل<input name="note" required></label><label>تاریخ کسب‌وکار<input name="occurredOn" type="date" required></label>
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
  return `<option value="${esc(lot.lotId)}" data-received-on="${esc(lot.receivedOn)}">${esc(lot.itemName)} · ${esc(lot.lotId)}</option>`;
}

function valuationLotOption(lot) {
  return `<option value="${esc(lot.lotId)}" data-event-id="${esc(lot.valuationEventId)}">${esc(lot.itemName)} · ${esc(lot.lotId)}</option>`;
}

function sumKnown(rows, field, formatter) {
  if (!rows.length || rows.some((row) => row[field] == null)) return "نامشخص";
  return formatter(rows.reduce((sum, row) => sum + Number(row[field]), 0));
}

function labelKind(kind) {
  return ({ receipt: "دریافت", install: "نصب", return: "برگشت" })[kind] || kind;
}

async function load() {
  app.setAttribute("aria-busy", "true");
  main.innerHTML = '<div class="r1g05-loading" role="status"><span class="r1g05-spinner" aria-hidden="true"></span><span>در حال دریافت اختیار و snapshot canonical…</span></div>';
  try {
    state.authority = await apiJson("/api/r1/g02/role");
    if (!cycleId) return shell(cycleChooser());
    state.data = await apiJson(`/api/r1/g02/cycles/${encodeURIComponent(cycleId)}/reconciliation`);
    shell(state.authority.capabilities.financeRead ? financialView(state.data) : operationsView(state.data));
  } catch (error) {
    const forbidden = error.status === 403 || error.status === 404;
    shell(statePanel(forbidden ? "forbidden" : "error",
      forbidden ? "دسترسی به این بخش مجاز نیست" : "خوانش G02 انجام نشد",
      forbidden ? "حساب جاری اجازه مشاهده این منبع را ندارد." : error.message, !forbidden));
  }
}

function installValidationMessage(form, data) {
  if (form.dataset.form !== "install") return "";
  const receivedOn = String(form.elements.lotId?.selectedOptions?.[0]?.dataset.receivedOn || "");
  const occurredOn = String(data.occurredOn || "");
  return receivedOn && occurredOn && occurredOn < receivedOn
    ? `تاریخ نصب نمی‌تواند پیش از تاریخ دریافت قطعه (${receivedOn}) باشد.` : "";
}

async function submit(form) {
  if (state.busy || !cycleId) return;
  const data = Object.fromEntries(new FormData(form));
  showFormMessage(form, "", "");
  const validationMessage = installValidationMessage(form, data);
  if (validationMessage) return showFormMessage(form, "error", validationMessage);
  if (!confirmReview(form.dataset.form, data)) return;
  state.busy = true;
  const button = form.querySelector("button[type=submit]");
  if (button) button.disabled = true;
  try {
    const key = crypto.randomUUID();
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
    install: `نصب ${data.quantity} واحد از lot ${data.lotId}`,
    return: `برگشت ${data.quantity} واحد از نصب ${data.installMovementId}`,
    "valuation-event": `ساخت رویداد مدرک مالی برای lot ${data.lotId}`,
    valuation: `قیمت‌گذاری lot ${data.lotId} با بهای واحد ${data.unitCostRial} ریال`,
    settlement: `تسویه کامل تعهد lot ${data.lotId} از PB-01 مصنوعی`,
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

document.addEventListener("click", (event) => {
  if (event.target.closest("[data-action]")?.dataset.action === "refresh") load();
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
