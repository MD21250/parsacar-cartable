import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const derivedLinkConfigs = new Map([
  ["vehicle_deal_cycles", { parentColumn: "deal_id" }],
  ["vehicle_expense_cycles", { parentColumn: "expense_id" }],
  ["supplier_invoice_cycles", { parentColumn: "invoice_id" }],
  ["financial_claim_cycles", { parentColumn: "claim_id" }],
  ["domain_record_cycles", { parentColumn: "domain_record_id" }],
]);

const exactRecorderTables = ["r1_g05_event_envelopes", "r1_g05_event_revisions"];
const helperTriggerPrefix = "__pilot_restore_guard_";
const inventoryItemsTable = "inventory_items";
const inventoryLotsTable = "r1_g02_inventory_lots";
const inventoryEffectsTable = "r1_g02_inventory_movement_effects";
const sqliteIntegerMinimum = -(1n << 63n);
const sqliteIntegerMaximum = (1n << 63n) - 1n;

class PlannerStalledError extends Error {
  constructor(remaining, completedSteps, rounds) {
    super("RESTORE_DEPENDENCY_PLANNER_STALLED");
    this.code = "RESTORE_DEPENDENCY_PLANNER_STALLED";
    this.remaining = remaining;
    this.completedSteps = completedSteps;
    this.rounds = rounds;
  }
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replaceAll('"', '""')}"`;
}

function normalizeError(error) {
  return String(error?.message ?? error).replace(/\s+/g, " ").trim();
}

