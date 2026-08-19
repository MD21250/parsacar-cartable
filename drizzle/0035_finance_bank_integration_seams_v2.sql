-- Issue #99 / Wave 1A follow-up: Finance-owned bank ingestion persistence seams.
-- Additive and retry-safe. This migration stores metadata and references only;
-- raw statement bytes remain behind the canonical attachment/storage boundary.

CREATE TABLE IF NOT EXISTS `finance_bank_import_batches_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
  `normalized_batch_fingerprint` text NOT NULL
    CHECK (length(`normalized_batch_fingerprint`)=71
      AND substr(`normalized_batch_fingerprint`,1,7)='sha256:'
      AND substr(`normalized_batch_fingerprint`,8) NOT GLOB '*[^0-9a-f]*'),
  `source_type` text NOT NULL DEFAULT 'bank_statement'
    CHECK (`source_type`='bank_statement'),
  `financial_account_id` text,
  `account_identifier_fingerprint` text
    CHECK (`account_identifier_fingerprint` IS NULL OR (length(`account_identifier_fingerprint`)=71
      AND substr(`account_identifier_fingerprint`,1,7)='sha256:'
      AND substr(`account_identifier_fingerprint`,8) NOT GLOB '*[^0-9a-f]*')),
  `account_resolution_state` text NOT NULL
    CHECK (`account_resolution_state` IN ('resolved','unmapped','ambiguous','unavailable')),
  `artifact_hash` text NOT NULL
    CHECK (length(`artifact_hash`)=71
      AND substr(`artifact_hash`,1,7)='sha256:'
      AND substr(`artifact_hash`,8) NOT GLOB '*[^0-9a-f]*'),
  `source_reference` text NOT NULL,
  `parser_name` text,
  `parser_version` text,
  `statement_period_start` text
    CHECK (`statement_period_start` IS NULL OR (length(`statement_period_start`)=10
      AND strftime('%Y-%m-%d',`statement_period_start`)=`statement_period_start`)),
  `statement_period_end` text
    CHECK (`statement_period_end` IS NULL OR (length(`statement_period_end`)=10
      AND strftime('%Y-%m-%d',`statement_period_end`)=`statement_period_end`)),
  `privacy_class` text NOT NULL
    CHECK (`privacy_class` IN ('financial','manager_private','unresolved')),
  `attachment_id` text,
  `storage_reference` text,
  `outcome` text NOT NULL
    CHECK (`outcome` IN ('accepted','rejected','ambiguous','review_required','zero_row','duplicate','overlap')),
  `outcome_reason_code` text NOT NULL,
  `review_state` text NOT NULL
    CHECK (`review_state` IN ('not_required','required')),
  `declared_source_row_count` integer
    CHECK (`declared_source_row_count` IS NULL OR (
      typeof(`declared_source_row_count`)='integer' AND `declared_source_row_count`>=0)),
  `prior_coverage_segment_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`prior_coverage_segment_count`)='integer' AND `prior_coverage_segment_count`>=0),
  `prior_coverage_watermark` integer NOT NULL DEFAULT 0
    CHECK (typeof(`prior_coverage_watermark`)='integer' AND `prior_coverage_watermark`>=0),
  `persisted_row_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`persisted_row_count`)='integer' AND `persisted_row_count`>=0),
  `accepted_row_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`accepted_row_count`)='integer' AND `accepted_row_count`>=0),
  `duplicate_row_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`duplicate_row_count`)='integer' AND `duplicate_row_count`>=0),
  `not_processed_row_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`not_processed_row_count`)='integer' AND `not_processed_row_count`>=0),
  `review_required_row_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`review_required_row_count`)='integer' AND `review_required_row_count`>=0),
  `review_item_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`review_item_count`)='integer' AND `review_item_count`>=0),
  `finalization_state` text NOT NULL DEFAULT 'pending'
    CHECK (`finalization_state` IN ('pending','completed')),
  `created_by_subject_id` text NOT NULL,
  `received_at` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` text,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  CHECK (`attachment_id` IS NOT NULL OR length(trim(COALESCE(`storage_reference`,'')))>0),
  CHECK (length(trim(`source_reference`))>0),
  CHECK (`parser_name` IS NULL OR length(trim(`parser_name`))>0),
  CHECK (`parser_version` IS NULL OR length(trim(`parser_version`))>0),
  CHECK ((`parser_name` IS NULL)=(`parser_version` IS NULL)),
  CHECK ((`statement_period_start` IS NULL)=(`statement_period_end` IS NULL)),
  CHECK (`statement_period_end` IS NULL OR `statement_period_end`>=`statement_period_start`),
  CHECK (length(trim(`outcome_reason_code`))>0),
  CHECK (length(trim(`created_by_subject_id`))>0),
  CHECK ((`account_resolution_state`='resolved')=(`financial_account_id` IS NOT NULL)),
  CHECK (`account_resolution_state`='unavailable' OR `account_identifier_fingerprint` IS NOT NULL),
  CHECK (`financial_account_id` IS NOT NULL
    OR (`prior_coverage_segment_count`=0 AND `prior_coverage_watermark`=0)),
  CHECK (`persisted_row_count`=`accepted_row_count`+`duplicate_row_count`+`not_processed_row_count`),
  CHECK (`review_required_row_count`<=`persisted_row_count`),
  CHECK ((`finalization_state`='pending' AND `completed_at` IS NULL) OR
    (`finalization_state`='completed' AND length(trim(COALESCE(`completed_at`,'')))>0)),
  CHECK (`finalization_state`='pending' OR
    ((`review_state`='required')=(`review_item_count`>0))),
  CHECK (`finalization_state`='pending' OR `declared_source_row_count` IS NULL
    OR `declared_source_row_count`=`persisted_row_count`),
  CHECK (`finalization_state`='pending' OR `outcome`<>'zero_row' OR `persisted_row_count`=0),
  CHECK (`finalization_state`='pending' OR `outcome`<>'accepted' OR `accepted_row_count`>0),
  CHECK (`finalization_state`='pending' OR `outcome`<>'review_required' OR `review_state`='required'),
  CHECK (`finalization_state`='pending' OR `outcome`<>'duplicate'
    OR (`duplicate_row_count`=`persisted_row_count` AND `persisted_row_count`>0)),
  CHECK (`finalization_state`='pending' OR `outcome` NOT IN ('rejected','ambiguous','duplicate')
    OR `accepted_row_count`=0)
);

CREATE INDEX IF NOT EXISTS `finance_bank_import_batches_v2_artifact_idx`
ON `finance_bank_import_batches_v2`
  (`financial_account_id`,`artifact_hash`,`parser_name`,`parser_version`,`received_at`);

CREATE INDEX IF NOT EXISTS `finance_bank_import_batches_v2_outcome_idx`
ON `finance_bank_import_batches_v2`
  (`financial_account_id`,`outcome`,`review_state`,`statement_period_start`,`statement_period_end`);

CREATE TABLE IF NOT EXISTS `finance_bank_import_rows_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `row_ordinal` integer NOT NULL
    CHECK (typeof(`row_ordinal`)='integer' AND `row_ordinal`>=0),
  `source_row_key` text,
  `source_row_hash` text
    CHECK (`source_row_hash` IS NULL OR (length(`source_row_hash`)=71
      AND substr(`source_row_hash`,1,7)='sha256:'
      AND substr(`source_row_hash`,8) NOT GLOB '*[^0-9a-f]*')),
  `source_identity_key` text,
  `source_fingerprint` text
    CHECK (`source_fingerprint` IS NULL OR (length(`source_fingerprint`)=71
      AND substr(`source_fingerprint`,1,7)='sha256:'
      AND substr(`source_fingerprint`,8) NOT GLOB '*[^0-9a-f]*')),
  `source_effect_disposition` text NOT NULL
    CHECK (`source_effect_disposition` IN ('accepted','duplicate','review_required','not_processed')),
  `effect_disposition` text NOT NULL
    CHECK (`effect_disposition` IN ('accepted','duplicate','not_processed')),
  `effect_reason_code` text NOT NULL,
  `review_state` text NOT NULL
    CHECK (`review_state` IN ('not_required','required')),
  `bank_fact_id` text,
  `bank_fact_receipt_id` text,
  `bank_fact_evidence_id` text,
  `bank_fact_mapping_json` text,
  `bank_fact_mapping_hash` text
    CHECK (`bank_fact_mapping_hash` IS NULL OR (length(`bank_fact_mapping_hash`)=71
      AND substr(`bank_fact_mapping_hash`,1,7)='sha256:'
      AND substr(`bank_fact_mapping_hash`,8) NOT GLOB '*[^0-9a-f]*')),
  `matched_bank_fact_id` text,
  `effective_bank_fact_id` text,
  `duplicate_proof_json` text,
  `duplicate_proof_hash` text
    CHECK (`duplicate_proof_hash` IS NULL OR (length(`duplicate_proof_hash`)=71
      AND substr(`duplicate_proof_hash`,1,7)='sha256:'
      AND substr(`duplicate_proof_hash`,8) NOT GLOB '*[^0-9a-f]*')),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`batch_id`) REFERENCES `finance_bank_import_batches_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_evidence_id`) REFERENCES `finance_bank_fact_evidence_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`matched_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`effective_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  UNIQUE (`batch_id`,`row_ordinal`),
  CHECK (length(trim(`effect_reason_code`))>0),
  CHECK ((`source_effect_disposition`='accepted')=(`effect_disposition`='accepted')),
  CHECK ((`source_effect_disposition`='duplicate')=(`effect_disposition`='duplicate')),
  CHECK ((`effect_disposition`='accepted')=(
    `bank_fact_id` IS NOT NULL
    AND `bank_fact_receipt_id` IS NOT NULL
    AND `bank_fact_evidence_id` IS NOT NULL
    AND length(trim(COALESCE(`bank_fact_mapping_json`,'')))>0
    AND `bank_fact_mapping_hash` IS NOT NULL
  )),
  CHECK ((`effect_disposition`='duplicate')=(
    `matched_bank_fact_id` IS NOT NULL
    AND length(trim(COALESCE(`duplicate_proof_json`,'')))>0
    AND `duplicate_proof_hash` IS NOT NULL
  )),
  CHECK (`effect_disposition`='accepted' OR (
    `bank_fact_id` IS NULL
    AND `bank_fact_receipt_id` IS NULL
    AND `bank_fact_evidence_id` IS NULL
    AND `bank_fact_mapping_json` IS NULL
    AND `bank_fact_mapping_hash` IS NULL
  )),
  CHECK (`effect_disposition`='duplicate' OR (
    `matched_bank_fact_id` IS NULL
    AND `effective_bank_fact_id` IS NULL
    AND `duplicate_proof_json` IS NULL
    AND `duplicate_proof_hash` IS NULL
  )),
  CHECK (`effect_disposition` NOT IN ('accepted','duplicate') OR (
    length(trim(COALESCE(`source_row_key`,'')))>0
    AND `source_row_hash` IS NOT NULL
    AND length(trim(COALESCE(`source_identity_key`,'')))>0
    AND `source_fingerprint` IS NOT NULL
  ))
);

CREATE INDEX IF NOT EXISTS `finance_bank_import_rows_v2_identity_idx`
ON `finance_bank_import_rows_v2` (`batch_id`,`source_identity_key`,`row_ordinal`)
WHERE `source_identity_key` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_bank_import_rows_v2_effect_idx`
ON `finance_bank_import_rows_v2` (`batch_id`,`effect_disposition`,`review_state`,`row_ordinal`);

