-- Private master-data archive for controlled accounting/operations imports.
-- Additive, retry-safe, and deliberately separate from canonical financial truth.

CREATE TABLE IF NOT EXISTS `master_import_batches` (
  `id` text PRIMARY KEY NOT NULL,
  `source_name` text NOT NULL,
  `source_sha256` text NOT NULL UNIQUE,
  `source_object_key` text,
  `status` text NOT NULL DEFAULT 'آماده بازبینی',
  `curated_row_count` integer NOT NULL DEFAULT 0,
  `raw_sheet_count` integer NOT NULL DEFAULT 0,
  `curated_sheet_count` integer NOT NULL DEFAULT 0,
  `rules_json` text NOT NULL DEFAULT '{}',
  `created_by` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text
);

CREATE TABLE IF NOT EXISTS `master_import_rows` (
  `batch_id` text NOT NULL,
  `sheet_name` text NOT NULL,
  `row_number` integer NOT NULL,
  `source_hash` text NOT NULL,
  `record_state` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `payload_json` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`batch_id`,`sheet_name`,`row_number`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON UPDATE no action ON DELETE restrict
);

CREATE UNIQUE INDEX IF NOT EXISTS `master_import_rows_source_hash_unique`
  ON `master_import_rows` (`batch_id`,`source_hash`);
CREATE INDEX IF NOT EXISTS `master_import_rows_sheet_state_idx`
  ON `master_import_rows` (`batch_id`,`sheet_name`,`record_state`,`row_number`);

CREATE TABLE IF NOT EXISTS `master_import_sheet_stats` (
  `batch_id` text NOT NULL,
  `sheet_name` text NOT NULL,
  `classification` text NOT NULL,
  `row_count` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`batch_id`,`sheet_name`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON UPDATE no action ON DELETE restrict
);
