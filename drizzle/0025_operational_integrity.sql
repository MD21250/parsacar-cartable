-- Release 19.4 operational integrity layer.
-- Additive and retry-safe: no production row is deleted or rewritten.

CREATE TABLE IF NOT EXISTS `daily_event_contexts` (
  `daily_event_id` text PRIMARY KEY NOT NULL,
  `day_status` text DEFAULT 'روز کاری' NOT NULL,
  `activity_type` text DEFAULT 'سایر' NOT NULL,
  `performed_by` text NOT NULL,
  `external_party` text,
  `external_role` text,
  `delivered_by` text,
  `handed_to` text,
  `invoice_ref` text,
  `cost_status` text DEFAULT 'بدون هزینه' NOT NULL,
  `payment_status` text DEFAULT 'بدون پرداخت' NOT NULL,
  `return_status` text DEFAULT 'موضوع بازگشت ندارد' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`daily_event_id`) REFERENCES `daily_events`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `daily_event_contexts_performer_idx`
ON `daily_event_contexts` (`performed_by`,`activity_type`);

CREATE TABLE IF NOT EXISTS `inventory_balance_audits` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `movement_id` integer NOT NULL UNIQUE,
  `item_id` integer NOT NULL,
  `balance_before` real NOT NULL,
  `quantity_delta` real NOT NULL,
  `balance_after` real NOT NULL,
  `reason` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `inventory_balance_audits_item_idx`
ON `inventory_balance_audits` (`item_id`,`created_at`);

CREATE TABLE IF NOT EXISTS `vehicle_movement_contexts` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `direction` text NOT NULL,
  `fuel_level` text DEFAULT 'نامشخص' NOT NULL,
  `delivered_by` text,
  `received_by` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_identity_details` (
  `vehicle_id` text PRIMARY KEY NOT NULL,
  `chassis_number` text,
  `engine_number` text,
  `ownership_type` text DEFAULT 'نامشخص' NOT NULL,
  `entry_date` text,
  `title_document_status` text DEFAULT 'نامشخص' NOT NULL,
  `power_of_attorney_status` text DEFAULT 'نامشخص' NOT NULL,
  `inspection_status` text DEFAULT 'نامشخص' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_controls` (
  `invoice_id` text PRIMARY KEY NOT NULL,
  `bank_reconciliation_status` text DEFAULT 'نیازمند تطبیق' NOT NULL,
  `allocation_status` text DEFAULT 'نیازمند کنترل تخصیص' NOT NULL,
  `confirmed_transaction_id` integer,
  `confirmed_by` text,
  `confirmed_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`confirmed_transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_amount_details` (
  `invoice_id` text PRIMARY KEY NOT NULL,
  `subtotal_rial` integer NOT NULL,
  `vat_rial` integer DEFAULT 0 NOT NULL,
  `discount_rial` integer DEFAULT 0 NOT NULL,
  `allocation_scope` text DEFAULT 'نیازمند تعیین' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `financial_reconciliation_links` (
  `id` text PRIMARY KEY NOT NULL,
  `finance_transaction_id` integer NOT NULL,
  `source_entity_type` text NOT NULL,
  `source_entity_id` text NOT NULL,
  `applied_amount_rial` integer NOT NULL,
  `match_state` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `reason` text,
  `created_by` text NOT NULL,
  `confirmed_by` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`finance_transaction_id`,`source_entity_type`,`source_entity_id`),
  FOREIGN KEY (`finance_transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `financial_reconciliation_links_source_idx`
ON `financial_reconciliation_links` (`source_entity_type`,`source_entity_id`,`match_state`);

CREATE TABLE IF NOT EXISTS `bank_transaction_fingerprints` (
  `fingerprint` text PRIMARY KEY NOT NULL,
  `finance_transaction_id` integer NOT NULL UNIQUE,
  `source_account` text,
  `destination_account` text,
  `occurred_at` text NOT NULL,
  `amount_rial` integer NOT NULL,
  `tracking_ref` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`finance_transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE RESTRICT
);

CREATE VIEW IF NOT EXISTS `vehicle_profit_summary_v19` AS
SELECT
  v.id AS vehicle_id,
  v.name AS vehicle_name,
  v.plate,
  COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='خرید خودرو'),0) AS purchase_price_rial,
  COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='فروش خودرو'),0) AS sale_base_rial,
  COALESCE((SELECT SUM(i.total_amount_rial) FROM supplier_invoices i WHERE i.vehicle_id=v.id),0)
    + COALESCE((SELECT SUM(e.amount_rial) FROM vehicle_expenses e WHERE e.vehicle_id=v.id),0) AS direct_cost_rial,
  COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='فروش خودرو'),0)
    - COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='خرید خودرو'),0)
    - COALESCE((SELECT SUM(i.total_amount_rial) FROM supplier_invoices i WHERE i.vehicle_id=v.id),0)
    - COALESCE((SELECT SUM(e.amount_rial) FROM vehicle_expenses e WHERE e.vehicle_id=v.id),0) AS provisional_profit_rial
FROM vehicles v;
