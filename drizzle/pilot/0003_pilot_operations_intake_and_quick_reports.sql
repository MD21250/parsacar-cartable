-- Pilot operations intake details, media, and quick daily reports.
-- Additive and retry-safe: no existing table or business row is rewritten.

CREATE TABLE IF NOT EXISTS p0_vehicle_intakes_v2 (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  operational_reference text NOT NULL,
  business_date text NOT NULL,
  occurred_at_utc text,
  time_provided integer NOT NULL DEFAULT 0 CHECK (time_provided IN (0,1)),
  other_document_note text,
  other_belonging_note text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at text,
  deleted_by_subject_id text,
  UNIQUE (organization_id,vehicle_id,ownership_cycle_id),
  UNIQUE (organization_id,operational_reference),
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (deleted_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((time_provided=1 AND occurred_at_utc IS NOT NULL) OR (time_provided=0 AND occurred_at_utc IS NULL)),
  CHECK ((deleted_at IS NULL AND deleted_by_subject_id IS NULL) OR (deleted_at IS NOT NULL AND deleted_by_subject_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_vehicle_intake_items (
  id text PRIMARY KEY NOT NULL,
  intake_id text NOT NULL,
  organization_id text NOT NULL,
  category text NOT NULL CHECK (category IN ('document','belonging')),
  item_code text NOT NULL,
  item_label text NOT NULL,
  note text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at text,
  deleted_by_subject_id text,
  UNIQUE (intake_id,category,item_code),
  FOREIGN KEY (intake_id) REFERENCES p0_vehicle_intakes_v2(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (deleted_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((deleted_at IS NULL AND deleted_by_subject_id IS NULL) OR (deleted_at IS NOT NULL AND deleted_by_subject_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_quick_reports (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  author_subject_id text NOT NULL,
  business_date text NOT NULL,
  occurred_at_utc text,
  time_provided integer NOT NULL DEFAULT 0 CHECK (time_provided IN (0,1)),
  report_text text NOT NULL,
  status text NOT NULL DEFAULT 'نیازمند تکمیل' CHECK (status IN ('نیازمند تکمیل','تکمیل‌شده')),
  created_by_subject_id text NOT NULL,
  updated_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at text,
  deleted_by_subject_id text,
  FOREIGN KEY (author_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (deleted_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(report_text)) BETWEEN 2 AND 5000),
  CHECK ((time_provided=1 AND occurred_at_utc IS NOT NULL) OR (time_provided=0 AND occurred_at_utc IS NULL)),
  CHECK ((deleted_at IS NULL AND deleted_by_subject_id IS NULL) OR (deleted_at IS NOT NULL AND deleted_by_subject_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_quick_report_links (
  id text PRIMARY KEY NOT NULL,
  report_id text NOT NULL,
  organization_id text NOT NULL,
  entity_kind text NOT NULL CHECK (entity_kind IN ('vehicle','person','work_order','provider')),
  entity_id text NOT NULL,
  vehicle_id text,
  ownership_cycle_id text,
  linked_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at text,
  deleted_by_subject_id text,
  UNIQUE (report_id,entity_kind,entity_id),
  FOREIGN KEY (report_id) REFERENCES p0_quick_reports(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (linked_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (deleted_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((vehicle_id IS NULL AND ownership_cycle_id IS NULL) OR (vehicle_id IS NOT NULL AND ownership_cycle_id IS NOT NULL)),
  CHECK ((deleted_at IS NULL AND deleted_by_subject_id IS NULL) OR (deleted_at IS NOT NULL AND deleted_by_subject_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_operation_files (
  id text PRIMARY KEY NOT NULL,
  command_receipt_id text NOT NULL UNIQUE,
  organization_id text NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('vehicle_intake','quick_report')),
  source_id text NOT NULL,
  vehicle_id text,
  ownership_cycle_id text,
  object_key text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 52428800),
  content_sha256 text NOT NULL,
  state text NOT NULL DEFAULT 'pending_r2' CHECK (state IN ('pending_r2','available')),
  r2_version text,
  r2_etag text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  available_at text,
  deleted_at text,
  deleted_by_subject_id text,
  FOREIGN KEY (command_receipt_id) REFERENCES p0_command_receipts(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (deleted_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(content_sha256)=64 AND content_sha256 NOT GLOB '*[^0-9a-f]*'),
  CHECK ((state='pending_r2' AND r2_version IS NULL AND r2_etag IS NULL AND available_at IS NULL)
    OR (state='available' AND r2_version IS NOT NULL AND r2_etag IS NOT NULL AND available_at IS NOT NULL)),
  CHECK ((deleted_at IS NULL AND deleted_by_subject_id IS NULL) OR (deleted_at IS NOT NULL AND deleted_by_subject_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS p0_vehicle_intakes_v2_vehicle_idx
  ON p0_vehicle_intakes_v2 (organization_id,vehicle_id,ownership_cycle_id,deleted_at);
CREATE INDEX IF NOT EXISTS p0_quick_reports_author_idx
  ON p0_quick_reports (organization_id,author_subject_id,status,created_at);
CREATE INDEX IF NOT EXISTS p0_quick_report_links_report_idx
  ON p0_quick_report_links (report_id,deleted_at);
CREATE INDEX IF NOT EXISTS p0_operation_files_source_idx
  ON p0_operation_files (organization_id,source_kind,source_id,state,deleted_at);

CREATE TRIGGER IF NOT EXISTS p0_vehicle_intake_cycle_guard
BEFORE INSERT ON p0_vehicle_intakes_v2
WHEN NOT EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id)
BEGIN SELECT RAISE(ABORT,'P0_VEHICLE_INTAKE_CYCLE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS p0_quick_reports_no_delete
BEFORE DELETE ON p0_quick_reports
BEGIN SELECT RAISE(ABORT,'P0_QUICK_REPORT_NO_HARD_DELETE'); END;

CREATE TRIGGER IF NOT EXISTS p0_operation_files_no_delete
BEFORE DELETE ON p0_operation_files
BEGIN SELECT RAISE(ABORT,'P0_OPERATION_FILE_NO_HARD_DELETE'); END;

CREATE TRIGGER IF NOT EXISTS p0_operation_file_source_guard
BEFORE INSERT ON p0_operation_files
WHEN (NEW.source_kind='vehicle_intake' AND NOT EXISTS (
    SELECT 1 FROM p0_vehicle_intakes_v2 intake WHERE intake.id=NEW.source_id
      AND intake.organization_id=NEW.organization_id AND intake.vehicle_id=NEW.vehicle_id
      AND intake.ownership_cycle_id=NEW.ownership_cycle_id AND intake.deleted_at IS NULL))
 OR (NEW.source_kind='quick_report' AND NOT EXISTS (
    SELECT 1 FROM p0_quick_reports report WHERE report.id=NEW.source_id
      AND report.organization_id=NEW.organization_id AND report.deleted_at IS NULL
      AND NEW.vehicle_id IS NULL AND NEW.ownership_cycle_id IS NULL))
BEGIN SELECT RAISE(ABORT,'P0_OPERATION_FILE_SOURCE_MISMATCH'); END;

INSERT OR IGNORE INTO authorization_capabilities (id,description,sensitivity) VALUES
  ('p0.intake.details.read','Read scoped vehicle intake details','normal'),
  ('p0.intake.details.write','Record scoped vehicle intake details','normal'),
  ('p0.quick_report.read','Read organization-scoped operational quick reports','normal'),
  ('p0.quick_report.write','Create operational quick reports','normal'),
  ('p0.quick_report.link','Link quick reports to authorized organization entities','normal'),
  ('p0.operation_file.read','Read scoped intake and report files','normal'),
  ('p0.operation_file.write','Upload scoped intake and report files','normal');

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.intake.details.read','p0.intake.details.write',
  'p0.quick_report.read','p0.quick_report.write','p0.quick_report.link',
  'p0.operation_file.read','p0.operation_file.write')
WHERE role.id='ROLE-OPERATIONS' AND role.is_active=1;
