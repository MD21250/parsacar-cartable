-- Release 18.0: additive notification, finance collaboration and controlled-action workflow.
-- Existing operational and accounting records are not overwritten or deleted.

CREATE TABLE IF NOT EXISTS `app_notifications` (
  `id` text PRIMARY KEY NOT NULL,
  `target_user_id` text NOT NULL,
  `actor_user_id` text,
  `event_type` text NOT NULL,
  `title` text NOT NULL,
  `body` text NOT NULL,
  `link_url` text,
  `entity_type` text,
  `entity_id` text,
  `read_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`target_user_id`) REFERENCES `people`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`actor_user_id`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `app_notifications_target_idx`
ON `app_notifications` (`target_user_id`,`read_at`,`created_at`);

CREATE INDEX IF NOT EXISTS `app_notifications_entity_idx`
ON `app_notifications` (`entity_type`,`entity_id`);

CREATE TABLE IF NOT EXISTS `finance_questions` (
  `id` text PRIMARY KEY NOT NULL,
  `transaction_id` integer NOT NULL,
  `asked_by` text NOT NULL,
  `assigned_to` text NOT NULL,
  `question` text NOT NULL,
  `answer` text,
  `status` text DEFAULT 'باز' NOT NULL,
  `answered_by` text,
  `answered_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`asked_by`) REFERENCES `people`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`assigned_to`) REFERENCES `people`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`answered_by`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `finance_questions_transaction_idx`
ON `finance_questions` (`transaction_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `finance_questions_assignee_idx`
ON `finance_questions` (`assigned_to`,`status`,`created_at`);

CREATE TABLE IF NOT EXISTS `finance_transaction_details` (
  `transaction_id` integer PRIMARY KEY NOT NULL,
  `economic_purpose` text,
  `service_category` text,
  `settlement_period` text,
  `payment_method` text,
  `document_status` text DEFAULT 'بدون سند' NOT NULL,
  `supplier_message_ref` text,
  `sepidar_account_code` text,
  `sepidar_party_code` text,
  `raw_description` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS `finance_transaction_details_control_idx`
ON `finance_transaction_details` (`document_status`,`settlement_period`,`service_category`);

CREATE TABLE IF NOT EXISTS `action_drafts` (
  `id` text PRIMARY KEY NOT NULL,
  `created_by` text NOT NULL,
  `source_type` text NOT NULL,
  `source_ref` text,
  `action_type` text NOT NULL,
  `title` text NOT NULL,
  `payload_json` text NOT NULL,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `status` text DEFAULT 'پیش‌نویس' NOT NULL,
  `confirmed_by` text,
  `confirmed_at` text,
  `created_entity_type` text,
  `created_entity_id` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`created_by`) REFERENCES `people`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`confirmed_by`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `action_drafts_creator_idx`
ON `action_drafts` (`created_by`,`status`,`created_at`);

CREATE TABLE IF NOT EXISTS `sepidar_export_batches` (
  `id` text PRIMARY KEY NOT NULL,
  `exported_by` text NOT NULL,
  `row_count` integer NOT NULL,
  `confirmed_row_count` integer NOT NULL,
  `control_total_rial` integer NOT NULL,
  `filter_json` text NOT NULL,
  `sha256` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`exported_by`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `sepidar_export_batches_created_idx`
ON `sepidar_export_batches` (`created_at`);

INSERT OR IGNORE INTO `people` (`id`,`full_name`,`role`,`access_level`,`email`) VALUES
('amir','امیر ذوالفقاری','کارمند مجموعه','self',NULL),
('dariush','داریوش سعادتی','کارمند مجموعه','self',NULL);
