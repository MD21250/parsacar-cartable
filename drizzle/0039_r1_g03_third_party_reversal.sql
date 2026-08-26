-- R1 G03 third-party payer and financial reversal vertical slice.
-- Money remains in Finance Core V2. These append-only links preserve the
-- buyer/payer/recipient identities, cycle scope and reversal trace without a
-- parallel balance, profit or account ledger.

INSERT OR IGNORE INTO `authorization_capabilities` (`id`,`description`,`sensitivity`) VALUES
  ('r1.g03.finance.read','Read G03 third-party payer and reversal reconciliation','financial'),
  ('r1.g03.finance.write','Record G03 third-party payer and reversal facts','financial');

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id,capability.id FROM `authorization_roles` role
JOIN `authorization_capabilities` capability
  ON capability.id IN ('r1.g03.finance.read','r1.g03.finance.write')
WHERE role.id='ROLE-FINANCE';

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id,capability.id FROM `authorization_roles` role
JOIN `authorization_capabilities` capability ON capability.id='r1.g03.finance.read'
WHERE role.id='ROLE-MANAGEMENT';

CREATE TABLE IF NOT EXISTS `r1_g03_payer_relationships` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `event_id` text NOT NULL UNIQUE,
  `sale_obligation_id` text NOT NULL UNIQUE,
  `buyer_party_id` text NOT NULL,
  `payer_party_id` text NOT NULL,
  `recipient_party_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `relationship_kind` text NOT NULL DEFAULT 'third_party_payer'
    CHECK (`relationship_kind`='third_party_payer'),
  `authorization_reference` text NOT NULL CHECK (length(trim(`authorization_reference`))>0),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sale_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`buyer_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`payer_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recipient_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`buyer_party_id`<>`payer_party_id`)
);
CREATE INDEX IF NOT EXISTS `r1_g03_relationship_scope_idx`
ON `r1_g03_payer_relationships` (`organization_id`,`ownership_cycle_id`,`id`);

CREATE TABLE IF NOT EXISTS `r1_g03_bank_fact_contexts` (
  `bank_fact_id` text PRIMARY KEY NOT NULL,
  `relationship_id` text NOT NULL,
  `fact_kind` text NOT NULL
    CHECK (`fact_kind` IN ('erroneous_original','reversal','valid')),
  `reason_code` text,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_membership_id` text NOT NULL,
  `recorded_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`relationship_id`) REFERENCES `r1_g03_payer_relationships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recorded_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  UNIQUE (`relationship_id`,`fact_kind`),
  CHECK ((`fact_kind`='reversal' AND `reason_code` IS NOT NULL AND length(trim(`reason_code`))>0)
    OR (`fact_kind`<>'reversal' AND `reason_code` IS NULL))
);
CREATE INDEX IF NOT EXISTS `r1_g03_bank_context_relationship_idx`
ON `r1_g03_bank_fact_contexts` (`relationship_id`,`fact_kind`,`bank_fact_id`);

CREATE TABLE IF NOT EXISTS `r1_g03_allocation_links` (
  `allocation_id` text PRIMARY KEY NOT NULL,
  `relationship_id` text NOT NULL UNIQUE,
  `bank_fact_id` text NOT NULL UNIQUE,
  `obligation_id` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_membership_id` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`allocation_id`) REFERENCES `finance_allocations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`relationship_id`) REFERENCES `r1_g03_payer_relationships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g03_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `target_kind` text NOT NULL CHECK (`target_kind` IN ('payer_relationship','bank_fact','allocation')),
  `target_id` text NOT NULL,
  `action` text NOT NULL CHECK (`action` IN ('link','record_error','reverse','record_valid','allocate')),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL CHECK (length(trim(`reason_code`))>0),
  `request_fingerprint` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`actor_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

