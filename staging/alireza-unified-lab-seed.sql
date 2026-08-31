-- Synthetic-only seed for the completely isolated Alireza unified lab.
-- This file must never be applied to Production or to any existing Staging database.
-- Trigger-safe idempotency: membership rows are generated only when absent,
-- so uniqueness / effective-membership guards are never invoked on replay.

INSERT OR IGNORE INTO people (id, full_name, role, access_level, active)
VALUES
  ('lab-alireza-operations', 'علیرضا — آزمایشگاه مستقل', 'فروش و عملیات', 'synthetic-lab', 1),
  ('lab-amir-technical', 'امیر — آزمایشگاه مستقل', 'فنی', 'synthetic-lab', 1),
  ('lab-dariush-technical', 'داریوش — آزمایشگاه مستقل', 'فنی', 'synthetic-lab', 1);

INSERT INTO r1_g05_organization_memberships
  (id, organization_id, subject_id, valid_from, assigned_by_subject_id, reason)
SELECT 'lab-membership-alireza', 'parsacar-alireza-unified-lab', 'lab-alireza-operations', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_organization_memberships WHERE id='lab-membership-alireza');

INSERT INTO r1_g05_organization_memberships
  (id, organization_id, subject_id, valid_from, assigned_by_subject_id, reason)
SELECT 'lab-membership-amir', 'parsacar-alireza-unified-lab', 'lab-amir-technical', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_organization_memberships WHERE id='lab-membership-amir');

INSERT INTO r1_g05_organization_memberships
  (id, organization_id, subject_id, valid_from, assigned_by_subject_id, reason)
SELECT 'lab-membership-dariush', 'parsacar-alireza-unified-lab', 'lab-dariush-technical', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_organization_memberships WHERE id='lab-membership-dariush');

INSERT INTO r1_g05_membership_role_assignments
  (id, membership_id, role_id, valid_from, assigned_by_subject_id, reason)
SELECT 'lab-role-alireza', 'lab-membership-alireza', 'ROLE-OPERATIONS', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_role_assignments WHERE id='lab-role-alireza');

INSERT INTO r1_g05_membership_role_assignments
  (id, membership_id, role_id, valid_from, assigned_by_subject_id, reason)
SELECT 'lab-role-amir', 'lab-membership-amir', 'ROLE-TECH-ASSIGNED', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_role_assignments WHERE id='lab-role-amir');

INSERT INTO r1_g05_membership_role_assignments
  (id, membership_id, role_id, valid_from, assigned_by_subject_id, reason)
SELECT 'lab-role-dariush', 'lab-membership-dariush', 'ROLE-TECH-ASSIGNED', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_role_assignments WHERE id='lab-role-dariush');

INSERT INTO r1_g05_membership_object_scopes
  (id, membership_id, scope_kind, object_id, valid_from, granted_by_subject_id, reason)
SELECT 'lab-scope-alireza', 'lab-membership-alireza', 'organization', 'parsacar-alireza-unified-lab', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes WHERE id='lab-scope-alireza');

INSERT INTO r1_g05_membership_object_scopes
  (id, membership_id, scope_kind, object_id, valid_from, granted_by_subject_id, reason)
SELECT 'lab-scope-amir', 'lab-membership-amir', 'organization', 'parsacar-alireza-unified-lab', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes WHERE id='lab-scope-amir');

INSERT INTO r1_g05_membership_object_scopes
  (id, membership_id, scope_kind, object_id, valid_from, granted_by_subject_id, reason)
SELECT 'lab-scope-dariush', 'lab-membership-dariush', 'organization', 'parsacar-alireza-unified-lab', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'
WHERE NOT EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes WHERE id='lab-scope-dariush');
