import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

import {
  assessAuthorizationPreflight,
  collectRemoteAuthorizationSnapshot,
  readAuthorizationBootstrapDefinition,
  verifyAuthorizationBootstrap,
} from "./r1-production-authorization-preflight.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APPLY_CONFIRMATION = "APPLY_R1_PRODUCTION_AUTHORIZATION_BOOTSTRAP";

function parseArgs(argv) {
  const options = { apply: false, confirm: "", config: "", database: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--apply") options.apply = true;
    else if (argument === "--confirm") options.confirm = String(argv[++index] || "");
    else if (argument === "--config") options.config = String(argv[++index] || "");
    else if (argument === "--database") options.database = String(argv[++index] || "");
    else throw new Error("Unknown argument: " + argument);
  }
  if (!options.config || !options.database) throw new Error("--config and --database are required");
  if (basename(options.config) !== "wrangler.release.jsonc") {
    throw new Error("Direct bootstrap is restricted to wrangler.release.jsonc");
  }
  if (options.apply && options.confirm !== APPLY_CONFIRMATION) {
    throw new Error("Apply requires --confirm " + APPLY_CONFIRMATION);
  }
  return options;
}

export function renderDirectBootstrapSql(definition = readAuthorizationBootstrapDefinition()) {
  if (definition.statements.some((statement) => /\bd1_migrations\b/i.test(statement))) {
    throw new Error("Direct bootstrap must not write d1_migrations");
  }
  return [
    "BEGIN TRANSACTION;",
    ...definition.statements.map((statement) => statement + ";"),
    "COMMIT;",
  ].join("\n");
}

function runBootstrapFile(options, sqlPath) {
  const binary = process.env.WRANGLER_BIN || join(ROOT, "node_modules", ".bin", "wrangler");
  const result = spawnSync(binary, [
    "d1", "execute", options.database, "--remote", "--config", options.config,
    "--file", sqlPath, "--json",
  ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.status !== 0) {
    throw new Error(String(result.stderr || result.stdout || "Wrangler failed").trim());
  }
}

async function main(argv) {
  const options = parseArgs(argv);
  const definition = readAuthorizationBootstrapDefinition();
  const before = collectRemoteAuthorizationSnapshot(options);
  const preflight = assessAuthorizationPreflight(before, definition);
  process.stdout.write(JSON.stringify({
    mode: options.apply ? "apply-requested" : "preview",
    status: preflight.ok ? "READY" : "BLOCKED",
    explicitConfirmation: APPLY_CONFIRMATION,
    transactionBound: true,
    migrationLedgerWrite: false,
    preflight,
  }, null, 2) + "\n");
  if (!preflight.ok) throw new Error("Direct bootstrap blocked by read-only preflight");
  if (!options.apply) return;

  const directory = await mkdtemp(join(tmpdir(), "r1-production-auth-bootstrap-"));
  const sqlPath = join(directory, "authorization-bootstrap.sql");
  try {
    await writeFile(sqlPath, renderDirectBootstrapSql(definition), { encoding: "utf8", mode: 0o600 });
    runBootstrapFile(options, sqlPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  const after = collectRemoteAuthorizationSnapshot(options);
  const verification = verifyAuthorizationBootstrap(before, after, definition);
  process.stdout.write(JSON.stringify({
    mode: "post-apply-verification",
    status: verification.ok ? "PASS" : "FAIL",
    migrationLedgerCount: after.ledgerCount,
    foreignKeyViolationCount: after.foreignKeyViolations.length,
    ...verification,
  }, null, 2) + "\n");
  if (!verification.ok) throw new Error("Direct bootstrap post-apply verification failed");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.message || error) + "\n");
    process.exitCode = 1;
  });
}
