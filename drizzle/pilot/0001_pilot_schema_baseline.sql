-- Parsacar Operations pilot schema baseline.
-- Generated from the current migration result with data and d1_migrations intentionally excluded.
-- Additive and retry-safe: destructive DDL/DML is prohibited.
-- D1 enforces foreign keys; PRAGMA mutation is intentionally absent from remote migrations.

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

CREATE TABLE IF NOT EXISTS `ai_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `person_id` text NOT NULL,
  `role` text NOT NULL,
  `content` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);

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

CREATE TABLE IF NOT EXISTS `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`vehicle_id` text,
	`object_key` text NOT NULL,
	`file_name` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`uploaded_by` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `audit_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`requires_approval` integer DEFAULT false NOT NULL,
	`approved_by` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `token_hash` text PRIMARY KEY NOT NULL,
  `person_id` text NOT NULL,
  `expires_at` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE IF NOT EXISTS `auth_users` (
  `username` text PRIMARY KEY NOT NULL,
  `person_id` text NOT NULL,
  `password_salt` text NOT NULL,
  `password_hash` text NOT NULL,
  `active` integer DEFAULT true NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `authorization_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `subject_id` text NOT NULL,
  `position_id` text REFERENCES `authorization_positions` (`id`),
  `role_id` text REFERENCES `authorization_roles` (`id`),
  `valid_from` text NOT NULL,
  `valid_to` text,
  `assigned_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CHECK ((`position_id` IS NOT NULL) != (`role_id` IS NOT NULL)),
  CHECK (`valid_to` IS NULL OR `valid_to` > `valid_from`)
);

CREATE TABLE IF NOT EXISTS `authorization_capabilities` (
  `id` text PRIMARY KEY NOT NULL,
  `description` text NOT NULL,
  `sensitivity` text NOT NULL DEFAULT 'normal' CHECK (`sensitivity` IN ('normal', 'financial', 'manager_private', 'developer')),
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE IF NOT EXISTS `authorization_delegations` (
  `id` text PRIMARY KEY NOT NULL,
  `delegator_subject_id` text NOT NULL,
  `delegate_subject_id` text NOT NULL,
  `capability_id` text NOT NULL REFERENCES `authorization_capabilities` (`id`),
  `scope_json` text NOT NULL DEFAULT '{}',
  `valid_from` text NOT NULL,
  `valid_to` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `revoked_at` text,
  `revoked_by_subject_id` text,
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CHECK (`delegator_subject_id` != `delegate_subject_id`),
  CHECK (`valid_to` > `valid_from`)
);

CREATE TABLE IF NOT EXISTS `authorization_position_roles` (
  `position_id` text NOT NULL REFERENCES `authorization_positions` (`id`),
  `role_id` text NOT NULL REFERENCES `authorization_roles` (`id`),
  PRIMARY KEY (`position_id`, `role_id`)
);

CREATE TABLE IF NOT EXISTS `authorization_positions` (
  `id` text PRIMARY KEY NOT NULL,
  `label_fa` text NOT NULL,
  `is_active` integer NOT NULL DEFAULT 1 CHECK (`is_active` IN (0, 1)),
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE IF NOT EXISTS `authorization_role_capabilities` (
  `role_id` text NOT NULL REFERENCES `authorization_roles` (`id`),
  `capability_id` text NOT NULL REFERENCES `authorization_capabilities` (`id`),
  PRIMARY KEY (`role_id`, `capability_id`)
);

CREATE TABLE IF NOT EXISTS `authorization_roles` (
  `id` text PRIMARY KEY NOT NULL,
  `label_fa` text NOT NULL,
  `is_active` integer NOT NULL DEFAULT 1 CHECK (`is_active` IN (0, 1)),
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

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

CREATE TABLE IF NOT EXISTS `bank_transaction_fingerprints` (
  `fingerprint` text PRIMARY KEY NOT NULL,
  `finance_transaction_id` integer NOT NULL UNIQUE,
  `source_account` text,
  `destination_account` text,
  `occurred_at` text NOT NULL,
  `amount_rial` integer NOT NULL,
  `tracking_ref` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`finance_transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE RESTRICT
);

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

CREATE TABLE IF NOT EXISTS `contact_entities` (
  `id` text PRIMARY KEY NOT NULL,
  `display_name` text NOT NULL,
  `entity_group` text NOT NULL,
  `internal_person_id` text,
  `mobile` text,
  `national_id` text,
  `identity_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `notes` text,
  `active` integer DEFAULT true NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`internal_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);

CREATE TABLE IF NOT EXISTS `contact_services` (
  `contact_id` text NOT NULL,
  `service_id` text NOT NULL,
  `is_primary` integer DEFAULT false NOT NULL,
  `notes` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`contact_id`,`service_id`),
  FOREIGN KEY (`contact_id`) REFERENCES `contact_entities`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`service_id`) REFERENCES `service_catalog`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE IF NOT EXISTS `daily_event_contexts` (
  `daily_event_id` text PRIMARY KEY NOT NULL,
  `day_status` text DEFAULT 'روز کاری' NOT NULL,
  `activity_type` text DEFAULT 'سایر' NOT NULL,
  `performed_by` text NOT NULL,
  `external_party` text,
  `external_role` text,
  `delivered_by` text,
  `handed_to` text,
  `invoice_ref` text,
  `cost_status` text DEFAULT 'بدون هزینه' NOT NULL,
  `payment_status` text DEFAULT 'بدون پرداخت' NOT NULL,
  `return_status` text DEFAULT 'موضوع بازگشت ندارد' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`daily_event_id`) REFERENCES `daily_events`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `daily_event_tasks` (
  `daily_event_id` text NOT NULL,
  `task_id` integer NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`daily_event_id`,`task_id`),
  FOREIGN KEY (`daily_event_id`) REFERENCES `daily_events`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `daily_events` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `vehicle_id` text,
  `event_date` text NOT NULL,
  `work_done` text NOT NULL,
  `problems` text,
  `next_action` text,
  `follow_up_at` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `daily_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reporter` text NOT NULL,
	`vehicle_id` text,
	`raw_text` text NOT NULL,
	`structured_json` text,
	`report_date` text NOT NULL,
	`status` text DEFAULT 'پیش‌نویس' NOT NULL,
	`approved_by` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `deal_checks` (
  `id` text PRIMARY KEY NOT NULL,
  `deal_id` text NOT NULL,
  `check_text` text NOT NULL,
  `status` text DEFAULT 'نیازمند ساختاربندی' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `deal_obligations` (
  `id` text PRIMARY KEY NOT NULL,
  `deal_id` text NOT NULL,
  `obligation_text` text NOT NULL,
  `status` text DEFAULT 'باز' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `deal_payment_schedules` (
  `id` text PRIMARY KEY NOT NULL,
  `deal_id` text NOT NULL,
  `schedule_text` text NOT NULL,
  `status` text DEFAULT 'نیازمند ساختاربندی' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `domain_record_cycles` (
  `domain_record_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `domain_records` (
  `id` text PRIMARY KEY NOT NULL,
  `domain_type` text NOT NULL,
  `status` text NOT NULL,
  `vehicle_id` text,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `occurred_on` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS `domain_submission_routes` (
  `source_submission_id` text PRIMARY KEY NOT NULL,
  `form_type` text NOT NULL,
  `domain_record_id` text NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_accounts_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `account_kind` text NOT NULL
    CHECK (`account_kind` IN ('bank','pos_settlement','other')),
  `display_name` text NOT NULL,
  `legal_owner_party_id` text NOT NULL,
  `canonical_identity_key` text NOT NULL,
  `bank_name` text,
  `masked_identifier` text,
  `identifier_fingerprint` text,
  `privacy_class` text NOT NULL DEFAULT 'financial'
    CHECK (`privacy_class` IN ('financial','manager_private')),
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `status` text NOT NULL DEFAULT 'active'
    CHECK (`status` IN ('active','suspended','closed','superseded')),
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `idempotency_receipt_id` text NOT NULL UNIQUE,
  `source_type` text NOT NULL,
  `source_reference` text NOT NULL,
  `source_hash` text,
  `supersedes_account_id` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`legal_owner_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supersedes_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  CHECK (`supersedes_account_id` IS NULL OR `supersedes_account_id`<>`id`)
);

CREATE TABLE IF NOT EXISTS `finance_allocations_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `bank_fact_id` text NOT NULL,
  `obligation_id` text NOT NULL,
  `effect_type` text NOT NULL DEFAULT 'apply'
    CHECK (`effect_type` IN ('apply','reversal')),
  `amount_rial` integer NOT NULL
    CHECK (typeof(`amount_rial`)='integer' AND `amount_rial` > 0),
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `record_state` text NOT NULL DEFAULT 'active'
    CHECK (`record_state`='active'),
  `reversal_of_allocation_id` text,
  `reason` text,
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `idempotency_receipt_id` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reversal_of_allocation_id`) REFERENCES `finance_allocations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  CHECK ((`effect_type`='reversal')=(`reversal_of_allocation_id` IS NOT NULL)),
  CHECK (`reversal_of_allocation_id` IS NULL OR `reversal_of_allocation_id`<>`id`)
);

CREATE TABLE IF NOT EXISTS `finance_audit_events_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `target_kind` text NOT NULL
    CHECK (`target_kind` IN ('account','obligation','obligation_private_detail','bank_fact','allocation','open_commitment','internal_transfer','idempotency_receipt')),
  `target_id` text NOT NULL,
  `action` text NOT NULL
    CHECK (`action` IN ('create','revise','reverse','supersede','resolve','fail')),
  `from_revision` integer
    CHECK (`from_revision` IS NULL OR (typeof(`from_revision`)='integer' AND `from_revision` >= 0)),
  `to_revision` integer
    CHECK (`to_revision` IS NULL OR (typeof(`to_revision`)='integer' AND `to_revision` >= 0)),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL,
  `before_hash` text,
  `after_hash` text,
  `idempotency_receipt_id` text,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_bank_fact_evidence_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `bank_fact_id` text NOT NULL,
  `attachment_id` text,
  `evidence_type` text NOT NULL,
  `evidence_reference` text NOT NULL,
  `evidence_hash` text,
  `sensitivity` text NOT NULL DEFAULT 'financial'
    CHECK (`sensitivity` IN ('financial','manager_private')),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_bank_facts_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `financial_account_id` text NOT NULL,
  `direction` text NOT NULL CHECK (`direction` IN ('inflow','outflow')),
  `effect_type` text NOT NULL DEFAULT 'posting'
    CHECK (`effect_type` IN ('posting','credit','reversal')),
  `amount_rial` integer NOT NULL
    CHECK (typeof(`amount_rial`)='integer' AND `amount_rial` >= 0),
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `posting_at` text NOT NULL,
  `source_type` text NOT NULL,
  `source_reference` text NOT NULL,
  `source_artifact_hash` text,
  `source_row_key` text,
  `source_row_hash` text,
  `source_identity_key` text NOT NULL,
  `source_fingerprint` text NOT NULL,
  `parser_name` text,
  `parser_version` text,
  `privacy_class` text NOT NULL DEFAULT 'financial'
    CHECK (`privacy_class` IN ('financial','manager_private')),
  `record_state` text NOT NULL DEFAULT 'active'
    CHECK (`record_state` IN ('active','superseded')),
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `idempotency_receipt_id` text NOT NULL,
  `reversal_of_bank_fact_id` text,
  `supersedes_bank_fact_id` text,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reversal_of_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supersedes_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  CHECK ((`effect_type`='reversal')=(`reversal_of_bank_fact_id` IS NOT NULL)),
  CHECK (NOT (`reversal_of_bank_fact_id` IS NOT NULL AND `supersedes_bank_fact_id` IS NOT NULL)),
  CHECK (`reversal_of_bank_fact_id` IS NULL OR `reversal_of_bank_fact_id`<>`id`),
  CHECK (`supersedes_bank_fact_id` IS NULL OR `supersedes_bank_fact_id`<>`id`)
);

CREATE TABLE IF NOT EXISTS `finance_commitment_cycles_v2` (
  `commitment_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `reserved_amount_rial` integer
    CHECK (`reserved_amount_rial` IS NULL OR (typeof(`reserved_amount_rial`)='integer' AND `reserved_amount_rial` >= 0)),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`commitment_id`,`ownership_cycle_id`),
  FOREIGN KEY (`commitment_id`) REFERENCES `finance_open_commitments_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_idempotency_receipts_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `command_type` text NOT NULL,
  `idempotency_key` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `state` text NOT NULL DEFAULT 'pending'
    CHECK (`state` IN ('pending','completed','failed')),
  `target_kind` text,
  `target_id` text,
  `target_revision` integer
    CHECK (`target_revision` IS NULL OR (`target_revision` >= 0 AND typeof(`target_revision`)='integer')),
  `result_hash` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text,
  UNIQUE (`command_type`,`idempotency_key`)
);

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

CREATE TABLE IF NOT EXISTS `finance_inquiry_messages` (
  `id` text PRIMARY KEY NOT NULL,
  `inquiry_id` text NOT NULL,
  `author_id` text NOT NULL,
  `body` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`inquiry_id`) REFERENCES `finance_inquiries`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`author_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `finance_inquiry_recipients` (
  `inquiry_id` text NOT NULL,
  `user_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`inquiry_id`,`user_id`),
  FOREIGN KEY (`inquiry_id`) REFERENCES `finance_inquiries`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `finance_internal_transfer_pairs_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `outflow_bank_fact_id` text NOT NULL,
  `inflow_bank_fact_id` text NOT NULL,
  `pair_state` text NOT NULL DEFAULT 'candidate'
    CHECK (`pair_state` IN ('candidate','confirmed','needs_review','superseded','reversed')),
  `fee_obligation_id` text,
  `supersedes_transfer_pair_id` text,
  `reversal_of_transfer_pair_id` text,
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `idempotency_receipt_id` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`outflow_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`inflow_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`fee_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supersedes_transfer_pair_id`) REFERENCES `finance_internal_transfer_pairs_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reversal_of_transfer_pair_id`) REFERENCES `finance_internal_transfer_pairs_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  CHECK (`outflow_bank_fact_id`<>`inflow_bank_fact_id`),
  CHECK (NOT (`supersedes_transfer_pair_id` IS NOT NULL AND `reversal_of_transfer_pair_id` IS NOT NULL)),
  CHECK (`supersedes_transfer_pair_id` IS NULL OR `supersedes_transfer_pair_id`<>`id`),
  CHECK (`reversal_of_transfer_pair_id` IS NULL OR `reversal_of_transfer_pair_id`<>`id`)
);

CREATE TABLE IF NOT EXISTS `finance_obligation_cycles_v2` (
  `obligation_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `attributed_amount_rial` integer
    CHECK (`attributed_amount_rial` IS NULL OR (typeof(`attributed_amount_rial`)='integer' AND `attributed_amount_rial` >= 0)),
  `attribution_state` text NOT NULL DEFAULT 'linked'
    CHECK (`attribution_state` IN ('linked','unpriced','needs_review')),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`obligation_id`,`ownership_cycle_id`),
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_obligation_parties_v2` (
  `obligation_id` text NOT NULL,
  `party_id` text NOT NULL,
  `party_role` text NOT NULL
    CHECK (`party_role` IN ('current_account_party','debtor','creditor','payer','recipient','beneficiary','provider','manager','partner','employee')),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`obligation_id`,`party_id`,`party_role`),
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_obligation_private_details_v2` (
  `obligation_id` text PRIMARY KEY NOT NULL,
  `private_purpose` text,
  `private_note` text,
  `private_relationship_context` text,
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `finance_obligations_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `record_kind` text NOT NULL CHECK (`record_kind` IN ('obligation','claim')),
  `direction` text NOT NULL CHECK (`direction` IN ('receivable','payable')),
  `effect_type` text NOT NULL DEFAULT 'recognition'
    CHECK (`effect_type` IN ('recognition','correction','reversal')),
  `obligation_type` text NOT NULL,
  `amount_rial` integer NOT NULL
    CHECK (typeof(`amount_rial`)='integer' AND `amount_rial` >= 0),
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `recognition_state` text NOT NULL DEFAULT 'claimed'
    CHECK (`recognition_state` IN ('claimed','confirmed','disputed','settled','superseded','reversed')),
  `party_resolution_state` text NOT NULL DEFAULT 'unresolved'
    CHECK (`party_resolution_state` IN ('unresolved','linked')),
  `cycle_scope_state` text NOT NULL DEFAULT 'not_applicable'
    CHECK (`cycle_scope_state` IN ('not_applicable','unresolved','linked')),
  `business_occurred_at` text NOT NULL,
  `due_at` text,
  `sensitivity` text NOT NULL DEFAULT 'financial'
    CHECK (`sensitivity` IN ('financial','manager_private')),
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `idempotency_receipt_id` text NOT NULL,
  `source_type` text NOT NULL,
  `source_reference` text NOT NULL,
  `source_hash` text,
  `reversal_of_obligation_id` text,
  `supersedes_obligation_id` text,
  `correction_reason` text,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reversal_of_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supersedes_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  CHECK ((`effect_type`='reversal')=(`reversal_of_obligation_id` IS NOT NULL)),
  CHECK ((`effect_type`='correction')=(`supersedes_obligation_id` IS NOT NULL)),
  CHECK (`reversal_of_obligation_id` IS NULL OR `reversal_of_obligation_id`<>`id`),
  CHECK (`supersedes_obligation_id` IS NULL OR `supersedes_obligation_id`<>`id`)
);

CREATE TABLE IF NOT EXISTS `finance_open_commitments_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `commitment_type` text NOT NULL,
  `amount_state` text NOT NULL
    CHECK (`amount_state` IN ('confirmed','estimated','unpriced')),
  `amount_rial` integer,
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `party_id` text,
  `party_resolution_state` text NOT NULL DEFAULT 'unresolved'
    CHECK (`party_resolution_state` IN ('unresolved','linked')),
  `cycle_scope_state` text NOT NULL DEFAULT 'unresolved'
    CHECK (`cycle_scope_state` IN ('not_applicable','unresolved','linked')),
  `business_occurred_at` text NOT NULL,
  `follow_up_owner_subject_id` text NOT NULL,
  `follow_up_due_at` text NOT NULL,
  `status` text NOT NULL DEFAULT 'open'
    CHECK (`status` IN ('open','resolved','superseded','reversed')),
  `resolved_obligation_id` text,
  `sensitivity` text NOT NULL DEFAULT 'financial'
    CHECK (`sensitivity` IN ('financial','manager_private')),
  `revision` integer NOT NULL DEFAULT 0
    CHECK (`revision` >= 0 AND typeof(`revision`)='integer'),
  `idempotency_receipt_id` text NOT NULL,
  `source_type` text NOT NULL,
  `source_reference` text NOT NULL,
  `source_hash` text,
  `supersedes_commitment_id` text,
  `reversal_of_commitment_id` text,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`resolved_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`idempotency_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supersedes_commitment_id`) REFERENCES `finance_open_commitments_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reversal_of_commitment_id`) REFERENCES `finance_open_commitments_v2`(`id`) ON DELETE RESTRICT,
  CHECK (
    (`amount_state`='unpriced' AND `amount_rial` IS NULL) OR
    (`amount_state` IN ('confirmed','estimated') AND `amount_rial` IS NOT NULL
      AND typeof(`amount_rial`)='integer' AND `amount_rial` >= 0)
  ),
  CHECK ((`party_resolution_state`='linked')=(`party_id` IS NOT NULL)),
  CHECK ((`status`='resolved')=(`resolved_obligation_id` IS NOT NULL)),
  CHECK (NOT (`supersedes_commitment_id` IS NOT NULL AND `reversal_of_commitment_id` IS NOT NULL)),
  CHECK (`supersedes_commitment_id` IS NULL OR `supersedes_commitment_id`<>`id`),
  CHECK (`reversal_of_commitment_id` IS NULL OR `reversal_of_commitment_id`<>`id`)
);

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

