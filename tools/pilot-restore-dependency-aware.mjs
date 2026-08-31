import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [, , inputArgument, outputArgument] = process.argv;
if (!inputArgument || !outputArgument) {
  throw new Error("Usage: node tools/pilot-restore-dependency-aware.mjs <data-only.sql> <ordered.sql>");
}

const inputPath = path.resolve(inputArgument);
const outputPath = path.resolve(outputArgument);
if (inputPath === outputPath) throw new Error("Input and output paths must differ");

const tableOrder = [
  "d1_migrations",
  "people",
  "contact_entities",
  "authorization_capabilities",
  "authorization_roles",
  "authorization_role_capabilities",
  "vehicles",
  "vehicle_asset_identities",
  "vehicle_ownership_cycles",
  "vehicle_plate_assignments",
  "vehicle_operational_aliases",
  "r1_g05_organization_memberships",
  "r1_g05_membership_role_assignments",
  "r1_g05_membership_object_scopes",
  "auth_users",
  "pilot_account_security",
  "inventory_items",
  "inventory_item_registry",
  "domain_records",
  "domain_record_cycles",
  "tasks",
  "task_cycles",
  "inventory_movements",
  "inventory_movement_cycles",
  "r1_g05_command_receipts",
  "r1_g05_event_revisions",
  "r1_g05_event_projection_heads",
  "r1_g05_event_envelopes",
  "r1_g05_event_task_links",
  "p0_work_orders",
  "p0_work_order_updates",
  "p0_work_order_reviews",
  "p0_provider_work",
  "p0_provider_work_details",
  "p0_command_receipts",
  "p0_attachment_intents",
  "attachments",
  "p0_attachment_integrity",
  "p0_attachment_lifecycle",
  "r1_g02_inventory_item_baselines",
  "r1_g02_inventory_lots",
  "r1_g02_inventory_movement_effects",
  "r1_g02_audit_events",
  "p0_audit_events",
  "audit_logs",
];

const orderedTables = new Set(tableOrder);
const grouped = new Map(tableOrder.map((table) => [table, []]));
let sourceStatements = 0;
let omittedSqliteSequenceStatements = 0;

for (const rawLine of readFileSync(inputPath, "utf8").split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line === "PRAGMA defer_foreign_keys=TRUE;") continue;
  const match = line.match(/^INSERT INTO "([^"]+)" .+;$/);
  if (!match) throw new Error(`Unsupported export statement: ${line.slice(0, 120)}`);
  sourceStatements += 1;
  const table = match[1];
  if (table === "sqlite_sequence") {
    omittedSqliteSequenceStatements += 1;
    continue;
  }
  if (!orderedTables.has(table)) throw new Error(`Unmapped restore table: ${table}`);
  grouped.get(table).push(line);
}

const outputLines = [
  "-- Dependency-aware data restore. Foreign keys and integrity triggers remain enabled.",
  "-- sqlite_sequence is rebuilt by SQLite from restored explicit identifiers.",
];
for (const table of tableOrder) outputLines.push(...grouped.get(table));
writeFileSync(outputPath, `${outputLines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
chmodSync(outputPath, 0o600);

process.stdout.write(JSON.stringify({
  inputPath,
  outputPath,
  sourceStatements,
  outputStatements: outputLines.length - 2,
  omittedSqliteSequenceStatements,
  restoredTables: tableOrder.filter((table) => grouped.get(table).length > 0),
}));