CREATE INDEX IF NOT EXISTS `finance_bank_import_rows_v2_fact_idx`
ON `finance_bank_import_rows_v2` (`bank_fact_id`)
WHERE `bank_fact_id` IS NOT NULL;

CREATE TABLE IF NOT EXISTS `finance_bank_import_review_items_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `import_row_id` text,
  `item_ordinal` integer NOT NULL
    CHECK (typeof(`item_ordinal`)='integer' AND `item_ordinal`>=0),
  `source_review_ordinal` integer NOT NULL
    CHECK (typeof(`source_review_ordinal`)='integer' AND `source_review_ordinal`>=0),
  `scope` text NOT NULL CHECK (`scope` IN ('import','row')),
  `reason_code` text NOT NULL,
  `review_payload_json` text NOT NULL,
  `review_payload_hash` text NOT NULL
    CHECK (length(`review_payload_hash`)=71
      AND substr(`review_payload_hash`,1,7)='sha256:'
      AND substr(`review_payload_hash`,8) NOT GLOB '*[^0-9a-f]*'),
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`batch_id`) REFERENCES `finance_bank_import_batches_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`import_row_id`) REFERENCES `finance_bank_import_rows_v2`(`id`) ON DELETE RESTRICT,
  UNIQUE (`batch_id`,`item_ordinal`),
  CHECK (length(trim(`reason_code`))>0),
  CHECK (length(trim(`review_payload_json`))>0),
  CHECK ((`scope`='row')=(`import_row_id` IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS `finance_bank_import_review_items_v2_row_idx`
ON `finance_bank_import_review_items_v2` (`batch_id`,`import_row_id`,`item_ordinal`);

CREATE TABLE IF NOT EXISTS `finance_bank_coverage_segments_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `financial_account_id` text NOT NULL,
  `segment_kind` text NOT NULL
    CHECK (`segment_kind` IN ('coverage','overlap','gap')),
  `period_start` text NOT NULL
    CHECK (length(`period_start`)=10
      AND strftime('%Y-%m-%d',`period_start`)=`period_start`),
  `period_end` text NOT NULL
    CHECK (length(`period_end`)=10
      AND strftime('%Y-%m-%d',`period_end`)=`period_end`
      AND `period_end`>=`period_start`),
  `quality` text NOT NULL
    CHECK (`quality` IN ('parsed','review_required')),
  `reason_code` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`batch_id`) REFERENCES `finance_bank_import_batches_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  UNIQUE (`batch_id`,`segment_kind`,`period_start`,`period_end`,`reason_code`)
);

CREATE INDEX IF NOT EXISTS `finance_bank_coverage_segments_v2_account_period_idx`
ON `finance_bank_coverage_segments_v2`
  (`financial_account_id`,`period_start`,`period_end`,`segment_kind`,`quality`);

-- A batch fingerprint and actor come from the server-owned normalized command,
-- and must match the pending Finance receipt before any envelope is persisted.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_receipt_insert_guard`
BEFORE INSERT ON `finance_bank_import_batches_v2`
WHEN NOT EXISTS (
  SELECT 1 FROM finance_idempotency_receipts_v2 receipt
  WHERE receipt.id=NEW.command_receipt_id
    AND receipt.state='pending'
    AND receipt.request_fingerprint=NEW.normalized_batch_fingerprint
    AND receipt.created_by_subject_id=NEW.created_by_subject_id
)
BEGIN SELECT RAISE(ABORT,'bank import batch requires matching pending server receipt'); END;

-- An accepted statement must resolve to one current canonical bank account and
-- must inherit that account's explicit privacy boundary. Mixed-use policy is
-- intentionally not inferred here; unresolved mappings remain review items.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_account_insert_guard`
BEFORE INSERT ON `finance_bank_import_batches_v2`
WHEN NEW.financial_account_id IS NOT NULL AND NOT EXISTS (
  SELECT 1
  FROM finance_accounts_v2 account
  WHERE account.id=NEW.financial_account_id
    AND account.account_kind='bank'
    AND account.status='active'
    AND account.privacy_class=NEW.privacy_class
    AND NOT EXISTS (
      SELECT 1 FROM finance_accounts_v2 successor
      WHERE successor.supersedes_account_id=account.id
    )
)
BEGIN SELECT RAISE(ABORT,'bank import requires exact current account and privacy mapping'); END;

-- The application computes coverage, overlaps, and gaps from every previously
-- completed durable coverage segment. Count + rowid watermark are sufficient
-- because coverage rows are immutable and cannot be deleted.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_coverage_snapshot_insert_guard`
BEFORE INSERT ON `finance_bank_import_batches_v2`
WHEN NEW.financial_account_id IS NOT NULL AND (
  NEW.prior_coverage_segment_count<>(
    SELECT COUNT(*)
    FROM finance_bank_coverage_segments_v2 coverage
    JOIN finance_bank_import_batches_v2 prior_batch ON prior_batch.id=coverage.batch_id
    WHERE coverage.financial_account_id=NEW.financial_account_id
      AND coverage.segment_kind='coverage'
      AND prior_batch.finalization_state='completed'
  )
  OR NEW.prior_coverage_watermark<>COALESCE((
    SELECT MAX(coverage.rowid)
    FROM finance_bank_coverage_segments_v2 coverage
    JOIN finance_bank_import_batches_v2 prior_batch ON prior_batch.id=coverage.batch_id
    WHERE coverage.financial_account_id=NEW.financial_account_id
      AND coverage.segment_kind='coverage'
      AND prior_batch.finalization_state='completed'
  ),0)
)
BEGIN SELECT RAISE(ABORT,'bank import prior coverage changed during application'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_canonical_envelope_insert_guard`
BEFORE INSERT ON `finance_bank_import_batches_v2`
WHEN NEW.outcome IN ('accepted','zero_row','duplicate','overlap') AND (
  NEW.financial_account_id IS NULL
  OR NEW.account_resolution_state<>'resolved'
  OR NEW.privacy_class='unresolved'
  OR NEW.parser_name IS NULL
  OR NEW.statement_period_start IS NULL
  OR NEW.declared_source_row_count IS NULL
)
BEGIN SELECT RAISE(ABORT,'canonical import outcome requires resolved parser period account and count'); END;

-- Bank statements create canonical movement truth only when every required
-- provenance field, a positive amount, and an offset-aware posting instant exist.
CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_statement_contract_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN NEW.source_type='bank_statement'
BEGIN
  SELECT CASE WHEN typeof(NEW.amount_rial)<>'integer' OR NEW.amount_rial<=0
    THEN RAISE(ABORT,'bank statement fact requires positive integer amount') END;
  SELECT CASE WHEN NEW.source_artifact_hash IS NULL
      OR length(NEW.source_artifact_hash)<>71
      OR substr(NEW.source_artifact_hash,1,7)<>'sha256:'
      OR substr(NEW.source_artifact_hash,8) GLOB '*[^0-9a-f]*'
    THEN RAISE(ABORT,'bank statement fact requires immutable artifact hash') END;
  SELECT CASE WHEN length(trim(COALESCE(NEW.source_row_key,'')))=0
      OR NEW.source_row_hash IS NULL
      OR length(NEW.source_row_hash)<>71
      OR substr(NEW.source_row_hash,1,7)<>'sha256:'
      OR substr(NEW.source_row_hash,8) GLOB '*[^0-9a-f]*'
      OR length(trim(COALESCE(NEW.source_identity_key,'')))=0
    THEN RAISE(ABORT,'bank statement fact requires row identity and hash') END;
  SELECT CASE WHEN length(trim(COALESCE(NEW.parser_name,'')))=0
      OR length(trim(COALESCE(NEW.parser_version,'')))=0
    THEN RAISE(ABORT,'bank statement fact requires parser name and version') END;
  SELECT CASE WHEN length(NEW.posting_at)<20
      OR substr(NEW.posting_at,5,1)<>'-'
      OR substr(NEW.posting_at,8,1)<>'-'
      OR substr(NEW.posting_at,11,1)<>'T'
      OR substr(NEW.posting_at,14,1)<>':'
      OR substr(NEW.posting_at,17,1)<>':'
      OR julianday(NEW.posting_at) IS NULL
      OR NOT (
        substr(NEW.posting_at,-1,1)='Z'
        OR (length(NEW.posting_at)>=25
          AND substr(NEW.posting_at,-6,1) IN ('+','-')
          AND substr(NEW.posting_at,-3,1)=':')
      )
    THEN RAISE(ABORT,'bank statement fact requires offset-aware posting instant') END;
END;

-- Re-evaluate canonical lineage inside the same D1 transaction that inserts a
-- new Bank Fact. A repository read is advisory until these guards succeed.
CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_statement_lineage_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN NEW.source_type='bank_statement'
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM finance_bank_facts_v2 existing
    WHERE existing.source_fingerprint=NEW.source_fingerprint
      AND existing.source_identity_key<>NEW.source_identity_key
  ) THEN RAISE(ABORT,'bank statement source fingerprint conflicts with another identity') END;
  SELECT CASE WHEN NEW.supersedes_bank_fact_id IS NULL
      AND NEW.reversal_of_bank_fact_id IS NULL
      AND EXISTS (
        SELECT 1 FROM finance_bank_facts_v2 existing
        WHERE existing.financial_account_id=NEW.financial_account_id
          AND existing.source_identity_key=NEW.source_identity_key
      )
    THEN RAISE(ABORT,'bank statement posting identity already exists') END;
  SELECT CASE WHEN NEW.supersedes_bank_fact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM finance_bank_fact_effective_states_v2 predecessor
    WHERE predecessor.id=NEW.supersedes_bank_fact_id
      AND predecessor.financial_account_id=NEW.financial_account_id
      AND predecessor.source_identity_key=NEW.source_identity_key
      AND predecessor.privacy_class=NEW.privacy_class
      AND predecessor.effect_type IN ('posting','credit')
      AND predecessor.effective_state='active'
      AND 1=(
        SELECT COUNT(*) FROM finance_bank_fact_effective_states_v2 active_leaf
        WHERE active_leaf.financial_account_id=NEW.financial_account_id
          AND active_leaf.source_identity_key=NEW.source_identity_key
          AND active_leaf.effect_type IN ('posting','credit')
          AND active_leaf.effective_state='active'
      )
  ) THEN RAISE(ABORT,'bank statement correction predecessor is no longer authoritative') END;
  SELECT CASE WHEN NEW.reversal_of_bank_fact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM finance_bank_fact_effective_states_v2 predecessor
    WHERE predecessor.id=NEW.reversal_of_bank_fact_id
      AND predecessor.financial_account_id=NEW.financial_account_id
      AND predecessor.privacy_class=NEW.privacy_class
      AND predecessor.effect_type IN ('posting','credit')
      AND predecessor.effective_state='active'
      AND predecessor.amount_rial=NEW.amount_rial
      AND predecessor.direction<>NEW.direction
      AND 1=(
        SELECT COUNT(*) FROM finance_bank_fact_effective_states_v2 active_leaf
        WHERE active_leaf.financial_account_id=predecessor.financial_account_id
          AND active_leaf.source_identity_key=predecessor.source_identity_key
          AND active_leaf.effect_type IN ('posting','credit')
          AND active_leaf.effective_state='active'
      )
  ) THEN RAISE(ABORT,'bank statement reversal predecessor is no longer authoritative') END;
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_batch_insert_guard`
BEFORE INSERT ON `finance_bank_import_rows_v2`
WHEN NOT EXISTS (
  SELECT 1 FROM finance_bank_import_batches_v2 batch
  WHERE batch.id=NEW.batch_id AND batch.finalization_state='pending'
)
BEGIN SELECT RAISE(ABORT,'bank import row requires pending batch'); END;

-- Row acceptance is a durable receipt that the matching Bank Fact, current
-- artifact evidence, and Finance audit event all exist in the same transaction.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_accepted_insert_guard`
BEFORE INSERT ON `finance_bank_import_rows_v2`
WHEN NEW.effect_disposition='accepted'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_facts_v2 fact ON fact.id=NEW.bank_fact_id
    JOIN finance_idempotency_receipts_v2 fact_receipt ON fact_receipt.id=NEW.bank_fact_receipt_id
    WHERE batch.id=NEW.batch_id
      AND fact.financial_account_id=batch.financial_account_id
      AND fact.source_type='bank_statement'
      AND fact.source_row_key=NEW.source_row_key
      AND fact.source_row_hash=NEW.source_row_hash
      AND fact.source_identity_key=NEW.source_identity_key
      AND fact.source_fingerprint=NEW.source_fingerprint
      AND fact.parser_name=batch.parser_name
      AND fact.parser_version=batch.parser_version
      AND fact.privacy_class=batch.privacy_class
      AND (fact.source_artifact_hash=batch.artifact_hash
        OR fact.supersedes_bank_fact_id IS NOT NULL)
      AND fact.idempotency_receipt_id=fact_receipt.id
  ) THEN RAISE(ABORT,'accepted import row requires matching canonical bank fact') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_fact_evidence_v2 evidence
      ON evidence.id=NEW.bank_fact_evidence_id AND evidence.bank_fact_id=NEW.bank_fact_id
    WHERE batch.id=NEW.batch_id
      AND evidence.evidence_type='bank_statement'
      AND evidence.evidence_hash=batch.artifact_hash
      AND evidence.sensitivity=batch.privacy_class
      AND (batch.attachment_id IS NULL OR evidence.attachment_id=batch.attachment_id)
  ) THEN RAISE(ABORT,'accepted import row requires current artifact evidence') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_audit_events_v2 audit
      ON audit.target_kind='bank_fact' AND audit.target_id=NEW.bank_fact_id
    WHERE batch.id=NEW.batch_id
      AND audit.actor_subject_id=batch.created_by_subject_id
  ) THEN RAISE(ABORT,'accepted import row requires finance audit event') END;
