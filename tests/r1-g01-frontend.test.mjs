import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  R1G01RequestError,
  assertDisjointCycleSources,
  createR1G01Controller,
  deriveCycleFinanceView,
  normalizeDossierEnvelope,
  renderR1G01App,
} from "../public/r1-g01-v1.js";
import { R1_G05_ROLES } from "../public/r1-g05-view-model.js";

const VEHICLE_ID = "vehicle-g01";
const VIN = "R1GLDNN0000000001";
const CYCLE_1 = "cycle-g01-1";
const CYCLE_2 = "cycle-g01-2";
const STATE_REVISION = `sha256:${"1".repeat(64)}`;
const SNAPSHOT_ID = `r1-g05-snapshot-${"2".repeat(64)}`;
const AUTHORIZATION_DECISION_REF = `r1-g05-authz-${"3".repeat(64)}`;

function urls(cycleId) {
  const id = encodeURIComponent(cycleId);
  return {
    operationalSummaryUrl: `/api/r1/g05/cycles/${id}/operational-summary`,
    financialSpineUrl: `/api/r1/g05/cycles/${id}/financial-spine`,
    closeoutReceiptUrl: `/api/r1/g05/cycles/${id}/closeout-receipt`,
  };
}

function dossierPayload() {
  return {
    schemaVersion: "r1-g01-lifetime-dossier-v1",
    vehicle: { id: VEHICLE_ID, name: "خودروی طلایی G01", fullVin: VIN },
    cycles: [
      { id: CYCLE_1, number: 1, openedOn: "2026-01-01", closedOn: "2026-01-20", status: "بسته", ...urls(CYCLE_1) },
      { id: CYCLE_2, number: 2, openedOn: "2026-02-01", closedOn: "2026-02-20", status: "بسته", ...urls(CYCLE_2) },
    ],
  };
}

function precondition(kind, cycleId) {
  return {
    readContractVersion: "r1-g05-financial-spine-read-v4",
    snapshotId: SNAPSHOT_ID,
    stateRevision: STATE_REVISION,
    authorizationDecisionRef: AUTHORIZATION_DECISION_REF,
    ownershipCycleId: cycleId,
    vehicleId: VEHICLE_ID,
    actionRef: `r1-g05-action-${kind}-${cycleId}`,
  };
}

function action(kind, cycleId, extra = {}) {
  return {
    actionRef: `r1-g05-action-${kind}-${cycleId}`,
    enabled: false,
    blockers: ["CYCLE_CLOSED"],
    precondition: precondition(kind, cycleId),
    ...extra,
  };
}

function traceRow(cycleId, economicRole, amountRial, overrides = {}) {
  const suffix = `${cycleId}-${economicRole}`;
  return {
    vehicleId: VEHICLE_ID,
    ownershipCycleId: cycleId,
    eventId: `event-${suffix}`,
    taskId: cycleId === CYCLE_1 ? (economicRole === "acquisition_cost" ? 1101 : economicRole === "direct_installed_part_cost" ? 1102 : 1103)
      : (economicRole === "acquisition_cost" ? 1201 : economicRole === "direct_installed_part_cost" ? 1202 : 1203),
    obligationId: `obligation-${suffix}`,
    evidenceAttachmentId: null,
    evidenceContentSha256: null,
    economicRole,
    economicSourceIdentity: `r1-g01:${suffix}`,
    saleId: economicRole === "sale_revenue" ? `sale-${cycleId}` : null,
    direction: economicRole === "sale_revenue" ? "receivable" : "payable",
    effectiveAmountRial: amountRial,
    allocatedAmountRial: amountRial,
    outstandingAmountRial: 0,
    settlementState: "settled",
    allocationId: `allocation-${suffix}`,
    partyId: `party-${suffix}`,
    canonicalPartyRole: economicRole === "sale_revenue" ? "customer" : "supplier",
    contextualPartyRole: economicRole === "sale_revenue" ? "debtor" : "creditor",
    partyBalanceRial: 0,
    inventoryMovementId: null,
    inventoryItemId: null,
    inventoryItemName: null,
    inventoryMovementType: null,
    inventoryQuantityEffect: null,
    bankFactId: `bank-${suffix}`,
    allocationAmountRial: amountRial,
    bankFactAmountRial: amountRial,
    bankFactResidualRial: 0,
    bankReconciliationState: "reconciled",
    ...overrides,
  };
}