function splitSqlValues(source) {
  const values = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "'") {
      current += character;
      if (quoted && source[index + 1] === "'") {
        current += source[index + 1];
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      values.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  if (quoted) throw new Error("Unterminated SQL string in exported INSERT");
  values.push(current.trim());
  return values;
}

function canonicalSqlToken(token) {
  const value = token.trim();
  if (/^NULL$/i.test(value)) return "NULL";
  if (/^[xX]'[0-9a-fA-F]*'$/.test(value)) return `X'${value.slice(2, -1).toUpperCase()}'`;
  if (value.startsWith("'") && value.endsWith("'")) {
    const decoded = value.slice(1, -1).replaceAll("''", "'");
    return `'${decoded.replaceAll("'", "''")}'`;
  }
  if (/^[+-]?\d+$/.test(value)) return BigInt(value).toString();
  if (/^[+-]?(?:\d+\.\d*|\d*\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return String(Number(value));
  throw new Error(`Unsupported exported SQL value: ${value.slice(0, 80)}`);
}

function parseInsert(line) {
  const match = line.match(/^INSERT INTO "([^"]+)" \((.+)\) VALUES\((.*)\);$/);
  if (!match) throw new Error(`Unsupported export statement: ${line.slice(0, 140)}`);
  const [, table, rawColumns, rawValues] = match;
  const columns = [...rawColumns.matchAll(/"([^"]+)"/g)].map((column) => column[1]);
  const values = splitSqlValues(rawValues).map(canonicalSqlToken);
  if (columns.length === 0 || columns.length !== values.length) {
    throw new Error(`Export column/value mismatch for ${table}`);
  }
  return { table, columns, values, line };
}

function buildInsertStatement(table, columns, values) {
  return `INSERT INTO ${quoteIdentifier(table)} (${columns.map(quoteIdentifier).join(",")}) VALUES(${values.join(",")});`;
}

function parseRequiredIntegerToken(token, label) {
  if (!/^[+-]?\d+$/.test(String(token))) {
    throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:${label}:NOT_INTEGER`);
  }
  const value = BigInt(token);
  if (value < sqliteIntegerMinimum || value > sqliteIntegerMaximum) {
    throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:${label}:OUT_OF_SQLITE_RANGE`);
  }
  return value;
}

function prepareInventoryProjection(parsed) {
  const itemBatch = parsed.batches.get(inventoryItemsTable);
  const lotBatch = parsed.batches.get(inventoryLotsTable);
  const effectBatch = parsed.batches.get(inventoryEffectsTable);
  if (!itemBatch && !lotBatch && !effectBatch) return { items: [] };
  if (!itemBatch) throw new Error("RESTORE_INVENTORY_BASELINE_INVALID:INVENTORY_ITEMS_MISSING");
  if ((effectBatch?.rows.length ?? 0) > 0 && !lotBatch) {
    throw new Error("RESTORE_INVENTORY_BASELINE_INVALID:INVENTORY_LOTS_MISSING");
  }

  const itemsById = new Map();
  for (let rowIndex = 0; rowIndex < itemBatch.rows.length; rowIndex += 1) {
    const row = itemBatch.rows[rowIndex];
    const id = row.get("id");
    const quantityToken = row.get("quantity");
    const updatedAt = row.get("updated_at");
    if (id === undefined || quantityToken === undefined || updatedAt === undefined || updatedAt === "NULL") {
      throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:ITEM_METADATA_MISSING:${rowIndex + 1}`);
    }
    if (itemsById.has(id)) throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:DUPLICATE_ITEM:${id}`);
    const backupQuantity = parseRequiredIntegerToken(quantityToken, `ITEM_QUANTITY:${id}`);
    if (backupQuantity < 0n) throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:NEGATIVE_BACKUP_QUANTITY:${id}`);
    itemsById.set(id, {
      id,
      rowIndex,
      backupQuantity,
      backupUpdatedAt: updatedAt,
      netStockEffect: 0n,
    });
  }

  const lotToItem = new Map();
  for (let rowIndex = 0; rowIndex < (lotBatch?.rows.length ?? 0); rowIndex += 1) {
    const row = lotBatch.rows[rowIndex];
    const lotId = row.get("id");
    const itemId = row.get("item_id");
    if (lotId === undefined || itemId === undefined) {
      throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:LOT_METADATA_MISSING:${rowIndex + 1}`);
    }
    if (lotToItem.has(lotId)) throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:DUPLICATE_LOT:${lotId}`);
    if (!itemsById.has(itemId)) throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:LOT_ITEM_MISSING:${lotId}`);
    lotToItem.set(lotId, itemId);
  }

  for (let rowIndex = 0; rowIndex < (effectBatch?.rows.length ?? 0); rowIndex += 1) {
    const row = effectBatch.rows[rowIndex];
    const lotId = row.get("lot_id");
    const effectToken = row.get("stock_effect");
    if (lotId === undefined || effectToken === undefined) {
      throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:EFFECT_METADATA_MISSING:${rowIndex + 1}`);
    }
    const itemId = lotToItem.get(lotId);
    if (itemId === undefined) throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:EFFECT_LOT_MISSING:${lotId}`);
    const effect = parseRequiredIntegerToken(effectToken, `STOCK_EFFECT:${lotId}:${rowIndex + 1}`);
    const item = itemsById.get(itemId);
    item.netStockEffect += effect;
    if (item.netStockEffect < sqliteIntegerMinimum || item.netStockEffect > sqliteIntegerMaximum) {
      throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:NET_EFFECT_OUT_OF_RANGE:${itemId}`);
    }
  }

  const items = [];
  for (const item of itemsById.values()) {
    const baselineQuantity = item.backupQuantity - item.netStockEffect;
    if (baselineQuantity < 0n || baselineQuantity > sqliteIntegerMaximum) {
      throw new Error(`RESTORE_INVENTORY_BASELINE_INVALID:BASELINE_OUT_OF_RANGE:${item.id}`);
    }
    const row = itemBatch.rows[item.rowIndex];
    const columns = [...row.keys()];
    const restoreValues = columns.map((column) => (
      column === "quantity" ? baselineQuantity.toString() : row.get(column)
    ));
    itemBatch.statements[item.rowIndex] = buildInsertStatement(inventoryItemsTable, columns, restoreValues);
    items.push({
      id: item.id,
      backupQuantity: item.backupQuantity.toString(),
      baselineQuantity: baselineQuantity.toString(),
      netStockEffect: item.netStockEffect.toString(),
      backupUpdatedAt: item.backupUpdatedAt,
    });
  }
  return { items };
}

function makeConflictAwareLinkInsert(line, parentColumn) {
  if (!line.endsWith(";")) throw new Error(`Restore INSERT is missing a terminator: ${line.slice(0, 120)}`);
  return `${line.slice(0, -1)} ON CONFLICT(${quoteIdentifier(parentColumn)}) DO NOTHING;`;
}

function parseDataExport(sourceSql) {
  const batches = new Map();
  let sourceStatements = 0;
  let omittedSqliteSequenceStatements = 0;

  for (const rawLine of sourceSql.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("--")) continue;
    if (/^PRAGMA\s+foreign_keys\s*=\s*OFF/i.test(line)) {
      throw new Error("RESTORE_FOREIGN_KEYS_MUST_REMAIN_ENABLED");
    }
    if (
      line === "PRAGMA defer_foreign_keys=TRUE;"
      || line === "BEGIN TRANSACTION;"
      || line === "COMMIT;"
    ) continue;

    const parsed = parseInsert(line);
    sourceStatements += 1;
    if (parsed.table === "sqlite_sequence") {
      omittedSqliteSequenceStatements += 1;
      continue;
    }
    if (!batches.has(parsed.table)) {
      batches.set(parsed.table, { table: parsed.table, statements: [], rows: [] });
    }
    const batch = batches.get(parsed.table);
    const linkConfig = derivedLinkConfigs.get(parsed.table);
    batch.statements.push(linkConfig ? makeConflictAwareLinkInsert(line, linkConfig.parentColumn) : line);
    batch.rows.push(new Map(parsed.columns.map((column, index) => [column, parsed.values[index]])));
  }

  const parsed = { batches, sourceStatements, omittedSqliteSequenceStatements };
  parsed.inventoryProjection = prepareInventoryProjection(parsed);
  return parsed;
}

function restoreGuardName(table) {
  return `${helperTriggerPrefix}${table}`;
}

function createMismatchGuard(table, parentColumn) {
  return `CREATE TRIGGER ${quoteIdentifier(restoreGuardName(table))}
BEFORE INSERT ON ${quoteIdentifier(table)}
WHEN EXISTS (
  SELECT 1 FROM ${quoteIdentifier(table)}
  WHERE ${quoteIdentifier(parentColumn)} = NEW.${quoteIdentifier(parentColumn)}
    AND ${quoteIdentifier("ownership_cycle_id")} IS NOT NEW.${quoteIdentifier("ownership_cycle_id")}
)
BEGIN
  SELECT RAISE(ABORT, 'RESTORE_DERIVED_LINK_MISMATCH:${table}');
END;`;
}

function inventoryProjectionGuardName() {
  return `${helperTriggerPrefix}inventory_projection`;
}

function createInventoryProjectionGuard(projection) {
  if (projection.items.length === 0) return undefined;
  const mismatches = projection.items.map((item) => (
    `(OLD.${quoteIdentifier("id")} IS ${item.id} AND OLD.${quoteIdentifier("quantity")} IS NOT ${item.backupQuantity})`
  ));
  return `CREATE TRIGGER ${quoteIdentifier(inventoryProjectionGuardName())}
BEFORE UPDATE OF ${quoteIdentifier("updated_at")} ON ${quoteIdentifier(inventoryItemsTable)}
WHEN ${mismatches.join("\n  OR ")}
BEGIN
  SELECT RAISE(ABORT, 'RESTORE_INVENTORY_PROJECTION_MISMATCH');
END;`;
}

function buildInventoryProjectionFinalizationSql(projection) {
  if (projection.items.length === 0) return [];
  const guard = createInventoryProjectionGuard(projection);
  return [
    "-- Verify the replayed stock projection before restoring backup timestamps; quantity is never overwritten.",
    guard,
    ...projection.items.map((item) => (
      `UPDATE ${quoteIdentifier(inventoryItemsTable)} SET ${quoteIdentifier("updated_at")}=${item.backupUpdatedAt} WHERE ${quoteIdentifier("id")} IS ${item.id};`
    )),
    `DROP TRIGGER ${quoteIdentifier(inventoryProjectionGuardName())};`,
  ];
}

function activeDerivedLinkTables(parsed) {
  return [...derivedLinkConfigs.keys()].filter((table) => parsed.batches.has(table));
}

function installMismatchGuards(database, tables) {
  for (const table of tables) {
    database.exec(createMismatchGuard(table, derivedLinkConfigs.get(table).parentColumn));
  }
}

function listTriggerNames(database) {
  return database.prepare(
    "SELECT name FROM sqlite_schema WHERE type='trigger' ORDER BY name",
  ).all().map((row) => row.name);
}

function assertDatabaseGuardsEnabled(database) {
  const foreignKeys = Number(Object.values(database.prepare("PRAGMA foreign_keys").get())[0]);
  const deferredForeignKeys = Number(Object.values(database.prepare("PRAGMA defer_foreign_keys").get())[0]);
  if (foreignKeys !== 1) throw new Error("RESTORE_FOREIGN_KEYS_NOT_ENABLED");
  if (deferredForeignKeys !== 0) throw new Error("RESTORE_FOREIGN_KEYS_UNEXPECTEDLY_DEFERRED");
}

function createTemporaryDatabase(DatabaseSync, schemaSql) {
  const directory = mkdtempSync(path.join(tmpdir(), "parsacar-pilot-restore-"));
  const databasePath = path.join(directory, "restore.sqlite");
  const database = new DatabaseSync(databasePath);
  let closed = false;
  try {
    database.exec("PRAGMA foreign_keys=ON;");
    database.exec(schemaSql);
    database.exec("PRAGMA defer_foreign_keys=FALSE;");
    database.exec("PRAGMA foreign_keys=ON;");
    assertDatabaseGuardsEnabled(database);
  } catch (error) {
    database.close();
    closed = true;
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    database,
    directory,
    cleanup() {
      if (!closed) {
        database.close();
        closed = true;
      }
      rmSync(directory, { recursive: true, force: true });
      if (existsSync(directory)) throw new Error(`TEMPORARY_DATABASE_CLEANUP_FAILED:${directory}`);
    },
  };
}

function describeRow(batch, rowIndex) {
  const row = batch.rows[rowIndex];
  const identity = {};
  for (const [column, value] of row.entries()) {
    if ((column === "id" || column.endsWith("_id") || column === "movement_kind" || column === "revision")
      && Object.keys(identity).length < 4) identity[column] = value;
  }
  return {
    rowIndex: rowIndex + 1,
    statementSha256: createHash("sha256").update(batch.statements[rowIndex]).digest("hex"),
    identity,
  };
}

function executeInSavepoint(database, savepoint, sql) {
  database.exec(`SAVEPOINT ${quoteIdentifier(savepoint)};`);
  try {
    database.exec(sql);
    database.exec(`RELEASE SAVEPOINT ${quoteIdentifier(savepoint)};`);
    return { success: true };
  } catch (error) {
    const failure = normalizeError(error);
    try {
      database.exec(`ROLLBACK TO SAVEPOINT ${quoteIdentifier(savepoint)};`);
      database.exec(`RELEASE SAVEPOINT ${quoteIdentifier(savepoint)};`);
    } catch (rollbackError) {
      throw new Error(`RESTORE_PLANNER_ROLLBACK_FAILED:${normalizeError(rollbackError)}`);
    }
    return { success: false, error: failure };
  }
}

function discoverRestoreOrder(database, parsed) {
  const states = new Map([...parsed.batches].map(([table, batch]) => [table, {
    table,
    batch,
    mode: "batch",
    pendingRows: new Set(batch.statements.map((_, index) => index)),
    tableAttempts: 0,
    rowAttempts: new Map(),
    batchError: undefined,
    rowErrors: new Map(),
    completed: false,
  }]));
  const steps = [];
  const tableCompletionOrder = [];
  let round = 0;

  while ([...states.values()].some((state) => !state.completed)) {
    round += 1;
    let roundProgress = 0;

    for (const state of states.values()) {
      if (state.completed) continue;
      if (state.mode === "batch") {
        state.tableAttempts += 1;
        const result = executeInSavepoint(
          database,
          `planner_table_${round}_${state.tableAttempts}`,
          state.batch.statements.join("\n"),
        );
        if (result.success) {
          steps.push({ kind: "table", table: state.table, rowIndexes: [...state.pendingRows] });
          state.pendingRows.clear();
          state.completed = true;
          tableCompletionOrder.push(state.table);
          roundProgress += state.batch.statements.length;
          continue;
        }
        state.batchError = result.error;
        state.mode = "rows";
      }

      let rowRound = 0;
      while (state.pendingRows.size > 0) {
        rowRound += 1;
        let rowProgress = 0;
        for (const rowIndex of [...state.pendingRows]) {
          const attemptKey = `${state.table}#${rowIndex + 1}`;
          const attempt = (state.rowAttempts.get(rowIndex) ?? 0) + 1;
          state.rowAttempts.set(rowIndex, attempt);
          const result = executeInSavepoint(
            database,
            `planner_row_${round}_${rowRound}_${createHash("sha1").update(attemptKey).digest("hex").slice(0, 10)}_${attempt}`,
            state.batch.statements[rowIndex],
          );
          if (result.success) {
            steps.push({ kind: "row", table: state.table, rowIndex });
            state.pendingRows.delete(rowIndex);
            state.rowErrors.delete(rowIndex);
            rowProgress += 1;
            roundProgress += 1;
          } else {
            state.rowErrors.set(rowIndex, result.error);
          }
        }
        if (rowProgress === 0) break;
      }

      if (state.pendingRows.size === 0) {
        state.completed = true;
        tableCompletionOrder.push(state.table);
      }
    }

    if (roundProgress === 0) {
      const remaining = [...states.values()].filter((state) => !state.completed).map((state) => ({
        table: state.table,
        mode: state.mode,
        tableAttempts: state.tableAttempts,
        batchError: state.batchError,
        rows: [...state.pendingRows].map((rowIndex) => ({
          ...describeRow(state.batch, rowIndex),
          attempts: state.rowAttempts.get(rowIndex) ?? 0,
          error: state.rowErrors.get(rowIndex) ?? "UNKNOWN_ROW_DEPENDENCY",
        })),
      }));
      throw new PlannerStalledError(remaining, steps, round);
    }
  }

  return {
    steps,
    tableCompletionOrder,
    rounds: round,
    tableAttempts: Object.fromEntries([...states].map(([table, state]) => [table, state.tableAttempts])),
    rowAttempts: Object.fromEntries([...states].flatMap(([table, state]) => (
      [...state.rowAttempts].map(([rowIndex, attempts]) => [`${table}#${rowIndex + 1}`, attempts])
    ))),
  };
}

