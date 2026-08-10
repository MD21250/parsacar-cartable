const logoPath = "/parsacar-logo.jpg";

function installLogo(root = document) {
  for (const element of root.querySelectorAll?.(".logo,.brand-logo,.brandMark,.brand-mark,.brand>i,.brand>.mark") || []) {
    if (element.querySelector("img")) continue;
    element.textContent = "";
    const image = document.createElement("img");
    image.src = logoPath;
    image.alt = "لوگوی پارساکار";
    image.width = 96;
    image.height = 96;
    element.append(image);
  }
}

function normalizePersianText(root = document.body) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    root.nodeValue = String(root.nodeValue || "").replace(/[يى]/g, "ی").replace(/ك/g, "ک");
    return;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || ["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "OPTION"].includes(parent.tagName)) return NodeFilter.FILTER_REJECT;
      return /[يىك]/.test(node.nodeValue || "") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) node.nodeValue = node.nodeValue.replace(/[يى]/g, "ی").replace(/ك/g, "ک");
}

function headerHost() {
  return document.querySelector(".top .topin,.topbar,body>.shell>header,.appShell>.topbar");
}

function addNotificationLink() {
  if (location.pathname.includes("notifications") || location.pathname.includes("login") || location.pathname === "/") return;
  const existing = document.querySelector('a[href^="/notifications-v18"],a[href^="/notifications"]');
  if (existing) {
    existing.classList.add("v18-notification-link");
    return;
  }
  const host = headerHost();
  if (!host) return;
  let actions = host.querySelector(".user,.toplinks,.top-actions");
  if (!actions) {
    actions = document.createElement("div");
    actions.className = "top-actions";
    host.append(actions);
  }
  const link = document.createElement("a");
  link.className = "v18-notification-link";
  link.href = "/notifications-v18";
  link.setAttribute("aria-label", "اعلان‌ها");
  link.innerHTML = '<span aria-hidden="true">🔔</span><span class="v18-notification-label">اعلان‌ها</span>';
  actions.prepend(link);
  fetch("/api/notifications/inbox?limit=50", { credentials: "same-origin", cache: "no-store" })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (!data?.unreadCount) return;
      const badge = document.createElement("span");
      badge.className = "v18-unread";
      badge.textContent = new Intl.NumberFormat("fa-IR").format(data.unreadCount);
      link.append(badge);
    })
    .catch(() => {});
}

const homeByUser = {
  pejman:"/manager-v18",
  mobin:"/manager-v18",
  alireza:"/alireza-v18",
  zahra:"/finance-v18",
  amir:"/employee-v18",
  dariush:"/employee-v18",
  abolfazl:"/employee-v18",
  yousef:"/employee-v18",
  moslem:"/technical-v19",
};

async function installDashboardLink() {
  if (location.pathname.includes("login") || location.pathname === "/" || location.pathname.includes("manager-v18")) return;
  const host = headerHost();
  if (!host) return;
  let actions = host.querySelector(".user,.toplinks,.top-actions");
  if (!actions) {
    actions = document.createElement("div");
    actions.className = "top-actions";
    host.append(actions);
  }
  let link = actions.querySelector(".v18-dashboard-link");
  if (!link) {
    link = document.createElement("a");
    link.className = "v18-dashboard-link";
    link.textContent = "داشبورد";
    link.setAttribute("aria-label", "بازگشت به داشبورد");
    actions.prepend(link);
  }
  try {
    const response = await fetch("/api/session", { credentials:"same-origin", cache:"no-store" });
    const session = response.ok ? await response.json() : null;
    link.href = homeByUser[session?.user?.id] || "/";
  } catch {
    link.href = "/";
  }
}

function installSkipLink() {
  if (!document.querySelector("main")) return;
  document.querySelector("main").id ||= "main-content";
  const link = document.createElement("a");
  link.className = "v18-skip";
  link.href = "#main-content";
  link.textContent = "رفتن به محتوای اصلی";
  document.body.prepend(link);
}

