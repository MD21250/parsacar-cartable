const app = document.querySelector("#r1-g03-app");
const main = document.querySelector("#r1g03-main");
const params = new URLSearchParams(location.search);
let cycleId = (params.get("cycle") || "").trim();
const state = { authority: null, data: null, busy: false };

const esc = (value) => String(value ?? "").replace(/[&<>"]/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
})[character]);
const id = (value) => `<bdi class="r1g03-id" dir="ltr">${esc(value)}</bdi>`;
const money = (value) => value == null ? "نامشخص"
  : `${new Intl.NumberFormat("fa-IR").format(Number(value))} ریال`;

async function apiJson(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store",
      signal: controller.signal, ...options,
      headers: { "content-type": "application/json", ...(options.headers || {}) } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body?.error?.message || "پاسخ معتبر از سرور دریافت نشد");
      error.code = body?.error?.code || "R1_REQUEST_FAILED";
      error.status = response.status;
      throw error;
    }
    return body;
  } finally { clearTimeout(timer); }
}

function shell(content) {
  main.innerHTML = `<div class="r1g05-shell"><header class="r1g05-header">
    <div><p class="r1g05-eyebrow">پرداخت و اصلاح مالی</p><h1>پرداخت شخص ثالث و اصلاح مالی</h1>
    <p>خریدار، پرداخت‌کننده و صاحب حساب جدا می‌مانند؛ اثر اشتباه حذف نمی‌شود و فقط با reversal قابل‌ردیابی خنثی می‌شود.</p></div>
    <nav class="r1g03-actions" aria-label="پیوندهای پرونده">
      <a class="r1g05-button r1g05-button--secondary" href="/">میز کار</a>
      ${cycleId ? `<a class="r1g05-button r1g05-button--secondary" href="/r1-g05-v20?cycle=${encodeURIComponent(cycleId)}">Financial Spine</a>` : ""}
    </nav></header><div id="r1g03-message" aria-live="polite"></div>${content}</div>`;
  app.setAttribute("aria-busy", "false");
}

function panel(kind, title, detail, retry = false) {
  return `<section class="${kind === "forbidden" ? "r1g05-forbidden" : "r1g05-panel"}" data-state="${esc(kind)}">
    <h2>${esc(title)}</h2><p>${esc(detail || "")}</p>${retry
      ? '<button class="r1g05-button" type="button" data-action="refresh">تلاش دوباره</button>' : ""}</section>`;
}

function chooser() {
  return `<section class="r1g05-panel"><h2>انتخاب Ownership Cycle</h2>
    <p>شناسه دقیق چرخه را وارد کنید؛ پلاک یا نام خودرو جایگزین هویت چرخه نیست.</p>
    <form class="r1g05-form" data-form="cycle"><label>شناسه چرخه
      <input name="cycle" required autocomplete="off" dir="ltr"></label>
      <button class="r1g05-button" type="submit">باز کردن پرونده</button></form></section>`;
}

function view(data) {
  const relation = data.relationship;
  const totals = data.totals;
  const writeNotice = data.capabilities.write ? "" : panel("readonly", "نمای فقط‌خواندنی",
    "اختیار ثبت برای این نقش از Backend صادر نشده است.");
  return `${writeNotice}${summary(data)}${actionPanel(data)}${obligationTrace(relation, totals)}
    ${bankTrace(data.bankEffects, totals)}${partyTrace(relation)}
    <p class="r1g05-meta">as_of: ${id(data.asOf)} · state: ${id(data.stateRevision)} · schema: ${id(data.schemaVersion)}</p>`;
}

function summary(data) {
  const totals = data.totals || {};
  return `<section class="r1g03-grid" aria-label="خلاصه canonical">
    <article class="r1g03-card" id="FIN-Q-BANK-001"><span>اثر خالص original + reversal</span><strong>${money(totals.originalReversalNetRial)}</strong></article>
    <article class="r1g03-card" id="FIN-Q-ALLOC-001"><span>تخصیص معتبر</span><strong>${money(totals.allocatedAmountRial)}</strong></article>
    <article class="r1g03-card" id="FIN-Q-PARTY-001"><span>مانده تعهد خریدار</span><strong>${money(totals.obligationResidualRial)}</strong></article>
    <article class="r1g03-card"><span>سود canonical خودرو</span><strong>${money(totals.vehicleProfitRial)}</strong></article>
  </section>`;
}

