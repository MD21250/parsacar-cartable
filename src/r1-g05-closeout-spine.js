import { pendingUnpricedProviderWork } from "./p0-operational-capture.js";

const PREFIX = "/api/r1/g05";
const FINANCIAL_SPINE_SCHEMA_VERSION = "r1-g05-financial-spine-v2";
const FINANCIAL_SPINE_READ_CONTRACT_VERSION = "r1-g05-financial-spine-read-v4";
const FINANCIAL_SPINE_DATABASE_SCHEMA_VERSION = "0039-r1-g03-third-party-reversal";

export const R1_G05_ROLES = Object.freeze({
  MANAGEMENT: "ROLE-MANAGEMENT",
  FINANCE: "ROLE-FINANCE",
  OPERATIONS: "ROLE-OPERATIONS",
  TECH_ASSIGNED: "ROLE-TECH-ASSIGNED",
  SELF_SERVICE: "ROLE-SELF-SERVICE",
});

const ENABLED_ROLES = new Set([
  R1_G05_ROLES.MANAGEMENT,
  R1_G05_ROLES.FINANCE,
  R1_G05_ROLES.OPERATIONS,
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
const PROJECTION_KINDS = Object.freeze(["vehicle_dossier", "ownership_cycle", "yearbook"]);
const ECONOMIC_ROLES = Object.freeze({
  vehicle_acquisition: Object.freeze({ role: "acquisition_cost", direction: "payable", partyRole: "creditor" }),
  direct_installed_part: Object.freeze({ role: "direct_installed_part_cost", direction: "payable", partyRole: "provider" }),
  vehicle_sale: Object.freeze({ role: "sale_revenue", direction: "receivable", partyRole: "debtor" }),
});
const FINANCIAL_EVENT_TYPES = new Set(["installed_part", "direct_installed_part", "vehicle_acquisition", "vehicle_sale"]);
const ALLOWED_ATTACHMENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const SYNTHETIC_PB01_ACCOUNT = Object.freeze({
  id: "account-pb01",
  canonicalIdentityKey: "synthetic:pb01",
  sourceType: "synthetic_fixture",
  sourceReference: "PB-01",
  accountKind: "bank",
  privacyClass: "financial",
  currency: "IRR",
});

const DECISION_STATE_VECTOR_FIELDS = Object.freeze([
  ["ownershipCycleId", "text"],
  ["vehicleId", "text"],
  ["cycleStatus", "text"],
  ["cycleOpenedOn", "text"],
  ["cycleClosedOn", "text"],
  ["cycleUpdatedAt", "text"],
  ["eventRevisionCount", "number"],
  ["eventRevisionSum", "number"],
  ["projectionCount", "number"],
  ["projectionRevisionSum", "number"],
  ["attachmentIntentCount", "number"],
  ["pendingAttachmentCount", "number"],
  ["availableAttachmentCount", "number"],
  ["attachmentIntegrityCount", "number"],
  ["attachmentSizeSum", "number"],
  ["cycleObligationCount", "number"],
  ["cycleObligationRevisionSum", "number"],
  ["cycleObligationAmountSum", "number"],
  ["obligationCycleLinkCount", "number"],
  ["obligationAttributedAmountSum", "number"],
  ["financeEventLinkCount", "number"],
  ["pb01AccountRowCount", "number"],
  ["pb01AccountRevisionSum", "number"],
  ["pb01BankFactCount", "number"],
  ["pb01BankFactRevisionSum", "number"],
  ["pb01BankFactAmountSum", "number"],
  ["pb01AllocationCount", "number"],
  ["pb01AllocationRevisionSum", "number"],
  ["pb01AllocationAmountSum", "number"],
  ["cycleAllocationCount", "number"],
  ["cycleAllocationRevisionSum", "number"],
  ["cycleAllocationAmountSum", "number"],
  ["r1FinanceReceiptCount", "number"],
  ["r1FinanceAuditCount", "number"],
  ["closeoutReceiptCount", "number"],
  ["activePartyCount", "number"],
  ["inventoryMovementCount", "number"],
]);

const DECISION_STATE_VECTOR_SELECT = `SELECT
  cycle.id AS ownershipCycleId,
  cycle.vehicle_id AS vehicleId,
  cycle.status AS cycleStatus,
  cycle.opened_on AS cycleOpenedOn,
  COALESCE(cycle.closed_on,'') AS cycleClosedOn,
  COALESCE(cycle.updated_at,'') AS cycleUpdatedAt,
  (SELECT COUNT(*) FROM r1_g05_event_revisions revision
    JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=revision.event_id
    WHERE event_cycle.ownership_cycle_id=cycle.id) AS eventRevisionCount,
  (SELECT COALESCE(SUM(revision.revision),0) FROM r1_g05_event_revisions revision
    JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=revision.event_id
    WHERE event_cycle.ownership_cycle_id=cycle.id) AS eventRevisionSum,
  (SELECT COUNT(*) FROM r1_g05_event_projection_heads projection
    JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=projection.event_id
    WHERE event_cycle.ownership_cycle_id=cycle.id) AS projectionCount,
  (SELECT COALESCE(SUM(projection.source_revision),0) FROM r1_g05_event_projection_heads projection
    JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=projection.event_id
    WHERE event_cycle.ownership_cycle_id=cycle.id) AS projectionRevisionSum,
  (SELECT COUNT(*) FROM r1_g05_attachment_intents intent
    WHERE intent.ownership_cycle_id=cycle.id) AS attachmentIntentCount,
  (SELECT COUNT(*) FROM r1_g05_attachment_intents intent
    WHERE intent.ownership_cycle_id=cycle.id AND intent.state='pending_r2') AS pendingAttachmentCount,
  (SELECT COUNT(*) FROM r1_g05_attachment_intents intent
    WHERE intent.ownership_cycle_id=cycle.id AND intent.state='available') AS availableAttachmentCount,
  (SELECT COUNT(*) FROM r1_g05_attachment_integrity integrity
    WHERE integrity.ownership_cycle_id=cycle.id) AS attachmentIntegrityCount,
  (SELECT COALESCE(SUM(attachment.size_bytes),0)
    FROM r1_g05_attachment_integrity integrity
    JOIN attachments attachment ON attachment.id=integrity.attachment_id
    WHERE integrity.ownership_cycle_id=cycle.id) AS attachmentSizeSum,
  (SELECT COUNT(*) FROM finance_obligations_v2 obligation
    JOIN finance_obligation_cycles_v2 cycle_link ON cycle_link.obligation_id=obligation.id
    WHERE cycle_link.ownership_cycle_id=cycle.id) AS cycleObligationCount,
  (SELECT COALESCE(SUM(obligation.revision),0) FROM finance_obligations_v2 obligation
    JOIN finance_obligation_cycles_v2 cycle_link ON cycle_link.obligation_id=obligation.id
    WHERE cycle_link.ownership_cycle_id=cycle.id) AS cycleObligationRevisionSum,
  (SELECT COALESCE(SUM(obligation.amount_rial),0) FROM finance_obligations_v2 obligation
    JOIN finance_obligation_cycles_v2 cycle_link ON cycle_link.obligation_id=obligation.id
    WHERE cycle_link.ownership_cycle_id=cycle.id) AS cycleObligationAmountSum,
  (SELECT COUNT(*) FROM finance_obligation_cycles_v2 cycle_link
    WHERE cycle_link.ownership_cycle_id=cycle.id) AS obligationCycleLinkCount,
  (SELECT COALESCE(SUM(cycle_link.attributed_amount_rial),0) FROM finance_obligation_cycles_v2 cycle_link
    WHERE cycle_link.ownership_cycle_id=cycle.id) AS obligationAttributedAmountSum,
  (SELECT COUNT(*) FROM r1_g05_finance_event_links finance_link
    WHERE finance_link.ownership_cycle_id=cycle.id) AS financeEventLinkCount,
  (SELECT COUNT(*) FROM finance_accounts_v2 account
    WHERE account.id='account-pb01' AND account.canonical_identity_key='synthetic:pb01'
      AND account.source_type='synthetic_fixture' AND account.source_reference='PB-01') AS pb01AccountRowCount,
  (SELECT COALESCE(SUM(account.revision),0) FROM finance_accounts_v2 account
    WHERE account.id='account-pb01' AND account.canonical_identity_key='synthetic:pb01'
      AND account.source_type='synthetic_fixture' AND account.source_reference='PB-01') AS pb01AccountRevisionSum,
  (SELECT COUNT(*) FROM finance_bank_facts_v2 fact
    WHERE fact.financial_account_id='account-pb01'
      AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
            WHERE entry.ownership_cycle_id=cycle.id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
            WHERE scoped.bank_fact_id=fact.id AND scoped.ownership_cycle_id=cycle.id))) AS pb01BankFactCount,
  (SELECT COALESCE(SUM(fact.revision),0) FROM finance_bank_facts_v2 fact
    WHERE fact.financial_account_id='account-pb01'
      AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
            WHERE entry.ownership_cycle_id=cycle.id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
            WHERE scoped.bank_fact_id=fact.id AND scoped.ownership_cycle_id=cycle.id))) AS pb01BankFactRevisionSum,
  (SELECT COALESCE(SUM(fact.amount_rial),0) FROM finance_bank_facts_v2 fact
    WHERE fact.financial_account_id='account-pb01'
      AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
            WHERE entry.ownership_cycle_id=cycle.id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
            WHERE scoped.bank_fact_id=fact.id AND scoped.ownership_cycle_id=cycle.id))) AS pb01BankFactAmountSum,
  (SELECT COUNT(*) FROM finance_allocations_v2 allocation
    JOIN finance_bank_facts_v2 fact ON fact.id=allocation.bank_fact_id
    WHERE fact.financial_account_id='account-pb01'
      AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
            WHERE entry.ownership_cycle_id=cycle.id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
            WHERE scoped.bank_fact_id=fact.id AND scoped.ownership_cycle_id=cycle.id))) AS pb01AllocationCount,
  (SELECT COALESCE(SUM(allocation.revision),0) FROM finance_allocations_v2 allocation
    JOIN finance_bank_facts_v2 fact ON fact.id=allocation.bank_fact_id
    WHERE fact.financial_account_id='account-pb01'
      AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
            WHERE entry.ownership_cycle_id=cycle.id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
            WHERE scoped.bank_fact_id=fact.id AND scoped.ownership_cycle_id=cycle.id))) AS pb01AllocationRevisionSum,
  (SELECT COALESCE(SUM(allocation.amount_rial),0) FROM finance_allocations_v2 allocation
    JOIN finance_bank_facts_v2 fact ON fact.id=allocation.bank_fact_id
    WHERE fact.financial_account_id='account-pb01'
      AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
            WHERE entry.ownership_cycle_id=cycle.id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
            WHERE scoped.bank_fact_id=fact.id AND scoped.ownership_cycle_id=cycle.id))) AS pb01AllocationAmountSum,
  (SELECT COUNT(*) FROM finance_allocations_v2 allocation
    JOIN r1_g05_finance_event_links finance_link ON finance_link.obligation_id=allocation.obligation_id
    WHERE finance_link.ownership_cycle_id=cycle.id) AS cycleAllocationCount,
  (SELECT COALESCE(SUM(allocation.revision),0) FROM finance_allocations_v2 allocation
    JOIN r1_g05_finance_event_links finance_link ON finance_link.obligation_id=allocation.obligation_id
    WHERE finance_link.ownership_cycle_id=cycle.id) AS cycleAllocationRevisionSum,
  (SELECT COALESCE(SUM(allocation.amount_rial),0) FROM finance_allocations_v2 allocation
    JOIN r1_g05_finance_event_links finance_link ON finance_link.obligation_id=allocation.obligation_id
    WHERE finance_link.ownership_cycle_id=cycle.id) AS cycleAllocationAmountSum,
  CASE WHEN EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry WHERE entry.ownership_cycle_id=cycle.id)
      AND EXISTS (SELECT 1 FROM r1_g05_closeout_receipts receipt WHERE receipt.ownership_cycle_id=cycle.id)
    THEN (SELECT COUNT(*) FROM finance_idempotency_receipts_v2 receipt
      WHERE receipt.command_type LIKE 'r1_g05.finance.%' AND (
        EXISTS (SELECT 1 FROM r1_g05_finance_event_links link
          WHERE link.ownership_cycle_id=cycle.id AND link.obligation_id=receipt.target_id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
          WHERE scoped.ownership_cycle_id=cycle.id AND scoped.bank_fact_id=receipt.target_id)
        OR EXISTS (SELECT 1 FROM finance_allocations_v2 allocation
          JOIN r1_g05_finance_event_links link ON link.obligation_id=allocation.obligation_id
          WHERE link.ownership_cycle_id=cycle.id AND allocation.id=receipt.target_id)
      ))
    ELSE (SELECT COUNT(*) FROM finance_idempotency_receipts_v2 receipt
      WHERE receipt.command_type LIKE 'r1_g05.finance.%') END AS r1FinanceReceiptCount,
  CASE WHEN EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry WHERE entry.ownership_cycle_id=cycle.id)
    THEN (SELECT COUNT(*) FROM finance_audit_events_v2 audit
      WHERE audit.reason_code IN ('R1_G05_CANONICAL_CREATE','R1_G05_CLOSEOUT') AND (
        EXISTS (SELECT 1 FROM r1_g05_finance_event_links link
          WHERE link.ownership_cycle_id=cycle.id AND link.obligation_id=audit.target_id)
        OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
          WHERE scoped.ownership_cycle_id=cycle.id AND scoped.bank_fact_id=audit.target_id)
        OR EXISTS (SELECT 1 FROM finance_allocations_v2 allocation
          JOIN r1_g05_finance_event_links link ON link.obligation_id=allocation.obligation_id
          WHERE link.ownership_cycle_id=cycle.id AND allocation.id=audit.target_id)
        OR EXISTS (SELECT 1 FROM r1_g05_closeout_receipts receipt
          WHERE receipt.ownership_cycle_id=cycle.id AND receipt.id=audit.target_id)
      ))
    ELSE (SELECT COUNT(*) FROM finance_audit_events_v2 audit
      WHERE audit.reason_code IN ('R1_G05_CANONICAL_CREATE','R1_G05_CLOSEOUT')) END AS r1FinanceAuditCount,
  (SELECT COUNT(*) FROM r1_g05_closeout_receipts receipt
    WHERE receipt.ownership_cycle_id=cycle.id) AS closeoutReceiptCount,
  CASE WHEN EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry WHERE entry.ownership_cycle_id=cycle.id)
    THEN (SELECT COUNT(DISTINCT party.id) FROM contact_entities party
      JOIN finance_obligation_parties_v2 obligation_party ON obligation_party.party_id=party.id
      JOIN r1_g05_finance_event_links link ON link.obligation_id=obligation_party.obligation_id
      WHERE link.ownership_cycle_id=cycle.id AND party.active=1)
    ELSE (SELECT COUNT(*) FROM contact_entities party WHERE party.active=1) END AS activePartyCount,
  (SELECT COUNT(*) FROM inventory_movements movement
    JOIN inventory_movement_cycles movement_cycle ON movement_cycle.movement_id=movement.id
    WHERE movement_cycle.ownership_cycle_id=cycle.id AND movement.vehicle_id=cycle.vehicle_id) AS inventoryMovementCount
FROM vehicle_ownership_cycles cycle
WHERE cycle.id=?`;

const DECISION_STATE_VECTOR_JSON_ARGUMENTS = DECISION_STATE_VECTOR_FIELDS
  .map(([field]) => `'${field}',state.${field}`)
  .join(",");

const DECISION_SNAPSHOT_COMPONENTS = Object.freeze([
  { section: "clock", select: `SELECT 'clock' AS section,json_object(
    'asOf',strftime('%Y-%m-%dT%H:%M:%fZ','now')
  ) AS payload
  FROM state_vector state` },
  { section: "state", select: `SELECT 'state' AS section,json_object(${DECISION_STATE_VECTOR_JSON_ARGUMENTS}) AS payload
  FROM state_vector state` },
  { section: "spine", select: `SELECT 'spine' AS section,json_object(
    'ownershipCycleId',spine.ownership_cycle_id,
    'vehicleId',spine.vehicle_id,
    'legacyGateState',spine.completeness_state,
    'effectiveSaleRevenueRial',spine.effective_sale_revenue_rial,
    'acquisitionCostRial',spine.acquisition_cost_rial,
    'directCostRial',spine.direct_cost_rial,
    'vehicleProfitRial',spine.vehicle_profit_rial,
    'unresolvedMaterialCount',spine.unresolved_material_count,
    'evidenceGapCount',spine.evidence_gap_count,
    'inventoryEffectGapCount',spine.inventory_effect_gap_count,
    'inventoryEffectCount',spine.inventory_effect_count,
    'partyBalanceResidualRial',spine.party_balance_residual_rial,
    'pendingAttachmentCount',spine.pending_attachment_count,
    'untracedFinanceCount',spine.untraced_finance_count,
    'bankFactResidualRial',spine.bank_fact_residual_rial
  ) AS payload
  FROM r1_g05_cycle_financial_spine_v1 spine
  JOIN state_vector state ON state.ownershipCycleId=spine.ownership_cycle_id` },
  { section: "trace", select: `SELECT 'trace' AS section,json_object(
    'vehicleId',trace.vehicle_id,
    'ownershipCycleId',trace.ownership_cycle_id,
    'eventId',trace.event_id,
    'taskId',(SELECT task.task_id FROM r1_g05_event_task_links task WHERE task.event_id=trace.event_id),
    'obligationId',trace.obligation_id,
    'evidenceAttachmentId',trace.evidence_attachment_id,
    'evidenceContentSha256',trace.evidence_content_sha256,
    'economicRole',trace.economic_role,
    'economicSourceIdentity',trace.economic_source_identity,
    'saleId',(SELECT sale.id FROM r1_g01_cycle_sales sale WHERE sale.obligation_id=trace.obligation_id),
    'direction',trace.direction,
    'effectiveAmountRial',trace.effective_amount_rial,
    'attributedCostRial',trace.attributed_cost_rial,
    'allocatedAmountRial',trace.allocated_amount_rial,
    'outstandingAmountRial',trace.outstanding_amount_rial,
    'settlementState',trace.settlement_state,
    'allocationId',trace.allocation_id,
    'partyId',trace.party_id,
    'canonicalPartyRole',trace.canonical_party_role,
    'contextualPartyRole',trace.contextual_party_role,
    'partyBalanceRial',trace.party_balance_rial,
    'inventoryMovementId',trace.inventory_movement_id,
    'inventoryItemId',trace.inventory_item_id,
    'inventoryItemName',trace.inventory_item_name,
    'inventoryMovementType',trace.inventory_movement_type,
    'inventoryQuantityEffect',trace.inventory_quantity_effect,
    'bankFactId',trace.bank_fact_id,
    'allocationAmountRial',trace.allocation_effect_rial,
    'bankFactAmountRial',trace.bank_fact_amount_rial,
    'bankFactResidualRial',trace.bank_fact_residual_rial,
    'bankReconciliationState',trace.bank_reconciliation_state
  ) AS payload
  FROM r1_g05_financial_evidence_trace_v1 trace
  JOIN state_vector state ON state.ownershipCycleId=trace.ownership_cycle_id` },
  { section: "event", select: `SELECT 'event' AS section,json_object(
    'id',event.event_id,
    'revision',event.revision,
    'eventType',event.event_type,
    'attachmentAuthorizationClass',event.attachment_authorization_class,
    'status',event.status
  ) AS payload
  FROM r1_g05_event_current_v1 event
  JOIN domain_record_cycles event_cycle ON event_cycle.domain_record_id=event.event_id
  JOIN state_vector state ON state.ownershipCycleId=event_cycle.ownership_cycle_id` },
  { section: "party", select: `SELECT 'party' AS section,json_object(
    'id',party.id,
    'displayName',party.display_name
  ) AS payload
  FROM contact_entities party
  CROSS JOIN state_vector state
  WHERE party.active=1 AND (
    NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
      WHERE entry.ownership_cycle_id=state.ownershipCycleId)
    OR state.closeoutReceiptCount=0
    OR EXISTS (SELECT 1 FROM finance_obligation_parties_v2 obligation_party
      JOIN r1_g05_finance_event_links link ON link.obligation_id=obligation_party.obligation_id
      WHERE obligation_party.party_id=party.id
        AND link.ownership_cycle_id=state.ownershipCycleId)
  )` },
  { section: "attachment", select: `SELECT 'attachment' AS section,json_object(
    'id',integrity.attachment_id,
    'eventId',integrity.source_id,
    'contentSha256',integrity.content_sha256,
    'authorizationClass',integrity.authorization_class,
    'availabilityState',integrity.availability_state
  ) AS payload
  FROM r1_g05_attachment_integrity integrity
  JOIN state_vector state ON state.ownershipCycleId=integrity.ownership_cycle_id
  WHERE integrity.authorization_class='financial'` },
  { section: "inventory", select: `SELECT 'inventory' AS section,json_object(
    'id',movement.id,
    'itemId',movement.item_id,
    'movementType',movement.movement_type,
    'quantity',movement.quantity,
    'usedByDirectCost',EXISTS(
      SELECT 1 FROM r1_g05_finance_event_links used
      WHERE used.inventory_movement_id=movement.id
        AND used.economic_role='direct_installed_part_cost'
    )
  ) AS payload
  FROM inventory_movements movement
  JOIN inventory_movement_cycles movement_cycle ON movement_cycle.movement_id=movement.id
  JOIN state_vector state ON state.ownershipCycleId=movement_cycle.ownership_cycle_id
    AND state.vehicleId=movement.vehicle_id
  WHERE movement.movement_type IN ('issue','install','issue_install','خروج','نصب')
    AND movement.quantity>0` },
  { section: "obligation", select: `SELECT 'obligation' AS section,json_object(
    'id',obligation.id,
    'direction',obligation.direction,
    'economicRole',finance_link.economic_role,
    'eventId',finance_link.event_id,
    'effectiveAmountRial',obligation.effective_amount_rial,
    'outstandingAmountRial',obligation.outstanding_amount_rial,
    'lineageState',obligation.lineage_state
  ) AS payload
  FROM finance_obligation_effective_states_v2 obligation
  JOIN r1_g05_finance_event_links finance_link ON finance_link.obligation_id=obligation.id
  JOIN state_vector state ON state.ownershipCycleId=finance_link.ownership_cycle_id
  WHERE obligation.lineage_state='active'` },
  { section: "bank", select: `SELECT 'bank' AS section,json_object(
    'id',residual.bank_fact_id,
    'direction',residual.direction,
    'amountRial',residual.gross_amount_rial,
    'residualRial',residual.unallocated_amount_rial,
    'effectiveState',residual.effective_state,
    'sourceIdentity',fact.source_identity_key,
    'foreignCycleCount',(
      SELECT COUNT(DISTINCT other_link.ownership_cycle_id)
      FROM finance_effective_allocations_v2 allocation
      JOIN r1_g05_finance_event_links other_link ON other_link.obligation_id=allocation.obligation_id
      WHERE allocation.bank_fact_id=residual.bank_fact_id
        AND other_link.ownership_cycle_id<>state.ownershipCycleId
    )
  ) AS payload
  FROM finance_bank_fact_residuals_v2 residual
  JOIN finance_bank_facts_v2 fact ON fact.id=residual.bank_fact_id
  JOIN finance_account_effective_states_v2 account ON account.id=residual.financial_account_id
  CROSS JOIN state_vector state
  WHERE account.id='account-pb01'
    AND account.canonical_identity_key='synthetic:pb01'
    AND account.source_type='synthetic_fixture'
    AND account.source_reference='PB-01'
    AND account.account_kind='bank'
    AND account.privacy_class='financial'
    AND account.currency='IRR'
    AND account.effective_state='active'
    AND residual.effective_state='active'
    AND (NOT EXISTS (SELECT 1 FROM r1_g01_cycle_entries entry
          WHERE entry.ownership_cycle_id=state.ownershipCycleId)
      OR EXISTS (SELECT 1 FROM r1_g01_bank_fact_cycles scoped
          WHERE scoped.bank_fact_id=residual.bank_fact_id
            AND scoped.ownership_cycle_id=state.ownershipCycleId))` },
  { section: "account", select: `SELECT 'account' AS section,json_object(
    'id',account.id,
    'currency',account.currency,
    'accountKind',account.account_kind,
    'privacyClass',account.privacy_class,
    'effectiveState',account.effective_state
  ) AS payload
  FROM finance_account_effective_states_v2 account
  CROSS JOIN state_vector state
  WHERE account.id='account-pb01'
    AND account.canonical_identity_key='synthetic:pb01'
    AND account.source_type='synthetic_fixture'
    AND account.source_reference='PB-01'
    AND account.account_kind='bank'
    AND account.privacy_class='financial'
    AND account.currency='IRR'
    AND account.effective_state='active'` },
  { section: "receipt", select: `SELECT 'receipt' AS section,json_object('id',receipt.id) AS payload
  FROM r1_g05_closeout_receipts receipt
  JOIN state_vector state ON state.ownershipCycleId=receipt.ownership_cycle_id` },
].map(({ section, select }) => Object.freeze({
  section,
  sql: `/* r1-g05-decision-snapshot:${section} */
WITH state_vector AS (${DECISION_STATE_VECTOR_SELECT})
${select}
ORDER BY payload`,
})));

class ApiError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function isR1G05Path(pathname) {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

export async function handleR1G05Api(request, env, profile) {
  const url = new URL(request.url);
  if (!isR1G05Path(url.pathname)) return null;
  if (!env?.DB?.prepare) return internalError();

  try {
    const authorization = await effectiveAuthorization(env.DB, profile.id, new Date().toISOString());
    if (!authorization || !ENABLED_ROLES.has(authorization.role)
      || !authorization.capabilities.has(R1_G05_CAPABILITIES.ACCESS)) return unavailable();
    const actor = Object.freeze({
      subjectId: String(profile.id),
      fullName: String(profile.fullName || profile.full_name || profile.id),
      ...authorization,
    });

    if (url.pathname === `${PREFIX}/role` && request.method === "GET") {
      return json({ role: actor.role, subjectId: actor.subjectId, membershipId: actor.membershipId, organizationId: actor.organizationId });
    }

    if (url.pathname === `${PREFIX}/events` && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.EVENT_CREATE);
      return json(await createEvent(request, env.DB, actor), 201);
    }

    const correction = url.pathname.match(/^\/api\/r1\/g05\/events\/([^/]+)\/corrections$/);
    if (correction && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.EVENT_CORRECT);
      const eventId = decodeURIComponent(correction[1]);
      await requireObjectScope(env.DB, actor, "event", eventId);
      return json(await correctEvent(request, env.DB, actor, eventId));
    }

    const eventRead = url.pathname.match(/^\/api\/r1\/g05\/events\/([^/]+)$/);
    if (eventRead && request.method === "GET") {
      requireCapability(actor, R1_G05_CAPABILITIES.EVENT_READ);
      const eventId = decodeURIComponent(eventRead[1]);
      await requireObjectScope(env.DB, actor, "event", eventId);
      const event = await loadEvent(env.DB, eventId);
      if (!event) return unavailable();
      return json({ event });
    }

    const attachmentCreate = url.pathname.match(/^\/api\/r1\/g05\/events\/([^/]+)\/attachments$/);
    if (attachmentCreate && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.EVENT_READ);
      return json(await createAttachment(request, env, actor, decodeURIComponent(attachmentCreate[1])), 201);
    }

    const attachmentRead = url.pathname.match(/^\/api\/r1\/g05\/attachments\/([^/]+)\/(metadata|content)$/);
    if (attachmentRead && request.method === "GET") {
      return await readAttachment(env, actor, decodeURIComponent(attachmentRead[1]), attachmentRead[2]);
    }

    if (url.pathname === `${PREFIX}/finance/obligations` && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.FINANCE_WRITE);
      await requireObjectScope(env.DB, actor, "organization", actor.organizationId);
      return json(await createObligation(request, env, actor), 201);
    }

    if (url.pathname === `${PREFIX}/finance/bank-facts` && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.FINANCE_WRITE);
      await requireObjectScope(env.DB, actor, "organization", actor.organizationId);
      return json(await createSyntheticBankFact(request, env, actor), 201);
    }

    if (url.pathname === `${PREFIX}/finance/allocations` && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.FINANCE_WRITE);
      await requireObjectScope(env.DB, actor, "organization", actor.organizationId);
      return json(await createAllocation(request, env, actor), 201);
    }

    const operationalSummary = url.pathname.match(/^\/api\/r1\/g05\/cycles\/([^/]+)\/operational-summary$/);
    if (operationalSummary && request.method === "GET") {
      requireCapability(actor, R1_G05_CAPABILITIES.EVENT_READ);
      const ownershipCycleId = decodeURIComponent(operationalSummary[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      const summary = await loadOperationalSummary(env.DB, ownershipCycleId);
      if (!summary) return unavailable();
      return json({ schemaVersion: "r1-g05-operational-summary-v1", summary });
    }

    const spine = url.pathname.match(/^\/api\/r1\/g05\/cycles\/([^/]+)\/financial-spine$/);
    if (spine && request.method === "GET") {
      requireCapability(actor, R1_G05_CAPABILITIES.FINANCE_READ);
      const ownershipCycleId = decodeURIComponent(spine[1]);
      const scope = await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      const result = await loadFinancialSpine(env, actor, ownershipCycleId, scope);
      if (!result) return unavailable();
      return json(result);
    }

    const closeout = url.pathname.match(/^\/api\/r1\/g05\/cycles\/([^/]+)\/closeout$/);
    if (closeout && request.method === "POST") {
      requireCapability(actor, R1_G05_CAPABILITIES.CLOSEOUT_CREATE);
      const ownershipCycleId = decodeURIComponent(closeout[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      return json(await closeCycle(request, env, actor, ownershipCycleId), 201);
    }

    const receipt = url.pathname.match(/^\/api\/r1\/g05\/cycles\/([^/]+)\/closeout-receipt$/);
    if (receipt && request.method === "GET") {
      requireCapability(actor, R1_G05_CAPABILITIES.FINANCE_READ);
      const ownershipCycleId = decodeURIComponent(receipt[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      const result = await loadCloseoutReceipt(env.DB, ownershipCycleId);
      if (!result) return unavailable();
      return json({ receipt: result });
    }

    return unavailable();
  } catch (error) {
    if (error instanceof ApiError) return apiError(error);
    const message = String(error?.message || error);
    if (message.includes("overallocation")) {
      return apiError(new ApiError("R1_ALLOCATION_EXCEEDS_RESIDUAL", 409, "مبلغ تخصیص از مانده مجاز بیشتر است"));
    }
    if (message.includes("R1_G05_CLOSEOUT_BLOCKED_CURRENT_STATE")) {
      return apiError(new ApiError("R1_CLOSEOUT_BLOCKED_CURRENT_STATE", 409, "وضعیت مالی در مرز اتمیک بستن تغییر کرده است"));
    }
    if (message.includes("R1_G05_POST_CLOSE_MUTATION_FORBIDDEN")) {
      return apiError(new ApiError("R1_POST_CLOSE_MUTATION_FORBIDDEN", 409, "تغییر عادی پس از بستن مالی مجاز نیست"));
    }
    if (message.includes("R1_G05_ECONOMIC_SOURCE_IDENTITY_INVALID")) {
      return apiError(new ApiError("R1_ECONOMIC_SOURCE_IDENTITY_INVALID", 409, "هویت منبع اقتصادی canonical نامعتبر است"));
    }
    if (message.includes("R1_G01_ALLOCATION_CROSS_CYCLE_FORBIDDEN")) {
      return apiError(new ApiError("R1_CROSS_CYCLE_ALLOCATION_FORBIDDEN", 409, "واقعیت بانکی و تعهد باید متعلق به همان چرخه باشند"));
    }
    if (message.includes("R1_G01_CLOSEOUT_REQUIRES_DISTINCT_SALE")) {
      return apiError(new ApiError("R1_DISTINCT_SALE_REQUIRED", 409, "بستن چرخه به فروش مستقل و منطبق همان چرخه نیاز دارد"));
    }
    if (message.includes("R1_G01_SALE_SCOPE_INVALID")
      || message.includes("R1_G01_BANK_FACT_CYCLE_SCOPE_INVALID")
      || message.includes("R1_G01_FINANCE_EVENT_SCOPE_MISMATCH")
      || message.includes("R1_G01_OBLIGATION_CROSS_CYCLE_FORBIDDEN")) {
      return apiError(new ApiError("R1_CYCLE_ISOLATION_CONFLICT", 409, "منبع مالی با چرخه مالکیت منطبق نیست"));
    }
    if (message.includes("R1_G01_CYCLE_CLOSE_TRANSITION_INVALID")) {
      return apiError(new ApiError("R1_CYCLE_CLOSE_STATE_INVALID", 409, "تاریخ بستن باید همه حقایق همان چرخه را پوشش دهد"));
    }
    if (message.includes("UNIQUE constraint failed") || message.includes("constraint failed")) {
      return apiError(new ApiError("R1_CANONICAL_CONFLICT", 409, "ثبت با حقیقت پایدار موجود تعارض دارد"));
    }
    console.error("R1 G05 request failure");
    return internalError();
  }
}

async function effectiveAuthorization(db, subjectId, at) {
  const result = await db.prepare(`SELECT membership.id AS membership_id,membership.organization_id,
      assignment.id AS role_assignment_id,assignment.role_id
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    WHERE membership.subject_id=? AND membership.valid_from<=?
      AND (membership.valid_to IS NULL OR ?<membership.valid_to)
      AND (membership.disabled_at IS NULL OR ?<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR ?<membership.revoked_at)
      AND assignment.valid_from<=?
      AND (assignment.valid_to IS NULL OR ?<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR ?<assignment.revoked_at)
    ORDER BY membership.valid_from DESC,assignment.valid_from DESC,membership.id,assignment.id`)
    .bind(subjectId, at, at, at, at, at, at, at).all();
  const rows = result.results ?? [];
  if (rows.length !== 1) return null;
  const row = rows[0];
  const capabilities = await all(db, `SELECT grant_row.capability_id
    FROM authorization_role_capabilities grant_row
    JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id
    WHERE grant_row.role_id=? ORDER BY grant_row.capability_id`, row.role_id);
  return Object.freeze({
    membershipId: String(row.membership_id),
    organizationId: String(row.organization_id),
    roleAssignmentId: String(row.role_assignment_id),
    role: String(row.role_id),
    capabilities: new Set(capabilities.map((entry) => String(entry.capability_id))),
    authorizedAt: at,
  });
}

function requireCapability(actor, capability) {
  if (!actor.capabilities.has(capability)) throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403, "این نقش مجوز انجام این عملیات را ندارد");
}

async function requireObjectScope(db, actor, scopeKind, objectId) {
  const scoped = await first(db, `SELECT scope.id,scope.scope_kind,scope.object_id
    FROM r1_g05_membership_object_scopes scope
    WHERE scope.membership_id=? AND scope.valid_from<=?
      AND (scope.valid_to IS NULL OR ?<scope.valid_to)
      AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)
      AND ((scope.scope_kind='organization' AND scope.object_id=?)
        OR (scope.scope_kind=? AND scope.object_id=?)
        OR (?='ownership_cycle' AND scope.scope_kind='vehicle'
          AND EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
            JOIN r1_g01_cycle_entries entry ON entry.ownership_cycle_id=cycle.id
            WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id)))
    ORDER BY CASE WHEN scope.scope_kind=? AND scope.object_id=? THEN 0 ELSE 1 END,scope.id
    LIMIT 1`, actor.membershipId, actor.authorizedAt, actor.authorizedAt, actor.authorizedAt,
    actor.organizationId, scopeKind, objectId, scopeKind, objectId, scopeKind, objectId);
  if (!scoped) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  return Object.freeze({
    id: String(scoped.id),
    kind: String(scoped.scope_kind),
    objectId: String(scoped.object_id),
  });
}

async function createEvent(request, db, actor) {
  const body = await jsonBody(request);
  const key = idempotencyKey(request);
  const vehicleId = requiredText(body.vehicleId, "vehicleId", 120);
  const ownershipCycleId = requiredText(body.ownershipCycleId, "ownershipCycleId", 160);
  const occurredOn = requiredBusinessDate(body.occurredOn, "occurredOn");
  const title = requiredText(body.title, "title", 240);
  const description = optionalText(body.description, 4000) ?? "";
  const status = optionalText(body.status, 80) ?? "OPEN";
  const eventType = optionalText(body.eventType, 120) ?? "vehicle_work";
  const attachmentAuthorizationClass = eventAttachmentClass(eventType);
  if (Object.hasOwn(body, "recorderSubjectId") && body.recorderSubjectId !== actor.subjectId) {
    throw new ApiError("R1_RECORDER_ASSERTION_MISMATCH", 409, "ثبت‌کننده فقط از Subject احراز هویت‌شده تعیین می‌شود");
  }
  const performerSubjectId = requiredText(body.performerSubjectId, "performerSubjectId", 120);
  const assigneeSubjectId = optionalText(body.assigneeSubjectId, 120) ?? performerSubjectId;
  if (!actor.capabilities.has(R1_G05_CAPABILITIES.EVENT_ASSIGN_ANY)
    && (performerSubjectId !== actor.subjectId || assigneeSubjectId !== actor.subjectId)) {
    throw new ApiError("R1_ASSIGNMENT_SCOPE_FORBIDDEN", 403, "این نقش فقط می‌تواند کار خود را ثبت کند");
  }

  await requireObjectScope(db, actor, "vehicle", vehicleId);
  await requireObjectScope(db, actor, "ownership_cycle", ownershipCycleId);
  const cycle = await loadCycleForEvent(db, vehicleId, ownershipCycleId, occurredOn);
  if (!cycle) throw new ApiError("R1_CYCLE_IDENTITY_MISMATCH", 409, "چرخه مالکیت با خودرو و تاریخ رویداد منطبق نیست");
  const performer = await first(db, "SELECT id,full_name FROM people WHERE id=? AND active=1", performerSubjectId);
  if (!performer) throw new ApiError("R1_PERFORMER_UNAVAILABLE", 409, "انجام‌دهنده canonical فعال نیست");
  const assignee = assigneeSubjectId === performerSubjectId
    ? performer
    : await first(db, "SELECT id,full_name FROM people WHERE id=? AND active=1", assigneeSubjectId);
  if (!assignee) throw new ApiError("R1_ASSIGNEE_UNAVAILABLE", 409, "مسئول کار فعال نیست");

  const commandType = "r1_g05.event.create";
  const recorderSubjectId = actor.subjectId;
  const fingerprint = await objectHash({ vehicleId, ownershipCycleId, occurredOn, title, description, status,
    eventType, attachmentAuthorizationClass, recorderSubjectId, performerSubjectId, assigneeSubjectId });
  const existing = await commandRetry(db, commandType, key, fingerprint);
  if (existing) return { event: await loadEvent(db, existing.target_id), idempotentReplay: true };

  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const eventId = await stableId("event", `${commandType}:${key}`);
  const revisionId = await stableId("event-revision", `${eventId}:1`);
  const eventScopeId = await stableId("scope", `${actor.membershipId}:event:${eventId}`);
  const taskId = await stableIntegerId(`task:${eventId}`);
  const recordedAt = new Date().toISOString();
  const projectionHash = await objectHash({ eventId, revision: 1, title, description, status, attachmentAuthorizationClass,
    businessOccurredOn: occurredOn, recordedAt, recorderSubjectId, performerSubjectId, assigneeSubjectId });
  const taskTitle = optionalText(body.taskTitle, 240) ?? title;
  const taskDescription = optionalText(body.taskDescription, 4000) ?? description;
  const dueAt = optionalText(body.dueAt, 80);

  const statements = [
    db.prepare(`INSERT INTO r1_g05_command_receipts
      (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
      VALUES (?,?,?,?,'pending',?)`).bind(receiptId, commandType, key, fingerprint, actor.subjectId),
    db.prepare(`INSERT INTO domain_records
      (id,domain_type,status,vehicle_id,created_by_user_id,created_by,occurred_on)
      VALUES (?,'r1_g05_closeout_event',?,?,?,?,?)`).bind(eventId, status, vehicleId, actor.subjectId, actor.fullName, occurredOn),
    db.prepare(`INSERT INTO r1_g05_event_envelopes
      (event_id,business_occurred_on,recorded_at,recorder_subject_id,performer_subject_id)
      VALUES (?,?,?,?,?)`).bind(eventId, occurredOn, recordedAt, recorderSubjectId, performerSubjectId),
    db.prepare(`INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id)
      VALUES (?,?)`).bind(eventId, ownershipCycleId),
    db.prepare(`INSERT INTO r1_g05_event_revisions
      (id,event_id,revision,event_type,attachment_authorization_class,title,description,status,command_receipt_id,created_by_subject_id,recorded_at)
      VALUES (?,?,1,?,?,?,?,?,?,?,?)`).bind(revisionId, eventId, eventType, attachmentAuthorizationClass, title, description, status, receiptId, actor.subjectId, recordedAt),
    db.prepare(`INSERT INTO tasks
      (id,title,description,vehicle_id,assignee,created_by,due_at,priority,tone,status)
      VALUES (?,?,?,?,?,?,?,'عادی','neutral','باز')`).bind(taskId, taskTitle, taskDescription, vehicleId, assignee.full_name, actor.fullName, dueAt),
    db.prepare("INSERT INTO task_cycles (task_id,ownership_cycle_id) VALUES (?,?)").bind(taskId, ownershipCycleId),
    db.prepare("INSERT INTO r1_g05_event_task_links (event_id,task_id,assignee_subject_id) VALUES (?,?,?)")
      .bind(eventId, taskId, assigneeSubjectId),
    db.prepare(`INSERT INTO r1_g05_membership_object_scopes
      (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
      VALUES (?,?,'event',?,?,?,'scope inherited from authorized event creation')`)
      .bind(eventScopeId, actor.membershipId, eventId, actor.authorizedAt, actor.subjectId),
    ...PROJECTION_KINDS.map((kind) => db.prepare(`INSERT INTO r1_g05_event_projection_heads
      (event_id,projection_kind,source_revision,payload_hash) VALUES (?,?,1,?)`).bind(eventId, kind, projectionHash)),
    db.prepare(`UPDATE r1_g05_command_receipts
      SET state='completed',target_kind='event',target_id=?,result_hash=?,completed_at=CURRENT_TIMESTAMP
      WHERE id=? AND state='pending'`).bind(eventId, projectionHash, receiptId),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    const retry = await commandRetry(primaryDb(db), commandType, key, fingerprint);
    if (retry) return { event: await loadEvent(primaryDb(db), retry.target_id), idempotentReplay: true };
    throw error;
  }
  return { event: await loadEvent(db, eventId), idempotentReplay: false };
}

async function correctEvent(request, db, actor, eventId) {
  const current = await loadEvent(db, eventId);
  if (!current) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  const body = await jsonBody(request);
  const key = idempotencyKey(request);
  const title = requiredText(body.title, "title", 240);
  const description = optionalText(body.description, 4000) ?? current.description;
  const status = optionalText(body.status, 80) ?? current.status;
  const correctionReason = requiredText(body.correctionReason, "correctionReason", 500);
  const expectedRevision = positiveInteger(body.expectedRevision, "expectedRevision");
  for (const [field, expected] of [
    ["recorderSubjectId", current.recorderSubjectId],
    ["performerSubjectId", current.performerSubjectId],
    ["businessOccurredOn", current.businessOccurredOn],
    ["recordedAt", current.recordedAt],
    ["assigneeSubjectId", current.task.assigneeSubjectId],
  ]) {
    if (Object.hasOwn(body, field) && body[field] !== expected) {
      throw new ApiError("R1_EVENT_ENVELOPE_IMMUTABLE", 409, "هویت‌ها و زمان envelope رویداد با اصلاح تغییر نمی‌کنند");
    }
  }
  const commandType = "r1_g05.event.correct";
  const fingerprint = await objectHash({ eventId, expectedRevision, title, description, status, correctionReason,
    revisionActorSubjectId: actor.subjectId });
  const existing = await commandRetry(db, commandType, key, fingerprint);
  if (existing) return { event: await loadEvent(db, existing.target_id), idempotentReplay: true };
  if (Number(current.revision) !== expectedRevision) {
    throw new ApiError("R1_EVENT_CONCURRENT_CORRECTION", 409, "رویداد هم‌زمان اصلاح شده است؛ نسخه جاری را دوباره بخوانید");
  }

  const revision = expectedRevision + 1;
  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const revisionId = await stableId("event-revision", `${eventId}:${revision}:${key}`);
  const revisionRecordedAt = new Date().toISOString();
  const projectionHash = await objectHash({ eventId, revision, title, description, status,
    attachmentAuthorizationClass: current.attachmentAuthorizationClass,
    businessOccurredOn: current.businessOccurredOn, recordedAt: current.recordedAt,
    recorderSubjectId: current.recorderSubjectId, performerSubjectId: current.performerSubjectId,
    assigneeSubjectId: current.task.assigneeSubjectId });
  const statements = [
    db.prepare(`INSERT INTO r1_g05_command_receipts
      (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
      VALUES (?,?,?,?,'pending',?)`).bind(receiptId, commandType, key, fingerprint, actor.subjectId),
    db.prepare(`INSERT INTO r1_g05_event_revisions
      (id,event_id,revision,event_type,attachment_authorization_class,title,description,status,correction_reason,correction_of_revision,command_receipt_id,created_by_subject_id,recorded_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(revisionId, eventId, revision, current.eventType, current.attachmentAuthorizationClass,
        title, description, status, correctionReason, expectedRevision, receiptId, actor.subjectId, revisionRecordedAt),
    db.prepare(`UPDATE r1_g05_event_projection_heads
      SET source_revision=?,payload_hash=?,updated_at=CURRENT_TIMESTAMP WHERE event_id=?`).bind(revision, projectionHash, eventId),
    db.prepare("UPDATE domain_records SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status, eventId),
    db.prepare(`UPDATE r1_g05_command_receipts
      SET state='completed',target_kind='event',target_id=?,result_hash=?,completed_at=CURRENT_TIMESTAMP
      WHERE id=? AND state='pending'`).bind(eventId, projectionHash, receiptId),
  ];
  try {
    await db.batch(statements);
  } catch (error) {
    const retry = await commandRetry(primaryDb(db), commandType, key, fingerprint);
    if (retry) return { event: await loadEvent(primaryDb(db), retry.target_id), idempotentReplay: true };
    if (String(error?.message).includes("r1_g05_event_revisions.event_id")) {
      throw new ApiError("R1_EVENT_CONCURRENT_CORRECTION", 409, "رویداد هم‌زمان اصلاح شده است؛ نسخه جاری را دوباره بخوانید");
    }
    throw error;
  }
  return { event: await loadEvent(db, eventId), idempotentReplay: false };
}

async function createAttachment(request, env, actor, eventId) {
  if (!env?.BUCKET?.put || !env?.BUCKET?.get || !env?.BUCKET?.head) throw new ApiError("R1_ATTACHMENT_STORE_UNAVAILABLE", 503, "مخزن پیوست در دسترس نیست");
  await requireObjectScope(env.DB, actor, "event", eventId);
  const event = await loadEvent(env.DB, eventId);
  if (!event) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  const key = idempotencyKey(request);
  const authorizationClass = event.attachmentAuthorizationClass;
  const requestedClass = optionalText(request.headers.get("x-authorization-class"), 40);
  if (requestedClass && requestedClass !== authorizationClass) {
    throw new ApiError("R1_ATTACHMENT_CLASS_DOWNGRADE_FORBIDDEN", 409, "رده دسترسی پیوست از منبع canonical ارث می‌برد");
  }
  requireCapability(actor, authorizationClass === "financial"
    ? R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_WRITE
    : R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_WRITE);
  const contentType = optionalText(request.headers.get("content-type"), 120) ?? "application/octet-stream";
  if (!ALLOWED_ATTACHMENT_TYPES.has(contentType)) {
    throw new ApiError("R1_ATTACHMENT_TYPE_INVALID", 415, "نوع فایل پشتیبانی نمی‌شود");
  }
  const fileName = requiredText(request.headers.get("x-file-name"), "x-file-name", 240);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > 10 * 1024 * 1024) {
    throw new ApiError("R1_ATTACHMENT_SIZE_INVALID", 413, "حجم فایل باید بین یک بایت و ده مگابایت باشد");
  }
  const contentSha256 = await sha256Hex(bytes);
  const commandType = "r1_g05.attachment.create";
  const fingerprint = await objectHash({ eventId, fileName, contentType, authorizationClass, contentSha256 });
  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const attachmentId = await stableId("attachment", `${commandType}:${key}`);
  const stableSourceKey = `canonical-event:${eventId}:sha256:${contentSha256}`;
  const objectKey = `r1-g05/${event.vehicleId}/${event.ownershipCycleId}/${eventId}/${attachmentId}`;
  let receipt = await loadCommandReceipt(env.DB, commandType, key);
  let resumedPendingIntent = Boolean(receipt);
  if (receipt) {
    assertMatchingFingerprint(receipt, fingerprint);
    if (receipt.state === "completed" && receipt.target_id) {
      const metadata = await loadAttachmentMetadata(env.DB, receipt.target_id);
      if (!metadata) throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "فراداده پیوست تکمیل‌شده پیدا نشد");
      await verifyAttachmentObject(env.BUCKET, metadata);
      return { attachment: metadata, idempotentReplay: true };
    }
  } else {
    try {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO r1_g05_command_receipts
          (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
          VALUES (?,?,?,?,'pending',?)`).bind(receiptId, commandType, key, fingerprint, actor.subjectId),
        env.DB.prepare(`INSERT INTO r1_g05_attachment_intents
          (attachment_id,command_receipt_id,stable_source_key,expected_content_sha256,expected_size_bytes,
           object_key,file_name,content_type,source_kind,source_id,vehicle_id,ownership_cycle_id,
           authorization_class,created_by_subject_id)
          VALUES (?,?,?,?,?,?,?,?,'canonical_event',?,?,?,?,?)`)
          .bind(attachmentId, receiptId, stableSourceKey, contentSha256, bytes.byteLength, objectKey,
            fileName, contentType, eventId, event.vehicleId, event.ownershipCycleId, authorizationClass, actor.subjectId),
      ]);
    } catch (error) {
      receipt = await loadCommandReceipt(primaryDb(env.DB), commandType, key);
      if (!receipt) throw error;
      resumedPendingIntent = true;
      assertMatchingFingerprint(receipt, fingerprint);
    }
  }
  const intent = await loadAttachmentIntent(primaryDb(env.DB), attachmentId);
  if (!intent) throw new ApiError("R1_ATTACHMENT_INTENT_MISSING", 500, "قصد پایدار پیوست پیدا نشد");
  if (intent.state === "available") {
    const metadata = await loadAttachmentMetadata(primaryDb(env.DB), attachmentId);
    if (!metadata) throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "فراداده پیوست تکمیل‌شده پیدا نشد");
    await verifyAttachmentObject(env.BUCKET, metadata);
    return { attachment: metadata, idempotentReplay: true };
  }

  const stored = await ensureStoredObject(env.BUCKET, objectKey, bytes, contentType, contentSha256, stableSourceKey);
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO attachments
        (id,entity_type,entity_id,vehicle_id,object_key,file_name,content_type,size_bytes,uploaded_by)
        VALUES (?,'r1_g05_event',?,?,?,?,?,?,?)`).bind(attachmentId, eventId, event.vehicleId, objectKey, fileName, contentType, bytes.byteLength, actor.subjectId),
      env.DB.prepare(`INSERT INTO r1_g05_attachment_integrity
        (attachment_id,stable_source_key,content_sha256,object_key,r2_version,r2_etag,source_kind,source_id,
         vehicle_id,ownership_cycle_id,authorization_class,availability_state,created_by_subject_id)
        VALUES (?,?,?,?,?,?,'canonical_event',?,?,?,?,'available',?)`)
        .bind(attachmentId, stableSourceKey, contentSha256, objectKey, stored.version, stored.etag,
          eventId, event.vehicleId, event.ownershipCycleId, authorizationClass, actor.subjectId),
      env.DB.prepare(`UPDATE r1_g05_attachment_intents
        SET state='available',r2_version=?,r2_etag=?,available_at=CURRENT_TIMESTAMP
        WHERE attachment_id=? AND state='pending_r2'`).bind(stored.version, stored.etag, attachmentId),
      env.DB.prepare(`UPDATE r1_g05_command_receipts
        SET state='completed',target_kind='attachment',target_id=?,result_hash=?,completed_at=CURRENT_TIMESTAMP
        WHERE id=? AND state='pending'`).bind(attachmentId, contentSha256, receiptId),
    ]);
  } catch {
    const retry = await loadCommandReceipt(primaryDb(env.DB), commandType, key);
    if (retry?.state === "completed" && retry.target_id) {
      const metadata = await loadAttachmentMetadata(primaryDb(env.DB), retry.target_id);
      await verifyAttachmentObject(env.BUCKET, metadata);
      return { attachment: metadata, idempotentReplay: true };
    }
    throw new ApiError("R1_ATTACHMENT_FINALIZE_PENDING", 503, "فایل در R2 تأیید شد و تکمیل D1 با تکرار همان فرمان ادامه می‌یابد");
  }
  return { attachment: await loadAttachmentMetadata(env.DB, attachmentId), idempotentReplay: resumedPendingIntent };
}

async function readAttachment(env, actor, attachmentId, mode) {
  const metadata = await loadAuthorizedAttachmentMetadata(env.DB, actor, attachmentId);
  if (!metadata) return unavailable();
  const bytes = await verifyAttachmentObject(env.BUCKET, metadata);
  if (mode === "metadata") return json({ attachment: metadata });
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": metadata.contentType,
      "content-length": String(metadata.sizeBytes),
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(metadata.fileName)}`,
      "etag": `"${metadata.contentSha256}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function economicSourceIdentityFor(ownershipCycleId, economicRole, inventoryMovementId) {
  if (economicRole === "direct_installed_part_cost") {
    return `r1-g05:inventory-movement:${inventoryMovementId}:direct_installed_part_cost`;
  }
  return `r1-g05:ownership-cycle:${ownershipCycleId}:${economicRole}`;
}

async function findEconomicSourceConflict(db, economicSourceIdentity, ownershipCycleId, economicRole, inventoryMovementId) {
  return first(db, `SELECT obligation_id,economic_source_identity
    FROM r1_g05_finance_event_links
    WHERE economic_source_identity=?
      OR (?='direct_installed_part_cost' AND economic_role='direct_installed_part_cost' AND inventory_movement_id=?)
      OR (? IN ('acquisition_cost','sale_revenue') AND ownership_cycle_id=? AND economic_role=?)
    LIMIT 1`, economicSourceIdentity, economicRole, inventoryMovementId,
    economicRole, ownershipCycleId, economicRole);
}

function economicSourceDuplicate() {
  return new ApiError("R1_ECONOMIC_SOURCE_DUPLICATE", 409, "این منبع اقتصادی canonical قبلاً ثبت شده است");
}

async function createObligation(request, env, actor) {
  const db = env.DB;
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedDecision = requiredExpectedDecision(body.expectedDecision);
  const eventId = requiredText(body.eventId, "eventId", 160);
  const obligationType = requiredText(body.obligationType, "obligationType", 120);
  const contract = ECONOMIC_ROLES[obligationType];
  if (!contract) throw new ApiError("R1_OBLIGATION_TYPE_INVALID", 400, "نوع تعهد برای G05 مجاز نیست");
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const businessOccurredAt = requiredBusinessDate(body.businessOccurredAt, "businessOccurredAt");
  const partyId = requiredText(body.partyId, "partyId", 160);
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 300);
  const evidenceAttachmentId = optionalText(body.evidenceAttachmentId, 180);
  const inventoryMovementId = body.inventoryMovementId == null ? null : positiveInteger(body.inventoryMovementId, "inventoryMovementId");
  const economicSourceIdentity = economicSourceIdentityFor(expectedDecision.ownershipCycleId, contract.role, inventoryMovementId);
  const commandType = "r1_g05.finance.obligation.create";
  const fingerprint = await objectHash({ eventId, obligationType, amountRial, businessOccurredAt, partyId,
    sourceReference, evidenceAttachmentId, inventoryMovementId, economicSourceIdentity, expectedDecision });
  const existing = await financeRetry(db, commandType, key, fingerprint);
  if (existing) return financeMutationResult("obligation", await loadObligation(db, existing.target_id), true, expectedDecision);
  const decision = await requireDecisionForAction(env, actor, expectedDecision,
    "obligationCreate", R1_G05_CAPABILITIES.FINANCE_WRITE);
  if (!decision.action.canonical.eventCandidates.some((candidate) => candidate.id === eventId)
    || !decision.action.canonical.partyCandidates.some((candidate) => candidate.id === partyId)) {
    throw new ApiError("R1_ACTION_TARGET_MISMATCH", 409, "هدف فرمان با زمینه canonical تصمیم منطبق نیست");
  }
  await requireObjectScope(db, actor, "event", eventId);
  const event = await loadEvent(db, eventId);
  if (!event) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  if (event.ownershipCycleId !== expectedDecision.ownershipCycleId
    || event.vehicleId !== expectedDecision.vehicleId) {
    throw new ApiError("R1_DECISION_SCOPE_MISMATCH", 409, "هدف فرمان خارج از خودرو یا چرخه تصمیم است");
  }
  const eventTypeMatches = contract.role === "direct_installed_part_cost"
    ? ["installed_part", "direct_installed_part"].includes(event.eventType)
    : event.eventType === (contract.role === "acquisition_cost" ? "vehicle_acquisition" : "vehicle_sale");
  const g01Cycle = await first(db,
    "SELECT 1 AS registered FROM r1_g01_cycle_entries WHERE ownership_cycle_id=?",
    event.ownershipCycleId);
  if (g01Cycle && (!eventTypeMatches || businessOccurredAt !== event.businessOccurredOn)) {
    throw new ApiError("R1_CYCLE_ISOLATION_CONFLICT", 409,
      "نوع و تاریخ تعهد باید با رویداد canonical همان چرخه منطبق باشد");
  }
  if (!await first(db, "SELECT id FROM contact_entities WHERE id=? AND active=1", partyId)) {
    throw new ApiError("R1_PARTY_UNAVAILABLE", 409, "طرف حساب فعال پیدا نشد");
  }
  if (contract.role === "direct_installed_part_cost") {
    if (!evidenceAttachmentId) throw new ApiError("R1_DIRECT_COST_EVIDENCE_REQUIRED", 409, "هزینه مستقیم قطعه به پیوست مالی نیاز دارد");
    if (!inventoryMovementId) throw new ApiError("R1_DIRECT_COST_INVENTORY_EFFECT_REQUIRED", 409, "هزینه مستقیم قطعه به اثر انبار canonical نیاز دارد");
    if (!decision.action.canonical.evidenceCandidates.some((candidate) => candidate.id === evidenceAttachmentId
      && candidate.eventId === eventId)
      || !decision.action.canonical.inventoryMovementCandidates.some((candidate) => candidate.id === inventoryMovementId)) {
      throw new ApiError("R1_ACTION_TARGET_MISMATCH", 409, "پیوست یا اثر انبار با زمینه canonical تصمیم منطبق نیست");
    }
    const evidence = await loadAuthorizedAttachmentMetadata(db, actor, evidenceAttachmentId);
    if (!evidence || evidence.sourceId !== eventId || evidence.vehicleId !== event.vehicleId
      || evidence.ownershipCycleId !== event.ownershipCycleId || evidence.authorizationClass !== "financial") {
      throw new ApiError("R1_DIRECT_COST_EVIDENCE_INVALID", 409, "پیوست مالی با رویداد و چرخه منطبق نیست");
    }
    await verifyAttachmentObject(env.BUCKET, evidence);
    const inventory = await first(db, `SELECT movement.id
      FROM inventory_movements movement
      JOIN inventory_movement_cycles cycle ON cycle.movement_id=movement.id
      WHERE movement.id=? AND cycle.ownership_cycle_id=? AND movement.vehicle_id=?
        AND movement.movement_type IN ('issue','install','issue_install','خروج','نصب')
        AND movement.quantity>0`, inventoryMovementId, event.ownershipCycleId, event.vehicleId);
    if (!inventory) throw new ApiError("R1_DIRECT_COST_INVENTORY_EFFECT_INVALID", 409, "اثر انبار با خودرو و چرخه و نصب قطعه منطبق نیست");
  } else if (evidenceAttachmentId || inventoryMovementId) {
    throw new ApiError("R1_EVIDENCE_SCOPE_INVALID", 400, "این نوع تعهد در برش G05 پیوست یا اثر انبار مستقیم نمی‌پذیرد");
  }

  if (await findEconomicSourceConflict(db, economicSourceIdentity, event.ownershipCycleId, contract.role, inventoryMovementId)) {
    throw economicSourceDuplicate();
  }
  const receiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const obligationId = await stableId("obligation", `${commandType}:${key}`);
  const auditId = await stableId("finance-audit", `${commandType}:${key}`);

  try {
    await db.batch([
      financeReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor, decision,
        R1_G05_CAPABILITIES.FINANCE_WRITE),
      db.prepare(`INSERT INTO finance_obligations_v2
        (id,record_kind,direction,effect_type,obligation_type,amount_rial,currency,recognition_state,
         party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,revision,
         idempotency_receipt_id,source_type,source_reference,source_hash,created_by_subject_id)
        VALUES (?,'obligation',?,'recognition',?,?,'IRR','confirmed','linked','linked',?,'financial',0,?,'r1_g05_event',?,?,?)`)
        .bind(obligationId, contract.direction, obligationType, amountRial, businessOccurredAt, receiptId, sourceReference, fingerprint, actor.subjectId),
      db.prepare(`INSERT INTO finance_obligation_parties_v2
        (obligation_id,party_id,party_role) VALUES (?,?,?)`).bind(obligationId, partyId, contract.partyRole),
      db.prepare(`INSERT INTO finance_obligation_cycles_v2
        (obligation_id,ownership_cycle_id,attributed_amount_rial,attribution_state)
        VALUES (?,?,?,'linked')`).bind(obligationId, event.ownershipCycleId, amountRial),
      db.prepare(`INSERT INTO r1_g05_finance_event_links
        (obligation_id,vehicle_id,ownership_cycle_id,event_id,evidence_attachment_id,inventory_movement_id,
         economic_role,economic_source_identity,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?)`).bind(obligationId, event.vehicleId, event.ownershipCycleId, eventId,
          evidenceAttachmentId, inventoryMovementId, contract.role, economicSourceIdentity, actor.subjectId),
      financeAuditInsert(db, auditId, "obligation", obligationId, actor.subjectId, fingerprint, receiptId),
      financeReceiptComplete(db, receiptId, "obligation", obligationId, fingerprint),
    ]);
  } catch (error) {
    const primary = primaryDb(db);
    const retry = await financeRetry(primary, commandType, key, fingerprint);
    if (retry) return financeMutationResult("obligation", await loadObligation(primary, retry.target_id), true, expectedDecision);
    await requireDecisionAuthorizationCurrent(primary, actor, decision, R1_G05_CAPABILITIES.FINANCE_WRITE);
    if (await decisionNoLongerCurrent(env, actor, decision)) throw staleDecisionError();
    if (await findEconomicSourceConflict(primary, economicSourceIdentity, event.ownershipCycleId, contract.role, inventoryMovementId)) {
      throw economicSourceDuplicate();
    }
    throw error;
  }
  return financeMutationResult("obligation", await loadObligation(db, obligationId), false, expectedDecision);
}

async function createSyntheticBankFact(request, env, actor) {
  const db = env.DB;
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedDecision = requiredExpectedDecision(body.expectedDecision);
  if (body.sourceKind !== "SYNTHETIC_PB01" || body.synthetic !== true) {
    throw new ApiError("R1_BANK_SOURCE_NOT_SYNTHETIC_PB01", 400, "این برش فقط واقعیت بانکی مصنوعی PB-01 را می‌پذیرد");
  }
  const assertedAccountId = requiredText(body.accountId, "accountId", 160);
  const direction = requiredEnum(body.direction, "direction", new Set(["inflow", "outflow"]));
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const postingAt = requiredBusinessDate(body.postingAt, "postingAt");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 300);
  const account = await first(db, `SELECT id,canonical_identity_key,source_type,source_reference
    FROM finance_account_effective_states_v2
    WHERE id=? AND canonical_identity_key=? AND source_type=? AND source_reference=?
      AND account_kind=? AND privacy_class=? AND currency=? AND effective_state='active'`,
  SYNTHETIC_PB01_ACCOUNT.id, SYNTHETIC_PB01_ACCOUNT.canonicalIdentityKey,
  SYNTHETIC_PB01_ACCOUNT.sourceType, SYNTHETIC_PB01_ACCOUNT.sourceReference,
  SYNTHETIC_PB01_ACCOUNT.accountKind, SYNTHETIC_PB01_ACCOUNT.privacyClass, SYNTHETIC_PB01_ACCOUNT.currency);
  if (!account || assertedAccountId !== String(account.id)) {
    throw new ApiError("R1_BANK_ACCOUNT_NOT_SYNTHETIC_PB01", 409, "حساب درخواستی هویت و provenance مصنوعی PB-01 را ندارد");
  }
  const accountId = String(account.id);

  const commandType = "r1_g05.finance.synthetic_pb01.create";
  const sourceIdentity = `r1-g05:synthetic-pb01:${await objectHash({
    accountCanonicalIdentityKey: String(account.canonical_identity_key), sourceReference,
  })}`;
  const sourceArtifactHash = await objectHash(SYNTHETIC_PB01_ACCOUNT);
  const fingerprint = await objectHash({ accountId, accountCanonicalIdentityKey: String(account.canonical_identity_key),
    direction, amountRial, postingAt, sourceReference, sourceKind: body.sourceKind, expectedDecision });
  const existing = await financeRetry(db, commandType, key, fingerprint);
  if (existing) return financeMutationResult("bankFact", await loadBankFact(db, existing.target_id), true, expectedDecision);
  const decision = await requireDecisionForAction(env, actor, expectedDecision,
    "syntheticPb01BankFactCreate", R1_G05_CAPABILITIES.FINANCE_WRITE);
  if (assertedAccountId !== decision.action.canonical.account?.id) {
    throw new ApiError("R1_BANK_ACCOUNT_NOT_SYNTHETIC_PB01", 409, "حساب درخواستی هویت و provenance مصنوعی PB-01 را ندارد");
  }
  if (await first(db, "SELECT id FROM finance_bank_facts_v2 WHERE source_identity_key=?", sourceIdentity)) {
    throw new ApiError("R1_BANK_SOURCE_ALREADY_RECORDED", 409, "منبع مصنوعی PB-01 قبلاً ثبت شده است");
  }
  const receiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const bankFactId = await stableId("bank-fact", `${commandType}:${key}`);
  const auditId = await stableId("finance-audit", `${commandType}:${key}`);

  try {
    await db.batch([
      financeReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor, decision,
        R1_G05_CAPABILITIES.FINANCE_WRITE),
      db.prepare(`INSERT INTO finance_bank_facts_v2
        (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
         source_reference,source_artifact_hash,source_row_key,source_row_hash,source_identity_key,
         source_fingerprint,privacy_class,record_state,revision,idempotency_receipt_id,created_by_subject_id)
        VALUES (?,?,?,'posting',?,'IRR',?,'synthetic_pb01',?,?,?,?,? ,?,'financial','active',0,?,?)`)
        .bind(bankFactId, accountId, direction, amountRial, postingAt, sourceReference,
          sourceArtifactHash, sourceReference, fingerprint, sourceIdentity, fingerprint, receiptId, actor.subjectId),
      db.prepare(`INSERT INTO r1_g01_bank_fact_cycles (bank_fact_id,ownership_cycle_id)
        SELECT ?,? WHERE EXISTS (
          SELECT 1 FROM r1_g01_cycle_entries entry WHERE entry.ownership_cycle_id=?
        )`).bind(bankFactId, expectedDecision.ownershipCycleId, expectedDecision.ownershipCycleId),
      financeAuditInsert(db, auditId, "bank_fact", bankFactId, actor.subjectId, fingerprint, receiptId),
      financeReceiptComplete(db, receiptId, "bank_fact", bankFactId, fingerprint),
    ]);
  } catch (error) {
    const primary = primaryDb(db);
    const retry = await financeRetry(primary, commandType, key, fingerprint);
    if (retry) return financeMutationResult("bankFact", await loadBankFact(primary, retry.target_id), true, expectedDecision);
    await requireDecisionAuthorizationCurrent(primary, actor, decision, R1_G05_CAPABILITIES.FINANCE_WRITE);
    if (await decisionNoLongerCurrent(env, actor, decision)) throw staleDecisionError();
    if (await first(primary, "SELECT id FROM finance_bank_facts_v2 WHERE source_identity_key=?", sourceIdentity)) {
      throw new ApiError("R1_BANK_SOURCE_ALREADY_RECORDED", 409, "منبع مصنوعی PB-01 قبلاً ثبت شده است");
    }
    throw error;
  }
  return financeMutationResult("bankFact", await loadBankFact(db, bankFactId), false, expectedDecision);
}

async function createAllocation(request, env, actor) {
  const db = env.DB;
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const expectedDecision = requiredExpectedDecision(body.expectedDecision);
  const bankFactId = requiredText(body.bankFactId, "bankFactId", 180);
  const obligationId = requiredText(body.obligationId, "obligationId", 180);
  const allocationCandidateRef = requiredText(body.allocationCandidateRef, "allocationCandidateRef", 180);
  const amountRial = positiveInteger(body.amountRial, "amountRial");
  const reason = requiredText(body.reason, "reason", 500);
  const commandType = "r1_g05.finance.allocation.create";
  const fingerprint = await objectHash({ bankFactId, obligationId, allocationCandidateRef, amountRial, reason, expectedDecision });
  const existing = await financeRetry(db, commandType, key, fingerprint);
  if (existing) return financeMutationResult("allocation", await loadAllocation(db, existing.target_id), true, expectedDecision);
  const decision = await requireDecisionForAction(env, actor, expectedDecision,
    "allocationCreate", R1_G05_CAPABILITIES.FINANCE_WRITE);
  const candidate = decision.action.candidates.find((entry) => entry.candidateRef === allocationCandidateRef
    && entry.bankFactId === bankFactId && entry.obligationId === obligationId);
  if (!candidate) {
    throw new ApiError("R1_ALLOCATION_CANDIDATE_MISMATCH", 409, "زوج تخصیص در snapshot جاری قابل انتخاب نیست");
  }
  if (amountRial > candidate.bankFactResidualRial || amountRial > candidate.obligationResidualRial) {
    throw new ApiError("R1_ALLOCATION_EXCEEDS_RESIDUAL", 409, "مبلغ تخصیص از مانده واقعیت بانکی یا تعهد بیشتر است");
  }
  const receiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const allocationId = await stableId("allocation", `${commandType}:${key}`);
  const auditId = await stableId("finance-audit", `${commandType}:${key}`);

  try {
    await db.batch([
      financeReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor, decision,
        R1_G05_CAPABILITIES.FINANCE_WRITE),
      db.prepare(`INSERT INTO finance_allocations_v2
        (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,reason,revision,
         idempotency_receipt_id,created_by_subject_id)
        VALUES (?,?,?,'apply',?,'IRR','active',?,0,?,?)`)
        .bind(allocationId, bankFactId, obligationId, amountRial, reason, receiptId, actor.subjectId),
      financeAuditInsert(db, auditId, "allocation", allocationId, actor.subjectId, fingerprint, receiptId),
      financeReceiptComplete(db, receiptId, "allocation", allocationId, fingerprint),
    ]);
  } catch (error) {
    const retry = await financeRetry(primaryDb(db), commandType, key, fingerprint);
    if (retry) return financeMutationResult("allocation", await loadAllocation(primaryDb(db), retry.target_id), true, expectedDecision);
    await requireDecisionAuthorizationCurrent(primaryDb(db), actor, decision, R1_G05_CAPABILITIES.FINANCE_WRITE);
    if (await decisionNoLongerCurrent(env, actor, decision)) throw staleDecisionError();
    throw error;
  }
  return financeMutationResult("allocation", await loadAllocation(db, allocationId), false, expectedDecision);
}

async function closeCycle(request, env, actor, ownershipCycleId) {
  const db = env.DB;
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const closedOn = requiredBusinessDate(body.closedOn, "closedOn");
  const expectedDecision = requiredExpectedDecision(body.expectedDecision);
  const requestFingerprint = await objectHash({ ownershipCycleId, closedOn, expectedDecision });
  const existing = await loadCloseoutReceipt(db, ownershipCycleId);
  if (existing) {
    if (existing.idempotencyKey === key && existing.requestFingerprint === requestFingerprint) {
      return financeMutationResult("receipt", existing, true, expectedDecision);
    }
    throw new ApiError("R1_CLOSEOUT_ALREADY_FINAL", 409, "برای این چرخه قبلاً رسید نهایی ثبت شده است");
  }
  if (expectedDecision.ownershipCycleId !== ownershipCycleId) {
    throw new ApiError("R1_DECISION_SCOPE_MISMATCH", 409, "چرخه فرمان با چرخه تصمیم منطبق نیست");
  }
  const decision = await requireDecisionForAction(env, actor, expectedDecision,
    "closeout", R1_G05_CAPABILITIES.CLOSEOUT_CREATE, true);
  const spine = decision.result;
  const totals = spine.totals;
  const blockers = [...spine.decisionContext.closeoutReadiness.blockers];
  if (await pendingUnpricedProviderWork(db, ownershipCycleId)) {
    blockers.push("کار بیرونی قیمت‌گذاری‌نشده");
  }
  if (blockers.length) {
    throw new ApiError("R1_CLOSEOUT_BLOCKED", 409, `بستن چرخه مسدود است: ${blockers.join(", ")}`);
  }
  const cycle = await first(db, "SELECT id,opened_on,closed_on,status FROM vehicle_ownership_cycles WHERE id=?", ownershipCycleId);
  if (closedOn < String(cycle.opened_on)) throw new ApiError("R1_CLOSEOUT_DATE_INVALID", 400, "تاریخ بستن پیش از آغاز چرخه است");
  const snapshotHash = await objectHash({ readContractVersion: spine.readContractVersion,
    stateRevision: spine.decisionContext.stateRevision, snapshotId: spine.decisionContext.snapshotId,
    totals, trace: spine.trace });
  if (cycle.closed_on != null) throw new ApiError("R1_CYCLE_ALREADY_CLOSED", 409, "چرخه بدون رسید G05 قبلاً بسته شده است");

  const receiptId = await stableId("closeout", `r1_g05.closeout:${key}`);
  const auditId = await stableId("finance-audit", `r1_g05.closeout:${key}`);
  try {
    await db.batch([
      closeoutReceiptInsertGuarded(db, receiptId, ownershipCycleId, key, requestFingerprint, snapshotHash,
        totals, closedOn, actor, decision),
      db.prepare(`UPDATE vehicle_ownership_cycles
        SET closed_on=?,status='بسته',updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND closed_on IS NULL
          AND EXISTS (SELECT 1 FROM r1_g05_closeout_receipts receipt WHERE receipt.id=?)`)
        .bind(closedOn, ownershipCycleId, receiptId),
      db.prepare(`INSERT INTO finance_audit_events_v2
        (id,target_kind,target_id,action,actor_subject_id,reason_code,after_hash)
        SELECT ?,'idempotency_receipt',?,'create',?,'R1_G05_CLOSEOUT',?
        WHERE EXISTS (SELECT 1 FROM r1_g05_closeout_receipts receipt WHERE receipt.id=?)`)
        .bind(auditId, receiptId, actor.subjectId, snapshotHash, receiptId),
    ]);
  } catch (error) {
    const retry = await loadCloseoutReceipt(primaryDb(db), ownershipCycleId);
    if (retry && retry.idempotencyKey === key && retry.requestFingerprint === requestFingerprint) {
      return financeMutationResult("receipt", retry, true, expectedDecision);
    }
    await requireDecisionAuthorizationCurrent(primaryDb(db), actor, decision, R1_G05_CAPABILITIES.CLOSEOUT_CREATE);
    if (await decisionNoLongerCurrent(env, actor, decision)) {
      throw new ApiError("R1_CLOSEOUT_BLOCKED_CURRENT_STATE", 409, "وضعیت مالی در مرز اتمیک بستن تغییر کرده است");
    }
    throw error;
  }
  const receipt = await loadCloseoutReceipt(db, ownershipCycleId);
  if (!receipt) {
    await requireDecisionAuthorizationCurrent(primaryDb(db), actor, decision, R1_G05_CAPABILITIES.CLOSEOUT_CREATE);
    throw new ApiError("R1_CLOSEOUT_BLOCKED_CURRENT_STATE", 409, "وضعیت مالی در مرز اتمیک بستن تغییر کرده است");
  }
  return financeMutationResult("receipt", receipt, false, expectedDecision);
}

async function loadEvent(db, eventId) {
    const row = await first(db, `SELECT
      event.event_id,event.revision,event.event_type,event.attachment_authorization_class,event.title,event.description,event.status,
      event.correction_reason,event.created_by_subject_id,event.recorded_at,
      record.vehicle_id,cycle.ownership_cycle_id,envelope.business_occurred_on,envelope.recorded_at AS envelope_recorded_at,
      envelope.recorder_subject_id,envelope.performer_subject_id,link.task_id,link.assignee_subject_id,
      task.title AS task_title,task.status AS task_status,task.assignee
    FROM r1_g05_event_current_v1 event
    JOIN domain_records record ON record.id=event.event_id
    JOIN r1_g05_event_envelopes envelope ON envelope.event_id=event.event_id
    JOIN domain_record_cycles cycle ON cycle.domain_record_id=event.event_id
    JOIN r1_g05_event_task_links link ON link.event_id=event.event_id
    JOIN tasks task ON task.id=link.task_id
    WHERE event.event_id=?`, eventId);
  if (!row) return null;
  const projections = await all(db, `SELECT projection_kind,source_revision,payload_hash
    FROM r1_g05_event_projection_heads WHERE event_id=? ORDER BY projection_kind`, eventId);
  return {
    id: String(row.event_id),
    revision: Number(row.revision),
    eventType: String(row.event_type),
    attachmentAuthorizationClass: String(row.attachment_authorization_class),
    title: String(row.title),
    description: String(row.description),
    status: String(row.status),
    correctionReason: row.correction_reason == null ? null : String(row.correction_reason),
    vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id),
    businessOccurredOn: String(row.business_occurred_on),
    occurredOn: String(row.business_occurred_on),
    recorderSubjectId: String(row.recorder_subject_id),
    performerSubjectId: String(row.performer_subject_id),
    recordedAt: String(row.envelope_recorded_at),
    revisionActorSubjectId: String(row.created_by_subject_id),
    revisionRecordedAt: String(row.recorded_at),
    createdBySubjectId: String(row.created_by_subject_id),
    task: { id: Number(row.task_id), title: String(row.task_title), status: String(row.task_status),
      assigneeSubjectId: String(row.assignee_subject_id), assignee: String(row.assignee) },
    projections: projections.map((projection) => ({
      kind: String(projection.projection_kind),
      sourceRevision: Number(projection.source_revision),
      payloadHash: String(projection.payload_hash),
    })),
  };
}

async function loadOperationalSummary(db, ownershipCycleId) {
  const row = await first(db, `SELECT cycle.id AS ownership_cycle_id,cycle.vehicle_id,cycle.status AS cycle_status,
      vehicle.name AS vehicle_name,event.event_id,event.revision,event.title,event.status AS event_status,
      task.task_id,canonical_task.status AS task_status
    FROM vehicle_ownership_cycles cycle
    JOIN vehicles vehicle ON vehicle.id=cycle.vehicle_id
    LEFT JOIN r1_g05_event_current_v1 event ON event.event_id=(
      SELECT event_cycle.domain_record_id FROM domain_record_cycles event_cycle
      JOIN r1_g05_event_revisions revision ON revision.event_id=event_cycle.domain_record_id
      WHERE event_cycle.ownership_cycle_id=cycle.id
      ORDER BY revision.recorded_at DESC,revision.revision DESC LIMIT 1
    )
    LEFT JOIN r1_g05_event_task_links task ON task.event_id=event.event_id
    LEFT JOIN tasks canonical_task ON canonical_task.id=task.task_id
    WHERE cycle.id=?`, ownershipCycleId);
  if (!row) return null;
  return {
    ownershipCycleId: String(row.ownership_cycle_id),
    vehicleId: String(row.vehicle_id),
    vehicleName: String(row.vehicle_name),
    cycleStatus: String(row.cycle_status),
    currentEvent: row.event_id == null ? null : {
      id: String(row.event_id), revision: Number(row.revision), title: String(row.title), status: String(row.event_status),
      task: { id: Number(row.task_id), status: String(row.task_status) },
    },
  };
}

async function loadAttachmentMetadata(db, attachmentId) {
  const row = await first(db, `SELECT attachment.id,attachment.file_name,attachment.content_type,attachment.size_bytes,
      attachment.created_at,integrity.object_key,integrity.stable_source_key,integrity.content_sha256,integrity.source_kind,
      integrity.source_id,integrity.vehicle_id,integrity.ownership_cycle_id,integrity.authorization_class,
      integrity.r2_version,integrity.r2_etag,integrity.availability_state,integrity.created_by_subject_id
    FROM attachments attachment
    JOIN r1_g05_attachment_integrity integrity ON integrity.attachment_id=attachment.id
    WHERE attachment.id=?`, attachmentId);
  if (!row) return null;
  return {
    id: String(row.id), fileName: String(row.file_name), contentType: String(row.content_type),
    sizeBytes: Number(row.size_bytes), contentSha256: String(row.content_sha256), objectKey: String(row.object_key),
    stableSourceKey: String(row.stable_source_key),
    sourceKind: String(row.source_kind), sourceId: String(row.source_id), vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id), authorizationClass: String(row.authorization_class),
    r2Version: String(row.r2_version), r2Etag: String(row.r2_etag), availabilityState: String(row.availability_state),
    createdBySubjectId: String(row.created_by_subject_id), createdAt: String(row.created_at),
  };
}

export async function verifyR1G05AttachmentForCanonicalUse(env, attachmentId, expected) {
  if (!env?.DB?.prepare) {
    throw new ApiError("R1_ATTACHMENT_STORE_UNAVAILABLE", 503, "پایگاه فراداده پیوست در دسترس نیست");
  }
  const metadata = await loadAttachmentMetadata(env.DB, attachmentId);
  if (!metadata || metadata.availabilityState !== "available"
    || metadata.sourceId !== expected.sourceId
    || metadata.vehicleId !== expected.vehicleId
    || metadata.ownershipCycleId !== expected.ownershipCycleId
    || metadata.authorizationClass !== expected.authorizationClass) {
    throw new ApiError("R1_ATTACHMENT_SCOPE_INVALID", 409,
      "پیوست canonical با رویداد، خودرو، چرخه یا رده دسترسی منطبق نیست");
  }
  await verifyAttachmentObject(env.BUCKET, metadata);
  return metadata;
}

async function loadAuthorizedAttachmentMetadata(db, actor, attachmentId) {
  const allowedClasses = [];
  if (actor.capabilities.has(R1_G05_CAPABILITIES.ATTACHMENT_OPERATIONAL_READ)) allowedClasses.push("operational");
  if (actor.capabilities.has(R1_G05_CAPABILITIES.ATTACHMENT_FINANCIAL_READ)) allowedClasses.push("financial");
  if (allowedClasses.length === 0) return null;
  const placeholders = allowedClasses.map(() => "?").join(",");
  const row = await first(db, `SELECT attachment.id,attachment.file_name,attachment.content_type,attachment.size_bytes,
      attachment.created_at,integrity.object_key,integrity.stable_source_key,integrity.content_sha256,integrity.source_kind,
      integrity.source_id,integrity.vehicle_id,integrity.ownership_cycle_id,integrity.authorization_class,
      integrity.r2_version,integrity.r2_etag,integrity.availability_state,integrity.created_by_subject_id
    FROM attachments attachment
    JOIN r1_g05_attachment_integrity integrity ON integrity.attachment_id=attachment.id
    WHERE attachment.id=? AND integrity.availability_state='available'
      AND integrity.authorization_class IN (${placeholders})
      AND EXISTS (
        SELECT 1 FROM r1_g05_membership_object_scopes scope
        WHERE scope.membership_id=? AND scope.valid_from<=?
          AND (scope.valid_to IS NULL OR ?<scope.valid_to)
          AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)
          AND ((scope.scope_kind='organization' AND scope.object_id=?)
            OR (scope.scope_kind='attachment' AND scope.object_id=attachment.id)
            OR (scope.scope_kind='event' AND scope.object_id=integrity.source_id)
            OR (scope.scope_kind='ownership_cycle' AND scope.object_id=integrity.ownership_cycle_id)
            OR (scope.scope_kind='vehicle' AND scope.object_id=integrity.vehicle_id))
      )`, attachmentId, ...allowedClasses, actor.membershipId, actor.authorizedAt,
    actor.authorizedAt, actor.authorizedAt, actor.organizationId);
  if (!row) return null;
  return {
    id: String(row.id), fileName: String(row.file_name), contentType: String(row.content_type),
    sizeBytes: Number(row.size_bytes), contentSha256: String(row.content_sha256), objectKey: String(row.object_key),
    stableSourceKey: String(row.stable_source_key),
    sourceKind: String(row.source_kind), sourceId: String(row.source_id), vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id), authorizationClass: String(row.authorization_class),
    r2Version: String(row.r2_version), r2Etag: String(row.r2_etag), availabilityState: String(row.availability_state),
    createdBySubjectId: String(row.created_by_subject_id), createdAt: String(row.created_at),
  };
}

async function loadObligation(db, obligationId) {
  const row = await first(db, `SELECT trace.* FROM r1_g05_financial_evidence_trace_v1 trace
    WHERE trace.obligation_id=? LIMIT 1`, obligationId);
  if (!row) return null;
  return traceRow(row);
}

async function loadBankFact(db, bankFactId) {
  const row = await first(db, `SELECT residual.bank_fact_id,residual.financial_account_id,residual.direction,residual.gross_amount_rial,
      residual.allocated_amount_rial,residual.unallocated_amount_rial,residual.reconciliation_state,residual.posting_at,
      residual.effective_state,fact.source_identity_key
    FROM finance_bank_fact_residuals_v2 residual
    JOIN finance_bank_facts_v2 fact ON fact.id=residual.bank_fact_id
    WHERE residual.bank_fact_id=?`, bankFactId);
  return row ? {
    id: String(row.bank_fact_id), financialAccountId: String(row.financial_account_id), direction: String(row.direction),
    amountRial: Number(row.gross_amount_rial), allocatedAmountRial: Number(row.allocated_amount_rial),
    residualRial: Number(row.unallocated_amount_rial), reconciliationState: String(row.reconciliation_state),
    postingAt: String(row.posting_at), effectiveState: String(row.effective_state), sourceKind: "SYNTHETIC_PB01",
    sourceIdentity: String(row.source_identity_key),
  } : null;
}

async function loadAllocation(db, allocationId) {
  const row = await first(db, `SELECT allocation.id,allocation.bank_fact_id,allocation.obligation_id,
      allocation.amount_rial AS allocation_effect_rial,
      obligation.amount_rial-COALESCE((
        SELECT SUM(CASE history.effect_type WHEN 'reversal' THEN -history.amount_rial ELSE history.amount_rial END)
        FROM finance_allocations_v2 history
        WHERE history.obligation_id=allocation.obligation_id AND history.rowid<=allocation.rowid
      ),0) AS obligation_residual_rial,
      bank.amount_rial-COALESCE((
        SELECT SUM(CASE history.effect_type WHEN 'reversal' THEN -history.amount_rial ELSE history.amount_rial END)
        FROM finance_allocations_v2 history
        WHERE history.bank_fact_id=allocation.bank_fact_id AND history.rowid<=allocation.rowid
      ),0) AS bank_residual_rial
    FROM finance_allocations_v2 allocation
    JOIN finance_obligations_v2 obligation ON obligation.id=allocation.obligation_id
    JOIN finance_bank_facts_v2 bank ON bank.id=allocation.bank_fact_id
    WHERE allocation.id=? AND allocation.effect_type='apply'`, allocationId);
  return row ? {
    id: String(row.id), bankFactId: String(row.bank_fact_id), obligationId: String(row.obligation_id),
    amountRial: Number(row.allocation_effect_rial), obligationResidualRial: Number(row.obligation_residual_rial),
    bankFactResidualRial: Number(row.bank_residual_rial),
    settlementState: Number(row.obligation_residual_rial) === 0 ? "settled" : "open",
  } : null;
}

async function loadFinancialSpine(env, actor, ownershipCycleId, scope = null) {
  const decision = await loadFinancialDecision(env, actor, ownershipCycleId, scope);
  return decision?.result ?? null;
}

async function loadDecisionSnapshot(db, ownershipCycleId) {
  const snapshotDb = primaryDb(db);
  const results = await snapshotDb.batch(DECISION_SNAPSHOT_COMPONENTS.map((component) => (
    snapshotDb.prepare(component.sql).bind(ownershipCycleId)
  )));
  if (!Array.isArray(results) || results.length !== DECISION_SNAPSHOT_COMPONENTS.length) {
    throw new ApiError("R1_READ_INTEGRITY_FAILED", 500, "snapshot خواندن مالی ناقص است");
  }
  const rows = [];
  for (const [index, result] of results.entries()) {
    const component = DECISION_SNAPSHOT_COMPONENTS[index];
    if (result?.success !== true || !Array.isArray(result.results)) {
      throw new ApiError("R1_READ_INTEGRITY_FAILED", 500, "snapshot خواندن مالی ناقص است");
    }
    for (const row of result.results) {
      if (!row || String(row.section) !== component.section || row.payload == null) {
        throw new ApiError("R1_READ_INTEGRITY_FAILED", 500, "snapshot خواندن مالی نامعتبر است");
      }
      rows.push(row);
    }
  }
  return rows;
}

async function loadFinancialDecision(env, actor, ownershipCycleId, providedScope = null) {
  const db = env.DB;
  const scope = providedScope ?? await requireObjectScope(db, actor, "ownership_cycle", ownershipCycleId);
  const snapshotRows = await loadDecisionSnapshot(db, ownershipCycleId);
  const sections = new Map();
  for (const row of snapshotRows) {
    const section = String(row.section);
    let payload;
    try {
      payload = JSON.parse(String(row.payload));
    } catch {
      throw new ApiError("R1_READ_INTEGRITY_FAILED", 500, "snapshot خواندن مالی قابل تفسیر نیست");
    }
    const values = sections.get(section) ?? [];
    values.push(payload);
    sections.set(section, values);
  }
  const stateRow = sections.get("state")?.[0];
  const spineRow = sections.get("spine")?.[0];
  const clock = sections.get("clock")?.[0];
  if (!stateRow || !spineRow || !clock?.asOf) return null;
  const stateVector = normalizeDecisionStateVector(stateRow);
  if (stateVector.ownershipCycleId !== ownershipCycleId) return null;
  const trace = (sections.get("trace") ?? []).map(normalizeSnapshotTrace);
  const totals = financialTotalsFromSnapshot(spineRow);
  const evidenceIds = [...new Set(trace.map((entry) => entry.evidenceAttachmentId).filter(Boolean))];
  for (const attachmentId of evidenceIds) {
    const metadata = await loadAuthorizedAttachmentMetadata(db, actor, attachmentId);
    if (!metadata) throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "پیوست مالی قابل اعتبارسنجی نیست");
    await verifyAttachmentObject(env.BUCKET, metadata);
  }

  const facts = canonicalDecisionFacts(sections);
  const readIntegrity = assessFinancialReadIntegrity(spineRow, totals, trace, stateVector);
  const authorizationDecisionRef = `r1-g05-authz-${await objectHash({
    membershipId: actor.membershipId,
    roleAssignmentId: actor.roleAssignmentId,
    organizationId: actor.organizationId,
    role: actor.role,
    capabilities: [...actor.capabilities].sort(),
    scopeId: scope.id,
    scopeKind: scope.kind,
    scopeObjectId: scope.objectId,
    ownershipCycleId: stateVector.ownershipCycleId,
    vehicleId: stateVector.vehicleId,
  })}`;
  const stateRevision = `sha256:${await objectHash({
    stateVector,
    spine: spineRow,
    trace,
    events: facts.events,
    parties: facts.parties.map((party) => party.id),
    attachments: facts.attachments,
    inventoryMovements: facts.inventoryMovements,
    obligations: facts.obligations,
    bankFacts: facts.bankFacts,
    account: facts.account,
    closeoutReceiptIds: facts.closeoutReceiptIds,
  })}`;
  const snapshotId = `r1-g05-snapshot-${await objectHash({
    readContractVersion: FINANCIAL_SPINE_READ_CONTRACT_VERSION,
    stateRevision,
    readIntegrity,
    ownershipCycleId: stateVector.ownershipCycleId,
    vehicleId: stateVector.vehicleId,
    authorizationDecisionRef,
  })}`;
  const closed = stateVector.closeoutReceiptCount > 0 || Boolean(stateVector.cycleClosedOn);
  const businessBlockers = readIntegrity.status === "COMPLETE"
    ? closeoutBlockers(totals, trace)
    : ["READ_INTEGRITY_PARTIAL"];
  const businessReadiness = Object.freeze({
    status: readIntegrity.status !== "COMPLETE" ? "UNKNOWN" : businessBlockers.length ? "BLOCKED" : "READY",
    blockers: Object.freeze([...businessBlockers]),
    legacyGateState: String(spineRow.legacyGateState || "UNKNOWN"),
  });
  const closeoutReadiness = Object.freeze({
    status: closed ? "CLOSED" : businessReadiness.status,
    blockers: Object.freeze(closed ? ["CYCLE_FINANCIALLY_CLOSED"] : [...businessBlockers]),
  });
  const decisionContext = Object.freeze({
    asOf: String(clock.asOf),
    readContractVersion: FINANCIAL_SPINE_READ_CONTRACT_VERSION,
    databaseSchemaVersion: FINANCIAL_SPINE_DATABASE_SCHEMA_VERSION,
    stateRevision,
    snapshotId,
    object: Object.freeze({
      kind: "ownership_cycle",
      vehicleId: stateVector.vehicleId,
      ownershipCycleId: stateVector.ownershipCycleId,
    }),
    authorization: Object.freeze({
      scopeKind: "ownership_cycle",
      decisionRef: authorizationDecisionRef,
    }),
    readIntegrity,
    businessReadiness,
    closeoutReadiness,
  });
  const actionContext = await buildFinancialActionContext({ decisionContext, facts, closed });
  const safeToDisclose = readIntegrity.status === "COMPLETE";
  const result = {
    schemaVersion: FINANCIAL_SPINE_SCHEMA_VERSION,
    readContractVersion: FINANCIAL_SPINE_READ_CONTRACT_VERSION,
    ownershipCycleId: stateVector.ownershipCycleId,
    vehicleId: stateVector.vehicleId,
    completeness: readIntegrity.status,
    decisionContext,
    totals: safeToDisclose ? totals : null,
    trace: safeToDisclose ? trace : [],
    actionContext,
  };
  return Object.freeze({ result, stateVector, scope, authorizationDecisionRef });
}

function normalizeDecisionStateVector(row) {
  const result = {};
  for (const [field, kind] of DECISION_STATE_VECTOR_FIELDS) {
    const value = row[field];
    if (kind === "number") {
      const number = Number(value);
      if (!Number.isSafeInteger(number)) throw new ApiError("R1_READ_INTEGRITY_FAILED", 500, "revision vector مالی نامعتبر است");
      result[field] = number;
    } else {
      result[field] = String(value ?? "");
    }
  }
  return Object.freeze(result);
}

function normalizeSnapshotTrace(row) {
  return {
    vehicleId: String(row.vehicleId), ownershipCycleId: String(row.ownershipCycleId), eventId: String(row.eventId),
    taskId: nullableNumber(row.taskId), obligationId: String(row.obligationId),
    evidenceAttachmentId: nullableString(row.evidenceAttachmentId),
    evidenceContentSha256: nullableString(row.evidenceContentSha256), economicRole: String(row.economicRole),
    economicSourceIdentity: String(row.economicSourceIdentity), saleId: nullableString(row.saleId), direction: String(row.direction),
    effectiveAmountRial: Number(row.effectiveAmountRial), attributedCostRial: Number(row.attributedCostRial),
    allocatedAmountRial: Number(row.allocatedAmountRial),
    outstandingAmountRial: Number(row.outstandingAmountRial), settlementState: String(row.settlementState),
    allocationId: nullableString(row.allocationId), partyId: String(row.partyId),
    canonicalPartyRole: String(row.canonicalPartyRole), contextualPartyRole: String(row.contextualPartyRole),
    partyBalanceRial: Number(row.partyBalanceRial), inventoryMovementId: nullableNumber(row.inventoryMovementId),
    inventoryItemId: nullableNumber(row.inventoryItemId), inventoryItemName: nullableString(row.inventoryItemName),
    inventoryMovementType: nullableString(row.inventoryMovementType), inventoryQuantityEffect: nullableNumber(row.inventoryQuantityEffect),
    bankFactId: nullableString(row.bankFactId), allocationAmountRial: nullableNumber(row.allocationAmountRial),
    bankFactAmountRial: nullableNumber(row.bankFactAmountRial), bankFactResidualRial: nullableNumber(row.bankFactResidualRial),
    bankReconciliationState: nullableString(row.bankReconciliationState),
  };
}

function financialTotalsFromSnapshot(row) {
  return {
    effectiveSaleRevenueRial: Number(row.effectiveSaleRevenueRial),
    acquisitionCostRial: Number(row.acquisitionCostRial),
    directCostRial: Number(row.directCostRial),
    vehicleProfitRial: Number(row.vehicleProfitRial),
    unresolvedMaterialCount: Number(row.unresolvedMaterialCount),
    evidenceGapCount: Number(row.evidenceGapCount),
    inventoryEffectGapCount: Number(row.inventoryEffectGapCount),
    inventoryEffectCount: Number(row.inventoryEffectCount),
    partyBalanceResidualRial: Number(row.partyBalanceResidualRial),
    pendingAttachmentCount: Number(row.pendingAttachmentCount),
    untracedFinanceCount: Number(row.untracedFinanceCount),
    bankFactResidualRial: Number(row.bankFactResidualRial),
  };
}

function canonicalDecisionFacts(sections) {
  const text = (value) => String(value);
  const events = (sections.get("event") ?? []).map((row) => ({
    id: text(row.id), revision: Number(row.revision), eventType: text(row.eventType),
    attachmentAuthorizationClass: text(row.attachmentAuthorizationClass), status: text(row.status),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const parties = (sections.get("party") ?? []).map((row) => ({
    id: text(row.id), displayName: text(row.displayName),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const attachments = (sections.get("attachment") ?? []).map((row) => ({
    id: text(row.id), eventId: text(row.eventId), contentSha256: text(row.contentSha256),
    authorizationClass: text(row.authorizationClass), availabilityState: text(row.availabilityState),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const inventoryMovements = (sections.get("inventory") ?? []).map((row) => ({
    id: Number(row.id), itemId: Number(row.itemId), movementType: text(row.movementType),
    quantity: Number(row.quantity), usedByDirectCost: Boolean(row.usedByDirectCost),
  })).sort((a, b) => a.id - b.id);
  const obligations = (sections.get("obligation") ?? []).map((row) => ({
    id: text(row.id), direction: text(row.direction), economicRole: text(row.economicRole),
    eventId: text(row.eventId), effectiveAmountRial: Number(row.effectiveAmountRial),
    outstandingAmountRial: Number(row.outstandingAmountRial), lineageState: text(row.lineageState),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const bankFacts = (sections.get("bank") ?? []).map((row) => ({
    id: text(row.id), direction: text(row.direction), amountRial: Number(row.amountRial),
    residualRial: Number(row.residualRial), effectiveState: text(row.effectiveState),
    sourceIdentity: text(row.sourceIdentity), foreignCycleCount: Number(row.foreignCycleCount),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const accountRow = sections.get("account")?.[0];
  const account = accountRow ? {
    id: text(accountRow.id), currency: text(accountRow.currency), accountKind: text(accountRow.accountKind),
    privacyClass: text(accountRow.privacyClass), effectiveState: text(accountRow.effectiveState),
    sourceKind: "SYNTHETIC_PB01",
  } : null;
  return Object.freeze({
    events, parties, attachments, inventoryMovements, obligations, bankFacts, account,
    closeoutReceiptIds: (sections.get("receipt") ?? []).map((row) => text(row.id)).sort(),
  });
}

function assessFinancialReadIntegrity(spineRow, totals, trace, stateVector) {
  const issues = new Set();
  const totalValues = Object.values(totals);
  if (totalValues.some((value) => !Number.isSafeInteger(value))) issues.add("TOTAL_TYPE_INVALID");
  if (String(spineRow.ownershipCycleId) !== stateVector.ownershipCycleId
    || String(spineRow.vehicleId) !== stateVector.vehicleId) issues.add("OBJECT_IDENTITY_MISMATCH");
  const obligations = uniqueBy(trace, "obligationId");
  const bankFacts = uniqueBy(trace.filter((row) => row.bankFactId), "bankFactId");
  const parties = uniqueBy(trace, "partyId");
  const inventory = uniqueBy(trace.filter((row) => row.inventoryMovementId != null), "inventoryMovementId");
  for (const row of trace) {
    if (row.ownershipCycleId !== stateVector.ownershipCycleId || row.vehicleId !== stateVector.vehicleId) {
      issues.add("TRACE_SCOPE_MISMATCH");
    }
    for (const field of ["effectiveAmountRial", "attributedCostRial", "allocatedAmountRial",
      "outstandingAmountRial", "partyBalanceRial"]) {
      if (!Number.isSafeInteger(row[field])) issues.add("TRACE_TYPE_INVALID");
    }
    if (row.effectiveAmountRial !== row.allocatedAmountRial + row.outstandingAmountRial) {
      issues.add("OBLIGATION_RESIDUAL_MISMATCH");
    }
    if (row.bankFactId && (!Number.isSafeInteger(row.bankFactAmountRial)
      || !Number.isSafeInteger(row.bankFactResidualRial)
      || row.bankFactResidualRial < 0 || row.bankFactResidualRial > row.bankFactAmountRial)) {
      issues.add("BANK_RESIDUAL_MISMATCH");
    }
  }
  const roleSum = (role) => obligations.filter((row) => row.economicRole === role)
    .reduce((sum, row) => sum + row.effectiveAmountRial, 0);
  const g02DirectCost = trace.filter((row) => row.economicRole === "direct_installed_part_cost"
    && row.economicSourceIdentity.startsWith("r1-g02:"))
    .reduce((sum, row) => sum + row.attributedCostRial, 0);
  const legacyDirectCost = uniqueBy(trace.filter((row) => row.economicRole === "direct_installed_part_cost"
    && !row.economicSourceIdentity.startsWith("r1-g02:")), "obligationId")
    .reduce((sum, row) => sum + row.attributedCostRial, 0);
  const recomputed = {
    effectiveSaleRevenueRial: roleSum("sale_revenue"),
    acquisitionCostRial: roleSum("acquisition_cost"),
    directCostRial: legacyDirectCost + g02DirectCost,
  };
  recomputed.vehicleProfitRial = recomputed.effectiveSaleRevenueRial
    - recomputed.acquisitionCostRial - recomputed.directCostRial;
  recomputed.unresolvedMaterialCount = obligations.filter((row) => row.settlementState !== "settled"
    || row.outstandingAmountRial !== 0).length;
  recomputed.evidenceGapCount = obligations.filter((row) => row.economicRole === "direct_installed_part_cost"
    && (!row.evidenceAttachmentId || !/^[0-9a-f]{64}$/i.test(row.evidenceContentSha256 || ""))).length;
  recomputed.inventoryEffectGapCount = obligations.filter((row) => row.economicRole === "direct_installed_part_cost"
    && (!Number.isSafeInteger(row.inventoryMovementId) || !Number.isSafeInteger(row.inventoryItemId))).length;
  recomputed.inventoryEffectCount = inventory.length;
  recomputed.partyBalanceResidualRial = parties.reduce((sum, row) => sum + Math.abs(row.partyBalanceRial), 0);
  recomputed.bankFactResidualRial = bankFacts.reduce((sum, row) => sum + row.bankFactResidualRial, 0);
  for (const [field, value] of Object.entries(recomputed)) {
    if (totals[field] !== value) issues.add("TRACE_TOTAL_MISMATCH");
  }
  if (totals.pendingAttachmentCount !== stateVector.pendingAttachmentCount) issues.add("ATTACHMENT_STATE_MISMATCH");
  return Object.freeze({
    status: issues.size ? "PARTIAL" : "COMPLETE",
    issues: Object.freeze([...issues].sort()),
  });
}

async function buildFinancialActionContext({ decisionContext, facts, closed }) {
  const readComplete = decisionContext.readIntegrity.status === "COMPLETE";
  const available = readComplete && !closed;
  const actionRef = async (kind) => `r1-g05-action-${await objectHash({ snapshotId: decisionContext.snapshotId, kind })}`;
  const obligationActionRef = await actionRef("obligationCreate");
  const bankActionRef = await actionRef("syntheticPb01BankFactCreate");
  const allocationActionRef = await actionRef("allocationCreate");
  const closeoutActionRef = await actionRef("closeout");
  const eventCandidates = readComplete ? facts.events : [];
  const partyCandidates = readComplete ? facts.parties : [];
  const evidenceCandidates = readComplete
    ? facts.attachments.filter((entry) => entry.availabilityState === "available") : [];
  const inventoryMovementCandidates = readComplete ? facts.inventoryMovements : [];
  const obligationEnabled = available && eventCandidates.length > 0 && partyCandidates.length > 0;
  const bankEnabled = available && Boolean(facts.account);
  const pairCandidates = [];
  if (available) {
    for (const bankFact of facts.bankFacts) {
      if (bankFact.residualRial <= 0 || bankFact.foreignCycleCount !== 0) continue;
      for (const obligation of facts.obligations) {
        if (obligation.outstandingAmountRial <= 0) continue;
        const directionMatches = (bankFact.direction === "outflow" && obligation.direction === "payable")
          || (bankFact.direction === "inflow" && obligation.direction === "receivable");
        if (!directionMatches) continue;
        const candidate = {
          bankFactId: bankFact.id,
          bankFactResidualRial: bankFact.residualRial,
          obligationId: obligation.id,
          obligationResidualRial: obligation.outstandingAmountRial,
          maxAllocationRial: Math.min(bankFact.residualRial, obligation.outstandingAmountRial),
          direction: bankFact.direction,
          economicRole: obligation.economicRole,
          snapshotId: decisionContext.snapshotId,
          stateRevision: decisionContext.stateRevision,
        };
        candidate.candidateRef = `r1-g05-allocation-candidate-${await objectHash(candidate)}`;
        pairCandidates.push(Object.freeze(candidate));
      }
    }
  }
  pairCandidates.sort((a, b) => a.candidateRef.localeCompare(b.candidateRef));
  const baseBlockers = !readComplete ? ["READ_INTEGRITY_PARTIAL"] : closed ? ["CYCLE_FINANCIALLY_CLOSED"] : [];
  const precondition = (ref) => Object.freeze({
    readContractVersion: decisionContext.readContractVersion,
    snapshotId: decisionContext.snapshotId,
    stateRevision: decisionContext.stateRevision,
    authorizationDecisionRef: decisionContext.authorization.decisionRef,
    ownershipCycleId: decisionContext.object.ownershipCycleId,
    vehicleId: decisionContext.object.vehicleId,
    actionRef: ref,
  });
  return Object.freeze({
    obligationCreate: Object.freeze({
      actionRef: obligationActionRef,
      enabled: obligationEnabled,
      blockers: Object.freeze([...baseBlockers,
        ...(eventCandidates.length ? [] : ["NO_CANONICAL_EVENT"]),
        ...(partyCandidates.length ? [] : ["NO_CANONICAL_PARTY"])]),
      precondition: precondition(obligationActionRef),
      canonical: Object.freeze({
        obligationTypes: Object.freeze(Object.entries(ECONOMIC_ROLES).map(([id, contract]) => Object.freeze({
          id, economicRole: contract.role, direction: contract.direction,
          requiresFinancialEvidence: id === "direct_installed_part",
          requiresInventoryMovement: id === "direct_installed_part",
        }))),
        eventCandidates: Object.freeze(eventCandidates),
        partyCandidates: Object.freeze(partyCandidates),
        evidenceCandidates: Object.freeze(evidenceCandidates),
        inventoryMovementCandidates: Object.freeze(inventoryMovementCandidates),
      }),
    }),
    syntheticPb01BankFactCreate: Object.freeze({
      actionRef: bankActionRef,
      enabled: bankEnabled,
      blockers: Object.freeze([...baseBlockers, ...(facts.account ? [] : ["PB01_ACCOUNT_UNAVAILABLE"])]),
      precondition: precondition(bankActionRef),
      canonical: Object.freeze({
        account: readComplete ? facts.account : null,
        directions: Object.freeze(["inflow", "outflow"]),
        sourceKind: "SYNTHETIC_PB01",
      }),
    }),
    allocationCreate: Object.freeze({
      actionRef: allocationActionRef,
      enabled: available && pairCandidates.length > 0,
      blockers: Object.freeze([...baseBlockers, ...(pairCandidates.length ? [] : ["NO_SAME_SNAPSHOT_ALLOCATION_PAIR"])]),
      precondition: precondition(allocationActionRef),
      candidates: Object.freeze(pairCandidates),
    }),
    closeout: Object.freeze({
      actionRef: closeoutActionRef,
      enabled: available && decisionContext.closeoutReadiness.status === "READY",
      blockers: decisionContext.closeoutReadiness.blockers,
      precondition: precondition(closeoutActionRef),
    }),
  });
}

function uniqueBy(rows, field) {
  const unique = new Map();
  for (const row of rows) {
    const key = row[field];
    if (key != null && !unique.has(String(key))) unique.set(String(key), row);
  }
  return [...unique.values()];
}

function traceRow(row) {
  return {
    vehicleId: String(row.vehicle_id), ownershipCycleId: String(row.ownership_cycle_id), eventId: String(row.event_id),
    taskId: nullableNumber(row.task_id), obligationId: String(row.obligation_id),
    evidenceAttachmentId: nullableString(row.evidence_attachment_id),
    evidenceContentSha256: nullableString(row.evidence_content_sha256), economicRole: String(row.economic_role),
    economicSourceIdentity: String(row.economic_source_identity), saleId: nullableString(row.sale_id),
    direction: String(row.direction), effectiveAmountRial: Number(row.effective_amount_rial),
    attributedCostRial: Number(row.attributed_cost_rial),
    allocatedAmountRial: Number(row.allocated_amount_rial), outstandingAmountRial: Number(row.outstanding_amount_rial),
    settlementState: String(row.settlement_state), allocationId: nullableString(row.allocation_id),
    partyId: String(row.party_id), canonicalPartyRole: String(row.canonical_party_role),
    contextualPartyRole: String(row.contextual_party_role), partyBalanceRial: Number(row.party_balance_rial),
    inventoryMovementId: nullableNumber(row.inventory_movement_id), inventoryItemId: nullableNumber(row.inventory_item_id),
    inventoryItemName: nullableString(row.inventory_item_name), inventoryMovementType: nullableString(row.inventory_movement_type),
    inventoryQuantityEffect: nullableNumber(row.inventory_quantity_effect),
    bankFactId: nullableString(row.bank_fact_id), allocationAmountRial: nullableNumber(row.allocation_effect_rial),
    bankFactAmountRial: nullableNumber(row.bank_fact_amount_rial), bankFactResidualRial: nullableNumber(row.bank_fact_residual_rial),
    bankReconciliationState: nullableString(row.bank_reconciliation_state),
  };
}

async function loadCloseoutReceipt(db, ownershipCycleId) {
  const row = await first(db, `SELECT receipt.*,cycle.vehicle_id
    FROM r1_g05_closeout_receipts receipt
    JOIN vehicle_ownership_cycles cycle ON cycle.id=receipt.ownership_cycle_id
    WHERE receipt.ownership_cycle_id=?`, ownershipCycleId);
  return row ? {
    id: String(row.id), vehicleId: String(row.vehicle_id), ownershipCycleId: String(row.ownership_cycle_id),
    idempotencyKey: String(row.idempotency_key),
    requestFingerprint: String(row.request_fingerprint), financialSnapshotHash: String(row.financial_snapshot_hash),
    effectiveSaleRevenueRial: Number(row.effective_sale_revenue_rial), acquisitionCostRial: Number(row.acquisition_cost_rial),
    directCostRial: Number(row.direct_cost_rial), vehicleProfitRial: Number(row.vehicle_profit_rial),
    partyBalanceResidualRial: Number(row.party_balance_residual_rial), inventoryEffectCount: Number(row.inventory_effect_count),
    closedOn: String(row.closed_on), createdBySubjectId: String(row.created_by_subject_id), createdAt: String(row.created_at),
  } : null;
}

async function loadCycleForEvent(db, vehicleId, ownershipCycleId, occurredOn) {
  return first(db, `SELECT id FROM vehicle_ownership_cycles
    WHERE id=? AND vehicle_id=? AND date(?)>=date(opened_on)
      AND (closed_on IS NULL OR date(?)<=date(closed_on))
      AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles candidate
        WHERE candidate.vehicle_id=? AND date(?)>=date(candidate.opened_on)
          AND (candidate.closed_on IS NULL OR date(?)<=date(candidate.closed_on)))`,
    ownershipCycleId, vehicleId, occurredOn, occurredOn, vehicleId, occurredOn, occurredOn);
}

function closeoutBlockers(totals, trace) {
  const blockers = [];
  const roles = new Set(trace.map((row) => row.economicRole));
  if (!roles.has("acquisition_cost")) blockers.push("ACQUISITION_OBLIGATION_REQUIRED");
  if (!roles.has("direct_installed_part_cost")) blockers.push("DIRECT_COST_OBLIGATION_REQUIRED");
  if (!roles.has("sale_revenue")) blockers.push("SALE_OBLIGATION_REQUIRED");
  if (totals.unresolvedMaterialCount !== 0) blockers.push("UNRESOLVED_MATERIAL_FINANCE");
  if (totals.evidenceGapCount !== 0) blockers.push("DIRECT_COST_EVIDENCE_GAP");
  if (totals.inventoryEffectGapCount !== 0 || totals.inventoryEffectCount === 0) blockers.push("DIRECT_COST_INVENTORY_EFFECT_GAP");
  if (totals.partyBalanceResidualRial !== 0) blockers.push("PARTY_BALANCE_RESIDUAL");
  if (totals.pendingAttachmentCount !== 0) blockers.push("PENDING_ATTACHMENT_RECOVERY");
  if (totals.untracedFinanceCount !== 0) blockers.push("UNTRACED_CANONICAL_FINANCE");
  if (totals.bankFactResidualRial !== 0) blockers.push("BANK_FACT_RESIDUAL");
  return blockers;
}

async function commandRetry(db, commandType, key, fingerprint) {
  const row = await first(db, `SELECT request_fingerprint,state,target_id
    FROM r1_g05_command_receipts WHERE command_type=? AND idempotency_key=?`, commandType, key);
  if (!row) return null;
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ApiError("R1_IDEMPOTENCY_KEY_REUSED", 409, "کلید تکرار با درخواست دیگری استفاده شده است");
  }
  if (row.state !== "completed" || row.target_id == null) {
    throw new ApiError("R1_COMMAND_IN_PROGRESS", 409, "فرمان هم‌اکنون در حال ثبت است");
  }
  return row;
}

async function loadCommandReceipt(db, commandType, key) {
  return first(db, `SELECT request_fingerprint,state,target_id
    FROM r1_g05_command_receipts WHERE command_type=? AND idempotency_key=?`, commandType, key);
}

function assertMatchingFingerprint(receipt, fingerprint) {
  if (String(receipt.request_fingerprint) !== fingerprint) {
    throw new ApiError("R1_IDEMPOTENCY_KEY_REUSED", 409, "کلید تکرار با محتوای دیگری استفاده شده است");
  }
}

async function loadAttachmentIntent(db, attachmentId) {
  const row = await first(db, `SELECT attachment_id,state,object_key,expected_content_sha256,expected_size_bytes,
    r2_version,r2_etag FROM r1_g05_attachment_intents WHERE attachment_id=?`, attachmentId);
  return row ? {
    attachmentId: String(row.attachment_id), state: String(row.state), objectKey: String(row.object_key),
    expectedContentSha256: String(row.expected_content_sha256), expectedSizeBytes: Number(row.expected_size_bytes),
    r2Version: nullableString(row.r2_version), r2Etag: nullableString(row.r2_etag),
  } : null;
}

async function financeRetry(db, commandType, key, fingerprint) {
  const row = await first(db, `SELECT request_fingerprint,state,target_id
    FROM finance_idempotency_receipts_v2 WHERE command_type=? AND idempotency_key=?`, commandType, key);
  if (!row) return null;
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ApiError("R1_IDEMPOTENCY_KEY_REUSED", 409, "کلید تکرار با درخواست دیگری استفاده شده است");
  }
  if (row.state !== "completed" || row.target_id == null) {
    throw new ApiError("R1_COMMAND_IN_PROGRESS", 409, "فرمان هم‌اکنون در حال ثبت است");
  }
  return row;
}

const DECISION_AUTHORIZATION_GUARD_SQL = `EXISTS (
  SELECT 1
  FROM r1_g05_organization_memberships membership
  JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
  JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
  JOIN authorization_role_capabilities capability ON capability.role_id=assignment.role_id
  JOIN r1_g05_membership_object_scopes scope ON scope.membership_id=membership.id
  WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
    AND assignment.id=? AND assignment.role_id=? AND capability.capability_id=?
    AND scope.id=? AND scope.scope_kind=? AND scope.object_id=?
    AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
    AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
    AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
    AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
    AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
    AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
    AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
)`;

function decisionStateGuardSql() {
  return DECISION_STATE_VECTOR_FIELDS.map(([field]) => `current.${field}=?`).join(" AND ");
}

function decisionStateGuardBindings(decision) {
  return DECISION_STATE_VECTOR_FIELDS.map(([field]) => decision.stateVector[field]);
}

function decisionAuthorizationGuardBindings(actor, decision, capability) {
  return [
    actor.membershipId,
    actor.subjectId,
    actor.organizationId,
    actor.roleAssignmentId,
    actor.role,
    capability,
    decision.scope.id,
    decision.scope.kind,
    decision.scope.objectId,
  ];
}

async function requireDecisionAuthorizationCurrent(db, actor, decision, capability) {
  const authorized = await first(db, `SELECT 1 AS authorized WHERE ${DECISION_AUTHORIZATION_GUARD_SQL}`,
    ...decisionAuthorizationGuardBindings(actor, decision, capability));
  if (!authorized) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
}

function financeReceiptInsertGuarded(db, id, commandType, key, fingerprint, actor, decision, capability) {
  return db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',?
    FROM (${DECISION_STATE_VECTOR_SELECT}) current
    WHERE ${decisionStateGuardSql()} AND ${DECISION_AUTHORIZATION_GUARD_SQL}`)
    .bind(id, commandType, key, fingerprint, actor.subjectId,
      decision.stateVector.ownershipCycleId, ...decisionStateGuardBindings(decision),
      ...decisionAuthorizationGuardBindings(actor, decision, capability));
}

