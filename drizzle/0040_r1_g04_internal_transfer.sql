-- R1 G04: PB-01 <-> PB-02 internal bank-transfer pairing.
-- Additive and retry-safe. The generic Bank Fact and transfer-pair ledgers
-- remain owned by migration 0034; this slice adds organization/account scope,
-- one immutable transfer identity, append-only effect lineage and reconciliation.

INSERT OR IGNORE INTO `authorization_capabilities` (`id`,`description`,`sensitivity`) VALUES
  ('r1.g04.transfer.read','Read authorized internal bank transfers','financial'),
  ('r1.g04.transfer.create','Create an atomic internal bank transfer','financial'),
  ('r1.g04.transfer.correct','Correct an internal bank transfer through supersession','financial'),
  ('r1.g04.transfer.reverse','Reverse an internal bank transfer with immutable effects','financial'),
  ('r1.g04.transfer.reconcile','Reconcile an authorized internal bank transfer','financial');

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id,capability.id
FROM `authorization_roles` role
JOIN `authorization_capabilities` capability
  ON capability.id IN ('r1.g04.transfer.read','r1.g04.transfer.reconcile')
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id,capability.id
FROM `authorization_roles` role
JOIN `authorization_capabilities` capability
  ON capability.id IN ('r1.g04.transfer.read','r1.g04.transfer.create',
    'r1.g04.transfer.correct','r1.g04.transfer.reverse','r1.g04.transfer.reconcile')
WHERE role.id='ROLE-FINANCE' AND role.is_active=1;

CREATE TABLE IF NOT EXISTS `r1_g04_organization_accounts` (
  `organization_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `created_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`organization_id`,`financial_account_id`,`valid_from`),
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE INDEX IF NOT EXISTS `r1_g04_organization_accounts_lookup_idx`
ON `r1_g04_organization_accounts`
  (`organization_id`,`financial_account_id`,`valid_from`,`valid_to`,`revoked_at`);

CREATE TABLE IF NOT EXISTS `r1_g04_membership_account_scopes` (
  `membership_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `permission` text NOT NULL CHECK (`permission` IN ('read','debit','credit')),
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `granted_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`membership_id`,`financial_account_id`,`permission`,`valid_from`),
  FOREIGN KEY (`membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE INDEX IF NOT EXISTS `r1_g04_account_scopes_lookup_idx`
ON `r1_g04_membership_account_scopes`
  (`membership_id`,`financial_account_id`,`permission`,`valid_from`,`valid_to`,`revoked_at`);

CREATE TRIGGER IF NOT EXISTS `r1_g04_account_scopes_overlap_insert_guard`
BEFORE INSERT ON `r1_g04_membership_account_scopes`
WHEN EXISTS (
  SELECT 1 FROM `r1_g04_membership_account_scopes` existing
  WHERE existing.membership_id=NEW.membership_id
    AND existing.financial_account_id=NEW.financial_account_id
    AND existing.permission=NEW.permission
    AND min(COALESCE(existing.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.revoked_at,'9999-12-31T23:59:59.999Z'))>NEW.valid_from
    AND min(COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.revoked_at,'9999-12-31T23:59:59.999Z'))>existing.valid_from
)
BEGIN SELECT RAISE(ABORT,'R1_G04_ACCOUNT_SCOPE_OVERLAP'); END;

CREATE TABLE IF NOT EXISTS `r1_g04_command_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `command_type` text NOT NULL,
  `idempotency_key` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `state` text NOT NULL DEFAULT 'pending' CHECK (`state` IN ('pending','completed')),
  `target_kind` text,
  `target_id` text,
  `result_hash` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text,
  UNIQUE (`command_type`,`idempotency_key`)
);

CREATE TABLE IF NOT EXISTS `r1_g04_internal_transfers` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `source_account_id` text NOT NULL,
  `destination_account_id` text NOT NULL,
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `source_reference` text NOT NULL,
  `destination_reference` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`source_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`destination_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT,
  CHECK (`source_account_id`<>`destination_account_id`)
);

CREATE INDEX IF NOT EXISTS `r1_g04_transfers_organization_recorded_idx`
ON `r1_g04_internal_transfers` (`organization_id`,`recorded_at`,`id`);

