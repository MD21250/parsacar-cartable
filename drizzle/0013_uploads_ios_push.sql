CREATE TABLE IF NOT EXISTS `push_subscriptions` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `endpoint` text NOT NULL UNIQUE,
  `p256dh` text NOT NULL,
  `auth` text NOT NULL,
  `device_label` text,
  `active` integer DEFAULT 1 NOT NULL,
  `last_success_at` text,
  `failure_count` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`,`active`);

CREATE TABLE IF NOT EXISTS `notification_rules` (
  `rule_key` text PRIMARY KEY NOT NULL,
  `target_user_id` text NOT NULL,
  `local_time` text NOT NULL,
  `title` text NOT NULL,
  `body` text NOT NULL,
  `urgency` text DEFAULT 'normal' NOT NULL,
  `enabled` integer DEFAULT 1 NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS `notification_rules_due_idx` ON `notification_rules` (`target_user_id`,`local_time`,`enabled`);

CREATE TABLE IF NOT EXISTS `push_notification_dispatches` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `rule_key` text NOT NULL,
  `local_date` text NOT NULL,
  `subscription_id` text NOT NULL,
  `http_status` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE(`rule_key`,`local_date`,`subscription_id`)
);

INSERT INTO `notification_rules` (`rule_key`,`target_user_id`,`local_time`,`title`,`body`,`urgency`,`enabled`) VALUES
('pejman-0900','pejman','09:00','پیگیری و ارجاع کارهای امروز','کارهای امروز را مرور کنید، مسئول‌ها را مشخص کنید و موارد مهم را ارجاع دهید.','normal',1),
('pejman-1200','pejman','12:00','ثبت تراکنش‌های بانکی','تراکنش‌های بانکی انجام‌شده تا این ساعت را ثبت یا برای ثبت آماده کنید.','normal',1),
('pejman-1500','pejman','15:00','پیگیری کارهای امروز','وضعیت کارهای باز امروز و خودروهای در حال پیگیری را کنترل کنید.','normal',1),
('pejman-1630','pejman','16:30','شروع برنامه‌ریزی کارهای فردا','کارهای فردا، مسئول هر کار و پیگیری‌های لازم را مشخص کنید.','normal',1),
('pejman-1800','pejman','18:00','🔴 هشدار مهم — ثبت تراکنش‌های امروز','تمام تراکنش‌های انجام‌شده امروز را ثبت و کنترل کنید.','high',1),
('pejman-1900','pejman','19:00','آخرین یادآوری امروز','برنامه فردا و ثبت‌های بانکی امروز را یک بار نهایی کنترل کنید.','normal',1)
ON CONFLICT(`rule_key`) DO UPDATE SET local_time=excluded.local_time,title=excluded.title,body=excluded.body,urgency=excluded.urgency,enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP;
