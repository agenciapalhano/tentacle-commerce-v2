// Portao comum das rotas da operadora (Master): organizacao operadora + permissao master.* + MFA recente nas acoes criticas.
import { audit } from '../audit.js';
import { isOperator } from '../tenancy.js';
import { bad } from './kit.js';
export function OP(c, critical = false) {
  const { engine, principal } = c;
  if (!isOperator(engine.db, principal.orgId)) { audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'master.operator', decision: 'deny', reason: 'NOT_OPERATOR', now: engine.now() }); throw Object.assign(new Error('NOT_OPERATOR'), { code: 'FORBIDDEN' }); }
  engine._assert(principal, critical ? 'master.admin' : 'master.read', { orgId: principal.orgId, critical });
}
export const A = (c, action, resource, reason) => audit(c.engine.db, { actor: c.principal.id, orgId: c.principal.orgId, action, resource: String(resource), decision: 'allow', ...(reason ? { reason } : {}), now: c.engine.now() });
export const merchantStore = (db, id) => { const s = db.prepare("SELECT s.* FROM stores s JOIN org_profile p ON p.org_id=s.org_id AND p.kind='merchant' WHERE s.id=? AND s.master=0").get(String(id)); if (!s) throw bad('NOT_FOUND'); return s; };