END;

-- Duplicate proof keeps the historical row that matched separate from the
-- nullable currently effective leaf. Ambiguous active leaves cannot be written
-- as a duplicate; the frozen Bank contract must surface them for review.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_duplicate_insert_guard`
BEFORE INSERT ON `finance_bank_import_rows_v2`
WHEN NEW.effect_disposition='duplicate'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_facts_v2 matched ON matched.id=NEW.matched_bank_fact_id
    WHERE batch.id=NEW.batch_id
      AND matched.financial_account_id=batch.financial_account_id
      AND matched.source_identity_key=NEW.source_identity_key
      AND matched.source_fingerprint=NEW.source_fingerprint
  ) THEN RAISE(ABORT,'duplicate import row requires matching historical bank fact') END;
  SELECT CASE WHEN NEW.effective_bank_fact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_fact_effective_states_v2 effective
      ON effective.id=NEW.effective_bank_fact_id
    WHERE batch.id=NEW.batch_id
      AND effective.financial_account_id=batch.financial_account_id
      AND effective.source_identity_key=NEW.source_identity_key
      AND effective.effect_type IN ('posting','credit')
      AND effective.effective_state='active'
      AND 1=(
        SELECT COUNT(*) FROM finance_bank_fact_effective_states_v2 active_leaf
        WHERE active_leaf.financial_account_id=batch.financial_account_id
          AND active_leaf.source_identity_key=NEW.source_identity_key
          AND active_leaf.effect_type IN ('posting','credit')
          AND active_leaf.effective_state='active'
      )
  ) THEN RAISE(ABORT,'duplicate effective bank fact is no longer authoritative') END;
  SELECT CASE WHEN NEW.effective_bank_fact_id IS NULL AND 0<>(
    SELECT COUNT(*)
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_fact_effective_states_v2 active_leaf
      ON active_leaf.financial_account_id=batch.financial_account_id
    WHERE batch.id=NEW.batch_id
      AND active_leaf.source_identity_key=NEW.source_identity_key
      AND active_leaf.effect_type IN ('posting','credit')
      AND active_leaf.effective_state='active'
  ) THEN RAISE(ABORT,'duplicate null effective fact requires terminal lineage') END;
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_review_items_v2_insert_guard`
BEFORE INSERT ON `finance_bank_import_review_items_v2`
WHEN NOT EXISTS (
  SELECT 1 FROM finance_bank_import_batches_v2 batch
  WHERE batch.id=NEW.batch_id AND batch.finalization_state='pending'
) OR (NEW.scope='row' AND NOT EXISTS (
  SELECT 1 FROM finance_bank_import_rows_v2 import_row
  WHERE import_row.id=NEW.import_row_id AND import_row.batch_id=NEW.batch_id
))
BEGIN SELECT RAISE(ABORT,'bank import review item requires matching pending batch row'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_coverage_segments_v2_batch_insert_guard`
BEFORE INSERT ON `finance_bank_coverage_segments_v2`
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_import_batches_v2 batch
    WHERE batch.id=NEW.batch_id
      AND batch.finalization_state='pending'
      AND batch.financial_account_id=NEW.financial_account_id
  ) THEN RAISE(ABORT,'coverage segment account must match pending import batch') END;
  SELECT CASE WHEN NEW.segment_kind='coverage' AND NOT EXISTS (
    SELECT 1 FROM finance_bank_import_batches_v2 batch
    WHERE batch.id=NEW.batch_id
      AND batch.statement_period_start=NEW.period_start
      AND batch.statement_period_end=NEW.period_end
  ) THEN RAISE(ABORT,'coverage segment must match statement period') END;
END;

-- The only permitted batch update is one pending-to-completed transition. The
-- transition independently reconciles every immutable count and source ordinal.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_finalization_guard`
BEFORE UPDATE ON `finance_bank_import_batches_v2`
WHEN OLD.finalization_state='pending'
BEGIN
  SELECT CASE WHEN NEW.finalization_state<>'completed'
    THEN RAISE(ABORT,'bank import batch update must finalize') END;
  SELECT CASE WHEN
    NEW.command_receipt_id IS NOT OLD.command_receipt_id
    OR NEW.normalized_batch_fingerprint IS NOT OLD.normalized_batch_fingerprint
    OR NEW.source_type IS NOT OLD.source_type
    OR NEW.financial_account_id IS NOT OLD.financial_account_id
    OR NEW.account_identifier_fingerprint IS NOT OLD.account_identifier_fingerprint
    OR NEW.account_resolution_state IS NOT OLD.account_resolution_state
    OR NEW.artifact_hash IS NOT OLD.artifact_hash
    OR NEW.source_reference IS NOT OLD.source_reference
    OR NEW.parser_name IS NOT OLD.parser_name
    OR NEW.parser_version IS NOT OLD.parser_version
    OR NEW.statement_period_start IS NOT OLD.statement_period_start
    OR NEW.statement_period_end IS NOT OLD.statement_period_end
    OR NEW.privacy_class IS NOT OLD.privacy_class
    OR NEW.attachment_id IS NOT OLD.attachment_id
    OR NEW.storage_reference IS NOT OLD.storage_reference
    OR NEW.outcome IS NOT OLD.outcome
    OR NEW.outcome_reason_code IS NOT OLD.outcome_reason_code
    OR NEW.review_state IS NOT OLD.review_state
    OR NEW.declared_source_row_count IS NOT OLD.declared_source_row_count
    OR NEW.prior_coverage_segment_count IS NOT OLD.prior_coverage_segment_count
    OR NEW.prior_coverage_watermark IS NOT OLD.prior_coverage_watermark
    OR NEW.created_by_subject_id IS NOT OLD.created_by_subject_id
    OR NEW.received_at IS NOT OLD.received_at
    OR NEW.created_at IS NOT OLD.created_at
    THEN RAISE(ABORT,'bank import batch envelope is immutable') END;
  SELECT CASE WHEN NEW.persisted_row_count<>(
      SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result WHERE row_result.batch_id=OLD.id)
    OR NEW.accepted_row_count<>(
      SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
      WHERE row_result.batch_id=OLD.id AND row_result.effect_disposition='accepted')
    OR NEW.duplicate_row_count<>(
      SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
      WHERE row_result.batch_id=OLD.id AND row_result.effect_disposition='duplicate')
    OR NEW.not_processed_row_count<>(
      SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
      WHERE row_result.batch_id=OLD.id AND row_result.effect_disposition='not_processed')
    OR NEW.review_required_row_count<>(
      SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
      WHERE row_result.batch_id=OLD.id AND row_result.review_state='required')
    OR NEW.review_item_count<>(
      SELECT COUNT(*) FROM finance_bank_import_review_items_v2 item WHERE item.batch_id=OLD.id)
    THEN RAISE(ABORT,'bank import batch counts do not reconcile') END;
  SELECT CASE WHEN NEW.declared_source_row_count IS NOT NULL
      AND NEW.declared_source_row_count<>NEW.persisted_row_count
    THEN RAISE(ABORT,'bank import declared source count does not reconcile') END;
  SELECT CASE WHEN NEW.persisted_row_count>0 AND (
      (SELECT MIN(row_ordinal) FROM finance_bank_import_rows_v2 WHERE batch_id=OLD.id)<>0
      OR (SELECT MAX(row_ordinal) FROM finance_bank_import_rows_v2 WHERE batch_id=OLD.id)
        <>NEW.persisted_row_count-1)
    THEN RAISE(ABORT,'bank import row ordinals must be contiguous') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=OLD.id AND (
      (row_result.review_state='required')<>(EXISTS (
        SELECT 1 FROM finance_bank_import_review_items_v2 item
        WHERE item.batch_id=OLD.id AND item.import_row_id=row_result.id
      ))
    )
  ) THEN RAISE(ABORT,'bank import row review state does not match review items') END;
  SELECT CASE WHEN (NEW.review_state='required')<>(NEW.review_item_count>0)
    THEN RAISE(ABORT,'bank import review state does not match review items') END;
  SELECT CASE WHEN NEW.outcome IN ('accepted','review_required','zero_row','overlap')
      AND NEW.financial_account_id IS NOT NULL
      AND NEW.statement_period_start IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM finance_bank_coverage_segments_v2 coverage
        WHERE coverage.batch_id=OLD.id AND coverage.segment_kind='coverage'
      )
    THEN RAISE(ABORT,'bank import finalization requires coverage segment') END;
  SELECT CASE WHEN NEW.outcome='overlap' AND NOT EXISTS (
      SELECT 1 FROM finance_bank_coverage_segments_v2 coverage
      WHERE coverage.batch_id=OLD.id AND coverage.segment_kind='overlap'
    )
    THEN RAISE(ABORT,'overlap import finalization requires overlap segment') END;
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_completed_immutable`
BEFORE UPDATE ON `finance_bank_import_batches_v2`
WHEN OLD.finalization_state='completed'
BEGIN SELECT RAISE(ABORT,'completed bank import batch is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_receipts_v2_direct_completed_insert_guard`
BEFORE INSERT ON `finance_idempotency_receipts_v2`
WHEN NEW.state='completed' AND NEW.target_kind='bank_import_batch'
BEGIN SELECT RAISE(ABORT,'bank import receipt must complete through batch finalization'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_receipts_v2_completion_guard`
BEFORE UPDATE ON `finance_idempotency_receipts_v2`
WHEN NEW.state='completed' AND NEW.target_kind='bank_import_batch'
BEGIN
  SELECT CASE WHEN OLD.state<>'pending' OR NOT EXISTS (
    SELECT 1 FROM finance_bank_import_batches_v2 batch
    WHERE batch.id=NEW.target_id
      AND batch.command_receipt_id=OLD.id
      AND batch.finalization_state='completed'
      AND batch.normalized_batch_fingerprint=OLD.request_fingerprint
      AND NEW.result_hash=OLD.request_fingerprint
      AND batch.created_by_subject_id=OLD.created_by_subject_id
  ) THEN RAISE(ABORT,'bank import receipt completion requires reconciled batch') END;
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_receipts_v2_completed_immutable`
BEFORE UPDATE ON `finance_idempotency_receipts_v2`
WHEN OLD.state='completed' AND OLD.target_kind='bank_import_batch'
BEGIN SELECT RAISE(ABORT,'completed bank import receipt is immutable'); END;

-- Internal-transfer candidates may remain review-required, but they cannot be
-- a same-account self-pair. Eligibility as "our account" is deliberately left
-- to a later approved Product contract rather than inferred from legal owner.
CREATE TRIGGER IF NOT EXISTS `finance_internal_transfer_pairs_v2_distinct_accounts_insert_guard`
BEFORE INSERT ON `finance_internal_transfer_pairs_v2`
WHEN EXISTS (
  SELECT 1
  FROM finance_bank_facts_v2 outgoing
  JOIN finance_bank_facts_v2 incoming ON incoming.id=NEW.inflow_bank_fact_id
  WHERE outgoing.id=NEW.outflow_bank_fact_id
    AND outgoing.financial_account_id=incoming.financial_account_id
)
BEGIN SELECT RAISE(ABORT,'internal transfer requires distinct financial accounts'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_immutable`
BEFORE UPDATE ON `finance_bank_import_rows_v2`
BEGIN SELECT RAISE(ABORT,'bank import row result is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_review_items_v2_immutable`
BEFORE UPDATE ON `finance_bank_import_review_items_v2`
BEGIN SELECT RAISE(ABORT,'bank import review item is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_coverage_segments_v2_immutable`
BEFORE UPDATE ON `finance_bank_coverage_segments_v2`
BEGIN SELECT RAISE(ABORT,'bank coverage segment is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_no_delete`
BEFORE DELETE ON `finance_bank_import_batches_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank import batch'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_no_delete`
BEFORE DELETE ON `finance_bank_import_rows_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank import row'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_review_items_v2_no_delete`
BEFORE DELETE ON `finance_bank_import_review_items_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank import review item'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_coverage_segments_v2_no_delete`
BEFORE DELETE ON `finance_bank_coverage_segments_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank coverage segment'); END;

CREATE VIEW IF NOT EXISTS `finance_bank_import_batch_reconciliation_v2` AS
SELECT
  batch.*,
  (SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id) AS actual_persisted_row_count,
  (SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id AND row_result.effect_disposition='accepted') AS actual_accepted_row_count,
  (SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id AND row_result.effect_disposition='duplicate') AS actual_duplicate_row_count,
  (SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id AND row_result.effect_disposition='not_processed') AS actual_not_processed_row_count,
  (SELECT COUNT(*) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id AND row_result.review_state='required') AS actual_review_required_row_count,
  (SELECT COUNT(*) FROM finance_bank_import_review_items_v2 item
    WHERE item.batch_id=batch.id) AS actual_review_item_count,
  (SELECT MIN(row_ordinal) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id) AS minimum_row_ordinal,
  (SELECT MAX(row_ordinal) FROM finance_bank_import_rows_v2 row_result
    WHERE row_result.batch_id=batch.id) AS maximum_row_ordinal
FROM finance_bank_import_batches_v2 batch;

CREATE VIEW IF NOT EXISTS `finance_bank_statement_application_gaps_v2` AS
SELECT fact.id AS target_id,'bank_fact' AS target_kind,'missing_import_row' AS gap_code
FROM finance_bank_facts_v2 fact
WHERE fact.source_type='bank_statement' AND NOT EXISTS (
  SELECT 1 FROM finance_bank_import_rows_v2 import_row
  WHERE import_row.bank_fact_id=fact.id AND import_row.effect_disposition='accepted'
)
UNION ALL
SELECT fact.id,'bank_fact','non_positive_statement_amount'
FROM finance_bank_facts_v2 fact
WHERE fact.source_type='bank_statement' AND fact.amount_rial<=0
UNION ALL
SELECT reconciliation.id,'bank_import_batch','batch_not_completed'
FROM finance_bank_import_batch_reconciliation_v2 reconciliation
WHERE reconciliation.finalization_state<>'completed'
UNION ALL
SELECT reconciliation.id,'bank_import_batch','batch_count_mismatch'
FROM finance_bank_import_batch_reconciliation_v2 reconciliation
WHERE reconciliation.persisted_row_count<>reconciliation.actual_persisted_row_count
  OR reconciliation.accepted_row_count<>reconciliation.actual_accepted_row_count
  OR reconciliation.duplicate_row_count<>reconciliation.actual_duplicate_row_count
  OR reconciliation.not_processed_row_count<>reconciliation.actual_not_processed_row_count
  OR reconciliation.review_required_row_count<>reconciliation.actual_review_required_row_count
  OR reconciliation.review_item_count<>reconciliation.actual_review_item_count
UNION ALL
SELECT reconciliation.id,'bank_import_batch','declared_source_count_mismatch'
FROM finance_bank_import_batch_reconciliation_v2 reconciliation
WHERE reconciliation.declared_source_row_count IS NOT NULL
  AND reconciliation.declared_source_row_count<>reconciliation.actual_persisted_row_count
UNION ALL
SELECT reconciliation.id,'bank_import_batch','non_contiguous_row_ordinals'
FROM finance_bank_import_batch_reconciliation_v2 reconciliation
WHERE reconciliation.actual_persisted_row_count>0 AND (
  reconciliation.minimum_row_ordinal<>0
  OR reconciliation.maximum_row_ordinal<>reconciliation.actual_persisted_row_count-1
)
UNION ALL
SELECT row_result.id,'bank_import_row','review_state_mismatch'
FROM finance_bank_import_rows_v2 row_result
WHERE (row_result.review_state='required')<>(EXISTS (
  SELECT 1 FROM finance_bank_import_review_items_v2 item
  WHERE item.batch_id=row_result.batch_id AND item.import_row_id=row_result.id
))
UNION ALL
SELECT batch.id,'bank_import_batch','batch_review_state_mismatch'
FROM finance_bank_import_batches_v2 batch
WHERE (batch.review_state='required')<>(EXISTS (
  SELECT 1 FROM finance_bank_import_review_items_v2 item WHERE item.batch_id=batch.id
))
UNION ALL
SELECT batch.id,'bank_import_batch','receipt_not_completed_or_mismatched'
FROM finance_bank_import_batches_v2 batch
LEFT JOIN finance_idempotency_receipts_v2 receipt ON receipt.id=batch.command_receipt_id
WHERE receipt.id IS NULL OR receipt.state<>'completed' OR receipt.target_kind<>'bank_import_batch'
  OR receipt.target_id<>batch.id OR receipt.request_fingerprint<>batch.normalized_batch_fingerprint
  OR receipt.result_hash<>batch.normalized_batch_fingerprint
UNION ALL
SELECT receipt.id,'bank_import_receipt','completed_receipt_target_missing_or_incomplete'
FROM finance_idempotency_receipts_v2 receipt
LEFT JOIN finance_bank_import_batches_v2 batch ON batch.id=receipt.target_id
WHERE receipt.state='completed' AND receipt.target_kind='bank_import_batch' AND (
  batch.id IS NULL OR batch.finalization_state<>'completed'
  OR batch.command_receipt_id<>receipt.id
  OR batch.normalized_batch_fingerprint<>receipt.request_fingerprint
  OR receipt.result_hash<>receipt.request_fingerprint
)
UNION ALL
SELECT batch.id,'bank_import_batch','missing_coverage_segment'
FROM finance_bank_import_batches_v2 batch
WHERE batch.outcome IN ('accepted','review_required','zero_row','overlap')
  AND batch.financial_account_id IS NOT NULL
  AND batch.statement_period_start IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM finance_bank_coverage_segments_v2 coverage
    WHERE coverage.batch_id=batch.id AND coverage.segment_kind='coverage'
  );
