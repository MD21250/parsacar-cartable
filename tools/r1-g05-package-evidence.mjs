import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const expectedBase = "28dcbe20a1970ed0dba656f2860866adf631a8b8";
const failedCandidate = "a70724def9f9ad9c83c10b220c5592c65fef7af3";
const [outputArgument, stagingArgument, baseArgument] = process.argv.slice(2);
if (!outputArgument || !path.isAbsolute(outputArgument)
  || !stagingArgument || !path.isAbsolute(stagingArgument)
  || baseArgument !== expectedBase) {
  process.stderr.write("usage: node tools/r1-g05-package-evidence.mjs <absolute-new-output-directory> <absolute-staging-directory> <base-sha>\n");
  process.exit(2);
}

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.resolve(outputArgument);
const stagingDirectory = path.resolve(stagingArgument);
const expectedBranch = "candidate/r1-g05-frontend-v2-replacement-v1";
if (pathInside(repositoryRoot, outputDirectory) || pathInside(repositoryRoot, stagingDirectory)
  || pathInside(stagingDirectory, outputDirectory) || pathInside(outputDirectory, stagingDirectory)) {
  throw new Error("staging and output must be separate external directories outside the repository");
}

const validationFiles = [
  "00-preflight.txt",
  "01-focused-frontend-tests.txt",
  "02-backend-v4-focused-tests.txt",
  "03-full-npm-test.txt",
  "04-build.txt",
  "05-syntax-check.txt",
  "06-static-checks.txt",
  "07-lint.txt",
  "08-git-diff-check.txt",
  "09-typescript-noemit.txt",
  "10-typescript-baseline-compare.txt",
  "11-topology-and-raw-object.txt",
  "12-protected-state-final.txt",
  "13-local-only-boundary.txt",
  "14-patch-roundtrip.txt",
];
const expectedValidationLabels = new Map([
  ["00-preflight.txt", "preflight"],
  ["01-focused-frontend-tests.txt", "focused-frontend-tests"],
  ["02-backend-v4-focused-tests.txt", "backend-v4-focused-tests"],
  ["03-full-npm-test.txt", "full-npm-test"],
  ["04-build.txt", "build"],
  ["05-syntax-check.txt", "syntax-check"],
  ["06-static-checks.txt", "static-checks"],
  ["07-lint.txt", "lint"],
  ["08-git-diff-check.txt", "git-diff-check"],
  ["09-typescript-noemit.txt", "typescript-noemit-diagnostic"],
  ["10-typescript-baseline-compare.txt", "typescript-v4-baseline-compare"],
  ["11-topology-and-raw-object.txt", "topology-and-raw-object"],
  ["12-protected-state-final.txt", "protected-state-final"],
  ["13-local-only-boundary.txt", "local-only-boundary"],
  ["14-patch-roundtrip.txt", "patch-roundtrip"],
]);

const artifactIdentities = [
  ["R1_PRODUCT_CONTRACT_V1_1_EXACT_FROZEN_BYTES.md", 71665, "85a1275b8c2c996643533018a1cbe282e035e3acd36358e2220f3f621f50308b"],
  ["H_CONTROL_DECISION_R1_PRODUCT_CONTRACT_V1_1.md", 7003, "b804d8dd06438eaa12798e8fe877fa6a799cac5ea41315b66e3adac80bdb7d9a"],
  ["R1_DASHBOARD_UX_SPEC_V1_2_EXACT_FROZEN_BYTES.md", 137316, "15c9bdbf5f39794f6d85bf4d1ded41d10e6ec2a08b1ff194a58b04ee2ccb9f0d"],
  ["H_CONTROL_DECISION_R1_DASHBOARD_UX_V1_2.md", 8360, "ee20d6a098cae3dcccfe945088dd25b08dbe2e485a1371fa12c4e94496485021"],
  ["H_CONTROL_DECISION_R1_CANDIDATE_AND_VERTICAL_SLICE_V1.md", 24419, "afec761651d063fbd0c90cffcc292116a191526642c95526be9c1ba93ef87222"],
  ["H_CONTROL_DECISION_R1_G05_BACKEND_API_CANDIDATE_V3.md", 18973, "ea4d99debe3ab7fb43ef6e00851ebbf085779f944953077a3dd9e5885cd2caba"],
  ["H_CONTROL_DECISION_R1_G05_FRONTEND_CANDIDATE_V1.md", 36439, "b37fa0acd03ef4f614bdb3667996ce8f15a6398929569bb98ef42a9e5ccfb41d"],
  ["H_CONTROL_DECISION_R1_G05_REMEDIATION_ROUTE_V1.md", 26161, "55e5bcd2679178db03a0eb57f4aa97a51a83f605079c2e330a0e462e4dd31fd5"],
  ["H_CONTROL_DECISION_R1_G05_BACKEND_SEAM_V4.md", 26393, "2ec2b72c7d9423ae85ac3bcfaa1805501072b33e747dab7668a7914070b548f4"],
  ["H_CONTROL_DECISION_R1_G05_FRONTEND_V2_REPLACEMENT_ROUTE_001.md", 8317, "e08ffb954fe290f8c911e2db028e901bada14bf80536185eaac0451a7503dcc9"],
];
const allowedChangedPaths = new Set([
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
]);

