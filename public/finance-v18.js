const state = { profile:null, transactions:[], vehicles:[], contacts:[], attachments:[], questions:[], recorders:[], inquiries:[], inquiryRecipients:[], inquiryMessages:[], inquiryAttachments:[], inquiryRespondents:[], supplierInvoices:[], vehicleDeals:[], reconciliations:[], masterSuppliers:[], bankDirectory:[], filter:"", p0Workspace:null, p0Dossier:null, p0VehicleKey:"", p0CycleKey:"", focusedProviderWorkKey:"" };
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[character]));
const latin = (value) => String(value ?? "").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[٬,\s]/g, "");

async function api(path, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { accept:"application/json", ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData) && !headers["content-type"]) headers["content-type"] = "application/json";
    const response = await fetch(path, { credentials:"same-origin", cache:"no-store", ...options, headers, signal:controller.signal });
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json") ? await response.json().catch(() => ({})) : { text:await response.text() };
    if (response.status === 401) { location.replace("/"); throw new Error("نشست ورود پایان یافته است"); }
    if (!response.ok) throw new Error(data.error || `خطای سرور (${response.status})`);
    return data;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("پاسخ سامانه بیش از حد طول کشید؛ دوباره تلاش کنید.");
    throw error;
  } finally { clearTimeout(timer); }
}

function toast(message, error = false) {
  const box = $("#toast");
  box.textContent = message;
  box.className = `toast${error ? " error" : ""}`;
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { box.hidden = true; }, 3400);
}

function empty(message) { return `<div class="empty">${esc(message)}</div>`; }
function badge(text, tone = "") { return `<span class="badge ${tone}">${esc(text || "—")}</span>`; }
function toman(rial) {
  if (rial === null || rial === undefined || rial === "") return "مبلغ ثبت نشده";
  const value = Number(rial);
  return `${(value / 10).toLocaleString("fa-IR")} تومان`;
}
function when(value) {
  if (!value) return "زمان ثبت نشده";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return esc(value);
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle:"short", timeStyle:"short", hour12:false, timeZone:"Asia/Tehran" }).format(date);
}
function selectedP0Vehicle() { return state.p0Workspace?.vehicles?.find((vehicle) => vehicle.vehicleKey === state.p0VehicleKey) || null; }
function selectedP0Cycle() { return selectedP0Vehicle()?.cycles?.find((cycle) => cycle.cycleKey === state.p0CycleKey) || null; }
function contextUrl() {
  const url = new URL(location.href);
  if (state.p0VehicleKey) url.searchParams.set("vehicle", state.p0VehicleKey); else url.searchParams.delete("vehicle");
  if (state.p0CycleKey) url.searchParams.set("cycle", state.p0CycleKey); else url.searchParams.delete("cycle");
  return url.pathname + url.search + url.hash;
}
function renderFinanceContext() {
  const vehicles = state.p0Workspace?.vehicles || [];
  const vehicle = selectedP0Vehicle();
  const cycle = selectedP0Cycle();
  $("#p0FinanceVehicleSelect").innerHTML = '<option value="">یک خودرو انتخاب کنید</option>' + vehicles.map((item) => `<option value="${esc(item.vehicleKey)}">${esc(item.label)}</option>`).join("");
  $("#p0FinanceVehicleSelect").value = state.p0VehicleKey;
  $("#p0FinanceCycleSelect").innerHTML = '<option value="">یک چرخه مالکیت انتخاب کنید</option>' + (vehicle?.cycles || []).map((item) => `<option value="${esc(item.cycleKey)}">${esc(item.label)}</option>`).join("");
  $("#p0FinanceCycleSelect").value = state.p0CycleKey;
  $("#p0FinanceCycleSelect").disabled = !vehicle;
  $("#financeContextStatus").textContent = vehicle && cycle ? `${vehicle.label} · ${cycle.label}` : "خودرو و چرخه را انتخاب کنید";
  const items = state.p0Dossier?.providerWork || [];
  $("#providerReviewList").innerHTML = items.map((item) => `<article class="row provider-review-row"><div><b>${esc(item.title)}</b><small>${esc(item.provider)} · ${esc(item.status)}</small><p>${esc(item.description)}</p><div class="badges">${badge(item.amountState === "unpriced" ? "مبلغ نامعلوم / باز" : "مبلغ ثبت شده", item.amountState === "unpriced" ? "orange" : "green")} ${badge(item.financialReview === "pending" ? "نیازمند بررسی مالی" : "بررسی مالی تکمیل شد", item.financialReview === "pending" ? "orange" : "green")}</div></div><div class="row-actions">${item.amountState === "unpriced" ? `<button type="button" data-provider-review="${esc(item.providerWorkKey)}">ثبت مبلغ اعلامی</button>` : `<b>${toman(item.amountRial)}</b><small>بدون ایجاد پرداخت یا تراکنش بانکی</small>`}</div></article>`).join("") || empty(vehicle && cycle ? "کار بیرونی برای این چرخه ثبت نشده است." : "برای مشاهده کارهای بیرونی، خودرو و چرخه را انتخاب کنید.");
}
async function loadP0Dossier() {
  if (!state.p0VehicleKey || !state.p0CycleKey) { state.p0Dossier = null; renderFinanceContext(); return; }
  state.p0Dossier = await api(`/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(state.p0VehicleKey)}&cycle=${encodeURIComponent(state.p0CycleKey)}`);
  renderFinanceContext();
}
function initializeP0Context(workspace) {
  state.p0Workspace = workspace;
  const params = new URLSearchParams(location.search);
  const requestedVehicle = params.get("vehicle");
  const vehicle = workspace.vehicles.find((item) => item.vehicleKey === requestedVehicle) || workspace.vehicles[0] || null;
  const requestedCycle = params.get("cycle");
  const cycle = vehicle?.cycles.find((item) => item.cycleKey === requestedCycle)
    || vehicle?.cycles.find((item) => item.status === "فعال") || vehicle?.cycles[0] || null;
  state.p0VehicleKey = vehicle?.vehicleKey || "";
  state.p0CycleKey = cycle?.cycleKey || "";
}
function openProviderReview(providerWorkKey) {
  const item = state.p0Dossier?.providerWork?.find((row) => row.providerWorkKey === providerWorkKey)
    || state.p0Workspace?.actionCenter?.blockedWork?.find((row) => row.providerWorkKey === providerWorkKey);
  if (!item || item.amountState !== "unpriced") return;
  state.focusedProviderWorkKey = providerWorkKey;
  $("#providerReviewForm").reset();
  $("#providerReviewContext").textContent = `${item.title} · ${item.provider} · ${item.vehicleLabel} · ${item.cycleLabel}`;
  $("#providerReviewError").hidden = true;
  $("#providerReviewBackdrop").hidden = false;
}
async function changeP0Vehicle(value) {
  state.p0VehicleKey = value;
  const vehicle = selectedP0Vehicle();
  state.p0CycleKey = vehicle?.cycles.find((item) => item.status === "فعال")?.cycleKey || vehicle?.cycles[0]?.cycleKey || "";
  history.replaceState(null, "", contextUrl());
  await loadP0Dossier();
}
async function changeP0Cycle(value) {
  state.p0CycleKey = value;
  history.replaceState(null, "", contextUrl());
  await loadP0Dossier();
}
function bankTone(status) { return status === "قطعی طبق بانک" ? "green" : status === "لغوشده" ? "red" : "orange"; }
function readiness(transaction) {
  const blockers = [];
  if (transaction.amount_rial === null || transaction.amount_rial === undefined) blockers.push("مبلغ نامشخص");
  if (transaction.bank_status !== "قطعی طبق بانک") blockers.push("بانک قطعی نیست");
  if (transaction.review_status !== "تأییدشده") blockers.push("کنترل نشده");
  if (transaction.transaction_type === "انتقال داخلی") blockers.push("انتقال داخلی");
  if (!transaction.economic_purpose) blockers.push("هدف اقتصادی نامشخص");
  if (!transaction.fully_reconciled) blockers.push("مانده بانکی تخصیص‌نیافته");
  return blockers;
}

