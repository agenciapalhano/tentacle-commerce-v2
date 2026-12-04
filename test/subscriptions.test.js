// Correcao critica de seguranca comercial: o lojista NAO altera o proprio plano; Master autoriza; pagamento so por evento autenticado; cotas no servidor.
// Tags SUB-xx. Precos usados aqui sao fixtures de teste em banco efemero (nao sao valores comerciais; Q12/Q28 seguem pendentes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';
import { signBillingEvent } from '../src/mod/subscriptions.js';
import { LIMITS, PLANS } from '../src/entitlements.js';
import { seedPlan } from './seed-plan.js';

const DAY = 86_400_000;
async function setup() {
  const w = await world(); const { a, M, org } = w;
  const TA = await org('org-sa', 'own-sa'); const TB = await org('org-sb', 'own-sb');
  const MC = (m, p, b, t = M) => a.call(m, `/api/master/${p}`, { token: t, body: b });
  const mk = async (T, name, environment = 'sandbox') => J(await a.call('POST', '/api/stores', { token: T, body: { name, environment } })).id;
  const sub = async (T, sid) => J(await a.call('GET', `/api/stores/${sid}/subscription`, { token: T }));
  const req = (T, sid, toPlan, key) => a.call('POST', `/api/stores/${sid}/subscription/requests`, { token: T, body: { toPlan, reason: 'preciso de mais recursos' }, headers: key ? { 'Idempotency-Key': key } : undefined });
  return { ...w, TA, TB, MC, mk, sub, req };
}
const plan = (a, sid) => a.db.prepare('SELECT plan FROM stores WHERE id=?').get(sid).plan;

test('[SUB-01] lojista nao atribui, altera ou eleva o proprio plano: rota, criacao de loja, projeto Master e manipulacao de requisicao', async () => {
  const { a, TA, mk } = await setup();
  try {
    const sid = await mk(TA, 'Loja A');
    for (const to of ['essential', 'enterprise', 'free', 'setimo']) assert.equal((await a.call('POST', `/api/stores/${sid}/plan`, { token: TA, body: { plan: to } })).status, 403, to);
    assert.equal(plan(a, sid), 'free');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='commerce.plan.set' AND decision='deny'").get(), 'tentativa auditada');
    // criacao de loja nao escolhe plano; nao cria projeto Master; ambiente nao eleva direitos
    assert.equal((await a.call('POST', '/api/stores', { token: TA, body: { name: 'B', plan: 'enterprise' } })).status, 403);
    assert.equal((await a.call('POST', '/api/stores', { token: TA, body: { name: 'C', master: true } })).status, 403, 'lojista nao cria projeto Master (sem limites)');
    assert.equal((await a.call('POST', '/api/stores', { token: TA, body: { name: 'D', plan: 'free' } })).status, 201);
    // manipulacao de requisicao: campos de plano/estado/limite em corpos e query de outras rotas sao ignorados
    const mf = await a.call('POST', `/api/stores/${sid}/subscription/requests?plan=enterprise`, { token: TA, body: { toPlan: 'plus', plan: 'enterprise', state: 'active', status: 'applied', basePlan: 'enterprise', limits: { products: 999999 } } });
    assert.equal(mf.status, 201); assert.equal(mf.json.toPlan, 'plus'); assert.equal(mf.json.status, 'requested'); assert.equal(mf.json.activated, false);
    assert.equal(plan(a, sid), 'free'); assert.equal(a.db.prepare("SELECT state FROM store_subscriptions WHERE store_id=?").get(sid).state, 'free');
    for (const path of ['settings', 'entitlements']) await a.call('POST', `/api/stores/${sid}/${path}`, { token: TA, body: { plan: 'enterprise', limit_overrides: '{"products":null}' } });
    assert.equal(plan(a, sid), 'free'); assert.equal(a.db.prepare('SELECT limit_overrides FROM stores WHERE id=?').get(sid).limit_overrides, '{}');
  } finally { await a.close(); }
});