const candidate = gitText(["rev-parse", "HEAD"]).trim();
const parent = gitText(["rev-parse", "HEAD^"]).trim();
const candidateParents = gitText(["rev-list", "--parents", "-n", "1", candidate])
  .trim().split(/\s+/).slice(1);
const branch = gitText(["branch", "--show-current"]).trim();
const commitCount = gitText(["rev-list", "--count", `${baseArgument}..${candidate}`]).trim();
const candidateCommittedAt = Date.parse(gitText(["show", "-s", "--format=%cI", candidate]).trim());
const status = gitText(["status", "--porcelain=v1", "--untracked-files=all"]);
const failedCandidateAncestry = spawnSync("git", ["merge-base", "--is-ancestor", failedCandidate, candidate], {
  cwd: repositoryRoot, encoding: "utf8", windowsHide: true,
});
if (parent !== baseArgument || candidateParents.length !== 1 || candidateParents[0] !== baseArgument
  || branch !== expectedBranch || commitCount !== "1"
  || !Number.isFinite(candidateCommittedAt) || status !== "" || failedCandidateAncestry.status !== 1) {
  throw new Error(`unsafe evidence state: parent=${parent} branch=${branch} count=${commitCount} clean=${status === ""}`);
}
const changedPathList = gitText(["diff", "--name-only", baseArgument, candidate, "--"])
  .trim().split(/\r?\n/).filter(Boolean);
const forbiddenChangedPaths = changedPathList.filter((entry) => !allowedChangedPaths.has(entry));
const missingChangedPaths = [...allowedChangedPaths].filter((entry) => !changedPathList.includes(entry));
if (forbiddenChangedPaths.length || missingChangedPaths.length || changedPathList.length !== allowedChangedPaths.size) {
  throw new Error(`changed path set mismatch: forbidden=${forbiddenChangedPaths.join(",")} missing=${missingChangedPaths.join(",")}`);
}
const browserSummarySource = path.join(stagingDirectory, "browser-evidence", "computed", "browser-summary.json");
const browserSummarySourceBytes = await readFile(browserSummarySource);
const browserSummary = JSON.parse(browserSummarySourceBytes.toString("utf8"));
const expectedBrowserRunKeys = [
  "management-1440x900",
  "finance-1280x720",
  "finance-768x1024",
  "finance-360x800",
  "operations-412x915",
  "forbidden-1280x720",
];
const observedBrowserRunKeys = Array.isArray(browserSummary.runs)
  ? browserSummary.runs.map((run) => run.runKey)
  : [];
if (browserSummary.schemaVersion !== "r1-g05-computed-browser-summary-v2"
  || browserSummary.candidateSha !== candidate || browserSummary.ok !== true
  || browserSummary.expectedRunCount !== 6 || browserSummary.observedRunCount !== 6
  || !Array.isArray(browserSummary.issues) || browserSummary.issues.length !== 0
  || !Array.isArray(browserSummary.runs) || browserSummary.runs.length !== 6
  || JSON.stringify(observedBrowserRunKeys) !== JSON.stringify(expectedBrowserRunKeys)
  || browserSummary.runs.some((run) => run.ok !== true
    || run.capture?.relativePath !== `captures/${run.runKey}.png`)) {
  throw new Error("browser summary is absent, mismatched, incomplete, or failed");
}

