// Assinaturas, planos e excecoes comerciais (correcao critica de seguranca comercial).
//  Lojista: consulta plano, compara os seis planos, ve limites/consumo e SOLICITA upgrade/downgrade. Solicitar NAO ativa.
//  Master (autorizado + MFA recente): atribui plano, concede demonstracao/promocao/excecao (justificativa + validade), suspende/reativa, decide e autoriza pedidos.
//  Pagamento: eventos autenticados (HMAC) e idempotentes; sem gateway real configurado a cobranca fica BLOQUEADA (423) e nada e simulado como real.
import { approved } from './commercial.js';
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json } from './kit.js';
import { audit } from '../audit.js';
import { isOperator } from '../tenancy.js';
import { PLANS, LIMITS, CAPS, planOf } from '../entitlements.js';
import { getSub, applyState, reconcileStore, logChange, computeEffective, activeGrants, checkValidity, isCommercial, envLabel, GRANT_KINDS, LIMIT_KEYS, SUB_STATES } from '../subscription-core.js';
import { setLife, lifecycle } from './operator.js';
import { report } from './usage.js';

const ok200 = (body) => ({ __status: 200, body });
const fin = (v) => (v === Infinity ? null : v);
const rank = (p) => PLANS.indexOf(p);
const why = (v) => { if (typeof v !== 'string' || v.trim().length < 5 || v.length > 300) throw bad('BAD_REQUEST', 'justificativa obrigatoria (5 a 300 caracteres)'); return v.trim(); };
function OP(c, critical = false) {
  const { engine, principal } = c;
  if (!isOperator(engine.db, principal.orgId)) { audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'master.operator', decision: 'deny', reason: 'NOT_OPERATOR', now: engine.now() }); throw Object.assign(new Error('NOT_OPERATOR'), { code: 'FORBIDDEN' }); }
  engine._assert(principal, critical ? 'master.admin' : 'master.read', { orgId: principal.orgId, critical });
}
const A = (c, action, resource, reason) => audit(c.engine.db, { actor: c.principal.id, orgId: c.principal.orgId, action, resource: String(resource), decision: 'allow', ...(reason ? { reason } : {}), now: c.engine.now() });
const merchantStore = (db, id) => { const s = db.prepare("SELECT s.* FROM stores s JOIN org_profile p ON p.org_id=s.org_id AND p.kind='merchant' WHERE s.id=? AND s.master=0").get(String(id)); if (!s) throw bad('NOT_FOUND'); return s; };
const approvedPrice = (db, plan) => db.prepare("SELECT monthly_cents, version FROM plan_prices WHERE plan=? AND status='approved'").get(plan);
const priceOf = (db, plan) => { const p = approvedPrice(db, plan); return p ? { monthlyCents: p.monthly_cents, version: p.version } : { status: 'pendente de decisao do proprietario (Q12/Q28)' }; };
const limitsOf = (plan) => Object.fromEntries(Object.keys(LIMITS).map((k) => [k, fin(LIMITS[k][plan])]));
const reqView = (r) => ({ id: r.id, storeId: r.store_id, kind: r.kind, fromPlan: r.from_plan, toPlan: r.to_plan, status: r.status, reason: r.reason, requestedBy: r.requested_by, createdAt: r.created_at, decidedBy: r.decided_by, decidedAt: r.decided_at, decisionReason: r.decision_reason });
const grantView = (g) => ({ id: g.id, storeId: g.store_id, kind: g.kind, plan: g.plan, limits: json(g.limits_json, null), reason: g.reason, validFrom: new Date(g.valid_from_ms).toISOString(), validUntil: new Date(g.valid_until_ms).toISOString(), status: g.status, grantedBy: g.granted_by, createdAt: g.created_at, revokedBy: g.revoked_by });
const subView = (db, s, now) => { const eff = computeEffective(db, s, now); const sub = eff.sub; return { state: sub.state, basePlan: sub.plan, effectivePlan: s.master ? null : planOf(s), environment: envLabel(s), commercial: isCommercial(s), demo: sub.state === 'trial' ? { plan: sub.demo_plan, until: new Date(sub.demo_until_ms).toISOString() } : null, validUntil: sub.valid_until_ms ? new Date(sub.valid_until_ms).toISOString() : null, updatedBy: sub.updated_by, updatedAt: sub.updated_at, billing: { status: 'blocked', note: 'cobranca real bloqueada: nenhum gateway de cobranca configurado; nenhum pagamento e simulado como real' } }; };

