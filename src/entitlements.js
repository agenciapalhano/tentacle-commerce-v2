// Planos do lojista (R02 PLAN-01..04, Q16-Q39) aplicados NO BACKEND. Seis planos exatos; o Master NAO e um plano.
// Regra: negar o que nao tem fonte aprovada (default deny). Os limites numericos abaixo vem literalmente da R02 PLAN-02/03.
// Pendente de decisao do proprietario (Q27: mapa de edicao visual completa/CSS/HTML/JS/componentes/API por plano): fica NEGADO ao lojista.
import { audit } from './audit.js';

export const PLANS = Object.freeze(['free', 'essential', 'plus', 'business', 'corporate', 'enterprise']);
const INF = Infinity;
// ordem: free, essential, plus, business, corporate, enterprise
const row = (...v) => Object.freeze(Object.fromEntries(PLANS.map((p, i) => [p, v[i]])));
export const LIMITS = Object.freeze({
  users: row(1, 3, 5, 15, 30, INF),                              // Q31 (inclui o dono)
  products: row(100, 500, 2000, 10000, 50000, INF),               // Q32
  ordersPerMonth: row(100, 500, 2000, 10000, 50000, INF),         // Q33
  storageMb: row(500, 3072, 10240, 25600, 51200, 102400),         // Q34 (500MB, 3/10/25/50/100GB)
  aiCredits: row(50, 200, 500, 1500, 5000, 15000),                // Q36 (custos e validade pendentes)
  externalGateways: row(0, 0, 5, 10, 20, 30),                     // Q22 (Tentacle Pay fora da contagem)
  externalCarriers: row(0, 0, 5, 10, 20, INF),                    // Q23 (Tentacle Envios fora da contagem)
});
// Capacidades booleanas por plano. Somente o que a R02 afirma; o resto e negado ate haver matriz aprovada.
export const CAPS = Object.freeze({
  'visual.basic': row(true, true, true, true, true, true),        // personalizar logotipo/cores/textos: base de todos os planos
  'api.products': row(false, true, true, true, true, true),       // Q29: Essential em diante
  'api.webhooks': row(false, false, true, true, true, true),      // Q29: Plus em diante (webhooks/OAuth)
  'api.batch': row(false, false, false, false, true, true),       // Q29: Corporate em diante (lote/sandbox)
  // PENDENTES (Q27/Q28): sem fonte aprovada => negado a lojista em todos os planos
  'visual.full': row(false, false, false, false, false, false),
  'code.css': row(false, false, false, false, false, false),
  'code.html': row(false, false, false, false, false, false),
  'components.custom': row(false, false, false, false, false, false),
});
export const PENDING_CAPS = Object.freeze(['visual.full', 'code.css', 'code.html', 'components.custom']);

export const planOf = (store) => (PLANS.includes(store.plan) ? store.plan : 'free');
export const limitOf = (store, key) => (store.master ? INF : LIMITS[key][planOf(store)]);

export function entitled(store, cap) {
  if (store.master) return { allowed: true, reason: 'master' }; // Master: sem limite comercial; seguranca e permissoes corporativas continuam valendo
  const row_ = CAPS[cap];
  if (!row_) return { allowed: false, reason: 'CAPABILITY_UNKNOWN' };
  const ok = row_[planOf(store)] === true;
  return { allowed: ok, reason: ok ? 'plan' : (PENDING_CAPS.includes(cap) ? 'PENDING_OWNER_DECISION' : 'PLAN_LIMIT') };
}
export function requireCap(engine, principal, store, cap) {
  const e = entitled(store, cap);
  if (!e.allowed) {
    audit(engine.db, { actor: principal.id, orgId: store.org_id, action: `entitlement.${cap}`, resource: store.id, decision: 'deny', reason: e.reason, now: engine.now() });
    throw Object.assign(new Error(e.reason), { code: 'PLAN_LIMIT', detail: { capability: cap, plan: planOf(store), reason: e.reason } });
  }
}
export function requireQuota(engine, principal, store, key, used, adding = 1) {
  const lim = limitOf(store, key);
  if (used + adding > lim) {
    audit(engine.db, { actor: principal.id, orgId: store.org_id, action: `quota.${key}`, resource: store.id, decision: 'deny', reason: `limite ${lim}`, now: engine.now() });
    throw Object.assign(new Error('QUOTA_EXCEEDED'), { code: 'QUOTA_EXCEEDED', detail: { quota: key, limit: lim, used, plan: planOf(store) } });
  }
}
export function entitlementsOf(store) {
  const caps = Object.fromEntries(Object.keys(CAPS).map((c) => [c, entitled(store, c)]));
  const limits = Object.fromEntries(Object.keys(LIMITS).map((k) => [k, limitOf(store, k) === INF ? 'ilimitado' : limitOf(store, k)]));
  return { plan: store.master ? null : planOf(store), master: Boolean(store.master), capabilities: caps, limits, pendingDecision: PENDING_CAPS };
}