CREATE TABLE IF NOT EXISTS `r1_g04_transfer_effects` (
  `id` text PRIMARY KEY NOT NULL,
  `transfer_id` text NOT NULL,
  `effect_kind` text NOT NULL CHECK (`effect_kind` IN ('original','correction','reversal')),
  `revision` integer NOT NULL CHECK (typeof(`revision`)='integer' AND `revision`>0),
  `pair_id` text NOT NULL UNIQUE,
  `source_bank_fact_id` text NOT NULL UNIQUE,
  `destination_bank_fact_id` text NOT NULL UNIQUE,
  `amount_rial` integer NOT NULL CHECK (typeof(`amount_rial`)='integer' AND `amount_rial`>0),
  `posting_at` text NOT NULL,
  `reason_code` text NOT NULL,
  `predecessor_effect_id` text,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_membership_id` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`transfer_id`) REFERENCES `r1_g04_internal_transfers`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`pair_id`) REFERENCES `finance_internal_transfer_pairs_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`destination_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`predecessor_effect_id`) REFERENCES `r1_g04_transfer_effects`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  UNIQUE (`transfer_id`,`revision`),
  CHECK (`source_bank_fact_id`<>`destination_bank_fact_id`),
  CHECK ((`effect_kind`='original' AND `revision`=1 AND `predecessor_effect_id` IS NULL)
    OR (`effect_kind` IN ('correction','reversal') AND `revision`>1 AND `predecessor_effect_id` IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS `r1_g04_effects_transfer_revision_idx`
ON `r1_g04_transfer_effects` (`transfer_id`,`revision`,`effect_kind`);

CREATE TRIGGER IF NOT EXISTS `r1_g04_effect_lineage_insert_guard`
BEFORE INSERT ON `r1_g04_transfer_effects`
BEGIN
  SELECT (CASE WHEN NEW.effect_kind='original' AND EXISTS (
    SELECT 1 FROM `r1_g04_transfer_effects` existing WHERE existing.transfer_id=NEW.transfer_id
  ) THEN RAISE(ABORT,'R1_G04_ORIGINAL_EFFECT_DUPLICATE') END);
  SELECT (CASE WHEN NEW.effect_kind IN ('correction','reversal') AND NOT EXISTS (
    SELECT 1 FROM `r1_g04_transfer_effects` predecessor
    WHERE predecessor.id=NEW.predecessor_effect_id
      AND predecessor.transfer_id=NEW.transfer_id
      AND NEW.revision=predecessor.revision+1
      AND NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
        WHERE successor.predecessor_effect_id=predecessor.id)
  ) THEN RAISE(ABORT,'R1_G04_EFFECT_LINEAGE_INVALID') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM `r1_g04_internal_transfers` transfer
    JOIN `finance_bank_facts_v2` source_fact ON source_fact.id=NEW.source_bank_fact_id
    JOIN `finance_bank_facts_v2` destination_fact ON destination_fact.id=NEW.destination_bank_fact_id
    WHERE transfer.id=NEW.transfer_id
      AND source_fact.amount_rial=NEW.amount_rial
      AND destination_fact.amount_rial=NEW.amount_rial
      AND source_fact.currency=transfer.currency
      AND destination_fact.currency=transfer.currency
      AND source_fact.posting_at=NEW.posting_at
      AND destination_fact.posting_at=NEW.posting_at
      AND source_fact.source_type='r1_g04_internal_transfer'
      AND destination_fact.source_type='r1_g04_internal_transfer'
      AND source_fact.privacy_class=destination_fact.privacy_class
      AND ((NEW.effect_kind IN ('original','correction')
        AND source_fact.financial_account_id=transfer.source_account_id
        AND source_fact.direction='outflow' AND source_fact.effect_type<>'reversal'
        AND destination_fact.financial_account_id=transfer.destination_account_id
        AND destination_fact.direction='inflow' AND destination_fact.effect_type<>'reversal')
      OR (NEW.effect_kind='reversal'
        AND source_fact.financial_account_id=transfer.source_account_id
        AND source_fact.direction='inflow' AND source_fact.effect_type='reversal'
        AND destination_fact.financial_account_id=transfer.destination_account_id
        AND destination_fact.direction='outflow' AND destination_fact.effect_type='reversal'))
  ) THEN RAISE(ABORT,'R1_G04_BANK_FACT_PAIR_INVALID') END);
  SELECT (CASE WHEN NEW.effect_kind='original' AND NOT EXISTS (
    SELECT 1 FROM `finance_internal_transfer_pairs_v2` pair
    WHERE pair.id=NEW.pair_id AND pair.pair_state='confirmed'
      AND pair.outflow_bank_fact_id=NEW.source_bank_fact_id
      AND pair.inflow_bank_fact_id=NEW.destination_bank_fact_id
      AND pair.supersedes_transfer_pair_id IS NULL
      AND pair.reversal_of_transfer_pair_id IS NULL
  ) THEN RAISE(ABORT,'R1_G04_TRANSFER_PAIR_INVALID') END);
  SELECT (CASE WHEN NEW.effect_kind='correction' AND NOT EXISTS (
    SELECT 1
    FROM `r1_g04_transfer_effects` predecessor
    JOIN `finance_internal_transfer_pairs_v2` pair ON pair.id=NEW.pair_id
    JOIN `finance_bank_facts_v2` source_fact ON source_fact.id=NEW.source_bank_fact_id
    JOIN `finance_bank_facts_v2` destination_fact ON destination_fact.id=NEW.destination_bank_fact_id
    WHERE predecessor.id=NEW.predecessor_effect_id
      AND pair.pair_state='confirmed'
      AND pair.outflow_bank_fact_id=NEW.source_bank_fact_id
      AND pair.inflow_bank_fact_id=NEW.destination_bank_fact_id
      AND pair.supersedes_transfer_pair_id=predecessor.pair_id
      AND source_fact.supersedes_bank_fact_id=predecessor.source_bank_fact_id
      AND destination_fact.supersedes_bank_fact_id=predecessor.destination_bank_fact_id
  ) THEN RAISE(ABORT,'R1_G04_CORRECTION_LINEAGE_INVALID') END);
  SELECT (CASE WHEN NEW.effect_kind='reversal' AND NOT EXISTS (
    SELECT 1
    FROM `r1_g04_transfer_effects` predecessor
    JOIN `finance_internal_transfer_pairs_v2` pair ON pair.id=NEW.pair_id
    JOIN `finance_bank_facts_v2` source_fact ON source_fact.id=NEW.source_bank_fact_id
    JOIN `finance_bank_facts_v2` destination_fact ON destination_fact.id=NEW.destination_bank_fact_id
    WHERE predecessor.id=NEW.predecessor_effect_id
      AND pair.pair_state='confirmed'
      AND pair.outflow_bank_fact_id=predecessor.source_bank_fact_id
      AND pair.inflow_bank_fact_id=predecessor.destination_bank_fact_id
      AND pair.reversal_of_transfer_pair_id=predecessor.pair_id
      AND source_fact.reversal_of_bank_fact_id=predecessor.source_bank_fact_id
      AND destination_fact.reversal_of_bank_fact_id=predecessor.destination_bank_fact_id
  ) THEN RAISE(ABORT,'R1_G04_REVERSAL_LINEAGE_INVALID') END);
END;

CREATE TABLE IF NOT EXISTS `r1_g04_reconciliations` (
  `id` text PRIMARY KEY NOT NULL,
  `transfer_id` text NOT NULL,
  `effect_id` text NOT NULL UNIQUE,
  `result_state` text NOT NULL CHECK (`result_state`='balanced'),
  `note` text,
  `snapshot_hash` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `reconciled_membership_id` text NOT NULL,
  `reconciled_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`transfer_id`) REFERENCES `r1_g04_internal_transfers`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`effect_id`) REFERENCES `r1_g04_transfer_effects`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reconciled_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g04_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `transfer_id` text NOT NULL,
  `effect_id` text,
  `command_receipt_id` text NOT NULL,
  `target_kind` text NOT NULL CHECK (`target_kind` IN ('transfer','effect','reconciliation')),
  `target_id` text NOT NULL,
  `action` text NOT NULL CHECK (`action` IN ('create','correct','reverse','reconcile')),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL,
  `before_hash` text,
  `after_hash` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`transfer_id`) REFERENCES `r1_g04_internal_transfers`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`effect_id`) REFERENCES `r1_g04_transfer_effects`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `r1_g04_audit_transfer_idx`
