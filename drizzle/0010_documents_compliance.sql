CREATE TABLE IF NOT EXISTS `vehicle_documents` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `document_type` text NOT NULL,
  `status` text DEFAULT 'نیازمند پیگیری' NOT NULL,
  `document_number` text,
  `issued_at` text,
  `expires_at` text,
  `attachment_id` text,
  `notes` text,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `review_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `vehicle_documents_vehicle_idx`
ON `vehicle_documents` (`vehicle_id`,`document_type`,`created_at`);

CREATE INDEX IF NOT EXISTS `vehicle_documents_expiry_idx`
ON `vehicle_documents` (`status`,`expires_at`);

CREATE TABLE IF NOT EXISTS `insurance_policies` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `policy_type` text DEFAULT 'شخص ثالث' NOT NULL,
  `insurer` text,
  `policy_number` text,
  `starts_at` text,
  `expires_at` text NOT NULL,
  `status` text DEFAULT 'معتبر' NOT NULL,
  `attachment_id` text,
  `notes` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS `insurance_policies_vehicle_idx`
ON `insurance_policies` (`vehicle_id`,`policy_type`,`expires_at`);

CREATE INDEX IF NOT EXISTS `insurance_policies_expiry_idx`
ON `insurance_policies` (`status`,`expires_at`);

INSERT INTO `insurance_policies` (`vehicle_id`,`policy_type`,`expires_at`,`status`,`notes`,`created_by`)
SELECT v.id,'شخص ثالث',v.insurance_expires_at,'معتبر','انتقال اولیه از تاریخ بیمه پرونده خودرو','مهاجرت سامانه'
FROM `vehicles` v
WHERE v.insurance_expires_at IS NOT NULL
  AND trim(v.insurance_expires_at) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM `insurance_policies` p
    WHERE p.vehicle_id=v.id AND p.policy_type='شخص ثالث' AND p.expires_at=v.insurance_expires_at
  );
