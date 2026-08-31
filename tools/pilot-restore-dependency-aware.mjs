import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const derivedLinkConfigs = new Map([
  ["vehicle_deal_cycles", { parentTable: "vehicle_deals", parentColumn: "deal_id" }],
  ["vehicle_expense_cycles", { parentTable: "vehicle_expenses", parentColumn: "expense_id" }],
  ["supplier_invoice_cycles", { parentTable: "supplier_invoices", parentColumn: "invoice_id" }],
  ["financial_claim_cycles", { parentTable: "financial_claims", parentColumn: "claim_id" }],
  ["domain_record_cycles", { parentTable: "domain_records", parentColumn: "domain_record_id" }],
]);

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
  "vehicle_deals",
  "vehicle_expenses",
  "supplier_invoices",
  "financial_claims",
  "domain_records",
  "vehicle_deal_cycles",
  "vehicle_expense_cycles",
  "supplier_invoice_cycles",
  "financial_claim_cycles",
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

const restoreGuardName = (table) => `__pilot_restore_guard_${table}`;

function createMismatchGuard(table, parentColumn) {
  return `CREATE TRIGGER "${restoreGuardName(table)}"
BEFORE INSERT ON "${table}"
WHEN EXISTS (
  SELECT 1 FROM "${table}"
  WHERE "${parentColumn}" = NEW."${parentColumn}"
    AND "ownership_cycle_id" IS NOT NEW."ownership_cycle_id"
)
BEGIN
  SELECT RAISE(ABORT, 'RESTORE_DERIVED_LINK_MISMATCH:${table}');
END;`;
}

function makeConflictAwareLinkInsert(line, parentColumn) {
  if (!line.endsWith(";")) throw new Error(`Restore INSERT is missing a terminator: ${line.slice(0, 120)}`);
  return `${line.slice(0, -1)} ON CONFLICT("${parentColumn}") DO NOTHING;`;
}

