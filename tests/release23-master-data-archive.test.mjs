import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(p)=>readFile(path.join(root,p),"utf8");
const [worker,migration,html,client]=await Promise.all([read("src/worker-v18.js"),read("drizzle/0022_master_data_archive.sql"),read("public/master-data-v19.html"),read("public/master-data-v19.js")]);
assert.match(worker,/asset: "\/master-data-v19\.html", allowed: FINANCE/);
assert.match(worker,/if \(!profile\.canFinance\) return jsonError\("دسترسی آرشیو مادر/);
assert.match(worker,/request\.method !== "GET"/);
assert.match(worker,/source_object_key/);
assert.match(migration,/CREATE TABLE IF NOT EXISTS `master_import_batches`/);
assert.match(migration,/CREATE TABLE IF NOT EXISTS `master_import_rows`/);
assert.match(migration,/PRIMARY KEY \(`batch_id`,`sheet_name`,`row_number`\)/);
assert.match(migration,/ON DELETE restrict/);
assert.match(html,/آرشیو حسابداری و عملیات/);
assert.match(client,/\/api\/master-data\/rows/);
console.log("Release 23 master archive checks passed");
