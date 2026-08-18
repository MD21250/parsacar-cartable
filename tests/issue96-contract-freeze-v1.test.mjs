import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTOR_ROLES,
  BUSINESS_TIMEZONE,
  CANONICAL_CURRENCY,
  ContractViolation,
  assertCurrentRevision,
  canonicalActorAssignments,
  canonicalEventTime,
  canonicalMoney,
  canonicalPartyRef,
  criticalCommandEnvelope,
  resolveIdempotentReplay,
} from "../src/contracts/party-event-money-time-v1.js";

function violation(code, status = undefined) {
  return (error) => error instanceof ContractViolation
    && error.code === code
    && (status === undefined || error.status === status);
}

test("Party identity is separate from authentication subject", () => {
  assert.deepEqual(canonicalPartyRef({ partyId: "party-42" }), { partyId: "party-42" });
  assert.throws(
    () => canonicalPartyRef({ partyId: "party-42", authSubjectId: "login-7" }),
    violation("PARTY_AUTH_SUBJECT_CONFLATED"),
  );
});

test("actor roles remain independent and legacy created_by maps only to recorder", () => {
  assert.ok(ACTOR_ROLES.includes("recorder") && ACTOR_ROLES.includes("performer") && ACTOR_ROLES.includes("payer"));
  assert.ok(!ACTOR_ROLES.includes("creator"));
  const actors = canonicalActorAssignments([
    { role: "recorder", party: { partyId: "party-staff" }, authSubjectId: "subject-staff" },
    { role: "performer", party: { partyId: "party-contractor" } },
    { role: "payer", party: { partyId: "party-customer" } },
  ]);
  assert.deepEqual(actors.map(({ role, party }) => [role, party.partyId]), [
    ["recorder", "party-staff"],
    ["performer", "party-contractor"],
    ["payer", "party-customer"],
  ]);
  assert.throws(
    () => canonicalActorAssignments([{ role: "creator", party: { partyId: "party-staff" } }]),
    violation("ACTOR_ROLE_UNSUPPORTED"),
  );
  assert.throws(() => canonicalActorAssignments([{ party: { partyId: "party-staff" } }]), violation("ACTOR_ROLE_REQUIRED"));
});

test("Money boundary requires IRR and explicit integer Rial/Toman input", () => {
  assert.equal(CANONICAL_CURRENCY, "IRR");
  assert.deepEqual(canonicalMoney({ amount: 1250, currency: "IRR", inputUnit: "RIAL" }), { amountRial: 1250, currency: "IRR" });
  assert.deepEqual(canonicalMoney({ amount: 1250, currency: "IRR", inputUnit: "TOMAN" }), { amountRial: 12500, currency: "IRR" });
  assert.throws(() => canonicalMoney({ amount: 12.5, currency: "IRR", inputUnit: "RIAL" }), violation("MONEY_AMOUNT_INVALID"));
  assert.throws(() => canonicalMoney({ amount: 1250, currency: "IRR" }), violation("MONEY_UNIT_REQUIRED"));
  assert.throws(() => canonicalMoney({ amount: 1250, inputUnit: "RIAL" }), violation("MONEY_CURRENCY_REQUIRED"));
});

test("event and recorded time are separate in Asia/Tehran", () => {
  assert.equal(BUSINESS_TIMEZONE, "Asia/Tehran");
  assert.deepEqual(canonicalEventTime({
    precision: "instant",
    occurredAt: "2026-08-18T09:30:00+03:30",
    recordedAt: "2026-08-18T10:00:00+03:30",
    timezone: "Asia/Tehran",
  }), {
    precision: "instant",
    occurredAt: "2026-08-18T09:30:00+03:30",
    recordedAt: "2026-08-18T10:00:00+03:30",
    timezone: "Asia/Tehran",
  });
  assert.throws(() => canonicalEventTime({
    precision: "instant",
    occurredAt: "2026-08-18T09:30:00+03:30",
    recordedAt: "2026-08-18",
    timezone: "Asia/Tehran",
  }), violation("RECORDED_AT_INVALID"));
});

test("date precision never invents an occurrence time", () => {
  assert.deepEqual(canonicalEventTime({
    precision: "date",
    localDate: "2026-08-18",
    recordedAt: "2026-08-19T08:00:00+03:30",
    timezone: "Asia/Tehran",
  }), {
    precision: "date",
    localDate: "2026-08-18",
    recordedAt: "2026-08-19T08:00:00+03:30",
    timezone: "Asia/Tehran",
  });
  assert.throws(() => canonicalEventTime({
    precision: "date",
    localDate: "2026-08-18",
    occurredAt: "2026-08-18T00:00:00+03:30",
    recordedAt: "2026-08-19T08:00:00+03:30",
    timezone: "Asia/Tehran",
  }), violation("OCCURRED_TIME_INVENTED"));
  assert.throws(() => canonicalEventTime({
    precision: "date",
    localDate: "2026-02-30",
    recordedAt: "2026-03-01T08:00:00+03:30",
    timezone: "Asia/Tehran",
  }), violation("OCCURRED_DATE_INVALID"));
});

test("critical commands require idempotency and updates require expected revision", () => {
  assert.deepEqual(criticalCommandEnvelope({
    commandType: "party.update",
    mutation: "update",
    idempotencyKey: "party.update:request-0001",
    expectedRevision: 4,
  }), {
    contractVersion: "party-event-money-time.v1",
    commandType: "party.update",
    mutation: "update",
    idempotencyKey: "party.update:request-0001",
    expectedRevision: 4,
  });
  assert.throws(() => criticalCommandEnvelope({ commandType: "party.create", mutation: "create" }), violation("IDEMPOTENCY_KEY_REQUIRED"));
  assert.throws(() => criticalCommandEnvelope({
    commandType: "party.update",
    mutation: "update",
    idempotencyKey: "party.update:request-0002",
  }), violation("EXPECTED_REVISION_REQUIRED"));
});

test("idempotent retry replays same fingerprint and rejects key reuse", () => {
  const previous = { requestFingerprint: "sha256:abc", result: { partyId: "party-42", revision: 1 } };
  assert.deepEqual(resolveIdempotentReplay(previous, "sha256:abc"), { state: "replay", result: previous.result });
  assert.throws(() => resolveIdempotentReplay(previous, "sha256:different"), violation("IDEMPOTENCY_KEY_REUSED", 409));
  assert.deepEqual(resolveIdempotentReplay(null, "sha256:new"), { state: "new" });
  assert.throws(() => resolveIdempotentReplay(null, ""), violation("REQUEST_FINGERPRINT_REQUIRED"));
});

test("stale revisions fail with a machine-readable conflict", () => {
  assert.equal(assertCurrentRevision(7, 7), true);
  assert.throws(() => assertCurrentRevision(6, 7), (error) => violation("STALE_REVISION", 409)(error)
    && error.details.expectedRevision === 6
    && error.details.currentRevision === 7);
});
