// Autorizacao de SERVIDOR por organizacao, projeto, recurso, funcao e ferramenta.
// Negacao por padrao. Nenhuma decisao depende do modelo nem do cliente.
//
// FRONTEIRA: no TDC oficial, Identity Core/Security Core substituem este modulo.
// Os principals do piloto sao sinteticos e criados em memoria.

const ACTION_ROLES = Object.freeze({
  'session.create': ['owner', 'member'],
  'session.read': ['owner', 'member', 'viewer', 'approver'],
  'engine.run': ['owner', 'member'],
  'task.approve': ['owner', 'approver'],
  'task.reject': ['owner', 'approver'],
  'task.cancel': ['owner', 'approver'],
  'task.reopen': ['owner', 'approver'],
  'diagnostic.read': ['owner'],
  'pilot.grant': ['owner'],
});

const HUMAN_ONLY = new Set(['task.approve', 'task.reject', 'pilot.grant']);

export function authorize(principal, action, resource) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!principal || typeof principal !== 'object') return deny('NO_PRINCIPAL');
  const roles = ACTION_ROLES[action];
  if (!roles) return deny('UNKNOWN_ACTION');
  if (HUMAN_ONLY.has(action) && principal.kind !== 'human') return deny('HUMAN_REQUIRED');
  if (!resource || principal.orgId !== resource.orgId) return deny('CROSS_ORG');
  const scope = principal.projects;
  if (resource.projectId && !(scope === '*' || (Array.isArray(scope) && scope.includes(resource.projectId)))) {
    return deny('PROJECT_NOT_IN_SCOPE');
  }
  if (!Array.isArray(principal.roles) || !principal.roles.some((r) => roles.includes(r))) return deny('ROLE_MISSING');
  return { allowed: true, reason: 'OK' };
}

export function assertAllowed(principal, action, resource) {
  const r = authorize(principal, action, resource);
  if (!r.allowed) {
    const e = new Error(`forbidden:${r.reason}`);
    e.code = 'FORBIDDEN';
    e.reason = r.reason;
    throw e;
  }
}

// Ferramentas por agente. Os perfis sao CANDIDATOS (nao homologados); so ha permissao
// quando o proprietario registra um "grant de piloto" explicito para a organizacao/projeto.
// O servidor confere grant (org/projeto) E ferramenta listada no perfil.
export function authorizeTool(profile, grant, toolName, task) {
  if (!profile) return { allowed: false, reason: 'NO_PROFILE' };
  if (!grant) return { allowed: false, reason: 'NO_PILOT_GRANT' };
  if (grant.orgId !== task.orgId) return { allowed: false, reason: 'AGENT_CROSS_ORG' };
  const pg = grant.projects;
  if (!(pg === '*' || (Array.isArray(pg) && pg.includes(task.projectId)))) return { allowed: false, reason: 'AGENT_PROJECT_NOT_IN_SCOPE' };
  if (!profile.tools.includes(toolName)) return { allowed: false, reason: 'TOOL_NOT_GRANTED' };
  return { allowed: true, reason: 'OK' };
}
