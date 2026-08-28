import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import ts from "typescript";

import { handleR1WorkspaceApi } from "../src/r1-role-workspace.js";
import {
  assertMembershipApplyAllowed,
  buildMembershipPreview,
  planMemberships,
  renderApplySql,
} from "../tools/r1-membership-activation.mjs";
import {
  assessAuthorizationPreflight,
  authorizationSnapshotFromDatabase,
  readAuthorizationBootstrapDefinition,
  verifyAuthorizationBootstrap,
} from "../tools/r1-production-authorization-preflight.mjs";
import { renderDirectBootstrapSql } from "../tools/r1-production-authorization-bootstrap.mjs";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

function migrationSql(file) {
  return fs.readFileSync(path.join(drizzleDir, file), "utf8").replaceAll("--> statement-breakpoint", ";");
}

function applyThrough(raw, maximum) {
  const files = fs.readdirSync(drizzleDir)
    .filter((name) => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 4)) <= maximum)
    .sort();
  for (const file of files) raw.exec(migrationSql(file));
}

class D1Statement {
  constructor(raw, sql, args = []) {
    this.raw = raw;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    return new D1Statement(this.raw, this.sql, args);
  }
  async first(column) {
    const row = this.raw.prepare(this.sql).get(...this.args) ?? null;
    return column == null ? row : row?.[column] ?? null;
  }
  async all() {
    return { results: this.raw.prepare(this.sql).all(...this.args) };
  }
  async run() {
    const result = this.raw.prepare(this.sql).run(...this.args);
    return { success: true, results: [], meta: { changes: Number(result.changes) } };
  }
}

class D1Database {
  constructor(raw) {
    this.raw = raw;
  }
  prepare(sql) {
    return new D1Statement(this.raw, sql);
  }
}

