// Motor de receitas e parametros comerciais (Q07/Q08/Q11/Q12/Q18). Tags REV-xx. Valores abaixo sao FIXTURES de teste em banco efemero, nao tarifas reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';

async function setup() { const w = await world(); const { a, M, org, store, prod } = w; const TA = await org('org-ra', 'own-ra'); const TB = await org('org-rb', 'own-rb'); const sid = await store(TA, 'Loja R', 'essential'); await prod(TA, sid, 'P1');
  const MC = (m, p, b, t = M) => a.call(m, `/api/master/commercial/${p}`, { token: t, body: b });
  const param = async (b, ref = 'decisao do proprietario em reuniao (teste)') => { const d = J(await MC('POST', 'params', b)); assert.ok(d.id, JSON.stringify(d)); const r = await MC('POST', `params/${d.id}/approve`, { ownerDecisionRef: ref }); assert.equal(r.status, 200, r.text); return d.id; };
  return { ...w, TA, TB, sid, MC, param }; }

test('[REV-01] catalogo com as fontes de receita R03 (16 nomeadas + 17a a definir pelo proprietario), restrito a Master', async () => {
  const { a, MC, TA } = await setup();
  try {
    const cat = J(await MC('GET', 'catalog')); assert.equal(cat.sources.length, 17); assert.ok(cat.sources.find((s) => s.id === 'source_17').ownerToDefine); for (const id of ['subscription', 'commission', 'themes', 'templates', 'apps_own', 'apps_third_party', 'ai', 'addons', 'pay', 'shipping', 'cloud', 'hub', 'enterprise', 'domains', 'emails', 'advertising']) assert.ok(cat.sources.find((s) => s.id === id), id);
    assert.equal((await MC('GET', 'catalog', undefined, TA)).status, 403); assert.equal((await MC('POST', 'params', { source: 'pay', kind: 'fee_percent', value: 1 }, TA)).status, 403);
    assert.equal(cat.sources.every((s) => s.activeParams === 0), true, 'nenhum valor por padrao');
  } finally { await a.close(); }
});

test('[REV-02] parametros: nada vale sem aprovacao com referencia; rascunho nao ativa; Free sem mensalidade/comissao; periodicidade e desconto; versoes', async () => {
  const { a, MC, param } = await setup();
  try {
    const q = async (b) => J(await MC('POST', 'simulate', b));
    assert.equal((await q({ plan: 'plus', period: 'monthly' })).reason, 'PARAM_NOT_APPROVED'); assert.equal((await q({ plan: 'free', period: 'monthly' })).reason, 'FREE_NO_INVOICE'); assert.equal((await q({ kind: 'commission', amountCents: 10000, plan: 'plus' })).reason, 'PARAM_NOT_APPROVED');
    const d = J(await MC('POST', 'params', { source: 'subscription', kind: 'price_monthly', plan: 'plus', value: 12345 })); assert.equal(d.status, 'draft'); assert.equal((await q({ plan: 'plus', period: 'monthly' })).active, false, 'rascunho nao ativa');
    assert.equal((await MC('POST', `params/${d.id}/approve`, { ownerDecisionRef: 'x' })).status, 400, 'referencia obrigatoria'); assert.equal((await MC('POST', `params/${d.id}/approve`, {})).status, 400);
    for (const bad of [{ source: 'subscription', kind: 'price_monthly', plan: 'free', value: 1 }, { source: 'commission', kind: 'commission', plan: 'free', value: 1 }, { source: 'subscription', kind: 'discount_period', plan: 'plus', period: 'monthly', value: 100 }, { source: 'subscription', kind: 'price_monthly', value: 1 }, { source: 'pay', kind: 'price_monthly', value: 1 }, { source: 'commission', kind: 'commission', value: 10001 }, { source: 'inexistente', kind: 'commission', value: 1 }, { source: 'domains', kind: 'unit_price', variant: 'x', value: 1 }])
      assert.ok([400, 409].includes((await MC('POST', 'params', bad)).status), JSON.stringify(bad));
    await MC('POST', `params/${d.id}/approve`, { ownerDecisionRef: 'ata da decisao do proprietario (fixture)' });
    await param({ source: 'subscription', kind: 'discount_period', plan: 'plus', period: 'annual', value: 1000 }); await param({ source: 'subscription', kind: 'discount_period', plan: 'plus', period: 'quarterly', value: 500 });
    const m = await q({ plan: 'plus', period: 'monthly' }); assert.deepEqual([m.active, m.totalCents], [true, 12345]); const an = await q({ plan: 'plus', period: 'annual' }); assert.deepEqual([an.months, an.grossCents, an.discountBps, an.totalCents], [12, 148140, 1000, 133326]); assert.equal((await q({ plan: 'plus', period: 'semiannual' })).totalCents, 74070, 'sem desconto aprovado: sem desconto');
    const id2 = await param({ source: 'subscription', kind: 'price_monthly', plan: 'plus', value: 20000 }); assert.equal((await q({ plan: 'plus', period: 'monthly' })).totalCents, 20000); assert.equal(J(await MC('GET', 'params?status=superseded')).items.length, 1); assert.ok(id2);
    const rj = J(await MC('POST', 'params', { source: 'domains', kind: 'unit_price', variant: 'cloud', value: 5000 })); assert.equal((await MC('POST', `params/${rj.id}/reject`, { reason: 'valor nao aprovado' })).status, 200); assert.equal((await MC('POST', `params/${rj.id}/approve`, { ownerDecisionRef: 'qualquer referencia longa' })).status, 409, 'ja decidido');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='master.commercial.param.approve'").get());
  } finally { await a.close(); }
});

