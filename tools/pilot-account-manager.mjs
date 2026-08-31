import path from "node:path";
import { fileURLToPath } from "node:url";

import { activatePilotAccount, copySecretToWindowsClipboard, queryPilotRows } from "./pilot-account-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2];

if (command !== "activate-real") throw new Error("Only the bounded activate-real command is supported");

const config = path.join(root, "wrangler.pilot-real.jsonc");
const database = "parsacar-operations-pilot-real-v1";
const emptyCheck = queryPilotRows({ config, database, sql: `SELECT
  (SELECT COUNT(*) FROM vehicles) AS vehicles,
  (SELECT COUNT(*) FROM vehicle_ownership_cycles) AS cycles,
  (SELECT COUNT(*) FROM p0_work_orders) AS work_orders,
  (SELECT COUNT(*) FROM p0_provider_work) AS provider_work,
  (SELECT COUNT(*) FROM r1_g02_inventory_lots) AS inventory_lots,
  (SELECT COUNT(*) FROM auth_users WHERE active=1) AS active_accounts,
  (SELECT COUNT(*) FROM pragma_foreign_key_check) AS foreign_key_violations;` })[0];
if (!emptyCheck || Object.entries(emptyCheck).some(([key, value]) => key !== "foreign_key_violations" && Number(value) !== 0)
  || Number(emptyCheck.foreign_key_violations) !== 0) {
  throw new Error("The real pilot is not empty and integrity-clean; activation was not attempted");
}

const result = activatePilotAccount({
  config,
  database,
  environment: "pilot-real",
  organizationId: "parsacar-operations-pilot-real",
  personId: "alireza",
  username: "alireza",
  fullName: "علیرضا محمودی",
  roleId: "ROLE-OPERATIONS",
});
copySecretToWindowsClipboard(result.password);
process.stdout.write(JSON.stringify({ accountReady: true, passwordChangeRequired: true, credentialDelivery: "windows-clipboard" }));