function renderMetrics() {
  const confirmed = state.transactions.filter((row) => row.bank_status === "قطعی طبق بانک");
  const pending = state.transactions.filter((row) => row.bank_status === "نیازمند تطبیق").length;
  const missingDocs = state.transactions.filter((row) => !state.attachments.some((file) => String(file.entity_id) === String(row.id))).length;
  const openQuestions = state.questions.filter((row) => row.status === "باز").length;
  const ready = state.transactions.filter((row) => readiness(row).length === 0).length;
  $("#metrics").innerHTML = [
    ["نیازمند تطبیق", pending, "رکورد"],
    ["قطعی طبق بانک", confirmed.length, "رکورد"],
    ["فاقد سند", missingDocs, "رکورد"],
    ["پرسش باز", openQuestions, "مورد"],
    ["آماده کنترل سپیدار", ready, "ردیف"],
  ].map(([label, value, unit]) => `<div class="metric"><small>${label}</small><strong>${Number(value).toLocaleString("fa-IR")}</strong><em>${unit}</em></div>`).join("");
}

function transactionRow(transaction, { compact = false } = {}) {
  const files = state.attachments.filter((file) => String(file.entity_id) === String(transaction.id));
  const controls = readiness(transaction);
  const allocatedRial = Number(transaction.allocated_amount_rial || 0);
  const unallocatedRial = Number(transaction.unallocated_amount_rial ?? transaction.amount_rial ?? 0);
  const overallocatedRial = Number(transaction.overallocated_amount_rial || 0);
  const reconciliationStatus = transaction.reconciliation_status || "تخصیص‌نیافته";
  const reconciliationTone = overallocatedRial > 0 ? "red" : transaction.fully_reconciled ? "green" : "orange";
  return `<article class="row finance-row" data-transaction="${transaction.id}">
    <div class="row-main">
      <div class="row-title"><b>${esc(transaction.transaction_type)} · ${toman(transaction.amount_rial)}</b><span>#${Number(transaction.id).toLocaleString("fa-IR")}</span></div>
      <small>${when(transaction.occurred_at)} · ${esc(transaction.counterparty || "طرف حساب نامشخص")}${transaction.vehicle_name ? ` · ${esc(transaction.vehicle_name)} (${esc(transaction.vehicle_id)})` : ""}</small>
      ${compact ? "" : `<small>${esc(transaction.source_account || "مبدأ نامشخص")} ← ${esc(transaction.destination_account || "مقصد نامشخص")}${transaction.tracking_ref ? ` · پیگیری ${esc(transaction.tracking_ref)}` : ""}</small>`}
      ${transaction.description ? `<p class="row-description">${esc(transaction.description)}</p>` : ""}
      ${transaction.economic_purpose ? `<small><b>هدف:</b> ${esc(transaction.economic_purpose)}${transaction.service_category ? ` · ${esc(transaction.service_category)}` : ""}${transaction.settlement_period ? ` · دوره ${esc(transaction.settlement_period)}` : ""}</small>` : ""}
      ${compact ? "" : `<small><b>تطبیق بانکی:</b> ${toman(allocatedRial)} تخصیص · ${toman(unallocatedRial)} مانده${overallocatedRial > 0 ? ` · ${toman(overallocatedRial)} بیش‌تخصیص` : ""}</small>`}
      <div class="badges">${badge(transaction.bank_status, bankTone(transaction.bank_status))} ${badge(transaction.review_status)} ${badge(reconciliationStatus, reconciliationTone)} ${badge(transaction.document_status || "بدون سند")} ${badge(transaction.source_type)} ${badge(`ثبت: ${transaction.created_by}`)} ${controls.length ? badge("مانع سپیدار", "orange") : badge("آماده کنترل سپیدار", "green")}</div>
      ${files.length ? `<div class="filelist">${files.map((file) => `<a target="_blank" rel="noopener" href="/api/files/${encodeURIComponent(file.id)}">📎 ${esc(file.file_name)}</a>`).join(" · ")}</div>` : ""}
    </div>
    ${compact ? "" : `<div class="row-actions"><select data-bank="${transaction.id}" aria-label="وضعیت بانکی">${["نیازمند تطبیق", "قطعی طبق بانک", "تعهد/ثبت موقت", "لغوشده"].map((value) => `<option ${value === transaction.bank_status ? "selected" : ""}>${value}</option>`).join("")}</select><select data-review="${transaction.id}" aria-label="وضعیت بررسی">${["نیازمند بررسی", "تأییدشده", "ردشده"].map((value) => `<option ${value === transaction.review_status ? "selected" : ""}>${value}</option>`).join("")}</select><button type="button" data-details="${transaction.id}">تکمیل جزئیات و سند</button><button type="button" data-ask="${transaction.id}">پرسش از ثبت‌کننده</button></div>`}
  </article>`;
}

function renderTransactions() {
  const query = ($("#search")?.value || "").trim().toLowerCase();
  const rows = state.transactions.filter((transaction) => !query || `${transaction.id} ${transaction.transaction_type} ${transaction.counterparty || ""} ${transaction.source_account || ""} ${transaction.destination_account || ""} ${transaction.tracking_ref || ""} ${transaction.vehicle_name || ""} ${transaction.description || ""} ${transaction.economic_purpose || ""} ${transaction.service_category || ""} ${transaction.settlement_period || ""} ${transaction.created_by || ""}`.toLowerCase().includes(query));
  $("#txList").innerHTML = rows.map((row) => transactionRow(row)).join("") || empty("تراکنشی مطابق جستجو وجود ندارد.");
  const reviewRows = state.transactions.filter((row) => row.bank_status !== "قطعی طبق بانک" && row.bank_status !== "لغوشده");
  $("#reviewList").innerHTML = reviewRows.map((row) => transactionRow(row)).join("") || empty("مورد نیازمند تطبیق وجود ندارد.");
  $("#recentList").innerHTML = state.transactions.slice(0, 6).map((row) => transactionRow(row, { compact:true })).join("") || empty("هنوز تراکنشی ثبت نشده است.");
}