function actionPanel(data) {
  const next = data.action.next;
  if (!data.action.available || next === "complete" || next === "closed" || next === "blocked") {
    const detail = next === "complete" ? "گردش G03 کامل است؛ بستن چرخه فقط از دروازه G05 انجام می‌شود."
      : next === "closed" ? "چرخه با رسید canonical بسته شده و تغییر عادی دیگری مجاز نیست."
        : next === "blocked" ? "ترتیب canonical با وضعیت مورد انتظار منطبق نیست؛ بررسی مالی لازم است."
          : "Backend برای این نقش فرمان نوشتن صادر نکرده است.";
    return panel(next === "complete" ? "success" : "readonly", "وضعیت اقدام", detail);
  }
  const forms = {
    linkPayer: relationshipForm(data),
    recordErroneousBankFact: bankForm(data, "erroneous"),
    reverseErroneousBankFact: reversalForm(data),
    recordValidBankFact: bankForm(data, "valid"),
    allocateValidPayment: allocationForm(data),
  };
  return `<section class="r1g05-panel"><div class="r1g03-heading"><div><p class="r1g05-eyebrow">فرمان بعدی از Backend</p>
    <h2>${esc(actionLabel(next))}</h2></div><button class="r1g05-button r1g05-button--secondary" data-action="refresh" type="button">تازه‌سازی</button></div>
    ${forms[next] || ""}</section>`;
}

function relationshipForm(data) {
  const parties = data.action.partyCandidates;
  const events = data.action.eventCandidates;
  const accounts = data.action.accountCandidates;
  const options = (rows, label) => rows.map((row) => `<option value="${esc(row.id)}">${esc(row[label])} · ${esc(row.id)}</option>`).join("");
  return `<form class="r1g05-form" data-form="relationship">
    <label>رویداد فروش canonical<select name="eventId" required><option value="">انتخاب کنید</option>${options(events, "title")}</select></label>
    <label>خریدار Party A<select name="buyerPartyId" required><option value="">انتخاب کنید</option>${options(parties, "name")}</select></label>
    <label>پرداخت‌کننده شخص ثالث Party C<select name="payerPartyId" required><option value="">انتخاب کنید</option>${options(parties, "name")}</select></label>
    <label>صاحب حساب دریافت‌کننده<select name="recipientPartyId" required><option value="">انتخاب کنید</option>${options(parties, "name")}</select></label>
    <label>حساب پایلوت<select name="accountId" required><option value="">انتخاب کنید</option>${options(accounts, "displayName")}</select></label>
    <label>مبلغ تعهد فروش (ریال)<input name="amountRial" type="number" min="1" step="1" required></label>
    <label>تاریخ فروش<input name="businessOccurredOn" type="date" required></label>
    <label>مرجع اجازه پرداخت شخص ثالث<input name="authorizationReference" required></label>
    <label>مرجع منبع تعهد<input name="sourceReference" required></label>
    <button class="r1g05-button" type="submit">بازبینی و ثبت رابطه و تعهد</button></form>`;
}

function bankForm(data, kind) {
  const amount = data.totals?.receivableAmountRial || "";
  return `<form class="r1g05-form" data-form="${kind === "valid" ? "valid" : "erroneous"}">
    <label>مبلغ دقیق (ریال)<input name="amountRial" type="number" min="1" step="1" value="${esc(amount)}" required></label>
    <label>تاریخ ثبت بانک<input name="postingAt" type="date" required></label>
    <label>مرجع مستقل بانک<input name="sourceReference" required></label>
    <button class="r1g05-button" type="submit">${kind === "valid" ? "بازبینی و ثبت پرداخت معتبر" : "بازبینی و ثبت اثر اشتباه"}</button></form>`;
}

function reversalForm() {
  return `<form class="r1g05-form" data-form="reversal">
    <label>تاریخ برگشت<input name="postingAt" type="date" required></label>
    <label>مرجع اصلاح<input name="sourceReference" required></label>
    <label>دلیل صریح برگشت<input name="reasonCode" required></label>
    <button class="r1g05-button" type="submit">بازبینی و ثبت reversal غیرقابل‌حذف</button></form>`;
}

