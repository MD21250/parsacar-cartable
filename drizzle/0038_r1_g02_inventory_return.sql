-- R1 G02 Inventory Return vertical slice.
-- Operations owns physical inventory. Finance valuation/settlement stays in
-- Finance Core. Every mutation is organization/cycle scoped, immutable,
-- auditable, idempotent and dependent on an authorized command receipt.

INSERT OR IGNORE INTO `authorization_capabilities` (`id`,`description`,`sensitivity`) VALUES
  ('r1.g02.inventory.read','Read G02 physical inventory and permitted reconciliation','normal'),
  ('r1.g02.inventory.receive','Receive physical inventory for an Ownership Cycle','normal'),
  ('r1.g02.inventory.install','Install inventory on an Ownership Cycle','normal'),
  ('r1.g02.inventory.return','Return installed inventory to usable stock','normal');

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id,capability.id FROM `authorization_roles` role
JOIN `authorization_capabilities` capability
  ON capability.id IN ('r1.g02.inventory.read','r1.g02.inventory.receive',
    'r1.g02.inventory.install','r1.g02.inventory.return')
WHERE role.id='ROLE-OPERATIONS';

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id,capability.id FROM `authorization_roles` role
JOIN `authorization_capabilities` capability ON capability.id='r1.g02.inventory.read'
WHERE role.id IN ('ROLE-FINANCE','ROLE-MANAGEMENT');

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_item_baselines` (
  `item_id` integer PRIMARY KEY NOT NULL,
  `baseline_quantity` integer NOT NULL CHECK (typeof(`baseline_quantity`)='integer' AND `baseline_quantity`>=0),
  `captured_by_subject_id` text NOT NULL,
  `captured_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`captured_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_lots` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `item_id` integer NOT NULL,
  `receipt_movement_id` integer NOT NULL UNIQUE,
  `receipt_event_id` text NOT NULL UNIQUE,
  `context_vehicle_id` text NOT NULL,
  `context_ownership_cycle_id` text NOT NULL,
  `received_quantity` integer NOT NULL CHECK (typeof(`received_quantity`)='integer' AND `received_quantity`>0),
  `received_on` text NOT NULL CHECK (date(`received_on`)=`received_on`),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`item_id`) REFERENCES `r1_g02_inventory_item_baselines`(`item_id`) ON DELETE RESTRICT,
  FOREIGN KEY (`receipt_movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`receipt_event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`context_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`context_ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `r1_g02_lots_scope_idx`
ON `r1_g02_inventory_lots` (`organization_id`,`context_ownership_cycle_id`,`item_id`,`id`);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_movement_effects` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `lot_id` text NOT NULL,
  `event_id` text NOT NULL UNIQUE,
  `ownership_cycle_id` text NOT NULL,
  `movement_kind` text NOT NULL CHECK (`movement_kind` IN ('receipt','install','return')),
  `parent_movement_id` integer,
  `quantity` integer NOT NULL CHECK (typeof(`quantity`)='integer' AND `quantity`>0),
  `stock_effect` integer NOT NULL CHECK (typeof(`stock_effect`)='integer'),
  `reason_code` text NOT NULL CHECK (length(trim(`reason_code`))>0),
  `business_occurred_on` text NOT NULL CHECK (date(`business_occurred_on`)=`business_occurred_on`),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `recorder_subject_id` text NOT NULL,
  `performer_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`parent_movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recorder_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`performer_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK ((`movement_kind`='receipt' AND `parent_movement_id` IS NULL AND `stock_effect`=`quantity`)
    OR (`movement_kind`='install' AND `parent_movement_id` IS NULL AND `stock_effect`=-`quantity`)
    OR (`movement_kind`='return' AND `parent_movement_id` IS NOT NULL AND `stock_effect`=`quantity`))
);
CREATE INDEX IF NOT EXISTS `r1_g02_effects_scope_idx`
ON `r1_g02_inventory_movement_effects`
  (`organization_id`,`ownership_cycle_id`,`lot_id`,`movement_kind`,`movement_id`);
CREATE INDEX IF NOT EXISTS `r1_g02_effects_parent_idx`
ON `r1_g02_inventory_movement_effects` (`parent_movement_id`,`movement_kind`,`movement_id`);

