-- Actionable review center for uncertain master-data relationships.
-- Source evidence remains immutable; decisions are additive and audited.

CREATE TABLE IF NOT EXISTS `master_review_cases` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_entity_type` text NOT NULL,
  `source_entity_id` text NOT NULL,
  `category` text NOT NULL,
  `subject` text NOT NULL,
  `summary` text NOT NULL,
  `status` text NOT NULL DEFAULT 'باز',
  `priority` text NOT NULL DEFAULT 'عادی',
  `assigned_to` text,
  `resolution_json` text NOT NULL DEFAULT '{}',
  `version` integer NOT NULL DEFAULT 0,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`batch_id`,`source_hash`,`category`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`assigned_to`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `master_review_cases_queue_idx`
ON `master_review_cases` (`status`,`category`,`priority`,`updated_at`);

CREATE TABLE IF NOT EXISTS `master_review_decisions` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL,
  `actor_id` text NOT NULL,
  `actor_name` text NOT NULL,
  `action` text NOT NULL,
  `note` text,
  `before_json` text NOT NULL,
  `after_json` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`case_id`) REFERENCES `master_review_cases`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`actor_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `master_review_decisions_case_idx`
ON `master_review_decisions` (`case_id`,`created_at`);
