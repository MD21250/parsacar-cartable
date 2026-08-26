import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  EXCLUDED_COMPONENT_IDS,
  FROZEN_COMPONENT_IDS,
  IN_SCOPE_COMPONENT_IDS,
  R1_G05_CAPABILITIES,
  R1_G05_ROLES,
  ROLE_CAPABILITY_MIRROR,
  deriveCloseoutBlockers,
  deriveSpineView,
  deriveSpineStages,
  renderApp,
  renderForbidden,
  safeErrorCopy,
  validateFinancialDecision,
  validateProjectionContinuity,
  verifyAttachmentBytes,
} from "../public/r1-g05-view-model.js";
import {
  R1G05RequestError,
  attachmentTransportFileName,
  createR1G05Controller,
  explicitBusinessDate,
  materialReviewText,
  positiveSafeInteger,
  requestJson,
} from "../public/r1-g05-v20.js";
import legacyWorker from "../src/worker-v18.js";

const ROOT = new URL("../", import.meta.url);
const STATE_REVISION = `sha256:${"1".repeat(64)}`;
const SNAPSHOT_ID = `r1-g05-snapshot-${"2".repeat(64)}`;
const AUTHORIZATION_DECISION_REF = `r1-g05-authz-${"3".repeat(64)}`;

function precondition(kind) {
  return {
    readContractVersion: "r1-g05-financial-spine-read-v4",
    snapshotId: SNAPSHOT_ID,
    stateRevision: STATE_REVISION,
    authorizationDecisionRef: AUTHORIZATION_DECISION_REF,
    ownershipCycleId: "cycle-g05",
    vehicleId: "vehicle-g05",
    actionRef: `r1-g05-action-${kind}`,
  };
}

function action(kind, overrides = {}) {
  return {
    actionRef: `r1-g05-action-${kind}`,
    enabled: false,
    blockers: ["NOT_READY"],
    precondition: precondition(kind),
    ...overrides,
  };
}

function canonicalObligationAction(enabled = true) {
  return action("obligationCreate", {
    enabled,
    blockers: enabled ? [] : ["NO_CANONICAL_EVENT"],
    canonical: {
      obligationTypes: [
        { id: "vehicle_acquisition", economicRole: "acquisition_cost", direction: "payable", requiresFinancialEvidence: false, requiresInventoryMovement: false },
        { id: "direct_installed_part", economicRole: "direct_installed_part_cost", direction: "payable", requiresFinancialEvidence: true, requiresInventoryMovement: true },
        { id: "vehicle_sale", economicRole: "sale_revenue", direction: "receivable", requiresFinancialEvidence: false, requiresInventoryMovement: false },
      ],
      eventCandidates: enabled ? [{ id: "event-acquisition_cost", revision: 2, eventType: "vehicle_acquisition", attachmentAuthorizationClass: "financial", status: "OPEN" }] : [],
      partyCandidates: enabled ? [{ id: "party-acquisition_cost", displayName: "طرف آزمون مصنوعی" }] : [],
      evidenceCandidates: [{ id: "attachment-direct", eventId: "event-acquisition_cost", contentSha256: "a".repeat(64), authorizationClass: "financial", availabilityState: "available" }],
      inventoryMovementCandidates: [{ id: 9101, itemId: 41, movementType: "consume", quantity: -1, usedByDirectCost: false }],
    },
  });
}

function canonicalBankAction(enabled = true) {
  return action("syntheticPb01BankFactCreate", {
    enabled,
    blockers: enabled ? [] : ["PB01_ACCOUNT_UNAVAILABLE"],
    canonical: {
      account: enabled ? { id: "account-pb01", currency: "IRR", accountKind: "synthetic", privacyClass: "manager_private", effectiveState: "active", sourceKind: "SYNTHETIC_PB01" } : null,
      directions: ["inflow", "outflow"],
      sourceKind: "SYNTHETIC_PB01",
    },
  });
}

function traceRow(economicRole, overrides = {}) {
  return {
    vehicleId: "vehicle-g05",
    ownershipCycleId: "cycle-g05",
    eventId: `event-${economicRole}`,
    obligationId: `obligation-${economicRole}`,
    evidenceAttachmentId: null,
    evidenceContentSha256: null,
    economicRole,
    economicSourceIdentity: `r1-g05:test:${economicRole}`,
    direction: economicRole === "sale_revenue" ? "receivable" : "payable",
    effectiveAmountRial: economicRole === "sale_revenue" ? 1_300_000_000 : economicRole === "acquisition_cost" ? 1_000_000_000 : 20_000_000,
    allocatedAmountRial: economicRole === "sale_revenue" ? 1_300_000_000 : economicRole === "acquisition_cost" ? 1_000_000_000 : 20_000_000,
    outstandingAmountRial: 0,
    settlementState: "settled",
    allocationId: `allocation-${economicRole}`,
    partyId: `party-${economicRole}`,
    canonicalPartyRole: economicRole === "sale_revenue" ? "customer" : "supplier",
    contextualPartyRole: economicRole === "sale_revenue" ? "debtor" : "creditor",
    partyBalanceRial: 0,
    inventoryMovementId: null,
    inventoryItemId: null,
    inventoryItemName: null,
    inventoryMovementType: null,
    inventoryQuantityEffect: null,
    bankFactId: `bank-${economicRole}`,
    allocationAmountRial: economicRole === "sale_revenue" ? 1_300_000_000 : economicRole === "acquisition_cost" ? 1_000_000_000 : 20_000_000,
    bankFactAmountRial: economicRole === "sale_revenue" ? 1_300_000_000 : economicRole === "acquisition_cost" ? 1_000_000_000 : 20_000_000,
    bankFactResidualRial: 0,
    bankReconciliationState: "reconciled",
    ...overrides,
  };
}

function completeSpine(overrides = {}) {
  const trace = [
    traceRow("acquisition_cost"),
    traceRow("direct_installed_part_cost", {
      evidenceAttachmentId: "attachment-direct",
      evidenceContentSha256: "a".repeat(64),
      inventoryMovementId: 9101,
      inventoryItemId: 41,
      inventoryItemName: "قطعه آزمون مصنوعی",
      inventoryMovementType: "مصرف در خودرو",
      inventoryQuantityEffect: -1,
    }),
    traceRow("sale_revenue"),
  ];
  const base = {
    schemaVersion: "r1-g05-financial-spine-v2",
    readContractVersion: "r1-g05-financial-spine-read-v4",
    ownershipCycleId: "cycle-g05",
    vehicleId: "vehicle-g05",
    completeness: "COMPLETE",
    decisionContext: {
      asOf: "2026-08-24T04:59:59.000Z",
      readContractVersion: "r1-g05-financial-spine-read-v4",
      databaseSchemaVersion: "0036-r1-g05-closeout-spine",
      stateRevision: STATE_REVISION,
      snapshotId: SNAPSHOT_ID,
      object: { kind: "ownership_cycle", vehicleId: "vehicle-g05", ownershipCycleId: "cycle-g05" },
      authorization: { scopeKind: "ownership_cycle", decisionRef: AUTHORIZATION_DECISION_REF },
      readIntegrity: { status: "COMPLETE", issues: [] },
      businessReadiness: { status: "READY", blockers: [], legacyGateState: "READY" },
      closeoutReadiness: { status: "READY", blockers: [] },
    },
    totals: {
      effectiveSaleRevenueRial: 1_300_000_000,
      acquisitionCostRial: 1_000_000_000,
      directCostRial: 20_000_000,
      vehicleProfitRial: 280_000_000,
      unresolvedMaterialCount: 0,
      evidenceGapCount: 0,
      inventoryEffectGapCount: 0,
      inventoryEffectCount: 1,
      partyBalanceResidualRial: 0,
      pendingAttachmentCount: 0,
      untracedFinanceCount: 0,
      bankFactResidualRial: 0,
    },
    trace,
    actionContext: {
      obligationCreate: canonicalObligationAction(true),
      syntheticPb01BankFactCreate: canonicalBankAction(true),
      allocationCreate: action("allocationCreate", { enabled: false, blockers: ["NO_SAME_SNAPSHOT_ALLOCATION_PAIR"], candidates: [] }),
      closeout: action("closeout", { enabled: true, blockers: [] }),
    },
  };
  return { ...base, ...overrides };
}