CREATE TABLE IF NOT EXISTS `r1_g02_lot_valuation_events` (
  `event_id` text PRIMARY KEY NOT NULL,
  `lot_id` text NOT NULL UNIQUE,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `business_occurred_on` text NOT NULL CHECK (date(`business_occurred_on`)=`business_occurred_on`),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_lot_valuations` (
  `lot_id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `valuation_event_id` text NOT NULL UNIQUE,
  `purchase_obligation_id` text NOT NULL UNIQUE,
  `supplier_party_id` text NOT NULL,
  `evidence_attachment_id` text NOT NULL UNIQUE,
  `evidence_content_sha256` text NOT NULL,
  `unit_cost_rial` integer NOT NULL CHECK (typeof(`unit_cost_rial`)='integer' AND `unit_cost_rial`>0),
  `purchase_obligation_amount_rial` integer NOT NULL
    CHECK (typeof(`purchase_obligation_amount_rial`)='integer' AND `purchase_obligation_amount_rial`>0),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`valuation_event_id`) REFERENCES `r1_g02_lot_valuation_events`(`event_id`) ON DELETE RESTRICT,
  FOREIGN KEY (`purchase_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supplier_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`evidence_attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (length(`evidence_content_sha256`)=64 AND lower(`evidence_content_sha256`) NOT GLOB '*[^0-9a-f]*')
);

