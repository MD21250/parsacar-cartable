const state = { profile:null, transactions:[], vehicles:[], contacts:[], attachments:[], questions:[], recorders:[], filter:"" };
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
function bankTone(status) { return status === "قطعی طبق بانک" ? "green" : status === "لغوشده" ? "red" : "orange"; }
function readiness(transaction) {
  const blockers = [];
  if (transaction.amount_rial === null || transaction.amount_rial === undefined) blockers.push("مبلغ نامشخص");
  if (transaction.bank_status !== "قطعی طبق بانک") blockers.push("بانک قطعی نیست");
  if (transaction.review_status !== "تأییدشده") blockers.push("کنترل نشده");
  if (transaction.transaction_type === "انتقال داخلی") blockers.push("انتقال داخلی");
  if (!transaction.economic_purpose) blockers.push("هدف اقتصادی نامشخص");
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
  return `<article class="row finance-row" data-transaction="${transaction.id}">
    <div class="row-main">
      <div class="row-title"><b>${esc(transaction.transaction_type)} · ${toman(transaction.amount_rial)}</b><span>#${Number(transaction.id).toLocaleString("fa-IR")}</span></div>
      <small>${when(transaction.occurred_at)} · ${esc(transaction.counterparty || "طرف حساب نامشخص")}${transaction.vehicle_name ? ` · ${esc(transaction.vehicle_name)} (${esc(transaction.vehicle_id)})` : ""}</small>
      ${compact ? "" : `<small>${esc(transaction.source_account || "مبدأ نامشخص")} ← ${esc(transaction.destination_account || "مقصد نامشخص")}${transaction.tracking_ref ? ` · پیگیری ${esc(transaction.tracking_ref)}` : ""}</small>`}
      ${transaction.description ? `<p class="row-description">${esc(transaction.description)}</p>` : ""}
      ${transaction.economic_purpose ? `<small><b>هدف:</b> ${esc(transaction.economic_purpose)}${transaction.service_category ? ` · ${esc(transaction.service_category)}` : ""}${transaction.settlement_period ? ` · دوره ${esc(transaction.settlement_period)}` : ""}</small>` : ""}
      <div class="badges">${badge(transaction.bank_status, bankTone(transaction.bank_status))} ${badge(transaction.review_status)} ${badge(transaction.document_status || "بدون سند")} ${badge(transaction.source_type)} ${badge(`ثبت: ${transaction.created_by}`)} ${controls.length ? badge("مانع سپیدار", "orange") : badge("آماده کنترل سپیدار", "green")}</div>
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
  const filter = $("#questionFilter").value;
  const questions = state.questions.filter((question) => !filter || question.status === filter);
  $("#questionList").innerHTML = questions.map((question) => `<article class="row question-row"><div><div class="row-title"><b>تراکنش #${Number(question.transaction_id).toLocaleString("fa-IR")} · ${esc(question.transaction_type)}</b>${badge(question.status, question.status === "باز" ? "orange" : "green")}</div><small>از ${esc(question.asker_name || question.asked_by)} به ${esc(question.assignee_name || question.assigned_to)} · ${when(question.created_at)}</small><p><b>پرسش:</b> ${esc(question.question)}</p>${question.answer ? `<div class="answer"><b>پاسخ ${esc(question.answerer_name || "")}: </b>${esc(question.answer)}</div>` : `<div class="awaiting">در انتظار پاسخ و اعلان ثبت‌کننده</div>`}</div></article>`).join("") || empty("پرسشی مطابق فیلتر وجود ندارد.");
}