function closeoutReceiptInsertGuarded(db, id, ownershipCycleId, key, requestFingerprint, snapshotHash,
  totals, closedOn, actor, decision) {
  return db.prepare(`INSERT INTO r1_g05_closeout_receipts
    (id,ownership_cycle_id,idempotency_key,request_fingerprint,financial_snapshot_hash,
     effective_sale_revenue_rial,acquisition_cost_rial,direct_cost_rial,vehicle_profit_rial,
     party_balance_residual_rial,inventory_effect_count,closed_on,created_by_subject_id)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?
    FROM (${DECISION_STATE_VECTOR_SELECT}) current
    WHERE ${decisionStateGuardSql()} AND ${DECISION_AUTHORIZATION_GUARD_SQL}`)
    .bind(id, ownershipCycleId, key, requestFingerprint, snapshotHash,
      totals.effectiveSaleRevenueRial, totals.acquisitionCostRial, totals.directCostRial,
      totals.vehicleProfitRial, totals.partyBalanceResidualRial, totals.inventoryEffectCount,
      closedOn, actor.subjectId, decision.stateVector.ownershipCycleId,
      ...decisionStateGuardBindings(decision),
      ...decisionAuthorizationGuardBindings(actor, decision, R1_G05_CAPABILITIES.CLOSEOUT_CREATE));
}

