import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';

async function seed() {
  const w = await world(); const { a, org, store, prod } = w;
  const TA = await org('org-x', 'owner-x'); const TB = await org('org-y', 'owner-y');
  const s1 = await store(TA, 'Loja Um'); const s2 = await store(TA, 'Loja Dois'); const b1 = await store(TB, 'Loja B');
  await prod(TA, s1, 'P1'); await prod(TB, b1, 'P1');
  // ativa produto para checkout
  const act = async (T, sid, sku) => { const p = J(await a.call('GET', `/api/stores/${sid}/products`, { token: T })).find((x) => x.sku === sku); await a.call('PUT', `/api/stores/${sid}/products/${p.id}`, { token: T, body: { ...p, status: 'active' } }); };
  await act(TA, s1, 'P1'); await act(TB, b1, 'P1');
  const buy = async (T, sid, email, extra = {}) => {
    const ses = J(await a.call('POST', `/api/stores/${sid}/checkout/sessions`, { token: T, body: { items: [{ sku: 'P1-A', qty: 1 }], customer: { email, name: 'Cli', ...extra } } }));
    return ses;
  };
  return { ...w, TA, TB, s1, s2, b1, buy, act };
}

test('[CUS-01] clientes: criacao, busca, historico, duplicidade, mesclagem, CSV e isolamento', async () => {
  const { a, TA, TB, s1, s2, b1, close } = await seed().then((w) => ({ ...w, close: () => w.a.close() }));
  try {
    const mk = (T, sid, body) => a.call('POST', `/api/stores/${sid}/customers`, { token: T, body });
    const c1 = J(await mk(TA, s1, { email: 'Ana@Exemplo.com', name: 'Ana', phone: '(11) 99999-0000', document: '123.456.789-09', tags: ['vip'] }));
    assert.equal(c1.phone, '11999990000'); assert.equal((await mk(TA, s1, { email: 'ana@exemplo.com' })).status, 409, 'email normalizado e unico por loja');
    assert.equal((await mk(TA, s2, { email: 'ana@exemplo.com' })).status, 201, 'mesmo email em outra loja e outro cliente');
    assert.equal((await mk(TA, s1, { email: 'invalido' })).status, 400);
    const c2 = J(await mk(TA, s1, { email: 'ana2@exemplo.com', name: 'Ana B', phone: '11999990000' }));
    const found = J(await a.call('GET', `/api/stores/${s1}/customers?q=99999-0000`, { token: TA }));
    assert.equal(found.total, 2); assert.equal(J(await a.call('GET', `/api/stores/${s1}/customers?tag=vip`, { token: TA })).total, 1);
    const dup = J(await a.call('GET', `/api/stores/${s1}/customers/duplicates`, { token: TA })); assert.equal(dup[0].reason, 'phone');
    // historico vem de pedidos reais
    const ses = J(await a.call('POST', `/api/stores/${s1}/checkout/sessions`, { token: TA, body: { items: [{ sku: 'P1-A', qty: 1 }], customer: { email: 'compra@exemplo.com', name: 'Comprador', consent: true } } })); assert.ok(ses.id, JSON.stringify(ses));
    const q = J(await a.call('POST', `/api/stores/${s1}/checkout/sessions/${ses.id}/quote`, { token: TA, body: { cep: '01310100', shippingId: 'pac-fixture' } }));
    const done = await a.call('POST', `/api/stores/${s1}/checkout/sessions/${ses.id}/confirm`, { token: TA, headers: { 'Idempotency-Key': 'cus-1' }, body: { quoteId: q.id ?? q.quoteId, method: 'pix' } });
    const list = J(await a.call('GET', `/api/stores/${s1}/customers?q=compra@`, { token: TA })); assert.equal(list.total, 1);
    const det = J(await a.call('GET', `/api/stores/${s1}/customers/${list.items[0].id}`, { token: TA })); assert.equal(det.consentMarketing, true);
    assert.equal(det.orders, 0, 'pagamento pendente: sem pedido ainda'); assert.equal(done.status, 201);
    // mesclagem
    const mg = await a.call('POST', `/api/stores/${s1}/customers/${c2.id}/merge`, { token: TA, body: { into: c1.id } }); assert.equal(mg.status, 201, mg.text);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/customers?q=ana2`, { token: TA })).total, 0);
    assert.equal((await a.call('POST', `/api/stores/${s1}/customers/${c2.id}/merge`, { token: TA, body: { into: c1.id } })).status, 409);
    // mensagens: nunca enviadas; marketing sem consentimento bloqueado
    const m1 = J(await a.call('POST', `/api/stores/${s1}/customers/${c1.id}/messages`, { token: TA, body: { channel: 'email', purpose: 'marketing', body: 'Oferta' } })); assert.equal(m1.status, 'blocked_no_consent'); assert.equal(m1.realDelivery, false);
    const m2 = J(await a.call('POST', `/api/stores/${s1}/customers/${c1.id}/messages`, { token: TA, body: { channel: 'email', body: 'Seu pedido' } })); assert.equal(m2.status, 'queued_simulated');
    // CSV: exporta com neutralizacao de formula; importa com resultado por linha
    await mk(TA, s1, { email: 'x@exemplo.com', name: '=HYPERLINK("http://x")' });
    const csv = await a.call('GET', `/api/stores/${s1}/customers/export.csv`, { token: TA }); assert.match(csv.headers.get('content-type'), /text\/csv/); assert.ok(!/^=HYPER/m.test(csv.text) && csv.text.includes("'=HYPERLINK"));
    const imp = J(await a.call('POST', `/api/stores/${s1}/customers/import`, { token: TA, body: { csv: 'email,name,phone\nnovo@exemplo.com,Novo,11988887777\nruim,Sem email,\nnovo@exemplo.com,Novo 2,\n' } }));
    assert.equal(imp.ok, 2); assert.equal(imp.failed, 1); assert.equal(imp.report[2].created, false, 'reimportar nao duplica');
    // isolamento
    for (const [m, p, body] of [['GET', `/api/stores/${s1}/customers`], ['GET', `/api/stores/${s1}/customers/${c1.id}`], ['POST', `/api/stores/${s1}/customers`, { email: 'z@z.com' }], ['GET', `/api/stores/${s1}/customers/export.csv`], ['DELETE', `/api/stores/${s1}/customers/${c1.id}`]]) assert.equal((await a.call(m, p, { token: TB, body })).status, 404, p);
    assert.equal((await a.call('GET', `/api/stores/${s2}/customers/${c1.id}`, { token: TA })).status, 404, 'cliente de outra loja da mesma org');
    assert.equal((await a.call('GET', `/api/stores/${s1}/customers`)).status, 401);
    // apagamento
    assert.equal((await a.call('DELETE', `/api/stores/${s1}/customers/${c1.id}`, { token: TA })).status, 200);
    const after = J(await a.call('GET', `/api/stores/${s1}/customers/${c1.id}`, { token: TA })); assert.equal(after.erased, true); assert.equal(after.email, null);
  } finally { await close(); }
});

test('[CUS-02] funcionario so ve clientes com permissao; exportacao exige customers.export', async () => {
  const { a, TA, s1, invite, accept, loginAs, store } = await seed();
  try {
    await a.call('POST', `/api/stores/${s1}/customers`, { token: TA, body: { email: 'q@q.com' } });
    const emp = await accept(await invite(TA, [s1], 'employee'), 'emp-1'); const T = await loginAs('emp-1');
    assert.equal((await a.call('GET', `/api/stores/${s1}/customers`, { token: T })).status, 403, 'perfil employee nao le clientes');
    const sup = await accept(await invite(TA, [s1], 'support'), 'sup-1'); const TS = await loginAs('sup-1');
    assert.equal((await a.call('GET', `/api/stores/${s1}/customers`, { token: TS })).status, 200);
    assert.equal((await a.call('GET', `/api/stores/${s1}/customers/export.csv`, { token: TS })).status, 403, 'suporte nao exporta');
    assert.equal((await a.call('GET', `/api/stores/${s1}/customers/export.csv`, { token: TA })).status, 200);
    void emp; void sup; void store;
  } finally { await a.close(); }
});

test('[SHP-01] frete: regioes, tarifas, peso, frete gratis, transportadora externa bloqueada, isolamento', async () => {
  const { a, TA, TB, s1, b1 } = await seed();
  try {
    const P = (T, sid, p, body) => a.call('POST', `/api/stores/${sid}/shipping/${p}`, { token: T, body });
    const man = J(await P(TA, s1, 'carriers', { name: 'Propria', kind: 'manual' })); const ext = J(await P(TA, s1, 'carriers', { name: 'Melhor Envio', kind: 'external' }));
    assert.equal(ext.status, 'blocked_no_credentials'); assert.equal(ext.homologated, false); assert.equal((await P(TA, s1, 'carriers', { name: 'Propria', kind: 'manual' })).status, 409);
    const sud = J(await P(TA, s1, 'zones', { name: 'Sudeste', ufs: ['SP', 'RJ', 'MG', 'ES'] })); const nor = J(await P(TA, s1, 'zones', { name: 'Norte', cepFrom: '66000000', cepTo: '69999999' }));
    await P(TA, s1, 'rates', { zoneId: sud.id, carrierId: man.id, name: 'Padrao', baseCents: 1500, perKgCents: 300, perItemCents: 100, freeOverCents: 20000, daysMin: 2, daysMax: 5 });
    await P(TA, s1, 'rates', { zoneId: nor.id, carrierId: man.id, name: 'Norte', baseCents: 4000, daysMin: 8, daysMax: 15, minOrderCents: 5000 });
    await P(TA, s1, 'rates', { zoneId: sud.id, carrierId: ext.id, name: 'ME', baseCents: 1, daysMax: 1 });
    await a.call('PUT', `/api/stores/${s1}/shipping/attrs/P1-A`, { token: TA, body: { weightG: 1500, estimated: true } });
    const q1 = J(await P(TA, s1, 'quote', { cep: '01310100', items: [{ sku: 'P1-A', qty: 2 }], subtotalCents: 5000 })); assert.equal(q1.uf, 'SP'); assert.equal(q1.weightGrams, 3000);
    assert.equal(q1.options.length, 1, 'externa nao cota'); assert.equal(q1.options[0].cents, 1500 + 3 * 300 + 100);
    assert.equal(J(await P(TA, s1, 'quote', { cep: '01310100', items: [{ sku: 'P1-A', qty: 1 }], subtotalCents: 25000 })).options[0].free, true);
    assert.equal(J(await P(TA, s1, 'quote', { cep: '66010000', items: [{ sku: 'P1-A', qty: 1 }], subtotalCents: 1000 })).options.length, 0, 'minimo do pedido');
    assert.equal(J(await P(TA, s1, 'quote', { cep: '66010000', items: [{ sku: 'P1-A', qty: 1 }], subtotalCents: 9000 })).options[0].cents, 4000);
    assert.equal((await P(TA, s1, 'quote', { cep: '123', items: [] })).status, 400);
    assert.equal(J(await a.call('GET', `/api/stores/${b1}/shipping/zones`, { token: TB })).length, 0, 'outra org nao ve');
    for (const [m, p] of [['GET', `/api/stores/${s1}/shipping/zones`], ['GET', `/api/stores/${s1}/shipping/carriers`], ['POST', `/api/stores/${s1}/shipping/quote`]]) assert.equal((await a.call(m, p, { token: TB, body: m === 'POST' ? { cep: '01310100' } : undefined })).status, 404);
  } finally { await a.close(); }
});

test('[SHP-02] fulfillment: itens nao excedem o pedido, ciclo de estados, envio integra com o pedido, rastreio em massa idempotente, simulacao so fixture', async () => {
  const { a, TA, TB, s1 } = await seed();
  try {
    const order = async (k, qty = 2) => J(await a.call('POST', `/api/stores/${s1}/orders`, { token: TA, headers: { 'Idempotency-Key': k }, body: { items: [{ sku: 'P1-A', qty }] } }));
    const o1 = await order('f1'); const o2 = await order('f2', 1); const o3 = await order('f3', 1);
    for (const [o, k] of [[o1, 'pa1'], [o2, 'pa2'], [o3, 'pa3']]) await a.call('POST', `/api/stores/${s1}/orders/${o.id}/payment-events`, { token: TA, headers: { 'Idempotency-Key': k }, body: { kind: 'approved' } });
    const car = J(await a.call('POST', `/api/stores/${s1}/shipping/carriers`, { token: TA, body: { name: 'Fix', kind: 'fixture' } }));
    const F = (body) => a.call('POST', `/api/stores/${s1}/fulfillments`, { token: TA, body });
    assert.equal((await F({ orderId: o1.id, items: [{ sku: 'P1-A', qty: 3 }] })).status, 409, 'excede o pedido');
    const f1 = J(await F({ orderId: o1.id, items: [{ sku: 'P1-A', qty: 1 }], carrierId: car.id })); const f1b = J(await F({ orderId: o1.id, items: [{ sku: 'P1-A', qty: 1 }] }));
    assert.equal((await F({ orderId: o1.id, items: [{ sku: 'P1-A', qty: 1 }] })).status, 409, 'entrega parcial: saldo esgotado');
    const st = (id, to) => a.call('POST', `/api/stores/${s1}/fulfillments/${id}/status`, { token: TA, body: { to } });
    assert.equal((await st(f1.id, 'delivered')).status, 409, 'transicao invalida'); assert.equal((await st(f1.id, 'picking')).status, 201); assert.equal((await st(f1.id, 'packed')).status, 201);
    assert.equal((await st(f1.id, 'shipped')).status, 409, 'envio exige codigo de rastreio');
    // o pedido precisa estar em estado que aceita rastreio
    assert.equal((await a.call('POST', `/api/stores/${s1}/orders/${o1.id}/state`, { token: TA, body: { to: 'picking', note: 'separando' } })).status, 200);
    const sh = await a.call('POST', `/api/stores/${s1}/fulfillments/${f1.id}/ship`, { token: TA, body: { code: 'BR123456789' } }); assert.equal(sh.status, 201, sh.text);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/orders/${o1.id}`, { token: TA })).state, 'shipped');
    assert.equal(J(await a.call('POST', `/api/stores/${s1}/fulfillments/${f1.id}/simulate`, { token: TA })).status, 'in_transit');
    assert.equal(J(await a.call('POST', `/api/stores/${s1}/fulfillments/${f1.id}/simulate`, { token: TA })).status, 'delivered');
    assert.equal((await a.call('POST', `/api/stores/${s1}/fulfillments/${f1b.id}/simulate`, { token: TA })).status, 409, 'sem transportadora fixture');
    const det = J(await a.call('GET', `/api/stores/${s1}/fulfillments/${f1.id}`, { token: TA })); assert.ok(det.events.length >= 5);
    // massa
    await a.call('POST', `/api/stores/${s1}/orders/${o2.id}/state`, { token: TA, body: { to: 'picking', note: 'x' } });
    const csv = `order_id,tracking_code,carrier\n${o2.id},BR000111222,Propria\nnao-existe,BR000333444,X\n${o3.id},ab,Y\n`;
    const bulk = J(await a.call('POST', `/api/stores/${s1}/shipping/tracking/bulk`, { token: TA, body: { csv } })); assert.equal(bulk.ok, 1); assert.equal(bulk.failed, 2);
    const again = J(await a.call('POST', `/api/stores/${s1}/shipping/tracking/bulk`, { token: TA, body: { csv: `order_id,tracking_code\n${o2.id},BR000111222\n` } })); assert.equal(again.ok, 1); assert.equal(again.report[0].replayed, true);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/fulfillments?orderId=${o2.id}`, { token: TA })).length, 1, 'nao duplica fulfillment');
    for (const [m, p, b] of [['GET', `/api/stores/${s1}/fulfillments`], ['POST', `/api/stores/${s1}/fulfillments`, { orderId: o1.id }], ['POST', `/api/stores/${s1}/shipping/tracking/bulk`, { csv }]]) assert.equal((await a.call(m, p, { token: TB, body: b })).status, 404);
  } finally { await a.close(); }
});