function renderFiles() {
  $("#fileList").innerHTML = state.attachments.map((file) => {
    const transaction = state.transactions.find((row) => String(row.id) === String(file.entity_id));
    return `<article class="row"><div><b>${esc(file.file_name)}</b><small>تراکنش #${Number(file.entity_id).toLocaleString("fa-IR")} · ${esc(transaction?.counterparty || "طرف حساب نامشخص")} · ثبت‌کننده فایل: ${esc(file.uploaded_by)} · ${when(file.created_at)}</small></div><a class="open-file" target="_blank" rel="noopener" href="/api/files/${encodeURIComponent(file.id)}">باز کردن سند</a></article>`;
  }).join("") || empty("سند مالی بارگذاری نشده است. برای هر تراکنش می‌توانید عکس یا PDF رسید را هنگام ثبت اضافه کنید.");
}

function renderQuestions() {
  $("#questionList").innerHTML = state.questions.map((question) => `<article class="row question-row"><div><div class="row-title"><b>تراکنش #${Number(question.transaction_id).toLocaleString("fa-IR")} · ${esc(question.transaction_type)}</b>${badge(question.status, question.status === "باز" ? "orange" : "green")}</div><small>از ${esc(question.asker_name || question.asked_by)} به ${esc(question.assignee_name || question.assigned_to)} · ${when(question.created_at)}</small><p><b>پرسش:</b> ${esc(question.question)}</p>${question.answer ? `<div class="answer"><b>پاسخ ${esc(question.answerer_name || "")}: </b>${esc(question.answer)}</div>` : `<div class="awaiting">در انتظار پاسخ و اعلان ثبت‌کننده</div>`}</div></article>`).join("") || empty("پرسش متصل به تراکنشی ثبت نشده است.");
}

function inquiryTone(status) {
  if (status === "مختومه") return "green";
  if (status === "نیازمند مدرک" || status === "در انتظار پاسخ") return "orange";
  if (status === "پیش‌نویس") return "";
  return "blue";
}

