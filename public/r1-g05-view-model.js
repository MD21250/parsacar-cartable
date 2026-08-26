export const R1_G05_ROLES = Object.freeze({
  MANAGEMENT: "ROLE-MANAGEMENT",
  FINANCE: "ROLE-FINANCE",
  OPERATIONS: "ROLE-OPERATIONS",
  TECH_ASSIGNED: "ROLE-TECH-ASSIGNED",
  SELF_SERVICE: "ROLE-SELF-SERVICE",
});

export const R1_G05_FINANCIAL_READ_CONTRACT_VERSION = "r1-g05-financial-spine-read-v4";
export const R1_G05_FINANCIAL_SCHEMA_VERSION = "r1-g05-financial-spine-v2";

const REQUIRED_PROJECTION_KINDS = Object.freeze([
  "vehicle_dossier",
  "ownership_cycle",
  "yearbook",
]);
const MATERIAL_ACTION_KINDS = Object.freeze([
  "obligationCreate",
  "syntheticPb01BankFactCreate",
  "allocationCreate",
  "closeout",
]);
const DECISION_PRECONDITION_FIELDS = Object.freeze([
  "readContractVersion",
  "snapshotId",
  "stateRevision",
  "authorizationDecisionRef",
  "ownershipCycleId",
  "vehicleId",
  "actionRef",
]);

export const R1_G05_CAPABILITIES = Object.freeze({
  ACCESS: "r1.g05.access",
  EVENT_CREATE: "r1.g05.event.create",
  EVENT_READ: "r1.g05.event.read",
  EVENT_CORRECT: "r1.g05.event.correct",
  EVENT_ASSIGN_ANY: "r1.g05.event.assign_any",
  ATTACHMENT_OPERATIONAL_WRITE: "r1.g05.attachment.operational.write",
  ATTACHMENT_OPERATIONAL_READ: "r1.g05.attachment.operational.read",
  ATTACHMENT_FINANCIAL_WRITE: "r1.g05.attachment.financial.write",
  ATTACHMENT_FINANCIAL_READ: "r1.g05.attachment.financial.read",
  FINANCE_WRITE: "r1.g05.finance.write",
  FINANCE_READ: "r1.g05.finance.read",
  CLOSEOUT_CREATE: "r1.g05.closeout.create",
});

const MANAGEMENT_CAPABILITIES = Object.freeze(Object.values(R1_G05_CAPABILITIES));
const FINANCE_CAPABILITIES = Object.freeze([
  R1_G05_CAPABILITIES.ACCESS,
  R1_G05_CAPABILITIES.EVENT_READ,
  R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
  R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_READ,
  R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_WRITE,
  R1_G05_CAPABILITIES.FINANCE_READ,
  R1_G05_CAPABILITIES.FINANCE_WRITE,
]);
const OPERATIONS_CAPABILITIES = Object.freeze([
  R1_G05_CAPABILITIES.ACCESS,
  R1_G05_CAPABILITIES.EVENT_CREATE,
  R1_G05_CAPABILITIES.EVENT_READ,
  R1_G05_CAPABILITIES.EVENT_CORRECT,
  R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ,
  R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_WRITE,
]);

export const ROLE_CAPABILITY_MIRROR = Object.freeze({
  [R1_G05_ROLES.MANAGEMENT]: MANAGEMENT_CAPABILITIES,
  [R1_G05_ROLES.FINANCE]: FINANCE_CAPABILITIES,
  [R1_G05_ROLES.OPERATIONS]: OPERATIONS_CAPABILITIES,
  [R1_G05_ROLES.TECH_ASSIGNED]: Object.freeze([]),
  [R1_G05_ROLES.SELF_SERVICE]: Object.freeze([]),
});

export const FROZEN_COMPONENT_IDS = Object.freeze([
  "PG-MGT-001", "PG-FIN-001", "PG-OPS-001", "PG-TECH-001", "PG-SELF-001",
  "PG-DOS-001", "PG-CYC-001", "PG-YEAR-001", "PG-EVENT-001", "PG-ATT-001",
  "PG-FTRACE-001", "PG-CLOSE-001", "PG-PARTY-001", "PG-FORBID-001",
  "MGT-Q-CLOSE-001", "MGT-Q-FIN-001", "MGT-Q-OPS-001", "MGT-T-CYCLE-001",
  "MGT-C-PROFIT-001", "MGT-C-PARTY-001", "MGT-W-YEAR-001",
  "FIN-Q-BANK-001", "FIN-Q-OBL-001", "FIN-Q-ALLOC-001", "FIN-Q-PARTY-001",
  "FIN-Q-COST-001", "FIN-Q-EVID-001", "FIN-T-RECON-001",
  "OPS-Q-TODAY-001", "OPS-Q-BLOCK-001", "OPS-Q-EVID-001", "OPS-T-CYCLE-001",
  "OPS-W-YEAR-001", "OPS-A-EVENT-001",
  "TECH-Q-MINE-001", "TECH-D-WORK-001", "TECH-A-EVID-001",
  "SELF-Q-MINE-001", "SELF-D-ITEM-001", "SELF-A-RESP-001",
  "DOS-T-CYCLES-001", "CYC-T-TIMELINE-001", "YEAR-T-DAY-001", "EVENT-D-CORE-001",
  "ATT-D-EVID-001", "FTR-B-SPINE-001", "FTR-T-COST-001", "FTR-T-OBL-001",
  "FTR-T-BANK-001", "FTR-T-PARTY-001", "FTR-T-INV-001", "FTR-D-EVID-001",
  "CLOSE-G-GATE-001", "PARTY-T-BAL-001",
]);

export const IN_SCOPE_COMPONENT_IDS = Object.freeze([
  "PG-MGT-001", "PG-FIN-001", "PG-OPS-001", "PG-CYC-001", "PG-EVENT-001",
  "PG-ATT-001", "PG-FTRACE-001", "PG-CLOSE-001", "PG-FORBID-001",
  "MGT-Q-CLOSE-001", "MGT-C-PROFIT-001", "FIN-Q-OBL-001", "FIN-Q-BANK-001",
  "FIN-Q-ALLOC-001", "OPS-A-EVENT-001", "CYC-T-TIMELINE-001", "EVENT-D-CORE-001",
  "ATT-D-EVID-001", "FTR-B-SPINE-001", "FTR-T-COST-001", "FTR-T-OBL-001",
  "FTR-T-BANK-001", "FTR-T-PARTY-001", "FTR-T-INV-001", "FTR-D-EVID-001",
  "CLOSE-G-GATE-001",
]);

export const EXCLUDED_COMPONENT_IDS = Object.freeze(
  FROZEN_COMPONENT_IDS.filter((id) => !IN_SCOPE_COMPONENT_IDS.includes(id)),
);

const ROLE_LABELS = Object.freeze({
  [R1_G05_ROLES.MANAGEMENT]: "مدیریت",
  [R1_G05_ROLES.FINANCE]: "مالی",
  [R1_G05_ROLES.OPERATIONS]: "عملیات",
});

const ROLE_PAGE_IDS = Object.freeze({
  [R1_G05_ROLES.MANAGEMENT]: "PG-MGT-001",
  [R1_G05_ROLES.FINANCE]: "PG-FIN-001",
  [R1_G05_ROLES.OPERATIONS]: "PG-OPS-001",
});

const ROLE_WORKSPACE_TITLES = Object.freeze({
  [R1_G05_ROLES.MANAGEMENT]: "میز کار بستن مالی دوره",
  [R1_G05_ROLES.FINANCE]: "میز کار تسویه و ردگیری دوره",
  [R1_G05_ROLES.OPERATIONS]: "میز کار رویداد و مدرک دوره",
});

const SAFE_ERROR_COPY = Object.freeze({
  R1_EVENT_CONCURRENT_CORRECTION: "نسخه رویداد تغییر کرده است. ابتدا اطلاعات تازه را دریافت کنید.",
  R1_ATTACHMENT_FINALIZE_PENDING: "فایل دریافت شد و تکمیل ثبت با تکرار همین درخواست ادامه می‌یابد.",
  R1_ATTACHMENT_INTEGRITY_FAILED: "صحت پیوست تأیید نشد. فایل نمایش داده نمی‌شود.",
  R1_CLOSEOUT_BLOCKED: "بستن دوره هنوز مجاز نیست. موانع کنترل‌شده را دوباره بررسی کنید.",
  R1_CLOSEOUT_BLOCKED_CURRENT_STATE: "وضعیت مالی هنگام ثبت تغییر کرده است. داده تازه را دریافت کنید.",
  R1_IDEMPOTENCY_KEY_REUSED: "درخواست با نسخه ذخیره‌شده سازگار نیست. اطلاعات را تازه کنید.",
  R1_ALLOCATION_EXCEEDS_RESIDUAL: "مبلغ تخصیص از مانده مجاز بیشتر است.",
  R1_DECISION_SNAPSHOT_STALE: "snapshot تصمیم مالی تغییر کرده است. خواندن تازه لازم است.",
  R1_DECISION_SCOPE_MISMATCH: "دامنه تصمیم مالی با دوره جاری منطبق نیست. داده تازه دریافت کنید.",
  R1_ALLOCATION_CANDIDATE_MISMATCH: "زوج تخصیص دیگر متعلق به snapshot جاری نیست. داده تازه دریافت کنید.",
  R1_ACTION_NOT_AVAILABLE: "این اقدام در تصمیم canonical جاری فعال نیست.",
  R1_DECISION_PRECONDITION_REQUIRED: "پیش‌شرط authoritative تصمیم Backend در دسترس نیست.",
  R1_CANONICAL_CONFLICT: "درخواست با حقیقت پایدار موجود تعارض دارد.",
  R1_POST_CLOSE_MUTATION_FORBIDDEN: "تغییر عادی پس از بستن مالی مجاز نیست.",
});

const CLOSEOUT_BLOCKER_LABELS = Object.freeze({
  INCOMPLETE_FINANCIAL_SPINE: "زنجیره مالی کامل نیست",
  UNRESOLVED_MATERIAL_FINANCE: "موضوع مالی بااهمیت حل‌نشده وجود دارد",
  DIRECT_COST_EVIDENCE_GAP: "شاهد هزینه مستقیم کامل نیست",
  DIRECT_COST_INVENTORY_EFFECT_GAP: "اثر انبار هزینه مستقیم کامل نیست",
  PARTY_BALANCE_RESIDUAL: "مانده طرف حساب صفر نیست",
  PENDING_ATTACHMENT_RECOVERY: "بازیابی پیوست تکمیل نشده است",
  UNTRACED_CANONICAL_FINANCE: "رکورد مالی بدون ردگیری canonical وجود دارد",
  BANK_FACT_RESIDUAL: "مانده واقعیت بانکی صفر نیست",
});

