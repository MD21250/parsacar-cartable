import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const client = path.join(root, "dist", "client");
const names = ["login", "manager", "alireza", "finance", "employee", "operations", "compliance", "voice", "notifications", "forms"];
const pages = names.map((name) => `${name}-v18.html`);
const pageScripts = names.map((name) => `${name}-v18.js`);
const r1G05Assets = ["r1-g05-v20.html", "r1-g05-v20.js", "r1-g05-view-model.js", "r1-g05-v20.css"];
const r1G01Assets = ["r1-g01-v1.html", "r1-g01-v1.js"];
const r1G02Assets = ["r1-g02-v1.html", "r1-g02-v1.js", "r1-g02-v1.css"];
const r1G04Assets = ["r1-g04-v1.html", "r1-g04-v1.js", "r1-g04-v1.css"];
let checks = 0;

async function exists(file, label) {
  checks += 1;
  await assert.doesNotReject(() => access(file), undefined, label);
}

for (const page of pages) {
  const file = path.join(client, page);
  await exists(file, `${page} exists`);
  const html = await readFile(file, "utf8");
  checks += 1;
  assert.match(html, /\/app-v18\.css/, `${page} loads the shared visual system`);
  checks += 1;
  assert.match(html, /\/app-v18\.js/, `${page} loads branding, Persian normalization and notifications`);
  checks += 1;
  assert.match(html, /\/manifest-v18\.webmanifest/, `${page} loads the unified PWA manifest`);
  checks += 1;
  assert.equal((html.match(/\/manifest-v18\.webmanifest/g) || []).length, 1, `${page} loads exactly one v18 manifest`);
  checks += 1;
  assert.doesNotMatch(html, /href=["']\/manifest\.webmanifest/, `${page} does not load the obsolete generic manifest`);
  checks += 1;
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, `${page} must not have inline scripts`);
  checks += 1;
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${page} must not have inline event handlers`);
  for (const match of html.matchAll(/(?:href|src)=["'](\/[^"'#?]+)["']/gi)) {
    const reference = match[1];
    if (reference === "/" || reference.startsWith("/api/") || !path.extname(reference)) continue;
    await exists(path.join(client, reference.slice(1)), `${page} reference ${reference} exists`);
  }
}

for (const script of pageScripts) {
  const file = path.join(client, script);
  await exists(file, `${script} exists`);
  const source = await readFile(file, "utf8");
  checks += 1;
  assert.match(source, /AbortController/, `${script} caps network waits`);
  checks += 1;
  assert.doesNotMatch(source, /javascript:/i, `${script} does not inject javascript URLs`);
}

for (const asset of r1G05Assets) await exists(path.join(client, asset), `${asset} exists in the built client`);
for (const asset of r1G01Assets) await exists(path.join(client, asset), `${asset} exists in the built client`);
for (const asset of r1G02Assets) await exists(path.join(client, asset), `${asset} exists in the built client`);
for (const asset of r1G04Assets) await exists(path.join(client, asset), `${asset} exists in the built client`);
const r1G05Html = await readFile(path.join(client, "r1-g05-v20.html"), "utf8");
checks += 1;
assert.match(r1G05Html, /<html lang="fa" dir="rtl"(?:\s[^>]*)?>/, "G05 shell is Persian RTL");
checks += 1;
assert.match(r1G05Html, /r1-friendly-context/, "G05 shell uses friendly ownership-cycle navigation");
checks += 1;
assert.match(r1G05Html, /<script type="module" src="\/r1-g05-v20\.js"><\/script>/, "G05 shell loads only its external module");
checks += 1;
assert.doesNotMatch(r1G05Html, /<script(?![^>]*\bsrc=)[^>]*>/i, "G05 shell has no inline script");
checks += 1;
assert.doesNotMatch(r1G05Html, /\son[a-z]+\s*=/i, "G05 shell has no inline event handler");
checks += 1;
assert.doesNotMatch(r1G05Html, /PG-MGT-001|PG-FIN-001|PG-OPS-001|CLOSE-G-GATE-001/, "G05 shell has no role-private component before server authority resolves");
const r1G05Client = await readFile(path.join(client, "r1-g05-v20.js"), "utf8");
checks += 1;
assert.match(r1G05Client, /AbortController/, "G05 client bounds network waits");
checks += 1;
assert.doesNotMatch(r1G05Client, /localStorage|sessionStorage|javascript:/i, "G05 client keeps protected state out of browser persistence and script URLs");
for (const personalName of ["pejman", "mobin", "alireza", "zahra", "amir", "dariush", "abolfazl", "yousef", "moslem"]) {
  checks += 1;
  assert.doesNotMatch(r1G05Client, new RegExp(`\\b${personalName}\\b`, "i"), `G05 client does not authorize personal identity ${personalName}`);
}

const r1G04Html = await readFile(path.join(client, "r1-g04-v1.html"), "utf8");
checks += 1;
assert.match(r1G04Html, /<html lang="fa" dir="rtl">/, "G04 shell is Persian RTL");
checks += 1;
assert.match(r1G04Html, /<script type="module" src="\/r1-g04-v1\.js"><\/script>/, "G04 shell loads only its external module");
checks += 1;
assert.match(r1G04Html, /<link rel="stylesheet" href="\/r1-g04-v1\.css">/, "G04 shell loads its scoped responsive layout");
checks += 1;
assert.doesNotMatch(r1G04Html, /<script(?![^>]*\bsrc=)[^>]*>/i, "G04 shell has no inline script");
checks += 1;
assert.doesNotMatch(r1G04Html, /\son[a-z]+\s*=/i, "G04 shell has no inline event handler");
const r1G04Client = await readFile(path.join(client, "r1-g04-v1.js"), "utf8");
checks += 1;
assert.match(r1G04Client, /AbortController/, "G04 client bounds network waits");
checks += 1;
assert.doesNotMatch(r1G04Client, /localStorage|sessionStorage|javascript:/i, "G04 client keeps protected state out of browser persistence and script URLs");
for (const personalName of ["pejman", "mobin", "alireza", "zahra", "amir", "dariush", "abolfazl", "yousef", "moslem"]) {
  checks += 1;
  assert.doesNotMatch(r1G04Client, new RegExp(`\\b${personalName}\\b`, "i"), `G04 client does not authorize personal identity ${personalName}`);
}

const r1G01Html = await readFile(path.join(client, "r1-g01-v1.html"), "utf8");
checks += 1;
assert.match(r1G01Html, /<html lang="fa" dir="rtl"(?:\s[^>]*)?>/, "G01 shell is Persian RTL");
checks += 1;
assert.match(r1G01Html, /<script type="module" src="\/r1-g01-v1\.js"><\/script>/, "G01 shell loads only its external module");
checks += 1;
assert.doesNotMatch(r1G01Html, /<script(?![^>]*\bsrc=)[^>]*>/i, "G01 shell has no inline script");
checks += 1;
assert.doesNotMatch(r1G01Html, /\son[a-z]+\s*=/i, "G01 shell has no inline event handler");
const r1G01Client = await readFile(path.join(client, "r1-g01-v1.js"), "utf8");
checks += 1;
assert.match(r1G01Client, /AbortController/, "G01 client bounds network waits");
checks += 1;
assert.doesNotMatch(r1G01Client, /localStorage|sessionStorage|javascript:/i, "G01 client keeps protected state out of browser persistence and script URLs");

const r1G02Html = await readFile(path.join(client, "r1-g02-v1.html"), "utf8");
checks += 1;
assert.match(r1G02Html, /<html lang="fa" dir="rtl"(?:\s[^>]*)?>/, "G02 shell is Persian RTL");
checks += 1;
assert.match(r1G02Html, /<script type="module" src="\/r1-g02-v1\.js"><\/script>/, "G02 shell loads only its external module");
checks += 1;
assert.match(r1G02Html, /<link rel="stylesheet" href="\/r1-g02-v1\.css">/, "G02 shell loads its scoped responsive layout");
checks += 1;
assert.doesNotMatch(r1G02Html, /<script(?![^>]*\bsrc=)[^>]*>/i, "G02 shell has no inline script");
checks += 1;
assert.doesNotMatch(r1G02Html, /\son[a-z]+\s*=/i, "G02 shell has no inline event handler");
checks += 1;
assert.doesNotMatch(r1G02Html, /FIN-Q-COST-001|FTR-T-INV-001|FTR-T-COST-001|CLOSE-G-GATE-001/, "G02 shell has no protected component before server authority resolves");
const r1G02Client = await readFile(path.join(client, "r1-g02-v1.js"), "utf8");
checks += 1;
assert.match(r1G02Client, /AbortController/, "G02 client bounds network waits");
checks += 1;
assert.doesNotMatch(r1G02Client, /localStorage|sessionStorage|javascript:/i, "G02 client keeps protected state out of browser persistence and script URLs");
for (const personalName of ["pejman", "mobin", "alireza", "zahra", "amir", "dariush", "abolfazl", "yousef", "moslem"]) {
  checks += 1;
  assert.doesNotMatch(r1G02Client, new RegExp(`\\b${personalName}\\b`, "i"), `G02 client does not authorize personal identity ${personalName}`);
}

const sharedCss = await readFile(path.join(client, "app-v18.css"), "utf8");
checks += 1;
assert.match(sharedCss, /\[hidden\]\{display:none!important\}/, "global hidden rule prevents boot and voice spinner loops");
checks += 1;
assert.match(sharedCss, /@media\(max-width:780px\)/, "shared design has mobile breakpoint");

const financeHtml = await readFile(path.join(client, "finance-v18.html"), "utf8");
for (const requirement of ["بازگشت", "ثبت تراکنش", "اسناد مالی", "پرسش از ثبت‌کننده", "کنترل سپیدار", "تکمیل جزئیات تراکنش"]) {
  checks += 1;
  assert.match(financeHtml, new RegExp(requirement), `finance UI includes ${requirement}`);
}
checks += 1;
assert.match(financeHtml, /href="\/r1-g04-v1\.html"/, "Finance UI links to the G04 transfer workbench");
const managerHtml = await readFile(path.join(client, "manager-v18.html"), "utf8");
checks += 1;
assert.match(managerHtml, /href="\/r1-g04-v1\.html"/, "Management UI links to the G04 transfer workbench");

const alirezaJs = await readFile(path.join(client, "alireza-v18.js"), "utf8");
checks += 1;
assert.match(alirezaJs, /vehicle_intake_media/, "vehicle intake uploads exterior media");
checks += 1;
assert.match(alirezaJs, /video\/mp4/, "vehicle intake accepts safe video formats");

const voiceJs = await readFile(path.join(client, "voice-v18.js"), "utf8");
checks += 1;
assert.match(voiceJs, /finally\{busy=false;\$\('#processing'\)\.hidden=true/, "voice processing always clears its busy spinner");
checks += 1;
assert.match(voiceJs, /120000/, "voice processing has an explicit bounded request timeout");

const notificationJs = await readFile(path.join(client, "notifications-v18.js"), "utf8");
for (const platformName of ["iOS", "Android", "Windows"]) {
  checks += 1;
  assert.match(notificationJs, new RegExp(platformName), `notification setup handles ${platformName}`);
}

const operationsHtml = await readFile(path.join(client, "operations-v18.html"), "utf8");
checks += 1;
assert.doesNotMatch(operationsHtml, /نسخه ۱۱|مرحله سوم MVP/, "operations page has no stale release copy");

for (const obsolete of ["manager-v17.html", "finance-v16.html", "voice-v17.js", "sw-v16.js", "manifest-engineer-v17.webmanifest"]) {
  checks += 1;
  await assert.rejects(() => access(path.join(client, obsolete)), undefined, `${obsolete} is removed from the release assets`);
}

for (const file of [
  path.join(root, "src", "worker-v18.js"),
  path.join(root, "src", "voice-parser-v18.js"),
  path.join(client, "app-v18.js"),
  path.join(client, "sw-v18.js"),
  ...pageScripts.map((name) => path.join(client, name)),
  path.join(root, "tools", "check-role-access.mjs"),
  path.join(root, "tools", "check-public-release.mjs"),
  path.join(root, "tools", "activate-employee-accounts.mjs"),
  path.join(root, "tools", "reset-mobin-password.mjs"),
  path.join(root, "tools", "generate-vapid.mjs"),
  path.join(root, "tools", "setup-push-19-1.mjs"),
  path.join(root, "tools", "generate-checksums.mjs"),
]) {
  const syntax = spawnSync(process.execPath, ["--check", file], { encoding:"utf8" });
  checks += 1;
  assert.equal(syntax.status, 0, `${path.relative(root, file)} syntax failed: ${syntax.stderr}`);
}

for (const file of [...pages, ...pageScripts, "app-v18.css", "app-v18.js", "sw-v18.js", "manifest-v18.webmanifest"]) {
  const source = await readFile(path.join(client, file), "utf8");
  checks += 1;
  assert.doesNotMatch(source, /\/(?:alireza-v163|finance-v16|employee-v165|operations-v11|compliance-v15|voice-v16|notifications-v16|sw-v16)(?:\.|["'/?])/i, `${file} has no cached legacy resource reference`);
}

console.log(`Release 18 static checks passed: ${checks}`);