function buildOrderedRestore(sourceSql) {
  const orderedTables = new Set(tableOrder);
  const grouped = new Map(tableOrder.map((table) => [table, []]));
  let sourceStatements = 0;
  let omittedSqliteSequenceStatements = 0;

  for (const rawLine of sourceSql.split(/\r?\n/)) {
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
    const linkConfig = derivedLinkConfigs.get(table);
    grouped.get(table).push(linkConfig ? makeConflictAwareLinkInsert(line, linkConfig.parentColumn) : line);
  }

  const activeDerivedLinkTables = tableOrder.filter(
    (table) => derivedLinkConfigs.has(table) && grouped.get(table).length > 0,
  );
  const outputLines = [
    "-- Dependency-aware data restore. Foreign keys and integrity triggers remain enabled.",
    "-- Exact trigger-derived links are no-ops; mismatched cycles abort fail-closed.",
    "-- sqlite_sequence is rebuilt by SQLite from restored explicit identifiers.",
    ...activeDerivedLinkTables.map((table) => {
      const { parentColumn } = derivedLinkConfigs.get(table);
      return createMismatchGuard(table, parentColumn);
    }),
  ];
  for (const table of tableOrder) outputLines.push(...grouped.get(table));
  for (const table of activeDerivedLinkTables) {
    outputLines.push(`DROP TRIGGER "${restoreGuardName(table)}";`);
  }

  return {
    sql: `${outputLines.join("\n")}\n`,
    sourceStatements,
    outputStatements: sourceStatements - omittedSqliteSequenceStatements + activeDerivedLinkTables.length * 2,
    omittedSqliteSequenceStatements,
    restoredTables: tableOrder.filter((table) => grouped.get(table).length > 0),
    conflictAwareLinkTables: activeDerivedLinkTables,
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(`SELF_TEST_FAILED: ${message}`);
}

async function runSelfTest() {
  const { DatabaseSync } = await import("node:sqlite");
  const backupCreatedAt = "2000-01-01 00:00:00";

  function createDatabase(table, config) {
    const database = new DatabaseSync(":memory:");
    database.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE "vehicle_ownership_cycles" ("id" TEXT PRIMARY KEY NOT NULL);
      CREATE TABLE "${config.parentTable}" (
        "${config.parentColumn}" TEXT PRIMARY KEY NOT NULL,
        "derived_cycle_id" TEXT NOT NULL,
        "auto_link" INTEGER NOT NULL
      );
      CREATE TABLE "${table}" (
        "${config.parentColumn}" TEXT PRIMARY KEY NOT NULL,
        "ownership_cycle_id" TEXT NOT NULL,
        "created_at" TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
        FOREIGN KEY ("${config.parentColumn}") REFERENCES "${config.parentTable}"("${config.parentColumn}"),
        FOREIGN KEY ("ownership_cycle_id") REFERENCES "vehicle_ownership_cycles"("id")
      );
      CREATE TRIGGER "${config.parentTable}_auto_link"
      AFTER INSERT ON "${config.parentTable}"
      WHEN NEW."auto_link" = 1
      BEGIN
        INSERT OR IGNORE INTO "${table}" ("${config.parentColumn}", "ownership_cycle_id")
        VALUES (NEW."${config.parentColumn}", NEW."derived_cycle_id");
      END;
    `);
    return database;
  }

  function scenarioSql(table, config, { autoCycle, backupCycle, autoLink }) {
    return [
      `INSERT INTO "vehicle_ownership_cycles" ("id") VALUES('CYCLE-A');`,
      `INSERT INTO "vehicle_ownership_cycles" ("id") VALUES('CYCLE-B');`,
      `INSERT INTO "${config.parentTable}" ("${config.parentColumn}","derived_cycle_id","auto_link") VALUES('PARENT-1','${autoCycle}',${autoLink ? 1 : 0});`,
      `INSERT INTO "${table}" ("${config.parentColumn}","ownership_cycle_id","created_at") VALUES('PARENT-1','${backupCycle}','${backupCreatedAt}');`,
    ].join("\n");
  }

  const reproducedConfig = derivedLinkConfigs.get("domain_record_cycles");
  const reproducedDatabase = createDatabase("domain_record_cycles", reproducedConfig);
  let oldUniqueConstraintReproduced = false;
  try {
    reproducedDatabase.exec(scenarioSql("domain_record_cycles", reproducedConfig, {
      autoCycle: "CYCLE-A",
      backupCycle: "CYCLE-A",
      autoLink: true,
    }));
  } catch (error) {
    oldUniqueConstraintReproduced = String(error.message).includes("UNIQUE constraint failed");
  } finally {
    reproducedDatabase.close();
  }
  assert(oldUniqueConstraintReproduced, "the pre-fix trigger/link UNIQUE failure was not reproduced");

  for (const [table, config] of derivedLinkConfigs) {
    const exactDatabase = createDatabase(table, config);
    exactDatabase.exec(buildOrderedRestore(scenarioSql(table, config, {
      autoCycle: "CYCLE-A",
      backupCycle: "CYCLE-A",
      autoLink: true,
    })).sql);
    const exact = exactDatabase.prepare(
      `SELECT "ownership_cycle_id", "created_at" FROM "${table}" WHERE "${config.parentColumn}"='PARENT-1'`,
    ).get();
    assert(exact?.ownership_cycle_id === "CYCLE-A", `${table} exact-cycle restore changed the cycle`);
    assert(exact?.created_at !== backupCreatedAt, `${table} exact-cycle restore overwrote the trigger-created link`);
    exactDatabase.close();

    const absentDatabase = createDatabase(table, config);
    absentDatabase.exec(buildOrderedRestore(scenarioSql(table, config, {
      autoCycle: "CYCLE-A",
      backupCycle: "CYCLE-A",
      autoLink: false,
    })).sql);
    const absent = absentDatabase.prepare(
      `SELECT "ownership_cycle_id", "created_at" FROM "${table}" WHERE "${config.parentColumn}"='PARENT-1'`,
    ).get();
    assert(absent?.ownership_cycle_id === "CYCLE-A", `${table} missing link was not restored`);
    assert(absent?.created_at === backupCreatedAt, `${table} missing link did not preserve backup data`);
    absentDatabase.close();

    const mismatchDatabase = createDatabase(table, config);
    let mismatchStopped = false;
    try {
      mismatchDatabase.exec(buildOrderedRestore(scenarioSql(table, config, {
        autoCycle: "CYCLE-B",
        backupCycle: "CYCLE-A",
        autoLink: true,
      })).sql);
    } catch (error) {
      mismatchStopped = String(error.message).includes(`RESTORE_DERIVED_LINK_MISMATCH:${table}`);
    }
    const mismatched = mismatchDatabase.prepare(
      `SELECT "ownership_cycle_id" FROM "${table}" WHERE "${config.parentColumn}"='PARENT-1'`,
    ).get();
    assert(mismatchStopped, `${table} cycle mismatch did not fail with the named error`);
    assert(mismatched?.ownership_cycle_id === "CYCLE-B", `${table} cycle mismatch overwrote the trigger-created link`);
    mismatchDatabase.close();
  }

  process.stdout.write(JSON.stringify({
    oldUniqueConstraintReproduced,
    exactConflictNoOp: true,
    absentLinkInserted: true,
    mismatchFailClosed: true,
    testedLinkTables: [...derivedLinkConfigs.keys()],
  }));
}

async function main() {
  const [, , inputArgument, outputArgument] = process.argv;
  if (inputArgument === "--self-test") {
    await runSelfTest();
    return;
  }
  if (!inputArgument || !outputArgument) {
    throw new Error("Usage: node tools/pilot-restore-dependency-aware.mjs <data-only.sql> <ordered.sql>");
  }

  const inputPath = path.resolve(inputArgument);
  const outputPath = path.resolve(outputArgument);
  if (inputPath === outputPath) throw new Error("Input and output paths must differ");

  const result = buildOrderedRestore(readFileSync(inputPath, "utf8"));
  writeFileSync(outputPath, result.sql, { mode: 0o600, flag: "wx" });
  chmodSync(outputPath, 0o600);
  process.stdout.write(JSON.stringify({
    inputPath,
    outputPath,
    sourceStatements: result.sourceStatements,
    outputStatements: result.outputStatements,
    omittedSqliteSequenceStatements: result.omittedSqliteSequenceStatements,
    restoredTables: result.restoredTables,
    conflictAwareLinkTables: result.conflictAwareLinkTables,
  }));
}

await main();