function applyRequest(c, s, r, { origin, state, validUntilMs = null, ref = null, reason }) {
  const db = c.engine.db; const toFree = r.to_plan === 'free';
  const res = applyState(c.engine, s, { state: toFree ? 'free' : state, plan: r.to_plan, actor: c.principal?.id ?? origin, origin, reason, requestId: r.id, validUntilMs, ref });
  db.prepare("UPDATE plan_requests SET status='applied', decided_by=COALESCE(decided_by,?), decided_at=COALESCE(decided_at,?), decision_reason=COALESCE(decision_reason,?) WHERE id=?").run(c.principal?.id ?? origin, nowIso(), reason, r.id);
  return res;
}
function loadRequest(db, id) { const r = db.prepare('SELECT * FROM plan_requests WHERE id=?').get(String(id)); if (!r) throw bad('NOT_FOUND'); return r; }
// Transicao condicionada ao status atual: requisicoes concorrentes nao aplicam duas vezes.
const claim = (db, r, from, to, by, reason) => db.prepare('UPDATE plan_requests SET status=?, decided_by=?, decided_at=?, decision_reason=? WHERE id=? AND status=?').run(to, by, nowIso(), reason, r.id, from).changes === 1;

register([
  // ---------- LOJISTA ----------
  ['GET', '/api/stores/:sid/subscription', (c) => { const s = S(c, 'commerce.read', 'settings'); const db = c.engine.db; const now = c.engine.now();
    return { ...subView(db, s, now), limits: limitsOfStore(s), usage: report(c, s).items, requests: db.prepare('SELECT * FROM plan_requests WHERE store_id=? ORDER BY created_at DESC, id LIMIT 50').all(s.id).map(reqView), grants: activeGrants(db, s.id, now).map((g) => ({ kind: g.kind, plan: g.plan, limits: json(g.limits_json, null), validUntil: new Date(g.valid_until_ms).toISOString() })) }; }],
  ['GET', '/api/stores/:sid/plans/compare', (c) => { const s = S(c, 'commerce.read', 'settings'); const db = c.engine.db;
    return { current: planOf(s), plans: PLANS.map((p) => ({ plan: p, current: p === planOf(s), limits: limitsOf(p), capabilities: Object.keys(CAPS).filter((k) => CAPS[k][p] === true), price: priceOf(db, p) })), note: 'comparativo dos seis planos oficiais; valores pendentes de decisao do proprietario; solicitar um plano nao o ativa' }; }],
  ['POST', '/api/stores/:sid/subscription/requests', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db;
    if (c.principal.apiKey) throw Object.assign(new Error('forbidden:APIKEY_CANNOT_REQUEST_PLAN'), { code: 'FORBIDDEN' });
    c.engine._assert(c.principal, 'commerce.plan', { orgId: s.org_id }); if (s.master) throw bad('BAD_REQUEST', 'projeto Master nao tem plano comercial');
    const to = oneOf(c.body.toPlan, PLANS, 'toPlan'); const reason = typeof c.body.reason === 'string' ? c.body.reason.trim().slice(0, 300) : ''; const key = c.headers?.['idempotency-key'] ? String(c.headers['idempotency-key']).slice(0, 80) : null;
    const sub = getSub(db, s, c.engine.now()); const cur = sub.state === 'active' || sub.state === 'payment_pending' ? sub.plan : 'free';
    if (key) { const ex = db.prepare('SELECT * FROM plan_requests WHERE store_id=? AND idempotency_key=?').get(s.id, key); if (ex) return { __status: 200, body: { ...reqView(ex), replay: true } }; }
    if (to === cur) throw bad('CONFLICT', 'a loja ja esta neste plano');
    // Q09: nenhuma contratacao paga sem consentimento explicito quando ja existe preco aprovado para o plano
    if (to !== 'free' && approved(db, 'subscription', 'price_monthly', { plan: to }) && c.body.consentPaidContract !== true) throw bad('BAD_REQUEST', 'consentPaidContract: confirme que entende que o plano e pago', { reason: 'CONSENT_REQUIRED' });
    if (db.prepare("SELECT 1 FROM plan_requests WHERE store_id=? AND status IN ('requested','awaiting_payment')").get(s.id)) throw bad('CONFLICT', 'ja existe uma solicitacao em aberto para esta loja');
    const id = newId('prq'); const kind = rank(to) > rank(cur) ? 'upgrade' : 'downgrade';
    try { db.prepare("INSERT INTO plan_requests(id,store_id,org_id,kind,from_plan,to_plan,status,reason,idempotency_key,requested_by,created_at) VALUES (?,?,?,?,?,?,'requested',?,?,?,?)").run(id, s.id, s.org_id, kind, cur, to, reason, key, c.principal.id, nowIso()); }
    catch (e) { if (/UNIQUE/.test(String(e.message))) throw bad('CONFLICT', 'solicitacao duplicada'); throw e; }
    rec(c, s, 'subscription.request', id, `${cur}->${to}`);
    const u = report(c, s).items; const exceeds = u.filter((i) => i.limit !== 'ilimitado' && (LIMITS[i.resource]?.[to] ?? Infinity) < i.used).map((i) => ({ resource: i.resource, used: i.used, allowedInNewPlan: fin(LIMITS[i.resource][to]) }));
    return { ...reqView(db.prepare('SELECT * FROM plan_requests WHERE id=?').get(id)), activated: false, exceedsInNewPlan: kind === 'downgrade' ? exceeds : [], note: 'solicitacao registrada; o plano so muda apos decisao do Master e pagamento autenticado ou autorizacao administrativa' }; }],
  ['GET', '/api/stores/:sid/subscription/requests', (c) => { const s = S(c, 'commerce.read', 'settings'); return c.engine.db.prepare('SELECT * FROM plan_requests WHERE store_id=? ORDER BY created_at DESC, id LIMIT 100').all(s.id).map(reqView); }],
  ['POST', '/api/stores/:sid/subscription/requests/:id/cancel', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; c.engine._assert(c.principal, 'commerce.plan', { orgId: s.org_id });
    const r = loadRequest(db, c.params.id); if (r.store_id !== s.id) throw bad('NOT_FOUND');
    if (!claim(db, r, r.status === 'awaiting_payment' ? 'awaiting_payment' : 'requested', 'cancelled', c.principal.id, 'cancelado pelo lojista')) throw bad('CONFLICT', 'solicitacao nao esta em aberto');
    const sub = getSub(db, s, c.engine.now()); if (sub.state === 'awaiting_payment') applyState(c.engine, s, { state: 'free', plan: 'free', actor: c.principal.id, origin: 'merchant-cancel', reason: 'solicitacao cancelada pelo lojista', requestId: r.id });
    rec(c, s, 'subscription.request.cancel', r.id); return ok200({ id: r.id, status: 'cancelled' }); }],

  // ---------- MASTER ----------
  ['GET', '/api/master/subscriptions', (c) => { OP(c); const db = c.engine.db; const now = c.engine.now();
    return db.prepare("SELECT s.* FROM stores s JOIN org_profile p ON p.org_id=s.org_id AND p.kind='merchant' WHERE s.master=0 ORDER BY s.created_at DESC LIMIT 500").all().map((s0) => { const s = reconcileStore(c.engine, s0, now); return { storeId: s.id, name: s.name, orgId: s.org_id, ...subView(db, s, now), openRequests: db.prepare("SELECT COUNT(*) n FROM plan_requests WHERE store_id=? AND status IN ('requested','awaiting_payment')").get(s.id).n }; }); }],
  ['GET', '/api/master/stores/:sid/subscription', (c) => { OP(c); const db = c.engine.db; const s = reconcileStore(c.engine, merchantStore(db, c.params.sid), c.engine.now());
    return { storeId: s.id, orgId: s.org_id, ...subView(db, s, c.engine.now()), limits: limitsOfStore(s), requests: db.prepare('SELECT * FROM plan_requests WHERE store_id=? ORDER BY created_at DESC, id LIMIT 100').all(s.id).map(reqView), grants: db.prepare('SELECT * FROM commercial_grants WHERE store_id=? ORDER BY created_at DESC').all(s.id).map(grantView), changes: db.prepare('SELECT * FROM plan_changes WHERE store_id=? ORDER BY at DESC, id LIMIT 200').all(s.id).map(changeView) }; }],
  ['GET', '/api/master/plan-changes', (c) => { OP(c); return c.engine.db.prepare('SELECT * FROM plan_changes ORDER BY at DESC, id LIMIT 500').all().map(changeView); }],
  ['POST', '/api/master/stores/:sid/subscription/assign', (c) => { OP(c, true); const db = c.engine.db; const s = merchantStore(db, c.params.sid); const to = oneOf(c.body.plan, PLANS, 'plan'); const reason = why(c.body.reason);
    const vu = c.body.validUntil == null ? null : checkValidity(c.body.validUntil, c.engine.now());
    const r = applyState(c.engine, s, { state: to === 'free' ? 'free' : 'active', plan: to, actor: c.principal.id, origin: 'master-manual', reason, validUntilMs: vu }); A(c, 'master.subscription.assign', s.id, `${r.previousPlan}->${r.effectivePlan}`); return ok200({ storeId: s.id, ...r }); }],
  ['POST', '/api/master/stores/:sid/subscription/demo', (c) => { OP(c, true); const db = c.engine.db; const s = merchantStore(db, c.params.sid); const plan = oneOf(c.body.plan, PLANS, 'plan'); const reason = why(c.body.reason);
    if (isCommercial(s)) throw bad('CONFLICT', 'demonstracao nao pode ser concedida em ambiente de producao comercial', { environment: s.environment });
    const sub = getSub(db, s, c.engine.now()); if (['active', 'payment_pending'].includes(sub.state)) throw bad('CONFLICT', 'a loja tem assinatura ativa; demonstracao so em lojas sem plano pago');
    const until = checkValidity(c.body.validUntil, c.engine.now());
    const r = applyState(c.engine, s, { state: 'trial', plan: 'free', actor: c.principal.id, origin: 'master-demo', reason, demoPlan: plan, demoUntilMs: until }); A(c, 'master.subscription.demo', s.id, `${plan} ate ${new Date(until).toISOString()}`); return ok200({ storeId: s.id, ...r, demo: { plan, until: new Date(until).toISOString() } }); }],
  ['POST', '/api/master/stores/:sid/subscription/grants', (c) => { OP(c, true); const db = c.engine.db; const s = merchantStore(db, c.params.sid); const kind = oneOf(c.body.kind, GRANT_KINDS, 'kind'); const reason = why(c.body.reason); const now = c.engine.now(); const until = checkValidity(c.body.validUntil, now);
    let plan = null; let limits = null;
    if (kind === 'promo' || (kind === 'exception' && c.body.plan != null)) plan = oneOf(c.body.plan, PLANS, 'plan');
    if (kind === 'limit' || (kind === 'exception' && c.body.limits != null)) { const l = c.body.limits; if (!l || typeof l !== 'object' || Array.isArray(l) || !Object.keys(l).length) throw bad('BAD_REQUEST', 'limits'); limits = {}; for (const [k, v] of Object.entries(l)) { oneOf(k, LIMIT_KEYS, 'limits.chave'); if (v !== null && !(Number.isInteger(v) && v >= 0 && v <= 1_000_000_000)) throw bad('BAD_REQUEST', `limits.${k}`); limits[k] = v; } }
    if (!plan && !limits) throw bad('BAD_REQUEST', 'excecao sem plano nem limites');
    const id = newId('grt'); db.prepare("INSERT INTO commercial_grants(id,store_id,org_id,kind,plan,limits_json,reason,valid_from_ms,valid_until_ms,status,granted_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,'active',?,?)").run(id, s.id, s.org_id, kind, plan, limits ? JSON.stringify(limits) : null, reason, now, until, c.principal.id, nowIso());
    const before = s.plan; const after = reconcileStore(c.engine, db.prepare('SELECT * FROM stores WHERE id=?').get(s.id), now);
    logChange(db, { actor: c.principal.id, orgId: s.org_id, storeId: s.id, from: before, to: after.plan, origin: `master-grant:${kind}`, reason, prevState: getSub(db, s, now).state, newState: getSub(db, s, now).state, commercial: isCommercial(s) });
    A(c, 'master.subscription.grant', id, `${kind}:${plan ?? ''}:${reason}`); return ok200({ id, storeId: s.id, kind, plan, limits, validUntil: new Date(until).toISOString(), effectivePlan: after.plan }); }],
  ['POST', '/api/master/subscription/grants/:id/revoke', (c) => { OP(c, true); const db = c.engine.db; const g = db.prepare('SELECT * FROM commercial_grants WHERE id=?').get(String(c.params.id)); if (!g) throw bad('NOT_FOUND'); const reason = why(c.body.reason);
    if (db.prepare("UPDATE commercial_grants SET status='revoked', revoked_by=?, revoked_at=? WHERE id=? AND status='active'").run(c.principal.id, nowIso(), g.id).changes !== 1) throw bad('CONFLICT', 'concessao ja revogada');
    const s = merchantStore(db, g.store_id); const before = s.plan; const after = reconcileStore(c.engine, db.prepare('SELECT * FROM stores WHERE id=?').get(s.id), c.engine.now());
    logChange(db, { actor: c.principal.id, orgId: s.org_id, storeId: s.id, from: before, to: after.plan, origin: 'master-grant-revoke', reason, commercial: isCommercial(s) }); A(c, 'master.subscription.grant.revoke', g.id, reason); return ok200({ id: g.id, status: 'revoked', effectivePlan: after.plan }); }],
  ['POST', '/api/master/stores/:sid/subscription/suspend', (c) => { OP(c, true); const db = c.engine.db; const s = merchantStore(db, c.params.sid); const reason = why(c.body.reason); const st = lifecycle(db, s.id).state;
    if (!['active', 'past_due', 'grace', 'trial'].includes(st)) throw bad('CONFLICT', `ciclo de vida ${st} nao pode ser suspenso`); setLife(c, s, 'suspended', reason, c.principal.id);
    logChange(db, { actor: c.principal.id, orgId: s.org_id, storeId: s.id, from: s.plan, to: db.prepare('SELECT plan FROM stores WHERE id=?').get(s.id).plan, origin: 'master-suspend', reason, commercial: isCommercial(s) }); A(c, 'master.subscription.suspend', s.id, reason); return ok200({ storeId: s.id, state: 'suspended' }); }],
  ['POST', '/api/master/stores/:sid/subscription/reactivate', (c) => { OP(c, true); const db = c.engine.db; const s = merchantStore(db, c.params.sid); const reason = why(c.body.reason); const st = lifecycle(db, s.id).state;
    if (st !== 'suspended') throw bad('CONFLICT', 'somente assinatura suspensa pode ser reativada'); setLife(c, s, 'active', reason, c.principal.id);
    logChange(db, { actor: c.principal.id, orgId: s.org_id, storeId: s.id, from: s.plan, to: db.prepare('SELECT plan FROM stores WHERE id=?').get(s.id).plan, origin: 'master-reactivate', reason, commercial: isCommercial(s) }); A(c, 'master.subscription.reactivate', s.id, reason); return ok200({ storeId: s.id, state: getSub(db, s, c.engine.now()).state }); }],
  ['GET', '/api/master/subscription/requests', (c) => { OP(c); const st = c.q.status; return c.engine.db.prepare(`SELECT * FROM plan_requests ${st ? 'WHERE status=?' : ''} ORDER BY created_at DESC, id LIMIT 500`).all(...(st ? [st] : [])).map(reqView); }],
  ['POST', '/api/master/subscription/requests/:id/decide', (c) => { OP(c, true); const db = c.engine.db; const r = loadRequest(db, c.params.id); const s = merchantStore(db, r.store_id); const reason = why(c.body.reason); const decision = oneOf(c.body.decision, ['approve', 'reject'], 'decision');
    if (decision === 'reject') { if (!claim(db, r, 'requested', 'rejected', c.principal.id, reason)) throw bad('CONFLICT', 'solicitacao nao esta aguardando decisao'); A(c, 'master.subscription.reject', r.id, reason); return ok200({ id: r.id, status: 'rejected' }); }
    if (r.status !== 'requested') throw bad('CONFLICT', 'solicitacao nao esta aguardando decisao');
    if (r.kind === 'downgrade' || r.to_plan === 'free') { // reducao: aplicada na decisao; uso acima do novo limite exige aceite explicito
      const over = report(c, s).items.filter((i) => i.limit !== 'ilimitado' && (LIMITS[i.resource]?.[r.to_plan] ?? Infinity) < i.used).map((i) => i.resource); if (over.length && !c.body.acceptOverLimit) throw bad('CONFLICT', 'uso acima do limite do novo plano', { exceeds: over });
      if (!claim(db, r, 'requested', 'applied', c.principal.id, reason)) throw bad('CONFLICT', 'solicitacao ja decidida'); const res = applyRequest(c, s, r, { origin: 'master-decision', state: 'active', reason }); A(c, 'master.subscription.approve', r.id, `${r.from_plan}->${r.to_plan}`); return ok200({ id: r.id, status: 'applied', ...res });
    }
    if (!claim(db, r, 'requested', 'awaiting_payment', c.principal.id, reason)) throw bad('CONFLICT', 'solicitacao ja decidida');
    const sub = getSub(db, s, c.engine.now()); if (['free', 'expired', 'cancelled'].includes(sub.state)) applyState(c.engine, s, { state: 'awaiting_payment', plan: 'free', actor: c.principal.id, origin: 'master-decision', reason, requestId: r.id });
    A(c, 'master.subscription.approve', r.id, `${r.from_plan}->${r.to_plan}:aguardando pagamento`); return ok200({ id: r.id, status: 'awaiting_payment', activated: false, note: 'plano pago so e ativado por pagamento autenticado ou por autorizacao administrativa registrada' }); }],
  ['POST', '/api/master/subscription/requests/:id/authorize', (c) => { OP(c, true); const db = c.engine.db; const r = loadRequest(db, c.params.id); const s = merchantStore(db, r.store_id); const reason = why(c.body.reason);
    const vu = c.body.validUntil == null ? null : checkValidity(c.body.validUntil, c.engine.now());
    const from = r.status; if (!['requested', 'awaiting_payment'].includes(from)) throw bad('CONFLICT', 'solicitacao nao esta em aberto');
    if (!claim(db, r, from, 'applied', c.principal.id, reason)) throw bad('CONFLICT', 'solicitacao ja decidida');
    const res = applyRequest(c, s, r, { origin: 'master-authorization', state: 'active', validUntilMs: vu, ref: reason, reason }); A(c, 'master.subscription.authorize', r.id, `${r.from_plan}->${r.to_plan}:${reason}`); return ok200({ id: r.id, status: 'applied', authorization: 'administrativa', ...res }); }],
  ['POST', '/api/master/subscriptions/sweep', (c) => { OP(c, true); const db = c.engine.db; const now = c.engine.now(); let changed = 0;
    for (const s of db.prepare("SELECT * FROM stores WHERE master=0").all()) { const a = reconcileStore(c.engine, s, now); if (a.plan !== s.plan) changed += 1; } A(c, 'master.subscription.sweep', 'all', `${changed} alteradas`); return ok200({ changed }); }],
]);

