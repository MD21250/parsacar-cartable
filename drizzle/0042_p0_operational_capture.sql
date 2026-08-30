-- P0 operational capture: one additive, retry-safe vehicle/task/provider slice.
-- No historical rows are backfilled and no user membership is activated here.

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
  ('p0.provider_work.amount.write','Record known provider-work amounts','financial'),
  ('p0.financial_review.read','Read pending provider-work financial review','financial');

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.workspace.access','p0.vehicle.read','p0.vehicle.intake',
  'p0.work_order.read','p0.work_order.create','p0.work_order.review',
  'p0.evidence.read','p0.evidence.write','p0.provider.read','p0.provider.write',
  'p0.provider_work.read','p0.provider_work.write','p0.provider_work.amount.write',
  'p0.financial_review.read')
WHERE role.id='ROLE-MANAGEMENT' AND role.is_active=1;

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.workspace.access','p0.vehicle.read','p0.vehicle.intake',
  'p0.work_order.read','p0.work_order.create','p0.work_order.review',
  'p0.evidence.read','p0.evidence.write','p0.provider.read','p0.provider.write',
  'p0.provider_work.read','p0.provider_work.write')
WHERE role.id='ROLE-OPERATIONS' AND role.is_active=1;

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.workspace.access','p0.vehicle.read','p0.provider.read',
  'p0.provider_work.read','p0.provider_work.amount.write','p0.financial_review.read')
WHERE role.id='ROLE-FINANCE' AND role.is_active=1;

INSERT OR IGNORE INTO authorization_role_capabilities (role_id,capability_id)
SELECT role.id,capability.id FROM authorization_roles role
JOIN authorization_capabilities capability ON capability.id IN (
  'p0.workspace.access','p0.work_order.assigned.read','p0.work_order.progress',
  'p0.evidence.read','p0.evidence.write')
WHERE role.id='ROLE-TECH-ASSIGNED' AND role.is_active=1;

CREATE TABLE IF NOT EXISTS p0_command_receipts (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  command_type text NOT NULL,
  idempotency_key text NOT NULL,
  request_fingerprint text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed')),
  target_kind text,
  target_id text,
  result_json text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at text,
  UNIQUE (organization_id,command_type,idempotency_key),
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK ((state='pending' AND completed_at IS NULL) OR
         (state='completed' AND target_kind IS NOT NULL AND target_id IS NOT NULL
          AND result_json IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS p0_work_orders (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  assignee_subject_id text NOT NULL,
  due_at text NOT NULL,
  priority text NOT NULL DEFAULT 'عادی' CHECK (priority IN ('عادی','مهم','فوری')),
  status text NOT NULL DEFAULT 'واگذار شده' CHECK (status IN (
    'واگذار شده','در حال انجام','منتظر بررسی','تأیید شده','برگشت برای اصلاح','لغو شده')),
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (assignee_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(title)) BETWEEN 2 AND 180),
  CHECK (length(description)<=3000)
);
CREATE INDEX IF NOT EXISTS p0_work_orders_scope_idx
ON p0_work_orders (organization_id,vehicle_id,ownership_cycle_id,status,due_at);
CREATE INDEX IF NOT EXISTS p0_work_orders_assignee_idx
ON p0_work_orders (assignee_subject_id,status,due_at);

CREATE TRIGGER IF NOT EXISTS p0_work_order_cycle_guard
BEFORE INSERT ON p0_work_orders
WHEN NOT EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id)
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_CYCLE_MISMATCH'); END;

CREATE TABLE IF NOT EXISTS p0_work_order_updates (
  id text PRIMARY KEY NOT NULL,
  work_order_id text NOT NULL,
  progress_percent integer NOT NULL CHECK (progress_percent BETWEEN 0 AND 100),
  result_text text NOT NULL,
  performed_at text NOT NULL,
  recorded_at text NOT NULL,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (work_order_id) REFERENCES p0_work_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(result_text)) BETWEEN 2 AND 3000)
);
CREATE INDEX IF NOT EXISTS p0_work_order_updates_order_idx
ON p0_work_order_updates (work_order_id,recorded_at);

