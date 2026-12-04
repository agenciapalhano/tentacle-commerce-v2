// Motor de assinaturas (nucleo, sem rotas): estado persistente por loja, plano EFETIVO derivado e trilha de mudancas.
// Regras (correcao critica de seguranca comercial):
//  - `stores.plan` e o plano EFETIVO e so este modulo o escreve (assinatura paga/autorizada, demonstracao, promocao, excecao, expiracao).
//    Nenhum fluxo do lojista altera plano: ele apenas SOLICITA (plan_requests). Solicitar nao ativa.
//  - Demonstracao (estado `trial`) so vale em ambientes nao comerciais (sandbox/testing/staging/demo); nunca em `production`.
//  - Ativacao comercial de plano pago exige confirmacao autenticada de pagamento OU autorizacao administrativa registrada (Master + MFA recente).
//  - Valores/precos nao sao definidos aqui (Q12/Q28): sem preco aprovado nenhum pagamento confirma plano.
import { PLANS, LIMITS } from './entitlements.js';
import { audit } from './audit.js';
import { newId, nowIso } from './db.js';

export const SUB_STATES = Object.freeze(['free', 'awaiting_payment', 'active', 'trial', 'payment_pending', 'suspended', 'cancelled', 'expired']);
export const COMMERCIAL_ENV = 'production';
export const NON_COMMERCIAL_ENVS = Object.freeze(['sandbox', 'testing', 'staging', 'demo']);
export const GRANT_KINDS = Object.freeze(['promo', 'limit', 'exception']);
export const LIMIT_KEYS = Object.freeze(Object.keys(LIMITS));
const rank = (p) => PLANS.indexOf(p);
const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, ...(detail ? { detail } : {}) });
const MAX_VALIDITY_MS = 366 * 86_400_000; // guarda tecnica: validade de demonstracao/excecao nunca e indefinida

// `realm` separa operacao comercial (production) de demonstracao (demo) e dos ambientes tecnicos de teste (sandbox/testing/staging = realm test).
// Uma loja `production` ainda roda em modo sandbox tecnico: Q50 NO-GO, sem gateway real; o realm so governa direitos comerciais.
export const isCommercial = (s) => s.realm === COMMERCIAL_ENV;
export const envLabel = (s) => (s.realm && s.realm !== 'test' ? s.realm : s.environment);

export function getSub(db, s, now = Date.now()) {
  let r = db.prepare('SELECT * FROM store_subscriptions WHERE store_id=?').get(s.id);
  if (!r) { // base legada: o plano que ja existia vira o ponto de partida registrado (sem alterar nada)
    const paid = s.plan && s.plan !== 'free' && PLANS.includes(s.plan) && !s.master;
    db.prepare('INSERT OR IGNORE INTO store_subscriptions(store_id,state,plan,version,updated_by,updated_at) VALUES (?,?,?,1,?,?)').run(s.id, paid ? 'active' : 'free', paid ? s.plan : 'free', 'system:baseline', new Date(now).toISOString());
    r = db.prepare('SELECT * FROM store_subscriptions WHERE store_id=?').get(s.id);
  }
  return r;
}

export function activeGrants(db, storeId, now) {
  return db.prepare("SELECT * FROM commercial_grants WHERE store_id=? AND status='active' AND valid_from_ms<=? AND valid_until_ms>?").all(storeId, now, now);
}

// Plano e limites efetivos a partir do estado persistido (funcao pura quanto ao relogio informado).
export function computeEffective(db, s, now) {
  const sub = getSub(db, s, now); let plan = 'free';
  if (['active', 'payment_pending'].includes(sub.state) && PLANS.includes(sub.plan)) plan = sub.plan;
  if (sub.state === 'trial' && !isCommercial(s) && sub.demo_until_ms > now && PLANS.includes(sub.demo_plan) && rank(sub.demo_plan) > rank(plan)) plan = sub.demo_plan;
  const limits = {};
  if (!['suspended', 'cancelled'].includes(sub.state)) {
    for (const g of activeGrants(db, s.id, now)) {
      if (g.plan && PLANS.includes(g.plan) && rank(g.plan) > rank(plan)) plan = g.plan;
      if (g.limits_json) { for (const [k, v] of Object.entries(JSON.parse(g.limits_json))) if (LIMIT_KEYS.includes(k)) limits[k] = v; }
    }
  }
  return { plan, limits, sub };
}

