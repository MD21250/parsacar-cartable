import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATION_PATH = join(ROOT, "drizzle", "0041_r1_authorization_bootstrap.sql");

export const REQUIRED_AUTHORIZATION_COLUMNS = Object.freeze({
  d1_migrations: Object.freeze(["id", "name", "applied_at"]),
  authorization_roles: Object.freeze(["id", "label_fa", "is_active"]),
  authorization_capabilities: Object.freeze(["id", "description", "sensitivity"]),
  authorization_role_capabilities: Object.freeze(["role_id", "capability_id"]),
});

const AUTHORIZATION_TABLES = Object.freeze([
  "authorization_roles",
  "authorization_capabilities",
  "authorization_role_capabilities",
]);

function sorted(values) {
  return [...values].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

function stripSqlComments(sql) {
  return String(sql).replace(/^\s*--.*$/gm, "").trim();
}

export function readAuthorizationBootstrapDefinition(sql = readFileSync(MIGRATION_PATH, "utf8")) {
  const executable = stripSqlComments(sql);
  if (/\bd1_migrations\b/i.test(executable)) throw new Error("0041 must never reference d1_migrations");
  const statements = executable.split(";").map((statement) => statement.trim()).filter(Boolean);
  if (statements.length === 0) throw new Error("0041 contains no executable statements");
  for (const statement of statements) {
    const match = statement.match(/^INSERT\s+OR\s+IGNORE\s+INTO\s+([a-z0-9_]+)/i);
    if (!match || !AUTHORIZATION_TABLES.includes(match[1])) {
      throw new Error("0041 contains a non-data-only authorization statement");
    }
  }

  const database = new DatabaseSync(":memory:");
  database.exec([
    "CREATE TABLE authorization_roles (id TEXT PRIMARY KEY,label_fa TEXT NOT NULL,is_active INTEGER NOT NULL)",
    "CREATE TABLE authorization_capabilities (id TEXT PRIMARY KEY,description TEXT NOT NULL,sensitivity TEXT NOT NULL)",
    "CREATE TABLE authorization_role_capabilities (role_id TEXT NOT NULL,capability_id TEXT NOT NULL,PRIMARY KEY(role_id,capability_id))",
  ].join(";"));
  database.exec(executable);
  const insertedRoles = sorted(database.prepare(
    "SELECT id,label_fa,is_active FROM authorization_roles ORDER BY id",
  ).all().map((row) => ({ ...row, is_active: Number(row.is_active) })));
  const insertedCapabilities = sorted(database.prepare(
    "SELECT id,description,sensitivity FROM authorization_capabilities ORDER BY id",
  ).all());
  database.close();

  const referencedCapabilityIds = [...new Set(
    [...executable.matchAll(/[\x27"](r1\.[a-z0-9_.]+)[\x27"]/gi)].map((match) => match[1]),
  )].sort();
  const insertedCapabilityIds = new Set(insertedCapabilities.map((row) => String(row.id)));
  const prerequisiteCapabilityIds = referencedCapabilityIds
    .filter((capabilityId) => !insertedCapabilityIds.has(capabilityId));
  return {
    sql: executable,
    statements,
    insertedRoles,
    insertedCapabilities,
    referencedCapabilityIds,
    prerequisiteCapabilityIds,
  };
}

function wranglerBinary() {
  return process.env.WRANGLER_BIN || join(ROOT, "node_modules", ".bin", "wrangler");
}

function runWrangler(args) {
  const result = spawnSync(wranglerBinary(), args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) {
    throw new Error(String(result.stderr || result.stdout || "Wrangler failed").trim());
  }
  return String(result.stdout || "");
}

function parseWranglerRows(output) {
  const parsed = JSON.parse(output);
  return (Array.isArray(parsed) ? parsed : [parsed])
    .flatMap((entry) => Array.isArray(entry?.results) ? entry.results : []);
}

function remoteRows(options, sql) {
  return parseWranglerRows(runWrangler([
    "d1", "execute", options.database, "--remote", "--config", options.config,
    "--command", sql, "--json",
  ]));
}

function normalizeSnapshot(snapshot) {
  return {
    tables: [...(snapshot.tables || [])].map(String).sort(),
    columns: Object.fromEntries(Object.entries(snapshot.columns || {})
      .map(([table, columns]) => [table, [...columns].map(String).sort()])),
    ledgerCount: snapshot.ledgerCount == null ? null : Number(snapshot.ledgerCount),
    foreignKeyViolations: sorted(snapshot.foreignKeyViolations || []),
    roles: sorted((snapshot.roles || []).map((row) => ({
      id: String(row.id), label_fa: String(row.label_fa), is_active: Number(row.is_active),
    }))),
    capabilities: sorted((snapshot.capabilities || []).map((row) => ({
      id: String(row.id), description: String(row.description), sensitivity: String(row.sensitivity),
    }))),
    grants: sorted((snapshot.grants || []).map((row) => ({
      role_id: String(row.role_id), capability_id: String(row.capability_id),
    }))),
  };
}

export function authorizationSnapshotFromDatabase(database) {
  const tables = database.prepare(
    "SELECT name FROM sqlite_schema WHERE type=\x27table\x27 ORDER BY name",
  ).all().map((row) => String(row.name));
  const columns = {};
  for (const table of Object.keys(REQUIRED_AUTHORIZATION_COLUMNS)) {
    if (tables.includes(table)) {
      columns[table] = database.prepare(`PRAGMA table_info("${table}")`).all()
        .map((row) => String(row.name));
    }
  }
  return normalizeSnapshot({
    tables,
    columns,
    ledgerCount: tables.includes("d1_migrations")
      ? database.prepare("SELECT COUNT(*) AS count FROM d1_migrations").get().count
      : null,
    foreignKeyViolations: database.prepare("PRAGMA foreign_key_check").all(),
    roles: tables.includes("authorization_roles")
      ? database.prepare("SELECT id,label_fa,is_active FROM authorization_roles ORDER BY id").all()
      : [],
    capabilities: tables.includes("authorization_capabilities")
      ? database.prepare("SELECT id,description,sensitivity FROM authorization_capabilities ORDER BY id").all()
      : [],
    grants: tables.includes("authorization_role_capabilities")
      ? database.prepare("SELECT role_id,capability_id FROM authorization_role_capabilities ORDER BY role_id,capability_id").all()
      : [],
  });
}

export function collectRemoteAuthorizationSnapshot(options) {
  const tables = remoteRows(options,
    "SELECT name FROM sqlite_schema WHERE type=\x27table\x27 ORDER BY name",
  ).map((row) => String(row.name));
  const columns = {};
  for (const table of Object.keys(REQUIRED_AUTHORIZATION_COLUMNS)) {
    if (tables.includes(table)) {
      columns[table] = remoteRows(options, `PRAGMA table_info("${table}")`)
        .map((row) => String(row.name));
    }
  }
  const hasAuthorizationSchema = AUTHORIZATION_TABLES.every((table) => tables.includes(table));
  return normalizeSnapshot({
    tables,
    columns,
    ledgerCount: tables.includes("d1_migrations")
      ? remoteRows(options, "SELECT COUNT(*) AS count FROM d1_migrations")[0]?.count
      : null,
    foreignKeyViolations: remoteRows(options, "PRAGMA foreign_key_check"),
    roles: hasAuthorizationSchema
      ? remoteRows(options, "SELECT id,label_fa,is_active FROM authorization_roles ORDER BY id")
      : [],
    capabilities: hasAuthorizationSchema
      ? remoteRows(options, "SELECT id,description,sensitivity FROM authorization_capabilities ORDER BY id")
      : [],
    grants: hasAuthorizationSchema
      ? remoteRows(options, "SELECT role_id,capability_id FROM authorization_role_capabilities ORDER BY role_id,capability_id")
      : [],
  });
}

export function assessAuthorizationPreflight(snapshot, definition = readAuthorizationBootstrapDefinition()) {
  const normalized = normalizeSnapshot(snapshot);
  const issues = [];
  const missingTables = Object.keys(REQUIRED_AUTHORIZATION_COLUMNS)
    .filter((table) => !normalized.tables.includes(table));
  if (missingTables.length) issues.push("missing_tables:" + missingTables.join(","));
  const missingColumns = {};
  for (const [table, required] of Object.entries(REQUIRED_AUTHORIZATION_COLUMNS)) {
    const current = new Set(normalized.columns[table] || []);
    const missing = required.filter((column) => !current.has(column));
    if (missing.length) missingColumns[table] = missing;
  }
  if (Object.keys(missingColumns).length) issues.push("missing_columns");
  if (normalized.ledgerCount !== 0) issues.push("ledger_must_exist_and_be_empty");
  if (normalized.foreignKeyViolations.length !== 0) issues.push("foreign_key_violations");

  const capabilityById = new Map(normalized.capabilities.map((row) => [row.id, row]));
  const missingPrerequisiteCapabilityIds = definition.prerequisiteCapabilityIds
    .filter((capabilityId) => !capabilityById.has(capabilityId));
  if (missingPrerequisiteCapabilityIds.length) issues.push("missing_prerequisite_capabilities");

  const roleById = new Map(normalized.roles.map((row) => [row.id, row]));
  const conflictingRoleIds = definition.insertedRoles.filter((expected) => {
    const actual = roleById.get(expected.id);
    return actual && (actual.label_fa !== expected.label_fa || actual.is_active !== expected.is_active);
  }).map((row) => row.id);
  if (conflictingRoleIds.length) issues.push("conflicting_role_reference_data");

  const conflictingCapabilityIds = definition.insertedCapabilities.filter((expected) => {
    const actual = capabilityById.get(expected.id);
    return actual && (actual.description !== expected.description || actual.sensitivity !== expected.sensitivity);
  }).map((row) => row.id);
  if (conflictingCapabilityIds.length) issues.push("conflicting_capability_reference_data");

  const existingRequiredCapabilityIds = definition.referencedCapabilityIds
    .filter((capabilityId) => capabilityById.has(capabilityId));
  return {
    ok: issues.length === 0,
    issues,
    missingTables,
    missingColumns,
    ledgerCount: normalized.ledgerCount,
    foreignKeyViolationCount: normalized.foreignKeyViolations.length,
    counts: {
      roles: normalized.roles.length,
      capabilities: normalized.capabilities.length,
      grants: normalized.grants.length,
    },
    requiredCapabilityIds: definition.referencedCapabilityIds,
    existingRequiredCapabilityIds,
    missingPrerequisiteCapabilityIds,
    conflictingRoleIds,
    conflictingCapabilityIds,
  };
}

function seedReferenceState(database, snapshot) {
  database.exec([
    "CREATE TABLE authorization_roles (id TEXT PRIMARY KEY,label_fa TEXT NOT NULL,is_active INTEGER NOT NULL)",
    "CREATE TABLE authorization_capabilities (id TEXT PRIMARY KEY,description TEXT NOT NULL,sensitivity TEXT NOT NULL)",
    "CREATE TABLE authorization_role_capabilities (role_id TEXT NOT NULL,capability_id TEXT NOT NULL,PRIMARY KEY(role_id,capability_id))",
  ].join(";"));
  const roleStatement = database.prepare(
    "INSERT INTO authorization_roles (id,label_fa,is_active) VALUES (?,?,?)",
  );
  for (const row of snapshot.roles) roleStatement.run(row.id, row.label_fa, row.is_active);
  const capabilityStatement = database.prepare(
    "INSERT INTO authorization_capabilities (id,description,sensitivity) VALUES (?,?,?)",
  );
  for (const row of snapshot.capabilities) {
    capabilityStatement.run(row.id, row.description, row.sensitivity);
  }
  const grantStatement = database.prepare(
    "INSERT INTO authorization_role_capabilities (role_id,capability_id) VALUES (?,?)",
  );
  for (const row of snapshot.grants) grantStatement.run(row.role_id, row.capability_id);
}

export function buildExpectedAuthorizationState(snapshot, definition = readAuthorizationBootstrapDefinition()) {
  const normalized = normalizeSnapshot(snapshot);
  const database = new DatabaseSync(":memory:");
  seedReferenceState(database, normalized);
  database.exec(definition.sql);
  const expected = authorizationSnapshotFromDatabase(database);
  database.close();
  return {
    roles: expected.roles,
    capabilities: expected.capabilities,
    grants: expected.grants,
  };
}

export function verifyAuthorizationBootstrap(before, after, definition = readAuthorizationBootstrapDefinition()) {
  const normalizedBefore = normalizeSnapshot(before);
  const normalizedAfter = normalizeSnapshot(after);
  const expected = buildExpectedAuthorizationState(normalizedBefore, definition);
  const issues = [];
  if (JSON.stringify(normalizedAfter.roles) !== JSON.stringify(expected.roles)) issues.push("roles_mismatch");
  if (JSON.stringify(normalizedAfter.capabilities) !== JSON.stringify(expected.capabilities)) issues.push("capabilities_mismatch");
  if (JSON.stringify(normalizedAfter.grants) !== JSON.stringify(expected.grants)) issues.push("grants_mismatch");
  if (normalizedAfter.ledgerCount !== 0) issues.push("ledger_was_modified");
  if (normalizedAfter.foreignKeyViolations.length !== 0) issues.push("foreign_key_violations");
  return {
    ok: issues.length === 0,
    issues,
    expectedCounts: {
      roles: expected.roles.length,
      capabilities: expected.capabilities.length,
      grants: expected.grants.length,
    },
  };
}

function parseArgs(argv) {
  const options = { config: "", database: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--config") options.config = String(argv[++index] || "");
    else if (argument === "--database") options.database = String(argv[++index] || "");
    else throw new Error("Unknown argument: " + argument);
  }
  if (!options.config || !options.database) throw new Error("--config and --database are required");
  return options;
}

async function main(argv) {
  const options = parseArgs(argv);
  const snapshot = collectRemoteAuthorizationSnapshot(options);
  const assessment = assessAuthorizationPreflight(snapshot);
  process.stdout.write(JSON.stringify({
    mode: "read-only-preflight",
    status: assessment.ok ? "PASS" : "FAIL",
    ...assessment,
  }, null, 2) + "\n");
  if (!assessment.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.message || error) + "\n");
    process.exitCode = 1;
  });
}