function rejectClientAuthorityFields(body) {
  for (const field of ["asOf", "as_of", "readContractVersion", "databaseSchemaVersion", "stateRevision",
    "snapshotId", "authorizationDecisionRef", "readIntegrity", "businessReadiness", "actionContext"]) {
    if (Object.hasOwn(body, field)) {
      throw new ApiError("R1_SERVER_METADATA_READ_ONLY", 400, "فراداده تصمیم فقط توسط سرور تعیین می‌شود");
    }
  }
}

function requiredExpectedDecision(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("R1_DECISION_PRECONDITION_REQUIRED", 428, "پیش‌شرط snapshot تصمیم سرور لازم است");
  }
  return Object.freeze({
    readContractVersion: requiredText(value.readContractVersion, "expectedDecision.readContractVersion", 160),
    snapshotId: requiredText(value.snapshotId, "expectedDecision.snapshotId", 180),
    stateRevision: requiredText(value.stateRevision, "expectedDecision.stateRevision", 180),
    authorizationDecisionRef: requiredText(value.authorizationDecisionRef, "expectedDecision.authorizationDecisionRef", 180),
    ownershipCycleId: requiredText(value.ownershipCycleId, "expectedDecision.ownershipCycleId", 180),
    vehicleId: requiredText(value.vehicleId, "expectedDecision.vehicleId", 180),
    actionRef: requiredText(value.actionRef, "expectedDecision.actionRef", 180),
  });
}

