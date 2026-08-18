export class D1AuthorizationDirectory {
  constructor(database) {
    if (!database?.prepare) throw new TypeError("D1 database binding is required");
    this.database = database;
  }

  async listAssignments(subjectId) {
    const rows = await all(this.database.prepare(`
      SELECT id, subject_id, role_id, position_id, valid_from, valid_to
      FROM authorization_assignments
      WHERE subject_id = ?
      ORDER BY valid_from, id
    `).bind(subjectId));
    return rows.map(assignmentFromD1Row);
  }

  async listCapabilities({ roleIds = [], positionIds = [] }) {
    const roleCapabilities = await capabilitiesForRoles(this.database, roleIds);
    if (positionIds.length === 0) return roleCapabilities;
    const placeholders = positionIds.map(() => "?").join(",");
    const positionRows = await all(this.database.prepare(`
      SELECT DISTINCT rc.capability_id
      FROM authorization_position_roles pr
      JOIN authorization_role_capabilities rc ON rc.role_id = pr.role_id
      WHERE pr.position_id IN (${placeholders})
    `).bind(...positionIds));
    return [...new Set([...roleCapabilities, ...positionRows.map((row) => row.capability_id)])];
  }

  async listDelegationsTo(subjectId) {
    const rows = await all(this.database.prepare(`
      SELECT id, delegator_subject_id, delegate_subject_id, capability_id,
             scope_json, valid_from, valid_to, revoked_at
      FROM authorization_delegations
      WHERE delegate_subject_id = ?
      ORDER BY valid_from, id
    `).bind(subjectId));
    return rows.map(delegationFromD1Row);
  }
}

export function assignmentFromD1Row(row) {
  return Object.freeze({
    id: row.id,
    subjectId: row.subject_id,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    roleIds: Object.freeze(row.role_id == null ? [] : [row.role_id]),
    positionIds: Object.freeze(row.position_id == null ? [] : [row.position_id]),
  });
}

export function delegationFromD1Row(row) {
  return Object.freeze({
    id: row.id,
    delegatorSubjectId: row.delegator_subject_id,
    delegateSubjectId: row.delegate_subject_id,
    capabilities: Object.freeze([row.capability_id]),
    scope: parseScope(row.scope_json, row.id),
    validFrom: row.valid_from,
    validTo: row.valid_to,
    revokedAt: row.revoked_at,
  });
}

async function capabilitiesForRoles(database, roleIds) {
  if (roleIds.length === 0) return [];
  const placeholders = roleIds.map(() => "?").join(",");
  const rows = await all(database.prepare(`
    SELECT DISTINCT capability_id
    FROM authorization_role_capabilities
    WHERE role_id IN (${placeholders})
  `).bind(...roleIds));
  return rows.map((row) => row.capability_id);
}

async function all(statement) {
  const result = await statement.all();
  return result.results ?? [];
}

function parseScope(value, delegationId) {
  try {
    const parsed = JSON.parse(value ?? "{}");
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError();
    return Object.freeze(parsed);
  } catch {
    throw new TypeError(`delegation ${delegationId} has invalid scope_json`);
  }
}
