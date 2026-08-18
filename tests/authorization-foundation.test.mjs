import assert from "node:assert/strict";
import test from "node:test";
import {
  AuthorizationDeniedError,
  AuthorizationService,
  adaptLegacyProfile,
  legacyCapabilitiesFor,
} from "../src/platform/authorization/index.js";

const NOW = "2026-08-18T08:00:00.000Z";

function directory({ assignments = {}, capabilities = {}, delegations = {} } = {}) {
  return {
    async listAssignments(subjectId) { return assignments[subjectId] ?? []; },
    async listCapabilities({ roleIds, positionIds }) {
      return [...roleIds, ...positionIds].flatMap((id) => capabilities[id] ?? []);
    },
    async listDelegationsTo(subjectId) { return delegations[subjectId] ?? []; },
  };
}

test("active role and position assignments grant capabilities without named-person rules", async () => {
  const service = new AuthorizationService(directory({
    assignments: { "subject-17": [{ validFrom: "2026-01-01T00:00:00Z", validTo: null, roleIds: ["operations"], positionIds: ["vehicle_intake"] }] },
    capabilities: { operations: ["operations.read"], vehicle_intake: ["vehicle.intake"] },
  }));
  assert.equal((await service.decide({ subjectId: "subject-17", capability: "vehicle.intake", at: NOW })).allowed, true);
  assert.equal((await service.decide({ subjectId: "subject-17", capability: "operations.read", at: NOW })).allowed, true);
});

test("expired and future assignments deny access", async () => {
  const service = new AuthorizationService(directory({
    assignments: { actor: [
      { validFrom: "2025-01-01T00:00:00Z", validTo: "2025-02-01T00:00:00Z", roleIds: ["manager"], positionIds: [] },
      { validFrom: "2027-01-01T00:00:00Z", validTo: null, roleIds: ["manager"], positionIds: [] },
    ] },
    capabilities: { manager: ["manager_private.read"] },
  }));
  const result = await service.decide({ subjectId: "actor", capability: "manager_private.read", at: NOW });
  assert.deepEqual(result, { outcome: "deny", allowed: false, reason: "capability-not-granted", delegationId: undefined });
});

test("delegation is time-bound, scoped and cannot exceed delegator authority", async () => {
  const common = { id: "delegation-1", delegatorSubjectId: "owner", delegateSubjectId: "cover", capabilities: ["approval.review"], scope: { queueId: "intake" }, validFrom: "2026-08-17T00:00:00Z", validTo: "2026-08-19T00:00:00Z" };
  const service = new AuthorizationService(directory({
    assignments: { owner: [{ validFrom: "2026-01-01T00:00:00Z", validTo: null, roleIds: ["reviewer"], positionIds: [] }], cover: [] },
    capabilities: { reviewer: ["approval.review"] },
    delegations: { cover: [common] },
  }));
  assert.equal((await service.decide({ subjectId: "cover", capability: "approval.review", context: { queueId: "intake" }, at: NOW })).reason, "active-delegation");
  assert.equal((await service.decide({ subjectId: "cover", capability: "approval.review", context: { queueId: "finance" }, at: NOW })).allowed, false);

  const excessive = new AuthorizationService(directory({ assignments: { owner: [], cover: [] }, delegations: { cover: [common] } }));
  assert.equal((await excessive.decide({ subjectId: "cover", capability: "approval.review", context: { queueId: "intake" }, at: NOW })).allowed, false);
});

test("revoked delegation denies access from the revocation instant", async () => {
  const service = new AuthorizationService(directory({
    assignments: { owner: [{ validFrom: "2026-01-01T00:00:00Z", validTo: null, roleIds: ["reviewer"], positionIds: [] }] },
    capabilities: { reviewer: ["approval.review"] },
    delegations: { cover: [{ id: "revoked", delegatorSubjectId: "owner", capabilities: ["approval.review"], scope: {}, validFrom: "2026-08-01T00:00:00Z", validTo: "2026-09-01T00:00:00Z", revokedAt: "2026-08-18T07:59:00Z" }] },
  }));
  assert.equal((await service.decide({ subjectId: "cover", capability: "approval.review", at: NOW })).allowed, false);
});

test("require returns a stable machine-readable forbidden error", async () => {
  const service = new AuthorizationService(directory());
  await assert.rejects(
    service.require({ subjectId: "any-subject", capability: "finance.read", at: NOW }),
    (error) => error instanceof AuthorizationDeniedError && error.code === "AUTHORIZATION_FORBIDDEN" && error.capability === "finance.read",
  );
});

test("legacy adapter maps access classes, not person identities, and keeps private data isolated", () => {
  const operationsA = adaptLegacyProfile({ id: "subject-a", accessLevel: "operations_no_finance" }, { validFrom: NOW });
  const operationsB = adaptLegacyProfile({ id: "subject-b", accessLevel: "operations_no_finance" }, { validFrom: NOW });
  assert.deepEqual(operationsA.roleIds, operationsB.roleIds);
  assert.deepEqual(legacyCapabilitiesFor(operationsA), ["operations.read", "operations.write"]);
  assert.equal(legacyCapabilitiesFor(operationsA).includes("finance.read"), false);
  assert.equal(legacyCapabilitiesFor(operationsA).includes("manager_private.read"), false);
  assert.equal(legacyCapabilitiesFor(adaptLegacyProfile({ id: "subject-c", accessLevel: "full" })).includes("manager_private.read"), true);
});