-- One compact current-state token is evaluated again by each guarded command
-- receipt at the first statement of its D1 batch.
CREATE VIEW IF NOT EXISTS `r1_g03_cycle_state_v1` AS
SELECT cycle.id AS ownership_cycle_id,
  printf('g03:%d:%d:%d:%d:%d',
    (SELECT COUNT(*) FROM `r1_g03_payer_relationships` relation
      WHERE relation.ownership_cycle_id=cycle.id),
    (SELECT COUNT(*) FROM `r1_g03_bank_fact_contexts` context
      JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id AND context.fact_kind='erroneous_original'),
    (SELECT COUNT(*) FROM `r1_g03_bank_fact_contexts` context
      JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id AND context.fact_kind='reversal'),
    (SELECT COUNT(*) FROM `r1_g03_bank_fact_contexts` context
      JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id AND context.fact_kind='valid'),
    (SELECT COUNT(*) FROM `r1_g03_allocation_links` allocation
      JOIN `r1_g03_payer_relationships` relation ON relation.id=allocation.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id)
  ) AS state_revision
FROM `vehicle_ownership_cycles` cycle;

-- Bank movement is derived from canonical facts. Original and reversal remain
-- separate rows and net to zero; the valid third-party fact remains effective.
CREATE VIEW IF NOT EXISTS `r1_g03_bank_effect_trace_v1` AS
SELECT relation.organization_id,relation.vehicle_id,relation.ownership_cycle_id,
  relation.id AS relationship_id,context.fact_kind,bank.id AS bank_fact_id,
  bank.reversal_of_bank_fact_id,bank.financial_account_id,bank.direction,bank.effect_type,
  bank.amount_rial,CASE WHEN bank.direction='inflow' THEN bank.amount_rial ELSE -bank.amount_rial END AS account_effect_rial,
  bank.effective_state,bank.posting_at,bank.source_reference,context.reason_code,
  context.recorded_by_subject_id,bank.recorded_at
FROM `r1_g03_payer_relationships` relation
JOIN `r1_g03_bank_fact_contexts` context ON context.relationship_id=relation.id
JOIN `finance_bank_fact_effective_states_v2` bank ON bank.id=context.bank_fact_id;

CREATE VIEW IF NOT EXISTS `r1_g03_reconciliation_v1` AS
SELECT relation.organization_id,relation.vehicle_id,relation.ownership_cycle_id,
  relation.id AS relationship_id,relation.event_id,relation.sale_obligation_id,
  relation.buyer_party_id,relation.payer_party_id,relation.recipient_party_id,
  relation.financial_account_id,relation.relationship_kind,relation.authorization_reference,
  relation.source_reference,relation.created_by_subject_id,relation.created_at,
  obligation.amount_rial AS receivable_amount_rial,
  obligation.allocated_amount_rial,obligation.outstanding_amount_rial,
  obligation.effective_state AS obligation_effective_state,
  (SELECT bank_fact_id FROM `r1_g03_bank_fact_contexts` c
    WHERE c.relationship_id=relation.id AND c.fact_kind='erroneous_original') AS erroneous_bank_fact_id,
  (SELECT bank_fact_id FROM `r1_g03_bank_fact_contexts` c
    WHERE c.relationship_id=relation.id AND c.fact_kind='reversal') AS reversal_bank_fact_id,
  (SELECT bank_fact_id FROM `r1_g03_bank_fact_contexts` c
    WHERE c.relationship_id=relation.id AND c.fact_kind='valid') AS valid_bank_fact_id,
  (SELECT allocation_id FROM `r1_g03_allocation_links` a
    WHERE a.relationship_id=relation.id) AS allocation_id,
  COALESCE((SELECT SUM(trace.account_effect_rial) FROM `r1_g03_bank_effect_trace_v1` trace
    WHERE trace.relationship_id=relation.id AND trace.fact_kind IN ('erroneous_original','reversal')),0)
    AS original_reversal_net_rial,
  COALESCE((SELECT SUM(trace.account_effect_rial) FROM `r1_g03_bank_effect_trace_v1` trace
    WHERE trace.relationship_id=relation.id),0) AS account_effect_rial,
  COALESCE(spine.effective_sale_revenue_rial,0) AS effective_sale_revenue_rial,
  COALESCE(spine.vehicle_profit_rial,0) AS vehicle_profit_rial,
  COALESCE(spine.party_balance_residual_rial,0) AS party_balance_residual_rial,
  COALESCE(spine.bank_fact_residual_rial,0) AS cycle_bank_fact_residual_rial,
  COALESCE(spine.completeness_state,'BLOCKED') AS closeout_readiness,
  state.state_revision,
  CASE WHEN closeout.id IS NULL THEN 'open' ELSE 'closed' END AS cycle_financial_state,
  closeout.id AS closeout_receipt_id
