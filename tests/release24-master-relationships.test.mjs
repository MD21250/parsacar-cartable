import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(file)=>readFile(path.join(root,file),"utf8");
const [worker,migration,client,manager,finance,operations,pkg,lock]=await Promise.all([
  read("src/worker-v18.js"),read("drizzle/0023_master_relationship_graph.sql"),read("public/master-data-v19.js"),read("public/manager-v18.js"),read("public/finance-v18.js"),read("public/operations-v18.js"),read("package.json"),read("package-lock.json")
]);

const packageVersion=JSON.parse(pkg).version;
assert.equal(packageVersion,"20.1.0");
assert.match(worker,new RegExp(`const VERSION = "${packageVersion.replace(/\./g,"\\.")}"`));
assert.equal(JSON.parse(lock).version,packageVersion);
for(const table of ["master_vehicle_registry","master_operational_events","master_event_people","master_event_parts"]) assert.ok(migration.includes(`CREATE TABLE IF NOT EXISTS \`${table}\``));
assert.match(migration,/FOREIGN KEY \(`canonical_vehicle_id`\) REFERENCES `vehicles`/);
assert.match(migration,/UNIQUE \(`batch_id`,`source_hash`\)/);
assert.doesNotMatch(migration,/DELETE FROM|DROP TABLE|UPDATE `vehicles`/i);
assert.match(worker,/isCompleteIranPlate/);
assert.match(worker,/تطبیق قطعی پلاک/);
assert.match(worker,/ایجاد از پلاک کامل/);
assert.match(worker,/WHERE batch_id=\? AND sheet_name='13_VEHICLE_MASTER'/);
assert.match(worker,/WHERE batch_id=\? AND sheet_name=\? AND row_number=\? AND source_hash=\?/);
assert.match(worker,/relationship_projection/);
assert.match(worker,/master_vehicle_id='VEH-31666'/);
assert.match(worker,/masterEvents: masterEvents\.results/);
assert.match(worker,/masterParts: masterParts\.results/);
assert.match(worker,/historicalMasterEvents/);
assert.match(worker,/historicalInventoryMovements/);
assert.match(client,/projectRelationships/);
assert.match(client,/const eventSheets=new Set/);
assert.ok(client.includes("انجام‌دهنده\\/پیگیری"));
assert.match(client,/uploadRelationships/);
assert.match(manager,/فعالیت تاریخی فایل مادر/);
assert.match(manager,/سوابق عملیاتی فایل مادر/);
assert.match(finance,/مصرف و تحویل قطعات طبق فایل مادر/);
assert.match(operations,/موجودی جاری را تغییر نمی‌دهد/);
console.log("Release 24 master relationship checks passed");
