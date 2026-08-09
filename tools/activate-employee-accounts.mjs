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
    const finish = () => {
      process.stdout.write("\n");
      cleanup();
      resolveSecret(characters.join(""));
    };
    const onKeypress = (text, key = {}) => {
      if (key.ctrl && key.name === "c") {
        process.stdout.write("\n");
        cleanup();
        rejectSecret(new Error("Activation cancelled."));
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        finish();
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

async function createPasswordRecord(username, step, total) {
  while (true) {
    console.log(`\n[${step}/${total}] Password for ${username.toUpperCase()}`);
    const first = await readSecret(`New password for ${username} (minimum 12 characters): `);
    const second = await readSecret(`Repeat password for ${username}: `);
    if (first.length < 12) {
      console.error("Password must contain at least 12 characters.");
      continue;
    }
    if (first !== second) {
      console.error("Passwords do not match. Try again.");
      continue;
    }
    const salt = randomBytes(16);
    const hash = pbkdf2Sync(first, salt, 100000, 32, "sha256");
    return { salt: salt.toString("base64url"), hash: hash.toString("base64url") };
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
console.log(" Parsacar Release 19 - Secure account activation");
console.log(" Passwords are entered interactively and are never saved.");
console.log(" Existing operational records are not changed.");
console.log("============================================================");

let temporaryDirectory;
try {
  if (!existsSync(wranglerCli)) fail("Pinned Wrangler CLI was not found.");
  if (!existsSync(configPath)) fail("Wrangler release configuration was not found.");

  const accounts = [
    { username: "amir", fullName: "امیر ذوالفقاری", role: "کارمند مجموعه", accessLevel: "self" },
    { username: "dariush", fullName: "داریوش سعادتی", role: "کارمند مجموعه", accessLevel: "self" },
    { username: "abolfazl", fullName: "ابوالفضل شاهرخی", role: "همکار پروژه‌ای", accessLevel: "self" },
    { username: "yousef", fullName: "یوسف ذوالفقاری", role: "همکار پروژه‌ای", accessLevel: "self" },
    { username: "moslem", fullName: "مسلم رضایی چگینی", role: "مکانیک همکار", accessLevel: "technical" },
  ];
  for (let index = 0; index < accounts.length; index += 1) {
    accounts[index].password = await createPasswordRecord(accounts[index].username, index + 1, accounts.length);
  }
  const salts = new Set(accounts.map((account) => account.password.salt));
  const hashes = new Set(accounts.map((account) => account.password.hash));
  if (accounts.some((account) => !account.password.salt || !account.password.hash)) fail("Every password record is required.");
  if (salts.size !== accounts.length || hashes.size !== accounts.length) fail("Independent password records were not created.");

  if (process.argv.includes("--self-test")) {
    console.log("\nSELF-TEST PASS: all five hidden password steps and independent PBKDF2 records succeeded.");
  } else {
  const peopleValues = accounts.map((account) => `('${account.username}','${account.fullName}','${account.role}','${account.accessLevel}',NULL)`).join(",\n");
  const authValues = accounts.map((account) => `('${account.username}','${account.username}','${account.password.salt}','${account.password.hash}',1)`).join(",\n");
  const auditValues = accounts.map((account) => `('فعال‌سازی امن Release 19','فعال‌سازی یا تغییر رمز حساب','auth_user','${account.username}','{"active":1,"accessLevel":"${account.accessLevel}"}')`).join(",\n");
  const sql = `INSERT OR IGNORE INTO people (id,full_name,role,access_level,email) VALUES
${peopleValues};
INSERT INTO auth_users (username,person_id,password_salt,password_hash,active) VALUES
${authValues}
ON CONFLICT(username) DO UPDATE SET person_id=excluded.person_id,password_salt=excluded.password_salt,password_hash=excluded.password_hash,active=1;
INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES
${auditValues};`;

  temporaryDirectory = mkdtempSync(join(tmpdir(), "parsacar-employee-activation-"));
  const sqlPath = join(temporaryDirectory, "activate.sql");
  writeFileSync(sqlPath, sql, { encoding: "utf8", mode: 0o600 });
  if (readFileSync(sqlPath, "utf8").split(";").filter((part) => part.trim()).length !== 3) {
    fail("Generated activation SQL did not contain exactly three statements.");
  }

  console.log("\nActivating employee accounts in remote D1...");
  const importResult = runWrangler([
    "d1", "execute", "parsacar-cartable-db", "--remote", "--file", sqlPath,
    "--yes", "--config", configPath,
  ]);
  const importOutput = `${importResult.stdout || ""}\n${importResult.stderr || ""}`.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
  if (/Processed\s+0\s+queries/i.test(importOutput) || /Total queries executed\s+0/i.test(importOutput)) {
    fail("Wrangler reported zero executed queries.");
  }

  const usernamesSql = accounts.map((account) => `'${account.username}'`).join(",");
  const verificationSql = `SELECT username,person_id,active,length(password_salt) AS salt_length,length(password_hash) AS hash_length FROM auth_users WHERE username IN (${usernamesSql}) ORDER BY username`;
  const verification = runWrangler([
    "d1", "execute", "parsacar-cartable-db", "--remote", "--command", verificationSql,
    "--yes", "--json", "--config", configPath,
  ], { showOutput: false });
  const rows = rowsFromWranglerJson(verification.stdout || "");
  for (const { username } of accounts) {
    const row = rows.find((item) => item.username === username);
    if (!row || row.person_id !== username || Number(row.active) !== 1 || Number(row.salt_length) < 20 || Number(row.hash_length) < 40) {
      fail(`Database verification failed for ${username}.`);
    }
  }

  console.log("\nSUCCESS: all five self-service/technical accounts are active and verified in D1.");
  console.log("Their plaintext passwords were never written to a file.");
  }
} catch (error) {
  console.error(`\nERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
}
