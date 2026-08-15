-- Vehicle identity and repeated ownership-cycle foundation.
-- Additive-first migration for the 144-day Production simulation remediation.
-- Existing operational rows are preserved; this migration introduces canonical identity/timeline tables.

CREATE TABLE IF NOT EXISTS `vehicle_asset_identities` (
  `vehicle_id` text PRIMARY KEY NOT NULL,
  `full_vin` text,
  `vin_last9` text,
  `legacy_chassis_number` text,
  `engine_number` text,
  `identity_status` text DEFAULT 'نیازمند تکمیل' NOT NULL,
  `identity_source` text,
  `confirmed_by_user_id` text,
  `confirmed_by` text,
  `confirmed_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`confirmed_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`full_vin` IS NULL OR (length(trim(`full_vin`))=17 AND instr(trim(`full_vin`),' ')=0)),
  CHECK (`vin_last9` IS NULL OR length(trim(`vin_last9`))=9)
);

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_asset_identities_full_vin_unique`
ON `vehicle_asset_identities` (upper(trim(`full_vin`)))
WHERE `full_vin` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `vehicle_asset_identities_vin_last9_idx`
ON `vehicle_asset_identities` (`vin_last9`);

CREATE TABLE IF NOT EXISTS `vehicle_ownership_cycles` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `cycle_number` integer NOT NULL,
  `cycle_type` text DEFAULT 'مالکیتی' NOT NULL,
  `opened_on` text NOT NULL,
  `closed_on` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `entry_party_id` text,
  `exit_party_id` text,
  `notes` text,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`vehicle_id`,`cycle_number`),
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`entry_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`exit_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`closed_on` IS NULL OR `closed_on` >= `opened_on`)
);

CREATE INDEX IF NOT EXISTS `vehicle_ownership_cycles_vehicle_time_idx`
ON `vehicle_ownership_cycles` (`vehicle_id`,`opened_on`,`closed_on`);
CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_ownership_cycles_one_active_idx`
ON `vehicle_ownership_cycles` (`vehicle_id`)
WHERE `closed_on` IS NULL AND `status`='فعال';

CREATE TABLE IF NOT EXISTS `vehicle_plate_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text,
  `plate_display` text NOT NULL,
  `normalized_plate` text NOT NULL,
  `middle_three` text,
  `iran_code` text,
  `plate_letter` text,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `assignment_reason` text,
  `evidence_ref` text,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to` >= `valid_from`)
);

CREATE INDEX IF NOT EXISTS `vehicle_plate_assignments_plate_time_idx`
ON `vehicle_plate_assignments` (`normalized_plate`,`valid_from`,`valid_to`);
CREATE INDEX IF NOT EXISTS `vehicle_plate_assignments_vehicle_time_idx`
ON `vehicle_plate_assignments` (`vehicle_id`,`valid_from`,`valid_to`);
CREATE INDEX IF NOT EXISTS `vehicle_plate_assignments_short_idx`
ON `vehicle_plate_assignments` (`middle_three`,`iran_code`,`plate_letter`,`valid_from`,`valid_to`);

CREATE TABLE IF NOT EXISTS `vehicle_operational_aliases` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text,
  `plate_assignment_id` text,
  `alias` text NOT NULL,
  `alias_kind` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`plate_assignment_id`) REFERENCES `vehicle_plate_assignments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to` >= `valid_from`)
);

CREATE INDEX IF NOT EXISTS `vehicle_operational_aliases_lookup_idx`
ON `vehicle_operational_aliases` (`alias`,`valid_from`,`valid_to`);
CREATE INDEX IF NOT EXISTS `vehicle_operational_aliases_vehicle_idx`
ON `vehicle_operational_aliases` (`vehicle_id`,`valid_from`,`valid_to`);

CREATE TABLE IF NOT EXISTS `vehicle_deal_cycles` (
  `deal_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `vehicle_deal_cycles_cycle_idx`
ON `vehicle_deal_cycles` (`ownership_cycle_id`,`deal_id`);

-- Compatibility bridge for the old one-closure-per-vehicle table.
CREATE TABLE IF NOT EXISTS `vehicle_closure_cycles` (
  `closure_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`closure_id`) REFERENCES `vehicle_closures`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

