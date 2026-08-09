-- Release 19.1: repair the structured forms center on production databases
-- whose schema predates Wrangler migration history.
-- Additive and idempotent: no existing row is deleted or overwritten.

CREATE TABLE IF NOT EXISTS `business_forms` (
  `id` text PRIMARY KEY NOT NULL,
  `form_type` text NOT NULL,
  `entry_date` text NOT NULL,
  `vehicle_id` text,
  `title` text NOT NULL,
  `payload_json` text NOT NULL,
  `status` text DEFAULT 'ثبت‌شده' NOT NULL,
  `source_type` text DEFAULT 'ثبت مستقیم' NOT NULL,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `business_forms_type_date_idx`
ON `business_forms` (`form_type`,`entry_date`,`created_at`);

CREATE INDEX IF NOT EXISTS `business_forms_vehicle_idx`
ON `business_forms` (`vehicle_id`,`form_type`,`entry_date`);

CREATE INDEX IF NOT EXISTS `business_forms_creator_idx`
ON `business_forms` (`created_by_user_id`,`form_type`,`created_at`);

INSERT OR IGNORE INTO `business_forms`
(`id`,`form_type`,`entry_date`,`vehicle_id`,`title`,`payload_json`,`status`,`source_type`,`created_by_user_id`,`created_by`,`created_at`,`updated_at`)
SELECT
  'legacy-daily-' || CAST(r.id AS TEXT),
  'daily_almanac',
  r.report_date,
  r.vehicle_id,
  'سالنامه و گزارش روزانه',
  json_object('workDone',r.raw_text,'legacyReportId',r.id),
  r.status,
  'گزارش روزانه نسخه قبلی',
  (SELECT p.id FROM people p WHERE p.full_name=r.reporter LIMIT 1),
  r.reporter,
  r.created_at,
  r.updated_at
FROM daily_reports r;

INSERT OR IGNORE INTO `business_forms`
(`id`,`form_type`,`entry_date`,`vehicle_id`,`title`,`payload_json`,`status`,`source_type`,`created_by_user_id`,`created_by`,`created_at`,`updated_at`)
SELECT
  'legacy-parts-' || CAST(m.id AS TEXT),
  'parts_movement',
  substr(m.created_at,1,10),
  m.vehicle_id,
  'گردش قطعه · ' || i.name,
  json_object('itemName',i.name,'movementType',m.movement_type,'quantity',m.quantity,'unit',i.unit,'note',COALESCE(m.note,''),'legacyMovementId',m.id),
  'ثبت‌شده',
  'گردش انبار نسخه قبلی',
  (SELECT p.id FROM people p WHERE p.full_name=m.performed_by LIMIT 1),
  m.performed_by,
  m.created_at,
  m.created_at
FROM inventory_movements m
JOIN inventory_items i ON i.id=m.item_id;

INSERT OR IGNORE INTO `business_forms`
(`id`,`form_type`,`entry_date`,`vehicle_id`,`title`,`payload_json`,`status`,`source_type`,`created_by_user_id`,`created_by`,`created_at`,`updated_at`)
SELECT
  'legacy-intake-' || CAST(i.id AS TEXT),
  'vehicle_handover',
  substr(i.created_at,1,10),
  i.vehicle_id,
  'ورود خودرو و کنترل مدارک و لوازم',
  json_object('direction','ورود خودرو','counterparty',i.seller_name,'registrationDocument',i.registration_document,'vehicleCard',i.vehicle_card,'insuranceDocument',i.insurance_document,'jack',i.jack,'wheelWrench',i.wheel_wrench,'jackRod',i.jack_rod,'spareTire',i.spare_tire,'bodyCondition',COALESCE(i.notes,''),'legacyIntakeId',i.id),
  i.readiness_status,
  'پذیرش خودرو نسخه قبلی',
  (SELECT p.id FROM people p WHERE p.full_name=i.created_by LIMIT 1),
  i.created_by,
  i.created_at,
  i.updated_at
FROM vehicle_intakes i;
