const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[character]));
const fa = (value) => Number(value || 0).toLocaleString("fa-IR");
let profile = null;
let registration = null;
let inbox = [];

async function api(path, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { accept:"application/json", ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData) && !headers["content-type"]) headers["content-type"] = "application/json";
    const response = await fetch(path, { credentials:"same-origin", cache:"no-store", ...options, headers, signal:controller.signal });
    const text = await response.text();
    let data = {};
    if (text) try { data = JSON.parse(text); } catch { data = { error:text }; }
    if (response.status === 401) { location.replace("/"); throw new Error("ابتدا وارد حساب خود شوید."); }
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
  toast.timer = setTimeout(() => { box.hidden = true; }, 3500);
}

function when(value) {
  try { return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle:"medium", timeStyle:"short", hour12:false, timeZone:"Asia/Tehran" }).format(new Date(value)); }
  catch { return value || ""; }
}

const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isAndroid = () => /android/i.test(navigator.userAgent);
const isWindows = () => /windows/i.test(navigator.userAgent);
const platform = () => isIOS() ? "iOS" : isAndroid() ? "Android" : isWindows() ? "Windows" : navigator.platform || "مرورگر";
const deviceLabel = () => `${platform()} · ${navigator.userAgentData?.brands?.map((brand) => brand.brand).join("/") || navigator.userAgent.split(" ").slice(-2).join(" ")}`.slice(0, 118);

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - base64.length % 4) % 4);
  const value = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(value);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

async function getRegistration() {
  if (!("serviceWorker" in navigator)) throw new Error("این مرورگر Service Worker را پشتیبانی نمی‌کند.");
  registration = await navigator.serviceWorker.register("/sw-v18.js?release=19.1", { scope:"/", updateViaCache:"none" });
  await navigator.serviceWorker.ready;
  return registration;
}

function renderRules(rules = []) {
  $("#rules").innerHTML = rules.map((rule) => `<div class="rule ${rule.urgency === "high" ? "critical" : ""}"><strong>${esc(rule.local_time)}</strong><span>${esc(rule.title)}</span></div>`).join("") || '<div class="empty">یادآوری زمان‌بندی‌شده‌ای برای این حساب ثبت نشده است؛ اعلان‌های وظیفه و ارجاع همچنان فعال‌اند.</div>';
}

function renderInbox() {
  const unread = inbox.filter((item) => !item.readAt).length;
  $("#unreadMetric strong").textContent = fa(unread);
  $("#inbox").innerHTML = inbox.map((item) => `<article class="notification-item ${item.readAt ? "" : "unread"}" data-notification="${esc(item.id)}"><div><h3>${esc(item.title)}</h3><p>${esc(item.detail)}</p><small>${esc(item.kind)} · ${esc(when(item.createdAt))}</small></div><div class="item-actions">${item.linkUrl ? `<a href="${esc(item.linkUrl)}">باز کردن</a>` : ""}${item.readAt ? "" : `<button type="button" data-read="${esc(item.id)}">خواندم</button>`}</div></article>`).join("") || '<div class="empty">اعلان جدیدی برای این حساب وجود ندارد.</div>';
}

function renderQuestions(questions = []) {
  $("#questionInbox").innerHTML = questions.map((question) => `<article class="question-card"><div><b>پرسش تراکنش #${Number(question.transaction_id).toLocaleString("fa-IR")}</b><small> · ${esc(question.transaction_type)} · پرسش‌کننده: ${esc(question.asker_name || "واحد مالی")} · ${esc(when(question.created_at))}</small></div><p>${esc(question.question)}</p>${question.answer ? `<div class="answer-box"><b>پاسخ ثبت‌شده:</b> ${esc(question.answer)}</div>` : `<form data-answer-form="${esc(question.id)}"><textarea name="answer" required maxlength="2400" placeholder="پاسخ دقیق، منبع و توضیح لازم برای ثبت سپیدار را بنویسید."></textarea><button class="primary" type="submit">ثبت پاسخ و اعلان واحد مالی</button></form>`}</article>`).join("") || '<div class="empty">پرسش مالی بازی به شما ارجاع نشده است.</div>';
}

function platformHelp() {
  if (isIOS() && !isStandalone()) return "در iPhone/iPad ابتدا این سایت را در Safari باز کنید، Share را بزنید، Add to Home Screen را انتخاب کنید و سپس از آیکون نصب‌شده به همین صفحه برگردید.";
  if (isIOS()) return "کارتابل به صفحه اصلی iOS اضافه شده است. با زدن فعال‌سازی، پیام Allow را تأیید کنید.";
  if (isAndroid()) return "در Chrome یا Edge روی فعال‌سازی بزنید و مجوز Notifications را Allow کنید. برای پایداری بیشتر می‌توانید سایت را Install کنید.";
  if (isWindows()) return "در Edge یا Chrome روی فعال‌سازی بزنید و مجوز Notifications را Allow کنید. اعلان‌ها در Action Center ویندوز نمایش داده می‌شوند.";
  return "مرورگر باید Service Worker، PushManager و Notification را پشتیبانی کند.";
}

