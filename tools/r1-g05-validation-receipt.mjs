import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FROZEN_BASE = "28dcbe20a1970ed0dba656f2860866adf631a8b8";
const FAILED_CANDIDATE = "a70724def9f9ad9c83c10b220c5592c65fef7af3";
const REPLACEMENT_BRANCH = "candidate/r1-g05-frontend-v2-replacement-v1";
const ALLOWED_PATHS = [
  "CHANGELOG.md",
  "docs/r1-g05-frontend-traceability-map.md",
  "package.json",
  "public/_headers",
  "public/r1-g05-v20.css",
  "public/r1-g05-v20.html",
  "public/r1-g05-v20.js",
  "public/r1-g05-view-model.js",
  "src/worker-v18.js",
  "tests/r1-g05-frontend.test.mjs",
  "tools/check-release18-static.mjs",
  "tools/r1-g05-frontend-evidence.mjs",
  "tools/r1-g05-package-evidence.mjs",
  "tools/r1-g05-validation-receipt.mjs",
];

if (process.argv[2] === "verify") {
  const verificationExitCode = await runVerification(process.argv.slice(3));
  process.exitCode = verificationExitCode ?? 0;
} else {
const [receiptPath, label, separator, executable, ...args] = process.argv.slice(2);
if (!receiptPath || !path.isAbsolute(receiptPath) || !label || separator !== "--" || !executable) {
  process.stderr.write("usage: node tools/r1-g05-validation-receipt.mjs <absolute-receipt> <label> -- <executable> [args...]\n");
  process.exit(2);
}

await mkdir(path.dirname(receiptPath), { recursive: true });
const receipt = createWriteStream(receiptPath, { encoding: "utf8", flags: "w" });
const isWindowsNpm = process.platform === "win32" && executable.toLowerCase() === "npm";
const commandName = isWindowsNpm ? process.execPath : executable;
const commandArgs = isWindowsNpm
  ? [path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"), ...args]
  : args;
const gitBashDirectory = "C:\\Program Files\\Git\\bin";
const environment = {
  ...process.env,
  PATH: `${gitBashDirectory}${path.delimiter}${process.env.PATH || ""}`,
};
const startedAt = new Date().toISOString();
const gitHeadResult = spawnSync("git", ["rev-parse", "HEAD"], {
  cwd: process.cwd(), encoding: "utf8", windowsHide: true,
});
const gitBranchResult = spawnSync("git", ["branch", "--show-current"], {
  cwd: process.cwd(), encoding: "utf8", windowsHide: true,
});
const gitHead = gitHeadResult.status === 0 ? gitHeadResult.stdout.trim() : "UNKNOWN";
const gitBranch = gitBranchResult.status === 0 ? gitBranchResult.stdout.trim() : "UNKNOWN";
receipt.write(`R1_G05_VALIDATION_RECEIPT_V2\nlabel=${label}\ncwd=${process.cwd()}\ncommand=${JSON.stringify([executable, ...args])}\nresolvedExecutable=${commandName}\nstartedAt=${startedAt}\nnode=${process.version}\nplatform=${process.platform}/${process.arch}\ncandidateHead=${gitHead}\nbranch=${gitBranch}\n--- OUTPUT BEGIN ---\n`);

let child;
try {
  child = spawn(commandName, commandArgs, {
    cwd: process.cwd(),
    env: environment,
    shell: false,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch (error) {
  receipt.end(`SPAWN_ERROR=${error.message}\n--- OUTPUT END ---\nexitCode=127\nsignal=none\nfinishedAt=${new Date().toISOString()}\n`);
  await once(receipt, "finish");
  process.exit(127);
}

for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", (chunk) => {
    process.stdout.write(chunk);
    receipt.write(chunk);
  });
}

let spawnError = null;
child.on("error", (error) => {
  spawnError = error;
});
const result = await new Promise((resolve) => {
  child.on("close", (exitCode, signal) => resolve({ exitCode, signal }));
});
const exitCode = spawnError ? 127 : Number.isInteger(result.exitCode) ? result.exitCode : 1;
if (spawnError) receipt.write(`\nSPAWN_ERROR=${spawnError.message}\n`);
receipt.end(`\n--- OUTPUT END ---\nexitCode=${exitCode}\nsignal=${result.signal || "none"}\nfinishedAt=${new Date().toISOString()}\n`);
await once(receipt, "finish");
process.exitCode = exitCode;
}

async function runVerification([gate, ...args]) {
  if (gate === "preflight") return verifyPreflight(...args);
  if (gate === "typescript-noemit") return verifyTypeScriptNoemit(...args);
  if (gate === "typescript-baseline") return verifyTypeScriptBaseline(...args);
  if (gate === "topology") return verifyTopology(...args);
  if (gate === "protected-state") return verifyProtectedState(args);
  if (gate === "local-only-boundary") return verifyLocalOnlyBoundary(...args);
  if (gate === "patch-roundtrip") return verifyPatchRoundtrip(...args);
  throw new Error(`unknown verification gate: ${gate || "missing"}`);
}

async function verifyTypeScriptNoemit(candidateRoot, candidate) {
  requireCondition(path.isAbsolute(candidateRoot || "") && samePath(candidateRoot, repositoryRoot),
    "TypeScript candidate root mismatch");
  requireCondition(/^[0-9a-f]{40}$/.test(candidate || "")
    && gitText(["rev-parse", "HEAD"]).trim() === candidate, "TypeScript candidate SHA mismatch");
  const compiler = path.join(candidateRoot, "node_modules", "typescript", "bin", "tsc");
  const cacheRoot = await mkdtemp(path.join(tmpdir(), "r1-g05-ts-noemit-"));
  try {
    const cacheFile = path.join(cacheRoot, "candidate.tsbuildinfo");
    const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };
    const run = () => spawnSync(process.execPath,
      [compiler, "--noEmit", "--tsBuildInfoFile", cacheFile],
      { cwd: candidateRoot, encoding: "utf8", env, windowsHide: true });
    const first = run();
    const second = run();
    const normalize = (result) => `${result.stdout || ""}${result.stderr || ""}`
      .replace(/\r\n/g, "\n").trim();
    const expected = [
      "db/index.ts(1,21): error TS2307: Cannot find module 'cloudflare:workers' or its corresponding type declarations.",
      "vite.config.ts(4,23): error TS5097: An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled.",
    ].join("\n");
    const exactDiagnosticMatch = normalize(first) === expected && normalize(second) === expected;
    requireCondition(first.status === 2 && second.status === 1 && exactDiagnosticMatch,
      "TypeScript no-emit diagnostic baseline changed");
    process.stdout.write(`${JSON.stringify({
      gate: "typescript-noemit",
      candidate,
      coldCacheExit: first.status,
      warmCacheExit: second.status,
      exactDiagnosticMatch,
      diagnostic: normalize(second),
      expectedReceiptExit: 1,
    }, null, 2)}\n`);
    return 1;
  } finally {
    await rm(cacheRoot, { recursive: true, force: true });
  }
}