CREATE TABLE IF NOT EXISTS `r1_g02_settlement_links` (
  `lot_id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `purchase_obligation_id` text NOT NULL UNIQUE,
  `bank_fact_id` text NOT NULL UNIQUE,
  `allocation_id` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `settled_by_subject_id` text NOT NULL,
  `settled_on` text NOT NULL CHECK (date(`settled_on`)=`settled_on`),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`purchase_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`allocation_id`) REFERENCES `finance_allocations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`settled_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `target_kind` text NOT NULL CHECK (`target_kind` IN ('lot','movement','valuation_event','valuation','settlement')),
  `target_id` text NOT NULL,
  `action` text NOT NULL CHECK (`action` IN ('receipt','install','return','valuation_event','value','settle')),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`actor_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

-- The canonical effect rows depend on the guarded receipt. If authorization is
-- revoked before the D1 batch, the zero-row receipt insert causes an FK abort.
CREATE TRIGGER IF NOT EXISTS `r1_g02_lot_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_lots`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g05_organization_memberships` membership
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `inventory_movements` movement ON movement.id=NEW.receipt_movement_id
  JOIN `inventory_movement_cycles` movement_cycle ON movement_cycle.movement_id=movement.id
  JOIN `domain_records` event ON event.id=NEW.receipt_event_id
  JOIN `domain_record_cycles` event_cycle ON event_cycle.domain_record_id=event.id
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.context_ownership_cycle_id
  WHERE membership.id=NEW.created_membership_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id
    AND movement.item_id=NEW.item_id AND movement.vehicle_id=NEW.context_vehicle_id
    AND movement.movement_type='receipt' AND movement.quantity=NEW.received_quantity
    AND movement_cycle.ownership_cycle_id=NEW.context_ownership_cycle_id
    AND event.vehicle_id=NEW.context_vehicle_id AND event_cycle.ownership_cycle_id=NEW.context_ownership_cycle_id
    AND cycle.vehicle_id=NEW.context_vehicle_id
)
BEGIN SELECT RAISE(ABORT,'R1_G02_LOT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_effect_lineage_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lots` lot
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `inventory_movements` movement ON movement.id=NEW.movement_id AND movement.item_id=lot.item_id
  JOIN `inventory_movement_cycles` movement_cycle ON movement_cycle.movement_id=movement.id
  JOIN `domain_records` event ON event.id=NEW.event_id
  JOIN `domain_record_cycles` event_cycle ON event_cycle.domain_record_id=event.id
  WHERE lot.id=NEW.lot_id AND lot.organization_id=NEW.organization_id
    AND lot.context_ownership_cycle_id=NEW.ownership_cycle_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.recorder_subject_id
    AND receipt.created_by_subject_id=NEW.recorder_subject_id
    AND movement.vehicle_id=lot.context_vehicle_id AND movement.quantity=NEW.quantity
    AND movement_cycle.ownership_cycle_id=NEW.ownership_cycle_id
    AND event.vehicle_id=lot.context_vehicle_id AND event_cycle.ownership_cycle_id=NEW.ownership_cycle_id
    AND date(event.occurred_on)=NEW.business_occurred_on
    AND ((NEW.movement_kind='receipt' AND NEW.movement_id=lot.receipt_movement_id
          AND NEW.event_id=lot.receipt_event_id AND movement.movement_type='receipt')
      OR (NEW.movement_kind='install' AND movement.movement_type='install')
      OR (NEW.movement_kind='return' AND movement.movement_type='return_to_stock'))
)
BEGIN SELECT RAISE(ABORT,'R1_G02_MOVEMENT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_return_parent_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN NEW.movement_kind='return' AND NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_movement_effects` original
  WHERE original.movement_id=NEW.parent_movement_id AND original.movement_kind='install'
    AND original.organization_id=NEW.organization_id AND original.lot_id=NEW.lot_id
    AND original.ownership_cycle_id=NEW.ownership_cycle_id
    AND date(NEW.business_occurred_on)>=date(original.business_occurred_on)
    AND NEW.quantity+COALESCE((SELECT SUM(prior.quantity)
      FROM `r1_g02_inventory_movement_effects` prior
      WHERE prior.movement_kind='return' AND prior.parent_movement_id=original.movement_id),0)<=original.quantity
)
BEGIN SELECT RAISE(ABORT,'R1_G02_RETURN_EXCEEDS_OR_PREDATES_INSTALL'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_lot_balance_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN COALESCE((SELECT SUM(effect.stock_effect) FROM `r1_g02_inventory_movement_effects` effect
  WHERE effect.lot_id=NEW.lot_id),0)+NEW.stock_effect<0
BEGIN SELECT RAISE(ABORT,'R1_G02_INSUFFICIENT_LOT_STOCK'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_post_close_effect_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_effect_apply_stock`
AFTER INSERT ON `r1_g02_inventory_movement_effects`
BEGIN
  UPDATE `inventory_items` SET quantity=quantity+NEW.stock_effect,updated_at=CURRENT_TIMESTAMP
  WHERE id=(SELECT item_id FROM `r1_g02_inventory_lots` WHERE id=NEW.lot_id);
END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_valuation_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_lot_valuations`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lots` lot
  JOIN `r1_g02_lot_valuation_events` valuation_event
    ON valuation_event.event_id=NEW.valuation_event_id AND valuation_event.lot_id=lot.id
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `r1_g05_attachment_integrity` evidence ON evidence.attachment_id=NEW.evidence_attachment_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=NEW.purchase_obligation_id
  JOIN `finance_obligation_parties_v2` party ON party.obligation_id=obligation.id
  JOIN `finance_obligation_cycles_v2` cycle_link ON cycle_link.obligation_id=obligation.id
  WHERE lot.id=NEW.lot_id AND lot.organization_id=NEW.organization_id
    AND valuation_event.organization_id=NEW.organization_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id
    AND evidence.source_id=NEW.valuation_event_id AND evidence.vehicle_id=lot.context_vehicle_id
    AND evidence.ownership_cycle_id=lot.context_ownership_cycle_id
    AND evidence.authorization_class='financial' AND evidence.availability_state='available'
    AND evidence.content_sha256=NEW.evidence_content_sha256
    AND obligation.direction='payable' AND obligation.effect_type='recognition'
    AND obligation.amount_rial=NEW.purchase_obligation_amount_rial
    AND obligation.amount_rial=lot.received_quantity*NEW.unit_cost_rial
    AND party.party_id=NEW.supplier_party_id AND party.party_role='provider'
    AND cycle_link.ownership_cycle_id=lot.context_ownership_cycle_id
    AND cycle_link.attributed_amount_rial=obligation.amount_rial
)
BEGIN SELECT RAISE(ABORT,'R1_G02_VALUATION_LINEAGE_INVALID'); END;

-- Preserve the G01 cross-cycle guard and teach it the canonical G02 valuation
-- link. A G02 obligation is intentionally not inserted into the G05 event-link
-- table because its full payable differs from its net installed attribution.
DROP TRIGGER IF EXISTS `r1_g01_allocation_same_cycle_insert_guard`;
CREATE TRIGGER `r1_g01_allocation_same_cycle_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN (EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped WHERE mapped.bank_fact_id=NEW.bank_fact_id)
   OR EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
     JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
     WHERE link.obligation_id=NEW.obligation_id)
   OR EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
     WHERE valuation.purchase_obligation_id=NEW.obligation_id))
 AND NOT EXISTS (
   SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
   WHERE mapped.bank_fact_id=NEW.bank_fact_id
     AND (EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
          WHERE link.obligation_id=NEW.obligation_id
            AND link.ownership_cycle_id=mapped.ownership_cycle_id)
       OR EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
          JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
          WHERE valuation.purchase_obligation_id=NEW.obligation_id
            AND lot.context_ownership_cycle_id=mapped.ownership_cycle_id))
 )
BEGIN SELECT RAISE(ABORT,'R1_G01_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_allocation_same_cycle_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
  WHERE valuation.purchase_obligation_id=NEW.obligation_id)
 AND NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
  JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=NEW.bank_fact_id
  WHERE valuation.purchase_obligation_id=NEW.obligation_id
    AND bank_cycle.ownership_cycle_id=lot.context_ownership_cycle_id
 )