CREATE TABLE IF NOT EXISTS p0_work_order_reviews (
  id text PRIMARY KEY NOT NULL,
  work_order_id text NOT NULL,
  update_id text NOT NULL UNIQUE,
  decision text NOT NULL CHECK (decision IN ('accepted','rejected')),
  note text NOT NULL DEFAULT '',
  reviewed_by_subject_id text NOT NULL,
  reviewed_at text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (work_order_id) REFERENCES p0_work_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (update_id) REFERENCES p0_work_order_updates(id) ON DELETE RESTRICT,
  FOREIGN KEY (reviewed_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(note)<=2000)
);

CREATE TRIGGER IF NOT EXISTS p0_work_order_review_scope_guard
BEFORE INSERT ON p0_work_order_reviews
WHEN NOT EXISTS (SELECT 1 FROM p0_work_order_updates update_row
  WHERE update_row.id=NEW.update_id AND update_row.work_order_id=NEW.work_order_id)
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_REVIEW_MISMATCH'); END;

CREATE TABLE IF NOT EXISTS p0_provider_work (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  provider_party_id text NOT NULL,
  work_description text NOT NULL,
  operational_status text NOT NULL CHECK (operational_status IN (
    'برنامه‌ریزی شده','در حال انجام','انجام شده','لغو شده')),
  performed_at text NOT NULL,
  recorded_at text NOT NULL,
  amount_state text NOT NULL CHECK (amount_state IN ('known','unpriced')),
  amount_rial integer,
  financial_review_state text NOT NULL CHECK (financial_review_state IN ('pending','not_required','resolved')),
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (provider_party_id) REFERENCES contact_entities(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(trim(work_description)) BETWEEN 2 AND 3000),
  CHECK ((amount_state='unpriced' AND amount_rial IS NULL AND financial_review_state='pending') OR
         (amount_state='known' AND typeof(amount_rial)='integer' AND amount_rial>=0
          AND financial_review_state IN ('not_required','resolved')))
);
CREATE INDEX IF NOT EXISTS p0_provider_work_scope_idx
ON p0_provider_work (organization_id,vehicle_id,ownership_cycle_id,financial_review_state);

CREATE TRIGGER IF NOT EXISTS p0_provider_work_cycle_guard
BEFORE INSERT ON p0_provider_work
WHEN NOT EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
  WHERE cycle.id=NEW.ownership_cycle_id AND cycle.vehicle_id=NEW.vehicle_id)
BEGIN SELECT RAISE(ABORT,'P0_PROVIDER_WORK_CYCLE_MISMATCH'); END;

