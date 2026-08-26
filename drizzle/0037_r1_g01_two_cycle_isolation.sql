-- R1 G01: one physical Vehicle Asset with sequential, isolated Ownership Cycles.
-- Additive and retry-safe. This migration preserves the G05 Financial Spine and
-- adds the lifecycle and cross-cycle integrity facts needed by GV-01 only.

INSERT OR IGNORE INTO `authorization_capabilities` (`id`,`description`,`sensitivity`) VALUES
  ('r1.g01.access','Access the R1 G01 lifecycle slice','normal'),
  ('r1.g01.asset.acquire','Create or reacquire a canonical Vehicle Asset cycle','normal'),
  ('r1.g01.dossier.read','Read an authorized lifetime Vehicle Dossier','normal');

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id, capability.id
FROM `authorization_roles` role
JOIN `authorization_capabilities` capability
  ON capability.id IN ('r1.g01.access','r1.g01.asset.acquire','r1.g01.dossier.read')
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;

INSERT OR IGNORE INTO `authorization_role_capabilities` (`role_id`,`capability_id`)
SELECT role.id, capability.id
FROM `authorization_roles` role
JOIN `authorization_capabilities` capability
  ON capability.id IN ('r1.g01.access','r1.g01.dossier.read')
WHERE role.id IN ('ROLE-FINANCE','ROLE-OPERATIONS') AND role.is_active=1;

CREATE TABLE IF NOT EXISTS `r1_g01_command_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `command_type` text NOT NULL CHECK (`command_type`='r1_g01.cycle.acquire'),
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

CREATE TABLE IF NOT EXISTS `r1_g01_cycle_entries` (
  `ownership_cycle_id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `cycle_number` integer NOT NULL CHECK (typeof(`cycle_number`)='integer' AND `cycle_number`>0),
  `full_vin` text NOT NULL CHECK (length(`full_vin`)=17 AND `full_vin`=upper(`full_vin`)),
  `entry_kind` text NOT NULL CHECK (`entry_kind` IN ('initial_acquisition','reacquisition')),
  `opened_on` text NOT NULL CHECK (date(`opened_on`) IS NOT NULL AND date(`opened_on`)=`opened_on`),
  `prior_ownership_cycle_id` text,
  `prior_closeout_id` text,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`prior_ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`prior_closeout_id`) REFERENCES `r1_g05_closeout_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g01_command_receipts`(`id`) ON DELETE RESTRICT,
  CHECK ((`entry_kind`='initial_acquisition' AND `prior_ownership_cycle_id` IS NULL AND `prior_closeout_id` IS NULL)
    OR (`entry_kind`='reacquisition' AND `prior_ownership_cycle_id` IS NOT NULL AND `prior_closeout_id` IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g01_cycle_entries_vehicle_sequence_unique`
ON `r1_g01_cycle_entries` (`vehicle_id`,`cycle_number`);

CREATE INDEX IF NOT EXISTS `r1_g01_cycle_entries_vin_sequence_idx`
ON `r1_g01_cycle_entries` (`full_vin`,`cycle_number`);

-- A synthetic PB-01 fact is explicitly owned by one G01 cycle. The Bank Fact
-- remains canonical Finance V2 truth; this table supplies the missing scope.
CREATE TABLE IF NOT EXISTS `r1_g01_bank_fact_cycles` (
  `bank_fact_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `r1_g01_bank_fact_cycles_cycle_idx`
ON `r1_g01_bank_fact_cycles` (`ownership_cycle_id`,`bank_fact_id`);

-- Sale is a distinct immutable fact, while its amount and Party continue to be
-- sourced from the canonical G05 sale-revenue obligation.
CREATE TABLE IF NOT EXISTS `r1_g01_cycle_sales` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `event_id` text NOT NULL UNIQUE,
  `obligation_id` text NOT NULL UNIQUE,
  `buyer_party_id` text NOT NULL,
  `sale_price_rial` integer NOT NULL CHECK (typeof(`sale_price_rial`)='integer' AND `sale_price_rial`>0),
  `sold_on` text NOT NULL CHECK (date(`sold_on`) IS NOT NULL AND date(`sold_on`)=`sold_on`),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`buyer_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT
);

