export const AUTHORIZATION_DECISIONS = Object.freeze({
  ALLOW: "allow",
  DENY: "deny",
});

export function isActiveInterval(record, at) {
  const instant = toEpoch(at, "authorization time");
  const startsAt = toEpoch(record.validFrom, "validFrom");
  const endsAt = record.validTo == null ? null : toEpoch(record.validTo, "validTo");
  return startsAt <= instant && (endsAt == null || instant < endsAt);
}

export function assertValidInterval(record) {
  const startsAt = toEpoch(record.validFrom, "validFrom");
  if (record.validTo != null && toEpoch(record.validTo, "validTo") <= startsAt) {
    throw new TypeError("validTo must be later than validFrom");
  }
}

export function normalizeScope(scope) {
  if (scope == null) return Object.freeze({});
  if (typeof scope !== "object" || Array.isArray(scope)) {
    throw new TypeError("authorization scope must be an object");
  }
  return Object.freeze({ ...scope });
}

function toEpoch(value, label) {
  const epoch = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(epoch)) throw new TypeError(`${label} must be a valid timestamp`);
  return epoch;
}