CREATE TABLE IF NOT EXISTS `financial_claim_cycles` (
  `claim_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`claim_id`) REFERENCES `financial_claims`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `financial_claims` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `claim_type` text NOT NULL,
  `amount_rial` integer NOT NULL,
  `vehicle_id` text,
  `counterparty` text,
  `source_account` text,
  `destination_account` text,
  `tracking_ref` text,
  `description` text,
  `review_status` text DEFAULT 'نیازمند تطبیق' NOT NULL,
  `claimed_on` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `financial_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`vehicle_id` text,
	`entry_type` text NOT NULL,
	`amount_rial` integer NOT NULL,
	`counterparty` text,
	`source_system` text DEFAULT 'کارتابل' NOT NULL,
	`external_ref` text,
	`status` text DEFAULT 'نیازمند کنترل' NOT NULL,
	`created_by` text NOT NULL,
	`approved_by` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `financial_reconciliation_links` (
  `id` text PRIMARY KEY NOT NULL,
  `finance_transaction_id` integer NOT NULL,
  `source_entity_type` text NOT NULL,
  `source_entity_id` text NOT NULL,
  `applied_amount_rial` integer NOT NULL,
  `match_state` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `reason` text,
  `created_by` text NOT NULL,
  `confirmed_by` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`finance_transaction_id`,`source_entity_type`,`source_entity_id`),
  FOREIGN KEY (`finance_transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE RESTRICT
);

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

CREATE TABLE IF NOT EXISTS `integrity_test_bank_accounts` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `display_name` text NOT NULL,
  `opening_balance_rial` integer NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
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

CREATE TABLE IF NOT EXISTS `integrity_test_checks` (
  `scenario_id` text NOT NULL,
  `check_key` text NOT NULL,
  `title` text NOT NULL,
  `result` text NOT NULL CHECK (`result` IN ('PASS','FAIL')),
  `evidence` text NOT NULL,
  PRIMARY KEY (`scenario_id`,`check_key`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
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

CREATE TABLE IF NOT EXISTS `integrity_test_people` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `full_name` text NOT NULL,
  `role` text NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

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

CREATE TABLE IF NOT EXISTS `integrity_test_warehouses` (
  `scenario_id` text NOT NULL,
  `id` text NOT NULL,
  `display_name` text NOT NULL,
  `is_synthetic` integer NOT NULL DEFAULT 1 CHECK (`is_synthetic`=1),
  PRIMARY KEY (`scenario_id`,`id`),
  FOREIGN KEY (`scenario_id`) REFERENCES `integrity_test_scenarios`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `inventory_balance_audits` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `movement_id` integer NOT NULL UNIQUE,
  `item_id` integer NOT NULL,
  `balance_before` real NOT NULL,
  `quantity_delta` real NOT NULL,
  `balance_after` real NOT NULL,
  `reason` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `inventory_item_registry` (
  `normalized_key` text PRIMARY KEY NOT NULL,
  `item_id` integer NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `inventory_item_sources` (
  `item_id` integer PRIMARY KEY NOT NULL,
  `supplier_contact_id` text,
  `part_number` text,
  `location_label` text,
  `notes` text,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`supplier_contact_id`) REFERENCES `contact_entities`(`id`) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS `inventory_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`unit` text DEFAULT 'عدد' NOT NULL,
	`quantity` integer DEFAULT 0 NOT NULL,
	`minimum_quantity` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS `inventory_movement_cycles` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `inventory_movement_sources` (
  `source_submission_id` text PRIMARY KEY NOT NULL,
  `domain_record_id` text NOT NULL UNIQUE,
  `movement_id` integer NOT NULL UNIQUE,
  `work_order_id` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS `inventory_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`vehicle_id` text,
	`movement_type` text NOT NULL,
	`quantity` integer NOT NULL,
	`performed_by` text NOT NULL,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `legal_obligation_cycles` (
  `legal_obligation_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`legal_obligation_id`) REFERENCES `legal_obligations`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `legal_obligations` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `obligation_type` text NOT NULL,
  `amount_rial` integer,
  `responsible_person` text,
  `due_at` text,
  `document_attachment_id` text,
  `status` text DEFAULT 'باز' NOT NULL,
  `notes` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action,
  FOREIGN KEY (`document_attachment_id`) REFERENCES `attachments`(`id`) ON UPDATE no action ON DELETE set null
);

CREATE TABLE IF NOT EXISTS `master_event_parts` (
  `event_id` text NOT NULL,
  `item_name` text NOT NULL,
  `quantity` real,
  `unit` text,
  `movement_type` text NOT NULL,
  `match_state` text NOT NULL DEFAULT 'قطعی از متن منبع',
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`event_id`,`item_name`,`movement_type`),
  FOREIGN KEY (`event_id`) REFERENCES `master_operational_events`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `master_event_people` (
  `event_id` text NOT NULL,
  `person_id` text NOT NULL,
  `person_name` text NOT NULL,
  `relation_role` text NOT NULL,
  `match_state` text NOT NULL DEFAULT 'قطعی از متن منبع',
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`event_id`,`person_id`,`relation_role`),
  FOREIGN KEY (`event_id`) REFERENCES `master_operational_events`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `master_import_batches` (
  `id` text PRIMARY KEY NOT NULL,
  `source_name` text NOT NULL,
  `source_sha256` text NOT NULL UNIQUE,
  `source_object_key` text,
  `status` text NOT NULL DEFAULT 'آماده بازبینی',
  `curated_row_count` integer NOT NULL DEFAULT 0,
  `raw_sheet_count` integer NOT NULL DEFAULT 0,
  `curated_sheet_count` integer NOT NULL DEFAULT 0,
  `rules_json` text NOT NULL DEFAULT '{}',
  `created_by` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text
);

CREATE TABLE IF NOT EXISTS `master_import_rows` (
  `batch_id` text NOT NULL,
  `sheet_name` text NOT NULL,
  `row_number` integer NOT NULL,
  `source_hash` text NOT NULL,
  `record_state` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `payload_json` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`batch_id`,`sheet_name`,`row_number`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON UPDATE no action ON DELETE restrict
);

CREATE TABLE IF NOT EXISTS `master_import_sheet_stats` (
  `batch_id` text NOT NULL,
  `sheet_name` text NOT NULL,
  `classification` text NOT NULL,
  `row_count` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`batch_id`,`sheet_name`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON UPDATE no action ON DELETE restrict
);

CREATE TABLE IF NOT EXISTS `master_operational_events` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `source_hash` text NOT NULL,
  `source_sheet` text NOT NULL,
  `source_row_number` integer NOT NULL,
  `source_record_id` text,
  `occurred_on` text,
  `event_type` text NOT NULL,
  `description` text NOT NULL,
  `amount_rial` integer,
  `record_state` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `master_vehicle_id` text,
  `canonical_vehicle_id` text,
  `payload_json` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`batch_id`,`source_hash`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`canonical_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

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

CREATE TABLE IF NOT EXISTS `master_vehicle_registry` (
  `batch_id` text NOT NULL,
  `master_vehicle_id` text NOT NULL,
  `vehicle_file_id` text,
  `name` text NOT NULL,
  `plate` text,
  `model_year` integer,
  `color` text,
  `source_hash` text NOT NULL,
  `canonical_vehicle_id` text,
  `match_status` text NOT NULL DEFAULT 'نیازمند بازبینی',
  `match_reason` text,
  `payload_json` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  PRIMARY KEY (`batch_id`,`master_vehicle_id`),
  FOREIGN KEY (`batch_id`) REFERENCES `master_import_batches`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`canonical_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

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

CREATE TABLE IF NOT EXISTS `operational_reminders` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `reminder_type` text NOT NULL,
  `due_at` text NOT NULL,
  `assigned_to` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `payload_json` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS p0_attachment_integrity (
  attachment_id text PRIMARY KEY NOT NULL,
  content_sha256 text NOT NULL,
  object_key text NOT NULL UNIQUE,
  r2_version text NOT NULL,
  r2_etag text NOT NULL,
  verified_size_bytes integer NOT NULL,
  verified_at text NOT NULL,
  FOREIGN KEY (attachment_id) REFERENCES attachments(id) ON DELETE RESTRICT,
  CHECK (length(content_sha256)=64 AND content_sha256 NOT GLOB '*[^0-9a-f]*')
);

CREATE TABLE IF NOT EXISTS p0_attachment_intents (
  attachment_id text PRIMARY KEY NOT NULL,
  command_receipt_id text NOT NULL UNIQUE,
  organization_id text NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('work_order_update','provider_work')),
  source_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  object_key text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  expected_size_bytes integer NOT NULL CHECK (expected_size_bytes BETWEEN 1 AND 10485760),
  expected_content_sha256 text NOT NULL,
  state text NOT NULL DEFAULT 'pending_r2' CHECK (state IN ('pending_r2','available')),
  r2_version text,
  r2_etag text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  available_at text,
  FOREIGN KEY (command_receipt_id) REFERENCES p0_command_receipts(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(expected_content_sha256)=64 AND expected_content_sha256 NOT GLOB '*[^0-9a-f]*'),
  CHECK ((state='pending_r2' AND r2_version IS NULL AND r2_etag IS NULL AND available_at IS NULL) OR
         (state='available' AND r2_version IS NOT NULL AND r2_etag IS NOT NULL AND available_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_attachment_lifecycle (
  attachment_id text PRIMARY KEY NOT NULL,
  lifecycle_state text NOT NULL DEFAULT 'active'
    CHECK (lifecycle_state IN ('active','replaced','deleted')),
  supersedes_attachment_id text,
  replaced_by_attachment_id text,
  created_by_subject_id text NOT NULL,
  updated_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at text,
  delete_reason text,
  FOREIGN KEY (attachment_id) REFERENCES p0_attachment_intents(attachment_id) ON DELETE RESTRICT,
  FOREIGN KEY (supersedes_attachment_id) REFERENCES p0_attachment_intents(attachment_id) ON DELETE RESTRICT,
  FOREIGN KEY (replaced_by_attachment_id) REFERENCES p0_attachment_intents(attachment_id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((lifecycle_state='deleted' AND deleted_at IS NOT NULL AND length(trim(delete_reason))>0)
    OR (lifecycle_state<>'deleted' AND deleted_at IS NULL AND delete_reason IS NULL)),
  CHECK (supersedes_attachment_id IS NULL OR supersedes_attachment_id<>attachment_id),
  CHECK (replaced_by_attachment_id IS NULL OR replaced_by_attachment_id<>attachment_id)
);

CREATE TABLE IF NOT EXISTS p0_audit_events (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  actor_subject_id text NOT NULL,
  action text NOT NULL,
  entity_kind text NOT NULL,
  entity_id text NOT NULL,
  vehicle_id text,
  ownership_cycle_id text,
  request_fingerprint text NOT NULL,
  detail_json text NOT NULL DEFAULT '{}',
  recorded_at text NOT NULL,
  FOREIGN KEY (actor_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS p0_command_receipts (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  command_type text NOT NULL,
  idempotency_key text NOT NULL,
  request_fingerprint text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed')),
  target_kind text,
  target_id text,
  result_json text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at text,
  UNIQUE (organization_id,command_type,idempotency_key),
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((state='pending' AND completed_at IS NULL) OR
         (state='completed' AND target_kind IS NOT NULL AND target_id IS NOT NULL
          AND result_json IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_provider_work (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  provider_party_id text NOT NULL,
  work_description text NOT NULL,
  operational_status text NOT NULL CHECK (operational_status IN (
    'برنامه‌ریزی شده','در حال انجام','انجام شده','لغو شده')),
  performed_at text NOT NULL,
  recorded_at text NOT NULL,
  amount_state text NOT NULL CHECK (amount_state IN ('known','unpriced')),
  amount_rial integer,
  financial_review_state text NOT NULL CHECK (financial_review_state IN ('pending','not_required','resolved')),
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (provider_party_id) REFERENCES contact_entities(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(work_description)) BETWEEN 2 AND 3000),
  CHECK ((amount_state='unpriced' AND amount_rial IS NULL AND financial_review_state='pending') OR
         (amount_state='known' AND typeof(amount_rial)='integer' AND amount_rial>=0
          AND financial_review_state IN ('not_required','resolved')))
);

CREATE TABLE IF NOT EXISTS p0_provider_work_details (
  provider_work_id text PRIMARY KEY NOT NULL,
  work_title text NOT NULL,
  referred_at text NOT NULL,
  expected_completion_at text NOT NULL,
  reported_amount_rial integer,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (provider_work_id) REFERENCES p0_provider_work(id) ON DELETE RESTRICT,
  CHECK (length(trim(work_title)) BETWEEN 2 AND 180),
  CHECK (expected_completion_at>=referred_at),
  CHECK (reported_amount_rial IS NULL OR
    (typeof(reported_amount_rial)='integer' AND reported_amount_rial>0))
);

CREATE TABLE IF NOT EXISTS p0_record_lifecycle (
  entity_kind text NOT NULL,
  entity_id text NOT NULL,
  lifecycle_state text NOT NULL DEFAULT 'active' CHECK (lifecycle_state IN ('active','deleted')),
  created_by_subject_id text NOT NULL,
  updated_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at text,
  delete_reason text,
  PRIMARY KEY (entity_kind,entity_id),
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((lifecycle_state='deleted' AND deleted_at IS NOT NULL AND length(trim(delete_reason))>0)
    OR (lifecycle_state='active' AND deleted_at IS NULL AND delete_reason IS NULL))
);

CREATE TABLE IF NOT EXISTS p0_work_order_reviews (
  id text PRIMARY KEY NOT NULL,
  work_order_id text NOT NULL,
  update_id text NOT NULL UNIQUE,
  decision text NOT NULL CHECK (decision IN ('accepted','rejected')),
  note text NOT NULL DEFAULT '',
  reviewed_by_subject_id text NOT NULL,
  reviewed_at text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (work_order_id) REFERENCES p0_work_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (update_id) REFERENCES p0_work_order_updates(id) ON DELETE RESTRICT,
  FOREIGN KEY (reviewed_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(note)<=2000)
);

CREATE TABLE IF NOT EXISTS p0_work_order_updates (
  id text PRIMARY KEY NOT NULL,
  work_order_id text NOT NULL,
  progress_percent integer NOT NULL CHECK (progress_percent BETWEEN 0 AND 100),
  result_text text NOT NULL,
  performed_at text NOT NULL,
  recorded_at text NOT NULL,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (work_order_id) REFERENCES p0_work_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(result_text)) BETWEEN 2 AND 3000)
);

CREATE TABLE IF NOT EXISTS p0_work_orders (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  assignee_subject_id text NOT NULL,
  due_at text NOT NULL,
  priority text NOT NULL DEFAULT 'عادی' CHECK (priority IN ('عادی','مهم','فوری')),
  status text NOT NULL DEFAULT 'واگذار شده' CHECK (status IN (
    'واگذار شده','در حال انجام','منتظر بررسی','تأیید شده','برگشت برای اصلاح','لغو شده')),
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (assignee_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(title)) BETWEEN 2 AND 180),
  CHECK (length(description)<=3000)
);

CREATE TABLE IF NOT EXISTS `people` (
	`id` text PRIMARY KEY NOT NULL,
	`full_name` text NOT NULL,
	`role` text NOT NULL,
	`access_level` text NOT NULL,
	`email` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS pilot_account_security (
  person_id text PRIMARY KEY NOT NULL,
  password_change_required integer NOT NULL DEFAULT 1 CHECK (password_change_required IN (0,1)),
  activated_at text NOT NULL,
  password_changed_at text,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((password_change_required=1 AND password_changed_at IS NULL)
    OR (password_change_required=0 AND password_changed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS pilot_release_receipts (
  id text PRIMARY KEY NOT NULL,
  environment text NOT NULL CHECK (environment IN ('pilot-uat','pilot-real','restore-rehearsal')),
  source_commit text NOT NULL,
  schema_version text NOT NULL,
  deployed_at text NOT NULL,
  deployed_by_subject_id text,
  detail_json text NOT NULL DEFAULT '{}',
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (deployed_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `push_notification_dispatches` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `rule_key` text NOT NULL,
  `local_date` text NOT NULL,
  `subscription_id` text NOT NULL,
  `http_status` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE(`rule_key`,`local_date`,`subscription_id`)
);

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

CREATE TABLE IF NOT EXISTS `quality_checks` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `work_order_id` integer NOT NULL,
  `result` text NOT NULL,
  `checklist_json` text,
  `notes` text,
  `checked_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `r1_g01_bank_fact_cycles` (
  `bank_fact_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g01_command_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `command_type` text NOT NULL CHECK (`command_type`='r1_g01.cycle.acquire'),
  `idempotency_key` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `state` text NOT NULL DEFAULT 'pending' CHECK (`state` IN ('pending','completed')),
  `target_kind` text,
  `target_id` text,
  `result_hash` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text,
  UNIQUE (`command_type`,`idempotency_key`)
);

CREATE TABLE IF NOT EXISTS `r1_g01_cycle_entries` (
  `ownership_cycle_id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `cycle_number` integer NOT NULL CHECK (typeof(`cycle_number`)='integer' AND `cycle_number`>0),
  `full_vin` text NOT NULL CHECK (length(`full_vin`)=17 AND `full_vin`=upper(`full_vin`)),
  `entry_kind` text NOT NULL CHECK (`entry_kind` IN ('initial_acquisition','reacquisition')),
  `opened_on` text NOT NULL CHECK (date(`opened_on`) IS NOT NULL AND date(`opened_on`)=`opened_on`),
  `prior_ownership_cycle_id` text,
  `prior_closeout_id` text,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`prior_ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`prior_closeout_id`) REFERENCES `r1_g05_closeout_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g01_command_receipts`(`id`) ON DELETE RESTRICT,
  CHECK ((`entry_kind`='initial_acquisition' AND `prior_ownership_cycle_id` IS NULL AND `prior_closeout_id` IS NULL)
    OR (`entry_kind`='reacquisition' AND `prior_ownership_cycle_id` IS NOT NULL AND `prior_closeout_id` IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS `r1_g01_cycle_sales` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `event_id` text NOT NULL UNIQUE,
  `obligation_id` text NOT NULL UNIQUE,
  `buyer_party_id` text NOT NULL,
  `sale_price_rial` integer NOT NULL CHECK (typeof(`sale_price_rial`)='integer' AND `sale_price_rial`>0),
  `sold_on` text NOT NULL CHECK (date(`sold_on`) IS NOT NULL AND date(`sold_on`)=`sold_on`),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`buyer_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `target_kind` text NOT NULL CHECK (`target_kind` IN ('lot','movement','valuation_event','valuation','settlement')),
  `target_id` text NOT NULL,
  `action` text NOT NULL CHECK (`action` IN ('receipt','install','return','valuation_event','value','settle')),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`actor_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_item_baselines` (
  `item_id` integer PRIMARY KEY NOT NULL,
  `baseline_quantity` integer NOT NULL CHECK (typeof(`baseline_quantity`)='integer' AND `baseline_quantity`>=0),
  `captured_by_subject_id` text NOT NULL,
  `captured_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`captured_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_lot_valuations` (
  `lot_id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `valuation_event_id` text NOT NULL UNIQUE,
  `purchase_obligation_id` text NOT NULL UNIQUE,
  `supplier_party_id` text NOT NULL,
  `evidence_attachment_id` text NOT NULL UNIQUE,
  `evidence_content_sha256` text NOT NULL,
  `unit_cost_rial` integer NOT NULL CHECK (typeof(`unit_cost_rial`)='integer' AND `unit_cost_rial`>0),
  `purchase_obligation_amount_rial` integer NOT NULL
    CHECK (typeof(`purchase_obligation_amount_rial`)='integer' AND `purchase_obligation_amount_rial`>0),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`valuation_event_id`) REFERENCES `r1_g02_lot_valuation_events`(`event_id`) ON DELETE RESTRICT,
  FOREIGN KEY (`purchase_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`supplier_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`evidence_attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (length(`evidence_content_sha256`)=64 AND lower(`evidence_content_sha256`) NOT GLOB '*[^0-9a-f]*')
);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_lots` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `item_id` integer NOT NULL,
  `receipt_movement_id` integer NOT NULL UNIQUE,
  `receipt_event_id` text NOT NULL UNIQUE,
  `context_vehicle_id` text NOT NULL,
  `context_ownership_cycle_id` text NOT NULL,
  `received_quantity` integer NOT NULL CHECK (typeof(`received_quantity`)='integer' AND `received_quantity`>0),
  `received_on` text NOT NULL CHECK (date(`received_on`)=`received_on`),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`item_id`) REFERENCES `r1_g02_inventory_item_baselines`(`item_id`) ON DELETE RESTRICT,
  FOREIGN KEY (`receipt_movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`receipt_event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`context_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`context_ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_inventory_movement_effects` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `lot_id` text NOT NULL,
  `event_id` text NOT NULL UNIQUE,
  `ownership_cycle_id` text NOT NULL,
  `movement_kind` text NOT NULL CHECK (`movement_kind` IN ('receipt','install','return')),
  `parent_movement_id` integer,
  `quantity` integer NOT NULL CHECK (typeof(`quantity`)='integer' AND `quantity`>0),
  `stock_effect` integer NOT NULL CHECK (typeof(`stock_effect`)='integer'),
  `reason_code` text NOT NULL CHECK (length(trim(`reason_code`))>0),
  `business_occurred_on` text NOT NULL CHECK (date(`business_occurred_on`)=`business_occurred_on`),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `recorder_subject_id` text NOT NULL,
  `performer_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`parent_movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recorder_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`performer_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK ((`movement_kind`='receipt' AND `parent_movement_id` IS NULL AND `stock_effect`=`quantity`)
    OR (`movement_kind`='install' AND `parent_movement_id` IS NULL AND `stock_effect`=-`quantity`)
    OR (`movement_kind`='return' AND `parent_movement_id` IS NOT NULL AND `stock_effect`=`quantity`))
);

CREATE TABLE IF NOT EXISTS `r1_g02_lot_valuation_events` (
  `event_id` text PRIMARY KEY NOT NULL,
  `lot_id` text NOT NULL UNIQUE,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `business_occurred_on` text NOT NULL CHECK (date(`business_occurred_on`)=`business_occurred_on`),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g02_settlement_links` (
  `lot_id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `purchase_obligation_id` text NOT NULL UNIQUE,
  `bank_fact_id` text NOT NULL UNIQUE,
  `allocation_id` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `settled_by_subject_id` text NOT NULL,
  `settled_on` text NOT NULL CHECK (date(`settled_on`)=`settled_on`),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`lot_id`) REFERENCES `r1_g02_inventory_lots`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`purchase_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`allocation_id`) REFERENCES `finance_allocations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`settled_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g03_allocation_links` (
  `allocation_id` text PRIMARY KEY NOT NULL,
  `relationship_id` text NOT NULL UNIQUE,
  `bank_fact_id` text NOT NULL UNIQUE,
  `obligation_id` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_membership_id` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`allocation_id`) REFERENCES `finance_allocations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`relationship_id`) REFERENCES `r1_g03_payer_relationships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g03_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `target_kind` text NOT NULL CHECK (`target_kind` IN ('payer_relationship','bank_fact','allocation')),
  `target_id` text NOT NULL,
  `action` text NOT NULL CHECK (`action` IN ('link','record_error','reverse','record_valid','allocate')),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL CHECK (length(trim(`reason_code`))>0),
  `request_fingerprint` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`actor_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g03_bank_fact_contexts` (
  `bank_fact_id` text PRIMARY KEY NOT NULL,
  `relationship_id` text NOT NULL,
  `fact_kind` text NOT NULL
    CHECK (`fact_kind` IN ('erroneous_original','reversal','valid')),
  `reason_code` text,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_membership_id` text NOT NULL,
  `recorded_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`relationship_id`) REFERENCES `r1_g03_payer_relationships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recorded_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  UNIQUE (`relationship_id`,`fact_kind`),
  CHECK ((`fact_kind`='reversal' AND `reason_code` IS NOT NULL AND length(trim(`reason_code`))>0)
    OR (`fact_kind`<>'reversal' AND `reason_code` IS NULL))
);

CREATE TABLE IF NOT EXISTS `r1_g03_payer_relationships` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `event_id` text NOT NULL UNIQUE,
  `sale_obligation_id` text NOT NULL UNIQUE,
  `buyer_party_id` text NOT NULL,
  `payer_party_id` text NOT NULL,
  `recipient_party_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `relationship_kind` text NOT NULL DEFAULT 'third_party_payer'
    CHECK (`relationship_kind`='third_party_payer'),
  `authorization_reference` text NOT NULL CHECK (length(trim(`authorization_reference`))>0),
  `source_reference` text NOT NULL CHECK (length(trim(`source_reference`))>0),
  `source_identity` text NOT NULL UNIQUE,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sale_obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`buyer_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`payer_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recipient_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`buyer_party_id`<>`payer_party_id`)
);

CREATE TABLE IF NOT EXISTS `r1_g04_audit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `transfer_id` text NOT NULL,
  `effect_id` text,
  `command_receipt_id` text NOT NULL,
  `target_kind` text NOT NULL CHECK (`target_kind` IN ('transfer','effect','reconciliation')),
  `target_id` text NOT NULL,
  `action` text NOT NULL CHECK (`action` IN ('create','correct','reverse','reconcile')),
  `actor_subject_id` text NOT NULL,
  `reason_code` text NOT NULL,
  `before_hash` text,
  `after_hash` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`transfer_id`) REFERENCES `r1_g04_internal_transfers`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`effect_id`) REFERENCES `r1_g04_transfer_effects`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g04_command_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `command_type` text NOT NULL,
  `idempotency_key` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `state` text NOT NULL DEFAULT 'pending' CHECK (`state` IN ('pending','completed')),
  `target_kind` text,
  `target_id` text,
  `result_hash` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text,
  UNIQUE (`command_type`,`idempotency_key`)
);

CREATE TABLE IF NOT EXISTS `r1_g04_internal_transfers` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `source_account_id` text NOT NULL,
  `destination_account_id` text NOT NULL,
  `currency` text NOT NULL DEFAULT 'IRR' CHECK (`currency`='IRR'),
  `source_reference` text NOT NULL,
  `destination_reference` text NOT NULL,
  `created_membership_id` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`source_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`destination_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT,
  CHECK (`source_account_id`<>`destination_account_id`)
);

CREATE TABLE IF NOT EXISTS `r1_g04_membership_account_scopes` (
  `membership_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `permission` text NOT NULL CHECK (`permission` IN ('read','debit','credit')),
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `granted_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`membership_id`,`financial_account_id`,`permission`,`valid_from`),
  FOREIGN KEY (`membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE TABLE IF NOT EXISTS `r1_g04_organization_accounts` (
  `organization_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `created_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`organization_id`,`financial_account_id`,`valid_from`),
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE TABLE IF NOT EXISTS `r1_g04_reconciliations` (
  `id` text PRIMARY KEY NOT NULL,
  `transfer_id` text NOT NULL,
  `effect_id` text NOT NULL UNIQUE,
  `result_state` text NOT NULL CHECK (`result_state`='balanced'),
  `note` text,
  `snapshot_hash` text NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `reconciled_membership_id` text NOT NULL,
  `reconciled_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`transfer_id`) REFERENCES `r1_g04_internal_transfers`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`effect_id`) REFERENCES `r1_g04_transfer_effects`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`reconciled_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g04_transfer_effects` (
  `id` text PRIMARY KEY NOT NULL,
  `transfer_id` text NOT NULL,
  `effect_kind` text NOT NULL CHECK (`effect_kind` IN ('original','correction','reversal')),
  `revision` integer NOT NULL CHECK (typeof(`revision`)='integer' AND `revision`>0),
  `pair_id` text NOT NULL UNIQUE,
  `source_bank_fact_id` text NOT NULL UNIQUE,
  `destination_bank_fact_id` text NOT NULL UNIQUE,
  `amount_rial` integer NOT NULL CHECK (typeof(`amount_rial`)='integer' AND `amount_rial`>0),
  `posting_at` text NOT NULL,
  `reason_code` text NOT NULL,
  `predecessor_effect_id` text,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_membership_id` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`transfer_id`) REFERENCES `r1_g04_internal_transfers`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`pair_id`) REFERENCES `finance_internal_transfer_pairs_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`destination_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`predecessor_effect_id`) REFERENCES `r1_g04_transfer_effects`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g04_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_membership_id`) REFERENCES `r1_g05_organization_memberships`(`id`) ON DELETE RESTRICT,
  UNIQUE (`transfer_id`,`revision`),
  CHECK (`source_bank_fact_id`<>`destination_bank_fact_id`),
  CHECK ((`effect_kind`='original' AND `revision`=1 AND `predecessor_effect_id` IS NULL)
    OR (`effect_kind` IN ('correction','reversal') AND `revision`>1 AND `predecessor_effect_id` IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS `r1_g05_attachment_integrity` (
  `attachment_id` text PRIMARY KEY NOT NULL,
  `stable_source_key` text NOT NULL UNIQUE,
  `content_sha256` text NOT NULL,
  `object_key` text NOT NULL UNIQUE,
  `r2_version` text NOT NULL,
  `r2_etag` text NOT NULL,
  `source_kind` text NOT NULL CHECK (`source_kind`='canonical_event'),
  `source_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `authorization_class` text NOT NULL CHECK (`authorization_class` IN ('operational','financial')),
  `availability_state` text NOT NULL DEFAULT 'available' CHECK (`availability_state`='available'),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  CHECK (length(`content_sha256`)=64 AND `content_sha256` NOT GLOB '*[^0-9a-f]*')
);

CREATE TABLE IF NOT EXISTS `r1_g05_attachment_intents` (
  `attachment_id` text PRIMARY KEY NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `stable_source_key` text NOT NULL UNIQUE,
  `expected_content_sha256` text NOT NULL,
  `expected_size_bytes` integer NOT NULL CHECK (`expected_size_bytes`>0),
  `object_key` text NOT NULL UNIQUE,
  `file_name` text NOT NULL,
  `content_type` text NOT NULL,
  `source_kind` text NOT NULL CHECK (`source_kind`='canonical_event'),
  `source_id` text NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `authorization_class` text NOT NULL CHECK (`authorization_class` IN ('operational','financial')),
  `state` text NOT NULL DEFAULT 'pending_r2' CHECK (`state` IN ('pending_r2','available')),
  `r2_version` text,
  `r2_etag` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `available_at` text,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  CHECK (length(`expected_content_sha256`)=64 AND `expected_content_sha256` NOT GLOB '*[^0-9a-f]*'),
  CHECK ((`state`='pending_r2' AND `r2_version` IS NULL AND `r2_etag` IS NULL AND `available_at` IS NULL)
      OR (`state`='available' AND `r2_version` IS NOT NULL AND `r2_etag` IS NOT NULL AND `available_at` IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS `r1_g05_closeout_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `idempotency_key` text NOT NULL UNIQUE,
  `request_fingerprint` text NOT NULL,
  `financial_snapshot_hash` text NOT NULL,
  `effective_sale_revenue_rial` integer NOT NULL,
  `acquisition_cost_rial` integer NOT NULL,
  `direct_cost_rial` integer NOT NULL,
  `vehicle_profit_rial` integer NOT NULL,
  `party_balance_residual_rial` integer NOT NULL,
  `inventory_effect_count` integer NOT NULL,
  `closed_on` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  CHECK (typeof(`effective_sale_revenue_rial`)='integer' AND `effective_sale_revenue_rial`>=0),
  CHECK (typeof(`acquisition_cost_rial`)='integer' AND `acquisition_cost_rial`>=0),
  CHECK (typeof(`direct_cost_rial`)='integer' AND `direct_cost_rial`>=0),
  CHECK (typeof(`vehicle_profit_rial`)='integer'),
  CHECK (typeof(`party_balance_residual_rial`)='integer' AND `party_balance_residual_rial`>=0),
  CHECK (typeof(`inventory_effect_count`)='integer' AND `inventory_effect_count`>=0)
);

CREATE TABLE IF NOT EXISTS `r1_g05_command_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `command_type` text NOT NULL,
  `idempotency_key` text NOT NULL,
  `request_fingerprint` text NOT NULL,
  `state` text NOT NULL DEFAULT 'pending' CHECK (`state` IN ('pending','completed')),
  `target_kind` text,
  `target_id` text,
  `result_hash` text,
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text,
  UNIQUE (`command_type`,`idempotency_key`)
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_envelopes` (
  `event_id` text PRIMARY KEY NOT NULL,
  `business_occurred_on` text NOT NULL,
  `recorded_at` text NOT NULL,
  `recorder_subject_id` text NOT NULL,
  `performer_subject_id` text NOT NULL,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`recorder_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`performer_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (date(`business_occurred_on`)=`business_occurred_on`)
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_projection_heads` (
  `event_id` text NOT NULL,
  `projection_kind` text NOT NULL CHECK (`projection_kind` IN ('vehicle_dossier','ownership_cycle','yearbook')),
  `source_revision` integer NOT NULL CHECK (`source_revision`>0),
  `payload_hash` text NOT NULL,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`event_id`,`projection_kind`),
  FOREIGN KEY (`event_id`,`source_revision`)
    REFERENCES `r1_g05_event_revisions`(`event_id`,`revision`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_revisions` (
  `id` text PRIMARY KEY NOT NULL,
  `event_id` text NOT NULL,
  `revision` integer NOT NULL CHECK (`revision`>0 AND typeof(`revision`)='integer'),
  `event_type` text NOT NULL,
  `attachment_authorization_class` text NOT NULL
    CHECK (`attachment_authorization_class` IN ('operational','financial')),
  `title` text NOT NULL,
  `description` text NOT NULL DEFAULT '',
  `status` text NOT NULL,
  `correction_reason` text,
  `correction_of_revision` integer,
  `command_receipt_id` text NOT NULL UNIQUE,
  `created_by_subject_id` text NOT NULL,
  `recorded_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (`event_id`,`revision`),
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `r1_g05_command_receipts`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`,`correction_of_revision`)
    REFERENCES `r1_g05_event_revisions`(`event_id`,`revision`) ON DELETE RESTRICT,
  CHECK ((`revision`=1 AND `correction_of_revision` IS NULL) OR
         (`revision`>1 AND `correction_of_revision`=`revision`-1))
);

CREATE TABLE IF NOT EXISTS `r1_g05_event_task_links` (
  `event_id` text PRIMARY KEY NOT NULL,
  `task_id` integer NOT NULL UNIQUE,
  `assignee_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`assignee_subject_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `r1_g05_finance_event_links` (
  `obligation_id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `event_id` text NOT NULL,
  `evidence_attachment_id` text,
  `inventory_movement_id` integer,
  `economic_role` text NOT NULL CHECK (`economic_role` IN ('acquisition_cost','direct_installed_part_cost','sale_revenue')),
  `economic_source_identity` text NOT NULL,
  `materiality` text NOT NULL DEFAULT 'material' CHECK (`materiality`='material'),
  `created_by_subject_id` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`obligation_id`) REFERENCES `finance_obligations_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`event_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`evidence_attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`inventory_movement_id`) REFERENCES `inventory_movements`(`id`) ON DELETE RESTRICT,
  CHECK ((`economic_role`='direct_installed_part_cost')=(`evidence_attachment_id` IS NOT NULL)),
  CHECK ((`economic_role`='direct_installed_part_cost')=(`inventory_movement_id` IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS `r1_g05_membership_object_scopes` (
  `id` text PRIMARY KEY NOT NULL,
  `membership_id` text NOT NULL,
  `scope_kind` text NOT NULL CHECK (`scope_kind` IN ('organization','vehicle','ownership_cycle','event','attachment')),
  `object_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `granted_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`membership_id`) REFERENCES `r1_g05_organization_memberships` (`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`),
  UNIQUE (`membership_id`,`scope_kind`,`object_id`,`valid_from`)
);

CREATE TABLE IF NOT EXISTS `r1_g05_membership_role_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `membership_id` text NOT NULL,
  `role_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `revoked_at` text,
  `assigned_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`membership_id`) REFERENCES `r1_g05_organization_memberships` (`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`role_id`) REFERENCES `authorization_roles` (`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE TABLE IF NOT EXISTS `r1_g05_organization_memberships` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL,
  `subject_id` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `disabled_at` text,
  `revoked_at` text,
  `assigned_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (`valid_to` IS NULL OR `valid_to`>`valid_from`),
  CHECK (`disabled_at` IS NULL OR `disabled_at`>=`valid_from`),
  CHECK (`revoked_at` IS NULL OR `revoked_at`>=`valid_from`)
);

CREATE TABLE IF NOT EXISTS `record_sources` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` text NOT NULL,
  `source_type` text NOT NULL,
  `source_ref` text,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `review_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `registered_by` text NOT NULL,
  `registered_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS `sales_operation_cycles` (
  `sales_operation_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`sales_operation_id`) REFERENCES `sales_operations`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `sales_operations` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `buyer_name` text NOT NULL,
  `buyer_mobile` text,
  `status` text DEFAULT 'پیگیری' NOT NULL,
  `plate_transfer_status` text DEFAULT 'باز' NOT NULL,
  `delivery_status` text DEFAULT 'تحویل‌نشده' NOT NULL,
  `next_follow_up_at` text,
  `notes` text,
  `created_by` text NOT NULL,
  `updated_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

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

CREATE TABLE IF NOT EXISTS `service_catalog` (
  `id` text PRIMARY KEY NOT NULL,
  `title` text NOT NULL,
  `category` text NOT NULL,
  `requires_vehicle` integer DEFAULT true NOT NULL,
  `active` integer DEFAULT true NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_amount_details` (
  `invoice_id` text PRIMARY KEY NOT NULL,
  `subtotal_rial` integer NOT NULL,
  `vat_rial` integer DEFAULT 0 NOT NULL,
  `discount_rial` integer DEFAULT 0 NOT NULL,
  `allocation_scope` text DEFAULT 'نیازمند تعیین' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_controls` (
  `invoice_id` text PRIMARY KEY NOT NULL,
  `bank_reconciliation_status` text DEFAULT 'نیازمند تطبیق' NOT NULL,
  `allocation_status` text DEFAULT 'نیازمند کنترل تخصیص' NOT NULL,
  `confirmed_transaction_id` integer,
  `confirmed_by` text,
  `confirmed_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`confirmed_transaction_id`) REFERENCES `finance_transactions`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_cycles` (
  `invoice_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `supplier_invoice_lines` (
  `id` text PRIMARY KEY NOT NULL,
  `invoice_id` text NOT NULL,
  `description` text NOT NULL,
  `quantity` real DEFAULT 1 NOT NULL,
  `line_amount_rial` integer NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`invoice_id`) REFERENCES `supplier_invoices`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `supplier_invoices` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `supplier_name` text NOT NULL,
  `invoice_number` text,
  `invoice_date` text NOT NULL,
  `total_amount_rial` integer NOT NULL,
  `settlement_status` text DEFAULT 'پرداخت‌نشده' NOT NULL,
  `description` text,
  `vehicle_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

CREATE TABLE IF NOT EXISTS `task_cycles` (
  `task_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`vehicle_id` text,
	`assignee` text NOT NULL,
	`created_by` text NOT NULL,
	`due_at` text,
	`priority` text DEFAULT 'عادی' NOT NULL,
	`tone` text DEFAULT 'neutral' NOT NULL,
	`status` text DEFAULT 'باز' NOT NULL,
	`completed_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL, `collaborator` text,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `vehicle_asset_identities` (
  `vehicle_id` text PRIMARY KEY NOT NULL,
  `full_vin` text,
  `vin_last9` text,
  `legacy_chassis_number` text,
  `engine_number` text,
  `identity_status` text DEFAULT 'نیازمند تکمیل' NOT NULL,
  `identity_source` text,
  `confirmed_by_user_id` text,
  `confirmed_by` text,
  `confirmed_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`confirmed_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`full_vin` IS NULL OR (length(trim(`full_vin`))=17 AND instr(trim(`full_vin`),' ')=0)),
  CHECK (`vin_last9` IS NULL OR length(trim(`vin_last9`))=9)
);

CREATE TABLE IF NOT EXISTS `vehicle_closure_cycles` (
  `closure_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`closure_id`) REFERENCES `vehicle_closures`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_closures` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL UNIQUE,
  `sale_deal_id` text NOT NULL UNIQUE,
  `sales_operation_id` integer,
  `handover_movement_id` integer NOT NULL,
  `sale_price_rial` integer NOT NULL,
  `reconciled_rial` integer NOT NULL,
  `plate_transfer_status` text NOT NULL,
  `legal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `deal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `closure_note` text,
  `snapshot_json` text NOT NULL,
  `closed_by_user_id` text NOT NULL,
  `closed_by` text NOT NULL,
  `closed_at` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sale_deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sales_operation_id`) REFERENCES `sales_operations`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`handover_movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`closed_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_cycle_closures_v21` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text NOT NULL UNIQUE,
  `sale_deal_id` text UNIQUE,
  `sales_operation_id` integer,
  `handover_movement_id` integer,
  `sale_price_rial` integer DEFAULT 0 NOT NULL,
  `reconciled_rial` integer DEFAULT 0 NOT NULL,
  `plate_transfer_status` text NOT NULL,
  `legal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `deal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `close_reason` text DEFAULT 'فروش' NOT NULL,
  `closure_note` text,
  `snapshot_json` text NOT NULL,
  `closed_by_user_id` text,
  `closed_by` text NOT NULL,
  `closed_at` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sale_deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sales_operation_id`) REFERENCES `sales_operations`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`handover_movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`closed_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_deal_cycles` (
  `deal_id` text PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_deals` (
  `id` text PRIMARY KEY NOT NULL,
  `source_submission_id` text NOT NULL UNIQUE,
  `vehicle_id` text,
  `deal_kind` text NOT NULL,
  `counterparty` text NOT NULL,
  `total_price_rial` integer NOT NULL,
  `deposit_rial` integer,
  `commission_rial` integer,
  `delivery_status` text DEFAULT 'تحویل نشده' NOT NULL,
  `deal_date` text NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE NO ACTION
);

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

CREATE TABLE IF NOT EXISTS `vehicle_expense_cycles` (
  `expense_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`expense_id`) REFERENCES `vehicle_expenses`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_expenses` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text,
  `title` text NOT NULL,
  `expense_type` text NOT NULL DEFAULT 'خدمات',
  `amount_rial` integer,
  `expense_date` text,
  `counterparty` text,
  `payment_status` text NOT NULL DEFAULT 'ثبت‌شده',
  `document_status` text NOT NULL DEFAULT 'بدون مدرک',
  `description` text,
  `created_by` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`)
);

CREATE TABLE IF NOT EXISTS `vehicle_identity_details` (
  `vehicle_id` text PRIMARY KEY NOT NULL,
  `chassis_number` text,
  `engine_number` text,
  `ownership_type` text DEFAULT 'نامشخص' NOT NULL,
  `entry_date` text,
  `title_document_status` text DEFAULT 'نامشخص' NOT NULL,
  `power_of_attorney_status` text DEFAULT 'نامشخص' NOT NULL,
  `inspection_status` text DEFAULT 'نامشخص' NOT NULL,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_identity_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `event_type` text NOT NULL,
  `old_value` text,
  `new_value` text NOT NULL,
  `effective_at` text,
  `source_type` text,
  `source_ref` text,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `review_status` text DEFAULT 'نیازمند بررسی' NOT NULL,
  `recorded_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `vehicle_intakes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`vehicle_id` text NOT NULL,
	`seller_name` text NOT NULL,
	`purchase_date` text NOT NULL,
	`purchase_price_rial` integer,
	`deposit_rial` integer,
	`green_card_seen` integer DEFAULT false NOT NULL,
	`fines_checked` integer DEFAULT false NOT NULL,
	`fines_status` text DEFAULT 'نامشخص' NOT NULL,
	`legal_complaint_checked` integer DEFAULT false NOT NULL,
	`legal_complaint_result` text DEFAULT 'نامشخص' NOT NULL,
	`criminal_complaint_checked` integer DEFAULT false NOT NULL,
	`criminal_complaint_result` text DEFAULT 'نامشخص' NOT NULL,
	`insurance_checked` integer DEFAULT false NOT NULL,
	`insurance_expires_at` text,
	`lien_status` text DEFAULT 'نامشخص' NOT NULL,
	`registration_document` integer DEFAULT false NOT NULL,
	`vehicle_card` integer DEFAULT false NOT NULL,
	`insurance_document` integer DEFAULT false NOT NULL,
	`jack` integer DEFAULT false NOT NULL,
	`wheel_wrench` integer DEFAULT false NOT NULL,
	`jack_rod` integer DEFAULT false NOT NULL,
	`spare_tire` integer DEFAULT false NOT NULL,
	`notes` text,
	`readiness_status` text DEFAULT 'ناقص' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `vehicle_movement_contexts` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `direction` text NOT NULL,
  `fuel_level` text DEFAULT 'نامشخص' NOT NULL,
  `delivered_by` text,
  `received_by` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_movement_cycles` (
  `movement_id` integer PRIMARY KEY NOT NULL,
  `ownership_cycle_id` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_movement_snapshots` (
  `source_submission_id` text PRIMARY KEY NOT NULL,
  `domain_record_id` text NOT NULL UNIQUE,
  `movement_id` integer NOT NULL UNIQUE,
  `odometer` integer,
  `documents_json` text NOT NULL,
  `equipment_json` text NOT NULL,
  `body_condition` text,
  `missing_items` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_submission_id`) REFERENCES `business_forms`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`domain_record_id`) REFERENCES `domain_records`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS `vehicle_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`vehicle_id` text NOT NULL,
	`from_location` text,
	`to_location` text NOT NULL,
	`purpose` text NOT NULL,
	`handed_to` text,
	`moved_by` text NOT NULL,
	`expected_return_at` text,
	`returned_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `vehicle_operational_aliases` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text,
  `plate_assignment_id` text,
  `alias` text NOT NULL,
  `alias_kind` text NOT NULL,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`plate_assignment_id`) REFERENCES `vehicle_plate_assignments`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to` >= `valid_from`)
);

CREATE TABLE IF NOT EXISTS `vehicle_ownership_cycles` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `cycle_number` integer NOT NULL,
  `cycle_type` text DEFAULT 'مالکیتی' NOT NULL,
  `opened_on` text NOT NULL,
  `closed_on` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `entry_party_id` text,
  `exit_party_id` text,
  `notes` text,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE (`vehicle_id`,`cycle_number`),
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`entry_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`exit_party_id`) REFERENCES `contact_entities`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`closed_on` IS NULL OR `closed_on` >= `opened_on`)
);

CREATE TABLE IF NOT EXISTS `vehicle_plate_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL,
  `ownership_cycle_id` text,
  `plate_display` text NOT NULL,
  `normalized_plate` text NOT NULL,
  `middle_three` text,
  `iran_code` text,
  `plate_letter` text,
  `valid_from` text NOT NULL,
  `valid_to` text,
  `status` text DEFAULT 'فعال' NOT NULL,
  `assignment_reason` text,
  `evidence_ref` text,
  `created_by_user_id` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`ownership_cycle_id`) REFERENCES `vehicle_ownership_cycles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`created_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT,
  CHECK (`valid_to` IS NULL OR `valid_to` >= `valid_from`)
);

CREATE TABLE IF NOT EXISTS `vehicles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`plate` text NOT NULL,
	`model_year` integer,
	`color` text,
	`lifecycle_stage` text DEFAULT 'ورود' NOT NULL,
	`status` text NOT NULL,
	`status_tone` text DEFAULT 'blue' NOT NULL,
	`current_location` text NOT NULL,
	`current_responsible` text,
	`open_action` text,
	`follow_up_at` text,
	`insurance_expires_at` text,
	`sold` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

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

CREATE TABLE IF NOT EXISTS `voice_notes` (
  `id` text PRIMARY KEY NOT NULL,
  `object_key` text NOT NULL,
  `file_name` text NOT NULL,
  `content_type` text NOT NULL,
  `size_bytes` integer NOT NULL,
  `duration_seconds` integer,
  `transcript` text,
  `ai_status` text DEFAULT 'در انتظار پردازش' NOT NULL,
  `error_message` text,
  `uploaded_by` text NOT NULL,
  `processed_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS `voice_proposals` (
  `id` text PRIMARY KEY NOT NULL,
  `voice_note_id` text NOT NULL,
  `sequence_no` integer NOT NULL DEFAULT 1,
  `action_type` text NOT NULL,
  `title` text NOT NULL,
  `summary` text,
  `data_json` text NOT NULL,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `status` text DEFAULT 'پیش‌نویس' NOT NULL,
  `questions_json` text,
  `approved_by` text,
  `approved_at` text,
  `created_entity_type` text,
  `created_entity_id` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`voice_note_id`) REFERENCES `voice_notes`(`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `work_order_links` (
  `work_order_id` integer PRIMARY KEY NOT NULL,
  `contractor_contact_id` text,
  `service_id` text,
  `movement_id` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`contractor_contact_id`) REFERENCES `contact_entities`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`service_id`) REFERENCES `service_catalog`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS `work_order_updates` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `work_order_id` integer NOT NULL,
  `status` text NOT NULL,
  `progress_percent` integer,
  `note` text,
  `next_follow_up_at` text,
  `created_by` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `work_orders` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `vehicle_id` text NOT NULL,
  `contractor` text NOT NULL,
  `service_type` text NOT NULL,
  `description` text NOT NULL,
  `assigned_by` text NOT NULL,
  `delivered_by` text,
  `due_at` text,
  `status` text DEFAULT 'ارجاع‌شده' NOT NULL,
  `quality_status` text DEFAULT 'بررسی‌نشده' NOT NULL,
  `notes` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE INDEX IF NOT EXISTS `action_drafts_creator_idx`
ON `action_drafts` (`created_by`,`status`,`created_at`);

CREATE INDEX IF NOT EXISTS `ai_messages_person_idx` ON `ai_messages` (`person_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `app_notifications_entity_idx`
ON `app_notifications` (`entity_type`,`entity_id`);

CREATE INDEX IF NOT EXISTS `app_notifications_target_idx`
ON `app_notifications` (`target_user_id`,`read_at`,`created_at`);

CREATE INDEX IF NOT EXISTS `auth_sessions_expiry_idx` ON `auth_sessions` (`expires_at`);

CREATE INDEX IF NOT EXISTS `authorization_assignments_subject_time_idx`
ON `authorization_assignments` (`subject_id`, `valid_from`, `valid_to`);

CREATE INDEX IF NOT EXISTS `authorization_delegations_delegate_time_idx`
ON `authorization_delegations` (`delegate_subject_id`, `valid_from`, `valid_to`);

CREATE INDEX IF NOT EXISTS `bank_identifier_directory_lookup_idx`
ON `bank_identifier_directory` (`normalized_identifier`,`owner_status`,`confidence`);

CREATE INDEX IF NOT EXISTS `business_forms_creator_idx`
ON `business_forms` (`created_by_user_id`,`form_type`,`created_at`);

CREATE INDEX IF NOT EXISTS `business_forms_type_date_idx`
ON `business_forms` (`form_type`,`entry_date`,`created_at`);

CREATE INDEX IF NOT EXISTS `business_forms_vehicle_idx`
ON `business_forms` (`vehicle_id`,`form_type`,`entry_date`);

CREATE INDEX IF NOT EXISTS `contact_entities_group_idx` ON `contact_entities` (`entity_group`,`active`);

CREATE INDEX IF NOT EXISTS `daily_event_contexts_performer_idx`
ON `daily_event_contexts` (`performed_by`,`activity_type`);

CREATE INDEX IF NOT EXISTS `domain_record_cycles_cycle_idx`
ON `domain_record_cycles` (`ownership_cycle_id`,`domain_record_id`);

CREATE INDEX IF NOT EXISTS `domain_records_vehicle_date_idx`
ON `domain_records` (`vehicle_id`,`occurred_on`,`domain_type`);

CREATE INDEX IF NOT EXISTS `finance_accounts_v2_canonical_identity_idx`
ON `finance_accounts_v2` (`canonical_identity_key`);

CREATE INDEX IF NOT EXISTS `finance_accounts_v2_identifier_fingerprint_idx`
ON `finance_accounts_v2` (`identifier_fingerprint`)
WHERE `identifier_fingerprint` IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS `finance_accounts_v2_supersedes_unique`
ON `finance_accounts_v2` (`supersedes_account_id`)
WHERE `supersedes_account_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_allocations_v2_bank_idx`
ON `finance_allocations_v2` (`bank_fact_id`,`record_state`,`effect_type`);

CREATE INDEX IF NOT EXISTS `finance_allocations_v2_obligation_idx`
ON `finance_allocations_v2` (`obligation_id`,`record_state`,`effect_type`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_allocations_v2_reversal_unique`
ON `finance_allocations_v2` (`reversal_of_allocation_id`)
WHERE `reversal_of_allocation_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_audit_events_v2_target_idx`
ON `finance_audit_events_v2` (`target_kind`,`target_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `finance_bank_fact_evidence_v2_fact_idx`
ON `finance_bank_fact_evidence_v2` (`bank_fact_id`,`sensitivity`);

CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_account_posting_idx`
ON `finance_bank_facts_v2` (`financial_account_id`,`posting_at`,`direction`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_bank_facts_v2_reversal_unique`
ON `finance_bank_facts_v2` (`reversal_of_bank_fact_id`)
WHERE `reversal_of_bank_fact_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_source_fingerprint_idx`
ON `finance_bank_facts_v2` (`source_fingerprint`);

CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_source_identity_idx`
ON `finance_bank_facts_v2` (`source_identity_key`);

CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_source_row_idx`
ON `finance_bank_facts_v2` (`financial_account_id`,`source_artifact_hash`,`source_row_key`)
WHERE `source_artifact_hash` IS NOT NULL AND `source_row_key` IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS `finance_bank_facts_v2_supersedes_unique`
ON `finance_bank_facts_v2` (`supersedes_bank_fact_id`)
WHERE `supersedes_bank_fact_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_commitment_cycles_v2_cycle_idx`
ON `finance_commitment_cycles_v2` (`ownership_cycle_id`,`commitment_id`);

CREATE INDEX IF NOT EXISTS `finance_inquiries_asker_idx`
ON `finance_inquiries` (`asked_by`,`status`,`updated_at`);

CREATE INDEX IF NOT EXISTS `finance_inquiries_transaction_idx`
ON `finance_inquiries` (`transaction_id`,`updated_at`);

CREATE INDEX IF NOT EXISTS `finance_inquiries_vehicle_idx`
ON `finance_inquiries` (`vehicle_id`,`updated_at`);

CREATE INDEX IF NOT EXISTS `finance_inquiry_messages_case_idx`
ON `finance_inquiry_messages` (`inquiry_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `finance_inquiry_recipients_user_idx`
ON `finance_inquiry_recipients` (`user_id`,`created_at`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_internal_transfer_pairs_v2_reversal_unique`
ON `finance_internal_transfer_pairs_v2` (`reversal_of_transfer_pair_id`)
WHERE `reversal_of_transfer_pair_id` IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS `finance_internal_transfer_pairs_v2_root_facts_unique`
ON `finance_internal_transfer_pairs_v2` (`outflow_bank_fact_id`,`inflow_bank_fact_id`)
WHERE `supersedes_transfer_pair_id` IS NULL AND `reversal_of_transfer_pair_id` IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS `finance_internal_transfer_pairs_v2_supersedes_unique`
ON `finance_internal_transfer_pairs_v2` (`supersedes_transfer_pair_id`)
WHERE `supersedes_transfer_pair_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_obligation_cycles_v2_cycle_idx`
ON `finance_obligation_cycles_v2` (`ownership_cycle_id`,`obligation_id`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_obligation_parties_v2_current_account_unique`
ON `finance_obligation_parties_v2` (`obligation_id`)
WHERE `party_role`='current_account_party';

CREATE INDEX IF NOT EXISTS `finance_obligation_parties_v2_party_idx`
ON `finance_obligation_parties_v2` (`party_id`,`party_role`,`obligation_id`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_obligations_v2_reversal_unique`
ON `finance_obligations_v2` (`reversal_of_obligation_id`)
WHERE `reversal_of_obligation_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_obligations_v2_state_due_idx`
ON `finance_obligations_v2` (`recognition_state`,`due_at`,`direction`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_obligations_v2_supersedes_unique`
ON `finance_obligations_v2` (`supersedes_obligation_id`)
WHERE `supersedes_obligation_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_open_commitments_v2_followup_idx`
ON `finance_open_commitments_v2` (`status`,`follow_up_due_at`,`amount_state`);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_open_commitments_v2_reversal_unique`
ON `finance_open_commitments_v2` (`reversal_of_commitment_id`)
WHERE `reversal_of_commitment_id` IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS `finance_open_commitments_v2_supersedes_unique`
ON `finance_open_commitments_v2` (`supersedes_commitment_id`)
WHERE `supersedes_commitment_id` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_questions_assignee_idx`
ON `finance_questions` (`assigned_to`,`status`,`created_at`);

CREATE INDEX IF NOT EXISTS `finance_questions_transaction_idx`
ON `finance_questions` (`transaction_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `finance_transaction_details_control_idx`
ON `finance_transaction_details` (`document_status`,`settlement_period`,`service_category`);

CREATE INDEX IF NOT EXISTS `finance_transactions_date_idx`
ON `finance_transactions` (`occurred_at`,`transaction_type`);

CREATE INDEX IF NOT EXISTS `finance_transactions_review_idx`
ON `finance_transactions` (`bank_status`,`review_status`,`occurred_at`);

CREATE INDEX IF NOT EXISTS `finance_transactions_vehicle_idx`
ON `finance_transactions` (`vehicle_id`,`occurred_at`);

CREATE INDEX IF NOT EXISTS `financial_claim_cycles_cycle_idx`
ON `financial_claim_cycles` (`ownership_cycle_id`,`claim_id`);

CREATE INDEX IF NOT EXISTS `financial_reconciliation_links_source_idx`
ON `financial_reconciliation_links` (`source_entity_type`,`source_entity_id`,`match_state`);

CREATE INDEX IF NOT EXISTS `insurance_policies_expiry_idx`
ON `insurance_policies` (`status`,`expires_at`);

CREATE INDEX IF NOT EXISTS `insurance_policies_vehicle_idx`
ON `insurance_policies` (`vehicle_id`,`policy_type`,`expires_at`);

CREATE INDEX IF NOT EXISTS `inventory_balance_audits_item_idx`
ON `inventory_balance_audits` (`item_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `inventory_movement_cycles_cycle_idx`
ON `inventory_movement_cycles` (`ownership_cycle_id`,`movement_id`);

CREATE INDEX IF NOT EXISTS `legal_obligation_cycles_cycle_idx`
ON `legal_obligation_cycles` (`ownership_cycle_id`,`legal_obligation_id`);

CREATE INDEX IF NOT EXISTS `legal_obligations_due_idx` ON `legal_obligations` (`status`,`due_at`);

CREATE INDEX IF NOT EXISTS `master_event_parts_item_idx`
ON `master_event_parts` (`item_name`,`movement_type`);

CREATE INDEX IF NOT EXISTS `master_event_people_person_idx`
ON `master_event_people` (`person_id`,`relation_role`,`match_state`);

CREATE INDEX IF NOT EXISTS `master_import_rows_sheet_state_idx`
  ON `master_import_rows` (`batch_id`,`sheet_name`,`record_state`,`row_number`);

CREATE UNIQUE INDEX IF NOT EXISTS `master_import_rows_source_hash_unique`
  ON `master_import_rows` (`batch_id`,`source_hash`);

CREATE INDEX IF NOT EXISTS `master_operational_events_vehicle_date_idx`
ON `master_operational_events` (`canonical_vehicle_id`,`occurred_on`,`event_type`);

CREATE INDEX IF NOT EXISTS `master_party_registry_name_idx`
ON `master_party_registry` (`normalized_name`,`entity_group`,`match_status`);

CREATE INDEX IF NOT EXISTS `master_review_cases_queue_idx`
ON `master_review_cases` (`status`,`category`,`priority`,`updated_at`);

CREATE INDEX IF NOT EXISTS `master_review_decisions_case_idx`
ON `master_review_decisions` (`case_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `master_row_dispositions_queue_idx`
ON `master_row_dispositions` (`batch_id`,`disposition`,`domain`,`record_state`);

CREATE INDEX IF NOT EXISTS `master_vehicle_registry_canonical_idx`
ON `master_vehicle_registry` (`canonical_vehicle_id`,`match_status`);

CREATE INDEX IF NOT EXISTS `notification_rules_due_idx` ON `notification_rules` (`target_user_id`,`local_time`,`enabled`);

CREATE INDEX IF NOT EXISTS `operational_reminders_due_idx` ON `operational_reminders` (`status`,`due_at`);

CREATE INDEX IF NOT EXISTS p0_attachment_intents_scope_idx
ON p0_attachment_intents (organization_id,vehicle_id,ownership_cycle_id,source_kind,source_id,state);

CREATE INDEX IF NOT EXISTS p0_attachment_lifecycle_state_idx
ON p0_attachment_lifecycle (lifecycle_state,updated_at);

CREATE INDEX IF NOT EXISTS p0_audit_events_scope_idx
ON p0_audit_events (organization_id,vehicle_id,ownership_cycle_id,recorded_at);

CREATE INDEX IF NOT EXISTS p0_provider_work_details_schedule_idx
ON p0_provider_work_details (referred_at,expected_completion_at);

CREATE INDEX IF NOT EXISTS p0_provider_work_scope_idx
ON p0_provider_work (organization_id,vehicle_id,ownership_cycle_id,financial_review_state);

CREATE INDEX IF NOT EXISTS p0_work_order_updates_order_idx
ON p0_work_order_updates (work_order_id,recorded_at);

CREATE INDEX IF NOT EXISTS p0_work_orders_assignee_idx
ON p0_work_orders (assignee_subject_id,status,due_at);

CREATE INDEX IF NOT EXISTS p0_work_orders_scope_idx
ON p0_work_orders (organization_id,vehicle_id,ownership_cycle_id,status,due_at);

CREATE INDEX IF NOT EXISTS `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`,`active`);

CREATE INDEX IF NOT EXISTS `quality_checks_order_idx`
ON `quality_checks` (`work_order_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `r1_g01_bank_fact_cycles_cycle_idx`
ON `r1_g01_bank_fact_cycles` (`ownership_cycle_id`,`bank_fact_id`);

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g01_cycle_entries_vehicle_sequence_unique`
ON `r1_g01_cycle_entries` (`vehicle_id`,`cycle_number`);

CREATE INDEX IF NOT EXISTS `r1_g01_cycle_entries_vin_sequence_idx`
ON `r1_g01_cycle_entries` (`full_vin`,`cycle_number`);

CREATE INDEX IF NOT EXISTS `r1_g02_effects_parent_idx`
ON `r1_g02_inventory_movement_effects` (`parent_movement_id`,`movement_kind`,`movement_id`);

CREATE INDEX IF NOT EXISTS `r1_g02_effects_scope_idx`
ON `r1_g02_inventory_movement_effects`
  (`organization_id`,`ownership_cycle_id`,`lot_id`,`movement_kind`,`movement_id`);

CREATE INDEX IF NOT EXISTS `r1_g02_lots_scope_idx`
ON `r1_g02_inventory_lots` (`organization_id`,`context_ownership_cycle_id`,`item_id`,`id`);

CREATE INDEX IF NOT EXISTS `r1_g03_bank_context_relationship_idx`
ON `r1_g03_bank_fact_contexts` (`relationship_id`,`fact_kind`,`bank_fact_id`);

CREATE INDEX IF NOT EXISTS `r1_g03_relationship_scope_idx`
ON `r1_g03_payer_relationships` (`organization_id`,`ownership_cycle_id`,`id`);

CREATE INDEX IF NOT EXISTS `r1_g04_account_scopes_lookup_idx`
ON `r1_g04_membership_account_scopes`
  (`membership_id`,`financial_account_id`,`permission`,`valid_from`,`valid_to`,`revoked_at`);

CREATE INDEX IF NOT EXISTS `r1_g04_audit_transfer_idx`
ON `r1_g04_audit_events` (`organization_id`,`transfer_id`,`recorded_at`);

CREATE INDEX IF NOT EXISTS `r1_g04_effects_transfer_revision_idx`
ON `r1_g04_transfer_effects` (`transfer_id`,`revision`,`effect_kind`);

CREATE INDEX IF NOT EXISTS `r1_g04_organization_accounts_lookup_idx`
ON `r1_g04_organization_accounts`
  (`organization_id`,`financial_account_id`,`valid_from`,`valid_to`,`revoked_at`);

CREATE INDEX IF NOT EXISTS `r1_g04_transfers_organization_recorded_idx`
ON `r1_g04_internal_transfers` (`organization_id`,`recorded_at`,`id`);

CREATE INDEX IF NOT EXISTS `r1_g05_attachment_integrity_source_idx`
ON `r1_g05_attachment_integrity` (`source_id`,`authorization_class`,`availability_state`);

CREATE INDEX IF NOT EXISTS `r1_g05_attachment_intents_reconcile_idx`
ON `r1_g05_attachment_intents` (`state`,`ownership_cycle_id`,`created_at`);

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g05_cycle_acquisition_sale_source_unique`
ON `r1_g05_finance_event_links` (`ownership_cycle_id`,`economic_role`)
WHERE `economic_role` IN ('acquisition_cost','sale_revenue');

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g05_direct_inventory_source_unique`
ON `r1_g05_finance_event_links` (`inventory_movement_id`)
WHERE `economic_role`='direct_installed_part_cost';

CREATE INDEX IF NOT EXISTS `r1_g05_finance_event_links_cycle_idx`
ON `r1_g05_finance_event_links` (`ownership_cycle_id`,`economic_role`,`obligation_id`);

CREATE UNIQUE INDEX IF NOT EXISTS `r1_g05_finance_event_links_source_unique`
ON `r1_g05_finance_event_links` (`economic_source_identity`);

CREATE INDEX IF NOT EXISTS `r1_g05_memberships_subject_time_idx`
ON `r1_g05_organization_memberships`
  (`subject_id`,`organization_id`,`valid_from`,`valid_to`,`disabled_at`,`revoked_at`);

CREATE INDEX IF NOT EXISTS `r1_g05_object_scopes_lookup_idx`
ON `r1_g05_membership_object_scopes`
  (`membership_id`,`scope_kind`,`object_id`,`valid_from`,`valid_to`,`revoked_at`);

CREATE INDEX IF NOT EXISTS `r1_g05_role_assignments_membership_time_idx`
ON `r1_g05_membership_role_assignments` (`membership_id`,`valid_from`,`valid_to`,`revoked_at`);

CREATE INDEX IF NOT EXISTS `record_sources_entity_idx` ON `record_sources` (`entity_type`,`entity_id`);

CREATE INDEX IF NOT EXISTS `sales_operation_cycles_cycle_idx`
ON `sales_operation_cycles` (`ownership_cycle_id`,`sales_operation_id`);

CREATE INDEX IF NOT EXISTS `sales_operations_followup_idx`
ON `sales_operations` (`status`,`next_follow_up_at`);

CREATE INDEX IF NOT EXISTS `sales_operations_vehicle_idx`
ON `sales_operations` (`vehicle_id`,`status`,`updated_at`);

CREATE INDEX IF NOT EXISTS `sepidar_export_batches_created_idx`
ON `sepidar_export_batches` (`created_at`);

CREATE INDEX IF NOT EXISTS `supplier_invoice_cycles_cycle_idx`
ON `supplier_invoice_cycles` (`ownership_cycle_id`,`invoice_id`);

CREATE INDEX IF NOT EXISTS `task_cycles_cycle_idx`
ON `task_cycles` (`ownership_cycle_id`,`task_id`);

CREATE INDEX IF NOT EXISTS `tasks_collaborator_idx` ON `tasks` (`collaborator`,`status`,`due_at`);

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_asset_identities_full_vin_unique`
ON `vehicle_asset_identities` (upper(trim(`full_vin`)))
WHERE `full_vin` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `vehicle_asset_identities_vin_last9_idx`
ON `vehicle_asset_identities` (`vin_last9`);

CREATE INDEX IF NOT EXISTS `vehicle_closures_closed_at_idx`
ON `vehicle_closures` (`closed_at`,`vehicle_id`);

CREATE INDEX IF NOT EXISTS `vehicle_cycle_closures_v21_vehicle_idx`
ON `vehicle_cycle_closures_v21` (`vehicle_id`,`closed_at`);

CREATE INDEX IF NOT EXISTS `vehicle_deal_cycles_cycle_idx`
ON `vehicle_deal_cycles` (`ownership_cycle_id`,`deal_id`);

CREATE INDEX IF NOT EXISTS `vehicle_documents_expiry_idx`
ON `vehicle_documents` (`status`,`expires_at`);

CREATE INDEX IF NOT EXISTS `vehicle_documents_vehicle_idx`
ON `vehicle_documents` (`vehicle_id`,`document_type`,`created_at`);

CREATE INDEX IF NOT EXISTS `vehicle_expense_cycles_cycle_idx`
ON `vehicle_expense_cycles` (`ownership_cycle_id`,`expense_id`);

CREATE INDEX IF NOT EXISTS `vehicle_expenses_date_idx` ON `vehicle_expenses` (`expense_date`);

CREATE INDEX IF NOT EXISTS `vehicle_expenses_status_idx` ON `vehicle_expenses` (`payment_status`, `document_status`);

CREATE INDEX IF NOT EXISTS `vehicle_expenses_vehicle_idx` ON `vehicle_expenses` (`vehicle_id`);

CREATE INDEX IF NOT EXISTS `vehicle_identity_events_vehicle_idx` ON `vehicle_identity_events` (`vehicle_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `vehicle_movement_cycles_cycle_idx`
ON `vehicle_movement_cycles` (`ownership_cycle_id`,`movement_id`);

CREATE INDEX IF NOT EXISTS `vehicle_operational_aliases_lookup_idx`
ON `vehicle_operational_aliases` (`alias`,`valid_from`,`valid_to`);

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_operational_aliases_one_active_alias_idx`
ON `vehicle_operational_aliases` (`alias`)
WHERE `valid_to` IS NULL AND `status`='فعال';

CREATE INDEX IF NOT EXISTS `vehicle_operational_aliases_vehicle_idx`
ON `vehicle_operational_aliases` (`vehicle_id`,`valid_from`,`valid_to`);

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_ownership_cycles_one_active_idx`
ON `vehicle_ownership_cycles` (`vehicle_id`)
WHERE `closed_on` IS NULL AND `status`='فعال';

CREATE INDEX IF NOT EXISTS `vehicle_ownership_cycles_vehicle_time_idx`
ON `vehicle_ownership_cycles` (`vehicle_id`,`opened_on`,`closed_on`);

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_plate_assignments_one_active_per_vehicle_idx`
ON `vehicle_plate_assignments` (`vehicle_id`)
WHERE `valid_to` IS NULL AND `status`='فعال';

CREATE INDEX IF NOT EXISTS `vehicle_plate_assignments_plate_time_idx`
ON `vehicle_plate_assignments` (`normalized_plate`,`valid_from`,`valid_to`);

CREATE INDEX IF NOT EXISTS `vehicle_plate_assignments_short_idx`
ON `vehicle_plate_assignments` (`middle_three`,`iran_code`,`plate_letter`,`valid_from`,`valid_to`);

CREATE INDEX IF NOT EXISTS `vehicle_plate_assignments_vehicle_time_idx`
ON `vehicle_plate_assignments` (`vehicle_id`,`valid_from`,`valid_to`);

CREATE INDEX IF NOT EXISTS `voice_assistant_booklet_section_idx`
ON `voice_assistant_booklet` (`batch_id`,`section_type`,`source_sheet`);

CREATE INDEX IF NOT EXISTS `voice_master_lexicon_phrase_idx`
ON `voice_master_lexicon` (`phrase_normalized`,`entity_type`,`confidence`);

CREATE INDEX IF NOT EXISTS `voice_notes_created_idx` ON `voice_notes` (`created_at`);

CREATE INDEX IF NOT EXISTS `voice_proposals_note_idx` ON `voice_proposals` (`voice_note_id`,`sequence_no`);

CREATE INDEX IF NOT EXISTS `voice_proposals_status_idx` ON `voice_proposals` (`status`,`created_at`);

CREATE INDEX IF NOT EXISTS `work_order_links_contractor_idx`
ON `work_order_links` (`contractor_contact_id`);

CREATE INDEX IF NOT EXISTS `work_order_updates_order_idx`
ON `work_order_updates` (`work_order_id`,`created_at`);

CREATE INDEX IF NOT EXISTS `work_orders_vehicle_idx` ON `work_orders` (`vehicle_id`);

CREATE VIEW IF NOT EXISTS `finance_account_effective_states_v2` AS
SELECT
  a.*,
  CASE
    WHEN EXISTS (SELECT 1 FROM finance_accounts_v2 successor WHERE successor.supersedes_account_id=a.id) THEN 'superseded'
    ELSE a.status
  END AS effective_state
FROM finance_accounts_v2 a;

CREATE VIEW IF NOT EXISTS `finance_accounts_general_v2` AS
SELECT
  id,account_kind,display_name,legal_owner_party_id,bank_name,masked_identifier,
  currency,status,revision,source_type,source_reference,created_at,updated_at
FROM finance_accounts_v2
WHERE privacy_class='financial' AND NOT EXISTS (
  SELECT 1 FROM finance_accounts_v2 successor WHERE successor.supersedes_account_id=finance_accounts_v2.id
);

CREATE VIEW IF NOT EXISTS `finance_bank_fact_effective_states_v2` AS
SELECT
  b.*,
  CASE
    WHEN EXISTS (SELECT 1 FROM finance_bank_facts_v2 s WHERE s.supersedes_bank_fact_id=b.id) THEN 'superseded'
    WHEN EXISTS (SELECT 1 FROM finance_bank_facts_v2 r WHERE r.reversal_of_bank_fact_id=b.id) THEN 'reversed'
    WHEN b.effect_type='reversal' THEN 'lineage_reversal'
    ELSE 'active'
  END AS effective_state
FROM finance_bank_facts_v2 b;

CREATE VIEW IF NOT EXISTS `finance_bank_fact_evidence_general_v2` AS
SELECT e.id,e.bank_fact_id,e.attachment_id,e.evidence_type,e.evidence_reference,e.evidence_hash,e.created_at
FROM finance_bank_fact_evidence_v2 e
JOIN finance_bank_fact_effective_states_v2 b ON b.id=e.bank_fact_id
WHERE e.sensitivity='financial' AND b.privacy_class='financial' AND b.effective_state<>'superseded';

CREATE VIEW IF NOT EXISTS `finance_bank_fact_residuals_general_v2` AS
SELECT
  r.bank_fact_id,r.financial_account_id,r.direction,r.effect_type,r.gross_amount_rial,
  r.allocated_amount_rial,r.unallocated_amount_rial,r.reconciliation_state,r.posting_at,r.revision,
  r.effective_state
FROM finance_bank_fact_residuals_v2 r
JOIN finance_accounts_v2 a ON a.id=r.financial_account_id
WHERE r.privacy_class='financial' AND a.privacy_class='financial';

CREATE VIEW IF NOT EXISTS `finance_bank_fact_residuals_v2` AS
SELECT
  b.id AS bank_fact_id,
  b.financial_account_id,
  b.direction,
  b.effect_type,
  b.amount_rial AS gross_amount_rial,
  COALESCE(SUM(CASE
    WHEN a.effect_type='apply' THEN a.amount_rial
    WHEN a.effect_type='reversal' THEN -a.amount_rial
    ELSE 0 END),0) AS allocated_amount_rial,
  b.amount_rial-COALESCE(SUM(CASE
    WHEN a.effect_type='apply' THEN a.amount_rial
    WHEN a.effect_type='reversal' THEN -a.amount_rial
    ELSE 0 END),0) AS unallocated_amount_rial,
  CASE
    WHEN COALESCE(SUM(CASE
      WHEN a.effect_type='apply' THEN a.amount_rial
      WHEN a.effect_type='reversal' THEN -a.amount_rial
      ELSE 0 END),0)>b.amount_rial THEN 'overallocated'
    WHEN b.amount_rial=COALESCE(SUM(CASE
      WHEN a.effect_type='apply' THEN a.amount_rial
      WHEN a.effect_type='reversal' THEN -a.amount_rial
      ELSE 0 END),0) THEN 'fully_allocated'
    WHEN COALESCE(SUM(CASE
      WHEN a.effect_type='apply' THEN a.amount_rial
      WHEN a.effect_type='reversal' THEN -a.amount_rial
      ELSE 0 END),0)>0 THEN 'partially_allocated'
    ELSE 'unallocated'
  END AS reconciliation_state,
  b.posting_at,
  b.privacy_class,
  b.revision,
  b.effective_state
FROM finance_bank_fact_effective_states_v2 b
LEFT JOIN finance_effective_allocations_v2 a ON a.bank_fact_id=b.id
WHERE b.effective_state='active'
GROUP BY b.id;

CREATE VIEW IF NOT EXISTS `finance_current_accounts_general_v2` AS
SELECT
  p.party_id,
  COUNT(DISTINCT b.obligation_id) AS obligation_count,
  COALESCE(SUM(CASE WHEN b.direction='receivable' THEN b.outstanding_amount_rial ELSE 0 END),0) AS receivable_rial,
  COALESCE(SUM(CASE WHEN b.direction='payable' THEN b.outstanding_amount_rial ELSE 0 END),0) AS payable_rial,
  COALESCE(SUM(CASE WHEN b.direction='receivable' THEN b.outstanding_amount_rial ELSE -b.outstanding_amount_rial END),0) AS net_position_rial
FROM finance_obligation_balances_general_v2 b
JOIN finance_obligation_parties_v2 p
  ON p.obligation_id=b.obligation_id AND p.party_role='current_account_party'
GROUP BY p.party_id;

CREATE VIEW IF NOT EXISTS `finance_cycle_economic_attribution_v2` AS
SELECT
  c.ownership_cycle_id,
  c.obligation_id,
  c.attributed_amount_rial,
  c.attribution_state,
  o.direction,
  o.effect_type,
  o.obligation_type,
  o.recognition_state,
  o.effective_state,
  o.sensitivity
FROM finance_obligation_cycles_v2 c
JOIN finance_obligation_effective_states_v2 o ON o.id=c.obligation_id
WHERE o.effective_state NOT IN ('superseded','reversed','lineage_reversal');

CREATE VIEW IF NOT EXISTS `finance_effective_allocations_v2` AS
SELECT
  allocation.*,
  CASE WHEN allocation.effect_type='apply' THEN allocation.amount_rial ELSE -allocation.amount_rial END
    AS allocation_effect_rial
FROM finance_allocations_v2 allocation
JOIN finance_bank_fact_effective_states_v2 bank_fact
  ON bank_fact.id=allocation.bank_fact_id AND bank_fact.effective_state='active'
JOIN finance_obligation_lineage_states_v2 obligation
  ON obligation.id=allocation.obligation_id AND obligation.lineage_state='active'
WHERE allocation.record_state='active';

CREATE VIEW IF NOT EXISTS `finance_internal_transfer_pair_effective_states_v2` AS
SELECT
  transfer_pair.*,
  CASE
    WHEN transfer_pair.reversal_of_transfer_pair_id IS NOT NULL THEN 'lineage_reversal'
    WHEN EXISTS (
      SELECT 1 FROM finance_internal_transfer_pairs_v2 reversal
      WHERE reversal.reversal_of_transfer_pair_id=transfer_pair.id
    ) THEN 'reversed'
    WHEN EXISTS (
      SELECT 1 FROM finance_internal_transfer_pairs_v2 successor
      WHERE successor.supersedes_transfer_pair_id=transfer_pair.id
    ) THEN 'superseded'
    WHEN outgoing.effective_state<>'active' OR incoming.effective_state<>'active' THEN 'invalid_bank_lineage'
    WHEN transfer_pair.pair_state='confirmed' AND outgoing.amount_rial<>incoming.amount_rial THEN 'invalid_principal'
    WHEN transfer_pair.pair_state='confirmed' AND transfer_pair.fee_obligation_id IS NOT NULL AND (
      fee.lineage_state IS NULL OR fee.lineage_state<>'active'
      OR fee.obligation_type<>'bank_fee' OR fee.direction<>'payable'
      OR fee.recognition_state NOT IN ('confirmed','settled')
      OR fee.sensitivity<>outgoing.privacy_class OR fee.sensitivity<>incoming.privacy_class
    ) THEN 'invalid_fee'
    ELSE transfer_pair.pair_state
  END AS effective_state
FROM finance_internal_transfer_pairs_v2 transfer_pair
JOIN finance_bank_fact_effective_states_v2 outgoing ON outgoing.id=transfer_pair.outflow_bank_fact_id
JOIN finance_bank_fact_effective_states_v2 incoming ON incoming.id=transfer_pair.inflow_bank_fact_id
LEFT JOIN finance_obligation_lineage_states_v2 fee ON fee.id=transfer_pair.fee_obligation_id;

CREATE VIEW IF NOT EXISTS `finance_link_gaps_v2` AS
SELECT 'obligation_party' AS gap_type,o.id AS record_id,o.party_resolution_state AS state
FROM finance_obligation_effective_states_v2 o
WHERE o.effective_state NOT IN ('superseded','reversed','lineage_reversal') AND (
  (o.party_resolution_state='linked' AND NOT EXISTS (
    SELECT 1 FROM finance_obligation_parties_v2 p WHERE p.obligation_id=o.id
  )) OR o.party_resolution_state='unresolved'
)
UNION ALL
SELECT 'obligation_cycle',o.id,o.cycle_scope_state
FROM finance_obligation_effective_states_v2 o
WHERE o.effective_state NOT IN ('superseded','reversed','lineage_reversal') AND (
  (o.cycle_scope_state='linked' AND NOT EXISTS (
    SELECT 1 FROM finance_obligation_cycles_v2 c WHERE c.obligation_id=o.id
  )) OR o.cycle_scope_state='unresolved'
)
UNION ALL
SELECT 'commitment_cycle',c.id,c.cycle_scope_state
FROM finance_open_commitment_effective_states_v2 c
WHERE c.effective_state='open' AND (
  (c.cycle_scope_state='linked' AND NOT EXISTS (
    SELECT 1 FROM finance_commitment_cycles_v2 x WHERE x.commitment_id=c.id
  )) OR c.cycle_scope_state='unresolved'
);

CREATE VIEW IF NOT EXISTS `finance_obligation_balances_general_v2` AS
SELECT
  id AS obligation_id,record_kind,direction,effect_type,amount_rial,effective_amount_rial,
  allocated_amount_rial,outstanding_amount_rial,recognition_state,effective_state,revision
FROM finance_obligation_effective_states_v2
WHERE effective_state NOT IN ('superseded','reversed','lineage_reversal')
  AND sensitivity='financial';

CREATE VIEW IF NOT EXISTS `finance_obligation_balances_v2` AS
SELECT
  id AS obligation_id,record_kind,direction,effect_type,amount_rial,effective_amount_rial,
  allocated_amount_rial,outstanding_amount_rial,recognition_state,effective_state,sensitivity,revision
FROM finance_obligation_effective_states_v2
WHERE effective_state NOT IN ('superseded','reversed','lineage_reversal');

CREATE VIEW IF NOT EXISTS `finance_obligation_effective_states_v2` AS
SELECT
  obligation.*,
  COALESCE((SELECT SUM(allocation.allocation_effect_rial)
    FROM finance_effective_allocations_v2 allocation
    WHERE allocation.obligation_id=obligation.id),0) AS allocated_amount_rial,
  obligation.effective_amount_rial-COALESCE((SELECT SUM(allocation.allocation_effect_rial)
    FROM finance_effective_allocations_v2 allocation
    WHERE allocation.obligation_id=obligation.id),0) AS outstanding_amount_rial,
  CASE
    WHEN obligation.lineage_state<>'active' THEN obligation.lineage_state
    WHEN obligation.amount_rial=COALESCE((SELECT SUM(allocation.allocation_effect_rial)
      FROM finance_effective_allocations_v2 allocation
      WHERE allocation.obligation_id=obligation.id),0) THEN 'settled'
    WHEN obligation.recognition_state IN ('claimed','confirmed','disputed') THEN obligation.recognition_state
    ELSE 'confirmed'
  END AS effective_state
FROM finance_obligation_lineage_states_v2 obligation;

CREATE VIEW IF NOT EXISTS `finance_obligation_lineage_states_v2` AS
SELECT
  o.*,
  CASE WHEN o.effect_type='reversal' THEN -o.amount_rial ELSE o.amount_rial END AS effective_amount_rial,
  CASE
    WHEN o.effect_type='reversal' THEN 'lineage_reversal'
    WHEN EXISTS (SELECT 1 FROM finance_obligations_v2 r WHERE r.reversal_of_obligation_id=o.id) THEN 'reversed'
    WHEN EXISTS (SELECT 1 FROM finance_obligations_v2 s WHERE s.supersedes_obligation_id=o.id) THEN 'superseded'
    ELSE 'active'
  END AS lineage_state
FROM finance_obligations_v2 o;

CREATE VIEW IF NOT EXISTS `finance_open_commitment_effective_states_v2` AS
SELECT
  c.*,
  CASE
    WHEN c.reversal_of_commitment_id IS NOT NULL THEN 'lineage_reversal'
    WHEN EXISTS (SELECT 1 FROM finance_open_commitments_v2 r WHERE r.reversal_of_commitment_id=c.id) THEN 'reversed'
    WHEN EXISTS (SELECT 1 FROM finance_open_commitments_v2 s WHERE s.supersedes_commitment_id=c.id) THEN 'superseded'
    WHEN c.resolved_obligation_id IS NOT NULL THEN 'resolved'
    ELSE 'open'
  END AS effective_state
FROM finance_open_commitments_v2 c;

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

CREATE VIEW IF NOT EXISTS `r1_g01_cycle_economics_v1` AS
SELECT entry.vehicle_id, entry.full_vin, entry.ownership_cycle_id, entry.cycle_number,
  spine.effective_sale_revenue_rial, spine.acquisition_cost_rial,
  spine.direct_cost_rial, spine.vehicle_profit_rial,
  spine.party_balance_residual_rial, spine.inventory_effect_count,
  spine.completeness_state, sale.id AS sale_id, receipt.id AS closeout_id
FROM `r1_g01_cycle_entries` entry
JOIN `r1_g05_cycle_financial_spine_v1` spine
  ON spine.ownership_cycle_id=entry.ownership_cycle_id AND spine.vehicle_id=entry.vehicle_id
LEFT JOIN `r1_g01_cycle_sales` sale ON sale.ownership_cycle_id=entry.ownership_cycle_id
LEFT JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=entry.ownership_cycle_id;

CREATE VIEW IF NOT EXISTS `r1_g01_cycle_source_trace_v1` AS
SELECT entry.vehicle_id, entry.full_vin, entry.ownership_cycle_id, entry.cycle_number,
  finance.event_id, event_task.task_id, finance.obligation_id,
  allocation.bank_fact_id, allocation.id AS allocation_id,
  finance.inventory_movement_id, finance.evidence_attachment_id,
  sale.id AS sale_id, receipt.id AS closeout_id,
  finance.economic_role, finance.economic_source_identity
FROM `r1_g01_cycle_entries` entry
JOIN `r1_g05_finance_event_links` finance
  ON finance.ownership_cycle_id=entry.ownership_cycle_id AND finance.vehicle_id=entry.vehicle_id
JOIN `r1_g05_event_task_links` event_task ON event_task.event_id=finance.event_id
LEFT JOIN `finance_effective_allocations_v2` allocation ON allocation.obligation_id=finance.obligation_id
LEFT JOIN `r1_g01_bank_fact_cycles` bank_scope
  ON bank_scope.bank_fact_id=allocation.bank_fact_id
 AND bank_scope.ownership_cycle_id=entry.ownership_cycle_id
LEFT JOIN `r1_g01_cycle_sales` sale
  ON sale.ownership_cycle_id=entry.ownership_cycle_id AND sale.obligation_id=finance.obligation_id
LEFT JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=entry.ownership_cycle_id
WHERE allocation.id IS NULL OR bank_scope.bank_fact_id IS NOT NULL;

CREATE VIEW IF NOT EXISTS `r1_g01_lifetime_dossier_v1` AS
SELECT identity.vehicle_id, identity.full_vin, vehicle.name AS vehicle_name,
  entry.ownership_cycle_id, entry.cycle_number, entry.entry_kind,
  cycle.opened_on, cycle.closed_on, cycle.status,
  sale.id AS sale_id, receipt.id AS closeout_id
FROM `r1_g01_cycle_entries` entry
JOIN `vehicle_asset_identities` identity ON identity.vehicle_id=entry.vehicle_id
JOIN `vehicles` vehicle ON vehicle.id=entry.vehicle_id
JOIN `vehicle_ownership_cycles` cycle ON cycle.id=entry.ownership_cycle_id
LEFT JOIN `r1_g01_cycle_sales` sale ON sale.ownership_cycle_id=entry.ownership_cycle_id
LEFT JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=entry.ownership_cycle_id;

CREATE VIEW IF NOT EXISTS `r1_g02_cycle_cost_v1` AS
SELECT lot.context_vehicle_id AS vehicle_id,install.ownership_cycle_id,lot.id AS lot_id,
  lot.item_id,item.name AS item_name,valuation.purchase_obligation_id,
  valuation.supplier_party_id AS party_id,valuation.evidence_attachment_id,
  valuation.evidence_content_sha256,valuation.valuation_event_id,
  install.event_id AS install_event_id,install.movement_id AS install_movement_id,
  install.quantity-COALESCE(SUM(returned.quantity),0) AS net_installed_quantity,
  (install.quantity-COALESCE(SUM(returned.quantity),0))*valuation.unit_cost_rial AS attributed_cost_rial,
  obligation.effective_amount_rial AS source_obligation_amount_rial,
  obligation.allocated_amount_rial AS source_allocated_amount_rial,
  obligation.outstanding_amount_rial AS source_outstanding_amount_rial,
  obligation.effective_state AS source_settlement_state,
  allocation.id AS allocation_id,allocation.bank_fact_id,allocation.allocation_effect_rial,
  residual.gross_amount_rial AS bank_fact_amount_rial,
  residual.unallocated_amount_rial AS bank_fact_residual_rial,
  residual.reconciliation_state AS bank_reconciliation_state
FROM `r1_g02_inventory_movement_effects` install
JOIN `r1_g02_inventory_lots` lot ON lot.id=install.lot_id
JOIN `inventory_items` item ON item.id=lot.item_id
JOIN `r1_g02_inventory_lot_valuations` valuation ON valuation.lot_id=lot.id
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=valuation.purchase_obligation_id AND obligation.lineage_state='active'
LEFT JOIN `r1_g02_inventory_movement_effects` returned
  ON returned.parent_movement_id=install.movement_id AND returned.movement_kind='return'
LEFT JOIN `r1_g02_settlement_links` settlement ON settlement.lot_id=lot.id
LEFT JOIN `finance_effective_allocations_v2` allocation ON allocation.id=settlement.allocation_id
LEFT JOIN `finance_bank_fact_residuals_v2` residual ON residual.bank_fact_id=allocation.bank_fact_id
WHERE install.movement_kind='install'
GROUP BY install.movement_id;

CREATE VIEW IF NOT EXISTS `r1_g02_lot_reconciliation_v1` AS
SELECT lot.id AS lot_id,lot.organization_id,lot.item_id,item.name AS item_name,item.unit,
  lot.context_vehicle_id AS vehicle_id,lot.context_ownership_cycle_id AS ownership_cycle_id,
  lot.receipt_event_id,lot.receipt_movement_id,lot.received_quantity,lot.received_on,
  lot.source_reference,lot.source_identity,baseline.baseline_quantity,
  COALESCE(SUM(CASE WHEN effect.movement_kind='install' THEN effect.quantity ELSE 0 END),0) AS installed_quantity,
  COALESCE(SUM(CASE WHEN effect.movement_kind='return' THEN effect.quantity ELSE 0 END),0) AS returned_quantity,
  COALESCE(SUM(effect.stock_effect),0) AS on_hand_quantity,
  COALESCE(SUM(CASE WHEN effect.movement_kind='install' THEN effect.quantity
    WHEN effect.movement_kind='return' THEN -effect.quantity ELSE 0 END),0) AS net_installed_quantity,
  COALESCE(valuation.valuation_event_id,valuation_event.event_id) AS valuation_event_id,
  valuation.purchase_obligation_id,valuation.supplier_party_id,
  valuation.evidence_attachment_id,valuation.evidence_content_sha256,valuation.unit_cost_rial,
  valuation.purchase_obligation_amount_rial,
  CASE WHEN valuation.lot_id IS NULL THEN NULL ELSE
    COALESCE(SUM(CASE WHEN effect.movement_kind='install' THEN effect.quantity
      WHEN effect.movement_kind='return' THEN -effect.quantity ELSE 0 END),0)*valuation.unit_cost_rial END AS net_direct_cost_rial,
  CASE WHEN valuation.lot_id IS NULL THEN NULL ELSE
    COALESCE(SUM(effect.stock_effect),0)*valuation.unit_cost_rial END AS remaining_inventory_asset_rial,
  CASE WHEN valuation.lot_id IS NULL THEN 'UNVALUED' ELSE 'VALUED' END AS valuation_state,
  item.quantity AS legacy_item_quantity,
  CASE WHEN item.quantity=baseline.baseline_quantity+COALESCE((SELECT SUM(all_effect.stock_effect)
      FROM `r1_g02_inventory_movement_effects` all_effect
      JOIN `r1_g02_inventory_lots` all_lot ON all_lot.id=all_effect.lot_id
      WHERE all_lot.item_id=lot.item_id),0) THEN 'RECONCILED' ELSE 'DRIFT' END AS balance_state
FROM `r1_g02_inventory_lots` lot
JOIN `inventory_items` item ON item.id=lot.item_id
JOIN `r1_g02_inventory_item_baselines` baseline ON baseline.item_id=lot.item_id
LEFT JOIN `r1_g02_inventory_movement_effects` effect ON effect.lot_id=lot.id
LEFT JOIN `r1_g02_lot_valuation_events` valuation_event ON valuation_event.lot_id=lot.id
LEFT JOIN `r1_g02_inventory_lot_valuations` valuation ON valuation.lot_id=lot.id
GROUP BY lot.id;

CREATE VIEW IF NOT EXISTS `r1_g02_movement_ledger_v1` AS
SELECT effect.movement_id,effect.organization_id,effect.lot_id,lot.item_id,item.name AS item_name,item.unit,
  effect.event_id,task_link.task_id,lot.context_vehicle_id AS vehicle_id,effect.ownership_cycle_id,
  effect.movement_kind,effect.parent_movement_id,effect.quantity,effect.stock_effect,effect.reason_code,
  effect.business_occurred_on,effect.source_reference,effect.source_identity,
  effect.recorder_subject_id,effect.performer_subject_id,effect.created_at
FROM `r1_g02_inventory_movement_effects` effect
JOIN `r1_g02_inventory_lots` lot ON lot.id=effect.lot_id
JOIN `inventory_items` item ON item.id=lot.item_id
LEFT JOIN `r1_g05_event_task_links` task_link ON task_link.event_id=effect.event_id;

CREATE VIEW IF NOT EXISTS `r1_g03_bank_effect_trace_v1` AS
SELECT relation.organization_id,relation.vehicle_id,relation.ownership_cycle_id,
  relation.id AS relationship_id,context.fact_kind,bank.id AS bank_fact_id,
  bank.reversal_of_bank_fact_id,bank.financial_account_id,bank.direction,bank.effect_type,
  bank.amount_rial,CASE WHEN bank.direction='inflow' THEN bank.amount_rial ELSE -bank.amount_rial END AS account_effect_rial,
  bank.effective_state,bank.posting_at,bank.source_reference,context.reason_code,
  context.recorded_by_subject_id,bank.recorded_at
FROM `r1_g03_payer_relationships` relation
JOIN `r1_g03_bank_fact_contexts` context ON context.relationship_id=relation.id
JOIN `finance_bank_fact_effective_states_v2` bank ON bank.id=context.bank_fact_id;

CREATE VIEW IF NOT EXISTS `r1_g03_cycle_state_v1` AS
SELECT cycle.id AS ownership_cycle_id,
  printf('g03:%d:%d:%d:%d:%d',
    (SELECT COUNT(*) FROM `r1_g03_payer_relationships` relation
      WHERE relation.ownership_cycle_id=cycle.id),
    (SELECT COUNT(*) FROM `r1_g03_bank_fact_contexts` context
      JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id AND context.fact_kind='erroneous_original'),
    (SELECT COUNT(*) FROM `r1_g03_bank_fact_contexts` context
      JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id AND context.fact_kind='reversal'),
    (SELECT COUNT(*) FROM `r1_g03_bank_fact_contexts` context
      JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id AND context.fact_kind='valid'),
    (SELECT COUNT(*) FROM `r1_g03_allocation_links` allocation
      JOIN `r1_g03_payer_relationships` relation ON relation.id=allocation.relationship_id
      WHERE relation.ownership_cycle_id=cycle.id)
  ) AS state_revision
FROM `vehicle_ownership_cycles` cycle;

CREATE VIEW IF NOT EXISTS `r1_g03_reconciliation_v1` AS
SELECT relation.organization_id,relation.vehicle_id,relation.ownership_cycle_id,
  relation.id AS relationship_id,relation.event_id,relation.sale_obligation_id,
  relation.buyer_party_id,relation.payer_party_id,relation.recipient_party_id,
  relation.financial_account_id,relation.relationship_kind,relation.authorization_reference,
  relation.source_reference,relation.created_by_subject_id,relation.created_at,
  obligation.amount_rial AS receivable_amount_rial,
  obligation.allocated_amount_rial,obligation.outstanding_amount_rial,
  obligation.effective_state AS obligation_effective_state,
  (SELECT bank_fact_id FROM `r1_g03_bank_fact_contexts` c
    WHERE c.relationship_id=relation.id AND c.fact_kind='erroneous_original') AS erroneous_bank_fact_id,
  (SELECT bank_fact_id FROM `r1_g03_bank_fact_contexts` c
    WHERE c.relationship_id=relation.id AND c.fact_kind='reversal') AS reversal_bank_fact_id,
  (SELECT bank_fact_id FROM `r1_g03_bank_fact_contexts` c
    WHERE c.relationship_id=relation.id AND c.fact_kind='valid') AS valid_bank_fact_id,
  (SELECT allocation_id FROM `r1_g03_allocation_links` a
    WHERE a.relationship_id=relation.id) AS allocation_id,
  COALESCE((SELECT SUM(trace.account_effect_rial) FROM `r1_g03_bank_effect_trace_v1` trace
    WHERE trace.relationship_id=relation.id AND trace.fact_kind IN ('erroneous_original','reversal')),0)
    AS original_reversal_net_rial,
  COALESCE((SELECT SUM(trace.account_effect_rial) FROM `r1_g03_bank_effect_trace_v1` trace
    WHERE trace.relationship_id=relation.id),0) AS account_effect_rial,
  COALESCE(spine.effective_sale_revenue_rial,0) AS effective_sale_revenue_rial,
  COALESCE(spine.vehicle_profit_rial,0) AS vehicle_profit_rial,
  COALESCE(spine.party_balance_residual_rial,0) AS party_balance_residual_rial,
  COALESCE(spine.bank_fact_residual_rial,0) AS cycle_bank_fact_residual_rial,
  COALESCE(spine.completeness_state,'BLOCKED') AS closeout_readiness,
  state.state_revision,
  CASE WHEN closeout.id IS NULL THEN 'open' ELSE 'closed' END AS cycle_financial_state,
  closeout.id AS closeout_receipt_id
FROM `r1_g03_payer_relationships` relation
JOIN `finance_obligation_effective_states_v2` obligation ON obligation.id=relation.sale_obligation_id
JOIN `r1_g03_cycle_state_v1` state ON state.ownership_cycle_id=relation.ownership_cycle_id
LEFT JOIN `r1_g05_cycle_financial_spine_v1` spine ON spine.ownership_cycle_id=relation.ownership_cycle_id
LEFT JOIN `r1_g05_closeout_receipts` closeout ON closeout.ownership_cycle_id=relation.ownership_cycle_id;

CREATE VIEW IF NOT EXISTS `r1_g04_current_transfers_v1` AS
SELECT transfer.id AS transfer_id,transfer.organization_id,transfer.source_account_id,
  transfer.destination_account_id,transfer.currency,transfer.source_reference,
  transfer.destination_reference,transfer.created_by_subject_id,transfer.recorded_at,
  effect.effect_id,effect.effect_kind,effect.revision,effect.pair_id,
  effect.source_bank_fact_id,effect.destination_bank_fact_id,effect.amount_rial,
  effect.posting_at,effect.reason_code,effect.source_account_effect_rial,
  effect.destination_account_effect_rial,effect.vehicle_cost_effect_rial,
  effect.revenue_effect_rial,effect.profit_loss_effect_rial,effect.effective_state,
  effect.is_reconciled,
  CASE
    WHEN effect.effect_kind='reversal' THEN 'reversed'
    WHEN effect.effective_state<>'active' THEN 'integrity_failure'
    WHEN effect.is_reconciled=1 THEN 'reconciled'
    ELSE 'pending_reconciliation'
  END AS transfer_state
FROM `r1_g04_internal_transfers` transfer
JOIN `r1_g04_transfer_effect_states_v1` effect ON effect.transfer_id=transfer.id
WHERE NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
  WHERE successor.predecessor_effect_id=effect.effect_id);

CREATE VIEW IF NOT EXISTS `r1_g04_integrity_violations_v1` AS
SELECT 'orphan_transfer' AS violation_kind,transfer.id AS target_id
FROM `r1_g04_internal_transfers` transfer
WHERE NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` effect WHERE effect.transfer_id=transfer.id)
UNION ALL
SELECT 'orphan_bank_fact' AS violation_kind,fact.id AS target_id
FROM `finance_bank_facts_v2` fact
WHERE fact.source_type='r1_g04_internal_transfer'
  AND NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` effect
    WHERE fact.id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id))
UNION ALL
SELECT 'current_effect_invalid' AS violation_kind,current.transfer_id AS target_id
FROM `r1_g04_current_transfers_v1` current
WHERE current.transfer_state='integrity_failure';

CREATE VIEW IF NOT EXISTS `r1_g04_transfer_effect_states_v1` AS
SELECT effect.id AS effect_id,effect.transfer_id,effect.effect_kind,effect.revision,
  effect.pair_id,effect.source_bank_fact_id,effect.destination_bank_fact_id,
  effect.amount_rial,effect.posting_at,effect.reason_code,effect.predecessor_effect_id,
  effect.created_by_subject_id,effect.recorded_at,
  source_fact.financial_account_id AS source_account_id,
  destination_fact.financial_account_id AS destination_account_id,
  CASE WHEN effect.effect_kind='reversal' THEN effect.amount_rial ELSE -effect.amount_rial END
    AS source_account_effect_rial,
  CASE WHEN effect.effect_kind='reversal' THEN -effect.amount_rial ELSE effect.amount_rial END
    AS destination_account_effect_rial,
  0 AS vehicle_cost_effect_rial,0 AS revenue_effect_rial,0 AS profit_loss_effect_rial,
  CASE
    WHEN EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
      WHERE successor.predecessor_effect_id=effect.id AND successor.effect_kind='reversal') THEN 'reversed'
    WHEN EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
      WHERE successor.predecessor_effect_id=effect.id AND successor.effect_kind='correction') THEN 'superseded'
    WHEN effect.effect_kind='reversal' THEN 'lineage_reversal'
    WHEN source_fact.effective_state<>'active' OR destination_fact.effective_state<>'active'
      OR pair.effective_state<>'confirmed'
      OR EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
        WHERE allocation.bank_fact_id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id))
      THEN 'integrity_failure'
    ELSE 'active'
  END AS effective_state,
  CASE WHEN EXISTS (SELECT 1 FROM `r1_g04_reconciliations` reconciliation
    WHERE reconciliation.effect_id=effect.id) THEN 1 ELSE 0 END AS is_reconciled
FROM `r1_g04_transfer_effects` effect
JOIN `finance_bank_fact_effective_states_v2` source_fact ON source_fact.id=effect.source_bank_fact_id
JOIN `finance_bank_fact_effective_states_v2` destination_fact ON destination_fact.id=effect.destination_bank_fact_id
JOIN `finance_internal_transfer_pair_effective_states_v2` pair ON pair.id=effect.pair_id;

CREATE VIEW IF NOT EXISTS `r1_g05_attachment_reconciliation_v1` AS
SELECT
  intent.attachment_id,
  intent.command_receipt_id,
  intent.object_key,
  intent.expected_content_sha256,
  intent.expected_size_bytes,
  intent.ownership_cycle_id,
  intent.state,
  CASE WHEN intent.state='pending_r2' THEN 'RETRY_WRITE_VERIFY_FINALIZE' ELSE 'VERIFY_ON_READ' END AS recovery_action
FROM `r1_g05_attachment_intents` intent;

CREATE VIEW IF NOT EXISTS `r1_g05_cycle_financial_spine_v1` AS
WITH component AS (
  SELECT cycle.id AS ownership_cycle_id,cycle.vehicle_id,
    COALESCE((SELECT SUM(obligation.effective_amount_rial) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='sale_revenue'),0) AS effective_sale_revenue_rial,
    COALESCE((SELECT SUM(obligation.effective_amount_rial) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='acquisition_cost'),0) AS acquisition_cost_rial,
    COALESCE((SELECT SUM(obligation.effective_amount_rial) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'),0)
      +COALESCE((SELECT SUM(cost.attributed_cost_rial) FROM `r1_g02_cycle_cost_v1` cost
        WHERE cost.ownership_cycle_id=cycle.id AND cost.net_installed_quantity>0),0) AS direct_cost_rial,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      JOIN `finance_obligation_effective_states_v2` obligation
        ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
      WHERE link.ownership_cycle_id=cycle.id
        AND (obligation.effective_state<>'settled' OR obligation.outstanding_amount_rial<>0)),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_inventory_lot_valuations` valuation
        JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
        JOIN `finance_obligation_effective_states_v2` obligation ON obligation.id=valuation.purchase_obligation_id
        WHERE lot.context_ownership_cycle_id=cycle.id
          AND (obligation.effective_state<>'settled' OR obligation.outstanding_amount_rial<>0)),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_inventory_lots` lot
        WHERE lot.context_ownership_cycle_id=cycle.id
          AND NOT EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation WHERE valuation.lot_id=lot.id)
          AND EXISTS (SELECT 1 FROM `r1_g02_inventory_movement_effects` effect
            WHERE effect.lot_id=lot.id AND effect.movement_kind='install')),0) AS unresolved_material_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      LEFT JOIN `r1_g05_attachment_integrity` attachment
        ON attachment.attachment_id=link.evidence_attachment_id AND attachment.availability_state='available'
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'
        AND (link.evidence_attachment_id IS NULL OR attachment.content_sha256 IS NULL)),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_inventory_lot_valuations` valuation
        JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
        LEFT JOIN `r1_g05_attachment_integrity` attachment
          ON attachment.attachment_id=valuation.evidence_attachment_id AND attachment.availability_state='available'
        WHERE lot.context_ownership_cycle_id=cycle.id AND attachment.content_sha256 IS NULL),0) AS evidence_gap_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      LEFT JOIN `r1_g05_inventory_effect_v1` inventory
        ON inventory.obligation_id=link.obligation_id AND inventory.ownership_cycle_id=link.ownership_cycle_id
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'
        AND (link.inventory_movement_id IS NULL OR inventory.inventory_movement_id IS NULL)),0) AS inventory_effect_gap_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_inventory_effect_v1` inventory
      WHERE inventory.ownership_cycle_id=cycle.id),0) AS inventory_effect_count,
    COALESCE((SELECT SUM(abs(balance.party_balance_rial)) FROM `r1_g05_party_balance_v1` balance
      WHERE balance.ownership_cycle_id=cycle.id),0) AS party_balance_residual_rial,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_attachment_intents` pending
      WHERE pending.ownership_cycle_id=cycle.id AND pending.state='pending_r2'),0) AS pending_attachment_count,
    COALESCE((SELECT COUNT(*) FROM `finance_obligation_cycles_v2` cycle_link
      JOIN `finance_obligation_effective_states_v2` untraced
        ON untraced.id=cycle_link.obligation_id AND untraced.lineage_state='active'
      WHERE cycle_link.ownership_cycle_id=cycle.id
        AND NOT EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` event_link
          WHERE event_link.obligation_id=cycle_link.obligation_id)
        AND NOT EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
          WHERE valuation.purchase_obligation_id=cycle_link.obligation_id)),0) AS untraced_finance_count,
    COALESCE((SELECT SUM(residual.unallocated_amount_rial) FROM `finance_bank_fact_residuals_v2` residual
      WHERE EXISTS (SELECT 1 FROM `finance_effective_allocations_v2` allocation
        JOIN `r1_g05_finance_event_links` event_link ON event_link.obligation_id=allocation.obligation_id
        WHERE allocation.bank_fact_id=residual.bank_fact_id AND event_link.ownership_cycle_id=cycle.id)),0)
      +COALESCE((SELECT SUM(residual.unallocated_amount_rial) FROM `finance_bank_fact_residuals_v2` residual
        JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=residual.bank_fact_id
        WHERE bank_cycle.ownership_cycle_id=cycle.id
          AND EXISTS (SELECT 1 FROM `finance_effective_allocations_v2` allocation
            JOIN `r1_g02_inventory_lot_valuations` valuation
              ON valuation.purchase_obligation_id=allocation.obligation_id
            WHERE allocation.bank_fact_id=residual.bank_fact_id)),0) AS bank_fact_residual_rial,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='acquisition_cost'),0) AS acquisition_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='sale_revenue'),0) AS sale_count,
    COALESCE((SELECT COUNT(*) FROM `r1_g05_finance_event_links` link
      WHERE link.ownership_cycle_id=cycle.id AND link.economic_role='direct_installed_part_cost'),0)
      +COALESCE((SELECT COUNT(*) FROM `r1_g02_cycle_cost_v1` cost
        WHERE cost.ownership_cycle_id=cycle.id AND cost.net_installed_quantity>0
          AND cost.attributed_cost_rial>0),0) AS direct_cost_count
  FROM `vehicle_ownership_cycles` cycle
)
SELECT component.ownership_cycle_id,component.vehicle_id,
  component.effective_sale_revenue_rial,component.acquisition_cost_rial,component.direct_cost_rial,
  component.effective_sale_revenue_rial-component.acquisition_cost_rial-component.direct_cost_rial AS vehicle_profit_rial,
  component.unresolved_material_count,component.evidence_gap_count,component.inventory_effect_gap_count,
  component.inventory_effect_count,component.party_balance_residual_rial,component.pending_attachment_count,
  component.untraced_finance_count,component.bank_fact_residual_rial,
  CASE WHEN component.unresolved_material_count=0 AND component.evidence_gap_count=0
    AND component.inventory_effect_gap_count=0 AND component.inventory_effect_count>0
    AND component.party_balance_residual_rial=0 AND component.pending_attachment_count=0
    AND component.untraced_finance_count=0 AND component.bank_fact_residual_rial=0
    AND component.acquisition_count>0 AND component.direct_cost_count>0 AND component.sale_count>0
    THEN 'COMPLETE' ELSE 'BLOCKED' END AS completeness_state
FROM component;

CREATE VIEW IF NOT EXISTS `r1_g05_event_current_v1` AS
SELECT r.*
FROM `r1_g05_event_revisions` r
WHERE r.revision=(
  SELECT MAX(current_revision.revision)
  FROM `r1_g05_event_revisions` current_revision
  WHERE current_revision.event_id=r.event_id
);

CREATE VIEW IF NOT EXISTS `r1_g05_financial_evidence_trace_v1` AS
SELECT link.vehicle_id,link.ownership_cycle_id,link.event_id,link.obligation_id,
  link.evidence_attachment_id,attachment.content_sha256 AS evidence_content_sha256,
  link.economic_role,link.economic_source_identity,obligation.direction,
  obligation.effective_amount_rial,
  CASE WHEN link.economic_role='direct_installed_part_cost' THEN obligation.effective_amount_rial ELSE 0 END AS attributed_cost_rial,
  obligation.allocated_amount_rial,obligation.outstanding_amount_rial,
  obligation.effective_state AS settlement_state,party.party_id,party.party_role AS canonical_party_role,
  CASE link.economic_role WHEN 'acquisition_cost' THEN 'seller'
    WHEN 'direct_installed_part_cost' THEN 'parts_provider' WHEN 'sale_revenue' THEN 'buyer' END AS contextual_party_role,
  balance.party_balance_rial,inventory.inventory_movement_id,inventory.item_id AS inventory_item_id,
  inventory.item_name AS inventory_item_name,inventory.movement_type AS inventory_movement_type,
  inventory.quantity_effect AS inventory_quantity_effect,allocation.id AS allocation_id,
  allocation.bank_fact_id,allocation.allocation_effect_rial,
  residual.gross_amount_rial AS bank_fact_amount_rial,
  residual.unallocated_amount_rial AS bank_fact_residual_rial,
  residual.reconciliation_state AS bank_reconciliation_state
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `finance_obligation_parties_v2` party ON party.obligation_id=link.obligation_id
JOIN `r1_g05_party_balance_v1` balance
  ON balance.ownership_cycle_id=link.ownership_cycle_id AND balance.party_id=party.party_id
LEFT JOIN `r1_g05_inventory_effect_v1` inventory
  ON inventory.obligation_id=link.obligation_id AND inventory.ownership_cycle_id=link.ownership_cycle_id
LEFT JOIN `finance_effective_allocations_v2` allocation ON allocation.obligation_id=link.obligation_id
LEFT JOIN `finance_bank_fact_residuals_v2` residual ON residual.bank_fact_id=allocation.bank_fact_id
LEFT JOIN `r1_g05_attachment_integrity` attachment
  ON attachment.attachment_id=link.evidence_attachment_id AND attachment.availability_state='available'
UNION ALL
SELECT cost.vehicle_id,cost.ownership_cycle_id,cost.install_event_id,cost.purchase_obligation_id,
  cost.evidence_attachment_id,cost.evidence_content_sha256,'direct_installed_part_cost',
  'r1-g02:lot:'||cost.lot_id||':install:'||cost.install_movement_id,
  'payable',cost.source_obligation_amount_rial,cost.attributed_cost_rial,
  cost.source_allocated_amount_rial,cost.source_outstanding_amount_rial,cost.source_settlement_state,
  cost.party_id,'provider','parts_provider',balance.party_balance_rial,
  cost.install_movement_id,cost.item_id,cost.item_name,'install_net_of_return',-cost.net_installed_quantity,
  cost.allocation_id,cost.bank_fact_id,cost.allocation_effect_rial,cost.bank_fact_amount_rial,
  cost.bank_fact_residual_rial,cost.bank_reconciliation_state
FROM `r1_g02_cycle_cost_v1` cost
JOIN `r1_g05_party_balance_v1` balance
  ON balance.ownership_cycle_id=cost.ownership_cycle_id AND balance.party_id=cost.party_id
WHERE cost.net_installed_quantity>0 AND cost.attributed_cost_rial>0;

CREATE VIEW IF NOT EXISTS `r1_g05_inventory_effect_v1` AS
SELECT link.vehicle_id,link.ownership_cycle_id,link.event_id,link.obligation_id,
  movement.id AS inventory_movement_id,movement.item_id,item.name AS item_name,
  movement.movement_type,movement.quantity,-abs(movement.quantity) AS quantity_effect,
  obligation.effective_amount_rial AS direct_cost_rial
FROM `r1_g05_finance_event_links` link
JOIN `finance_obligation_effective_states_v2` obligation
  ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
JOIN `inventory_movements` movement ON movement.id=link.inventory_movement_id
JOIN `inventory_movement_cycles` movement_cycle
  ON movement_cycle.movement_id=movement.id AND movement_cycle.ownership_cycle_id=link.ownership_cycle_id
JOIN `inventory_items` item ON item.id=movement.item_id
WHERE link.economic_role='direct_installed_part_cost'
UNION ALL
SELECT cost.vehicle_id,cost.ownership_cycle_id,cost.install_event_id,cost.purchase_obligation_id,
  cost.install_movement_id,cost.item_id,cost.item_name,'install_net_of_return',
  cost.net_installed_quantity,-cost.net_installed_quantity,cost.attributed_cost_rial
FROM `r1_g02_cycle_cost_v1` cost
WHERE cost.net_installed_quantity>0 AND cost.attributed_cost_rial>0;

CREATE VIEW IF NOT EXISTS `r1_g05_party_balance_v1` AS
SELECT source.ownership_cycle_id,source.party_id,SUM(source.party_balance_rial) AS party_balance_rial,
  SUM(source.receivable_rial) AS receivable_rial,SUM(source.payable_rial) AS payable_rial,
  SUM(source.settled_rial) AS settled_rial
FROM (
  SELECT link.ownership_cycle_id,party.party_id,
    CASE WHEN obligation.direction='receivable' THEN obligation.outstanding_amount_rial
      ELSE -obligation.outstanding_amount_rial END AS party_balance_rial,
    CASE WHEN obligation.direction='receivable' THEN obligation.effective_amount_rial ELSE 0 END AS receivable_rial,
    CASE WHEN obligation.direction='payable' THEN obligation.effective_amount_rial ELSE 0 END AS payable_rial,
    obligation.allocated_amount_rial AS settled_rial
  FROM `r1_g05_finance_event_links` link
  JOIN `finance_obligation_effective_states_v2` obligation
    ON obligation.id=link.obligation_id AND obligation.lineage_state='active'
  JOIN `finance_obligation_parties_v2` party ON party.obligation_id=link.obligation_id
  UNION ALL
  SELECT lot.context_ownership_cycle_id,valuation.supplier_party_id,-obligation.outstanding_amount_rial,
    0,obligation.effective_amount_rial,obligation.allocated_amount_rial
  FROM `r1_g02_inventory_lot_valuations` valuation
  JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
  JOIN `finance_obligation_effective_states_v2` obligation
    ON obligation.id=valuation.purchase_obligation_id AND obligation.lineage_state='active'
) source GROUP BY source.ownership_cycle_id,source.party_id;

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

CREATE VIEW IF NOT EXISTS `vehicle_active_alias_conflicts_v21` AS
SELECT alias,COUNT(*) AS active_alias_count,GROUP_CONCAT(vehicle_id) AS vehicle_ids
FROM vehicle_operational_aliases
WHERE valid_to IS NULL AND status='فعال'
GROUP BY alias
HAVING COUNT(DISTINCT vehicle_id)>1;

CREATE VIEW IF NOT EXISTS `vehicle_active_cycle_conflicts_v21` AS
SELECT vehicle_id,COUNT(*) AS active_cycle_count,GROUP_CONCAT(id) AS cycle_ids
FROM vehicle_ownership_cycles
WHERE closed_on IS NULL AND status='فعال'
GROUP BY vehicle_id
HAVING COUNT(*)>1;

CREATE VIEW IF NOT EXISTS `vehicle_active_plate_conflicts_v21` AS
SELECT normalized_plate,COUNT(*) AS active_assignment_count,GROUP_CONCAT(vehicle_id) AS vehicle_ids
FROM vehicle_plate_assignments
WHERE valid_to IS NULL AND status='فعال' AND trim(normalized_plate)<>''
GROUP BY normalized_plate
HAVING COUNT(*)>1;

CREATE VIEW IF NOT EXISTS `vehicle_closure_link_gaps_v21` AS
SELECT 'legal_obligation' AS entity_type,CAST(l.id AS TEXT) AS entity_id,l.vehicle_id
FROM legal_obligations l
LEFT JOIN legal_obligation_cycles x ON x.legal_obligation_id=l.id
WHERE x.legal_obligation_id IS NULL
UNION ALL
SELECT 'sales_operation',CAST(s.id AS TEXT),s.vehicle_id
FROM sales_operations s
LEFT JOIN sales_operation_cycles x ON x.sales_operation_id=s.id
WHERE x.sales_operation_id IS NULL;

CREATE VIEW IF NOT EXISTS `vehicle_cycle_link_gaps_v21` AS
WITH `gap_part_1`(`entity_type`,`entity_id`,`vehicle_id`) AS (
SELECT 'vehicle_deal' AS entity_type,d.id AS entity_id,d.vehicle_id
FROM vehicle_deals d LEFT JOIN vehicle_deal_cycles x ON x.deal_id=d.id
WHERE d.vehicle_id IS NOT NULL AND x.deal_id IS NULL
UNION ALL
SELECT 'supplier_invoice',i.id,i.vehicle_id
FROM supplier_invoices i LEFT JOIN supplier_invoice_cycles x ON x.invoice_id=i.id
WHERE i.vehicle_id IS NOT NULL AND x.invoice_id IS NULL
UNION ALL
SELECT 'vehicle_expense',CAST(e.id AS TEXT),e.vehicle_id
FROM vehicle_expenses e LEFT JOIN vehicle_expense_cycles x ON x.expense_id=e.id
WHERE e.vehicle_id IS NOT NULL AND x.expense_id IS NULL
UNION ALL
SELECT 'inventory_movement',CAST(m.id AS TEXT),m.vehicle_id
FROM inventory_movements m LEFT JOIN inventory_movement_cycles x ON x.movement_id=m.id
WHERE m.vehicle_id IS NOT NULL AND x.movement_id IS NULL
)
SELECT * FROM `gap_part_1`
UNION ALL
SELECT 'financial_claim',f.id,f.vehicle_id
FROM financial_claims f LEFT JOIN financial_claim_cycles x ON x.claim_id=f.id
WHERE f.vehicle_id IS NOT NULL AND x.claim_id IS NULL
UNION ALL
SELECT 'domain_record',d.id,d.vehicle_id
FROM domain_records d LEFT JOIN domain_record_cycles x ON x.domain_record_id=d.id
WHERE d.vehicle_id IS NOT NULL AND x.domain_record_id IS NULL
UNION ALL
SELECT 'vehicle_movement',CAST(m.id AS TEXT),m.vehicle_id
FROM vehicle_movements m LEFT JOIN vehicle_movement_cycles x ON x.movement_id=m.id
WHERE x.movement_id IS NULL
UNION ALL
SELECT 'task',CAST(t.id AS TEXT),t.vehicle_id
FROM tasks t LEFT JOIN task_cycles x ON x.task_id=t.id
WHERE t.vehicle_id IS NOT NULL AND x.task_id IS NULL;

CREATE VIEW IF NOT EXISTS `vehicle_cycle_link_mismatches_v21` AS
WITH `mismatch_part_1`(`entity_type`,`entity_id`,`vehicle_id`,`cycle_vehicle_id`,`ownership_cycle_id`) AS (
SELECT 'vehicle_deal' AS entity_type,d.id AS entity_id,d.vehicle_id,c.vehicle_id AS cycle_vehicle_id,x.ownership_cycle_id
FROM vehicle_deals d JOIN vehicle_deal_cycles x ON x.deal_id=d.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE d.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'supplier_invoice',i.id,i.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM supplier_invoices i JOIN supplier_invoice_cycles x ON x.invoice_id=i.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE i.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'vehicle_expense',CAST(e.id AS TEXT),e.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM vehicle_expenses e JOIN vehicle_expense_cycles x ON x.expense_id=e.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE e.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'inventory_movement',CAST(m.id AS TEXT),m.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM inventory_movements m JOIN inventory_movement_cycles x ON x.movement_id=m.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE m.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'financial_claim',f.id,f.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM financial_claims f JOIN financial_claim_cycles x ON x.claim_id=f.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE f.vehicle_id<>c.vehicle_id
),
`mismatch_part_2`(`entity_type`,`entity_id`,`vehicle_id`,`cycle_vehicle_id`,`ownership_cycle_id`) AS (
SELECT 'domain_record',d.id,d.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM domain_records d JOIN domain_record_cycles x ON x.domain_record_id=d.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE d.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'vehicle_movement',CAST(m.id AS TEXT),m.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM vehicle_movements m JOIN vehicle_movement_cycles x ON x.movement_id=m.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE m.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'task',CAST(t.id AS TEXT),t.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM tasks t JOIN task_cycles x ON x.task_id=t.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE t.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'legal_obligation',CAST(l.id AS TEXT),l.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM legal_obligations l JOIN legal_obligation_cycles x ON x.legal_obligation_id=l.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE l.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'sales_operation',CAST(s.id AS TEXT),s.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM sales_operations s JOIN sales_operation_cycles x ON x.sales_operation_id=s.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE s.vehicle_id<>c.vehicle_id
)
SELECT * FROM `mismatch_part_1`
UNION ALL
SELECT * FROM `mismatch_part_2`;

CREATE VIEW IF NOT EXISTS `vehicle_cycle_profit_summary_v21` AS
SELECT
  c.id AS ownership_cycle_id,
  c.vehicle_id,
  v.name AS vehicle_name,
  c.cycle_number,
  c.cycle_type,
  c.opened_on,
  c.closed_on,
  COALESCE((SELECT SUM(d.total_price_rial)
    FROM vehicle_deals d
    JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
    WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='خرید خودرو'),0) AS purchase_price_rial,
  COALESCE((SELECT SUM(d.total_price_rial)
    FROM vehicle_deals d
    JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
    WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='فروش خودرو'),0) AS sale_base_rial,
  COALESCE((SELECT SUM(i.total_amount_rial)
    FROM supplier_invoices i
    JOIN supplier_invoice_cycles ic ON ic.invoice_id=i.id
    WHERE ic.ownership_cycle_id=c.id),0)
    + COALESCE((SELECT SUM(e.amount_rial)
      FROM vehicle_expenses e
      JOIN vehicle_expense_cycles ec ON ec.expense_id=e.id
      WHERE ec.ownership_cycle_id=c.id),0) AS direct_cost_rial,
  CASE WHEN c.cycle_type='امانی' THEN NULL ELSE
    COALESCE((SELECT SUM(d.total_price_rial)
      FROM vehicle_deals d
      JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
      WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='فروش خودرو'),0)
    - COALESCE((SELECT SUM(d.total_price_rial)
      FROM vehicle_deals d
      JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
      WHERE dc.ownership_cycle_id=c.id AND d.deal_kind='خرید خودرو'),0)
    - COALESCE((SELECT SUM(i.total_amount_rial)
      FROM supplier_invoices i
      JOIN supplier_invoice_cycles ic ON ic.invoice_id=i.id
      WHERE ic.ownership_cycle_id=c.id),0)
    - COALESCE((SELECT SUM(e.amount_rial)
      FROM vehicle_expenses e
      JOIN vehicle_expense_cycles ec ON ec.expense_id=e.id
      WHERE ec.ownership_cycle_id=c.id),0)
  END AS provisional_profit_rial
FROM vehicle_ownership_cycles c
JOIN vehicles v ON v.id=c.vehicle_id;

CREATE VIEW IF NOT EXISTS `vehicle_identity_timeline_v21` AS
SELECT
  v.id AS vehicle_id,
  v.name AS vehicle_name,
  ai.full_vin,
  ai.vin_last9,
  oc.id AS ownership_cycle_id,
  oc.cycle_number,
  oc.cycle_type,
  oc.opened_on AS cycle_opened_on,
  oc.closed_on AS cycle_closed_on,
  pa.id AS plate_assignment_id,
  pa.plate_display,
  pa.normalized_plate,
  pa.middle_three,
  pa.iran_code,
  pa.plate_letter,
  pa.valid_from AS plate_valid_from,
  pa.valid_to AS plate_valid_to,
  oa.alias AS operational_alias,
  oa.alias_kind,
  oa.valid_from AS alias_valid_from,
  oa.valid_to AS alias_valid_to
FROM vehicles v
LEFT JOIN vehicle_asset_identities ai ON ai.vehicle_id=v.id
LEFT JOIN vehicle_ownership_cycles oc ON oc.vehicle_id=v.id
LEFT JOIN vehicle_plate_assignments pa ON pa.vehicle_id=v.id AND (pa.ownership_cycle_id=oc.id OR pa.ownership_cycle_id IS NULL)
LEFT JOIN vehicle_operational_aliases oa ON oa.vehicle_id=v.id AND (oa.ownership_cycle_id=oc.id OR oa.ownership_cycle_id IS NULL);

CREATE VIEW IF NOT EXISTS `vehicle_profit_summary_v19` AS
SELECT
  v.id AS vehicle_id,
  v.name AS vehicle_name,
  v.plate,
  COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='خرید خودرو'),0) AS purchase_price_rial,
  COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='فروش خودرو'),0) AS sale_base_rial,
  COALESCE((SELECT SUM(i.total_amount_rial) FROM supplier_invoices i WHERE i.vehicle_id=v.id),0)
    + COALESCE((SELECT SUM(e.amount_rial) FROM vehicle_expenses e WHERE e.vehicle_id=v.id),0) AS direct_cost_rial,
  COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='فروش خودرو'),0)
    - COALESCE((SELECT SUM(d.total_price_rial) FROM vehicle_deals d WHERE d.vehicle_id=v.id AND d.deal_kind='خرید خودرو'),0)
    - COALESCE((SELECT SUM(i.total_amount_rial) FROM supplier_invoices i WHERE i.vehicle_id=v.id),0)
    - COALESCE((SELECT SUM(e.amount_rial) FROM vehicle_expenses e WHERE e.vehicle_id=v.id),0) AS provisional_profit_rial
FROM vehicles v;

CREATE VIEW IF NOT EXISTS `vehicle_temporal_identity_integrity_v21` AS
SELECT 'overlapping_plate' AS issue_type,p1.id AS entity_id,p1.vehicle_id,p1.normalized_plate AS reference
FROM vehicle_plate_assignments p1
JOIN vehicle_plate_assignments p2
  ON p1.id<p2.id
 AND p1.vehicle_id<>p2.vehicle_id
 AND p1.normalized_plate=p2.normalized_plate
 AND COALESCE(p1.valid_to,'9999-12-31T23:59:59.999Z')>p2.valid_from
 AND COALESCE(p2.valid_to,'9999-12-31T23:59:59.999Z')>p1.valid_from
UNION ALL
SELECT 'duplicate_active_alias',MIN(a.id),MIN(a.vehicle_id),a.alias
FROM vehicle_operational_aliases a
WHERE a.valid_to IS NULL AND a.status='فعال'
GROUP BY a.alias
HAVING COUNT(DISTINCT a.vehicle_id)>1;

CREATE TRIGGER IF NOT EXISTS `domain_records_active_cycle_insert_link`
AFTER INSERT ON `domain_records`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.occurred_on)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.occurred_on)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.occurred_on)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.occurred_on)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_current_identity_insert_guard`
BEFORE INSERT ON `finance_accounts_v2`
BEGIN
  SELECT (CASE WHEN NEW.supersedes_account_id IS NULL AND EXISTS (
    SELECT 1 FROM finance_accounts_v2 existing
    WHERE existing.canonical_identity_key=NEW.canonical_identity_key
  ) THEN RAISE(ABORT,'financial account canonical identity already exists') END);
  SELECT (CASE WHEN NEW.supersedes_account_id IS NULL AND NEW.identifier_fingerprint IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_accounts_v2 existing
    WHERE existing.identifier_fingerprint=NEW.identifier_fingerprint
  ) THEN RAISE(ABORT,'financial account identifier fingerprint already exists') END);
  SELECT (CASE WHEN NEW.supersedes_account_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_accounts_v2 existing
    WHERE existing.canonical_identity_key=NEW.canonical_identity_key
      AND existing.id<>NEW.supersedes_account_id
      AND NOT EXISTS (
        SELECT 1 FROM finance_accounts_v2 successor
        WHERE successor.supersedes_account_id=existing.id
      )
  ) THEN RAISE(ABORT,'financial account canonical identity has another current record') END);
  SELECT (CASE WHEN NEW.supersedes_account_id IS NOT NULL AND NEW.identifier_fingerprint IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_accounts_v2 existing
    WHERE existing.identifier_fingerprint=NEW.identifier_fingerprint
      AND existing.canonical_identity_key<>NEW.canonical_identity_key
  ) THEN RAISE(ABORT,'financial account fingerprint conflicts with current identity') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_identity_immutable`
BEFORE UPDATE OF `account_kind`,`legal_owner_party_id`,`canonical_identity_key`,`identifier_fingerprint`,`privacy_class`,
  `currency`,`idempotency_receipt_id`,`source_type`,`source_reference`,`source_hash`,`supersedes_account_id`
ON `finance_accounts_v2`
BEGIN SELECT RAISE(ABORT,'financial account identity requires supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_lineage_insert_guard`
BEFORE INSERT ON `finance_accounts_v2`
WHEN NEW.supersedes_account_id IS NOT NULL
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_accounts_v2 original
    WHERE original.id=NEW.supersedes_account_id
      AND original.canonical_identity_key=NEW.canonical_identity_key
      AND original.account_kind=NEW.account_kind
      AND original.legal_owner_party_id=NEW.legal_owner_party_id
      AND original.currency=NEW.currency
      AND original.privacy_class=NEW.privacy_class
  ) THEN RAISE(ABORT,'incompatible financial account supersession lineage') END);
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM finance_accounts_v2 successor
    WHERE successor.supersedes_account_id=NEW.supersedes_account_id
  ) THEN RAISE(ABORT,'financial account predecessor already has canonical replacement') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_no_delete`
BEFORE DELETE ON `finance_accounts_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance account'); END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_privacy_update_guard`
BEFORE UPDATE OF `privacy_class` ON `finance_accounts_v2`
WHEN EXISTS (
  SELECT 1 FROM finance_bank_facts_v2
  WHERE financial_account_id=OLD.id AND privacy_class<>NEW.privacy_class
)
BEGIN SELECT RAISE(ABORT,'financial account privacy conflicts with bank facts'); END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_revision_guard`
BEFORE UPDATE ON `finance_accounts_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'finance account revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_terminal_state_insert_guard`
BEFORE INSERT ON `finance_accounts_v2`
WHEN NEW.status='superseded'
BEGIN SELECT RAISE(ABORT,'superseded account state requires canonical successor'); END;

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_terminal_state_update_guard`
BEFORE UPDATE OF `status` ON `finance_accounts_v2`
WHEN NEW.status='superseded' AND OLD.status<>'superseded' AND NOT EXISTS (
  SELECT 1 FROM finance_accounts_v2 successor WHERE successor.supersedes_account_id=OLD.id
)
BEGIN SELECT RAISE(ABORT,'superseded account state requires canonical successor'); END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_apply_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN NEW.effect_type='apply' AND NEW.record_state='active'
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_fact_effective_states_v2
    WHERE id=NEW.bank_fact_id AND effective_state='active'
  ) THEN RAISE(ABORT,'allocation requires effective bank fact') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_obligation_lineage_states_v2
    WHERE id=NEW.obligation_id AND lineage_state='active'
  ) THEN RAISE(ABORT,'allocation requires effective obligation') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 bank_fact
    JOIN finance_obligations_v2 obligation ON obligation.id=NEW.obligation_id
    WHERE bank_fact.id=NEW.bank_fact_id
      AND ((bank_fact.direction='inflow' AND obligation.direction='receivable')
        OR (bank_fact.direction='outflow' AND obligation.direction='payable'))
  ) THEN RAISE(ABORT,'allocation direction incompatible with obligation') END);
  SELECT (CASE WHEN (
    COALESCE((SELECT SUM(CASE WHEN allocation.effect_type='apply' THEN allocation.amount_rial ELSE -allocation.amount_rial END)
      FROM finance_allocations_v2 allocation
      JOIN finance_obligations_v2 obligation ON obligation.id=allocation.obligation_id
      WHERE allocation.bank_fact_id=NEW.bank_fact_id AND allocation.record_state='active'
        AND obligation.effect_type<>'reversal'
        AND NOT EXISTS (
          SELECT 1 FROM finance_obligations_v2 successor
          WHERE successor.supersedes_obligation_id=obligation.id
             OR successor.reversal_of_obligation_id=obligation.id
        )),0) + NEW.amount_rial
    > (SELECT amount_rial FROM finance_bank_facts_v2 WHERE id=NEW.bank_fact_id)
  ) THEN RAISE(ABORT,'bank fact overallocation') END);
  SELECT (CASE WHEN (
    COALESCE((SELECT SUM(CASE WHEN allocation.effect_type='apply' THEN allocation.amount_rial ELSE -allocation.amount_rial END)
      FROM finance_allocations_v2 allocation
      JOIN finance_bank_facts_v2 bank_fact ON bank_fact.id=allocation.bank_fact_id
      WHERE allocation.obligation_id=NEW.obligation_id AND allocation.record_state='active'
        AND bank_fact.effect_type<>'reversal'
        AND NOT EXISTS (
          SELECT 1 FROM finance_bank_facts_v2 successor
          WHERE successor.supersedes_bank_fact_id=bank_fact.id
             OR successor.reversal_of_bank_fact_id=bank_fact.id
        )),0) + NEW.amount_rial
    > (SELECT amount_rial FROM finance_obligations_v2 WHERE id=NEW.obligation_id)
  ) THEN RAISE(ABORT,'obligation overallocation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_economic_fields_immutable`
BEFORE UPDATE OF `bank_fact_id`,`obligation_id`,`effect_type`,`amount_rial`,`currency`,`record_state`,
  `reversal_of_allocation_id`,`reason`,`idempotency_receipt_id`
ON `finance_allocations_v2`
BEGIN SELECT RAISE(ABORT,'allocation correction requires reversal'); END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_effective_reference_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 bank_fact
    WHERE bank_fact.id=NEW.bank_fact_id
      AND bank_fact.effect_type<>'reversal'
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 successor
        WHERE successor.supersedes_bank_fact_id=bank_fact.id
           OR successor.reversal_of_bank_fact_id=bank_fact.id
      )
  ) THEN RAISE(ABORT,'allocation requires effective bank fact') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2 obligation
    WHERE obligation.id=NEW.obligation_id
      AND obligation.effect_type<>'reversal'
      AND NOT EXISTS (
        SELECT 1 FROM finance_obligations_v2 successor
        WHERE successor.supersedes_obligation_id=obligation.id
           OR successor.reversal_of_obligation_id=obligation.id
      )
  ) THEN RAISE(ABORT,'allocation requires effective obligation') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 bank_fact
    JOIN finance_obligations_v2 obligation ON obligation.id=NEW.obligation_id
    WHERE bank_fact.id=NEW.bank_fact_id
      AND ((bank_fact.direction='inflow' AND obligation.direction='receivable')
        OR (bank_fact.direction='outflow' AND obligation.direction='payable'))
  ) THEN RAISE(ABORT,'allocation direction incompatible with obligation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_no_delete`
BEFORE DELETE ON `finance_allocations_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance allocation'); END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_privacy_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 b
    JOIN finance_obligations_v2 o ON o.id=NEW.obligation_id
    WHERE b.id=NEW.bank_fact_id AND b.privacy_class=o.sensitivity
  ) THEN RAISE(ABORT,'allocation privacy boundary mismatch') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_reversal_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN NEW.effect_type='reversal'
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_fact_effective_states_v2
    WHERE id=NEW.bank_fact_id AND effective_state='active'
  ) THEN RAISE(ABORT,'allocation requires effective bank fact') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_obligation_lineage_states_v2
    WHERE id=NEW.obligation_id AND lineage_state='active'
  ) THEN RAISE(ABORT,'allocation requires effective obligation') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 bank_fact
    JOIN finance_obligations_v2 obligation ON obligation.id=NEW.obligation_id
    WHERE bank_fact.id=NEW.bank_fact_id
      AND ((bank_fact.direction='inflow' AND obligation.direction='receivable')
        OR (bank_fact.direction='outflow' AND obligation.direction='payable'))
  ) THEN RAISE(ABORT,'allocation direction incompatible with obligation') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_allocations_v2 original
    WHERE original.id=NEW.reversal_of_allocation_id
      AND original.effect_type='apply'
      AND original.record_state='active'
      AND original.bank_fact_id=NEW.bank_fact_id
      AND original.obligation_id=NEW.obligation_id
      AND original.amount_rial=NEW.amount_rial
  ) THEN RAISE(ABORT,'invalid allocation reversal') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_revision_guard`
BEFORE UPDATE ON `finance_allocations_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'finance allocation revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_settled_obligation_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (
  SELECT 1 FROM finance_obligations_v2 o
  WHERE o.id=NEW.obligation_id AND o.recognition_state='settled'
)
BEGIN
  SELECT (CASE WHEN (
    COALESCE((SELECT SUM(CASE WHEN allocation.effect_type='apply' THEN allocation.amount_rial ELSE -allocation.amount_rial END)
      FROM finance_allocations_v2 allocation
      JOIN finance_bank_facts_v2 bank_fact ON bank_fact.id=allocation.bank_fact_id
      WHERE allocation.obligation_id=NEW.obligation_id AND allocation.record_state='active'
        AND bank_fact.effect_type<>'reversal'
        AND NOT EXISTS (
          SELECT 1 FROM finance_bank_facts_v2 successor
          WHERE successor.supersedes_bank_fact_id=bank_fact.id
             OR successor.reversal_of_bank_fact_id=bank_fact.id
        )),0)
    + CASE WHEN NEW.effect_type='apply' THEN NEW.amount_rial ELSE -NEW.amount_rial END
  )<>(SELECT amount_rial FROM finance_obligations_v2 WHERE id=NEW.obligation_id)
  THEN RAISE(ABORT,'settled obligation must retain zero outstanding') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_audit_events_v2_immutable`
BEFORE UPDATE ON `finance_audit_events_v2`
BEGIN SELECT RAISE(ABORT,'finance audit event is append-only'); END;

CREATE TRIGGER IF NOT EXISTS `finance_audit_events_v2_no_delete`
BEFORE DELETE ON `finance_audit_events_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance audit event'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_fact_evidence_v2_immutable`
BEFORE UPDATE ON `finance_bank_fact_evidence_v2`
BEGIN SELECT RAISE(ABORT,'bank evidence is append-only'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_fact_evidence_v2_no_delete`
BEFORE DELETE ON `finance_bank_fact_evidence_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank evidence'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_lineage_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN NEW.reversal_of_bank_fact_id IS NOT NULL OR NEW.supersedes_bank_fact_id IS NOT NULL
BEGIN
  SELECT (CASE WHEN NEW.reversal_of_bank_fact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 original
    WHERE original.id=NEW.reversal_of_bank_fact_id
      AND original.effect_type IN ('posting','credit')
      AND original.financial_account_id=NEW.financial_account_id
      AND original.currency=NEW.currency
      AND original.amount_rial=NEW.amount_rial
      AND original.direction<>NEW.direction
      AND original.privacy_class=NEW.privacy_class
  ) THEN RAISE(ABORT,'incompatible bank fact reversal lineage') END);
  SELECT (CASE WHEN NEW.supersedes_bank_fact_id IS NOT NULL AND (
    NEW.effect_type='reversal' OR NOT EXISTS (
      SELECT 1 FROM finance_bank_facts_v2 original
      WHERE original.id=NEW.supersedes_bank_fact_id
        AND original.effect_type IN ('posting','credit')
        AND original.financial_account_id=NEW.financial_account_id
        AND original.currency=NEW.currency
        AND original.privacy_class=NEW.privacy_class
        AND original.source_type=NEW.source_type
        AND original.source_reference=NEW.source_reference
        AND original.source_identity_key=NEW.source_identity_key
        AND original.source_artifact_hash IS NEW.source_artifact_hash
        AND original.source_row_key IS NEW.source_row_key
    )
  ) THEN RAISE(ABORT,'incompatible bank fact supersession lineage') END);
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 successor
    WHERE successor.reversal_of_bank_fact_id=COALESCE(NEW.reversal_of_bank_fact_id,NEW.supersedes_bank_fact_id)
       OR successor.supersedes_bank_fact_id=COALESCE(NEW.reversal_of_bank_fact_id,NEW.supersedes_bank_fact_id)
  ) THEN RAISE(ABORT,'bank fact predecessor already has canonical replacement') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_movement_immutable`
BEFORE UPDATE OF `financial_account_id`,`direction`,`effect_type`,`amount_rial`,`currency`,`posting_at`,
  `source_type`,`source_reference`,`source_artifact_hash`,`source_row_key`,`source_row_hash`,
  `source_identity_key`,`source_fingerprint`,`parser_name`,`parser_version`,`privacy_class`,`idempotency_receipt_id`,
  `reversal_of_bank_fact_id`,`supersedes_bank_fact_id`
ON `finance_bank_facts_v2`
BEGIN SELECT RAISE(ABORT,'bank movement truth requires reversal or supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_no_delete`
BEFORE DELETE ON `finance_bank_facts_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank fact'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_privacy_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_accounts_v2
    WHERE id=NEW.financial_account_id AND privacy_class=NEW.privacy_class
  ) THEN RAISE(ABORT,'bank fact privacy must match financial account') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_privacy_update_guard`
