import assert from "node:assert/strict";
import test from "node:test";
import {
  AuthorizationDeniedError,
  AuthorizationService,
  D1AuthorizationDirectory,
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

test("manager-private and developer capabilities are non-delegable unless policy explicitly opts in", async () => {
  const sensitiveDelegation = (capability) => ({ id: capability, delegatorSubjectId: "owner", capabilities: [capability], scope: {}, validFrom: "2026-08-01T00:00:00Z", validTo: "2026-09-01T00:00:00Z" });
  const sensitiveDirectory = directory({
    assignments: { owner: [{ validFrom: "2026-01-01T00:00:00Z", validTo: null, roleIds: ["sensitive"], positionIds: [] }] },
    capabilities: { sensitive: ["manager_private.read", "developer.ops_diagnostics.read"] },
    delegations: { cover: [sensitiveDelegation("manager_private.read"), sensitiveDelegation("developer.ops_diagnostics.read")] },
  });
  const defaultService = new AuthorizationService(sensitiveDirectory);
  assert.equal((await defaultService.decide({ subjectId: "cover", capability: "manager_private.read", at: NOW })).allowed, false);
  assert.equal((await defaultService.decide({ subjectId: "cover", capability: "developer.ops_diagnostics.read", at: NOW })).allowed, false);

  const explicitPolicy = new AuthorizationService(sensitiveDirectory, { canDelegateCapability: (capability) => capability === "manager_private.read" });
  assert.equal((await explicitPolicy.decide({ subjectId: "cover", capability: "manager_private.read", at: NOW })).allowed, true);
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
  const manager = adaptLegacyProfile({ id: "subject-c", accessLevel: "full" }, { validFrom: NOW });
  assert.equal(legacyCapabilitiesFor(manager).includes("manager_private.read"), false);
  const explicitlyPrivate = adaptLegacyProfile({ id: "subject-c", accessLevel: "full" }, { validFrom: NOW, explicitCapabilities: ["manager_private.read"] });
  assert.equal(legacyCapabilitiesFor(explicitlyPrivate).includes("manager_private.read"), true);
  assert.throws(() => adaptLegacyProfile({ id: "subject-d", accessLevel: "full" }), /cutover validFrom is required/);
});

test("developer compatibility role is read-only and receives no finance or manager-private authority", () => {
  const developer = adaptLegacyProfile({ id: "developer-subject", accessLevel: "developer" }, { validFrom: NOW });
  const capabilities = legacyCapabilitiesFor(developer);
  assert.deepEqual(capabilities, ["developer.ops_diagnostics.read"]);
  assert.equal(capabilities.some((capability) => capability.startsWith("finance.")), false);
  assert.equal(capabilities.includes("manager_private.read"), false);
  assert.equal(capabilities.some((capability) => capability.endsWith(".write") || capability.endsWith(".mutate")), false);
});

test("D1 directory maps 0033 snake-case rows to service DTOs and resolves position roles", async () => {
  const queries = [];
  const db = {
    prepare(sql) {
      return { bind(...params) { return { async all() {
        queries.push({ sql, params });
        if (sql.includes("FROM authorization_assignments")) return { results: [{ id: "a1", subject_id: "subject", role_id: null, position_id: "reviewer", valid_from: "2026-01-01T00:00:00Z", valid_to: null }] };
        if (sql.includes("authorization_position_roles")) return { results: [{ capability_id: "approval.review" }] };
        if (sql.includes("FROM authorization_delegations")) return { results: [{ id: "d1", delegator_subject_id: "owner", delegate_subject_id: "subject", capability_id: "approval.review", scope_json: '{"queueId":"intake"}', valid_from: "2026-08-01T00:00:00Z", valid_to: "2026-09-01T00:00:00Z", revoked_at: null }] };
        return { results: [] };
      } }; } };
    },
  };
  const adapter = new D1AuthorizationDirectory(db);
  assert.deepEqual(await adapter.listAssignments("subject"), [{ id: "a1", subjectId: "subject", validFrom: "2026-01-01T00:00:00Z", validTo: null, roleIds: [], positionIds: ["reviewer"] }]);
  assert.deepEqual(await adapter.listCapabilities({ positionIds: ["reviewer"] }), ["approval.review"]);
  assert.deepEqual(await adapter.listDelegationsTo("subject"), [{ id: "d1", delegatorSubjectId: "owner", delegateSubjectId: "subject", capabilities: ["approval.review"], scope: { queueId: "intake" }, validFrom: "2026-08-01T00:00:00Z", validTo: "2026-09-01T00:00:00Z", revokedAt: null }]);
  const service = new AuthorizationService(adapter);
  assert.equal((await service.decide({ subjectId: "subject", capability: "approval.review", at: NOW })).allowed, true);
  assert.equal(queries.every(({ params }) => params.length > 0), true);
});
