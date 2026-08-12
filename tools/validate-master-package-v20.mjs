import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const [manifestName, rowsName, sourceName] = process.argv.slice(2);
if (!manifestName || !rowsName || !sourceName) throw new Error("usage: node tools/validate-master-package-v20.mjs manifest.json rows.jsonl source.xlsx");
const manifest = JSON.parse(fs.readFileSync(manifestName, "utf8"));
const rowsBytes = fs.readFileSync(rowsName);
const rows = rowsBytes.toString("utf8").split(/\r?\n/).filter(Boolean).map(JSON.parse);
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

assert.equal(sha(rowsBytes), manifest.curated_jsonl_sha256, "JSONL SHA-256 mismatch");
assert.equal(sha(fs.readFileSync(sourceName)), manifest.source_sha256, "master XLSX SHA-256 mismatch");
assert.equal(rows.length, manifest.curated_index_rows, "row count mismatch");
assert.equal(new Set(rows.map((row) => row.source_hash)).size, rows.length, "source hashes must be unique");
assert(rows.every((row) => row.batch_id === manifest.batch_id), "batch id mismatch");
const expectedSheets = new Set(manifest.sheets.filter((sheet) => sheet.classification === "curated_index").map((sheet) => sheet.name));
const actualSheets = new Set(rows.map((row) => row.sheet));
assert.deepEqual([...actualSheets].sort(), [...expectedSheets].sort(), "curated sheet coverage mismatch");

const repoRoot = path.resolve(import.meta.dirname, "..");
const client = fs.readFileSync(path.join(repoRoot, "public/master-data-v19.js"), "utf8").split("$('#sheet').addEventListener")[0];
const context = { document:{ createElement:() => ({}), head:{ append() {} }, querySelector:() => null }, Intl, URLSearchParams, Map, Set, Number, String, Object, Array, RegExp };
vm.createContext(context);
vm.runInContext(client, context);
context.__rows = rows;
const projection = vm.runInContext("projectRelationships(__rows)", context);
const countNested = (key) => projection.events.reduce((sum, event) => sum + event[key].length, 0);
const sample = projection.events.filter((event) => event.masterVehicleId === "VEH-31666");
assert(projection.vehicles.length > 0, "vehicle projection is empty");
assert(projection.events.length > 0, "operational event projection is empty");
assert(projection.parties.length > 0, "party/supplier projection is empty");
assert(projection.bankIdentifiers.length > 0, "bank identifier projection is empty");
assert(projection.booklet.length > 0, "voice booklet projection is empty");
assert(sample.length > 0 && sample.some((event) => event.parts.length > 0), "vehicle 31666 relationship sample failed");

console.log(JSON.stringify({
  ok:true,
  batchId:manifest.batch_id,
  sourceSha256:manifest.source_sha256,
  rowsSha256:manifest.curated_jsonl_sha256,
  rows:rows.length,
  curatedSheets:actualSheets.size,
  relationships:{ vehicles:projection.vehicles.length, events:projection.events.length, people:countNested("people"), parts:countNested("parts"), parties:projection.parties.length, bankIdentifiers:projection.bankIdentifiers.length, booklet:projection.booklet.length },
  sample31666:{ events:sample.length, parts:sample.reduce((sum, event) => sum + event.parts.length, 0) },
}, null, 2));