async function requireDecisionForAction(env, actor, expectedDecision, actionKind, capability, allowDisabled = false) {
  const scope = await requireObjectScope(env.DB, actor, "ownership_cycle", expectedDecision.ownershipCycleId);
  const decision = await loadFinancialDecision(env, actor, expectedDecision.ownershipCycleId, scope);
  if (!decision) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  const current = decision.result.decisionContext;
  if (current.object.ownershipCycleId !== expectedDecision.ownershipCycleId
    || current.object.vehicleId !== expectedDecision.vehicleId) {
    throw new ApiError("R1_DECISION_SCOPE_MISMATCH", 409, "خودرو یا چرخه با زمینه تصمیم منطبق نیست");
  }
  const action = decision.result.actionContext[actionKind];
  if (!action) throw new ApiError("R1_ACTION_NOT_AVAILABLE", 409, "عملیات در قرارداد خواندن جاری تعریف نشده است");
  const expectedFields = ["readContractVersion", "snapshotId", "stateRevision", "authorizationDecisionRef",
    "ownershipCycleId", "vehicleId", "actionRef"];
  if (expectedFields.some((field) => action.precondition[field] !== expectedDecision[field])) throw staleDecisionError();
  if (!actor.capabilities.has(capability)) throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403, "این نقش مجوز انجام این عملیات را ندارد");
  if (!allowDisabled && !action.enabled) {
    if (action.blockers.includes("CYCLE_FINANCIALLY_CLOSED")) {
      throw new ApiError("R1_POST_CLOSE_MUTATION_FORBIDDEN", 409, "تغییر عادی پس از بستن مالی مجاز نیست");
    }
    throw new ApiError("R1_ACTION_NOT_AVAILABLE", 409, "عملیات در وضعیت canonical جاری قابل انجام نیست");
  }
  return Object.freeze({ ...decision, action });
}