function renderInquiries() {
  const filter = $("#questionFilter").value;
  const rows = state.inquiries.filter((row) => !filter || row.status === filter);
  $("#inquiryList").innerHTML = rows.map((inquiry) => {
    const recipients = state.inquiryRecipients.filter((row) => String(row.inquiry_id) === String(inquiry.id));
    const messages = state.inquiryMessages.filter((row) => String(row.inquiry_id) === String(inquiry.id));
    const files = state.inquiryAttachments.filter((row) => String(row.inquiry_id) === String(inquiry.id));
    const context = [
      inquiry.vehicle_name ? `${inquiry.vehicle_name} · ${inquiry.plate || inquiry.vehicle_id}` : inquiry.vehicle_hint,
      inquiry.transaction_id ? `تراکنش #${Number(inquiry.transaction_id).toLocaleString("fa-IR")}` : inquiry.transaction_hint,
      inquiry.counterparty,
      inquiry.amount_rial == null ? "" : toman(inquiry.amount_rial),
      inquiry.occurred_on ? `تاریخ احتمالی ${window.ParsacarDates?.format?.(inquiry.occurred_on) || inquiry.occurred_on}` : "",
    ].filter(Boolean);
    return `<article class="inquiry-card ${inquiry.status === "مختومه" ? "is-closed" : ""}">
      <header><div><div class="badges">${badge(inquiry.category)} ${badge(inquiry.priority, inquiry.priority === "فوری" ? "red" : inquiry.priority === "مهم" ? "orange" : "")} ${badge(inquiry.status, inquiryTone(inquiry.status))}</div><h3>${esc(inquiry.subject)}</h3><small>ثبت‌کننده: ${esc(inquiry.asker_name || inquiry.asked_by)} · آخرین تغییر ${when(inquiry.updated_at)}</small></div><b class="inquiry-number">#${esc(String(inquiry.id).slice(0, 8))}</b></header>
      ${context.length ? `<div class="inquiry-context">${context.map((item) => `<span>${esc(item)}</span>`).join("")}</div>` : `<div class="inquiry-context is-empty">این پرسش عمداً بدون اتصال به رکورد حسابداری یا خودرو ثبت شده است.</div>`}
      <div class="inquiry-recipients-line"><b>پاسخ‌گو:</b> ${recipients.map((row) => esc(row.full_name)).join("، ") || "در پیش‌نویس تعیین نشده"}</div>
      <div class="inquiry-thread">${messages.map((message) => `<div class="inquiry-message ${String(message.author_id) === String(inquiry.asked_by) ? "from-asker" : "from-manager"}"><div><b>${esc(message.author_name)}</b><time>${when(message.created_at)}</time></div><p>${esc(message.body)}</p></div>`).join("") || empty("هنوز توضیحی برای این پیش‌نویس نوشته نشده است.")}</div>
      ${files.length ? `<div class="inquiry-files"><b>مدارک پیوست:</b>${files.map((file) => `<a target="_blank" rel="noopener" href="/api/finance/inquiry-files/${encodeURIComponent(file.id)}">📎 ${esc(file.file_name)}</a>`).join("")}</div>` : ""}
      ${inquiry.status !== "پیش‌نویس" && inquiry.status !== "مختومه" ? `<form class="inquiry-reply" data-inquiry-reply="${esc(inquiry.id)}"><label><span>پاسخ یا توضیح تکمیلی</span><textarea name="body" maxlength="4000" placeholder="پاسخ، توضیح یا درخواست مدرک را بنویسید"></textarea></label><label class="reply-file"><span>پیوست</span><input type="file" name="files" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx"></label><button type="submit">ارسال در همین پرونده</button></form>` : ""}
      <footer>${inquiry.status !== "مختومه" && inquiry.status !== "پیش‌نویس" ? `<button type="button" data-inquiry-status="نیازمند مدرک" data-inquiry-id="${esc(inquiry.id)}">نیازمند مدرک</button><button type="button" data-inquiry-status="مختومه" data-inquiry-id="${esc(inquiry.id)}">مختومه‌کردن</button>` : inquiry.status === "مختومه" ? `<button type="button" data-inquiry-status="در انتظار پاسخ" data-inquiry-id="${esc(inquiry.id)}">بازگشایی پرونده</button>` : ""}</footer>
    </article>`;
  }).join("") || empty("پرسش مستقلی مطابق این وضعیت ثبت نشده است.");
}

function renderControls() {
  const blockedProviderWork = state.p0Workspace?.actionCenter?.blockedWork || [];
  const unresolved = state.transactions.filter((row) => readiness(row).length || !state.attachments.some((file) => String(file.entity_id) === String(row.id))).slice(0, 10);
  const openQuestions = state.questions.filter((row) => row.status === "باز");
  const items = [
    ...blockedProviderWork.map((item) => ({ title:`${item.title} · ${item.provider}`, detail:`${item.vehicleLabel} · مبلغ نامعلوم / باز`, tone:"orange", providerWorkKey:item.providerWorkKey })),
    ...openQuestions.map((question) => ({ title:`پرسش تراکنش #${question.transaction_id}`, detail:`در انتظار ${question.assignee_name || question.assigned_to}`, tone:"orange", tab:"questions" })),
    ...unresolved.map((transaction) => ({ title:`تراکنش #${transaction.id} · ${transaction.transaction_type}`, detail:[...readiness(transaction), !state.attachments.some((file) => String(file.entity_id) === String(transaction.id)) ? "سند ندارد" : ""].filter(Boolean).join("، "), tone:"orange", tab:"review" })),
  ].slice(0, 14);
  $("#controlList").innerHTML = items.map((item) => `<button class="control-item" type="button" ${item.providerWorkKey ? `data-provider-review="${esc(item.providerWorkKey)}"` : `data-show-tab="${item.tab}"`}><span>${badge("!", item.tone)}</span><span><b>${esc(item.title)}</b><small>${esc(item.detail)}</small></span></button>`).join("") || empty("مورد باز مهمی وجود ندارد.");

  const ready = state.transactions.filter((row) => readiness(row).length === 0);
  const blocked = state.transactions.filter((row) => readiness(row).length > 0);
  $("#sepidarChecks").innerHTML = `<div class="row"><div><b>${ready.length.toLocaleString("fa-IR")} ردیف آماده کنترل</b><small>قطعی بانک، مبلغ ریالی و تأیید بررسی</small></div>${badge("آماده", "green")}</div><div class="row"><div><b>${blocked.length.toLocaleString("fa-IR")} ردیف دارای مانع</b><small>در CSV دلیل مانع هر ردیف جدا درج می‌شود.</small></div>${badge("نیازمند تکمیل", "orange")}</div>`;
}

function renderFinanceVehicles() {
  $("#financeVehicles").innerHTML = state.vehicles.map((vehicle) => {
    const transactions = state.transactions.filter((row) => String(row.vehicle_id || "") === String(vehicle.id));
    const total = transactions.reduce((sum, row) => sum + Number(row.amount_rial || 0), 0);
    return `<article class="v20-vehicle-card"><div class="v20-vehicle-card__head"><div><b>${esc(vehicle.name)}</b><small>${esc(vehicle.plate || "بدون پلاک")} · کد ${esc(vehicle.id)}</small></div>${badge(vehicle.status, Number(vehicle.sold) ? "" : "green")}</div><div class="v20-vehicle-card__facts"><span><b>موقعیت</b><br>${esc(vehicle.current_location || "نامشخص")}</span><span><b>مسئول</b><br>${esc(vehicle.current_responsible || "ثبت نشده")}</span><span><b>گردش ثبت‌شده</b><br>${toman(total)} · ${transactions.length.toLocaleString("fa-IR")} رکورد</span></div><div class="v20-vehicle-card__actions"><button type="button" data-finance-dossier="${esc(vehicle.id)}">پرونده کامل و هزینه‌ها</button></div></article>`;
  }).join("") || empty("خودرویی ثبت نشده است.");
}

function sourceLabel(link) {
  if (link.source_entity_type === "supplier_invoice") {
    const row = state.supplierInvoices.find((item) => String(item.id) === String(link.source_entity_id));
    return row ? `فاکتور ${row.supplier_name}${row.invoice_number ? ` · ${row.invoice_number}` : ""}` : `فاکتور ${link.source_entity_id}`;
  }
  const row = state.vehicleDeals.find((item) => String(item.id) === String(link.source_entity_id));
  return row ? `${row.deal_kind} ${row.vehicle_name} · ${row.counterparty}` : `معامله ${link.source_entity_id}`;
}

function renderReconciliations() {
  $("#reconciliationList").innerHTML = state.reconciliations.map((link) => `<article class="row"><div><b>${esc(sourceLabel(link))}</b><small>تراکنش #${Number(link.finance_transaction_id).toLocaleString("fa-IR")} · ${toman(link.applied_amount_rial)} · ${when(link.created_at)}</small>${link.reason ? `<p>${esc(link.reason)}</p>` : ""}<div class="badges">${badge(link.match_state, link.match_state === "لغوشده" ? "red" : "green")} ${badge(`ثبت: ${link.created_by}`)}</div></div>${link.match_state !== "لغوشده" ? `<button type="button" data-cancel-reconciliation="${esc(link.id)}">لغو غیرحذفی</button>` : ""}</article>`).join("") || empty("هنوز تخصیصی ثبت نشده است.");
}

function dossierItems(rows, renderRow, none) {
  return rows?.length ? `<ul>${rows.map((row) => `<li>${renderRow(row)}</li>`).join("")}</ul>` : empty(none);
}

async function showFinanceVehicleDossier(vehicleId) {
  const dialog = $("#vehicleDossierDialog");
  $("#vehicleDossierContent").innerHTML = '<div class="loading"><span class="spinner"></span><b>در حال خواندن پرونده مالی خودرو…</b></div>';
  dialog.showModal();
  try {
    const data = await api(`/api/vehicles/${encodeURIComponent(vehicleId)}/dossier`);
    const vehicle = data.vehicle;
    const stage = String(vehicle.lifecycle_stage || vehicle.status || "");
    const stages = ["خرید","پذیرش","آماده‌سازی","فروش","تحویل"];
    const activeStage = Math.max(0, stages.findIndex((item) => stage.includes(item)));
    const intake = data.intake || {};
    $("#vehicleDossierContent").innerHTML = `<header><div><h2>${esc(vehicle.name)} · ${esc(vehicle.plate || "بدون پلاک")}</h2><p>پرونده کامل عملیاتی و مالی · مشاهده مالی در حسابرسی ثبت می‌شود</p></div><button type="button" data-close-finance-dossier>×</button></header><div class="v20-dossier dossier-tabs-root"><div class="dossier-status-card"><div><b>${esc(vehicle.status)}</b><small>${esc(vehicle.current_location || "نامشخص")} · مسئول: ${esc(vehicle.current_responsible || "ثبت نشده")}</small></div>${badge(data.summary.nextAction || "بدون اقدام","orange")}</div><div class="dossier-progress">${stages.map((item,index)=>`<span class="${index<=activeStage?"done":""} ${index===activeStage?"current":""}"><i></i>${item}</span>`).join("")}</div><div class="v20-dossier__summary"><div><b>جمع دریافت</b><small>${toman(data.finance?.totals?.incomingRial)}</small></div><div><b>جمع پرداخت و هزینه</b><small>${toman(data.finance?.totals?.outgoingRial)}</small></div><div><b>وظایف باز</b><small>${Number(data.summary.openTaskCount).toLocaleString("fa-IR")} مورد</small></div><div><b>مدارک ناقص</b><small>${Number(data.summary.missingDocumentCount).toLocaleString("fa-IR")} مورد</small></div></div><nav class="dossier-tabbar">${[["overview","نمای کلی"],["intake","خرید و پذیرش"],["documents","استعلام و مدارک"],["movements","جابه‌جایی"],["work","دستورکارها"],["finance","قطعات و هزینه"],["files","فایل‌ها"],["history","تاریخچه"]].map(([id,label],index)=>`<button type="button" class="${index===0?"active":""}" data-dossier-tab="${id}">${label}</button>`).join("")}</nav><div class="dossier-panes"><section data-dossier-pane="overview"><h3>نمای کلی خودرو</h3><div class="dossier-facts"><span><b>مرحله</b>${esc(vehicle.lifecycle_stage || "نامشخص")}</span><span><b>اقدام بعدی</b>${esc(data.summary.nextAction || "بدون اقدام")}</span><span><b>مدل و رنگ</b>${esc(vehicle.model_year || "نامشخص")} · ${esc(vehicle.color || "نامشخص")}</span><span><b>آخرین گردش</b>${data.summary.latestMovement ? `${esc(data.summary.latestMovement.to_location)} · ${when(data.summary.latestMovement.created_at)}` : "ثبت نشده"}</span></div></section><section hidden data-dossier-pane="intake"><h3>خرید و پذیرش اولیه</h3>${data.intake ? `<div class="dossier-facts"><span><b>فروشنده</b>${esc(intake.seller_name || "ثبت نشده")}</span><span><b>تاریخ</b>${when(intake.purchase_date)}</span><span><b>بیمه</b>${when(intake.insurance_expires_at)}</span><span><b>یادداشت</b>${esc(intake.notes || "بدون توضیح")}</span></div>` : empty("فرم پذیرش اولیه‌ای ثبت نشده است.")}</section><section hidden data-dossier-pane="documents"><h3>اسناد، استعلام و بیمه</h3>${dossierItems([...(data.documents || []), ...(data.insurance || [])], (row) => `<b>${esc(row.document_type || row.policy_type)}</b> · ${esc(row.status)}${row.expires_at ? ` · انقضا ${when(row.expires_at)}` : ""}`, "مدرکی ثبت نشده است.")}</section><section hidden data-dossier-pane="movements"><h3>ورود، خروج و تحویل</h3>${dossierItems(data.movements, (row) => `${esc(row.from_location || "نامشخص")} ← ${esc(row.to_location)} · ${esc(row.handed_to || row.moved_by)} · ${when(row.created_at)}`, "گردشی ثبت نشده است.")}</section><section hidden data-dossier-pane="work"><h3>وظایف و دستورکارها</h3>${dossierItems([...(data.tasks || []), ...(data.workOrders || [])], (row) => `<b>${esc(row.title || row.service_type)}</b> · ${esc(row.assignee || row.contractor || "مسئول نامشخص")} · ${esc(row.status)}`, "موردی ثبت نشده است.")}</section><section hidden data-dossier-pane="finance"><h3>تراکنش‌ها، هزینه‌ها و پرداخت‌ها</h3><div class="dossier-money"><span>دریافت <b>${toman(data.finance?.totals?.incomingRial)}</b></span><span>پرداخت و هزینه <b>${toman(data.finance?.totals?.outgoingRial)}</b></span><span>خالص <b>${toman(data.finance?.totals?.netRial)}</b></span></div>${dossierItems(data.finance?.transactions, (row) => `<b>${esc(row.transaction_type)}</b> · ${toman(row.amount_rial)} · ${esc(row.counterparty || "طرف حساب نامشخص")} · ${when(row.occurred_at)} · ${esc(row.bank_status)}`, "تراکنشی برای این خودرو ثبت نشده است.")}</section><section hidden data-dossier-pane="files"><h3>فایل‌های پرونده</h3>${dossierItems(data.files, (row) => `<a href="${esc(row.url)}" target="_blank" rel="noopener">${esc(row.file_name)}</a> · ${esc(row.uploaded_by)}`, "فایلی ثبت نشده است.")}</section><section hidden data-dossier-pane="history"><h3>تاریخچه حسابرسی</h3>${dossierItems(data.history, (row) => `<b>${esc(row.action)}</b> · ${esc(row.actor)} · ${when(row.created_at)}`, "رویدادی ثبت نشده است.")}</section></div></div>`;
    const identityPane=$("#vehicleDossierContent [data-dossier-pane='intake']");
    if(identityPane&&data.identity){const identity=data.identity;identityPane.insertAdjacentHTML("beforeend",`<h3>هویت و الزامات ورود</h3><div class="dossier-facts"><span><b>شماره شاسی</b>${esc(identity.chassis_number||"ثبت نشده")}</span><span><b>شماره موتور</b>${esc(identity.engine_number||"ثبت نشده")}</span><span><b>مالکیت</b>${esc(identity.ownership_type||"نامشخص")}</span><span><b>تاریخ ورود</b>${when(identity.entry_date)}</span><span><b>سند مالکیت</b>${esc(identity.title_document_status||"نامشخص")}</span><span><b>وکالت/تعویض پلاک</b>${esc(identity.power_of_attorney_status||"نامشخص")}</span><span><b>معاینه فنی</b>${esc(identity.inspection_status||"نامشخص")}</span></div>`)}
    const masterWorkPane=$("#vehicleDossierContent [data-dossier-pane='work']");
    if(masterWorkPane)masterWorkPane.insertAdjacentHTML("beforeend",`<h3>سوابق عملیاتی فایل مادر</h3>${dossierItems(data.masterEvents || [],(row)=>`<b>${esc(row.event_type)}</b> · ${esc(row.description)} · ${esc(row.occurred_on || "تاریخ نامشخص")} · ${esc(row.record_state)}`,"رویداد رابطه‌مند قدیمی ثبت نشده است.")}`);
    const masterFinancePane=$("#vehicleDossierContent [data-dossier-pane='finance']");
    if(masterFinancePane)masterFinancePane.insertAdjacentHTML("beforeend",`<h3>مصرف و تحویل قطعات طبق فایل مادر</h3>${dossierItems(data.masterParts || [],(row)=>`<b>${esc(row.item_name)}</b> · ${esc(row.movement_type)} · ${Number(row.quantity||0).toLocaleString("fa-IR")} ${esc(row.unit || "")} · ${esc(row.occurred_on || "تاریخ نامشخص")}`,"مصرف قطعه‌ای در فایل مادر به این خودرو وصل نشده است.")}`);
    window.ParsacarDossier?.activate($("#vehicleDossierContent .dossier-tabs-root"));
    $("[data-close-finance-dossier]").onclick = () => dialog.close();
  } catch (error) {
    $("#vehicleDossierContent").innerHTML = `<header><div><h2>پرونده آماده نشد</h2><p>${esc(error.message)}</p></div><button type="button" data-close-finance-dossier>×</button></header>`;
    $("[data-close-finance-dossier]").onclick = () => dialog.close();
  }
}

function render() {
  renderMetrics();
  renderTransactions();
  renderFiles();
  renderInquiries();
  renderQuestions();
  renderControls();
  renderFinanceVehicles();
  renderReconciliations();
  renderFinanceContext();
}

function tehranDateTimeInput() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Tehran", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

async function load() {
  const [data, p0Workspace] = await Promise.all([api("/api/finance/bootstrap"), api("/api/p0/workspace")]);
  Object.assign(state, data);
  initializeP0Context(p0Workspace);
  state.p0Dossier = state.p0VehicleKey && state.p0CycleKey
    ? await api(`/api/p0/vehicle-workspace?vehicle=${encodeURIComponent(state.p0VehicleKey)}&cycle=${encodeURIComponent(state.p0CycleKey)}`) : null;
  $("#userName").textContent = data.profile.fullName;
  $("#userRole").textContent = data.profile.role;
  $("#vehicleSelect").innerHTML = '<option value="">بدون خودرو / نامشخص</option>' + data.vehicles.map((vehicle) => `<option value="${esc(vehicle.id)}">${esc(vehicle.name)} · ${esc(vehicle.plate || vehicle.id)}</option>`).join("");
  const contactNames=[...new Set([...data.contacts.map((contact)=>contact.display_name),...(data.masterSuppliers||[]).map((supplier)=>supplier.display_name)].filter(Boolean))];
  $("#contacts").innerHTML = contactNames.map((name) => `<option value="${esc(name)}">`).join("");
  $("#bankPrintIdentifier").innerHTML='<option value="">انتخاب از دفترچه شناسه‌های بانکی</option>'+(data.bankDirectory||[]).map((item)=>`<option value="${esc(item.identifier_value)}">${esc(item.bank_name||item.identifier_type||'بانک')} · ${esc(item.identifier_value)} · ${esc(item.resolved_owner_name||(Number(item.owner_count)>1?'مالک متعارض':'بدون نام'))}</option>`).join('');
  $("#questionAssignee").innerHTML = '<option value="">ثبت‌کننده تراکنش (خودکار)</option>' + data.recorders.map((person) => `<option value="${esc(person.id)}">${esc(person.full_name)}</option>`).join("");
  $("#inquiryRecipients").innerHTML = data.inquiryRespondents.map((person) => `<label><input type="checkbox" name="recipients" value="${esc(person.id)}" checked><span>${esc(person.fullName)}</span></label>`).join("");
  $("#inquiryVehicle").innerHTML = '<option value="">بدون اتصال به خودرو</option>' + data.vehicles.map((vehicle) => `<option value="${esc(vehicle.id)}">${esc(vehicle.name)} · ${esc(vehicle.plate || vehicle.id)}</option>`).join("");
  $("#inquiryTransaction").innerHTML = '<option value="">بدون اتصال به تراکنش</option>' + data.transactions.map((transaction) => `<option value="${transaction.id}">#${Number(transaction.id).toLocaleString("fa-IR")} · ${esc(transaction.transaction_type)} · ${toman(transaction.amount_rial)}</option>`).join("");
  const confirmedTransactions = data.transactions.filter((transaction) => transaction.bank_status === "قطعی طبق بانک" && transaction.review_status === "تأییدشده" && transaction.transaction_type !== "انتقال داخلی" && Number(transaction.amount_rial) > 0);
  $("#reconciliationTransaction").innerHTML = '<option value="">انتخاب تراکنش</option>' + confirmedTransactions.map((transaction) => `<option value="${transaction.id}">#${Number(transaction.id).toLocaleString("fa-IR")} · ${esc(transaction.transaction_type)} · ${toman(transaction.amount_rial)} · ${esc(transaction.counterparty || "بدون طرف حساب")}</option>`).join("");
  $("#reconciliationSource").innerHTML = '<option value="">انتخاب فاکتور یا معامله</option>' + data.supplierInvoices.map((invoice) => `<option value="supplier_invoice:${esc(invoice.id)}">فاکتور ${esc(invoice.supplier_name)} · ${toman(invoice.total_amount_rial)}</option>`).join("") + data.vehicleDeals.map((deal) => `<option value="vehicle_deal:${esc(deal.id)}">${esc(deal.deal_kind)} ${esc(deal.vehicle_name)} · ${toman(deal.total_price_rial)}</option>`).join("");
  render();
  $("#loading").hidden = true;
  $("#app").hidden = false;
}

function showTab(name) {
  $$(".tabs button").forEach((button) => button.classList.toggle("active", button.dataset.tab === name));
  $$(".pane").forEach((pane) => pane.classList.toggle("active", pane.id === `pane-${name}`));
  const hash = name === "overview" ? "" : `#${name}`;
  history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
  window.scrollTo({ top:Math.max(0, $(".tabs").offsetTop - 90), behavior:"smooth" });
}

function openTransaction() {
  $("#form").reset();
  $("#formError").hidden = true;
  $("#amountPreview").textContent = "مبلغ نامشخص مجاز است";
  $("#form [name='occurredAt']").value = tehranDateTimeInput();
  $("#backdrop").hidden = false;
  window.ParsacarDates?.syncAll();
}

function openQuestion(transactionId) {
  const transaction = state.transactions.find((row) => String(row.id) === String(transactionId));
  if (!transaction) return;
  $("#questionForm").reset();
  $("#questionForm [name='transactionId']").value = transaction.id;
  $("#questionContext").textContent = `تراکنش #${transaction.id} · ${transaction.transaction_type} · ثبت‌کننده: ${transaction.created_by}`;
  $("#questionError").hidden = true;
  $("#questionBackdrop").hidden = false;
}

function openInquiry() {
  $("#inquiryForm").reset();
  $("#inquiryError").hidden = true;
  $("#inquiryRecipients").querySelectorAll('input[type="checkbox"]').forEach((input) => { input.checked = true; });
  $("#inquiryBackdrop").hidden = false;
  window.ParsacarDates?.syncAll();
}

function setField(form, name, value) {
  const field = form.elements.namedItem(name);
  if (field) field.value = value ?? "";
}

function openDetails(transactionId) {
  const transaction = state.transactions.find((row) => String(row.id) === String(transactionId));
  if (!transaction) return;
  const form = $("#detailsForm");
  form.reset();
  setField(form, "transactionId", transaction.id);
  for (const [name, key] of Object.entries({ economicPurpose:"economic_purpose", serviceCategory:"service_category", settlementPeriod:"settlement_period", paymentMethod:"payment_method", documentStatus:"document_status", supplierMessageRef:"supplier_message_ref", sepidarAccountCode:"sepidar_account_code", sepidarPartyCode:"sepidar_party_code", rawDescription:"raw_description" })) setField(form, name, transaction[key]);
  if (!transaction.document_status) setField(form, "documentStatus", "بدون سند");
  $("#detailsContext").textContent = `تراکنش #${transaction.id} · ${transaction.transaction_type} · ${transaction.created_by}`;
  $("#detailsError").hidden = true;
  $("#detailsBackdrop").hidden = false;
}

async function uploadFiles(files, transactionId, vehicleId) {
  for (const file of files) {
    const form = new FormData();
    form.append("file", file);
    form.append("entityType", "finance_transaction");
    form.append("entityId", String(transactionId));
    if (vehicleId) form.append("vehicleId", vehicleId);
    await api("/api/attachments", { method:"POST", body:form }, 60000);
  }
}

$("#form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const payload = Object.fromEntries(formData.entries());
  const files = formData.getAll("files").filter((file) => file instanceof File && file.size);
  const raw = latin(payload.amount);
  if (raw && (!/^\d+(?:\.\d+)?$/.test(raw) || Number(raw) < 0)) {
    $("#formError").textContent = "مبلغ معتبر نیست";
    $("#formError").hidden = false;
    return;
  }
  payload.amountRial = raw === "" ? null : Number(raw) * (payload.amountUnit === "toman" ? 10 : 1);
  if (files.length && payload.documentStatus === "بدون سند") payload.documentStatus = "سند پیوست شد";
  delete payload.amount;
  delete payload.amountUnit;
  delete payload.files;
  $("#save").disabled = true;
  try {
    const data = await api("/api/finance/transactions", { method:"POST", body:JSON.stringify(payload) });
    await uploadFiles(files, data.transaction.id, payload.vehicleId);
    $("#backdrop").hidden = true;
    toast("تراکنش، منبع و اسناد آن ثبت شد.");
    await load();
    showTab("transactions");
  } catch (error) {
    $("#formError").textContent = error.message;
    $("#formError").hidden = false;
  } finally { $("#save").disabled = false; }
});

