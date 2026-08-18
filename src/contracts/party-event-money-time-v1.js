export const CONTRACT_VERSION = "party-event-money-time.v1";
export const BUSINESS_TIMEZONE = "Asia/Tehran";
export const CANONICAL_CURRENCY = "IRR";

export const ACTOR_ROLES = Object.freeze([
  "recorder",
  "performer",
  "payer",
  "recipient",
  "approver",
  "reviewer",
  "assignee",
  "custodian",
  "counterparty",
]);

export class ContractViolation extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = "ContractViolation";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function requiredString(value, code, field) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new ContractViolation(code, `${field} is required`, 400, { field });
  return normalized;
}

export function canonicalPartyRef(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("PARTY_REF_REQUIRED", "party reference is required");
  }
  if ("authSubjectId" in input) {
    throw new ContractViolation(
      "PARTY_AUTH_SUBJECT_CONFLATED",
      "authentication subject is not a canonical party reference",
      400,
      { field: "authSubjectId" },
    );
  }
  return Object.freeze({ partyId: requiredString(input.partyId, "PARTY_ID_REQUIRED", "partyId") });
}

export function canonicalActorAssignments(assignments) {
  if (!Array.isArray(assignments) || assignments.length === 0) {
    throw new ContractViolation("ACTOR_ASSIGNMENTS_REQUIRED", "at least one explicit actor assignment is required");
  }
  const seen = new Set();
  return Object.freeze(assignments.map((assignment, index) => {
    const role = requiredString(assignment?.role, "ACTOR_ROLE_REQUIRED", `actors[${index}].role`);
    if (!ACTOR_ROLES.includes(role)) {
      throw new ContractViolation("ACTOR_ROLE_UNSUPPORTED", `unsupported actor role: ${role}`, 400, { role });
    }
    const party = canonicalPartyRef(assignment?.party);
    const authSubjectId = assignment?.authSubjectId == null
      ? undefined
      : requiredString(assignment.authSubjectId, "AUTH_SUBJECT_ID_INVALID", `actors[${index}].authSubjectId`);
    const identity = `${role}:${party.partyId}`;
    if (seen.has(identity)) {
      throw new ContractViolation("ACTOR_ASSIGNMENT_DUPLICATE", "duplicate actor assignment", 409, { role, partyId: party.partyId });
    }
    seen.add(identity);
    return Object.freeze({ role, party, ...(authSubjectId ? { authSubjectId } : {}) });
  }));
}

