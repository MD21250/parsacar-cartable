import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const [manifestName, rowsName, sourceName] = process.argv.slice(2);
const baseUrl = String(process.env.PARSACAR_PRODUCTION_URL || "").replace(/\/$/, "");
const capability = String(process.env.PARSACAR_IMPORT_CAPABILITY || "");
if (!manifestName || !rowsName || !sourceName || !baseUrl.startsWith("https://") || capability.length < 40) {
  throw new Error("usage: PARSACAR_PRODUCTION_URL=https://... PARSACAR_IMPORT_CAPABILITY=... node tools/execute-master-import-v20.mjs manifest.json rows.jsonl source.xlsx");
}

const manifest = JSON.parse(fs.readFileSync(manifestName, "utf8"));
const rowsBytes = fs.readFileSync(rowsName);
const sourceBytes = fs.readFileSync(sourceName);
const rows = rowsBytes.toString("utf8").split(/\r?\n/).filter(Boolean).map(JSON.parse);
const digest = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
assert.equal(digest(rowsBytes), manifest.curated_jsonl_sha256, "JSONL SHA-256 mismatch");
assert.equal(digest(sourceBytes), manifest.source_sha256, "XLSX SHA-256 mismatch");
assert.equal(sourceBytes.length, manifest.source_size_bytes, "XLSX size mismatch");
assert.equal(rows.length, manifest.curated_index_rows, "row count mismatch");
assert.equal(new Set(rows.map((row) => row.source_hash)).size, rows.length, "source hashes must be unique");
assert(rows.every((row) => row.batch_id === manifest.batch_id), "batch id mismatch");

const expectedSheets = new Set(manifest.sheets.filter((sheet) => sheet.classification === "curated_index").map((sheet) => sheet.name));
assert.deepEqual([...new Set(rows.map((row) => row.sheet))].sort(), [...expectedSheets].sort(), "curated sheet coverage mismatch");

const repoRoot = path.resolve(import.meta.dirname, "..");
const client = fs.readFileSync(path.join(repoRoot, "public/master-data-v19.js"), "utf8").split("$('#sheet').addEventListener")[0];
const context = { document:{ createElement:() => ({}), head:{ append() {} }, querySelector:() => null }, Intl, URLSearchParams, Map, Set, Number, String, Object, Array, RegExp };
vm.createContext(context);
vm.runInContext(client, context);
context.__rows = rows;
const projection = vm.runInContext("projectRelationships(__rows)", context);

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
async function api(route, options = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}${route}`, {
        ...options,
        headers: {
          origin: baseUrl,
          authorization: `Bearer ${capability}`,
          ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(120_000),
      });
      const text = await response.text();
      const data = text ? JSON.parse(text) : {};
      if (response.ok) return data;
      const error = new Error(`${response.status} ${route}: ${data.error || text || response.statusText}`);
      if (response.status !== 429 && response.status < 500) throw error;
      lastError = error;
    } catch (error) {
      lastError = error;
      if (attempt === 6 || /^(4\d\d) /.test(String(error.message))) throw error;
    }
    await pause(Math.min(15_000, 750 * (2 ** (attempt - 1))));
  }
  throw lastError;
}

const jsonPost = (route, body) => api(route, { method:"POST", headers:{ "content-type":"application/json" }, body:JSON.stringify(body) });

console.log(JSON.stringify({ phase:"validated", rows:rows.length, curatedSheets:expectedSheets.size, batchId:manifest.batch_id }));
await jsonPost("/api/master-data/import/init", manifest);

const sourceForm = new FormData();
sourceForm.set("batchId", manifest.batch_id);
sourceForm.set("file", new Blob([sourceBytes], { type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), path.basename(sourceName));
await api("/api/master-data/import/source", { method:"POST", body:sourceForm });

const curatedForm = new FormData();
curatedForm.set("batchId", manifest.batch_id);
curatedForm.set("file", new Blob([rowsBytes], { type:"application/x-ndjson" }), path.basename(rowsName));
await api("/api/master-data/import/curated-source", { method:"POST", body:curatedForm });
console.log(JSON.stringify({ phase:"private-storage-complete" }));

for (let offset = 0; offset < rows.length; offset += 60) {
  const result = await jsonPost("/api/master-data/import/rows", { batchId:manifest.batch_id, rows:rows.slice(offset, offset + 60) });
  if ((offset / 60) % 10 === 0 || Number(result.imported) === rows.length) console.log(JSON.stringify({ phase:"rows", imported:Number(result.imported), expected:rows.length }));
}

async function uploadKind(kind, items) {
  for (let offset = 0; offset < items.length; offset += 20) {
    await jsonPost("/api/master-data/import/relationships", { batchId:manifest.batch_id, kind, items:items.slice(offset, offset + 20) });
    if ((offset / 20) % 20 === 0 || offset + 20 >= items.length) console.log(JSON.stringify({ phase:"relationships", kind, imported:Math.min(offset + 20, items.length), expected:items.length }));
  }
}

for (const kind of ["vehicles", "events", "parties", "bankIdentifiers", "booklet"]) await uploadKind(kind, projection[kind]);
const expected = {
  vehicles:projection.vehicles.length,
  events:projection.events.length,
  people:projection.events.reduce((sum, event) => sum + event.people.length, 0),
  parts:projection.events.reduce((sum, event) => sum + event.parts.length, 0),
  parties:projection.parties.length,
  bankIdentifiers:projection.bankIdentifiers.length,
  booklet:projection.booklet.length,
};
const relationships = await jsonPost("/api/master-data/import/relationships/finalize", { batchId:manifest.batch_id, expected });
const completed = await jsonPost("/api/master-data/import/finalize", { batchId:manifest.batch_id });
const evidence = await api(`/api/master-data/import/evidence?batchId=${encodeURIComponent(manifest.batch_id)}`);
assert.equal(completed.imported, rows.length, "final imported row count mismatch");
assert.equal(evidence.gatePassed, true, "Production evidence gate failed");
console.log(JSON.stringify({ phase:"complete", relationships, completed, evidence }, null, 2));
