import { generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const config = join(root, "wrangler.release.jsonc");
const executable = process.platform === "win32" ? "wrangler.cmd" : "wrangler";
const wrangler = [
  process.env.PARSACAR_WRANGLER,
  join(root, ".deploy-tools", "node_modules", ".bin", executable),
  join(root, "node_modules", ".bin", executable),
].find((candidate) => candidate && existsSync(candidate));

if (!wrangler) {
  throw new Error("Wrangler deployment tool is missing. Run DEPLOY-FIXES-19-1.cmd first.");
}

function runWrangler(args, input = undefined) {
  const result = spawnSync(wrangler, args, {
    cwd: root,
    encoding: "utf8",
    input,
    shell: process.platform === "win32",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Wrangler failed with exit code ${result.status ?? "unknown"}.`);
  return result.stdout || "";
}

function decodeBase64Url(value) {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function listSecretNames() {
  const output = runWrangler(["secret", "list", "--format", "json", "--config", config]);
  const parsed = JSON.parse(output);
  return new Set(parsed.map((item) => String(item.name || "")));
}

console.log("============================================================");
console.log(" Parsacar Release 19.1.1 - One-time Push notification setup");
console.log(" Existing complete VAPID configuration will never be rotated.");
console.log(" No private key or plaintext value is written to a file.");
console.log("============================================================\n");

const before = listSecretNames();
const hasPublic = before.has("VAPID_PUBLIC_KEY");
const hasPrivate = before.has("VAPID_PRIVATE_JWK");

if (hasPublic && hasPrivate) {
  console.log("SUCCESS: Push notification secrets are already configured. No key was changed.");
  process.exit(0);
}

if (hasPublic !== hasPrivate) {
  console.log("WARNING: The existing VAPID setup is incomplete. A matching pair will replace it.");
}

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const publicJwk = publicKey.export({ format: "jwk" });
const privateJwk = privateKey.export({ format: "jwk" });
const rawPublic = Buffer.concat([
  Buffer.from([4]),
  decodeBase64Url(publicJwk.x),
  decodeBase64Url(publicJwk.y),
]).toString("base64url");

runWrangler(["secret", "put", "VAPID_PRIVATE_JWK", "--config", config], `${JSON.stringify(privateJwk)}\n`);
runWrangler(["secret", "put", "VAPID_PUBLIC_KEY", "--config", config], `${rawPublic}\n`);

const after = listSecretNames();
if (!after.has("VAPID_PUBLIC_KEY") || !after.has("VAPID_PRIVATE_JWK")) {
  throw new Error("VAPID secrets were not both visible after setup.");
}

console.log("\nSUCCESS: Push notification server keys are configured.");
console.log("Reload the notifications page, then click Enable notifications on this device.");