function verifyPreflight(base, candidate, failedCandidate) {
  assertExactIdentities(base, candidate, failedCandidate);
  const result = {
    baseType: gitText(["cat-file", "-t", base]).trim(),
    candidateType: gitText(["cat-file", "-t", candidate]).trim(),
    failedCandidateType: gitText(["cat-file", "-t", failedCandidate]).trim(),
    parent: gitText(["rev-parse", `${candidate}^`]).trim(),
    branch: gitText(["branch", "--show-current"]).trim(),
    commitCount: gitText(["rev-list", "--count", `${base}..${candidate}`]).trim(),
    parents: gitText(["rev-list", "--parents", "-n", "1", candidate]).trim().split(/\s+/).slice(1),
    changedPaths: changedPaths(base, candidate),
  };
  requireCondition(result.baseType === "commit" && result.candidateType === "commit"
    && result.failedCandidateType === "commit", "preflight commit object identity failed");
  requireCondition(result.parent === base && result.parents.length === 1 && result.parents[0] === base
    && result.branch === REPLACEMENT_BRANCH
    && result.commitCount === "1", "preflight replacement topology failed");
  requireCondition(JSON.stringify(result.changedPaths) === JSON.stringify(ALLOWED_PATHS),
    "preflight closed path set failed");
  process.stdout.write(`${JSON.stringify({ gate: "preflight", ...result }, null, 2)}\n`);
}

