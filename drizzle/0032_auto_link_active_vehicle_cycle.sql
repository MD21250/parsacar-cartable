-- Attach vehicle-linked records only when their business occurrence date selects
-- exactly one ownership cycle. Recording time and the currently active cycle are
-- not evidence for historical records; unresolved rows remain integrity gaps.

CREATE TRIGGER IF NOT EXISTS `vehicle_deals_active_cycle_insert_link`
AFTER INSERT ON `vehicle_deals`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO vehicle_deal_cycles (deal_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.deal_date)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.deal_date)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.deal_date)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.deal_date)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_expenses_active_cycle_insert_link`
AFTER INSERT ON `vehicle_expenses`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO vehicle_expense_cycles (expense_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id AND NEW.expense_date IS NOT NULL
    AND date(NEW.expense_date)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.expense_date)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.expense_date)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.expense_date)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `supplier_invoices_active_cycle_insert_link`
AFTER INSERT ON `supplier_invoices`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO supplier_invoice_cycles (invoice_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.invoice_date)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.invoice_date)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.invoice_date)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.invoice_date)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `inventory_movements_active_cycle_insert_link`
AFTER INSERT ON `inventory_movements`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO inventory_movement_cycles (movement_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.created_at)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.created_at)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.created_at)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.created_at)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `financial_claims_active_cycle_insert_link`
AFTER INSERT ON `financial_claims`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO financial_claim_cycles (claim_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.claimed_on)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.claimed_on)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.claimed_on)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.claimed_on)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `domain_records_active_cycle_insert_link`
AFTER INSERT ON `domain_records`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.occurred_on)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.occurred_on)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.occurred_on)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.occurred_on)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `vehicle_movements_active_cycle_insert_link`
AFTER INSERT ON `vehicle_movements`
BEGIN
  INSERT OR IGNORE INTO vehicle_movement_cycles (movement_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.created_at)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.created_at)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.created_at)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.created_at)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `tasks_active_cycle_insert_link`
AFTER INSERT ON `tasks`
WHEN NEW.vehicle_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO task_cycles (task_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.created_at)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.created_at)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.created_at)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.created_at)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `legal_obligations_active_cycle_insert_link`
AFTER INSERT ON `legal_obligations`
BEGIN
  INSERT OR IGNORE INTO legal_obligation_cycles (legal_obligation_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.created_at)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.created_at)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.created_at)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.created_at)<=date(c.closed_on)));
END;

CREATE TRIGGER IF NOT EXISTS `sales_operations_active_cycle_insert_link`
AFTER INSERT ON `sales_operations`
BEGIN
  INSERT OR IGNORE INTO sales_operation_cycles (sales_operation_id,ownership_cycle_id)
  SELECT NEW.id,id FROM vehicle_ownership_cycles
  WHERE vehicle_id=NEW.vehicle_id
    AND date(NEW.created_at)>=date(opened_on)
    AND (closed_on IS NULL OR date(NEW.created_at)<=date(closed_on))
    AND 1=(SELECT COUNT(*) FROM vehicle_ownership_cycles c
      WHERE c.vehicle_id=NEW.vehicle_id AND date(NEW.created_at)>=date(c.opened_on)
        AND (c.closed_on IS NULL OR date(NEW.created_at)<=date(c.closed_on)));
END;

CREATE VIEW IF NOT EXISTS `vehicle_cycle_link_mismatches_v21` AS
SELECT 'vehicle_deal' AS entity_type,d.id AS entity_id,d.vehicle_id,c.vehicle_id AS cycle_vehicle_id,x.ownership_cycle_id
FROM vehicle_deals d JOIN vehicle_deal_cycles x ON x.deal_id=d.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE d.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'supplier_invoice',i.id,i.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM supplier_invoices i JOIN supplier_invoice_cycles x ON x.invoice_id=i.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE i.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'vehicle_expense',CAST(e.id AS TEXT),e.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM vehicle_expenses e JOIN vehicle_expense_cycles x ON x.expense_id=e.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE e.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'inventory_movement',CAST(m.id AS TEXT),m.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM inventory_movements m JOIN inventory_movement_cycles x ON x.movement_id=m.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE m.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'financial_claim',f.id,f.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM financial_claims f JOIN financial_claim_cycles x ON x.claim_id=f.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE f.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'domain_record',d.id,d.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM domain_records d JOIN domain_record_cycles x ON x.domain_record_id=d.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE d.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'vehicle_movement',CAST(m.id AS TEXT),m.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM vehicle_movements m JOIN vehicle_movement_cycles x ON x.movement_id=m.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE m.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'task',CAST(t.id AS TEXT),t.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM tasks t JOIN task_cycles x ON x.task_id=t.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE t.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'legal_obligation',CAST(l.id AS TEXT),l.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM legal_obligations l JOIN legal_obligation_cycles x ON x.legal_obligation_id=l.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE l.vehicle_id<>c.vehicle_id
UNION ALL
SELECT 'sales_operation',CAST(s.id AS TEXT),s.vehicle_id,c.vehicle_id,x.ownership_cycle_id
FROM sales_operations s JOIN sales_operation_cycles x ON x.sales_operation_id=s.id JOIN vehicle_ownership_cycles c ON c.id=x.ownership_cycle_id
WHERE s.vehicle_id<>c.vehicle_id;
