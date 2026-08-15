function cleanText(value, maxLength = 1200) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function jsonError(message, status = 400, extra = {}) {
  return Response.json({ error: message, ...extra }, { status, headers: { "cache-control": "no-store" } });
}

const RESOLVED_PLATE_STATUSES = new Set(["انجام‌شده", "نیاز ندارد"]);
const RESOLVED_LEGAL_STATUSES = new Set(["تسویه‌شده", "لغوشده"]);
const RESOLVED_DEAL_STATUSES = new Set(["تکمیل‌شده", "لغوشده"]);

async function selectOwnershipCycle(env, vehicleId, requestedCycleId = null) {
  if (requestedCycleId) {
    return env.DB.prepare(`SELECT * FROM vehicle_ownership_cycles WHERE id=? AND vehicle_id=?`)
      .bind(requestedCycleId, vehicleId).first();
  }
  return env.DB.prepare(`SELECT * FROM vehicle_ownership_cycles
    WHERE vehicle_id=?
    ORDER BY CASE WHEN closed_on IS NULL AND status='فعال' THEN 0 ELSE 1 END, cycle_number DESC
    LIMIT 1`).bind(vehicleId).first();
}

async function ensureCompatibilityCycle(env, vehicle, profile) {
  const existing = await selectOwnershipCycle(env, vehicle.id);
  if (existing) return existing;

  const cycleId = `RUNTIME-COMPAT-${vehicle.id}`;
  const openedOn = String(vehicle.created_at || new Date().toISOString()).slice(0, 10);
  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare(`INSERT OR IGNORE INTO vehicle_ownership_cycles
      (id,vehicle_id,cycle_number,cycle_type,opened_on,status,notes,created_by_user_id,created_by)
      VALUES (?,?,1,'میراثی',?,'فعال','Compatibility cycle created for a pre-v21 runtime vehicle',?,?)`)
      .bind(cycleId, vehicle.id, openedOn, profile.id, profile.fullName),
    env.DB.prepare(`INSERT OR IGNORE INTO vehicle_deal_cycles (deal_id,ownership_cycle_id)
      SELECT id,? FROM vehicle_deals WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO vehicle_expense_cycles (expense_id,ownership_cycle_id)
      SELECT id,? FROM vehicle_expenses WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO supplier_invoice_cycles (invoice_id,ownership_cycle_id)
      SELECT id,? FROM supplier_invoices WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO inventory_movement_cycles (movement_id,ownership_cycle_id)
      SELECT id,? FROM inventory_movements WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO financial_claim_cycles (claim_id,ownership_cycle_id)
      SELECT id,? FROM financial_claims WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id)
      SELECT id,? FROM domain_records WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO vehicle_movement_cycles (movement_id,ownership_cycle_id)
      SELECT id,? FROM vehicle_movements WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO task_cycles (task_id,ownership_cycle_id)
      SELECT id,? FROM tasks WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO legal_obligation_cycles (legal_obligation_id,ownership_cycle_id)
      SELECT id,? FROM legal_obligations WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT OR IGNORE INTO sales_operation_cycles (sales_operation_id,ownership_cycle_id)
      SELECT id,? FROM sales_operations WHERE vehicle_id=?`).bind(cycleId, vehicle.id),
    env.DB.prepare(`INSERT INTO audit_logs
      (actor,action,entity_type,entity_id,after_json,requires_approval,approved_by)
      VALUES (?,?,?,?,?,0,?)`).bind(
        profile.fullName,
        "ایجاد Compatibility Cycle برای رکورد Legacy",
        "vehicle_ownership_cycle",
        cycleId,
        JSON.stringify({ vehicleId: vehicle.id, openedOn, reason: "runtime-pre-v21-write-path", createdAt: now }),
        profile.fullName,
      ),
  ];
  await env.DB.batch(statements);
  return selectOwnershipCycle(env, vehicle.id, cycleId);
}

