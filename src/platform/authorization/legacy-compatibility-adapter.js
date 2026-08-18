const ACCESS_LEVEL_ROLES = Object.freeze({
  full: ["legacy.manager"],
  finance: ["legacy.finance"],
  operations_no_finance: ["legacy.operations"],
  self: ["legacy.self_service"],
  technical: ["legacy.technical"],
  developer: ["legacy.developer"],
});

const LEGACY_ROLE_CAPABILITIES = Object.freeze({
  "legacy.manager": ["workspace.manage", "operations.read", "operations.write", "finance.read", "finance.write"],
  "legacy.finance": ["finance.read", "finance.write"],
  "legacy.operations": ["operations.read", "operations.write"],
  "legacy.self_service": ["assigned_work.read", "assigned_work.respond"],
  "legacy.technical": ["technical_assigned_work.read", "technical_assigned_work.respond"],
  "legacy.developer": ["developer.ops_diagnostics.read"],
});

export function adaptLegacyProfile(profile, { validFrom, validTo = null, explicitCapabilities = [] } = {}) {
  if (!profile?.id) throw new TypeError("legacy profile id is required");
  if (!validFrom) throw new TypeError("legacy cutover validFrom is required");
  const roleIds = ACCESS_LEVEL_ROLES[profile.accessLevel] ?? [];
  return Object.freeze({
    subjectId: profile.id,
    validFrom,
    validTo,
    roleIds: Object.freeze([...roleIds]),
    positionIds: Object.freeze([]),
    explicitCapabilities: Object.freeze([...new Set(explicitCapabilities)]),
  });
}

export function legacyCapabilitiesFor({ roleIds = [], explicitCapabilities = [] }) {
  return [...new Set([...roleIds.flatMap((roleId) => LEGACY_ROLE_CAPABILITIES[roleId] ?? []), ...explicitCapabilities])];
}

export const legacyAuthorizationContract = Object.freeze({
  accessLevelRoles: ACCESS_LEVEL_ROLES,
  roleCapabilities: LEGACY_ROLE_CAPABILITIES,
});
