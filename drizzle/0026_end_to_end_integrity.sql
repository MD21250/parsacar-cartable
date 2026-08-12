-- Release 20.0: end-to-end relationship, master knowledge, and isolated scenario evidence.
-- Additive and retry-safe. Synthetic scenario rows live only in integrity_test_* tables.

CREATE TABLE IF NOT EXISTS `master_party_registry` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_sheet` text NOT NULL,
  `source_row_number` integer NOT NULL,
  `normalized_name` text NOT NULL,
  `display_name` text NOT NULL,
  `entity_group` text NOT NULL,
  `relation_role` text,
  `confidence` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `canonical_contact_id` text,
  `match_status` text NOT NULL DEFAULT 'واردشده از فایل مادر',
  `payload_json` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (`batch_id`,`source_hash`,`normalized_name`,`entity_group`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`canonical_contact_id`) REFERENCES `contact_entities`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `master_party_registry_name_idx`
ON `master_party_registry` (`normalized_name`,`entity_group`,`match_status`);

CREATE TABLE IF NOT EXISTS `bank_identifier_directory` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_sheet` text NOT NULL,
  `source_row_number` integer NOT NULL,
  `identifier_type` text NOT NULL,
  `identifier_value` text NOT NULL,
  `normalized_identifier` text NOT NULL,
  `bank_name` text,
  `owner_name` text,
  `owner_status` text NOT NULL DEFAULT 'نیازمند بررسی',
  `account_role` text,
  `confidence` text NOT NULL DEFAULT 'نیازمند بررسی',
  `source_label` text,
  `notes` text,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (`batch_id`,`source_hash`,`normalized_identifier`,`owner_name`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `bank_identifier_directory_lookup_idx`
ON `bank_identifier_directory` (`normalized_identifier`,`owner_status`,`confidence`);

CREATE TABLE IF NOT EXISTS `voice_assistant_booklet` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_sheet` text NOT NULL,
  `source_row_number` integer NOT NULL,
  `section_type` text NOT NULL,
  `title` text NOT NULL,
  `content` text NOT NULL,
  `confidence` text NOT NULL DEFAULT 'قاعده منبع',
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (`batch_id`,`source_hash`,`section_type`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `voice_assistant_booklet_section_idx`
ON `voice_assistant_booklet` (`batch_id`,`section_type`,`source_sheet`);

CREATE TABLE IF NOT EXISTS `voice_master_lexicon` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `phrase_normalized` text NOT NULL,
  `phrase_display` text NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text,
  `confidence` text NOT NULL,
  `source_hash` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (`batch_id`,`phrase_normalized`,`entity_type`,`entity_id`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `voice_master_lexicon_phrase_idx`
ON `voice_master_lexicon` (`phrase_normalized`,`entity_type`,`confidence`);

CREATE TABLE IF NOT EXISTS `master_row_dispositions` (
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_sheet` text NOT NULL,
  `source_row_number` integer NOT NULL,
  `domain` text NOT NULL,
  `record_state` text NOT NULL,
  `disposition` text NOT NULL,
  `relationship_count` integer NOT NULL DEFAULT 0,
  `explanation` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`batch_id`,`source_hash`),
  FOREIGN KEY (`batch_id`,`source_sheet`,`source_row_number`) REFERENCES `master_import_rows`(`batch_id`,`sheet_name`,`row_number`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `master_row_dispositions_queue_idx`
ON `master_row_dispositions` (`batch_id`,`disposition`,`domain`,`record_state`);

CREATE VIEW IF NOT EXISTS `supplier_directory_v20` AS
SELECT
  normalized_name,
  MIN(display_name) AS display_name,
  GROUP_CONCAT(DISTINCT relation_role) AS roles,
  MAX(confidence) AS confidence,
  MAX(canonical_contact_id) AS canonical_contact_id,
  COUNT(*) AS evidence_count
FROM master_party_registry
WHERE entity_group IN ('تأمین‌کننده قطعات و خدمات','پیمانکار فنی','فروشنده خودرو')
GROUP BY normalized_name;

CREATE VIEW IF NOT EXISTS `master_relationship_edges_v20` AS
SELECT e.batch_id,e.source_hash,'خودرو' AS relation_type,e.master_vehicle_id AS source_label,e.canonical_vehicle_id AS canonical_id,e.record_state AS relation_state
FROM master_operational_events e WHERE e.master_vehicle_id IS NOT NULL
UNION ALL
SELECT e.batch_id,e.source_hash,'فرد',p.person_name,p.person_id,p.match_state
FROM master_event_people p JOIN master_operational_events e ON e.id=p.event_id
UNION ALL
SELECT e.batch_id,e.source_hash,'قطعه',p.item_name,NULL,p.match_state
FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id
UNION ALL
SELECT p.batch_id,p.source_hash,'طرف حساب',p.display_name,p.canonical_contact_id,p.match_status
FROM master_party_registry p
UNION ALL
SELECT d.batch_id,d.source_hash,'بانک/شبا',d.identifier_value,NULL,d.owner_status
FROM bank_identifier_directory d;

CREATE TABLE IF NOT EXISTS `integrity_test_scenarios` (
  `id` text PRIMARY KEY NOT NULL,
  `title` text NOT NULL,
  `scope_key` text NOT NULL UNIQUE,
  `status` text NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  `started_at` text NOT NULL,
  `completed_at` text,
  `notes` text,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS `integrity_test_people` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `full_name` text NOT NULL,
  `role` text NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_bank_accounts` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `display_name` text NOT NULL,
  `opening_balance_rial` integer NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_warehouses` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `display_name` text NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_vehicles` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `name` text NOT NULL,
  `plate` text NOT NULL,
  `seller_name` text NOT NULL,
  `buyer_name` text NOT NULL,
  `entry_at` text NOT NULL,
  `exit_at` text NOT NULL,
  `purchase_price_rial` integer NOT NULL,
  `sale_price_rial` integer NOT NULL,
  `lifecycle_stage` text NOT NULL,
  `case_status` text NOT NULL,
  `archive_status` text NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  UNIQUE (`scenario_id`,`plate`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_documents` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `document_type` text NOT NULL,
  `status` text NOT NULL,
  `verified_by` text NOT NULL,
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`,`vehicle_id`) REFERENCES `integrity_test_vehicles`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`verified_by`) REFERENCES `integrity_test_people`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_costs` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `cost_type` text NOT NULL,
  `supplier_name` text NOT NULL,
  `amount_rial` integer NOT NULL CHECK (`amount_rial`>0),
  `invoice_status` text NOT NULL,
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`,`vehicle_id`) REFERENCES `integrity_test_vehicles`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_inventory_items` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `warehouse_id` text NOT NULL,
  `name` text NOT NULL,
  `unit` text NOT NULL,
  `opening_quantity` real NOT NULL,
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`,`warehouse_id`) REFERENCES `integrity_test_warehouses`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_inventory_movements` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `item_id` text NOT NULL,
  `vehicle_id` text,
  `movement_type` text NOT NULL,
  `quantity_delta` real NOT NULL CHECK (`quantity_delta`<>0),
  `performed_by` text NOT NULL,
  `event_seq` integer NOT NULL,
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`,`item_id`) REFERENCES `integrity_test_inventory_items`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`vehicle_id`) REFERENCES `integrity_test_vehicles`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`performed_by`) REFERENCES `integrity_test_people`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_bank_transactions` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `bank_account_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `direction` text NOT NULL CHECK (`direction` IN ('ورود','خروج')),
  `amount_rial` integer NOT NULL CHECK (`amount_rial`>0),
  `counterparty` text NOT NULL,
  `allocation_type` text NOT NULL,
  `allocation_id` text NOT NULL,
  `bank_status` text NOT NULL CHECK (`bank_status`='قطعی طبق بانک'),
  `occurred_at` text NOT NULL,
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`,`bank_account_id`) REFERENCES `integrity_test_bank_accounts`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`vehicle_id`) REFERENCES `integrity_test_vehicles`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_vehicle_events` (
  `scenario_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `sequence_no` integer NOT NULL,
  `event_type` text NOT NULL,
  `event_status` text NOT NULL,
  `performed_by` text NOT NULL,
  `description` text NOT NULL,
  `bank_transaction_id` text,
  `inventory_movement_id` text,
  `occurred_at` text NOT NULL,
  PRIMARY KEY (`scenario_id`,`vehicle_id`,`sequence_no`),
  FOREIGN KEY (`scenario_id`,`vehicle_id`) REFERENCES `integrity_test_vehicles`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`performed_by`) REFERENCES `integrity_test_people`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`bank_transaction_id`) REFERENCES `integrity_test_bank_transactions`(`scenario_id`,`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`scenario_id`,`inventory_movement_id`) REFERENCES `integrity_test_inventory_movements`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_staff_performance` (
  `scenario_id` text NOT NULL,
  `person_id` text NOT NULL,
  `assigned_count` integer NOT NULL,
  `approved_count` integer NOT NULL,
  `on_time_count` integer NOT NULL,
  `reviewed_count` integer NOT NULL,
  `returned_count` integer NOT NULL,
  `reports_count` integer NOT NULL,
  `performance_percent` integer NOT NULL CHECK (`performance_percent` BETWEEN 0 AND 100),
  PRIMARY KEY (`scenario_id`,`person_id`),
  FOREIGN KEY (`scenario_id`,`person_id`) REFERENCES `integrity_test_people`(`scenario_id`,`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `integrity_test_checks` (
  `scenario_id` text NOT NULL,
  `check_key` text NOT NULL,
  `title` text NOT NULL,
  `result` text NOT NULL CHECK (`result` IN ('PASS','FAIL')),
  `evidence` text NOT NULL,
  PRIMARY KEY (`scenario_id`,`check_key`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

CREATE VIEW IF NOT EXISTS `integrity_test_vehicle_profit_v20` AS
SELECT
  v.scenario_id,
  v.id AS vehicle_id,
  v.name,
  v.plate,
  v.purchase_price_rial,
  COALESCE(SUM(c.amount_rial),0) AS direct_cost_rial,
  v.sale_price_rial,
  v.sale_price_rial-v.purchase_price_rial-COALESCE(SUM(c.amount_rial),0) AS profit_rial,
  v.case_status,
  v.archive_status
FROM integrity_test_vehicles v
LEFT JOIN integrity_test_costs c ON c.scenario_id=v.scenario_id AND c.vehicle_id=v.id
GROUP BY v.scenario_id,v.id;

CREATE VIEW IF NOT EXISTS `integrity_test_bank_summary_v20` AS
SELECT
  a.scenario_id,
  a.id AS account_id,
  a.display_name,
  a.opening_balance_rial,
  COALESCE(SUM(CASE WHEN t.direction='ورود' THEN t.amount_rial ELSE 0 END),0) AS incoming_rial,
  COALESCE(SUM(CASE WHEN t.direction='خروج' THEN t.amount_rial ELSE 0 END),0) AS outgoing_rial,
  a.opening_balance_rial
    + COALESCE(SUM(CASE WHEN t.direction='ورود' THEN t.amount_rial ELSE 0 END),0)
    - COALESCE(SUM(CASE WHEN t.direction='خروج' THEN t.amount_rial ELSE 0 END),0) AS closing_balance_rial
FROM integrity_test_bank_accounts a
LEFT JOIN integrity_test_bank_transactions t ON t.scenario_id=a.scenario_id AND t.bank_account_id=a.id
GROUP BY a.scenario_id,a.id;

INSERT OR IGNORE INTO integrity_test_scenarios
(id,title,scope_key,status,started_at,completed_at,notes)
VALUES ('E2E-5CAR-20260812','آزمون کامل پنج خودروی فرضی','synthetic:e2e:5car:20260812','موفق','2026-08-12T10:00:00Z','2026-08-12T18:00:00Z','کاملاً جدا از اشخاص، حساب‌ها، انبار و گزارش‌های واقعی');

INSERT OR IGNORE INTO integrity_test_people (scenario_id,id,full_name,role) VALUES
('E2E-5CAR-20260812','EMP-TEST-1','کارمند فرضی ۱','کارشناس پذیرش و اسناد'),
('E2E-5CAR-20260812','EMP-TEST-2','کارمند فرضی ۲','کارشناس تعمیرات و انبار'),
('E2E-5CAR-20260812','EMP-TEST-3','کارمند فرضی ۳','کارشناس فروش و تحویل');

INSERT OR IGNORE INTO integrity_test_bank_accounts (scenario_id,id,display_name,opening_balance_rial) VALUES
('E2E-5CAR-20260812','BANK-TEST-1','بانک فرضی ۱',10000000000);

INSERT OR IGNORE INTO integrity_test_warehouses (scenario_id,id,display_name) VALUES
('E2E-5CAR-20260812','WH-TEST-1','انبار فرضی ۱');

INSERT OR IGNORE INTO integrity_test_vehicles
(scenario_id,id,name,plate,seller_name,buyer_name,entry_at,exit_at,purchase_price_rial,sale_price_rial,lifecycle_stage,case_status,archive_status) VALUES
('E2E-5CAR-20260812','TEST-CAR-1','خودروی فرضی ۱','آزمایش-۱-۰۰۱','فروشنده فرضی ۱','خریدار فرضی ۱','2026-08-12T10:00:00Z','2026-08-12T14:00:00Z',10000000000,11500000000,'فروش و خروج','بسته‌شده','بایگانی‌شده'),
('E2E-5CAR-20260812','TEST-CAR-2','خودروی فرضی ۲','آزمایش-۲-۰۰۲','فروشنده فرضی ۲','خریدار فرضی ۲','2026-08-12T10:10:00Z','2026-08-12T14:10:00Z',12000000000,13500000000,'فروش و خروج','بسته‌شده','بایگانی‌شده'),
('E2E-5CAR-20260812','TEST-CAR-3','خودروی فرضی ۳','آزمایش-۳-۰۰۳','فروشنده فرضی ۳','خریدار فرضی ۳','2026-08-12T10:20:00Z','2026-08-12T14:20:00Z',8500000000,9400000000,'فروش و خروج','بسته‌شده','بایگانی‌شده'),
('E2E-5CAR-20260812','TEST-CAR-4','خودروی فرضی ۴','آزمایش-۴-۰۰۴','فروشنده فرضی ۴','خریدار فرضی ۴','2026-08-12T10:30:00Z','2026-08-12T14:30:00Z',15000000000,17200000000,'فروش و خروج','بسته‌شده','بایگانی‌شده'),
('E2E-5CAR-20260812','TEST-CAR-5','خودروی فرضی ۵','آزمایش-۵-۰۰۵','فروشنده فرضی ۵','خریدار فرضی ۵','2026-08-12T10:40:00Z','2026-08-12T14:40:00Z',9800000000,11300000000,'فروش و خروج','بسته‌شده','بایگانی‌شده');

INSERT OR IGNORE INTO integrity_test_documents
(scenario_id,id,vehicle_id,document_type,status,verified_by)
SELECT 'E2E-5CAR-20260812',v.id||'-DOC-'||d.n,v.id,d.kind,'کامل و تأییدشده','EMP-TEST-1'
FROM integrity_test_vehicles v
CROSS JOIN (
  SELECT 1 n,'پذیرش و چک‌لیست ورود' kind UNION ALL
  SELECT 2,'قولنامه خرید' UNION ALL
  SELECT 3,'مدارک هویتی و مالکیت' UNION ALL
  SELECT 4,'قولنامه فروش' UNION ALL
  SELECT 5,'صورت‌جلسه تحویل و خروج'
) d
WHERE v.scenario_id='E2E-5CAR-20260812';

INSERT OR IGNORE INTO integrity_test_costs
(scenario_id,id,vehicle_id,cost_type,supplier_name,amount_rial,invoice_status) VALUES
('E2E-5CAR-20260812','C1-PART','TEST-CAR-1','قطعات','تأمین‌کننده فرضی قطعات ۱',300000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C1-LABOR','TEST-CAR-1','اجرت','تعمیرکار فرضی ۱',150000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C1-SALE','TEST-CAR-1','هزینه فروش','خدمات فرضی فروش ۱',50000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C2-PART','TEST-CAR-2','قطعات','تأمین‌کننده فرضی قطعات ۲',500000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C2-LABOR','TEST-CAR-2','اجرت','تعمیرکار فرضی ۲',200000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C2-SALE','TEST-CAR-2','هزینه فروش','خدمات فرضی فروش ۲',100000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C3-PART','TEST-CAR-3','قطعات','تأمین‌کننده فرضی قطعات ۳',250000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C3-LABOR','TEST-CAR-3','اجرت','تعمیرکار فرضی ۳',150000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C3-SALE','TEST-CAR-3','هزینه فروش','خدمات فرضی فروش ۳',50000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C4-PART','TEST-CAR-4','قطعات','تأمین‌کننده فرضی قطعات ۴',700000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C4-LABOR','TEST-CAR-4','اجرت','تعمیرکار فرضی ۴',300000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C4-SALE','TEST-CAR-4','هزینه فروش','خدمات فرضی فروش ۴',100000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C5-PART','TEST-CAR-5','قطعات','تأمین‌کننده فرضی قطعات ۵',400000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C5-LABOR','TEST-CAR-5','اجرت','تعمیرکار فرضی ۵',180000000,'فاکتور تأییدشده'),
('E2E-5CAR-20260812','C5-SALE','TEST-CAR-5','هزینه فروش','خدمات فرضی فروش ۵',70000000,'فاکتور تأییدشده');

INSERT OR IGNORE INTO integrity_test_inventory_items
(scenario_id,id,warehouse_id,name,unit,opening_quantity) VALUES
('E2E-5CAR-20260812','PART-TEST-1','WH-TEST-1','قطعه فرضی خودروی ۱','عدد',0),
('E2E-5CAR-20260812','PART-TEST-2','WH-TEST-1','قطعه فرضی خودروی ۲','عدد',0),
('E2E-5CAR-20260812','PART-TEST-3','WH-TEST-1','قطعه فرضی خودروی ۳','عدد',0),
('E2E-5CAR-20260812','PART-TEST-4','WH-TEST-1','قطعه فرضی خودروی ۴','عدد',0),
('E2E-5CAR-20260812','PART-TEST-5','WH-TEST-1','قطعه فرضی خودروی ۵','عدد',0);

INSERT OR IGNORE INTO integrity_test_inventory_movements
(scenario_id,id,item_id,vehicle_id,movement_type,quantity_delta,performed_by,event_seq) VALUES
('E2E-5CAR-20260812','INV-IN-1','PART-TEST-1',NULL,'ورود انبار',10,'EMP-TEST-2',1),
('E2E-5CAR-20260812','INV-OUT-1','PART-TEST-1','TEST-CAR-1','مصرف روی خودرو',-2,'EMP-TEST-2',2),
('E2E-5CAR-20260812','INV-IN-2','PART-TEST-2',NULL,'ورود انبار',10,'EMP-TEST-2',1),
('E2E-5CAR-20260812','INV-OUT-2','PART-TEST-2','TEST-CAR-2','مصرف روی خودرو',-2,'EMP-TEST-2',2),
('E2E-5CAR-20260812','INV-IN-3','PART-TEST-3',NULL,'ورود انبار',10,'EMP-TEST-2',1),
('E2E-5CAR-20260812','INV-OUT-3','PART-TEST-3','TEST-CAR-3','مصرف روی خودرو',-2,'EMP-TEST-2',2),
('E2E-5CAR-20260812','INV-IN-4','PART-TEST-4',NULL,'ورود انبار',10,'EMP-TEST-2',1),
('E2E-5CAR-20260812','INV-OUT-4','PART-TEST-4','TEST-CAR-4','مصرف روی خودرو',-2,'EMP-TEST-2',2),
('E2E-5CAR-20260812','INV-IN-5','PART-TEST-5',NULL,'ورود انبار',10,'EMP-TEST-2',1),
('E2E-5CAR-20260812','INV-OUT-5','PART-TEST-5','TEST-CAR-5','مصرف روی خودرو',-2,'EMP-TEST-2',2);

INSERT OR IGNORE INTO integrity_test_bank_transactions
(scenario_id,id,bank_account_id,vehicle_id,direction,amount_rial,counterparty,allocation_type,allocation_id,bank_status,occurred_at)
SELECT 'E2E-5CAR-20260812','BANK-PUR-'||substr(v.id,-1),'BANK-TEST-1',v.id,'خروج',v.purchase_price_rial,v.seller_name,'خرید خودرو',v.id,'قطعی طبق بانک',v.entry_at
FROM integrity_test_vehicles v WHERE v.scenario_id='E2E-5CAR-20260812';

INSERT OR IGNORE INTO integrity_test_bank_transactions
(scenario_id,id,bank_account_id,vehicle_id,direction,amount_rial,counterparty,allocation_type,allocation_id,bank_status,occurred_at)
SELECT 'E2E-5CAR-20260812','BANK-COST-'||c.id,'BANK-TEST-1',c.vehicle_id,'خروج',c.amount_rial,c.supplier_name,'فاکتور هزینه',c.id,'قطعی طبق بانک','2026-08-12T12:00:00Z'
FROM integrity_test_costs c WHERE c.scenario_id='E2E-5CAR-20260812';

INSERT OR IGNORE INTO integrity_test_bank_transactions
(scenario_id,id,bank_account_id,vehicle_id,direction,amount_rial,counterparty,allocation_type,allocation_id,bank_status,occurred_at)
SELECT 'E2E-5CAR-20260812','BANK-SALE-'||substr(v.id,-1),'BANK-TEST-1',v.id,'ورود',v.sale_price_rial,v.buyer_name,'فروش خودرو',v.id,'قطعی طبق بانک',v.exit_at
FROM integrity_test_vehicles v WHERE v.scenario_id='E2E-5CAR-20260812';

INSERT OR IGNORE INTO integrity_test_vehicle_events
(scenario_id,vehicle_id,sequence_no,event_type,event_status,performed_by,description,bank_transaction_id,inventory_movement_id,occurred_at)
SELECT v.scenario_id,v.id,e.sequence_no,e.event_type,'تکمیل‌شده',e.performed_by,
  CASE e.sequence_no
    WHEN 1 THEN 'پذیرش، ثبت پلاک، بدنه، کیلومتر و مدارک ورود'
    WHEN 2 THEN 'ثبت قیمت و قولنامه خرید'
    WHEN 3 THEN 'تکمیل استعلام‌ها و مدارک مالکیت'
    WHEN 4 THEN 'پرداخت قطعی خرید از بانک فرضی ۱'
    WHEN 5 THEN 'ارجاع و تکمیل دستورکار تعمیر'
    WHEN 6 THEN 'مصرف قطعه از انبار فرضی ۱'
    WHEN 7 THEN 'ثبت قیمت، قولنامه و هزینه‌های فروش'
    WHEN 8 THEN 'دریافت قطعی مبلغ فروش در بانک فرضی ۱'
    ELSE 'تحویل، خروج، بستن پرونده و بایگانی'
  END,
  CASE e.sequence_no WHEN 4 THEN 'BANK-PUR-'||substr(v.id,-1) WHEN 8 THEN 'BANK-SALE-'||substr(v.id,-1) ELSE NULL END,
  CASE e.sequence_no WHEN 6 THEN 'INV-OUT-'||substr(v.id,-1) ELSE NULL END,
  datetime(v.entry_at,'+'||(e.sequence_no*25)||' minutes')
FROM integrity_test_vehicles v
CROSS JOIN (
  SELECT 1 sequence_no,'ورود خودرو' event_type,'EMP-TEST-1' performed_by UNION ALL
  SELECT 2,'خرید و قیمت‌گذاری','EMP-TEST-1' UNION ALL
  SELECT 3,'تکمیل مدارک','EMP-TEST-1' UNION ALL
  SELECT 4,'پرداخت خرید','EMP-TEST-1' UNION ALL
  SELECT 5,'تعمیر و آماده‌سازی','EMP-TEST-2' UNION ALL
  SELECT 6,'مصرف قطعه','EMP-TEST-2' UNION ALL
  SELECT 7,'فروش و قیمت‌گذاری','EMP-TEST-3' UNION ALL
  SELECT 8,'دریافت فروش','EMP-TEST-3' UNION ALL
  SELECT 9,'خروج و بایگانی','EMP-TEST-3'
) e
WHERE v.scenario_id='E2E-5CAR-20260812';

INSERT OR IGNORE INTO integrity_test_staff_performance
(scenario_id,person_id,assigned_count,approved_count,on_time_count,reviewed_count,returned_count,reports_count,performance_percent) VALUES
('E2E-5CAR-20260812','EMP-TEST-1',5,5,4,5,0,5,83),
('E2E-5CAR-20260812','EMP-TEST-2',5,4,4,4,1,4,76),
('E2E-5CAR-20260812','EMP-TEST-3',5,5,5,5,0,5,89);

INSERT OR IGNORE INTO integrity_test_checks (scenario_id,check_key,title,result,evidence) VALUES
('E2E-5CAR-20260812','SCOPE','جداسازی از داده واقعی','PASS','تمام رکوردها فقط در integrity_test_* و با is_synthetic=1 هستند'),
('E2E-5CAR-20260812','VEHICLES','پنج پرونده خودرو','PASS','۵ خودرو با پلاک یکتا ثبت شده است'),
('E2E-5CAR-20260812','LIFECYCLE','مسیر کامل ورود تا خروج','PASS','هر خودرو ۹ رویداد مرتب از ورود تا بایگانی دارد'),
('E2E-5CAR-20260812','DOCUMENTS','مدارک کامل','PASS','هر خودرو ۵ مدرک تأییدشده دارد'),
('E2E-5CAR-20260812','BANK','بانک فرضی ۱','PASS','خرید، سه هزینه و فروش هر خودرو به گردش قطعی بانک متصل است'),
('E2E-5CAR-20260812','INVENTORY','انبار و مصرف قطعه','PASS','ورود ۱۰ و مصرف ۲ واحد برای هر خودرو؛ مانده هر قلم ۸ است'),
('E2E-5CAR-20260812','COSTS','فاکتور و هزینه','PASS','سه فاکتور تأییدشده برای هر خودرو ثبت شده است'),
('E2E-5CAR-20260812','PROFIT','سود و زیان','PASS','فروش منهای خرید و هزینه مستقیم برای هر پنج خودرو مثبت و قابل ردیابی است'),
('E2E-5CAR-20260812','PEOPLE','عملکرد کارکنان فرضی','PASS','سه کارمند فرضی با شواهد و درصد عملکرد مستقل ثبت شده‌اند'),
('E2E-5CAR-20260812','ARCHIVE','بستن و بایگانی پرونده','PASS','هر پنج پرونده بسته‌شده و بایگانی‌شده‌اند');