function partialSpine() {
  const spine = completeSpine();
  return {
    ...spine,
    completeness: "PARTIAL",
    totals: null,
    trace: [],
    decisionContext: {
      ...spine.decisionContext,
      readIntegrity: { status: "PARTIAL", issues: ["TRACE_TOTAL_MISMATCH"] },
      businessReadiness: { status: "UNKNOWN", blockers: ["READ_INTEGRITY_PARTIAL"], legacyGateState: "UNKNOWN" },
      closeoutReadiness: { status: "UNKNOWN", blockers: ["READ_INTEGRITY_PARTIAL"] },
    },
    actionContext: {
      obligationCreate: canonicalObligationAction(false),
      syntheticPb01BankFactCreate: canonicalBankAction(false),
      allocationCreate: action("allocationCreate", { enabled: false, blockers: ["READ_INTEGRITY_PARTIAL", "NO_SAME_SNAPSHOT_ALLOCATION_PAIR"], candidates: [] }),
      closeout: action("closeout", { enabled: false, blockers: ["READ_INTEGRITY_PARTIAL"] }),
    },
  };
}

function allocationReadySpine() {
  const spine = completeSpine();
  const trace = spine.trace.map((row, index) => index === 0 ? {
    ...row,
    allocatedAmountRial: 900_000_000,
    outstandingAmountRial: 100_000_000,
    allocationAmountRial: 900_000_000,
    bankFactResidualRial: 100_000_000,
    bankReconciliationState: "partial",
    partyBalanceRial: 100_000_000,
  } : row);
  const candidate = {
    bankFactId: trace[0].bankFactId,
    bankFactResidualRial: 100_000_000,
    obligationId: trace[0].obligationId,
    obligationResidualRial: 100_000_000,
    maxAllocationRial: 100_000_000,
    direction: "outflow",
    economicRole: "acquisition_cost",
    snapshotId: SNAPSHOT_ID,
    stateRevision: STATE_REVISION,
    candidateRef: `r1-g05-allocation-candidate-${"4".repeat(64)}`,
  };
  return {
    ...spine,
    totals: {
      ...spine.totals,
      unresolvedMaterialCount: 1,
      partyBalanceResidualRial: 100_000_000,
      bankFactResidualRial: 100_000_000,
    },
    trace,
    decisionContext: {
      ...spine.decisionContext,
      businessReadiness: { status: "BLOCKED", blockers: ["UNRESOLVED_MATERIAL_FINANCE"], legacyGateState: "BLOCKED" },
      closeoutReadiness: { status: "BLOCKED", blockers: ["UNRESOLVED_MATERIAL_FINANCE"] },
    },
    actionContext: {
      ...spine.actionContext,
      allocationCreate: action("allocationCreate", { enabled: true, blockers: [], candidates: [candidate] }),
      closeout: action("closeout", { enabled: false, blockers: ["UNRESOLVED_MATERIAL_FINANCE"] }),
    },
  };
}

function eventFixture(overrides = {}) {
  const event = {
    id: "event-g05",
    revision: 2,
    eventType: "vehicle_sale",
    attachmentAuthorizationClass: "operational",
    title: "رویداد مصنوعی",
    description: "",
    status: "OPEN",
    vehicleId: "vehicle-g05",
    ownershipCycleId: "cycle-g05",
    businessOccurredOn: "2026-08-24",
    recordedAt: "2026-08-24T05:00:00.000Z",
    recorderSubjectId: "subject-recorder",
    performerSubjectId: "subject-performer",
    revisionActorSubjectId: "subject-editor",
    revisionRecordedAt: "2026-08-24T05:10:00.000Z",
    task: { assigneeSubjectId: "subject-assignee" },
    projections: ["vehicle_dossier", "ownership_cycle", "yearbook"].map((kind, index) => ({
      kind,
      sourceRevision: 2,
      payloadHash: String(index + 5).repeat(64),
    })),
  };
  return { ...event, ...overrides };
}

function readyModel(role, overrides = {}) {
  return {
    phase: "ready",
    role,
    subjectId: "subject-g05",
    membershipId: "membership-g05",
    organizationId: "organization-g05",
    cycleId: "cycle-g05",
    operational: {
      schemaVersion: "r1-g05-operational-summary-v1",
      summary: {
        ownershipCycleId: "cycle-g05",
        vehicleId: "vehicle-g05",
        vehicleName: "خودروی آزمون مصنوعی",
        cycleStatus: "OPEN",
        currentEvent: null,
      },
    },
    event: null,
    spine: role === R1_G05_ROLES.OPERATIONS ? null : completeSpine(),
    receipt: null,
    attachment: null,
    attachmentPreview: null,
    attachmentIntegrity: null,
    recentFinance: null,
    transportReceivedAt: "2026-08-24T05:00:00.000Z",
    stale: false,
    notice: null,
    errorCode: null,
    retryAction: null,
    ...overrides,
  };
}

test("frozen dashboard catalog is partitioned into exactly 26 included and 28 excluded IDs", () => {
  assert.equal(FROZEN_COMPONENT_IDS.length, 54);
  assert.equal(new Set(FROZEN_COMPONENT_IDS).size, 54);
  assert.equal(IN_SCOPE_COMPONENT_IDS.length, 26);
  assert.equal(EXCLUDED_COMPONENT_IDS.length, 28);
  assert.deepEqual(new Set([...IN_SCOPE_COMPONENT_IDS, ...EXCLUDED_COMPONENT_IDS]), new Set(FROZEN_COMPONENT_IDS));
  assert.equal(IN_SCOPE_COMPONENT_IDS.some((id) => EXCLUDED_COMPONENT_IDS.includes(id)), false);
});

test("all 28 excluded components have standalone concrete G05 reasons", async () => {
  const map = await readFile(new URL("docs/r1-g05-frontend-traceability-map.md", ROOT), "utf8");
  assert.doesNotMatch(map, /Same as above|Requires the .* above/i);
  for (const id of EXCLUDED_COMPONENT_IDS) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const row = map.match(new RegExp("\\| `" + escaped + "` \\| ([^\\n]+) \\|"));
    assert.ok(row, `missing exclusion reason for ${id}`);
    assert.ok(row[1].trim().length >= 35, `reason too short for ${id}`);
    assert.doesNotMatch(row[1], /same|above|not applicable/i);
  }
  assert.match(map, /26 \+ 28 = 54/);
});

test("runtime role values and display-only capability mirrors equal the frozen backend contract", () => {
  assert.deepEqual(R1_G05_ROLES, {
    MANAGEMENT: "ROLE-MANAGEMENT",
    FINANCE: "ROLE-FINANCE",
    OPERATIONS: "ROLE-OPERATIONS",
    TECH_ASSIGNED: "ROLE-TECH-ASSIGNED",
    SELF_SERVICE: "ROLE-SELF-SERVICE",
  });
  assert.deepEqual(new Set(ROLE_CAPABILITY_MIRROR[R1_G05_ROLES.MANAGEMENT]), new Set(Object.values(R1_G05_CAPABILITIES)));
  assert.deepEqual(new Set(ROLE_CAPABILITY_MIRROR[R1_G05_ROLES.FINANCE]), new Set([
    R1_G05_CAPABILITIES.ACCESS,
    R1_G05_CAPABILITIES.EVENT_READ,
    R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
    R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_READ,
    R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_WRITE,
    R1_G05_CAPABILITIES.FINANCE_READ,
    R1_G05_CAPABILITIES.FINANCE_WRITE,
  ]));
  assert.deepEqual(new Set(ROLE_CAPABILITY_MIRROR[R1_G05_ROLES.OPERATIONS]), new Set([
    R1_G05_CAPABILITIES.ACCESS,
    R1_G05_CAPABILITIES.EVENT_CREATE,
    R1_G05_CAPABILITIES.EVENT_READ,
    R1_G05_CAPABILITIES.EVENT_CORRECT,
    R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
    R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_WRITE,
  ]));
  assert.deepEqual(ROLE_CAPABILITY_MIRROR[R1_G05_ROLES.TECH_ASSIGNED], []);
  assert.deepEqual(ROLE_CAPABILITY_MIRROR[R1_G05_ROLES.SELF_SERVICE], []);
});

