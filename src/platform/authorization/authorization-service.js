import {
  AUTHORIZATION_DECISIONS,
  assertValidInterval,
  isActiveInterval,
  normalizeScope,
} from "./contracts.js";

export class AuthorizationService {
  constructor(directory, { canDelegateCapability = defaultDelegationPolicy } = {}) {
    this.directory = directory;
    this.canDelegateCapability = canDelegateCapability;
  }

  async decide(request) {
    validateRequest(request);
    const at = request.at ?? new Date().toISOString();
    const context = Object.freeze({ ...(request.context ?? {}) });
    const direct = await this.#directCapabilities(request.subjectId, at);

    if (direct.has(request.capability)) {
      return decision(AUTHORIZATION_DECISIONS.ALLOW, "direct-capability");
    }

    const delegations = await this.directory.listDelegationsTo(request.subjectId);
    for (const delegation of delegations) {
      assertValidInterval(delegation);
      if (!isActiveInterval(delegation, at)) continue;
      if (delegation.revokedAt != null && Date.parse(delegation.revokedAt) <= Date.parse(at)) continue;
      if (!delegation.capabilities.includes(request.capability)) continue;
      if (!this.canDelegateCapability(request.capability, delegation)) continue;
      if (!scopeMatches(normalizeScope(delegation.scope), context)) continue;

      // A delegation cannot manufacture authority. Only the delegator's direct,
      // currently active authority is considered; delegation chains are excluded.
      const delegatorCapabilities = await this.#directCapabilities(delegation.delegatorSubjectId, at);
      if (delegatorCapabilities.has(request.capability)) {
        return decision(AUTHORIZATION_DECISIONS.ALLOW, "active-delegation", delegation.id);
      }
    }

    return decision(AUTHORIZATION_DECISIONS.DENY, "capability-not-granted");
  }

  async require(request) {
    const result = await this.decide(request);
    if (result.outcome === AUTHORIZATION_DECISIONS.DENY) {
      throw new AuthorizationDeniedError(request.capability, result.reason);
    }
    return result;
  }

  async #directCapabilities(subjectId, at) {
    const assignments = await this.directory.listAssignments(subjectId);
    const activeAssignments = assignments.filter((assignment) => {
      assertValidInterval(assignment);
      return isActiveInterval(assignment, at);
    });
    const roleIds = new Set(activeAssignments.flatMap((assignment) => assignment.roleIds ?? []));
    const positionIds = new Set(activeAssignments.flatMap((assignment) => assignment.positionIds ?? []));
    return new Set(await this.directory.listCapabilities({ roleIds: [...roleIds], positionIds: [...positionIds] }));
  }
}

export class AuthorizationDeniedError extends Error {
  constructor(capability, reason) {
    super(`Capability denied: ${capability}`);
    this.name = "AuthorizationDeniedError";
    this.code = "AUTHORIZATION_FORBIDDEN";
    this.capability = capability;
    this.reason = reason;
  }
}

function validateRequest(request) {
  if (!request?.subjectId || !request?.capability) {
    throw new TypeError("subjectId and capability are required");
  }
}

function scopeMatches(scope, context) {
  return Object.entries(scope).every(([key, expected]) => {
    const actual = context[key];
    return Array.isArray(expected) ? expected.includes(actual) : actual === expected;
  });
}

function decision(outcome, reason, delegationId) {
  return Object.freeze({ outcome, allowed: outcome === AUTHORIZATION_DECISIONS.ALLOW, reason, delegationId });
}

function defaultDelegationPolicy(capability) {
  return !capability.startsWith("manager_private.") && !capability.startsWith("developer.");
}
