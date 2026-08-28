import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Operations exposes a capability-gated canonical vehicle intake on the mobile route", () => {
  const html = read("public/operations-v18.html");
  const client = read("public/operations-v18.js");
  const css = read("public/operations-v18.css");

  assert.match(html, /id="newVehicle"/);
  assert.match(html, /id="vehicleIntakeDialog"/);
  for (const field of ["name", "fullVin", "plate", "entryDate", "cycleType"]) {
    assert.match(html, new RegExp(`name="${field}"`));
  }
  assert.match(client, /state\.profile\.canRegisterVehicle/);
  assert.match(client, /tab==='intake'/);
  assert.match(client, /api\('\/api\/vehicle-assets',\{method:'POST'/);
  assert.match(client, /button\.disabled=true/);
  assert.match(css, /@media\(max-width:620px\)[^{]*\{[^}]*\.heroActions/s);
});

test("Assistant navigation uses the role workspace instead of a person-named intake route", () => {
  const worker = read("src/worker-v18.js");
  assert.match(worker, /href: "\/operations-v18#intake"/);
  assert.match(worker, /data\.profile=\{\.\.\.\(data\.profile\|\|\{\}\),canRegisterVehicle:Boolean\(profile\.canRegisterVehicle\)\}/);
  assert.doesNotMatch(worker, /href: "\/alireza-v18#intake"/);
});