BEGIN SELECT RAISE(ABORT,'R1_G02_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_settlement_insert_guard`
BEFORE INSERT ON `r1_g02_settlement_links`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
  JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
  JOIN `finance_allocations_v2` allocation ON allocation.id=NEW.allocation_id
  JOIN `finance_bank_facts_v2` bank ON bank.id=NEW.bank_fact_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=bank.id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  WHERE valuation.lot_id=NEW.lot_id AND valuation.organization_id=NEW.organization_id
    AND valuation.purchase_obligation_id=NEW.purchase_obligation_id
    AND allocation.obligation_id=NEW.purchase_obligation_id AND allocation.bank_fact_id=NEW.bank_fact_id
    AND allocation.amount_rial=valuation.purchase_obligation_amount_rial
    AND bank.amount_rial=valuation.purchase_obligation_amount_rial AND bank.direction='outflow'
    AND bank_cycle.ownership_cycle_id=lot.context_ownership_cycle_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.settled_by_subject_id
    AND receipt.created_by_subject_id=NEW.settled_by_subject_id
)
BEGIN SELECT RAISE(ABORT,'R1_G02_SETTLEMENT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_lots_immutable` BEFORE UPDATE ON `r1_g02_inventory_lots`
BEGIN SELECT RAISE(ABORT,'R1 G02 lot is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_lots_no_delete` BEFORE DELETE ON `r1_g02_inventory_lots`
BEGIN SELECT RAISE(ABORT,'R1 G02 lot cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_item_baselines_immutable` BEFORE UPDATE ON `r1_g02_inventory_item_baselines`
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory baseline is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_item_baselines_no_delete` BEFORE DELETE ON `r1_g02_inventory_item_baselines`
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory baseline cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_effects_immutable` BEFORE UPDATE ON `r1_g02_inventory_movement_effects`
BEGIN SELECT RAISE(ABORT,'R1 G02 movement effect is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_effects_no_delete` BEFORE DELETE ON `r1_g02_inventory_movement_effects`
BEGIN SELECT RAISE(ABORT,'R1 G02 movement effect cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_valuation_events_immutable` BEFORE UPDATE ON `r1_g02_lot_valuation_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation event is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_valuation_events_no_delete` BEFORE DELETE ON `r1_g02_lot_valuation_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation event cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_valuations_immutable` BEFORE UPDATE ON `r1_g02_inventory_lot_valuations`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_valuations_no_delete` BEFORE DELETE ON `r1_g02_inventory_lot_valuations`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_settlements_immutable` BEFORE UPDATE ON `r1_g02_settlement_links`
BEGIN SELECT RAISE(ABORT,'R1 G02 settlement is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_settlements_no_delete` BEFORE DELETE ON `r1_g02_settlement_links`
BEGIN SELECT RAISE(ABORT,'R1 G02 settlement cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_audit_immutable` BEFORE UPDATE ON `r1_g02_audit_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 audit is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_audit_no_delete` BEFORE DELETE ON `r1_g02_audit_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 audit cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_parent_movement_immutable` BEFORE UPDATE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `r1_g02_inventory_movement_effects` WHERE movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory movement is immutable'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g02_parent_movement_no_delete` BEFORE DELETE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `r1_g02_inventory_movement_effects` WHERE movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory movement cannot be deleted'); END;

CREATE VIEW IF NOT EXISTS `r1_g02_movement_ledger_v1` AS
SELECT effect.movement_id,effect.organization_id,effect.lot_id,lot.item_id,item.name AS item_name,item.unit,
  effect.event_id,task_link.task_id,lot.context_vehicle_id AS vehicle_id,effect.ownership_cycle_id,
  effect.movement_kind,effect.parent_movement_id,effect.quantity,effect.stock_effect,effect.reason_code,
  effect.business_occurred_on,effect.source_reference,effect.source_identity,
  effect.recorder_subject_id,effect.performer_subject_id,effect.created_at
FROM `r1_g02_inventory_movement_effects` effect
JOIN `r1_g02_inventory_lots` lot ON lot.id=effect.lot_id
JOIN `inventory_items` item ON item.id=lot.item_id
LEFT JOIN `r1_g05_event_task_links` task_link ON task_link.event_id=effect.event_id;

CREATE VIEW IF NOT EXISTS `r1_g02_lot_reconciliation_v1` AS
SELECT lot.id AS lot_id,lot.organization_id,lot.item_id,item.name AS item_name,item.unit,
  lot.context_vehicle_id AS vehicle_id,lot.context_ownership_cycle_id AS ownership_cycle_id,
  lot.receipt_event_id,lot.receipt_movement_id,lot.received_quantity,lot.received_on,
  lot.source_reference,lot.source_identity,baseline.baseline_quantity,
  COALESCE(SUM(CASE WHEN effect.movement_kind='install' THEN effect.quantity ELSE 0 END),0) AS installed_quantity,
  COALESCE(SUM(CASE WHEN effect.movement_kind='return' THEN effect.quantity ELSE 0 END),0) AS returned_quantity,
  COALESCE(SUM(effect.stock_effect),0) AS on_hand_quantity,
  COALESCE(SUM(CASE WHEN effect.movement_kind='install' THEN effect.quantity
    WHEN effect.movement_kind='return' THEN -effect.quantity ELSE 0 END),0) AS net_installed_quantity,
  COALESCE(valuation.valuation_event_id,valuation_event.event_id) AS valuation_event_id,
  valuation.purchase_obligation_id,valuation.supplier_party_id,
  valuation.evidence_attachment_id,valuation.evidence_content_sha256,valuation.unit_cost_rial,
  valuation.purchase_obligation_amount_rial,
  CASE WHEN valuation.lot_id IS NULL THEN NULL ELSE
    COALESCE(SUM(CASE WHEN effect.movement_kind='install' THEN effect.quantity
      WHEN effect.movement_kind='return' THEN -effect.quantity ELSE 0 END),0)*valuation.unit_cost_rial END AS net_direct_cost_rial,
  CASE WHEN valuation.lot_id IS NULL THEN NULL ELSE
    COALESCE(SUM(effect.stock_effect),0)*valuation.unit_cost_rial END AS remaining_inventory_asset_rial,
  CASE WHEN valuation.lot_id IS NULL THEN 'UNVALUED' ELSE 'VALUED' END AS valuation_state,
  item.quantity AS legacy_item_quantity,
  CASE WHEN item.quantity=baseline.baseline_quantity+COALESCE((SELECT SUM(all_effect.stock_effect)
      FROM `r1_g02_inventory_movement_effects` all_effect
      JOIN `r1_g02_inventory_lots` all_lot ON all_lot.id=all_effect.lot_id
      WHERE all_lot.item_id=lot.item_id),0) THEN 'RECONCILED' ELSE 'DRIFT' END AS balance_state
FROM `r1_g02_inventory_lots` lot
JOIN `inventory_items` item ON item.id=lot.item_id
JOIN `r1_g02_inventory_item_baselines` baseline ON baseline.item_id=lot.item_id
LEFT JOIN `r1_g02_inventory_movement_effects` effect ON effect.lot_id=lot.id
LEFT JOIN `r1_g02_lot_valuation_events` valuation_event ON valuation_event.lot_id=lot.id
LEFT JOIN `r1_g02_inventory_lot_valuations` valuation ON valuation.lot_id=lot.id
GROUP BY lot.id;

-- One row per install. A return reduces only its exact parent install.
CREATE VIEW IF NOT EXISTS `r1_g02_cycle_cost_v1` AS
SELECT lot.context_vehicle_id AS vehicle_id,install.ownership_cycle_id,lot.id AS lot_id,
  lot.item_id,item.name AS item_name,valuation.purchase_obligation_id,
  valuation.supplier_party_id AS party_id,valuation.evidence_attachment_id,
  valuation.evidence_content_sha256,valuation.valuation_event_id,
  install.event_id AS install_event_id,install.movement_id AS install_movement_id,
  install.quantity-COALESCE(SUM(returned.quantity),0) AS net_installed_quantity,
  (install.quantity-COALESCE(SUM(returned.quantity),0))*valuation.unit_cost_rial AS attributed_cost_rial,
  obligation.effective_amount_rial AS source_obligation_amount_rial,
  obligation.allocated_amount_rial AS source_allocated_amount_rial,
  obligation.outstanding_amount_rial AS source_outstanding_amount_rial,
  obligation.effective_state AS source_settlement_state,
  allocation.id AS allocation_id,allocation.bank_fact_id,allocation.allocation_effect_rial,
  residual.gross_amount_rial AS bank_fact_amount_rial,
  residual.unallocated_amount_rial AS bank_fact_residual_rial,
  residual.reconciliation_state AS bank_reconciliation_state
FROM `r1_g02_inventory_movement_effects` install
JOIN `r1_g02_inventory_lots` lot ON lot.id=install.lot_id
JOIN `inventory_items` item ON item.id=lot.item_id
JOIN `r1_g02_inventory_lot_valuations` valuation ON valuation.lot_id=lot.id
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=valuation.purchase_obligation_id AND obligation.lineage_state='active'
LEFT JOIN `r1_g02_inventory_movement_effects` returned
  ON returned.parent_movement_id=install.movement_id AND returned.movement_kind='return'
LEFT JOIN `r1_g02_settlement_links` settlement ON settlement.lot_id=lot.id
LEFT JOIN `finance_effective_allocations_v2` allocation ON allocation.id=settlement.allocation_id
LEFT JOIN `finance_bank_fact_residuals_v2` residual ON residual.bank_fact_id=allocation.bank_fact_id
WHERE install.movement_kind='install'
GROUP BY install.movement_id;

-- Extend G05 without creating a second financial truth. The purchase obligation
-- retains its full amount; G02 exposes the net cycle attribution separately.
DROP VIEW IF EXISTS `r1_g05_cycle_financial_spine_v1`;
DROP VIEW IF EXISTS `r1_g05_financial_evidence_trace_v1`;
DROP VIEW IF EXISTS `r1_g05_inventory_effect_v1`;
DROP VIEW IF EXISTS `r1_g05_party_balance_v1`;

CREATE VIEW `r1_g05_party_balance_v1` AS
SELECT source.ownership_cycle_id,source.party_id,SUM(source.party_balance_rial) AS party_balance_rial,
  SUM(source.receivable_rial) AS receivable_rial,SUM(source.payable_rial) AS payable_rial,
  SUM(source.settled_rial) AS settled_rial
FROM (
  SELECT link.ownership_cycle_id,party.party_id,
    CASE WHEN obligation.direction='receivable' THEN obligation.outstanding_amount_rial
      ELSE -obligation.outstanding_amount_rial END AS party_balance_rial,
    CASE WHEN obligation.direction='receivable' THEN obligation.effective_amount_rial ELSE 0 END AS receivable_rial,
    CASE WHEN obligation.direction='payable' THEN obligation.effective_amount_rial ELSE 0 END AS payable_rial,
    obligation.allocated_amount_rial AS settled_rial
  FROM `r1_g05_finance_event_links` link
  JOIN `finance_obligation_effective_states_v2` obligation
    ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
  JOIN `finance_obligation_parties_v2` party ON party.obligation_id=link.obligation_id
  UNION ALL
  SELECT lot.context_ownership_cycle_id,valuation.supplier_party_id,-obligation.outstanding_amount_rial,
    0,obligation.effective_amount_rial,obligation.allocated_amount_rial
  FROM `r1_g02_inventory_lot_valuations` valuation
  JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
  JOIN `finance_obligation_effective_states_v2` obligation
    ON obligation.id=valuation.purchase_obligation_id AND obligation.lineage_state='active'
) source GROUP BY source.ownership_cycle_id,source.party_id;

CREATE VIEW `r1_g05_inventory_effect_v1` AS
SELECT link.vehicle_id,link.ownership_cycle_id,link.event_id,link.obligation_id,
  movement.id AS inventory_movement_id,movement.item_id,item.name AS item_name,
  movement.movement_type,movement.quantity,-abs(movement.quantity) AS quantity_effect,
  obligation.effective_amount_rial AS direct_cost_rial
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `inventory_movements` movement ON movement.id=link.inventory_movement_id
JOIN `inventory_movement_cycles` movement_cycle
  ON movement_cycle.movement_id=movement.id AND movement_cycle.ownership_cycle_id=link.ownership_cycle_id
JOIN `inventory_items` item ON item.id=movement.item_id
WHERE link.economic_role='direct_installed_part_cost'
UNION ALL
SELECT cost.vehicle_id,cost.ownership_cycle_id,cost.install_event_id,cost.purchase_obligation_id,
  cost.install_movement_id,cost.item_id,cost.item_name,'install_net_of_return',
  cost.net_installed_quantity,-cost.net_installed_quantity,cost.attributed_cost_rial
FROM `r1_g02_cycle_cost_v1` cost
WHERE cost.net_installed_quantity>0 AND cost.attributed_cost_rial>0;

CREATE VIEW `r1_g05_financial_evidence_trace_v1` AS
SELECT link.vehicle_id,link.ownership_cycle_id,link.event_id,link.obligation_id,
  link.evidence_attachment_id,attachment.content_sha256 AS evidence_content_sha256,
  link.economic_role,link.economic_source_identity,obligation.direction,
  obligation.effective_amount_rial,
  CASE WHEN link.economic_role='direct_installed_part_cost' THEN obligation.effective_amount_rial ELSE 0 END AS attributed_cost_rial,
  obligation.allocated_amount_rial,obligation.outstanding_amount_rial,
  obligation.effective_state AS settlement_state,party.party_id,party.party_role AS canonical_party_role,
  CASE link.economic_role WHEN 'acquisition_cost' THEN 'seller'
    WHEN 'direct_installed_part_cost' THEN 'parts_provider' WHEN 'sale_revenue' THEN 'buyer' END AS contextual_party_role,
  balance.party_balance_rial,inventory.inventory_movement_id,inventory.item_id AS inventory_item_id,
  inventory.item_name AS inventory_item_name,inventory.movement_type AS inventory_movement_type,
  inventory.quantity_effect AS inventory_quantity_effect,allocation.id AS allocation_id,
  allocation.bank_fact_id,allocation.allocation_effect_rial,
  residual.gross_amount_rial AS bank_fact_amount_rial,
  residual.unallocated_amount_rial AS bank_fact_residual_rial,
  residual.reconciliation_state AS bank_reconciliation_state
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `finance_obligation_parties_v2` party ON party.obligation_id=link.obligation_id
JOIN `r1_g05_party_balance_v1` balance
  ON balance.ownership_cycle_id=link.ownership_cycle_id AND balance.party_id=party.party_id
LEFT JOIN `r1_g05_inventory_effect_v1` inventory
  ON inventory.obligation_id=link.obligation_id AND inventory.ownership_cycle_id=link.ownership_cycle_id
LEFT JOIN `finance_effective_allocations_v2` allocation ON allocation.obligation_id=link.obligation_id
LEFT JOIN `finance_bank_fact_residuals_v2` residual ON residual.bank_fact_id=allocation.bank_fact_id
LEFT JOIN `r1_g05_attachment_integrity` attachment
  ON attachment.attachment_id=link.evidence_attachment_id AND attachment.availability_state='available'
UNION ALL
SELECT cost.vehicle_id,cost.ownership_cycle_id,cost.install_event_id,cost.purchase_obligation_id,
  cost.evidence_attachment_id,cost.evidence_content_sha256,'direct_installed_part_cost',
  'r1-g02:lot:'||cost.lot_id||':install:'||cost.install_movement_id,
  'payable',cost.source_obligation_amount_rial,cost.attributed_cost_rial,
  cost.source_allocated_amount_rial,cost.source_outstanding_amount_rial,cost.source_settlement_state,
  cost.party_id,'provider','parts_provider',balance.party_balance_rial,
  cost.install_movement_id,cost.item_id,cost.item_name,'install_net_of_return',-cost.net_installed_quantity,
  cost.allocation_id,cost.bank_fact_id,cost.allocation_effect_rial,cost.bank_fact_amount_rial,
  cost.bank_fact_residual_rial,cost.bank_reconciliation_state
FROM `r1_g02_cycle_cost_v1` cost
JOIN `r1_g05_party_balance_v1` balance
  ON balance.ownership_cycle_id=cost.ownership_cycle_id AND balance.party_id=cost.party_id
WHERE cost.net_installed_quantity>0 AND cost.attributed_cost_rial>0;

CREATE VIEW `r1_g05_cycle_financial_spine_v1` AS
WITH component AS (
  SELECT cycle.id AS ownership_cycle_id,cycle.vehicle_id,
    COALESCE((SELECT SUM(obligation.effective_amount_rial) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='sale_revenue'),0) AS effective_sale_revenue_rial,
    COALESCE((SELECT SUM(obligation.effective_amount_rial) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='acquisition_cost'),0) AS acquisition_cost_rial,
    COALESCE((SELECT SUM(obligation.effective_amount_rial) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'),0)
      +COALESCE((SELECT SUM(cost.attributed_cost_rial) FROM `r1_g02_cycle_cost_v1` cost
        WHERE cost.ownership_cycle_id=cycle.id AND cost.net_installed_quantity>0),0) AS direct_cost_rial,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id
        AND (obligation.effective_state<>'settled' OR obligation.outstanding_amount_rial<>0)),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_inventory_lot_valuations` valuation
        JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
        JOIN `finance_obligation_effective_states_v2` obligation ON obligation.id=valuation.purchase_obligation_id
        WHERE lot.context_ownership_cycle_id=cycle.id
          AND (obligation.effective_state<>'settled' OR obligation.outstanding_amount_rial<>0)),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_inventory_lots` lot
        WHERE lot.context_ownership_cycle_id=cycle.id
          AND NOT EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation WHERE valuation.lot_id=lot.id)
          AND EXISTS (SELECT 1 FROM `r1_g02_inventory_movement_effects` effect
            WHERE effect.lot_id=lot.id AND effect.movement_kind='install')),0) AS unresolved_material_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      LEFT JOIN `r1_g05_attachment_integrity` attachment
        ON attachment.attachment_id=link.evidence_attachment_id AND attachment.availability_state='available'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'
        AND (link.evidence_attachment_id IS NULL OR attachment.content_sha256 IS NULL)),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_inventory_lot_valuations` valuation
        JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
        LEFT JOIN `r1_g05_attachment_integrity` attachment
          ON attachment.attachment_id=valuation.evidence_attachment_id AND attachment.availability_state='available'
        WHERE lot.context_ownership_cycle_id=cycle.id AND attachment.content_sha256 IS NULL),0) AS evidence_gap_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      LEFT JOIN `r1_g05_inventory_effect_v1` inventory
        ON inventory.obligation_id=link.obligation_id AND inventory.ownership_cycle_id=link.ownership_cycle_id
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'
        AND (link.inventory_movement_id IS NULL OR inventory.inventory_movement_id IS NULL)),0) AS inventory_effect_gap_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_inventory_effect_v1` inventory
      WHERE inventory.ownership_cycle_id=cycle.id),0) AS inventory_effect_count,
    COALESCE((SELECT SUM(abs(balance.party_balance_rial)) FROM `r1_g05_party_balance_v1` balance
      WHERE balance.ownership_cycle_id=cycle.id),0) AS party_balance_residual_rial,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_attachment_intents` pending
      WHERE pending.ownership_cycle_id=cycle.id AND pending.state='pending_r2'),0) AS pending_attachment_count,
    COALESCE((SELECT COUNT(*) FROM `finance_obligation_cycles_v2` cycle_link
      JOIN `finance_obligation_effective_states_v2` untraced
        ON untraced.id=cycle_link.obligation_id AND untraced.lineage_state='active'
      WHERE cycle_link.ownership_cycle_id=cycle.id
        AND NOT EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` event_link
          WHERE event_link.obligation_id=cycle_link.obligation_id)
        AND NOT EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
          WHERE valuation.purchase_obligation_id=cycle_link.obligation_id)),0) AS untraced_finance_count,
    COALESCE((SELECT SUM(residual.unallocated_amount_rial) FROM `finance_bank_fact_residuals_v2` residual
      WHERE EXISTS (SELECT 1 FROM `finance_effective_allocations_v2` allocation
        JOIN `r1_g05_finance_event_links` event_link ON event_link.obligation_id=allocation.obligation_id
        WHERE allocation.bank_fact_id=residual.bank_fact_id AND event_link.ownership_cycle_id=cycle.id)),0)
      +COALESCE((SELECT SUM(residual.unallocated_amount_rial) FROM `finance_bank_fact_residuals_v2` residual
        JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=residual.bank_fact_id
        WHERE bank_cycle.ownership_cycle_id=cycle.id
          AND EXISTS (SELECT 1 FROM `finance_effective_allocations_v2` allocation
            JOIN `r1_g02_inventory_lot_valuations` valuation
              ON valuation.purchase_obligation_id=allocation.obligation_id
            WHERE allocation.bank_fact_id=residual.bank_fact_id)),0) AS bank_fact_residual_rial,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='acquisition_cost'),0) AS acquisition_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='sale_revenue'),0) AS sale_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_cycle_cost_v1` cost
        WHERE cost.ownership_cycle_id=cycle.id AND cost.net_installed_quantity>0
          AND cost.attributed_cost_rial>0),0) AS direct_cost_count
  FROM `vehicle_ownership_cycles` cycle
)
SELECT component.ownership_cycle_id,component.vehicle_id,
  component.effective_sale_revenue_rial,component.acquisition_cost_rial,component.direct_cost_rial,
  component.effective_sale_revenue_rial-component.acquisition_cost_rial-component.direct_cost_rial AS vehicle_profit_rial,
  component.unresolved_material_count,component.evidence_gap_count,component.inventory_effect_gap_count,
  component.inventory_effect_count,component.party_balance_residual_rial,component.pending_attachment_count,
  component.untraced_finance_count,component.bank_fact_residual_rial,
  CASE WHEN component.unresolved_material_count=0 AND component.evidence_gap_count=0
    AND component.inventory_effect_gap_count=0 AND component.inventory_effect_count>0
    AND component.party_balance_residual_rial=0 AND component.pending_attachment_count=0
    AND component.untraced_finance_count=0 AND component.bank_fact_residual_rial=0
    AND component.acquisition_count>0 AND component.direct_cost_count>0 AND component.sale_count>0
    THEN 'COMPLETE' ELSE 'BLOCKED' END AS completeness_state
FROM component;
