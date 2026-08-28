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
  if (!response.ok) {
    location.replace("/workspace-v1");
    return null;
  }
  const workspace = await response.json();
  if (configuration.parameter === "vehicle") {
    const vehicle = workspace.vehicles.find((item) => item.id === value);
    if (!vehicle) {
      location.replace("/workspace-v1");
      return null;
    }
    return { value, vehicleId: vehicle.id };
  }
  for (const vehicle of workspace.vehicles) {
    if (vehicle.cycles.some((cycle) => cycle.id === value)) {
      return { value, vehicleId: vehicle.id };
    }
  }
  location.replace("/workspace-v1");
  return null;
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
  const reconcile = () => {
    submitFriendlyContext(context);
    if (page === "/r1-g02-v1") bindReceiptVehicle(context);
  };
  reconcile();
  new MutationObserver(reconcile).observe(document.body, { childList: true, subtree: true });
}).catch(() => location.replace("/workspace-v1"));
