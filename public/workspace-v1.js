const elements = {
  roleLine: document.querySelector("#roleLine"),
  legacyLink: document.querySelector("#legacyLink"),
  contextCard: document.querySelector("#contextCard"),
  vehicleSelect: document.querySelector("#vehicleSelect"),
  cycleSelect: document.querySelector("#cycleSelect"),
  featureGrid: document.querySelector("#featureGrid"),
  emptyState: document.querySelector("#emptyState"),
  status: document.querySelector("#status"),
  errorCard: document.querySelector("#errorCard"),
};

let workspace = null;

function selectedVehicle() {
  return workspace?.vehicles.find((vehicle) => vehicle.id === elements.vehicleSelect.value) || null;
}

function updateNavigation() {
  const vehicle = selectedVehicle();
  const cycleId = elements.cycleSelect.value;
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
      enabled = Boolean(cycleId);
      if (enabled) url.searchParams.set("cycle", cycleId);
    }
    link.href = enabled ? url.pathname + url.search : "#";
    link.setAttribute("aria-disabled", enabled ? "false" : "true");
    link.tabIndex = enabled ? 0 : -1;
  }
}

function renderCycles() {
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
  updateNavigation();
}

function renderWorkspace(data) {
  workspace = data;
  elements.roleLine.textContent = "نقش فعال: " + data.role.label + " · دسترسی‌ها از عضویت و محدوده سمت سرور دریافت شده‌اند.";
  const home = data.navigation.find((item) => item.id === "home");
  if (home) {
    elements.legacyLink.href = home.href;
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
    link.addEventListener("click", (event) => {
      if (link.getAttribute("aria-disabled") === "true") event.preventDefault();
    });
    elements.featureGrid.append(link);
  }
  elements.emptyState.hidden = data.navigation.length > 1;
  elements.status.textContent = "آماده";
  renderCycles();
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