test("closeout view independently recomputes profit and all eight blockers", () => {
  const spine = completeSpine();
  const view = deriveSpineView(spine, "2026-08-24T05:00:00.000Z");
  assert.equal(view.formulaResult, 280_000_000);
  assert.equal(view.formulaMatches, true);
  assert.equal(view.profitReady, true);
  assert.equal(view.closeReady, true);
  assert.deepEqual(view.blockers, []);

  const totals = { ...spine.totals, unresolvedMaterialCount: 1, evidenceGapCount: 1,
    inventoryEffectGapCount: 1, inventoryEffectCount: 0, partyBalanceResidualRial: 1,
    pendingAttachmentCount: 1, untracedFinanceCount: 1, bankFactResidualRial: 1 };
  assert.deepEqual(deriveCloseoutBlockers(totals, "PARTIAL"), [
    "INCOMPLETE_FINANCIAL_SPINE",
    "UNRESOLVED_MATERIAL_FINANCE",
    "DIRECT_COST_EVIDENCE_GAP",
    "DIRECT_COST_INVENTORY_EFFECT_GAP",
    "PARTY_BALANCE_RESIDUAL",
    "PENDING_ATTACHMENT_RECOVERY",
    "UNTRACED_CANONICAL_FINANCE",
    "BANK_FACT_RESIDUAL",
  ]);
});

test("authoritative Backend decision metadata, not browser receipt time, controls disclosure and freshness identity", () => {
  const complete = completeSpine();
  const withoutBrowserTime = deriveSpineView(complete, null);
  assert.equal(withoutBrowserTime.disclosureReady, true);
  assert.equal(withoutBrowserTime.authoritativeAsOf, complete.decisionContext.asOf);
  assert.equal(withoutBrowserTime.transportReceivedAt, null);
  const rendered = renderApp(readyModel(R1_G05_ROLES.MANAGEMENT, {
    spine: complete,
    transportReceivedAt: "2099-01-01T00:00:00.000Z",
  }));
  for (const value of [complete.decisionContext.asOf, complete.readContractVersion,
    complete.decisionContext.databaseSchemaVersion, STATE_REVISION, SNAPSHOT_ID,
    AUTHORIZATION_DECISION_REF, "cycle-g05", "vehicle-g05"]) assert.match(rendered, new RegExp(value));
  assert.match(rendered, /رسید حمل مرورگر \(غیرتصمیمی\)/);

  const badFormula = completeSpine({ totals: { ...completeSpine().totals, vehicleProfitRial: 281_000_000 } });
  assert.equal(deriveSpineView(badFormula, "2026-08-24T05:00:00.000Z").profitReady, false);
  const badTrace = completeSpine({ trace: completeSpine().trace.filter((row) => row.economicRole !== "direct_installed_part_cost") });
  assert.equal(deriveSpineView(badTrace, "2026-08-24T05:00:00.000Z").profitReady, false);
  const badVersion = completeSpine({ schemaVersion: "unexpected" });
  assert.equal(deriveSpineView(badVersion, "2026-08-24T05:00:00.000Z").disclosureReady, false);
  const badAsOf = completeSpine({ decisionContext: { ...complete.decisionContext, asOf: "browser-now" } });
  assert.equal(validateFinancialDecision(badAsOf).valid, false);
  assert.equal(deriveSpineView(badAsOf, "2026-08-24T05:00:00.000Z").actionReadiness.obligationCreate.ready, false);
  const badBank = completeSpine({ trace: completeSpine().trace.map((row, index) => index === 0
    ? { ...row, bankFactAmountRial: null }
    : row) });
  assert.equal(deriveSpineView(badBank, "2026-08-24T05:00:00.000Z").disclosureReady, false);
  const html = renderApp(readyModel(R1_G05_ROLES.MANAGEMENT, { spine: badFormula }));
  assert.doesNotMatch(html, /281[٬,]000[٬,]000/);
  assert.match(html, /نتیجه دوره تا کامل‌شدن/);
});

test("financial trace rejects cross-cycle rows and inconsistent obligation residual arithmetic", () => {
  const crossCycle = completeSpine({
    trace: completeSpine().trace.map((row, index) => index === 0
      ? { ...row, ownershipCycleId: "cycle-other" }
      : row),
  });
  assert.equal(deriveSpineView(crossCycle, "2026-08-24T05:00:00.000Z").disclosureReady, false);
  const badResidual = completeSpine({
    trace: completeSpine().trace.map((row, index) => index === 0
      ? { ...row, outstandingAmountRial: 1 }
      : row),
  });
  assert.equal(deriveSpineView(badResidual, "2026-08-24T05:00:00.000Z").disclosureReady, false);
});

test("PARTIAL and stale reads disable every material action and suppress monetary, balance, and residual disclosure", () => {
  const partial = partialSpine();
  assert.deepEqual(validateFinancialDecision(partial), {
    valid: true,
    readComplete: false,
    issues: [],
    actionValidity: {
      obligationCreate: true,
      syntheticPb01BankFactCreate: true,
      allocationCreate: true,
      closeout: true,
    },
  });
  const partialView = deriveSpineView(partial, "2099-01-01T00:00:00.000Z");
  for (const state of Object.values(partialView.actionReadiness)) assert.equal(state.ready, false);
  const partialHtml = renderApp(readyModel(R1_G05_ROLES.FINANCE, { spine: partial }));
  const allocationForm = partialHtml.match(/<form class="r1g05-form" data-form="allocation-create"[\s\S]*?<\/form>/)?.[0];
  const obligationForm = partialHtml.match(/<form class="r1g05-form" data-form="obligation-create"[\s\S]*?<\/form>/)?.[0];
  const bankForm = partialHtml.match(/<form class="r1g05-form" data-form="bank-fact-create"[\s\S]*?<\/form>/)?.[0];
  for (const form of [allocationForm, obligationForm, bankForm]) {
    assert.ok(form);
    assert.match(form, / disabled/);
  }
  assert.doesNotMatch(partialHtml, /class="r1g05-money"/);
  assert.doesNotMatch(partialHtml, /۲۸۰[٬,]۰۰۰[٬,]۰۰۰|۱۰۰[٬,]۰۰۰[٬,]۰۰۰/);
  const partialManagement = renderApp(readyModel(R1_G05_ROLES.MANAGEMENT, { spine: partial }));
  const closeout = partialManagement.match(/<form class="r1g05-form r1g05-form--compact" data-form="closeout-create"[\s\S]*?<\/form>/)?.[0];
  assert.match(closeout, / disabled/);

  const staleHtml = renderApp(readyModel(R1_G05_ROLES.FINANCE, {
    spine: allocationReadySpine(),
    stale: true,
  }));
  for (const formName of ["obligation-create", "bank-fact-create", "allocation-create"]) {
    const form = staleHtml.match(new RegExp(`<form class="r1g05-form" data-form="${formName}"[\\s\\S]*?<\\/form>`))?.[0];
    assert.match(form, / disabled/);
  }
});