CREATE TRIGGER IF NOT EXISTS `r1_g01_command_receipt_transition_guard`
BEFORE UPDATE ON `r1_g01_command_receipts`
WHEN NOT (OLD.state='pending' AND NEW.state='completed'
  AND OLD.id=NEW.id AND OLD.command_type=NEW.command_type
  AND OLD.idempotency_key=NEW.idempotency_key
  AND OLD.request_fingerprint=NEW.request_fingerprint
  AND OLD.created_by_subject_id=NEW.created_by_subject_id
  AND OLD.target_kind='ownership_cycle' AND OLD.target_id IS NOT NULL
  AND NEW.target_kind=OLD.target_kind AND NEW.target_id=OLD.target_id
  AND NEW.result_hash IS NOT NULL AND NEW.completed_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'R1_G01_COMMAND_RECEIPT_TRANSITION_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_command_receipts_no_delete`
BEFORE DELETE ON `r1_g01_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1_G01_COMMAND_RECEIPT_IMMUTABLE'); END;

-- The registration is inserted after the cycle inside the same D1 batch. A
-- failed invariant therefore rolls the whole acquisition command back.
CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_entry_identity_guard`
BEFORE INSERT ON `r1_g01_cycle_entries`
WHEN NOT EXISTS (
  SELECT 1
  FROM `vehicle_ownership_cycles` cycle
  JOIN `vehicle_asset_identities` identity ON identity.vehicle_id=cycle.vehicle_id
  WHERE cycle.id=NEW.ownership_cycle_id
    AND cycle.vehicle_id=NEW.vehicle_id
    AND cycle.cycle_number=NEW.cycle_number
    AND cycle.opened_on=NEW.opened_on
    AND cycle.closed_on IS NULL
    AND cycle.status='فعال'
    AND upper(trim(identity.full_vin))=NEW.full_vin
)
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_IDENTITY_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_initial_cycle_insert_guard`
BEFORE INSERT ON `r1_g01_cycle_entries`
WHEN NEW.entry_kind='initial_acquisition' AND (
  NEW.cycle_number<>1
  OR EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` existing WHERE existing.vehicle_id=NEW.vehicle_id)
  OR EXISTS (SELECT 1 FROM `vehicle_ownership_cycles` existing
    WHERE existing.vehicle_id=NEW.vehicle_id AND existing.id<>NEW.ownership_cycle_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G01_INITIAL_CYCLE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_reacquisition_insert_guard`
BEFORE INSERT ON `r1_g01_cycle_entries`
WHEN NEW.entry_kind='reacquisition' AND NOT EXISTS (
  SELECT 1
  FROM `r1_g01_cycle_entries` prior_entry
  JOIN `vehicle_ownership_cycles` prior_cycle
    ON prior_cycle.id=prior_entry.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt
    ON receipt.id=NEW.prior_closeout_id
   AND receipt.ownership_cycle_id=prior_cycle.id
  WHERE prior_entry.ownership_cycle_id=NEW.prior_ownership_cycle_id
    AND prior_entry.vehicle_id=NEW.vehicle_id
    AND prior_entry.full_vin=NEW.full_vin
    AND prior_entry.cycle_number=NEW.cycle_number-1
    AND prior_cycle.vehicle_id=NEW.vehicle_id
    AND prior_cycle.cycle_number=NEW.cycle_number-1
    AND prior_cycle.status='بسته'
    AND prior_cycle.closed_on=receipt.closed_on
    AND date(NEW.opened_on)>date(prior_cycle.closed_on)
    AND NEW.cycle_number=(SELECT COUNT(*)+1 FROM `r1_g01_cycle_entries` existing
      WHERE existing.vehicle_id=NEW.vehicle_id)
    AND NOT EXISTS (SELECT 1 FROM `vehicle_ownership_cycles` active
      WHERE active.vehicle_id=NEW.vehicle_id AND active.id<>NEW.ownership_cycle_id
        AND (active.closed_on IS NULL OR active.status<>'بسته'))
)
BEGIN SELECT RAISE(ABORT,'R1_G01_REACQUISITION_REQUIRES_CLOSED_PRIOR_CYCLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_entries_immutable`
BEFORE UPDATE ON `r1_g01_cycle_entries`
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_ENTRY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_entries_no_delete`
BEFORE DELETE ON `r1_g01_cycle_entries`
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_ENTRY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_vehicle_identity_immutable`
BEFORE UPDATE OF `vehicle_id`,`full_vin` ON `vehicle_asset_identities`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.vehicle_id=OLD.vehicle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_VEHICLE_IDENTITY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_vehicle_identity_no_delete`
BEFORE DELETE ON `vehicle_asset_identities`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.vehicle_id=OLD.vehicle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_VEHICLE_IDENTITY_IMMUTABLE'); END;

-- Once a vehicle enters the G01 lifecycle, every later cycle must be created by
-- a pending G01 command that already names the exact server-generated target.
-- This keeps the still-routed canonical/legacy intake from bypassing isolation.
CREATE TRIGGER IF NOT EXISTS `r1_g01_registered_vehicle_cycle_insert_guard`
BEFORE INSERT ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.vehicle_id=NEW.vehicle_id)
 AND NOT EXISTS (SELECT 1 FROM `r1_g01_command_receipts` receipt
   WHERE receipt.state='pending' AND receipt.target_kind='ownership_cycle'
     AND receipt.target_id=NEW.id AND receipt.created_by_subject_id=NEW.created_by_user_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_LEGACY_CYCLE_CREATION_FORBIDDEN'); END;

-- Vehicle/cycle identity never changes after G01 intake. The first close
-- transition is allowed only after G05 inserted its closeout receipt; a closed
-- cycle can never be reopened or rewritten.
CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_identity_immutable`
BEFORE UPDATE OF `vehicle_id`,`cycle_number`,`opened_on` ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_close_transition_guard`
BEFORE UPDATE OF `closed_on`,`status` ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
 AND OLD.closed_on IS NULL
 AND NOT (NEW.closed_on IS NOT NULL AND NEW.status='بسته'
   AND EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
     WHERE receipt.ownership_cycle_id=OLD.id AND receipt.closed_on=NEW.closed_on)
   AND NOT EXISTS (SELECT 1 FROM `domain_record_cycles` event_cycle
     JOIN `domain_records` record ON record.id=event_cycle.domain_record_id
     WHERE event_cycle.ownership_cycle_id=OLD.id AND date(record.occurred_on)>date(NEW.closed_on))
   AND NOT EXISTS (SELECT 1 FROM `finance_obligation_cycles_v2` obligation_cycle
     JOIN `finance_obligations_v2` obligation ON obligation.id=obligation_cycle.obligation_id
     WHERE obligation_cycle.ownership_cycle_id=OLD.id
       AND date(obligation.business_occurred_at)>date(NEW.closed_on))
   AND NOT EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
     JOIN `finance_bank_facts_v2` fact ON fact.id=mapped.bank_fact_id
     WHERE mapped.ownership_cycle_id=OLD.id AND date(fact.posting_at)>date(NEW.closed_on)))
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_CLOSE_TRANSITION_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_cycle_immutable`
BEFORE UPDATE ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
 AND OLD.closed_on IS NOT NULL
BEGIN SELECT RAISE(ABORT,'R1_G01_CLOSED_CYCLE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycles_no_delete`
BEFORE DELETE ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_IMMUTABLE'); END;

-- Cycle bridges are append-only for registered G01 cycles and their parent
-- Vehicle identity must agree at insertion time.
CREATE TRIGGER IF NOT EXISTS `r1_g01_domain_cycle_insert_guard`
BEFORE INSERT ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (SELECT 1 FROM `domain_records` record
   JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.ownership_cycle_id
   WHERE record.id=NEW.domain_record_id AND record.vehicle_id=cycle.vehicle_id
     AND date(record.occurred_on)>=date(cycle.opened_on)
     AND (cycle.closed_on IS NULL OR date(record.occurred_on)<=date(cycle.closed_on)))
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_CYCLE_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_domain_cycles_immutable`
BEFORE UPDATE ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_CYCLE_LINK_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_domain_cycles_no_delete`
BEFORE DELETE ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_task_cycle_insert_guard`
BEFORE INSERT ON `task_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND (EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
   OR NOT EXISTS (SELECT 1 FROM `tasks` task JOIN `vehicle_ownership_cycles` cycle
     ON cycle.id=NEW.ownership_cycle_id
     WHERE task.id=NEW.task_id AND task.vehicle_id=cycle.vehicle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_CYCLE_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_task_cycles_immutable`
BEFORE UPDATE ON `task_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_CYCLE_LINK_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_task_cycles_no_delete`
BEFORE DELETE ON `task_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_inventory_cycle_insert_guard`
BEFORE INSERT ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (SELECT 1 FROM `inventory_movements` movement
   JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.ownership_cycle_id
   WHERE movement.id=NEW.movement_id AND movement.vehicle_id=cycle.vehicle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_CYCLE_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_inventory_cycles_immutable`
BEFORE UPDATE ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_CYCLE_LINK_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_inventory_cycles_no_delete`
BEFORE DELETE ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_parent_event_vehicle_immutable`
BEFORE UPDATE OF `vehicle_id`,`occurred_on` ON `domain_records`
WHEN EXISTS (SELECT 1 FROM `domain_record_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.domain_record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_IDENTITY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_parent_task_vehicle_immutable`
BEFORE UPDATE OF `vehicle_id` ON `tasks`
WHEN EXISTS (SELECT 1 FROM `task_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.task_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_IDENTITY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_parent_inventory_vehicle_immutable`
BEFORE UPDATE OF `vehicle_id` ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `inventory_movement_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_event_parent_update_guard`
BEFORE UPDATE ON `domain_records`
WHEN EXISTS (SELECT 1 FROM `domain_record_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.domain_record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_event_parent_delete_guard`
BEFORE DELETE ON `domain_records`
WHEN EXISTS (SELECT 1 FROM `domain_record_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.domain_record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_task_parent_update_guard`
BEFORE UPDATE ON `tasks`
WHEN EXISTS (SELECT 1 FROM `task_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.task_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_task_parent_delete_guard`
BEFORE DELETE ON `tasks`
WHEN EXISTS (SELECT 1 FROM `task_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.task_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_inventory_parent_update_guard`
BEFORE UPDATE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `inventory_movement_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_inventory_parent_delete_guard`
BEFORE DELETE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `inventory_movement_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_obligation_cycle_insert_guard`
BEFORE INSERT ON `finance_obligation_cycles_v2`
WHEN EXISTS (SELECT 1 FROM `finance_obligation_cycles_v2` existing
  WHERE existing.obligation_id=NEW.obligation_id
    AND existing.ownership_cycle_id<>NEW.ownership_cycle_id
    AND (EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` target
          WHERE target.ownership_cycle_id=NEW.ownership_cycle_id)
      OR EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` prior
          WHERE prior.ownership_cycle_id=existing.ownership_cycle_id)))
BEGIN SELECT RAISE(ABORT,'R1_G01_OBLIGATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_obligation_cycles_immutable`
BEFORE UPDATE ON `finance_obligation_cycles_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_OBLIGATION_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_finance_event_link_scope_guard`
BEFORE INSERT ON `r1_g05_finance_event_links`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (
  SELECT 1 FROM `vehicle_ownership_cycles` cycle
  JOIN `domain_record_cycles` event_cycle
    ON event_cycle.ownership_cycle_id=cycle.id AND event_cycle.domain_record_id=NEW.event_id
  JOIN `r1_g05_event_current_v1` event ON event.event_id=NEW.event_id
  JOIN `r1_g05_event_envelopes` envelope ON envelope.event_id=NEW.event_id
  JOIN `finance_obligation_cycles_v2` obligation_cycle
    ON obligation_cycle.ownership_cycle_id=cycle.id AND obligation_cycle.obligation_id=NEW.obligation_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=NEW.obligation_id
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id
    AND ((NEW.economic_role='direct_installed_part_cost'
        AND event.event_type IN ('installed_part','direct_installed_part'))
      OR event.event_type=(CASE NEW.economic_role
        WHEN 'acquisition_cost' THEN 'vehicle_acquisition'
        WHEN 'sale_revenue' THEN 'vehicle_sale' END))
    AND obligation.business_occurred_at=envelope.business_occurred_on
    AND ((NEW.economic_role='acquisition_cost' AND obligation.obligation_type='vehicle_acquisition'
          AND obligation.direction='payable')
      OR (NEW.economic_role='direct_installed_part_cost' AND obligation.obligation_type='direct_installed_part'
          AND obligation.direction='payable')
      OR (NEW.economic_role='sale_revenue' AND obligation.obligation_type='vehicle_sale'
          AND obligation.direction='receivable'))
    AND NOT EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
      LEFT JOIN `r1_g01_bank_fact_cycles` mapped
        ON mapped.bank_fact_id=allocation.bank_fact_id
       AND mapped.ownership_cycle_id=NEW.ownership_cycle_id
      WHERE allocation.obligation_id=NEW.obligation_id AND mapped.bank_fact_id IS NULL)
    AND ((NEW.economic_role='direct_installed_part_cost'
      AND EXISTS (SELECT 1 FROM `r1_g05_attachment_integrity` attachment
        WHERE attachment.attachment_id=NEW.evidence_attachment_id
          AND attachment.source_id=NEW.event_id
          AND attachment.vehicle_id=NEW.vehicle_id
          AND attachment.ownership_cycle_id=NEW.ownership_cycle_id
          AND attachment.authorization_class='financial'
          AND attachment.availability_state='available')
      AND EXISTS (SELECT 1 FROM `inventory_movement_cycles` movement_cycle
        JOIN `inventory_movements` movement ON movement.id=movement_cycle.movement_id
        WHERE movement_cycle.movement_id=NEW.inventory_movement_id
          AND movement_cycle.ownership_cycle_id=NEW.ownership_cycle_id
          AND movement.vehicle_id=NEW.vehicle_id))
      OR (NEW.economic_role IN ('acquisition_cost','sale_revenue')
        AND NEW.evidence_attachment_id IS NULL AND NEW.inventory_movement_id IS NULL))
 )
BEGIN SELECT RAISE(ABORT,'R1_G01_FINANCE_EVENT_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_bank_fact_cycle_insert_guard`
BEFORE INSERT ON `r1_g01_bank_fact_cycles`
WHEN NOT EXISTS (
  SELECT 1 FROM `finance_bank_facts_v2` fact
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=NEW.ownership_cycle_id
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=entry.ownership_cycle_id
  WHERE fact.id=NEW.bank_fact_id
    AND fact.financial_account_id='account-pb01'
    AND fact.source_type='synthetic_pb01'
    AND fact.record_state='active'
    AND cycle.closed_on IS NULL AND cycle.status='فعال'
    AND NOT EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
      LEFT JOIN `r1_g05_finance_event_links` link
        ON link.obligation_id=allocation.obligation_id
       AND link.ownership_cycle_id=NEW.ownership_cycle_id
      WHERE allocation.bank_fact_id=NEW.bank_fact_id AND link.obligation_id IS NULL)
)
BEGIN SELECT RAISE(ABORT,'R1_G01_BANK_FACT_CYCLE_SCOPE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_bank_fact_cycles_immutable`
BEFORE UPDATE ON `r1_g01_bank_fact_cycles`
BEGIN SELECT RAISE(ABORT,'R1_G01_BANK_FACT_CYCLE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_bank_fact_cycles_no_delete`
BEFORE DELETE ON `r1_g01_bank_fact_cycles`
BEGIN SELECT RAISE(ABORT,'R1_G01_BANK_FACT_CYCLE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_allocation_same_cycle_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN (EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped WHERE mapped.bank_fact_id=NEW.bank_fact_id)
   OR EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
     JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
     WHERE link.obligation_id=NEW.obligation_id))
 AND NOT EXISTS (
   SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
   JOIN `r1_g05_finance_event_links` link
     ON link.ownership_cycle_id=mapped.ownership_cycle_id
   WHERE mapped.bank_fact_id=NEW.bank_fact_id
     AND link.obligation_id=NEW.obligation_id
 )
BEGIN SELECT RAISE(ABORT,'R1_G01_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

-- The sale identity is generated exactly once when the G05 sale-revenue link
-- becomes canonical. Its inputs are copied only as immutable provenance.
CREATE TRIGGER IF NOT EXISTS `r1_g01_sale_from_finance_link`
AFTER INSERT ON `r1_g05_finance_event_links`
WHEN NEW.economic_role='sale_revenue'
 AND EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN
  INSERT INTO `r1_g01_cycle_sales`
    (`id`,`vehicle_id`,`ownership_cycle_id`,`event_id`,`obligation_id`,`buyer_party_id`,
     `sale_price_rial`,`sold_on`,`created_by_subject_id`)
  SELECT 'r1g01-sale-' || NEW.obligation_id, NEW.vehicle_id, NEW.ownership_cycle_id,
    NEW.event_id, NEW.obligation_id, party.party_id, obligation.amount_rial,
    obligation.business_occurred_at, NEW.created_by_subject_id
  FROM `finance_obligations_v2` obligation
  JOIN `finance_obligation_parties_v2` party
    ON party.obligation_id=obligation.id AND party.party_role='debtor'
  WHERE obligation.id=NEW.obligation_id
    AND obligation.direction='receivable'
    AND obligation.obligation_type='vehicle_sale';
END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_sales_insert_guard`
BEFORE INSERT ON `r1_g01_cycle_sales`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g01_cycle_entries` entry
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=entry.ownership_cycle_id
  JOIN `r1_g05_finance_event_links` link
    ON link.ownership_cycle_id=cycle.id AND link.economic_role='sale_revenue'
  JOIN `finance_obligations_v2` obligation ON obligation.id=link.obligation_id
  JOIN `finance_obligation_parties_v2` party
    ON party.obligation_id=obligation.id AND party.party_role='debtor'
  JOIN `r1_g05_event_envelopes` envelope ON envelope.event_id=link.event_id
  JOIN `r1_g05_event_current_v1` event ON event.event_id=link.event_id
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id
    AND cycle.closed_on IS NULL AND cycle.status='فعال'
    AND link.event_id=NEW.event_id AND link.obligation_id=NEW.obligation_id
    AND party.party_id=NEW.buyer_party_id
    AND obligation.amount_rial=NEW.sale_price_rial
    AND obligation.business_occurred_at=NEW.sold_on
    AND envelope.business_occurred_on=NEW.sold_on
    AND event.event_type='vehicle_sale'
)
BEGIN SELECT RAISE(ABORT,'R1_G01_SALE_SCOPE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_sales_immutable`
BEFORE UPDATE ON `r1_g01_cycle_sales`
BEGIN SELECT RAISE(ABORT,'R1_G01_SALE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_sales_no_delete`
BEFORE DELETE ON `r1_g01_cycle_sales`
BEGIN SELECT RAISE(ABORT,'R1_G01_SALE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closeout_requires_sale`
BEFORE INSERT ON `r1_g05_closeout_receipts`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (SELECT 1 FROM `r1_g01_cycle_sales` sale
   WHERE sale.ownership_cycle_id=NEW.ownership_cycle_id
     AND sale.sale_price_rial=NEW.effective_sale_revenue_rial)
BEGIN SELECT RAISE(ABORT,'R1_G01_CLOSEOUT_REQUIRES_DISTINCT_SALE'); END;

-- Closed G01 facts cannot be changed through Finance V2 lineage or Party links.
CREATE TRIGGER IF NOT EXISTS `r1_g01_post_close_obligation_party_guard`
BEFORE INSERT ON `finance_obligation_parties_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.obligation_id=NEW.obligation_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_post_close_obligation_lineage_insert_guard`
BEFORE INSERT ON `finance_obligations_v2`
WHEN (NEW.reversal_of_obligation_id IS NOT NULL OR NEW.supersedes_obligation_id IS NOT NULL)
 AND EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
   JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
   JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
   WHERE link.obligation_id IN (NEW.reversal_of_obligation_id,NEW.supersedes_obligation_id))
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_obligation_update_guard`
BEFORE UPDATE ON `finance_obligations_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.obligation_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_bank_fact_update_guard`
BEFORE UPDATE ON `finance_bank_facts_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=mapped.ownership_cycle_id
  WHERE mapped.bank_fact_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_post_close_bank_fact_lineage_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN (NEW.reversal_of_bank_fact_id IS NOT NULL OR NEW.supersedes_bank_fact_id IS NOT NULL)
 AND EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
   JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=mapped.ownership_cycle_id
   WHERE mapped.bank_fact_id IN (NEW.reversal_of_bank_fact_id,NEW.supersedes_bank_fact_id))
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE VIEW IF NOT EXISTS `r1_g01_lifetime_dossier_v1` AS
SELECT identity.vehicle_id, identity.full_vin, vehicle.name AS vehicle_name,
  entry.ownership_cycle_id, entry.cycle_number, entry.entry_kind,
  cycle.opened_on, cycle.closed_on, cycle.status,
  sale.id AS sale_id, receipt.id AS closeout_id
FROM `r1_g01_cycle_entries` entry
JOIN `vehicle_asset_identities` identity ON identity.vehicle_id=entry.vehicle_id
JOIN `vehicles` vehicle ON vehicle.id=entry.vehicle_id
JOIN `vehicle_ownership_cycles` cycle ON cycle.id=entry.ownership_cycle_id
LEFT JOIN `r1_g01_cycle_sales` sale ON sale.ownership_cycle_id=entry.ownership_cycle_id
LEFT JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=entry.ownership_cycle_id;

CREATE VIEW IF NOT EXISTS `r1_g01_cycle_economics_v1` AS
SELECT entry.vehicle_id, entry.full_vin, entry.ownership_cycle_id, entry.cycle_number,
  spine.effective_sale_revenue_rial, spine.acquisition_cost_rial,
  spine.direct_cost_rial, spine.vehicle_profit_rial,
  spine.party_balance_residual_rial, spine.inventory_effect_count,
  spine.completeness_state, sale.id AS sale_id, receipt.id AS closeout_id
FROM `r1_g01_cycle_entries` entry
JOIN `r1_g05_cycle_financial_spine_v1` spine
  ON spine.ownership_cycle_id=entry.ownership_cycle_id AND spine.vehicle_id=entry.vehicle_id
LEFT JOIN `r1_g01_cycle_sales` sale ON sale.ownership_cycle_id=entry.ownership_cycle_id
LEFT JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=entry.ownership_cycle_id;

CREATE VIEW IF NOT EXISTS `r1_g01_cycle_source_trace_v1` AS
SELECT entry.vehicle_id, entry.full_vin, entry.ownership_cycle_id, entry.cycle_number,
  finance.event_id, event_task.task_id, finance.obligation_id,
  allocation.bank_fact_id, allocation.id AS allocation_id,
  finance.inventory_movement_id, finance.evidence_attachment_id,
  sale.id AS sale_id, receipt.id AS closeout_id,
  finance.economic_role, finance.economic_source_identity
FROM `r1_g01_cycle_entries` entry
JOIN `r1_g05_finance_event_links` finance
  ON finance.ownership_cycle_id=entry.ownership_cycle_id AND finance.vehicle_id=entry.vehicle_id
JOIN `r1_g05_event_task_links` event_task ON event_task.event_id=finance.event_id
LEFT JOIN `finance_effective_allocations_v2` allocation ON allocation.obligation_id=finance.obligation_id
LEFT JOIN `r1_g01_bank_fact_cycles` bank_scope
  ON bank_scope.bank_fact_id=allocation.bank_fact_id
 AND bank_scope.ownership_cycle_id=entry.ownership_cycle_id
LEFT JOIN `r1_g01_cycle_sales` sale
  ON sale.ownership_cycle_id=entry.ownership_cycle_id AND sale.obligation_id=finance.obligation_id
LEFT JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=entry.ownership_cycle_id
WHERE allocation.id IS NULL OR bank_scope.bank_fact_id IS NOT NULL;