test('[REV-03] conciliacao por fonte: lancamentos simulados idempotentes (comissao e assinatura), Free sem comissao, fontes sem medicao inativas, lojista ve so os proprios', async () => {
  const { a, TA, TB, sid, MC, param, store } = await setup();
  try {
    const o = J(await a.call('POST', `/api/stores/${sid}/orders`, { token: TA, headers: { 'Idempotency-Key': 'r1' }, body: { items: [{ sku: 'P1-A', qty: 2 }] } })); await a.call('POST', `/api/stores/${sid}/orders/${o.id}/payment-events`, { token: TA, headers: { 'Idempotency-Key': 'rp1' }, body: { kind: 'approved' } });
    const r0 = J(await MC('POST', 'reconcile', {})); assert.deepEqual(r0.created, { commission: 0, subscription: 0 }); assert.equal(r0.sources.find((s) => s.source === 'commission').state, 'inactive_no_approved_param');
    await param({ source: 'commission', kind: 'commission', value: 250 }); await param({ source: 'subscription', kind: 'price_monthly', plan: 'essential', value: 9000 }); await param({ source: 'pay', kind: 'fee_percent', value: 100 });
    const r1 = J(await MC('POST', 'reconcile', {})); assert.deepEqual(r1.created, { commission: 1, subscription: 1 }); const r2 = J(await MC('POST', 'reconcile', {})); assert.deepEqual(r2.created, { commission: 0, subscription: 0 }, 'idempotente');
    const led = J(await MC('GET', 'ledger')).items; assert.equal(led.length, 2); assert.equal(led.find((l) => l.source === 'commission').amountCents, Math.round(o.totalCents * 250 / 10000)); assert.ok(led.every((l) => l.state === 'simulated'));
    assert.equal(r2.sources.find((s) => s.source === 'pay').state, 'param_ready_no_measurement'); assert.equal(r2.sources.find((s) => s.source === 'source_17').state, 'owner_to_define'); assert.equal(r2.sources.find((s) => s.source === 'commission').state, 'active');
    // Free nao gera comissao mesmo com parametro global
    const fr = await store(TB, 'Free R'); await a.call('POST', `/api/stores/${fr}/products`, { token: TB, body: { sku: 'F1', title: 'F', priceCents: 1000, variants: [{ sku: 'F1-A', option: 'A', priceCents: 1000, stock: 3 }] } });
    const fo = J(await a.call('POST', `/api/stores/${fr}/orders`, { token: TB, headers: { 'Idempotency-Key': 'f1' }, body: { items: [{ sku: 'F1-A', qty: 1 }] } })); await a.call('POST', `/api/stores/${fr}/orders/${fo.id}/payment-events`, { token: TB, headers: { 'Idempotency-Key': 'fp1' }, body: { kind: 'approved' } });
    assert.equal(J(await MC('POST', 'reconcile', {})).created.commission, 0); assert.equal(J(await MC('GET', 'ledger')).items.filter((l) => l.storeId === fr).length, 0, 'Free nunca paga comissao (Q11)');
    const st = J(await a.call('GET', `/api/stores/${sid}/commercial/statement`, { token: TA })); assert.equal(st.entries.length, 2); assert.equal(J(await a.call('GET', `/api/stores/${fr}/commercial/statement`, { token: TB })).entries.length, 0); assert.equal((await a.call('GET', `/api/stores/${sid}/commercial/statement`, { token: TB })).status, 404);
  } finally { await a.close(); }
});