$("#detailsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const payload = Object.fromEntries(formData.entries());
  const transactionId = Number(payload.transactionId);
  const transaction = state.transactions.find((row) => Number(row.id) === transactionId);
  const files = formData.getAll("files").filter((file) => file instanceof File && file.size);
  if (files.length && payload.documentStatus === "بدون سند") payload.documentStatus = "سند پیوست شد";
  delete payload.transactionId;
  delete payload.files;
  const button = $("#detailsForm button.save");
  button.disabled = true;
  try {
    await api(`/api/finance/transactions/${transactionId}/details`, { method:"PATCH", body:JSON.stringify(payload) });
    await uploadFiles(files, transactionId, transaction?.vehicle_id);
    $("#detailsBackdrop").hidden = true;
    toast("جزئیات کنترلی و اسناد تراکنش تکمیل شد.");
    await load();
    showTab("transactions");
  } catch (error) {
    $("#detailsError").textContent = error.message;
    $("#detailsError").hidden = false;
  } finally { button.disabled = false; }
});

$("#questionForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  payload.transactionId = Number(payload.transactionId);
  $("#questionForm button.save").disabled = true;
  try {
    await api("/api/finance/questions", { method:"POST", body:JSON.stringify(payload) });
    $("#questionBackdrop").hidden = true;
    toast("پرسش ثبت و اعلان برای پاسخ‌گو ارسال شد.");
    await load();
    showTab("questions");
  } catch (error) {
    $("#questionError").textContent = error.message;
    $("#questionError").hidden = false;
  } finally { $("#questionForm button.save").disabled = false; }
});

