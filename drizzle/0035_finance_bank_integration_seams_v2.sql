-- Issue #99 / Wave 1A follow-up: Finance-owned bank ingestion persistence seams.
-- Additive and retry-safe. This migration stores metadata and references only;
-- raw statement bytes remain behind the canonical attachment/storage boundary.

CREATE TABLE IF NOT EXISTS `finance_bank_import_batches_v2` (
  `id` text PRIMARY KEY NOT NULL,
  `command_receipt_id` text NOT NULL UNIQUE,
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
  `statement_period_start` text NOT NULL
    CHECK (length(`statement_period_start`)=10
      AND strftime('%Y-%m-%d',`statement_period_start`)=`statement_period_start`),
  `statement_period_end` text NOT NULL
    CHECK (length(`statement_period_end`)=10
      AND strftime('%Y-%m-%d',`statement_period_end`)=`statement_period_end`
      AND `statement_period_end`>=`statement_period_start`),
  `privacy_class` text NOT NULL
    CHECK (`privacy_class` IN ('financial','manager_private','unresolved')),
  `attachment_id` text,
  `storage_reference` text,
  `outcome` text NOT NULL
    CHECK (`outcome` IN ('accepted','rejected','ambiguous','review_required','zero_row','duplicate','overlap')),
  `outcome_reason_code` text NOT NULL,
  `row_count` integer NOT NULL
    CHECK (typeof(`row_count`)='integer' AND `row_count`>=0),
  `accepted_row_count` integer NOT NULL DEFAULT 0
    CHECK (typeof(`accepted_row_count`)='integer'
      AND `accepted_row_count`>=0 AND `accepted_row_count`<=`row_count`),
  `created_by_subject_id` text NOT NULL,
  `received_at` text NOT NULL,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`command_receipt_id`) REFERENCES `finance_idempotency_receipts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`financial_account_id`) REFERENCES `finance_accounts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE RESTRICT,
  CHECK (`attachment_id` IS NOT NULL OR length(trim(COALESCE(`storage_reference`,'')))>0),
  CHECK (length(trim(`source_reference`))>0),
  CHECK (`parser_name` IS NULL OR length(trim(`parser_name`))>0),
  CHECK (`parser_version` IS NULL OR length(trim(`parser_version`))>0),
  CHECK (length(trim(`outcome_reason_code`))>0),
  CHECK (length(trim(`created_by_subject_id`))>0),
  CHECK ((`account_resolution_state`='resolved')=(`financial_account_id` IS NOT NULL)),
  CHECK (`account_resolution_state`='unavailable' OR `account_identifier_fingerprint` IS NOT NULL),
  CHECK ((`parser_name` IS NULL)=(`parser_version` IS NULL)),
  CHECK (`accepted_row_count`=0 OR (`parser_name` IS NOT NULL AND `parser_version` IS NOT NULL)),
  CHECK (`outcome` NOT IN ('accepted','zero_row','duplicate','overlap')
    OR (`parser_name` IS NOT NULL AND `parser_version` IS NOT NULL)),
  CHECK (`privacy_class`<>'unresolved' OR `accepted_row_count`=0),
  CHECK (`outcome`<>'zero_row' OR `row_count`=0),
  CHECK (`outcome`<>'accepted' OR `accepted_row_count`>0),
  CHECK (`outcome` NOT IN ('rejected','ambiguous','duplicate') OR `accepted_row_count`=0)
);

CREATE INDEX IF NOT EXISTS `finance_bank_import_batches_v2_artifact_idx`
ON `finance_bank_import_batches_v2`
  (`financial_account_id`,`artifact_hash`,`parser_name`,`parser_version`,`received_at`);

CREATE INDEX IF NOT EXISTS `finance_bank_import_batches_v2_outcome_idx`
ON `finance_bank_import_batches_v2`
  (`financial_account_id`,`outcome`,`statement_period_start`,`statement_period_end`);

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
  `outcome` text NOT NULL
    CHECK (`outcome` IN ('accepted','rejected','ambiguous','review_required','duplicate','overlap')),
  `outcome_reason_code` text NOT NULL,
  `bank_fact_id` text,
  `related_bank_fact_id` text,
  `created_at` text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`batch_id`) REFERENCES `finance_bank_import_batches_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`related_bank_fact_id`) REFERENCES `finance_bank_facts_v2`(`id`) ON DELETE RESTRICT,
  UNIQUE (`batch_id`,`row_ordinal`),
  CHECK ((`outcome`='accepted')=(`bank_fact_id` IS NOT NULL)),
  CHECK (`outcome`<>'accepted' OR (
    length(trim(COALESCE(`source_row_key`,'')))>0
    AND `source_row_hash` IS NOT NULL
    AND length(trim(COALESCE(`source_identity_key`,'')))>0
  )),
  CHECK (`outcome` NOT IN ('duplicate','overlap') OR `related_bank_fact_id` IS NOT NULL),
  CHECK (`bank_fact_id` IS NULL OR `bank_fact_id` IS NOT `related_bank_fact_id`)
);

CREATE UNIQUE INDEX IF NOT EXISTS `finance_bank_import_rows_v2_identity_unique`
ON `finance_bank_import_rows_v2` (`batch_id`,`source_identity_key`)
WHERE `source_identity_key` IS NOT NULL;

CREATE INDEX IF NOT EXISTS `finance_bank_import_rows_v2_outcome_idx`
ON `finance_bank_import_rows_v2` (`batch_id`,`outcome`,`row_ordinal`);

CREATE INDEX IF NOT EXISTS `finance_bank_import_rows_v2_fact_idx`
ON `finance_bank_import_rows_v2` (`bank_fact_id`)
WHERE `bank_fact_id` IS NOT NULL;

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

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_accepted_account_insert_guard`
BEFORE INSERT ON `finance_bank_import_batches_v2`
WHEN (NEW.accepted_row_count>0 OR NEW.outcome IN ('accepted','zero_row','duplicate','overlap'))
  AND (NEW.financial_account_id IS NULL
    OR NEW.account_resolution_state<>'resolved'
    OR NEW.privacy_class='unresolved')