BEFORE UPDATE OF `financial_account_id`,`privacy_class` ON `finance_bank_facts_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_accounts_v2
    WHERE id=NEW.financial_account_id AND privacy_class=NEW.privacy_class
  ) THEN RAISE(ABORT,'bank fact privacy must match financial account') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_revision_guard`
BEFORE UPDATE ON `finance_bank_facts_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'bank fact revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_source_identity_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
BEGIN
  SELECT (CASE WHEN NEW.supersedes_bank_fact_id IS NULL AND EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 existing
    WHERE existing.source_identity_key=NEW.source_identity_key
  ) THEN RAISE(ABORT,'bank source identity already has canonical interpretation') END);
  SELECT (CASE WHEN NEW.supersedes_bank_fact_id IS NULL AND EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 existing
    WHERE NEW.source_artifact_hash IS NOT NULL
      AND NEW.source_row_key IS NOT NULL
      AND existing.financial_account_id=NEW.financial_account_id
      AND existing.source_artifact_hash=NEW.source_artifact_hash
      AND existing.source_row_key=NEW.source_row_key
  ) THEN RAISE(ABORT,'bank source row already has canonical interpretation') END);
  SELECT (CASE WHEN NEW.supersedes_bank_fact_id IS NULL AND EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 existing
    WHERE existing.source_fingerprint=NEW.source_fingerprint
  ) THEN RAISE(ABORT,'bank source fingerprint already has canonical interpretation') END);
  SELECT (CASE WHEN NEW.supersedes_bank_fact_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 existing
    WHERE existing.source_identity_key=NEW.source_identity_key
      AND existing.id<>NEW.supersedes_bank_fact_id
      AND existing.effect_type<>'reversal'
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 successor
        WHERE successor.supersedes_bank_fact_id=existing.id
           OR successor.reversal_of_bank_fact_id=existing.id
      )
  ) THEN RAISE(ABORT,'bank source identity has another effective interpretation') END);
  SELECT (CASE WHEN NEW.supersedes_bank_fact_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 existing
    WHERE existing.source_fingerprint=NEW.source_fingerprint
      AND existing.source_identity_key<>NEW.source_identity_key
  ) THEN RAISE(ABORT,'bank source fingerprint belongs to another source identity') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_terminal_state_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN NEW.record_state='superseded'
BEGIN SELECT RAISE(ABORT,'superseded bank fact state requires canonical successor'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_terminal_state_update_guard`
BEFORE UPDATE OF `record_state` ON `finance_bank_facts_v2`
WHEN NEW.record_state='superseded' AND OLD.record_state<>'superseded'
  AND NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 successor
    WHERE successor.supersedes_bank_fact_id=OLD.id
  )