export function canonicalMoney(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("MONEY_REQUIRED", "money value is required");
  }
  const currency = requiredString(input.currency, "MONEY_CURRENCY_REQUIRED", "currency");
  if (currency !== CANONICAL_CURRENCY) {
    throw new ContractViolation("MONEY_CURRENCY_UNSUPPORTED", "V1 supports IRR only", 400, { currency });
  }
  const inputUnit = requiredString(input.inputUnit, "MONEY_UNIT_REQUIRED", "inputUnit");
  if (!Number.isSafeInteger(input.amount) || input.amount < 0) {
    throw new ContractViolation("MONEY_AMOUNT_INVALID", "amount must be a non-negative safe integer", 400, { amount: input.amount });
  }
  if (!(["RIAL", "TOMAN"].includes(inputUnit))) {
    throw new ContractViolation("MONEY_UNIT_UNSUPPORTED", "inputUnit must be RIAL or TOMAN", 400, { inputUnit });
  }
  const amountRial = inputUnit === "TOMAN" ? input.amount * 10 : input.amount;
  if (!Number.isSafeInteger(amountRial)) {
    throw new ContractViolation("MONEY_AMOUNT_OVERFLOW", "Rial conversion exceeds safe integer range");
  }
  return Object.freeze({ amountRial, currency: CANONICAL_CURRENCY });
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function validDateOnly(value) {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validOffsetInstant(value) {
  return OFFSET_INSTANT.test(value) && Number.isFinite(Date.parse(value));
}

function requireBusinessTimezone(timezone) {
  if (timezone !== BUSINESS_TIMEZONE) {
    throw new ContractViolation("TIMEZONE_UNSUPPORTED", `business timezone must be ${BUSINESS_TIMEZONE}`, 400, { timezone });
  }
}

export function canonicalEventTime(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("EVENT_TIME_REQUIRED", "event time is required");
  }
  requireBusinessTimezone(input.timezone);
  if (!validOffsetInstant(String(input.recordedAt || ""))) {
    throw new ContractViolation("RECORDED_AT_INVALID", "recordedAt must be an offset-aware instant");
  }
  if (input.precision === "date") {
    if (!validDateOnly(String(input.localDate || ""))) {
      throw new ContractViolation("OCCURRED_DATE_INVALID", "localDate must be an ISO calendar date");
    }
    if (input.occurredAt != null) {
      throw new ContractViolation("OCCURRED_TIME_INVENTED", "date precision must not include an invented occurredAt time");
    }
    return Object.freeze({
      precision: "date",
      localDate: input.localDate,
      timezone: BUSINESS_TIMEZONE,
      recordedAt: input.recordedAt,
    });
  }
  if (input.precision === "instant") {
    if (!validOffsetInstant(String(input.occurredAt || ""))) {
      throw new ContractViolation("OCCURRED_AT_INVALID", "occurredAt must be an offset-aware instant");
    }
    return Object.freeze({
      precision: "instant",
      occurredAt: input.occurredAt,
      timezone: BUSINESS_TIMEZONE,
      recordedAt: input.recordedAt,
    });
  }
  throw new ContractViolation("TIME_PRECISION_UNSUPPORTED", "precision must be date or instant");
}

export function criticalCommandEnvelope(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractViolation("COMMAND_ENVELOPE_REQUIRED", "critical command envelope is required");
  }
  const commandType = requiredString(input.commandType, "COMMAND_TYPE_REQUIRED", "commandType");
  const idempotencyKey = requiredString(input.idempotencyKey, "IDEMPOTENCY_KEY_REQUIRED", "idempotencyKey");
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(idempotencyKey)) {
    throw new ContractViolation("IDEMPOTENCY_KEY_INVALID", "idempotencyKey must be 8-128 stable ASCII characters");
  }
  const mutation = requiredString(input.mutation, "MUTATION_KIND_REQUIRED", "mutation");
  if (!(["create", "update"].includes(mutation))) {
    throw new ContractViolation("MUTATION_KIND_UNSUPPORTED", "mutation must be create or update");
  }
  if (mutation === "update" && (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)) {
    throw new ContractViolation("EXPECTED_REVISION_REQUIRED", "updates require a non-negative expectedRevision");
  }
  if (mutation === "create" && input.expectedRevision != null) {
    throw new ContractViolation("EXPECTED_REVISION_NOT_ALLOWED", "creates must not invent an existing revision");
  }
  return Object.freeze({
    contractVersion: CONTRACT_VERSION,
    commandType,
    mutation,
    idempotencyKey,
    ...(mutation === "update" ? { expectedRevision: input.expectedRevision } : {}),
  });
}

export function assertCurrentRevision(expectedRevision, currentRevision) {
  if (!Number.isSafeInteger(currentRevision) || currentRevision < 0) {
    throw new ContractViolation("CURRENT_REVISION_INVALID", "current revision must be a non-negative integer", 500);
  }
  if (expectedRevision !== currentRevision) {
    throw new ContractViolation("STALE_REVISION", "resource revision has changed", 409, { expectedRevision, currentRevision });
  }
  return true;
}

export function resolveIdempotentReplay(previous, requestFingerprint) {
  const fingerprint = requiredString(requestFingerprint, "REQUEST_FINGERPRINT_REQUIRED", "requestFingerprint");
  if (!previous) return Object.freeze({ state: "new" });
  if (previous.requestFingerprint !== fingerprint) {
    throw new ContractViolation("IDEMPOTENCY_KEY_REUSED", "idempotency key was reused with a different request", 409);
  }
  return Object.freeze({ state: "replay", result: previous.result });
}