function allocationForm(data) {
  return `<form class="r1g05-form" data-form="allocation">
    <label>مبلغ تخصیص (ریال)<input name="amountRial" type="number" min="1" step="1" value="${esc(data.totals?.receivableAmountRial || "")}" required></label>
    <label>دلیل تخصیص<input name="reason" value="تخصیص پرداخت معتبر شخص ثالث به تعهد فروش همان چرخه" required></label>
    <button class="r1g05-button" type="submit">بازبینی و تخصیص نهایی</button></form>`;
}

function obligationTrace(relation, totals) {
  if (!relation) return panel("empty", "تعهد فروش G03 هنوز ساخته نشده", "رابطه خریدار و پرداخت‌کننده پس از فرمان اول ظاهر می‌شود.");
  return `<section class="r1g05-panel" id="FTR-T-OBL-001"><p class="r1g05-eyebrow">FTR-T-OBL-001</p><h2>تعهد فروش و residual</h2>
    <div class="r1g05-table-wrap"><table><thead><tr><th>تعهد</th><th>مبلغ</th><th>تخصیص</th><th>مانده</th><th>وضعیت</th></tr></thead><tbody><tr>
      <td>${id(relation.obligationId)}</td><td>${money(totals.receivableAmountRial)}</td>
      <td>${money(totals.allocatedAmountRial)}</td><td>${money(totals.obligationResidualRial)}</td>
      <td>${esc(relation.obligationEffectiveState)}</td></tr></tbody></table></div></section>`;
}

function bankTrace(rows, totals) {
  const body = rows.map((row) => `<tr><td>${esc(effectLabel(row.kind))}</td><td>${id(row.bankFactId)}</td>
    <td>${esc(row.direction)}</td><td>${money(row.amountRial)}</td><td>${money(row.accountEffectRial)}</td>
    <td>${esc(row.effectiveState)}</td><td>${row.reversalOfBankFactId ? id(row.reversalOfBankFactId) : "—"}</td>
    <td>${esc(row.reasonCode || "—")}</td><td>${esc(row.recordedAt)}</td></tr>`).join("");
  return `<section class="r1g05-panel" id="FTR-T-BANK-001"><div class="r1g03-heading"><div><p class="r1g05-eyebrow">FTR-T-BANK-001</p>
    <h2>original / reversal / valid</h2></div><strong class="${totals?.originalReversalNetRial === 0 ? "r1g03-net-zero" : "r1g03-warning"}">
    خالص اصل و برگشت: ${money(totals?.originalReversalNetRial)}</strong></div>
    ${rows.length ? `<div class="r1g05-table-wrap"><table><thead><tr><th>نقش</th><th>Bank Fact</th><th>جهت</th><th>مبلغ</th><th>اثر حساب</th><th>effective</th><th>برگشتِ</th><th>دلیل</th><th>زمان ثبت</th></tr></thead><tbody>${body}</tbody></table></div>`
      : "<p>هنوز اثر بانکی برای این رابطه ثبت نشده است.</p>"}</section>`;
}

function partyTrace(relation) {
  if (!relation) return "";
  const party = (role, name, partyId) => `<article class="r1g03-card"><span>${esc(role)}</span>
    <button class="r1g03-party-link" type="button" data-party="${esc(partyId)}">${esc(name)}</button>${id(partyId)}</article>`;
  return `<section class="r1g05-panel" id="FTR-T-PARTY-001"><p class="r1g05-eyebrow">FTR-T-PARTY-001</p><h2>هویت‌های مستقل Party</h2>
    <div class="r1g03-grid">${party("خریدار / بدهکار", relation.buyerName, relation.buyerPartyId)}
      ${party("پرداخت‌کننده شخص ثالث", relation.payerName, relation.payerPartyId)}
      ${party("صاحب حساب دریافت", relation.recipientName, relation.recipientPartyId)}
      <article class="r1g03-card"><span>نوع رابطه</span><strong>${esc(relation.relationshipKind)}</strong>${id(relation.id)}</article></div>
    <div id="PG-PARTY-001" aria-live="polite"></div></section>`;
}

function actionLabel(value) { return ({ linkPayer: "ثبت رابطه صریح و تعهد فروش",
  recordErroneousBankFact: "ثبت اثر بانکی اشتباه", reverseErroneousBankFact: "برگشت اثر اشتباه",
  recordValidBankFact: "ثبت پرداخت معتبر شخص ثالث", allocateValidPayment: "تخصیص پرداخت معتبر" })[value] || value; }