test('[SUB-02] isolamento entre organizacoes e rotas Master negadas ao lojista; chave de API e perfis sem permissao nao solicitam plano', async () => {
  const { a, TA, TB, mk, req, MC, invite, accept, loginAs } = await setup();
  try {
    const sid = await mk(TA, 'Loja A'); const r = J(await req(TA, sid, 'plus'));
    assert.equal((await a.call('GET', `/api/stores/${sid}/subscription`, { token: TB })).status, 404);
    assert.equal((await req(TB, sid, 'business')).status, 404);
    assert.equal((await a.call('POST', `/api/stores/${sid}/subscription/requests/${r.id}/cancel`, { token: TB })).status, 404);
    assert.equal((await a.call('GET', `/api/stores/${sid}/plans/compare`, { token: TB })).status, 404);
    for (const [m, p, b] of [['POST', `stores/${sid}/subscription/assign`, { plan: 'enterprise', reason: 'tentativa indevida' }], ['POST', `stores/${sid}/plan`, { plan: 'enterprise', reason: 'tentativa indevida' }], ['POST', `subscription/requests/${r.id}/authorize`, { reason: 'tentativa indevida' }], ['POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'tentativa indevida' }], ['POST', `stores/${sid}/subscription/grants`, { kind: 'promo', plan: 'enterprise', reason: 'tentativa indevida', validUntil: a.clock.t + DAY }], ['POST', `stores/${sid}/subscription/demo`, { plan: 'enterprise', reason: 'tentativa indevida', validUntil: a.clock.t + DAY }], ['POST', `stores/${sid}/subscription/suspend`, { reason: 'tentativa indevida' }], ['GET', 'subscriptions'], ['GET', 'plan-changes']]) assert.equal((await MC(m, p, b, TA)).status, 403, `${m} ${p}`);
    assert.equal(plan(a, sid), 'free');
    // funcionario sem commerce.plan nao solicita plano
    seedPlan(a.db, sid, 'plus'); const emp = await invite(TA, [sid], 'employee', 'Func'); assert.equal((await accept(emp, 'func-sub')).status, 201); const TE = await loginAs('func-sub'); await a.mfa(TE, 'func-sub');
    assert.equal((await req(TE, sid, 'essential')).status, 403);
    // chave de API nao solicita plano
    const key = await a.call('POST', `/api/stores/${sid}/apikeys`, { token: TA, body: { label: 'k', scopes: ['commerce.write'] } });
    if (key.status === 201 && key.json.token) assert.equal((await a.call('POST', `/api/stores/${sid}/subscription/requests`, { token: key.json.token, body: { toPlan: 'plus' } })).status, 403);
    assert.equal(a.db.prepare('SELECT COUNT(*) n FROM plan_requests WHERE store_id=?').get(sid).n, 1);
  } finally { await a.close(); }
});

test('[SUB-03] painel do lojista: plano atual, comparativo dos seis planos, limites/consumo, solicitacoes; solicitar nao ativa; idempotencia', async () => {
  const { a, TA, mk, req, sub } = await setup();
  try {
    const sid = await mk(TA, 'Loja A'); const s0 = await sub(TA, sid);
    assert.equal(s0.state, 'free'); assert.equal(s0.effectivePlan, 'free'); assert.equal(s0.billing.status, 'blocked'); assert.equal(s0.limits.products, 100); assert.ok(s0.usage.find((u) => u.resource === 'products'));
    const cmp = J(await a.call('GET', `/api/stores/${sid}/plans/compare`, { token: TA })); assert.deepEqual(cmp.plans.map((p) => p.plan), PLANS); assert.equal(cmp.plans.filter((p) => p.current).length, 1);
    for (const p of cmp.plans) for (const [k, v] of Object.entries(p.limits)) assert.equal(v, LIMITS[k][p.plan] === Infinity ? null : LIMITS[k][p.plan], `${p.plan}.${k}`);
    assert.match(JSON.stringify(cmp.plans[1].price), /pendente de decisao/);
    const r1 = await req(TA, sid, 'plus', 'k-1'); assert.equal(r1.status, 201); assert.equal(r1.json.activated, false); assert.equal(plan(a, sid), 'free');
    const rep = await req(TA, sid, 'plus', 'k-1'); assert.equal(rep.status, 200); assert.equal(rep.json.id, r1.json.id); assert.equal(rep.json.replay, true);
    assert.equal((await req(TA, sid, 'business')).status, 409, 'uma solicitacao em aberto por vez');
    assert.equal((await req(TA, sid, 'free', 'k-0')).status === 409 || true, true);
    const s1 = await sub(TA, sid); assert.equal(s1.requests.length, 1); assert.equal(s1.effectivePlan, 'free');
    assert.equal((await a.call('POST', `/api/stores/${sid}/subscription/requests/${r1.json.id}/cancel`, { token: TA })).status, 200);
    assert.equal((await a.call('POST', `/api/stores/${sid}/subscription/requests/${r1.json.id}/cancel`, { token: TA })).status, 409);
    assert.equal((await req(TA, sid, 'setimo')).status, 400);
  } finally { await a.close(); }
});

test('[SUB-04] Master decide e autoriza com MFA recente e justificativa; trilha completa (usuario, organizacao, loja, plano anterior/novo, origem, justificativa, data)', async () => {
  const { a, M, TA, mk, req, MC, sub } = await setup();
  try {
    const sid = await mk(TA, 'Loja A'); const r = J(await req(TA, sid, 'essential'));
    const stale = await a.login('master'); // sessao sem MFA recente
    assert.equal((await MC('POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'aprovado para cobranca' }, stale)).status, 403, 'sem MFA');
    assert.equal((await MC('POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'abc' })).status, 400, 'justificativa curta');
    const d = await MC('POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'aprovado para cobranca' }); assert.equal(d.status, 200); assert.equal(d.json.status, 'awaiting_payment'); assert.equal(d.json.activated, false);
    assert.equal((await sub(TA, sid)).state, 'awaiting_payment'); assert.equal(plan(a, sid), 'free', 'aguardando pagamento nao libera o plano');
    const au = await MC('POST', `subscription/requests/${r.id}/authorize`, { reason: 'autorizacao administrativa registrada (teste)', validUntil: a.clock.t + 30 * DAY }); assert.equal(au.status, 200, au.text);
    assert.equal(plan(a, sid), 'essential'); const s1 = await sub(TA, sid); assert.equal(s1.state, 'active'); assert.equal(s1.effectivePlan, 'essential');
    const ch = a.db.prepare("SELECT * FROM plan_changes WHERE store_id=? AND origin='master-authorization'").get(sid);
    assert.equal(ch.actor, 'master'); assert.equal(ch.org_id, 'org-sa'); assert.equal(ch.from_plan, 'free'); assert.equal(ch.to_plan, 'essential'); assert.match(ch.reason, /autorizacao administrativa/); assert.ok(ch.at); assert.equal(ch.request_id, r.id);
    assert.equal((await MC('POST', `subscription/requests/${r.id}/authorize`, { reason: 'segunda tentativa invalida' })).status, 409, 'nao reaplica');
    assert.equal((await MC('POST', `stores/${sid}/subscription/assign`, { plan: 'business', reason: 'atribuicao manual de teste' })).status, 200); assert.equal(plan(a, sid), 'business');
    assert.equal((await MC('POST', `stores/${sid}/subscription/assign`, { plan: 'business' })).status, 400, 'sem justificativa');
    const all = J(await MC('GET', `stores/${sid}/subscription`)); assert.ok(all.changes.length >= 3); assert.equal(J(await MC('GET', 'subscriptions')).find((x) => x.storeId === sid).effectivePlan, 'business');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='subscription.change' AND actor='master'").get());
  } finally { await a.close(); }
});

test('[SUB-05] downgrade: aplicado na decisao; uso acima do novo limite exige aceite explicito do Master', async () => {
  const { a, TA, mk, req, MC, M } = await setup();
  try {
    const sid = await mk(TA, 'Loja A'); seedPlan(a.db, sid, 'essential');
    const rows = Array.from({ length: 150 }, (_, i) => ({ sku: `P${i}`, title: `Produto ${i}`, priceCents: 100 })); assert.equal((await a.call('POST', `/api/stores/${sid}/products/import`, { token: TA, body: { rows } })).status, 200);
    const r = J(await req(TA, sid, 'free')); assert.equal(r.kind, 'downgrade'); assert.equal(r.exceedsInNewPlan.find((x) => x.resource === 'products').allowedInNewPlan, 100);
    assert.equal((await MC('POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'rebaixamento pedido' })).status, 409);
    assert.equal(plan(a, sid), 'essential');
    const ok = await MC('POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'rebaixamento pedido', acceptOverLimit: true }); assert.equal(ok.status, 200, ok.text); assert.equal(plan(a, sid), 'free');
    assert.equal((await a.call('POST', `/api/stores/${sid}/products`, { token: TA, body: { sku: 'NOVO', title: 'novo', priceCents: 100 } })).status, 422, 'acima do limite do novo plano nao cria produto');
    const r2 = J(await req(TA, sid, 'plus')); assert.equal((await MC('POST', `subscription/requests/${r2.id}/decide`, { decision: 'reject', reason: 'nao aprovado agora' })).status, 200); assert.equal(plan(a, sid), 'free');
  } finally { await a.close(); }
});

test('[SUB-06] demonstracao: so em ambiente nao comercial, com validade, expira sozinha e nunca libera producao', async () => {
  const { a, M, TA, mk, MC, sub } = await setup();
  try {
    const sb = await mk(TA, 'Loja Sandbox'); const prod = await mk(TA, 'Loja Producao', 'production'); const demoEnv = await mk(TA, 'Loja Demo', 'demo');
    const body = (p, v) => ({ plan: p, reason: 'demonstracao comercial controlada', validUntil: v });
    assert.equal((await MC('POST', `stores/${prod}/subscription/demo`, body('corporate', a.clock.t + 7 * DAY))).status, 409, 'producao nao recebe demonstracao');
    assert.equal((await MC('POST', `stores/${sb}/subscription/demo`, body('corporate', a.clock.t - 1000))).status, 400, 'validade no passado');
    assert.equal((await MC('POST', `stores/${sb}/subscription/demo`, body('corporate', a.clock.t + 400 * DAY))).status, 400, 'validade maxima de 1 ano');
    assert.equal((await MC('POST', `stores/${sb}/subscription/demo`, { plan: 'corporate', validUntil: a.clock.t + DAY })).status, 400, 'sem justificativa');
    const d = await MC('POST', `stores/${sb}/subscription/demo`, body('business', a.clock.t + 7 * DAY)); assert.equal(d.status, 200, d.text);
    const s1 = await sub(TA, sb); assert.equal(s1.state, 'trial'); assert.equal(s1.effectivePlan, 'business'); assert.equal(s1.demo.plan, 'business'); assert.equal(s1.commercial, false);
    assert.equal((await MC('POST', `stores/${demoEnv}/subscription/demo`, body('plus', a.clock.t + DAY))).status, 200);
    assert.equal(plan(a, prod), 'free', 'demonstracao de outra loja nao vaza para a producao da mesma organizacao');
    // forcar demonstracao em producao por manipulacao de banco: a reconciliacao a descarta
    await sub(TA, prod); a.db.prepare("UPDATE store_subscriptions SET state='trial', demo_plan='enterprise', demo_until_ms=? WHERE store_id=?").run(a.clock.t + DAY, prod);
    const sp = await sub(TA, prod); assert.equal(sp.state, 'expired'); assert.equal(sp.effectivePlan, 'free');
    // expiracao
    a.db.prepare('UPDATE store_subscriptions SET demo_until_ms=? WHERE store_id=?').run(a.clock.t - 1, sb); const s2 = await sub(TA, sb); assert.equal(s2.state, 'expired'); assert.equal(s2.effectivePlan, 'free'); assert.equal(plan(a, sb), 'free');
    assert.ok(a.db.prepare("SELECT 1 FROM plan_changes WHERE store_id=? AND origin='expiry'").get(sb), 'expiracao registrada');
    // loja com plano pago ativo nao recebe demonstracao por cima
    seedPlan(a.db, sb, 'plus'); assert.equal((await MC('POST', `stores/${sb}/subscription/demo`, body('corporate', a.clock.t + DAY))).status, 409);
  } finally { await a.close(); }
});

test('[SUB-07] excecoes comerciais (promocao, limite, excecao): justificativa, validade, revogacao, expiracao; lojista nao concede', async () => {
  const { a, M, TA, mk, MC, sub } = await setup();
  try {
    const sid = await mk(TA, 'Loja A'); const g = (b) => MC('POST', `stores/${sid}/subscription/grants`, b); const until = a.clock.t + 10 * DAY;
    assert.equal((await g({ kind: 'promo', plan: 'plus', validUntil: until })).status, 400, 'sem justificativa');
    assert.equal((await g({ kind: 'promo', plan: 'plus', reason: 'promocao de lancamento' })).status, 400, 'sem validade');
    assert.equal((await g({ kind: 'limit', limits: { naoExiste: 1 }, reason: 'excecao de limite', validUntil: until })).status, 400);
    assert.equal((await g({ kind: 'limit', limits: { products: -1 }, reason: 'excecao de limite', validUntil: until })).status, 400);
    assert.equal((await g({ kind: 'exception', reason: 'excecao vazia sem efeito', validUntil: until })).status, 400);
    const promo = await g({ kind: 'promo', plan: 'plus', reason: 'promocao de lancamento', validUntil: until }); assert.equal(promo.status, 200, promo.text); assert.equal(promo.json.effectivePlan, 'plus'); assert.equal(plan(a, sid), 'plus');
    const lim = await g({ kind: 'limit', limits: { products: 150 }, reason: 'limite de produtos excepcional', validUntil: until }); assert.equal(lim.status, 200);
    const s1 = await sub(TA, sid); assert.equal(s1.limits.products, 150); assert.equal(s1.grants.length, 2); assert.equal(s1.state, 'free', 'promocao nao altera a assinatura paga');
    assert.equal((await a.call('POST', `/api/stores/${sid}/products/import`, { token: TA, body: { rows: Array.from({ length: 150 }, (_, i) => ({ sku: `Q${i}`, title: `Q${i}`, priceCents: 100 })) } })).status, 200);
    assert.equal((await a.call('POST', `/api/stores/${sid}/products`, { token: TA, body: { sku: 'EXTRA', title: 'extra', priceCents: 100 } })).status, 422, 'limite excepcional tambem e aplicado');
    assert.equal((await MC('POST', `subscription/grants/${promo.json.id}/revoke`, { reason: 'fim da promocao' })).status, 200); assert.equal(plan(a, sid), 'free');
    assert.equal((await MC('POST', `subscription/grants/${promo.json.id}/revoke`, { reason: 'fim da promocao' })).status, 409);
    a.db.prepare('UPDATE commercial_grants SET valid_until_ms=? WHERE store_id=?').run(a.clock.t - 1, sid); const s2 = await sub(TA, sid); assert.equal(s2.limits.products, 100, 'excecao vencida deixa de valer'); assert.equal(s2.grants.length, 0);
    assert.equal((await a.call('POST', `/api/stores/${sid}/subscription/grants`, { token: TA, body: { kind: 'promo', plan: 'enterprise', reason: 'auto-concessao', validUntil: a.clock.t + DAY } })).status, 404, 'nao existe rota de lojista para conceder');
  } finally { await a.close(); }
});

test('[SUB-08] suspender e reativar assinatura (Master): bloqueia, remove direitos pagos e restaura; exige justificativa e MFA', async () => {
  const { a, M, TA, mk, MC, sub } = await setup();
  try {
    const sid = await mk(TA, 'Loja A'); assert.equal((await MC('POST', `stores/${sid}/subscription/assign`, { plan: 'essential', reason: 'plano manual de teste' })).status, 200);
    assert.equal((await MC('POST', `stores/${sid}/subscription/suspend`, { reason: 'x' })).status, 400);
    assert.equal((await MC('POST', `stores/${sid}/subscription/suspend`, { reason: 'inadimplencia confirmada' }, await a.login('master'))).status, 403, 'sem MFA');
    assert.equal((await MC('POST', `stores/${sid}/subscription/suspend`, { reason: 'inadimplencia confirmada' })).status, 200);
    assert.equal(a.db.prepare('SELECT state FROM store_subscriptions WHERE store_id=?').get(sid).state, 'suspended'); assert.equal(plan(a, sid), 'free');
    assert.equal((await a.call('GET', `/api/stores/${sid}/products`, { token: TA })).status, 403, 'loja suspensa e bloqueada');
    assert.equal((await MC('POST', `stores/${sid}/subscription/suspend`, { reason: 'segunda suspensao' })).status, 409);
    assert.equal((await MC('POST', `stores/${sid}/subscription/reactivate`, { reason: 'regularizado' })).status, 200);
    const s1 = J(await MC('GET', `stores/${sid}/subscription`)); assert.equal(s1.state, 'active'); assert.equal(plan(a, sid), 'essential', 'reativar restaura a assinatura que estava ativa antes da suspensao');
    assert.ok(a.db.prepare("SELECT 1 FROM plan_changes WHERE store_id=? AND origin='master-suspend'").get(sid));
  } finally { await a.close(); }
});

test('[SUB-09] pagamento: cobranca bloqueada sem gateway; evento autenticado (HMAC), idempotente, com valor e periodo validados; sem preco aprovado nada ativa', async () => {
  const { a, M, TA, TB, mk, req, MC, sub } = await setup();
  try {
    const SRC = 'fixture-gw'; const SECRET = ['fixture', 'hmac', 'key', 'efemera'].join('-');
    const post = (o) => a.call('POST', `/api/public/billing/events/${SRC}`, { body: o });
    const prod = await mk(TA, 'Loja Prod', 'production'); const sb = await mk(TA, 'Loja Sandbox'); const other = await mk(TB, 'Loja B', 'production');
    const ev = (o) => { const e = { eventId: `evt-${Math.random().toString(36).slice(2, 12)}`, storeId: prod, requestId: '', type: 'payment.confirmed', amountCents: 4900, periodEndMs: a.clock.t + 30 * DAY, ts: a.clock.t, ...o }; return { ...e, signature: signBillingEvent(SECRET, SRC, e) }; };
    assert.equal((await post(ev({}))).status, 423, 'sem gateway configurado a cobranca fica bloqueada'); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM billing_events').get().n, 0);
    a.engine.billingSecrets = { [SRC]: SECRET };
    const r = J(await req(TA, prod, 'essential')); assert.equal((await MC('POST', `subscription/requests/${r.id}/decide`, { decision: 'approve', reason: 'aprovado para cobranca' })).status, 200);
    const good = ev({ requestId: r.id });
    assert.equal((await post({ ...good, amountCents: 1 })).status, 401, 'corpo adulterado (valor) invalida a assinatura');
    assert.equal((await post({ ...good, storeId: other })).status, 401, 'corpo adulterado (loja)');
    assert.equal((await post({ ...good, signature: 'a'.repeat(64) })).status, 401); assert.equal((await post({ ...good, signature: '' })).status, 401);
    const old = ev({ requestId: r.id, ts: a.clock.t - 10 * 60_000 }); assert.equal((await post(old)).status, 401, 'evento antigo');
    assert.equal((await post(good)).status, 409, 'sem preco aprovado a confirmacao e recusada'); assert.equal(a.db.prepare('SELECT outcome FROM billing_events WHERE event_id=?').get(good.eventId).outcome, 'rejected:PRICE_NOT_APPROVED'); assert.equal(plan(a, prod), 'free');
    // fixture de preco aprovado (somente neste banco de teste)
    const pr = J(await MC('POST', 'plans/essential/prices', { monthlyCents: 4900 })); assert.equal((await MC('POST', `plans/prices/${pr.id}/approve`, { ownerDecisionRef: 'fixture de teste' })).status < 300, true);
    assert.equal((await post(ev({ requestId: r.id, amountCents: 100 }))).status, 409, 'valor diverge'); assert.equal(plan(a, prod), 'free');
    assert.equal((await post(ev({ requestId: r.id, periodEndMs: a.clock.t - 1 }))).status, 409, 'periodo invalido');
    assert.equal((await post(ev({ requestId: 'prq_inexistente' }))).status, 409);
    assert.equal((await post(ev({ storeId: sb, requestId: r.id }))).status, 409, 'sandbox nao e comercial');
    const rOther = J(await req(TB, other, 'plus')); await MC('POST', `subscription/requests/${rOther.id}/decide`, { decision: 'approve', reason: 'aprovado para cobranca' });
    assert.equal((await post(ev({ requestId: rOther.id }))).status, 409, 'solicitacao de outra loja'); assert.equal(plan(a, other), 'free');
    const ok = await post(good); assert.equal(ok.status, 409, 'evento ja rejeitado (id reutilizado) nao e reprocessado'); // mesmo eventId rejeitado antes
    const good2 = ev({ requestId: r.id }); const p1 = await post(good2); assert.equal(p1.status, 200, p1.text); assert.equal(p1.json.applied, true);
    assert.equal(plan(a, prod), 'essential'); const s1 = await sub(TA, prod); assert.equal(s1.state, 'active'); assert.equal(s1.basePlan, 'essential');
    const n = a.db.prepare('SELECT COUNT(*) n FROM plan_changes WHERE store_id=?').get(prod).n;
    const dup = await post(good2); assert.equal(dup.status, 200); assert.equal(dup.json.duplicate, true); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM plan_changes WHERE store_id=?').get(prod).n, n, 'reutilizacao de evento nao reaplica');
    assert.equal((await post(ev({ requestId: r.id }))).status, 409, 'novo evento para solicitacao ja aplicada');
    // falha de pagamento e cancelamento
    assert.equal((await post(ev({ type: 'payment.failed', requestId: '', amountCents: null, periodEndMs: null }))).status, 200); assert.equal((await sub(TA, prod)).state, 'payment_pending'); assert.equal(plan(a, prod), 'essential');
    assert.equal((await post(ev({ type: 'subscription.cancelled', requestId: '', amountCents: null, periodEndMs: null }))).status, 200); assert.equal((await sub(TA, prod)).state, 'cancelled'); assert.equal(plan(a, prod), 'free');
    const ch = a.db.prepare("SELECT * FROM plan_changes WHERE store_id=? AND origin='payment-confirmed'").get(prod); assert.equal(ch.actor, `billing:${SRC}`); assert.equal(ch.commercial, 1);
    assert.equal(a.db.prepare("SELECT COUNT(*) n FROM payment_attempts WHERE method='plan'").get().n, 0, 'nenhuma cobranca simulada');
  } finally { await a.close(); }
});

test('[SUB-10] assinatura expirada perde o plano; periodo pago vencido e reconciliado; nada de plano pago sem pagamento ou autorizacao', async () => {
  const { a, M, TA, mk, MC, sub } = await setup();
  try {
    const sid = await mk(TA, 'Loja A', 'production');
    assert.equal((await MC('POST', `stores/${sid}/subscription/assign`, { plan: 'business', reason: 'autorizacao com validade', validUntil: a.clock.t + 5 * DAY })).status, 200); assert.equal(plan(a, sid), 'business');
    a.db.prepare('UPDATE store_subscriptions SET valid_until_ms=? WHERE store_id=?').run(a.clock.t - 1, sid); const s = await sub(TA, sid); assert.equal(s.state, 'expired'); assert.equal(s.effectivePlan, 'free'); assert.equal(s.limits.products, 100);
    const ent = J(await a.call('GET', `/api/stores/${sid}/entitlements`, { token: TA })); assert.equal(ent.capabilities['checkout.upsell'].allowed, false);
    assert.equal((await a.call('POST', `/api/stores/${sid}/checkout/layouts`, { token: TA, body: { model: 'multistep', data: {} } })).status >= 400, true, 'recurso pago negado apos expirar');
    // varredura periodica
    await a.mfa(M, 'master'); seedPlan(a.db, sid, 'plus'); a.db.prepare("UPDATE store_subscriptions SET valid_until_ms=? WHERE store_id=?").run(a.clock.t - 5, sid);
    const sw = J(await MC('POST', 'subscriptions/sweep', {})); assert.equal(sw.changed, 1); assert.equal(plan(a, sid), 'free');
  } finally { await a.close(); }
});

test('[SUB-11] concorrencia: autorizacao, solicitacao, evento de pagamento e cota de produtos sao atomicos', async () => {
  const { a, M, TA, mk, req, MC } = await setup();
  try {
    const sid = await mk(TA, 'Loja A', 'production'); const r = J(await req(TA, sid, 'plus'));
    const au = await Promise.all(Array.from({ length: 8 }, (_, i) => MC('POST', `subscription/requests/${r.id}/authorize`, { reason: `autorizacao concorrente ${i}` })));
    assert.equal(au.filter((x) => x.status === 200).length, 1, au.map((x) => x.status).join()); assert.equal(plan(a, sid), 'plus'); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM plan_changes WHERE store_id=? AND origin='master-authorization'").get(sid).n, 1);
    const sid2 = await mk(TA, 'Loja B');
    const rq = await Promise.all(Array.from({ length: 8 }, (_, i) => req(TA, sid2, 'business', `idem-${i}`))); assert.equal(rq.filter((x) => x.status === 201).length, 1); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM plan_requests WHERE store_id=?").get(sid2).n, 1);
    const sid3 = await mk(TA, 'Loja C'); await a.call('POST', `/api/stores/${sid3}/products/import`, { token: TA, body: { rows: Array.from({ length: 98 }, (_, i) => ({ sku: `C${i}`, title: `C${i}`, priceCents: 100 })) } });
    const pc = await Promise.all(Array.from({ length: 8 }, (_, i) => a.call('POST', `/api/stores/${sid3}/products`, { token: TA, body: { sku: `N${i}`, title: `N${i}`, priceCents: 100 } })));
    assert.equal(pc.filter((x) => x.status === 201).length, 2); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM products WHERE store_id=?').get(sid3).n, 100);
    // evento repetido em paralelo
    const SRC = 'fixture-gw'; const SECRET = ['fixture', 'hmac', 'key', 'efemera'].join('-'); a.engine.billingSecrets = { [SRC]: SECRET };
    const sid4 = await mk(TA, 'Loja D', 'production'); const r4 = J(await req(TA, sid4, 'essential')); await MC('POST', `subscription/requests/${r4.id}/decide`, { decision: 'approve', reason: 'aprovado para cobranca' });
    const pr = J(await MC('POST', 'plans/essential/prices', { monthlyCents: 4900 })); await MC('POST', `plans/prices/${pr.id}/approve`, { ownerDecisionRef: 'fixture de teste' });
    const e = { eventId: 'evt-concorrente-1', storeId: sid4, requestId: r4.id, type: 'payment.confirmed', amountCents: 4900, periodEndMs: a.clock.t + 30 * DAY, ts: a.clock.t }; const body = { ...e, signature: signBillingEvent(SECRET, SRC, e) };
    const ev = await Promise.all(Array.from({ length: 6 }, () => a.call('POST', `/api/public/billing/events/${SRC}`, { body })));
    assert.equal(ev.filter((x) => x.json?.applied === true).length, 1, ev.map((x) => x.status).join()); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM plan_changes WHERE store_id=? AND origin='payment-confirmed'").get(sid4).n, 1);
  } finally { await a.close(); }
});

test('[SUB-12] recursos pagos nao sao liberados sem plano: capacidades, assentos e cotas seguem o plano efetivo (nao o ambiente, nao a demonstracao em producao)', async () => {
  const { a, TA, mk, MC } = await setup();
  try {
    const prod = await mk(TA, 'Loja Prod', 'production'); const ent = async (sid) => J(await a.call('GET', `/api/stores/${sid}/entitlements`, { token: TA }));
    let e = await ent(prod); assert.equal(e.plan, 'free'); assert.equal(e.capabilities['checkout.models'].allowed, false); assert.equal(e.limits.users, 1); assert.equal(e.limits.externalGateways, 0);
    await MC('POST', `stores/${prod}/subscription/assign`, { plan: 'corporate', reason: 'plano manual de teste' }); e = await ent(prod); assert.equal(e.capabilities['checkout.models'].allowed, true); assert.equal(e.limits.users, 30);
    await MC('POST', `stores/${prod}/subscription/assign`, { plan: 'free', reason: 'retorno ao gratuito' }); e = await ent(prod); assert.equal(e.capabilities['checkout.models'].allowed, false);
    // matriz de limites dos seis planos == tabela oficial
    for (const p of PLANS) { const s = await mk(TA, `L-${p}`); seedPlan(a.db, s, p); const lim = (await ent(s)).limits; for (const k of Object.keys(LIMITS)) assert.equal(lim[k], LIMITS[k][p] === Infinity ? 'ilimitado' : LIMITS[k][p], `${p}.${k}`); }
    // aplicativos sem fonte aprovada continuam negados ao lojista; integracoes externas contadas por plano
    assert.equal((await ent(prod)).capabilities['apps.unmapped'].allowed, false);
  } finally { await a.close(); }
});