ON `r1_g04_audit_events` (`organization_id`,`transfer_id`,`recorded_at`);

CREATE TRIGGER IF NOT EXISTS `r1_g04_reconciliation_insert_guard`
BEFORE INSERT ON `r1_g04_reconciliations`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM `r1_g04_transfer_effects` effect
    JOIN `finance_internal_transfer_pairs_v2` pair ON pair.id=effect.pair_id
    JOIN `finance_bank_fact_effective_states_v2` source_fact ON source_fact.id=effect.source_bank_fact_id
    JOIN `finance_bank_fact_effective_states_v2` destination_fact ON destination_fact.id=effect.destination_bank_fact_id
    WHERE effect.id=NEW.effect_id AND effect.transfer_id=NEW.transfer_id
      AND effect.effect_kind IN ('original','correction')
      AND pair.pair_state='confirmed'
      AND source_fact.effective_state='active'
      AND destination_fact.effective_state='active'
      AND source_fact.amount_rial=destination_fact.amount_rial
      AND NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
        WHERE successor.predecessor_effect_id=effect.id)
      AND NOT EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
        WHERE allocation.bank_fact_id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id))
  ) THEN RAISE(ABORT,'R1_G04_RECONCILIATION_INTEGRITY_FAILURE') END);
END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_allocation_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (
  SELECT 1 FROM `r1_g04_transfer_effects` effect
  WHERE NEW.bank_fact_id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G04_INTERNAL_TRANSFER_ALLOCATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_organization_accounts_identity_immutable`
BEFORE UPDATE OF `organization_id`,`financial_account_id`,`valid_from`,`created_by_subject_id`,`reason`
ON `r1_g04_organization_accounts`
BEGIN SELECT RAISE(ABORT,'R1_G04_ORGANIZATION_ACCOUNT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_organization_accounts_no_delete`
BEFORE DELETE ON `r1_g04_organization_accounts`
BEGIN SELECT RAISE(ABORT,'R1_G04_ORGANIZATION_ACCOUNT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_account_scopes_identity_immutable`
BEFORE UPDATE OF `membership_id`,`financial_account_id`,`permission`,`valid_from`,`granted_by_subject_id`,`reason`
ON `r1_g04_membership_account_scopes`
BEGIN SELECT RAISE(ABORT,'R1_G04_ACCOUNT_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_account_scopes_no_delete`
BEFORE DELETE ON `r1_g04_membership_account_scopes`
BEGIN SELECT RAISE(ABORT,'R1_G04_ACCOUNT_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_command_receipts_identity_immutable`
BEFORE UPDATE OF `command_type`,`idempotency_key`,`request_fingerprint`,`created_by_subject_id`,`created_at`
ON `r1_g04_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1_G04_COMMAND_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_command_receipts_no_delete`
BEFORE DELETE ON `r1_g04_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1_G04_COMMAND_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_transfers_immutable`
BEFORE UPDATE ON `r1_g04_internal_transfers`
BEGIN SELECT RAISE(ABORT,'R1_G04_TRANSFER_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_transfers_no_delete`
BEFORE DELETE ON `r1_g04_internal_transfers`
BEGIN SELECT RAISE(ABORT,'R1_G04_TRANSFER_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_effects_immutable`
BEFORE UPDATE ON `r1_g04_transfer_effects`
BEGIN SELECT RAISE(ABORT,'R1_G04_EFFECT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_effects_no_delete`
BEFORE DELETE ON `r1_g04_transfer_effects`
BEGIN SELECT RAISE(ABORT,'R1_G04_EFFECT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_reconciliations_immutable`
BEFORE UPDATE ON `r1_g04_reconciliations`
BEGIN SELECT RAISE(ABORT,'R1_G04_RECONCILIATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_reconciliations_no_delete`
BEFORE DELETE ON `r1_g04_reconciliations`
BEGIN SELECT RAISE(ABORT,'R1_G04_RECONCILIATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_audit_immutable`
BEFORE UPDATE ON `r1_g04_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G04_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g04_audit_no_delete`
BEFORE DELETE ON `r1_g04_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G04_AUDIT_IMMUTABLE'); END;

CREATE VIEW IF NOT EXISTS `r1_g04_transfer_effect_states_v1` AS
SELECT effect.id AS effect_id,effect.transfer_id,effect.effect_kind,effect.revision,
  effect.pair_id,effect.source_bank_fact_id,effect.destination_bank_fact_id,
  effect.amount_rial,effect.posting_at,effect.reason_code,effect.predecessor_effect_id,
  effect.created_by_subject_id,effect.recorded_at,
  source_fact.financial_account_id AS source_account_id,
  destination_fact.financial_account_id AS destination_account_id,
  CASE WHEN effect.effect_kind='reversal' THEN effect.amount_rial ELSE -effect.amount_rial END
    AS source_account_effect_rial,
  CASE WHEN effect.effect_kind='reversal' THEN -effect.amount_rial ELSE effect.amount_rial END
    AS destination_account_effect_rial,
  0 AS vehicle_cost_effect_rial,0 AS revenue_effect_rial,0 AS profit_loss_effect_rial,
  CASE
    WHEN EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
      WHERE successor.predecessor_effect_id=effect.id AND successor.effect_kind='reversal') THEN 'reversed'
    WHEN EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
      WHERE successor.predecessor_effect_id=effect.id AND successor.effect_kind='correction') THEN 'superseded'
    WHEN effect.effect_kind='reversal' THEN 'lineage_reversal'
    WHEN source_fact.effective_state<>'active' OR destination_fact.effective_state<>'active'
      OR pair.effective_state<>'confirmed'
      OR EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
        WHERE allocation.bank_fact_id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id))
      THEN 'integrity_failure'
    ELSE 'active'
  END AS effective_state,
  CASE WHEN EXISTS (SELECT 1 FROM `r1_g04_reconciliations` reconciliation
    WHERE reconciliation.effect_id=effect.id) THEN 1 ELSE 0 END AS is_reconciled
FROM `r1_g04_transfer_effects` effect
JOIN `finance_bank_fact_effective_states_v2` source_fact ON source_fact.id=effect.source_bank_fact_id
JOIN `finance_bank_fact_effective_states_v2` destination_fact ON destination_fact.id=effect.destination_bank_fact_id
JOIN `finance_internal_transfer_pair_effective_states_v2` pair ON pair.id=effect.pair_id;

CREATE VIEW IF NOT EXISTS `r1_g04_current_transfers_v1` AS
SELECT transfer.id AS transfer_id,transfer.organization_id,transfer.source_account_id,
  transfer.destination_account_id,transfer.currency,transfer.source_reference,
  transfer.destination_reference,transfer.created_by_subject_id,transfer.recorded_at,
  effect.effect_id,effect.effect_kind,effect.revision,effect.pair_id,
  effect.source_bank_fact_id,effect.destination_bank_fact_id,effect.amount_rial,
  effect.posting_at,effect.reason_code,effect.source_account_effect_rial,
  effect.destination_account_effect_rial,effect.vehicle_cost_effect_rial,
  effect.revenue_effect_rial,effect.profit_loss_effect_rial,effect.effective_state,
  effect.is_reconciled,
  CASE
    WHEN effect.effect_kind='reversal' THEN 'reversed'
    WHEN effect.effective_state<>'active' THEN 'integrity_failure'
    WHEN effect.is_reconciled=1 THEN 'reconciled'
    ELSE 'pending_reconciliation'
  END AS transfer_state
FROM `r1_g04_internal_transfers` transfer
JOIN `r1_g04_transfer_effect_states_v1` effect ON effect.transfer_id=transfer.id
WHERE NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
  WHERE successor.predecessor_effect_id=effect.effect_id);

CREATE VIEW IF NOT EXISTS `r1_g04_integrity_violations_v1` AS
SELECT 'orphan_transfer' AS violation_kind,transfer.id AS target_id
FROM `r1_g04_internal_transfers` transfer
WHERE NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` effect WHERE effect.transfer_id=transfer.id)
UNION ALL
SELECT 'orphan_bank_fact' AS violation_kind,fact.id AS target_id
FROM `finance_bank_facts_v2` fact
WHERE fact.source_type='r1_g04_internal_transfer'
  AND NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` effect
    WHERE fact.id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id))
UNION ALL
SELECT 'current_effect_invalid' AS violation_kind,current.transfer_id AS target_id
FROM `r1_g04_current_transfers_v1` current
WHERE current.transfer_state='integrity_failure';