function buildOrderedRestoreSql(parsed, plan) {
  const linkTables = activeDerivedLinkTables(parsed);
  const lines = [
    "-- Dependency-planned data restore. Foreign keys and all schema triggers remain enabled.",
    "-- Trigger-derived links are exact no-ops; cycle mismatches abort fail-closed.",
    `-- Discovered table completion order: ${plan.tableCompletionOrder.join(" -> ")}`,
  ];
  for (const table of linkTables) {
    lines.push(createMismatchGuard(table, derivedLinkConfigs.get(table).parentColumn));
  }
  for (const step of plan.steps) {
    const batch = parsed.batches.get(step.table);
    if (step.kind === "table") lines.push(...step.rowIndexes.map((index) => batch.statements[index]));
    else lines.push(batch.statements[step.rowIndex]);
  }
  lines.push(...buildInventoryProjectionFinalizationSql(parsed.inventoryProjection));
  for (const table of linkTables) {
    lines.push(`DROP TRIGGER ${quoteIdentifier(restoreGuardName(table))};`);
  }
  return `${lines.join("\n")}\n`;
}

function canonicalDatabaseValue(value) {
  if (value === null) return "NULL";
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") return String(value);
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString("hex").toUpperCase()}'`;
  throw new Error(`Unsupported SQLite result value: ${typeof value}`);
}

