-- Additive provider-work referral details. Existing records remain untouched.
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

CREATE INDEX IF NOT EXISTS p0_provider_work_details_schedule_idx
ON p0_provider_work_details (referred_at,expected_completion_at);

CREATE TRIGGER IF NOT EXISTS p0_provider_work_details_no_delete
BEFORE DELETE ON p0_provider_work_details
BEGIN SELECT RAISE(ABORT,'P0_PROVIDER_WORK_DETAILS_IMMUTABLE'); END;
