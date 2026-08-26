-- Issue #99 / Wave 1A: canonical Finance Core V2 persistence foundation.
-- Additive and retry-safe. No legacy finance row is backfilled, reclassified,
-- updated, or deleted by this migration.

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

CREATE UNIQUE INDEX IF NOT EXISTS `finance_accounts_v2_supersedes_unique`
ON `finance_accounts_v2` (`supersedes_account_id`)
WHERE `supersedes_account_id` IS NOT NULL;
CREATE INDEX IF NOT EXISTS `finance_accounts_v2_canonical_identity_idx`
ON `finance_accounts_v2` (`canonical_identity_key`);
CREATE INDEX IF NOT EXISTS `finance_accounts_v2_identifier_fingerprint_idx`
ON `finance_accounts_v2` (`identifier_fingerprint`)
WHERE `identifier_fingerprint` IS NOT NULL;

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

CREATE UNIQUE INDEX IF NOT EXISTS `finance_obligations_v2_reversal_unique`
ON `finance_obligations_v2` (`reversal_of_obligation_id`)
WHERE `reversal_of_obligation_id` IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS `finance_obligations_v2_supersedes_unique`
ON `finance_obligations_v2` (`supersedes_obligation_id`)
WHERE `supersedes_obligation_id` IS NOT NULL;
CREATE INDEX IF NOT EXISTS `finance_obligations_v2_state_due_idx`
ON `finance_obligations_v2` (`recognition_state`,`due_at`,`direction`);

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

CREATE UNIQUE INDEX IF NOT EXISTS `finance_obligation_parties_v2_current_account_unique`
ON `finance_obligation_parties_v2` (`obligation_id`)
WHERE `party_role`='current_account_party';
CREATE INDEX IF NOT EXISTS `finance_obligation_parties_v2_party_idx`
ON `finance_obligation_parties_v2` (`party_id`,`party_role`,`obligation_id`);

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

CREATE INDEX IF NOT EXISTS `finance_obligation_cycles_v2_cycle_idx`
ON `finance_obligation_cycles_v2` (`ownership_cycle_id`,`obligation_id`);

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

CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_source_row_idx`
ON `finance_bank_facts_v2` (`financial_account_id`,`source_artifact_hash`,`source_row_key`)
WHERE `source_artifact_hash` IS NOT NULL AND `source_row_key` IS NOT NULL;
CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_source_identity_idx`
ON `finance_bank_facts_v2` (`source_identity_key`);
CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_source_fingerprint_idx`
ON `finance_bank_facts_v2` (`source_fingerprint`);
CREATE UNIQUE INDEX IF NOT EXISTS `finance_bank_facts_v2_reversal_unique`
ON `finance_bank_facts_v2` (`reversal_of_bank_fact_id`)
WHERE `reversal_of_bank_fact_id` IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS `finance_bank_facts_v2_supersedes_unique`
ON `finance_bank_facts_v2` (`supersedes_bank_fact_id`)
WHERE `supersedes_bank_fact_id` IS NOT NULL;
CREATE INDEX IF NOT EXISTS `finance_bank_facts_v2_account_posting_idx`
ON `finance_bank_facts_v2` (`financial_account_id`,`posting_at`,`direction`);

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

CREATE INDEX IF NOT EXISTS `finance_bank_fact_evidence_v2_fact_idx`
ON `finance_bank_fact_evidence_v2` (`bank_fact_id`,`sensitivity`);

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

CREATE UNIQUE INDEX IF NOT EXISTS `finance_allocations_v2_reversal_unique`
ON `finance_allocations_v2` (`reversal_of_allocation_id`)
WHERE `reversal_of_allocation_id` IS NOT NULL;
CREATE INDEX IF NOT EXISTS `finance_allocations_v2_bank_idx`
ON `finance_allocations_v2` (`bank_fact_id`,`record_state`,`effect_type`);
CREATE INDEX IF NOT EXISTS `finance_allocations_v2_obligation_idx`
ON `finance_allocations_v2` (`obligation_id`,`record_state`,`effect_type`);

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

CREATE UNIQUE INDEX IF NOT EXISTS `finance_open_commitments_v2_supersedes_unique`
ON `finance_open_commitments_v2` (`supersedes_commitment_id`)
WHERE `supersedes_commitment_id` IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS `finance_open_commitments_v2_reversal_unique`
ON `finance_open_commitments_v2` (`reversal_of_commitment_id`)
WHERE `reversal_of_commitment_id` IS NOT NULL;
CREATE INDEX IF NOT EXISTS `finance_open_commitments_v2_followup_idx`
ON `finance_open_commitments_v2` (`status`,`follow_up_due_at`,`amount_state`);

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

CREATE INDEX IF NOT EXISTS `finance_commitment_cycles_v2_cycle_idx`
ON `finance_commitment_cycles_v2` (`ownership_cycle_id`,`commitment_id`);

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

CREATE UNIQUE INDEX IF NOT EXISTS `finance_internal_transfer_pairs_v2_root_facts_unique`
ON `finance_internal_transfer_pairs_v2` (`outflow_bank_fact_id`,`inflow_bank_fact_id`)
WHERE `supersedes_transfer_pair_id` IS NULL AND `reversal_of_transfer_pair_id` IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS `finance_internal_transfer_pairs_v2_supersedes_unique`
ON `finance_internal_transfer_pairs_v2` (`supersedes_transfer_pair_id`)
WHERE `supersedes_transfer_pair_id` IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS `finance_internal_transfer_pairs_v2_reversal_unique`
ON `finance_internal_transfer_pairs_v2` (`reversal_of_transfer_pair_id`)
WHERE `reversal_of_transfer_pair_id` IS NOT NULL;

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

CREATE INDEX IF NOT EXISTS `finance_audit_events_v2_target_idx`
ON `finance_audit_events_v2` (`target_kind`,`target_id`,`created_at`);

-- A canonical account identity may have historical versions, but exactly one
-- current endpoint. Fingerprints remain deterministic dedupe evidence without
-- preventing a compatible successor from retaining the same stable identity.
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

-- Privacy is a storage boundary, not a presentation hint. A fact inherits the
-- account boundary and an allocation may only connect records in that same
-- boundary. This prevents private amounts from changing general residuals.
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

CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_privacy_update_guard`
BEFORE UPDATE OF `privacy_class` ON `finance_accounts_v2`
WHEN EXISTS (
  SELECT 1 FROM finance_bank_facts_v2
  WHERE financial_account_id=OLD.id AND privacy_class<>NEW.privacy_class
)
BEGIN SELECT RAISE(ABORT,'financial account privacy conflicts with bank facts'); END;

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

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_privacy_update_guard`
BEFORE UPDATE OF `sensitivity` ON `finance_obligations_v2`
WHEN EXISTS (
  SELECT 1
  FROM finance_allocations_v2 a
  JOIN finance_bank_facts_v2 b ON b.id=a.bank_fact_id
  WHERE a.obligation_id=OLD.id AND b.privacy_class<>NEW.sensitivity
)
BEGIN SELECT RAISE(ABORT,'obligation privacy conflicts with allocations'); END;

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

-- Canonical identity and economic fields are append-only. Corrections create a
-- positive reversal or superseding row; in-place updates are limited to state,
-- revision, and explicitly operational metadata.
CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_identity_immutable`
BEFORE UPDATE OF `account_kind`,`legal_owner_party_id`,`canonical_identity_key`,`identifier_fingerprint`,`privacy_class`,
  `currency`,`idempotency_receipt_id`,`source_type`,`source_reference`,`source_hash`,`supersedes_account_id`
