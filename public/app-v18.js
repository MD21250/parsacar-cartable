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
      }
      }
    }
  });
  observer.observe(document.body, { childList: true, characterData: true, subtree: true });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootEnhancements, { once: true });
else bootEnhancements();
