-- Pilot Operations data-safety overlay.
-- Additive only: no historical rewrite, destructive DDL, or credential data.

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
CREATE INDEX IF NOT EXISTS p0_attachment_lifecycle_state_idx
ON p0_attachment_lifecycle (lifecycle_state,updated_at);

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

CREATE TRIGGER IF NOT EXISTS p0_attachment_lifecycle_no_delete
BEFORE DELETE ON p0_attachment_lifecycle
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_LIFECYCLE_NO_HARD_DELETE'); END;

CREATE TRIGGER IF NOT EXISTS p0_record_lifecycle_no_delete
BEFORE DELETE ON p0_record_lifecycle
BEGIN SELECT RAISE(ABORT,'P0_RECORD_LIFECYCLE_NO_HARD_DELETE'); END;

CREATE TRIGGER IF NOT EXISTS pilot_release_receipts_immutable_update
BEFORE UPDATE ON pilot_release_receipts
BEGIN SELECT RAISE(ABORT,'PILOT_RELEASE_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER IF NOT EXISTS pilot_release_receipts_immutable_delete
BEFORE DELETE ON pilot_release_receipts
BEGIN SELECT RAISE(ABORT,'PILOT_RELEASE_RECEIPT_IMMUTABLE'); END;