BEGIN SELECT RAISE(ABORT,'canonical import outcome requires resolved account and privacy'); END;

-- Bank statements create canonical movement truth only when every required
-- provenance field and an offset-aware posting instant are present.
CREATE TRIGGER IF NOT EXISTS `finance_bank_facts_v2_statement_contract_insert_guard`
BEFORE INSERT ON `finance_bank_facts_v2`
WHEN NEW.source_type='bank_statement'
BEGIN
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

-- Row acceptance is a durable receipt that the matching Bank Fact, current
-- artifact evidence, and Finance audit event all exist in the same transaction.
CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_accepted_insert_guard`
BEFORE INSERT ON `finance_bank_import_rows_v2`
WHEN NEW.outcome='accepted'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_facts_v2 fact ON fact.id=NEW.bank_fact_id
    WHERE batch.id=NEW.batch_id
      AND fact.financial_account_id=batch.financial_account_id
      AND fact.source_type='bank_statement'
      AND fact.source_row_key=NEW.source_row_key
      AND fact.source_row_hash=NEW.source_row_hash
      AND fact.source_identity_key=NEW.source_identity_key
      AND fact.parser_name=batch.parser_name
      AND fact.parser_version=batch.parser_version
      AND fact.privacy_class=batch.privacy_class
      AND (fact.source_artifact_hash=batch.artifact_hash
        OR fact.supersedes_bank_fact_id IS NOT NULL)
  ) THEN RAISE(ABORT,'accepted import row requires matching canonical bank fact') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_fact_evidence_v2 evidence ON evidence.bank_fact_id=NEW.bank_fact_id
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

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_duplicate_insert_guard`
BEFORE INSERT ON `finance_bank_import_rows_v2`
WHEN NEW.outcome IN ('duplicate','overlap')
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM finance_bank_import_batches_v2 batch
    JOIN finance_bank_facts_v2 fact ON fact.id=NEW.related_bank_fact_id
    WHERE batch.id=NEW.batch_id
      AND batch.financial_account_id=fact.financial_account_id
      AND (NEW.source_identity_key IS NULL OR NEW.source_identity_key=fact.source_identity_key)
  ) THEN RAISE(ABORT,'duplicate import row requires matching existing Bank Fact') END;
END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_coverage_segments_v2_batch_insert_guard`
BEFORE INSERT ON `finance_bank_coverage_segments_v2`
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM finance_bank_import_batches_v2 batch
    WHERE batch.id=NEW.batch_id
      AND batch.financial_account_id=NEW.financial_account_id
  ) THEN RAISE(ABORT,'coverage segment account must match import batch') END;
  SELECT CASE WHEN NEW.segment_kind='coverage' AND NOT EXISTS (
    SELECT 1 FROM finance_bank_import_batches_v2 batch
    WHERE batch.id=NEW.batch_id
      AND batch.statement_period_start=NEW.period_start
      AND batch.statement_period_end=NEW.period_end
  ) THEN RAISE(ABORT,'coverage segment must match statement period') END;
END;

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

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_immutable`
BEFORE UPDATE ON `finance_bank_import_batches_v2`
BEGIN SELECT RAISE(ABORT,'bank import batch outcome is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_immutable`
BEFORE UPDATE ON `finance_bank_import_rows_v2`
BEGIN SELECT RAISE(ABORT,'bank import row outcome is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_coverage_segments_v2_immutable`
BEFORE UPDATE ON `finance_bank_coverage_segments_v2`
BEGIN SELECT RAISE(ABORT,'bank coverage segment is immutable'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_batches_v2_no_delete`
BEFORE DELETE ON `finance_bank_import_batches_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank import batch'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_import_rows_v2_no_delete`
BEFORE DELETE ON `finance_bank_import_rows_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank import row'); END;

CREATE TRIGGER IF NOT EXISTS `finance_bank_coverage_segments_v2_no_delete`
BEFORE DELETE ON `finance_bank_coverage_segments_v2`
BEGIN SELECT RAISE(ABORT,'hard delete forbidden for bank coverage segment'); END;

CREATE VIEW IF NOT EXISTS `finance_bank_statement_application_gaps_v2` AS
SELECT
  fact.id AS target_id,
  'bank_fact' AS target_kind,
  'missing_import_row' AS gap_code
FROM finance_bank_facts_v2 fact
WHERE fact.source_type='bank_statement'
  AND NOT EXISTS (
    SELECT 1 FROM finance_bank_import_rows_v2 import_row
    WHERE import_row.bank_fact_id=fact.id AND import_row.outcome='accepted'
  )
UNION ALL
SELECT
  batch.id AS target_id,
  'bank_import_batch' AS target_kind,
  'missing_coverage_segment' AS gap_code
FROM finance_bank_import_batches_v2 batch
WHERE batch.outcome IN ('accepted','review_required','zero_row','overlap')
  AND NOT EXISTS (
    SELECT 1 FROM finance_bank_coverage_segments_v2 coverage
    WHERE coverage.batch_id=batch.id AND coverage.segment_kind='coverage'
  );
