import path from "node:path";
import { fileURLToPath } from "node:url";

import { queryPilotRows } from "./pilot-account-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [configName, database] = process.argv.slice(2);
if (!configName || !database) throw new Error("Usage: node tools/pilot-d1-read-check.mjs <config> <database>");
const config = path.resolve(root, configName);
const objects = queryPilotRows({ config, database, sql: `SELECT type,name FROM sqlite_master
  WHERE name IN ('d1_migrations','people','vehicles','vehicle_ownership_cycles','p0_work_orders','p0_provider_work',
    'r1_g02_inventory_lots','r1_g02_inventory_movement_effects','p0_audit_events','pilot_account_security') ORDER BY name;` });
const names = new Set(objects.map((entry) => entry.name));
const result = { database, schemaObjects: objects };
if (names.has("d1_migrations")) {
  result.migrationLedger = queryPilotRows({ config, database, sql: "SELECT id,name,applied_at FROM d1_migrations ORDER BY id;" });
}
if (names.has("people")) {
  result.counts = queryPilotRows({ config, database, sql: `SELECT
    (SELECT COUNT(*) FROM people) AS people,
    (SELECT COUNT(*) FROM auth_users) AS auth_users,
    (SELECT COUNT(*) FROM auth_sessions) AS auth_sessions,
    (SELECT COUNT(*) FROM vehicles) AS vehicles,
    (SELECT COUNT(*) FROM vehicle_ownership_cycles) AS cycles,
    (SELECT COUNT(*) FROM p0_work_orders) AS work_orders,
    (SELECT COUNT(*) FROM p0_provider_work) AS provider_work,
    (SELECT COUNT(*) FROM r1_g02_inventory_lots) AS inventory_lots,
    (SELECT COUNT(*) FROM r1_g02_inventory_movement_effects) AS inventory_effects,
    (SELECT COUNT(*) FROM p0_audit_events) AS audit_events,
    (SELECT COUNT(*) FROM pragma_foreign_key_check) AS foreign_key_violations;` })[0];
}
process.stdout.write(JSON.stringify(result));
