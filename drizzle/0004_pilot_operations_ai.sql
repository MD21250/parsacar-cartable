CREATE TABLE IF NOT EXISTS `work_orders` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `contractor` text NOT NULL,
  `service_type` text NOT NULL,
  `description` text NOT NULL,
  `assigned_by` text NOT NULL,
  `delivered_by` text,
  `due_at` text,
  `status` text DEFAULT 'ارجاع‌شده' NOT NULL,
  `quality_status` text DEFAULT 'بررسی‌نشده' NOT NULL,
  `notes` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `work_orders_vehicle_idx` ON `work_orders` (`vehicle_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ai_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `person_id` text NOT NULL,
  `role` text NOT NULL,
  `content` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ai_messages_person_idx` ON `ai_messages` (`person_id`,`created_at`);
