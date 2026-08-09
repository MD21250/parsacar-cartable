import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "RELEASE-19-1-SHA256SUMS");
const manifest = await readFile(manifestPath, "utf8");
const entries = manifest
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const match = line.match(/^([a-f0-9]{64})\s{2}(.+)$/i);
    if (!match) throw new Error(`Invalid checksum line: ${line}`);
    return { expected: match[1].toLowerCase(), relative: match[2] };
  });

if (entries.length < 20) {
  throw new Error("The Release 19.1 checksum manifest is incomplete.");
}

for (const entry of entries) {
  const bytes = await readFile(path.join(root, entry.relative));
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== entry.expected) {
    throw new Error(`Release file failed integrity verification: ${entry.relative}`);
  }
}

console.log(`Verified ${entries.length} Release 19.1 production files.`);