function installMobileNavigation() {
  const hosts = document.querySelectorAll(".topin,.topbar,.formsTop,header.top,body>.shell>header");
  for (const host of hosts) {
    if (host.querySelector(":scope > .mobile-nav-toggle")) continue;
    const menu = host.querySelector(":scope > .user,:scope > .toplinks,:scope > .top-actions");
    if (!menu) continue;
    if (!menu.id) menu.id = `mobile-menu-${crypto.randomUUID()}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mobile-nav-toggle";
    button.setAttribute("aria-label", "باز کردن منوی کارتابل");
    button.setAttribute("aria-controls", menu.id);
    button.setAttribute("aria-expanded", "false");
    button.addEventListener("click", () => {
      const open = !menu.classList.contains("mobile-nav-open");
      menu.classList.toggle("mobile-nav-open", open);
      button.setAttribute("aria-expanded", String(open));
      button.setAttribute("aria-label", open ? "بستن منوی کارتابل" : "باز کردن منوی کارتابل");
    });
    menu.addEventListener("click", (event) => {
      if (event.target.closest("a,button") && window.matchMedia("(max-width: 780px)").matches) {
        menu.classList.remove("mobile-nav-open");
        button.setAttribute("aria-expanded", "false");
      }
    });
    host.append(button);
  }
}

const latinDigits = (value) => String(value ?? "")
  .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
  .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));

const persianDateParts = new Intl.DateTimeFormat("en-CA-u-ca-persian-nu-latn", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC",
});

function jalaliParts(date) {
  const parts = Object.fromEntries(persianDateParts.formatToParts(date).map((part) => [part.type, part.value]));
  return { year:Number(parts.year), month:Number(parts.month), day:Number(parts.day) };
}

function pad2(value) { return String(value).padStart(2, "0"); }

function gregorianToJalali(value, withTime = false) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return "";
  const parts = jalaliParts(date);
  const result = `${parts.year}/${pad2(parts.month)}/${pad2(parts.day)}`;
  return withTime ? `${result} ${match[4] || "00"}:${match[5] || "00"}` : result;
}

function jalaliToGregorian(value, withTime = false) {
  const normalized = latinDigits(value).trim().replace(/[-.]/g, "/").replace(/\s+/g, " ");
  const pattern = withTime
    ? /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/
    : /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/;
  const match = normalized.match(pattern);
  if (!match) return "";
  const [year, month, day] = match.slice(1, 4).map(Number);
  const hour = Number(match[4] || 0), minute = Number(match[5] || 0);
  if (year < 1200 || year > 1700 || month < 1 || month > 12 || day < 1 || day > (month <= 6 ? 31 : month <= 11 ? 30 : 30) || hour > 23 || minute > 59) return "";
  let newYear = null;
  for (let date = 18; date <= 23; date += 1) {
    const candidate = new Date(Date.UTC(year + 621, 2, date));
    const parts = jalaliParts(candidate);
    if (parts.year === year && parts.month === 1 && parts.day === 1) { newYear = candidate; break; }
  }
  if (!newYear) return "";
  const offset = month <= 6 ? (month - 1) * 31 + day - 1 : 186 + (month - 7) * 30 + day - 1;
  const date = new Date(newYear.getTime() + offset * 86400000);
  const verified = jalaliParts(date);
  if (verified.year !== year || verified.month !== month || verified.day !== day) return "";
  const iso = `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  return withTime ? `${iso}T${pad2(hour)}:${pad2(minute)}` : iso;
}

function transformDateInput(input) {
  if (!(input instanceof HTMLInputElement) || input.dataset.jalaliEnhanced === "true") return;
  const originalType = input.getAttribute("type");
  if (!['date', 'datetime-local'].includes(originalType)) return;
  const withTime = originalType === "datetime-local";
  const visible = document.createElement("input");
  visible.type = "text";
  visible.className = `${input.className || ""} jalali-input`.trim();
  visible.placeholder = withTime ? "۱۴۰۵/۰۵/۱۹ ۱۰:۳۰" : "۱۴۰۵/۰۵/۱۹";
  visible.inputMode = "numeric";
  visible.autocomplete = "off";
  visible.required = input.required;
  visible.setAttribute("aria-label", `${input.getAttribute("aria-label") || "تاریخ"} به تقویم شمسی`);
  visible.value = gregorianToJalali(input.value, withTime);
  input.required = false;
  input.type = "hidden";
  input.dataset.jalaliEnhanced = "true";
  const wrapper = document.createElement("span");
  wrapper.className = "jalali-input-wrap";
  input.before(wrapper);
  wrapper.append(input, visible);
  const hint = document.createElement("small");
  hint.className = "jalali-hint";
  hint.textContent = withTime ? "تاریخ شمسی و ساعت؛ نمونه ۱۴۰۵/۰۵/۱۹ ۱۰:۳۰" : "تاریخ شمسی؛ نمونه ۱۴۰۵/۰۵/۱۹";
  wrapper.append(hint);
  const sync = () => {
    if (!visible.matches(":focus") && input.value) visible.value = gregorianToJalali(input.value, withTime);
  };
  const commit = () => {
    const converted = jalaliToGregorian(visible.value, withTime);
    input.value = converted;
    visible.setCustomValidity(visible.value.trim() && !converted ? "تاریخ شمسی معتبر وارد کنید؛ مانند ۱۴۰۵/۰۵/۱۹" : "");
    if (converted) input.dispatchEvent(new Event("change", { bubbles:true }));
  };
  visible.addEventListener("input", commit);
  visible.addEventListener("blur", commit);
  visible.addEventListener("focus", sync);
  input._syncJalali = sync;
}

function installJalaliInputs(root = document) {
  for (const input of root.querySelectorAll?.('input[type="date"],input[type="datetime-local"]') || []) transformDateInput(input);
}

window.ParsacarDates = {
  gregorianToJalali,
  jalaliToGregorian,
  format(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year:"numeric", month:"2-digit", day:"2-digit", timeZone:"Asia/Tehran" }).format(date);
  },
  syncAll() { document.querySelectorAll('input[data-jalali-enhanced="true"]').forEach((input) => input._syncJalali?.()); },
};

