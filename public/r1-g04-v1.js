const API_ROOT = "/api/r1/g04";
const state = { workspace: null, selected: null, busy: false, notice: null };

class RequestError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "RequestError";
    this.code = details.code || "R1_REQUEST_FAILED";
    this.status = details.status || 0;
  }
}

async function api(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store",
      ...options, signal: controller.signal, headers: { accept: "application/json",
        ...(options.headers || {}) } });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new RequestError(payload?.error?.message || "دریافت پاسخ معتبر نبود", {
      code: payload?.error?.code, status: response.status,
    });
    return payload;
  } catch (error) {
    if (error?.name === "AbortError") throw new RequestError("مهلت پاسخ سرور تمام شد؛ دوباره تلاش کنید");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function command(path, body) {
  return api(path, { method: "POST", headers: { "content-type": "application/json",
    "idempotency-key": `r1-g04-ui-${crypto.randomUUID()}` }, body: JSON.stringify(body) });
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function digits(value) {
  return String(value ?? "").replace(/[۰-۹]/g, (char) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(char)))
    .replace(/[٠-٩]/g, (char) => String("٠١٢٣٤٥٦٧٨٩".indexOf(char)))
    .replace(/[,٬،\s]/g, "");
}

function positiveRial(value) {
  const result = Number(digits(value));
  if (!Number.isSafeInteger(result) || result <= 0) throw new RequestError(
    "مبلغ باید عدد صحیح مثبت ریال باشد", { code: "R1_MONEY_INTEGER_REQUIRED" });
  return result;
}

function rial(value) {
  return `${new Intl.NumberFormat("fa-IR").format(Number(value || 0))} ریال`;
}

function stateLabel(value) {
  return ({ pending_reconciliation: "در انتظار تطبیق", reconciled: "تطبیق‌شده",
    reversed: "برگشت‌خورده", integrity_failure: "نیازمند بررسی یکپارچگی" })[value] || value;
}

function effectLabel(value) {
  return ({ original: "اثر اصلی", correction: "اثر اصلاحی", reversal: "اثر برگشت" })[value] || value;
}

function currentState(transfer) {
  if (transfer.current.kind === "reversal") return "reversed";
  if (transfer.current.effectiveState !== "active") return "integrity_failure";
  return transfer.current.reconciliation ? "reconciled" : "pending_reconciliation";
}

function accountOptions(accounts, permission, selected = "") {
  return accounts.filter((account) => permission === "debit" ? account.canDebit : account.canCredit)
    .map((account) => `<option value="${esc(account.id)}"${account.id === selected ? " selected" : ""}>
      ${esc(account.name)} ${account.maskedIdentifier ? `— ${esc(account.maskedIdentifier)}` : ""}
    </option>`).join("");
}

function shell(content) {
  return `<main class="r1g04-shell" id="r1g04-main" tabindex="-1">
    <header class="r1g04-hero"><div><p>مرکز مالی پارساکار</p><h1>انتقال داخلی بین حساب‌ها</h1>
      <p>هر انتقال یک هویت immutable و دقیقاً دو Bank Fact پیوسته دارد؛ اثر هزینه، درآمد و سود و زیان صفر است.</p></div>
      <nav class="r1g04-nav"><a href="/">بازگشت به میز کار</a>
        <button class="r1g05-button r1g05-button--secondary" data-action="refresh" type="button">تازه‌سازی</button></nav>
    </header>${content}</main>`;
}

function statusNotice() {
  if (!state.notice) return "";
  return `<div class="${state.notice.kind === "success" ? "r1g04-success" : "r1g04-error"}" role="status">
    ${esc(state.notice.text)}</div>`;
}

function summary() {
  const value = state.workspace.summary;
  return `<section class="r1g04-kpis" aria-label="خلاصه انتقال‌ها">
    <article class="r1g04-kpi"><span>کل انتقال‌های مجاز</span><strong>${esc(value.total)}</strong></article>
    <article class="r1g04-kpi"><span>در انتظار تطبیق</span><strong>${esc(value.pendingReconciliation)}</strong></article>
    <article class="r1g04-kpi"><span>تطبیق‌شده / برگشت</span><strong>${esc(value.reconciled)} / ${esc(value.reversed)}</strong></article>
    <article class="r1g04-kpi r1g04-kpi--zero"><span>هزینه خودرو / درآمد / سود و زیان</span>
      <strong>${rial(value.vehicleCostEffectRial)} / ${rial(value.revenueEffectRial)} / ${rial(value.profitLossEffectRial)}</strong></article>
  </section>`;
}

function createPanel() {
  const { accounts, authority } = state.workspace;
  if (!authority.capabilities.create) return `<section class="r1g04-panel">
    <div class="r1g04-panel__head"><div><h2>ثبت انتقال</h2><p>این نقش فقط مشاهده و تطبیق مجاز را انجام می‌دهد.</p></div></div></section>`;
  const sources = accountOptions(accounts, "debit");
  const destinations = accountOptions(accounts, "credit");
  if (!sources || !destinations) return `<section class="r1g04-panel"><div class="r1g04-notice">
    حساب مبدأ و مقصد مجاز برای ثبت انتقال در دسترس نیست.</div></section>`;
  return `<section class="r1g04-panel"><div class="r1g04-panel__head"><div><h2>ثبت انتقال جدید</h2>
    <p>مبلغ به ریال است و دو سمت در یک تراکنش اتمیک ثبت می‌شوند.</p></div></div>
    <form class="r1g04-form" id="r1g04-create-form">
      <label><span>حساب مبدأ</span><select name="sourceAccountId" required><option value="">انتخاب کنید</option>${sources}</select></label>
      <label><span>حساب مقصد</span><select name="destinationAccountId" required><option value="">انتخاب کنید</option>${destinations}</select></label>
      <label><span>مبلغ انتقال (ریال)</span><input name="amountRial" inputmode="numeric" required placeholder="۴۲۵٬۰۰۰٬۰۰۰"></label>
      <label><span>تاریخ بانک</span><input name="postingAt" type="date" required></label>
      <label><span>مرجع برداشت مبدأ</span><input name="sourceReference" maxlength="500" required></label>
      <label><span>مرجع واریز مقصد</span><input name="destinationReference" maxlength="500" required></label>
      <div class="r1g04-actions"><button class="r1g05-button" type="submit"${state.busy ? " disabled" : ""}>ثبت زوج بانکی</button></div>
    </form></section>`;
}

function transferTable() {
  const rows = state.workspace.transfers;
  if (!rows.length) return `<section class="r1g04-panel"><div class="r1g04-panel__head"><div>
    <h2>انتقال‌های مجاز</h2><p>هنوز انتقال داخلی ثبت نشده است.</p></div></div><div class="r1g04-empty">بدون ردیف</div></section>`;
  return `<section class="r1g04-panel"><div class="r1g04-panel__head"><div><h2>انتقال‌های مجاز</h2>
    <p>آخرین اثر هر هویت؛ تاریخچه کامل با «جزئیات» دیده می‌شود.</p></div></div><div class="r1g04-table-wrap">
    <table class="r1g04-table"><thead><tr><th>تاریخ</th><th>مبدأ ← مقصد</th><th>مبلغ</th><th>وضعیت</th><th></th></tr></thead><tbody>
    ${rows.map((row) => `<tr><td>${esc(row.postingAt)}</td><td>${esc(row.sourceAccount.name)} ← ${esc(row.destinationAccount.name)}</td>
      <td>${rial(row.amountRial)}</td><td><span class="r1g04-badge" data-state="${esc(row.state)}">${esc(stateLabel(row.state))}</span></td>
      <td><button class="r1g05-button r1g05-button--secondary" type="button" data-action="inspect" data-id="${esc(row.id)}">جزئیات</button></td></tr>`).join("")}
    </tbody></table></div></section>`;
}

function detailPanel() {
  const transfer = state.selected;
  if (!transfer) return `<section class="r1g04-panel"><div class="r1g04-panel__head"><div><h2>ردّ انتقال</h2>
    <p>برای دیدن دو Bank Fact، reconciliation و lineage یک ردیف را انتخاب کنید.</p></div></div><div class="r1g04-empty">انتقال انتخاب نشده است</div></section>`;
  const status = currentState(transfer);
  return `<section class="r1g04-panel r1g04-detail"><div class="r1g04-panel__head"><div><h2>ردّ کامل انتقال</h2>
    <p><span class="r1g04-badge" data-state="${esc(status)}">${esc(stateLabel(status))}</span></p></div></div>
    <div class="r1g04-identity"><small>هویت تغییرناپذیر انتقال</small><code>${esc(transfer.immutableTransferIdentity)}</code></div>
    <div class="r1g04-pair"><div class="r1g04-account"><strong>${esc(transfer.sourceAccount.name)}</strong>
      <small>${esc(transfer.sourceAccount.maskedIdentifier || "شناسه پوشیده")}</small></div><span class="r1g04-arrow">←</span>
      <div class="r1g04-account"><strong>${esc(transfer.destinationAccount.name)}</strong>
      <small>${esc(transfer.destinationAccount.maskedIdentifier || "شناسه پوشیده")}</small></div></div>
    <div class="r1g04-zero">اثر هزینه خودرو، درآمد و سود و زیان: صفر</div>
    ${detailActions(transfer, status)}
    <div class="r1g04-history"><h3>تاریخچه immutable اثرها</h3>${transfer.effects.map(effectCard).join("")}</div>
  </section>`;
}

function effectCard(effect) {
  return `<article class="r1g04-effect"><header><strong>نسخه ${esc(effect.revision)} — ${esc(effectLabel(effect.kind))}</strong>
    <span class="r1g04-badge">${esc(effect.effectiveState)}</span></header><dl>
    <dt>مبلغ</dt><dd>${rial(effect.amountRial)}</dd><dt>تاریخ بانک</dt><dd>${esc(effect.postingAt)}</dd>
    <dt>Bank Fact مبدأ</dt><dd><code>${esc(effect.sourceBankFact.id)}</code> (${esc(effect.sourceBankFact.direction)})</dd>
    <dt>Bank Fact مقصد</dt><dd><code>${esc(effect.destinationBankFact.id)}</code> (${esc(effect.destinationBankFact.direction)})</dd>
    <dt>زوج داخلی</dt><dd><code>${esc(effect.pairId)}</code></dd>
    <dt>اثر پیشین</dt><dd>${effect.predecessorEffectId ? `<code>${esc(effect.predecessorEffectId)}</code>` : "ندارد — اثر اصلی"}</dd>
    <dt>دلیل</dt><dd>${esc(effect.reasonCode)}</dd>
    <dt>تطبیق</dt><dd>${effect.reconciliation ? `تطبیق‌شده — ${esc(effect.reconciliation.recordedAt)}` : "ثبت نشده"}</dd>
  </dl></article>`;
}

function detailActions(transfer, status) {
  const capabilities = transfer.capabilities;
  if (status === "reversed" || status === "integrity_failure") return "";
  const current = transfer.current;
  const reconcile = capabilities.reconcile && !current.reconciliation ? `<section class="r1g04-subpanel"><h3>تطبیق انتقال</h3>
    <form class="r1g04-form" id="r1g04-reconcile-form"><label class="wide"><span>یادداشت تطبیق</span>
      <textarea name="note" maxlength="1000" rows="2" placeholder="اختیاری"></textarea></label><div class="r1g04-actions">
      <button class="r1g05-button" type="submit"${state.busy ? " disabled" : ""}>تأیید تطبیق دو سمت</button></div></form></section>` : "";
  const correction = capabilities.correct ? `<section class="r1g04-subpanel"><h3>اصلاح با حفظ اصل</h3>
    <form class="r1g04-form" id="r1g04-correction-form"><label><span>مبلغ صحیح (ریال)</span>
      <input name="amountRial" inputmode="numeric" value="${esc(current.amountRial)}" required></label>
      <label><span>تاریخ صحیح بانک</span><input name="postingAt" type="date" value="${esc(current.postingAt)}" required></label>
      <label class="wide"><span>دلیل اصلاح</span><input name="reasonCode" maxlength="500" required></label>
      <div class="r1g04-actions"><button class="r1g05-button r1g05-button--secondary" type="submit"${state.busy ? " disabled" : ""}>ایجاد نسخه اصلاحی</button></div></form></section>` : "";
  const reversal = capabilities.reverse ? `<section class="r1g04-subpanel"><h3>برگشت کامل انتقال</h3>
    <form class="r1g04-form" id="r1g04-reversal-form"><label><span>تاریخ برگشت</span>
      <input name="postingAt" type="date" min="${esc(current.postingAt)}" required></label>
      <label><span>دلیل برگشت</span><input name="reasonCode" maxlength="500" required></label>
      <div class="r1g04-actions"><button class="r1g05-button r1g05-button--secondary" type="submit"${state.busy ? " disabled" : ""}>ثبت اثر برگشت</button></div></form></section>` : "";
  return `<div class="r1g04-action-stack">${reconcile}${correction}${reversal}</div>`;
}

function render() {
  const root = document.querySelector("#r1-g04-app");
  if (!root || !state.workspace) return;
  root.innerHTML = shell(`${statusNotice()}${summary()}<section class="r1g04-grid">
    <div class="r1g04-action-stack">${createPanel()}${transferTable()}</div>${detailPanel()}</section>`);
  root.setAttribute("aria-busy", String(state.busy));
}

function renderFailure(error) {
  const root = document.querySelector("#r1-g04-app");
  if (!root) return;
  const unavailable = error.status === 401 || error.status === 403 || error.status === 404;
  root.innerHTML = `<main class="r1g05-safe-page"><section class="r1g05-forbidden">
    <h1>${unavailable ? "این میز کار در دسترس نیست" : "دریافت اطلاعات ناموفق بود"}</h1>
    <p>${esc(unavailable ? "برای این نقش یا دامنه حساب، اطلاعاتی نمایش داده نمی‌شود." : error.message)}</p>
    ${unavailable ? "" : '<button class="r1g05-button" data-action="bootstrap" type="button">تلاش دوباره</button>'}
    <a class="r1g05-button r1g05-button--secondary" href="/">بازگشت</a></section></main>`;
  root.setAttribute("aria-busy", "false");
}

async function refresh(selectId = state.selected?.id) {
  state.workspace = await api(`${API_ROOT}/workspace`);
  state.selected = selectId ? (await api(`${API_ROOT}/transfers/${encodeURIComponent(selectId)}`)).transfer : null;
  render();
}

async function runMutation(path, body, confirmation) {
  if (!window.confirm(confirmation)) return;
  state.busy = true;
  state.notice = null;
  render();
  try {
    const result = await command(path, body);
    state.selected = result.transfer;
    state.workspace = await api(`${API_ROOT}/workspace`);
    state.notice = { kind: "success", text: result.idempotentReplay
      ? "نتیجه همان فرمان قبلی بدون اثر تکراری بازیابی شد."
      : "فرمان با موفقیت و به‌صورت اتمیک ثبت شد." };
  } catch (error) {
    state.notice = { kind: "error", text: error.message || "ثبت فرمان ناموفق بود" };
  } finally {
    state.busy = false;
    render();
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === "bootstrap") return bootstrap();
    if (action === "refresh") return refresh();
    if (action === "inspect") {
      state.selected = (await api(`${API_ROOT}/transfers/${encodeURIComponent(button.dataset.id)}`)).transfer;
      state.notice = null;
      render();
    }
  } catch (error) {
    state.notice = { kind: "error", text: error.message || "دریافت اطلاعات ناموفق بود" };
    render();
  }
});

