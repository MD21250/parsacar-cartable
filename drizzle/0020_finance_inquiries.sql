-- Independent finance inquiry cases for incomplete, historic, or not-yet-recorded data.
-- This migration is additive, idempotent, and does not modify existing finance records.

CREATE TABLE IF NOT EXISTS `finance_inquiries` (
  `id` text PRIMARY KEY NOT NULL,
  `asked_by` text NOT NULL,
  `subject` text NOT NULL,
  `category` text DEFAULT 'سایر' NOT NULL,
  `vehicle_id` text,
  `vehicle_hint` text,
  `transaction_id` integer,
  `transaction_hint` text,
  `counterparty` text,
  `amount_rial` integer,
  `occurred_on` text,
  `status` text DEFAULT 'پیش‌نویس' NOT NULL,
  `priority` text DEFAULT 'عادی' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `closed_at` text,
  FOREIGN KEY (`asked_by`) REFERENCES `people`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `finance_inquiries_asker_idx`
ON `finance_inquiries` (`asked_by`,`status`,`updated_at`);

CREATE INDEX IF NOT EXISTS `finance_inquiries_vehicle_idx`
ON `finance_inquiries` (`vehicle_id`,`updated_at`);

CREATE INDEX IF NOT EXISTS `finance_inquiries_transaction_idx`
ON `finance_inquiries` (`transaction_id`,`updated_at`);

CREATE TABLE IF NOT EXISTS `finance_inquiry_recipients` (
  `inquiry_id` text NOT NULL,
  `user_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`inquiry_id`,`user_id`),
  FOREIGN KEY (`inquiry_id`) REFERENCES `finance_inquiries`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `finance_inquiry_recipients_user_idx`
ON `finance_inquiry_recipients` (`user_id`,`created_at`);

CREATE TABLE IF NOT EXISTS `finance_inquiry_messages` (
  `id` text PRIMARY KEY NOT NULL,
  `inquiry_id` text NOT NULL,
  `author_id` text NOT NULL,
  `body` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`inquiry_id`) REFERENCES `finance_inquiries`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`author_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE INDEX IF NOT EXISTS `finance_inquiry_messages_case_idx`
ON `finance_inquiry_messages` (`inquiry_id`,`created_at`);