BEGIN SELECT RAISE(ABORT,'superseded bank fact state requires canonical successor'); END;

CREATE TRIGGER IF NOT EXISTS `finance_commitment_cycles_v2_amount_insert_guard`
BEFORE INSERT ON `finance_commitment_cycles_v2`
BEGIN
  SELECT (CASE WHEN NEW.reserved_amount_rial IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_open_commitments_v2
    WHERE id=NEW.commitment_id AND amount_state='unpriced'
  ) THEN RAISE(ABORT,'unpriced commitment cannot reserve a money amount') END);
  SELECT (CASE WHEN NEW.reserved_amount_rial IS NOT NULL AND (
    COALESCE((SELECT SUM(reserved_amount_rial) FROM finance_commitment_cycles_v2
      WHERE commitment_id=NEW.commitment_id),0) + NEW.reserved_amount_rial
    > (SELECT amount_rial FROM finance_open_commitments_v2 WHERE id=NEW.commitment_id)
  ) THEN RAISE(ABORT,'commitment cycle overallocation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_commitment_cycles_v2_immutable`
BEFORE UPDATE ON `finance_commitment_cycles_v2`
BEGIN SELECT RAISE(ABORT,'commitment cycle correction requires commitment supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_commitment_cycles_v2_no_delete`
BEFORE DELETE ON `finance_commitment_cycles_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for commitment cycle'); END;

CREATE TRIGGER IF NOT EXISTS `finance_idempotency_receipts_v2_no_delete`
BEFORE DELETE ON `finance_idempotency_receipts_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance idempotency receipt'); END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_confirmed_amount_update_guard`
BEFORE UPDATE OF `pair_state` ON `finance_internal_transfer_pairs_v2`
WHEN NEW.pair_state='confirmed'
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 outgoing
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE outgoing.id=NEW.outflow_bank_fact_id
      AND outgoing.amount_rial=incoming.amount_rial
  ) THEN RAISE(ABORT,'confirmed internal transfer requires equal principal amounts') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 outgoing
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE outgoing.id=NEW.outflow_bank_fact_id
      AND outgoing.effect_type<>'reversal'
      AND incoming.effect_type<>'reversal'
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 successor
        WHERE successor.supersedes_bank_fact_id=outgoing.id
           OR successor.reversal_of_bank_fact_id=outgoing.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 successor
        WHERE successor.supersedes_bank_fact_id=incoming.id
           OR successor.reversal_of_bank_fact_id=incoming.id
      )
  ) THEN RAISE(ABORT,'confirmed internal transfer requires effective bank facts') END);
  SELECT (CASE WHEN NEW.fee_obligation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM finance_obligations_v2 fee
    JOIN finance_bank_facts_v2 outgoing ON outgoing.id=NEW.outflow_bank_fact_id
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE fee.id=NEW.fee_obligation_id
      AND fee.obligation_type='bank_fee'
      AND fee.direction='payable'
      AND fee.effect_type<>'reversal'
      AND fee.recognition_state IN ('confirmed','settled')
      AND fee.sensitivity=outgoing.privacy_class
      AND fee.sensitivity=incoming.privacy_class
      AND NOT EXISTS (
        SELECT 1 FROM finance_obligations_v2 successor
        WHERE successor.supersedes_obligation_id=fee.id
           OR successor.reversal_of_obligation_id=fee.id
      )
  ) THEN RAISE(ABORT,'confirmed internal transfer requires effective proven fee in same privacy boundary') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_current_facts_insert_guard`
BEFORE INSERT ON `finance_internal_transfer_pairs_v2`
BEGIN
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM finance_internal_transfer_pairs_v2 existing
    WHERE existing.outflow_bank_fact_id=NEW.outflow_bank_fact_id
      AND existing.inflow_bank_fact_id=NEW.inflow_bank_fact_id
      AND existing.id<>COALESCE(NEW.supersedes_transfer_pair_id,NEW.reversal_of_transfer_pair_id,'')
      AND NOT EXISTS (
        SELECT 1 FROM finance_internal_transfer_pairs_v2 successor
        WHERE successor.supersedes_transfer_pair_id=existing.id
           OR successor.reversal_of_transfer_pair_id=existing.id
      )
  ) THEN RAISE(ABORT,'internal transfer facts already have canonical interpretation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_direction_insert_guard`
