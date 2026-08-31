const page = location.pathname.replace(/\/+$/, "");
const configuration = {
  "/r1-g01-v1": { parameter: "vehicle", form: '[data-form="dossier-load"]', input: "vehicleId" },
  "/r1-g02-v1": { parameter: "cycle" },
  "/r1-g03-v1": { parameter: "cycle" },
  "/r1-g05-v20": { parameter: "cycle", form: '[data-form="cycle-select"]', input: "cycleId" },
}[page];

async function authorizeContext() {
  if (!configuration) return null;
  const value = (new URLSearchParams(location.search).get(configuration.parameter) || "").trim();
  if (!value) {
    location.replace("/workspace-v1");
    return null;
  }
  const response = await fetch("/api/r1/workspace", { credentials: "same-origin", cache: "no-store" });
  const workspace = response.ok ? await response.json() : { vehicles: [] };
  if (configuration.parameter === "vehicle") {
    const vehicle = (workspace.vehicles || []).find((item) => item.id === value);
    if (!vehicle) {
      location.replace("/workspace-v1");
      return null;
    }
    return { value, vehicleId: vehicle.id, dossierEligible: Boolean(vehicle.dossierEligible) };
  }
  for (const vehicle of workspace.vehicles || []) {
    if (vehicle.cycles.some((cycle) => cycle.id === value)) {
      return { value, vehicleId: vehicle.id };
    }
  }
  if (page === "/r1-g02-v1") {
    const operationalResponse = await fetch("/api/p0/workspace", { credentials: "same-origin", cache: "no-store" });
    if (operationalResponse.ok) {
      const operationalWorkspace = await operationalResponse.json();
      for (const vehicle of operationalWorkspace.vehicles || []) {
        if ((vehicle.cycles || []).some((cycle) => cycle.cycleKey === value)) {
          return { value, vehicleId: vehicle.vehicleKey };
        }
      }
    }
  }
  location.replace("/workspace-v1");
  return null;
}

function showDossierVinGate() {
  const root = document.querySelector("#r1-g01-app");
  if (!root || root.querySelector("[data-dossier-vin-gate]")) return;
  root.setAttribute("aria-busy", "false");
  root.innerHTML = `<main class="r1g05-safe-page" id="r1g01-main" tabindex="-1">
    <section class="r1g05-forbidden" data-dossier-vin-gate>
      <h1>پرونده مالکیت هنوز آماده نیست</h1>
      <p>برای استفاده از پرونده مالکیت، ابتدا VIN معتبر این خودرو را تکمیل کنید.</p>
      <a class="r1g05-button" href="/workspace-v1">بازگشت به انتخاب خودرو</a>
    </section>
  </main>`;
}

function keepDossierVinGateVisible() {
  showDossierVinGate();
  const root = document.querySelector("#r1-g01-app");
  if (root) new MutationObserver(showDossierVinGate).observe(root, { childList: true, subtree: true });
}

function submitFriendlyContext(context) {
  if (!configuration.form) return;
  const form = document.querySelector(configuration.form);
  const input = form?.elements?.namedItem(configuration.input);
  if (!form || !input) return;
  form.hidden = true;
  input.value = context.value;
  if (!submitFriendlyContext.completed) {
    submitFriendlyContext.completed = true;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }
}

function bindReceiptVehicle(context) {
  const input = document.querySelector('[data-form="receipt"] input[name="vehicleId"]');
  if (!input) return;
  input.value = context.vehicleId;
  input.type = "hidden";
  if (input.parentElement) input.parentElement.hidden = true;
}

authorizeContext().then((context) => {
  if (!context) return;
  if (page === "/r1-g01-v1" && !context.dossierEligible) {
    keepDossierVinGateVisible();
    return;
  }
  const reconcile = () => {
    submitFriendlyContext(context);
    if (page === "/r1-g02-v1") bindReceiptVehicle(context);
  };
  reconcile();
  new MutationObserver(reconcile).observe(document.body, { childList: true, subtree: true });
}).catch(() => location.replace("/workspace-v1"));
