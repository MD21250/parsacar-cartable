CREATE TABLE IF NOT EXISTS `vehicle_expenses` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text,
  `title` text NOT NULL,
  `expense_type` text NOT NULL DEFAULT 'خدمات',
  `amount_rial` integer,
  `expense_date` text,
  `counterparty` text,
  `payment_status` text NOT NULL DEFAULT 'ثبت‌شده',
  `document_status` text NOT NULL DEFAULT 'بدون مدرک',
  `description` text,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`)
);

CREATE INDEX IF NOT EXISTS `vehicle_expenses_vehicle_idx` ON `vehicle_expenses` (`vehicle_id`);
CREATE INDEX IF NOT EXISTS `vehicle_expenses_date_idx` ON `vehicle_expenses` (`expense_date`);
CREATE INDEX IF NOT EXISTS `vehicle_expenses_status_idx` ON `vehicle_expenses` (`payment_status`, `document_status`);
