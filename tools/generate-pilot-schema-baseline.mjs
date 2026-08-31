import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const [databasePath, outputPath] = process.argv.slice(2);
if (!databasePath || !outputPath) {
  throw new Error("Usage: node tools/generate-pilot-schema-baseline.mjs <local-sqlite> <output-sql>");
}

const database = new DatabaseSync(path.resolve(databasePath), { readOnly: true });
const objects = database.prepare(`SELECT type,name,sql FROM sqlite_master
  WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name<>'d1_migrations'
  ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 WHEN 'view' THEN 3 WHEN 'trigger' THEN 4 ELSE 5 END,name`).all();
database.close();

const destructive = objects.filter((entry) => /\b(?:DROP|TRUNCATE|DELETE\s+FROM)\b/i.test(entry.sql));
if (destructive.length) {
  throw new Error(`Destructive schema objects cannot enter the pilot baseline: ${destructive.map((entry) => entry.name).join(", ")}`);
}

function retrySafe(sql) {
  return String(sql)
    .replace(/^CREATE TABLE (?!IF NOT EXISTS )/i, "CREATE TABLE IF NOT EXISTS ")
    .replace(/^CREATE VIEW (?!IF NOT EXISTS )/i, "CREATE VIEW IF NOT EXISTS ")
    .replace(/^CREATE TRIGGER (?!IF NOT EXISTS )/i, "CREATE TRIGGER IF NOT EXISTS ")
    .replace(/^CREATE UNIQUE INDEX (?!IF NOT EXISTS )/i, "CREATE UNIQUE INDEX IF NOT EXISTS ")
    .replace(/^CREATE INDEX (?!IF NOT EXISTS )/i, "CREATE INDEX IF NOT EXISTS ");
}

const header = `-- Parsacar Operations pilot schema baseline.\n-- Generated from the current migration result with data and d1_migrations intentionally excluded.\n-- Additive and retry-safe: destructive DDL/DML is prohibited.\n-- D1 enforces foreign keys; PRAGMA mutation is intentionally absent from remote migrations.\n\n`;
const output = `${header}${objects.map((entry) => `${retrySafe(entry.sql)};`).join("\n\n")}\n`;
fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
fs.writeFileSync(path.resolve(outputPath), output, { mode: 0o644 });

const verification = new DatabaseSync(":memory:");
verification.exec(output);
const fkViolations = verification.prepare("PRAGMA foreign_key_check").all();
verification.close();
if (fkViolations.length) throw new Error(`Generated baseline has ${fkViolations.length} foreign-key violation(s)`);

process.stdout.write(JSON.stringify({ objects: objects.length, bytes: Buffer.byteLength(output), fkViolations: 0 }));