async function verifyTypeScriptBaseline(baseRoot, candidateRoot, base, candidate) {
  assertExactIdentities(base, candidate, FAILED_CANDIDATE);
  requireCondition(path.isAbsolute(baseRoot || "") && path.isAbsolute(candidateRoot || ""),
    "TypeScript roots must be absolute");
  requireCondition(samePath(candidateRoot, repositoryRoot), "candidate root mismatch");
  const compiler = path.join(candidateRoot, "node_modules", "typescript", "bin", "tsc");
  const cacheRoot = await mkdtemp(path.join(tmpdir(), "r1-g05-ts-baseline-"));
  try {
    const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };
    const run = (cwd, cacheFile) => spawnSync(process.execPath,
      [compiler, "--noEmit", "--tsBuildInfoFile", cacheFile],
      { cwd, encoding: "utf8", env, windowsHide: true });
    const baseCache = path.join(cacheRoot, "base.tsbuildinfo");
    const candidateCache = path.join(cacheRoot, "candidate.tsbuildinfo");
    const baseFirst = run(baseRoot, baseCache);
    const candidateFirst = run(candidateRoot, candidateCache);
    const baseSecond = run(baseRoot, baseCache);
    const candidateSecond = run(candidateRoot, candidateCache);
    const normalize = (result) => `${result.stdout || ""}${result.stderr || ""}`
      .replace(/\r\n/g, "\n").trim();
    const outputs = [baseFirst, candidateFirst, baseSecond, candidateSecond].map(normalize);
    const expected = [
      "db/index.ts(1,21): error TS2307: Cannot find module 'cloudflare:workers' or its corresponding type declarations.",
      "vite.config.ts(4,23): error TS5097: An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled.",
    ].join("\n");
    const inputDiff = gitText(["diff", "--name-only", base, candidate, "--",
      "*.ts", "*.tsx", "*.mts", "tsconfig*.json", "next-env.d.ts", "package-lock.json"]).trim();
    const baseLock = sha256(await readFile(path.join(baseRoot, "package-lock.json")));
    const candidateLock = sha256(await readFile(path.join(candidateRoot, "package-lock.json")));
    const exactOutput = outputs.every((output) => output === expected);
    const ok = baseFirst.status === 2 && candidateFirst.status === 2
      && baseSecond.status === 1 && candidateSecond.status === 1
      && inputDiff === "" && baseLock === candidateLock && exactOutput;
    process.stdout.write(`${JSON.stringify({
      gate: "typescript-baseline",
      base,
      candidate,
      cleanCacheExitSequence: { base: baseFirst.status, candidate: candidateFirst.status },
      warmCacheExitSequence: { base: baseSecond.status, candidate: candidateSecond.status },
      trackedTypeScriptInputDiff: inputDiff ? inputDiff.split(/\r?\n/) : [],
      baseLockSha256: baseLock,
      candidateLockSha256: candidateLock,
      exactDiagnosticMatch: exactOutput,
      baselineReconciliation: ok,
      sharedDiagnostic: outputs[0],
    }, null, 2)}\n`);
    requireCondition(ok, "TypeScript baseline reconciliation failed");
  } finally {
    await rm(cacheRoot, { recursive: true, force: true });
  }
}

