import { verifyR1G05AttachmentForCanonicalUse } from "./r1-g05-closeout-spine.js";

const PREFIX = "/api/r1/g02";

export const R1_G02_SCHEMA_VERSION = "r1-g02-inventory-return-v2";
export const R1_G02_READ_MODEL_VERSION = "r1-g02-reconciliation-v2";

export const R1_G02_ROLES = Object.freeze({
  MANAGEMENT: "ROLE-MANAGEMENT",
  FINANCE: "ROLE-FINANCE",
  OPERATIONS: "ROLE-OPERATIONS",
});

export const R1_G02_CAPABILITIES = Object.freeze({
  READ: "r1.g02.inventory.read",
  RECEIVE: "r1.g02.inventory.receive",
  INSTALL: "r1.g02.inventory.install",
  RETURN: "r1.g02.inventory.return",
});

const G05_CAPABILITIES = Object.freeze({
  FINANCE_READ: "r1.g05.finance.read",
  FINANCE_WRITE: "r1.g05.finance.write",
});

const ENABLED_ROLES = new Set(Object.values(R1_G02_ROLES));
const PROJECTION_KINDS = Object.freeze(["vehicle_dossier", "ownership_cycle", "yearbook"]);
const RETURN_REASONS = new Set(["REMOVED_UNUSED", "FITMENT_CORRECTION", "VEHICLE_WORK_REWORK"]);
const AUTHORITY_FIELDS = new Set([
  "actorSubjectId", "createdBySubjectId", "organizationId", "membershipId", "role", "roles",
  "capabilities", "permissions", "authorization", "scope", "settled", "settlementState",
  "performerSubjectId", "assigneeSubjectId", "recorderSubjectId",
]);
const SYNTHETIC_PB01_ACCOUNT = Object.freeze({
  id: "account-pb01",
  canonicalIdentityKey: "synthetic:pb01",
  sourceType: "synthetic_fixture",
  sourceReference: "PB-01",
  accountKind: "bank",
  privacyClass: "financial",
  currency: "IRR",
});