function canonicalExpectedRows(batch, columns) {
  if (!batch) return [];
  return batch.rows.map((row) => columns.map((column) => {
    if (!row.has(column)) throw new Error(`Backup row for ${batch.table} omits ${column}`);
    return `${column}=${row.get(column)}`;
  }).join("|")).sort();
}

function canonicalActualRows(database, table, columns) {
  const selected = columns.map(quoteIdentifier).join(",");
  return database.prepare(`SELECT ${selected} FROM ${quoteIdentifier(table)}`).all().map((row) => (
    columns.map((column) => `${column}=${canonicalDatabaseValue(row[column])}`).join("|")
  )).sort();
}

function diffRows(expected, actual) {
  if (expected.length !== actual.length || expected.some((row, index) => row !== actual[index])) {
    const expectedSet = new Set(expected);
    const actualSet = new Set(actual);
    return {
      expectedCount: expected.length,
      actualCount: actual.length,
      missing: expected.filter((row) => !actualSet.has(row)).slice(0, 10),
      unexpected: actual.filter((row) => !expectedSet.has(row)).slice(0, 10),
    };
  }
  return undefined;
}

function assertSameRows(label, expected, actual) {
  const difference = diffRows(expected, actual);
  if (difference) {
    const error = new Error(`${label}_MISMATCH`);
    error.details = difference;
    throw error;
  }
}

function schemaColumns(database, table) {
  return database.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all().map((row) => row.name);
}