function renderControls() {
  const unresolved = state.transactions.filter((row) => readiness(row).length || !state.attachments.some((file) => String(file.entity_id) === String(row.id))).slice(0, 10);
  const openQuestions = state.questions.filter((row) => row.status === "باز");
  const items = [
    ...openQuestions.map((question) => ({ title:`پرسش تراکنش #${question.transaction_id}`, detail:`در انتظار ${question.assignee_name || question.assigned_to}`, tone:"orange", tab:"questions" })),
    ...unresolved.map((transaction) => ({ title:`تراکنش #${transaction.id} · ${transaction.transaction_type}`, detail:[...readiness(transaction), !state.attachments.some((file) => String(file.entity_id) === String(transaction.id)) ? "سند ندارد" : ""].filter(Boolean).join("، "), tone:"orange", tab:"review" })),
  ].slice(0, 14);
  $("#controlList").innerHTML = items.map((item) => `<button class="control-item" type="button" data-show-tab="${item.tab}"><span>${badge("!", item.tone)}</span><span><b>${esc(item.title)}</b><small>${esc(item.detail)}</small></span></button>`).join("") || empty("مورد باز مهمی وجود ندارد.");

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
    $("#vehicleDossierContent").innerHTML = `<header><div><h2>${esc(vehicle.name)} · ${esc(vehicle.plate)}</h2><p>پرونده عملیاتی و مالی خودرو · دسترسی ثبت‌شده در تاریخچه حسابرسی</p></div><button type="button" data-close-finance-dossier>×</button></header><div class="v20-dossier"><div class="v20-dossier__summary"><div><b>وضعیت و موقعیت</b><small>${esc(vehicle.status)} · ${esc(vehicle.current_location || "نامشخص")}</small></div><div><b>مسئول و اقدام بعدی</b><small>${esc(vehicle.current_responsible || "ثبت نشده")} · ${esc(data.summary.nextAction || "بدون اقدام")}</small></div><div><b>جمع دریافت</b><small>${toman(data.finance?.totals?.incomingRial)}</small></div><div><b>جمع پرداخت و هزینه</b><small>${toman(data.finance?.totals?.outgoingRial)}</small></div></div><section><h3>ورود، خروج و تحویل</h3>${dossierItems(data.movements, (row) => `${esc(row.from_location || "نامشخص")} ← ${esc(row.to_location)} · ${esc(row.handed_to || row.moved_by)} · ${when(row.created_at)}`, "گردشی ثبت نشده است.")}</section><section><h3>اسناد و بیمه</h3>${dossierItems([...(data.documents || []), ...(data.insurance || [])], (row) => `<b>${esc(row.document_type || row.policy_type)}</b> · ${esc(row.status)}${row.expires_at ? ` · انقضا ${when(row.expires_at)}` : ""}`, "مدرکی ثبت نشده است.")}</section><section><h3>تراکنش‌ها، هزینه‌ها و پرداخت‌ها</h3>${dossierItems(data.finance?.transactions, (row) => `<b>${esc(row.transaction_type)}</b> · ${toman(row.amount_rial)} · ${esc(row.counterparty || "طرف حساب نامشخص")} · ${when(row.occurred_at)} · ${esc(row.bank_status)}`, "تراکنشی برای این خودرو ثبت نشده است.")}</section><section><h3>وظایف و دستورکارها</h3>${dossierItems([...(data.tasks || []), ...(data.workOrders || [])], (row) => `<b>${esc(row.title || row.service_type)}</b> · ${esc(row.assignee || row.contractor || "مسئول نامشخص")} · ${esc(row.status)}`, "موردی ثبت نشده است.")}</section><section><h3>فایل‌های پرونده</h3>${dossierItems(data.files, (row) => `<a href="${esc(row.url)}" target="_blank" rel="noopener">${esc(row.file_name)}</a> · ${esc(row.uploaded_by)}`, "فایلی ثبت نشده است.")}</section></div>`;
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
  renderQuestions();
  renderControls();
  renderFinanceVehicles();
}

function tehranDateTimeInput() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Tehran", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

