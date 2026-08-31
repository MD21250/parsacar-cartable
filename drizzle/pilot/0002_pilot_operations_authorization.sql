-- Parsacar Operations pilot reference authorization.
-- Reference data only: no account, membership, session, vehicle, or business data.

INSERT OR IGNORE INTO authorization_roles (id,label_fa,is_active) VALUES
  ('ROLE-OPERATIONS','عملیات',1),
  ('ROLE-TECH-ASSIGNED','فنی تخصیص‌یافته',1);

INSERT OR IGNORE INTO authorization_capabilities (id,description,sensitivity) VALUES
  ('p0.workspace.access','Access the operational capture workspace','normal'),
  ('p0.vehicle.read','Read scoped vehicle and ownership-cycle context','normal'),
  ('p0.vehicle.intake','Find or create a canonical vehicle and active cycle','normal'),
  ('p0.work_order.read','Read scoped operational work orders','normal'),
  ('p0.work_order.create','Create and assign operational work orders','normal'),
  ('p0.work_order.assigned.read','Read only work assigned to the current subject','normal'),
  ('p0.work_order.progress','Record progress on assigned work','normal'),
  ('p0.work_order.review','Accept or reject submitted work','manager_private'),
  ('p0.evidence.read','Read scoped operational evidence','normal'),
  ('p0.evidence.write','Attach scoped operational evidence','normal'),
  ('p0.provider.read','Read canonical provider choices','normal'),
  ('p0.provider.write','Create canonical provider choices','normal'),
  ('p0.provider_work.read','Read scoped provider work without implied pricing','normal'),
  ('p0.provider_work.write','Record scoped provider work','normal'),
  ('r1.g02.inventory.read','Read physical inventory and permitted reconciliation','normal'),
  ('r1.g02.inventory.receive','Receive physical inventory for an ownership cycle','normal'),
  ('r1.g02.inventory.install','Install inventory on an ownership cycle','normal'),
  ('r1.g02.inventory.return','Return installed inventory to usable stock','normal');

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.workspace.access','p0.vehicle.read','p0.vehicle.intake',
  'p0.work_order.read','p0.work_order.create','p0.work_order.progress','p0.work_order.review',
  'p0.evidence.read','p0.evidence.write','p0.provider.read','p0.provider.write',
  'p0.provider_work.read','p0.provider_work.write',
  'r1.g02.inventory.read','r1.g02.inventory.receive','r1.g02.inventory.install','r1.g02.inventory.return')
WHERE role.id='ROLE-OPERATIONS' AND role.is_active=1;

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.workspace.access','p0.work_order.assigned.read','p0.work_order.progress',
  'p0.evidence.read','p0.evidence.write')
WHERE role.id='ROLE-TECH-ASSIGNED' AND role.is_active=1;
