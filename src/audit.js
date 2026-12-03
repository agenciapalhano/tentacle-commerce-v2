// Trilha de auditoria (quem iniciou, autorizou, bloqueou, revogou, retomou) e alertas deterministicos.
import { emit } from './evcore.js';
import { nowIso } from './db.js';

export function audit(db, { actor, orgId = null, action, resource = null, decision, reason = null, corr = null, now = Date.now() }) {
  db.prepare('INSERT INTO audit_events(at,at_ms,correlation_id,actor,org_id,action,resource,decision,reason) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(nowIso(), now, corr, String(actor ?? 'desconhecido'), orgId, action, resource, decision, reason);
  if (orgId && decision === 'allow') emit(db, orgId, `audit.${String(action).toLowerCase().replace(/[^a-z0-9._-]/g, '-')}`, { actor: String(actor ?? ''), resource, action }, { source: 'audit', now });
}

export function listAudit(db, orgId, { limit = 100 } = {}) {
  return db.prepare('SELECT at,correlation_id,actor,action,resource,decision,reason FROM audit_events WHERE org_id=? ORDER BY id DESC LIMIT ?').all(orgId, Math.min(limit, 500));
}

// Alertas por regra (sem IA): falhas de MFA, mudancas de privilegio, sequencias de negacao, consumo perto do teto.
export function evaluateAlerts(db, orgId, { now = Date.now(), windowMs = 10 * 60 * 1000, denyThreshold = 5, mfaThreshold = 3 } = {}) {
  const since = now - windowMs; const out = [];
  const denies = db.prepare("SELECT actor, COUNT(*) c FROM audit_events WHERE org_id=? AND decision='deny' AND at_ms>=? GROUP BY actor HAVING c>=?").all(orgId, since, denyThreshold);
  for (const d of denies) out.push({ rule: 'ACCESS_DENIED_SEQUENCE', actor: d.actor, count: d.c });
  const mfa = db.prepare("SELECT actor, COUNT(*) c FROM audit_events WHERE org_id=? AND action='mfa.verify' AND decision='deny' AND at_ms>=? GROUP BY actor HAVING c>=?").all(orgId, since, mfaThreshold);
  for (const m of mfa) out.push({ rule: 'MFA_FAILURES', actor: m.actor, count: m.c });
  const priv = db.prepare("SELECT COUNT(*) c FROM audit_events WHERE org_id=? AND decision='allow' AND action IN ('pilot.grant','agent.suspend','agent.resume','org.suspend','org.resume','user.revoke','budget.set','restore.reconcile') AND at_ms>=?").get(orgId, since).c;
  if (priv) out.push({ rule: 'PRIVILEGE_CHANGES', count: priv });
  for (const b of db.prepare('SELECT * FROM budgets WHERE org_id=?').all(orgId)) {
    const used = db.prepare("SELECT COALESCE(SUM(CASE WHEN status='reserved' THEN reserved ELSE confirmed END),0) u FROM usage_ledger WHERE org_id=? AND project_id=? AND status!='released'").get(orgId, b.project_id).u;
    if (used >= 0.8 * b.token_ceiling) out.push({ rule: 'CONSUMPTION_NEAR_CEILING', project: b.project_id, used, ceiling: b.token_ceiling });
  }
  return out;
}
