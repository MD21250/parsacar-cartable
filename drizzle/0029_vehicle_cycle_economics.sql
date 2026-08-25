-- Ownership-cycle economic/operational linkage.
-- Keeps legacy entity rows untouched and attaches them to a cycle through explicit bridges.

CREATE TABLE IF NOT EXISTS `vehicle_expense_cycles` (
  `expense_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`expense_id`) REFERENCES `vehicle_expenses`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `vehicle_expense_cycles_cycle_idx`
ON `vehicle_expense_cycles` (`ownership_cycle_id`,`expense_id`);

CREATE TABLE IF NOT EXISTS `supplier_invoice_cycles` (
  `invoice_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `supplier_invoice_cycles_cycle_idx`
ON `supplier_invoice_cycles` (`ownership_cycle_id`,`invoice_id`);

CREATE TABLE IF NOT EXISTS `inventory_movement_cycles` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `inventory_movement_cycles_cycle_idx`
ON `inventory_movement_cycles` (`ownership_cycle_id`,`movement_id`);

CREATE TABLE IF NOT EXISTS `financial_claim_cycles` (
  `claim_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`claim_id`) REFERENCES `financial_claims`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `financial_claim_cycles_cycle_idx`
ON `financial_claim_cycles` (`ownership_cycle_id`,`claim_id`);

CREATE TABLE IF NOT EXISTS `domain_record_cycles` (
  `domain_record_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `domain_record_cycles_cycle_idx`
ON `domain_record_cycles` (`ownership_cycle_id`,`domain_record_id`);

CREATE TABLE IF NOT EXISTS `vehicle_movement_cycles` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `vehicle_movement_cycles_cycle_idx`
ON `vehicle_movement_cycles` (`ownership_cycle_id`,`movement_id`);

CREATE TABLE IF NOT EXISTS `task_cycles` (
  `task_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS `task_cycles_cycle_idx`
ON `task_cycles` (`ownership_cycle_id`,`task_id`);

-- Existing live records belong to the compatibility cycle created in 0028.
INSERT OR IGNORE INTO `vehicle_expense_cycles` (`expense_id`,`ownership_cycle_id`)
SELECT e.id,'LEGACY-CYCLE-' || e.vehicle_id
FROM vehicle_expenses e
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || e.vehicle_id
WHERE e.vehicle_id IS NOT NULL;

INSERT OR IGNORE INTO `supplier_invoice_cycles` (`invoice_id`,`ownership_cycle_id`)
SELECT i.id,'LEGACY-CYCLE-' || i.vehicle_id
FROM supplier_invoices i
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || i.vehicle_id
WHERE i.vehicle_id IS NOT NULL;

INSERT OR IGNORE INTO `inventory_movement_cycles` (`movement_id`,`ownership_cycle_id`)
SELECT m.id,'LEGACY-CYCLE-' || m.vehicle_id
FROM inventory_movements m
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || m.vehicle_id
WHERE m.vehicle_id IS NOT NULL;

INSERT OR IGNORE INTO `financial_claim_cycles` (`claim_id`,`ownership_cycle_id`)
SELECT f.id,'LEGACY-CYCLE-' || f.vehicle_id
FROM financial_claims f
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || f.vehicle_id
WHERE f.vehicle_id IS NOT NULL;

INSERT OR IGNORE INTO `domain_record_cycles` (`domain_record_id`,`ownership_cycle_id`)
SELECT d.id,'LEGACY-CYCLE-' || d.vehicle_id
FROM domain_records d
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || d.vehicle_id
WHERE d.vehicle_id IS NOT NULL;

INSERT OR IGNORE INTO `vehicle_movement_cycles` (`movement_id`,`ownership_cycle_id`)
SELECT m.id,'LEGACY-CYCLE-' || m.vehicle_id
FROM vehicle_movements m
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || m.vehicle_id;

INSERT OR IGNORE INTO `task_cycles` (`task_id`,`ownership_cycle_id`)
SELECT t.id,'LEGACY-CYCLE-' || t.vehicle_id
FROM tasks t
JOIN vehicle_ownership_cycles c ON c.id='LEGACY-CYCLE-' || t.vehicle_id
WHERE t.vehicle_id IS NOT NULL;

CREATE VIEW IF NOT EXISTS `vehicle_cycle_profit_summary_v21` AS
SELECT
  c.id AS ownership_cycle_id,
  c.vehicle_id,
  v.name AS vehicle_name,
  c.cycle_number,
  c.cycle_type,
  c.opened_on,
  c.closed_on,
  COALESCE((SELECT SUM(d.total_price_rial)
    FROM vehicle_deals d
    JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
    WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='خرید خودرو'),0) AS purchase_price_rial,
  COALESCE((SELECT SUM(d.total_price_rial)
    FROM vehicle_deals d
    JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
    WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='فروش خودرو'),0) AS sale_base_rial,
  COALESCE((SELECT SUM(i.total_amount_rial)
    FROM supplier_invoices i
    JOIN supplier_invoice_cycles ic ON ic.invoice_id=i.id
    WHERE ic.ownership_cycle_id=c.id),0)
    + COALESCE((SELECT SUM(e.amount_rial)
      FROM vehicle_expenses e
      JOIN vehicle_expense_cycles ec ON ec.expense_id=e.id
      WHERE ec.ownership_cycle_id=c.id),0) AS direct_cost_rial,
  CASE WHEN c.cycle_type='امانی' THEN NULL ELSE
    COALESCE((SELECT SUM(d.total_price_rial)
      FROM vehicle_deals d
      JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
      WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='فروش خودرو'),0)
    - COALESCE((SELECT SUM(d.total_price_rial)
      FROM vehicle_deals d
      JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
      WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='خرید خودرو'),0)
    - COALESCE((SELECT SUM(i.total_amount_rial)
      FROM supplier_invoices i
      JOIN supplier_invoice_cycles ic ON ic.invoice_id=i.id
      WHERE ic.ownership_cycle_id=c.id),0)
    - COALESCE((SELECT SUM(e.amount_rial)
      FROM vehicle_expenses e
      JOIN vehicle_expense_cycles ec ON ec.expense_id=e.id
      WHERE ec.ownership_cycle_id=c.id),0)
  END AS provisional_profit_rial
FROM vehicle_ownership_cycles c
JOIN vehicles v ON v.id=c.vehicle_id;

-- Any non-null vehicle reference that is not cycle-linked is a migration/integration gap.
CREATE VIEW IF NOT EXISTS `vehicle_cycle_link_gaps_v21` AS
WITH `gap_part_1`(`entity_type`,`entity_id`,`vehicle_id`) AS (
SELECT 'vehicle_deal' AS entity_type,d.id AS entity_id,d.vehicle_id
FROM vehicle_deals d LEFT JOIN vehicle_deal_cycles x ON x.deal_id=d.id
WHERE d.vehicle_id IS NOT NULL AND x.deal_id IS NULL
UNION ALL
SELECT 'supplier_invoice',i.id,i.vehicle_id
FROM supplier_invoices i LEFT JOIN supplier_invoice_cycles x ON x.invoice_id=i.id
WHERE i.vehicle_id IS NOT NULL AND x.invoice_id IS NULL
UNION ALL
SELECT 'vehicle_expense',CAST(e.id AS TEXT),e.vehicle_id
FROM vehicle_expenses e LEFT JOIN vehicle_expense_cycles x ON x.expense_id=e.id
WHERE e.vehicle_id IS NOT NULL AND x.expense_id IS NULL
UNION ALL
SELECT 'inventory_movement',CAST(m.id AS TEXT),m.vehicle_id
FROM inventory_movements m LEFT JOIN inventory_movement_cycles x ON x.movement_id=m.id
WHERE m.vehicle_id IS NOT NULL AND x.movement_id IS NULL
)
SELECT * FROM `gap_part_1`
UNION ALL
SELECT 'financial_claim',f.id,f.vehicle_id
FROM financial_claims f LEFT JOIN financial_claim_cycles x ON x.claim_id=f.id
WHERE f.vehicle_id IS NOT NULL AND x.claim_id IS NULL
UNION ALL
SELECT 'domain_record',d.id,d.vehicle_id
FROM domain_records d LEFT JOIN domain_record_cycles x ON x.domain_record_id=d.id
WHERE d.vehicle_id IS NOT NULL AND x.domain_record_id IS NULL
UNION ALL
SELECT 'vehicle_movement',CAST(m.id AS TEXT),m.vehicle_id
FROM vehicle_movements m LEFT JOIN vehicle_movement_cycles x ON x.movement_id=m.id
WHERE x.movement_id IS NULL
UNION ALL
SELECT 'task',CAST(t.id AS TEXT),t.vehicle_id
FROM tasks t LEFT JOIN task_cycles x ON x.task_id=t.id
WHERE t.vehicle_id IS NOT NULL AND x.task_id IS NULL;
