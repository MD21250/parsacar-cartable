import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFile(path.join(root, relative), "utf8");
const [component, layout, globals, legacy, legacyCss, manifest, icon192, icon512, maskable192, maskable512,
  appleTouchIcon, serviceWorker, headers, operationsHtml] = await Promise.all([
  read("app/pwa-install-prompt.tsx"),
  read("app/layout.tsx"),
  read("app/globals.css"),
  read("public/app-v18.js"),
  read("public/app-v18.css"),
  read("public/manifest-v18.webmanifest"),
  readFile(path.join(root, "public/pwa/icon-192.png")),
  readFile(path.join(root, "public/pwa/icon-512.png")),
  readFile(path.join(root, "public/pwa/icon-maskable-192.png")),
  readFile(path.join(root, "public/pwa/icon-maskable-512.png")),
  readFile(path.join(root, "public/pwa/apple-touch-icon-180.png")),
  read("public/sw-v18.js"),
  read("public/_headers"),
  read("public/operations-v18.html"),
]);

const pngSize = (buffer) => ({ width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) });

test("mobile PWA prompt supports Android, iPhone, dismissal, and installed mode", () => {
  assert.match(component, /beforeinstallprompt/);
  assert.match(component, /installPrompt\.prompt\(\)/);
  assert.match(component, /installPrompt\.userChoice/);
  assert.match(component, /display-mode: standalone/);
  assert.match(component, /standalone === true/);
  assert.match(component, /iPad\|iPhone\|iPod/);
  assert.match(component, /افزودن به صفحه اصلی/);
  assert.match(component, /نصب کارتابل پارساکار/);
  assert.match(component, /serviceWorker\.register\("\/sw-v18\.js\?release=20\.3"/);
  assert.match(component, /src="\/pwa\/icon-192\.png"/);
  assert.match(layout, /<PwaInstallPrompt \/>/);
  assert.match(layout, /appleWebApp/);
  assert.match(layout, /apple:\s*\{ url: "\/pwa\/apple-touch-icon-180\.png", sizes: "180x180", type: "image\/png" \}/);
  assert.match(globals, /@media \(min-width: 781px\)[\s\S]*\.pwa-install-notice \{ display: none; \}/);
});

test("legacy pages receive the same guarded install experience", () => {
  assert.match(legacy, /beforeinstallprompt/);
  assert.match(legacy, /prompt\.prompt\(\)/);
  assert.match(legacy, /pendingPwaInstallPrompt = event/);
  assert.match(legacy, /افزودن به صفحه اصلی/);
  assert.match(legacy, /نصب کارتابل پارساکار/);
  assert.match(legacy, /pwaStandalone\(\)/);
  assert.match(legacy, /icon\.src = "\/pwa\/icon-192\.png"/);
  assert.match(legacy, /serviceWorker\.register\("\/sw-v18\.js\?release=20\.3"/);
  assert.match(legacyCss, /@media\(min-width:781px\)\{\.v18-pwa-install\{display:none\}\}/);
});

test("manifest exposes regular and maskable root-relative PNG icons", () => {
  const parsed = JSON.parse(manifest);
  assert.equal(parsed.name, "کارتابل پارساکار");
  assert.equal(parsed.short_name, "کارتابل پارساکار");
  assert.equal(parsed.id, "/");
  assert.equal(parsed.display, "standalone");
  assert.deepEqual(parsed.icons, [
    { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/pwa/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: "/pwa/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ]);
  assert.deepEqual(pngSize(icon192), { width: 192, height: 192 });
  assert.deepEqual(pngSize(icon512), { width: 512, height: 512 });
  assert.deepEqual(pngSize(maskable192), { width: 192, height: 192 });
  assert.deepEqual(pngSize(maskable512), { width: 512, height: 512 });
  assert.deepEqual(pngSize(appleTouchIcon), { width: 180, height: 180 });
});

test("Apple icon metadata and the new service-worker cache release are explicit", () => {
  assert.match(operationsHtml, /<link rel="apple-touch-icon" sizes="180x180" href="\/pwa\/apple-touch-icon-180\.png">/);
  assert.match(operationsHtml, /manifest-v18\.webmanifest\?release=20\.3/);
  assert.match(serviceWorker, /const RELEASE = "parsacar-v20\.3"/);
  assert.match(serviceWorker, /caches\.keys\(\)/);
  assert.match(serviceWorker, /caches\.delete\(cacheName\)/);
  assert.match(headers, /\/sw-v18\.js[\s\S]*Cache-Control: no-cache, no-store, must-revalidate/);
  assert.match(headers, /\/manifest-v18\.webmanifest[\s\S]*Cache-Control: no-cache, no-store, must-revalidate/);
  assert.match(headers, /\/pwa\/\*[\s\S]*Cache-Control: no-cache, must-revalidate/);
});
