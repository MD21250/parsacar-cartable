import { emitKeypressEvents } from "node:readline";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const releaseRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wranglerCli = join(releaseRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const configPath = join(releaseRoot, "wrangler.release.jsonc");
const base = "https://parsacar-cartable.pejmanaghmian.workers.dev";

function fail(message) {
  throw new Error(message);
}

function readSecret(label) {
  return new Promise((resolveSecret, rejectSecret) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
      rejectSecret(new Error("A real interactive terminal is required."));
      return;
    }
    const characters = [];
    const wasRaw = Boolean(process.stdin.isRaw);
    const cleanup = () => {
      process.stdin.off("keypress", onKeypress);
      process.stdin.setRawMode(wasRaw);
      if (!wasRaw) process.stdin.pause();
    };
    const onKeypress = (text, key = {}) => {
      if (key.ctrl && key.name === "c") {
        process.stdout.write("\n");
        cleanup();
        rejectSecret(new Error("Password reset cancelled."));
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        process.stdout.write("\n");
        cleanup();
        resolveSecret(characters.join(""));
        return;
      }
      if (key.name === "backspace") {
        if (characters.length) {
          characters.pop();
          process.stdout.write("\b \b");
        }
        return;
      }
      if (key.ctrl || key.meta || !text) return;
      for (const character of text) {
        if (character >= " " && character !== "\u007f") {
          characters.push(character);
          process.stdout.write("*");
        }
      }
    };
    emitKeypressEvents(process.stdin);
    process.stdin.on("keypress", onKeypress);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdout.write(label);
  });
}

async function requestNewPassword() {
  while (true) {
    const first = await readSecret("New password for mobin (minimum 12 characters): ");
    const second = await readSecret("Repeat password for mobin: ");
    if (first.length < 12) {
      console.error("Password must contain at least 12 characters.");
      continue;
    }
    if (first !== second) {
      console.error("Passwords do not match. Try again.");
      continue;
    }
    return first;
  }
}

function runWrangler(argumentsList, { showOutput = true } = {}) {
  const result = spawnSync(process.execPath, [wranglerCli, ...argumentsList], {
    cwd: releaseRoot,
    encoding: "utf8",
    windowsHide: false,
    maxBuffer: 10 * 1024 * 1024,
  });
  if (showOutput) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
  if (result.error) fail(`Wrangler could not start: ${result.error.message}`);
  if (result.status !== 0) fail(`Wrangler exited with code ${result.status}.`);
  return result;
}

function rowsFromWranglerJson(text) {
  const parsed = JSON.parse(text);
  const envelopes = Array.isArray(parsed) ? parsed : [parsed];
  return envelopes.flatMap((item) => Array.isArray(item?.results) ? item.results : []);
}

console.log("============================================================");
console.log(" Parsacar Release 18.2 - Secure MOBIN password reset");
console.log(" Only the mobin authentication row will be changed.");
console.log(" Operational data and every other user remain unchanged.");
console.log("============================================================\n");

let temporaryDirectory;
let password;
try {
  if (!existsSync(wranglerCli)) fail("Pinned Wrangler CLI was not found.");
  if (!existsSync(configPath)) fail("Wrangler release configuration was not found.");

  password = await requestNewPassword();
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 100000, 32, "sha256");
  const saltText = salt.toString("base64url");
  const hashText = hash.toString("base64url");
  if (process.argv.includes("--self-test")) {
    if (saltText.length < 20 || hashText.length < 40) fail("PBKDF2 self-test failed.");
    console.log("\nSELF-TEST PASS: hidden confirmation and PBKDF2 record generation succeeded.");
  } else {
  const sql = `INSERT INTO auth_users (username,person_id,password_salt,password_hash,active) VALUES
('mobin','mobin','${saltText}','${hashText}',1)
ON CONFLICT(username) DO UPDATE SET person_id='mobin',password_salt=excluded.password_salt,password_hash=excluded.password_hash,active=1;
INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES
('بازنشانی امن Release 18.2','تغییر رمز حساب مدیر اجرایی','auth_user','mobin','{"active":1,"accessLevel":"full"}');`;

  temporaryDirectory = mkdtempSync(join(tmpdir(), "parsacar-mobin-reset-"));
  const sqlPath = join(temporaryDirectory, "reset-mobin.sql");
  writeFileSync(sqlPath, sql, { encoding: "utf8", mode: 0o600 });
  if (readFileSync(sqlPath, "utf8").split(";").filter((part) => part.trim()).length !== 2) {
    fail("Generated reset SQL did not contain exactly two statements.");
  }

  console.log("\nResetting only the mobin password in remote D1...");
  const resetResult = runWrangler([
    "d1", "execute", "parsacar-cartable-db", "--remote", "--file", sqlPath,
    "--yes", "--config", configPath,
  ]);
  const resetOutput = `${resetResult.stdout || ""}\n${resetResult.stderr || ""}`.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
  if (/Processed\s+0\s+queries/i.test(resetOutput) || /Total queries executed\s+0/i.test(resetOutput)) {
    fail("Wrangler reported zero executed queries.");
  }

  const verificationSql = "SELECT username,person_id,active,length(password_salt) AS salt_length,length(password_hash) AS hash_length FROM auth_users WHERE username='mobin'";
  const verification = runWrangler([
    "d1", "execute", "parsacar-cartable-db", "--remote", "--command", verificationSql,
    "--yes", "--json", "--config", configPath,
  ], { showOutput: false });
  const row = rowsFromWranglerJson(verification.stdout || "").find((item) => item.username === "mobin");
  if (!row || row.person_id !== "mobin" || Number(row.active) !== 1 || Number(row.salt_length) < 20 || Number(row.hash_length) < 40) {
    fail("D1 verification failed for mobin.");
  }

  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8", origin: base },
    body: JSON.stringify({ username: "mobin", password }),
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
  if (login.status !== 200) fail(`The live login verification returned HTTP ${login.status}.`);
  const cookie = (login.headers.get("set-cookie") || "").split(";", 1)[0];
  if (cookie.startsWith("parsacar_session=")) {
    await fetch(`${base}/api/auth/logout`, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", origin: base, cookie },
      body: "{}",
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
  }

  console.log("\nSUCCESS: mobin password was reset and live login was verified.");
  console.log("No other account or operational record was changed.");
  }
} catch (error) {
  console.error(`\nERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  password = undefined;
  if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
}