function runLocalGates(database, parsed, originalTriggers) {
  assertDatabaseGuardsEnabled(database);
  const restoredTriggers = listTriggerNames(database);
  assertSameRows("SCHEMA_TRIGGER_SET", originalTriggers, restoredTriggers);
  if (restoredTriggers.some((name) => name.startsWith(helperTriggerPrefix))) {
    throw new Error("RESTORE_HELPER_TRIGGER_LEAK");
  }

  const schemaTables = database.prepare(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).all().map((row) => row.name);
  const rowCountMismatches = [];
  const nonZeroCounts = {};
  for (const table of schemaTables) {
    const expected = parsed.batches.get(table)?.rows.length ?? 0;
    const actual = Number(database.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`).get().count);
    if (actual !== 0) nonZeroCounts[table] = actual;
    if (expected !== actual) rowCountMismatches.push({ table, expected, actual });
  }

  let exactContentTables = 0;
  const exactContentMismatches = [];
  for (const table of schemaTables) {
    if (derivedLinkConfigs.has(table)) continue;
    const columns = schemaColumns(database, table).sort();
    const expected = canonicalExpectedRows(parsed.batches.get(table), columns);
    const actual = canonicalActualRows(database, table, columns);
    const difference = diffRows(expected, actual);
    if (difference) exactContentMismatches.push({ table, ...difference });
    exactContentTables += 1;
  }

  const linkCounts = {};
  const linkSetMismatches = [];
  for (const [table, config] of derivedLinkConfigs) {
    const columns = [config.parentColumn, "ownership_cycle_id"];
    const expected = canonicalExpectedRows(parsed.batches.get(table), columns);
    const actual = canonicalActualRows(database, table, columns);
    const difference = diffRows(expected, actual);
    if (difference) linkSetMismatches.push({ table, ...difference });
    linkCounts[table] = actual.length;
  }

  const recorderCounts = {};
  const recorderMismatches = [];
  for (const table of exactRecorderTables) {
    const columns = schemaColumns(database, table).sort();
    const expected = canonicalExpectedRows(parsed.batches.get(table), columns);
    const actual = canonicalActualRows(database, table, columns);
    const difference = diffRows(expected, actual);
    if (difference) recorderMismatches.push({ table, ...difference });
    recorderCounts[table] = actual.length;
  }

  const foreignKeyViolations = database.prepare("PRAGMA foreign_key_check").all();
  const quickCheck = String(Object.values(database.prepare("PRAGMA quick_check").get())[0]);

  const attachmentSourceMismatch = Number(database.prepare(`
    SELECT COUNT(*) AS count
    FROM p0_attachment_intents intent
    WHERE (intent.source_kind='work_order_update' AND NOT EXISTS (
      SELECT 1 FROM p0_work_order_updates update_row
      JOIN p0_work_orders work_order ON work_order.id=update_row.work_order_id
      WHERE update_row.id=intent.source_id
        AND work_order.organization_id=intent.organization_id
        AND work_order.vehicle_id=intent.vehicle_id
        AND work_order.ownership_cycle_id=intent.ownership_cycle_id
    )) OR (intent.source_kind='provider_work' AND NOT EXISTS (
      SELECT 1 FROM p0_provider_work provider_work
      WHERE provider_work.id=intent.source_id
        AND provider_work.organization_id=intent.organization_id
        AND provider_work.vehicle_id=intent.vehicle_id
        AND provider_work.ownership_cycle_id=intent.ownership_cycle_id
    ))
  `).get().count);
  const envelopeRevisionMismatch = Number(database.prepare(`
    SELECT COUNT(*) AS count
    FROM r1_g05_event_revisions revision
    WHERE NOT EXISTS (
      SELECT 1 FROM r1_g05_event_envelopes envelope WHERE envelope.event_id=revision.event_id
    ) OR (revision.revision=1 AND NOT EXISTS (
      SELECT 1 FROM r1_g05_event_envelopes envelope
      WHERE envelope.event_id=revision.event_id
        AND envelope.recorder_subject_id=revision.created_by_subject_id
    ))
  `).get().count);
  const inventoryMovementRows = database.prepare(`
    SELECT movement_id,movement_kind,parent_movement_id,quantity,business_occurred_on
    FROM r1_g02_inventory_movement_effects
    ORDER BY business_occurred_on,created_at,movement_id
  `).all();
  const inventoryMovementKinds = inventoryMovementRows.map((row) => row.movement_kind);
  const expectedInventoryKinds = (parsed.batches.get("r1_g02_inventory_movement_effects")?.rows ?? [])
    .map((row) => row.get("movement_kind"))
    .sort();
  const actualInventoryKinds = inventoryMovementKinds.map((kind) => canonicalDatabaseValue(kind)).sort();
  const inventoryMovementMismatch = diffRows(expectedInventoryKinds, actualInventoryKinds);

  const failures = {};
  if (rowCountMismatches.length > 0) failures.rowCountMismatches = rowCountMismatches;
  if (exactContentMismatches.length > 0) failures.exactContentMismatches = exactContentMismatches;
  if (linkSetMismatches.length > 0) failures.linkSetMismatches = linkSetMismatches;
  if (recorderMismatches.length > 0) failures.recorderMismatches = recorderMismatches;
  if (foreignKeyViolations.length > 0) failures.foreignKeyViolations = foreignKeyViolations;
  if (quickCheck !== "ok") failures.quickCheck = quickCheck;
  if (attachmentSourceMismatch !== 0) failures.attachmentSourceMismatch = attachmentSourceMismatch;
  if (envelopeRevisionMismatch !== 0) failures.envelopeRevisionMismatch = envelopeRevisionMismatch;
  if (inventoryMovementMismatch) failures.inventoryMovementMismatch = inventoryMovementMismatch;
  if (Object.keys(failures).length > 0) {
    const error = new Error("RESTORE_LOCAL_GATE_FAILURE");
    error.details = failures;
    throw error;
  }

  return {
    rowCounts: {
      comparedTables: schemaTables.length,
      mismatches: 0,
      nonZeroCounts,
    },
    exactContent: {
      comparedTables: exactContentTables,
      mismatches: exactContentMismatches.length,
      derivedLinkMetadataComparedSeparately: [...derivedLinkConfigs.keys()],
    },
    exactLinkSets: linkCounts,
    exactRecorderTables: recorderCounts,
    foreignKeyViolations: foreignKeyViolations.length,
    quickCheck,
    attachmentSourceMismatch,
    envelopeRevisionMismatch,
    receiptInstallReturn: {
      rows: inventoryMovementRows.length,
      kinds: inventoryMovementKinds,
      exactBackupMatch: true,
    },
    triggerCount: restoredTriggers.length,
  };
}

async function planAndValidate(schemaSql, dataSql) {
  const { DatabaseSync } = await import("node:sqlite");
  const parsed = parseDataExport(dataSql);
  const linkTables = activeDerivedLinkTables(parsed);
  let plannerResource;
  let validationResource;
  let plan;
  let orderedSql;
  let gates;
  let plannerDatabaseRemoved = false;
  let validationDatabaseRemoved = false;

  try {
    plannerResource = createTemporaryDatabase(DatabaseSync, schemaSql);
    const originalTriggers = listTriggerNames(plannerResource.database);
    installMismatchGuards(plannerResource.database, linkTables);
    plan = discoverRestoreOrder(plannerResource.database, parsed);
    orderedSql = buildOrderedRestoreSql(parsed, plan);
    plannerResource.cleanup();
    plannerResource = undefined;
    plannerDatabaseRemoved = true;

    validationResource = createTemporaryDatabase(DatabaseSync, schemaSql);
    const validationOriginalTriggers = listTriggerNames(validationResource.database);
    assertSameRows("SCHEMA_TRIGGER_BASELINE", originalTriggers, validationOriginalTriggers);
    validationResource.database.exec(orderedSql);
    gates = runLocalGates(validationResource.database, parsed, validationOriginalTriggers);
    validationResource.cleanup();
    validationResource = undefined;
    validationDatabaseRemoved = true;
  } finally {
    if (plannerResource) {
      plannerResource.cleanup();
      plannerDatabaseRemoved = true;
    }
    if (validationResource) {
      validationResource.cleanup();
      validationDatabaseRemoved = true;
    }
  }

  const envelopeIndex = plan.steps.findIndex((step) => step.table === "r1_g05_event_envelopes");
  const revisionIndex = plan.steps.findIndex((step) => step.table === "r1_g05_event_revisions");
  if (revisionIndex >= 0 && (envelopeIndex < 0 || envelopeIndex > revisionIndex)) {
    throw new Error("RESTORE_PLANNER_DID_NOT_ORDER_ENVELOPE_BEFORE_REVISION");
  }

  return {
    parsed,
    orderedSql,
    plan,
    gates,
    plannerDatabaseRemoved,
    validationDatabaseRemoved,
  };
}

function canonicalParsedRows(parsed, table, columns) {
  return canonicalExpectedRows(parsed.batches.get(table), columns);
}

function compareDataExports(expectedSql, actualSql) {
  const expected = parseDataExport(expectedSql);
  const actual = parseDataExport(actualSql);
  const tables = [...new Set([...expected.batches.keys(), ...actual.batches.keys()])].sort();
  const rowCountMismatches = [];
  for (const table of tables) {
    const expectedCount = expected.batches.get(table)?.rows.length ?? 0;
    const actualCount = actual.batches.get(table)?.rows.length ?? 0;
    if (expectedCount !== actualCount) rowCountMismatches.push({ table, expected: expectedCount, actual: actualCount });
  }
  if (rowCountMismatches.length > 0) {
    const error = new Error("REMOTE_RESTORE_ROW_COUNT_MISMATCH");
    error.details = rowCountMismatches;
    throw error;
  }

  let exactContentTables = 0;
  for (const table of tables) {
    if (derivedLinkConfigs.has(table)) continue;
    const expectedBatch = expected.batches.get(table);
    const actualBatch = actual.batches.get(table);
    const columns = [...new Set([
      ...(expectedBatch?.rows[0] ? [...expectedBatch.rows[0].keys()] : []),
      ...(actualBatch?.rows[0] ? [...actualBatch.rows[0].keys()] : []),
    ])].sort();
    if (columns.length > 0) {
      assertSameRows(
        `REMOTE_EXACT_CONTENT_${table}`,
        canonicalParsedRows(expected, table, columns),
        canonicalParsedRows(actual, table, columns),
      );
    }
    exactContentTables += 1;
  }

  const exactSets = {};
  for (const [table, config] of derivedLinkConfigs) {
    const columns = [config.parentColumn, "ownership_cycle_id"];
    const expectedRows = canonicalParsedRows(expected, table, columns);
    const actualRows = canonicalParsedRows(actual, table, columns);
    assertSameRows(`REMOTE_LINK_SET_${table}`, expectedRows, actualRows);
    exactSets[table] = actualRows.length;
  }
  for (const table of exactRecorderTables) {
    const expectedBatch = expected.batches.get(table);
    const actualBatch = actual.batches.get(table);
    const columns = [...new Set([
      ...(expectedBatch?.rows[0] ? [...expectedBatch.rows[0].keys()] : []),
      ...(actualBatch?.rows[0] ? [...actualBatch.rows[0].keys()] : []),
    ])].sort();
    assertSameRows(
      `REMOTE_EXACT_${table}`,
      canonicalParsedRows(expected, table, columns),
      canonicalParsedRows(actual, table, columns),
    );
    exactSets[table] = actualBatch?.rows.length ?? 0;
  }

  return {
    comparedTables: tables.length,
    rowCountMismatches: 0,
    exactContentTables,
    exactContentMismatches: 0,
    exactSets,
  };
}

async function runSelfTest() {
  const schemaSql = `
    CREATE TABLE vehicle_ownership_cycles (id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE domain_records (id TEXT PRIMARY KEY NOT NULL, derived_cycle_id TEXT NOT NULL);
    CREATE TABLE domain_record_cycles (
      domain_record_id TEXT PRIMARY KEY NOT NULL,
      ownership_cycle_id TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
      FOREIGN KEY (domain_record_id) REFERENCES domain_records(id),
      FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id)
    );
    CREATE TRIGGER domain_records_auto_link AFTER INSERT ON domain_records BEGIN
      INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id)
      VALUES (NEW.id,NEW.derived_cycle_id);
    END;
    CREATE TABLE r1_g05_event_envelopes (
      event_id TEXT PRIMARY KEY NOT NULL,
      recorder_subject_id TEXT NOT NULL
    );
    CREATE TABLE r1_g05_event_revisions (
      event_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      created_by_subject_id TEXT NOT NULL,
      PRIMARY KEY(event_id,revision)
    );
    CREATE TRIGGER revision_envelope_guard BEFORE INSERT ON r1_g05_event_revisions
    WHEN NEW.revision=1 AND NOT EXISTS (
      SELECT 1 FROM r1_g05_event_envelopes envelope
      WHERE envelope.event_id=NEW.event_id
        AND envelope.recorder_subject_id=NEW.created_by_subject_id
    ) BEGIN SELECT RAISE(ABORT,'requires envelope'); END;
    CREATE TABLE inventory_items (
      id INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE r1_g02_inventory_lots (
      id TEXT PRIMARY KEY NOT NULL,
      item_id INTEGER NOT NULL,
      FOREIGN KEY (item_id) REFERENCES inventory_items(id)
    );
    CREATE TABLE r1_g02_inventory_movement_effects (
      movement_id INTEGER PRIMARY KEY NOT NULL,
      lot_id TEXT NOT NULL,
      movement_kind TEXT NOT NULL,
      parent_movement_id INTEGER,
      quantity INTEGER NOT NULL,
      stock_effect INTEGER NOT NULL,
      business_occurred_on TEXT NOT NULL,
      FOREIGN KEY (lot_id) REFERENCES r1_g02_inventory_lots(id)
    );
    CREATE TRIGGER install_requires_receipt BEFORE INSERT ON r1_g02_inventory_movement_effects
    WHEN NEW.movement_kind='install' AND NOT EXISTS (
      SELECT 1 FROM r1_g02_inventory_movement_effects effect
      WHERE effect.lot_id=NEW.lot_id AND effect.movement_kind='receipt'
    ) BEGIN SELECT RAISE(ABORT,'install requires receipt'); END;
    CREATE TRIGGER return_requires_install BEFORE INSERT ON r1_g02_inventory_movement_effects
    WHEN NEW.movement_kind='return' AND NOT EXISTS (
      SELECT 1 FROM r1_g02_inventory_movement_effects effect
      WHERE effect.movement_id=NEW.parent_movement_id
        AND effect.lot_id=NEW.lot_id
        AND effect.movement_kind='install'
        AND date(effect.business_occurred_on)<=date(NEW.business_occurred_on)
        AND effect.quantity>=NEW.quantity
    ) BEGIN SELECT RAISE(ABORT,'return exceeds or predates install'); END;
    CREATE TRIGGER effect_apply_stock AFTER INSERT ON r1_g02_inventory_movement_effects BEGIN
      UPDATE inventory_items
      SET quantity=quantity+NEW.stock_effect,updated_at=CURRENT_TIMESTAMP
      WHERE id=(SELECT item_id FROM r1_g02_inventory_lots WHERE id=NEW.lot_id);
    END;
  `;
  const dataSql = [
    `INSERT INTO "r1_g02_inventory_movement_effects" ("movement_id","lot_id","movement_kind","parent_movement_id","quantity","stock_effect","business_occurred_on") VALUES(3,'LOT-1','return',2,1,1,'2026-08-31');`,
    `INSERT INTO "r1_g02_inventory_movement_effects" ("movement_id","lot_id","movement_kind","parent_movement_id","quantity","stock_effect","business_occurred_on") VALUES(2,'LOT-1','install',NULL,2,-2,'2026-08-31');`,
    `INSERT INTO "r1_g02_inventory_movement_effects" ("movement_id","lot_id","movement_kind","parent_movement_id","quantity","stock_effect","business_occurred_on") VALUES(1,'LOT-1','receipt',NULL,2,2,'2026-08-31');`,
    `INSERT INTO "r1_g02_inventory_lots" ("id","item_id") VALUES('LOT-1',101);`,
    `INSERT INTO "inventory_items" ("id","name","quantity","updated_at") VALUES(101,'Projection item',1,'2000-01-01 00:00:00');`,
    `INSERT INTO "r1_g05_event_revisions" ("event_id","revision","created_by_subject_id") VALUES('EVENT-1',1,'SUBJECT-1');`,
    `INSERT INTO "domain_record_cycles" ("domain_record_id","ownership_cycle_id","created_at") VALUES('RECORD-1','CYCLE-1','2000-01-01 00:00:00');`,
    `INSERT INTO "domain_records" ("id","derived_cycle_id") VALUES('RECORD-1','CYCLE-1');`,
    `INSERT INTO "r1_g05_event_envelopes" ("event_id","recorder_subject_id") VALUES('EVENT-1','SUBJECT-1');`,
    `INSERT INTO "vehicle_ownership_cycles" ("id") VALUES('CYCLE-1');`,
  ].join("\n");
  const { DatabaseSync } = await import("node:sqlite");
  const parsed = parseDataExport(dataSql);
  const projection = parsed.inventoryProjection.items[0];
  if (!projection
    || projection.backupQuantity !== "1"
    || projection.netStockEffect !== "1"
    || projection.baselineQuantity !== "0") {
    throw new Error(`SELF_TEST_FAILED: unexpected inventory projection ${JSON.stringify(projection)}`);
  }
  let plannerResource;
  let validationResource;
  try {
    plannerResource = createTemporaryDatabase(DatabaseSync, schemaSql);
    installMismatchGuards(plannerResource.database, activeDerivedLinkTables(parsed));
    const plan = discoverRestoreOrder(plannerResource.database, parsed);
    const envelopeIndex = plan.steps.findIndex((step) => step.table === "r1_g05_event_envelopes");
    const revisionIndex = plan.steps.findIndex((step) => step.table === "r1_g05_event_revisions");
    if (!(envelopeIndex >= 0 && revisionIndex > envelopeIndex)) {
      throw new Error("SELF_TEST_FAILED: envelope was not planned before revision");
    }
    const inventoryBatch = parsed.batches.get("r1_g02_inventory_movement_effects");
    const inventoryOrder = plan.steps.filter((step) => step.table === "r1_g02_inventory_movement_effects")
      .flatMap((step) => (step.kind === "table" ? step.rowIndexes : [step.rowIndex]))
      .map((rowIndex) => inventoryBatch.rows[rowIndex].get("movement_kind"));
    if (inventoryOrder.join(",") !== "'receipt','install','return'") {
      throw new Error(`SELF_TEST_FAILED: unexpected inventory row order ${inventoryOrder.join(",")}`);
    }
    const orderedSql = buildOrderedRestoreSql(parsed, plan);
    plannerResource.cleanup();
    plannerResource = undefined;

    validationResource = createTemporaryDatabase(DatabaseSync, schemaSql);
    const baselineTriggers = listTriggerNames(validationResource.database);
    validationResource.database.exec(orderedSql);
    const restoredItem = validationResource.database.prepare(
      "SELECT quantity,updated_at FROM inventory_items WHERE id=101",
    ).get();
    if (Number(restoredItem?.quantity) !== 1 || restoredItem?.updated_at !== "2000-01-01 00:00:00") {
      throw new Error(`SELF_TEST_FAILED: projection replay mismatch ${JSON.stringify(restoredItem)}`);
    }
    const itemColumns = schemaColumns(validationResource.database, inventoryItemsTable).sort();
    assertSameRows(
      "SELF_TEST_INVENTORY_EXACT_CONTENT",
      canonicalExpectedRows(parsed.batches.get(inventoryItemsTable), itemColumns),
      canonicalActualRows(validationResource.database, inventoryItemsTable, itemColumns),
    );
    assertSameRows("SELF_TEST_TRIGGER_SET", baselineTriggers, listTriggerNames(validationResource.database));
    process.stdout.write(JSON.stringify({
      planner: "PASS",
      rounds: plan.rounds,
      tableCompletionOrder: plan.tableCompletionOrder,
      envelopeBeforeRevision: true,
      inventoryRowOrder: inventoryOrder,
      inventoryProjection: {
        backupQuantity: projection.backupQuantity,
        netStockEffect: projection.netStockEffect,
        baselineQuantity: projection.baselineQuantity,
        replayQuantity: String(restoredItem.quantity),
        restoredUpdatedAt: restoredItem.updated_at,
        exactContent: true,
      },
      conflictAwareLink: true,
    }));
  } finally {
    if (plannerResource) plannerResource.cleanup();
    if (validationResource) validationResource.cleanup();
  }
}

async function main() {
  const [, , mode, ...arguments_] = process.argv;
  if (mode === "--self-test") {
    await runSelfTest();
    return;
  }
  if (mode === "--plan") {
    const [schemaArgument, dataArgument, outputArgument] = arguments_;
    if (!schemaArgument || !dataArgument || !outputArgument) {
      throw new Error("Usage: node tools/pilot-restore-dependency-aware.mjs --plan <schema.sql> <data.sql> <ordered.sql>");
    }
    const schemaPath = path.resolve(schemaArgument);
    const dataPath = path.resolve(dataArgument);
    const outputPath = path.resolve(outputArgument);
    if (existsSync(outputPath)) throw new Error(`Output already exists: ${outputPath}`);
    const result = await planAndValidate(readFileSync(schemaPath, "utf8"), readFileSync(dataPath, "utf8"));
    writeFileSync(outputPath, result.orderedSql, { mode: 0o600, flag: "wx" });
    chmodSync(outputPath, 0o600);
    process.stdout.write(JSON.stringify({
      result: "FULL_LOCAL_RESTORE_PASS",
      schemaPath,
      dataPath,
      outputPath,
      sourceStatements: result.parsed.sourceStatements,
      omittedSqliteSequenceStatements: result.parsed.omittedSqliteSequenceStatements,
      tableCompletionOrder: result.plan.tableCompletionOrder,
      restoreSteps: result.plan.steps.map((step) => ({
        kind: step.kind,
        table: step.table,
        rows: step.kind === "table" ? step.rowIndexes.map((index) => index + 1) : [step.rowIndex + 1],
      })),
      plannerRounds: result.plan.rounds,
      tableAttempts: result.plan.tableAttempts,
      rowAttempts: result.plan.rowAttempts,
      envelopeBeforeRevision: result.plan.steps.findIndex((step) => step.table === "r1_g05_event_envelopes")
        < result.plan.steps.findIndex((step) => step.table === "r1_g05_event_revisions"),
      gates: result.gates,
      plannerDatabaseRemoved: result.plannerDatabaseRemoved,
      validationDatabaseRemoved: result.validationDatabaseRemoved,
    }));
    return;
  }
  if (mode === "--compare-data") {
    const [expectedArgument, actualArgument] = arguments_;
    if (!expectedArgument || !actualArgument) {
      throw new Error("Usage: node tools/pilot-restore-dependency-aware.mjs --compare-data <backup.sql> <restored.sql>");
    }
    process.stdout.write(JSON.stringify({
      result: "REMOTE_DATA_EXPORT_MATCH",
      ...compareDataExports(readFileSync(path.resolve(expectedArgument), "utf8"), readFileSync(path.resolve(actualArgument), "utf8")),
    }));
    return;
  }
  throw new Error(
    "Usage: node tools/pilot-restore-dependency-aware.mjs --plan <schema.sql> <data.sql> <ordered.sql> | --compare-data <backup.sql> <restored.sql> | --self-test",
  );
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${JSON.stringify({
    result: error.code ?? error.message ?? "RESTORE_TOOL_FAILED",
    error: normalizeError(error),
    remaining: error.remaining,
    completedSteps: error.completedSteps,
    rounds: error.rounds,
    details: error.details,
  })}\n`);
  process.exitCode = 1;
}
