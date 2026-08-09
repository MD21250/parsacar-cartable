CREATE TABLE IF NOT EXISTS `auth_users` (
  `username` text PRIMARY KEY NOT NULL,
  `person_id` text NOT NULL,
  `password_salt` text NOT NULL,
  `password_hash` text NOT NULL,
  `active` integer DEFAULT true NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `token_hash` text PRIMARY KEY NOT NULL,
  `person_id` text NOT NULL,
  `expires_at` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `auth_sessions_expiry_idx` ON `auth_sessions` (`expires_at`);
--> statement-breakpoint
INSERT OR IGNORE INTO people (id,full_name,role,access_level,email) VALUES
('pejman','پژمان آقمیان','مدیر مجموعه','full',NULL),
('mobin','مبین داس‌دار','مدیر اجرایی','full',NULL),
('alireza','علیرضا محمودی','مسئول فروش و عملیات','operations_no_finance',NULL),
('zahra','زهرا نوعی','کنترل و گزارش مالی','finance',NULL);
-- Authentication credentials are created interactively by
-- tools/activate-employee-accounts.mjs and are never stored in source control.
