import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(root, file), "utf8");
const [managerHtml, managerCss, notificationHtml, notificationJs, migration, pushSetup, deployLauncher, pushLauncher, packageVerifier] = await Promise.all([
  read("public/manager-v18.html"),
  read("public/manager-v18.css"),
  read("public/notifications-v18.html"),
  read("public/notifications-v18.js"),
  read("drizzle/0019_repair_structured_business_forms.sql"),
  read("tools/setup-push-19-1.mjs"),
  read("DEPLOY-FIXES-19-1.cmd"),
  read("SETUP-PUSH-19-1.cmd"),
  read("tools/verify-release-19-1-package.mjs"),
]);

assert.match(managerHtml, /dashboard-column-main[\s\S]*vehicles-panel[\s\S]*assistant-panel/, "main dashboard column stacks vehicles and assistant");
assert.match(managerHtml, /dashboard-column-side[\s\S]*tasks-panel[\s\S]*notifications-panel/, "side dashboard column stacks tasks and alerts");
assert.match(managerCss, /\.dashboard-column\{[^}]*display:grid[^}]*align-content:start/, "dashboard columns flow independently without shared row height");
assert.match(managerCss, /@media\(max-width:760px\)[\s\S]*\.dashboard-column\{display:contents\}/, "dashboard preserves a single-column mobile flow");

assert.match(migration, /CREATE TABLE IF NOT EXISTS `business_forms`/, "repair creates the forms table when absent");
assert.match(migration, /INSERT OR IGNORE INTO `business_forms`/g, "repair backfills legacy form records idempotently");
assert.doesNotMatch(migration, /DELETE\s+FROM|DROP\s+TABLE|UPDATE\s+/i, "repair never deletes or overwrites operational rows");

assert.match(notificationHtml, /id="pushReason"/, "notification UI includes an actionable disabled-state reason");
assert.match(notificationJs, /سرور اعلان هنوز کلید VAPID ندارد/, "notification UI explains missing VAPID configuration");
assert.match(notificationJs, /release=19\.1/, "service worker cache is refreshed for the repair release");
assert.match(pushSetup, /Existing complete VAPID configuration will never be rotated/, "push setup preserves a complete existing key pair");
assert.match(pushSetup, /secret", "put", "VAPID_PRIVATE_JWK"/, "push setup stores the private key as a Worker secret");
assert.match(pushSetup, /secret", "put", "VAPID_PUBLIC_KEY"/, "push setup stores the public key as a Worker secret");
assert.doesNotMatch(pushSetup, /writeFile|appendFile|createWriteStream/, "push setup never writes key material to disk");

assert.doesNotMatch(deployLauncher, /npm ci/i, "deployment rescue never reinstalls the full application dependency tree");
assert.match(deployLauncher, /wrangler@4\.92\.0/, "deployment rescue installs only the pinned Wrangler tool");
assert.match(deployLauncher, /for \/L %%R in \(1,1,3\)/, "deployment tool preparation retries transient network failures");
assert.match(deployLauncher, /verify-release-19-1-package\.mjs/, "deployment verifies the prebuilt release before touching production");
assert.match(pushLauncher, /\.deploy-tools/, "standalone Push setup reuses the lightweight deployment tool directory");
assert.match(packageVerifier, /createHash\("sha256"\)/, "package verifier checks cryptographic hashes");

console.log("Release 19.1 production repair checks passed");
