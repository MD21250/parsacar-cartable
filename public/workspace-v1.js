const elements = {
  roleLine: document.querySelector("#roleLine"),
  legacyLink: document.querySelector("#legacyLink"),
  contextCard: document.querySelector("#contextCard"),
  vehicleSelect: document.querySelector("#vehicleSelect"),
  cycleSelect: document.querySelector("#cycleSelect"),
  contextNotice: document.querySelector("#contextNotice"),
  featureGrid: document.querySelector("#featureGrid"),
  emptyState: document.querySelector("#emptyState"),
  status: document.querySelector("#status"),
  errorCard: document.querySelector("#errorCard"),
};

let workspace = null;

const DOSSIER_VIN_REQUIRED = "برای استفاده از پرونده مالکیت، ابتدا VIN معتبر این خودرو را تکمیل کنید.";
const DOSSIER_BRIDGE_REQUIRED = "VIN معتبر ثبت شده است؛ اتصال پرونده مالکیت این چرخه هنوز تکمیل نشده است.";

function selectedVehicle() {
  return workspace?.vehicles.find((vehicle) => vehicle.id === elements.vehicleSelect.value) || null;
}

function selectedCycle(vehicle) {
  return vehicle?.cycles.find((cycle) => cycle.id === elements.cycleSelect.value) || null;
}

function requestedContext() {
  const params = new URLSearchParams(window.location.search);
  return { vehicleId: params.get("vehicle") || "", cycleId: params.get("cycle") || "" };
}

function syncSelectedContext(vehicle, cycle) {
  const url = new URL(window.location.href);
  if (vehicle) url.searchParams.set("vehicle", vehicle.id);
  else url.searchParams.delete("vehicle");
  if (cycle) url.searchParams.set("cycle", cycle.id);
  else url.searchParams.delete("cycle");
  const nextHref = url.pathname + url.search + url.hash;
  if (nextHref !== window.location.pathname + window.location.search + window.location.hash) {
    window.history.replaceState(window.history.state, "", nextHref);
  }
}

function updateNavigation() {
  const vehicle = selectedVehicle();
  const cycle = selectedCycle(vehicle);
  let dossierGated = false;
  let dossierGateMessage = "";
  const landingHref = elements.legacyLink.dataset.href;
  if (landingHref) {
    const landing = new URL(landingHref, window.location.origin);
    if (["/finance-v18", "/operations-v18"].includes(landing.pathname)) {
      if (vehicle) landing.searchParams.set("vehicle", vehicle.id);
      if (cycle) landing.searchParams.set("cycle", cycle.id);
    }
    elements.legacyLink.href = landing.pathname + landing.search;
  }
  for (const link of elements.featureGrid.querySelectorAll(".feature-link")) {
    const context = link.dataset.context;
    const baseHref = link.dataset.href;
    let enabled = true;
    const url = new URL(baseHref, window.location.origin);
    if (context === "vehicle") {
      enabled = Boolean(vehicle);
      if (enabled) url.searchParams.set("vehicle", vehicle.id);
    }
    if (context === "ownership_cycle") {
      enabled = Boolean(vehicle && cycle);
      if (enabled) {
        url.searchParams.set("vehicle", vehicle.id);
        url.searchParams.set("cycle", cycle.id);
      }
    }
    if (link.dataset.feature === "g01" && enabled) {
      const dossierEligible = cycle ? cycle.dossierEligible : vehicle?.dossierEligible;
      if (!dossierEligible) {
        enabled = false;
        dossierGated = Boolean(vehicle);
        dossierGateMessage = (cycle?.identityReady ?? vehicle?.identityReady)
          ? DOSSIER_BRIDGE_REQUIRED : DOSSIER_VIN_REQUIRED;
      }
    }
    link.href = enabled ? url.pathname + url.search : "#";
    link.setAttribute("aria-disabled", enabled ? "false" : "true");
    link.tabIndex = enabled ? 0 : -1;
    const detail = link.querySelector("span");
    if (detail) detail.textContent = link.dataset.feature === "g01" && dossierGated
      ? dossierGateMessage : link.dataset.defaultDetail;
  }
  elements.contextNotice.textContent = dossierGated ? dossierGateMessage : "";
  elements.contextNotice.hidden = !dossierGated;
  syncSelectedContext(vehicle, cycle);
}

function renderCycles(preferredCycleId = "") {
  const vehicle = selectedVehicle();
  elements.cycleSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = vehicle ? "یک چرخه مالکیت انتخاب کنید" : "ابتدا خودرو را انتخاب کنید";
  elements.cycleSelect.append(placeholder);
  elements.cycleSelect.disabled = !vehicle;
  for (const cycle of vehicle?.cycles || []) {
    const option = document.createElement("option");
    option.value = cycle.id;
    option.textContent = cycle.label;
    elements.cycleSelect.append(option);
  }
  const requestedCycle = vehicle?.cycles.find((cycle) => cycle.id === preferredCycleId) || null;
  const activeCycle = vehicle?.cycles.find((cycle) => cycle.status === "فعال") || null;
  elements.cycleSelect.value = requestedCycle?.id || activeCycle?.id || "";
  elements.cycleSelect.disabled = !vehicle || vehicle.cycles.length === 0;
  updateNavigation();
}

function renderWorkspace(data) {
  workspace = data;
  elements.roleLine.textContent = "نقش فعال: " + data.role.label + " · دسترسی‌ها از عضویت و محدوده سمت سرور دریافت شده‌اند.";
  const home = data.navigation.find((item) => item.id === "home");
  if (home) {
    elements.legacyLink.dataset.href = home.href;
    elements.legacyLink.hidden = false;
  }
  elements.contextCard.hidden = data.vehicles.length === 0;
  for (const vehicle of data.vehicles) {
    const option = document.createElement("option");
    option.value = vehicle.id;
    option.textContent = vehicle.label;
    elements.vehicleSelect.append(option);
  }
  for (const item of data.navigation) {
    const link = document.createElement("a");
    link.className = "feature-link";
    link.dataset.feature = item.id;
    link.dataset.context = item.context;
    link.dataset.href = item.href;
    const title = document.createElement("strong");
    title.textContent = item.label;
    const detail = document.createElement("span");
    detail.textContent = item.context === "vehicle"
      ? "پس از انتخاب خودرو باز می‌شود."
      : item.context === "ownership_cycle"
        ? "پس از انتخاب چرخه مالکیت باز می‌شود."
        : "ورود مستقیم به این بخش مجاز است.";
    link.append(title, detail);
    link.dataset.defaultDetail = detail.textContent;
    link.addEventListener("click", (event) => {
      if (link.getAttribute("aria-disabled") === "true") event.preventDefault();
    });
    elements.featureGrid.append(link);
  }
  elements.emptyState.hidden = data.navigation.length > 1;
  elements.status.textContent = "آماده";
  const context = requestedContext();
  const requestedVehicle = data.vehicles.find((vehicle) => vehicle.id === context.vehicleId) || null;
  elements.vehicleSelect.value = requestedVehicle?.id || "";
  renderCycles(context.cycleId);
}

async function start() {
  try {
    const response = await fetch("/api/r1/workspace", { credentials: "same-origin", cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || "فضای کاری مجاز در دسترس نیست.");
    renderWorkspace(data);
  } catch (error) {
    elements.status.textContent = "دسترسی ناموفق";
    elements.errorCard.textContent = error instanceof Error ? error.message : "خطای غیرمنتظره";
    elements.errorCard.hidden = false;
  }
}

elements.vehicleSelect.addEventListener("change", renderCycles);
elements.cycleSelect.addEventListener("change", updateNavigation);
start();