function completeSpine(cycleId, { purchase, part, sale }) {
  const trace = [
    traceRow(cycleId, "acquisition_cost", purchase),
    traceRow(cycleId, "direct_installed_part_cost", part, {
      evidenceAttachmentId: `attachment-${cycleId}`,
      evidenceContentSha256: cycleId === CYCLE_1 ? "a".repeat(64) : "b".repeat(64),
      inventoryMovementId: cycleId === CYCLE_1 ? 9101 : 9201,
      inventoryItemId: 41,
      inventoryItemName: "قطعه مصنوعی G01",
      inventoryMovementType: "مصرف در خودرو",
      inventoryQuantityEffect: -1,
    }),
    traceRow(cycleId, "sale_revenue", sale),
  ];
  const directResult = sale - purchase - part;
  return {
    schemaVersion: "r1-g05-financial-spine-v2",
    readContractVersion: "r1-g05-financial-spine-read-v4",
    ownershipCycleId: cycleId,
    vehicleId: VEHICLE_ID,
    completeness: "COMPLETE",
    decisionContext: {
      asOf: "2026-03-01T00:00:00.000Z",
      readContractVersion: "r1-g05-financial-spine-read-v4",
      databaseSchemaVersion: "0037-r1-g01-two-cycle-isolation",
      stateRevision: STATE_REVISION,
      snapshotId: SNAPSHOT_ID,
      object: { kind: "ownership_cycle", vehicleId: VEHICLE_ID, ownershipCycleId: cycleId },
      authorization: { scopeKind: "ownership_cycle", decisionRef: AUTHORIZATION_DECISION_REF },
      readIntegrity: { status: "COMPLETE", issues: [] },
      businessReadiness: { status: "READY", blockers: [], legacyGateState: "READY" },
      closeoutReadiness: { status: "CLOSED", blockers: [] },
    },
    totals: {
      effectiveSaleRevenueRial: sale,
      acquisitionCostRial: purchase,
      directCostRial: part,
      vehicleProfitRial: directResult,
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
      obligationCreate: action("obligationCreate", cycleId, {
        canonical: { obligationTypes: [], eventCandidates: [], partyCandidates: [], evidenceCandidates: [], inventoryMovementCandidates: [] },
      }),
      syntheticPb01BankFactCreate: action("syntheticPb01BankFactCreate", cycleId, {
        canonical: { sourceKind: "SYNTHETIC_PB01", directions: ["inflow", "outflow"], account: null },
      }),
      allocationCreate: action("allocationCreate", cycleId, { candidates: [] }),
      closeout: action("closeout", cycleId),
    },
  };
}

function receiptPayload(cycleId, index) {
  return {
    receipt: {
      id: `closeout-g01-${index}`,
      vehicleId: VEHICLE_ID,
      ownershipCycleId: cycleId,
      closedOn: index === 1 ? "2026-01-20" : "2026-02-20",
      createdAt: `2026-0${index}-20T12:00:00.000Z`,
      financialSnapshotHash: String(index + 6).repeat(64),
    },
  };
}

function financeViews(dossier) {
  const first = deriveCycleFinanceView({
    vehicle: dossier.vehicle,
    cycle: dossier.cycles[0],
    spine: completeSpine(CYCLE_1, { purchase: 1_000_000_000, part: 20_000_000, sale: 1_150_000_000 }),
    receiptPayload: receiptPayload(CYCLE_1, 1),
    observedAt: "2026-03-01T00:00:00.000Z",
  });
  const second = deriveCycleFinanceView({
    vehicle: dossier.vehicle,
    cycle: dossier.cycles[1],
    spine: completeSpine(CYCLE_2, { purchase: 1_100_000_000, part: 30_000_000, sale: 1_300_000_000 }),
    receiptPayload: receiptPayload(CYCLE_2, 2),
    observedAt: "2026-03-01T00:00:00.000Z",
  });
  assertDisjointCycleSources([first, second]);
  return [first, second];
}

function operationalPayload(cycleId) {
  return {
    schemaVersion: "r1-g05-operational-summary-v1",
    summary: {
      vehicleId: VEHICLE_ID,
      ownershipCycleId: cycleId,
      vehicleName: "خودروی طلایی G01",
      cycleStatus: "بسته",
      currentEvent: {
        id: `event-current-${cycleId}`,
        revision: 1,
        title: `رویداد جاری ${cycleId}`,
        status: "DONE",
      },
    },
  };
}

