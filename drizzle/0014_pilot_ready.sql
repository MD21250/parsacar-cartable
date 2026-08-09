CREATE TABLE IF NOT EXISTS `finance_transactions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `transaction_type` text NOT NULL,
  `amount_rial` integer,
  `vehicle_id` text,
  `counterparty` text,
  `source_account` text,
  `destination_account` text,
  `occurred_at` text NOT NULL,
  `tracking_ref` text,
  `bank_status` text DEFAULT 'نیازمند تطبیق' NOT NULL,
  `source_type` text DEFAULT 'ثبت دستی' NOT NULL,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `review_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `description` text,
  `attachment_id` text,
  `created_by` text NOT NULL,
  `updated_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `finance_transactions_date_idx`
ON `finance_transactions` (`occurred_at`,`transaction_type`);

CREATE INDEX IF NOT EXISTS `finance_transactions_vehicle_idx`
ON `finance_transactions` (`vehicle_id`,`occurred_at`);

CREATE INDEX IF NOT EXISTS `finance_transactions_review_idx`
ON `finance_transactions` (`bank_status`,`review_status`,`occurred_at`);
