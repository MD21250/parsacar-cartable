import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(root, file), "utf8");
const [appCss, appJs, worker, core, managerHtml, managerJs, alirezaJs, employeeHtml, employeeJs, financeHtml, financeJs] = await Promise.all([
  read("public/app-v18.css"), read("public/app-v18.js"), read("src/worker-v18.js"), read("src/legacy-core.js"),
  read("public/manager-v18.html"), read("public/manager-v18.js"), read("public/alireza-v18.js"),
  read("public/employee-v18.html"), read("public/employee-v18.js"), read("public/finance-v18.html"), read("public/finance-v18.js"),
]);

assert.match(appCss, /Release 20 mobile foundation/, "shared mobile foundation is present");
assert.match(appCss, /\.tabs\{display:grid!important/, "mobile tabs no longer require horizontal scrolling");
assert.match(appCss, /\.sidebar nav\{display:grid!important/, "manager mobile navigation is a wrapped grid");
assert.match(appJs, /installMobileNavigation/, "all shared headers get a collapsible mobile menu");
assert.match(appJs, /jalaliToGregorian/, "Jalali input is converted only for storage");
assert.match(appJs, /input\[type=\"date\"\],input\[type=\"datetime-local\"\]/, "all native date controls are enhanced");

assert.match(worker, /\/api\\\/vehicles\\\/\(\[\^\/\]\+\)\\\/dossier/, "vehicle dossier API is routed explicitly");
assert.match(worker, /finance: profile\.canFinance \?/, "financial dossier data is role-gated");
assert.match(worker, /مشاهده پرونده مالی خودرو/, "financial dossier reads are audited");
assert.match(worker, /profile\.canViewAllVehicles \|\| profile\.canFinance/, "broad roles still verify vehicle existence");

assert.match(core, /canRegisterVehicle: true/, "Amir has the explicit narrow vehicle registration capability");
assert.match(core, /!profile\.canManageTasks && !profile\.canRegisterVehicle/, "vehicle intake rejects all other employees");
assert.match(worker, /profile\.canRegisterVehicle && entityType === "vehicle_intake_media"/, "Amir media upload is restricted to intake media");
assert.match(worker, /current_responsible \|\| ""\) !== profile\.fullName/, "Amir cannot upload to another person's vehicle");

for (const source of [managerHtml, managerJs, alirezaJs, financeHtml, financeJs]) {
  assert.match(source, /vehicleDossier|vehicle-dossier|finance-dossier/i, "vehicle dossier is available in each authorized desk");
}
assert.match(employeeHtml, /id="newVehicleIntake"/, "Amir desk includes the intake action");
assert.match(employeeJs, /state\.profile\.id!==['"]amir['"]/, "intake action is hidden for other employees");
assert.match(employeeJs, /entityType','vehicle_intake_media'/, "intake photos are attached to the vehicle dossier");
assert.match(financeHtml, /data-tab="vehicles"/, "finance has an explicit vehicle portfolio");
assert.match(financeJs, /current_responsible/, "finance vehicle cards show the current responsible person");

console.log("Release 20 mobile, dossier, and access checks passed");