const changeView = (x) => ({ id: x.id, at: x.at, actor: x.actor, orgId: x.org_id, storeId: x.store_id, fromPlan: x.from_plan, toPlan: x.to_plan, origin: x.origin, reason: x.reason, requestId: x.request_id, previousState: x.prev_state, newState: x.new_state, commercial: Boolean(x.commercial) });
function limitsOfStore(s) { return Object.fromEntries(Object.keys(LIMITS).map((k) => [k, ovLimit(s, k)])); }
import { limitOf } from '../entitlements.js';
function ovLimit(s, k) { const v = limitOf(s, k); return v === Infinity ? 'ilimitado' : v; }

// ---------- PAGAMENTO: eventos autenticados, idempotentes, sem simulacao ----------
const SOURCE = /^[a-z0-9][a-z0-9_-]{1,29}$/;
const secretOf = (engine, source) => engine.billingSecrets?.[source] ?? process.env[`TENTACLE_BILLING_SECRET_${source.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`] ?? null;
export const signBillingEvent = (secret, source, e) => crypto.createHmac('sha256', secret).update([source, e.eventId, e.storeId, e.requestId ?? '', e.type, e.amountCents ?? '', e.periodEndMs ?? '', e.ts].join('.')).digest('hex');
const TYPES = ['payment.confirmed', 'payment.failed', 'subscription.cancelled'];
const TOLERANCE_MS = 5 * 60_000;

