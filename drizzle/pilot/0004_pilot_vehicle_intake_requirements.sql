-- Additive intake fields for the mobile vehicle-entry workflow.
-- Retry-safe and data-preserving: existing intake rows remain valid and untouched.

CREATE TABLE IF NOT EXISTS p0_vehicle_intake_details (
  intake_id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  vehicle_type_code text NOT NULL CHECK (vehicle_type_code IN (
    'nissan_pickup','roniz','zamyad_rich','foton_tunland_automatic',
    'kmc_t8','kmc_t9','nissan_single_cab_4wd','other')),
  vehicle_type_label text NOT NULL,
  description text,
  insurance_expires_on text,
  fuel_card_pin text,
  technical_inspection_expires_on text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (intake_id) REFERENCES p0_vehicle_intakes_v2(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(vehicle_type_label)) BETWEEN 2 AND 160),
  CHECK (description IS NULL OR length(description)<=3000),
  CHECK (insurance_expires_on IS NULL OR insurance_expires_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK (technical_inspection_expires_on IS NULL OR technical_inspection_expires_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK (fuel_card_pin IS NULL OR (length(fuel_card_pin)=4 AND fuel_card_pin NOT GLOB '*[^0-9]*'))
);

CREATE INDEX IF NOT EXISTS p0_vehicle_intake_details_org_idx
  ON p0_vehicle_intake_details (organization_id,intake_id);

CREATE TRIGGER IF NOT EXISTS p0_vehicle_intake_details_scope_guard
BEFORE INSERT ON p0_vehicle_intake_details
WHEN NOT EXISTS (SELECT 1 FROM p0_vehicle_intakes_v2 intake
  WHERE intake.id=NEW.intake_id AND intake.organization_id=NEW.organization_id
    AND intake.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'P0_VEHICLE_INTAKE_DETAIL_SCOPE_MISMATCH'); END;

CREATE TRIGGER IF NOT EXISTS p0_vehicle_intake_details_no_delete
BEFORE DELETE ON p0_vehicle_intake_details
BEGIN SELECT RAISE(ABORT,'P0_VEHICLE_INTAKE_DETAIL_NO_HARD_DELETE'); END;