FROM `r1_g03_payer_relationships` relation
JOIN `finance_obligation_effective_states_v2` obligation ON obligation.id=relation.sale_obligation_id
JOIN `r1_g03_cycle_state_v1` state ON state.ownership_cycle_id=relation.ownership_cycle_id
LEFT JOIN `r1_g05_cycle_financial_spine_v1` spine ON spine.ownership_cycle_id=relation.ownership_cycle_id
LEFT JOIN `r1_g05_closeout_receipts` closeout ON closeout.ownership_cycle_id=relation.ownership_cycle_id;

CREATE TRIGGER IF NOT EXISTS `r1_g03_relationship_insert_guard`
BEFORE INSERT ON `r1_g03_payer_relationships`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g05_organization_memberships` membership
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.ownership_cycle_id
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=cycle.id
  JOIN `r1_g05_finance_event_links` link ON link.obligation_id=NEW.sale_obligation_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=link.obligation_id
  JOIN `finance_obligation_cycles_v2` cycle_link ON cycle_link.obligation_id=obligation.id
  JOIN `finance_obligation_parties_v2` buyer
    ON buyer.obligation_id=obligation.id AND buyer.party_role='debtor'
  JOIN `domain_record_cycles` event_cycle ON event_cycle.domain_record_id=NEW.event_id
  JOIN `domain_records` event ON event.id=NEW.event_id
  JOIN `contact_entities` payer ON payer.id=NEW.payer_party_id AND payer.active=1
  JOIN `contact_entities` recipient ON recipient.id=NEW.recipient_party_id AND recipient.active=1
  JOIN `finance_account_effective_states_v2` account ON account.id=NEW.financial_account_id
  WHERE membership.id=NEW.created_membership_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id AND receipt.state='pending'
    AND cycle.vehicle_id=NEW.vehicle_id AND cycle.closed_on IS NULL AND cycle.status='فعال'
    AND entry.vehicle_id=NEW.vehicle_id
    AND event.id=link.event_id AND event.vehicle_id=NEW.vehicle_id
    AND event_cycle.ownership_cycle_id=NEW.ownership_cycle_id
    AND link.vehicle_id=NEW.vehicle_id AND link.ownership_cycle_id=NEW.ownership_cycle_id
    AND link.event_id=NEW.event_id AND link.economic_role='sale_revenue'
    AND obligation.direction='receivable' AND obligation.effect_type='recognition'
    AND obligation.obligation_type='vehicle_sale' AND obligation.recognition_state='confirmed'
    AND obligation.party_resolution_state='linked' AND obligation.cycle_scope_state='linked'
    AND cycle_link.ownership_cycle_id=NEW.ownership_cycle_id
    AND cycle_link.attributed_amount_rial=obligation.amount_rial
    AND buyer.party_id=NEW.buyer_party_id
    AND NOT EXISTS (SELECT 1 FROM `finance_obligation_parties_v2` another_buyer
      WHERE another_buyer.obligation_id=obligation.id AND another_buyer.party_role='debtor'
        AND another_buyer.party_id<>NEW.buyer_party_id)
    AND account.legal_owner_party_id=NEW.recipient_party_id
    AND account.id='account-pb01' AND account.canonical_identity_key='synthetic:pb01'
    AND account.source_type='synthetic_fixture' AND account.source_reference='PB-01'
    AND account.account_kind='bank' AND account.privacy_class='financial'
    AND account.currency='IRR' AND account.effective_state='active'
    AND NOT EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` closeout
      WHERE closeout.ownership_cycle_id=NEW.ownership_cycle_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G03_RELATIONSHIP_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_bank_context_insert_guard`
BEFORE INSERT ON `r1_g03_bank_fact_contexts`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g03_payer_relationships` relation
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=relation.sale_obligation_id
  JOIN `finance_bank_facts_v2` bank ON bank.id=NEW.bank_fact_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=bank.id
  WHERE relation.id=NEW.relationship_id
    AND membership.organization_id=relation.organization_id
    AND membership.subject_id=NEW.recorded_by_subject_id
    AND receipt.created_by_subject_id=NEW.recorded_by_subject_id AND receipt.state='pending'
    AND bank.financial_account_id=relation.financial_account_id
    AND bank.amount_rial=obligation.amount_rial AND bank.currency='IRR'
    AND bank.source_type='synthetic_pb01' AND bank.record_state='active'
    AND bank_cycle.ownership_cycle_id=relation.ownership_cycle_id
    AND NOT EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` closeout
      WHERE closeout.ownership_cycle_id=relation.ownership_cycle_id)
    AND ((NEW.fact_kind='erroneous_original'
          AND bank.direction='inflow' AND bank.effect_type='posting'
          AND bank.reversal_of_bank_fact_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` prior
            WHERE prior.relationship_id=relation.id))
      OR (NEW.fact_kind='reversal'
          AND bank.direction='outflow' AND bank.effect_type='reversal'
          AND EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` original
            WHERE original.relationship_id=relation.id AND original.fact_kind='erroneous_original'
              AND original.bank_fact_id=bank.reversal_of_bank_fact_id)
          AND NOT EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` valid
            WHERE valid.relationship_id=relation.id AND valid.fact_kind='valid'))
      OR (NEW.fact_kind='valid'
          AND bank.direction='inflow' AND bank.effect_type='posting'
          AND bank.reversal_of_bank_fact_id IS NULL
          AND EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` reversal
            WHERE reversal.relationship_id=relation.id AND reversal.fact_kind='reversal')))
)
BEGIN SELECT RAISE(ABORT,'R1_G03_BANK_FACT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_link_insert_guard`
BEFORE INSERT ON `r1_g03_allocation_links`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g03_payer_relationships` relation
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `r1_g03_bank_fact_contexts` valid
    ON valid.relationship_id=relation.id AND valid.fact_kind='valid'
  JOIN `finance_allocations_v2` allocation ON allocation.id=NEW.allocation_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=relation.sale_obligation_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=allocation.bank_fact_id
  WHERE relation.id=NEW.relationship_id
    AND membership.organization_id=relation.organization_id
    AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id AND receipt.state='pending'
    AND valid.bank_fact_id=NEW.bank_fact_id AND NEW.bank_fact_id=allocation.bank_fact_id
    AND relation.sale_obligation_id=NEW.obligation_id AND NEW.obligation_id=allocation.obligation_id
    AND allocation.effect_type='apply' AND allocation.record_state='active'
    AND allocation.amount_rial=obligation.amount_rial
    AND bank_cycle.ownership_cycle_id=relation.ownership_cycle_id
    AND NOT EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` closeout
      WHERE closeout.ownership_cycle_id=relation.ownership_cycle_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_LINEAGE_INVALID'); END;

-- A G03 valid fact can never be allocated to another cycle even if a caller
-- bypasses the G03 API and writes directly to Finance Core.
CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_same_cycle_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` context
  WHERE context.bank_fact_id=NEW.bank_fact_id AND context.fact_kind='valid')
 AND NOT EXISTS (
  SELECT 1 FROM `r1_g03_bank_fact_contexts` context
  JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
  WHERE context.bank_fact_id=NEW.bank_fact_id AND context.fact_kind='valid'
    AND relation.sale_obligation_id=NEW.obligation_id
 )
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_relationships_immutable`
BEFORE UPDATE ON `r1_g03_payer_relationships`
BEGIN SELECT RAISE(ABORT,'R1_G03_RELATIONSHIP_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_relationships_no_delete`
BEFORE DELETE ON `r1_g03_payer_relationships`
BEGIN SELECT RAISE(ABORT,'R1_G03_RELATIONSHIP_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_bank_contexts_immutable`
BEFORE UPDATE ON `r1_g03_bank_fact_contexts`
BEGIN SELECT RAISE(ABORT,'R1_G03_BANK_CONTEXT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_bank_contexts_no_delete`
BEFORE DELETE ON `r1_g03_bank_fact_contexts`
BEGIN SELECT RAISE(ABORT,'R1_G03_BANK_CONTEXT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_links_immutable`
BEFORE UPDATE ON `r1_g03_allocation_links`
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_LINK_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_links_no_delete`
BEFORE DELETE ON `r1_g03_allocation_links`
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_LINK_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_audit_events_immutable`
BEFORE UPDATE ON `r1_g03_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G03_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g03_audit_events_no_delete`
BEFORE DELETE ON `r1_g03_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G03_AUDIT_IMMUTABLE'); END;
