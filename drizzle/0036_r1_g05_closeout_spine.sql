-- R1 G05 corrected local candidate: connected closeout spine.
-- Additive and retry-safe. Migration 0035 belongs to the excluded frozen
-- PB-02 donor and is deliberately not part of this candidate.

-- Compatible R1 extension of the canonical 0033 authorization foundation.
-- Membership, role assignment, canonical capability grants and object scope
-- remain separate facts so a role label alone can never authorize an object.
CREATE TABLE IF NOT EXISTS `r1_g05_organization_memberships` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `subject_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `disabled_at` text,
  `revoked_at` text,
  `assigned_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`disabled_at` IS NULL OR `disabled_at`>=`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE INDEX IF NOT EXISTS `r1_g05_memberships_subject_time_idx`
ON `r1_g05_organization_memberships`
  (`subject_id`,`organization_id`,`valid_from`,`valid_to`,`disabled_at`,`revoked_at`);

CREATE TRIGGER IF NOT EXISTS `r1_g05_memberships_overlap_insert_guard`
BEFORE INSERT ON `r1_g05_organization_memberships`
WHEN EXISTS (
  SELECT 1 FROM `r1_g05_organization_memberships` existing
  WHERE existing.subject_id=NEW.subject_id
    AND existing.organization_id=NEW.organization_id
    AND min(COALESCE(existing.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.disabled_at,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.revoked_at,'9999-12-31T23:59:59.999Z'))>NEW.valid_from
    AND min(COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.disabled_at,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.revoked_at,'9999-12-31T23:59:59.999Z'))>existing.valid_from
)
BEGIN SELECT RAISE(ABORT,'R1 G05 subject may have only one effective membership'); END;

CREATE TABLE IF NOT EXISTS `r1_g05_membership_role_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `membership_id` text NOT NULL,
  `role_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `assigned_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`membership_id`) REFERENCES `r1_g05_organization_memberships` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`role_id`) REFERENCES `authorization_roles` (`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE INDEX IF NOT EXISTS `r1_g05_role_assignments_membership_time_idx`
ON `r1_g05_membership_role_assignments` (`membership_id`,`valid_from`,`valid_to`,`revoked_at`);

CREATE TRIGGER IF NOT EXISTS `r1_g05_role_assignments_overlap_insert_guard`
BEFORE INSERT ON `r1_g05_membership_role_assignments`
WHEN EXISTS (
  SELECT 1 FROM `r1_g05_membership_role_assignments` existing
  WHERE existing.membership_id=NEW.membership_id
    AND min(COALESCE(existing.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.revoked_at,'9999-12-31T23:59:59.999Z'))>NEW.valid_from
    AND min(COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.revoked_at,'9999-12-31T23:59:59.999Z'))>existing.valid_from
)
BEGIN SELECT RAISE(ABORT,'R1 G05 membership may have only one effective role'); END;

CREATE TABLE IF NOT EXISTS `r1_g05_membership_object_scopes` (
  `id` text PRIMARY KEY NOT NULL,
  `membership_id` text NOT NULL,
  `scope_kind` text NOT NULL CHECK (`scope_kind` IN ('organization','vehicle','ownership_cycle','event','attachment')),
  `object_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `granted_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`membership_id`) REFERENCES `r1_g05_organization_memberships` (`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`),
  UNIQUE (`membership_id`,`scope_kind`,`object_id`,`valid_from`)
);

CREATE INDEX IF NOT EXISTS `r1_g05_object_scopes_lookup_idx`
ON `r1_g05_membership_object_scopes`
  (`membership_id`,`scope_kind`,`object_id`,`valid_from`,`valid_to`,`revoked_at`);

CREATE TABLE IF NOT EXISTS `r1_g05_command_receipts` (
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

-- The original Event acceptance envelope is immutable and separate from
-- revision attribution. Recorder, performer, business date and initial
-- recorded time therefore survive later correction by another Subject.
CREATE TABLE IF NOT EXISTS `r1_g05_event_envelopes` (
  `event_id` text PRIMARY KEY NOT NULL,
  `business_occurred_on` text NOT NULL,
  `recorded_at` text NOT NULL,
  `recorder_subject_id` text NOT NULL,
  `performer_subject_id` text NOT NULL,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recorder_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`performer_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (date(`business_occurred_on`)=`business_occurred_on`)
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_revisions` (
  `id` text PRIMARY KEY NOT NULL,
  `event_id` text NOT NULL,
  `revision` integer NOT NULL CHECK (`revision`>0 AND typeof(`revision`)='integer'),
  `event_type` text NOT NULL,
  `attachment_authorization_class` text NOT NULL
    CHECK (`attachment_authorization_class` IN ('operational','financial')),
  `title` text NOT NULL,
  `description` text NOT NULL DEFAULT '',
  `status` text NOT NULL,
  `correction_reason` text,
  `correction_of_revision` integer,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (`event_id`,`revision`),
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`,`correction_of_revision`)
    REFERENCES `r1_g05_event_revisions`(`event_id`,`revision`) ON DELETE RESTRICT,
  CHECK ((`revision`=1 AND `correction_of_revision` IS NULL) OR
         (`revision`>1 AND `correction_of_revision`=`revision`-1))
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_projection_heads` (
  `event_id` text NOT NULL,
  `projection_kind` text NOT NULL CHECK (`projection_kind` IN ('vehicle_dossier','ownership_cycle','yearbook')),
  `source_revision` integer NOT NULL CHECK (`source_revision`>0),
  `payload_hash` text NOT NULL,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`event_id`,`projection_kind`),
  FOREIGN KEY (`event_id`,`source_revision`)
    REFERENCES `r1_g05_event_revisions`(`event_id`,`revision`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_task_links` (
  `event_id` text PRIMARY KEY NOT NULL,
  `task_id` integer NOT NULL UNIQUE,
  `assignee_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`assignee_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

-- D1 owns the durable intent before any R2 side effect. A deterministic object
-- can therefore always be reconciled to a pending or available D1 command.
CREATE TABLE IF NOT EXISTS `r1_g05_attachment_intents` (
  `attachment_id` text PRIMARY KEY NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `stable_source_key` text NOT NULL UNIQUE,
  `expected_content_sha256` text NOT NULL,
  `expected_size_bytes` integer NOT NULL CHECK (`expected_size_bytes`>0),
  `object_key` text NOT NULL UNIQUE,
  `file_name` text NOT NULL,
  `content_type` text NOT NULL,
  `source_kind` text NOT NULL CHECK (`source_kind`='canonical_event'),
  `source_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `authorization_class` text NOT NULL CHECK (`authorization_class` IN ('operational','financial')),
  `state` text NOT NULL DEFAULT 'pending_r2' CHECK (`state` IN ('pending_r2','available')),
  `r2_version` text,
  `r2_etag` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `available_at` text,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  CHECK (length(`expected_content_sha256`)=64 AND `expected_content_sha256` NOT GLOB '*[^0-9a-f]*'),
  CHECK ((`state`='pending_r2' AND `r2_version` IS NULL AND `r2_etag` IS NULL AND `available_at` IS NULL)
      OR (`state`='available' AND `r2_version` IS NOT NULL AND `r2_etag` IS NOT NULL AND `available_at` IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS `r1_g05_attachment_intents_reconcile_idx`
ON `r1_g05_attachment_intents` (`state`,`ownership_cycle_id`,`created_at`);

CREATE TABLE IF NOT EXISTS `r1_g05_attachment_integrity` (
  `attachment_id` text PRIMARY KEY NOT NULL,
  `stable_source_key` text NOT NULL UNIQUE,
  `content_sha256` text NOT NULL,
  `object_key` text NOT NULL UNIQUE,
  `r2_version` text NOT NULL,
  `r2_etag` text NOT NULL,
  `source_kind` text NOT NULL CHECK (`source_kind`='canonical_event'),
  `source_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `authorization_class` text NOT NULL CHECK (`authorization_class` IN ('operational','financial')),
  `availability_state` text NOT NULL DEFAULT 'available' CHECK (`availability_state`='available'),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  CHECK (length(`content_sha256`)=64 AND `content_sha256` NOT GLOB '*[^0-9a-f]*')
);

CREATE INDEX IF NOT EXISTS `r1_g05_attachment_integrity_source_idx`
ON `r1_g05_attachment_integrity` (`source_id`,`authorization_class`,`availability_state`);

CREATE TABLE IF NOT EXISTS `r1_g05_finance_event_links` (
  `obligation_id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `event_id` text NOT NULL,
  `evidence_attachment_id` text,
  `inventory_movement_id` integer,
  `economic_role` text NOT NULL CHECK (`economic_role` IN ('acquisition_cost','direct_installed_part_cost','sale_revenue')),
  `economic_source_identity` text NOT NULL,
  `materiality` text NOT NULL DEFAULT 'material' CHECK (`materiality`='material'),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`evidence_attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`inventory_movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  CHECK ((`economic_role`='direct_installed_part_cost')=(`evidence_attachment_id` IS NOT NULL)),
  CHECK ((`economic_role`='direct_installed_part_cost')=(`inventory_movement_id` IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS `r1_g05_finance_event_links_cycle_idx`
ON `r1_g05_finance_event_links` (`ownership_cycle_id`,`economic_role`,`obligation_id`);

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g05_finance_event_links_source_unique`
ON `r1_g05_finance_event_links` (`economic_source_identity`);

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g05_direct_inventory_source_unique`
ON `r1_g05_finance_event_links` (`inventory_movement_id`)
WHERE `economic_role`='direct_installed_part_cost';

-- The frozen G05 slice has one synthetic acquisition and one synthetic sale
-- economic source per ownership cycle. This cannot be bypassed with a second
-- Event, sourceReference or transport idempotency key.
CREATE UNIQUE INDEX IF NOT EXISTS `r1_g05_cycle_acquisition_sale_source_unique`
ON `r1_g05_finance_event_links` (`ownership_cycle_id`,`economic_role`)
WHERE `economic_role` IN ('acquisition_cost','sale_revenue');

CREATE TABLE IF NOT EXISTS `r1_g05_closeout_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `idempotency_key` text NOT NULL UNIQUE,
  `request_fingerprint` text NOT NULL,
  `financial_snapshot_hash` text NOT NULL,
  `effective_sale_revenue_rial` integer NOT NULL,
  `acquisition_cost_rial` integer NOT NULL,
  `direct_cost_rial` integer NOT NULL,
  `vehicle_profit_rial` integer NOT NULL,
  `party_balance_residual_rial` integer NOT NULL,
  `inventory_effect_count` integer NOT NULL,
  `closed_on` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  CHECK (typeof(`effective_sale_revenue_rial`)='integer' AND `effective_sale_revenue_rial`>=0),
  CHECK (typeof(`acquisition_cost_rial`)='integer' AND `acquisition_cost_rial`>=0),
  CHECK (typeof(`direct_cost_rial`)='integer' AND `direct_cost_rial`>=0),
  CHECK (typeof(`vehicle_profit_rial`)='integer'),
  CHECK (typeof(`party_balance_residual_rial`)='integer' AND `party_balance_residual_rial`>=0),
  CHECK (typeof(`inventory_effect_count`)='integer' AND `inventory_effect_count`>=0)
);

CREATE VIEW IF NOT EXISTS `r1_g05_event_current_v1` AS
SELECT r.*
FROM `r1_g05_event_revisions` r
WHERE r.revision=(
  SELECT MAX(current_revision.revision)
  FROM `r1_g05_event_revisions` current_revision
  WHERE current_revision.event_id=r.event_id
);

CREATE VIEW IF NOT EXISTS `r1_g05_attachment_reconciliation_v1` AS
SELECT
  intent.attachment_id,
  intent.command_receipt_id,
  intent.object_key,
  intent.expected_content_sha256,
  intent.expected_size_bytes,
  intent.ownership_cycle_id,
  intent.state,
  CASE WHEN intent.state='pending_r2' THEN 'RETRY_WRITE_VERIFY_FINALIZE' ELSE 'VERIFY_ON_READ' END AS recovery_action
FROM `r1_g05_attachment_intents` intent;

-- Party balance is derived from the canonical effective obligation/allocation
-- views. It is not an editable balance table.
CREATE VIEW IF NOT EXISTS `r1_g05_party_balance_v1` AS
SELECT
  link.ownership_cycle_id,
  party.party_id,
  SUM(CASE WHEN obligation.direction='receivable'
    THEN obligation.outstanding_amount_rial ELSE -obligation.outstanding_amount_rial END) AS party_balance_rial,
  SUM(CASE WHEN obligation.direction='receivable'
    THEN obligation.effective_amount_rial ELSE 0 END) AS receivable_rial,
  SUM(CASE WHEN obligation.direction='payable'
    THEN obligation.effective_amount_rial ELSE 0 END) AS payable_rial,
  SUM(obligation.allocated_amount_rial) AS settled_rial
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `finance_obligation_parties_v2` party
  ON party.obligation_id=link.obligation_id
GROUP BY link.ownership_cycle_id,party.party_id;

-- Inventory effect is linked to the same direct-cost obligation and canonical
-- inventory movement; the cost is not copied into a second inventory ledger.
CREATE VIEW IF NOT EXISTS `r1_g05_inventory_effect_v1` AS
SELECT
  link.vehicle_id,
  link.ownership_cycle_id,
  link.event_id,
  link.obligation_id,
  movement.id AS inventory_movement_id,
  movement.item_id,
  item.name AS item_name,
  movement.movement_type,
  movement.quantity,
  -abs(movement.quantity) AS quantity_effect,
  obligation.effective_amount_rial AS direct_cost_rial
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `inventory_movements` movement ON movement.id=link.inventory_movement_id
JOIN `inventory_movement_cycles` movement_cycle
  ON movement_cycle.movement_id=movement.id
 AND movement_cycle.ownership_cycle_id=link.ownership_cycle_id
JOIN `inventory_items` item ON item.id=movement.item_id
WHERE link.economic_role='direct_installed_part_cost';

CREATE VIEW IF NOT EXISTS `r1_g05_financial_evidence_trace_v1` AS
SELECT
  link.vehicle_id,
  link.ownership_cycle_id,
  link.event_id,
  link.obligation_id,
  link.evidence_attachment_id,
  attachment.content_sha256 AS evidence_content_sha256,
  link.economic_role,
  link.economic_source_identity,
  obligation.direction,
  obligation.effective_amount_rial,
  obligation.allocated_amount_rial,
  obligation.outstanding_amount_rial,
  obligation.effective_state AS settlement_state,
  party.party_id,
  party.party_role AS canonical_party_role,
  CASE link.economic_role
    WHEN 'acquisition_cost' THEN 'seller'
    WHEN 'direct_installed_part_cost' THEN 'parts_provider'
    WHEN 'sale_revenue' THEN 'buyer'
  END AS contextual_party_role,
  balance.party_balance_rial,
  inventory.inventory_movement_id,
  inventory.item_id AS inventory_item_id,
  inventory.item_name AS inventory_item_name,
  inventory.movement_type AS inventory_movement_type,
  inventory.quantity_effect AS inventory_quantity_effect,
  allocation.id AS allocation_id,
  allocation.bank_fact_id,
  allocation.allocation_effect_rial,
  residual.gross_amount_rial AS bank_fact_amount_rial,
  residual.unallocated_amount_rial AS bank_fact_residual_rial,
  residual.reconciliation_state AS bank_reconciliation_state
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `finance_obligation_parties_v2` party ON party.obligation_id=link.obligation_id
JOIN `r1_g05_party_balance_v1` balance
  ON balance.ownership_cycle_id=link.ownership_cycle_id AND balance.party_id=party.party_id
LEFT JOIN `r1_g05_inventory_effect_v1` inventory ON inventory.obligation_id=link.obligation_id
LEFT JOIN `finance_effective_allocations_v2` allocation
  ON allocation.obligation_id=link.obligation_id
LEFT JOIN `finance_bank_fact_residuals_v2` residual
  ON residual.bank_fact_id=allocation.bank_fact_id
LEFT JOIN `r1_g05_attachment_integrity` attachment
  ON attachment.attachment_id=link.evidence_attachment_id
 AND attachment.availability_state='available';

CREATE VIEW IF NOT EXISTS `r1_g05_cycle_financial_spine_v1` AS
SELECT
  cycle.id AS ownership_cycle_id,
  cycle.vehicle_id,
  COALESCE(SUM(CASE WHEN link.economic_role='sale_revenue'
    THEN obligation.effective_amount_rial ELSE 0 END),0) AS effective_sale_revenue_rial,
  COALESCE(SUM(CASE WHEN link.economic_role='acquisition_cost'
    THEN obligation.effective_amount_rial ELSE 0 END),0) AS acquisition_cost_rial,
  COALESCE(SUM(CASE WHEN link.economic_role='direct_installed_part_cost'
    THEN obligation.effective_amount_rial ELSE 0 END),0) AS direct_cost_rial,
  COALESCE(SUM(CASE WHEN link.economic_role='sale_revenue'
    THEN obligation.effective_amount_rial ELSE -obligation.effective_amount_rial END),0) AS vehicle_profit_rial,
  COALESCE(SUM(CASE WHEN obligation.effective_state<>'settled' OR obligation.outstanding_amount_rial<>0
    THEN 1 ELSE 0 END),0) AS unresolved_material_count,
  COALESCE(SUM(CASE WHEN link.economic_role='direct_installed_part_cost'
    AND (link.evidence_attachment_id IS NULL OR attachment.content_sha256 IS NULL)
    THEN 1 ELSE 0 END),0) AS evidence_gap_count,
  COALESCE(SUM(CASE WHEN link.economic_role='direct_installed_part_cost'
    AND (link.inventory_movement_id IS NULL OR inventory.inventory_movement_id IS NULL)
    THEN 1 ELSE 0 END),0) AS inventory_effect_gap_count,
  COALESCE((SELECT COUNT(*) FROM `r1_g05_inventory_effect_v1` inventory_count
    WHERE inventory_count.ownership_cycle_id=cycle.id),0) AS inventory_effect_count,
  COALESCE((SELECT SUM(abs(balance.party_balance_rial)) FROM `r1_g05_party_balance_v1` balance
    WHERE balance.ownership_cycle_id=cycle.id),0) AS party_balance_residual_rial,
  COALESCE((SELECT COUNT(*) FROM `r1_g05_attachment_intents` pending
    WHERE pending.ownership_cycle_id=cycle.id AND pending.state='pending_r2'),0) AS pending_attachment_count,
  COALESCE((SELECT COUNT(*)
    FROM `finance_obligation_cycles_v2` cycle_link
    JOIN `finance_obligation_effective_states_v2` untraced
      ON untraced.id=cycle_link.obligation_id AND untraced.lineage_state='active'
    WHERE cycle_link.ownership_cycle_id=cycle.id
      AND NOT EXISTS (
        SELECT 1 FROM `r1_g05_finance_event_links` event_link
        WHERE event_link.obligation_id=cycle_link.obligation_id
      )),0) AS untraced_finance_count,
  COALESCE((SELECT SUM(residual.unallocated_amount_rial)
    FROM `finance_bank_fact_residuals_v2` residual
    WHERE EXISTS (
      SELECT 1
      FROM `finance_effective_allocations_v2` allocation
      JOIN `r1_g05_finance_event_links` event_link
        ON event_link.obligation_id=allocation.obligation_id
      WHERE allocation.bank_fact_id=residual.bank_fact_id
        AND event_link.ownership_cycle_id=cycle.id
    )),0) AS bank_fact_residual_rial,
  CASE WHEN
    COALESCE(SUM(CASE WHEN obligation.effective_state<>'settled' OR obligation.outstanding_amount_rial<>0
      THEN 1 ELSE 0 END),0)=0
    AND COALESCE(SUM(CASE WHEN link.economic_role='direct_installed_part_cost'
      AND (link.evidence_attachment_id IS NULL OR attachment.content_sha256 IS NULL)
      THEN 1 ELSE 0 END),0)=0
    AND COALESCE(SUM(CASE WHEN link.economic_role='direct_installed_part_cost'
      AND (link.inventory_movement_id IS NULL OR inventory.inventory_movement_id IS NULL)
      THEN 1 ELSE 0 END),0)=0
    AND COALESCE((SELECT COUNT(*) FROM `r1_g05_attachment_intents` pending
      WHERE pending.ownership_cycle_id=cycle.id AND pending.state='pending_r2'),0)=0
    AND COALESCE((SELECT SUM(abs(balance.party_balance_rial)) FROM `r1_g05_party_balance_v1` balance
      WHERE balance.ownership_cycle_id=cycle.id),0)=0
    AND COALESCE((SELECT COUNT(*)
      FROM `finance_obligation_cycles_v2` cycle_link
      JOIN `finance_obligation_effective_states_v2` untraced
        ON untraced.id=cycle_link.obligation_id AND untraced.lineage_state='active'
      WHERE cycle_link.ownership_cycle_id=cycle.id
        AND NOT EXISTS (
          SELECT 1 FROM `r1_g05_finance_event_links` event_link
          WHERE event_link.obligation_id=cycle_link.obligation_id
        )),0)=0
    AND COALESCE((SELECT SUM(residual.unallocated_amount_rial)
      FROM `finance_bank_fact_residuals_v2` residual
      WHERE EXISTS (
        SELECT 1
        FROM `finance_effective_allocations_v2` allocation
        JOIN `r1_g05_finance_event_links` event_link
          ON event_link.obligation_id=allocation.obligation_id
        WHERE allocation.bank_fact_id=residual.bank_fact_id
          AND event_link.ownership_cycle_id=cycle.id
      )),0)=0
    AND COALESCE(SUM(CASE WHEN link.economic_role='acquisition_cost' THEN 1 ELSE 0 END),0)>0
    AND COALESCE(SUM(CASE WHEN link.economic_role='direct_installed_part_cost' THEN 1 ELSE 0 END),0)>0
    AND COALESCE(SUM(CASE WHEN link.economic_role='sale_revenue' THEN 1 ELSE 0 END),0)>0
    AND COALESCE((SELECT COUNT(*) FROM `r1_g05_inventory_effect_v1` inventory_count
      WHERE inventory_count.ownership_cycle_id=cycle.id),0)>0
    THEN 'COMPLETE' ELSE 'BLOCKED' END AS completeness_state
FROM `vehicle_ownership_cycles` cycle
LEFT JOIN `r1_g05_finance_event_links` link ON link.ownership_cycle_id=cycle.id
LEFT JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
LEFT JOIN `r1_g05_attachment_integrity` attachment
  ON attachment.attachment_id=link.evidence_attachment_id AND attachment.availability_state='available'
LEFT JOIN `r1_g05_inventory_effect_v1` inventory ON inventory.obligation_id=link.obligation_id
GROUP BY cycle.id;

-- Close eligibility is asserted again at the receipt INSERT inside D1's batch.
-- This closes the pre-read/write race and also binds stored totals to current
-- canonical facts at the atomic write boundary.
CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_current_state_insert_guard`
BEFORE INSERT ON `r1_g05_closeout_receipts`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g05_cycle_financial_spine_v1` spine
  WHERE spine.ownership_cycle_id=NEW.ownership_cycle_id
    AND spine.completeness_state='COMPLETE'
    AND spine.unresolved_material_count=0
    AND spine.evidence_gap_count=0
    AND spine.inventory_effect_gap_count=0
    AND spine.untraced_finance_count=0
    AND spine.bank_fact_residual_rial=0
    AND spine.party_balance_residual_rial=0
    AND spine.pending_attachment_count=0
    AND spine.effective_sale_revenue_rial=NEW.effective_sale_revenue_rial
    AND spine.acquisition_cost_rial=NEW.acquisition_cost_rial
    AND spine.direct_cost_rial=NEW.direct_cost_rial
    AND spine.vehicle_profit_rial=NEW.vehicle_profit_rial
    AND spine.party_balance_residual_rial=NEW.party_balance_residual_rial
    AND spine.inventory_effect_count=NEW.inventory_effect_count
)
BEGIN SELECT RAISE(ABORT,'R1_G05_CLOSEOUT_BLOCKED_CURRENT_STATE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_cycle_insert_guard`
BEFORE INSERT ON `r1_g05_closeout_receipts`
WHEN NOT EXISTS (
  SELECT 1 FROM `vehicle_ownership_cycles` cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.closed_on IS NULL
    AND date(NEW.closed_on)>=date(cycle.opened_on)
)
BEGIN SELECT RAISE(ABORT,'R1_G05_CLOSEOUT_CYCLE_STATE_INVALID'); END;

-- Ordinary writes that would rewrite a financially closed cycle are rejected.
-- A later separately-authorized adjustment model must be append-only.
CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_obligation_cycle_insert_guard`
BEFORE INSERT ON `finance_obligation_cycles_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_finance_link_insert_guard`
BEFORE INSERT ON `r1_g05_finance_event_links`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_allocation_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (
  SELECT 1 FROM `r1_g05_finance_event_links` link
  JOIN `r1_g05_closeout_receipts` receipt
    ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.obligation_id=NEW.obligation_id
)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_domain_cycle_insert_guard`
BEFORE INSERT ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_event_revision_insert_guard`
BEFORE INSERT ON `r1_g05_event_revisions`
WHEN NEW.revision>1 AND EXISTS (
  SELECT 1 FROM `domain_record_cycles` event_cycle
  JOIN `r1_g05_closeout_receipts` receipt
    ON receipt.ownership_cycle_id=event_cycle.ownership_cycle_id
  WHERE event_cycle.domain_record_id=NEW.event_id
)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_attachment_intent_insert_guard`
BEFORE INSERT ON `r1_g05_attachment_intents`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_inventory_cycle_insert_guard`
BEFORE INSERT ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_memberships_identity_immutable`
BEFORE UPDATE OF `organization_id`,`subject_id`,`valid_from`,`valid_to`,`assigned_by_subject_id`,`reason`
ON `r1_g05_organization_memberships`
BEGIN SELECT RAISE(ABORT,'R1 G05 membership identity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_memberships_no_delete`
BEFORE DELETE ON `r1_g05_organization_memberships`
BEGIN SELECT RAISE(ABORT,'R1 G05 membership history cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_role_assignments_identity_immutable`
BEFORE UPDATE OF `membership_id`,`role_id`,`valid_from`,`valid_to`,`assigned_by_subject_id`,`reason`
ON `r1_g05_membership_role_assignments`
BEGIN SELECT RAISE(ABORT,'R1 G05 role assignment identity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_role_assignments_no_delete`
BEFORE DELETE ON `r1_g05_membership_role_assignments`
BEGIN SELECT RAISE(ABORT,'R1 G05 role assignment history cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_object_scopes_identity_immutable`
BEFORE UPDATE OF `membership_id`,`scope_kind`,`object_id`,`valid_from`,`valid_to`,`granted_by_subject_id`,`reason`
ON `r1_g05_membership_object_scopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 object scope identity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_object_scopes_no_delete`
BEFORE DELETE ON `r1_g05_membership_object_scopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 object scope history cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_command_receipts_transition_guard`
BEFORE UPDATE ON `r1_g05_command_receipts`
WHEN NOT (OLD.state='pending' AND NEW.state='completed'
  AND OLD.id=NEW.id AND OLD.command_type=NEW.command_type
  AND OLD.idempotency_key=NEW.idempotency_key
  AND OLD.request_fingerprint=NEW.request_fingerprint
  AND OLD.created_by_subject_id=NEW.created_by_subject_id)
BEGIN SELECT RAISE(ABORT,'R1 G05 command receipt transition invalid'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_command_receipts_no_delete`
BEFORE DELETE ON `r1_g05_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1 G05 command receipt cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_revisions_immutable`
BEFORE UPDATE ON `r1_g05_event_revisions`
BEGIN SELECT RAISE(ABORT,'R1 G05 event revision is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_event_revisions_no_delete`
BEFORE DELETE ON `r1_g05_event_revisions`
BEGIN SELECT RAISE(ABORT,'R1 G05 event revision cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_envelope_insert_guard`
BEFORE INSERT ON `r1_g05_event_envelopes`
WHEN NOT EXISTS (
  SELECT 1 FROM `domain_records` record
  WHERE record.id=NEW.event_id
    AND record.domain_type='r1_g05_closeout_event'
    AND record.occurred_on=NEW.business_occurred_on
)
BEGIN SELECT RAISE(ABORT,'R1 G05 event envelope must match canonical Event business date'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_event_envelopes_immutable`
BEFORE UPDATE ON `r1_g05_event_envelopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 event envelope is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_event_envelopes_no_delete`
BEFORE DELETE ON `r1_g05_event_envelopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 event envelope cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_business_date_immutable`
BEFORE UPDATE OF `occurred_on` ON `domain_records`
WHEN NEW.occurred_on<>OLD.occurred_on AND EXISTS (
  SELECT 1 FROM `r1_g05_event_envelopes` envelope WHERE envelope.event_id=OLD.id
)
BEGIN SELECT RAISE(ABORT,'R1 G05 Event business date is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_initial_revision_envelope_guard`
BEFORE INSERT ON `r1_g05_event_revisions`
WHEN NEW.revision=1 AND NOT EXISTS (
  SELECT 1 FROM `r1_g05_event_envelopes` envelope
  WHERE envelope.event_id=NEW.event_id
    AND envelope.recorder_subject_id=NEW.created_by_subject_id
)
BEGIN SELECT RAISE(ABORT,'R1 G05 initial revision requires its immutable recorder envelope'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_projection_identity_immutable`
BEFORE UPDATE OF `event_id`,`projection_kind` ON `r1_g05_event_projection_heads`
BEGIN SELECT RAISE(ABORT,'R1 G05 projection identity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_projection_revision_guard`
BEFORE UPDATE OF `source_revision` ON `r1_g05_event_projection_heads`
WHEN NEW.source_revision<>OLD.source_revision+1
BEGIN SELECT RAISE(ABORT,'R1 G05 projection revision must increment by one'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_projection_no_delete`
BEFORE DELETE ON `r1_g05_event_projection_heads`
BEGIN SELECT RAISE(ABORT,'R1 G05 projection cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_task_links_immutable`
BEFORE UPDATE ON `r1_g05_event_task_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 event task link is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_event_task_links_no_delete`
BEFORE DELETE ON `r1_g05_event_task_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 event task link cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_intents_transition_guard`
BEFORE UPDATE ON `r1_g05_attachment_intents`
WHEN NOT (OLD.state='pending_r2' AND NEW.state='available'
  AND OLD.attachment_id=NEW.attachment_id
  AND OLD.command_receipt_id=NEW.command_receipt_id
  AND OLD.stable_source_key=NEW.stable_source_key
  AND OLD.expected_content_sha256=NEW.expected_content_sha256
  AND OLD.expected_size_bytes=NEW.expected_size_bytes
  AND OLD.object_key=NEW.object_key
  AND OLD.file_name=NEW.file_name
  AND OLD.content_type=NEW.content_type
  AND OLD.source_kind=NEW.source_kind
  AND OLD.source_id=NEW.source_id
  AND OLD.vehicle_id=NEW.vehicle_id
  AND OLD.ownership_cycle_id=NEW.ownership_cycle_id
  AND OLD.authorization_class=NEW.authorization_class
  AND OLD.created_by_subject_id=NEW.created_by_subject_id)
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment intent transition invalid'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_intents_no_delete`
BEFORE DELETE ON `r1_g05_attachment_intents`
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment intent cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_integrity_immutable`
BEFORE UPDATE ON `r1_g05_attachment_integrity`
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment integrity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_integrity_no_delete`
BEFORE DELETE ON `r1_g05_attachment_integrity`
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment integrity cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_finance_event_links_immutable`
BEFORE UPDATE ON `r1_g05_finance_event_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 finance event link is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_finance_event_links_no_delete`
BEFORE DELETE ON `r1_g05_finance_event_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 finance event link cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_finance_source_identity_insert_guard`
BEFORE INSERT ON `r1_g05_finance_event_links`
WHEN NEW.economic_source_identity<>(CASE NEW.economic_role
  WHEN 'direct_installed_part_cost' THEN
    'r1-g05:inventory-movement:' || NEW.inventory_movement_id || ':direct_installed_part_cost'
  ELSE
    'r1-g05:ownership-cycle:' || NEW.ownership_cycle_id || ':' || NEW.economic_role
END)
BEGIN SELECT RAISE(ABORT,'R1_G05_ECONOMIC_SOURCE_IDENTITY_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_receipts_immutable`
BEFORE UPDATE ON `r1_g05_closeout_receipts`
BEGIN SELECT RAISE(ABORT,'R1 G05 closeout receipt is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_receipts_no_delete`
BEFORE DELETE ON `r1_g05_closeout_receipts`
BEGIN SELECT RAISE(ABORT,'R1 G05 closeout receipt cannot be deleted'); END;