const STAGE_LABELS = Object.freeze([
  ["vehicle", "خودرو"],
  ["cycle", "دوره مالکیت"],
  ["event", "رویداد اقتصادی"],
  ["party", "طرف حساب"],
  ["obligation", "تعهد"],
  ["bank", "واقعیت بانکی"],
  ["allocation", "تخصیص"],
  ["settlement", "تسویه"],
  ["cost", "هزینه / درآمد مؤثر"],
  ["profit", "نتیجه دوره"],
  ["partyBalance", "مانده طرف حساب"],
  ["closeout", "بستن دوره"],
]);

const HTML_ESCAPE = Object.freeze({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;",
});

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => HTML_ESCAPE[character]);
}

export function capabilitiesForRole(role) {
  return ROLE_CAPABILITY_MIRROR[role] ?? Object.freeze([]);
}

export function hasMirroredCapability(role, capability) {
  return capabilitiesForRole(role).includes(capability);
}

export function isEnabledRole(role) {
  return role === R1_G05_ROLES.MANAGEMENT
    || role === R1_G05_ROLES.FINANCE
    || role === R1_G05_ROLES.OPERATIONS;
}

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? "نامشخص";
}

export function safeErrorCopy(code) {
  return SAFE_ERROR_COPY[code] ?? "درخواست تأیید نشد. اطلاعات حساس پاک شد؛ دوباره تلاش کنید.";
}

export function deriveCloseoutBlockers(totals, completeness) {
  const blockers = [];
  if (completeness !== "COMPLETE") blockers.push("INCOMPLETE_FINANCIAL_SPINE");
  if (!totals || totals.unresolvedMaterialCount !== 0) blockers.push("UNRESOLVED_MATERIAL_FINANCE");
  if (!totals || totals.evidenceGapCount !== 0) blockers.push("DIRECT_COST_EVIDENCE_GAP");
  if (!totals || totals.inventoryEffectGapCount !== 0 || totals.inventoryEffectCount === 0) {
    blockers.push("DIRECT_COST_INVENTORY_EFFECT_GAP");
  }
  if (!totals || totals.partyBalanceResidualRial !== 0) blockers.push("PARTY_BALANCE_RESIDUAL");
  if (!totals || totals.pendingAttachmentCount !== 0) blockers.push("PENDING_ATTACHMENT_RECOVERY");
  if (!totals || totals.untracedFinanceCount !== 0) blockers.push("UNTRACED_CANONICAL_FINANCE");
  if (!totals || totals.bankFactResidualRial !== 0) blockers.push("BANK_FACT_RESIDUAL");
  return blockers;
}

function isSafeInteger(value) {
  return Number.isSafeInteger(value);
}