$("#inquiryForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = new FormData(form);
  payload.delete("intent");
  payload.set("status", event.submitter?.value === "draft" ? "پیش‌نویس" : "ارسال‌شده");
  const rawAmount = latin(payload.get("amountToman"));
  if (rawAmount && !/^\d+(?:\.\d+)?$/.test(rawAmount)) {
    $("#inquiryError").textContent = "مبلغ احتمالی معتبر نیست";
    $("#inquiryError").hidden = false;
    return;
  }
  payload.set("amountToman", rawAmount);
  const buttons = [...form.querySelectorAll('button[type="submit"]')];
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await api("/api/finance/inquiries", { method:"POST", body:payload }, 90000);
    $("#inquiryBackdrop").hidden = true;
    toast(event.submitter?.value === "draft" ? "پیش‌نویس پرسش ذخیره شد." : "پرسش ثبت شد و برای پاسخ‌گو اعلان فرستاده شد.");
    await load();
    showTab("questions");
  } catch (error) {
    $("#inquiryError").textContent = error.message;
    $("#inquiryError").hidden = false;
  } finally { buttons.forEach((button) => { button.disabled = false; }); }
});

async function replyToInquiry(form) {
  const inquiryId = form.dataset.inquiryReply;
  const payload = new FormData(form);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api(`/api/finance/inquiries/${encodeURIComponent(inquiryId)}/messages`, { method:"POST", body:payload }, 90000);
    toast("پیام و مدارک در همان پرونده ثبت شد.");
    await load();
    showTab("questions");
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
}