CREATE TABLE IF NOT EXISTS p0_attachment_intents (
  attachment_id text PRIMARY KEY NOT NULL,
  command_receipt_id text NOT NULL UNIQUE,
  organization_id text NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('work_order_update','provider_work')),
  source_id text NOT NULL,
  vehicle_id text NOT NULL,
  ownership_cycle_id text NOT NULL,
  object_key text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  expected_size_bytes integer NOT NULL CHECK (expected_size_bytes BETWEEN 1 AND 10485760),
  expected_content_sha256 text NOT NULL,
  state text NOT NULL DEFAULT 'pending_r2' CHECK (state IN ('pending_r2','available')),
  r2_version text,
  r2_etag text,
  created_by_subject_id text NOT NULL,
  created_at text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  available_at text,
  FOREIGN KEY (command_receipt_id) REFERENCES p0_command_receipts(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT,
  FOREIGN KEY (created_by_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  CHECK (length(expected_content_sha256)=64 AND expected_content_sha256 NOT GLOB '*[^0-9a-f]*'),
  CHECK ((state='pending_r2' AND r2_version IS NULL AND r2_etag IS NULL AND available_at IS NULL) OR
         (state='available' AND r2_version IS NOT NULL AND r2_etag IS NOT NULL AND available_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS p0_attachment_intents_scope_idx
ON p0_attachment_intents (organization_id,vehicle_id,ownership_cycle_id,source_kind,source_id,state);

CREATE TRIGGER IF NOT EXISTS p0_attachment_source_guard
BEFORE INSERT ON p0_attachment_intents
WHEN (NEW.source_kind='work_order_update' AND NOT EXISTS (
    SELECT 1 FROM p0_work_order_updates update_row
    JOIN p0_work_orders work_order ON work_order.id=update_row.work_order_id
    WHERE update_row.id=NEW.source_id AND work_order.vehicle_id=NEW.vehicle_id
      AND work_order.ownership_cycle_id=NEW.ownership_cycle_id
      AND work_order.organization_id=NEW.organization_id))
  OR (NEW.source_kind='provider_work' AND NOT EXISTS (
    SELECT 1 FROM p0_provider_work provider_work
    WHERE provider_work.id=NEW.source_id AND provider_work.vehicle_id=NEW.vehicle_id
      AND provider_work.ownership_cycle_id=NEW.ownership_cycle_id
      AND provider_work.organization_id=NEW.organization_id))
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_SOURCE_MISMATCH'); END;

CREATE TABLE IF NOT EXISTS p0_attachment_integrity (
  attachment_id text PRIMARY KEY NOT NULL,
  content_sha256 text NOT NULL,
  object_key text NOT NULL UNIQUE,
  r2_version text NOT NULL,
  r2_etag text NOT NULL,
  verified_size_bytes integer NOT NULL,
  verified_at text NOT NULL,
  FOREIGN KEY (attachment_id) REFERENCES attachments(id) ON DELETE RESTRICT,
  CHECK (length(content_sha256)=64 AND content_sha256 NOT GLOB '*[^0-9a-f]*')
);

CREATE TABLE IF NOT EXISTS p0_audit_events (
  id text PRIMARY KEY NOT NULL,
  organization_id text NOT NULL,
  actor_subject_id text NOT NULL,
  action text NOT NULL,
  entity_kind text NOT NULL,
  entity_id text NOT NULL,
  vehicle_id text,
  ownership_cycle_id text,
  request_fingerprint text NOT NULL,
  detail_json text NOT NULL DEFAULT '{}',
  recorded_at text NOT NULL,
  FOREIGN KEY (actor_subject_id) REFERENCES people(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT,
  FOREIGN KEY (ownership_cycle_id) REFERENCES vehicle_ownership_cycles(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS p0_audit_events_scope_idx
ON p0_audit_events (organization_id,vehicle_id,ownership_cycle_id,recorded_at);

CREATE TRIGGER IF NOT EXISTS p0_command_receipts_no_delete
BEFORE DELETE ON p0_command_receipts
BEGIN SELECT RAISE(ABORT,'P0_COMMAND_RECEIPT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_work_order_updates_no_delete
BEFORE DELETE ON p0_work_order_updates
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_UPDATE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_work_order_reviews_no_delete
BEFORE DELETE ON p0_work_order_reviews
BEGIN SELECT RAISE(ABORT,'P0_WORK_ORDER_REVIEW_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_provider_work_no_delete
BEFORE DELETE ON p0_provider_work
BEGIN SELECT RAISE(ABORT,'P0_PROVIDER_WORK_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_attachment_intents_no_delete
BEFORE DELETE ON p0_attachment_intents
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_attachment_integrity_immutable
BEFORE UPDATE ON p0_attachment_integrity
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_INTEGRITY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_attachment_integrity_no_delete
BEFORE DELETE ON p0_attachment_integrity
BEGIN SELECT RAISE(ABORT,'P0_ATTACHMENT_INTEGRITY_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_audit_events_immutable
BEFORE UPDATE ON p0_audit_events
BEGIN SELECT RAISE(ABORT,'P0_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS p0_audit_events_no_delete
BEFORE DELETE ON p0_audit_events
BEGIN SELECT RAISE(ABORT,'P0_AUDIT_IMMUTABLE'); END;

-- Unpriced external work remains operationally visible but is not joined into
-- profit views. It blocks closeout both in the application and at D1's atomic
-- receipt boundary until a later, separately approved pricing flow resolves it.
CREATE TRIGGER IF NOT EXISTS p0_unpriced_provider_work_closeout_guard
BEFORE INSERT ON r1_g05_closeout_receipts
WHEN EXISTS (SELECT 1 FROM p0_provider_work provider_work
  WHERE provider_work.ownership_cycle_id=NEW.ownership_cycle_id
    AND provider_work.amount_state='unpriced'
    AND provider_work.financial_review_state='pending'
    AND provider_work.operational_status<>'لغو شده')
BEGIN SELECT RAISE(ABORT,'P0_UNPRICED_PROVIDER_WORK_BLOCKS_CLOSEOUT'); END;

CREATE TRIGGER IF NOT EXISTS p0_provider_work_post_close_guard
BEFORE INSERT ON p0_provider_work
WHEN EXISTS (SELECT 1 FROM r1_g05_closeout_receipts receipt
  WHERE receipt.ownership_cycle_id=NEW.ownership_cycle_id)
BEGIN SELECT RAISE(ABORT,'P0_POST_CLOSE_PROVIDER_WORK_FORBIDDEN'); END;