async function importTypeScriptEntrypoint(file) {
  const transpiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? [])
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  assert.deepEqual(errors, []);
  const output = transpiled.outputText.replace(
    /\bfrom\s+(["'])(\.\.?\/[^"']+)\1/g,
    (_match, _quote, specifier) => "from " + JSON.stringify(new URL(specifier, pathToFileURL(file)).href),
  );
  return import("data:text/javascript;base64," + Buffer.from(output).toString("base64"));
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
}

function seedActor(raw, subjectId, roleId, scopeKind = "organization", objectId = "parsacar") {
  raw.prepare("INSERT OR REPLACE INTO people (id,full_name,role,access_level,active) VALUES (?,?,?,?,1)")
    .run(subjectId, "کاربر کاملا مصنوعی", "نقش مصنوعی", "synthetic");
  const membershipId = "membership-" + subjectId;
  raw.prepare([
    "INSERT INTO r1_g05_organization_memberships",
    "(id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)",
    "VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-test','synthetic-test')",
  ].join(" ")).run(membershipId, "parsacar", subjectId);
  raw.prepare([
    "INSERT INTO r1_g05_membership_role_assignments",
    "(id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)",
    "VALUES (?,?,?,'2026-01-01T00:00:00.000Z','synthetic-test','synthetic-test')",
  ].join(" ")).run("assignment-" + subjectId, membershipId, roleId);
  raw.prepare([
    "INSERT INTO r1_g05_membership_object_scopes",
    "(id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)",
    "VALUES (?,?,?,?,?,'synthetic-test','synthetic-test')",
  ].join(" ")).run("scope-" + subjectId, membershipId, scopeKind, objectId, "2026-01-01T00:00:00.000Z");
}

function seedVehicle(raw, suffix) {
  const vehicleId = "vehicle-" + suffix;
  const cycleId = "cycle-" + suffix;
  const receiptId = "receipt-" + suffix;
  raw.prepare([
    "INSERT INTO vehicles",
    "(id,name,plate,status,current_location)",
    "VALUES (?,?,?,'فعال','پارکینگ مصنوعی')",
  ].join(" ")).run(vehicleId, "خودروی مصنوعی " + suffix, "TEST-" + suffix);
  raw.prepare([
    "INSERT INTO vehicle_asset_identities",
    "(vehicle_id,full_vin,vin_last9,identity_status,identity_source)",
    "VALUES (?,?,?,?,?)",
  ].join(" ")).run(vehicleId, "1HGCM82633A00435" + suffix, ("00000000" + suffix).slice(-9), "تأییدشده", "synthetic-test");
  raw.prepare([
    "INSERT INTO vehicle_ownership_cycles",
    "(id,vehicle_id,cycle_number,opened_on,status,created_by)",
    "VALUES (?,?,1,'2026-01-01','فعال','synthetic-test')",
  ].join(" ")).run(cycleId, vehicleId);
  raw.prepare([
    "INSERT INTO r1_g01_command_receipts",
    "(id,command_type,idempotency_key,request_fingerprint,state,target_kind,target_id,result_hash,created_by_subject_id,completed_at)",
    "VALUES (?,'r1_g01.cycle.acquire',?,?,'completed','ownership_cycle',?,?,?,'2026-01-01T00:00:00.000Z')",
  ].join(" ")).run(receiptId, receiptId, "fingerprint-" + suffix, cycleId, "result-" + suffix, "synthetic-test");
  raw.prepare([
    "INSERT INTO r1_g01_cycle_entries",
    "(ownership_cycle_id,vehicle_id,cycle_number,full_vin,entry_kind,opened_on,command_receipt_id,created_by_subject_id)",
    "SELECT ?,?,1,full_vin,'initial_acquisition','2026-01-01',?,'synthetic-test'",
    "FROM vehicle_asset_identities WHERE vehicle_id=?",
  ].join(" ")).run(cycleId, vehicleId, receiptId, vehicleId);
  return { vehicleId, cycleId };
}

test("release config cuts over only the entrypoint and preserves canonical bindings", () => {
  const release = readJson("wrangler.release.jsonc");
  const staging = readJson("wrangler.staging.jsonc");
  assert.equal(release.main, "worker/index.ts");
  assert.equal(release.name, "parsacar-cartable");
  assert.equal(release.d1_databases[0].database_id, "c340f1c5-8f1b-47b6-b399-7e60224dbb01");
  assert.equal(release.r2_buckets[0].bucket_name, "parsacar-cartable-files");
  assert.deepEqual(release.triggers.crons, ["*/30 * * * *"]);
  assert.equal(staging.d1_databases[0].database_id, "01741f98-4f85-4d62-8a47-657a58c32cdb");
});

test("entrypoint forwards scheduled events and unmatched fetches to the complete legacy worker", async () => {
  const worker = (await importTypeScriptEntrypoint(path.join(root, "worker", "index.ts"))).default;
  const waits = [];
  await worker.scheduled(
    { scheduledTime: Date.now(), cron: "*/30 * * * *", noRetry() {} },
    {},
    { waitUntil(promise) { waits.push(promise); }, passThroughOnException() {}, props: {} },
  );
  assert.equal(waits.length, 1);
  await waits[0];
  const response = await worker.fetch(
    new Request("https://example.test/unmatched-cutover-probe.txt"),
    { ASSETS: { fetch: async () => new Response("legacy-fallback-marker") } },
    { waitUntil() {}, passThroughOnException() {}, props: {} },
  );
  assert.equal(await response.text(), "legacy-fallback-marker");
});

test("legacy HTML aliases cross the fallback boundary as canonical asset URLs", async () => {
  const worker = (await importTypeScriptEntrypoint(path.join(root, "worker", "index.ts"))).default;
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE people (id TEXT PRIMARY KEY,full_name TEXT,active INTEGER)");
  raw.exec("CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY,person_id TEXT,expires_at TEXT)");
  raw.exec("INSERT INTO people VALUES ('pejman','مدیر مصنوعی',1)");
  const token = "synthetic-legacy-alias-token";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const encoded = Buffer.from(hash).toString("base64url");
  raw.prepare("INSERT INTO auth_sessions VALUES (?,'pejman','2099-01-01T00:00:00.000Z')").run(encoded);
  const assetPaths = [];
  const response = await worker.fetch(
    new Request("https://example.test/manager-v18", {
      headers: { cookie: "parsacar_session=" + token },
    }),
    {
      DB: new D1Database(raw),
      ASSETS: {
        async fetch(request) {
          assetPaths.push(new URL(request.url).pathname);
          return new Response("legacy-manager-page");
        },
      },
    },
    { waitUntil() {}, passThroughOnException() {}, props: {} },
  );
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "legacy-manager-page");
  assert.deepEqual(assetPaths, ["/manager-v18"]);
});

