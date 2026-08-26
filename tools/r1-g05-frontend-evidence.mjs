import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { R1_G05_ROLES, renderApp, renderForbidden } from "../public/r1-g05-view-model.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const FIXTURE_STATE_REVISION = `sha256:${"1".repeat(64)}`;
const FIXTURE_SNAPSHOT_ID = `r1-g05-snapshot-${"2".repeat(64)}`;
const FIXTURE_AUTHORIZATION_REF = `r1-g05-authz-${"3".repeat(64)}`;
const EXPECTED_BROWSER_RUNS = Object.freeze({
  "management-1440x900": { width: 1440, height: 900, role: "ROLE-MANAGEMENT", fixture: "synthetic-management-ready.html" },
  "finance-1280x720": { width: 1280, height: 720, role: "ROLE-FINANCE", fixture: "synthetic-finance-actions.html" },
  "finance-768x1024": { width: 768, height: 1024, role: "ROLE-FINANCE", fixture: "synthetic-finance-actions.html" },
  "finance-360x800": { width: 360, height: 800, role: "ROLE-FINANCE", fixture: "synthetic-finance-actions.html" },
  "operations-412x915": { width: 412, height: 915, role: "ROLE-OPERATIONS", fixture: "synthetic-operations-correction.html" },
  "forbidden-1280x720": { width: 1280, height: 720, role: "FORBIDDEN", fixture: "synthetic-forbidden-neutral.html" },
});
const [mode, firstArgument, secondArgument, thirdArgument] = process.argv.slice(2);
if (mode === "fixtures" && path.isAbsolute(firstArgument || "") && /^[0-9a-f]{40}$/.test(secondArgument || "")) {
  assertCandidate(secondArgument);
  await generate(path.resolve(firstArgument), secondArgument);
} else if (mode === "summarize" && path.isAbsolute(firstArgument || "")
  && path.isAbsolute(secondArgument || "") && /^[0-9a-f]{40}$/.test(thirdArgument || "")) {
  assertCandidate(thirdArgument);
  await summarizeBrowserRuns(path.resolve(firstArgument), path.resolve(secondArgument), thirdArgument);
} else {
  process.stderr.write("usage:\n"
    + "  node tools/r1-g05-frontend-evidence.mjs fixtures <absolute-output-directory> <candidate-sha>\n"
    + "  node tools/r1-g05-frontend-evidence.mjs summarize <absolute-browser-root> <absolute-summary-json> <candidate-sha>\n");
  process.exitCode = 2;
}

async function generate(outputDirectory, candidateSha) {
  await mkdir(outputDirectory, { recursive: true });
  const css = await readFile(path.join(repositoryRoot, "public", "r1-g05-v20.css"), "utf8");
  const logo = await readFile(path.join(repositoryRoot, "public", "parsacar-logo.jpg"));
  const fixtures = [
    ["management-ready", "مدیریت — Gate آماده", renderApp(model(R1_G05_ROLES.MANAGEMENT))],
    ["management-closed", "مدیریت — رسید تغییرناپذیر", renderApp(model(R1_G05_ROLES.MANAGEMENT, {
      receipt: {
        id: "receipt-synthetic-g05",
        closedOn: "2026-08-24",
        createdAt: "2026-08-24T05:15:00.000Z",
        financialSnapshotHash: "b".repeat(64),
      },
    }))],
    ["finance-actions", "مالی — تعهد، PB-01 و تخصیص", renderApp(model(R1_G05_ROLES.FINANCE))],
    ["operations-correction", "عملیات — اصلاح غیرمخرب", renderApp(model(R1_G05_ROLES.OPERATIONS))],
    ["forbidden-neutral", "منع دسترسی — بدون افشای هدف", renderForbidden()],
  ];
  await writeFile(path.join(outputDirectory, "parsacar-logo.jpg"), logo);
  const records = [{
    file: "parsacar-logo.jpg",
    bytes: logo.byteLength,
    sha256: createHash("sha256").update(logo).digest("hex"),
    claim: "repository visual asset copied only for synthetic local renderer evidence",
  }];
  for (const [slug, title, body] of fixtures) {
    const html = evidenceDocument(title, body, css, candidateSha, slug);
    const fileName = `synthetic-${slug}.html`;
    const destination = path.join(outputDirectory, fileName);
    await writeFile(destination, html, "utf8");
    records.push({
      file: fileName,
      bytes: Buffer.byteLength(html),
      sha256: createHash("sha256").update(html).digest("hex"),
      claim: "synthetic local renderer evidence only; not live API, D1, R2, Runtime, Staging, or Production evidence",
    });
  }
  const index = `${JSON.stringify({
    schemaVersion: "r1-g05-candidate-bound-fixtures-v2",
    candidateSha,
    generatedBy: "tools/r1-g05-frontend-evidence.mjs",
    records,
  }, null, 2)}\n`;
  await writeFile(path.join(outputDirectory, "fixture-index.json"), index, "utf8");
  process.stdout.write(`${JSON.stringify({ outputDirectory, files: records }, null, 2)}\n`);
}