-- Canonical v21 closure: terminal state belongs to an ownership cycle, not to the physical asset.
CREATE TABLE IF NOT EXISTS `vehicle_cycle_closures_v21` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `sale_deal_id` text UNIQUE,
  `sales_operation_id` integer,
  `handover_movement_id` integer,
  `sale_price_rial` integer DEFAULT 0 NOT NULL,
  `reconciled_rial` integer DEFAULT 0 NOT NULL,
  `plate_transfer_status` text NOT NULL,
  `legal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `deal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `close_reason` text DEFAULT 'فروش' NOT NULL,
  `closure_note` text,
  `snapshot_json` text NOT NULL,
  `closed_by_user_id` text,
  `closed_by` text NOT NULL,
  `closed_at` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sale_deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sales_operation_id`) REFERENCES `sales_operations`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`handover_movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`closed_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `vehicle_cycle_closures_v21_vehicle_idx`
ON `vehicle_cycle_closures_v21` (`vehicle_id`,`closed_at`);

-- Existing vehicles receive a legacy identity shell. Chassis is evidence only and is NOT promoted to VIN.
INSERT OR IGNORE INTO `vehicle_asset_identities`
  (`vehicle_id`,`legacy_chassis_number`,`engine_number`,`identity_status`,`identity_source`)
SELECT v.id,i.chassis_number,i.engine_number,
  CASE WHEN i.chassis_number IS NOT NULL AND trim(i.chassis_number)<>'' THEN 'میراثی؛ VIN نیازمند تأیید' ELSE 'نیازمند تکمیل' END,
  'backfill-0028'
FROM vehicles v
LEFT JOIN vehicle_identity_details i ON i.vehicle_id=v.id;

-- One compatibility cycle is created for each pre-existing vehicle. Future writes must create explicit cycles.
INSERT OR IGNORE INTO `vehicle_ownership_cycles`
  (`id`,`vehicle_id`,`cycle_number`,`cycle_type`,`opened_on`,`closed_on`,`status`,`created_by`)
SELECT 'LEGACY-CYCLE-' || v.id,
  v.id,
  1,
  CASE WHEN i.ownership_type='امانی' THEN 'امانی' ELSE 'میراثی' END,
  COALESCE(i.entry_date,substr(v.created_at,1,10),'1970-01-01'),
  CASE WHEN c.closed_at IS NOT NULL THEN substr(c.closed_at,1,10) ELSE NULL END,
  CASE WHEN c.closed_at IS NOT NULL OR v.sold=1 THEN 'بسته' ELSE 'فعال' END,
  'migration-0028'
FROM vehicles v
LEFT JOIN vehicle_identity_details i ON i.vehicle_id=v.id
LEFT JOIN vehicle_closures c ON c.vehicle_id=v.id;

-- Preserve the current/last plate as a temporal assignment. A completed closure ends its active interval.
INSERT OR IGNORE INTO `vehicle_plate_assignments`
  (`id`,`vehicle_id`,`ownership_cycle_id`,`plate_display`,`normalized_plate`,`valid_from`,`valid_to`,`status`,`assignment_reason`,`created_by`)
SELECT 'LEGACY-PLATE-' || v.id,
  v.id,
  'LEGACY-CYCLE-' || v.id,
  v.plate,
  replace(replace(replace(trim(v.plate),' ',''),'-',''),'ـ',''),
  COALESCE(i.entry_date,substr(v.created_at,1,10),'1970-01-01'),
  CASE WHEN c.closed_at IS NOT NULL THEN substr(c.closed_at,1,10) ELSE NULL END,
  CASE WHEN c.closed_at IS NOT NULL THEN 'فک‌شده' ELSE 'فعال' END,
  'backfill-current-plate',
  'migration-0028'
FROM vehicles v
LEFT JOIN vehicle_identity_details i ON i.vehicle_id=v.id
LEFT JOIN vehicle_closures c ON c.vehicle_id=v.id
WHERE v.plate IS NOT NULL AND trim(v.plate)<>'';

-- Attach existing deals/closures to the compatibility cycle without rewriting their canonical records.
INSERT OR IGNORE INTO `vehicle_deal_cycles` (`deal_id`,`ownership_cycle_id`)
SELECT d.id,'LEGACY-CYCLE-' || d.vehicle_id
FROM vehicle_deals d
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || d.vehicle_id;

INSERT OR IGNORE INTO `vehicle_closure_cycles` (`closure_id`,`ownership_cycle_id`)
SELECT c.id,'LEGACY-CYCLE-' || c.vehicle_id
FROM vehicle_closures c
JOIN vehicle_ownership_cycles oc ON oc.id='LEGACY-CYCLE-' || c.vehicle_id;

INSERT OR IGNORE INTO `vehicle_cycle_closures_v21`
  (`id`,`vehicle_id`,`ownership_cycle_id`,`sale_deal_id`,`sales_operation_id`,`handover_movement_id`,`sale_price_rial`,`reconciled_rial`,`plate_transfer_status`,`legal_obligation_open_count`,`deal_obligation_open_count`,`close_reason`,`closure_note`,`snapshot_json`,`closed_by_user_id`,`closed_by`,`closed_at`,`created_at`)
SELECT 'V21-' || c.id,c.vehicle_id,'LEGACY-CYCLE-' || c.vehicle_id,c.sale_deal_id,c.sales_operation_id,c.handover_movement_id,c.sale_price_rial,c.reconciled_rial,c.plate_transfer_status,c.legal_obligation_open_count,c.deal_obligation_open_count,'فروش',c.closure_note,c.snapshot_json,c.closed_by_user_id,c.closed_by,c.closed_at,c.created_at
FROM vehicle_closures c
JOIN vehicle_ownership_cycles oc ON oc.id='LEGACY-CYCLE-' || c.vehicle_id;

-- Conflicts are surfaced explicitly instead of guessed/merged.
CREATE VIEW IF NOT EXISTS `vehicle_active_plate_conflicts_v21` AS
SELECT normalized_plate,COUNT(*) AS active_assignment_count,GROUP_CONCAT(vehicle_id) AS vehicle_ids
FROM vehicle_plate_assignments
WHERE valid_to IS NULL AND status='فعال' AND trim(normalized_plate)<>''
GROUP BY normalized_plate
HAVING COUNT(*)>1;

CREATE VIEW IF NOT EXISTS `vehicle_active_alias_conflicts_v21` AS
SELECT alias,COUNT(*) AS active_alias_count,GROUP_CONCAT(vehicle_id) AS vehicle_ids
FROM vehicle_operational_aliases
WHERE valid_to IS NULL AND status='فعال'
GROUP BY alias
HAVING COUNT(DISTINCT vehicle_id)>1;

CREATE VIEW IF NOT EXISTS `vehicle_active_cycle_conflicts_v21` AS
SELECT vehicle_id,COUNT(*) AS active_cycle_count,GROUP_CONCAT(id) AS cycle_ids
FROM vehicle_ownership_cycles
WHERE closed_on IS NULL AND status='فعال'
GROUP BY vehicle_id
HAVING COUNT(*)>1;

CREATE VIEW IF NOT EXISTS `vehicle_identity_timeline_v21` AS
SELECT
  v.id AS vehicle_id,
  v.name AS vehicle_name,
  ai.full_vin,
  ai.vin_last9,
  oc.id AS ownership_cycle_id,
  oc.cycle_number,
  oc.cycle_type,
  oc.opened_on AS cycle_opened_on,
  oc.closed_on AS cycle_closed_on,
  pa.id AS plate_assignment_id,
  pa.plate_display,
  pa.normalized_plate,
  pa.middle_three,
  pa.iran_code,
  pa.plate_letter,
  pa.valid_from AS plate_valid_from,
  pa.valid_to AS plate_valid_to,
  oa.alias AS operational_alias,
  oa.alias_kind,
  oa.valid_from AS alias_valid_from,
  oa.valid_to AS alias_valid_to
FROM vehicles v
LEFT JOIN vehicle_asset_identities ai ON ai.vehicle_id=v.id
LEFT JOIN vehicle_ownership_cycles oc ON oc.vehicle_id=v.id
LEFT JOIN vehicle_plate_assignments pa ON pa.vehicle_id=v.id AND (pa.ownership_cycle_id=oc.id OR pa.ownership_cycle_id IS NULL)
LEFT JOIN vehicle_operational_aliases oa ON oa.vehicle_id=v.id AND (oa.ownership_cycle_id=oc.id OR oa.ownership_cycle_id IS NULL);

-- The legacy global plate uniqueness is incompatible with legal temporal plate reuse.
-- From this release onward collision prevention belongs to temporal assignments/resolution,
-- while vehicles.plate remains only a compatibility/current-display cache until all clients migrate.
DROP INDEX IF EXISTS `vehicles_plate_unique`;