document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  try {
    if (form.id === "r1g04-create-form") {
      const body = { sourceAccountId: data.get("sourceAccountId"),
        destinationAccountId: data.get("destinationAccountId"),
        amountRial: positiveRial(data.get("amountRial")), postingAt: data.get("postingAt"),
        sourceReference: data.get("sourceReference"),
        destinationReference: data.get("destinationReference") };
      return runMutation(`${API_ROOT}/transfers`, body,
        `انتقال ${rial(body.amountRial)} با دو Bank Fact پیوسته ثبت شود؟`);
    }
    if (!state.selected) return;
    const transferId = encodeURIComponent(state.selected.id);
    if (form.id === "r1g04-reconcile-form") return runMutation(
      `${API_ROOT}/transfers/${transferId}/reconciliation`, {
        expectedRevision: state.selected.current.revision, note: data.get("note") || null,
      }, "تطبیق مبلغ، حساب‌ها، زوج بانکی و اثر صفر سود و زیان تأیید شود؟");
    if (form.id === "r1g04-correction-form") {
      const body = { expectedRevision: state.selected.current.revision,
        amountRial: positiveRial(data.get("amountRial")), postingAt: data.get("postingAt"),
        reasonCode: data.get("reasonCode") };
      return runMutation(`${API_ROOT}/transfers/${transferId}/corrections`, body,
        "اصل انتقال حفظ و یک نسخه اصلاحی immutable ایجاد شود؟");
    }
    if (form.id === "r1g04-reversal-form") return runMutation(
      `${API_ROOT}/transfers/${transferId}/reversal`, {
        expectedRevision: state.selected.current.revision, postingAt: data.get("postingAt"),
        reasonCode: data.get("reasonCode"),
      }, "برای هر دو سمت اثر برگشت پیوسته ثبت شود؟");
  } catch (error) {
    state.notice = { kind: "error", text: error.message || "ورودی معتبر نیست" };
    render();
  }
});

async function bootstrap() {
  const root = document.querySelector("#r1-g04-app");
  root?.setAttribute("aria-busy", "true");
  try {
    state.workspace = await api(`${API_ROOT}/workspace`);
    state.notice = null;
    render();
  } catch (error) {
    renderFailure(error);
  }
}

bootstrap();