test("dedicated legacy compatibility routing preserves Operations aliases and query parameters", async () => {
  const worker = (await importTypeScriptEntrypoint(path.join(root, "worker", "index.ts"))).default;
  for (const [legacyPath, method] of [
    ["/alireza", "GET"],
    ["/alireza-v16.html", "GET"],
    ["/alireza-v17", "GET"],
    ["/alireza-v18.html", "GET"],
    ["/alireza-v18/", "HEAD"],
  ]) {
    const response = await worker.fetch(
      new Request("https://example.test" + legacyPath + "?source=legacy&view=compact", { method }),
      {},
      { waitUntil() {}, passThroughOnException() {}, props: {} },
    );
    assert.equal(response.status, 302);
    assert.equal(
      response.headers.get("location"),
      "https://example.test/operations-v18?source=legacy&view=compact",
    );
  }
});

test("0041 applies on an empty database, replays safely, and creates no membership", () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyThrough(raw, 41);
  raw.exec(migrationSql("0041_r1_authorization_bootstrap.sql"));
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM authorization_roles").get().count, 5);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_organization_memberships").get().count, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_membership_role_assignments").get().count, 0);
});

test("0041 reconciles a representative pre-0041 database without changing existing memberships", () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyThrough(raw, 40);
  raw.exec("INSERT INTO authorization_roles (id,label_fa,is_active) VALUES ('ROLE-MANAGEMENT','مدیریت موجود',1)");
  seedActor(raw, "preexisting-synthetic", "ROLE-MANAGEMENT");
  const before = raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_organization_memberships").get().count;
  raw.exec(migrationSql("0041_r1_authorization_bootstrap.sql"));
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM r1_g05_organization_memberships").get().count, before);
  assert.equal(raw.prepare([
    "SELECT COUNT(*) AS count FROM authorization_role_capabilities",
    "WHERE role_id='ROLE-MANAGEMENT' AND capability_id='r1.g01.asset.acquire'",
  ].join(" ")).get().count, 1);
});

test("capability matrix is default-deny and keeps finance out of Operations, Technical and Self", () => {
  const raw = new DatabaseSync(":memory:");
  applyThrough(raw, 41);
  const grants = raw.prepare([
    "SELECT grant_row.role_id,grant_row.capability_id,capability.sensitivity",
    "FROM authorization_role_capabilities grant_row",
    "JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id",
    "ORDER BY grant_row.role_id,grant_row.capability_id",
  ].join(" ")).all();
  const byRole = new Map();
  for (const row of grants) {
    const values = byRole.get(row.role_id) || [];
    values.push(row);
    byRole.set(row.role_id, values);
  }
  assert.equal(byRole.get("ROLE-TECH-ASSIGNED").length, 1);
  assert.equal(byRole.get("ROLE-SELF-SERVICE").length, 1);
  for (const role of ["ROLE-OPERATIONS", "ROLE-TECH-ASSIGNED", "ROLE-SELF-SERVICE"]) {
    assert.equal(byRole.get(role).some((grant) => grant.sensitivity === "financial"), false);
    assert.equal(byRole.get(role).some((grant) => grant.capability_id.includes(".finance.")), false);
    assert.equal(byRole.get(role).some((grant) => grant.capability_id.startsWith("r1.g04.")), false);
  }
  assert.equal(byRole.get("ROLE-FINANCE").some((grant) => grant.capability_id === "r1.g03.finance.write"), true);
  assert.equal(byRole.get("ROLE-MANAGEMENT").some((grant) => grant.capability_id === "r1.g05.closeout.create"), true);
});

test("workspace derives role and scoped friendly selectors from server facts without financial leakage", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyThrough(raw, 41);
  const allowed = seedVehicle(raw, "A");
  seedVehicle(raw, "B");
  seedActor(raw, "operations-workspace", "ROLE-OPERATIONS", "vehicle", allowed.vehicleId);
  const response = await handleR1WorkspaceApi(
    new Request("https://example.test/api/r1/workspace"),
    { DB: new D1Database(raw) },
    { id: "operations-workspace" },
  );
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.role.id, "ROLE-OPERATIONS");
  assert.equal(payload.navigation[0].href, "/operations-v18");
  assert.deepEqual(payload.vehicles.map((vehicle) => vehicle.id), [allowed.vehicleId]);
  assert.equal(payload.vehicles[0].cycles[0].id, allowed.cycleId);
  assert.match(payload.vehicles[0].label, /خودروی مصنوعی/);
  assert.deepEqual(payload.navigation.map((item) => item.id), ["home", "g01", "g02", "g05"]);
  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(serialized, /amount|rial|bank|finance/i);
});