function isNonNegativeInteger(value) {
  return isSafeInteger(value) && value >= 0;
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validTraceRow(row) {
  const baseValid = row && hasText(row.vehicleId) && hasText(row.ownershipCycleId) && hasText(row.eventId)
    && hasText(row.obligationId) && hasText(row.economicRole) && hasText(row.economicSourceIdentity)
    && hasText(row.direction) && isNonNegativeInteger(row.effectiveAmountRial)
    && isNonNegativeInteger(row.allocatedAmountRial) && isNonNegativeInteger(row.outstandingAmountRial)
    && hasText(row.settlementState) && hasText(row.partyId) && hasText(row.canonicalPartyRole)
    && hasText(row.contextualPartyRole) && isSafeInteger(row.partyBalanceRial);
  const obligationMathValid = baseValid
    && row.effectiveAmountRial === row.allocatedAmountRial + row.outstandingAmountRial;
  const hasAllocation = row?.allocationId != null || row?.allocationAmountRial != null || row?.bankFactId != null;
  const allocationValid = !hasAllocation || (hasText(row.allocationId)
    && isNonNegativeInteger(row.allocationAmountRial) && hasText(row.bankFactId));
  const hasBank = hasAllocation || row?.bankFactAmountRial != null
    || row?.bankFactResidualRial != null || row?.bankReconciliationState != null;
  const bankValid = !hasBank || (hasText(row.bankFactId) && isNonNegativeInteger(row.bankFactAmountRial)
    && isNonNegativeInteger(row.bankFactResidualRial) && row.bankFactResidualRial <= row.bankFactAmountRial
    && hasText(row.bankReconciliationState));
  const hasInventory = row?.inventoryMovementId != null || row?.inventoryItemId != null
    || row?.inventoryItemName != null || row?.inventoryMovementType != null
    || row?.inventoryQuantityEffect != null;
  const inventoryValid = !hasInventory || (Number.isSafeInteger(row.inventoryMovementId)
    && Number.isSafeInteger(row.inventoryItemId) && hasText(row.inventoryItemName)
    && hasText(row.inventoryMovementType) && isSafeInteger(row.inventoryQuantityEffect));
  const hasEvidence = row?.evidenceAttachmentId != null || row?.evidenceContentSha256 != null;
  const evidenceValid = !hasEvidence || (hasText(row.evidenceAttachmentId)
    && /^[0-9a-f]{64}$/i.test(String(row.evidenceContentSha256 || "")));
  return Boolean(obligationMathValid && allocationValid && bankValid && inventoryValid && evidenceValid);
}

function directCostEvidenceComplete(trace) {
  const directRows = uniqueRows(trace.filter((row) => row.economicRole === "direct_installed_part_cost"), "obligationId");
  return directRows.length > 0 && directRows.every((row) => hasText(row.evidenceAttachmentId)
    && /^[0-9a-f]{64}$/i.test(String(row.evidenceContentSha256 || ""))
    && Number.isSafeInteger(row.inventoryMovementId) && Number.isSafeInteger(row.inventoryItemId)
    && hasText(row.inventoryItemName) && hasText(row.inventoryMovementType)
    && isSafeInteger(row.inventoryQuantityEffect));
}

function requiredEconomicRolesComplete(trace) {
  const roles = new Set(trace.map((row) => row.economicRole));
  return roles.has("acquisition_cost")
    && roles.has("direct_installed_part_cost")
    && roles.has("sale_revenue");
}

function uniqueRows(rows, key) {
  const values = new Map();
  for (const row of rows) {
    if (row?.[key] != null && !values.has(String(row[key]))) values.set(String(row[key]), row);
  }
  return [...values.values()];
}

function recomputeTraceTotals(trace) {
  const obligations = uniqueRows(trace, "obligationId");
  const parties = uniqueRows(trace, "partyId");
  const bankFacts = uniqueRows(trace.filter((row) => row.bankFactId), "bankFactId");
  const inventoryEffects = uniqueRows(trace.filter((row) => row.inventoryMovementId != null), "inventoryMovementId");
  const directRows = obligations.filter((row) => row.economicRole === "direct_installed_part_cost");
  const sumRole = (role) => obligations
    .filter((row) => row.economicRole === role)
    .reduce((total, row) => total + row.effectiveAmountRial, 0);
  const effectiveSaleRevenueRial = sumRole("sale_revenue");
  const acquisitionCostRial = sumRole("acquisition_cost");
  const directCostRial = sumRole("direct_installed_part_cost");
  return {
    effectiveSaleRevenueRial,
    acquisitionCostRial,
    directCostRial,
    vehicleProfitRial: effectiveSaleRevenueRial - acquisitionCostRial - directCostRial,
    unresolvedMaterialCount: obligations.filter((row) => row.settlementState !== "settled" || row.outstandingAmountRial !== 0).length,
    evidenceGapCount: directRows.filter((row) => !hasText(row.evidenceAttachmentId)
      || !/^[0-9a-f]{64}$/i.test(String(row.evidenceContentSha256 || ""))).length,
    inventoryEffectGapCount: directRows.filter((row) => !Number.isSafeInteger(row.inventoryMovementId)
      || !Number.isSafeInteger(row.inventoryItemId) || !hasText(row.inventoryItemName)
      || !hasText(row.inventoryMovementType) || !isSafeInteger(row.inventoryQuantityEffect)).length,
    inventoryEffectCount: inventoryEffects.length,
    partyBalanceResidualRial: parties.reduce((total, row) => total + Math.abs(row.partyBalanceRial), 0),
    bankFactResidualRial: bankFacts.reduce((total, row) => total + row.bankFactResidualRial, 0),
  };
}

function traceTotalsMatch(totals, recomputed) {
  if (!totals || !recomputed) return false;
  return Object.entries(recomputed).every(([key, value]) => Number.isSafeInteger(value) && totals[key] === value);
}

function validIsoTimestamp(value) {
  return hasText(value) && Number.isFinite(Date.parse(value));
}

function decisionPreconditionMatches(action, decision) {
  if (!action || typeof action !== "object" || typeof action.enabled !== "boolean"
    || !Array.isArray(action.blockers) || !hasText(action.actionRef)
    || !action.precondition || typeof action.precondition !== "object") return false;
  if (action.enabled && action.blockers.length) return false;
  const expected = {
    readContractVersion: decision?.readContractVersion,
    snapshotId: decision?.snapshotId,
    stateRevision: decision?.stateRevision,
    authorizationDecisionRef: decision?.authorization?.decisionRef,
    ownershipCycleId: decision?.object?.ownershipCycleId,
    vehicleId: decision?.object?.vehicleId,
    actionRef: action.actionRef,
  };
  return DECISION_PRECONDITION_FIELDS.every((field) => hasText(action.precondition[field])
    && action.precondition[field] === expected[field]);
}

function actionPayloadValid(kind, action, decision) {
  if (kind === "allocationCreate") {
    if (!Array.isArray(action?.candidates)) return false;
    const refs = new Set();
    for (const candidate of action.candidates) {
      if (!hasText(candidate?.candidateRef) || refs.has(candidate.candidateRef)
        || !hasText(candidate?.bankFactId) || !hasText(candidate?.obligationId)
        || !isNonNegativeInteger(candidate?.bankFactResidualRial)
        || !isNonNegativeInteger(candidate?.obligationResidualRial)
        || !isNonNegativeInteger(candidate?.maxAllocationRial) || candidate.maxAllocationRial <= 0
        || candidate.maxAllocationRial !== Math.min(candidate.bankFactResidualRial, candidate.obligationResidualRial)
        || candidate.snapshotId !== decision.snapshotId || candidate.stateRevision !== decision.stateRevision
        || !hasText(candidate.direction) || !hasText(candidate.economicRole)) return false;
      refs.add(candidate.candidateRef);
    }
    return action.enabled !== true || action.candidates.length > 0;
  }
  if (kind === "obligationCreate") {
    const canonical = action?.canonical;
    if (!canonical || !Array.isArray(canonical.obligationTypes) || !Array.isArray(canonical.eventCandidates)
      || !Array.isArray(canonical.partyCandidates) || !Array.isArray(canonical.evidenceCandidates)
      || !Array.isArray(canonical.inventoryMovementCandidates)) return false;
    return action.enabled !== true || (canonical.eventCandidates.length > 0 && canonical.partyCandidates.length > 0);
  }
  if (kind === "syntheticPb01BankFactCreate") {
    const canonical = action?.canonical;
    if (!canonical || canonical.sourceKind !== "SYNTHETIC_PB01" || !Array.isArray(canonical.directions)
      || canonical.directions.some((value) => !["inflow", "outflow"].includes(value))) return false;
    return action.enabled !== true || canonical.account?.id === "account-pb01";
  }
  return kind === "closeout";
}

export function validateFinancialDecision(spine) {
  const issues = [];
  const decision = spine?.decisionContext;
  if (spine?.schemaVersion !== R1_G05_FINANCIAL_SCHEMA_VERSION) issues.push("SCHEMA_VERSION_MISMATCH");
  if (spine?.readContractVersion !== R1_G05_FINANCIAL_READ_CONTRACT_VERSION) issues.push("READ_CONTRACT_MISMATCH");
  if (!decision || typeof decision !== "object") {
    issues.push("DECISION_CONTEXT_MISSING");
    return { valid: false, readComplete: false, issues, actionValidity: Object.freeze({}) };
  }
  if (decision.readContractVersion !== spine.readContractVersion) issues.push("DECISION_CONTRACT_MISMATCH");
  if (!hasText(decision.databaseSchemaVersion)) issues.push("DATABASE_SCHEMA_VERSION_MISSING");
  if (!validIsoTimestamp(decision.asOf)) issues.push("AUTHORITATIVE_AS_OF_INVALID");
  if (!/^sha256:[0-9a-f]{64}$/i.test(String(decision.stateRevision || ""))) issues.push("STATE_REVISION_INVALID");
  if (!/^r1-g05-snapshot-[0-9a-f]{64}$/i.test(String(decision.snapshotId || ""))) issues.push("SNAPSHOT_ID_INVALID");
  if (decision.object?.kind !== "ownership_cycle"
    || !hasText(decision.object?.ownershipCycleId) || !hasText(decision.object?.vehicleId)
    || decision.object.ownershipCycleId !== spine?.ownershipCycleId
    || decision.object.vehicleId !== spine?.vehicleId) issues.push("DECISION_OBJECT_MISMATCH");
  if (decision.authorization?.scopeKind !== "ownership_cycle"
    || !/^r1-g05-authz-[0-9a-f]{64}$/i.test(String(decision.authorization?.decisionRef || ""))) {
    issues.push("AUTHORIZATION_DECISION_UNKNOWN");
  }
  const integrity = decision.readIntegrity;
  if (!integrity || !["COMPLETE", "PARTIAL"].includes(integrity.status) || !Array.isArray(integrity.issues)) {
    issues.push("READ_INTEGRITY_INVALID");
  }
  if (spine?.completeness !== integrity?.status) issues.push("COMPLETENESS_MISMATCH");
  if (!decision.businessReadiness || !["READY", "BLOCKED", "UNKNOWN"].includes(decision.businessReadiness.status)
    || !Array.isArray(decision.businessReadiness.blockers)) issues.push("BUSINESS_READINESS_INVALID");
  if (!decision.closeoutReadiness || !["READY", "BLOCKED", "UNKNOWN", "CLOSED"].includes(decision.closeoutReadiness.status)
    || !Array.isArray(decision.closeoutReadiness.blockers)) issues.push("CLOSEOUT_READINESS_INVALID");
  const actionValidity = {};
  for (const kind of MATERIAL_ACTION_KINDS) {
    const action = spine?.actionContext?.[kind];
    actionValidity[kind] = decisionPreconditionMatches(action, decision)
      && actionPayloadValid(kind, action, decision);
    if (!actionValidity[kind]) issues.push(`ACTION_CONTEXT_INVALID:${kind}`);
  }
  const readComplete = integrity?.status === "COMPLETE" && Array.isArray(integrity?.issues)
    && integrity.issues.length === 0;
  if (readComplete && (spine?.totals == null || !Array.isArray(spine?.trace))) issues.push("COMPLETE_READ_BODY_MISSING");
  if (!readComplete && (spine?.totals !== null || !Array.isArray(spine?.trace) || spine.trace.length !== 0)) {
    issues.push("PARTIAL_READ_DISCLOSURE");
  }
  if (!readComplete) {
    for (const kind of MATERIAL_ACTION_KINDS) {
      if (spine?.actionContext?.[kind]?.enabled !== false) issues.push(`PARTIAL_ACTION_ENABLED:${kind}`);
    }
  }
  return {
    valid: issues.length === 0,
    readComplete,
    issues: Object.freeze(issues),
    actionValidity: Object.freeze(actionValidity),
  };
}

export function validateProjectionContinuity(event) {
  const issues = [];
  const projections = Array.isArray(event?.projections) ? event.projections : [];
  if (!hasText(event?.id)) issues.push("SOURCE_IDENTITY_MISSING");
  if (!Number.isSafeInteger(event?.revision) || event.revision < 1) issues.push("SOURCE_REVISION_INVALID");
  if (projections.length !== REQUIRED_PROJECTION_KINDS.length) issues.push("PROJECTION_COUNT_INVALID");
  const kindCounts = new Map(REQUIRED_PROJECTION_KINDS.map((kind) => [kind, 0]));
  for (const projection of projections) {
    if (!kindCounts.has(projection?.kind)) issues.push("PROJECTION_KIND_UNKNOWN");
    else kindCounts.set(projection.kind, kindCounts.get(projection.kind) + 1);
    if (!Number.isSafeInteger(projection?.sourceRevision)
      || projection.sourceRevision !== event?.revision) issues.push("PROJECTION_REVISION_MISMATCH");
    if (!/^[0-9a-f]{64}$/i.test(String(projection?.payloadHash || ""))) issues.push("PROJECTION_HASH_INVALID");
    const explicitSource = projection?.sourceId ?? projection?.eventId;
    if (explicitSource != null && String(explicitSource) !== String(event?.id)) issues.push("PROJECTION_SOURCE_MISMATCH");
  }
  for (const count of kindCounts.values()) {
    if (count !== 1) issues.push(count === 0 ? "PROJECTION_KIND_MISSING" : "PROJECTION_KIND_DUPLICATE");
  }
  return {
    valid: issues.length === 0,
    sourceIdentity: hasText(event?.id) ? event.id : null,
    sourceRevision: Number.isSafeInteger(event?.revision) ? event.revision : null,
    issues: Object.freeze([...new Set(issues)]),
  };
}

export function deriveSpineView(spine, observedAt, receipt = null) {
  const totals = spine?.totals;
  const trace = Array.isArray(spine?.trace) ? spine.trace : [];
  const decisionValidation = validateFinancialDecision(spine);
  const totalsValid = totals
    && isNonNegativeInteger(totals.effectiveSaleRevenueRial)
    && isNonNegativeInteger(totals.acquisitionCostRial)
    && isNonNegativeInteger(totals.directCostRial)
    && isSafeInteger(totals.vehicleProfitRial)
    && isNonNegativeInteger(totals.unresolvedMaterialCount)
    && isNonNegativeInteger(totals.evidenceGapCount)
    && isNonNegativeInteger(totals.inventoryEffectGapCount)
    && isNonNegativeInteger(totals.inventoryEffectCount)
    && isSafeInteger(totals.partyBalanceResidualRial)
    && isNonNegativeInteger(totals.pendingAttachmentCount)
    && isNonNegativeInteger(totals.untracedFinanceCount)
    && isNonNegativeInteger(totals.bankFactResidualRial);
  const traceRowsValid = trace.every(validTraceRow);
  const traceScopeValid = traceRowsValid && trace.every((row) => row.ownershipCycleId === spine?.ownershipCycleId
    && row.vehicleId === spine?.vehicleId);
  const recomputedTotals = traceScopeValid ? recomputeTraceTotals(trace) : null;
  const totalsMatchTrace = totalsValid && traceTotalsMatch(totals, recomputedTotals);
  const formulaResult = totalsMatchTrace ? recomputedTotals.vehicleProfitRial : null;
  const formulaMatches = totalsMatchTrace && formulaResult === totals.vehicleProfitRial;
  const requiredTraceComplete = traceScopeValid && requiredEconomicRolesComplete(trace)
    && directCostEvidenceComplete(trace);
  const blockers = deriveCloseoutBlockers(totals, spine?.completeness);
  const decision = spine?.decisionContext;
  const authoritativeAsOf = receipt?.createdAt || decision?.asOf || null;
  const clientReadIntegrity = Boolean(decisionValidation.valid && decisionValidation.readComplete
    && hasText(spine?.ownershipCycleId) && hasText(spine?.vehicleId)
    && totalsValid && traceScopeValid && totalsMatchTrace);
  const disclosureReady = clientReadIntegrity;
  const canonicalFlowComplete = trace.length > 0 && trace.every((row) => hasText(row.bankFactId)
    && hasText(row.allocationId) && row.settlementState === "settled" && row.outstandingAmountRial === 0);
  const profitReady = disclosureReady && formulaMatches && requiredTraceComplete && canonicalFlowComplete;
  const actionReadiness = {};
  for (const kind of MATERIAL_ACTION_KINDS) {
    const action = spine?.actionContext?.[kind];
    actionReadiness[kind] = Object.freeze({
      ready: Boolean(clientReadIntegrity
        && decisionValidation.actionValidity[kind] && action?.enabled === true && !receipt),
      action: decisionValidation.actionValidity[kind] ? action : null,
      blockers: Object.freeze(Array.isArray(action?.blockers) ? [...action.blockers] : ["ACTION_CONTEXT_UNAVAILABLE"]),
    });
  }
  const closeReady = profitReady && blockers.length === 0 && actionReadiness.closeout.ready;
  return {
    totals,
    trace,
    schemaVersion: spine?.schemaVersion ?? null,
    completeness: spine?.completeness ?? "UNAVAILABLE",
    authoritativeAsOf,
    authoritativeAsOfKind: receipt?.createdAt ? "زمان authoritative رسید بستن" : "Backend decisionContext.asOf",
    transportReceivedAt: observedAt || null,
    readContractVersion: spine?.readContractVersion ?? null,
    databaseSchemaVersion: decision?.databaseSchemaVersion ?? null,
    stateRevision: decision?.stateRevision ?? null,
    snapshotId: decision?.snapshotId ?? null,
    decisionObject: decision?.object ?? null,
    authorization: decision?.authorization ?? null,
    readIntegrity: decision?.readIntegrity ?? null,
    businessReadiness: decision?.businessReadiness ?? null,
    closeoutReadiness: decision?.closeoutReadiness ?? null,
    decisionValid: decisionValidation.valid,
    decisionIssues: decisionValidation.issues,
    actionReadiness: Object.freeze(actionReadiness),
    formulaResult,
    formulaMatches,
    recomputedTotals,
    totalsMatchTrace,
    requiredTraceComplete,
    disclosureReady,
    profitReady,
    blockers,
    closeReady,
    closed: Boolean(receipt),
  };
}

export async function sha256Hex(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyAttachmentBytes(bytes, metadataHash, etag) {
  const computedHash = await sha256Hex(bytes);
  const normalizedMetadata = String(metadataHash || "").trim().toLowerCase();
  const normalizedEtag = String(etag || "").trim().replace(/^W\//i, "").replace(/^\"|\"$/g, "").toLowerCase();
  return {
    ok: /^[0-9a-f]{64}$/.test(normalizedMetadata)
      && computedHash === normalizedMetadata
      && computedHash === normalizedEtag,
    computedHash,
  };
}

function attr(value) {
  return escapeHtml(value);
}

function machine(value, label = "شناسه") {
  return `<bdi class="r1g05-machine" dir="ltr" aria-label="${attr(label)}">${escapeHtml(value)}</bdi>`;
}

function formatInteger(value) {
  if (!Number.isSafeInteger(value)) return "ناموجود";
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(value);
}

function money(value) {
  if (!Number.isSafeInteger(value)) return unavailable("مبلغ نامعتبر است");
  return `<bdi class="r1g05-money" dir="ltr">${formatInteger(value)} ریال</bdi>`;
}

function stateTag(kind, text) {
  return `<span class="r1g05-state r1g05-state--${attr(kind)}">${escapeHtml(text)}</span>`;
}

function unavailable(reason = "ناموجود — داده ناقص") {
  return `<p class="r1g05-unavailable" role="status">${escapeHtml(reason)}</p>`;
}

function panel(id, title, body, options = {}) {
  const classes = ["r1g05-panel", options.className].filter(Boolean).join(" ");
  return `<section id="${attr(id)}" class="${classes}" aria-labelledby="${attr(id)}-title">
    <div class="r1g05-panel__head">
      <div><p class="r1g05-component-id">${machine(id, "شناسه مؤلفه")}</p><h2 id="${attr(id)}-title">${escapeHtml(title)}</h2></div>
      ${options.badge || ""}
    </div>
    ${body}
  </section>`;
}

function dataItem(label, value, { machineValue = false } = {}) {
  return `<div class="r1g05-data-item"><dt>${escapeHtml(label)}</dt><dd>${machineValue ? machine(value, label) : escapeHtml(value)}</dd></div>`;
}

function renderNotice(model) {
  if (!model.notice) return "";
  const kind = model.notice.kind === "success" ? "success" : model.notice.kind === "warning" ? "warning" : "info";
  return `<div class="r1g05-notice r1g05-notice--${kind}" role="status">${escapeHtml(model.notice.text)}</div>`;
}

function renderStaleNotice(model) {
  if (!model.stale) return "";
  return `<div class="r1g05-notice r1g05-notice--warning" role="status">
    این نما پس از تغییر وضعیت صفحه نیازمند دریافت تازه است. اقدام مؤثر تا بازخوانی غیرفعال است.
    <button type="button" class="r1g05-button r1g05-button--secondary" data-action="refresh-cycle">دریافت تازه</button>
  </div>`;
}

function renderCycleSelector(model) {
  return `<form class="r1g05-cycle-selector" data-form="cycle-select" novalidate>
    <label for="r1g05-cycle-id">شناسه دقیق دوره مالکیت</label>
    <div class="r1g05-inline-form">
      <input id="r1g05-cycle-id" name="cycleId" dir="ltr" autocomplete="off" maxlength="160"
        value="${attr(model.cycleId || "")}" placeholder="cycle-…" required>
      <button class="r1g05-button" type="submit">نمایش دوره مجاز</button>
    </div>
    <p class="r1g05-help">شناسه فقط برای درخواست همان دوره استفاده می‌شود و در نشانی صفحه ذخیره نمی‌شود.</p>
  </form>`;
}

function renderLoading(message) {
  return `<div class="r1g05-loading" role="status" aria-live="polite">
    <span class="r1g05-spinner" aria-hidden="true"></span>
    <span>${escapeHtml(message)}</span>
  </div>`;
}

function renderSafeError(model) {
  const code = model.errorCode && SAFE_ERROR_COPY[model.errorCode] ? model.errorCode : null;
  return `<div class="r1g05-error" role="alert">
    <h2>درخواست تأیید نشد</h2>
    <p>${escapeHtml(safeErrorCopy(code))}</p>
    <p>مرجع امن: ${machine("R1-G05-UI", "مرجع امن")}</p>
    <button type="button" class="r1g05-button" data-action="retry-last">تلاش دوباره</button>
  </div>`;
}

export function renderForbidden() {
  return `<main class="r1g05-safe-page" id="r1g05-main" tabindex="-1">
    <section id="PG-FORBID-001" class="r1g05-forbidden" aria-labelledby="r1g05-forbidden-title">
      <p class="r1g05-component-id">${machine("PG-FORBID-001", "شناسه مؤلفه")}</p>
      <h1 id="r1g05-forbidden-title">دسترسی به این بخش مجاز نیست</h1>
      <p>حساب جاری امکان مشاهده این ناحیه را ندارد.</p>
      <p>مرجع امن: ${machine("R1-G05-ACCESS", "مرجع امن")}</p>
      <a class="r1g05-button" href="/">بازگشت به میز کار مجاز</a>
      <form action="/api/auth/logout" method="post"><button class="r1g05-link-button" type="submit">خروج از حساب</button></form>
    </section>
  </main>`;
}

function renderAuthenticationRequired() {
  return `<main class="r1g05-safe-page" id="r1g05-main" tabindex="-1">
    <section class="r1g05-forbidden" aria-labelledby="r1g05-auth-title">
      <p class="r1g05-eyebrow">R1 · G05</p>
      <h1 id="r1g05-auth-title">برای ادامه وارد حساب کاربری شوید</h1>
      <p>پس از ورود، نقش و دامنه مجاز فقط از سرور دریافت می‌شود.</p>
      <a class="r1g05-button" href="/">رفتن به صفحه ورود</a>
    </section>
  </main>`;
}

function renderRoleHeader(model) {
  return `<header class="r1g05-header">
    <div class="r1g05-brand">
      <img src="/parsacar-logo.jpg" alt="پارساکار" width="52" height="52">
      <div><p class="r1g05-eyebrow">برش کنترل‌شده R1 · G05</p><h1>${escapeHtml(ROLE_WORKSPACE_TITLES[model.role])}</h1></div>
    </div>
    <div class="r1g05-session">
      ${stateTag("role", `نقش ${roleLabel(model.role)}`)}
      <span>Subject ${machine(model.subjectId || "—", "شناسه Subject")}</span>
      <a href="/">میز کار اصلی</a>
    </div>
  </header>`;
}

function renderObservation(spineView) {
  if (!spineView?.decisionValid || !spineView?.authoritativeAsOf) {
    return unavailable("فراداده authoritative تصمیم Backend کامل و قابل تطبیق نیست");
  }
  const decision = spineView.decisionObject;
  return `<div class="r1g05-decision" data-decision-valid="true">
    <p class="r1g05-meta"><strong>${escapeHtml(spineView.authoritativeAsOfKind)}:</strong>
      ${machine(spineView.authoritativeAsOf, "زمان authoritative Backend")}
      ${spineView.transportReceivedAt ? `· رسید حمل مرورگر (غیرتصمیمی): ${machine(spineView.transportReceivedAt, "زمان حمل مرورگر")}` : ""}</p>
    <dl class="r1g05-data-grid">
      ${dataItem("قرارداد خواندن", spineView.readContractVersion, { machineValue: true })}
      ${dataItem("نسخه schema پایگاه", spineView.databaseSchemaVersion, { machineValue: true })}
      ${dataItem("نسخه وضعیت", spineView.stateRevision, { machineValue: true })}
      ${dataItem("شناسه snapshot", spineView.snapshotId, { machineValue: true })}
      ${dataItem("نوع شیء تصمیم", decision.kind)}
      ${dataItem("شناسه خودرو تصمیم", decision.vehicleId, { machineValue: true })}
      ${dataItem("شناسه دوره تصمیم", decision.ownershipCycleId, { machineValue: true })}
      ${dataItem("دامنه مجوز", spineView.authorization.scopeKind)}
      ${dataItem("مرجع تصمیم مجوز", spineView.authorization.decisionRef, { machineValue: true })}
      ${dataItem("صحت خوانش", spineView.readIntegrity.status)}
      ${dataItem("آمادگی کسب‌وکار", spineView.businessReadiness.status)}
      ${dataItem("آمادگی بستن", spineView.closeoutReadiness.status)}
    </dl>
  </div>`;
}

function renderCycleAndEvent(model) {
  const summary = model.operational?.summary;
  if (!summary) {
    return panel("PG-CYC-001", "دوره مالکیت", unavailable("در دامنه مجاز، اطلاعات دوره هنوز دریافت نشده است"), {
      badge: stateTag("empty", "خالی"),
    });
  }
  const event = model.event;
  const cycleBody = `<dl class="r1g05-data-grid">
    ${dataItem("شناسه دوره", summary.ownershipCycleId, { machineValue: true })}
    ${dataItem("شناسه خودرو", summary.vehicleId, { machineValue: true })}
    ${dataItem("خودرو", summary.vehicleName)}
    ${dataItem("وضعیت دوره", summary.cycleStatus)}
  </dl>`;
  const timeline = summary.currentEvent
    ? `<article class="r1g05-row-card"><div><strong>${escapeHtml(summary.currentEvent.title)}</strong>
        <p>${machine(summary.currentEvent.id, "شناسه رویداد")} · نسخه ${formatInteger(summary.currentEvent.revision)}</p></div>
        ${stateTag("info", summary.currentEvent.status)}
        <button type="button" class="r1g05-button r1g05-button--secondary" data-action="reload-event" data-event-id="${attr(summary.currentEvent.id)}">بازخوانی رویداد</button></article>`
    : unavailable("برای این دوره هنوز رویداد canonical در برش G05 ثبت نشده است");
  return `${panel("PG-CYC-001", "دوره مالکیت", cycleBody, { badge: stateTag(model.stale ? "stale" : "success", model.stale ? "نیازمند تازه‌سازی" : "دریافت شد") })}
    ${panel("CYC-T-TIMELINE-001", "خط زمانی دوره", timeline, { badge: stateTag(summary.currentEvent ? "success" : "empty", summary.currentEvent ? "یک منبع جاری" : "بدون رویداد") })}
    ${renderEventPage(model, event)}`;
}

function renderEventDetails(event) {
  const projections = Array.isArray(event.projections) ? event.projections : [];
  const continuity = validateProjectionContinuity(event);
  const projectionRows = projections.map((projection) => `<li>
    <span>${escapeHtml(projection.kind)}</span>
    <span>نسخه ${formatInteger(projection.sourceRevision)}</span>
    ${machine(projection.payloadHash, "هش Projection")}
  </li>`).join("");
  return `<dl class="r1g05-data-grid">
      ${dataItem("شناسه رویداد", event.id, { machineValue: true })}
      ${dataItem("نوع رویداد", event.eventType)}
      ${dataItem("عنوان", event.title)}
      ${dataItem("وضعیت", event.status)}
      ${dataItem("تاریخ کسب‌وکار", event.businessOccurredOn, { machineValue: true })}
      ${dataItem("زمان ثبت اولیه", event.recordedAt, { machineValue: true })}
      ${dataItem("ثبت‌کننده", event.recorderSubjectId, { machineValue: true })}
      ${dataItem("انجام‌دهنده", event.performerSubjectId, { machineValue: true })}
      ${dataItem("مسئول کار", event.task?.assigneeSubjectId || "ناموجود", { machineValue: true })}
      ${dataItem("نسخه جاری", String(event.revision))}
    </dl>
    ${event.description ? `<p class="r1g05-description">${escapeHtml(event.description)}</p>` : ""}
    ${event.correctionReason ? `<div class="r1g05-notice r1g05-notice--info"><strong>اصلاح ثبت‌شده:</strong> ${escapeHtml(event.correctionReason)}<br>
      عامل نسخه ${machine(event.revisionActorSubjectId, "عامل اصلاح")} · زمان ${machine(event.revisionRecordedAt, "زمان اصلاح")}</div>` : ""}
    <div class="r1g05-projections" data-projection-continuity="${continuity.valid ? "valid" : "invalid"}">
      <h3>Projectionهای دقیقاً یک‌بار</h3>
      <p>منبع canonical ${machine(continuity.sourceIdentity || "ناموجود", "هویت منبع Projection")}
        · نسخه جاری ${formatInteger(continuity.sourceRevision)}</p>
      ${continuity.valid
        ? stateTag("success", "دقیقاً سه kind، یک منبع و نسخه جاری")
        : `${stateTag("partial", "تداوم Projection نامعتبر")}${unavailable(continuity.issues.join(" · "))}`}
      <ul>${projectionRows || "<li>ناموجود — داده ناقص</li>"}</ul>
    </div>`;
}

function renderEventAction(model, event) {
  if (model.role !== R1_G05_ROLES.OPERATIONS) return "";
  const continuityInvalid = Boolean(event && !validateProjectionContinuity(event).valid);
  const disabled = model.stale || continuityInvalid ? " disabled" : "";
  if (!event) {
    const summary = model.operational?.summary;
    return panel("OPS-A-EVENT-001", "ثبت رویداد عملیاتی", `<form class="r1g05-form" data-form="event-create" novalidate>
      <input type="hidden" name="vehicleId" value="${attr(summary?.vehicleId || "")}">
      <input type="hidden" name="ownershipCycleId" value="${attr(summary?.ownershipCycleId || model.cycleId || "")}">
      <input type="hidden" name="performerSubjectId" value="${attr(model.subjectId || "")}">
      <label>انجام‌دهنده <span>${machine(model.subjectId || "—", "شناسه Subject جاری")}</span></label>
      <label>تاریخ وقوع <input name="occurredOn" type="date" required${disabled}></label>
      <label>عنوان <input name="title" maxlength="240" required${disabled}></label>
      <label>شرح <textarea name="description" maxlength="4000" rows="3"${disabled}></textarea></label>
      <label>وضعیت <select name="status"${disabled}><option value="OPEN">باز</option><option value="DONE">انجام‌شده</option></select></label>
      <button class="r1g05-button" type="submit"${disabled}>بازبینی و ثبت رویداد با کلید تکرار امن</button>
    </form>`, { badge: stateTag(model.stale ? "stale" : "action", model.stale ? "غیرفعال تا تازه‌سازی" : "اقدام مجاز") });
  }
  return panel("OPS-A-EVENT-001", "اصلاح غیرمخرب رویداد", `<form class="r1g05-form" data-form="event-correct" novalidate>
    <input type="hidden" name="eventId" value="${attr(event.id)}">
    <input type="hidden" name="expectedRevision" value="${attr(event.revision)}">
    <label>عنوان <input name="title" maxlength="240" value="${attr(event.title)}" required${disabled}></label>
    <label>شرح <textarea name="description" maxlength="4000" rows="3"${disabled}>${escapeHtml(event.description)}</textarea></label>
    <label>وضعیت <select name="status"${disabled}><option value="OPEN"${event.status === "OPEN" ? " selected" : ""}>باز</option><option value="DONE"${event.status === "DONE" ? " selected" : ""}>انجام‌شده</option></select></label>
    <label>دلیل اصلاح <textarea name="correctionReason" maxlength="500" rows="2" required${disabled}></textarea></label>
    <button class="r1g05-button" type="submit"${disabled}>بازبینی و ثبت نسخه اصلاحی</button>
  </form>`, { badge: stateTag(event.revision > 1 ? "correction" : "action", event.revision > 1 ? "دارای سابقه اصلاح" : "نسخه اولیه") });
}

function renderEventPage(model, event) {
  const details = event ? renderEventDetails(event) : unavailable("رویداد جاری برای مشاهده وجود ندارد");
  const continuity = event ? validateProjectionContinuity(event) : { valid: false, issues: ["EVENT_UNAVAILABLE"] };
  return `${panel("PG-EVENT-001", "رویداد / کار canonical", details, { badge: stateTag(event ? "success" : "empty", event ? `نسخه ${event.revision}` : "خالی") })}
    ${panel("EVENT-D-CORE-001", "هسته رویداد و تداوم", event
      ? `<p>ثبت‌کننده، انجام‌دهنده، تاریخ کسب‌وکار و زمان ثبت مستقل باقی مانده‌اند. تداوم فقط با دقیقاً یک projection از هر kind، هویت منبع ${machine(event.id, "منبع canonical")} و نسخه ${formatInteger(event.revision)} معتبر است.</p>${continuity.valid ? stateTag("success", "سه Projection جاری و هم‌منبع") : stateTag("partial", "تداوم ناقص یا cross-source")}`
      : unavailable(), { badge: stateTag(event ? "success" : "empty", event ? "منبع canonical" : "خالی") })}
    ${renderEventAction(model, event)}
    ${renderAttachmentPage(model, event)}`;
}

function canUploadAttachment(model, event) {
  if (!event || !validateProjectionContinuity(event).valid) return false;
  const capability = event.attachmentAuthorizationClass === "financial"
    ? R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_WRITE
    : R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_WRITE;
  return hasMirroredCapability(model.role, capability);
}

function renderAttachmentPreview(model) {
  if (model.attachmentIntegrity === "failed") {
    return `<div class="r1g05-integrity r1g05-integrity--failed" role="alert"><strong>صحت فایل تأیید نشد</strong><p>بایت‌ها حذف شدند و هیچ پیش‌نمایشی ساخته نشد.</p>
      ${model.attachment?.id ? `<button type="button" class="r1g05-button r1g05-button--secondary" data-action="verify-attachment" data-attachment-id="${attr(model.attachment.id)}">دریافت و کنترل دوباره</button>` : ""}</div>`;
  }
  if (model.attachmentIntegrity === "pending") {
    return `<div class="r1g05-integrity" role="status">پیوست در وضعیت بازیابی است و هنوز قابل نمایش نیست.
      <button type="button" class="r1g05-button r1g05-button--secondary" data-action="retry-last">تکرار امن همان فرمان</button></div>`;
  }
  if (!model.attachmentPreview?.url) return "";
  if (String(model.attachmentPreview.contentType).startsWith("image/")) {
    return `<figure class="r1g05-preview"><img src="${attr(model.attachmentPreview.url)}" alt="پیش‌نمایش پیوست تأییدشده"><figcaption>هش محلی با فراداده و ETag برابر است.</figcaption></figure>`;
  }
  return `<a class="r1g05-button r1g05-button--secondary" href="${attr(model.attachmentPreview.url)}" target="_blank" rel="noopener">بازکردن فایل تأییدشده</a>`;
}

function renderAttachmentPage(model, event) {
  const metadata = model.attachment;
  const upload = canUploadAttachment(model, event)
    ? `<form class="r1g05-form r1g05-form--compact" data-form="attachment-upload" novalidate>
        <input type="hidden" name="eventId" value="${attr(event.id)}">
        <label>فایل شاهد <input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required${model.stale ? " disabled" : ""}></label>
        <p class="r1g05-help">برای جلوگیری از افشای نام محلی و خطای نویسه، نام حمل از SHA-256 بایت‌ها ساخته می‌شود.</p>
        <button class="r1g05-button" type="submit"${model.stale ? " disabled" : ""}>بازبینی، بارگذاری و پیوند به رویداد</button>
      </form>`
    : "";
  const lookup = `<form class="r1g05-form r1g05-form--compact" data-form="attachment-load" novalidate>
    <label>شناسه پیوست مجاز <input name="attachmentId" dir="ltr" maxlength="180" value="${attr(metadata?.id || "")}" required></label>
    <button class="r1g05-button r1g05-button--secondary" type="submit">خواندن فراداده</button>
  </form>`;
  const detail = metadata ? `<dl class="r1g05-data-grid">
      ${dataItem("شناسه پیوست", metadata.id, { machineValue: true })}
      ${dataItem("نام فایل", metadata.fileName)}
      ${dataItem("نوع محتوا", metadata.contentType, { machineValue: true })}
      ${dataItem("اندازه بایت", String(metadata.sizeBytes))}
      ${dataItem("SHA-256", metadata.contentSha256, { machineValue: true })}
      ${dataItem("بارگذار", metadata.createdBySubjectId, { machineValue: true })}
      ${dataItem("زمان ثبت", metadata.createdAt, { machineValue: true })}
      ${dataItem("رویداد منبع", metadata.sourceId, { machineValue: true })}
      ${dataItem("رده دسترسی", metadata.authorizationClass)}
      ${dataItem("وضعیت", metadata.availabilityState)}
    </dl>
    <button type="button" class="r1g05-button" data-action="verify-attachment" data-attachment-id="${attr(metadata.id)}"${metadata.availabilityState !== "available" ? " disabled" : ""}>دریافت صریح و کنترل SHA-256</button>
    ${renderAttachmentPreview(model)}` : model.attachmentIntegrity === "pending"
      ? renderAttachmentPreview(model)
      : unavailable("برای مشاهده شاهد، شناسه پیوست مجاز را وارد کنید");
  return `${panel("PG-ATT-001", "مدرک پیوست", `${lookup}${upload}`, { badge: stateTag(metadata ? "success" : "empty", metadata ? "فراداده مجاز" : "انتخاب نشده") })}
    ${panel("ATT-D-EVID-001", "هویت و صحت شاهد", detail, { badge: stateTag(model.attachmentIntegrity === "failed" ? "danger" : metadata ? "attachment" : "empty", model.attachmentIntegrity === "failed" ? "خطای صحت" : metadata ? "نیازمند دریافت صریح بایت" : "خالی") })}`;
}

function blockerList(blockers) {
  if (!blockers.length) return `<p class="r1g05-positive">مانع شناخته‌شده‌ای در snapshot جاری وجود ندارد.</p>`;
  return `<ul class="r1g05-blockers">${blockers.map((code) => `<li><span>${escapeHtml(CLOSEOUT_BLOCKER_LABELS[code] || code)}</span>${machine(code, "کد مانع")}</li>`).join("")}</ul>`;
}

function renderProfitCard(spineView) {
  if (!spineView?.profitReady) return unavailable("نتیجه دوره تا کامل‌شدن فرمول، Trace و شاهد مستقیم نمایش داده نمی‌شود");
  const totals = spineView.totals;
  return `<div class="r1g05-profit">
      <span>نتیجه مستقیم دوره</span>
      <strong>${money(totals.vehicleProfitRial)}</strong>
    </div>
    <p class="r1g05-formula" dir="ltr">${formatInteger(totals.effectiveSaleRevenueRial)} − ${formatInteger(totals.acquisitionCostRial)} − ${formatInteger(totals.directCostRial)} = ${formatInteger(spineView.formulaResult)} ریال</p>
    ${renderObservation(spineView)}
    <a class="r1g05-text-link" href="#PG-FTRACE-001">ردگیری ورودی‌های نتیجه</a>`;
}

function renderManagement(model, spineView) {
  const gateBody = spineView?.disclosureReady
    ? `${renderObservation(spineView)}${blockerList(spineView.blockers)}`
    : unavailable("خوانش کامل و نسخه‌دار زنجیره مالی برای این دوره موجود نیست");
  return `<div class="r1g05-priority-grid">
      ${panel("MGT-Q-CLOSE-001", "صف بررسی بستن دوره", gateBody, { badge: stateTag(spineView?.closed ? "closed" : spineView?.closeReady ? "success" : "blocked", spineView?.closed ? "بسته‌شده" : spineView?.closeReady ? "آماده بررسی" : "مسدود") })}
      ${panel("MGT-C-PROFIT-001", "نتیجه قابل ردگیری دوره", renderProfitCard(spineView), { badge: stateTag(spineView?.profitReady ? "success" : "partial", spineView?.profitReady ? "فرمول تطبیق دارد" : "ناموجود") })}
    </div>
    ${renderFinancialTrace(model, spineView)}
    ${renderCloseout(model, spineView)}`;
}

function uniqueBy(rows, key) {
  const values = new Map();
  for (const row of rows) {
    const identity = row?.[key];
    if (identity != null && !values.has(String(identity))) values.set(String(identity), row);
  }
  return [...values.values()];
}

function renderObligationTable(spineView) {
  if (!deriveSpineStages(spineView).obligation) return unavailable("مرحله تعهد به‌علت ورودی canonical ناکامل افشا نمی‌شود");
  const rows = uniqueBy(spineView?.trace || [], "obligationId");
  if (!rows.length) return unavailable("در دامنه مجاز تعهدی در مدل خواندن وجود ندارد");
  return `<div class="r1g05-table-wrap"><table><thead><tr><th>تعهد</th><th>نقش اقتصادی</th><th>مرجع canonical</th><th>مبلغ مؤثر</th><th>تخصیص</th><th>مانده</th><th>تسویه</th></tr></thead><tbody>
    ${rows.map((row) => `<tr><td data-label="تعهد">${machine(row.obligationId, "شناسه تعهد")}</td><td data-label="نقش اقتصادی">${escapeHtml(row.economicRole)}</td><td data-label="مرجع canonical">${machine(row.economicSourceIdentity, "مرجع منبع اقتصادی")}</td><td data-label="مبلغ مؤثر">${money(row.effectiveAmountRial)}</td><td data-label="تخصیص">${money(row.allocatedAmountRial)}</td><td data-label="مانده">${money(row.outstandingAmountRial)}</td><td data-label="تسویه">${escapeHtml(row.settlementState)}</td></tr>`).join("")}
  </tbody></table></div><p class="r1g05-formula">مانده هر تعهد = مبلغ مؤثر − مجموع تخصیص‌های مؤثر؛ این تساوی برای هر ردیف مستقل بازبینی شده است.</p>${renderObservation(spineView)}<a class="r1g05-text-link" href="#FTR-D-EVID-001">شاهد و شناسه‌های محاسبه</a>`;
}

function renderBankTable(spineView) {
  if (!deriveSpineStages(spineView).bank) return unavailable("مرحله واقعیت بانکی پس از نخستین مرحله ناکامل افشا نمی‌شود");
  const trace = (spineView?.trace || []).filter((row) => row.bankFactId);
  const rows = uniqueBy(trace, "bankFactId");
  if (!rows.length) return unavailable("واقعیت بانکی تخصیص‌یافته‌ای در مدل خواندن وجود ندارد");
  return `<div class="r1g05-table-wrap"><table><thead><tr><th>واقعیت بانکی</th><th>مبلغ ناخالص</th><th>تخصیص مؤثر</th><th>مانده</th><th>وضعیت disposition</th><th>رابطه‌های تخصیص / تعهد</th></tr></thead><tbody>
    ${rows.map((row) => {
      const links = trace.filter((candidate) => candidate.bankFactId === row.bankFactId);
      return `<tr><td data-label="واقعیت بانکی">${machine(row.bankFactId, "شناسه واقعیت بانکی")}</td><td data-label="مبلغ ناخالص">${money(row.bankFactAmountRial)}</td><td data-label="تخصیص مؤثر">${money(row.bankFactAmountRial - row.bankFactResidualRial)}</td><td data-label="مانده">${money(row.bankFactResidualRial)}</td><td data-label="وضعیت disposition">${escapeHtml(row.bankReconciliationState)}</td><td data-label="رابطه‌های تخصیص / تعهد">${links.map((link) => `${machine(link.allocationId, "شناسه تخصیص")} ← ${machine(link.obligationId, "شناسه تعهد")}`).join("<br>")}</td></tr>`;
    }).join("")}
  </tbody></table></div><p class="r1g05-formula">مانده واقعیت بانکی = مبلغ ناخالص − مجموع تخصیص‌های مؤثر؛ هدف کسب‌وکار فقط از تخصیص و تعهد مرتبط خوانده می‌شود.</p>${renderObservation(spineView)}<a class="r1g05-text-link" href="#FTR-T-OBL-001">ردگیری تخصیص تا تعهد</a>`;
}

function selectOptions(rows, valueField, label) {
  return rows.map((row) => `<option value="${attr(row[valueField])}">${escapeHtml(label(row))}</option>`).join("");
}

function renderObligationForm(actionState) {
  const action = actionState?.action;
  const canonical = action?.canonical;
  const types = Array.isArray(canonical?.obligationTypes) ? canonical.obligationTypes : [];
  const events = Array.isArray(canonical?.eventCandidates) ? canonical.eventCandidates : [];
  const parties = Array.isArray(canonical?.partyCandidates) ? canonical.partyCandidates : [];
  const evidence = Array.isArray(canonical?.evidenceCandidates) ? canonical.evidenceCandidates : [];
  const inventory = Array.isArray(canonical?.inventoryMovementCandidates) ? canonical.inventoryMovementCandidates : [];
  const actionReady = Boolean(actionState?.ready && types.length && events.length && parties.length);
  const disabled = !actionReady ? " disabled" : "";
  return `<div class="r1g05-action-stack"><p class="r1g05-help">رویداد، Party، شاهد و حرکت انبار فقط از candidateهای canonical همان snapshot انتخاب می‌شوند.</p>
    <form class="r1g05-form" data-form="obligation-create" novalidate>
      <label>رویداد canonical <select name="eventId" required${disabled}>${selectOptions(events, "id", (row) => `${row.id} · rev ${row.revision}`) || "<option value=\"\">ناموجود</option>"}</select></label>
      <label>نوع تعهد <select name="obligationType" required${disabled}>${selectOptions(types, "id", (row) => `${row.id} · ${row.economicRole} · ${row.direction}`) || "<option value=\"\">ناموجود</option>"}</select></label>
      <label>مبلغ صحیح ریال <input name="amountRial" inputmode="numeric" pattern="[0-9]+" dir="ltr" required${disabled}></label>
      <label>تاریخ کسب‌وکار <input name="businessOccurredAt" type="date" required${disabled}></label>
      <label>طرف حساب canonical <select name="partyId" required${disabled}>${selectOptions(parties, "id", (row) => `${row.displayName} · ${row.id}`) || "<option value=\"\">ناموجود</option>"}</select></label>
      <label>مرجع منبع <input name="sourceReference" maxlength="300" required${disabled}></label>
      <label>پیوست مالی canonical برای هزینه مستقیم <select name="evidenceAttachmentId"${disabled}><option value="">بدون انتخاب</option>${selectOptions(evidence, "id", (row) => `${row.id} · ${row.contentSha256}`)}</select></label>
      <label>حرکت انبار canonical برای هزینه مستقیم <select name="inventoryMovementId"${disabled}><option value="">بدون انتخاب</option>${selectOptions(inventory, "id", (row) => `${row.id} · item ${row.itemId} · ${row.movementType}`)}</select></label>
      <button class="r1g05-button" type="submit"${disabled}>بازبینی و ثبت تعهد canonical</button>
    </form></div>`;
}

function renderBankFactForm(actionState) {
  const action = actionState?.action;
  const account = action?.canonical?.account;
  const directions = Array.isArray(action?.canonical?.directions) ? action.canonical.directions : [];
  const actionReady = Boolean(actionState?.ready && account?.id === "account-pb01"
    && action?.canonical?.sourceKind === "SYNTHETIC_PB01" && directions.length);
  const disabled = !actionReady ? " disabled" : "";
  return `<form class="r1g05-form" data-form="bank-fact-create" novalidate>
      <p class="r1g05-notice r1g05-notice--info">فقط حساب مصنوعی ${machine(account?.id || "ناموجود", "شناسه حساب مصنوعی PB-01")} از actionContext جاری؛ هیچ فایل یا حساب واقعی پذیرفته نمی‌شود.</p>
      <label>جهت <select name="direction" required${disabled}>${directions.map((direction) => `<option value="${attr(direction)}">${direction === "outflow" ? "خروج" : "ورود"}</option>`).join("")}</select></label>
      <label>مبلغ صحیح ریال <input name="amountRial" inputmode="numeric" pattern="[0-9]+" dir="ltr" required${disabled}></label>
      <label>تاریخ ثبت بانک <input name="postingAt" type="date" required${disabled}></label>
      <label>مرجع مصنوعی یکتا <input name="sourceReference" maxlength="300" required${disabled}></label>
      <button class="r1g05-button" type="submit"${disabled}>بازبینی و ثبت واقعیت بانکی مصنوعی</button>
    </form>`;
}

function renderAllocationForm(actionState) {
  const action = actionState?.action;
  const candidates = Array.isArray(action?.candidates) ? action.candidates : [];
  const actionReady = Boolean(actionState?.ready && candidates.length);
  const disabled = !actionReady ? " disabled" : "";
  const candidateRows = candidates.map((candidate) => `<tr>
    <td data-label="زوج snapshot">${machine(candidate.candidateRef, "مرجع candidate")}</td>
    <td data-label="واقعیت بانکی">${machine(candidate.bankFactId, "شناسه واقعیت بانکی")}</td>
    <td data-label="مانده بانکی">${money(candidate.bankFactResidualRial)}</td>
    <td data-label="تعهد">${machine(candidate.obligationId, "شناسه تعهد")}</td>
    <td data-label="مانده تعهد">${money(candidate.obligationResidualRial)}</td>
    <td data-label="حداکثر">${money(candidate.maxAllocationRial)}</td>
  </tr>`).join("");
  return `<div class="r1g05-action-stack">
    ${candidateRows ? `<div class="r1g05-table-wrap"><table data-allocation-candidates="same-snapshot"><thead><tr><th>زوج snapshot</th><th>واقعیت بانکی</th><th>مانده بانکی</th><th>تعهد</th><th>مانده تعهد</th><th>حداکثر</th></tr></thead><tbody>${candidateRows}</tbody></table></div>` : unavailable("زوج canonical هم‌snapshot موجود نیست")}
    <form class="r1g05-form" data-form="allocation-create" novalidate>
      <label>زوج canonical همان snapshot <select name="allocationCandidateRef" required${disabled}>${selectOptions(candidates, "candidateRef", (row) => `${row.bankFactId} ← ${row.obligationId} · max ${row.maxAllocationRial}`) || "<option value=\"\">ناموجود</option>"}</select></label>
      <label>مبلغ پیشنهادی تخصیص ریال <input name="amountRial" inputmode="numeric" pattern="[0-9]+" dir="ltr" required${disabled}></label>
      <label>دلیل <textarea name="reason" maxlength="500" rows="2" required${disabled}></textarea></label>
      <button class="r1g05-button" type="submit"${disabled}>بازبینی و ثبت تخصیص با کنترل مانده‌ها</button>
    </form>
  </div>`;
}

function renderRecentFinanceResult(model, kind) {
  const result = model.recentFinance;
  if (!result || result.kind !== kind || typeof result.id !== "string" || !result.id) return "";
  const labels = {
    obligation: "شناسه تعهد ثبت‌شده",
    bankFact: "شناسه واقعیت بانکی ثبت‌شده",
    allocation: "شناسه تخصیص ثبت‌شده",
  };
  return `<p class="r1g05-notice r1g05-notice--success">${escapeHtml(labels[kind])}: ${machine(result.id, labels[kind])}. این شناسه مستقیماً از پاسخ canonical فرمان دریافت شده است.</p>`;
}

function financeActionState(model, spineView, subset) {
  const kind = {
    obligation: "obligationCreate",
    bank: "syntheticPb01BankFactCreate",
    allocation: "allocationCreate",
  }[subset];
  const state = spineView?.actionReadiness?.[kind];
  if (!kind || !state) return { ready: false, action: null, blockers: ["ACTION_CONTEXT_UNAVAILABLE"] };
  return {
    ...state,
    ready: Boolean(state.ready && !model.stale && !model.receipt),
  };
}

function financeActionReady(model, spineView, subset) {
  return financeActionState(model, spineView, subset).ready;
}

function renderFinanceActionState(model, spineView, subset) {
  if (financeActionReady(model, spineView, subset)) {
    const dependency = subset === "allocation"
      ? "زوج canonical با هر دو مانده، candidateRef و precondition دقیق از همان snapshot Backend حاضر است."
      : "actionContext نسخه‌دار Backend برای همین snapshot، scope و تصمیم مجوز اقدام را فعال کرده است.";
    return `<p class="r1g05-positive">${dependency}</p>`;
  }
  if (model.receipt) return unavailable("دوره رسید نهایی دارد؛ فرمان مالی عادی غیرفعال است");
  if (model.stale) return unavailable("خوانش قدیمی است؛ پیش از بازبینی فرمان داده تازه دریافت کنید");
  const blockers = financeActionState(model, spineView, subset).blockers;
  return unavailable(`فرمان غیرفعال است: ${blockers.join(" · ")}`);
}

function renderAllocationTable(spineView) {
  if (!deriveSpineStages(spineView).allocation) return unavailable("مرحله تخصیص پس از نخستین مرحله ناکامل افشا نمی‌شود");
  const rows = (spineView.trace || []).filter((row) => row.allocationId && row.bankFactId);
  if (!rows.length) return unavailable("تخصیص مؤثری در Trace مجاز این دوره وجود ندارد");
  return `<div class="r1g05-table-wrap"><table><thead><tr><th>تخصیص</th><th>واقعیت بانکی</th><th>تعهد</th><th>مبلغ تخصیص</th><th>مانده تعهد</th><th>مانده بانکی</th></tr></thead><tbody>
    ${rows.map((row) => `<tr><td data-label="تخصیص">${machine(row.allocationId, "شناسه تخصیص")}</td><td data-label="واقعیت بانکی">${machine(row.bankFactId, "شناسه واقعیت بانکی")}</td><td data-label="تعهد">${machine(row.obligationId, "شناسه تعهد")}</td><td data-label="مبلغ تخصیص">${money(row.allocationAmountRial)}</td><td data-label="مانده تعهد">${money(row.outstandingAmountRial)}</td><td data-label="مانده بانکی">${money(row.bankFactResidualRial)}</td></tr>`).join("")}
  </tbody></table></div><p class="r1g05-formula">هر تخصیص یک رابطه مستقل است؛ Backend هنگام ثبت، مانده تعهد و واقعیت بانکی را در همان مرز اتمیک دوباره کنترل می‌کند.</p>${renderObservation(spineView)}`;
}

function renderFinance(model, spineView) {
  return `<div class="r1g05-priority-grid">
      ${panel("FIN-Q-BANK-001", "واقعیت‌های بانکی PB-01", `${renderBankTable(spineView)}${renderRecentFinanceResult(model, "bankFact")}<details><summary>بازبینی ثبت واقعیت مصنوعی</summary>${renderFinanceActionState(model, spineView, "bank")}${renderFinanceActionsSubset(model, spineView, "bank")}</details>`, { badge: stateTag(spineView?.trace?.some((row) => row.bankFactId) ? "success" : "empty", "PB-01 مصنوعی") })}
      ${panel("FIN-Q-OBL-001", "تعهدها و مانده‌ها", `${renderObligationTable(spineView)}${renderRecentFinanceResult(model, "obligation")}<details><summary>بازبینی ثبت تعهد</summary>${renderFinanceActionState(model, spineView, "obligation")}${renderFinanceActionsSubset(model, spineView, "obligation")}</details>`, { badge: stateTag(spineView?.trace?.length ? "success" : "empty", spineView?.trace?.length ? "خوانش canonical" : "خالی") })}
    </div>
    ${panel("FIN-Q-ALLOC-001", "تخصیص و اصلاح رابطه", `${renderAllocationTable(spineView)}${renderRecentFinanceResult(model, "allocation")}${renderFinanceActionState(model, spineView, "allocation")}${renderFinanceActionsSubset(model, spineView, "allocation")}`, { badge: stateTag(financeActionReady(model, spineView, "allocation") ? "action" : "stale", financeActionReady(model, spineView, "allocation") ? "آماده بازبینی" : "غیرفعال") })}
    ${renderFinancialTrace(model, spineView)}`;
}

function renderFinanceActionsSubset(model, spineView, subset) {
  const actionState = financeActionState(model, spineView, subset);
  if (subset === "obligation") return renderObligationForm(actionState);
  if (subset === "bank") return renderBankFactForm(actionState);
  if (subset === "allocation") return renderAllocationForm(actionState);
  return "";
}

export function deriveSpineStages(spineView, receipt = null) {
  const trace = spineView?.trace || [];
  const hasTrace = trace.length > 0;
  const rawState = {
    vehicle: Boolean(spineView?.decisionValid && spineView?.decisionObject?.vehicleId),
    cycle: Boolean(spineView?.decisionValid && spineView?.decisionObject?.ownershipCycleId),
    event: hasTrace && trace.every((row) => row.eventId),
    party: hasTrace && trace.every((row) => row.partyId),
    obligation: hasTrace && trace.every((row) => row.obligationId),
    bank: hasTrace && trace.every((row) => row.bankFactId && isNonNegativeInteger(row.bankFactResidualRial)),
    allocation: hasTrace && trace.every((row) => row.allocationId && isNonNegativeInteger(row.allocationAmountRial)),
    settlement: hasTrace && trace.every((row) => row.settlementState === "settled" && row.outstandingAmountRial === 0),
    cost: Boolean(spineView?.disclosureReady && spineView?.requiredTraceComplete),
    profit: Boolean(spineView?.profitReady),
    partyBalance: Boolean(spineView?.profitReady && isSafeInteger(spineView?.totals?.partyBalanceResidualRial)),
    closeout: Boolean(receipt),
  };
  const stageState = {};
  let upstreamComplete = true;
  for (const [key] of STAGE_LABELS) {
    stageState[key] = Boolean(upstreamComplete && rawState[key]);
    if (!stageState[key]) upstreamComplete = false;
  }
  return Object.freeze(stageState);
}

function renderSpineStages(spineView, receipt) {
  const stageState = deriveSpineStages(spineView, receipt);
  return `<ol class="r1g05-spine">${STAGE_LABELS.map(([key, label]) => `<li class="${stageState[key] ? "is-complete" : "is-pending"}"><span aria-hidden="true">${stageState[key] ? "✓" : "•"}</span><span>${escapeHtml(label)}</span></li>`).join("")}</ol>`;
}

function renderCostTrace(spineView) {
  if (!deriveSpineStages(spineView).cost) return unavailable("هزینه، درآمد و نتیجه پس از نخستین مرحله canonical ناکامل افشا نمی‌شوند");
  const totals = spineView.totals;
  return `<div class="r1g05-table-wrap"><table><thead><tr><th>ورودی</th><th>مبلغ</th></tr></thead><tbody>
    <tr><td data-label="ورودی">درآمد فروش مؤثر</td><td data-label="مبلغ">${money(totals.effectiveSaleRevenueRial)}</td></tr>
    <tr><td data-label="ورودی">هزینه خرید</td><td data-label="مبلغ">${money(totals.acquisitionCostRial)}</td></tr>
    <tr><td data-label="ورودی">هزینه مستقیم</td><td data-label="مبلغ">${money(totals.directCostRial)}</td></tr>
    <tr><td data-label="ورودی">نتیجه مستقل</td><td data-label="مبلغ">${spineView.formulaMatches ? money(spineView.formulaResult) : unavailable("فرمول تطبیق ندارد")}</td></tr>
  </tbody></table></div><p class="r1g05-formula">نتیجه دوره = درآمد فروش مؤثر − هزینه خرید − هزینه مستقیم؛ هر چهار مقدار از همان Trace و همان نسخه بازبینی می‌شوند.</p>${renderObservation(spineView)}<a class="r1g05-text-link" href="#FTR-D-EVID-001">منابع و شواهد فرمول</a>`;
}

function renderPartyTrace(spineView) {
  if (!deriveSpineStages(spineView).partyBalance) return unavailable("مانده طرف حساب تا تکمیل پیوسته مراحل پیشین افشا نمی‌شود");
  const rows = uniqueBy(spineView?.trace || [], "partyId");
  if (!rows.length) return unavailable();
  return `<div class="r1g05-table-wrap"><table><thead><tr><th>طرف حساب</th><th>نقش canonical</th><th>نقش زمینه‌ای</th><th>مانده</th></tr></thead><tbody>${rows.map((row) => `<tr><td data-label="طرف حساب">${machine(row.partyId, "شناسه طرف حساب")}</td><td data-label="نقش canonical">${escapeHtml(row.canonicalPartyRole)}</td><td data-label="نقش زمینه‌ای">${escapeHtml(row.contextualPartyRole)}</td><td data-label="مانده">${money(row.partyBalanceRial)}</td></tr>`).join("")}</tbody></table></div>${renderObservation(spineView)}<p class="r1g05-help">مانده از تعهدهای مؤثر منهای تخصیص‌های مؤثر همین Trace محاسبه شده است.</p>`;
}

function renderInventoryTrace(spineView) {
  if (!deriveSpineStages(spineView).cost) return unavailable("اثر انبار وابسته به مرحله هزینه کامل است");
  const rows = uniqueBy((spineView?.trace || []).filter((row) => row.inventoryMovementId != null), "inventoryMovementId");
  if (!rows.length) return unavailable("اثر انبار مستقیم قابل ردگیری نیست");
  return `<div class="r1g05-table-wrap"><table><thead><tr><th>حرکت</th><th>کالا</th><th>نوع</th><th>اثر مقدار</th></tr></thead><tbody>${rows.map((row) => `<tr><td data-label="حرکت">${machine(row.inventoryMovementId, "شناسه حرکت انبار")}</td><td data-label="کالا">${escapeHtml(row.inventoryItemName || "ناموجود")} ${machine(row.inventoryItemId, "شناسه کالا")}</td><td data-label="نوع">${escapeHtml(row.inventoryMovementType || "ناموجود")}</td><td data-label="اثر مقدار">${formatInteger(row.inventoryQuantityEffect)}</td></tr>`).join("")}</tbody></table></div>`;
}

function renderEvidenceTrace(spineView) {
  if (!deriveSpineStages(spineView).cost) return unavailable("شاهد مالی وابسته به مرحله هزینه کامل است");
  const rows = uniqueBy((spineView?.trace || []).filter((row) => row.evidenceAttachmentId), "evidenceAttachmentId");
  if (!rows.length) return unavailable("شاهد مالی مستقیم قابل ردگیری نیست");
  return `<ul class="r1g05-evidence-list">${rows.map((row) => `<li><div><strong>شاهد هزینه مستقیم</strong><p>${machine(row.evidenceAttachmentId, "شناسه پیوست")} · ${machine(row.evidenceContentSha256, "SHA-256")}</p></div><button type="button" class="r1g05-button r1g05-button--secondary" data-action="load-evidence-attachment" data-attachment-id="${attr(row.evidenceAttachmentId)}">کنترل پیوست</button></li>`).join("")}</ul>`;
}

function renderFinancialTrace(model, spineView) {
  const body = spineView ? `${renderObservation(spineView)}
    ${panel("FTR-B-SPINE-001", "مراحل زنجیره مالی", renderSpineStages(spineView, model.receipt), { badge: stateTag(spineView.profitReady ? "success" : "partial", spineView.profitReady ? "Trace کامل G05" : "توقف در نخستین مرحله ناکامل") })}
    ${panel("FTR-T-COST-001", "هزینه، درآمد و نتیجه", renderCostTrace(spineView))}
    ${panel("FTR-T-OBL-001", "تعهد و تسویه", renderObligationTable(spineView))}
    ${panel("FTR-T-BANK-001", "واقعیت بانکی و disposition", renderBankTable(spineView))}
    ${panel("FTR-T-PARTY-001", "طرف حساب و مانده", renderPartyTrace(spineView))}
    ${panel("FTR-T-INV-001", "اثر انبار و هزینه یک‌باره", renderInventoryTrace(spineView))}
    ${panel("FTR-D-EVID-001", "شواهد Rule Zero", renderEvidenceTrace(spineView))}` : unavailable("ردگیری مالی برای این دوره در دسترس نیست");
  return panel("PG-FTRACE-001", "ردگیری مالی canonical", body, { badge: stateTag(spineView?.profitReady ? "success" : "partial", spineView?.profitReady ? "مجاز و قابل ردگیری" : "افشای مرحله‌ای متوقف") });
}

function renderCloseout(model, spineView) {
  const receipt = model.receipt;
  let receiptBody = "";
  if (receipt) {
    receiptBody = `<div class="r1g05-close-receipt">${stateTag("closed", "بسته‌شده")}
      <dl class="r1g05-data-grid">
        ${dataItem("شناسه رسید", receipt.id, { machineValue: true })}
        ${dataItem("تاریخ کسب‌وکار بستن", receipt.closedOn, { machineValue: true })}
        ${dataItem("زمان ثبت رسید", receipt.createdAt, { machineValue: true })}
        ${dataItem("هش snapshot", receipt.financialSnapshotHash, { machineValue: true })}
      </dl></div>`;
  } else {
    const disabled = model.stale || !spineView?.closeReady ? " disabled" : "";
    const actionBlockers = spineView?.actionReadiness?.closeout?.blockers || ["ACTION_CONTEXT_UNAVAILABLE"];
    receiptBody = `${blockerList([...new Set([...(spineView?.blockers || []), ...actionBlockers])])}<form class="r1g05-form r1g05-form--compact" data-form="closeout-create" novalidate>
      <label>تاریخ صریح بستن <input name="closedOn" type="date" required${disabled}></label>
      <button class="r1g05-button" type="submit"${disabled}>بازبینی و ثبت رسید تغییرناپذیر</button>
    </form>`;
  }
  return panel("PG-CLOSE-001", "کنترل بستن دوره", panel("CLOSE-G-GATE-001", "Gate تازه و فرمان بستن", receiptBody, {
    badge: stateTag(receipt ? "closed" : spineView?.closeReady && !model.stale ? "success" : "blocked", receipt ? "رسید نهایی" : spineView?.closeReady && !model.stale ? "آماده اقدام" : "غیرفعال"),
  }), { badge: stateTag(receipt ? "closed" : "action", receipt ? "تکمیل‌شده" : "فقط مدیریت") });
}

function renderWorkspaceContent(model) {
  if (model.phase === "loading-data") return renderLoading("در حال دریافت داده مجاز دوره…");
  if (model.phase === "error") return renderSafeError(model);
  if (!model.cycleId || !model.operational) {
    return `<div class="r1g05-empty" role="status"><h2>یک دوره مجاز را انتخاب کنید</h2><p>هیچ شمارش یا نتیجه‌ای پیش از دریافت server-side دامنه نمایش داده نمی‌شود.</p></div>`;
  }
  const spineView = model.spine ? deriveSpineView(model.spine, model.transportReceivedAt, model.receipt) : null;
  if (model.role === R1_G05_ROLES.OPERATIONS) {
    return `${renderStaleNotice(model)}
      <div class="r1g05-layout r1g05-layout--single">
        <div class="r1g05-layout__main">${renderCycleAndEvent(model)}</div>
      </div>`;
  }
  const roleContent = model.role === R1_G05_ROLES.MANAGEMENT
    ? renderManagement(model, spineView)
      : renderFinance(model, spineView);
  return `${renderStaleNotice(model)}
    <div class="r1g05-layout">
      <div class="r1g05-layout__main">${roleContent}</div>
      <aside class="r1g05-layout__context" aria-label="زمینه عملیاتی مجاز">${renderCycleAndEvent(model)}</aside>
    </div>`;
}

export function renderApp(model) {
  if (model.phase === "forbidden") return renderForbidden();
  if (model.phase === "authentication-required") return renderAuthenticationRequired();
  if (model.phase === "error" && !isEnabledRole(model.role)) {
    return `<main class="r1g05-safe-page" id="r1g05-main" tabindex="-1">${renderSafeError(model)}</main>`;
  }
  if (!isEnabledRole(model.role)) {
    return `<main class="r1g05-safe-page" id="r1g05-main" tabindex="-1">${renderLoading("در حال دریافت نقش و دامنه مجاز از سرور…")}</main>`;
  }
  const pageId = ROLE_PAGE_IDS[model.role];
  return `<a class="r1g05-skip" href="#r1g05-critical">پرش به اقدام‌های مهم</a>
    ${renderRoleHeader(model)}
    <main id="r1g05-main" class="r1g05-main" tabindex="-1">
      ${renderNotice(model)}
      <section id="${attr(pageId)}" class="r1g05-workspace" aria-labelledby="${attr(pageId)}-title">
        <div class="r1g05-workspace__intro">
          <div><p class="r1g05-component-id">${machine(pageId, "شناسه صفحه")}</p><h2 id="${attr(pageId)}-title">میز کار ${escapeHtml(roleLabel(model.role))}</h2></div>
          <p>مجوز و دامنه از Backend/API دریافت می‌شود؛ این صفحه هیچ نقش یا Capability ایجاد نمی‌کند.</p>
        </div>
        ${renderCycleSelector(model)}
        <div id="r1g05-critical">${renderWorkspaceContent(model)}</div>
      </section>
    </main>`;
}
