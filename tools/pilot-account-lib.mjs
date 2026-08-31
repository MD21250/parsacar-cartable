import { pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const allowedDatabases = new Set([
  "parsacar-operations-pilot-uat-v1",
  "parsacar-operations-pilot-real-v1",
  "parsacar-operations-pilot-restore-v1",
]);

function assertIdentifier(value, label) {
  if (!/^[a-z0-9][a-z0-9_-]{1,79}$/i.test(String(value))) throw new Error(`${label} is not valid`);
  return String(value);
}

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function wranglerArgs(config, database, args) {
  const resolved = path.resolve(config);
  if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error("Wrangler config must be inside the repository");
  if (!allowedDatabases.has(database)) throw new Error("Database is outside the Operations pilot boundary");
  return [wrangler, "d1", "execute", database, "--remote", "--yes", "--config", resolved, ...args];
}

function runWrangler(config, database, args, { json = false } = {}) {
  let result;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    result = spawnSync(process.execPath, wranglerArgs(config, database, args), {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
      env: process.env,
    });
    if (result.error) throw result.error;
    const combined = String(result.stderr || "") + String(result.stdout || "");
    if (result.status === 0 || !/fetch failed|connectivity issue/i.test(combined) || attempt === 3) break;
  }
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || "unknown D1 error")
      .replaceAll(/\x1b\[[0-9;]*m/g, "")
      .slice(-1600);
    throw new Error(`Wrangler D1 command failed after bounded retries: ${detail}`);
  }
  if (!json) return [];
  const parsed = JSON.parse(result.stdout || "[]");
  const collectRows = (value) => {
    if (Array.isArray(value)) {
      if (value.every((entry) => entry && typeof entry === "object" && !Array.isArray(entry) && !("results" in entry))) {
        return value;
      }
      return value.flatMap(collectRows);
    }
    if (value && typeof value === "object" && "results" in value) return collectRows(value.results);
    return [];
  };
  return collectRows(parsed);
}

