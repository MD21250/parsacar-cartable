-- Release 19: additive completion of self-service roles, task collaboration,
-- task attachments and the isolated technical work-order desk.
-- No existing record is deleted or overwritten.

ALTER TABLE `tasks` ADD COLUMN `collaborator` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `tasks_collaborator_idx` ON `tasks` (`collaborator`,`status`,`due_at`);
--> statement-breakpoint
INSERT OR IGNORE INTO `people` (`id`,`full_name`,`role`,`access_level`,`email`) VALUES
('abolfazl','ابوالفضل شاهرخی','همکار پروژه‌ای','self',NULL),
('yousef','یوسف ذوالفقاری','همکار پروژه‌ای','self',NULL),
('moslem','مسلم رضایی چگینی','مکانیک همکار','technical',NULL);
--> statement-breakpoint
INSERT OR IGNORE INTO `contact_entities`
(`id`,`display_name`,`entity_group`,`internal_person_id`,`identity_status`,`notes`,`active`)
VALUES
('internal-moslem','مسلم رضایی چگینی','پیمانکار فنی','moslem','تأییدشده','حساب داخلی کارتابل فنی؛ برای ارجاع دستورکار مکانیکی',1);
--> statement-breakpoint
INSERT OR IGNORE INTO `contact_services` (`contact_id`,`service_id`,`is_primary`,`notes`) VALUES
('internal-moslem','mechanical',1,'خدمت اصلی حساب فنی'),
('internal-moslem','electrical',0,'ارجاع در صورت نیاز'),
('internal-moslem','tires-suspension-oil',0,'ارجاع در صورت نیاز'),
('internal-moslem','parts',0,'خرید یا نصب قطعه در دستورکار فنی');