async function load() {
  const data = await api("/api/finance/bootstrap");
  Object.assign(state, data);
  $("#userName").textContent = data.profile.fullName;
  $("#userRole").textContent = data.profile.role;
  $("#vehicleSelect").innerHTML = '<option value="">بدون خودرو / نامشخص</option>' + data.vehicles.map((vehicle) => `<option value="${esc(vehicle.id)}">${esc(vehicle.name)} · ${esc(vehicle.plate || vehicle.id)}</option>`).join("");
  $("#contacts").innerHTML = data.contacts.map((contact) => `<option value="${esc(contact.display_name)}">`).join("");
  $("#questionAssignee").innerHTML = '<option value="">ثبت‌کننده تراکنش (خودکار)</option>' + data.recorders.map((person) => `<option value="${esc(person.id)}">${esc(person.full_name)}</option>`).join("");
  render();
  $("#loading").hidden = true;
  $("#app").hidden = false;
}

function showTab(name) {
  $$(".tabs button").forEach((button) => button.classList.toggle("active", button.dataset.tab === name));
  $$(".pane").forEach((pane) => pane.classList.toggle("active", pane.id === `pane-${name}`));
  history.replaceState(null, "", name === "overview" ? location.pathname : `#${name}`);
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

async function patchTransaction(id) {
  const bankStatus = $(`[data-bank="${id}"]`)?.value;
  const reviewStatus = $(`[data-review="${id}"]`)?.value;
  try {
    await api(`/api/finance/transactions/${id}`, { method:"PATCH", body:JSON.stringify({ bankStatus, reviewStatus }) });
    toast("وضعیت کنترل و تاریخچه تغییر ثبت شد.");
    await load();
  } catch (error) { toast(error.message, true); }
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
});
document.addEventListener("change", (event) => {
  if (event.target.matches("[data-bank],[data-review]")) patchTransaction(event.target.dataset.bank || event.target.dataset.review);
});
$(".tabs").addEventListener("click", (event) => { const button = event.target.closest("[data-tab]"); if (button) showTab(button.dataset.tab); });
$("#financeVehicles").addEventListener("click", (event) => { const button = event.target.closest("[data-finance-dossier]"); if (button) showFinanceVehicleDossier(button.dataset.financeDossier); });
$("#vehicleDossierDialog").addEventListener("click", (event) => { if (event.target === $("#vehicleDossierDialog")) $("#vehicleDossierDialog").close(); });
$("#search").addEventListener("input", renderTransactions);
$("#questionFilter").addEventListener("change", renderQuestions);
$("#close").onclick = $("#cancel").onclick = () => { $("#backdrop").hidden = true; };
$("#questionClose").onclick = $("#questionCancel").onclick = () => { $("#questionBackdrop").hidden = true; };
$("#detailsClose").onclick = $("#detailsCancel").onclick = () => { $("#detailsBackdrop").hidden = true; };
$("#backdrop").onclick = (event) => { if (event.target === $("#backdrop")) $("#backdrop").hidden = true; };
$("#questionBackdrop").onclick = (event) => { if (event.target === $("#questionBackdrop")) $("#questionBackdrop").hidden = true; };
$("#detailsBackdrop").onclick = (event) => { if (event.target === $("#detailsBackdrop")) $("#detailsBackdrop").hidden = true; };
$("#form [name='amount']").oninput = $("#form [name='amountUnit']").onchange = () => {
  const raw = latin($("#form [name='amount']").value);
  if (!raw || Number.isNaN(Number(raw))) { $("#amountPreview").textContent = "مبلغ نامشخص مجاز است"; return; }
  const rial = Number(raw) * ($("#form [name='amountUnit']").value === "toman" ? 10 : 1);
  $("#amountPreview").textContent = `${toman(rial)} · ${rial.toLocaleString("fa-IR")} ریال`;
};
$("#sepidarExport").onclick = $("#sepidarExportSecondary").onclick = exportSepidar;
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
  if (["overview", "transactions", "vehicles", "review", "files", "questions", "sepidar"].includes(target)) showTab(target);
  if (target === "new") openTransaction();
}).catch(showLoadError);