test("workspace denies missing and ambiguous membership facts", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  applyThrough(raw, 41);
  const missing = await handleR1WorkspaceApi(
    new Request("https://example.test/api/r1/workspace"),
    { DB: new D1Database(raw) },
    { id: "missing-subject" },
  );
  assert.equal(missing.status, 403);
  seedActor(raw, "ambiguous-subject", "ROLE-MANAGEMENT");
  raw.prepare([
    "INSERT INTO r1_g05_organization_memberships",
    "(id,organization_id,subject_id,valid_from,assigned_by_subject_id,reason)",
    "VALUES ('membership-ambiguous-second','other-org','ambiguous-subject',",
    "'2026-01-01T00:00:00.000Z','synthetic-test','synthetic-test')",
  ].join(" ")).run();
  raw.prepare([
    "INSERT INTO r1_g05_membership_role_assignments",
    "(id,membership_id,role_id,valid_from,assigned_by_subject_id,reason)",
    "VALUES ('assignment-ambiguous-second','membership-ambiguous-second','ROLE-MANAGEMENT',",
    "'2026-01-01T00:00:00.000Z','synthetic-test','synthetic-test')",
  ].join(" ")).run();
  const ambiguous = await handleR1WorkspaceApi(
    new Request("https://example.test/api/r1/workspace"),
    { DB: new D1Database(raw) },
    { id: "ambiguous-subject" },
  );
  assert.equal(ambiguous.status, 403);
});

test("membership activation lists every active subject and refuses unmapped apply", () => {
  const people = [
    { id: "synthetic-management", access_level: "full", active: 1 },
    { id: "synthetic-operations", access_level: "operations_no_finance", active: 1 },
    { id: "inactive", access_level: "finance", active: 0 },
    { id: "unknown", access_level: "unknown", active: 1 },
  ];
  const preview = buildMembershipPreview(people, "synthetic-org", "2026-08-28T00:00:00.000Z");
  assert.deepEqual(preview.activeSubjects, [
    {
      subjectId: "synthetic-management", accessLevel: "full", proposedRole: "ROLE-MANAGEMENT",
      proposedScope: { kind: "organization", objectId: "synthetic-org" },
    },
    {
      subjectId: "synthetic-operations", accessLevel: "operations_no_finance", proposedRole: "ROLE-OPERATIONS",
      proposedScope: { kind: "organization", objectId: "synthetic-org" },
    },
    { subjectId: "unknown", accessLevel: "unknown", proposedRole: null, proposedScope: null },
  ]);
  assert.deepEqual(preview.unmappedActive, [{ subjectId: "unknown", accessLevel: "unknown" }]);
  assert.throws(() => assertMembershipApplyAllowed(preview), /unmappedActive must be 0/);
  assert.doesNotMatch(JSON.stringify(preview), /password|session|credential|token/i);
  const plan = planMemberships(people, "synthetic-org", "2026-08-28T00:00:00.000Z");
  assert.deepEqual(plan.map((item) => item.roleId), ["ROLE-MANAGEMENT", "ROLE-OPERATIONS"]);
  const sql = renderApplySql(plan);
  assert.match(sql, /^BEGIN TRANSACTION;/);
  assert.match(sql, /INSERT OR IGNORE INTO r1_g05_organization_memberships/);
  assert.match(sql, /COMMIT;$/);
  assert.doesNotThrow(() => assertMembershipApplyAllowed(
    buildMembershipPreview(people.slice(0, 3), "synthetic-org", "2026-08-28T00:00:00.000Z"),
  ));
});