class ApiError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function isR1G02Path(pathname) {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

export async function handleR1G02Api(request, env, profile) {
  const url = new URL(request.url);
  if (!isR1G02Path(url.pathname)) return null;
  if (!env?.DB?.prepare) return internalError();

  try {
    const authorization = await effectiveAuthorization(env.DB, profile.id, new Date().toISOString());
    if (!authorization || !ENABLED_ROLES.has(authorization.role)
      || !authorization.capabilities.has(R1_G02_CAPABILITIES.READ)) return unavailable();
    const actor = Object.freeze({
      subjectId: String(profile.id),
      fullName: String(profile.fullName || profile.full_name || profile.id),
      ...authorization,
    });

    if (url.pathname === `${PREFIX}/role` && request.method === "GET") {
      return json({
        schemaVersion: R1_G02_SCHEMA_VERSION,
        role: actor.role,
        subjectId: actor.subjectId,
        membershipId: actor.membershipId,
        organizationId: actor.organizationId,
        capabilities: {
          read: actor.capabilities.has(R1_G02_CAPABILITIES.READ),
          receive: actor.role === R1_G02_ROLES.OPERATIONS
            && actor.capabilities.has(R1_G02_CAPABILITIES.RECEIVE),
          install: actor.role === R1_G02_ROLES.OPERATIONS
            && actor.capabilities.has(R1_G02_CAPABILITIES.INSTALL),
          return: actor.role === R1_G02_ROLES.OPERATIONS
            && actor.capabilities.has(R1_G02_CAPABILITIES.RETURN),
          financeRead: canReadFinancialReconciliation(actor),
          financeWrite: actor.role === R1_G02_ROLES.FINANCE
            && actor.capabilities.has(G05_CAPABILITIES.FINANCE_WRITE),
        },
      });
    }

    const reconciliation = url.pathname.match(/^\/api\/r1\/g02\/cycles\/([^/]+)\/reconciliation$/);
    if (reconciliation && request.method === "GET") {
      const ownershipCycleId = decodeURIComponent(reconciliation[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      if (canReadFinancialReconciliation(actor)) {
        return json(await loadFullReconciliation(env, actor, ownershipCycleId));
      }
      return json(await loadOperationalContext(env.DB, actor, ownershipCycleId));
    }

    const receipt = url.pathname.match(/^\/api\/r1\/g02\/cycles\/([^/]+)\/receipts$/);
    if (receipt && request.method === "POST") {
      requireRole(actor, R1_G02_ROLES.OPERATIONS);
      requireCapability(actor, R1_G02_CAPABILITIES.RECEIVE);
      const ownershipCycleId = decodeURIComponent(receipt[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      return json(await createReceipt(request, env.DB, actor, ownershipCycleId), 201);
    }

    const install = url.pathname.match(/^\/api\/r1\/g02\/cycles\/([^/]+)\/installations$/);
    if (install && request.method === "POST") {
      requireRole(actor, R1_G02_ROLES.OPERATIONS);
      requireCapability(actor, R1_G02_CAPABILITIES.INSTALL);
      const ownershipCycleId = decodeURIComponent(install[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      return json(await createInstall(request, env.DB, actor, ownershipCycleId), 201);
    }

    const returned = url.pathname.match(/^\/api\/r1\/g02\/cycles\/([^/]+)\/returns$/);
    if (returned && request.method === "POST") {
      requireRole(actor, R1_G02_ROLES.OPERATIONS);
      requireCapability(actor, R1_G02_CAPABILITIES.RETURN);
      const ownershipCycleId = decodeURIComponent(returned[1]);
      await requireObjectScope(env.DB, actor, "ownership_cycle", ownershipCycleId);
      return json(await createReturn(request, env.DB, actor, ownershipCycleId), 201);
    }

    const valuationEvent = url.pathname.match(/^\/api\/r1\/g02\/lots\/([^/]+)\/valuation-events$/);
    if (valuationEvent && request.method === "POST") {
      requireRole(actor, R1_G02_ROLES.FINANCE);
      requireCapability(actor, G05_CAPABILITIES.FINANCE_WRITE);
      return json(await createValuationEvent(request, env.DB, actor,
        decodeURIComponent(valuationEvent[1])), 201);
    }

    const valuation = url.pathname.match(/^\/api\/r1\/g02\/lots\/([^/]+)\/valuation$/);
    if (valuation && request.method === "POST") {
      requireRole(actor, R1_G02_ROLES.FINANCE);
      requireCapability(actor, G05_CAPABILITIES.FINANCE_WRITE);
      return json(await createValuation(request, env, actor, decodeURIComponent(valuation[1])), 201);
    }

    const settlement = url.pathname.match(/^\/api\/r1\/g02\/lots\/([^/]+)\/settlement$/);
    if (settlement && request.method === "POST") {
      requireRole(actor, R1_G02_ROLES.FINANCE);
      requireCapability(actor, G05_CAPABILITIES.FINANCE_WRITE);
      return json(await settleValuation(request, env.DB, actor, decodeURIComponent(settlement[1])), 201);
    }

    return unavailable();
  } catch (error) {
    if (error instanceof ApiError) return apiError(error);
    if (typeof error?.code === "string" && error.code.startsWith("R1_")
      && Number.isInteger(error?.status)) {
      return apiError(new ApiError(error.code, error.status, String(error.message)));
    }
    const mapped = mapDatabaseError(String(error?.message || error));
    if (mapped) return apiError(mapped);
    console.error("R1 G02 request failure");
    return internalError();
  }
}

async function createReceipt(request, db, actor, ownershipCycleId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const vehicleId = requiredText(body.vehicleId, "vehicleId", 120);
  const occurredOn = requiredBusinessDate(body.occurredOn, "occurredOn");
  const itemName = requiredText(body.itemName, "itemName", 240);
  const unit = requiredText(body.unit, "unit", 40);
  const quantity = positiveInteger(body.quantity, "quantity");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const reasonCode = optionalText(body.reasonCode, 160) ?? "PHYSICAL_INVENTORY_RECEIPT";
  const commandType = "r1_g02.inventory.receive";
  const fingerprint = await objectHash({ organizationId: actor.organizationId, ownershipCycleId, vehicleId,
    occurredOn, itemName, unit, quantity, sourceReference, reasonCode, actorSubjectId: actor.subjectId });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return { lot: await loadPhysicalLot(db, actor.organizationId, replay.target_id), idempotentReplay: true };

  const cycle = await requireOpenCycle(db, ownershipCycleId, vehicleId, occurredOn);
  await requireActivePerson(db, actor.subjectId);
  const normalizedKey = `${itemName.trim().toLocaleLowerCase("fa-IR")}|${unit.trim().toLocaleLowerCase("fa-IR")}`;
  const registered = await first(db, `SELECT registry.item_id,item.name,item.unit
    FROM inventory_item_registry registry JOIN inventory_items item ON item.id=registry.item_id
    WHERE registry.normalized_key=?`, normalizedKey);
  if (registered && (String(registered.name) !== itemName || String(registered.unit) !== unit)) {
    throw new ApiError("R1_G02_ITEM_IDENTITY_CONFLICT", 409,
      "هویت canonical قلم انبار با نام یا واحد واردشده تعارض دارد");
  }

  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const eventId = await stableId("event", `${commandType}:${key}`);
  const taskId = await stableIntegerId(`task:${eventId}`);
  const itemId = registered ? Number(registered.item_id) : await stableIntegerId(`item:${normalizedKey}`);
  const movementId = await stableIntegerId(`movement:${commandType}:${key}`);
  const lotId = await stableId("lot", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const sourceIdentity = `r1-g02:${actor.organizationId}:${ownershipCycleId}:receipt:${eventId}`;
  const event = await eventFacts({ receiptId, eventId, taskId, actor, cycle, occurredOn,
    eventType: "inventory_receipt", attachmentAuthorizationClass: "operational",
    title: `رسید فیزیکی ${itemName}`, description: "رسید فیزیکی انبار ثبت شد", status: "RECORDED" });

  try {
    await db.batch([
      commandReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor,
        R1_G02_CAPABILITIES.RECEIVE, ownershipCycleId),
      ...event.statements(db),
      ...(!registered ? [
        db.prepare(`INSERT INTO inventory_items (id,name,unit,quantity,minimum_quantity)
          VALUES (?,?,?,0,0)`).bind(itemId, itemName, unit),
        db.prepare("INSERT INTO inventory_item_registry (normalized_key,item_id) VALUES (?,?)")
          .bind(normalizedKey, itemId),
      ] : []),
      db.prepare(`INSERT OR IGNORE INTO r1_g02_inventory_item_baselines
        (item_id,baseline_quantity,captured_by_subject_id)
        SELECT id,quantity,? FROM inventory_items WHERE id=?`).bind(actor.subjectId, itemId),
      db.prepare(`INSERT INTO inventory_movements
        (id,item_id,vehicle_id,movement_type,quantity,performed_by,note)
        VALUES (?,?,?,'receipt',?,?,?)`).bind(movementId, itemId, vehicleId, quantity,
          actor.fullName, reasonCode),
      db.prepare("INSERT INTO inventory_movement_cycles (movement_id,ownership_cycle_id) VALUES (?,?)")
        .bind(movementId, ownershipCycleId),
      db.prepare(`INSERT INTO r1_g02_inventory_lots
        (id,organization_id,created_membership_id,item_id,receipt_movement_id,receipt_event_id,
         context_vehicle_id,context_ownership_cycle_id,received_quantity,received_on,source_reference,
         source_identity,command_receipt_id,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(lotId, actor.organizationId, actor.membershipId,
          itemId, movementId, eventId, vehicleId, ownershipCycleId, quantity, occurredOn,
          sourceReference, sourceIdentity, receiptId, actor.subjectId),
      db.prepare(`INSERT INTO r1_g02_inventory_movement_effects
        (movement_id,organization_id,created_membership_id,lot_id,event_id,ownership_cycle_id,
         movement_kind,parent_movement_id,quantity,stock_effect,reason_code,business_occurred_on,
         source_reference,source_identity,command_receipt_id,recorder_subject_id,performer_subject_id)
        VALUES (?,?,?,?,?,?,'receipt',NULL,?,?,?,?,?,?,?,?,?)`).bind(movementId, actor.organizationId,
          actor.membershipId, lotId, eventId, ownershipCycleId, quantity, quantity, reasonCode,
          occurredOn, sourceReference, sourceIdentity, receiptId, actor.subjectId, actor.subjectId),
      auditInsert(db, auditId, actor, ownershipCycleId, receiptId, "lot", lotId,
        "receipt", reasonCode, fingerprint),
      commandReceiptComplete(db, receiptId, "lot", lotId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return { lot: await loadPhysicalLot(db, actor.organizationId, retry.target_id), idempotentReplay: true };
    await assertCurrentAuthorization(db, actor, R1_G02_CAPABILITIES.RECEIVE, ownershipCycleId);
    throw error;
  }
  return { lot: await loadPhysicalLot(db, actor.organizationId, lotId), idempotentReplay: false };
}

async function createInstall(request, db, actor, ownershipCycleId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const lotId = requiredText(body.lotId, "lotId", 180);
  const quantity = positiveInteger(body.quantity, "quantity");
  const occurredOn = requiredBusinessDate(body.occurredOn, "occurredOn");
  const reasonCode = optionalText(body.reasonCode, 160) ?? "INSTALL_ON_OWNERSHIP_CYCLE";
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const note = optionalText(body.note, 1000) ?? "";
  const commandType = "r1_g02.inventory.install";
  const fingerprint = await objectHash({ organizationId: actor.organizationId, ownershipCycleId,
    lotId, quantity, occurredOn, reasonCode, sourceReference, note, actorSubjectId: actor.subjectId });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return { movement: publicMovement(await loadMovement(db, actor.organizationId,
    replay.target_id)), idempotentReplay: true };
  const lot = await requireLotForCycle(db, actor, lotId, ownershipCycleId);
  if (occurredOn < String(lot.received_on)) {
    throw new ApiError("R1_G02_INSTALL_PREDATES_RECEIPT", 409,
      "تاریخ نصب نمی‌تواند پیش از تاریخ دریافت قطعه باشد");
  }
  const cycle = await requireOpenCycle(db, ownershipCycleId, lot.vehicle_id, occurredOn);
  return createOperationalMovement({ db, actor, key, fingerprint, commandType, lot, cycle,
    occurredOn, quantity, reasonCode, sourceReference, note, movementKind: "install",
    parentMovementId: null, capability: R1_G02_CAPABILITIES.INSTALL });
}

async function createReturn(request, db, actor, ownershipCycleId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const parentMovementId = positiveInteger(body.installMovementId, "installMovementId");
  const quantity = positiveInteger(body.quantity, "quantity");
  const occurredOn = requiredBusinessDate(body.occurredOn, "occurredOn");
  const reasonCode = requiredText(body.reasonCode, "reasonCode", 160);
  if (!RETURN_REASONS.has(reasonCode)) {
    throw new ApiError("R1_G02_RETURN_REASON_INVALID", 400,
      "دلیل برگشت باید دلیل صریح برگشت به موجودی قابل استفاده باشد");
  }
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const note = requiredText(body.note, "note", 1000);
  const commandType = "r1_g02.inventory.return";
  const fingerprint = await objectHash({ organizationId: actor.organizationId, ownershipCycleId,
    parentMovementId, quantity, occurredOn, reasonCode, sourceReference, note,
    actorSubjectId: actor.subjectId });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return { movement: publicMovement(await loadMovement(db, actor.organizationId,
    replay.target_id)), idempotentReplay: true };
  const original = await first(db, `SELECT ledger.*,lot.context_vehicle_id
    FROM r1_g02_movement_ledger_v1 ledger
    JOIN r1_g02_inventory_lots lot ON lot.id=ledger.lot_id
    WHERE ledger.movement_id=? AND ledger.organization_id=? AND ledger.movement_kind='install'
      AND ledger.ownership_cycle_id=?`, parentMovementId, actor.organizationId, ownershipCycleId);
  if (!original) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  const lot = await requireLotForCycle(db, actor, String(original.lot_id), ownershipCycleId);
  const cycle = await requireOpenCycle(db, ownershipCycleId, String(original.context_vehicle_id), occurredOn);
  return createOperationalMovement({ db, actor, key, fingerprint, commandType, lot, cycle,
    occurredOn, quantity, reasonCode, sourceReference, note, movementKind: "return",
    parentMovementId, capability: R1_G02_CAPABILITIES.RETURN });
}

async function createOperationalMovement(context) {
  const { db, actor, key, fingerprint, commandType, lot, cycle, occurredOn, quantity,
    reasonCode, sourceReference, note, movementKind, parentMovementId, capability } = context;
  await requireActivePerson(db, actor.subjectId);
  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const eventId = await stableId("event", `${commandType}:${key}`);
  const taskId = await stableIntegerId(`task:${eventId}`);
  const movementId = await stableIntegerId(`movement:${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const title = movementKind === "install" ? `نصب ${lot.item_name}` : `برگشت ${lot.item_name} به انبار`;
  const eventType = movementKind === "install" ? "installed_part" : "inventory_return";
  const movementType = movementKind === "install" ? "install" : "return_to_stock";
  const stockEffect = movementKind === "install" ? -quantity : quantity;
  const sourceIdentity = `r1-g02:${actor.organizationId}:${cycle.id}:${movementKind}:${eventId}`;
  const event = await eventFacts({ receiptId, eventId, taskId, actor, cycle, occurredOn,
    eventType, attachmentAuthorizationClass: "operational", title,
    description: note || (movementKind === "install" ? "نصب فیزیکی ثبت شد" : "برگشت فیزیکی ثبت شد"),
    status: "RECORDED" });
  try {
    await db.batch([
      commandReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor,
        capability, cycle.id),
      ...event.statements(db),
      db.prepare(`INSERT INTO inventory_movements
        (id,item_id,vehicle_id,movement_type,quantity,performed_by,note)
        VALUES (?,?,?,?,?,?,?)`).bind(movementId, lot.item_id, cycle.vehicle_id,
          movementType, quantity, actor.fullName, note || reasonCode),
      db.prepare("INSERT INTO inventory_movement_cycles (movement_id,ownership_cycle_id) VALUES (?,?)")
        .bind(movementId, cycle.id),
      db.prepare(`INSERT INTO r1_g02_inventory_movement_effects
        (movement_id,organization_id,created_membership_id,lot_id,event_id,ownership_cycle_id,
         movement_kind,parent_movement_id,quantity,stock_effect,reason_code,business_occurred_on,
         source_reference,source_identity,command_receipt_id,recorder_subject_id,performer_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(movementId, actor.organizationId,
          actor.membershipId, lot.id, eventId, cycle.id, movementKind, parentMovementId,
          quantity, stockEffect, reasonCode, occurredOn, sourceReference, sourceIdentity,
          receiptId, actor.subjectId, actor.subjectId),
      auditInsert(db, auditId, actor, cycle.id, receiptId, "movement", String(movementId),
        movementKind, reasonCode, fingerprint),
      commandReceiptComplete(db, receiptId, "movement", String(movementId), fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return { movement: publicMovement(await loadMovement(db, actor.organizationId,
      retry.target_id)), idempotentReplay: true };
    await assertCurrentAuthorization(db, actor, capability, cycle.id);
    throw error;
  }
  return { movement: publicMovement(await loadMovement(db, actor.organizationId, movementId)),
    idempotentReplay: false };
}

async function createValuationEvent(request, db, actor, lotId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const occurredOn = requiredBusinessDate(body.occurredOn, "occurredOn");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const commandType = "r1_g02.inventory.valuation_event";
  const fingerprint = await objectHash({ organizationId: actor.organizationId, lotId,
    occurredOn, sourceReference, actorSubjectId: actor.subjectId });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return { valuationEvent: await loadValuationEvent(db, actor.organizationId,
    replay.target_id), idempotentReplay: true };
  const lot = await requireLotByOrganization(db, actor, lotId);
  await requireObjectScope(db, actor, "ownership_cycle", lot.context_ownership_cycle_id);
  const cycle = await requireOpenCycle(db, lot.context_ownership_cycle_id,
    lot.context_vehicle_id, occurredOn);
  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const eventId = await stableId("event", `${commandType}:${key}`);
  const taskId = await stableIntegerId(`task:${eventId}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const sourceIdentity = `r1-g02:${actor.organizationId}:${cycle.id}:valuation-event:${eventId}`;
  const event = await eventFacts({ receiptId, eventId, taskId, actor, cycle, occurredOn,
    eventType: "inventory_purchase_valuation", attachmentAuthorizationClass: "financial",
    title: `ارزش‌گذاری مالی ${lot.item_name}`, description: "مدرک مالی قیمت‌گذاری موجودی",
    status: "AWAITING_EVIDENCE" });
  try {
    await db.batch([
      commandReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor,
        G05_CAPABILITIES.FINANCE_WRITE, cycle.id),
      ...event.statements(db),
      db.prepare(`INSERT INTO r1_g02_lot_valuation_events
        (event_id,lot_id,organization_id,created_membership_id,vehicle_id,ownership_cycle_id,
         business_occurred_on,source_reference,source_identity,command_receipt_id,created_by_subject_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(eventId, lotId, actor.organizationId,
          actor.membershipId, cycle.vehicle_id, cycle.id, occurredOn, sourceReference,
          sourceIdentity, receiptId, actor.subjectId),
      auditInsert(db, auditId, actor, cycle.id, receiptId, "valuation_event", eventId,
        "valuation_event", "INVENTORY_VALUATION_EVIDENCE_REQUEST", fingerprint),
      commandReceiptComplete(db, receiptId, "valuation_event", eventId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return { valuationEvent: await loadValuationEvent(db, actor.organizationId,
      retry.target_id), idempotentReplay: true };
    await assertCurrentAuthorization(db, actor, G05_CAPABILITIES.FINANCE_WRITE, cycle.id);
    throw error;
  }
  return { valuationEvent: await loadValuationEvent(db, actor.organizationId, eventId),
    idempotentReplay: false };
}

async function createValuation(request, env, actor, lotId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const valuationEventId = requiredText(body.valuationEventId, "valuationEventId", 180);
  const evidenceAttachmentId = requiredText(body.evidenceAttachmentId, "evidenceAttachmentId", 180);
  const unitCostRial = positiveInteger(body.unitCostRial, "unitCostRial", true);
  const supplierPartyId = requiredText(body.supplierPartyId, "supplierPartyId", 160);
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const commandType = "r1_g02.inventory.value";
  const fingerprint = await objectHash({ organizationId: actor.organizationId, lotId,
    valuationEventId, evidenceAttachmentId, unitCostRial, supplierPartyId, sourceReference,
    actorSubjectId: actor.subjectId });
  const replay = await commandRetry(env.DB, commandType, key, fingerprint);
  if (replay) return { valuation: await loadValuation(env.DB, actor.organizationId,
    replay.target_id), idempotentReplay: true };
  const lot = await requireLotByOrganization(env.DB, actor, lotId);
  await requireObjectScope(env.DB, actor, "ownership_cycle", lot.context_ownership_cycle_id);
  await requireOpenCycle(env.DB, lot.context_ownership_cycle_id, lot.context_vehicle_id,
    lot.received_on);
  if (await first(env.DB, "SELECT lot_id FROM r1_g02_inventory_lot_valuations WHERE lot_id=?", lotId)) {
    throw new ApiError("R1_G02_LOT_ALREADY_VALUED", 409, "این lot قبلاً به حقیقت مالی متصل شده است");
  }
  const valuationEvent = await first(env.DB, `SELECT * FROM r1_g02_lot_valuation_events
    WHERE event_id=? AND lot_id=? AND organization_id=?`, valuationEventId, lotId,
  actor.organizationId);
  if (!valuationEvent) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  await requireActiveParty(env.DB, supplierPartyId);
  const evidence = await verifyR1G05AttachmentForCanonicalUse(env, evidenceAttachmentId, {
    sourceId: valuationEventId,
    vehicleId: lot.context_vehicle_id,
    ownershipCycleId: lot.context_ownership_cycle_id,
    authorizationClass: "financial",
  });
  const amountRial = lot.received_quantity * unitCostRial;
  if (!Number.isSafeInteger(amountRial)) {
    throw new ApiError("R1_MONEY_INTEGER_REQUIRED", 400, "مبلغ کل باید عدد صحیح امن ریال باشد");
  }
  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const financeReceiptId = await stableId("finance-receipt", `${commandType}:${key}`);
  const obligationId = await stableId("obligation", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const financeAuditId = await stableId("finance-audit", `${commandType}:${key}`);
  const sourceIdentity = `r1-g02:${actor.organizationId}:${lot.context_ownership_cycle_id}:lot:${lotId}:valuation`;
  try {
    await env.DB.batch([
      commandReceiptInsertGuarded(env.DB, receiptId, commandType, key, fingerprint, actor,
        G05_CAPABILITIES.FINANCE_WRITE, lot.context_ownership_cycle_id),
      financeReceiptInsert(env.DB, financeReceiptId, commandType, key, fingerprint, actor.subjectId),
      env.DB.prepare(`INSERT INTO finance_obligations_v2
        (id,record_kind,direction,effect_type,obligation_type,amount_rial,currency,recognition_state,
         party_resolution_state,cycle_scope_state,business_occurred_at,sensitivity,revision,
         idempotency_receipt_id,source_type,source_reference,source_hash,created_by_subject_id)
        VALUES (?,'obligation','payable','recognition','inventory_purchase_payable',?,'IRR','confirmed',
          'linked','linked',?,'financial',0,?,'r1_g02_inventory_valuation',?,?,?)`)
        .bind(obligationId, amountRial, String(valuationEvent.business_occurred_on), financeReceiptId,
          sourceReference, evidence.contentSha256, actor.subjectId),
      env.DB.prepare(`INSERT INTO finance_obligation_parties_v2
        (obligation_id,party_id,party_role) VALUES (?,?,'provider')`).bind(obligationId, supplierPartyId),
      env.DB.prepare(`INSERT INTO finance_obligation_cycles_v2
        (obligation_id,ownership_cycle_id,attributed_amount_rial,attribution_state)
        VALUES (?,?,?,'linked')`).bind(obligationId, lot.context_ownership_cycle_id, amountRial),
      env.DB.prepare(`INSERT INTO r1_g02_inventory_lot_valuations
        (lot_id,organization_id,created_membership_id,valuation_event_id,purchase_obligation_id,
         supplier_party_id,evidence_attachment_id,evidence_content_sha256,unit_cost_rial,
         purchase_obligation_amount_rial,source_reference,source_identity,command_receipt_id,
         created_by_subject_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(lotId,
          actor.organizationId, actor.membershipId, valuationEventId, obligationId, supplierPartyId,
          evidenceAttachmentId, evidence.contentSha256, unitCostRial, amountRial, sourceReference,
          sourceIdentity, receiptId, actor.subjectId),
      auditInsert(env.DB, auditId, actor, lot.context_ownership_cycle_id, receiptId,
        "valuation", lotId, "value", "INVENTORY_LOT_VALUED", fingerprint),
      financeAuditInsert(env.DB, financeAuditId, "obligation", obligationId, actor.subjectId,
        "R1_G02_INVENTORY_VALUATION", fingerprint, financeReceiptId),
      financeReceiptComplete(env.DB, financeReceiptId, "obligation", obligationId, fingerprint),
      commandReceiptComplete(env.DB, receiptId, "valuation", lotId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(env.DB, commandType, key, fingerprint);
    if (retry) return { valuation: await loadValuation(env.DB, actor.organizationId,
      retry.target_id), idempotentReplay: true };
    await assertCurrentAuthorization(env.DB, actor, G05_CAPABILITIES.FINANCE_WRITE,
      lot.context_ownership_cycle_id);
    throw error;
  }
  return { valuation: await loadValuation(env.DB, actor.organizationId, lotId),
    idempotentReplay: false };
}

async function settleValuation(request, db, actor, lotId) {
  const body = await jsonBody(request);
  rejectClientAuthorityFields(body);
  const key = idempotencyKey(request);
  const settledOn = requiredBusinessDate(body.settledOn, "settledOn");
  const sourceReference = requiredText(body.sourceReference, "sourceReference", 500);
  const accountId = requiredText(body.accountId, "accountId", 160);
  const commandType = "r1_g02.inventory.settle";
  const fingerprint = await objectHash({ organizationId: actor.organizationId, lotId,
    settledOn, sourceReference, accountId, actorSubjectId: actor.subjectId });
  const replay = await commandRetry(db, commandType, key, fingerprint);
  if (replay) return { settlement: await loadSettlement(db, actor.organizationId,
    replay.target_id), idempotentReplay: true };
  if (accountId !== SYNTHETIC_PB01_ACCOUNT.id) {
    throw new ApiError("R1_BANK_ACCOUNT_NOT_SYNTHETIC_PB01", 409,
      "حساب درخواستی هویت مصنوعی PB-01 را ندارد");
  }
  const valuation = await loadValuationRow(db, actor.organizationId, lotId);
  if (!valuation) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  await requireObjectScope(db, actor, "ownership_cycle", valuation.ownership_cycle_id);
  await requireOpenCycle(db, valuation.ownership_cycle_id, valuation.vehicle_id, settledOn);
  if (await first(db, "SELECT lot_id FROM r1_g02_settlement_links WHERE lot_id=?", lotId)) {
    throw new ApiError("R1_G02_RECEIPT_ALREADY_SETTLED", 409,
      "تعهد خرید این رسید قبلاً تسویه شده است");
  }
  const account = await first(db, `SELECT id FROM finance_account_effective_states_v2
    WHERE id=? AND canonical_identity_key=? AND source_type=? AND source_reference=?
      AND account_kind=? AND privacy_class=? AND currency=? AND effective_state='active'`,
  accountId, SYNTHETIC_PB01_ACCOUNT.canonicalIdentityKey, SYNTHETIC_PB01_ACCOUNT.sourceType,
  SYNTHETIC_PB01_ACCOUNT.sourceReference, SYNTHETIC_PB01_ACCOUNT.accountKind,
  SYNTHETIC_PB01_ACCOUNT.privacyClass, SYNTHETIC_PB01_ACCOUNT.currency);
  if (!account) throw new ApiError("R1_BANK_ACCOUNT_NOT_SYNTHETIC_PB01", 409,
    "حساب مصنوعی PB-01 در دسترس نیست");
  const obligation = await first(db, `SELECT id,effective_amount_rial,outstanding_amount_rial,effective_state
    FROM finance_obligation_effective_states_v2 WHERE id=? AND lineage_state='active'`,
  valuation.purchase_obligation_id);
  const amountRial = Number(valuation.purchase_obligation_amount_rial);
  if (!obligation || Number(obligation.effective_amount_rial) !== amountRial
    || Number(obligation.outstanding_amount_rial) !== amountRial) {
    throw new ApiError("R1_G02_SETTLEMENT_RESIDUAL_CHANGED", 409,
      "مانده تعهد خرید با مبلغ canonical قیمت‌گذاری منطبق نیست");
  }
  const receiptId = await stableId("cmd", `${commandType}:${key}`);
  const bankReceiptId = await stableId("finance-receipt", `${commandType}:bank:${key}`);
  const allocationReceiptId = await stableId("finance-receipt", `${commandType}:allocation:${key}`);
  const bankFactId = await stableId("bank-fact", `${commandType}:${key}`);
  const allocationId = await stableId("allocation", `${commandType}:${key}`);
  const auditId = await stableId("audit", `${commandType}:${key}`);
  const bankAuditId = await stableId("finance-audit", `${commandType}:bank:${key}`);
  const allocationAuditId = await stableId("finance-audit", `${commandType}:allocation:${key}`);
  const sourceIdentity = `r1-g02:pb01:${actor.organizationId}:lot:${lotId}`;
  try {
    await db.batch([
      commandReceiptInsertGuarded(db, receiptId, commandType, key, fingerprint, actor,
        G05_CAPABILITIES.FINANCE_WRITE, valuation.ownership_cycle_id),
      financeReceiptInsert(db, bankReceiptId, `${commandType}.bank`, key, fingerprint, actor.subjectId),
      db.prepare(`INSERT INTO finance_bank_facts_v2
        (id,financial_account_id,direction,effect_type,amount_rial,currency,posting_at,source_type,
         source_reference,source_identity_key,source_fingerprint,privacy_class,record_state,revision,
         idempotency_receipt_id,created_by_subject_id)
        VALUES (?,?,'outflow','posting',?,'IRR',?,'synthetic_pb01',?,?,?,'financial','active',0,?,?)`)
        .bind(bankFactId, accountId, amountRial, settledOn, sourceReference, sourceIdentity,
          fingerprint, bankReceiptId, actor.subjectId),
      db.prepare("INSERT INTO r1_g01_bank_fact_cycles (bank_fact_id,ownership_cycle_id) VALUES (?,?)")
        .bind(bankFactId, valuation.ownership_cycle_id),
      financeAuditInsert(db, bankAuditId, "bank_fact", bankFactId, actor.subjectId,
        "R1_G02_INVENTORY_SETTLEMENT", fingerprint, bankReceiptId),
      financeReceiptComplete(db, bankReceiptId, "bank_fact", bankFactId, fingerprint),
      financeReceiptInsert(db, allocationReceiptId, `${commandType}.allocation`, key,
        fingerprint, actor.subjectId),
      db.prepare(`INSERT INTO finance_allocations_v2
        (id,bank_fact_id,obligation_id,effect_type,amount_rial,currency,record_state,reason,revision,
         idempotency_receipt_id,created_by_subject_id)
        VALUES (?,?,?,'apply',?,'IRR','active','R1 G02 inventory purchase settlement',0,?,?)`)
        .bind(allocationId, bankFactId, valuation.purchase_obligation_id, amountRial,
          allocationReceiptId, actor.subjectId),
      financeAuditInsert(db, allocationAuditId, "allocation", allocationId, actor.subjectId,
        "R1_G02_INVENTORY_SETTLEMENT", fingerprint, allocationReceiptId),
      financeReceiptComplete(db, allocationReceiptId, "allocation", allocationId, fingerprint),
      db.prepare(`INSERT INTO r1_g02_settlement_links
        (lot_id,organization_id,created_membership_id,purchase_obligation_id,bank_fact_id,
         allocation_id,command_receipt_id,settled_by_subject_id,settled_on)
        VALUES (?,?,?,?,?,?,?,?,?)`).bind(lotId, actor.organizationId, actor.membershipId,
          valuation.purchase_obligation_id, bankFactId, allocationId, receiptId,
          actor.subjectId, settledOn),
      auditInsert(db, auditId, actor, valuation.ownership_cycle_id, receiptId,
        "settlement", lotId, "settle", "INVENTORY_PURCHASE_SETTLEMENT", fingerprint),
      commandReceiptComplete(db, receiptId, "settlement", lotId, fingerprint),
    ]);
  } catch (error) {
    const retry = await commandRetry(db, commandType, key, fingerprint);
    if (retry) return { settlement: await loadSettlement(db, actor.organizationId,
      retry.target_id), idempotentReplay: true };
    await assertCurrentAuthorization(db, actor, G05_CAPABILITIES.FINANCE_WRITE,
      valuation.ownership_cycle_id);
    throw error;
  }
  return { settlement: await loadSettlement(db, actor.organizationId, lotId),
    idempotentReplay: false };
}

async function loadFullReconciliation(env, actor, ownershipCycleId) {
  const db = typeof env.DB.withSession === "function" ? env.DB.withSession("first-primary") : env.DB;
  const statements = [
    db.prepare(`SELECT id,vehicle_id,status,opened_on,closed_on FROM vehicle_ownership_cycles WHERE id=?`)
      .bind(ownershipCycleId),
    db.prepare("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now') AS as_of"),
    db.prepare(`SELECT reconciliation.*,obligation.effective_state AS settlement_state,
        obligation.allocated_amount_rial,obligation.outstanding_amount_rial,
        settlement.bank_fact_id,settlement.allocation_id
      FROM r1_g02_lot_reconciliation_v1 reconciliation
      LEFT JOIN finance_obligation_effective_states_v2 obligation
        ON obligation.id=reconciliation.purchase_obligation_id
      LEFT JOIN r1_g02_settlement_links settlement ON settlement.lot_id=reconciliation.lot_id
      WHERE reconciliation.organization_id=? AND reconciliation.ownership_cycle_id=?
      ORDER BY reconciliation.received_on,reconciliation.lot_id`).bind(actor.organizationId, ownershipCycleId),
    db.prepare(`SELECT * FROM r1_g02_movement_ledger_v1
      WHERE organization_id=? AND ownership_cycle_id=? ORDER BY business_occurred_on,movement_id`)
      .bind(actor.organizationId, ownershipCycleId),
    db.prepare(`SELECT * FROM r1_g02_cycle_cost_v1 WHERE ownership_cycle_id=?
      ORDER BY install_movement_id`).bind(ownershipCycleId),
    db.prepare("SELECT * FROM r1_g05_cycle_financial_spine_v1 WHERE ownership_cycle_id=?")
      .bind(ownershipCycleId),
  ];
  const results = await db.batch(statements);
  const cycle = firstBatchRow(results[0]);
  if (!cycle) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  const clock = firstBatchRow(results[1]);
  const lots = batchRows(results[2]);
  const movements = batchRows(results[3]);
  const costs = batchRows(results[4]);
  const spine = firstBatchRow(results[5]);
  for (const lot of lots) {
    if (!lot.evidence_attachment_id) continue;
    await verifyR1G05AttachmentForCanonicalUse(env, String(lot.evidence_attachment_id), {
      sourceId: String(lot.valuation_event_id),
      vehicleId: String(lot.vehicle_id),
      ownershipCycleId: String(lot.ownership_cycle_id),
      authorizationClass: "financial",
    });
  }
  const normalizedLots = lots.map(financialLotRow);
  const blockers = new Set();
  if (normalizedLots.some((lot) => lot.balanceState !== "RECONCILED")) blockers.add("INVENTORY_BALANCE_DRIFT");
  if (normalizedLots.some((lot) => lot.netInstalledQuantity > 0 && lot.valuationState !== "VALUED")) {
    blockers.add("VALUATION_REQUIRED");
  }
  if (normalizedLots.some((lot) => lot.valuationState === "VALUED"
    && (lot.settlementState !== "settled" || lot.outstandingAmountRial !== 0))) {
    blockers.add("PURCHASE_OBLIGATION_UNSETTLED");
  }
  if (costs.some((row) => Number(row.net_installed_quantity) < 0
    || Number(row.attributed_cost_rial) < 0)) blockers.add("NEGATIVE_CYCLE_COST");
  if (!spine || String(spine.completeness_state) !== "COMPLETE") blockers.add("FINANCIAL_SPINE_BLOCKED");
  return {
    schemaVersion: R1_G02_SCHEMA_VERSION,
    readModelVersion: R1_G02_READ_MODEL_VERSION,
    asOf: String(clock?.as_of || ""),
    permissionScope: permissionScope(actor, ownershipCycleId),
    object: { vehicleId: String(cycle.vehicle_id), ownershipCycleId: String(cycle.id),
      cycleStatus: String(cycle.status) },
    coherence: "COMPLETE",
    completeness: blockers.size === 0 ? "COMPLETE" : "BLOCKED",
    blockers: [...blockers].sort(),
    lots: normalizedLots,
    movements: movements.map(movementRow),
    cycleCosts: costs.map(cycleCostRow),
    financialSpine: spine ? spineRow(spine) : null,
  };
}

async function loadOperationalContext(db, actor, ownershipCycleId) {
  const session = typeof db.withSession === "function" ? db.withSession("first-primary") : db;
  const results = await session.batch([
    session.prepare("SELECT id,vehicle_id,status FROM vehicle_ownership_cycles WHERE id=?")
      .bind(ownershipCycleId),
    session.prepare("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now') AS as_of"),
    session.prepare(`SELECT lot_id,item_id,item_name,unit,vehicle_id,ownership_cycle_id,
        receipt_event_id,receipt_movement_id,received_quantity,received_on,source_reference,
        source_identity,baseline_quantity,installed_quantity,returned_quantity,on_hand_quantity,
        net_installed_quantity,legacy_item_quantity,balance_state
      FROM r1_g02_lot_reconciliation_v1 WHERE organization_id=? AND ownership_cycle_id=?
      ORDER BY received_on,lot_id`).bind(actor.organizationId, ownershipCycleId),
    session.prepare(`SELECT movement_id,lot_id,item_id,item_name,unit,event_id,task_id,vehicle_id,
        ownership_cycle_id,movement_kind,parent_movement_id,quantity,stock_effect,reason_code,
        business_occurred_on,source_reference,source_identity,recorder_subject_id,
        performer_subject_id,created_at
      FROM r1_g02_movement_ledger_v1 WHERE organization_id=? AND ownership_cycle_id=?
      ORDER BY business_occurred_on,movement_id`).bind(actor.organizationId, ownershipCycleId),
    session.prepare(`SELECT original.movement_id,original.lot_id,original.item_name,
        original.quantity-COALESCE((SELECT SUM(returned.quantity)
          FROM r1_g02_inventory_movement_effects returned
          WHERE returned.parent_movement_id=original.movement_id AND returned.movement_kind='return'),0)
          AS returnable_quantity
      FROM r1_g02_movement_ledger_v1 original
      WHERE original.organization_id=? AND original.ownership_cycle_id=? AND original.movement_kind='install'
        AND original.quantity>COALESCE((SELECT SUM(returned.quantity)
          FROM r1_g02_inventory_movement_effects returned
          WHERE returned.parent_movement_id=original.movement_id AND returned.movement_kind='return'),0)
      ORDER BY original.movement_id`).bind(actor.organizationId, ownershipCycleId),
  ]);
  const cycle = firstBatchRow(results[0]);
  if (!cycle) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  const clock = firstBatchRow(results[1]);
  return {
    schemaVersion: R1_G02_SCHEMA_VERSION,
    readModelVersion: "r1-g02-operational-inventory-v2",
    asOf: String(clock?.as_of || ""),
    permissionScope: permissionScope(actor, ownershipCycleId),
    object: { vehicleId: String(cycle.vehicle_id), ownershipCycleId: String(cycle.id),
      cycleStatus: String(cycle.status) },
    lots: batchRows(results[2]).map(physicalLotRow),
    movements: batchRows(results[3]).map(publicMovement),
    returnableInstalls: batchRows(results[4]).map((row) => ({
      movementId: Number(row.movement_id), lotId: String(row.lot_id),
      itemName: String(row.item_name), returnableQuantity: Number(row.returnable_quantity),
    })),
  };
}

async function eventFacts(input) {
  const recordedAt = new Date().toISOString();
  const revisionId = await stableId("event-revision", `${input.eventId}:1`);
  const eventScopeId = await stableId("scope", `${input.actor.membershipId}:event:${input.eventId}`);
  const projectionHash = await objectHash({ eventId: input.eventId, revision: 1,
    title: input.title, description: input.description, status: input.status,
    attachmentAuthorizationClass: input.attachmentAuthorizationClass,
    businessOccurredOn: input.occurredOn, recordedAt,
    recorderSubjectId: input.actor.subjectId, performerSubjectId: input.actor.subjectId,
    assigneeSubjectId: input.actor.subjectId });
  return {
    statements: (db) => [
      db.prepare(`INSERT INTO domain_records
        (id,domain_type,status,vehicle_id,created_by_user_id,created_by,occurred_on)
        VALUES (?,'r1_g05_closeout_event',?,?,?,?,?)`).bind(input.eventId, input.status,
          input.cycle.vehicle_id, input.actor.subjectId, input.actor.fullName, input.occurredOn),
      db.prepare(`INSERT INTO r1_g05_event_envelopes
        (event_id,business_occurred_on,recorded_at,recorder_subject_id,performer_subject_id)
        VALUES (?,?,?,?,?)`).bind(input.eventId, input.occurredOn, recordedAt,
          input.actor.subjectId, input.actor.subjectId),
      db.prepare("INSERT OR IGNORE INTO domain_record_cycles (domain_record_id,ownership_cycle_id) VALUES (?,?)")
        .bind(input.eventId, input.cycle.id),
      db.prepare(`INSERT INTO r1_g05_event_revisions
        (id,event_id,revision,event_type,attachment_authorization_class,title,description,status,
         command_receipt_id,created_by_subject_id,recorded_at)
        VALUES (?,?,1,?,?,?,?,?,?,?,?)`).bind(revisionId, input.eventId, input.eventType,
          input.attachmentAuthorizationClass, input.title, input.description, input.status,
          input.receiptId, input.actor.subjectId, recordedAt),
      db.prepare(`INSERT INTO tasks
        (id,title,description,vehicle_id,assignee,created_by,due_at,priority,tone,status)
        VALUES (?,?,?,?,?,?,NULL,'عادی','neutral','باز')`).bind(input.taskId, input.title,
          input.description, input.cycle.vehicle_id, input.actor.fullName, input.actor.fullName),
      db.prepare("INSERT INTO task_cycles (task_id,ownership_cycle_id) VALUES (?,?)")
        .bind(input.taskId, input.cycle.id),
      db.prepare(`INSERT INTO r1_g05_event_task_links (event_id,task_id,assignee_subject_id)
        VALUES (?,?,?)`).bind(input.eventId, input.taskId, input.actor.subjectId),
      db.prepare(`INSERT INTO r1_g05_membership_object_scopes
        (id,membership_id,scope_kind,object_id,valid_from,granted_by_subject_id,reason)
        VALUES (?,?,'event',?,?,?,'scope inherited from authorized G02 command')`)
        .bind(eventScopeId, input.actor.membershipId, input.eventId,
          input.actor.authorizedAt, input.actor.subjectId),
      ...PROJECTION_KINDS.map((kind) => db.prepare(`INSERT INTO r1_g05_event_projection_heads
        (event_id,projection_kind,source_revision,payload_hash) VALUES (?,?,1,?)`)
        .bind(input.eventId, kind, projectionHash)),
    ],
  };
}

async function effectiveAuthorization(db, subjectId, at) {
  const rows = await all(db, `SELECT membership.id AS membership_id,membership.organization_id,
      assignment.id AS role_assignment_id,assignment.role_id
    FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    WHERE membership.subject_id=? AND membership.valid_from<=?
      AND (membership.valid_to IS NULL OR ?<membership.valid_to)
      AND (membership.disabled_at IS NULL OR ?<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR ?<membership.revoked_at)
      AND assignment.valid_from<=? AND (assignment.valid_to IS NULL OR ?<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR ?<assignment.revoked_at)
    ORDER BY membership.valid_from DESC,assignment.valid_from DESC,membership.id,assignment.id`,
  subjectId, at, at, at, at, at, at, at);
  if (rows.length !== 1) return null;
  const row = rows[0];
  const capabilities = await all(db, `SELECT grant_row.capability_id
    FROM authorization_role_capabilities grant_row
    JOIN authorization_capabilities capability ON capability.id=grant_row.capability_id
    WHERE grant_row.role_id=? ORDER BY grant_row.capability_id`, row.role_id);
  return Object.freeze({
    membershipId: String(row.membership_id), organizationId: String(row.organization_id),
    roleAssignmentId: String(row.role_assignment_id), role: String(row.role_id),
    capabilities: new Set(capabilities.map((entry) => String(entry.capability_id))), authorizedAt: at,
  });
}

function requireRole(actor, role) {
  if (actor.role !== role) throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403,
    "این نقش مجوز انجام این عملیات را ندارد");
}

function canReadFinancialReconciliation(actor) {
  return (actor.role === R1_G02_ROLES.FINANCE || actor.role === R1_G02_ROLES.MANAGEMENT)
    && actor.capabilities.has(G05_CAPABILITIES.FINANCE_READ);
}

function requireCapability(actor, capability) {
  if (!actor.capabilities.has(capability)) throw new ApiError("R1_CAPABILITY_FORBIDDEN", 403,
    "این نقش مجوز انجام این عملیات را ندارد");
}

async function requireObjectScope(db, actor, scopeKind, objectId) {
  const scoped = await first(db, `SELECT scope.id FROM r1_g05_membership_object_scopes scope
    WHERE scope.membership_id=? AND scope.valid_from<=?
      AND (scope.valid_to IS NULL OR ?<scope.valid_to)
      AND (scope.revoked_at IS NULL OR ?<scope.revoked_at)
      AND ((scope.scope_kind='organization' AND scope.object_id=?)
        OR (scope.scope_kind=? AND scope.object_id=?)
        OR (?='ownership_cycle' AND scope.scope_kind='vehicle' AND EXISTS (
          SELECT 1 FROM vehicle_ownership_cycles cycle
          WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id)))
    ORDER BY CASE WHEN scope.scope_kind=? AND scope.object_id=? THEN 0 ELSE 1 END,scope.id LIMIT 1`,
  actor.membershipId, actor.authorizedAt, actor.authorizedAt, actor.authorizedAt,
  actor.organizationId, scopeKind, objectId, scopeKind, objectId, scopeKind, objectId);
  if (!scoped) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  return scoped;
}

function commandReceiptInsertGuarded(db, id, commandType, key, fingerprint, actor,
  capability, ownershipCycleId) {
  return db.prepare(`INSERT INTO r1_g05_command_receipts
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    SELECT ?,?,?,?,'pending',? WHERE EXISTS (
      SELECT 1 FROM r1_g05_organization_memberships membership
      JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
      JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
      JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
      WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
        AND assignment.id=? AND assignment.role_id=? AND grant_row.capability_id=?
        AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
        AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
        AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
        AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
        AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
        AND EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes scope
          WHERE scope.membership_id=membership.id
            AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
            AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
            AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
            AND ((scope.scope_kind='organization' AND scope.object_id=membership.organization_id)
              OR (scope.scope_kind='ownership_cycle' AND scope.object_id=?)
              OR (scope.scope_kind='vehicle' AND EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
                WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id))))
    )`).bind(id, commandType, key, fingerprint, actor.subjectId, actor.membershipId,
      actor.subjectId, actor.organizationId, actor.roleAssignmentId, actor.role,
      capability, ownershipCycleId, ownershipCycleId);
}

async function assertCurrentAuthorization(db, actor, capability, ownershipCycleId) {
  const row = await first(db, `SELECT 1 AS authorized FROM r1_g05_organization_memberships membership
    JOIN r1_g05_membership_role_assignments assignment ON assignment.membership_id=membership.id
    JOIN authorization_roles role ON role.id=assignment.role_id AND role.is_active=1
    JOIN authorization_role_capabilities grant_row ON grant_row.role_id=assignment.role_id
    WHERE membership.id=? AND membership.subject_id=? AND membership.organization_id=?
      AND assignment.id=? AND assignment.role_id=? AND grant_row.capability_id=?
      AND membership.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (membership.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.valid_to)
      AND (membership.disabled_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.disabled_at)
      AND (membership.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<membership.revoked_at)
      AND assignment.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (assignment.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.valid_to)
      AND (assignment.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<assignment.revoked_at)
      AND EXISTS (SELECT 1 FROM r1_g05_membership_object_scopes scope
        WHERE scope.membership_id=membership.id
          AND scope.valid_from<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
          AND (scope.valid_to IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.valid_to)
          AND (scope.revoked_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ','now')<scope.revoked_at)
          AND ((scope.scope_kind='organization' AND scope.object_id=membership.organization_id)
            OR (scope.scope_kind='ownership_cycle' AND scope.object_id=?)
            OR (scope.scope_kind='vehicle' AND EXISTS (SELECT 1 FROM vehicle_ownership_cycles cycle
              WHERE cycle.id=? AND cycle.vehicle_id=scope.object_id))))`, actor.membershipId,
  actor.subjectId, actor.organizationId, actor.roleAssignmentId, actor.role, capability,
  ownershipCycleId, ownershipCycleId);
  if (!row) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
}

async function requireOpenCycle(db, ownershipCycleId, vehicleId, occurredOn) {
  const cycle = await first(db, `SELECT id,vehicle_id,opened_on,closed_on,status
    FROM vehicle_ownership_cycles WHERE id=? AND vehicle_id=? AND closed_on IS NULL
      AND date(?)>=date(opened_on)`, ownershipCycleId, vehicleId, occurredOn);
  if (!cycle) {
    if (await first(db, `SELECT id FROM vehicle_ownership_cycles
      WHERE id=? AND vehicle_id=? AND closed_on IS NOT NULL`, ownershipCycleId, vehicleId)) {
      throw new ApiError("R1_POST_CLOSE_MUTATION_FORBIDDEN", 409,
        "تغییر عادی پس از بستن مالی مجاز نیست");
    }
    throw new ApiError("R1_CYCLE_IDENTITY_MISMATCH", 409,
      "چرخه باز با خودرو و تاریخ رویداد منطبق نیست");
  }
  return { ...cycle, id: String(cycle.id), vehicle_id: String(cycle.vehicle_id) };
}

async function requireLotForCycle(db, actor, lotId, ownershipCycleId) {
  const lot = await first(db, `SELECT lot.*,item.name AS item_name,item.unit,cycle.vehicle_id
    FROM r1_g02_inventory_lots lot JOIN inventory_items item ON item.id=lot.item_id
    JOIN vehicle_ownership_cycles cycle ON cycle.id=lot.context_ownership_cycle_id
    WHERE lot.id=? AND lot.organization_id=? AND lot.context_ownership_cycle_id=?`,
  lotId, actor.organizationId, ownershipCycleId);
  if (!lot) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  return { ...lot, id: String(lot.id), vehicle_id: String(lot.vehicle_id) };
}

async function requireLotByOrganization(db, actor, lotId) {
  const lot = await first(db, `SELECT lot.*,item.name AS item_name,item.unit
    FROM r1_g02_inventory_lots lot JOIN inventory_items item ON item.id=lot.item_id
    WHERE lot.id=? AND lot.organization_id=?`, lotId, actor.organizationId);
  if (!lot) throw new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست");
  return lot;
}

async function requireActivePerson(db, subjectId) {
  if (!await first(db, "SELECT id FROM people WHERE id=? AND active=1", subjectId)) {
    throw new ApiError("R1_PERFORMER_UNAVAILABLE", 409, "انجام‌دهنده canonical فعال نیست");
  }
}

async function requireActiveParty(db, partyId) {
  if (!await first(db, "SELECT id FROM contact_entities WHERE id=? AND active=1", partyId)) {
    throw new ApiError("R1_PARTY_UNAVAILABLE", 409, "طرف حساب فعال پیدا نشد");
  }
}

async function commandRetry(db, commandType, key, fingerprint) {
  const row = await first(db, `SELECT request_fingerprint,state,target_id
    FROM r1_g05_command_receipts WHERE command_type=? AND idempotency_key=?`, commandType, key);
  if (!row) return null;
  if (String(row.request_fingerprint) !== fingerprint) {
    throw new ApiError("R1_IDEMPOTENCY_KEY_REUSED", 409,
      "کلید تکرار با درخواست دیگری استفاده شده است");
  }
  if (row.state !== "completed" || row.target_id == null) {
    throw new ApiError("R1_COMMAND_IN_PROGRESS", 409, "فرمان هم‌اکنون در حال ثبت است");
  }
  return row;
}

function commandReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE r1_g05_command_receipts SET state='completed',target_kind=?,target_id=?,
    result_hash=?,completed_at=CURRENT_TIMESTAMP WHERE id=? AND state='pending'`)
    .bind(targetKind, targetId, resultHash, id);
}

function financeReceiptInsert(db, id, commandType, key, fingerprint, subjectId) {
  return db.prepare(`INSERT INTO finance_idempotency_receipts_v2
    (id,command_type,idempotency_key,request_fingerprint,state,created_by_subject_id)
    VALUES (?,?,?,?,'pending',?)`).bind(id, commandType, key, fingerprint, subjectId);
}

function financeReceiptComplete(db, id, targetKind, targetId, resultHash) {
  return db.prepare(`UPDATE finance_idempotency_receipts_v2 SET state='completed',target_kind=?,
    target_id=?,target_revision=0,result_hash=?,completed_at=CURRENT_TIMESTAMP
    WHERE id=? AND state='pending'`).bind(targetKind, targetId, resultHash, id);
}

function financeAuditInsert(db, id, targetKind, targetId, subjectId, reasonCode,
  afterHash, receiptId) {
  return db.prepare(`INSERT INTO finance_audit_events_v2
    (id,target_kind,target_id,action,actor_subject_id,reason_code,after_hash,idempotency_receipt_id)
    VALUES (?,?,?,'create',?,?,?,?)`).bind(id, targetKind, targetId, subjectId,
      reasonCode, afterHash, receiptId);
}

function auditInsert(db, id, actor, ownershipCycleId, receiptId, targetKind,
  targetId, action, reasonCode, fingerprint) {
  return db.prepare(`INSERT INTO r1_g02_audit_events
    (id,organization_id,ownership_cycle_id,command_receipt_id,target_kind,target_id,
     action,actor_subject_id,reason_code,request_fingerprint)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(id, actor.organizationId, ownershipCycleId,
      receiptId, targetKind, targetId, action, actor.subjectId, reasonCode, fingerprint);
}

async function loadPhysicalLot(db, organizationId, lotId) {
  const row = await first(db, `SELECT lot_id,item_id,item_name,unit,vehicle_id,ownership_cycle_id,
      receipt_event_id,receipt_movement_id,received_quantity,received_on,source_reference,source_identity,
      baseline_quantity,installed_quantity,returned_quantity,on_hand_quantity,net_installed_quantity,
      legacy_item_quantity,balance_state FROM r1_g02_lot_reconciliation_v1
    WHERE organization_id=? AND lot_id=?`, organizationId, lotId);
  return row ? physicalLotRow(row) : null;
}

async function loadValuationRow(db, organizationId, lotId) {
  return first(db, `SELECT reconciliation.*,lot.context_vehicle_id AS vehicle_id,
      lot.context_ownership_cycle_id AS ownership_cycle_id
    FROM r1_g02_lot_reconciliation_v1 reconciliation
    JOIN r1_g02_inventory_lots lot ON lot.id=reconciliation.lot_id
    WHERE reconciliation.organization_id=? AND reconciliation.lot_id=?`, organizationId, lotId);
}

async function loadValuation(db, organizationId, lotId) {
  const row = await loadValuationRow(db, organizationId, lotId);
  if (!row || !row.purchase_obligation_id) return null;
  const obligation = await first(db, `SELECT effective_state,allocated_amount_rial,outstanding_amount_rial
    FROM finance_obligation_effective_states_v2 WHERE id=?`, row.purchase_obligation_id);
  return financialLotRow({ ...row, settlement_state: obligation?.effective_state,
    allocated_amount_rial: obligation?.allocated_amount_rial,
    outstanding_amount_rial: obligation?.outstanding_amount_rial });
}

async function loadValuationEvent(db, organizationId, eventId) {
  const row = await first(db, `SELECT event_id,lot_id,vehicle_id,ownership_cycle_id,
      business_occurred_on,source_identity,created_by_subject_id,created_at
    FROM r1_g02_lot_valuation_events WHERE organization_id=? AND event_id=?`,
  organizationId, eventId);
  return row ? {
    eventId: String(row.event_id), lotId: String(row.lot_id), vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id),
    businessOccurredOn: String(row.business_occurred_on), sourceIdentity: String(row.source_identity),
    createdBySubjectId: String(row.created_by_subject_id), createdAt: String(row.created_at),
  } : null;
}

async function loadMovement(db, organizationId, movementId) {
  return first(db, `SELECT * FROM r1_g02_movement_ledger_v1
    WHERE organization_id=? AND movement_id=?`, organizationId, Number(movementId));
}

async function loadSettlement(db, organizationId, lotId) {
  const row = await first(db, `SELECT settlement.*,obligation.effective_amount_rial,
      obligation.outstanding_amount_rial,obligation.effective_state
    FROM r1_g02_settlement_links settlement
    JOIN finance_obligation_effective_states_v2 obligation
      ON obligation.id=settlement.purchase_obligation_id
    WHERE settlement.organization_id=? AND settlement.lot_id=?`, organizationId, lotId);
  return row ? {
    lotId: String(row.lot_id), purchaseObligationId: String(row.purchase_obligation_id),
    bankFactId: String(row.bank_fact_id), allocationId: String(row.allocation_id),
    amountRial: Number(row.effective_amount_rial), outstandingAmountRial: Number(row.outstanding_amount_rial),
    settlementState: String(row.effective_state), settledBySubjectId: String(row.settled_by_subject_id),
    settledOn: String(row.settled_on),
  } : null;
}

function physicalLotRow(row) {
  return {
    lotId: String(row.lot_id), itemId: Number(row.item_id), itemName: String(row.item_name),
    unit: String(row.unit), vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id), receiptEventId: String(row.receipt_event_id),
    receiptMovementId: Number(row.receipt_movement_id), receivedQuantity: Number(row.received_quantity),
    receivedOn: String(row.received_on), sourceReference: String(row.source_reference),
    sourceIdentity: String(row.source_identity),
    baselineQuantity: Number(row.baseline_quantity), installedQuantity: Number(row.installed_quantity),
    returnedQuantity: Number(row.returned_quantity), onHandQuantity: Number(row.on_hand_quantity),
    netInstalledQuantity: Number(row.net_installed_quantity), legacyItemQuantity: Number(row.legacy_item_quantity),
    balanceState: String(row.balance_state),
  };
}

function financialLotRow(row) {
  return {
    ...physicalLotRow(row), valuationState: String(row.valuation_state),
    valuationEventId: nullableString(row.valuation_event_id),
    purchaseObligationId: nullableString(row.purchase_obligation_id),
    supplierPartyId: nullableString(row.supplier_party_id),
    evidenceAttachmentId: nullableString(row.evidence_attachment_id),
    evidenceContentSha256: nullableString(row.evidence_content_sha256),
    unitCostRial: nullableNumber(row.unit_cost_rial),
    purchaseObligationAmountRial: nullableNumber(row.purchase_obligation_amount_rial),
    netDirectCostRial: nullableNumber(row.net_direct_cost_rial),
    remainingInventoryAssetRial: nullableNumber(row.remaining_inventory_asset_rial),
    allocatedAmountRial: nullableNumber(row.allocated_amount_rial),
    outstandingAmountRial: nullableNumber(row.outstanding_amount_rial),
    settlementState: nullableString(row.settlement_state),
    bankFactId: nullableString(row.bank_fact_id), allocationId: nullableString(row.allocation_id),
  };
}

function movementRow(row) {
  return {
    movementId: Number(row.movement_id), lotId: String(row.lot_id), itemId: Number(row.item_id),
    itemName: String(row.item_name), unit: String(row.unit), eventId: String(row.event_id),
    taskId: nullableNumber(row.task_id), vehicleId: String(row.vehicle_id),
    ownershipCycleId: String(row.ownership_cycle_id), movementKind: String(row.movement_kind),
    parentMovementId: nullableNumber(row.parent_movement_id), quantity: Number(row.quantity),
    stockEffect: Number(row.stock_effect), reasonCode: String(row.reason_code),
    businessOccurredOn: String(row.business_occurred_on), sourceReference: String(row.source_reference),
    sourceIdentity: String(row.source_identity),
    recorderSubjectId: String(row.recorder_subject_id), performerSubjectId: String(row.performer_subject_id),
    createdAt: String(row.created_at),
  };
}

function publicMovement(row) {
  if (!row) return null;
  return movementRow(row);
}

function cycleCostRow(row) {
  return {
    vehicleId: String(row.vehicle_id), ownershipCycleId: String(row.ownership_cycle_id),
    lotId: String(row.lot_id), itemId: Number(row.item_id), itemName: String(row.item_name),
    purchaseObligationId: String(row.purchase_obligation_id), partyId: String(row.party_id),
    evidenceAttachmentId: String(row.evidence_attachment_id),
    evidenceContentSha256: String(row.evidence_content_sha256),
    valuationEventId: String(row.valuation_event_id), installEventId: String(row.install_event_id),
    installMovementId: Number(row.install_movement_id),
    netInstalledQuantity: Number(row.net_installed_quantity),
    attributedCostRial: Number(row.attributed_cost_rial),
    sourceObligationAmountRial: Number(row.source_obligation_amount_rial),
    sourceAllocatedAmountRial: Number(row.source_allocated_amount_rial),
    sourceOutstandingAmountRial: Number(row.source_outstanding_amount_rial),
    sourceSettlementState: String(row.source_settlement_state),
    allocationId: nullableString(row.allocation_id), bankFactId: nullableString(row.bank_fact_id),
  };
}

function spineRow(row) {
  return {
    effectiveSaleRevenueRial: Number(row.effective_sale_revenue_rial),
    acquisitionCostRial: Number(row.acquisition_cost_rial), directCostRial: Number(row.direct_cost_rial),
    vehicleProfitRial: Number(row.vehicle_profit_rial),
    unresolvedMaterialCount: Number(row.unresolved_material_count),
    evidenceGapCount: Number(row.evidence_gap_count),
    inventoryEffectGapCount: Number(row.inventory_effect_gap_count),
    inventoryEffectCount: Number(row.inventory_effect_count),
    partyBalanceResidualRial: Number(row.party_balance_residual_rial),
    pendingAttachmentCount: Number(row.pending_attachment_count),
    untracedFinanceCount: Number(row.untraced_finance_count),
    bankFactResidualRial: Number(row.bank_fact_residual_rial),
    completenessState: String(row.completeness_state),
  };
}

function permissionScope(actor, ownershipCycleId) {
  return { organizationId: actor.organizationId, ownershipCycleId,
    membershipId: actor.membershipId, role: actor.role, subjectId: actor.subjectId };
}

function mapDatabaseError(message) {
  if (message.includes("R1_G02_INSUFFICIENT_LOT_STOCK")) {
    return new ApiError("R1_G02_INSUFFICIENT_LOT_STOCK", 409, "موجودی lot برای نصب کافی نیست");
  }
  if (message.includes("R1_G02_RETURN_EXCEEDS_OR_PREDATES_INSTALL")) {
    return new ApiError("R1_G02_RETURN_INVALID", 409,
      "مقدار برگشت یا تاریخ آن با نصب canonical منطبق نیست");
  }
  if (message.includes("R1_G02_MOVEMENT_LINEAGE_INVALID")
    || message.includes("R1_G02_LOT_LINEAGE_INVALID")) {
    return new ApiError("R1_G02_MOVEMENT_LINEAGE_INVALID", 409,
      "پیوند سازمان، lot، خودرو، چرخه، حرکت یا رویداد نامعتبر است");
  }
  if (message.includes("R1_G02_VALUATION_LINEAGE_INVALID")) {
    return new ApiError("R1_G02_VALUATION_LINEAGE_INVALID", 409,
      "قیمت‌گذاری با lot، چرخه، تعهد یا مدرک canonical منطبق نیست");
  }
  if (message.includes("R1_G02_ALLOCATION_CROSS_CYCLE_FORBIDDEN")) {
    return new ApiError("R1_G02_ALLOCATION_CROSS_CYCLE_FORBIDDEN", 409,
      "تخصیص مالی بین چرخه‌ها مجاز نیست");
  }
  if (message.includes("R1_G02_SETTLEMENT_LINEAGE_INVALID")) {
    return new ApiError("R1_G02_SETTLEMENT_LINEAGE_INVALID", 409,
      "تسویه با تعهد و چرخه canonical منطبق نیست");
  }
  if (message.includes("R1_G05_POST_CLOSE_MUTATION_FORBIDDEN")) {
    return new ApiError("R1_POST_CLOSE_MUTATION_FORBIDDEN", 409,
      "تغییر عادی پس از بستن مالی مجاز نیست");
  }
  if (message.includes("R1_ALLOCATION_EXCEEDS_RESIDUAL")) {
    return new ApiError("R1_ALLOCATION_EXCEEDS_RESIDUAL", 409,
      "مبلغ تخصیص از مانده مجاز بیشتر است");
  }
  if (message.includes("UNIQUE constraint failed")) {
    return new ApiError("R1_CANONICAL_CONFLICT", 409, "ثبت با حقیقت پایدار موجود تعارض دارد");
  }
  return null;
}

function rejectClientAuthorityFields(body) {
  for (const field of AUTHORITY_FIELDS) {
    if (Object.hasOwn(body, field)) throw new ApiError("R1_CLIENT_AUTHORITY_FIELD_FORBIDDEN", 400,
      "فیلدهای اختیار و هویت فقط در سمت سرور تعیین می‌شوند");
  }
}

async function jsonBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ApiError("R1_JSON_REQUIRED", 415, "بدنه JSON لازم است");
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError("R1_JSON_INVALID", 400, "بدنه JSON معتبر نیست");
  }
  return body;
}

function idempotencyKey(request) {
  return requiredText(request.headers.get("idempotency-key"), "idempotency-key", 180);
}

function requiredText(value, field, maxLength) {
  const result = String(value ?? "").trim();
  if (!result || result.length > maxLength) throw new ApiError("R1_FIELD_INVALID", 400,
    `${field} الزامی یا بیش از حد مجاز است`);
  return result;
}

function optionalText(value, maxLength) {
  if (value == null || String(value).trim() === "") return null;
  const result = String(value).trim();
  if (result.length > maxLength) throw new ApiError("R1_FIELD_INVALID", 400,
    "طول فیلد بیش از حد مجاز است");
  return result;
}

function requiredBusinessDate(value, field) {
  const result = requiredText(value, field, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(result);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  const parsed = match ? new Date(Date.UTC(year, month - 1, day)) : null;
  if (!parsed || parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day) {
    throw new ApiError("R1_BUSINESS_DATE_INVALID", 400, `${field} باید تاریخ معتبر YYYY-MM-DD باشد`);
  }
  return result;
}

function positiveInteger(value, field, money = false) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new ApiError(
    money ? "R1_MONEY_INTEGER_REQUIRED" : "R1_POSITIVE_INTEGER_REQUIRED", 400,
    `${field} باید عدد صحیح مثبت امن باشد`);
  return value;
}

async function stableId(kind, seed) {
  return `r1g02-${kind}-${(await sha256Hex(seed)).slice(0, 32)}`;
}

async function stableIntegerId(seed) {
  return Number.parseInt((await sha256Hex(seed)).slice(0, 12), 16);
}

async function objectHash(value) {
  return sha256Hex(canonicalJson(value));
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256Hex(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function first(db, sql, ...args) {
  return db.prepare(sql).bind(...args).first();
}

async function all(db, sql, ...args) {
  const result = await db.prepare(sql).bind(...args).all();
  return result.results ?? [];
}

function batchRows(result) {
  return result?.results ?? [];
}

function firstBatchRow(result) {
  return batchRows(result)[0] ?? null;
}

function nullableString(value) {
  return value == null ? null : String(value);
}

function nullableNumber(value) {
  return value == null ? null : Number(value);
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

function apiError(error) {
  return json({ error: { code: error.code, message: error.message } }, error.status);
}

function unavailable() {
  return apiError(new ApiError("R1_RESOURCE_UNAVAILABLE", 404, "منبع در دسترس نیست"));
}

function internalError() {
  return apiError(new ApiError("R1_INTERNAL_ERROR", 500, "خطای داخلی سامانه"));
}