test("complete fresh Backend actionContext keeps obligation, synthetic PB-01, and same-snapshot allocation usable", () => {
  const complete = renderApp(readyModel(R1_G05_ROLES.FINANCE));
  for (const formName of ["obligation-create", "bank-fact-create"]) {
    const form = complete.match(new RegExp(`<form class="r1g05-form" data-form="${formName}"[\\s\\S]*?<\\/form>`))?.[0];
    assert.ok(form);
    assert.doesNotMatch(form, / disabled/);
  }
  const completeAllocation = complete.match(/<form class="r1g05-form" data-form="allocation-create"[\s\S]*?<\/form>/)?.[0];
  assert.match(completeAllocation, / disabled/);

  const allocation = allocationReadySpine();
  const view = deriveSpineView(allocation, null);
  assert.equal(view.actionReadiness.allocationCreate.ready, true);
  const html = renderApp(readyModel(R1_G05_ROLES.FINANCE, { spine: allocation }));
  const form = html.match(/<form class="r1g05-form" data-form="allocation-create"[\s\S]*?<\/form>/)?.[0];
  assert.doesNotMatch(form, / disabled/);
  assert.match(form, /allocationCandidateRef/);
  assert.doesNotMatch(form, /name="bankFactId"|name="obligationId"/);
  assert.match(html, /مانده بانکی/);
  assert.match(html, /مانده تعهد/);
  assert.match(html, /مبلغ پیشنهادی/);
  assert.match(html, new RegExp(SNAPSHOT_ID));
});

test("Financial Spine invalidation is monotonic after the first incomplete canonical stage", () => {
  const view = deriveSpineView(allocationReadySpine(), null);
  const stages = deriveSpineStages(view);
  assert.equal(stages.vehicle, true);
  assert.equal(stages.allocation, true);
  assert.equal(stages.settlement, false);
  for (const key of ["cost", "profit", "partyBalance", "closeout"]) assert.equal(stages[key], false);
  const html = renderApp(readyModel(R1_G05_ROLES.FINANCE, { spine: allocationReadySpine() }));
  assert.doesNotMatch(html, /۲۸۰[٬,]۰۰۰[٬,]۰۰۰/);
  assert.match(html, /پس از نخستین مرحله canonical ناکامل/);
});

test("snapshot, revision, scope, authorization, and action precondition mismatches fail closed", () => {
  const cases = [
    { decisionContext: { ...completeSpine().decisionContext, snapshotId: `r1-g05-snapshot-${"9".repeat(64)}` } },
    { decisionContext: { ...completeSpine().decisionContext, stateRevision: `sha256:${"9".repeat(64)}` } },
    { decisionContext: { ...completeSpine().decisionContext, object: { kind: "ownership_cycle", vehicleId: "vehicle-other", ownershipCycleId: "cycle-g05" } } },
    { decisionContext: { ...completeSpine().decisionContext, authorization: { scopeKind: "ownership_cycle", decisionRef: "unknown" } } },
    { actionContext: { ...completeSpine().actionContext, obligationCreate: {
      ...completeSpine().actionContext.obligationCreate,
      precondition: { ...completeSpine().actionContext.obligationCreate.precondition, actionRef: "mismatch" },
    } } },
  ];
  for (const overrides of cases) {
    const view = deriveSpineView(completeSpine(overrides), "2099-01-01T00:00:00.000Z");
    assert.equal(view.decisionValid, false);
    for (const state of Object.values(view.actionReadiness)) assert.equal(state.ready, false);
  }
});

test("projection continuity requires exactly three kinds, one source identity, and current source revision", () => {
  const valid = eventFixture();
  assert.deepEqual(validateProjectionContinuity(valid), {
    valid: true,
    sourceIdentity: "event-g05",
    sourceRevision: 2,
    issues: [],
  });
  const negativeCases = [
    { label: "missing", event: eventFixture({ projections: valid.projections.slice(0, 2) }), issue: "PROJECTION_COUNT_INVALID" },
    { label: "duplicate", event: eventFixture({ projections: valid.projections.map((row, index) => index === 2 ? { ...row, kind: "vehicle_dossier" } : row) }), issue: "PROJECTION_KIND_DUPLICATE" },
    { label: "unknown", event: eventFixture({ projections: valid.projections.map((row, index) => index === 1 ? { ...row, kind: "unknown_projection" } : row) }), issue: "PROJECTION_KIND_UNKNOWN" },
    { label: "cross-source", event: eventFixture({ projections: valid.projections.map((row, index) => index === 0 ? { ...row, sourceId: "event-other" } : row) }), issue: "PROJECTION_SOURCE_MISMATCH" },
    { label: "stale-revision", event: eventFixture({ projections: valid.projections.map((row, index) => index === 0 ? { ...row, sourceRevision: 1 } : row) }), issue: "PROJECTION_REVISION_MISMATCH" },
  ];
  for (const entry of negativeCases) {
    const result = validateProjectionContinuity(entry.event);
    assert.equal(result.valid, false, entry.label);
    assert.ok(result.issues.includes(entry.issue), `${entry.label}: ${result.issues.join(",")}`);
  }
  const operations = renderApp(readyModel(R1_G05_ROLES.OPERATIONS, { event: valid }));
  assert.match(operations, /data-projection-continuity="valid"/);
  assert.match(operations, /سه Projection جاری و هم‌منبع/);
  const invalidOperations = renderApp(readyModel(R1_G05_ROLES.OPERATIONS, {
    event: negativeCases[3].event,
  }));
  const correction = invalidOperations.match(/<form class="r1g05-form" data-form="event-correct"[\s\S]*?<\/form>/)?.[0];
  assert.match(correction, / disabled/);
});

test("attachment recovery and integrity failure states offer only safe retry without bytes", () => {
  const eventModel = readyModel(R1_G05_ROLES.MANAGEMENT, {
    event: {
      id: "event-financial",
      revision: 1,
      eventType: "vehicle_sale",
      attachmentAuthorizationClass: "financial",
      title: "رویداد مصنوعی",
      description: "",
      status: "OPEN",
      businessOccurredOn: "2026-08-24",
      recordedAt: "2026-08-24T05:00:00.000Z",
      recorderSubjectId: "subject-g05",
      performerSubjectId: "subject-g05",
      revisionActorSubjectId: "subject-g05",
      revisionRecordedAt: "2026-08-24T05:00:00.000Z",
      task: { assigneeSubjectId: "subject-g05" },
      projections: [],
    },
    attachmentIntegrity: "pending",
  });
  const pending = renderApp(eventModel);
  assert.match(pending, /تکرار امن همان فرمان/);
  assert.doesNotMatch(pending, /blob:/);
  const failed = renderApp({ ...eventModel, attachmentIntegrity: "failed", attachment: {
    id: "attachment-safe", fileName: "synthetic.pdf", contentType: "application/pdf", sizeBytes: 10,
    contentSha256: "a".repeat(64), createdBySubjectId: "subject-g05", createdAt: "2026-08-24T05:00:00.000Z",
    sourceId: "event-financial", authorizationClass: "financial", availabilityState: "available",
  } });
  assert.match(failed, /بایت‌ها حذف شدند/);
  assert.match(failed, /دریافت و کنترل دوباره/);
  assert.doesNotMatch(failed, /blob:/);
});

test("role-specific render never emits another role's private action surface", () => {
  const management = renderApp(readyModel(R1_G05_ROLES.MANAGEMENT));
  assert.match(management, /id="PG-MGT-001"/);
  assert.match(management, /id="PG-CLOSE-001"/);
  assert.doesNotMatch(management, /data-form="allocation-create"/);
  assert.doesNotMatch(management, /data-form="event-create"/);

  const finance = renderApp(readyModel(R1_G05_ROLES.FINANCE));
  assert.match(finance, /id="PG-FIN-001"/);
  assert.match(finance, /data-form="obligation-create"/);
  assert.match(finance, /data-form="bank-fact-create"/);
  assert.match(finance, /data-form="allocation-create"/);
  assert.doesNotMatch(finance, /id="PG-CLOSE-001"/);
  assert.doesNotMatch(finance, /data-form="event-create"/);

  const operations = renderApp(readyModel(R1_G05_ROLES.OPERATIONS));
  assert.match(operations, /id="PG-OPS-001"/);
  assert.match(operations, /r1g05-layout--single/);
  assert.match(operations, /data-form="event-create"/);
  assert.doesNotMatch(operations, /ریال/);
  assert.doesNotMatch(operations, /id="PG-FTRACE-001"/);
  for (const html of [management, finance, operations]) {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length, "each role render must have unique DOM IDs");
  }
});