test("Production authorization preflight and direct bootstrap stay ledger-safe and exact", () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  raw.exec([
    "CREATE TABLE d1_migrations (",
    "id INTEGER PRIMARY KEY AUTOINCREMENT,",
    "name TEXT NOT NULL UNIQUE,",
    "applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  ].join(" "));
  applyThrough(raw, 40);
  const definition = readAuthorizationBootstrapDefinition();
  const before = authorizationSnapshotFromDatabase(raw);
  const preflight = assessAuthorizationPreflight(before, definition);
  assert.equal(preflight.ok, true);
  assert.equal(preflight.ledgerCount, 0);
  assert.deepEqual(preflight.missingPrerequisiteCapabilityIds, []);

  const directSql = renderDirectBootstrapSql(definition);
  assert.match(directSql, /^BEGIN TRANSACTION;/);
  assert.doesNotMatch(directSql, /d1_migrations/i);
  const sqlStructure = directSql.replace(/\x27(?:\x27\x27|[^\x27])*\x27/g, "\x27\x27");
  assert.doesNotMatch(sqlStructure, /\b(?:CREATE|ALTER|DROP|DELETE|UPDATE)\b/i);
  raw.exec(directSql);
  const after = authorizationSnapshotFromDatabase(raw);
  const verification = verifyAuthorizationBootstrap(before, after, definition);
  assert.equal(verification.ok, true);
  assert.equal(after.ledgerCount, 0);
  assert.equal(after.foreignKeyViolations.length, 0);
  assert.equal(after.roles.length, verification.expectedCounts.roles);
  assert.equal(after.capabilities.length, verification.expectedCounts.capabilities);
  assert.equal(after.grants.length, verification.expectedCounts.grants);

  const nonEmptyLedger = assessAuthorizationPreflight({ ...before, ledgerCount: 1 }, definition);
  assert.equal(nonEmptyLedger.ok, false);
  assert.match(nonEmptyLedger.issues.join(","), /ledger_must_exist_and_be_empty/);
});

test("normal navigation has no person routing or visible raw vehicle/cycle entry", () => {
  const login = fs.readFileSync(path.join(root, "public", "login-v18.js"), "utf8");
  const workspace = fs.readFileSync(path.join(root, "public", "workspace-v1.html"), "utf8");
  const adapter = fs.readFileSync(path.join(root, "public", "r1-friendly-context.js"), "utf8");
  const workerSource = fs.readFileSync(path.join(root, "worker", "index.ts"), "utf8");
  assert.doesNotMatch(login, /const HOME|pejman|mobin|alireza|zahra|moslem/);
  assert.doesNotMatch(workspace, /name=["'](?:vehicleId|cycleId|cycle)["']/);
  assert.match(adapter, /api\/r1\/workspace/);
  assert.match(workerSource, /requiredContext/);
  for (const page of ["r1-g01-v1.html", "r1-g02-v1.html", "r1-g03-v1.html", "r1-g05-v20.html"]) {
    assert.match(fs.readFileSync(path.join(root, "public", page), "utf8"), /r1-friendly-context/);
  }
});

test("user-facing role pages contain no personal Operations label or R1 release copy", () => {
  const operationsAlias = fs.readFileSync(path.join(root, "public", "alireza-v18.html"), "utf8");
  const operationsAliasScript = fs.readFileSync(path.join(root, "public", "alireza-v18.js"), "utf8");
  const operations = fs.readFileSync(path.join(root, "public", "operations-v18.html"), "utf8");
  assert.doesNotMatch(operationsAlias, /علیرضا|>[^<]*R1[^<]*</);
  assert.doesNotMatch(operationsAliasScript, /علیرضا/);
  assert.match(operationsAlias, /میز کار فروش و عملیات/);
  assert.match(operations, /href="\/workspace-v1">فضای کاری مجاز/);

  const htmlFiles = [
    "workspace-v1.html", "manager-v18.html", "finance-v18.html", "employee-v18.html",
    "technical-v19.html", "r1-g01-v1.html", "r1-g02-v1.html", "r1-g03-v1.html",
    "r1-g04-v1.html", "r1-g05-v20.html",
  ];
  for (const file of htmlFiles) {
    const source = fs.readFileSync(path.join(root, "public", file), "utf8");
    assert.doesNotMatch(source, />[^<]*R1[^<]*</, file);
  }

  const renderedSources = {
    "r1-g01-v1.js": /برش کنترل‌شده R1|R1-G01-(?:ACCESS|READ)/,
    "r1-g02-v1.js": /R1 · G02|\$\{error\.code/,
    "r1-g03-v1.js": /R1 · G03/,
    "r1-g05-view-model.js": /برش کنترل‌شده R1|R1 · G05|R1-G05-(?:UI|ACCESS)/,
  };
  for (const [file, pattern] of Object.entries(renderedSources)) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, "public", file), "utf8"), pattern, file);
  }
});