async function setInquiryStatus(inquiryId, status) {
  try {
    await api(`/api/finance/inquiries/${encodeURIComponent(inquiryId)}`, { method:"PATCH", body:JSON.stringify({ status }) });
    toast(`وضعیت پرونده به «${status}» تغییر کرد.`);
    await load();
    showTab("questions");
  } catch (error) { toast(error.message, true); }
}

async function patchTransaction(id) {
  const bankStatus = $(`[data-bank="${id}"]`)?.value;
  const reviewStatus = $(`[data-review="${id}"]`)?.value;
  try {
    await api(`/api/finance/transactions/${id}`, { method:"PATCH", body:JSON.stringify({ bankStatus, reviewStatus }) });
    toast("وضعیت کنترل و تاریخچه تغییر ثبت شد.");
    await load();
  } catch (error) { toast(error.message, true); }
}

$("#reconciliationForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const separator = String(data.source || "").indexOf(":");
  const amount = latin(data.amountToman);
  const error = $("#reconciliationError");
  if (separator < 1 || !/^\d+(?:\.\d+)?$/.test(amount) || !(Number(amount) > 0)) { error.textContent = "منبع و مبلغ مثبت معتبر الزامی است"; error.hidden = false; return; }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/finance/reconciliations", { method:"POST", body:JSON.stringify({ transactionId:Number(data.transactionId), sourceEntityType:data.source.slice(0, separator), sourceEntityId:data.source.slice(separator + 1), appliedAmountRial:Math.round(Number(amount) * 10), reason:data.reason }) });
    form.reset(); error.hidden = true; toast("تخصیص بانکی ثبت و در سابقه حسابرسی نگهداری شد."); await load(); showTab("allocations");
  } catch (requestError) { error.textContent = requestError.message; error.hidden = false; }
  finally { button.disabled = false; }
});

async function cancelReconciliation(id) {
  const reason = prompt("دلیل لغو این تخصیص را بنویسید. رکورد حذف نخواهد شد:");
  if (!reason?.trim()) return;
  try { await api(`/api/finance/reconciliations/${encodeURIComponent(id)}`, { method:"PATCH", body:JSON.stringify({ reason }) }); toast("تخصیص بدون حذف سابقه لغو شد."); await load(); showTab("allocations"); }
  catch (error) { toast(error.message, true); }
}