async function loadClosureState(env, vehicleId, requestedCycleId = null) {
  const vehicle = await env.DB.prepare("SELECT * FROM vehicles WHERE id=?").bind(vehicleId).first();
  if (!vehicle) return { vehicle: null };

  const ownershipCycle = await selectOwnershipCycle(env, vehicleId, requestedCycleId);
  if (!ownershipCycle) return { vehicle, ownershipCycle: null };

  const existingClosure = await env.DB.prepare(`SELECT * FROM vehicle_cycle_closures_v21 WHERE ownership_cycle_id=?`)
    .bind(ownershipCycle.id).first();
  if (existingClosure) return { vehicle, ownershipCycle, existingClosure };

  const saleDeal = await env.DB.prepare(`SELECT d.* FROM vehicle_deals d
    JOIN vehicle_deal_cycles dc ON dc.deal_id=d.id
    WHERE dc.ownership_cycle_id=? AND d.deal_kind='فروش خودرو'
    ORDER BY d.deal_date DESC,d.created_at DESC LIMIT 1`).bind(ownershipCycle.id).first();

  const handover = await env.DB.prepare(`SELECT m.id,m.to_location,m.handed_to,m.created_at
    FROM vehicle_movements m
    JOIN vehicle_movement_cycles mc ON mc.movement_id=m.id
    JOIN vehicle_movement_contexts c ON c.movement_id=m.id
    WHERE mc.ownership_cycle_id=? AND c.direction='تحویل به مشتری'
    ORDER BY m.id DESC LIMIT 1`).bind(ownershipCycle.id).first();

  const salesOperation = await env.DB.prepare(`SELECT s.* FROM sales_operations s
    JOIN sales_operation_cycles sc ON sc.sales_operation_id=s.id
    WHERE sc.ownership_cycle_id=? ORDER BY s.id DESC LIMIT 1`).bind(ownershipCycle.id).first();

  const legalRows = await env.DB.prepare(`SELECT l.id,l.obligation_type,l.status,l.due_at
    FROM legal_obligations l
    JOIN legal_obligation_cycles lc ON lc.legal_obligation_id=l.id
    WHERE lc.ownership_cycle_id=? ORDER BY l.id`).bind(ownershipCycle.id).all();
  const openLegalObligations = legalRows.results.filter((row) => !RESOLVED_LEGAL_STATUSES.has(String(row.status || "")));

  let dealObligations = [];
  let openDealObligations = [];
  let reconciledRial = 0;
  if (saleDeal) {
    const obligationRows = await env.DB.prepare(`SELECT id,obligation_text,status
      FROM deal_obligations WHERE deal_id=? ORDER BY created_at,id`).bind(saleDeal.id).all();
    dealObligations = obligationRows.results;
    openDealObligations = dealObligations.filter((row) => !RESOLVED_DEAL_STATUSES.has(String(row.status || "")));

    const reconciliation = await env.DB.prepare(`SELECT COALESCE(SUM(l.applied_amount_rial),0) AS reconciled_rial
      FROM financial_reconciliation_links l
      JOIN finance_transactions t ON t.id=l.finance_transaction_id
      WHERE l.source_entity_type='vehicle_deal' AND l.source_entity_id=?
        AND l.match_state<>'لغوشده'
        AND t.bank_status='قطعی طبق بانک'
        AND t.review_status='تأییدشده'
        AND t.source_type='صورت‌حساب بانکی'`).bind(saleDeal.id).first();
    reconciledRial = Number(reconciliation?.reconciled_rial || 0);
  }

  return {
    vehicle,
    ownershipCycle,
    existingClosure: null,
    saleDeal,
    handover,
    salesOperation,
    legalObligations: legalRows.results,
    openLegalObligations,
    dealObligations,
    openDealObligations,
    reconciledRial,
  };
}

function readinessPayload(state) {
  const salePriceRial = Number(state.saleDeal?.total_price_rial || 0);
  return {
    vehicleId: state.vehicle?.id || null,
    ownershipCycle: state.ownershipCycle ? {
      id: state.ownershipCycle.id,
      number: Number(state.ownershipCycle.cycle_number || 0),
      type: state.ownershipCycle.cycle_type,
      status: state.ownershipCycle.status,
      openedOn: state.ownershipCycle.opened_on,
      closedOn: state.ownershipCycle.closed_on,
    } : null,
    alreadyArchived: Boolean(state.existingClosure),
    saleDeal: state.saleDeal ? {
      id: state.saleDeal.id,
      totalPriceRial: salePriceRial,
      deliveryStatus: state.saleDeal.delivery_status,
    } : null,
    customerHandover: state.handover ? {
      movementId: Number(state.handover.id),
      occurredAt: state.handover.created_at,
    } : null,
    bankSettlement: {
      reconciledRial: Number(state.reconciledRial || 0),
      requiredRial: salePriceRial,
      complete: Boolean(state.saleDeal && salePriceRial > 0 && Number(state.reconciledRial || 0) >= salePriceRial),
    },
    openLegalObligations: (state.openLegalObligations || []).map((row) => ({ id: Number(row.id), type: row.obligation_type, status: row.status })),
    openDealObligations: (state.openDealObligations || []).map((row) => ({ id: String(row.id), text: row.obligation_text, status: row.status })),
    salesOperationId: state.salesOperation?.id ? Number(state.salesOperation.id) : null,
  };
}