function executeAtomicSql(config, database, sql) {
  const directory = mkdtempSync(path.join(tmpdir(), "parsacar-pilot-account-"));
  const file = path.join(directory, "command.sql");
  try {
    writeFileSync(file, sql, { encoding: "utf8", mode: 0o600 });
    runWrangler(config, database, ["--file", file]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function queryPilotRows({ config, database, sql }) {
  return runWrangler(config, database, ["--command", sql, "--json"], { json: true });
}

export function generateOneTimePassword() {
  return `P${randomBytes(18).toString("base64url")}9!`;
}

export function activatePilotAccount({
  config,
  database,
  environment,
  organizationId,
  personId,
  username,
  fullName,
  roleId,
  password = generateOneTimePassword(),
}) {
  assertIdentifier(personId, "personId");
  assertIdentifier(username, "username");
  assertIdentifier(organizationId, "organizationId");
  if (!["pilot-uat", "pilot-real"].includes(environment)) throw new Error("Environment is outside the pilot boundary");
  if (!["ROLE-OPERATIONS", "ROLE-TECH-ASSIGNED"].includes(roleId)) throw new Error("Role is outside the pilot allowlist");
  if (password.length < 12) throw new Error("One-time password is too short");
  const accessLevel = roleId === "ROLE-OPERATIONS" ? "operations_no_finance" : "technical";
  const roleLabel = roleId === "ROLE-OPERATIONS" ? "مسئول عملیات" : "همکار فنی تخصیص‌یافته";
  const now = new Date().toISOString();
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 100_000, 32, "sha256");
  const membershipId = `pilot-membership-${personId}`;
  const assignmentId = `pilot-assignment-${personId}`;
  const scopeId = `pilot-scope-${personId}`;
  const auditId = `PILOT-AUDIT-${randomUUID()}`;
  // Wrangler submits multi-statement files through D1's atomic batch path.
  // Remote D1 intentionally rejects raw SQL transaction control statements.
  const sql = `INSERT INTO people (id,full_name,role,access_level,email,active,created_at,updated_at)
VALUES (${sqlText(personId)},${sqlText(fullName)},${sqlText(roleLabel)},${sqlText(accessLevel)},NULL,1,${sqlText(now)},${sqlText(now)})
ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name,role=excluded.role,access_level=excluded.access_level,
  active=1,updated_at=excluded.updated_at;
INSERT INTO auth_users (username,person_id,password_salt,password_hash,active,created_at)
VALUES (${sqlText(username)},${sqlText(personId)},${sqlText(salt.toString("base64url"))},${sqlText(hash.toString("base64url"))},1,${sqlText(now)})
ON CONFLICT(username) DO UPDATE SET person_id=excluded.person_id,password_salt=excluded.password_salt,
  password_hash=excluded.password_hash,active=1;
INSERT INTO pilot_account_security (person_id,password_change_required,activated_at,password_changed_at,updated_at)
VALUES (${sqlText(personId)},1,${sqlText(now)},NULL,${sqlText(now)})
ON CONFLICT(person_id) DO UPDATE SET password_change_required=1,activated_at=excluded.activated_at,
  password_changed_at=NULL,updated_at=excluded.updated_at;
INSERT INTO r1_g05_organization_memberships
  (id,organization_id,subject_id,valid_from,valid_to,disabled_at,revoked_at,assigned_by_subject_id,reason,created_at)
SELECT ${sqlText(membershipId)},${sqlText(organizationId)},${sqlText(personId)},${sqlText(now)},NULL,NULL,NULL,
  ${sqlText(personId)},${sqlText(`${environment} Operations pilot activation`)},${sqlText(now)}
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_organization_memberships WHERE id=${sqlText(membershipId)});
UPDATE r1_g05_organization_memberships SET disabled_at=NULL,revoked_at=NULL
  WHERE id=${sqlText(membershipId)} AND organization_id=${sqlText(organizationId)} AND subject_id=${sqlText(personId)};
INSERT INTO r1_g05_membership_role_assignments
  (id,membership_id,role_id,valid_from,valid_to,revoked_at,assigned_by_subject_id,reason,created_at)
SELECT ${sqlText(assignmentId)},${sqlText(membershipId)},${sqlText(roleId)},${sqlText(now)},NULL,NULL,
  ${sqlText(personId)},${sqlText(`${environment} role assignment`)},${sqlText(now)}
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_role_assignments WHERE id=${sqlText(assignmentId)});
UPDATE r1_g05_membership_role_assignments SET revoked_at=NULL
  WHERE id=${sqlText(assignmentId)} AND membership_id=${sqlText(membershipId)} AND role_id=${sqlText(roleId)};
INSERT INTO r1_g05_membership_object_scopes
  (id,membership_id,scope_kind,object_id,valid_from,valid_to,revoked_at,granted_by_subject_id,reason,created_at)
SELECT ${sqlText(scopeId)},${sqlText(membershipId)},'organization',${sqlText(organizationId)},${sqlText(now)},NULL,NULL,
  ${sqlText(personId)},${sqlText(`${environment} organization scope`)},${sqlText(now)}
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes WHERE id=${sqlText(scopeId)});
UPDATE r1_g05_membership_object_scopes SET revoked_at=NULL
  WHERE id=${sqlText(scopeId)} AND membership_id=${sqlText(membershipId)}
    AND scope_kind='organization' AND object_id=${sqlText(organizationId)};
INSERT OR IGNORE INTO p0_audit_events
  (id,organization_id,actor_subject_id,action,entity_kind,entity_id,vehicle_id,ownership_cycle_id,
   request_fingerprint,detail_json,recorded_at)
VALUES (${sqlText(auditId)},${sqlText(organizationId)},${sqlText(personId)},'pilot_account_activated','auth_user',
  ${sqlText(username)},NULL,NULL,${sqlText(auditId)},${sqlText(JSON.stringify({ environment, roleId, passwordChangeRequired: true }))},${sqlText(now)});`;
  executeAtomicSql(config, database, sql);
  const verification = queryPilotRows({ config, database, sql: `SELECT auth.username,auth.person_id,auth.active,
    security.password_change_required,membership.organization_id,assignment.role_id,scope.scope_kind,scope.object_id
    FROM auth_users auth JOIN pilot_account_security security ON security.person_id=auth.person_id
    JOIN r1_g05_organization_memberships membership ON membership.subject_id=auth.person_id
      AND membership.disabled_at IS NULL AND membership.revoked_at IS NULL
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
      AND assignment.revoked_at IS NULL
    JOIN r1_g05_membership_object_scopes scope ON scope.membership_id=membership.id AND scope.revoked_at IS NULL
    WHERE auth.username=${sqlText(username)} AND auth.active=1;` });
  if (verification.length !== 1 || verification[0].role_id !== roleId
    || verification[0].organization_id !== organizationId || Number(verification[0].password_change_required) !== 1) {
    throw new Error("Pilot account verification failed");
  }
  return { password, verification: verification[0] };
}

export function deactivatePilotAccounts({ config, database, organizationId, personIds }) {
  const ids = personIds.map((value) => assertIdentifier(value, "personId"));
  if (!ids.length || ids.length > 5) throw new Error("Cleanup account count is outside the bounded pilot contract");
  const now = new Date().toISOString();
  const values = ids.map(sqlText).join(",");
  const auditRows = ids.map((personId) => `(${sqlText(`PILOT-AUDIT-${randomUUID()}`)},${sqlText(organizationId)},
    ${sqlText(personId)},'pilot_account_deactivated','auth_user',${sqlText(personId)},NULL,NULL,
    ${sqlText(`cleanup-${personId}-${now}`)},${sqlText(JSON.stringify({ accountDeactivated: true, sessionsRevoked: true }))},${sqlText(now)})`).join(",\n");
  executeAtomicSql(config, database, `DELETE FROM auth_sessions WHERE person_id IN (${values});
UPDATE auth_users SET active=0 WHERE person_id IN (${values});
UPDATE people SET active=0,updated_at=${sqlText(now)} WHERE id IN (${values});
UPDATE pilot_account_security SET updated_at=${sqlText(now)} WHERE person_id IN (${values});
UPDATE r1_g05_organization_memberships SET disabled_at=${sqlText(now)}
  WHERE subject_id IN (${values}) AND disabled_at IS NULL AND revoked_at IS NULL;
UPDATE r1_g05_membership_role_assignments SET revoked_at=${sqlText(now)}
  WHERE membership_id IN (SELECT id FROM r1_g05_organization_memberships WHERE subject_id IN (${values})) AND revoked_at IS NULL;
UPDATE r1_g05_membership_object_scopes SET revoked_at=${sqlText(now)}
  WHERE membership_id IN (SELECT id FROM r1_g05_organization_memberships WHERE subject_id IN (${values})) AND revoked_at IS NULL;
INSERT OR IGNORE INTO p0_audit_events
  (id,organization_id,actor_subject_id,action,entity_kind,entity_id,vehicle_id,ownership_cycle_id,
   request_fingerprint,detail_json,recorded_at) VALUES ${auditRows};`);
  return queryPilotRows({ config, database, sql: `SELECT
    (SELECT COUNT(*) FROM auth_users WHERE person_id IN (${values}) AND active=1) AS active_accounts,
    (SELECT COUNT(*) FROM auth_sessions WHERE person_id IN (${values})) AS active_sessions,
    (SELECT COUNT(*) FROM r1_g05_organization_memberships WHERE subject_id IN (${values})
      AND disabled_at IS NULL AND revoked_at IS NULL) AS active_memberships,
    (SELECT COUNT(*) FROM pragma_foreign_key_check) AS foreign_key_violations;` })[0];
}

export function copySecretToWindowsClipboard(secret) {
  const clip = "/mnt/c/Windows/System32/clip.exe";
  const result = spawnSync(clip, [], { input: secret, encoding: "utf8" });
  if (result.error || result.status !== 0) throw new Error("Could not copy the one-time password to the Windows clipboard");
}
