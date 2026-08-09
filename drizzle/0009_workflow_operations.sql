CREATE TABLE IF NOT EXISTS `work_order_links` (
  `work_order_id` integer PRIMARY KEY NOT NULL,
  `contractor_contact_id` text,
  `service_id` text,
  `movement_id` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`contractor_contact_id`) REFERENCES `contact_entities`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`service_id`) REFERENCES `service_catalog`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `work_order_links_contractor_idx`
ON `work_order_links` (`contractor_contact_id`);

CREATE TABLE IF NOT EXISTS `work_order_updates` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `work_order_id` integer NOT NULL,
  `status` text NOT NULL,
  `progress_percent` integer,
  `note` text,
  `next_follow_up_at` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS `work_order_updates_order_idx`
ON `work_order_updates` (`work_order_id`,`created_at`);

CREATE TABLE IF NOT EXISTS `quality_checks` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `work_order_id` integer NOT NULL,
  `result` text NOT NULL,
  `checklist_json` text,
  `notes` text,
  `checked_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS `quality_checks_order_idx`
ON `quality_checks` (`work_order_id`,`created_at`);

CREATE TABLE IF NOT EXISTS `inventory_item_sources` (
  `item_id` integer PRIMARY KEY NOT NULL,
  `supplier_contact_id` text,
  `part_number` text,
  `location_label` text,
  `notes` text,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`supplier_contact_id`) REFERENCES `contact_entities`(`id`) ON DELETE SET NULL
);