export async function handleSalesCloseGuard(request) {
  const url = new URL(request.url);
  const salesPath = url.pathname === "/api/sales-operations" || /^\/api\/sales-operations\/\d+$/.test(url.pathname);
  if (!salesPath || !["POST", "PATCH"].includes(request.method)) return null;
  let payload = {};
  try { payload = await request.clone().json(); } catch {}
  if (cleanText(payload?.status, 50) !== "بسته‌شده") return null;
  return jsonError("بستن نهایی فروش فقط از مسیر کنترل‌شده بستن چرخه خودرو مجاز است", 409, { canonicalRoute: "/api/vehicles/:id/archive" });
}

export async function handleVehicleClosure(request, env, profile) {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/api\/vehicles\/([^/]+)\/(closure|archive)$/);
  if (!match) return null;
  if (!profile?.isManager) return jsonError("کنترل نهایی و بستن چرخه خودرو فقط برای مدیران مجاز است", 403);

  const vehicleId = decodeURIComponent(match[1]);
  const action = match[2];
  if (action === "closure" && request.method !== "GET") return jsonError("روش درخواست نامعتبر است", 405);
  if (action === "archive" && request.method !== "POST") return jsonError("روش درخواست نامعتبر است", 405);

  let payload = {};
  if (action === "archive") {
    try { payload = await request.json(); } catch { return jsonError("بدنه درخواست معتبر نیست", 400); }
  }
  const requestedCycleId = cleanText(action === "archive" ? payload.ownershipCycleId : url.searchParams.get("ownershipCycleId"), 120) || null;
  let state = await loadClosureState(env, vehicleId, requestedCycleId);
  if (!state.vehicle) return jsonError("خودرو پیدا نشد", 404);
  if (!state.ownershipCycle && action === "archive" && !requestedCycleId) {
    await ensureCompatibilityCycle(env, state.vehicle, profile);
    state = await loadClosureState(env, vehicleId, null);
  }
  if (!state.ownershipCycle) return jsonError("چرخه مالکیت/امانی برای خودرو پیدا نشد", 409);
  if (state.existingClosure) {
    return Response.json({ closure: state.existingClosure, readiness: readinessPayload(state), duplicatePrevented: true }, { headers: { "cache-control": "no-store" } });
  }

  if (action === "closure") {
    return Response.json({ readiness: readinessPayload(state) }, { headers: { "cache-control": "no-store" } });
  }

  const plateTransferStatus = cleanText(payload.plateTransferStatus, 80);
  const closureNote = cleanText(payload.closureNote, 2000) || null;
  if (!RESOLVED_PLATE_STATUSES.has(plateTransferStatus)) return jsonError("وضعیت تعویض پلاک باید صریحاً انجام‌شده یا نیاز ندارد باشد", 400);
  if (plateTransferStatus === "نیاز ندارد" && !closureNote) return jsonError("برای وضعیت «نیاز ندارد» درج دلیل الزامی است", 400);

  if (!state.saleDeal) return jsonError("برای بستن چرخه، قولنامه فروش canonical همان چرخه لازم است", 409);
  if (!state.handover) return jsonError("تحویل به مشتری برای همین چرخه هنوز ثبت نشده است", 409);
  const salePriceRial = Number(state.saleDeal.total_price_rial || 0);
  if (!(salePriceRial > 0) || state.reconciledRial < salePriceRial) {
    return jsonError("وصول فروش طبق پرینت بانک کامل نشده است", 409, { reconciledRial: state.reconciledRial, requiredRial: salePriceRial });
  }
  if (state.openLegalObligations.length) {
    return jsonError("تعهد یا دین قانونی باز در همین چرخه مانده است", 409, { openLegalObligationIds: state.openLegalObligations.map((row) => Number(row.id)) });
  }

  const requestedResolvedIds = Array.isArray(payload.resolvedDealObligationIds)
    ? [...new Set(payload.resolvedDealObligationIds.map((value) => cleanText(value, 80)).filter(Boolean))]
    : [];
  const allDealIds = new Set(state.dealObligations.map((row) => String(row.id)));
  const unknownIds = requestedResolvedIds.filter((id) => !allDealIds.has(id));
  if (unknownIds.length) return jsonError("شناسه تعهد معامله متعلق به فروش جاری نیست", 400, { unknownIds });
  const unresolvedIds = state.openDealObligations.map((row) => String(row.id)).filter((id) => !requestedResolvedIds.includes(id));
  if (unresolvedIds.length) {
    return jsonError("همه تعهدات باز معامله باید صریحاً توسط مدیر تعیین‌تکلیف شوند", 409, { openDealObligationIds: unresolvedIds });
  }

  const now = new Date().toISOString();
  const closedOn = now.slice(0, 10);
  const closureId = crypto.randomUUID();
  const snapshot = {
    ownershipCycleId: state.ownershipCycle.id,
    ownershipCycleNumber: Number(state.ownershipCycle.cycle_number || 0),
    previousVehicle: {
      lifecycleStage: state.vehicle.lifecycle_stage,
      status: state.vehicle.status,
      sold: Number(state.vehicle.sold || 0),
    },
    saleDealId: state.saleDeal.id,
    handoverMovementId: Number(state.handover.id),
    salePriceRial,
    reconciledRial: Number(state.reconciledRial),
    plateTransferStatus,
    resolvedDealObligationIds: requestedResolvedIds,
    legalObligationOpenCount: 0,
    dealObligationOpenCount: 0,
  };

  const statements = [];
  for (const obligation of state.openDealObligations) {
    statements.push(env.DB.prepare("UPDATE deal_obligations SET status='تکمیل‌شده' WHERE id=? AND deal_id=?").bind(String(obligation.id), state.saleDeal.id));
  }
  statements.push(env.DB.prepare(`INSERT INTO vehicle_cycle_closures_v21
    (id,vehicle_id,ownership_cycle_id,sale_deal_id,sales_operation_id,handover_movement_id,sale_price_rial,reconciled_rial,plate_transfer_status,legal_obligation_open_count,deal_obligation_open_count,close_reason,closure_note,snapshot_json,closed_by_user_id,closed_by,closed_at)
    VALUES (?,?,?,?,?,?,?,?,?,0,0,'فروش',?,?,?,?,?)`).bind(
      closureId, vehicleId, state.ownershipCycle.id, state.saleDeal.id,
      state.salesOperation?.id ? Number(state.salesOperation.id) : null,
      Number(state.handover.id), salePriceRial, Number(state.reconciledRial), plateTransferStatus,
      closureNote, JSON.stringify(snapshot), profile.id, profile.fullName, now,
    ));
  statements.push(env.DB.prepare(`UPDATE vehicle_ownership_cycles
    SET status='بسته',closed_on=?,exit_party_id=COALESCE(exit_party_id,?),updated_at=? WHERE id=? AND vehicle_id=?`)
    .bind(closedOn, null, now, state.ownershipCycle.id, vehicleId));
  if (plateTransferStatus === "انجام‌شده") {
    statements.push(env.DB.prepare(`UPDATE vehicle_plate_assignments
      SET valid_to=COALESCE(valid_to,?),status='فک‌شده'
      WHERE ownership_cycle_id=? AND valid_to IS NULL AND status='فعال'`).bind(now, state.ownershipCycle.id));
    statements.push(env.DB.prepare(`UPDATE vehicle_operational_aliases
      SET valid_to=COALESCE(valid_to,?),status='پایان‌یافته'
      WHERE ownership_cycle_id=? AND valid_to IS NULL AND status='فعال'`).bind(now, state.ownershipCycle.id));
  }
  statements.push(env.DB.prepare("UPDATE vehicle_deals SET delivery_status='بسته‌شده' WHERE id=?").bind(state.saleDeal.id));
  if (state.salesOperation?.id) {
    statements.push(env.DB.prepare(`UPDATE sales_operations
      SET status='بسته‌شده',plate_transfer_status=?,delivery_status='تحویل‌شده',next_follow_up_at=NULL,updated_by=?,updated_at=? WHERE id=?`)
      .bind(plateTransferStatus, profile.fullName, now, Number(state.salesOperation.id)));
  }
  statements.push(env.DB.prepare(`UPDATE vehicles
    SET lifecycle_stage='بایگانی',status='فروخته و چرخه بسته‌شده',status_tone='green',sold=1,current_responsible=NULL,
      open_action='چرخه فعلی بسته؛ Asset برای سابقه و ورود مجدد محفوظ است',follow_up_at=NULL,updated_at=? WHERE id=?`).bind(now, vehicleId));
  statements.push(env.DB.prepare(`INSERT INTO audit_logs
    (actor,action,entity_type,entity_id,before_json,after_json,requires_approval,approved_by)
    VALUES (?,?,?,?,?,?,0,?)`).bind(profile.fullName, "بستن نهایی چرخه خودرو", "vehicle_ownership_cycle", state.ownershipCycle.id, JSON.stringify(state.ownershipCycle), JSON.stringify(snapshot), profile.fullName));

  await env.DB.batch(statements);
  const closure = await env.DB.prepare("SELECT * FROM vehicle_cycle_closures_v21 WHERE ownership_cycle_id=?").bind(state.ownershipCycle.id).first();
  const vehicle = await env.DB.prepare("SELECT * FROM vehicles WHERE id=?").bind(vehicleId).first();
  const ownershipCycle = await env.DB.prepare("SELECT * FROM vehicle_ownership_cycles WHERE id=?").bind(state.ownershipCycle.id).first();
  return Response.json({ closure, vehicle, ownershipCycle, readiness: readinessPayload({ ...state, vehicle, ownershipCycle, existingClosure: closure }) }, { status: 201, headers: { "cache-control": "no-store" } });
}
