// Aplicacao REAL de politicas de seguranca da organizacao (Bloco 4, item 03). Politicas em status 'enforced' entram no motor de
// autorizacao (engine._assert) DEPOIS do RBAC: so restringem (negar / exigir MFA recente), nunca ampliam permissao.
// Acoes protegidas contra auto-bloqueio: nao podem ser negadas por politica.
export const PROTECTED = Object.freeze(['sec.read', 'sec.write', 'session.read', 'session.create']);
export function enforcedFor(db, orgId, action) {
  let rows; try { rows = db.prepare("SELECT key, data FROM rec WHERE org_id=? AND kind='spol' AND status='enforced'").all(orgId); } catch { return []; }
  const out = []; for (const r of rows) { let d; try { d = JSON.parse(r.data); } catch { continue; } if (Array.isArray(d.actions) && d.actions.includes(action)) out.push({ key: r.key, ...d }); }
  return out;
}
// Devolve null (nada a aplicar) ou { reason, policy }.
export function evaluate(db, principal, action, { now, mfaFreshMs }) {
  if (!principal?.orgId || PROTECTED.includes(action)) return null;
  for (const pol of enforcedFor(db, principal.orgId, action)) {
    const roles = pol.roles ?? []; const applies = !roles.length || roles.some((r) => principal.roles?.includes(r)); if (!applies) continue;
    if (pol.effect === 'negar') return { reason: 'POLICY_DENY', policy: pol.key };
    if (pol.requireFreshMfa && (principal.mfaAt == null || now - principal.mfaAt > mfaFreshMs)) return { reason: 'POLICY_MFA_REQUIRED', policy: pol.key };
  }
  return null;
}
