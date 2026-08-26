import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");
const migrationFiles = fs
  .readdirSync(drizzleDir)
  .filter((name) => /^\d+.*\.sql$/.test(name))
  .sort();

function migrationSql(file) {
  return fs
    .readFileSync(path.join(drizzleDir, file), "utf8")
    .replaceAll("--> statement-breakpoint", ";");
}

function tableExists(db, name) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name),
  );
}

test("integrated foundation gate replays every repository migration on a fresh SQLite database", () => {
  for (const required of [
    "0028_vehicle_identity_cycles.sql",
    "0029_vehicle_cycle_economics.sql",
    "0030_vehicle_cycle_closure_links.sql",
    "0031_vehicle_temporal_identity_guards.sql",
    "0032_auto_link_active_vehicle_cycle.sql",
    "0033_authorization_foundation.sql",
    "0034_finance_core_v2_foundation.sql",
    "0040_r1_g04_internal_transfer.sql",
  ]) {
    assert.ok(migrationFiles.includes(required), `missing required foundation migration: ${required}`);
  }

  const prefixes = migrationFiles.map((name) => name.match(/^(\d+)_/)?.[1]).filter(Boolean);
  assert.equal(new Set(prefixes).size, prefixes.length, "migration number collision detected");

  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");

    for (const file of migrationFiles) {
      try {
        db.exec(migrationSql(file));
      } catch (error) {
        error.message = `${file}: ${error.message}`;
        throw error;
      }
    }

    assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

    for (const table of [
      "vehicle_asset_identities",
      "vehicle_ownership_cycles",
      "vehicle_plate_assignments",
      "authorization_roles",
      "authorization_positions",
      "authorization_capabilities",
      "authorization_assignments",
      "authorization_delegations",
      "finance_accounts_v2",
      "finance_obligations_v2",
      "finance_bank_facts_v2",
      "finance_allocations_v2",
      "finance_open_commitments_v2",
      "finance_internal_transfer_pairs_v2",
      "r1_g04_organization_accounts",
      "r1_g04_membership_account_scopes",
      "r1_g04_internal_transfers",
      "r1_g04_transfer_effects",
      "r1_g04_reconciliations",
    ]) {
      assert.equal(tableExists(db, table), true, `missing integrated foundation table: ${table}`);
    }
  } finally {
    db.close();
  }
});