test("finance command identities render only on the matching Finance surface", () => {
  const bankIdentity = "bank-fact-created-by-backend";
  const finance = renderApp(readyModel(R1_G05_ROLES.FINANCE, {
    recentFinance: { kind: "bankFact", id: bankIdentity },
  }));
  assert.match(finance, new RegExp(bankIdentity));
  assert.match(finance, /مستقیماً از پاسخ canonical فرمان/);
  assert.doesNotMatch(finance, /شناسه تعهد ثبت‌شده|شناسه تخصیص ثبت‌شده/);

  const operations = renderApp(readyModel(R1_G05_ROLES.OPERATIONS, {
    recentFinance: { kind: "bankFact", id: bankIdentity },
  }));
  assert.doesNotMatch(operations, new RegExp(bankIdentity));
});

test("forbidden and unknown-error views are neutral, deterministic, escaped, and non-leaking", () => {
  const forbidden = renderForbidden("target-secret", 9_999_999);
  assert.equal(forbidden, renderForbidden("different-target", 1));
  assert.match(forbidden, /PG-FORBID-001/);
  assert.doesNotMatch(forbidden, /target-secret|different-target|9,999,999/);
  assert.equal(safeErrorCopy("UNRECOGNIZED:<script>"), "درخواست تأیید نشد. اطلاعات حساس پاک شد؛ دوباره تلاش کنید.");
  const escaped = renderApp(readyModel(R1_G05_ROLES.OPERATIONS, {
    subjectId: "<img src=x onerror=alert(1)>",
  }));
  assert.doesNotMatch(escaped, /<img src=x/);
  assert.match(escaped, /&lt;img src=x onerror=alert\(1\)&gt;/);
  const authorityFailure = renderApp({ phase: "error", role: null, errorCode: "R1_UI_REQUEST_TIMEOUT" });
  assert.match(authorityFailure, /درخواست تأیید نشد/);
  assert.match(authorityFailure, /data-action="retry-last"/);
  assert.doesNotMatch(authorityFailure, /در حال دریافت نقش/);
});

test("attachment bytes require matching local SHA-256, metadata hash, and ETag", async () => {
  const bytes = new TextEncoder().encode("synthetic-r1-g05-evidence");
  const digest = "6dcb5cc9c4e0f45d62336b46b9799ce97360bc5851da2514b61a21fa3ddf2e85";
  assert.deepEqual(await verifyAttachmentBytes(bytes, digest, `\"${digest}\"`), { ok: true, computedHash: digest });
  assert.equal((await verifyAttachmentBytes(bytes, "0".repeat(64), `\"${digest}\"`)).ok, false);
  assert.equal((await verifyAttachmentBytes(bytes, digest, `\"${"1".repeat(64)}\"`)).ok, false);
});

test("attachment transport name is ASCII, content-derived, bounded, and does not leak a local filename", () => {
  const digest = "a".repeat(64);
  const name = attachmentTransportFileName("application/pdf", digest);
  assert.equal(name, `r1-g05-${digest}.pdf`);
  assert.match(name, /^[\x20-\x7e]+$/);
  assert.ok(name.length < 240);
  assert.doesNotMatch(name, /فاکتور|invoice/i);
  assert.throws(() => attachmentTransportFileName("application/zip", digest), { name: "R1G05RequestError" });
});

test("API helper preserves JSON/idempotency transport and exact safe error codes", async () => {
  let observed;
  const fetchImpl = async (url, options) => {
    observed = { url, options };
    return Response.json({ ok: true }, { status: 201 });
  };
  assert.deepEqual(await requestJson("/api/r1/g05/events", {
    method: "POST",
    body: { title: "synthetic" },
    idempotencyKey: "fixed-retry-key",
    fetchImpl,
  }), { ok: true });
  assert.equal(observed.url, "/api/r1/g05/events");
  assert.equal(observed.options.credentials, "same-origin");
  assert.equal(observed.options.cache, "no-store");
  assert.equal(observed.options.headers.get("Idempotency-Key"), "fixed-retry-key");
  assert.equal(observed.options.headers.get("Content-Type"), "application/json");
  assert.equal(observed.options.body, JSON.stringify({ title: "synthetic" }));

  await assert.rejects(() => requestJson("/api/r1/g05/events/secret", {
    fetchImpl: async () => Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE", message: "منبع در دسترس نیست" } }, { status: 404 }),
  }), (error) => error instanceof R1G05RequestError && error.status === 404 && error.code === "R1_RESOURCE_UNAVAILABLE");
});

test("business dates and amounts reject missing or substituted values", () => {
  assert.equal(explicitBusinessDate("2026-08-24"), "2026-08-24");
  assert.equal(positiveSafeInteger("280000000"), 280_000_000);
  assert.throws(() => explicitBusinessDate(""), { name: "R1G05RequestError" });
  assert.throws(() => explicitBusinessDate("2026-02-30"), { name: "R1G05RequestError" });
  assert.throws(() => positiveSafeInteger("0"), { name: "R1G05RequestError" });
  assert.throws(() => positiveSafeInteger("1.2"), { name: "R1G05RequestError" });
});

test("material command review names target, effect, evidence, revision, freshness, and cancel semantics", () => {
  const review = materialReviewText({
    title: "بازبینی فرمان",
    target: "cycle-g05\nspoofed-line",
    effect: "ثبت نسخه اصلاحی",
    evidence: "sha256-synthetic",
    revision: 2,
    freshness: "r1-g05-financial-spine-v2; COMPLETE",
  });
  assert.match(review, /هدف canonical: cycle-g05 spoofed-line/);
  assert.match(review, /اثر فرمان: ثبت نسخه اصلاحی/);
  assert.match(review, /نیاز شاهد: sha256-synthetic/);
  assert.match(review, /نسخه هدف: 2/);
  assert.match(review, /تازگی\/مدل: r1-g05-financial-spine-v2; COMPLETE/);
  assert.match(review, /انصراف.*هیچ تغییری ایجاد نمی‌کند/);
});

test("controller consumes only server role/scope, loads canonical reads, and clears on revocation", async () => {
  const listeners = new Map();
  const originalDocument = globalThis.document;
  globalThis.document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
  };
  const root = {
    html: "",
    attributes: new Map(),
    set innerHTML(value) { this.html = value; },
    get innerHTML() { return this.html; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    querySelector() { return null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  let revoked = false;
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith("/role")) {
      if (revoked) return Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE", message: "unavailable" } }, { status: 404 });
      return Response.json({ role: "ROLE-MANAGEMENT", subjectId: "subject-g05", membershipId: "membership-g05", organizationId: "organization-g05" });
    }
    if (url.endsWith("/operational-summary")) return Response.json(readyModel(R1_G05_ROLES.MANAGEMENT).operational);
    if (url.endsWith("/closeout-receipt")) return Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE", message: "unavailable" } }, { status: 404 });
    if (url.endsWith("/financial-spine")) return Response.json(completeSpine());
    throw new Error(`unexpected URL ${url}`);
  };
  try {
    const controller = createR1G05Controller({ root, fetchImpl, now: () => "2026-08-24T05:00:00.000Z",
      randomUUID: () => "uuid", createObjectURL: () => "blob:test", revokeObjectURL() {} });
    await controller.start();
    assert.equal(controller.state.role, "ROLE-MANAGEMENT");
    assert.match(root.html, /id="PG-MGT-001"/);
    await controller.loadCycle("cycle-g05");
    assert.equal(controller.state.spine.schemaVersion, "r1-g05-financial-spine-v2");
    assert.deepEqual(calls, [
      "/api/r1/g05/role",
      "/api/r1/g05/role",
      "/api/r1/g05/cycles/cycle-g05/operational-summary",
      "/api/r1/g05/cycles/cycle-g05/closeout-receipt",
      "/api/r1/g05/cycles/cycle-g05/financial-spine",
    ]);
    revoked = true;
    await controller.loadCycle("cycle-g05");
    assert.equal(controller.state.phase, "forbidden");
    assert.equal(controller.state.role, null);
    assert.equal(controller.state.cycleId, null);
    assert.equal(controller.state.spine, null);
    assert.doesNotMatch(root.html, /cycle-g05|280/);
    controller.destroy();
  } finally {
    globalThis.document = originalDocument;
  }
});