ON `finance_accounts_v2`
BEGIN SELECT RAISE(ABORT,'financial account identity requires supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_economic_fields_immutable`
BEFORE UPDATE OF `record_kind`,`direction`,`effect_type`,`obligation_type`,`amount_rial`,`currency`,
  `business_occurred_at`,`sensitivity`,`idempotency_receipt_id`,`source_type`,`source_reference`,
  `source_hash`,`reversal_of_obligation_id`,`supersedes_obligation_id`
ON `finance_obligations_v2`
BEGIN SELECT RAISE(ABORT,'finance obligation economic fields require reversal or supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_private_detail_parent_update_guard`
BEFORE UPDATE OF `sensitivity` ON `finance_obligations_v2`
WHEN NEW.sensitivity<>'manager_private' AND EXISTS (
  SELECT 1 FROM finance_obligation_private_details_v2 d WHERE d.obligation_id=OLD.id
)
BEGIN SELECT RAISE(ABORT,'manager-private obligation has private finance detail'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_movement_immutable`
BEFORE UPDATE OF `financial_account_id`,`direction`,`effect_type`,`amount_rial`,`currency`,`posting_at`,
  `source_type`,`source_reference`,`source_artifact_hash`,`source_row_key`,`source_row_hash`,
  `source_identity_key`,`source_fingerprint`,`parser_name`,`parser_version`,`privacy_class`,`idempotency_receipt_id`,
  `reversal_of_bank_fact_id`,`supersedes_bank_fact_id`
ON `finance_bank_facts_v2`
BEGIN SELECT RAISE(ABORT,'bank movement truth requires reversal or supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_economic_fields_immutable`
BEFORE UPDATE OF `bank_fact_id`,`obligation_id`,`effect_type`,`amount_rial`,`currency`,`record_state`,
  `reversal_of_allocation_id`,`reason`,`idempotency_receipt_id`
ON `finance_allocations_v2`
BEGIN SELECT RAISE(ABORT,'allocation correction requires reversal'); END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_economic_fields_immutable`
BEFORE UPDATE OF `commitment_type`,`amount_state`,`amount_rial`,`currency`,`party_id`,
  `party_resolution_state`,`cycle_scope_state`,`business_occurred_at`,`sensitivity`,
  `idempotency_receipt_id`,`source_type`,`source_reference`,`source_hash`,
  `supersedes_commitment_id`,`reversal_of_commitment_id`
ON `finance_open_commitments_v2`
BEGIN SELECT RAISE(ABORT,'open commitment economic fields require reversal or supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_parties_v2_immutable`
BEFORE UPDATE ON `finance_obligation_parties_v2`
BEGIN SELECT RAISE(ABORT,'obligation party correction requires obligation supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_cycles_v2_immutable`
BEFORE UPDATE ON `finance_obligation_cycles_v2`
BEGIN SELECT RAISE(ABORT,'obligation cycle correction requires obligation supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_fact_evidence_v2_immutable`
BEFORE UPDATE ON `finance_bank_fact_evidence_v2`
BEGIN SELECT RAISE(ABORT,'bank evidence is append-only'); END;

CREATE TRIGGER IF NOT EXISTS `finance_commitment_cycles_v2_immutable`
BEFORE UPDATE ON `finance_commitment_cycles_v2`
BEGIN SELECT RAISE(ABORT,'commitment cycle correction requires commitment supersede'); END;

CREATE TRIGGER IF NOT EXISTS `finance_audit_events_v2_immutable`
BEFORE UPDATE ON `finance_audit_events_v2`
BEGIN SELECT RAISE(ABORT,'finance audit event is append-only'); END;

-- Mutable labels may mirror derived truth, but they cannot create it. Terminal
-- obligation labels require allocation or lineage evidence already present.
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

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_terminal_state_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN NEW.record_state='superseded'
BEGIN SELECT RAISE(ABORT,'superseded bank fact state requires canonical successor'); END;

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

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_terminal_state_update_guard`
BEFORE UPDATE OF `record_state` ON `finance_bank_facts_v2`
WHEN NEW.record_state='superseded' AND OLD.record_state<>'superseded'
  AND NOT EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 successor
    WHERE successor.supersedes_bank_fact_id=OLD.id
  )
BEGIN SELECT RAISE(ABORT,'superseded bank fact state requires canonical successor'); END;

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

-- Prevent allocation overflow while preserving non-negative money. Reversals are
-- separate positive rows and never encode a negative amount.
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

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_facts_immutable`
BEFORE UPDATE OF `outflow_bank_fact_id`,`inflow_bank_fact_id`,`fee_obligation_id`,
  `supersedes_transfer_pair_id`,`reversal_of_transfer_pair_id`,`idempotency_receipt_id`
ON `finance_internal_transfer_pairs_v2`
BEGIN SELECT RAISE(ABORT,'internal transfer facts require superseding pair'); END;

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

-- Optimistic revisions must advance exactly once per update. The caller still
-- supplies expectedRevision in its WHERE clause; these guards prevent silent
-- revision skips in persistence.
CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_revision_guard`
BEFORE UPDATE ON `finance_accounts_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'finance account revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_revision_guard`
BEFORE UPDATE ON `finance_obligations_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'finance obligation revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_revision_guard`
BEFORE UPDATE ON `finance_bank_facts_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'bank fact revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_revision_guard`
BEFORE UPDATE ON `finance_allocations_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'finance allocation revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_revision_guard`
BEFORE UPDATE ON `finance_open_commitments_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'open commitment revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_revision_guard`
BEFORE UPDATE ON `finance_internal_transfer_pairs_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'internal transfer revision must increment by one'); END;

CREATE TRIGGER IF NOT EXISTS `finance_obligation_private_details_v2_revision_guard`
BEFORE UPDATE ON `finance_obligation_private_details_v2`
WHEN NEW.revision<>OLD.revision+1
BEGIN SELECT RAISE(ABORT,'private finance revision must increment by one'); END;

-- Canonical financial facts are never hard-deleted. Corrections use positive
-- reversal/supersede records plus an audit event.
CREATE TRIGGER IF NOT EXISTS `finance_accounts_v2_no_delete`
BEFORE DELETE ON `finance_accounts_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance account'); END;
CREATE TRIGGER IF NOT EXISTS `finance_obligations_v2_no_delete`
BEFORE DELETE ON `finance_obligations_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance obligation'); END;
CREATE TRIGGER IF NOT EXISTS `finance_obligation_parties_v2_no_delete`
BEFORE DELETE ON `finance_obligation_parties_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance obligation party'); END;
CREATE TRIGGER IF NOT EXISTS `finance_obligation_cycles_v2_no_delete`
BEFORE DELETE ON `finance_obligation_cycles_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance obligation cycle'); END;
CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_no_delete`
BEFORE DELETE ON `finance_bank_facts_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank fact'); END;
CREATE TRIGGER IF NOT EXISTS `finance_bank_fact_evidence_v2_no_delete`
BEFORE DELETE ON `finance_bank_fact_evidence_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank evidence'); END;
CREATE TRIGGER IF NOT EXISTS `finance_obligation_private_details_v2_no_delete`
BEFORE DELETE ON `finance_obligation_private_details_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for private finance detail'); END;
CREATE TRIGGER IF NOT EXISTS `finance_allocations_v2_no_delete`
BEFORE DELETE ON `finance_allocations_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance allocation'); END;
CREATE TRIGGER IF NOT EXISTS `finance_open_commitments_v2_no_delete`
BEFORE DELETE ON `finance_open_commitments_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for open commitment'); END;
CREATE TRIGGER IF NOT EXISTS `finance_commitment_cycles_v2_no_delete`
BEFORE DELETE ON `finance_commitment_cycles_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for commitment cycle'); END;
CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_no_delete`
BEFORE DELETE ON `finance_internal_transfer_pairs_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for internal transfer'); END;
CREATE TRIGGER IF NOT EXISTS `finance_idempotency_receipts_v2_no_delete`
BEFORE DELETE ON `finance_idempotency_receipts_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance idempotency receipt'); END;
CREATE TRIGGER IF NOT EXISTS `finance_audit_events_v2_no_delete`
BEFORE DELETE ON `finance_audit_events_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for finance audit event'); END;

-- Effective states are derived from immutable money and explicit lineage. The
-- mutable labels remain workflow metadata and cannot erase economic truth.
CREATE VIEW IF NOT EXISTS `finance_account_effective_states_v2` AS
SELECT
  a.*,
  CASE
    WHEN EXISTS (SELECT 1 FROM finance_accounts_v2 successor WHERE successor.supersedes_account_id=a.id) THEN 'superseded'
    ELSE a.status
  END AS effective_state
FROM finance_accounts_v2 a;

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

-- Restricted/core residual. Historical facts and allocations remain stored,
-- but residual truth contains only active bank movement with effective allocations.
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

-- General Finance never receives Manager-Private rows, even as redacted
-- placeholders, so result cardinality and counts cannot reveal their presence.
CREATE VIEW IF NOT EXISTS `finance_accounts_general_v2` AS
SELECT
  id,account_kind,display_name,legal_owner_party_id,bank_name,masked_identifier,
  currency,status,revision,source_type,source_reference,created_at,updated_at
FROM finance_accounts_v2
WHERE privacy_class='financial' AND NOT EXISTS (
  SELECT 1 FROM finance_accounts_v2 successor WHERE successor.supersedes_account_id=finance_accounts_v2.id
);

CREATE VIEW IF NOT EXISTS `finance_bank_fact_residuals_general_v2` AS
SELECT
  r.bank_fact_id,r.financial_account_id,r.direction,r.effect_type,r.gross_amount_rial,
  r.allocated_amount_rial,r.unallocated_amount_rial,r.reconciliation_state,r.posting_at,r.revision,
  r.effective_state
FROM finance_bank_fact_residuals_v2 r
JOIN finance_accounts_v2 a ON a.id=r.financial_account_id
WHERE r.privacy_class='financial' AND a.privacy_class='financial';

CREATE VIEW IF NOT EXISTS `finance_bank_fact_evidence_general_v2` AS
SELECT e.id,e.bank_fact_id,e.attachment_id,e.evidence_type,e.evidence_reference,e.evidence_hash,e.created_at
FROM finance_bank_fact_evidence_v2 e
JOIN finance_bank_fact_effective_states_v2 b ON b.id=e.bank_fact_id
WHERE e.sensitivity='financial' AND b.privacy_class='financial' AND b.effective_state<>'superseded';

CREATE VIEW IF NOT EXISTS `finance_obligation_balances_v2` AS
SELECT
  id AS obligation_id,record_kind,direction,effect_type,amount_rial,effective_amount_rial,
  allocated_amount_rial,outstanding_amount_rial,recognition_state,effective_state,sensitivity,revision
FROM finance_obligation_effective_states_v2
WHERE effective_state NOT IN ('superseded','reversed','lineage_reversal');

CREATE VIEW IF NOT EXISTS `finance_obligation_balances_general_v2` AS
SELECT
  id AS obligation_id,record_kind,direction,effect_type,amount_rial,effective_amount_rial,
  allocated_amount_rial,outstanding_amount_rial,recognition_state,effective_state,revision
FROM finance_obligation_effective_states_v2
WHERE effective_state NOT IN ('superseded','reversed','lineage_reversal')
  AND sensitivity='financial';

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
