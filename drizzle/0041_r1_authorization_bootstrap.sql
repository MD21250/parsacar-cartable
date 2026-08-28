-- R1 cutover candidate: canonical role and capability reference data.
-- Additive, conflict-safe, and safe to replay. This migration deliberately
-- creates no memberships, assignments, sessions, scopes, or Production users.

INSERT OR IGNORE INTO authorization_roles (id,label_fa,is_active) VALUES
  ('ROLE-MANAGEMENT','مدیریت',1),
  ('ROLE-FINANCE','مالی',1),
  ('ROLE-OPERATIONS','عملیات',1),
  ('ROLE-TECH-ASSIGNED','فنی تخصیص‌یافته',1),
  ('ROLE-SELF-SERVICE','خدمت شخصی',1);

INSERT OR IGNORE INTO authorization_capabilities (id,description,sensitivity) VALUES
  ('r1.workspace.access','Access the canonical role workspace','normal'),
  ('r1.g05.access','Access the connected R1 financial spine','normal'),
  ('r1.g05.event.create','Create canonical operational events','normal'),
  ('r1.g05.event.read','Read canonical operational events','normal'),
  ('r1.g05.event.correct','Correct canonical operational events','normal'),
  ('r1.g05.event.assign_any','Assign canonical events beyond self','manager_private'),
  ('r1.g05.attachment.operational.write','Write operational attachments','normal'),
  ('r1.g05.attachment.operational.read','Read operational attachments','normal'),
  ('r1.g05.attachment.financial.write','Write financial attachments','financial'),
  ('r1.g05.attachment.financial.read','Read financial attachments','financial'),
  ('r1.g05.finance.write','Write Financial Spine facts','financial'),
  ('r1.g05.finance.read','Read Financial Spine amounts','financial'),
  ('r1.g05.closeout.create','Create ownership-cycle closeout','financial');

-- Workspace access is intentionally separate from feature access. Technical
-- Assigned and Self Service receive only the safe workspace shell.
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id='r1.workspace.access'
WHERE role.id IN ('ROLE-MANAGEMENT','ROLE-FINANCE','ROLE-OPERATIONS',
  'ROLE-TECH-ASSIGNED','ROLE-SELF-SERVICE') AND role.is_active=1;

-- G01: Management owns acquisition; Finance and Operations can use the
-- authorized dossier, without broadening Technical/Self access.
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g01.access','r1.g01.dossier.read','r1.g01.asset.acquire')
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g01.access','r1.g01.dossier.read')
WHERE role.id IN ('ROLE-FINANCE','ROLE-OPERATIONS') AND role.is_active=1;

-- G02: Operations owns inventory mutation; Management/Finance are read-only.
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g02.inventory.read','r1.g02.inventory.receive',
    'r1.g02.inventory.install','r1.g02.inventory.return')
WHERE role.id='ROLE-OPERATIONS' AND role.is_active=1;
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id='r1.g02.inventory.read'
WHERE role.id IN ('ROLE-MANAGEMENT','ROLE-FINANCE') AND role.is_active=1;

-- G03: financial-only mutation; Management may reconcile read-only.
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g03.finance.read','r1.g03.finance.write')
WHERE role.id='ROLE-FINANCE' AND role.is_active=1;
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id='r1.g03.finance.read'
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;

-- G04: Finance owns transfer mutation; Management receives read/reconcile.
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g04.transfer.read','r1.g04.transfer.create',
    'r1.g04.transfer.correct','r1.g04.transfer.reverse','r1.g04.transfer.reconcile')
WHERE role.id='ROLE-FINANCE' AND role.is_active=1;
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g04.transfer.read','r1.g04.transfer.reconcile')
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;

-- G05: financial amounts never reach Operations, Technical Assigned or Self.
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g05.access','r1.g05.event.read',
    'r1.g05.event.assign_any','r1.g05.attachment.operational.read',
    'r1.g05.attachment.financial.read','r1.g05.finance.read',
    'r1.g05.closeout.create')
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g05.access','r1.g05.event.read',
    'r1.g05.attachment.operational.read','r1.g05.attachment.financial.read',
    'r1.g05.attachment.financial.write','r1.g05.finance.read',
    'r1.g05.finance.write')
WHERE role.id='ROLE-FINANCE' AND role.is_active=1;
INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id
FROM authorization_roles role
JOIN authorization_capabilities capability
  ON capability.id IN ('r1.g05.access','r1.g05.event.create',
    'r1.g05.event.read','r1.g05.event.correct',
    'r1.g05.attachment.operational.read','r1.g05.attachment.operational.write')
WHERE role.id='ROLE-OPERATIONS' AND role.is_active=1;