registerPublic([
  ['POST', '/api/public/billing/events/:source', (c) => {
    const { engine, body, params } = c; const db = engine.db; const source = String(params.source); const now = engine.now();
    if (!SOURCE.test(source)) throw bad('BAD_REQUEST', 'fonte');
    const secret = secretOf(engine, source);
    if (!secret) return { __status: 423, body: { error: 'BILLING_BLOCKED', message: 'Cobranca bloqueada: nenhum gateway de cobranca real esta configurado. Nenhum pagamento e aceito ou simulado.' } };
    const e = { eventId: typeof body.eventId === 'string' ? body.eventId : '', storeId: typeof body.storeId === 'string' ? body.storeId : '', requestId: typeof body.requestId === 'string' ? body.requestId : '', type: body.type, amountCents: Number.isInteger(body.amountCents) ? body.amountCents : null, periodEndMs: Number.isInteger(body.periodEndMs) ? body.periodEndMs : null, ts: Number.isInteger(body.ts) ? body.ts : 0 };
    if (!/^[\w.:\-]{6,100}$/.test(e.eventId) || !TYPES.includes(e.type) || !e.storeId) throw bad('BAD_REQUEST', 'evento invalido');
    const sig = typeof body.signature === 'string' ? body.signature : ''; const want = signBillingEvent(secret, source, e);
    const okSig = sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
    if (!okSig) { audit(db, { actor: `billing:${source}`, orgId: 'none', action: 'billing.event', resource: e.storeId.slice(0, 40), decision: 'deny', reason: 'BAD_SIGNATURE', now }); throw bad('UNAUTHENTICATED', 'assinatura invalida'); }
    if (Math.abs(now - e.ts) > TOLERANCE_MS) throw bad('UNAUTHENTICATED', 'evento fora da janela de tempo');
    const done = db.prepare('SELECT outcome FROM billing_events WHERE source=? AND event_id=?').get(source, e.eventId);
    if (done) { if (done.outcome.startsWith('rejected:')) throw bad('CONFLICT', 'evento ja recusado anteriormente', { reason: done.outcome.slice(9), duplicate: true }); return { __status: 200, body: { duplicate: true, outcome: done.outcome } }; } // reutilizacao de evento: nao reaplica
    const record = (outcome) => db.prepare('INSERT OR IGNORE INTO billing_events(source,event_id,store_id,request_id,type,amount_cents,outcome,received_at) VALUES (?,?,?,?,?,?,?,?)').run(source, e.eventId, e.storeId, e.requestId || null, e.type, e.amountCents, outcome, nowIso());
    const reject = (code, msg) => { record(`rejected:${code}`); throw bad('CONFLICT', msg, { reason: code }); };
    const s0 = db.prepare("SELECT * FROM stores WHERE id=? AND master=0").get(e.storeId); if (!s0) { record('rejected:STORE_UNKNOWN'); throw bad('NOT_FOUND'); }
    if (!isCommercial(s0)) reject('ENVIRONMENT_NOT_COMMERCIAL', 'pagamento so vale em ambiente de producao comercial');
    const s = reconcileStore(engine, s0, now);
    if (e.type === 'payment.confirmed') {
      const r = db.prepare('SELECT * FROM plan_requests WHERE id=?').get(e.requestId);
      if (!r || r.store_id !== s.id) reject('REQUEST_MISMATCH', 'solicitacao nao pertence a esta loja');
      if (r.status !== 'awaiting_payment') reject('REQUEST_NOT_AWAITING_PAYMENT', 'solicitacao nao aguarda pagamento');
      const price = approvedPrice(db, r.to_plan); if (!price) reject('PRICE_NOT_APPROVED', 'sem preco aprovado pelo proprietario; confirmacao recusada');
      if (e.amountCents !== price.monthly_cents) reject('AMOUNT_MISMATCH', 'valor diverge do preco aprovado');
      if (!e.periodEndMs || e.periodEndMs <= now) reject('PERIOD_INVALID', 'fim de periodo invalido');
      if (!claim(db, r, 'awaiting_payment', 'applied', `billing:${source}`, `pagamento confirmado ${e.eventId}`)) reject('REQUEST_ALREADY_APPLIED', 'solicitacao ja aplicada');
      const res = applyState(engine, s, { state: 'active', plan: r.to_plan, actor: `billing:${source}`, origin: 'payment-confirmed', reason: `pagamento autenticado ${e.eventId}`, requestId: r.id, validUntilMs: e.periodEndMs, ref: e.eventId });
      record('applied'); return { __status: 200, body: { applied: true, ...res } };
    }
    const sub = getSub(db, s, now);
    if (e.type === 'payment.failed') { if (sub.state !== 'active') reject('NOT_ACTIVE', 'assinatura nao esta ativa'); applyState(engine, s, { state: 'payment_pending', plan: sub.plan, actor: `billing:${source}`, origin: 'payment-failed', reason: `falha de pagamento ${e.eventId}`, validUntilMs: sub.valid_until_ms, ref: e.eventId }); record('applied'); return { __status: 200, body: { applied: true, state: 'payment_pending' } }; }
    if (!['active', 'payment_pending', 'awaiting_payment'].includes(sub.state)) reject('NOT_CANCELLABLE', 'assinatura nao pode ser cancelada neste estado');
    applyState(engine, s, { state: 'cancelled', plan: 'free', actor: `billing:${source}`, origin: 'subscription-cancelled', reason: `cancelamento ${e.eventId}`, ref: e.eventId }); record('applied'); return { __status: 200, body: { applied: true, state: 'cancelled' } };
  }, { max: 4096 }],
]);

export { SUB_STATES, txt, int };
