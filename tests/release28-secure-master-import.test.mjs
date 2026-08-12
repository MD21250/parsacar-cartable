import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const worker = fs.readFileSync(path.join(root, "src/worker-v18.js"), "utf8");
const importer = fs.readFileSync(path.join(root, "tools/execute-master-import-v20.mjs"), "utf8");

test("temporary import capability is hash-only and limited to master import routes", () => {
  assert.match(worker, /MASTER_IMPORT_CAPABILITY_SHA256 = "[A-Za-z0-9_-]{43}"/);
  assert.match(worker, /MASTER_IMPORT_CAPABILITY_PATHS = new Set/);
  assert.match(worker, /if \(!MASTER_IMPORT_CAPABILITY_PATHS\.has\(url\.pathname\)\) return false/);
  assert.match(worker, /capabilityImport \? "pejman" : await currentUserId/);
  assert.doesNotMatch(worker, /MASTER_IMPORT_CAPABILITY_PATHS[\s\S]{0,700}\/api\/(?!master-data\/import)/);
});

test("both approved source artifacts are hash-verified and privately stored", () => {
  assert.match(worker, /\/api\/master-data\/import\/curated-source/);
  assert.match(worker, /application\/x-ndjson/);
  assert.match(worker, /curated_object_key/);
  assert.match(worker, /BUCKET\.head\(String\(importRules\.curated_object_key\)\)/);
  assert.match(importer, /digest\(rowsBytes\), manifest\.curated_jsonl_sha256/);
  assert.match(importer, /digest\(sourceBytes\), manifest\.source_sha256/);
});

test("production evidence gate covers rows, sheets, relationships, storage, and sample 31666", () => {
  assert.match(worker, /\/api\/master-data\/import\/evidence/);
  for (const key of ["rows", "unique_hashes", "indexed_sheets", "vehicles", "events", "people", "parts", "parties", "suppliers", "bank_identifiers", "booklet", "lexicon", "dispositions", "review_queue", "open_reviews"]) assert.match(worker, new RegExp(`AS ${key}`));
  assert.match(worker, /sample31666/);
  assert.match(worker, /gatePassed=batch\.status==='واردشده و آماده بازبینی'/);
  assert.match(importer, /assert\.equal\(evidence\.gatePassed, true/);
});

test("vehicle registry insert has one placeholder for each of its twelve values", () => {
  assert.match(worker, /master_vehicle_registry \(batch_id,master_vehicle_id,vehicle_file_id,name,plate,model_year,color,source_hash,canonical_vehicle_id,match_status,match_reason,payload_json\) VALUES \(\?,\?,\?,\?,\?,\?,\?,\?,\?,\?,\?,\?\)/);
  assert.doesNotMatch(worker, /master_vehicle_registry \(batch_id,master_vehicle_id,vehicle_file_id,name,plate,model_year,color,source_hash,canonical_vehicle_id,match_status,match_reason,payload_json\) VALUES \(\?,\?,\?,\?,\?,\?,\?,\?,\?,\?,\?,\?,\?\)/);
});
