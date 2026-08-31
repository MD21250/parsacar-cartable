-- Synthetic-only seed for the completely isolated Alireza unified lab.
-- This file must never be applied to Production or to any existing Staging database.

INSERT OR IGNORE INTO people (id, full_name, role, access_level, active)
VALUES
  ('lab-alireza-operations', 'علیرضا — آزمایشگاه مستقل', 'فروش و عملیات', 'synthetic-lab', 1),
  ('lab-amir-technical', 'امیر — آزمایشگاه مستقل', 'فنی', 'synthetic-lab', 1),
  ('lab-dariush-technical', 'داریوش — آزمایشگاه مستقل', 'فنی', 'synthetic-lab', 1);

INSERT OR IGNORE INTO r1_g05_organization_memberships
  (id, organization_id, subject_id, valid_from, assigned_by_subject_id, reason)
VALUES
  ('lab-membership-alireza', 'parsacar-alireza-unified-lab', 'lab-alireza-operations', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'),
  ('lab-membership-amir', 'parsacar-alireza-unified-lab', 'lab-amir-technical', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'),
  ('lab-membership-dariush', 'parsacar-alireza-unified-lab', 'lab-dariush-technical', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab');

INSERT OR IGNORE INTO r1_g05_membership_role_assignments
  (id, membership_id, role_id, valid_from, assigned_by_subject_id, reason)
VALUES
  ('lab-role-alireza', 'lab-membership-alireza', 'ROLE-OPERATIONS', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'),
  ('lab-role-amir', 'lab-membership-amir', 'ROLE-TECH-ASSIGNED', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'),
  ('lab-role-dariush', 'lab-membership-dariush', 'ROLE-TECH-ASSIGNED', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab');

INSERT OR IGNORE INTO r1_g05_membership_object_scopes
  (id, membership_id, scope_kind, object_id, valid_from, granted_by_subject_id, reason)
VALUES
  ('lab-scope-alireza', 'lab-membership-alireza', 'organization', 'parsacar-alireza-unified-lab', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'),
  ('lab-scope-amir', 'lab-membership-amir', 'organization', 'parsacar-alireza-unified-lab', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab'),
  ('lab-scope-dariush', 'lab-membership-dariush', 'organization', 'parsacar-alireza-unified-lab', '2026-08-31T00:00:00.000Z', 'lab-bootstrap', 'isolated synthetic lab');