async function refresh() {
  try {
    const [session, status, notifications, questions] = await Promise.all([
      api("/api/session"),
      api("/api/push/status"),
      api("/api/notifications/inbox?limit=80"),
      api("/api/finance/questions/inbox"),
    ]);
    profile = session.user;
	if (profile?.id === "moslem") {
	  document.querySelector('a[href="/forms-v18"]')?.remove();
	  document.querySelector("#finance-questions")?.setAttribute("hidden", "");
	}
    inbox = notifications.notifications || [];
    const supported = "Notification" in window && "PushManager" in window && "serviceWorker" in navigator;
    const permission = "Notification" in window ? Notification.permission : "unsupported";
    $("#state").innerHTML = `<b>${esc(profile.fullName)}</b><br><span class="${status.configured ? "ok" : "bad"}">سرور اعلان: ${status.configured ? "آماده" : "نیازمند تنظیم VAPID"}</span> · <span class="${supported ? "ok" : "bad"}">مرورگر: ${supported ? "سازگار" : "ناسازگار"}</span> · <span>مجوز: ${esc(permission)}</span>`;
    $("#platformHelp").textContent = platformHelp();
    $("#enable").disabled = !status.configured || !supported || (isIOS() && !isStandalone());
    $("#test").disabled = !status.configured || !supported;
    const reason = $("#pushReason");
    const reasonText = !status.configured
      ? "سرور اعلان هنوز کلید VAPID ندارد. ابتدا فایل راه‌اندازی اعلان نسخه ۱۹.۱ را یک‌بار اجرا کنید."
      : !supported
        ? "این مرورگر اعلان Push را پشتیبانی نمی‌کند؛ از نسخه جدید Chrome یا Edge استفاده کنید."
        : isIOS() && !isStandalone()
          ? "در iPhone/iPad ابتدا سایت را به Home Screen اضافه کنید و سپس از آیکون نصب‌شده وارد شوید."
          : "";
    reason.textContent = reasonText;
    reason.hidden = !reasonText;
    const active = (status.subscriptions || []).filter((subscription) => subscription.active);
    $("#deviceStatus").innerHTML = `دستگاه‌های فعال این حساب: <b>${fa(active.length)}</b>${active[0]?.last_success_at ? `<br>آخرین ارسال موفق: ${esc(when(active[0].last_success_at))}` : ""}`;
    renderRules(status.rules || []);
    renderInbox();
    renderQuestions(questions.questions || []);
    await getRegistration().catch(() => null);
  } catch (error) {
    $("#state").innerHTML = `<span class="bad">${esc(error.message)}</span><br><button id="retryRefresh" type="button">تلاش دوباره</button>`;
    $("#retryRefresh").onclick = refresh;
  }
}

$("#enable").onclick = async () => {
  try {
    const registration = await getRegistration();
    const key = await api("/api/push/public-key");
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("مجوز اعلان داده نشد. از تنظیمات مرورگر آن را فعال کنید.");
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:urlBase64ToUint8Array(key.publicKey) });
    const json = subscription.toJSON();
    await api("/api/push/subscribe", { method:"POST", body:JSON.stringify({ endpoint:json.endpoint, keys:json.keys, deviceLabel:deviceLabel() }) });
    toast("اعلان‌های این دستگاه برای حساب شما فعال شد.");
    await refresh();
  } catch (error) { toast(error.message, true); }
};

$("#test").onclick = async () => {
  try {
    await api("/api/push/test", { method:"POST", body:"{}" }, 40000);
    toast("اعلان آزمایشی ارسال شد؛ چند ثانیه صبر کنید.");
    await refresh();
  } catch (error) { toast(error.message, true); }
};

$("#disable").onclick = async () => {
  try {
    const registration = await getRegistration();
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await api("/api/push/unsubscribe", { method:"POST", body:JSON.stringify({ endpoint:subscription.endpoint }) });
      await subscription.unsubscribe();
    }
    toast("اعلان‌های این دستگاه غیرفعال شد.");
    await refresh();
  } catch (error) { toast(error.message, true); }
};

$("#inbox").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-read]");
  if (!button) return;
  button.disabled = true;
  try {
    await api(`/api/notifications/${encodeURIComponent(button.dataset.read)}/read`, { method:"PATCH", body:"{}" });
    const item = inbox.find((row) => row.id === button.dataset.read);
    if (item) item.readAt = new Date().toISOString();
    renderInbox();
  } catch (error) { button.disabled = false; toast(error.message, true); }
});

$("#questionInbox").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-answer-form]");
  if (!form) return;
  event.preventDefault();
  const answer = new FormData(form).get("answer");
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await api(`/api/finance/questions/${encodeURIComponent(form.dataset.answerForm)}`, { method:"PATCH", body:JSON.stringify({ answer }) });
    toast("پاسخ ثبت و برای واحد مالی اعلان شد.");
    await refresh();
  } catch (error) { button.disabled = false; toast(error.message, true); }
});

$("#refreshInbox").onclick = refresh;
$("#logout").onclick = async (event) => { event.preventDefault(); try { await api("/api/auth/logout", { method:"POST", body:"{}" }); } finally { location.replace("/"); } };

refresh();
