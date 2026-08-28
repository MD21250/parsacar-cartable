import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

export const ACCESS_LEVEL_ROLE = Object.freeze({
  full: "ROLE-MANAGEMENT",
  finance: "ROLE-FINANCE",
  operations_no_finance: "ROLE-OPERATIONS",
  technical: "ROLE-TECH-ASSIGNED",
  self: "ROLE-SELF-SERVICE",
});

const APPLY_CONFIRMATION = "APPLY_R1_MEMBERSHIPS";
const SCOPED_ROLES = new Set(["ROLE-MANAGEMENT", "ROLE-FINANCE", "ROLE-OPERATIONS"]);

function parseArgs(argv) {
  const options = { apply: false, confirm: "", config: "", database: "", organization: "", validFrom: "" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--confirm") options.confirm = String(argv[++index] || "");
    else if (arg === "--config") options.config = String(argv[++index] || "");
    else if (arg === "--database") options.database = String(argv[++index] || "");
    else if (arg === "--organization") options.organization = String(argv[++index] || "");
    else if (arg === "--valid-from") options.validFrom = String(argv[++index] || "");
    else throw new Error("Unknown argument: " + arg);
  }
  if (!options.config || !options.database || !options.organization) {
    throw new Error("--config, --database and --organization are required");
  }
  if (options.apply && (options.confirm !== APPLY_CONFIRMATION || !options.validFrom)) {
    throw new Error("Apply requires --confirm " + APPLY_CONFIRMATION + " and --valid-from");
  }
  return options;
}

function runWrangler(args) {
  const binary = process.env.WRANGLER_BIN || "wrangler";
  const result = spawnSync(binary, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.status !== 0) throw new Error(String(result.stderr || result.stdout || "Wrangler failed").trim());
  return String(result.stdout || "");
}

function parseWranglerRows(output) {
  const parsed = JSON.parse(output);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return Array.isArray(first && first.results) ? first.results : [];
}

export function planMemberships(people, organizationId, validFrom) {
  return people
    .filter((person) => Number(person.active) === 1 && ACCESS_LEVEL_ROLE[String(person.access_level)])
    .map((person) => {
      const subjectId = String(person.id);
      const roleId = ACCESS_LEVEL_ROLE[String(person.access_level)];
      const digest = createHash("sha256")
        .update([organizationId, subjectId, roleId, validFrom].join("|"))
        .digest("hex").slice(0, 24);
      return {
        subjectId,
        roleId,
        membershipId: "r1-membership-" + digest,
        assignmentId: "r1-role-assignment-" + digest,
        scopeId: "r1-organization-scope-" + digest,
        organizationId,
        validFrom,
        organizationScope: SCOPED_ROLES.has(roleId),
      };
    });
}

function quote(value) {
  return "'" + String(value).replaceAll("'", "''") + "'";
}

export function renderApplySql(plan) {
  const statements = ["BEGIN TRANSACTION;"];
  for (const item of plan) {
    statements.push([
      "INSERT OR IGNORE INTO r1_g05_organization_memberships",
      "(id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)",
      "VALUES (" + [
        item.membershipId,
        item.organizationId,
        item.subjectId,
        item.validFrom,
        "R1-MEMBERSHIP-ACTIVATION-TOOL",
        "explicit-previewed-r1-membership-activation",
      ].map(quote).join(",") + ");",
    ].join(" "));
    statements.push([
      "INSERT OR IGNORE INTO r1_g05_membership_role_assignments",
      "(id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)",
      "VALUES (" + [
        item.assignmentId,
        item.membershipId,
        item.roleId,
        item.validFrom,
        "R1-MEMBERSHIP-ACTIVATION-TOOL",
        "explicit-previewed-r1-role-activation",
      ].map(quote).join(",") + ");",
    ].join(" "));
    if (item.organizationScope) {
      statements.push([
        "INSERT OR IGNORE INTO r1_g05_membership_object_scopes",
        "(id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)",
        "VALUES (" + [
          item.scopeId,
          item.membershipId,
          "organization",
          item.organizationId,
          item.validFrom,
          "R1-MEMBERSHIP-ACTIVATION-TOOL",
          "explicit-previewed-r1-organization-scope",
        ].map(quote).join(",") + ");",
      ].join(" "));
    }
  }
  statements.push("COMMIT;");
  return statements.join("\n");
}

async function main(argv) {
  const options = parseArgs(argv);
  const peopleOutput = runWrangler([
    "d1", "execute", options.database, "--remote", "--config", options.config,
    "--command", "SELECT id,access_level,active FROM people ORDER BY id", "--json",
  ]);
  const plan = planMemberships(
    parseWranglerRows(peopleOutput),
    options.organization,
    options.validFrom || "PREVIEW_REQUIRES_EXPLICIT_VALID_FROM",
  );
  const summary = plan.reduce((result, item) => {
    result[item.roleId] = (result[item.roleId] || 0) + 1;
    return result;
  }, {});
  process.stdout.write(JSON.stringify({ mode: options.apply ? "apply" : "preview", count: plan.length, roles: summary }, null, 2) + "\n");
  if (!options.apply) return;
  const directory = await mkdtemp(join(tmpdir(), "r1-membership-"));
  const sqlPath = join(directory, "apply.sql");
  try {
    await writeFile(sqlPath, renderApplySql(plan), { encoding: "utf8", mode: 0o600 });
    runWrangler(["d1", "execute", options.database, "--remote", "--config", options.config, "--file", sqlPath]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error && error.message ? error.message : error) + "\n");
    process.exitCode = 1;
  });
}
