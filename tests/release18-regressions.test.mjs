import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const client = path.join(root, "dist", "client");
const readClient = (name) => readFile(path.join(client, name), "utf8");

const [appJs, appCss, managerHtml, managerCss, complianceHtml, voiceHtml, voiceJs, worker, financeHtml] = await Promise.all([
  readClient("app-v18.js"),
  readClient("app-v18.css"),
  readClient("manager-v18.html"),
  readClient("manager-v18.css"),
  readClient("compliance-v18.html"),
  readClient("voice-v18.html"),
  readClient("voice-v18.js"),
  readFile(path.join(root, "dist", "server", "index.js"), "utf8"),
  readClient("finance-v18.html"),
]);

let checks = 0;
const match = (source, pattern, label) => { assert.match(source, pattern, label); checks += 1; };
const noMatch = (source, pattern, label) => { assert.doesNotMatch(source, pattern, label); checks += 1; };

match(appJs, /querySelector\('a\[href\^="\/notifications-v18"\]/, "existing notification link is reused");
match(appJs, /existing\.classList\.add\("v18-notification-link"\)/, "existing notification link is decorated instead of duplicated");
match(appJs, /homeByUser/, "dashboard destinations are role aware");
match(appJs, /characterData: true/, "late-inserted Persian names are normalized");
match(appCss, /\.user>div>b.*display:block/s, "name and role are separate blocks");
match(appCss, /min-width:min\(280px/, "toast has a readable minimum width");
match(appCss, /quick-grid a:first-child.*linear-gradient/s, "orange emphasis is restored to quick actions");
match(managerHtml, /dashboard-column-main[\s\S]*vehicles-panel[\s\S]*assistant-panel/, "dashboard main panels share an independent column");
match(managerCss, /\.dashboard-column\{[^}]*display:grid[^}]*align-content:start/, "dashboard columns do not share sparse grid row heights");
noMatch(complianceHtml, /MVP|مرحله چهارم/, "internal MVP wording is removed");
match(voiceHtml, /id="transcriptEditor"/, "transcript is editable before confirmation");
match(voiceHtml, /ذخیره متن اصلاح‌شده و تحلیل دوباره/, "voice correction action is explicit");
match(voiceJs, /JSON\.stringify\(\{transcript,correction\}\)/, "corrected transcript is sent to the server");
match(worker, /beam_size:\s*8/, "Persian transcription uses accuracy-oriented beam search");
match(worker, /UPDATE voice_notes SET transcript=\?/, "corrected transcript is persisted with an audit path");
match(worker, /پژمان آقمیان.*علیرضا محمودی.*زهرا نوعی/, "canonical Parsacar names are present in the transcription glossary");
match(financeHtml, /class="v18-dashboard-link"[^>]*aria-label="بازگشت به داشبورد"/, "finance has an explicit dashboard return");

for (const file of ["alireza-v18.html", "employee-v18.html", "finance-v18.html", "operations-v18.html", "compliance-v18.html", "voice-v18.html", "notifications-v18.html"]) {
  const html = await readClient(file);
  match(html, /v18-dashboard-link/, `${file} has a dashboard link`);
}

console.log(`Release 18.1 regression checks passed: ${checks}`);