function readyModel(role, dossier, views = [], selectedCycleId = null) {
  return {
    phase: "ready",
    role,
    subjectId: `subject-${role}`,
    membershipId: `membership-${role}`,
    organizationId: "organization-g01",
    vehicleId: VEHICLE_ID,
    dossier,
    financeViews: views,
    selectedCycleId,
    operational: selectedCycleId ? operationalPayload(selectedCycleId) : null,
    notice: null,
    retryAction: null,
  };
}

function fakeRoot() {
  const listeners = new Map();
  return {
    listeners,
    html: "",
    attributes: new Map(),
    set innerHTML(value) { this.html = value; },
    get innerHTML() { return this.html; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    querySelector() { return null; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
}

function authority(role) {
  return { role, subjectId: `subject-${role}`, membershipId: `membership-${role}`, organizationId: "organization-g01" };
}

test("standalone G01 shell is Persian RTL and contains no role-private data before authority", async () => {
  const html = await readFile(new URL("../public/r1-g01-v1.html", import.meta.url), "utf8");
  const worker = await readFile(new URL("../src/worker-v18.js", import.meta.url), "utf8");
  assert.match(html, /<html lang="fa" dir="rtl"(?:\s[^>]*)?>/);
  assert.match(html, /r1-friendly-context/);
  assert.match(html, /<script type="module" src="\/r1-g01-v1\.js"><\/script>/);
  assert.match(html, /href="\/r1-g05-v20\.css"/);
  assert.match(await readFile(new URL("../public/r1-g01-v1.js", import.meta.url), "utf8"), /name="name" maxlength="160"/);
  assert.doesNotMatch(html, /PG-DOS-001|DOS-T-CYCLES-001|PG-FTRACE-001|130000000|170000000/);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.match(worker, /return assetResponse\(request, env, "\/r1-g01-v1\.html", true\)/);
});

test("dossier validator accepts one asset with two ordered cycles and strips finance URLs for Operations", () => {
  const management = normalizeDossierEnvelope(dossierPayload(), { financeAllowed: true });
  assert.equal(management.vehicle.id, VEHICLE_ID);
  assert.equal(management.vehicle.fullVin, VIN);
  assert.deepEqual(management.cycles.map((row) => [row.id, row.number]), [[CYCLE_1, 1], [CYCLE_2, 2]]);
  assert.ok(management.cycles.every((row) => row.financialSpineUrl && row.closeoutReceiptUrl));

  const operations = normalizeDossierEnvelope(dossierPayload(), { financeAllowed: false });
  for (const row of operations.cycles) {
    assert.equal(Object.hasOwn(row, "financialSpineUrl"), false);
    assert.equal(Object.hasOwn(row, "closeoutReceiptUrl"), false);
  }
});

test("malformed, nonsequential, extra-field, and cross-scope dossier data fails closed", () => {
  const duplicate = dossierPayload();
  duplicate.cycles[1] = { ...duplicate.cycles[1], id: CYCLE_1 };
  assert.throws(() => normalizeDossierEnvelope(duplicate, { financeAllowed: true }), R1G01RequestError);

  const nonsequential = dossierPayload();
  nonsequential.cycles[1].number = 3;
  assert.throws(() => normalizeDossierEnvelope(nonsequential, { financeAllowed: true }), R1G01RequestError);

  const extraFinance = dossierPayload();
  extraFinance.cycles[0].profitRial = 130_000_000;
  assert.throws(() => normalizeDossierEnvelope(extraFinance, { financeAllowed: true }), R1G01RequestError);

  const wrongUrl = dossierPayload();
  wrongUrl.cycles[0].financialSpineUrl = `/api/r1/g05/cycles/${CYCLE_2}/financial-spine`;
  assert.throws(() => normalizeDossierEnvelope(wrongUrl, { financeAllowed: true }), R1G01RequestError);

  const timestampDate = dossierPayload();
  timestampDate.cycles[0].openedOn = "2026-01-01T00:00:00.000Z";
  assert.throws(() => normalizeDossierEnvelope(timestampDate, { financeAllowed: true }), R1G01RequestError);

  const longName = dossierPayload();
  longName.vehicle.name = "خ".repeat(161);
  assert.throws(() => normalizeDossierEnvelope(longName, { financeAllowed: true }), R1G01RequestError);

  const openPriorCycle = dossierPayload();
  openPriorCycle.cycles[0].closedOn = null;
  openPriorCycle.cycles[0].status = "فعال";
  assert.throws(() => normalizeDossierEnvelope(openPriorCycle, { financeAllowed: true }), R1G01RequestError);

  const statusMismatch = dossierPayload();
  statusMismatch.cycles[0].status = "فعال";
  assert.throws(() => normalizeDossierEnvelope(statusMismatch, { financeAllowed: true }), R1G01RequestError);

  const overlappingCycles = dossierPayload();
  overlappingCycles.cycles[1].openedOn = overlappingCycles.cycles[0].closedOn;
  assert.throws(() => normalizeDossierEnvelope(overlappingCycles, { financeAllowed: true }), R1G01RequestError);

  const dossier = normalizeDossierEnvelope(dossierPayload(), { financeAllowed: true });
  const crossScope = completeSpine(CYCLE_1, { purchase: 1_000_000_000, part: 20_000_000, sale: 1_150_000_000 });
  crossScope.vehicleId = "vehicle-other";
  assert.throws(() => deriveCycleFinanceView({ vehicle: dossier.vehicle, cycle: dossier.cycles[0], spine: crossScope,
    receiptPayload: receiptPayload(CYCLE_1, 1) }), R1G01RequestError);
});

test("financial trace requires cycle-owned task, sale, and closeout provenance", () => {
  const dossier = normalizeDossierEnvelope(dossierPayload(), { financeAllowed: true });
  const cycle1Amounts = { purchase: 1_000_000_000, part: 20_000_000, sale: 1_150_000_000 };
  const cycle2Amounts = { purchase: 1_100_000_000, part: 30_000_000, sale: 1_300_000_000 };
  const deriveFirst = (spine, receipt = receiptPayload(CYCLE_1, 1)) => deriveCycleFinanceView({
    vehicle: dossier.vehicle, cycle: dossier.cycles[0], spine, receiptPayload: receipt,
  });

  const missingTask = completeSpine(CYCLE_1, cycle1Amounts);
  missingTask.trace[0].taskId = 0;
  assert.throws(() => deriveFirst(missingTask), (error) => error?.code === "R1_G01_TRACE_TASK_INVALID");

  const missingSale = completeSpine(CYCLE_1, cycle1Amounts);
  missingSale.trace.find((row) => row.economicRole === "sale_revenue").saleId = null;
  assert.throws(() => deriveFirst(missingSale), (error) => error?.code === "R1_G01_TRACE_SALE_INVALID");

  const misplacedSale = completeSpine(CYCLE_1, cycle1Amounts);
  misplacedSale.trace.find((row) => row.economicRole === "acquisition_cost").saleId = "sale-wrong-role";
  assert.throws(() => deriveFirst(misplacedSale), (error) => error?.code === "R1_G01_TRACE_SALE_INVALID");

  const wrongCloseout = receiptPayload(CYCLE_1, 1);
  wrongCloseout.receipt.closedOn = "2026-01-19";
  assert.throws(() => deriveFirst(completeSpine(CYCLE_1, cycle1Amounts), wrongCloseout),
    (error) => error?.code === "R1_G01_CLOSEOUT_SCOPE_INVALID");
  assert.throws(() => deriveFirst(completeSpine(CYCLE_1, cycle1Amounts), null),
    (error) => error?.code === "R1_G01_CLOSEOUT_SCOPE_INVALID");

  const first = deriveFirst(completeSpine(CYCLE_1, cycle1Amounts));
  const sharedTaskSpine = completeSpine(CYCLE_2, cycle2Amounts);
  sharedTaskSpine.trace[0].taskId = first.spine.trace[0].taskId;
  const sharedTask = deriveCycleFinanceView({ vehicle: dossier.vehicle, cycle: dossier.cycles[1],
    spine: sharedTaskSpine, receiptPayload: receiptPayload(CYCLE_2, 2) });
  assert.throws(() => assertDisjointCycleSources([first, sharedTask]),
    (error) => error?.code === "R1_G01_CROSS_CYCLE_SOURCE_LEAKAGE");

  const sharedSaleSpine = completeSpine(CYCLE_2, cycle2Amounts);
  sharedSaleSpine.trace.find((row) => row.economicRole === "sale_revenue").saleId = `sale-${CYCLE_1}`;
  const sharedSale = deriveCycleFinanceView({ vehicle: dossier.vehicle, cycle: dossier.cycles[1],
    spine: sharedSaleSpine, receiptPayload: receiptPayload(CYCLE_2, 2) });
  assert.throws(() => assertDisjointCycleSources([first, sharedSale]),
    (error) => error?.code === "R1_G01_CROSS_CYCLE_SOURCE_LEAKAGE");
});

test("Management and Finance render exact 130m/170m per-cycle results with disjoint source IDs and no lifetime sum", () => {
  const dossier = normalizeDossierEnvelope(dossierPayload(), { financeAllowed: true });
  const views = financeViews(dossier);
  assert.deepEqual(views.map((row) => row.directResultRial), [130_000_000, 170_000_000]);
  assert.equal(new Set(views[0].sourceIds.filter((id) => views[1].sourceIds.includes(id))).size, 0);
  assert.ok(views.every((view) => view.sourceIds.some((id) => id.startsWith("task:"))));
  assert.ok(views.every((view) => view.sourceIds.some((id) => id.startsWith("sale:"))));

  for (const role of [R1_G05_ROLES.MANAGEMENT, R1_G05_ROLES.FINANCE]) {
    const html = renderR1G01App(readyModel(role, dossier, views));
    assert.match(html, /id="PG-DOS-001"/);
    assert.match(html, /id="DOS-T-CYCLES-001"/);
    assert.match(html, /۱۳۰[٬,]۰۰۰[٬,]۰۰۰ ریال/);
    assert.match(html, /۱۷۰[٬,]۰۰۰[٬,]۰۰۰ ریال/);
    assert.match(html, new RegExp(`event-${CYCLE_1}-acquisition_cost`));
    assert.match(html, new RegExp(`event-${CYCLE_2}-acquisition_cost`));
    assert.doesNotMatch(html, /نتیجه (کل|عمر)|۳۰۰[٬,]۰۰۰[٬,]۰۰۰ ریال/);
    if (role === R1_G05_ROLES.MANAGEMENT) assert.match(html, /data-form="vehicle-acquire"/);
    else assert.doesNotMatch(html, /data-form="vehicle-acquire"/);
  }

  const selected = renderR1G01App(readyModel(R1_G05_ROLES.MANAGEMENT, dossier, views, CYCLE_1));
  const trace = selected.slice(selected.indexOf('id="PG-FTRACE-001"'));
  assert.match(trace, /id="PG-CYC-001"|id="FTR-T-COST-001"/);
  assert.match(trace, new RegExp(`event-${CYCLE_1}-sale_revenue`));
  assert.doesNotMatch(trace, new RegExp(`event-${CYCLE_2}-`));
  assert.match(trace, /id="PG-CLOSE-001"/);
  assert.match(trace, /closeout-g01-1/);
  assert.doesNotMatch(trace, /closeout-g01-2/);
});

test("Operations renders only nonfinancial dossier/cycle context", () => {
  const dossier = normalizeDossierEnvelope(dossierPayload(), { financeAllowed: false });
  const html = renderR1G01App(readyModel(R1_G05_ROLES.OPERATIONS, dossier, [], CYCLE_1));
  assert.match(html, /id="PG-DOS-001"/);
  assert.match(html, /id="DOS-T-CYCLES-001"/);
  assert.match(html, /id="PG-CYC-001"/);
  assert.match(html, /id="OPS-T-CYCLE-001"/);
  assert.doesNotMatch(html, /PG-FTRACE-001|PG-CLOSE-001|FTR-T-|ریال|نتیجه مستقیم|شناسه‌های منبع|تعهد|واقعیت بانکی|تخصیص|party-|bank-|allocation-|closeout-/i);
});

test("Operations controller makes zero finance/receipt requests and clears malformed dossier state", async () => {
  const root = fakeRoot();
  const calls = [];
  let malformed = false;
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === "/api/r1/g05/role") return Response.json(authority(R1_G05_ROLES.OPERATIONS));
    if (url === `/api/r1/g01/vehicles/${VEHICLE_ID}/dossier`) {
      const payload = dossierPayload();
      if (malformed) payload.cycles[1].number = 7;
      return Response.json(payload);
    }
    if (url.endsWith("/operational-summary")) return Response.json(operationalPayload(CYCLE_1));
    throw new Error(`unexpected request ${url}`);
  };
  const controller = createR1G01Controller({ root, fetchImpl, randomUUID: () => "ops", confirmImpl: () => true });
  await controller.start();
  await controller.loadDossier(VEHICLE_ID);
  assert.equal(controller.state.dossier.cycles.length, 2);
  assert.equal(calls.filter((url) => /financial-spine|closeout-receipt/.test(url)).length, 0);
  await controller.openCycle(CYCLE_1);
  assert.equal(controller.state.operational.summary.ownershipCycleId, CYCLE_1);
  assert.equal(calls.filter((url) => /financial-spine|closeout-receipt/.test(url)).length, 0);
  assert.doesNotMatch(root.html, /PG-FTRACE-001|ریال|bank-|allocation-|closeout-/i);

  malformed = true;
  await controller.loadDossier(VEHICLE_ID);
  assert.equal(controller.state.phase, "error");
  assert.equal(controller.state.dossier, null);
  assert.equal(controller.state.vehicleId, null);
  assert.doesNotMatch(root.html, new RegExp(`${CYCLE_1}|${CYCLE_2}|${VIN}`));
  controller.destroy();
});

test("cycle refresh rejects status drift and retry retains the captured vehicle target", async () => {
  const root = fakeRoot();
  let operationalMode = "failure";
  const fetchImpl = async (url) => {
    if (url === "/api/r1/g05/role") return Response.json(authority(R1_G05_ROLES.OPERATIONS));
    if (url === `/api/r1/g01/vehicles/${VEHICLE_ID}/dossier`) return Response.json(dossierPayload());
    if (url === urls(CYCLE_1).operationalSummaryUrl) {
      if (operationalMode === "failure") {
        return Response.json({ error: { code: "R1_TEST_TRANSIENT" } }, { status: 500 });
      }
      const payload = operationalPayload(CYCLE_1);
      if (operationalMode === "mismatch") payload.summary.cycleStatus = "فعال";
      return Response.json(payload);
    }
    throw new Error(`unexpected request ${url}`);
  };
  const controller = createR1G01Controller({ root, fetchImpl, randomUUID: () => "retry", confirmImpl: () => true });
  await controller.start();
  await controller.loadDossier(VEHICLE_ID);
  await controller.openCycle(CYCLE_1);
  assert.equal(controller.state.phase, "error");
  assert.equal(controller.state.vehicleId, null);
  assert.equal(typeof controller.state.retryAction, "function");

  operationalMode = "success";
  await controller.state.retryAction();
  assert.equal(controller.state.phase, "ready");
  assert.equal(controller.state.vehicleId, VEHICLE_ID);
  assert.equal(controller.state.dossier.vehicle.id, VEHICLE_ID);

  operationalMode = "mismatch";
  await controller.openCycle(CYCLE_1);
  assert.equal(controller.state.phase, "error");
  assert.equal(controller.state.dossier, null);
  assert.doesNotMatch(root.html, new RegExp(`${CYCLE_1}|${CYCLE_2}|${VIN}`));
  controller.destroy();
});

test("Finance controller refreshes a coherent dossier, spine, receipt, and operational bundle on cycle open", async () => {
  const root = fakeRoot();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === "/api/r1/g05/role") return Response.json(authority(R1_G05_ROLES.FINANCE));
    if (url === `/api/r1/g01/vehicles/${VEHICLE_ID}/dossier`) return Response.json(dossierPayload());
    if (url === urls(CYCLE_1).financialSpineUrl) return Response.json(completeSpine(CYCLE_1,
      { purchase: 1_000_000_000, part: 20_000_000, sale: 1_150_000_000 }));
    if (url === urls(CYCLE_2).financialSpineUrl) return Response.json(completeSpine(CYCLE_2,
      { purchase: 1_100_000_000, part: 30_000_000, sale: 1_300_000_000 }));
    if (url === urls(CYCLE_1).closeoutReceiptUrl) return Response.json(receiptPayload(CYCLE_1, 1));
    if (url === urls(CYCLE_2).closeoutReceiptUrl) return Response.json(receiptPayload(CYCLE_2, 2));
    if (url === urls(CYCLE_1).operationalSummaryUrl) return Response.json(operationalPayload(CYCLE_1));
    throw new Error(`unexpected request ${url}`);
  };
  const controller = createR1G01Controller({ root, fetchImpl, now: () => "2026-03-01T00:00:00.000Z",
    randomUUID: () => "finance", confirmImpl: () => true });
  await controller.start();
  await controller.loadDossier(VEHICLE_ID);
  assert.equal(controller.state.phase, "ready");
  assert.deepEqual(controller.state.financeViews.map((view) => view.directResultRial), [130_000_000, 170_000_000]);
  for (const cycleId of [CYCLE_1, CYCLE_2]) {
    assert.equal(calls.filter((url) => url === urls(cycleId).financialSpineUrl).length, 1);
    assert.equal(calls.filter((url) => url === urls(cycleId).closeoutReceiptUrl).length, 1);
  }
  await controller.openCycle(CYCLE_1);
  assert.equal(controller.state.selectedCycleId, CYCLE_1);
  assert.equal(controller.state.operational.summary.cycleStatus, "بسته");
  assert.equal(calls.filter((url) => url === `/api/r1/g01/vehicles/${VEHICLE_ID}/dossier`).length, 2);
  for (const cycleId of [CYCLE_1, CYCLE_2]) {
    assert.equal(calls.filter((url) => url === urls(cycleId).financialSpineUrl).length, 2);
    assert.equal(calls.filter((url) => url === urls(cycleId).closeoutReceiptUrl).length, 2);
  }
  assert.match(root.html, /۱۳۰[٬,]۰۰۰[٬,]۰۰۰ ریال/);
  assert.match(root.html, /۱۷۰[٬,]۰۰۰[٬,]۰۰۰ ریال/);
  controller.destroy();
});

