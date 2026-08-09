CREATE TABLE IF NOT EXISTS `contact_entities` (
  `id` text PRIMARY KEY NOT NULL,
  `display_name` text NOT NULL,
  `entity_group` text NOT NULL,
  `internal_person_id` text,
  `mobile` text,
  `national_id` text,
  `identity_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `notes` text,
  `active` integer DEFAULT true NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`internal_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `contact_entities_group_idx` ON `contact_entities` (`entity_group`,`active`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `service_catalog` (
  `id` text PRIMARY KEY NOT NULL,
  `title` text NOT NULL,
  `category` text NOT NULL,
  `requires_vehicle` integer DEFAULT true NOT NULL,
  `active` integer DEFAULT true NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO `service_catalog` (`id`,`title`,`category`,`sort_order`) VALUES
('mechanical','مکانیکی و سرویس','فنی',10),
('body-chassis','صافکاری و شاسی','بدنه',20),
('paint-polish','نقاشی، لیسه و پولیش','بدنه',30),
('electrical','برق، دزدگیر و تجهیزات','فنی',40),
('upholstery','تودوزی و صندلی','کابین',50),
('tires-suspension-oil','لاستیک، جلوبندی و تعویض روغن','فنی',60),
('bumper-light-glass','سپر، چراغ، شیشه و بدنه','بدنه',70),
('carwash','کارواش و نظافت','نظافت',80),
('parts','خرید و نصب قطعه','قطعات',90),
('admin-plate','امور اداری و تعویض پلاک','اداری',100);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `contact_services` (
  `contact_id` text NOT NULL,
  `service_id` text NOT NULL,
  `is_primary` integer DEFAULT false NOT NULL,
  `notes` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`contact_id`,`service_id`),
  FOREIGN KEY (`contact_id`) REFERENCES `contact_entities`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`service_id`) REFERENCES `service_catalog`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `vehicle_identity_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `event_type` text NOT NULL,
  `old_value` text,
  `new_value` text NOT NULL,
  `effective_at` text,
  `source_type` text,
  `source_ref` text,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `review_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `recorded_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `vehicle_identity_events_vehicle_idx` ON `vehicle_identity_events` (`vehicle_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `record_sources` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `source_type` text NOT NULL,
  `source_ref` text,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `review_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `registered_by` text NOT NULL,
  `registered_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `record_sources_entity_idx` ON `record_sources` (`entity_type`,`entity_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `legal_obligations` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `obligation_type` text NOT NULL,
  `amount_rial` integer,
  `responsible_person` text,
  `due_at` text,
  `document_attachment_id` text,
  `status` text DEFAULT 'باز' NOT NULL,
  `notes` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action,
  FOREIGN KEY (`document_attachment_id`) REFERENCES `attachments`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `legal_obligations_due_idx` ON `legal_obligations` (`status`,`due_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `operational_reminders` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `reminder_type` text NOT NULL,
  `due_at` text NOT NULL,
  `assigned_to` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `payload_json` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `operational_reminders_due_idx` ON `operational_reminders` (`status`,`due_at`);
