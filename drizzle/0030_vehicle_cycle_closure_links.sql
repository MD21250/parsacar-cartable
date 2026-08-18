-- Scope closure dependencies to ownership cycles and harden VIN validation.

CREATE TABLE IF NOT EXISTS `legal_obligation_cycles` (
  `legal_obligation_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`legal_obligation_id`) REFERENCES `legal_obligations`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `legal_obligation_cycles_cycle_idx`
ON `legal_obligation_cycles` (`ownership_cycle_id`,`legal_obligation_id`);

CREATE TABLE IF NOT EXISTS `sales_operation_cycles` (
  `sales_operation_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`sales_operation_id`) REFERENCES `sales_operations`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `sales_operation_cycles_cycle_idx`
ON `sales_operation_cycles` (`ownership_cycle_id`,`sales_operation_id`);

INSERT OR IGNORE INTO `legal_obligation_cycles` (`legal_obligation_id`,`ownership_cycle_id`)
SELECT l.id,'LEGACY-CYCLE-' || l.vehicle_id
FROM legal_obligations l
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || l.vehicle_id;

INSERT OR IGNORE INTO `sales_operation_cycles` (`sales_operation_id`,`ownership_cycle_id`)
SELECT s.id,'LEGACY-CYCLE-' || s.vehicle_id
FROM sales_operations s
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || s.vehicle_id;

-- VIN format enforcement also lives in D1, not only application code.
CREATE TRIGGER IF NOT EXISTS `vehicle_asset_identity_vin_insert_guard`
BEFORE INSERT ON `vehicle_asset_identities`
WHEN NEW.full_vin IS NOT NULL AND (
  length(trim(NEW.full_vin))<>17 OR
  instr(trim(NEW.full_vin),' ')>0 OR
  upper(trim(NEW.full_vin)) GLOB '*[IOQ]*'
)
BEGIN
  SELECT RAISE(ABORT,'invalid full VIN');
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_asset_identity_vin_update_guard`
BEFORE UPDATE OF full_vin ON `vehicle_asset_identities`
WHEN NEW.full_vin IS NOT NULL AND (
  length(trim(NEW.full_vin))<>17 OR
  instr(trim(NEW.full_vin),' ')>0 OR
  upper(trim(NEW.full_vin)) GLOB '*[IOQ]*'
)
BEGIN
  SELECT RAISE(ABORT,'invalid full VIN');
END;

CREATE VIEW IF NOT EXISTS `vehicle_closure_link_gaps_v21` AS
SELECT 'legal_obligation' AS entity_type,CAST(l.id AS TEXT) AS entity_id,l.vehicle_id
FROM legal_obligations l
LEFT JOIN legal_obligation_cycles x ON x.legal_obligation_id=l.id
WHERE x.legal_obligation_id IS NULL
UNION ALL
SELECT 'sales_operation',CAST(s.id AS TEXT),s.vehicle_id
FROM sales_operations s
LEFT JOIN sales_operation_cycles x ON x.sales_operation_id=s.id
WHERE x.sales_operation_id IS NULL;
