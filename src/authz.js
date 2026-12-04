// Autorizacao de SERVIDOR por organizacao, projeto, recurso, funcao e ferramenta.
// Negacao por padrao. Nenhuma decisao depende do modelo nem do cliente.
//
// FRONTEIRA: no TDC oficial, Identity Core/Security Core substituem este modulo.
// Os principals do piloto sao sinteticos e criados em memoria.

export const ACTION_ROLES = Object.freeze({
  'session.create': ['owner', 'member'],
  'session.read': ['owner', 'member', 'viewer', 'approver'],
  'engine.run': ['owner', 'member'],
  'task.approve': ['owner', 'approver'],
  'task.reject': ['owner', 'approver'],
  'task.cancel': ['owner', 'approver'],
  'task.reopen': ['owner', 'approver'],
  'diagnostic.read': ['owner'],
  'pilot.grant': ['owner'],
  'agent.suspend': ['owner'],
  'agent.resume': ['owner'],
  'org.suspend': ['owner'],
  'org.resume': ['owner'],
  'user.revoke': ['owner'],
  'session.revoke': ['owner'],
  'budget.set': ['owner'],
  'audit.read': ['owner'],
  'restore.reconcile': ['owner'],
  'project.create': ['owner', 'member'],
  'project.read': ['owner', 'member', 'viewer', 'approver'],
  'project.promote': ['owner', 'approver'],
  'org.read': ['owner', 'member', 'viewer', 'approver'],
  'org.update': ['owner'],
  'credential.write': ['owner'],
  'credential.read': ['owner', 'approver'],
  'repo.read': ['owner', 'member', 'viewer', 'approver'],
  'repo.register': ['owner', 'member'],
  'integration.read': ['owner', 'member', 'viewer', 'approver'],
  'integration.manage': ['owner'],
  'test.read': ['owner', 'member', 'viewer', 'approver'],
  'test.define': ['owner', 'member'],
  'test.record': ['owner', 'member', 'approver'],
  'release.create': ['owner', 'member'],
  'runtime.read': ['owner', 'member', 'viewer', 'approver'],
  'runtime.control': ['owner', 'approver'],
  'commerce.read': ['owner', 'member', 'viewer', 'approver'],
  'commerce.write': ['owner', 'member'],
  'commerce.refund': ['owner', 'approver'],
  'commerce.publish': ['owner', 'approver'],
  'studio.master': ['owner', 'member'],
  'master.read': ['owner', 'member', 'viewer'],
  'master.write': ['owner', 'member'],
  'master.admin': ['owner'],
  'commerce.plan': ['owner'],
  'design.read': ['owner', 'member', 'viewer', 'approver'],
  'design.write': ['owner', 'member'],
  'design.approve': ['owner', 'approver'],
  'build.read': ['owner', 'member', 'viewer', 'approver'],
  'build.write': ['owner', 'member'],
  'build.publish': ['owner', 'approver'],
  'tree.read': ['owner', 'member', 'viewer', 'approver'],
  'tree.write': ['owner', 'member'],
  'import.read': ['owner', 'member', 'viewer', 'approver'],
  'import.write': ['owner', 'member'],
  'ws.read': ['owner', 'member', 'viewer', 'approver'],
  'ws.write': ['owner', 'member'],
  'ws.run': ['owner', 'member'],
  'project.write': ['owner', 'member'],
  'version.approve': ['owner', 'approver'],
  'ai.use': ['owner', 'member'],
  'ai.admin': ['owner'],
  'agent.read': ['owner', 'member', 'viewer', 'approver'],
  'agent.write': ['owner', 'member'],
  'agent.decide': ['owner', 'approver'],
  'agent.certify': ['owner', 'approver'],
  'dist.create': ['owner', 'approver'],
  'dist.read': ['owner', 'member', 'viewer', 'approver'],
  'project.archive': ['owner'],
  'overview.read': ['owner', 'member', 'viewer', 'approver'],
  'artifact.read': ['owner', 'member', 'viewer', 'approver'],
  'artifact.link': ['owner', 'member', 'viewer', 'approver'],
  'arch.read': ['owner', 'member', 'viewer', 'approver'],
  'arch.write': ['owner', 'member'],
  'arch.decide': ['owner', 'approver'],
  'mkt.read': ['owner', 'member', 'viewer', 'approver'],
  'mkt.write': ['owner', 'member'],
  'mkt.approve': ['owner', 'approver'],
  'int.read': ['owner', 'member', 'viewer', 'approver'],
  'int.write': ['owner', 'member'],
  'int.key': ['owner', 'approver'],
  'int.admin': ['owner'],
  'mcp.call': ['owner', 'member'],
  'cust.read': ['owner', 'member', 'viewer', 'approver'],
  'cust.write': ['owner', 'member'],
  'cust.admin': ['owner'],
  'infra.read': ['owner', 'member', 'viewer', 'approver'],
  'infra.write': ['owner'],
  'sec.read': ['owner', 'member', 'viewer', 'approver'],
  'sec.write': ['owner', 'approver'],
  'sec.admin': ['owner'],
  'stu.read': ['owner', 'member', 'viewer', 'approver'],
  'stu.write': ['owner', 'member'],
  'stu.decide': ['owner', 'approver'],
});

const HUMAN_ONLY = new Set(['task.approve', 'task.reject', 'pilot.grant', 'agent.suspend', 'agent.resume', 'org.suspend', 'org.resume', 'user.revoke', 'session.revoke', 'budget.set', 'restore.reconcile', 'credential.write', 'integration.manage', 'org.update']);
// Administracao e promocao de ambiente exigem MFA recente (TOTP) alem do papel.
const MFA_ACTIONS = new Set(['master.admin', 'pilot.grant', 'agent.suspend', 'agent.resume', 'org.suspend', 'org.resume', 'user.revoke', 'session.revoke', 'budget.set', 'restore.reconcile', 'credential.write', 'integration.manage', 'org.update']);
export const MFA_FRESH_MS = 10 * 60 * 1000;

export function authorize(principal, action, resource, { now = Date.now(), enforceMfa = true } = {}) {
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
  if (enforceMfa && (MFA_ACTIONS.has(action) || resource.critical === true)) {
    if (principal.mfaAt == null || now - principal.mfaAt > MFA_FRESH_MS) return deny('MFA_REQUIRED');
  }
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