export function logChange(db, e) {
  db.prepare('INSERT INTO plan_changes(id,at,actor,org_id,store_id,from_plan,to_plan,origin,reason,request_id,prev_state,new_state,commercial) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(newId('pch'), nowIso(), e.actor, e.orgId, e.storeId, e.from, e.to, e.origin, e.reason ?? '', e.requestId ?? null, e.prevState ?? null, e.newState ?? null, e.commercial ? 1 : 0);
}

// Reconcilia (idempotente): expira demonstracao/promocao/autorizacao vencidas e materializa o plano efetivo em stores.plan.
export function reconcileStore(engine, s, now = engine.now()) {
  if (!s || s.master) return s;
  const db = engine.db; let sub = getSub(db, s, now); const lapsed = [];
  if (sub.state === 'trial' && sub.demo_until_ms && sub.demo_until_ms <= now) lapsed.push('trial');
  if (sub.state === 'active' && sub.valid_until_ms && sub.valid_until_ms <= now) lapsed.push('active');
  if (isCommercial(s) && sub.state === 'trial') lapsed.push('trial'); // defesa: demonstracao nunca sobrevive em producao
  if (lapsed.length) {
    db.prepare("UPDATE store_subscriptions SET state='expired', demo_plan=NULL, demo_until_ms=NULL, version=version+1, updated_by='system:expiry', updated_at=? WHERE store_id=? AND state=?").run(nowIso(), s.id, sub.state);
    logChange(db, { actor: 'system:expiry', orgId: s.org_id, storeId: s.id, from: s.plan, to: 'free', origin: 'expiry', reason: `${lapsed[0]} vencido`, prevState: sub.state, newState: 'expired', commercial: isCommercial(s) });
    sub = getSub(db, s, now);
  }
  const eff = computeEffective(db, s, now); const ov = JSON.stringify(eff.limits);
  if (eff.plan !== s.plan || ov !== (s.limit_overrides ?? '{}')) {
    db.prepare('UPDATE stores SET plan=?, limit_overrides=? WHERE id=?').run(eff.plan, ov, s.id);
    if (eff.plan !== s.plan) logChange(db, { actor: 'system:reconcile', orgId: s.org_id, storeId: s.id, from: s.plan, to: eff.plan, origin: 'reconcile', reason: `estado ${sub.state}`, prevState: sub.state, newState: sub.state, commercial: isCommercial(s) });
    return { ...s, plan: eff.plan, limit_overrides: ov };
  }
  return s;
}

// Unico ponto de escrita de plano base/estado. Chamado por Master (manual/autorizacao), evento de pagamento autenticado e ciclo de vida.
export function applyState(engine, s, { state, plan, actor, origin, reason, requestId = null, validUntilMs = null, demoPlan = null, demoUntilMs = null, ref = null }) {
  const db = engine.db; const now = engine.now();
  if (!SUB_STATES.includes(state)) throw bad('BAD_REQUEST', 'estado');
  if (plan && !PLANS.includes(plan)) throw bad('BAD_REQUEST', 'plano');
  if (state === 'trial' && isCommercial(s)) throw bad('CONFLICT', 'demonstracao nao pode ser concedida em ambiente de producao', { environment: envLabel(s) });
  if (!reason || String(reason).trim().length < 5) throw bad('BAD_REQUEST', 'justificativa obrigatoria');
  const prev = getSub(db, s, now); const from = s.plan;
  const r = db.prepare('UPDATE store_subscriptions SET state=?, plan=?, demo_plan=?, demo_until_ms=?, valid_until_ms=?, authorization_ref=?, version=version+1, updated_by=?, updated_at=? WHERE store_id=? AND version=?')
    .run(state, plan ?? prev.plan, demoPlan, demoUntilMs, validUntilMs, ref, actor, nowIso(), s.id, prev.version);
  if (r.changes !== 1) throw bad('CONFLICT', 'assinatura alterada por outra requisicao; tente novamente');
  const fresh = db.prepare('SELECT * FROM stores WHERE id=?').get(s.id); const after = reconcileStore(engine, fresh, now);
  logChange(db, { actor, orgId: s.org_id, storeId: s.id, from, to: after.plan, origin, reason, requestId, prevState: prev.state, newState: state, commercial: isCommercial(s) });
  audit(db, { actor, orgId: s.org_id, action: 'subscription.change', resource: s.id, decision: 'allow', reason: `${origin}:${prev.state}->${state}:${from}->${after.plan}:${String(reason).slice(0, 120)}`, now });
  return { state, basePlan: plan ?? prev.plan, effectivePlan: after.plan, previousPlan: from, previousState: prev.state };
}

export const checkValidity = (v, now, field = 'validUntil') => {
  const ms = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(ms) || ms <= now || ms - now > MAX_VALIDITY_MS) throw bad('BAD_REQUEST', `${field}: data futura (maximo de 1 ano) obrigatoria`);
  return ms;
};

// Sincroniza o estado da assinatura quando o ciclo de vida da operadora (cobranca/inadimplencia) muda.
export function syncLifecycle(engine, s, to, by) {
  const db = engine.db; const sub = getSub(db, s, engine.now());
  const map = { active: sub.plan !== 'free' && sub.state !== 'trial' ? 'active' : sub.state === 'trial' ? 'trial' : 'free', past_due: 'payment_pending', grace: 'payment_pending', suspended: 'suspended', cancelled: 'cancelled' };
  const next = map[to]; if (!next || next === sub.state) return;
  db.prepare('UPDATE store_subscriptions SET state=?, version=version+1, updated_by=?, updated_at=? WHERE store_id=?').run(next, by, nowIso(), s.id);
  const fresh = db.prepare('SELECT * FROM stores WHERE id=?').get(s.id); const after = reconcileStore(engine, fresh, engine.now());
  logChange(db, { actor: by, orgId: s.org_id, storeId: s.id, from: s.plan, to: after.plan, origin: 'lifecycle', reason: `ciclo de vida ${to}`, prevState: sub.state, newState: next, commercial: isCommercial(s) });
}