window.ParsacarDossier = {
  activate(root) {
    if (!root || root.dataset.dossierReady) return;
    root.dataset.dossierReady = "true";
    root.addEventListener("click", (event) => {
      const button = event.target.closest("[data-dossier-tab]");
      if (!button) return;
      const name = button.dataset.dossierTab;
      root.querySelectorAll("[data-dossier-tab]").forEach((item) => item.classList.toggle("active", item === button));
      root.querySelectorAll("[data-dossier-pane]").forEach((pane) => { pane.hidden = pane.dataset.dossierPane !== name; });
    });
  },
};

const icons = {
  car:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-4l2-5h12l2 5v4M5 15h14M7 18h.01M17 18h.01M7 11h10"/></svg>',
  task:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 9l2 2 4-4M8 15h8"/></svg>',
  money:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v12H4zM4 10h16M8 15h3"/></svg>',
  document:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l3 3v15H6zM9 12h6M9 16h6"/></svg>',
  voice:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/></svg>',
  notify:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17h12l-1.5-2V10a4.5 4.5 0 0 0-9 0v5L6 17ZM10 20h4"/></svg>',
  people:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 10 0v2M16 11a3 3 0 0 1 3 3v6"/></svg>',
  report:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></svg>',
};

function iconFor(text) {
  if (/مالی|تراکنش|سپیدار/.test(text)) return icons.money;
  if (/صوت|ویس/.test(text)) return icons.voice;
  if (/اعلان/.test(text)) return icons.notify;
  if (/سند|مدرک|بیمه/.test(text)) return icons.document;
  if (/وظیفه|پیگیری/.test(text)) return icons.task;
  if (/گزارش|فرم|سالنامه/.test(text)) return icons.report;
  if (/شخص|اشخاص|کاربر/.test(text)) return icons.people;
  return icons.car;
}

function decorateIcons(root = document) {
  for (const slot of root.querySelectorAll?.(".quick button>span:first-child,.quick-grid a>span:first-child") || []) {
    if (slot.querySelector("svg")) continue;
    slot.innerHTML = iconFor(slot.parentElement?.innerText || "");
    slot.classList.add("v18-icon");
  }
  for (const link of root.querySelectorAll?.(".sidebar nav a") || []) {
    if (link.querySelector(".v18-nav-icon")) continue;
    const slot = document.createElement("span");
    slot.className = "v18-nav-icon";
    slot.innerHTML = iconFor(link.innerText || "");
    link.prepend(slot);
  }
}

async function registerWorker() {
  if (!("serviceWorker" in navigator) || location.protocol !== "https:") return;
  try { await navigator.serviceWorker.register("/sw-v18.js?release=19.0", { scope: "/", updateViaCache:"none" }); } catch {}
}

function bootEnhancements() {
  installLogo();
  normalizePersianText();
  decorateIcons();
  addNotificationLink();
  installDashboardLink();
  installSkipLink();
  installMobileNavigation();
  installJalaliInputs();
  registerWorker();
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "characterData") {
        const value = String(mutation.target.nodeValue || "");
        const normalized = value.replace(/[يى]/g, "ی").replace(/ك/g, "ک");
        if (normalized !== value) mutation.target.nodeValue = normalized;
        continue;
      }
      for (const node of mutation.addedNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        normalizePersianText(node);
        continue;
      }
      if (node instanceof Element) {
        installLogo(node);
        normalizePersianText(node);
        decorateIcons(node);
        installMobileNavigation();
        installJalaliInputs(node);
      }
      }
    }
  });
  observer.observe(document.body, { childList: true, characterData: true, subtree: true });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootEnhancements, { once: true });
else bootEnhancements();