BEFORE INSERT ON `finance_internal_transfer_pairs_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2
    WHERE id=NEW.outflow_bank_fact_id AND direction='outflow'
  ) THEN RAISE(ABORT,'internal transfer requires outflow fact') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2
    WHERE id=NEW.inflow_bank_fact_id AND direction='inflow'
  ) THEN RAISE(ABORT,'internal transfer requires inflow fact') END);
  SELECT (CASE WHEN NEW.fee_obligation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2
    WHERE id=NEW.fee_obligation_id AND obligation_type='bank_fee' AND direction='payable'
  ) THEN RAISE(ABORT,'internal transfer fee requires explicit bank-fee obligation') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 outgoing
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE outgoing.id=NEW.outflow_bank_fact_id
      AND outgoing.privacy_class=incoming.privacy_class
  ) THEN RAISE(ABORT,'internal transfer privacy boundary mismatch') END);
  SELECT (CASE WHEN NEW.pair_state='confirmed' AND NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 outgoing
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE outgoing.id=NEW.outflow_bank_fact_id
      AND outgoing.amount_rial=incoming.amount_rial
  ) THEN RAISE(ABORT,'confirmed internal transfer requires equal principal amounts') END);
  SELECT (CASE WHEN NEW.pair_state='confirmed' AND NOT EXISTS (
    SELECT 1
    FROM finance_bank_facts_v2 outgoing
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE outgoing.id=NEW.outflow_bank_fact_id
      AND outgoing.effect_type<>'reversal'
      AND incoming.effect_type<>'reversal'
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 successor
        WHERE successor.supersedes_bank_fact_id=outgoing.id
           OR successor.reversal_of_bank_fact_id=outgoing.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 successor
        WHERE successor.supersedes_bank_fact_id=incoming.id
           OR successor.reversal_of_bank_fact_id=incoming.id
      )
  ) THEN RAISE(ABORT,'confirmed internal transfer requires effective bank facts') END);
  SELECT (CASE WHEN NEW.pair_state='confirmed' AND NEW.fee_obligation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM finance_obligations_v2 fee
    JOIN finance_bank_facts_v2 outgoing ON outgoing.id=NEW.outflow_bank_fact_id
    JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
    WHERE fee.id=NEW.fee_obligation_id
      AND fee.obligation_type='bank_fee'
      AND fee.direction='payable'
      AND fee.effect_type<>'reversal'
      AND fee.recognition_state IN ('confirmed','settled')
      AND fee.sensitivity=outgoing.privacy_class
      AND fee.sensitivity=incoming.privacy_class
      AND NOT EXISTS (
        SELECT 1 FROM finance_obligations_v2 successor
        WHERE successor.supersedes_obligation_id=fee.id
           OR successor.reversal_of_obligation_id=fee.id
      )
  ) THEN RAISE(ABORT,'confirmed internal transfer requires effective proven fee in same privacy boundary') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_facts_immutable`
