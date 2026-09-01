-- Additive, retry-safe metadata for extensible Iranian plate classifications.
-- Existing assignments stay valid; callers infer "personal" when no profile exists.

CREATE TABLE IF NOT EXISTS vehicle_plate_assignment_profiles (
  plate_assignment_id text PRIMARY KEY NOT NULL,
  plate_type_code text NOT NULL,
  plate_type_label text NOT NULL,
  jurisdiction_code text NOT NULL DEFAULT 'IR',
  created_by_subject_id text,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (plate_assignment_id) REFERENCES vehicle_plate_assignments(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(plate_type_code)) BETWEEN 2 AND 40),
  CHECK (length(trim(plate_type_label)) BETWEEN 2 AND 80),
  CHECK (jurisdiction_code='IR')
);

CREATE INDEX IF NOT EXISTS vehicle_plate_assignment_profiles_type_idx
  ON vehicle_plate_assignment_profiles (plate_type_code,plate_assignment_id);

CREATE TRIGGER IF NOT EXISTS vehicle_plate_assignment_profiles_no_delete
BEFORE DELETE ON vehicle_plate_assignment_profiles
BEGIN SELECT RAISE(ABORT,'VEHICLE_PLATE_ASSIGNMENT_PROFILE_NO_HARD_DELETE'); END;