function exportSepidar() {
  const link = document.createElement("a");
  link.href = "/api/finance/sepidar-control-export.csv";
  link.download = "parsacar-sepidar-control.csv";
  document.body.append(link);
  link.click();
  link.remove();
  toast("خروجی کنترل سپیدار در حال دریافت است.");
}

document.addEventListener("click", (event) => {
  const open = event.target.closest('[data-open="transaction"]');
  if (open) openTransaction();
  const tab = event.target.closest("[data-show-tab]");
  if (tab) showTab(tab.dataset.showTab);
  const ask = event.target.closest("[data-ask]");
  if (ask) openQuestion(ask.dataset.ask);
  const details = event.target.closest("[data-details]");
  if (details) openDetails(details.dataset.details);
  const status = event.target.closest("[data-inquiry-status]");
  if (status) setInquiryStatus(status.dataset.inquiryId, status.dataset.inquiryStatus);
  const reconciliation = event.target.closest("[data-cancel-reconciliation]");
  if (reconciliation) cancelReconciliation(reconciliation.dataset.cancelReconciliation);
  const providerReview = event.target.closest("[data-provider-review]");
  if (providerReview) openProviderReview(providerReview.dataset.providerReview);
});
document.addEventListener("submit", (event) => {
  const reply = event.target.closest("[data-inquiry-reply]");
  if (!reply) return;
  event.preventDefault();
  replyToInquiry(reply);
});
document.addEventListener("change", (event) => {
  if (event.target.matches("[data-bank],[data-review]")) patchTransaction(event.target.dataset.bank || event.target.dataset.review);
});
$(".tabs").addEventListener("click", (event) => { const button = event.target.closest("[data-tab]"); if (button) showTab(button.dataset.tab); });
$("#financeVehicles").addEventListener("click", (event) => { const button = event.target.closest("[data-finance-dossier]"); if (button) showFinanceVehicleDossier(button.dataset.financeDossier); });
$("#vehicleDossierDialog").addEventListener("click", (event) => { if (event.target === $("#vehicleDossierDialog")) $("#vehicleDossierDialog").close(); });
$("#search").addEventListener("input", renderTransactions);
$("#questionFilter").addEventListener("change", renderInquiries);
$("#newInquiry").onclick = openInquiry;
$("#close").onclick = $("#cancel").onclick = () => { $("#backdrop").hidden = true; };
$("#questionClose").onclick = $("#questionCancel").onclick = () => { $("#questionBackdrop").hidden = true; };
$("#detailsClose").onclick = $("#detailsCancel").onclick = () => { $("#detailsBackdrop").hidden = true; };
$("#inquiryClose").onclick = $("#inquiryCancel").onclick = () => { $("#inquiryBackdrop").hidden = true; };
$("#backdrop").onclick = (event) => { if (event.target === $("#backdrop")) $("#backdrop").hidden = true; };
$("#questionBackdrop").onclick = (event) => { if (event.target === $("#questionBackdrop")) $("#questionBackdrop").hidden = true; };
$("#detailsBackdrop").onclick = (event) => { if (event.target === $("#detailsBackdrop")) $("#detailsBackdrop").hidden = true; };
$("#inquiryBackdrop").onclick = (event) => { if (event.target === $("#inquiryBackdrop")) $("#inquiryBackdrop").hidden = true; };
$("#form [name='amount']").oninput = $("#form [name='amountUnit']").onchange = () => {
  const raw = latin($("#form [name='amount']").value);
  if (!raw || Number.isNaN(Number(raw))) { $("#amountPreview").textContent = "مبلغ نامشخص مجاز است"; return; }
  const rial = Number(raw) * ($("#form [name='amountUnit']").value === "toman" ? 10 : 1);
  $("#amountPreview").textContent = `${toman(rial)} · ${rial.toLocaleString("fa-IR")} ریال`;
};
$("#p0FinanceVehicleSelect").addEventListener("change", (event) => changeP0Vehicle(event.target.value).catch((error) => toast(error.message, true)));
$("#p0FinanceCycleSelect").addEventListener("change", (event) => changeP0Cycle(event.target.value).catch((error) => toast(error.message, true)));
$("#providerReviewForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const raw = latin(new FormData(form).get("declaredAmountToman"));
  const amountRial = Math.round(Number(raw) * 10);
  if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isSafeInteger(amountRial) || amountRial <= 0) {
    $("#providerReviewError").textContent = "مبلغ اعلامی مثبت و معتبر الزامی است";
    $("#providerReviewError").hidden = false;
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api(`/api/p0/provider-work/${encodeURIComponent(state.focusedProviderWorkKey)}/financial-review`, {
      method:"POST",
      headers:{ "content-type":"application/json", "idempotency-key":crypto.randomUUID() },
      body:JSON.stringify({ declaredAmountRial:amountRial }),
    });
    $("#providerReviewBackdrop").hidden = true;
    state.focusedProviderWorkKey = "";
    toast("مبلغ اعلامی ثبت شد؛ هیچ پرداخت یا تراکنش بانکی ایجاد نشد.");
    await load();
  } catch (error) { $("#providerReviewError").textContent = error.message; $("#providerReviewError").hidden = false; }
  finally { button.disabled = false; }
});
$("#providerReviewClose").onclick = $("#providerReviewCancel").onclick = () => { $("#providerReviewBackdrop").hidden = true; state.focusedProviderWorkKey = ""; };
$("#providerReviewBackdrop").onclick = (event) => { if (event.target === $("#providerReviewBackdrop")) { $("#providerReviewBackdrop").hidden = true; state.focusedProviderWorkKey = ""; } };
$("#sepidarExport").onclick = $("#sepidarExportSecondary").onclick = exportSepidar;
$("#openBankPrint").onclick=()=>{const value=$("#bankPrintIdentifier").value;if(!value){toast("ابتدا حساب، کارت یا شبا را انتخاب کنید.",true);return}window.open(`/bank-print-v20?identifier=${encodeURIComponent(value)}`,"_blank","noopener")};
$("#logout").onclick = async (event) => { event.preventDefault(); try { await api("/api/auth/logout", { method:"POST", body:"{}" }); } finally { location.replace("/"); } };

function clock() {
  $("#clock").textContent = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday:"long", year:"numeric", month:"long", day:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false, timeZone:"Asia/Tehran" }).format(new Date());
}

function showLoadError(error) {
  $("#app").hidden = true;
  const loading = $("#loading");
  loading.hidden = false;
  loading.classList.add("load-error");
  loading.innerHTML = `<b>مرکز مالی آماده نشد</b><small>${esc(error.message)}</small><button id="retryLoad" type="button">تلاش دوباره</button>`;
  $("#retryLoad").onclick = () => location.reload();
}

clock();
setInterval(clock, 1000);
load().then(() => {
  const target = location.hash.replace("#", "");
  if (["overview", "transactions", "vehicles", "review", "allocations", "files", "questions", "bankprint", "sepidar"].includes(target)) showTab(target);
  if (target === "new") openTransaction();
}).catch(showLoadError);