BEFORE UPDATE OF `outflow_bank_fact_id`,`inflow_bank_fact_id`,`fee_obligation_id`,
  `supersedes_transfer_pair_id`,`reversal_of_transfer_pair_id`,`idempotency_receipt_id`
ON `finance_internal_transfer_pairs_v2`
BEGIN SELECT RAISE(ABORT,'internal transfer facts require superseding pair'); END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_lineage_insert_guard`
BEFORE INSERT ON `finance_internal_transfer_pairs_v2`
WHEN NEW.supersedes_transfer_pair_id IS NOT NULL OR NEW.reversal_of_transfer_pair_id IS NOT NULL
BEGIN
  SELECT (CASE WHEN NEW.reversal_of_transfer_pair_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_internal_transfer_pairs_v2 original
    WHERE original.id=NEW.reversal_of_transfer_pair_id
      AND original.reversal_of_transfer_pair_id IS NULL
      AND original.outflow_bank_fact_id=NEW.outflow_bank_fact_id
      AND original.inflow_bank_fact_id=NEW.inflow_bank_fact_id
      AND original.fee_obligation_id IS NEW.fee_obligation_id
  ) THEN RAISE(ABORT,'incompatible internal transfer reversal lineage') END);
  SELECT (CASE WHEN NEW.supersedes_transfer_pair_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM finance_internal_transfer_pairs_v2 original
    JOIN finance_bank_facts_v2 old_outgoing ON old_outgoing.id=original.outflow_bank_fact_id
    JOIN finance_bank_facts_v2 old_incoming ON old_incoming.id=original.inflow_bank_fact_id
    JOIN finance_bank_facts_v2 new_outgoing ON new_outgoing.id=NEW.outflow_bank_fact_id
    JOIN finance_bank_facts_v2 new_incoming ON new_incoming.id=NEW.inflow_bank_fact_id
    WHERE original.id=NEW.supersedes_transfer_pair_id
      AND original.reversal_of_transfer_pair_id IS NULL
      AND old_outgoing.financial_account_id=new_outgoing.financial_account_id
      AND old_incoming.financial_account_id=new_incoming.financial_account_id
      AND old_outgoing.privacy_class=new_outgoing.privacy_class
      AND old_incoming.privacy_class=new_incoming.privacy_class
      AND (new_outgoing.id=old_outgoing.id OR new_outgoing.supersedes_bank_fact_id=old_outgoing.id)
      AND (new_incoming.id=old_incoming.id OR new_incoming.supersedes_bank_fact_id=old_incoming.id)
  ) THEN RAISE(ABORT,'incompatible internal transfer supersession lineage') END);
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM finance_internal_transfer_pairs_v2 successor
    WHERE successor.supersedes_transfer_pair_id=COALESCE(NEW.supersedes_transfer_pair_id,NEW.reversal_of_transfer_pair_id)
       OR successor.reversal_of_transfer_pair_id=COALESCE(NEW.supersedes_transfer_pair_id,NEW.reversal_of_transfer_pair_id)
  ) THEN RAISE(ABORT,'internal transfer predecessor already has canonical replacement') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_no_delete`
BEFORE DELETE ON `finance_internal_transfer_pairs_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for internal transfer'); END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_revision_guard`
BEFORE UPDATE ON `finance_internal_transfer_pairs_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'internal transfer revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_terminal_state_insert_guard`
BEFORE INSERT ON `finance_internal_transfer_pairs_v2`
WHEN NEW.pair_state IN ('superseded','reversed')
BEGIN SELECT RAISE(ABORT,'terminal internal transfer state requires canonical lineage'); END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_terminal_state_update_guard`
BEFORE UPDATE OF `pair_state` ON `finance_internal_transfer_pairs_v2`
WHEN NEW.pair_state<>OLD.pair_state
BEGIN
  SELECT (CASE WHEN OLD.pair_state='confirmed' AND NEW.pair_state IN ('candidate','needs_review')
      AND NOT EXISTS (
        SELECT 1 FROM finance_internal_transfer_pairs_v2 successor
        WHERE successor.supersedes_transfer_pair_id=OLD.id
           OR successor.reversal_of_transfer_pair_id=OLD.id
      )
    THEN RAISE(ABORT,'confirmed internal transfer correction requires canonical lineage') END);
  SELECT (CASE WHEN NEW.pair_state='reversed' AND NOT EXISTS (
    SELECT 1 FROM finance_internal_transfer_pairs_v2 successor
    WHERE successor.reversal_of_transfer_pair_id=OLD.id
  ) THEN RAISE(ABORT,'reversed internal transfer state requires canonical reversal') END);
  SELECT (CASE WHEN NEW.pair_state='superseded' AND NOT EXISTS (
    SELECT 1 FROM finance_internal_transfer_pairs_v2 successor
    WHERE successor.supersedes_transfer_pair_id=OLD.id
  ) THEN RAISE(ABORT,'superseded internal transfer state requires canonical successor') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_cycles_v2_amount_insert_guard`
BEFORE INSERT ON `finance_obligation_cycles_v2`
WHEN NEW.attributed_amount_rial IS NOT NULL
BEGIN
  SELECT (CASE WHEN (
    COALESCE((SELECT SUM(attributed_amount_rial) FROM finance_obligation_cycles_v2
      WHERE obligation_id=NEW.obligation_id),0) + NEW.attributed_amount_rial
    > (SELECT amount_rial FROM finance_obligations_v2 WHERE id=NEW.obligation_id)
  ) THEN RAISE(ABORT,'obligation cycle overallocation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_cycles_v2_immutable`
BEFORE UPDATE ON `finance_obligation_cycles_v2`
BEGIN SELECT RAISE(ABORT,'obligation cycle correction requires obligation supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_cycles_v2_no_delete`
BEFORE DELETE ON `finance_obligation_cycles_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance obligation cycle'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_parties_v2_immutable`
BEFORE UPDATE ON `finance_obligation_parties_v2`
BEGIN SELECT RAISE(ABORT,'obligation party correction requires obligation supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_parties_v2_no_delete`
BEFORE DELETE ON `finance_obligation_parties_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance obligation party'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_private_details_v2_no_delete`
BEFORE DELETE ON `finance_obligation_private_details_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for private finance detail'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_private_details_v2_parent_insert_guard`
BEFORE INSERT ON `finance_obligation_private_details_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2
    WHERE id=NEW.obligation_id AND sensitivity='manager_private'
  ) THEN RAISE(ABORT,'private finance detail requires manager-private obligation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_private_details_v2_parent_update_guard`
BEFORE UPDATE OF `obligation_id` ON `finance_obligation_private_details_v2`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2
    WHERE id=NEW.obligation_id AND sensitivity='manager_private'
  ) THEN RAISE(ABORT,'private finance detail requires manager-private obligation') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_private_details_v2_revision_guard`
BEFORE UPDATE ON `finance_obligation_private_details_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'private finance revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_economic_fields_immutable`
BEFORE UPDATE OF `record_kind`,`direction`,`effect_type`,`obligation_type`,`amount_rial`,`currency`,
  `business_occurred_at`,`sensitivity`,`idempotency_receipt_id`,`source_type`,`source_reference`,
  `source_hash`,`reversal_of_obligation_id`,`supersedes_obligation_id`
ON `finance_obligations_v2`
BEGIN SELECT RAISE(ABORT,'finance obligation economic fields require reversal or supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_lineage_insert_guard`
BEFORE INSERT ON `finance_obligations_v2`
WHEN NEW.reversal_of_obligation_id IS NOT NULL OR NEW.supersedes_obligation_id IS NOT NULL
BEGIN
  SELECT (CASE WHEN NEW.reversal_of_obligation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2 original
    WHERE original.id=NEW.reversal_of_obligation_id
      AND original.effect_type IN ('recognition','correction')
      AND original.record_kind=NEW.record_kind
      AND original.direction=NEW.direction
      AND original.obligation_type=NEW.obligation_type
      AND original.amount_rial=NEW.amount_rial
      AND original.currency=NEW.currency
      AND original.sensitivity=NEW.sensitivity
  ) THEN RAISE(ABORT,'incompatible obligation reversal lineage') END);
  SELECT (CASE WHEN NEW.supersedes_obligation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2 original
    WHERE original.id=NEW.supersedes_obligation_id
      AND original.effect_type IN ('recognition','correction')
      AND original.record_kind=NEW.record_kind
      AND original.direction=NEW.direction
      AND original.obligation_type=NEW.obligation_type
      AND original.currency=NEW.currency
      AND original.sensitivity=NEW.sensitivity
  ) THEN RAISE(ABORT,'incompatible obligation supersession lineage') END);
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM finance_obligations_v2 successor
    WHERE successor.reversal_of_obligation_id=COALESCE(NEW.reversal_of_obligation_id,NEW.supersedes_obligation_id)
       OR successor.supersedes_obligation_id=COALESCE(NEW.reversal_of_obligation_id,NEW.supersedes_obligation_id)
  ) THEN RAISE(ABORT,'obligation predecessor already has canonical replacement') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_no_delete`
BEFORE DELETE ON `finance_obligations_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance obligation'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_privacy_update_guard`
BEFORE UPDATE OF `sensitivity` ON `finance_obligations_v2`
WHEN EXISTS (
  SELECT 1
  FROM finance_allocations_v2 a
  JOIN finance_bank_facts_v2 b ON b.id=a.bank_fact_id
  WHERE a.obligation_id=OLD.id AND b.privacy_class<>NEW.sensitivity
)
BEGIN SELECT RAISE(ABORT,'obligation privacy conflicts with allocations'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_private_detail_parent_update_guard`
BEFORE UPDATE OF `sensitivity` ON `finance_obligations_v2`
WHEN NEW.sensitivity<>'manager_private' AND EXISTS (
  SELECT 1 FROM finance_obligation_private_details_v2 d WHERE d.obligation_id=OLD.id
)
BEGIN SELECT RAISE(ABORT,'manager-private obligation has private finance detail'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_revision_guard`
BEFORE UPDATE ON `finance_obligations_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'finance obligation revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_terminal_state_insert_guard`
BEFORE INSERT ON `finance_obligations_v2`
WHEN NEW.recognition_state IN ('settled','superseded','reversed')
BEGIN
  SELECT (CASE WHEN NEW.recognition_state IN ('superseded','reversed')
    THEN RAISE(ABORT,'terminal obligation state requires canonical lineage') END);
  SELECT (CASE WHEN NEW.recognition_state='settled'
      AND (NEW.effect_type='reversal' OR NEW.amount_rial<>0)
    THEN RAISE(ABORT,'obligation settlement requires zero outstanding') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_terminal_state_update_guard`
BEFORE UPDATE OF `recognition_state` ON `finance_obligations_v2`
WHEN NEW.recognition_state<>OLD.recognition_state
BEGIN
  SELECT (CASE WHEN NEW.recognition_state='settled' AND (
    NEW.effect_type='reversal' OR NEW.amount_rial<>COALESCE((
      SELECT SUM(CASE WHEN allocation.effect_type='apply' THEN allocation.amount_rial ELSE -allocation.amount_rial END)
      FROM finance_allocations_v2 allocation
      JOIN finance_bank_facts_v2 bank_fact ON bank_fact.id=allocation.bank_fact_id
      WHERE allocation.obligation_id=OLD.id AND allocation.record_state='active'
        AND bank_fact.effect_type<>'reversal'
        AND NOT EXISTS (
          SELECT 1 FROM finance_bank_facts_v2 successor
          WHERE successor.supersedes_bank_fact_id=bank_fact.id
             OR successor.reversal_of_bank_fact_id=bank_fact.id
        )
    ),0)
  ) THEN RAISE(ABORT,'obligation settlement requires zero outstanding') END);
  SELECT (CASE WHEN NEW.recognition_state='reversed' AND NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2 successor
    WHERE successor.reversal_of_obligation_id=OLD.id AND successor.effect_type='reversal'
  ) THEN RAISE(ABORT,'reversed obligation state requires canonical reversal') END);
  SELECT (CASE WHEN NEW.recognition_state='superseded' AND NOT EXISTS (
    SELECT 1 FROM finance_obligations_v2 successor
    WHERE successor.supersedes_obligation_id=OLD.id AND successor.effect_type='correction'
  ) THEN RAISE(ABORT,'superseded obligation state requires canonical successor') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_economic_fields_immutable`
BEFORE UPDATE OF `commitment_type`,`amount_state`,`amount_rial`,`currency`,`party_id`,
  `party_resolution_state`,`cycle_scope_state`,`business_occurred_at`,`sensitivity`,
  `idempotency_receipt_id`,`source_type`,`source_reference`,`source_hash`,
  `supersedes_commitment_id`,`reversal_of_commitment_id`
ON `finance_open_commitments_v2`
BEGIN SELECT RAISE(ABORT,'open commitment economic fields require reversal or supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_lineage_insert_guard`
BEFORE INSERT ON `finance_open_commitments_v2`
WHEN NEW.reversal_of_commitment_id IS NOT NULL OR NEW.supersedes_commitment_id IS NOT NULL
BEGIN
  SELECT (CASE WHEN NEW.reversal_of_commitment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_open_commitments_v2 original
    WHERE original.id=NEW.reversal_of_commitment_id
      AND original.commitment_type=NEW.commitment_type
      AND original.amount_state=NEW.amount_state
      AND original.amount_rial IS NEW.amount_rial
      AND original.currency=NEW.currency
      AND original.party_id IS NEW.party_id
      AND original.sensitivity=NEW.sensitivity
  ) THEN RAISE(ABORT,'incompatible commitment reversal lineage') END);
  SELECT (CASE WHEN NEW.supersedes_commitment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM finance_open_commitments_v2 original
    WHERE original.id=NEW.supersedes_commitment_id
      AND original.commitment_type=NEW.commitment_type
      AND original.currency=NEW.currency
      AND original.party_id IS NEW.party_id
      AND original.sensitivity=NEW.sensitivity
  ) THEN RAISE(ABORT,'incompatible commitment supersession lineage') END);
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM finance_open_commitments_v2 successor
    WHERE successor.reversal_of_commitment_id=COALESCE(NEW.reversal_of_commitment_id,NEW.supersedes_commitment_id)
       OR successor.supersedes_commitment_id=COALESCE(NEW.reversal_of_commitment_id,NEW.supersedes_commitment_id)
  ) THEN RAISE(ABORT,'commitment predecessor already has canonical replacement') END);