function evidenceDocument(title, body, css, candidateSha, slug) {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <meta name="r1-g05-candidate-sha" content="${candidateSha}">
  <meta name="r1-g05-fixture" content="${escapeHtml(slug)}">
  <title>${escapeHtml(title)} | شاهد مصنوعی محلی R1 G05</title>
  <style>${css}
  .r1g05-evidence-banner { position: sticky; z-index: 50; inset-block-start: 0; padding: 10px 18px; border-block-end: 2px solid #7a4b00; color: #382300; background: #fff1a8; font-weight: 800; text-align: center; }
  </style>
</head>
<body>
  <div class="r1g05-evidence-banner" role="note" data-candidate-sha="${candidateSha}">شاهد مصنوعی رندر محلی از candidate ${candidateSha.slice(0, 12)} — نه API زنده، نه D1/R2، نه Runtime/Staging/Production</div>
  <div id="r1-g05-app">${body}</div>
</body>
</html>
`;
}

function model(role, overrides = {}) {
  const currentEvent = event();
  return {
    phase: "ready",
    role,
    subjectId: "subject-synthetic-g05",
    membershipId: "membership-synthetic-g05",
    organizationId: "organization-synthetic-g05",
    cycleId: "cycle-synthetic-g05",
    operational: {
      schemaVersion: "r1-g05-operational-summary-v1",
      summary: {
        ownershipCycleId: "cycle-synthetic-g05",
        vehicleId: "vehicle-synthetic-g05",
        vehicleName: "خودروی کاملاً مصنوعی G05",
        cycleStatus: "OPEN",
        currentEvent: {
          id: currentEvent.id,
          revision: currentEvent.revision,
          title: currentEvent.title,
          status: currentEvent.status,
          task: { id: 81001, status: "باز" },
        },
      },
    },
    event: currentEvent,
    spine: role === R1_G05_ROLES.OPERATIONS ? null : spine({ allocationReady: role === R1_G05_ROLES.FINANCE }),
    receipt: null,
    attachment: null,
    attachmentPreview: null,
    attachmentIntegrity: null,
    recentFinance: null,
    transportReceivedAt: "2026-08-24T05:00:00.000Z",
    stale: false,
    notice: { kind: "info", text: "این داده‌ها صرفاً fixture مصنوعی برای کنترل رندر محلی هستند." },
    errorCode: null,
    retryAction: null,
    ...overrides,
  };
}

function event() {
  return {
    id: "event-synthetic-direct-part",
    revision: 2,
    eventType: "direct_installed_part",
    attachmentAuthorizationClass: "financial",
    title: "نصب قطعه مصنوعی روی خودروی آزمایشی",
    description: "شرح ساختگی برای کنترل چیدمان و حالت اصلاح؛ فاقد هرگونه داده واقعی.",
    status: "DONE",
    correctionReason: "اصلاح مصنوعی عنوان پس از بازبینی",
    vehicleId: "vehicle-synthetic-g05",
    ownershipCycleId: "cycle-synthetic-g05",
    businessOccurredOn: "2026-08-23",
    recordedAt: "2026-08-23T08:00:00.000Z",
    recorderSubjectId: "subject-recorder-synthetic",
    performerSubjectId: "subject-performer-synthetic",
    revisionActorSubjectId: "subject-operator-synthetic",
    revisionRecordedAt: "2026-08-23T09:00:00.000Z",
    task: { id: 81001, title: "کار مصنوعی", status: "باز", assigneeSubjectId: "subject-performer-synthetic", assignee: "کاربر مصنوعی" },
    projections: ["ownership_cycle", "vehicle_dossier", "yearbook"].map((kind) => ({
      kind,
      sourceRevision: 2,
      payloadHash: createHash("sha256").update(`synthetic:${kind}:2`).digest("hex"),
    })),
  };
}

function decisionPrecondition(kind) {
  return {
    readContractVersion: "r1-g05-financial-spine-read-v4",
    snapshotId: FIXTURE_SNAPSHOT_ID,
    stateRevision: FIXTURE_STATE_REVISION,
    authorizationDecisionRef: FIXTURE_AUTHORIZATION_REF,
    ownershipCycleId: "cycle-synthetic-g05",
    vehicleId: "vehicle-synthetic-g05",
    actionRef: `r1-g05-action-${kind}`,
  };
}

function action(kind, enabled, blockers, extra = {}) {
  return {
    actionRef: `r1-g05-action-${kind}`,
    enabled,
    blockers,
    precondition: decisionPrecondition(kind),
    ...extra,
  };
}

function spine({ allocationReady = false } = {}) {
  const rows = [
    trace("acquisition_cost", 1_000_000_000, "outflow"),
    trace("direct_installed_part_cost", 20_000_000, "outflow", {
      evidenceAttachmentId: "attachment-synthetic-direct",
      evidenceContentSha256: "a".repeat(64),
      inventoryMovementId: 9101,
      inventoryItemId: 41,
      inventoryItemName: "قطعه مصنوعی",
      inventoryMovementType: "مصرف در خودرو",
      inventoryQuantityEffect: -1,
    }),
    trace("sale_revenue", 1_300_000_000, "inflow"),
  ];
  if (allocationReady) {
    Object.assign(rows[0], {
      allocatedAmountRial: 900_000_000,
      outstandingAmountRial: 100_000_000,
      allocationAmountRial: 900_000_000,
      bankFactResidualRial: 100_000_000,
      bankReconciliationState: "partial",
      partyBalanceRial: 100_000_000,
    });
  }
  const businessBlockers = allocationReady ? ["UNRESOLVED_MATERIAL_FINANCE"] : [];
  const allocationCandidate = {
    bankFactId: rows[0].bankFactId,
    bankFactResidualRial: 100_000_000,
    obligationId: rows[0].obligationId,
    obligationResidualRial: 100_000_000,
    maxAllocationRial: 100_000_000,
    direction: "outflow",
    economicRole: "acquisition_cost",
    snapshotId: FIXTURE_SNAPSHOT_ID,
    stateRevision: FIXTURE_STATE_REVISION,
    candidateRef: `r1-g05-allocation-candidate-${"4".repeat(64)}`,
  };
  return {
    schemaVersion: "r1-g05-financial-spine-v2",
    readContractVersion: "r1-g05-financial-spine-read-v4",
    ownershipCycleId: "cycle-synthetic-g05",
    vehicleId: "vehicle-synthetic-g05",
    completeness: "COMPLETE",
    decisionContext: {
      asOf: "2026-08-24T04:59:59.000Z",
      readContractVersion: "r1-g05-financial-spine-read-v4",
      databaseSchemaVersion: "0036-r1-g05-closeout-spine",
      stateRevision: FIXTURE_STATE_REVISION,
      snapshotId: FIXTURE_SNAPSHOT_ID,
      object: { kind: "ownership_cycle", vehicleId: "vehicle-synthetic-g05", ownershipCycleId: "cycle-synthetic-g05" },
      authorization: { scopeKind: "ownership_cycle", decisionRef: FIXTURE_AUTHORIZATION_REF },
      readIntegrity: { status: "COMPLETE", issues: [] },
      businessReadiness: { status: businessBlockers.length ? "BLOCKED" : "READY", blockers: businessBlockers, legacyGateState: businessBlockers.length ? "BLOCKED" : "READY" },
      closeoutReadiness: { status: businessBlockers.length ? "BLOCKED" : "READY", blockers: businessBlockers },
    },
    totals: {
      effectiveSaleRevenueRial: 1_300_000_000,
      acquisitionCostRial: 1_000_000_000,
      directCostRial: 20_000_000,
      vehicleProfitRial: 280_000_000,
      unresolvedMaterialCount: allocationReady ? 1 : 0,
      evidenceGapCount: 0,
      inventoryEffectGapCount: 0,
      inventoryEffectCount: 1,
      partyBalanceResidualRial: allocationReady ? 100_000_000 : 0,
      pendingAttachmentCount: 0,
      untracedFinanceCount: 0,
      bankFactResidualRial: allocationReady ? 100_000_000 : 0,
    },
    trace: rows,
    actionContext: {
      obligationCreate: action("obligationCreate", true, [], {
        canonical: {
          obligationTypes: [
            { id: "vehicle_acquisition", economicRole: "acquisition_cost", direction: "payable", requiresFinancialEvidence: false, requiresInventoryMovement: false },
            { id: "direct_installed_part", economicRole: "direct_installed_part_cost", direction: "payable", requiresFinancialEvidence: true, requiresInventoryMovement: true },
            { id: "vehicle_sale", economicRole: "sale_revenue", direction: "receivable", requiresFinancialEvidence: false, requiresInventoryMovement: false },
          ],
          eventCandidates: [{ id: "event-synthetic-acquisition-cost", revision: 2, eventType: "vehicle_acquisition", attachmentAuthorizationClass: "financial", status: "OPEN" }],
          partyCandidates: [{ id: "party-synthetic-acquisition-cost", displayName: "طرف مصنوعی" }],
          evidenceCandidates: [{ id: "attachment-synthetic-direct", eventId: "event-synthetic-direct-part", contentSha256: "a".repeat(64), authorizationClass: "financial", availabilityState: "available" }],
          inventoryMovementCandidates: [{ id: 9101, itemId: 41, movementType: "consume", quantity: -1, usedByDirectCost: false }],
        },
      }),
      syntheticPb01BankFactCreate: action("syntheticPb01BankFactCreate", true, [], {
        canonical: {
          account: { id: "account-pb01", currency: "IRR", accountKind: "synthetic", privacyClass: "manager_private", effectiveState: "active", sourceKind: "SYNTHETIC_PB01" },
          directions: ["inflow", "outflow"],
          sourceKind: "SYNTHETIC_PB01",
        },
      }),
      allocationCreate: action("allocationCreate", allocationReady,
        allocationReady ? [] : ["NO_SAME_SNAPSHOT_ALLOCATION_PAIR"],
        { candidates: allocationReady ? [allocationCandidate] : [] }),
      closeout: action("closeout", !allocationReady, businessBlockers),
    },
  };
}

function trace(economicRole, amount, direction, overrides = {}) {
  const suffix = economicRole.replaceAll("_", "-");
  return {
    vehicleId: "vehicle-synthetic-g05",
    ownershipCycleId: "cycle-synthetic-g05",
    eventId: `event-synthetic-${suffix}`,
    obligationId: `obligation-synthetic-${suffix}`,
    evidenceAttachmentId: null,
    evidenceContentSha256: null,
    economicRole,
    economicSourceIdentity: `r1-g05:synthetic:${economicRole}`,
    direction: economicRole === "sale_revenue" ? "receivable" : "payable",
    effectiveAmountRial: amount,
    allocatedAmountRial: amount,
    outstandingAmountRial: 0,
    settlementState: "settled",
    allocationId: `allocation-synthetic-${suffix}`,
    partyId: `party-synthetic-${suffix}`,
    canonicalPartyRole: economicRole === "sale_revenue" ? "customer" : "supplier",
    contextualPartyRole: economicRole === "sale_revenue" ? "debtor" : "creditor",
    partyBalanceRial: 0,
    inventoryMovementId: null,
    inventoryItemId: null,
    inventoryItemName: null,
    inventoryMovementType: null,
    inventoryQuantityEffect: null,
    bankFactId: `bank-fact-synthetic-${suffix}`,
    allocationAmountRial: amount,
    bankFactAmountRial: amount,
    bankFactResidualRial: 0,
    bankReconciliationState: "reconciled",
    bankDirection: direction,
    ...overrides,
  };
}

async function summarizeBrowserRuns(browserRoot, summaryPath, candidateSha) {
  const candidateCommittedAt = candidateCommitTimestamp(candidateSha);
  const fixtureDirectory = path.join(browserRoot, "fixtures");
  const receiptDirectory = path.join(browserRoot, "receipts");
  const fixtureIndex = JSON.parse(await readFile(path.join(fixtureDirectory, "fixture-index.json"), "utf8"));
  const globalIssues = [];
  if (fixtureIndex.schemaVersion !== "r1-g05-candidate-bound-fixtures-v2"
    || fixtureIndex.candidateSha !== candidateSha || !Array.isArray(fixtureIndex.records)) {
    globalIssues.push("FIXTURE_INDEX_IDENTITY_MISMATCH");
  }
  const fixtures = new Map();
  for (const record of fixtureIndex.records || []) {
    const safePath = resolveInside(fixtureDirectory, record.file);
    const bytes = await readFile(safePath);
    const digest = sha256(bytes);
    if (bytes.byteLength !== record.bytes || digest !== record.sha256) {
      globalIssues.push(`FIXTURE_HASH_MISMATCH:${record.file}`);
    }
    fixtures.set(record.file, { ...record, digest });
  }

  const receiptNames = (await readdir(receiptDirectory)).filter((name) => name.endsWith(".browser.json")).sort();
  const expectedNames = Object.keys(EXPECTED_BROWSER_RUNS).map((key) => `${key}.browser.json`).sort();
  if (JSON.stringify(receiptNames) !== JSON.stringify(expectedNames)) globalIssues.push("BROWSER_RECEIPT_SET_MISMATCH");
  const runs = [];
  for (const [runKey, expected] of Object.entries(EXPECTED_BROWSER_RUNS)) {
    const issues = [];
    let receipt;
    try {
      receipt = JSON.parse(await readFile(path.join(receiptDirectory, `${runKey}.browser.json`), "utf8"));
    } catch {
      runs.push({ runKey, ok: false, issues: ["RECEIPT_MISSING_OR_INVALID"] });
      continue;
    }
    if (receipt.schemaVersion !== "r1-g05-raw-browser-receipt-v2") issues.push("SCHEMA_VERSION");
    if (receipt.runKey !== runKey || receipt.candidateSha !== candidateSha
      || receipt.candidateMeta !== candidateSha) issues.push("CANDIDATE_BINDING");
    if (receipt.fixtureFile !== expected.fixture || receipt.route !== expected.fixture
      || receipt.role !== expected.role) issues.push("ROUTE_ROLE_FIXTURE");
    const fixture = fixtures.get(expected.fixture);
    if (!fixture || receipt.fixtureSha256 !== fixture.sha256) issues.push("FIXTURE_SOURCE_HASH");
    if (!Array.isArray(receipt.command) || receipt.command.length === 0
      || !hasNonEmptyText(receipt.tool?.name) || !hasNonEmptyText(receipt.tool?.version)) issues.push("TOOL_COMMAND_VERSION");
    const startedAt = Date.parse(receipt.startedAt);
    const finishedAt = Date.parse(receipt.finishedAt);
    if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt)
      || startedAt < candidateCommittedAt || finishedAt < startedAt
      || receipt.exitCode !== 0) issues.push("TIMESTAMP_OR_EXIT");
    if (receipt.viewport?.width !== expected.width || receipt.viewport?.height !== expected.height
      || !(receipt.viewport?.deviceScaleFactor > 0)) issues.push("REQUESTED_VIEWPORT");
    const metrics = receipt.metrics;
    const dimensionFields = ["innerWidth", "innerHeight", "documentClientWidth", "documentClientHeight",
      "documentScrollWidth", "documentScrollHeight", "bodyClientWidth", "bodyClientHeight",
      "bodyScrollWidth", "bodyScrollHeight", "coreClientWidth", "coreScrollWidth"];
    if (!metrics || dimensionFields.some((field) => !Number.isInteger(metrics[field]) || metrics[field] < 0)) {
      issues.push("DIMENSIONS_MISSING");
    } else {
      if (metrics.innerWidth !== expected.width || metrics.innerHeight !== expected.height) issues.push("INNER_VIEWPORT_MISMATCH");
      if (metrics.coreScrollWidth > metrics.coreClientWidth) issues.push("CORE_HORIZONTAL_OVERFLOW");
    }
    if (!Array.isArray(receipt.consoleMessages) || receipt.consoleMessages.some((entry) => entry?.level === "error")
      || !Array.isArray(receipt.pageErrors) || receipt.pageErrors.length
      || !Array.isArray(receipt.unhandledRejections) || receipt.unhandledRejections.length) {
      issues.push("BROWSER_RUNTIME_ERROR");
    }
    if (receipt.dom?.mainCount !== 1) issues.push("MAIN_COUNT");
    if (expected.role === "ROLE-FINANCE") {
      const controls = receipt.dom?.financeControls;
      if (!controls || controls.obligationEnabled !== true || controls.bankEnabled !== true
        || controls.allocationEnabled !== true) issues.push("POSITIVE_FINANCE_ACTION_PROOF");
    }
    if (expected.role === "ROLE-OPERATIONS") {
      if (!Array.isArray(receipt.dom?.financialTextMatches) || receipt.dom.financialTextMatches.length
        || !Array.isArray(receipt.dom?.protectedIdentifierMatches) || receipt.dom.protectedIdentifierMatches.length) {
        issues.push("OPERATIONS_NON_LEAKAGE");
      }
    }
    if (expected.role === "FORBIDDEN") {
      if (!Array.isArray(receipt.dom?.financialTextMatches) || receipt.dom.financialTextMatches.length
        || !Array.isArray(receipt.dom?.protectedIdentifierMatches) || receipt.dom.protectedIdentifierMatches.length
        || receipt.dom?.existenceDistinctionCount !== 0
        || !Array.isArray(receipt.dom?.neutralProbeHashes) || receipt.dom.neutralProbeHashes.length !== 2
        || new Set(receipt.dom.neutralProbeHashes).size !== 1) issues.push("FORBIDDEN_NEUTRALITY");
    }
    const capture = receipt.capture;
    if (!capture || capture.relativePath !== `captures/${runKey}.png`
      || !isSafeRelative(capture.relativePath)
      || !Number.isInteger(capture.bytes) || capture.bytes <= 0 || !/^[0-9a-f]{64}$/.test(capture.sha256 || "")) {
      issues.push("CAPTURE_METADATA");
    } else {
      try {
        const captureBytes = await readFile(resolveInside(browserRoot, capture.relativePath));
        if (captureBytes.byteLength !== capture.bytes || sha256(captureBytes) !== capture.sha256) {
          issues.push("CAPTURE_HASH_MISMATCH");
        }
      } catch {
        issues.push("CAPTURE_MISSING");
      }
    }
    runs.push({
      runKey,
      ok: issues.length === 0,
      issues,
      role: receipt.role,
      route: receipt.route,
      viewport: receipt.viewport,
      metrics: receipt.metrics,
      consoleMessages: receipt.consoleMessages,
      capture: receipt.capture,
      startedAt: receipt.startedAt,
      finishedAt: receipt.finishedAt,
      tool: receipt.tool,
      command: receipt.command,
    });
  }
  const allIssues = [...globalIssues, ...runs.flatMap((run) => run.issues.map((issue) => `${run.runKey}:${issue}`))];
  const summary = {
    schemaVersion: "r1-g05-computed-browser-summary-v2",
    candidateSha,
    expectedRunCount: Object.keys(EXPECTED_BROWSER_RUNS).length,
    observedRunCount: runs.length,
    ok: allIssues.length === 0,
    issues: allIssues,
    runs,
  };
  await mkdir(path.dirname(summaryPath), { recursive: true });
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  const tsvPath = summaryPath.replace(/\.json$/i, ".tsv");
  const tsv = ["run_key\tok\trole\tviewport\tinner\tcore_overflow\tconsole_errors\tpage_errors\tunhandled_rejections\tcapture_sha256",
    ...runs.map((run) => {
      const consoleErrors = run.consoleMessages?.filter((entry) => entry?.level === "error").length ?? -1;
      const overflow = run.metrics ? Math.max(0, run.metrics.coreScrollWidth - run.metrics.coreClientWidth) : -1;
      return [run.runKey, run.ok, run.role || "", `${run.viewport?.width || 0}x${run.viewport?.height || 0}`,
        `${run.metrics?.innerWidth || 0}x${run.metrics?.innerHeight || 0}`, overflow, consoleErrors,
        run.issues.includes("BROWSER_RUNTIME_ERROR") ? "see-json" : 0, run.issues.includes("BROWSER_RUNTIME_ERROR") ? "see-json" : 0,
        run.capture?.sha256 || ""].join("\t");
    }), ""].join("\n");
  await writeFile(tsvPath, tsv, "utf8");
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (!summary.ok) throw new Error(`browser evidence failed closed: ${allIssues.join(", ")}`);
}

function assertCandidate(candidateSha) {
  const result = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repositoryRoot, encoding: "utf8", windowsHide: true,
  });
  if (result.status !== 0 || result.stdout.trim() !== candidateSha) {
    throw new Error("candidate SHA does not match repository HEAD");
  }
}

function candidateCommitTimestamp(candidateSha) {
  const result = spawnSync("git", ["show", "-s", "--format=%cI", candidateSha], {
    cwd: repositoryRoot, encoding: "utf8", windowsHide: true,
  });
  const timestamp = Date.parse(result.stdout?.trim());
  if (result.status !== 0 || !Number.isFinite(timestamp)) {
    throw new Error("candidate commit timestamp is unavailable");
  }
  return timestamp;
}

function resolveInside(root, relativePath) {
  if (!isSafeRelative(relativePath)) throw new Error(`unsafe relative path: ${relativePath}`);
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`path escapes root: ${relativePath}`);
  return resolved;
}

function isSafeRelative(value) {
  return hasNonEmptyText(value) && !path.isAbsolute(value)
    && !String(value).split(/[\\/]+/).some((part) => part === ".." || part === "");
}

function hasNonEmptyText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character]);
}
