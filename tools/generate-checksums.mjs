import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputName = "SHA256SUMS.txt";
const ignoredDirectories = new Set(["node_modules", "backups", ".wrangler"]);

async function collect(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === outputName) continue;
    if (entry.isDirectory() && (ignoredDirectories.has(entry.name) || entry.name.startsWith("wrangler-dry-run."))) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(absolute, relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

const files = (await collect(root)).sort((a, b) => a.localeCompare(b, "en"));
const lines = [];
for (const relative of files) {
  const digest = createHash("sha256").update(await readFile(path.join(root, relative))).digest("hex");
  lines.push(`${digest}  ${relative}`);
}
await writeFile(path.join(root, outputName), `${lines.join("\n")}\n`, "utf8");
console.log(`Wrote ${outputName} for ${files.length} files.`);
