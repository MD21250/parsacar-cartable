CREATE TABLE IF NOT EXISTS `sales_operations` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `buyer_name` text NOT NULL,
  `buyer_mobile` text,
  `status` text DEFAULT 'پیگیری' NOT NULL,
  `plate_transfer_status` text DEFAULT 'باز' NOT NULL,
  `delivery_status` text DEFAULT 'تحویل‌نشده' NOT NULL,
  `next_follow_up_at` text,
  `notes` text,
  `created_by` text NOT NULL,
  `updated_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `sales_operations_vehicle_idx`
ON `sales_operations` (`vehicle_id`,`status`,`updated_at`);

CREATE INDEX IF NOT EXISTS `sales_operations_followup_idx`
ON `sales_operations` (`status`,`next_follow_up_at`);