END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_no_delete`
BEFORE DELETE ON `finance_open_commitments_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for open commitment'); END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_revision_guard`
BEFORE UPDATE ON `finance_open_commitments_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'open commitment revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_terminal_state_insert_guard`
BEFORE INSERT ON `finance_open_commitments_v2`
WHEN NEW.status IN ('superseded','reversed')
BEGIN SELECT RAISE(ABORT,'terminal commitment state requires canonical lineage'); END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_terminal_state_update_guard`
BEFORE UPDATE OF `status` ON `finance_open_commitments_v2`
WHEN NEW.status<>OLD.status
BEGIN
  SELECT (CASE WHEN NEW.status='reversed' AND NOT EXISTS (
    SELECT 1 FROM finance_open_commitments_v2 successor
    WHERE successor.reversal_of_commitment_id=OLD.id
  ) THEN RAISE(ABORT,'reversed commitment state requires canonical reversal') END);
  SELECT (CASE WHEN NEW.status='superseded' AND NOT EXISTS (
    SELECT 1 FROM finance_open_commitments_v2 successor
    WHERE successor.supersedes_commitment_id=OLD.id
  ) THEN RAISE(ABORT,'superseded commitment state requires canonical successor') END);
END;

CREATE TRIGGER IF NOT EXISTS `financial_claims_active_cycle_insert_link`
AFTER INSERT ON `financial_claims`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO financial_claim_cycles (claim_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.claimed_on)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.claimed_on)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.claimed_on)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.claimed_on)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS p0_attachment_integrity_immutable
BEFORE UPDATE ON p0_attachment_integrity
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_INTEGRITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_attachment_integrity_no_delete
BEFORE DELETE ON p0_attachment_integrity
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_INTEGRITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_attachment_intents_no_delete
BEFORE DELETE ON p0_attachment_intents
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_attachment_lifecycle_no_delete
BEFORE DELETE ON p0_attachment_lifecycle
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_LIFECYCLE_NO_HARD_DELETE'); END;

CREATE TRIGGER IF NOT EXISTS p0_attachment_source_guard
BEFORE INSERT ON p0_attachment_intents
WHEN (NEW.source_kind='work_order_update' AND NOT EXISTS (
    SELECT 1 FROM p0_work_order_updates update_row
    JOIN p0_work_orders work_order ON work_order.id=update_row.work_order_id
    WHERE update_row.id=NEW.source_id AND work_order.vehicle_id=NEW.vehicle_id
      AND work_order.ownership_cycle_id=NEW.ownership_cycle_id
      AND work_order.organization_id=NEW.organization_id))
  OR (NEW.source_kind='provider_work' AND NOT EXISTS (
    SELECT 1 FROM p0_provider_work provider_work
    WHERE provider_work.id=NEW.source_id AND provider_work.vehicle_id=NEW.vehicle_id
      AND provider_work.ownership_cycle_id=NEW.ownership_cycle_id
      AND provider_work.organization_id=NEW.organization_id))
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_SOURCE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS p0_audit_events_immutable
BEFORE UPDATE ON p0_audit_events
BEGIN SELECT RAISE(ABORT,'P0_AUDIT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_audit_events_no_delete
BEFORE DELETE ON p0_audit_events
BEGIN SELECT RAISE(ABORT,'P0_AUDIT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_command_receipts_no_delete
BEFORE DELETE ON p0_command_receipts
BEGIN SELECT RAISE(ABORT,'P0_COMMAND_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_provider_work_cycle_guard
BEFORE INSERT ON p0_provider_work
WHEN NOT EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id)
BEGIN SELECT RAISE(ABORT,'P0_PROVIDER_WORK_CYCLE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS p0_provider_work_details_no_delete
BEFORE DELETE ON p0_provider_work_details
BEGIN SELECT RAISE(ABORT,'P0_PROVIDER_WORK_DETAILS_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_provider_work_no_delete
BEFORE DELETE ON p0_provider_work
BEGIN SELECT RAISE(ABORT,'P0_PROVIDER_WORK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_provider_work_post_close_guard
BEFORE INSERT ON p0_provider_work
WHEN EXISTS (SELECT 1 FROM r1_g05_closeout_receipts receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'P0_POST_CLOSE_PROVIDER_WORK_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS p0_record_lifecycle_no_delete
BEFORE DELETE ON p0_record_lifecycle
BEGIN SELECT RAISE(ABORT,'P0_RECORD_LIFECYCLE_NO_HARD_DELETE'); END;

CREATE TRIGGER IF NOT EXISTS p0_unpriced_provider_work_closeout_guard
BEFORE INSERT ON r1_g05_closeout_receipts
WHEN EXISTS (SELECT 1 FROM p0_provider_work provider_work
  WHERE provider_work.ownership_cycle_id=NEW.ownership_cycle_id
    AND provider_work.amount_state='unpriced'
    AND provider_work.financial_review_state='pending'
    AND provider_work.operational_status<>'لغو شده')
BEGIN SELECT RAISE(ABORT,'P0_UNPRICED_PROVIDER_WORK_BLOCKS_CLOSEOUT'); END;

CREATE TRIGGER IF NOT EXISTS p0_work_order_cycle_guard
BEFORE INSERT ON p0_work_orders
WHEN NOT EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id)
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_CYCLE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS p0_work_order_review_scope_guard
BEFORE INSERT ON p0_work_order_reviews
WHEN NOT EXISTS (SELECT 1 FROM p0_work_order_updates update_row
  WHERE update_row.id=NEW.update_id AND update_row.work_order_id=NEW.work_order_id)
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_REVIEW_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS p0_work_order_reviews_no_delete
BEFORE DELETE ON p0_work_order_reviews
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_REVIEW_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS p0_work_order_updates_no_delete
BEFORE DELETE ON p0_work_order_updates
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_UPDATE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS pilot_release_receipts_immutable_delete
BEFORE DELETE ON pilot_release_receipts
BEGIN SELECT RAISE(ABORT,'PILOT_RELEASE_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS pilot_release_receipts_immutable_update
BEFORE UPDATE ON pilot_release_receipts
BEGIN SELECT RAISE(ABORT,'PILOT_RELEASE_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_allocation_same_cycle_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN (EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped WHERE mapped.bank_fact_id=NEW.bank_fact_id)
   OR EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
     JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
     WHERE link.obligation_id=NEW.obligation_id)
   OR EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
     WHERE valuation.purchase_obligation_id=NEW.obligation_id))
 AND NOT EXISTS (
   SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
   WHERE mapped.bank_fact_id=NEW.bank_fact_id
     AND (EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
          WHERE link.obligation_id=NEW.obligation_id
            AND link.ownership_cycle_id=mapped.ownership_cycle_id)
       OR EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
          JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
          WHERE valuation.purchase_obligation_id=NEW.obligation_id
            AND lot.context_ownership_cycle_id=mapped.ownership_cycle_id))
 )
BEGIN SELECT RAISE(ABORT,'R1_G01_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_bank_fact_cycle_insert_guard`
BEFORE INSERT ON `r1_g01_bank_fact_cycles`
WHEN NOT EXISTS (
  SELECT 1 FROM `finance_bank_facts_v2` fact
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=NEW.ownership_cycle_id
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=entry.ownership_cycle_id
  WHERE fact.id=NEW.bank_fact_id
    AND fact.financial_account_id='account-pb01'
    AND fact.source_type='synthetic_pb01'
    AND fact.record_state='active'
    AND cycle.closed_on IS NULL AND cycle.status='فعال'
    AND NOT EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
      LEFT JOIN `r1_g05_finance_event_links` link
        ON link.obligation_id=allocation.obligation_id
       AND link.ownership_cycle_id=NEW.ownership_cycle_id
      WHERE allocation.bank_fact_id=NEW.bank_fact_id AND link.obligation_id IS NULL)
)
BEGIN SELECT RAISE(ABORT,'R1_G01_BANK_FACT_CYCLE_SCOPE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_bank_fact_cycles_immutable`
BEFORE UPDATE ON `r1_g01_bank_fact_cycles`
BEGIN SELECT RAISE(ABORT,'R1_G01_BANK_FACT_CYCLE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_bank_fact_cycles_no_delete`
BEFORE DELETE ON `r1_g01_bank_fact_cycles`
BEGIN SELECT RAISE(ABORT,'R1_G01_BANK_FACT_CYCLE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_bank_fact_update_guard`
BEFORE UPDATE ON `finance_bank_facts_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=mapped.ownership_cycle_id
  WHERE mapped.bank_fact_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_cycle_immutable`
BEFORE UPDATE ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
 AND OLD.closed_on IS NOT NULL
BEGIN SELECT RAISE(ABORT,'R1_G01_CLOSED_CYCLE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_event_parent_delete_guard`
BEFORE DELETE ON `domain_records`
WHEN EXISTS (SELECT 1 FROM `domain_record_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.domain_record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_event_parent_update_guard`
BEFORE UPDATE ON `domain_records`
WHEN EXISTS (SELECT 1 FROM `domain_record_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.domain_record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_inventory_parent_delete_guard`
BEFORE DELETE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `inventory_movement_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_inventory_parent_update_guard`
BEFORE UPDATE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `inventory_movement_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_obligation_update_guard`
BEFORE UPDATE ON `finance_obligations_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.obligation_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_task_parent_delete_guard`
BEFORE DELETE ON `tasks`
WHEN EXISTS (SELECT 1 FROM `task_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.task_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closed_task_parent_update_guard`
BEFORE UPDATE ON `tasks`
WHEN EXISTS (SELECT 1 FROM `task_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.task_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_closeout_requires_sale`
BEFORE INSERT ON `r1_g05_closeout_receipts`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (SELECT 1 FROM `r1_g01_cycle_sales` sale
   WHERE sale.ownership_cycle_id=NEW.ownership_cycle_id
     AND sale.sale_price_rial=NEW.effective_sale_revenue_rial)
BEGIN SELECT RAISE(ABORT,'R1_G01_CLOSEOUT_REQUIRES_DISTINCT_SALE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_command_receipt_transition_guard`
BEFORE UPDATE ON `r1_g01_command_receipts`
WHEN NOT (OLD.state='pending' AND NEW.state='completed'
  AND OLD.id=NEW.id AND OLD.command_type=NEW.command_type
  AND OLD.idempotency_key=NEW.idempotency_key
  AND OLD.request_fingerprint=NEW.request_fingerprint
  AND OLD.created_by_subject_id=NEW.created_by_subject_id
  AND OLD.target_kind='ownership_cycle' AND OLD.target_id IS NOT NULL
  AND NEW.target_kind=OLD.target_kind AND NEW.target_id=OLD.target_id
  AND NEW.result_hash IS NOT NULL AND NEW.completed_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'R1_G01_COMMAND_RECEIPT_TRANSITION_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_command_receipts_no_delete`
BEFORE DELETE ON `r1_g01_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1_G01_COMMAND_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_close_transition_guard`
BEFORE UPDATE OF `closed_on`,`status` ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
 AND OLD.closed_on IS NULL
 AND NOT (NEW.closed_on IS NOT NULL AND NEW.status='بسته'
   AND EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
     WHERE receipt.ownership_cycle_id=OLD.id AND receipt.closed_on=NEW.closed_on)
   AND NOT EXISTS (SELECT 1 FROM `domain_record_cycles` event_cycle
     JOIN `domain_records` record ON record.id=event_cycle.domain_record_id
     WHERE event_cycle.ownership_cycle_id=OLD.id AND date(record.occurred_on)>date(NEW.closed_on))
   AND NOT EXISTS (SELECT 1 FROM `finance_obligation_cycles_v2` obligation_cycle
     JOIN `finance_obligations_v2` obligation ON obligation.id=obligation_cycle.obligation_id
     WHERE obligation_cycle.ownership_cycle_id=OLD.id
       AND date(obligation.business_occurred_at)>date(NEW.closed_on))
   AND NOT EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
     JOIN `finance_bank_facts_v2` fact ON fact.id=mapped.bank_fact_id
     WHERE mapped.ownership_cycle_id=OLD.id AND date(fact.posting_at)>date(NEW.closed_on)))
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_CLOSE_TRANSITION_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_entries_immutable`
BEFORE UPDATE ON `r1_g01_cycle_entries`
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_ENTRY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_entries_no_delete`
BEFORE DELETE ON `r1_g01_cycle_entries`
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_ENTRY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_entry_identity_guard`
BEFORE INSERT ON `r1_g01_cycle_entries`
WHEN NOT EXISTS (
  SELECT 1
  FROM `vehicle_ownership_cycles` cycle
  JOIN `vehicle_asset_identities` identity ON identity.vehicle_id=cycle.vehicle_id
  WHERE cycle.id=NEW.ownership_cycle_id
    AND cycle.vehicle_id=NEW.vehicle_id
    AND cycle.cycle_number=NEW.cycle_number
    AND cycle.opened_on=NEW.opened_on
    AND cycle.closed_on IS NULL
    AND cycle.status='فعال'
    AND upper(trim(identity.full_vin))=NEW.full_vin
)
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_IDENTITY_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_identity_immutable`
BEFORE UPDATE OF `vehicle_id`,`cycle_number`,`opened_on` ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_sales_immutable`
BEFORE UPDATE ON `r1_g01_cycle_sales`
BEGIN SELECT RAISE(ABORT,'R1_G01_SALE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_sales_insert_guard`
BEFORE INSERT ON `r1_g01_cycle_sales`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g01_cycle_entries` entry
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=entry.ownership_cycle_id
  JOIN `r1_g05_finance_event_links` link
    ON link.ownership_cycle_id=cycle.id AND link.economic_role='sale_revenue'
  JOIN `finance_obligations_v2` obligation ON obligation.id=link.obligation_id
  JOIN `finance_obligation_parties_v2` party
    ON party.obligation_id=obligation.id AND party.party_role='debtor'
  JOIN `r1_g05_event_envelopes` envelope ON envelope.event_id=link.event_id
  JOIN `r1_g05_event_current_v1` event ON event.event_id=link.event_id
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id
    AND cycle.closed_on IS NULL AND cycle.status='فعال'
    AND link.event_id=NEW.event_id AND link.obligation_id=NEW.obligation_id
    AND party.party_id=NEW.buyer_party_id
    AND obligation.amount_rial=NEW.sale_price_rial
    AND obligation.business_occurred_at=NEW.sold_on
    AND envelope.business_occurred_on=NEW.sold_on
    AND event.event_type='vehicle_sale'
)
BEGIN SELECT RAISE(ABORT,'R1_G01_SALE_SCOPE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycle_sales_no_delete`
BEFORE DELETE ON `r1_g01_cycle_sales`
BEGIN SELECT RAISE(ABORT,'R1_G01_SALE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_cycles_no_delete`
BEFORE DELETE ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_CYCLE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_domain_cycle_insert_guard`
BEFORE INSERT ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (SELECT 1 FROM `domain_records` record
   JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.ownership_cycle_id
   WHERE record.id=NEW.domain_record_id AND record.vehicle_id=cycle.vehicle_id
     AND date(record.occurred_on)>=date(cycle.opened_on)
     AND (cycle.closed_on IS NULL OR date(record.occurred_on)<=date(cycle.closed_on)))
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_CYCLE_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_domain_cycles_immutable`
BEFORE UPDATE ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_domain_cycles_no_delete`
BEFORE DELETE ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_finance_event_link_scope_guard`
BEFORE INSERT ON `r1_g05_finance_event_links`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (
  SELECT 1 FROM `vehicle_ownership_cycles` cycle
  JOIN `domain_record_cycles` event_cycle
    ON event_cycle.ownership_cycle_id=cycle.id AND event_cycle.domain_record_id=NEW.event_id
  JOIN `r1_g05_event_current_v1` event ON event.event_id=NEW.event_id
  JOIN `r1_g05_event_envelopes` envelope ON envelope.event_id=NEW.event_id
  JOIN `finance_obligation_cycles_v2` obligation_cycle
    ON obligation_cycle.ownership_cycle_id=cycle.id AND obligation_cycle.obligation_id=NEW.obligation_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=NEW.obligation_id
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id
    AND ((NEW.economic_role='direct_installed_part_cost'
        AND event.event_type IN ('installed_part','direct_installed_part'))
      OR event.event_type=(CASE NEW.economic_role
        WHEN 'acquisition_cost' THEN 'vehicle_acquisition'
        WHEN 'sale_revenue' THEN 'vehicle_sale' END))
    AND obligation.business_occurred_at=envelope.business_occurred_on
    AND ((NEW.economic_role='acquisition_cost' AND obligation.obligation_type='vehicle_acquisition'
          AND obligation.direction='payable')
      OR (NEW.economic_role='direct_installed_part_cost' AND obligation.obligation_type='direct_installed_part'
          AND obligation.direction='payable')
      OR (NEW.economic_role='sale_revenue' AND obligation.obligation_type='vehicle_sale'
          AND obligation.direction='receivable'))
    AND NOT EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
      LEFT JOIN `r1_g01_bank_fact_cycles` mapped
        ON mapped.bank_fact_id=allocation.bank_fact_id
       AND mapped.ownership_cycle_id=NEW.ownership_cycle_id
      WHERE allocation.obligation_id=NEW.obligation_id AND mapped.bank_fact_id IS NULL)
    AND ((NEW.economic_role='direct_installed_part_cost'
      AND EXISTS (SELECT 1 FROM `r1_g05_attachment_integrity` attachment
        WHERE attachment.attachment_id=NEW.evidence_attachment_id
          AND attachment.source_id=NEW.event_id
          AND attachment.vehicle_id=NEW.vehicle_id
          AND attachment.ownership_cycle_id=NEW.ownership_cycle_id
          AND attachment.authorization_class='financial'
          AND attachment.availability_state='available')
      AND EXISTS (SELECT 1 FROM `inventory_movement_cycles` movement_cycle
        JOIN `inventory_movements` movement ON movement.id=movement_cycle.movement_id
        WHERE movement_cycle.movement_id=NEW.inventory_movement_id
          AND movement_cycle.ownership_cycle_id=NEW.ownership_cycle_id
          AND movement.vehicle_id=NEW.vehicle_id))
      OR (NEW.economic_role IN ('acquisition_cost','sale_revenue')
        AND NEW.evidence_attachment_id IS NULL AND NEW.inventory_movement_id IS NULL))
 )
BEGIN SELECT RAISE(ABORT,'R1_G01_FINANCE_EVENT_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_initial_cycle_insert_guard`
BEFORE INSERT ON `r1_g01_cycle_entries`
WHEN NEW.entry_kind='initial_acquisition' AND (
  NEW.cycle_number<>1
  OR EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` existing WHERE existing.vehicle_id=NEW.vehicle_id)
  OR EXISTS (SELECT 1 FROM `vehicle_ownership_cycles` existing
    WHERE existing.vehicle_id=NEW.vehicle_id AND existing.id<>NEW.ownership_cycle_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G01_INITIAL_CYCLE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_inventory_cycle_insert_guard`
BEFORE INSERT ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND NOT EXISTS (SELECT 1 FROM `inventory_movements` movement
   JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.ownership_cycle_id
   WHERE movement.id=NEW.movement_id AND movement.vehicle_id=cycle.vehicle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_CYCLE_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_inventory_cycles_immutable`
BEFORE UPDATE ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_inventory_cycles_no_delete`
BEFORE DELETE ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_obligation_cycle_insert_guard`
BEFORE INSERT ON `finance_obligation_cycles_v2`
WHEN EXISTS (SELECT 1 FROM `finance_obligation_cycles_v2` existing
  WHERE existing.obligation_id=NEW.obligation_id
    AND existing.ownership_cycle_id<>NEW.ownership_cycle_id
    AND (EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` target
          WHERE target.ownership_cycle_id=NEW.ownership_cycle_id)
      OR EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` prior
          WHERE prior.ownership_cycle_id=existing.ownership_cycle_id)))
BEGIN SELECT RAISE(ABORT,'R1_G01_OBLIGATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_obligation_cycles_immutable`
BEFORE UPDATE ON `finance_obligation_cycles_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_OBLIGATION_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_parent_event_vehicle_immutable`
BEFORE UPDATE OF `vehicle_id`,`occurred_on` ON `domain_records`
WHEN EXISTS (SELECT 1 FROM `domain_record_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.domain_record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_EVENT_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_parent_inventory_vehicle_immutable`
BEFORE UPDATE OF `vehicle_id` ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `inventory_movement_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_INVENTORY_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_parent_task_vehicle_immutable`
BEFORE UPDATE OF `vehicle_id` ON `tasks`
WHEN EXISTS (SELECT 1 FROM `task_cycles` link
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.task_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_post_close_bank_fact_lineage_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN (NEW.reversal_of_bank_fact_id IS NOT NULL OR NEW.supersedes_bank_fact_id IS NOT NULL)
 AND EXISTS (SELECT 1 FROM `r1_g01_bank_fact_cycles` mapped
   JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=mapped.ownership_cycle_id
   WHERE mapped.bank_fact_id IN (NEW.reversal_of_bank_fact_id,NEW.supersedes_bank_fact_id))
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_post_close_obligation_lineage_insert_guard`
BEFORE INSERT ON `finance_obligations_v2`
WHEN (NEW.reversal_of_obligation_id IS NOT NULL OR NEW.supersedes_obligation_id IS NOT NULL)
 AND EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
   JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
   JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
   WHERE link.obligation_id IN (NEW.reversal_of_obligation_id,NEW.supersedes_obligation_id))
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_post_close_obligation_party_guard`
BEFORE INSERT ON `finance_obligation_parties_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g05_finance_event_links` link
  JOIN `r1_g05_closeout_receipts` receipt ON receipt.ownership_cycle_id=link.ownership_cycle_id
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.obligation_id=NEW.obligation_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_reacquisition_insert_guard`
BEFORE INSERT ON `r1_g01_cycle_entries`
WHEN NEW.entry_kind='reacquisition' AND NOT EXISTS (
  SELECT 1
  FROM `r1_g01_cycle_entries` prior_entry
  JOIN `vehicle_ownership_cycles` prior_cycle
    ON prior_cycle.id=prior_entry.ownership_cycle_id
  JOIN `r1_g05_closeout_receipts` receipt
    ON receipt.id=NEW.prior_closeout_id
   AND receipt.ownership_cycle_id=prior_cycle.id
  WHERE prior_entry.ownership_cycle_id=NEW.prior_ownership_cycle_id
    AND prior_entry.vehicle_id=NEW.vehicle_id
    AND prior_entry.full_vin=NEW.full_vin
    AND prior_entry.cycle_number=NEW.cycle_number-1
    AND prior_cycle.vehicle_id=NEW.vehicle_id
    AND prior_cycle.cycle_number=NEW.cycle_number-1
    AND prior_cycle.status='بسته'
    AND prior_cycle.closed_on=receipt.closed_on
    AND date(NEW.opened_on)>date(prior_cycle.closed_on)
    AND NEW.cycle_number=(SELECT COUNT(*)+1 FROM `r1_g01_cycle_entries` existing
      WHERE existing.vehicle_id=NEW.vehicle_id)
    AND NOT EXISTS (SELECT 1 FROM `vehicle_ownership_cycles` active
      WHERE active.vehicle_id=NEW.vehicle_id AND active.id<>NEW.ownership_cycle_id
        AND (active.closed_on IS NULL OR active.status<>'بسته'))
)
BEGIN SELECT RAISE(ABORT,'R1_G01_REACQUISITION_REQUIRES_CLOSED_PRIOR_CYCLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_registered_vehicle_cycle_insert_guard`
BEFORE INSERT ON `vehicle_ownership_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.vehicle_id=NEW.vehicle_id)
 AND NOT EXISTS (SELECT 1 FROM `r1_g01_command_receipts` receipt
   WHERE receipt.state='pending' AND receipt.target_kind='ownership_cycle'
     AND receipt.target_id=NEW.id AND receipt.created_by_subject_id=NEW.created_by_user_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_LEGACY_CYCLE_CREATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_sale_from_finance_link`
AFTER INSERT ON `r1_g05_finance_event_links`
WHEN NEW.economic_role='sale_revenue'
 AND EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN
  INSERT INTO `r1_g01_cycle_sales`
    (`id`,`vehicle_id`,`ownership_cycle_id`,`event_id`,`obligation_id`,`buyer_party_id`,
     `sale_price_rial`,`sold_on`,`created_by_subject_id`)
  SELECT 'r1g01-sale-' || NEW.obligation_id, NEW.vehicle_id, NEW.ownership_cycle_id,
    NEW.event_id, NEW.obligation_id, party.party_id, obligation.amount_rial,
    obligation.business_occurred_at, NEW.created_by_subject_id
  FROM `finance_obligations_v2` obligation
  JOIN `finance_obligation_parties_v2` party
    ON party.obligation_id=obligation.id AND party.party_role='debtor'
  WHERE obligation.id=NEW.obligation_id
    AND obligation.direction='receivable'
    AND obligation.obligation_type='vehicle_sale';
END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_task_cycle_insert_guard`
BEFORE INSERT ON `task_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=NEW.ownership_cycle_id)
 AND (EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
   OR NOT EXISTS (SELECT 1 FROM `tasks` task JOIN `vehicle_ownership_cycles` cycle
     ON cycle.id=NEW.ownership_cycle_id
     WHERE task.id=NEW.task_id AND task.vehicle_id=cycle.vehicle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_CYCLE_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_task_cycles_immutable`
BEFORE UPDATE ON `task_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry
  WHERE entry.ownership_cycle_id IN (OLD.ownership_cycle_id,NEW.ownership_cycle_id))
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_task_cycles_no_delete`
BEFORE DELETE ON `task_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.ownership_cycle_id=OLD.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_TASK_CYCLE_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_vehicle_identity_immutable`
BEFORE UPDATE OF `vehicle_id`,`full_vin` ON `vehicle_asset_identities`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.vehicle_id=OLD.vehicle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_VEHICLE_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g01_vehicle_identity_no_delete`
BEFORE DELETE ON `vehicle_asset_identities`
WHEN EXISTS (SELECT 1 FROM `r1_g01_cycle_entries` entry WHERE entry.vehicle_id=OLD.vehicle_id)
BEGIN SELECT RAISE(ABORT,'R1_G01_VEHICLE_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_allocation_same_cycle_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
  WHERE valuation.purchase_obligation_id=NEW.obligation_id)
 AND NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
  JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=NEW.bank_fact_id
  WHERE valuation.purchase_obligation_id=NEW.obligation_id
    AND bank_cycle.ownership_cycle_id=lot.context_ownership_cycle_id
 )
BEGIN SELECT RAISE(ABORT,'R1_G02_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_audit_immutable` BEFORE UPDATE ON `r1_g02_audit_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 audit is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_audit_no_delete` BEFORE DELETE ON `r1_g02_audit_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 audit cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_effect_apply_stock`
AFTER INSERT ON `r1_g02_inventory_movement_effects`
BEGIN
  UPDATE `inventory_items` SET quantity=quantity+NEW.stock_effect,updated_at=CURRENT_TIMESTAMP
  WHERE id=(SELECT item_id FROM `r1_g02_inventory_lots` WHERE id=NEW.lot_id);
END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_effect_lineage_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lots` lot
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `inventory_movements` movement ON movement.id=NEW.movement_id AND movement.item_id=lot.item_id
  JOIN `inventory_movement_cycles` movement_cycle ON movement_cycle.movement_id=movement.id
  JOIN `domain_records` event ON event.id=NEW.event_id
  JOIN `domain_record_cycles` event_cycle ON event_cycle.domain_record_id=event.id
  WHERE lot.id=NEW.lot_id AND lot.organization_id=NEW.organization_id
    AND lot.context_ownership_cycle_id=NEW.ownership_cycle_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.recorder_subject_id
    AND receipt.created_by_subject_id=NEW.recorder_subject_id
    AND movement.vehicle_id=lot.context_vehicle_id AND movement.quantity=NEW.quantity
    AND movement_cycle.ownership_cycle_id=NEW.ownership_cycle_id
    AND event.vehicle_id=lot.context_vehicle_id AND event_cycle.ownership_cycle_id=NEW.ownership_cycle_id
    AND date(event.occurred_on)=NEW.business_occurred_on
    AND ((NEW.movement_kind='receipt' AND NEW.movement_id=lot.receipt_movement_id
          AND NEW.event_id=lot.receipt_event_id AND movement.movement_type='receipt')
      OR (NEW.movement_kind='install' AND movement.movement_type='install')
      OR (NEW.movement_kind='return' AND movement.movement_type='return_to_stock'))
)
BEGIN SELECT RAISE(ABORT,'R1_G02_MOVEMENT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_effects_immutable` BEFORE UPDATE ON `r1_g02_inventory_movement_effects`
BEGIN SELECT RAISE(ABORT,'R1 G02 movement effect is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_effects_no_delete` BEFORE DELETE ON `r1_g02_inventory_movement_effects`
BEGIN SELECT RAISE(ABORT,'R1 G02 movement effect cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_item_baselines_immutable` BEFORE UPDATE ON `r1_g02_inventory_item_baselines`
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory baseline is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_item_baselines_no_delete` BEFORE DELETE ON `r1_g02_inventory_item_baselines`
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory baseline cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_lot_balance_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN COALESCE((SELECT SUM(effect.stock_effect) FROM `r1_g02_inventory_movement_effects` effect
  WHERE effect.lot_id=NEW.lot_id),0)+NEW.stock_effect<0
BEGIN SELECT RAISE(ABORT,'R1_G02_INSUFFICIENT_LOT_STOCK'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_lot_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_lots`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g05_organization_memberships` membership
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `inventory_movements` movement ON movement.id=NEW.receipt_movement_id
  JOIN `inventory_movement_cycles` movement_cycle ON movement_cycle.movement_id=movement.id
  JOIN `domain_records` event ON event.id=NEW.receipt_event_id
  JOIN `domain_record_cycles` event_cycle ON event_cycle.domain_record_id=event.id
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.context_ownership_cycle_id
  WHERE membership.id=NEW.created_membership_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id
    AND movement.item_id=NEW.item_id AND movement.vehicle_id=NEW.context_vehicle_id
    AND movement.movement_type='receipt' AND movement.quantity=NEW.received_quantity
    AND movement_cycle.ownership_cycle_id=NEW.context_ownership_cycle_id
    AND event.vehicle_id=NEW.context_vehicle_id AND event_cycle.ownership_cycle_id=NEW.context_ownership_cycle_id
    AND cycle.vehicle_id=NEW.context_vehicle_id
)
BEGIN SELECT RAISE(ABORT,'R1_G02_LOT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_lots_immutable` BEFORE UPDATE ON `r1_g02_inventory_lots`
BEGIN SELECT RAISE(ABORT,'R1 G02 lot is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_lots_no_delete` BEFORE DELETE ON `r1_g02_inventory_lots`
BEGIN SELECT RAISE(ABORT,'R1 G02 lot cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_parent_movement_immutable` BEFORE UPDATE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `r1_g02_inventory_movement_effects` WHERE movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory movement is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_parent_movement_no_delete` BEFORE DELETE ON `inventory_movements`
WHEN EXISTS (SELECT 1 FROM `r1_g02_inventory_movement_effects` WHERE movement_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'R1 G02 inventory movement cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_post_close_effect_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_return_parent_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_movement_effects`
WHEN NEW.movement_kind='return' AND NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_movement_effects` original
  WHERE original.movement_id=NEW.parent_movement_id AND original.movement_kind='install'
    AND original.organization_id=NEW.organization_id AND original.lot_id=NEW.lot_id
    AND original.ownership_cycle_id=NEW.ownership_cycle_id
    AND date(NEW.business_occurred_on)>=date(original.business_occurred_on)
    AND NEW.quantity+COALESCE((SELECT SUM(prior.quantity)
      FROM `r1_g02_inventory_movement_effects` prior
      WHERE prior.movement_kind='return' AND prior.parent_movement_id=original.movement_id),0)<=original.quantity
)
BEGIN SELECT RAISE(ABORT,'R1_G02_RETURN_EXCEEDS_OR_PREDATES_INSTALL'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_settlement_insert_guard`
BEFORE INSERT ON `r1_g02_settlement_links`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lot_valuations` valuation
  JOIN `r1_g02_inventory_lots` lot ON lot.id=valuation.lot_id
  JOIN `finance_allocations_v2` allocation ON allocation.id=NEW.allocation_id
  JOIN `finance_bank_facts_v2` bank ON bank.id=NEW.bank_fact_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=bank.id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  WHERE valuation.lot_id=NEW.lot_id AND valuation.organization_id=NEW.organization_id
    AND valuation.purchase_obligation_id=NEW.purchase_obligation_id
    AND allocation.obligation_id=NEW.purchase_obligation_id AND allocation.bank_fact_id=NEW.bank_fact_id
    AND allocation.amount_rial=valuation.purchase_obligation_amount_rial
    AND bank.amount_rial=valuation.purchase_obligation_amount_rial AND bank.direction='outflow'
    AND bank_cycle.ownership_cycle_id=lot.context_ownership_cycle_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.settled_by_subject_id
    AND receipt.created_by_subject_id=NEW.settled_by_subject_id
)
BEGIN SELECT RAISE(ABORT,'R1_G02_SETTLEMENT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_settlements_immutable` BEFORE UPDATE ON `r1_g02_settlement_links`
BEGIN SELECT RAISE(ABORT,'R1 G02 settlement is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_settlements_no_delete` BEFORE DELETE ON `r1_g02_settlement_links`
BEGIN SELECT RAISE(ABORT,'R1 G02 settlement cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_valuation_events_immutable` BEFORE UPDATE ON `r1_g02_lot_valuation_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation event is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_valuation_events_no_delete` BEFORE DELETE ON `r1_g02_lot_valuation_events`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation event cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_valuation_insert_guard`
BEFORE INSERT ON `r1_g02_inventory_lot_valuations`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g02_inventory_lots` lot
  JOIN `r1_g02_lot_valuation_events` valuation_event
    ON valuation_event.event_id=NEW.valuation_event_id AND valuation_event.lot_id=lot.id
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `r1_g05_attachment_integrity` evidence ON evidence.attachment_id=NEW.evidence_attachment_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=NEW.purchase_obligation_id
  JOIN `finance_obligation_parties_v2` party ON party.obligation_id=obligation.id
  JOIN `finance_obligation_cycles_v2` cycle_link ON cycle_link.obligation_id=obligation.id
  WHERE lot.id=NEW.lot_id AND lot.organization_id=NEW.organization_id
    AND valuation_event.organization_id=NEW.organization_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id
    AND evidence.source_id=NEW.valuation_event_id AND evidence.vehicle_id=lot.context_vehicle_id
    AND evidence.ownership_cycle_id=lot.context_ownership_cycle_id
    AND evidence.authorization_class='financial' AND evidence.availability_state='available'
    AND evidence.content_sha256=NEW.evidence_content_sha256
    AND obligation.direction='payable' AND obligation.effect_type='recognition'
    AND obligation.amount_rial=NEW.purchase_obligation_amount_rial
    AND obligation.amount_rial=lot.received_quantity*NEW.unit_cost_rial
    AND party.party_id=NEW.supplier_party_id AND party.party_role='provider'
    AND cycle_link.ownership_cycle_id=lot.context_ownership_cycle_id
    AND cycle_link.attributed_amount_rial=obligation.amount_rial
)
BEGIN SELECT RAISE(ABORT,'R1_G02_VALUATION_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_valuations_immutable` BEFORE UPDATE ON `r1_g02_inventory_lot_valuations`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g02_valuations_no_delete` BEFORE DELETE ON `r1_g02_inventory_lot_valuations`
BEGIN SELECT RAISE(ABORT,'R1 G02 valuation cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_link_insert_guard`
BEFORE INSERT ON `r1_g03_allocation_links`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g03_payer_relationships` relation
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `r1_g03_bank_fact_contexts` valid
    ON valid.relationship_id=relation.id AND valid.fact_kind='valid'
  JOIN `finance_allocations_v2` allocation ON allocation.id=NEW.allocation_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=relation.sale_obligation_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=allocation.bank_fact_id
  WHERE relation.id=NEW.relationship_id
    AND membership.organization_id=relation.organization_id
    AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id AND receipt.state='pending'
    AND valid.bank_fact_id=NEW.bank_fact_id AND NEW.bank_fact_id=allocation.bank_fact_id
    AND relation.sale_obligation_id=NEW.obligation_id AND NEW.obligation_id=allocation.obligation_id
    AND allocation.effect_type='apply' AND allocation.record_state='active'
    AND allocation.amount_rial=obligation.amount_rial
    AND bank_cycle.ownership_cycle_id=relation.ownership_cycle_id
    AND NOT EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` closeout
      WHERE closeout.ownership_cycle_id=relation.ownership_cycle_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_links_immutable`
BEFORE UPDATE ON `r1_g03_allocation_links`
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_links_no_delete`
BEFORE DELETE ON `r1_g03_allocation_links`
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_LINK_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_allocation_same_cycle_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` context
  WHERE context.bank_fact_id=NEW.bank_fact_id AND context.fact_kind='valid')
 AND NOT EXISTS (
  SELECT 1 FROM `r1_g03_bank_fact_contexts` context
  JOIN `r1_g03_payer_relationships` relation ON relation.id=context.relationship_id
  WHERE context.bank_fact_id=NEW.bank_fact_id AND context.fact_kind='valid'
    AND relation.sale_obligation_id=NEW.obligation_id
 )
BEGIN SELECT RAISE(ABORT,'R1_G03_ALLOCATION_CROSS_CYCLE_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_audit_events_immutable`
BEFORE UPDATE ON `r1_g03_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G03_AUDIT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_audit_events_no_delete`
BEFORE DELETE ON `r1_g03_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G03_AUDIT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_bank_context_insert_guard`
BEFORE INSERT ON `r1_g03_bank_fact_contexts`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g03_payer_relationships` relation
  JOIN `r1_g05_organization_memberships` membership ON membership.id=NEW.created_membership_id
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=relation.sale_obligation_id
  JOIN `finance_bank_facts_v2` bank ON bank.id=NEW.bank_fact_id
  JOIN `r1_g01_bank_fact_cycles` bank_cycle ON bank_cycle.bank_fact_id=bank.id
  WHERE relation.id=NEW.relationship_id
    AND membership.organization_id=relation.organization_id
    AND membership.subject_id=NEW.recorded_by_subject_id
    AND receipt.created_by_subject_id=NEW.recorded_by_subject_id AND receipt.state='pending'
    AND bank.financial_account_id=relation.financial_account_id
    AND bank.amount_rial=obligation.amount_rial AND bank.currency='IRR'
    AND bank.source_type='synthetic_pb01' AND bank.record_state='active'
    AND bank_cycle.ownership_cycle_id=relation.ownership_cycle_id
    AND NOT EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` closeout
      WHERE closeout.ownership_cycle_id=relation.ownership_cycle_id)
    AND ((NEW.fact_kind='erroneous_original'
          AND bank.direction='inflow' AND bank.effect_type='posting'
          AND bank.reversal_of_bank_fact_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` prior
            WHERE prior.relationship_id=relation.id))
      OR (NEW.fact_kind='reversal'
          AND bank.direction='outflow' AND bank.effect_type='reversal'
          AND EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` original
            WHERE original.relationship_id=relation.id AND original.fact_kind='erroneous_original'
              AND original.bank_fact_id=bank.reversal_of_bank_fact_id)
          AND NOT EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` valid
            WHERE valid.relationship_id=relation.id AND valid.fact_kind='valid'))
      OR (NEW.fact_kind='valid'
          AND bank.direction='inflow' AND bank.effect_type='posting'
          AND bank.reversal_of_bank_fact_id IS NULL
          AND EXISTS (SELECT 1 FROM `r1_g03_bank_fact_contexts` reversal
            WHERE reversal.relationship_id=relation.id AND reversal.fact_kind='reversal')))
)
BEGIN SELECT RAISE(ABORT,'R1_G03_BANK_FACT_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_bank_contexts_immutable`
BEFORE UPDATE ON `r1_g03_bank_fact_contexts`
BEGIN SELECT RAISE(ABORT,'R1_G03_BANK_CONTEXT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_bank_contexts_no_delete`
BEFORE DELETE ON `r1_g03_bank_fact_contexts`
BEGIN SELECT RAISE(ABORT,'R1_G03_BANK_CONTEXT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_relationship_insert_guard`
BEFORE INSERT ON `r1_g03_payer_relationships`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g05_organization_memberships` membership
  JOIN `r1_g05_command_receipts` receipt ON receipt.id=NEW.command_receipt_id
  JOIN `vehicle_ownership_cycles` cycle ON cycle.id=NEW.ownership_cycle_id
  JOIN `r1_g01_cycle_entries` entry ON entry.ownership_cycle_id=cycle.id
  JOIN `r1_g05_finance_event_links` link ON link.obligation_id=NEW.sale_obligation_id
  JOIN `finance_obligations_v2` obligation ON obligation.id=link.obligation_id
  JOIN `finance_obligation_cycles_v2` cycle_link ON cycle_link.obligation_id=obligation.id
  JOIN `finance_obligation_parties_v2` buyer
    ON buyer.obligation_id=obligation.id AND buyer.party_role='debtor'
  JOIN `domain_record_cycles` event_cycle ON event_cycle.domain_record_id=NEW.event_id
  JOIN `domain_records` event ON event.id=NEW.event_id
  JOIN `contact_entities` payer ON payer.id=NEW.payer_party_id AND payer.active=1
  JOIN `contact_entities` recipient ON recipient.id=NEW.recipient_party_id AND recipient.active=1
  JOIN `finance_account_effective_states_v2` account ON account.id=NEW.financial_account_id
  WHERE membership.id=NEW.created_membership_id
    AND membership.organization_id=NEW.organization_id AND membership.subject_id=NEW.created_by_subject_id
    AND receipt.created_by_subject_id=NEW.created_by_subject_id AND receipt.state='pending'
    AND cycle.vehicle_id=NEW.vehicle_id AND cycle.closed_on IS NULL AND cycle.status='فعال'
    AND entry.vehicle_id=NEW.vehicle_id
    AND event.id=link.event_id AND event.vehicle_id=NEW.vehicle_id
    AND event_cycle.ownership_cycle_id=NEW.ownership_cycle_id
    AND link.vehicle_id=NEW.vehicle_id AND link.ownership_cycle_id=NEW.ownership_cycle_id
    AND link.event_id=NEW.event_id AND link.economic_role='sale_revenue'
    AND obligation.direction='receivable' AND obligation.effect_type='recognition'
    AND obligation.obligation_type='vehicle_sale' AND obligation.recognition_state='confirmed'
    AND obligation.party_resolution_state='linked' AND obligation.cycle_scope_state='linked'
    AND cycle_link.ownership_cycle_id=NEW.ownership_cycle_id
    AND cycle_link.attributed_amount_rial=obligation.amount_rial
    AND buyer.party_id=NEW.buyer_party_id
    AND NOT EXISTS (SELECT 1 FROM `finance_obligation_parties_v2` another_buyer
      WHERE another_buyer.obligation_id=obligation.id AND another_buyer.party_role='debtor'
        AND another_buyer.party_id<>NEW.buyer_party_id)
    AND account.legal_owner_party_id=NEW.recipient_party_id
    AND account.id='account-pb01' AND account.canonical_identity_key='synthetic:pb01'
    AND account.source_type='synthetic_fixture' AND account.source_reference='PB-01'
    AND account.account_kind='bank' AND account.privacy_class='financial'
    AND account.currency='IRR' AND account.effective_state='active'
    AND NOT EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` closeout
      WHERE closeout.ownership_cycle_id=NEW.ownership_cycle_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G03_RELATIONSHIP_LINEAGE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_relationships_immutable`
BEFORE UPDATE ON `r1_g03_payer_relationships`
BEGIN SELECT RAISE(ABORT,'R1_G03_RELATIONSHIP_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g03_relationships_no_delete`
BEFORE DELETE ON `r1_g03_payer_relationships`
BEGIN SELECT RAISE(ABORT,'R1_G03_RELATIONSHIP_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_account_scopes_identity_immutable`
BEFORE UPDATE OF `membership_id`,`financial_account_id`,`permission`,`valid_from`,`granted_by_subject_id`,`reason`
ON `r1_g04_membership_account_scopes`
BEGIN SELECT RAISE(ABORT,'R1_G04_ACCOUNT_SCOPE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_account_scopes_no_delete`
BEFORE DELETE ON `r1_g04_membership_account_scopes`
BEGIN SELECT RAISE(ABORT,'R1_G04_ACCOUNT_SCOPE_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_account_scopes_overlap_insert_guard`
BEFORE INSERT ON `r1_g04_membership_account_scopes`
WHEN EXISTS (
  SELECT 1 FROM `r1_g04_membership_account_scopes` existing
  WHERE existing.membership_id=NEW.membership_id
    AND existing.financial_account_id=NEW.financial_account_id
    AND existing.permission=NEW.permission
    AND min(COALESCE(existing.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.revoked_at,'9999-12-31T23:59:59.999Z'))>NEW.valid_from
    AND min(COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.revoked_at,'9999-12-31T23:59:59.999Z'))>existing.valid_from
)
BEGIN SELECT RAISE(ABORT,'R1_G04_ACCOUNT_SCOPE_OVERLAP'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_allocation_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (
  SELECT 1 FROM `r1_g04_transfer_effects` effect
  WHERE NEW.bank_fact_id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id)
)
BEGIN SELECT RAISE(ABORT,'R1_G04_INTERNAL_TRANSFER_ALLOCATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_audit_immutable`
BEFORE UPDATE ON `r1_g04_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G04_AUDIT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_audit_no_delete`
BEFORE DELETE ON `r1_g04_audit_events`
BEGIN SELECT RAISE(ABORT,'R1_G04_AUDIT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_command_receipts_identity_immutable`
BEFORE UPDATE OF `command_type`,`idempotency_key`,`request_fingerprint`,`created_by_subject_id`,`created_at`
ON `r1_g04_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1_G04_COMMAND_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_command_receipts_no_delete`
BEFORE DELETE ON `r1_g04_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1_G04_COMMAND_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_effect_lineage_insert_guard`
BEFORE INSERT ON `r1_g04_transfer_effects`
BEGIN
  SELECT (CASE WHEN NEW.effect_kind='original' AND EXISTS (
    SELECT 1 FROM `r1_g04_transfer_effects` existing WHERE existing.transfer_id=NEW.transfer_id
  ) THEN RAISE(ABORT,'R1_G04_ORIGINAL_EFFECT_DUPLICATE') END);
  SELECT (CASE WHEN NEW.effect_kind IN ('correction','reversal') AND NOT EXISTS (
    SELECT 1 FROM `r1_g04_transfer_effects` predecessor
    WHERE predecessor.id=NEW.predecessor_effect_id
      AND predecessor.transfer_id=NEW.transfer_id
      AND NEW.revision=predecessor.revision+1
      AND NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
        WHERE successor.predecessor_effect_id=predecessor.id)
  ) THEN RAISE(ABORT,'R1_G04_EFFECT_LINEAGE_INVALID') END);
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM `r1_g04_internal_transfers` transfer
    JOIN `finance_bank_facts_v2` source_fact ON source_fact.id=NEW.source_bank_fact_id
    JOIN `finance_bank_facts_v2` destination_fact ON destination_fact.id=NEW.destination_bank_fact_id
    WHERE transfer.id=NEW.transfer_id
      AND source_fact.amount_rial=NEW.amount_rial
      AND destination_fact.amount_rial=NEW.amount_rial
      AND source_fact.currency=transfer.currency
      AND destination_fact.currency=transfer.currency
      AND source_fact.posting_at=NEW.posting_at
      AND destination_fact.posting_at=NEW.posting_at
      AND source_fact.source_type='r1_g04_internal_transfer'
      AND destination_fact.source_type='r1_g04_internal_transfer'
      AND source_fact.privacy_class=destination_fact.privacy_class
      AND ((NEW.effect_kind IN ('original','correction')
        AND source_fact.financial_account_id=transfer.source_account_id
        AND source_fact.direction='outflow' AND source_fact.effect_type<>'reversal'
        AND destination_fact.financial_account_id=transfer.destination_account_id
        AND destination_fact.direction='inflow' AND destination_fact.effect_type<>'reversal')
      OR (NEW.effect_kind='reversal'
        AND source_fact.financial_account_id=transfer.source_account_id
        AND source_fact.direction='inflow' AND source_fact.effect_type='reversal'
        AND destination_fact.financial_account_id=transfer.destination_account_id
        AND destination_fact.direction='outflow' AND destination_fact.effect_type='reversal'))
  ) THEN RAISE(ABORT,'R1_G04_BANK_FACT_PAIR_INVALID') END);
  SELECT (CASE WHEN NEW.effect_kind='original' AND NOT EXISTS (
    SELECT 1 FROM `finance_internal_transfer_pairs_v2` pair
    WHERE pair.id=NEW.pair_id AND pair.pair_state='confirmed'
      AND pair.outflow_bank_fact_id=NEW.source_bank_fact_id
      AND pair.inflow_bank_fact_id=NEW.destination_bank_fact_id
      AND pair.supersedes_transfer_pair_id IS NULL
      AND pair.reversal_of_transfer_pair_id IS NULL
  ) THEN RAISE(ABORT,'R1_G04_TRANSFER_PAIR_INVALID') END);
  SELECT (CASE WHEN NEW.effect_kind='correction' AND NOT EXISTS (
    SELECT 1
    FROM `r1_g04_transfer_effects` predecessor
    JOIN `finance_internal_transfer_pairs_v2` pair ON pair.id=NEW.pair_id
    JOIN `finance_bank_facts_v2` source_fact ON source_fact.id=NEW.source_bank_fact_id
    JOIN `finance_bank_facts_v2` destination_fact ON destination_fact.id=NEW.destination_bank_fact_id
    WHERE predecessor.id=NEW.predecessor_effect_id
      AND pair.pair_state='confirmed'
      AND pair.outflow_bank_fact_id=NEW.source_bank_fact_id
      AND pair.inflow_bank_fact_id=NEW.destination_bank_fact_id
      AND pair.supersedes_transfer_pair_id=predecessor.pair_id
      AND source_fact.supersedes_bank_fact_id=predecessor.source_bank_fact_id
      AND destination_fact.supersedes_bank_fact_id=predecessor.destination_bank_fact_id
  ) THEN RAISE(ABORT,'R1_G04_CORRECTION_LINEAGE_INVALID') END);
  SELECT (CASE WHEN NEW.effect_kind='reversal' AND NOT EXISTS (
    SELECT 1
    FROM `r1_g04_transfer_effects` predecessor
    JOIN `finance_internal_transfer_pairs_v2` pair ON pair.id=NEW.pair_id
    JOIN `finance_bank_facts_v2` source_fact ON source_fact.id=NEW.source_bank_fact_id
    JOIN `finance_bank_facts_v2` destination_fact ON destination_fact.id=NEW.destination_bank_fact_id
    WHERE predecessor.id=NEW.predecessor_effect_id
      AND pair.pair_state='confirmed'
      AND pair.outflow_bank_fact_id=predecessor.source_bank_fact_id
      AND pair.inflow_bank_fact_id=predecessor.destination_bank_fact_id
      AND pair.reversal_of_transfer_pair_id=predecessor.pair_id
      AND source_fact.reversal_of_bank_fact_id=predecessor.source_bank_fact_id
      AND destination_fact.reversal_of_bank_fact_id=predecessor.destination_bank_fact_id
  ) THEN RAISE(ABORT,'R1_G04_REVERSAL_LINEAGE_INVALID') END);
END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_effects_immutable`
BEFORE UPDATE ON `r1_g04_transfer_effects`
BEGIN SELECT RAISE(ABORT,'R1_G04_EFFECT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_effects_no_delete`
BEFORE DELETE ON `r1_g04_transfer_effects`
BEGIN SELECT RAISE(ABORT,'R1_G04_EFFECT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_organization_accounts_identity_immutable`
BEFORE UPDATE OF `organization_id`,`financial_account_id`,`valid_from`,`created_by_subject_id`,`reason`
ON `r1_g04_organization_accounts`
BEGIN SELECT RAISE(ABORT,'R1_G04_ORGANIZATION_ACCOUNT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_organization_accounts_no_delete`
BEFORE DELETE ON `r1_g04_organization_accounts`
BEGIN SELECT RAISE(ABORT,'R1_G04_ORGANIZATION_ACCOUNT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_reconciliation_insert_guard`
BEFORE INSERT ON `r1_g04_reconciliations`
BEGIN
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1
    FROM `r1_g04_transfer_effects` effect
    JOIN `finance_internal_transfer_pairs_v2` pair ON pair.id=effect.pair_id
    JOIN `finance_bank_fact_effective_states_v2` source_fact ON source_fact.id=effect.source_bank_fact_id
    JOIN `finance_bank_fact_effective_states_v2` destination_fact ON destination_fact.id=effect.destination_bank_fact_id
    WHERE effect.id=NEW.effect_id AND effect.transfer_id=NEW.transfer_id
      AND effect.effect_kind IN ('original','correction')
      AND pair.pair_state='confirmed'
      AND source_fact.effective_state='active'
      AND destination_fact.effective_state='active'
      AND source_fact.amount_rial=destination_fact.amount_rial
      AND NOT EXISTS (SELECT 1 FROM `r1_g04_transfer_effects` successor
        WHERE successor.predecessor_effect_id=effect.id)
      AND NOT EXISTS (SELECT 1 FROM `finance_allocations_v2` allocation
        WHERE allocation.bank_fact_id IN (effect.source_bank_fact_id,effect.destination_bank_fact_id))
  ) THEN RAISE(ABORT,'R1_G04_RECONCILIATION_INTEGRITY_FAILURE') END);
END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_reconciliations_immutable`
BEFORE UPDATE ON `r1_g04_reconciliations`
BEGIN SELECT RAISE(ABORT,'R1_G04_RECONCILIATION_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_reconciliations_no_delete`
BEFORE DELETE ON `r1_g04_reconciliations`
BEGIN SELECT RAISE(ABORT,'R1_G04_RECONCILIATION_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_transfers_immutable`
BEFORE UPDATE ON `r1_g04_internal_transfers`
BEGIN SELECT RAISE(ABORT,'R1_G04_TRANSFER_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g04_transfers_no_delete`
BEFORE DELETE ON `r1_g04_internal_transfers`
BEGIN SELECT RAISE(ABORT,'R1_G04_TRANSFER_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_integrity_immutable`
BEFORE UPDATE ON `r1_g05_attachment_integrity`
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment integrity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_integrity_no_delete`
BEFORE DELETE ON `r1_g05_attachment_integrity`
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment integrity cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_intents_no_delete`
BEFORE DELETE ON `r1_g05_attachment_intents`
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment intent cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_attachment_intents_transition_guard`
BEFORE UPDATE ON `r1_g05_attachment_intents`
WHEN NOT (OLD.state='pending_r2' AND NEW.state='available'
  AND OLD.attachment_id=NEW.attachment_id
  AND OLD.command_receipt_id=NEW.command_receipt_id
  AND OLD.stable_source_key=NEW.stable_source_key
  AND OLD.expected_content_sha256=NEW.expected_content_sha256
  AND OLD.expected_size_bytes=NEW.expected_size_bytes
  AND OLD.object_key=NEW.object_key
  AND OLD.file_name=NEW.file_name
  AND OLD.content_type=NEW.content_type
  AND OLD.source_kind=NEW.source_kind
  AND OLD.source_id=NEW.source_id
  AND OLD.vehicle_id=NEW.vehicle_id
  AND OLD.ownership_cycle_id=NEW.ownership_cycle_id
  AND OLD.authorization_class=NEW.authorization_class
  AND OLD.created_by_subject_id=NEW.created_by_subject_id)
BEGIN SELECT RAISE(ABORT,'R1 G05 attachment intent transition invalid'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_current_state_insert_guard`
BEFORE INSERT ON `r1_g05_closeout_receipts`
WHEN NOT EXISTS (
  SELECT 1 FROM `r1_g05_cycle_financial_spine_v1` spine
  WHERE spine.ownership_cycle_id=NEW.ownership_cycle_id
    AND spine.completeness_state='COMPLETE'
    AND spine.unresolved_material_count=0
    AND spine.evidence_gap_count=0
    AND spine.inventory_effect_gap_count=0
    AND spine.untraced_finance_count=0
    AND spine.bank_fact_residual_rial=0
    AND spine.party_balance_residual_rial=0
    AND spine.pending_attachment_count=0
    AND spine.effective_sale_revenue_rial=NEW.effective_sale_revenue_rial
    AND spine.acquisition_cost_rial=NEW.acquisition_cost_rial
    AND spine.direct_cost_rial=NEW.direct_cost_rial
    AND spine.vehicle_profit_rial=NEW.vehicle_profit_rial
    AND spine.party_balance_residual_rial=NEW.party_balance_residual_rial
    AND spine.inventory_effect_count=NEW.inventory_effect_count
)
BEGIN SELECT RAISE(ABORT,'R1_G05_CLOSEOUT_BLOCKED_CURRENT_STATE'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_cycle_insert_guard`
BEFORE INSERT ON `r1_g05_closeout_receipts`
WHEN NOT EXISTS (
  SELECT 1 FROM `vehicle_ownership_cycles` cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.closed_on IS NULL
    AND date(NEW.closed_on)>=date(cycle.opened_on)
)
BEGIN SELECT RAISE(ABORT,'R1_G05_CLOSEOUT_CYCLE_STATE_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_receipts_immutable`
BEFORE UPDATE ON `r1_g05_closeout_receipts`
BEGIN SELECT RAISE(ABORT,'R1 G05 closeout receipt is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_closeout_receipts_no_delete`
BEFORE DELETE ON `r1_g05_closeout_receipts`
BEGIN SELECT RAISE(ABORT,'R1 G05 closeout receipt cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_command_receipts_no_delete`
BEFORE DELETE ON `r1_g05_command_receipts`
BEGIN SELECT RAISE(ABORT,'R1 G05 command receipt cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_command_receipts_transition_guard`
BEFORE UPDATE ON `r1_g05_command_receipts`
WHEN NOT (OLD.state='pending' AND NEW.state='completed'
  AND OLD.id=NEW.id AND OLD.command_type=NEW.command_type
  AND OLD.idempotency_key=NEW.idempotency_key
  AND OLD.request_fingerprint=NEW.request_fingerprint
  AND OLD.created_by_subject_id=NEW.created_by_subject_id)
BEGIN SELECT RAISE(ABORT,'R1 G05 command receipt transition invalid'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_business_date_immutable`
BEFORE UPDATE OF `occurred_on` ON `domain_records`
WHEN NEW.occurred_on<>OLD.occurred_on AND EXISTS (
  SELECT 1 FROM `r1_g05_event_envelopes` envelope WHERE envelope.event_id=OLD.id
)
BEGIN SELECT RAISE(ABORT,'R1 G05 Event business date is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_envelope_insert_guard`
BEFORE INSERT ON `r1_g05_event_envelopes`
WHEN NOT EXISTS (
  SELECT 1 FROM `domain_records` record
  WHERE record.id=NEW.event_id
    AND record.domain_type='r1_g05_closeout_event'
    AND record.occurred_on=NEW.business_occurred_on
)
BEGIN SELECT RAISE(ABORT,'R1 G05 event envelope must match canonical Event business date'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_envelopes_immutable`
BEFORE UPDATE ON `r1_g05_event_envelopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 event envelope is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_envelopes_no_delete`
BEFORE DELETE ON `r1_g05_event_envelopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 event envelope cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_revisions_immutable`
BEFORE UPDATE ON `r1_g05_event_revisions`
BEGIN SELECT RAISE(ABORT,'R1 G05 event revision is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_revisions_no_delete`
BEFORE DELETE ON `r1_g05_event_revisions`
BEGIN SELECT RAISE(ABORT,'R1 G05 event revision cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_task_links_immutable`
BEFORE UPDATE ON `r1_g05_event_task_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 event task link is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_event_task_links_no_delete`
BEFORE DELETE ON `r1_g05_event_task_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 event task link cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_finance_event_links_immutable`
BEFORE UPDATE ON `r1_g05_finance_event_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 finance event link is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_finance_event_links_no_delete`
BEFORE DELETE ON `r1_g05_finance_event_links`
BEGIN SELECT RAISE(ABORT,'R1 G05 finance event link cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_finance_source_identity_insert_guard`
BEFORE INSERT ON `r1_g05_finance_event_links`
WHEN NEW.economic_source_identity<>(CASE NEW.economic_role
  WHEN 'direct_installed_part_cost' THEN
    'r1-g05:inventory-movement:' || NEW.inventory_movement_id || ':direct_installed_part_cost'
  ELSE
    'r1-g05:ownership-cycle:' || NEW.ownership_cycle_id || ':' || NEW.economic_role
END)
BEGIN SELECT RAISE(ABORT,'R1_G05_ECONOMIC_SOURCE_IDENTITY_INVALID'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_initial_revision_envelope_guard`
BEFORE INSERT ON `r1_g05_event_revisions`
WHEN NEW.revision=1 AND NOT EXISTS (
  SELECT 1 FROM `r1_g05_event_envelopes` envelope
  WHERE envelope.event_id=NEW.event_id
    AND envelope.recorder_subject_id=NEW.created_by_subject_id
)
BEGIN SELECT RAISE(ABORT,'R1 G05 initial revision requires its immutable recorder envelope'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_memberships_identity_immutable`
BEFORE UPDATE OF `organization_id`,`subject_id`,`valid_from`,`valid_to`,`assigned_by_subject_id`,`reason`
ON `r1_g05_organization_memberships`
BEGIN SELECT RAISE(ABORT,'R1 G05 membership identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_memberships_no_delete`
BEFORE DELETE ON `r1_g05_organization_memberships`
BEGIN SELECT RAISE(ABORT,'R1 G05 membership history cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_memberships_overlap_insert_guard`
BEFORE INSERT ON `r1_g05_organization_memberships`
WHEN EXISTS (
  SELECT 1 FROM `r1_g05_organization_memberships` existing
  WHERE existing.subject_id=NEW.subject_id
    AND existing.organization_id=NEW.organization_id
    AND min(COALESCE(existing.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.disabled_at,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.revoked_at,'9999-12-31T23:59:59.999Z'))>NEW.valid_from
    AND min(COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.disabled_at,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.revoked_at,'9999-12-31T23:59:59.999Z'))>existing.valid_from
)
BEGIN SELECT RAISE(ABORT,'R1 G05 subject may have only one effective membership'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_object_scopes_identity_immutable`
BEFORE UPDATE OF `membership_id`,`scope_kind`,`object_id`,`valid_from`,`valid_to`,`granted_by_subject_id`,`reason`
ON `r1_g05_membership_object_scopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 object scope identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_object_scopes_no_delete`
BEFORE DELETE ON `r1_g05_membership_object_scopes`
BEGIN SELECT RAISE(ABORT,'R1 G05 object scope history cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_allocation_insert_guard`
BEFORE INSERT ON `finance_allocations_v2`
WHEN EXISTS (
  SELECT 1 FROM `r1_g05_finance_event_links` link
  JOIN `r1_g05_closeout_receipts` receipt
    ON receipt.ownership_cycle_id=link.ownership_cycle_id
  WHERE link.obligation_id=NEW.obligation_id
)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_attachment_intent_insert_guard`
BEFORE INSERT ON `r1_g05_attachment_intents`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_domain_cycle_insert_guard`
BEFORE INSERT ON `domain_record_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_event_revision_insert_guard`
BEFORE INSERT ON `r1_g05_event_revisions`
WHEN NEW.revision>1 AND EXISTS (
  SELECT 1 FROM `domain_record_cycles` event_cycle
  JOIN `r1_g05_closeout_receipts` receipt
    ON receipt.ownership_cycle_id=event_cycle.ownership_cycle_id
  WHERE event_cycle.domain_record_id=NEW.event_id
)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_finance_link_insert_guard`
BEFORE INSERT ON `r1_g05_finance_event_links`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_inventory_cycle_insert_guard`
BEFORE INSERT ON `inventory_movement_cycles`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_post_close_obligation_cycle_insert_guard`
BEFORE INSERT ON `finance_obligation_cycles_v2`
WHEN EXISTS (SELECT 1 FROM `r1_g05_closeout_receipts` receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'R1_G05_POST_CLOSE_MUTATION_FORBIDDEN'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_projection_identity_immutable`
BEFORE UPDATE OF `event_id`,`projection_kind` ON `r1_g05_event_projection_heads`
BEGIN SELECT RAISE(ABORT,'R1 G05 projection identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_projection_no_delete`
BEFORE DELETE ON `r1_g05_event_projection_heads`
BEGIN SELECT RAISE(ABORT,'R1 G05 projection cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_projection_revision_guard`
BEFORE UPDATE OF `source_revision` ON `r1_g05_event_projection_heads`
WHEN NEW.source_revision<>OLD.source_revision+1
BEGIN SELECT RAISE(ABORT,'R1 G05 projection revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_role_assignments_identity_immutable`
BEFORE UPDATE OF `membership_id`,`role_id`,`valid_from`,`valid_to`,`assigned_by_subject_id`,`reason`
ON `r1_g05_membership_role_assignments`
BEGIN SELECT RAISE(ABORT,'R1 G05 role assignment identity is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_role_assignments_no_delete`
BEFORE DELETE ON `r1_g05_membership_role_assignments`
BEGIN SELECT RAISE(ABORT,'R1 G05 role assignment history cannot be deleted'); END;

CREATE TRIGGER IF NOT EXISTS `r1_g05_role_assignments_overlap_insert_guard`
BEFORE INSERT ON `r1_g05_membership_role_assignments`
WHEN EXISTS (
  SELECT 1 FROM `r1_g05_membership_role_assignments` existing
  WHERE existing.membership_id=NEW.membership_id
    AND min(COALESCE(existing.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(existing.revoked_at,'9999-12-31T23:59:59.999Z'))>NEW.valid_from
    AND min(COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z'),
            COALESCE(NEW.revoked_at,'9999-12-31T23:59:59.999Z'))>existing.valid_from
)
BEGIN SELECT RAISE(ABORT,'R1 G05 membership may have only one effective role'); END;

CREATE TRIGGER IF NOT EXISTS `supplier_invoices_active_cycle_insert_link`
AFTER INSERT ON `supplier_invoices`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO supplier_invoice_cycles (invoice_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.invoice_date)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.invoice_date)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.invoice_date)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.invoice_date)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_asset_identity_vin_insert_guard`
BEFORE INSERT ON `vehicle_asset_identities`
WHEN NEW.full_vin IS NOT NULL AND (
  length(trim(NEW.full_vin))<>17 OR
  instr(trim(NEW.full_vin),' ')>0 OR
  upper(trim(NEW.full_vin)) GLOB '*[IOQ]*'
)
BEGIN
  SELECT RAISE(ABORT,'invalid full VIN');
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_asset_identity_vin_update_guard`
BEFORE UPDATE OF full_vin ON `vehicle_asset_identities`
WHEN NEW.full_vin IS NOT NULL AND (
  length(trim(NEW.full_vin))<>17 OR
  instr(trim(NEW.full_vin),' ')>0 OR
  upper(trim(NEW.full_vin)) GLOB '*[IOQ]*'
)
BEGIN
  SELECT RAISE(ABORT,'invalid full VIN');
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_deals_active_cycle_insert_link`
AFTER INSERT ON `vehicle_deals`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO vehicle_deal_cycles (deal_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.deal_date)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.deal_date)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.deal_date)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.deal_date)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_expenses_active_cycle_insert_link`
AFTER INSERT ON `vehicle_expenses`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO vehicle_expense_cycles (expense_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id AND NEW.expense_date IS NOT NULL
    AND date(NEW.expense_date)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.expense_date)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.expense_date)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.expense_date)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_plate_assignment_overlap_insert_guard`
BEFORE INSERT ON `vehicle_plate_assignments`
WHEN EXISTS (
  SELECT 1 FROM vehicle_plate_assignments p
  WHERE p.normalized_plate=NEW.normalized_plate
    AND p.id<>NEW.id
    AND p.vehicle_id<>NEW.vehicle_id
    AND COALESCE(p.valid_to,'9999-12-31T23:59:59.999Z')>NEW.valid_from
    AND COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z')>p.valid_from
)
BEGIN
  SELECT RAISE(ABORT,'overlapping plate assignment');
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_plate_assignment_overlap_update_guard`
BEFORE UPDATE OF normalized_plate,valid_from,valid_to,vehicle_id ON `vehicle_plate_assignments`
WHEN EXISTS (
  SELECT 1 FROM vehicle_plate_assignments p
  WHERE p.normalized_plate=NEW.normalized_plate
    AND p.id<>NEW.id
    AND p.vehicle_id<>NEW.vehicle_id
    AND COALESCE(p.valid_to,'9999-12-31T23:59:59.999Z')>NEW.valid_from
    AND COALESCE(NEW.valid_to,'9999-12-31T23:59:59.999Z')>p.valid_from
)
BEGIN
  SELECT RAISE(ABORT,'overlapping plate assignment');
END;
