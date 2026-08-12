-- Relationship graph for the reviewed master archive.
-- Additive and retry-safe. Imported financial evidence remains non-canonical.

CREATE TABLE IF NOT EXISTS `master_vehicle_registry` (
  `batch_id` text NOT NULL,
  `master_vehicle_id` text NOT NULL,
  `vehicle_file_id` text,
  `name` text NOT NULL,
  `plate` text,
  `model_year` integer,
  `color` text,
  `source_hash` text NOT NULL,
  `canonical_vehicle_id` text,
  `match_status` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `match_reason` text,
  `payload_json` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`batch_id`,`master_vehicle_id`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`canonical_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `master_vehicle_registry_canonical_idx`
ON `master_vehicle_registry` (`canonical_vehicle_id`,`match_status`);

CREATE TABLE IF NOT EXISTS `master_operational_events` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_sheet` text NOT NULL,
  `source_row_number` integer NOT NULL,
  `source_record_id` text,
  `occurred_on` text,
  `event_type` text NOT NULL,
  `description` text NOT NULL,
  `amount_rial` integer,
  `record_state` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `master_vehicle_id` text,
  `canonical_vehicle_id` text,
  `payload_json` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`batch_id`,`source_hash`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`canonical_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `master_operational_events_vehicle_date_idx`
ON `master_operational_events` (`canonical_vehicle_id`,`occurred_on`,`event_type`);

CREATE TABLE IF NOT EXISTS `master_event_people` (
  `event_id` text NOT NULL,
  `person_id` text NOT NULL,
  `person_name` text NOT NULL,
  `relation_role` text NOT NULL,
  `match_state` text NOT NULL DEFAULT 'قطعی از متن منبع',
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`event_id`,`person_id`,`relation_role`),
  FOREIGN KEY (`event_id`) REFERENCES `master_operational_events`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `master_event_people_person_idx`
ON `master_event_people` (`person_id`,`relation_role`,`match_state`);

CREATE TABLE IF NOT EXISTS `master_event_parts` (
  `event_id` text NOT NULL,
  `item_name` text NOT NULL,
  `quantity` real,
  `unit` text,
  `movement_type` text NOT NULL,
  `match_state` text NOT NULL DEFAULT 'قطعی از متن منبع',
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`event_id`,`item_name`,`movement_type`),
  FOREIGN KEY (`event_id`) REFERENCES `master_operational_events`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `master_event_parts_item_idx`
ON `master_event_parts` (`item_name`,`movement_type`);