function effectLabel(value) { return ({ erroneous_original: "اصل اشتباه", reversal: "برگشت", valid: "پرداخت معتبر" })[value] || value; }

async function load() {
  app.setAttribute("aria-busy", "true");
  main.innerHTML = '<div class="r1g05-loading" role="status"><span class="r1g05-spinner" aria-hidden="true"></span><span>در حال دریافت snapshot canonical…</span></div>';
  try {
    state.authority = await apiJson("/api/r1/g03/role");
    if (!cycleId) return shell(chooser());
    state.data = await apiJson(`/api/r1/g03/cycles/${encodeURIComponent(cycleId)}/reconciliation`);
    shell(view(state.data));
  } catch (error) {
    const forbidden = error.status === 403 || error.status === 404;
    shell(panel(forbidden ? "forbidden" : "error", forbidden ? "دسترسی مجاز نیست" : "خوانش G03 انجام نشد",
      forbidden ? "Backend این منبع یا وجود آن را برای حساب جاری آشکار نمی‌کند." : error.message, !forbidden));
  }
}

async function submit(form) {
  if (state.busy) return;
  const kind = form.dataset.form;
  if (kind === "cycle") {
    cycleId = String(new FormData(form).get("cycle") || "").trim();
    if (!cycleId) return;
    history.replaceState(null, "", `/r1-g03-v1?cycle=${encodeURIComponent(cycleId)}`);
    await load(); return;
  }
  const payload = Object.fromEntries(new FormData(form));
  for (const key of ["amountRial"]) if (payload[key] != null) payload[key] = Number(payload[key]);
  payload.expectedStateRevision = state.data.stateRevision;
  if (!confirm(`تأیید صریح فرمان «${actionLabel(state.data.action.next)}» با state ${state.data.stateRevision}؟`)) return;
  const relationId = state.data.relationship?.id;
  const paths = {
    relationship: `/api/r1/g03/cycles/${encodeURIComponent(cycleId)}/payer-relationships`,
    erroneous: `/api/r1/g03/relationships/${encodeURIComponent(relationId)}/erroneous-bank-facts`,
    reversal: `/api/r1/g03/bank-facts/${encodeURIComponent(state.data.relationship.erroneousBankFactId)}/reversal`,
    valid: `/api/r1/g03/relationships/${encodeURIComponent(relationId)}/valid-bank-facts`,
    allocation: `/api/r1/g03/relationships/${encodeURIComponent(relationId)}/allocations`,
  };
  state.busy = true;
  try {
    await apiJson(paths[kind], { method: "POST", headers: { "idempotency-key": crypto.randomUUID() }, body: JSON.stringify(payload) });
    await load();
    const message = document.querySelector("#r1g03-message");
    if (message) message.innerHTML = panel("success", "فرمان ثبت شد", "snapshot تازه از Backend دریافت شد.");
  } catch (error) {
    const message = document.querySelector("#r1g03-message");
    if (message) message.innerHTML = panel("error", "فرمان ثبت نشد", error.message, error.code === "R1_G03_STALE_STATE");
  } finally { state.busy = false; }
}

async function loadParty(partyId) {
  const host = document.querySelector("#PG-PARTY-001");
  if (!host) return;
  host.innerHTML = '<p class="r1g05-meta">در حال دریافت صفحه Party از Backend…</p>';
  try {
    const data = await apiJson(`/api/r1/g03/parties/${encodeURIComponent(partyId)}`);
    host.innerHTML = `<article class="r1g05-panel r1g03-party-page"><p class="r1g05-eyebrow">PG-PARTY-001</p>
      <h3>${esc(data.party.name)}</h3><p>${id(data.party.id)} · ${esc(data.party.entityType)}</p>
      <ul>${data.relationships.map((row) => `<li>${esc(row.contextualRole)} · چرخه ${id(row.ownershipCycleId)} · مانده ${money(row.obligationResidualRial)}</li>`).join("")}</ul></article>`;
  } catch (error) { host.innerHTML = panel("error", "صفحه Party در دسترس نیست", error.message); }
}

main.addEventListener("submit", (event) => { event.preventDefault(); submit(event.target); });
main.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "refresh") load();
  const partyId = event.target.closest("[data-party]")?.dataset.party;
  if (partyId) loadParty(partyId);
});

load();