const recalculationRoot = await mkdtemp(path.join(tmpdir(), "r1-g05-package-recalculation-"));
try {
  const recalculatedSummaryPath = path.join(recalculationRoot, "browser-summary.json");
  const recalculation = spawnSync(process.execPath, [
    path.join(repositoryRoot, "tools", "r1-g05-frontend-evidence.mjs"),
    "summarize",
    path.join(stagingDirectory, "browser-evidence"),
    recalculatedSummaryPath,
    candidate,
  ], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (recalculation.status !== 0) {
    throw new Error(`browser evidence recalculation failed: ${recalculation.stderr || recalculation.stdout}`);
  }
  const recalculatedJson = await readFile(recalculatedSummaryPath);
  const sourceTsv = await readFile(browserSummarySource.replace(/\.json$/i, ".tsv"));
  const recalculatedTsv = await readFile(recalculatedSummaryPath.replace(/\.json$/i, ".tsv"));
  if (!browserSummarySourceBytes.equals(recalculatedJson) || !sourceTsv.equals(recalculatedTsv)) {
    throw new Error("packaged browser summary does not exactly match fresh committed-tool recalculation");
  }
} finally {
  await rm(recalculationRoot, { recursive: true, force: true });
}

const verifier = "tools/r1-g05-validation-receipt.mjs";
const expectedValidationCommands = new Map([
  ["00-preflight.txt", ["node", verifier, "verify", "preflight", expectedBase, candidate, failedCandidate]],
  ["01-focused-frontend-tests.txt", ["node", "--test", "tests/r1-g05-frontend.test.mjs"]],
  ["02-backend-v4-focused-tests.txt", ["npm", "run", "test:r1-g05-backend-seam-v4"]],
  ["03-full-npm-test.txt", ["npm", "test"]],
  ["04-build.txt", ["npm", "run", "build"]],
  ["05-syntax-check.txt", ["npm", "run", "check:syntax"]],
  ["06-static-checks.txt", ["node", "tools/check-release18-static.mjs"]],
  ["07-lint.txt", ["npm", "run", "lint"]],
  ["08-git-diff-check.txt", ["git", "diff", "--check", expectedBase, candidate, "--"]],
  ["09-typescript-noemit.txt", ["node", verifier, "verify", "typescript-noemit", repositoryRoot, candidate]],
  ["10-typescript-baseline-compare.txt", ["node", verifier, "verify", "typescript-baseline",
    path.join(stagingDirectory, "typescript-baseline-v4"), repositoryRoot, expectedBase, candidate]],
  ["11-topology-and-raw-object.txt", ["node", verifier, "verify", "topology", expectedBase, candidate, failedCandidate]],
  ["12-protected-state-final.txt", ["node", verifier, "verify", "protected-state",
    "C:\\Projects\\parsacar-cartable-r1-g05-frontend-v2", "461", "6719969", "75f083ad253525e2a5ad2ddd134ba4eda76aa18e422b6259167bf2142386a18c",
    "C:\\Projects\\parsacar-r1-g05-local-evidence\\frontend-v2-precommit-visual-28dc", "8", "571343", "07c2c5e906de2e18ab4017dad299695a7059b8c43c4f3c5d8e1f7e69d458a01a",
    "C:\\Projects\\parsacar-r1-g05-local-evidence\\frontend-v2-staging-a70724def9f9ad9c83c10b220c5592c65fef7af3", "30", "786025", "ef23c4dfee84271ad2b8c3e1f0e52e1d73cd6429f44353083d7c6ffb46b320b3"]],
  ["13-local-only-boundary.txt", ["node", verifier, "verify", "local-only-boundary", expectedBase, candidate]],
  ["14-patch-roundtrip.txt", ["node", verifier, "verify", "patch-roundtrip", expectedBase, candidate]],
]);

const validationRows = [];
const validationOutcomes = [];
for (const fileName of validationFiles) {
  const receipt = await readFile(path.join(stagingDirectory, "validation-receipts", fileName), "utf8");
  const exitCodes = [...receipt.matchAll(/^exitCode=(\d+)$/gm)];
  const exitCode = exitCodes.at(-1)?.[1] ?? "UNKNOWN";
  const startedAt = Date.parse(receiptField(receipt, "startedAt"));
  const finishedAt = Date.parse(receiptField(receipt, "finishedAt"));
  const receiptCwd = receiptField(receipt, "cwd");
  const normalizedReceiptCwd = path.isAbsolute(receiptCwd || "") ? path.resolve(receiptCwd) : "";
  const cwdMatches = normalizedReceiptCwd !== "" && (process.platform === "win32"
    ? normalizedReceiptCwd.toLowerCase() === repositoryRoot.toLowerCase()
    : normalizedReceiptCwd === repositoryRoot);
  let command;
  try {
    command = JSON.parse(receiptField(receipt, "command"));
  } catch {
    command = null;
  }
  const classification = fileName.startsWith("09-") ? "unchanged-baseline-diagnostic"
    : fileName.startsWith("10-") ? "baseline-reconciliation"
      : "candidate-gate-or-identity";
  validationRows.push(`${fileName}\t${exitCode}\t${classification}`);
  const expectedExitCode = fileName.startsWith("09-") ? "1" : "0";
  const identityOk = receipt.startsWith("R1_G05_VALIDATION_RECEIPT_V2\n")
    && receiptField(receipt, "label") === expectedValidationLabels.get(fileName)
    && receiptField(receipt, "candidateHead") === candidate
    && receiptField(receipt, "branch") === expectedBranch
    && cwdMatches
    && JSON.stringify(command) === JSON.stringify(expectedValidationCommands.get(fileName))
    && Number.isFinite(startedAt) && Number.isFinite(finishedAt)
    && startedAt >= candidateCommittedAt && finishedAt >= startedAt;
  validationOutcomes.push({
    fileName, exitCode, expectedExitCode, identityOk,
    ok: exitCode === expectedExitCode && identityOk,
  });
}
const failedValidationReceipts = validationOutcomes.filter((entry) => !entry.ok);
if (failedValidationReceipts.length) {
  throw new Error(`validation receipt mismatch: ${JSON.stringify(failedValidationReceipts)}`);
}

await mkdir(outputDirectory, { recursive: false });
await mkdir(path.join(outputDirectory, "git"));
await mkdir(path.join(outputDirectory, "summary"));
await mkdir(path.join(outputDirectory, "validation-receipts"));

for (const fileName of validationFiles) {
  await copyFile(
    path.join(stagingDirectory, "validation-receipts", fileName),
    path.join(outputDirectory, "validation-receipts", fileName),
  );
}
await cp(path.join(stagingDirectory, "browser-evidence"), path.join(outputDirectory, "browser-evidence"), {
  recursive: true,
  force: false,
  errorOnExist: true,
});

await writeFile(path.join(outputDirectory, "git", "base-to-candidate.binary.patch"),
  gitBytes(["diff", "--binary", "--full-index", baseArgument, candidate, "--"]));
await writeFile(path.join(outputDirectory, "git", "candidate-commit.raw"),
  gitBytes(["cat-file", "commit", candidate]));
await writeFile(path.join(outputDirectory, "git", "candidate-tree.nul"),
  gitBytes(["ls-tree", "-rz", "--full-tree", candidate]));

const changedPaths = gitText(["diff", "--name-status", "--find-renames", baseArgument, candidate, "--"]);
await writeFile(path.join(outputDirectory, "summary", "changed-paths.tsv"), changedPaths, "utf8");
await copyFile(
  path.join(repositoryRoot, "docs", "r1-g05-frontend-traceability-map.md"),
  path.join(outputDirectory, "summary", "r1-g05-frontend-traceability-map.md"),
);
const v4ContractBytes = gitBytes(["show", `${baseArgument}:docs/r1-g05-backend-api-local-candidate.md`]);
const candidateContractBytes = gitBytes(["show", `${candidate}:docs/r1-g05-backend-api-local-candidate.md`]);
if (!v4ContractBytes.equals(candidateContractBytes)) throw new Error("V4 API contract changed in frontend candidate");
await writeFile(path.join(outputDirectory, "summary", "r1-g05-backend-api-local-candidate.md"), v4ContractBytes);

const artifactReceipt = [
  "file\trequired_bytes\trequired_sha256",
  ...artifactIdentities.map(([file, bytes, sha256]) => `${file}\t${bytes}\t${sha256}`),
  "",
].join("\n");
await writeFile(path.join(outputDirectory, "summary", "authoritative-artifact-identities.tsv"), artifactReceipt, "utf8");

const verification = [
  "R1_G05_FRONTEND_COMMIT_VERIFICATION_V1",
  `candidate=${candidate}`,
  `parent=${parent}`,
  `parentCount=${candidateParents.length}`,
  `expectedParent=${baseArgument}`,
  `branch=${branch}`,
  `commitCountFromBase=${commitCount}`,
  `worktreeClean=${status === ""}`,
  `worktree=${repositoryRoot}`,
  "remoteMutation=NONE (no fetch, pull, push, remote ref update, GitHub action, merge, deploy, staging, or Production command was executed)",
  "",
].join("\n");
await writeFile(path.join(outputDirectory, "git", "commit-verification.txt"), verification, "utf8");

await writeFile(path.join(outputDirectory, "summary", "validation-summary.tsv"),
  `receipt\texit_code\tclassification\n${validationRows.join("\n")}\n`, "utf8");

const tree = gitText(["rev-parse", `${candidate}^{tree}`]).trim();
const blockerRows = [
  ["G05-FE-CONTENT-001", "V4 per-action enabled/precondition gating and positive/negative focused tests"],
  ["G05-FE-CONTENT-002", "partial disclosure suppression and monotonic stage tests"],
  ["G05-FE-CONTENT-003", "authoritative decision metadata render/validation tests"],
  ["G05-FE-CONTENT-004", "same-snapshot allocation candidate and exact request-body test"],
  ["G05-FE-CONTENT-005", "exact three-kind/source/revision continuity tests"],
  ["G05-FE-TRACE-001", "26/28/54 exhaustive map and standalone exclusion tests"],
  ["G05-FE-EVIDENCE-001", "raw browser receipts, capture hashes, and computed browser summary"],
  ["G05-FE-SUMMARIZER-ORDER-001", "EXPECTED_BROWSER_RUNS initialized before top-level dispatch"],
  ["G05-FE-SUMMARIZER-SMOKE-001", "focused test executes the committed summarizer through normal six-run calculation"],
];
const gateRows = [
  ["FE-V2-R01", "git/commit-verification.txt; validation 11 and 14"],
  ["FE-V2-R02", "direct-parent/count/non-ancestry checks in validation 11"],
  ["FE-V2-R03", "failed worktree and evidence manifest comparison in validation 12"],
  ["FE-V2-R04", "exact 14-path equality in changed paths and package preflight"],
  ["FE-V2-R05", "initializer ordering in committed evidence tool"],
  ["FE-V2-R06", "executing summarizer smoke in focused frontend receipt"],
  ["FE-V2-R07", "CONTENT-001..005 and TRACE-001 focused frontend receipt"],
  ["FE-V2-R08", "Backend V4 focused receipt"],
  ["FE-V2-R09", "full repository validation receipts 03..10 and 14"],
  ["FE-V2-R10", "fresh browser-evidence/receipts and captures"],
  ["FE-V2-R11", "browser-evidence/computed/browser-summary.json"],
  ["FE-V2-R12", "candidate-bound validation and browser identities plus manifest"],
  ["FE-V2-R13", "clean-worktree checks in validation 11 and commit verification"],
  ["FE-V2-R14", "validation 13 and commit verification"],
];
const handoff = `# Parsacar R1 G05 Frontend V2 replacement local candidate — H handoff

- Base Backend Seam V4: \`${baseArgument}\`.
- Candidate: \`${candidate}\`; tree \`${tree}\`; direct parent \`${parent}\`; branch \`${branch}\`; exactly one additive commit; clean worktree.
- Changed paths: ${changedPathList.length}, all inside the frozen allowlist; see \`summary/changed-paths.tsv\`.
- Scope: exactly 26 included and 28 excluded Dashboard component IDs, 54 total.
- Backend contract: exact V4 bytes are preserved at \`summary/r1-g05-backend-api-local-candidate.md\`.
- Browser evidence: ${browserSummary.observedRunCount} raw candidate-bound runs were accepted by the fail-closed calculator; raw receipts, dimensions, console/page/rejection arrays, captures and hashes are under \`browser-evidence/\`.
- Validation: every gating receipt has its required exit code; TypeScript no-emit remains the separately reconciled unchanged two-error baseline.
- Boundaries: no network, fetch, pull, push, remote ref/GitHub/Cloudflare/Staging/Deploy/Production/real-data action, dependency/lockfile/package-version source change, Backend/migration change, or protected-worktree mutation.
- Manifest: \`EVIDENCE-MANIFEST.tsv\` covers every other package member and excludes only itself.

## Frozen blocker closure evidence

| Blocker | Evidence |
|---|---|
${blockerRows.map(([id, evidence]) => `| \`${id}\` | ${evidence} |`).join("\n")}

