-- Database-level guards for temporal plate/alias identity.
-- Intervals use half-open semantics: [valid_from, valid_to).

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_plate_assignments_one_active_per_vehicle_idx`
ON `vehicle_plate_assignments` (`vehicle_id`)
WHERE `valid_to` IS NULL AND `status`='فعال';

CREATE UNIQUE INDEX IF NOT EXISTS `vehicle_operational_aliases_one_active_alias_idx`
ON `vehicle_operational_aliases` (`alias`)
WHERE `valid_to` IS NULL AND `status`='فعال';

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