async function decisionNoLongerCurrent(env, actor, decision) {
  const scope = await requireObjectScope(env.DB, actor, "ownership_cycle", decision.stateVector.ownershipCycleId);
  const current = await loadFinancialDecision(env, actor, decision.stateVector.ownershipCycleId, scope);
  return !current || current.result.decisionContext.snapshotId !== decision.result.decisionContext.snapshotId;
}

function staleDecisionError() {
  return new ApiError("R1_DECISION_SNAPSHOT_STALE", 409, "snapshot تصمیم مالی تغییر کرده است؛ خواندن تازه لازم است");
}

function financeMutationResult(kind, value, idempotentReplay, expectedDecision) {
  return {
    [kind]: value,
    idempotentReplay,
    decisionInvalidation: {
      invalidatedSnapshotId: expectedDecision.snapshotId,
      invalidatedStateRevision: expectedDecision.stateRevision,
      requiresFreshFinancialSpineRead: true,
    },
  };
}

function financeReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE finance_idempotency_receipts_v2
    SET state='completed',target_kind=?,target_id=?,target_revision=0,result_hash=?,completed_at=CURRENT_TIMESTAMP
    WHERE id=? AND state='pending'`).bind(targetKind, targetId, resultHash, id);
}

function financeAuditInsert(db, id, targetKind, targetId, subjectId, afterHash, receiptId) {
  return db.prepare(`INSERT INTO finance_audit_events_v2
    (id,target_kind,target_id,action,to_revision,actor_subject_id,reason_code,after_hash,idempotency_receipt_id)
    VALUES (?,?,?,'create',0,?,'R1_G05_CANONICAL_CREATE',?,?)`)
    .bind(id, targetKind, targetId, subjectId, afterHash, receiptId);
}

function primaryDb(db) {
  return typeof db.withSession === "function" ? db.withSession("first-primary") : db;
}

async function ensureStoredObject(bucket, objectKey, bytes, contentType, expectedHash, stableSourceKey) {
  try {
    let head = await bucket.head(objectKey);
    if (!storedHeadMatches(head, bytes.byteLength, expectedHash, stableSourceKey)) {
      const digest = await sha256Bytes(bytes);
      await bucket.put(objectKey, bytes, {
        httpMetadata: { contentType },
        customMetadata: { sha256: expectedHash, source: stableSourceKey },
        sha256: digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength),
      });
      head = await bucket.head(objectKey);
    }
    if (!storedHeadMatches(head, bytes.byteLength, expectedHash, stableSourceKey)) {
      throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "صحت فایل ذخیره‌شده تأیید نشد");
    }
    return { version: String(head.version), etag: String(head.etag) };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("R1_ATTACHMENT_STORE_UNAVAILABLE", 503, "نوشتن فایل در R2 ناموفق بود؛ قصد پایدار برای تکرار حفظ شد");
  }
}

function storedHeadMatches(head, expectedSize, expectedHash, stableSourceKey) {
  if (!head || Number(head.size) !== expectedSize || head.customMetadata?.sha256 !== expectedHash
    || head.customMetadata?.source !== stableSourceKey || !head.version || !head.etag) return false;
  const checksum = head.checksums?.sha256;
  return Boolean(checksum) && bytesToHex(new Uint8Array(checksum)) === expectedHash;
}

async function verifyAttachmentObject(bucket, metadata) {
  if (!metadata || !bucket?.get) throw new ApiError("R1_ATTACHMENT_STORE_UNAVAILABLE", 503, "مخزن پیوست در دسترس نیست");
  let object;
  try {
    object = await bucket.get(metadata.objectKey);
  } catch {
    throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "خواندن فایل canonical برای اعتبارسنجی ناموفق بود");
  }
  if (!object) throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "فایل canonical در R2 موجود نیست");
  const bytes = await r2ObjectBytes(object);
  const currentHash = await sha256Hex(bytes);
  const versionMatches = object.version == null || String(object.version) === metadata.r2Version;
  const etagMatches = object.etag == null || String(object.etag) === metadata.r2Etag;
  if (bytes.byteLength !== metadata.sizeBytes || Number(object.size) !== metadata.sizeBytes
    || object.customMetadata?.sha256 !== metadata.contentSha256
    || object.customMetadata?.source !== metadata.stableSourceKey
    || currentHash !== metadata.contentSha256 || !versionMatches || !etagMatches) {
    throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "فایل R2 با هویت و hash canonical منطبق نیست");
  }
  return bytes;
}

async function r2ObjectBytes(object) {
  if (typeof object.bytes === "function") return new Uint8Array(await object.bytes());
  if (typeof object.arrayBuffer === "function") return new Uint8Array(await object.arrayBuffer());
  if (object.body instanceof Uint8Array) return object.body.slice();
  if (object.body instanceof ArrayBuffer) return new Uint8Array(object.body.slice(0));
  if (object.body?.getReader) {
    const response = new Response(object.body);
    return new Uint8Array(await response.arrayBuffer());
  }
  throw new ApiError("R1_ATTACHMENT_INTEGRITY_FAILED", 500, "بدنه فایل R2 قابل اعتبارسنجی نیست");
}

function eventAttachmentClass(eventType) {
  return FINANCIAL_EVENT_TYPES.has(eventType) ? "financial" : "operational";
}

async function jsonBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError("R1_JSON_REQUIRED", 415, "بدنه JSON لازم است");
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError("R1_JSON_INVALID", 400, "بدنه JSON معتبر نیست");
  }
  return body;
}

function idempotencyKey(request) {
  return requiredText(request.headers.get("idempotency-key"), "idempotency-key", 180);
}

function requiredText(value, field, maxLength) {
  const result = typeof value === "string" ? value.trim() : "";
  if (!result || result.length > maxLength) throw new ApiError("R1_VALIDATION_FAILED", 400, `${field} نامعتبر است`);
  return result;
}

function optionalText(value, maxLength) {
  if (value == null || String(value).trim() === "") return null;
  const result = String(value).trim();
  if (result.length > maxLength) throw new ApiError("R1_VALIDATION_FAILED", 400, "طول مقدار ورودی بیش از حد مجاز است");
  return result;
}

function requiredBusinessDate(value, field) {
  const result = requiredText(value, field, 32);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(`${result}T00:00:00Z`))) {
    throw new ApiError("R1_BUSINESS_DATE_REQUIRED", 400, `${field} باید تاریخ صریح YYYY-MM-DD باشد`);
  }
  return result;
}

function requiredEnum(value, field, values) {
  const result = requiredText(value, field, 80);
  if (!values.has(result)) throw new ApiError("R1_VALIDATION_FAILED", 400, `${field} نامعتبر است`);
  return result;
}

function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ApiError("R1_MONEY_INTEGER_REQUIRED", 400, `${field} باید عدد صحیح مثبت ریال باشد`);
  }
  return value;
}

async function stableId(kind, seed) {
  return `r1g05-${kind}-${(await sha256Hex(seed)).slice(0, 32)}`;
}

async function stableIntegerId(seed) {
  return Number.parseInt((await sha256Hex(seed)).slice(0, 12), 16);
}

async function objectHash(value) {
  return sha256Hex(canonicalJson(value));
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256Hex(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return bytesToHex(await sha256Bytes(bytes));
}

async function sha256Bytes(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", value));
}

function bytesToHex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function first(db, sql, ...params) {
  return db.prepare(sql).bind(...params).first();
}

async function all(db, sql, ...params) {
  const result = await db.prepare(sql).bind(...params).all();
  return result.results ?? [];
}

function nullableString(value) {
  return value == null ? null : String(value);
}

function nullableNumber(value) {
  return value == null ? null : Number(value);
}

function json(payload, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "private, no-store" } });
}

function apiError(error) {
  return json({ error: { code: error.code, message: error.message } }, error.status);
}

function unavailable() {
  return apiError(new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست"));
}

function internalError() {
  return apiError(new ApiError("R1_INTERNAL_ERROR", 500, "خطای داخلی سامانه"));
}
