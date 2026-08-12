-- Domain event core for the six operational forms.
-- Additive and retry-safe: existing source submissions are preserved for review.

CREATE TABLE IF NOT EXISTS `domain_records` (
  `id` text PRIMARY KEY NOT NULL,
  `domain_type` text NOT NULL,
  `status` text NOT NULL,
  `vehicle_id` text,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `occurred_on` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `domain_records_vehicle_date_idx`
ON `domain_records` (`vehicle_id`,`occurred_on`,`domain_type`);

CREATE TABLE IF NOT EXISTS `domain_submission_routes` (
  `source_submission_id` text PRIMARY KEY NOT NULL,
  `form_type` text NOT NULL,
  `domain_record_id` text NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `daily_events` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `vehicle_id` text,
  `event_date` text NOT NULL,
  `work_done` text NOT NULL,
  `problems` text,
  `next_action` text,
  `follow_up_at` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `daily_event_tasks` (
  `daily_event_id` text NOT NULL,
  `task_id` integer NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`daily_event_id`,`task_id`),
  FOREIGN KEY (`daily_event_id`) REFERENCES `daily_events`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `inventory_item_registry` (
  `normalized_key` text PRIMARY KEY NOT NULL,
  `item_id` integer NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT
);

INSERT OR IGNORE INTO `inventory_item_registry` (`normalized_key`,`item_id`)
SELECT lower(trim(i.name)) || '|' || lower(trim(i.unit)), min(i.id)
FROM inventory_items i
GROUP BY lower(trim(i.name)), lower(trim(i.unit));

CREATE TABLE IF NOT EXISTS `inventory_movement_sources` (
  `source_submission_id` text PRIMARY KEY NOT NULL,
  `domain_record_id` text NOT NULL UNIQUE,
  `movement_id` integer NOT NULL UNIQUE,
  `work_order_id` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS `financial_claims` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `claim_type` text NOT NULL,
  `amount_rial` integer NOT NULL,
  `vehicle_id` text,
  `counterparty` text,
  `source_account` text,
  `destination_account` text,
  `tracking_ref` text,
  `description` text,
  `review_status` text DEFAULT 'نیازمند تطبیق' NOT NULL,
  `claimed_on` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `supplier_invoices` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `supplier_name` text NOT NULL,
  `invoice_number` text,
  `invoice_date` text NOT NULL,
  `total_amount_rial` integer NOT NULL,
  `settlement_status` text DEFAULT 'پرداخت‌نشده' NOT NULL,
  `description` text,
  `vehicle_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_lines` (
  `id` text PRIMARY KEY NOT NULL,
  `invoice_id` text NOT NULL,
  `description` text NOT NULL,
  `quantity` real DEFAULT 1 NOT NULL,
  `line_amount_rial` integer NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_deals` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `vehicle_id` text,
  `deal_kind` text NOT NULL,
  `counterparty` text NOT NULL,
  `total_price_rial` integer NOT NULL,
  `deposit_rial` integer,
  `commission_rial` integer,
  `delivery_status` text DEFAULT 'تحویل نشده' NOT NULL,
  `deal_date` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `deal_payment_schedules` (
  `id` text PRIMARY KEY NOT NULL,
  `deal_id` text NOT NULL,
  `schedule_text` text NOT NULL,
  `status` text DEFAULT 'نیازمند ساختاربندی' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `deal_checks` (
  `id` text PRIMARY KEY NOT NULL,
  `deal_id` text NOT NULL,
  `check_text` text NOT NULL,
  `status` text DEFAULT 'نیازمند ساختاربندی' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `deal_obligations` (
  `id` text PRIMARY KEY NOT NULL,
  `deal_id` text NOT NULL,
  `obligation_text` text NOT NULL,
  `status` text DEFAULT 'باز' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_movement_snapshots` (
  `source_submission_id` text PRIMARY KEY NOT NULL,
  `domain_record_id` text NOT NULL UNIQUE,
  `movement_id` integer NOT NULL UNIQUE,
  `odometer` integer,
  `documents_json` text NOT NULL,
  `equipment_json` text NOT NULL,
  `body_condition` text,
  `missing_items` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT
);

-- Existing generic forms remain untouched and enter a controlled review queue.
INSERT OR IGNORE INTO `domain_records`
(`id`,`domain_type`,`status`,`vehicle_id`,`created_by_user_id`,`created_by`,`occurred_on`,`created_at`,`updated_at`)
SELECT 'legacy-review:' || b.id,'legacy_review','نیازمند بازبینی',b.vehicle_id,b.created_by_user_id,b.created_by,b.entry_date,b.created_at,b.updated_at
FROM business_forms b
WHERE NOT EXISTS (SELECT 1 FROM domain_submission_routes r WHERE r.source_submission_id=b.id);

INSERT OR IGNORE INTO `domain_submission_routes`
(`source_submission_id`,`form_type`,`domain_record_id`,`created_at`)
SELECT b.id,b.form_type,'legacy-review:' || b.id,b.created_at
FROM business_forms b
WHERE NOT EXISTS (SELECT 1 FROM domain_submission_routes r WHERE r.source_submission_id=b.id);