test("Management acquisition command sends exact explicit input with an idempotency key, then reloads the one asset dossier", async () => {
  const root = fakeRoot();
  const posts = [];
  const fetchImpl = async (url, options = {}) => {
    if (url === "/api/r1/g05/role") return Response.json(authority(R1_G05_ROLES.MANAGEMENT));
    if (url === "/api/r1/g01/vehicle-assets" && options.method === "POST") {
      posts.push({ body: JSON.parse(options.body), key: options.headers.get("Idempotency-Key") });
      return Response.json({
        vehicle: { id: VEHICLE_ID, name: "خودروی طلایی G01", fullVin: VIN },
        cycle: { id: CYCLE_2, number: 2, openedOn: "2026-02-01", closedOn: null, status: "فعال" },
        reacquiredExistingAsset: true,
        idempotentReplay: false,
      }, { status: 201 });
    }
    if (url === `/api/r1/g01/vehicles/${VEHICLE_ID}/dossier`) return Response.json(dossierPayload());
    if (url === urls(CYCLE_1).financialSpineUrl) return Response.json(completeSpine(CYCLE_1,
      { purchase: 1_000_000_000, part: 20_000_000, sale: 1_150_000_000 }));
    if (url === urls(CYCLE_2).financialSpineUrl) return Response.json(completeSpine(CYCLE_2,
      { purchase: 1_100_000_000, part: 30_000_000, sale: 1_300_000_000 }));
    if (url === urls(CYCLE_1).closeoutReceiptUrl) return Response.json(receiptPayload(CYCLE_1, 1));
    if (url === urls(CYCLE_2).closeoutReceiptUrl) return Response.json(receiptPayload(CYCLE_2, 2));
    throw new Error(`unexpected request ${url}`);
  };
  const controller = createR1G01Controller({ root, fetchImpl, randomUUID: () => "fixed-uuid", confirmImpl: () => true });
  await controller.start();
  await assert.rejects(controller.acquireVehicle({ fullVin: VIN, name: "خ".repeat(161), openedOn: "2026-02-01" }),
    (error) => error?.code === "R1_G01_VEHICLE_NAME_INVALID");
  await assert.rejects(controller.acquireVehicle({ fullVin: VIN, name: "خودروی طلایی G01",
    openedOn: "2026-02-01T00:00:00.000Z" }), (error) => error?.code === "R1_G01_OPENED_ON_INVALID");
  assert.equal(posts.length, 0);
  const result = await controller.acquireVehicle({ fullVin: VIN, name: "خودروی طلایی G01", openedOn: "2026-02-01" });
  assert.equal(result.reacquiredExistingAsset, true);
  assert.deepEqual(posts, [{
    body: { fullVin: VIN, name: "خودروی طلایی G01", openedOn: "2026-02-01" },
    key: "r1-g01-ui-fixed-uuid",
  }]);
  assert.equal(controller.state.dossier.vehicle.id, VEHICLE_ID);
  assert.equal(controller.state.dossier.cycles.length, 2);
  assert.match(root.html, /همان Vehicle Asset حفظ شد و دوره 2 ایجاد شد/);
  controller.destroy();
});