## Acceptance gate matrix

| Gate | Evidence |
|---|---|
${gateRows.map(([id, evidence]) => `| \`${id}\` | ${evidence} |`).join("\n")}

This is a local Frontend V2 replacement candidate for H review only. It is not frozen, merged, deployed, Production-tested, or accepted.
`;
await writeFile(path.join(outputDirectory, "HANDOFF.md"), handoff, "utf8");

const packageFiles = await listFiles(outputDirectory);
const manifestRows = [];
let payloadBytes = 0;
for (const absolutePath of packageFiles) {
  const relativePath = path.relative(outputDirectory, absolutePath).split(path.sep).join("/");
  if (relativePath === "EVIDENCE-MANIFEST.tsv") continue;
  const bytes = await readFile(absolutePath);
  payloadBytes += bytes.byteLength;
  manifestRows.push(`${relativePath}\t${bytes.byteLength}\t${sha256(bytes)}\t${claimFor(relativePath)}`);
}
manifestRows.sort((left, right) => left.localeCompare(right, "en"));
const manifest = `relative_path\tbytes\tsha256\tclaim\n${manifestRows.join("\n")}\n`;
const manifestPath = path.join(outputDirectory, "EVIDENCE-MANIFEST.tsv");
await writeFile(manifestPath, manifest, "utf8");
const manifestBytes = Buffer.from(manifest);
const finalStatus = gitText(["status", "--porcelain=v1", "--untracked-files=all"]);
if (finalStatus !== "") throw new Error(`worktree changed during evidence packaging: ${finalStatus}`);

process.stdout.write(`${JSON.stringify({
  outputDirectory,
  candidate,
  parent,
  branch,
  manifestFiles: manifestRows.length,
  payloadBytes,
  manifestBytes: manifestBytes.byteLength,
  manifestSha256: sha256(manifestBytes),
}, null, 2)}\n`);

function gitBytes(args) {
  const result = spawnSync("git", args, { cwd: repositoryRoot, encoding: null, maxBuffer: 128 * 1024 * 1024, windowsHide: true });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  return result.stdout;
}

function gitText(args) {
  return gitBytes(args).toString("utf8");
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

function receiptField(receipt, name) {
  return receipt.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1]?.trim() || "";
}

function pathInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function claimFor(relativePath) {
  if (relativePath === "HANDOFF.md") return "concise H handoff and boundary statement";
  if (relativePath.startsWith("git/")) return "binary-safe Git identity or topology evidence";
  if (relativePath.startsWith("validation-receipts/")) return "unedited command output and exit-code receipt";
  if (relativePath.startsWith("browser-evidence/receipts/")) return "raw candidate-bound browser execution receipt";
  if (relativePath.startsWith("browser-evidence/captures/")) return "browser-native capture bound by raw receipt hash";
  if (relativePath.startsWith("browser-evidence/computed/")) return "fail-closed summary calculated from raw browser receipts";
  if (relativePath.startsWith("browser-evidence/fixtures/")) return "candidate-bound local synthetic fixture source";
  if (relativePath.includes("traceability-map")) return "26-included and 28-excluded frozen component traceability";
  if (relativePath.includes("backend-api-local-candidate")) return "exact frozen Backend Seam V4 contract bytes";
  return "preflight, validation, boundary, or changed-path summary";
}