test("Finance review cancel sends nothing, confirmed command retains only its canonical ID for a same-cycle refresh", async () => {
  const listeners = new Map();
  const originalDocument = globalThis.document;
  const OriginalFormData = globalThis.FormData;
  globalThis.document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.FormData = class SyntheticFormData {
    constructor(form) { this.values = form.values; }
    get(name) { return this.values[name] ?? null; }
  };
  const root = {
    html: "",
    attributes: new Map(),
    set innerHTML(value) { this.html = value; },
    get innerHTML() { return this.html; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    querySelector() { return null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  let confirmed = false;
  let revoked = false;
  let postCount = 0;
  let postedBody = null;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/role")) {
      if (revoked) return Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE" } }, { status: 404 });
      return Response.json({ role: "ROLE-FINANCE", subjectId: "subject-g05", membershipId: "membership-g05", organizationId: "organization-g05" });
    }
    if (url.endsWith("/operational-summary")) return Response.json(readyModel(R1_G05_ROLES.FINANCE).operational);
    if (url.endsWith("/closeout-receipt")) return Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE" } }, { status: 404 });
    if (url.endsWith("/financial-spine")) return Response.json(completeSpine());
    if (url.endsWith("/finance/bank-facts") && options.method === "POST") {
      postCount += 1;
      postedBody = JSON.parse(options.body);
      return Response.json({
        bankFact: { id: "bank-fact-canonical-result" },
        decisionInvalidation: {
          invalidatedSnapshotId: SNAPSHOT_ID,
          invalidatedStateRevision: STATE_REVISION,
          requiresFreshFinancialSpineRead: true,
        },
      }, { status: 201 });
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const form = {
    dataset: { form: "bank-fact-create" },
    values: {
      direction: "inflow",
      amountRial: "1300000000",
      postingAt: "2026-08-24",
      sourceReference: "synthetic-ui-bank-reference",
    },
    reportValidity: () => true,
  };
  const submitEvent = { target: { closest: () => form }, preventDefault() {} };
  try {
    const controller = createR1G05Controller({
      root,
      fetchImpl,
      now: () => "2026-08-24T05:00:00.000Z",
      randomUUID: () => "uuid-finance",
      createObjectURL: () => "blob:test",
      revokeObjectURL() {},
      confirmImpl: () => confirmed,
    });
    await controller.start();
    await controller.loadCycle("cycle-g05");
    await listeners.get("submit")(submitEvent);
    assert.equal(postCount, 0);
    assert.equal(controller.state.recentFinance, null);

    confirmed = true;
    await listeners.get("submit")(submitEvent);
    assert.equal(postCount, 1);
    assert.deepEqual(postedBody.expectedDecision, precondition("syntheticPb01BankFactCreate"));
    for (const forbidden of ["asOf", "stateRevision", "snapshotId", "authorizationDecisionRef", "actionContext"]) {
      assert.equal(Object.hasOwn(postedBody, forbidden), false);
    }
    assert.equal(controller.state.stale, true);
    assert.deepEqual(controller.state.recentFinance, { kind: "bankFact", id: "bank-fact-canonical-result" });
    assert.match(root.html, /bank-fact-canonical-result/);

    await controller.loadCycle("cycle-g05");
    assert.equal(controller.state.stale, false);
    assert.deepEqual(controller.state.recentFinance, { kind: "bankFact", id: "bank-fact-canonical-result" });

    revoked = true;
    await controller.loadCycle("cycle-g05");
    assert.equal(controller.state.phase, "forbidden");
    assert.equal(controller.state.recentFinance, null);
    assert.doesNotMatch(root.html, /bank-fact-canonical-result|cycle-g05/);
    controller.destroy();
  } finally {
    globalThis.document = originalDocument;
    globalThis.FormData = OriginalFormData;
  }
});

test("allocation submission derives both IDs from one V4 candidate, enforces both residuals, and echoes exact precondition", async () => {
  const listeners = new Map();
  const originalDocument = globalThis.document;
  const OriginalFormData = globalThis.FormData;
  globalThis.document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.FormData = class SyntheticFormData {
    constructor(form) { this.values = form.values; }
    get(name) { return this.values[name] ?? null; }
  };
  const root = {
    html: "",
    attributes: new Map(),
    set innerHTML(value) { this.html = value; },
    get innerHTML() { return this.html; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    querySelector() { return null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  const spine = allocationReadySpine();
  const candidate = spine.actionContext.allocationCreate.candidates[0];
  let postCount = 0;
  let postedBody = null;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/role")) return Response.json({
      role: "ROLE-FINANCE", subjectId: "subject-g05", membershipId: "membership-g05", organizationId: "organization-g05",
    });
    if (url.endsWith("/operational-summary")) return Response.json(readyModel(R1_G05_ROLES.FINANCE).operational);
    if (url.endsWith("/closeout-receipt")) return Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE" } }, { status: 404 });
    if (url.endsWith("/financial-spine")) return Response.json(spine);
    if (url.endsWith("/finance/allocations") && options.method === "POST") {
      postCount += 1;
      postedBody = JSON.parse(options.body);
      return Response.json({
        allocation: {
          id: "allocation-canonical-result",
          bankFactResidualRial: 40_000_000,
          obligationResidualRial: 40_000_000,
        },
        decisionInvalidation: {
          invalidatedSnapshotId: SNAPSHOT_ID,
          invalidatedStateRevision: STATE_REVISION,
          requiresFreshFinancialSpineRead: true,
        },
      }, { status: 201 });
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const form = {
    dataset: { form: "allocation-create" },
    values: {
      allocationCandidateRef: candidate.candidateRef,
      amountRial: "100000001",
      reason: "synthetic same-snapshot allocation",
    },
    reportValidity: () => true,
  };
  const submitEvent = { target: { closest: () => form }, preventDefault() {} };
  try {
    const controller = createR1G05Controller({
      root,
      fetchImpl,
      now: () => "2099-01-01T00:00:00.000Z",
      randomUUID: () => "uuid-allocation",
      createObjectURL: () => "blob:test",
      revokeObjectURL() {},
      confirmImpl: () => true,
    });
    await controller.start();
    await controller.loadCycle("cycle-g05");
    await listeners.get("submit")(submitEvent);
    assert.equal(postCount, 0, "client blocks amount above either candidate residual");
    assert.match(root.html, /درخواست تأیید نشد/);

    await controller.loadCycle("cycle-g05");
    form.values.amountRial = "60000000";
    await listeners.get("submit")(submitEvent);
    assert.equal(postCount, 1);
    assert.deepEqual(postedBody, {
      bankFactId: candidate.bankFactId,
      obligationId: candidate.obligationId,
      allocationCandidateRef: candidate.candidateRef,
      amountRial: 60_000_000,
      reason: "synthetic same-snapshot allocation",
      expectedDecision: precondition("allocationCreate"),
    });
    assert.deepEqual(controller.state.recentFinance, { kind: "allocation", id: "allocation-canonical-result" });
    assert.equal(controller.state.stale, true);
    controller.destroy();
  } finally {
    globalThis.document = originalDocument;
    globalThis.FormData = OriginalFormData;
  }
});

test("closeout remains usable only on its complete fresh V4 gate and sends its exact expectedDecision", async () => {
  const listeners = new Map();
  const originalDocument = globalThis.document;
  const OriginalFormData = globalThis.FormData;
  globalThis.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  globalThis.FormData = class SyntheticFormData {
    constructor(form) { this.values = form.values; }
    get(name) { return this.values[name] ?? null; }
  };
  const root = {
    html: "", set innerHTML(value) { this.html = value; }, get innerHTML() { return this.html; },
    setAttribute() {}, querySelector() { return null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  let postedBody = null;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/role")) return Response.json({
      role: "ROLE-MANAGEMENT", subjectId: "subject-g05", membershipId: "membership-g05", organizationId: "organization-g05",
    });
    if (url.endsWith("/operational-summary")) return Response.json(readyModel(R1_G05_ROLES.MANAGEMENT).operational);
    if (url.endsWith("/closeout-receipt")) return Response.json({ error: { code: "R1_RESOURCE_UNAVAILABLE" } }, { status: 404 });
    if (url.endsWith("/financial-spine")) return Response.json(completeSpine());
    if (url.endsWith("/closeout") && options.method === "POST") {
      postedBody = JSON.parse(options.body);
      return Response.json({
        receipt: {
          id: "receipt-g05", ownershipCycleId: "cycle-g05", vehicleId: "vehicle-g05",
          closedOn: "2026-08-24", createdAt: "2026-08-24T06:00:00.000Z",
          financialSnapshotHash: "f".repeat(64),
        },
        decisionInvalidation: {
          invalidatedSnapshotId: SNAPSHOT_ID,
          invalidatedStateRevision: STATE_REVISION,
          requiresFreshFinancialSpineRead: true,
        },
      }, { status: 201 });
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const form = {
    dataset: { form: "closeout-create" },
    values: { closedOn: "2026-08-24" },
    reportValidity: () => true,
  };
  try {
    const controller = createR1G05Controller({
      root, fetchImpl, now: () => "2099-01-01T00:00:00.000Z", randomUUID: () => "uuid-closeout",
      createObjectURL: () => "blob:test", revokeObjectURL() {}, confirmImpl: () => true,
    });
    await controller.start();
    await controller.loadCycle("cycle-g05");
    const readyForm = root.html.match(/<form class="r1g05-form r1g05-form--compact" data-form="closeout-create"[\s\S]*?<\/form>/)?.[0];
    assert.doesNotMatch(readyForm, / disabled/);
    await listeners.get("submit")({ target: { closest: () => form }, preventDefault() {} });
    assert.deepEqual(postedBody, {
      closedOn: "2026-08-24",
      expectedDecision: precondition("closeout"),
    });
    assert.equal(controller.state.receipt.id, "receipt-g05");
    assert.match(root.html, /رسید نهایی/);
    assert.doesNotMatch(root.html, /data-form="closeout-create"/);
    controller.destroy();
  } finally {
    globalThis.document = originalDocument;
    globalThis.FormData = OriginalFormData;
  }
});

test("event correction preserves explicit revision/reason and concurrent retry requires a fresh canonical read", async () => {
  const listeners = new Map();
  const originalDocument = globalThis.document;
  const OriginalFormData = globalThis.FormData;
  globalThis.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  globalThis.FormData = class SyntheticFormData {
    constructor(form) { this.values = form.values; }
    get(name) { return this.values[name] ?? null; }
  };
  const root = {
    html: "", set innerHTML(value) { this.html = value; }, get innerHTML() { return this.html; },
    setAttribute() {}, querySelector() { return null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  const sourceEvent = eventFixture();
  const operational = {
    schemaVersion: "r1-g05-operational-summary-v1",
    summary: {
      ownershipCycleId: "cycle-g05", vehicleId: "vehicle-g05", vehicleName: "خودروی آزمون",
      cycleStatus: "OPEN",
      currentEvent: { id: sourceEvent.id, revision: sourceEvent.revision, title: sourceEvent.title,
        status: sourceEvent.status, task: sourceEvent.task },
    },
  };
  let conflict = true;
  let postedBody = null;
  let uuid = 0;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/role")) return Response.json({
      role: "ROLE-OPERATIONS", subjectId: "subject-g05", membershipId: "membership-g05", organizationId: "organization-g05",
    });
    if (url.endsWith("/operational-summary")) return Response.json(operational);
    if (url.endsWith("/events/event-g05") && options.method !== "POST") return Response.json({ event: sourceEvent });
    if (url.endsWith("/events/event-g05/corrections") && options.method === "POST") {
      postedBody = JSON.parse(options.body);
      if (conflict) return Response.json({
        error: { code: "R1_EVENT_CONCURRENT_CORRECTION", message: "concurrent" },
      }, { status: 409 });
      const corrected = eventFixture({
        revision: 3,
        title: postedBody.title,
        correctionReason: postedBody.correctionReason,
        projections: sourceEvent.projections.map((row) => ({ ...row, sourceRevision: 3 })),
      });
      return Response.json({ event: corrected, idempotentReplay: false });
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const form = {
    dataset: { form: "event-correct" },
    values: {
      eventId: "event-g05", expectedRevision: "2", title: "عنوان اصلاح‌شده",
      description: "شرح اصلاح‌شده", status: "DONE", correctionReason: "اصلاح مصنوعی آزمون",
    },
    reportValidity: () => true,
  };
  try {
    const controller = createR1G05Controller({
      root, fetchImpl, now: () => "2026-08-24T05:00:00.000Z",
      randomUUID: () => `uuid-correction-${++uuid}`,
      createObjectURL: () => "blob:test", revokeObjectURL() {}, confirmImpl: () => true,
    });
    await controller.start();
    await controller.loadCycle("cycle-g05");
    await listeners.get("submit")({ target: { closest: () => form }, preventDefault() {} });
    assert.equal(controller.state.phase, "error");
    assert.match(root.html, /نسخه رویداد تغییر کرده است/);
    assert.deepEqual(postedBody, {
      expectedRevision: 2,
      title: "عنوان اصلاح‌شده",
      description: "شرح اصلاح‌شده",
      status: "DONE",
      correctionReason: "اصلاح مصنوعی آزمون",
    });

    conflict = false;
    await listeners.get("click")({
      target: { closest: () => ({ dataset: { action: "retry-last" } }) },
    });
    assert.equal(controller.state.phase, "ready");
    assert.equal(controller.state.event.revision, 2);
    await listeners.get("submit")({ target: { closest: () => form }, preventDefault() {} });
    assert.equal(controller.state.event.revision, 3);
    assert.equal(controller.state.event.correctionReason, "اصلاح مصنوعی آزمون");
    assert.equal(validateProjectionContinuity(controller.state.event).valid, true);
    assert.equal(controller.state.stale, true);
    controller.destroy();
  } finally {
    globalThis.document = originalDocument;
    globalThis.FormData = OriginalFormData;
  }
});

test("static shell, routing, and traceability gate contain no pre-authority private shell or personal route grant", async () => {
  const [html, controller, worker, map] = await Promise.all([
    readFile(new URL("public/r1-g05-v20.html", ROOT), "utf8"),
    readFile(new URL("public/r1-g05-v20.js", ROOT), "utf8"),
    readFile(new URL("src/worker-v18.js", ROOT), "utf8"),
    readFile(new URL("docs/r1-g05-frontend-traceability-map.md", ROOT), "utf8"),
  ]);
  assert.doesNotMatch(html, /PG-MGT-001|PG-FIN-001|PG-OPS-001|CLOSE-G-GATE-001/);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.match(html, /<script type="module" src="\/r1-g05-v20\.js"><\/script>/);
  assert.match(worker, /R1_G05_PAGE_PATHS/);
  assert.match(worker, /currentActiveSubjectId/);
  assert.match(worker, /return assetResponse\(request, env, "\/r1-g05-v20\.html", true\)/);
  const g05Route = worker.slice(worker.indexOf("if (R1_G05_PAGE_PATHS.has(pathname))"), worker.indexOf("const userId =", worker.indexOf("if (R1_G05_PAGE_PATHS.has(pathname))")));
  assert.doesNotMatch(g05Route, /MANAGERS|FINANCE|OPERATIONS|KNOWN_USERS|fullName|username/);
  for (const personalName of ["pejman", "mobin", "alireza", "zahra", "amir", "dariush", "abolfazl", "yousef", "moslem"]) {
    assert.doesNotMatch(controller, new RegExp(`\\b${personalName}\\b`, "i"));
  }
  assert.match(map, /26 \+ 28 = 54/);
  assert.match(map, /`COR` is the non-destructive correction state/);
  assert.match(map, /`CLS` is the closeout state/);
  assert.match(map, /ROLE-MANAGEMENT/);
  assert.match(map, /ROLE-FINANCE/);
  assert.match(map, /ROLE-OPERATIONS/);
});

test("G05 HTML delivery accepts any active authenticated Subject and no unauthenticated request", async () => {
  const token = "synthetic-session-token";
  const digestBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  let binary = "";
  for (const byte of digestBytes) binary += String.fromCharCode(byte);
  const expectedHash = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const env = {
    DB: {
      prepare(sql) {
        assert.match(sql, /auth_sessions/);
        if (sql.includes("JOIN people")) assert.match(sql, /person\.active=1/);
        return {
          bind(hash) {
            return {
              async first() {
                return hash === expectedHash ? { person_id: "subject-added-after-freeze" } : null;
              },
            };
          },
        };
      },
    },
    ASSETS: {
      async fetch(request) {
        return new Response(`asset:${new URL(request.url).pathname}`, { status: 200, headers: { "content-type": "text/html" } });
      },
    },
  };
  const unauthenticated = await legacyWorker.fetch(new Request("https://cartable.example/r1-g05", { redirect: "manual" }), env, {});
  assert.equal(unauthenticated.status, 302);
  assert.equal(new URL(unauthenticated.headers.get("location")).pathname, "/");
  const unauthenticatedHtml = await legacyWorker.fetch(new Request("https://cartable.example/r1-g05-v20.html", { redirect: "manual" }), env, {});
  assert.equal(unauthenticatedHtml.status, 302);
  assert.equal(new URL(unauthenticatedHtml.headers.get("location")).pathname, "/");
  const authenticated = await legacyWorker.fetch(new Request("https://cartable.example/r1-g05-v20", {
    headers: { cookie: `parsacar_session=${token}` }, redirect: "manual",
  }), env, {});
  assert.equal(authenticated.status, 200);
  assert.equal(await authenticated.text(), "asset:/r1-g05-v20.html");
  assert.equal(authenticated.headers.get("cache-control"), "no-store, max-age=0");
});

test("committed browser evidence summarizer executes and computes a passing six-run matrix", async () => {
  const repositoryRoot = fileURLToPath(ROOT);
  const toolPath = path.join(repositoryRoot, "tools", "r1-g05-frontend-evidence.mjs");
  const candidateResult = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(candidateResult.status, 0, candidateResult.stderr);
  const candidateSha = candidateResult.stdout.trim();
  assert.match(candidateSha, /^[0-9a-f]{40}$/);

  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "r1-g05-summarizer-smoke-"));
  try {
    const browserRoot = path.join(temporaryRoot, "browser-evidence");
    const fixtureDirectory = path.join(browserRoot, "fixtures");
    const receiptDirectory = path.join(browserRoot, "receipts");
    const captureDirectory = path.join(browserRoot, "captures");
    const summaryPath = path.join(browserRoot, "computed", "browser-summary.json");
    const fixtureResult = spawnSync(process.execPath, [
      toolPath, "fixtures", fixtureDirectory, candidateSha,
    ], {
      cwd: repositoryRoot,
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(fixtureResult.status, 0, fixtureResult.stderr);

    const fixtureIndex = JSON.parse(await readFile(path.join(fixtureDirectory, "fixture-index.json"), "utf8"));
    assert.equal(fixtureIndex.candidateSha, candidateSha);
    await mkdir(receiptDirectory, { recursive: true });
    await mkdir(captureDirectory, { recursive: true });
    const expectedRuns = {
      "management-1440x900": { width: 1440, height: 900, role: "ROLE-MANAGEMENT", fixture: "synthetic-management-ready.html" },
      "finance-1280x720": { width: 1280, height: 720, role: "ROLE-FINANCE", fixture: "synthetic-finance-actions.html" },
      "finance-768x1024": { width: 768, height: 1024, role: "ROLE-FINANCE", fixture: "synthetic-finance-actions.html" },
      "finance-360x800": { width: 360, height: 800, role: "ROLE-FINANCE", fixture: "synthetic-finance-actions.html" },
      "operations-412x915": { width: 412, height: 915, role: "ROLE-OPERATIONS", fixture: "synthetic-operations-correction.html" },
      "forbidden-1280x720": { width: 1280, height: 720, role: "FORBIDDEN", fixture: "synthetic-forbidden-neutral.html" },
    };
    for (const [runKey, expected] of Object.entries(expectedRuns)) {
      const fixture = fixtureIndex.records.find((record) => record.file === expected.fixture);
      assert.ok(fixture, `fixture record missing for ${runKey}`);
      const captureBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
      const captureRelativePath = `captures/${runKey}.png`;
      await writeFile(path.join(captureDirectory, `${runKey}.png`), captureBytes);
      const financialTextMatches = [];
      const protectedIdentifierMatches = [];
      const receipt = {
        schemaVersion: "r1-g05-raw-browser-receipt-v2",
        runKey,
        candidateSha,
        candidateMeta: candidateSha,
        fixtureFile: expected.fixture,
        fixtureSha256: fixture.sha256,
        route: expected.fixture,
        role: expected.role,
        command: ["node-test", "summarizer-smoke", runKey],
        tool: { name: "node-test-synthetic-receipt", version: process.version },
        startedAt: new Date().toISOString(),
        finishedAt: new Date(Date.now() + 1_000).toISOString(),
        exitCode: 0,
        viewport: { width: expected.width, height: expected.height, deviceScaleFactor: 1 },
        metrics: {
          innerWidth: expected.width,
          innerHeight: expected.height,
          documentClientWidth: expected.width,
          documentClientHeight: expected.height,
          documentScrollWidth: expected.width,
          documentScrollHeight: expected.height,
          bodyClientWidth: expected.width,
          bodyClientHeight: expected.height,
          bodyScrollWidth: expected.width,
          bodyScrollHeight: expected.height,
          coreClientWidth: expected.width,
          coreScrollWidth: expected.width,
        },
        consoleMessages: [],
        pageErrors: [],
        unhandledRejections: [],
        dom: {
          mainCount: 1,
          financialTextMatches,
          protectedIdentifierMatches,
          existenceDistinctionCount: 0,
          neutralProbeHashes: ["same-neutral-main-hash", "same-neutral-main-hash"],
          financeControls: { obligationEnabled: true, bankEnabled: true, allocationEnabled: true },
        },
        capture: {
          relativePath: captureRelativePath,
          bytes: captureBytes.byteLength,
          sha256: createHash("sha256").update(captureBytes).digest("hex"),
        },
      };
      await writeFile(path.join(receiptDirectory, `${runKey}.browser.json`), `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
    }

    const summaryResult = spawnSync(process.execPath, [
      toolPath, "summarize", browserRoot, summaryPath, candidateSha,
    ], {
      cwd: repositoryRoot,
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(summaryResult.status, 0, summaryResult.stderr);
    const summary = JSON.parse(await readFile(summaryPath, "utf8"));
    assert.equal(summary.schemaVersion, "r1-g05-computed-browser-summary-v2");
    assert.equal(summary.candidateSha, candidateSha);
    assert.equal(summary.expectedRunCount, 6);
    assert.equal(summary.observedRunCount, 6);
    assert.equal(summary.ok, true);
    assert.deepEqual(summary.issues, []);
    assert.equal(summary.runs.every((run) => run.ok === true), true);
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