function verifyTopology(base, candidate, failedCandidate) {
  assertExactIdentities(base, candidate, failedCandidate);
  const parent = gitText(["rev-parse", `${candidate}^`]).trim();
  const parents = gitText(["rev-list", "--parents", "-n", "1", candidate]).trim().split(/\s+/).slice(1);
  const tree = gitText(["rev-parse", `${candidate}^{tree}`]).trim();
  const commitCount = gitText(["rev-list", "--count", `${base}..${candidate}`]).trim();
  const branch = gitText(["branch", "--show-current"]).trim();
  const status = gitText(["status", "--porcelain=v1", "--untracked-files=all"]);
  const ancestry = spawnSync("git", ["merge-base", "--is-ancestor", failedCandidate, candidate], {
    cwd: repositoryRoot, encoding: "utf8", windowsHide: true,
  });
  const paths = changedPaths(base, candidate);
  const protectedDiff = gitText(["diff", "--name-only", base, candidate, "--",
    "drizzle", "package-lock.json", "*.ts", "*.tsx", "*.mts", "tsconfig*.json", "next-env.d.ts"]).trim();
  const baseContract = gitBytes(["show", `${base}:docs/r1-g05-backend-api-local-candidate.md`]);
  const candidateContract = gitBytes(["show", `${candidate}:docs/r1-g05-backend-api-local-candidate.md`]);
  const basePackage = JSON.parse(gitText(["show", `${base}:package.json`]));
  const candidatePackage = JSON.parse(gitText(["show", `${candidate}:package.json`]));
  requireCondition(parent === base && parents.length === 1 && parents[0] === base
    && commitCount === "1" && branch === REPLACEMENT_BRANCH
    && status === "" && ancestry.status === 1, "replacement topology or clean state failed");
  requireCondition(JSON.stringify(paths) === JSON.stringify(ALLOWED_PATHS), "exact 14-path set failed");
  requireCondition(protectedDiff === "" && baseContract.equals(candidateContract),
    "protected TypeScript, lockfile, migration, or Backend contract changed");
  requireCondition(basePackage.version === candidatePackage.version
    && JSON.stringify(basePackage.dependencies) === JSON.stringify(candidatePackage.dependencies)
    && JSON.stringify(basePackage.devDependencies) === JSON.stringify(candidatePackage.devDependencies),
  "package version or dependency map changed");
  process.stdout.write(`${JSON.stringify({
    gate: "topology",
    candidate,
    parent,
    parents,
    tree,
    branch,
    commitCount,
    failedCandidateAncestorExit: ancestry.status,
    changedPaths: paths,
    protectedDiff: [],
    backendContractSha256: sha256(baseContract),
    candidateCommitRaw: gitText(["cat-file", "commit", candidate]),
  }, null, 2)}\n`);
}

async function verifyProtectedState(args) {
  requireCondition(args.length === 12, "protected-state arguments are incomplete");
  const targets = [];
  for (let index = 0; index < args.length; index += 4) {
    const [target, count, bytes, manifestSha256] = args.slice(index, index + 4);
    requireCondition(path.isAbsolute(target || "") && /^\d+$/.test(count || "")
      && /^\d+$/.test(bytes || "") && /^[0-9a-f]{64}$/.test(manifestSha256 || ""),
    "protected-state argument format failed");
    const actual = await fingerprintDirectory(target);
    requireCondition(actual.fileCount === Number(count) && actual.totalBytes === Number(bytes)
      && actual.manifestSha256 === manifestSha256, `protected-state mismatch: ${target}`);
    targets.push({ target, expected: { fileCount: Number(count), totalBytes: Number(bytes), manifestSha256 }, actual });
  }
  const donorRoot = args[0];
  requireCondition(gitText(["-C", donorRoot, "rev-parse", "HEAD"]).trim() === FAILED_CANDIDATE
    && gitText(["-C", donorRoot, "branch", "--show-current"]).trim() === "candidate/r1-g05-frontend-v2"
    && gitText(["-C", donorRoot, "status", "--porcelain=v1", "--untracked-files=all"]) === "",
  "failed candidate worktree identity or cleanliness changed");
  process.stdout.write(`${JSON.stringify({ gate: "protected-state", failedCandidate: FAILED_CANDIDATE, targets }, null, 2)}\n`);
}

function verifyLocalOnlyBoundary(base, candidate) {
  assertExactIdentities(base, candidate, FAILED_CANDIDATE);
  requireCondition(gitText(["rev-parse", "HEAD"]).trim() === candidate
    && gitText(["branch", "--show-current"]).trim() === REPLACEMENT_BRANCH,
  "local-only candidate identity failed");
  process.stdout.write(`${JSON.stringify({
    gate: "local-only-boundary",
    candidate,
    branch: REPLACEMENT_BRANCH,
    remoteMutation: "NONE",
    forbiddenActions: ["fetch", "pull", "push", "remote-ref", "GitHub", "Cloudflare", "Staging", "Deploy", "Production", "D1", "R2", "real-data"],
    statement: "This verification command is read-only and performs no network or external-system action.",
  }, null, 2)}\n`);
}

async function verifyPatchRoundtrip(base, candidate) {
  assertExactIdentities(base, candidate, FAILED_CANDIDATE);
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "r1-g05-patch-roundtrip-"));
  try {
    const indexPath = path.join(temporaryRoot, "index");
    const env = { ...process.env, GIT_INDEX_FILE: indexPath };
    const readTree = spawnSync("git", ["read-tree", base], { cwd: repositoryRoot, env, encoding: "utf8", windowsHide: true });
    requireCondition(readTree.status === 0, `git read-tree failed: ${readTree.stderr}`);
    const patchBytes = gitBytes(["diff", "--binary", "--full-index", base, candidate, "--"]);
    const apply = spawnSync("git", ["apply", "--cached", "--binary", "--whitespace=nowarn", "-"], {
      cwd: repositoryRoot, env, input: patchBytes, encoding: null, windowsHide: true,
    });
    requireCondition(apply.status === 0, `git apply failed: ${String(apply.stderr)}`);
    const writtenTree = spawnSync("git", ["write-tree"], { cwd: repositoryRoot, env, encoding: "utf8", windowsHide: true });
    const candidateTree = gitText(["rev-parse", `${candidate}^{tree}`]).trim();
    requireCondition(writtenTree.status === 0 && writtenTree.stdout.trim() === candidateTree,
      "patch roundtrip tree mismatch");
    process.stdout.write(`${JSON.stringify({
      gate: "patch-roundtrip",
      base,
      candidate,
      candidateTree,
      reconstructedTree: writtenTree.stdout.trim(),
      patchBytes: patchBytes.byteLength,
      patchSha256: sha256(patchBytes),
    }, null, 2)}\n`);
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

function assertExactIdentities(base, candidate, failedCandidate) {
  requireCondition(base === FROZEN_BASE, "frozen base identity mismatch");
  requireCondition(failedCandidate === FAILED_CANDIDATE, "failed candidate identity mismatch");
  requireCondition(/^[0-9a-f]{40}$/.test(candidate || "") && candidate !== failedCandidate,
    "replacement candidate identity is invalid");
  requireCondition(gitText(["rev-parse", "HEAD"]).trim() === candidate, "candidate is not repository HEAD");
}

function changedPaths(base, candidate) {
  return gitText(["diff", "--name-only", base, candidate, "--"]).trim().split(/\r?\n/).filter(Boolean);
}

function gitBytes(args) {
  const result = spawnSync("git", args, {
    cwd: repositoryRoot, encoding: null, maxBuffer: 128 * 1024 * 1024, windowsHide: true,
  });
  requireCondition(result.status === 0, `git ${args.join(" ")} failed: ${String(result.stderr)}`);
  return result.stdout;
}

function gitText(args) {
  return gitBytes(args).toString("utf8");
}

async function fingerprintDirectory(root) {
  const absoluteRoot = path.resolve(root);
  const files = await listFiles(absoluteRoot);
  files.sort((left, right) => left.localeCompare(right, "en"));
  let totalBytes = 0;
  let manifest = "";
  for (const absolutePath of files) {
    const bytes = await readFile(absolutePath);
    const relativePath = path.relative(absoluteRoot, absolutePath).split(path.sep).join("/");
    totalBytes += bytes.byteLength;
    manifest += `${relativePath}\t${bytes.byteLength}\t${sha256(bytes)}\n`;
  }
  return { fileCount: files.length, totalBytes, manifestSha256: sha256(Buffer.from(manifest, "utf8")) };
}

async function listFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await listFiles(absolutePath));
    else if (entry.isFile() && (await stat(absolutePath)).size >= 0) result.push(absolutePath);
  }
  return result;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function samePath(left, right) {
  const first = path.resolve(left);
  const second = path.resolve(right);
  return process.platform === "win32" ? first.toLowerCase() === second.toLowerCase() : first === second;
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}
