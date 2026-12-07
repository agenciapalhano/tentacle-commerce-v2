import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';

async function seed() {
  const w = await world(); const { a, org, store, prod } = w;
  const TA = await org('org-x', 'owner-x'); const TB = await org('org-y', 'owner-y');
  const s1 = await store(TA, 'Loja Um', 'business'); const s2 = await store(TA, 'Loja Dois'); const b1 = await store(TB, 'Loja B');
  await prod(TA, s1, 'P1'); await prod(TB, b1, 'P1');
  // ativa produto para checkout
  const act = async (T, sid, sku) => { const p = J(await a.call('GET', `/api/stores/${sid}/products`, { token: T })).find((x) => x.sku === sku); await a.call('PUT', `/api/stores/${sid}/products/${p.id}`, { token: T, body: { ...p, status: 'active', editor: { ...p.editor, visibility: 'visible' } } }); };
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

test('[CAT-01] catalogo: categorias em arvore sem ciclo, colecoes manual/regra, midia https, SEO unico, tags, personalizacao, exportacao e isolamento', async () => {
  const { a, TA, TB, s1, s2, b1 } = await seed();
  try {
    const P = (T, sid, p, body, m = 'POST') => a.call(m, `/api/stores/${sid}/${p}`, { token: T, body });
    const root = J(await P(TA, s1, 'categories', { name: 'Roupas' })); const kid = J(await P(TA, s1, 'categories', { name: 'Camisetas', parentId: root.id }));
    assert.equal((await P(TA, s1, 'categories', { name: 'Roupas' })).status, 409); assert.equal((await P(TA, s1, `categories/${root.id}`, { parentId: kid.id }, 'PUT')).status, 409, 'ciclo');
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/categories`, { token: TA }))[0].children[0].name, 'Camisetas');
    assert.equal((await P(TA, s1, 'categories', { name: 'X', parentId: 'inexistente' })).status, 404);
    await P(TA, s1, 'products/P1/categories', { categoryIds: [kid.id] }); await P(TA, s1, 'products/P1/tags', { tags: ['Verao', 'verao', 'promo'] }, 'PUT');
    const man = J(await P(TA, s1, 'collections', { name: 'Destaques' })); await P(TA, s1, `collections/${man.id}/products`, { products: ['P1'] });
    const rule = J(await P(TA, s1, 'collections', { name: 'Verao', kind: 'rule', rule: { tag: 'verao', inStock: true } }));
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/collections/${rule.id}`, { token: TA })).products.length, 1);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/collections`, { token: TA })).find((c) => c.id === man.id).count, 1);
    assert.equal((await P(TA, s1, `collections/${rule.id}/products`, { products: ['P1'] })).status, 409, 'colecao por regra nao aceita manual');
    assert.equal((await P(TA, s1, 'products/P1/media', { url: 'http://x.com/a.png' })).status, 400); const m = J(await P(TA, s1, 'products/P1/media', { url: 'https://cdn.exemplo.com/a.png' })); assert.equal(m.accessibility, 'alt-ausente');
    assert.equal(J(await P(TA, s1, 'products/P1/seo', { slug: 'Camiseta Boa', metaTitle: 'x'.repeat(61) }, 'PUT')).warnings.length, 2);
    assert.equal((await P(TA, s1, 'products/P1/seo', { slug: 'camiseta-boa', metaTitle: 'ok', metaDescription: 'd' }, 'PUT')).status, 200);
    await P(TA, s2, 'products', { sku: 'Z1', title: 'Z', priceCents: 1, variants: [{ sku: 'Z1-A', priceCents: 1, stock: 1 }] }); assert.equal((await P(TA, s2, 'products/Z1/seo', { slug: 'camiseta-boa' }, 'PUT')).status, 200, 'slug unico por loja, nao global');
    await P(TA, s1, 'products/P1/fields', { fields: [{ key: 'nome', label: 'Nome gravado', type: 'text', required: true, maxLen: 10, priceDeltaCents: 500 }, { key: 'cor', label: 'Cor', type: 'choice', options: ['azul', 'verde'] }] }, 'PUT');
    const v = (values) => J(P(TA, s1, 'products/P1/personalization/validate', { values }));
    const ok = J(await P(TA, s1, 'products/P1/personalization/validate', { values: { nome: 'Ana', cor: 'azul' } })); assert.equal(ok.ok, true); assert.equal(ok.extraCents, 500);
    const no = J(await P(TA, s1, 'products/P1/personalization/validate', { values: { cor: 'rosa', x: 1 } })); assert.equal(no.ok, false); assert.equal(no.errors.length, 3); void v;
    // exportacao -> reimportacao sem duplicar
    const csv = await a.call('GET', `/api/stores/${s1}/catalog/export.csv`, { token: TA }); assert.match(csv.text, /P1-A:A:1000:5/);
    const re = J(await P(TA, s1, 'catalog/import-csv', { csv: csv.text })); assert.equal(re.tally.unchanged + re.tally.updated, 1); assert.equal(re.tally.created, 0);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/catalog/export.json`, { token: TA })).products.length, 1);
    for (const [m2, p, body] of [['GET', `/api/stores/${s1}/categories`], ['POST', `/api/stores/${s1}/collections`, { name: 'x' }], ['GET', `/api/stores/${s1}/catalog/export.csv`], ['PUT', `/api/stores/${s1}/products/P1/seo`, { slug: 'a' }], ['POST', `/api/stores/${s1}/catalog/bulk-edit`, { all: true, op: { type: 'status', status: 'draft' } }]]) assert.equal((await a.call(m2, p, { token: TB, body })).status, 404, p);
    assert.equal(J(await a.call('GET', `/api/stores/${b1}/collections`, { token: TB })).length, 0);
  } finally { await a.close(); }
});

test('[CAT-02] edicao em massa: previa, idempotente, transacional, filtros, estoque; produtos digitais: so pedido pago, link temporario, licencas', async () => {
  const { a, TA, s1 } = await seed();
  try {
    const P = (p, body, m = 'POST', headers) => a.call(m, `/api/stores/${s1}/${p}`, { token: TA, body, headers });
    for (const [sku, price] of [['B1', 1000], ['B2', 2000], ['B3', 3000]]) await P('products', { sku, title: sku, priceCents: price, category: 'lote', status: 'active', variants: [{ sku: `${sku}-A`, priceCents: price, stock: 2 }] });
    const pre = J(await P('catalog/bulk-edit', { filter: { category: 'lote' }, op: { type: 'price_pct', bps: 1000 } })); assert.equal(pre.dryRun, true); assert.equal(pre.count, 3); assert.deepEqual(pre.preview[0].priceCents, [1000, 1100]);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/products?category=lote`, { token: TA }))[0].priceCents, 1000, 'previa nao grava');
    assert.equal((await P('catalog/bulk-edit', { filter: { category: 'lote' }, op: { type: 'price_pct', bps: 1000 }, dryRun: false })).status, 400, 'exige Idempotency-Key');
    const ap = await P('catalog/bulk-edit', { filter: { category: 'lote' }, op: { type: 'price_pct', bps: 1000 }, dryRun: false }, 'POST', { 'Idempotency-Key': 'bk1' }); assert.equal(ap.status, 201);
    const again = await P('catalog/bulk-edit', { filter: { category: 'lote' }, op: { type: 'price_pct', bps: 1000 }, dryRun: false }, 'POST', { 'Idempotency-Key': 'bk1' }); assert.equal(again.json.replayed, true);
    const prices = J(await a.call('GET', `/api/stores/${s1}/products?category=lote`, { token: TA })).map((p) => [p.priceCents, p.variants[0].priceCents]); assert.deepEqual(prices.sort(), [[1100, 1100], [2200, 2200], [3300, 3300]], 'aplicado uma unica vez, variantes juntas');
    assert.equal((await P('catalog/bulk-edit', { op: { type: 'status', status: 'draft' } })).status, 400, 'filtro vazio recusado'); assert.equal((await P('catalog/bulk-edit', { filter: { skus: ['B1'] }, op: { type: 'price_pct', bps: -20000 } })).status, 400);
    const st = await P('catalog/bulk-edit', { filter: { skus: ['B1', 'B2'] }, op: { type: 'stock_delta', delta: 3 }, dryRun: false }, 'POST', { 'Idempotency-Key': 'bk2' }); assert.equal(st.json.ok, 2);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/products?q=B1`, { token: TA }))[0].variants[0].stock, 5);
    // digitais
    await P('products', { sku: 'EB', title: 'Ebook', priceCents: 900, status: 'active', variants: [{ sku: 'EB-A', priceCents: 900, stock: 100 }, { sku: 'LIC-A', priceCents: 900, stock: 100 }] });
    assert.equal((await P('digital/EB-A', { kind: 'download' }, 'PUT')).status, 400, 'download exige hash'); assert.equal((await P('digital/EB-A', { kind: 'download', fileName: 'e.pdf', fileSha256: 'a'.repeat(64), maxDownloads: 2, linkTtlMin: 5 }, 'PUT')).status, 200);
    await P('digital/LIC-A', { kind: 'license' }, 'PUT'); assert.equal(J(await P('digital/LIC-A/licenses', { keys: ['KEY-AAAA-1', 'KEY-AAAA-2', 'KEY-AAAA-1'] })).added, 2);
    const o = J(await a.call('POST', `/api/stores/${s1}/orders`, { token: TA, headers: { 'Idempotency-Key': 'dg1' }, body: { items: [{ sku: 'EB-A', qty: 1 }, { sku: 'LIC-A', qty: 1 }] } }));
    assert.equal((await P(`orders/${o.id}/digital-grant`, {})).status, 409, 'pedido nao pago'); await P(`orders/${o.id}/payment-events`, { kind: 'approved' }, 'POST', { 'Idempotency-Key': 'dgp' });
    const g = J(await P(`orders/${o.id}/digital-grant`, {})); const dl = g.grants.find((x) => x.kind === 'download'); const lic = g.grants.find((x) => x.kind === 'license'); assert.ok(dl.token && lic.licenseKey);
    assert.equal(J(await P(`orders/${o.id}/digital-grant`, {})).grants.find((x) => x.kind === 'license').licenseKey, lic.licenseKey, 'licenca idempotente por pedido'); assert.match(J(await P(`orders/${o.id}/digital-grant`, {})).grants.find((x) => x.kind === 'download').status, /ja emitido/);
    assert.equal((await a.call('GET', `/api/public/downloads/${dl.token}`)).status, 200); assert.equal((await a.call('GET', `/api/public/downloads/${dl.token}`)).json.remaining, 0); assert.equal((await a.call('GET', `/api/public/downloads/${dl.token}`)).status, 404, 'limite de downloads');
    assert.equal((await a.call('GET', '/api/public/downloads/token-falso')).status, 404);
    const re = J(await P(`orders/${o.id}/digital-grant`, { reissue: true })).grants.find((x) => x.kind === 'download'); assert.equal((await a.call('GET', `/api/public/downloads/${dl.token}`)).status, 404, 'link antigo revogado'); assert.equal((await a.call('GET', `/api/public/downloads/${re.token}`)).status, 200);
    a.clock.t += 6 * 60_000; assert.equal((await a.call('GET', `/api/public/downloads/${re.token}`)).status, 404, 'link expira');
  } finally { await a.close(); }
});

test('[PRM-01] promocoes: regras, vigencia, limites, empilhamento, previa, ativar com confirmacao, integracao com checkout e frete da loja, desempenho, isolamento', async () => {
  const { a, TA, TB, s1 } = await seed();
  try {
    const P = (p, body, m = 'POST') => a.call(m, `/api/stores/${s1}/${p}`, { token: TA, body });
    await P('products', { sku: 'G1', title: 'Brinde', priceCents: 500, status: 'active', variants: [{ sku: 'G1-A', priceCents: 500, stock: 9 }] });
    const pr = (body) => P('promotions', body);
    assert.equal((await pr({ name: 'x', kind: 'percent', value: 20000 })).status, 400); assert.equal((await pr({ name: 'x', kind: 'buy_x_get_y', conditions: { buySku: 'a' } })).status, 400); assert.equal((await pr({ name: 'x', kind: 'percent', value: 10, conditions: { hack: 1 } })).status, 400);
    const p10 = J(await pr({ name: '10% off', kind: 'percent', value: 1000, conditions: { minCents: 500 }, stackable: false })); const p5 = J(await pr({ name: 'fixo', kind: 'fixed', value: 300 }));
    const ship = J(await pr({ name: 'Frete gratis', kind: 'free_shipping', code: 'FRETE', conditions: { minCents: 1000 } })); const gift = J(await pr({ name: 'Brinde', kind: 'gift', conditions: { giftSku: 'G1-A', minCents: 1500 }, stackable: true }));
    assert.equal((await pr({ name: 'dup', kind: 'percent', value: 100, code: 'FRETE' })).status, 409);
    const prev = () => P('promotions/preview', { items: [{ sku: 'P1-A', qty: 2 }], coupon: 'frete' });
    assert.equal(J(await prev()).discountCents, 0, 'rascunho nao se aplica');
    assert.equal((await P(`promotions/${p10.id}/status`, { to: 'active' })).status, 400, 'ativar exige confirm');
    for (const x of [p10, p5, ship, gift]) assert.equal((await P(`promotions/${x.id}/status`, { to: 'active', confirm: true })).status, 201);
    assert.equal((await P(`promotions/${p10.id}`, { name: 'novo' }, 'PUT')).status, 409, 'ativa nao se edita');
    const r = J(await prev()); assert.equal(r.subtotalCents, 2000); assert.equal(r.discountCents, 300 > 200 ? 300 : 200, 'nao empilhavel: o maior (fixo 300 > 10%=200)'); assert.equal(r.freeShipping, true); assert.equal(r.gifts.length, 1); assert.ok(r.rejected.some((x) => /nao empilhavel/.test(x.reason)));
    assert.equal(J(await P('promotions/preview', { items: [{ sku: 'P1-A', qty: 2 }] })).freeShipping, false, 'sem codigo: frete gratis nao vale');
    // checkout usa o motor e o frete configurado da loja
    const car = J(await P('shipping/carriers', { name: 'Propria', kind: 'manual' })); const z = J(await P('shipping/zones', { name: 'SP', ufs: ['SP'] })); const rate = J(await P('shipping/rates', { zoneId: z.id, carrierId: car.id, name: 'Padrao', baseCents: 2000 }));
    const ses = J(await P('checkout/sessions', { items: [{ sku: 'P1-A', qty: 2 }], customer: { email: 'promo@exemplo.com' } }));
    const q = await P(`checkout/sessions/${ses.id}/quote`, { cep: '01310100', shippingId: rate.id, coupon: 'FRETE' }); assert.equal(q.status, 201, q.text); const qj = q.json;
    assert.equal(qj.discountCents, 300); assert.equal(qj.shippingCents, 0, 'frete gratis por promocao'); assert.equal(qj.lines.find((l) => l.gift).unitCents, 0); assert.equal(qj.totalCents, 2000 - 300);
    const ses2 = J(await P('checkout/sessions', { items: [{ sku: 'P1-A', qty: 1 }] })); const q2 = J(await P(`checkout/sessions/${ses2.id}/quote`, { cep: '01310100', shippingId: rate.id })); assert.equal(q2.shippingCents, 2000, 'tarifa configurada da loja');
    assert.equal((await P(`checkout/sessions/${ses2.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' })).status, 400, 'fixture nao vale quando a loja tem tarifas');
    assert.equal((await P(`checkout/sessions/${ses2.id}/quote`, { cep: '01310100', shippingId: rate.id, coupon: 'NAOEXISTE' })).status, 400);
    // limites e vigencia
    const lim = J(await pr({ name: 'limitada', kind: 'percent', value: 500, code: 'UMA', maxUses: 1, stackable: true })); await P(`promotions/${lim.id}/status`, { to: 'active', confirm: true });
    assert.equal(J(await P('promotions/preview', { items: [{ sku: 'P1-A', qty: 1 }], coupon: 'UMA' })).applied.some((x) => x.id === lim.id), true);
    a.db.prepare("INSERT INTO promo_uses(store_id,promo_id,ref,customer,cents,at) VALUES (?,?,?,?,?,?)").run(s1, lim.id, 'x1', 'a@a.com', 50, new Date().toISOString());
    assert.equal(J(await P('promotions/preview', { items: [{ sku: 'P1-A', qty: 1 }], coupon: 'UMA' })).rejected.some((x) => x.reason === 'limite de usos'), true);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/promotions/${lim.id}/performance`, { token: TA })).remaining, 0);
    const exp = J(await pr({ name: 'passada', kind: 'percent', value: 500, code: 'OLD', endsAt: '2020-01-02T00:00:00Z', startsAt: '2020-01-01T00:00:00Z' })); await P(`promotions/${exp.id}/status`, { to: 'active', confirm: true });
    assert.equal(J(await P('promotions/preview', { items: [{ sku: 'P1-A', qty: 1 }], coupon: 'OLD' })).rejected.some((x) => x.reason === 'expirada'), true);
    // ofertas
    const of = J(await P('offers', { kind: 'order_bump', triggerSku: 'P1-A', offerSku: 'G1-A', discountBps: 1000, headline: 'Leve tambem' })); assert.equal(J(await P('offers/applicable', { skus: ['P1-A'] })).length, 0, 'rascunho nao aparece');
    await P(`offers/${of.id}/status`, { to: 'active' }); assert.equal(J(await P('offers/applicable', { skus: ['P1-A'] })).length, 1); await P(`offers/${of.id}/accept`, {}); assert.equal(J(await a.call('GET', `/api/stores/${s1}/offers`, { token: TA }))[0].conversion, 100);
    for (const [m, p, body] of [['GET', `/api/stores/${s1}/promotions`], ['POST', `/api/stores/${s1}/promotions`, { name: 'x', kind: 'percent', value: 1 }], ['POST', `/api/stores/${s1}/promotions/${p10.id}/status`, { to: 'paused' }], ['GET', `/api/stores/${s1}/offers`]]) assert.equal((await a.call(m, p, { token: TB, body })).status, 404);
  } finally { await a.close(); }
});

test('[PAY-01] pagamentos por loja: provedor externo bloqueado, roteamento por valor/modalidade, contingencia, high-ticket, conciliacao, webhooks granulares e isolamento', async () => {
  const { a, TA, TB, s1 } = await seed();
  try {
    const P = (p, body, m = 'POST') => a.call(m, `/api/stores/${s1}/${p}`, { token: TA, body });
    const A = J(await P('payments/providers', { name: 'Fixture A', kind: 'fixture', methods: ['card', 'pix'], priority: 10 })); const B = J(await P('payments/providers', { name: 'Fixture B', kind: 'fixture', methods: ['card', 'pix', 'boleto'], priority: 20 })); const X = J(await P('payments/providers', { name: 'Mercado Pago', kind: 'external', methods: ['card'], priority: 1 }));
    assert.equal(X.status, 'blocked_no_credentials'); assert.equal((await P('payments/providers', { name: 'Fixture A', kind: 'fixture' })).status, 409); assert.equal((await P(`payments/providers/${X.id}/health`, { state: 'down' })).status, 409);
    const r0 = J(await P('payments/route', { ref: 'r0', amountCents: 5000, method: 'card' })); assert.equal(r0.providerId, A.id, 'externo bloqueado nunca roteia, mesmo com prioridade 1');
    await P('payments/rules', { name: 'alto valor no B', minCents: 100000, providerId: B.id }); assert.equal(J(await P('payments/route', { ref: 'r1', amountCents: 150000, method: 'card' })).providerId, B.id);
    assert.equal(J(await P('payments/route', { ref: 'r2', amountCents: 5000, method: 'boleto' })).providerId, B.id, 'so B atende boleto');
    assert.equal(J(await P('payments/route', { ref: 'r1', amountCents: 150000, method: 'card' })).replayed, true, 'idempotente por ref, valor e modalidade'); assert.equal((await P('payments/route', { ref: 'r1', amountCents: 5000, method: 'pix' })).status, 409, 'reutilizacao divergente recusada');
    await P(`payments/providers/${B.id}/health`, { state: 'down' }); const c1 = J(await P('payments/route', { ref: 'r3', amountCents: 150000, method: 'card' })); assert.equal(c1.providerId, A.id); assert.match(c1.reason, /contingencia/);
    await P(`payments/providers/${A.id}/health`, { state: 'down' }); assert.equal(J(await P('payments/route', { ref: 'r4', amountCents: 100, method: 'pix' })).providerId, null);
    await P('payments/policy', { maxRetries: 3, retryDelayMin: 10, highTicketCents: 200000, highTicketAction: 'require_3ds' }, 'PUT'); await P(`payments/providers/${A.id}/health`, { state: 'up' });
    const ht = J(await P('payments/route', { ref: 'r5', amountCents: 250000, method: 'card' })); assert.equal(ht.highTicket.action, 'require_3ds'); assert.equal(ht.retry.maxRetries, 3); assert.equal((await P('payments/policy', { highTicketAction: 'x' }, 'PUT')).status, 400);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/payments/reconciliation`, { token: TA })).consistent, true);
    // webhooks
    assert.equal((await P('webhooks/endpoints', { url: 'http://x.com/h', events: ['order.paid'] })).status, 400); assert.equal((await P('webhooks/endpoints', { url: 'https://127.0.0.1/h', events: ['order.paid'] })).status, 400, 'anti-SSRF'); assert.equal((await P('webhooks/endpoints', { url: 'https://e.com/h', events: ['x'] })).status, 400);
    const ep = J(await P('webhooks/endpoints', { url: 'https://loja.exemplo.com/hook', events: ['order.paid'], fields: ['orderId', 'totalCents'] })); assert.ok(ep.secret);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/webhooks/endpoints`, { token: TA }))[0].secret, undefined, 'segredo nunca listado');
    assert.equal(J(await P('webhooks/test', { event: 'order.paid' })).queued, 1); assert.equal(J(await P('webhooks/test', { event: 'order.shipped' })).queued, 0);
    const d = J(await a.call('GET', `/api/stores/${s1}/webhooks/deliveries`, { token: TA }))[0]; assert.deepEqual(Object.keys(d.payload.data).sort(), ['orderId', 'totalCents'], 'so os campos escolhidos (sem e-mail)'); assert.equal(d.status, 'queued_simulated'); assert.match(d.signature, /^[a-f0-9]{64}$/);
    for (const [m, p, body] of [['GET', `/api/stores/${s1}/payments/providers`], ['POST', `/api/stores/${s1}/payments/route`, { ref: 'z', amountCents: 1, method: 'pix' }], ['GET', `/api/stores/${s1}/payments/reconciliation`], ['GET', `/api/stores/${s1}/webhooks/deliveries`]]) assert.equal((await a.call(m, p, { token: TB, body })).status, 404);
  } finally { await a.close(); }
});

test('[SIT-01] loja virtual: previa so quando habilitada, escape total (XSS), paginas/menu/colecao, contato com honeypot, area de compras so com e-mail correto, isolamento', async () => {
  const { a, TA, TB, s1, s2 } = await seed();
  try {
    const P = (T, sid, p, body, m = 'POST') => a.call(m, `/api/stores/${sid}/${p}`, { token: T, body });
    assert.equal((await P(TA, s1, 'site', { previewEnabled: true }, 'PUT')).status, 400, 'titulo obrigatorio');
    const site = J(await P(TA, s1, 'site', { slug: 'Loja Um', title: 'Loja <b>Um</b>', description: 'desc "x"' }, 'PUT')); assert.equal(site.slug, 'loja-um'); assert.equal(site.published, false);
    assert.equal((await a.call('GET', '/api/public/shop/loja-um')).status, 404, 'previa desabilitada: nao existe');
    assert.equal((await P(TA, s2, 'site', { slug: 'loja-um', title: 'x' }, 'PUT')).status, 409, 'slug global unico');
    await P(TA, s1, 'site', { previewEnabled: true }, 'PUT');
    await P(TA, s1, 'products/P1/seo', { slug: 'p-um', metaTitle: 'Meta <script>' }, 'PUT');
    const prod = J(await a.call('GET', `/api/stores/${s1}/products`, { token: TA }))[0]; await a.call('PUT', `/api/stores/${s1}/products/${prod.id}`, { token: TA, body: { ...prod, title: '<img src=x onerror=alert(1)>', description: '<script>alert(1)</script>', status: 'active' } });
    const col = J(await P(TA, s1, 'collections', { name: 'Vitrine', published: true })); await P(TA, s1, `collections/${col.id}/products`, { products: ['P1'] });
    const pg = J(await P(TA, s1, 'site/pages', { title: 'Sobre nós', body: 'Primeiro <b>par</b>\n\nSegundo', published: true })); await P(TA, s1, 'site/pages', { title: 'Rascunho', body: 'x' });
    assert.equal((await P(TA, s1, 'site/menu', { items: [{ label: 'Sobre', type: 'page', ref: pg.slug }, { label: 'X', type: 'url', ref: 'javascript:alert(1)' }] }, 'PUT')).status, 400);
    await P(TA, s1, 'site/menu', { items: [{ label: 'Sobre', type: 'page', ref: pg.slug }, { label: 'Vitrine', type: 'collection', ref: col.id && 'vitrine' }] }, 'PUT');
    const home = await a.call('GET', '/api/public/shop/loja-um'); assert.equal(home.status, 200); assert.match(home.headers.get('content-type'), /text\/html/);
    assert.ok(!home.text.includes('<b>Um</b>') && home.text.includes('&lt;b&gt;Um&lt;/b&gt;'), 'titulo escapado'); assert.ok(!home.text.includes('<img src=x') && !/<script/i.test(home.text), 'nada executavel'); assert.match(home.headers.get('content-security-policy') ?? '', /default-src|script-src/);
    assert.match(home.text, /Sobre/); assert.match(home.text, /noindex/);
    const pdp = await a.call('GET', '/api/public/shop/loja-um/produto/p-um'); assert.equal(pdp.status, 200); assert.ok(!/<script/i.test(pdp.text) && !pdp.text.includes('onerror=alert') || pdp.text.includes('&lt;img'), 'descricao escapada');
    assert.equal((await a.call('GET', '/api/public/shop/loja-um/c/vitrine')).status, 200); assert.equal((await a.call('GET', `/api/public/shop/loja-um/p/${pg.slug}`)).text.includes('&lt;b&gt;par&lt;/b&gt;'), true);
    assert.equal((await a.call('GET', '/api/public/shop/loja-um/p/rascunho')).status, 404, 'pagina nao publicada'); assert.equal((await a.call('GET', '/api/public/shop/loja-um/produto/inexistente')).status, 404);
    assert.ok([401, 404].includes((await a.call('GET', '/api/public/shop/..%2f..%2fetc')).status));
    // contato
    const ct = (body) => a.call('POST', '/api/public/shop/loja-um/contact', { body }); assert.equal((await ct({ name: 'A', email: 'ruim', message: 'oi' })).status, 400); assert.equal((await ct({ name: 'Bot', email: 'b@b.com', message: 'spam', website: 'x' })).status, 201);
    assert.equal(J(await ct({ name: 'Ana', email: 'a@a.com', message: 'oi' })).emailSent, false); const msgs = J(await a.call('GET', `/api/stores/${s1}/site/contact-messages`, { token: TA })); assert.equal(msgs.length, 1, 'honeypot nao grava');
    // area de compras
    const oid = J(await a.call('POST', `/api/stores/${s1}/orders`, { token: TA, headers: { 'Idempotency-Key': 'sit1' }, body: { items: [{ sku: 'P1-A', qty: 1 }] } })).id;
    a.db.prepare("INSERT INTO checkout_sessions(id,store_id,state,lines,customer,cart_hash,order_id,created_by,created_at,expires_at) VALUES ('cks_t',?,'completed','[]',?,'h',?,'x',1,2)").run(s1, JSON.stringify({ email: 'Cliente@Exemplo.com' }), oid);
    const lk = (body) => a.call('POST', '/api/public/shop/loja-um/orders/lookup', { body }); assert.equal((await lk({ orderId: oid, email: 'outro@x.com' })).status, 404); assert.equal((await lk({ orderId: 'ord_nada', email: 'cliente@exemplo.com' })).status, 404);
    const ok = await lk({ orderId: oid, email: 'cliente@exemplo.com' }); assert.equal(ok.status, 200); assert.deepEqual(Object.keys(ok.json).sort(), ['createdAt', 'items', 'orderId', 'status', 'totalCents', 'tracking']);
    assert.equal((await a.call('POST', '/api/public/shop/outra-loja/orders/lookup', { body: { orderId: oid, email: 'cliente@exemplo.com' } })).status, 404);
    for (const [m, p, body] of [['GET', `/api/stores/${s1}/site`], ['PUT', `/api/stores/${s1}/site`, { title: 'hack' }], ['GET', `/api/stores/${s1}/site/contact-messages`]]) assert.equal((await a.call(m, p, { token: TB, body })).status, 404);
  } finally { await a.close(); }
});

test('[COM-06] comunicacao: modelos com variaveis permitidas, jornada so com modelos aprovados, consentimento, opt-out, recuperacao de carrinho, deduplicacao; nada e enviado', async () => {
  const { a, TA, TB, s1 } = await seed();
  try {
    const P = (p, body, m = 'POST') => a.call(m, `/api/stores/${s1}/${p}`, { token: TA, body, headers: {} });
    assert.equal((await P('comms/templates', { name: 'x', channel: 'email', body: 'Oi {{customer.senha}}' })).status, 400, 'variavel fora da lista');
    const t1 = J(await P('comms/templates', { name: 'Recuperacao', channel: 'email', subject: 'Oi {{customer.name}}', body: 'Volte: {{recovery.link}} — {{store.name}}' })); const t2 = J(await P('comms/templates', { name: 'Pedido', channel: 'email', subject: 'Pedido {{order.id}}', body: 'Total {{order.total}}' }));
    assert.match(J(await P(`comms/templates/${t1.id}/preview`, {})).subject, /Cliente Exemplo/);
    const jr = J(await P('comms/journeys', { name: 'Carrinho', trigger: 'cart.abandoned', purpose: 'marketing', steps: [{ delayMin: 0, channel: 'email', template: t1.id }, { delayMin: 120, channel: 'email', template: t1.id }] }));
    assert.equal((await P(`comms/journeys/${jr.id}/status`, { to: 'active' })).status, 409, 'modelo nao aprovado'); await P(`comms/templates/${t1.id}/approve`, {}); await P(`comms/templates/${t2.id}/approve`, {}); assert.equal((await P(`comms/journeys/${jr.id}/status`, { to: 'active' })).status, 201);
    // carrinhos: um com consentimento, um sem, um recente
    const sess = async (email, consent) => J(await P('checkout/sessions', { items: [{ sku: 'P1-A', qty: 1 }], customer: { email, name: '<b>Ana</b>', ...(consent ? { consent: true } : {}) } }));
    const c1 = await sess('com@consentimento.com', true); await sess('sem@consentimento.com', false); void c1;
    assert.equal(J(await P('comms/scan-abandoned', { afterMin: 60 })).runsCreated, 0, 'recentes nao entram');
    a.db.prepare('UPDATE checkout_sessions SET created_at=created_at-?').run(61 * 60_000); const sc = J(await P('comms/scan-abandoned', { afterMin: 60 })); assert.equal(sc.runsCreated, 2, '2 passos so para quem consentiu'); assert.equal(sc.skippedNoConsentOrEmail, 1);
    assert.equal(J(await P('comms/scan-abandoned', { afterMin: 60 })).runsCreated, 0, 'deduplicado: nao cria de novo');
    const t0 = J(await P('comms/tick', {})); assert.equal(t0.sent_simulated, 1, 'so o passo imediato'); a.db.prepare('UPDATE comm_runs SET due_ms=due_ms-?').run(130 * 60_000); assert.equal(J(await P('comms/tick', {})).sent_simulated, 1);
    const box = J(await a.call('GET', `/api/stores/${s1}/comms/outbox?email=com@consentimento.com`, { token: TA })); assert.equal(box.length, 2); assert.ok(box.every((b) => b.status === 'sent_simulated' && /simulado/.test(b.reason))); assert.ok(!box[0].body.includes('<b>'), 'sem HTML injetado');
    assert.match(box.find((b) => b.subject.includes('Oi')).subject, /Oi &lt;b&gt;Ana/);
    // opt-out cancela pendentes e bloqueia
    await P('comms/trigger', { event: 'cart.abandoned', email: 'com@consentimento.com', subjectKey: 'novo-1' }); assert.equal((await P('comms/optout', { email: 'com@consentimento.com' })).status, 201);
    assert.equal(J(await P('comms/tick', {})).sent_simulated, 0); await P('comms/trigger', { event: 'cart.abandoned', email: 'com@consentimento.com', subjectKey: 'novo-2' }); a.db.prepare('UPDATE comm_runs SET due_ms=due_ms-?').run(130 * 60_000); await P('comms/tick', {});
    assert.ok(J(await a.call('GET', `/api/stores/${s1}/comms/outbox`, { token: TA })).filter((b) => b.reason === 'opt-out').length >= 1);
    // jornada transacional sem consentimento de marketing e permitida; push sem assinatura e bloqueado
    const jt = J(await P('comms/journeys', { name: 'Pedido pago', trigger: 'order.paid', steps: [{ delayMin: 0, channel: 'email', template: t2.id }] })); await P(`comms/journeys/${jt.id}/status`, { to: 'active' });
    await P('comms/trigger', { event: 'order.paid', email: 'cliente@x.com', subjectKey: 'ord_1', ctx: { 'order.id': 'ord_1', 'order.total': 'R$ 10,00' } }); await P('comms/tick', {}); assert.equal(J(await a.call('GET', `/api/stores/${s1}/comms/outbox?email=cliente@x.com`, { token: TA }))[0].status, 'sent_simulated');
    for (const [m, p, body] of [['GET', `/api/stores/${s1}/comms/templates`], ['POST', `/api/stores/${s1}/comms/tick`, {}], ['GET', `/api/stores/${s1}/comms/outbox`], ['POST', `/api/stores/${s1}/comms/optout`, { email: 'a@a.com' }]]) assert.equal((await a.call(m, p, { token: TB, body })).status, 404);
  } finally { await a.close(); }
});

test('[ANA-03] analytics por loja: pixels so configuracao, eventos minimizados, funil, atribuicao UTM, Live View, feeds, sitemap/robots, relatorios; isolamento', async () => {
  const { a, TA, TB, s1, s2 } = await seed();
  try {
    const P = (p, body, m = 'POST') => a.call(m, `/api/stores/${s1}/${p}`, { token: TA, body });
    assert.equal((await P('marketing/pixels', { kind: 'meta', pixelId: 'abc' })).status, 400); assert.equal((await P('marketing/pixels', { kind: 'nope', pixelId: '1' })).status, 400);
    const px = J(await P('marketing/pixels', { kind: 'ga4', pixelId: 'G-ABCDEF123' })); assert.equal(px.active, false); assert.equal((await P(`marketing/pixels/${px.id}/status`, { to: 'active' })).status, 400, 'ativar exige confirm'); await P(`marketing/pixels/${px.id}/status`, { to: 'active', confirm: true });
    const man = J(await a.call('GET', `/api/stores/${s1}/marketing/pixels/manifest`, { token: TA })); assert.match(man.loading, /bloqueado/); assert.equal(man.pixels[0].consentRequired, true);
    await P('site', { slug: 'ana-loja', title: 'Ana Loja', previewEnabled: true }, 'PUT'); const ev = (sessionId, type, extra = {}) => a.call('POST', '/api/public/shop/ana-loja/events', { body: { sessionId, type, ...extra } });
    assert.equal((await ev('s1', 'hack')).status, 400); assert.equal((await a.call('POST', '/api/public/shop/inexistente/events', { body: { type: 'page_view' } })).status, 404);
    for (const [sid, t, x] of [['s1', 'page_view', { utm: { source: 'google', campaign: 'verao' } }], ['s1', 'view_item', { sku: 'P1-A' }], ['s1', 'add_to_cart', { sku: 'P1-A' }], ['s1', 'begin_checkout', {}], ['s1', 'purchase', { valueCents: 1000, utm: { source: 'google', campaign: 'verao' } }], ['s2', 'page_view', {}], ['s2', 'view_item', {}], ['s3', 'page_view', { utm: { source: '<x>', campaign: 'a' } }]]) assert.equal((await ev(sid, t, x)).status, 201);
    const f = J(await a.call('GET', `/api/stores/${s1}/analytics/funnel`, { token: TA })).stages; assert.deepEqual(f.map((x) => x.sessions), [3, 2, 1, 1, 1]); assert.equal(f[1].rateFromPrevious, 66.67);
    const at = J(await a.call('GET', `/api/stores/${s1}/analytics/attribution`, { token: TA })); assert.equal(at.rows[0].source, 'google'); assert.equal(at.rows[0].revenueCents, 1000); assert.match(at.cost, /indisponivel/); assert.ok(!JSON.stringify(at).includes('<x>'), 'utm saneado');
    const live = J(await a.call('GET', `/api/stores/${s1}/analytics/live?windowMin=5`, { token: TA })); assert.equal(live.activeSessions, 3); assert.match(live.privacy, /sem IP/); assert.ok(!JSON.stringify(live).includes('email'));
    // feeds / sitemap / robots
    const pr = J(await a.call('GET', `/api/stores/${s1}/products`, { token: TA }))[0]; await a.call('PUT', `/api/stores/${s1}/products/${pr.id}`, { token: TA, body: { ...pr, title: 'Camiseta & Cia', status: 'active' } });
    const g = await a.call('GET', `/api/stores/${s1}/feeds/google.xml`, { token: TA }); assert.match(g.headers.get('content-type'), /xml/); assert.match(g.text, /<g:price>10\.00 BRL<\/g:price>/); assert.match(g.text, /Camiseta &amp; Cia/); assert.equal((await a.call('GET', `/api/stores/${s1}/feeds/google.xml?base=http://x`, { token: TA })).status, 400);
    assert.match((await a.call('GET', `/api/stores/${s1}/feeds/meta.csv`, { token: TA })).text, /in stock/); assert.match((await a.call('GET', '/api/public/shop/ana-loja/robots.txt')).text, /Disallow: \//); assert.match((await a.call('GET', '/api/public/shop/ana-loja/sitemap.xml')).text, /produto\/P1/);
    assert.equal((await a.call('GET', `/api/stores/${s2}/feeds/google.xml`, { token: TA })).status, 409, 'loja sem site');
    // relatorios
    const o = J(await a.call('POST', `/api/stores/${s1}/orders`, { token: TA, headers: { 'Idempotency-Key': 'rp1' }, body: { items: [{ sku: 'P1-A', qty: 2 }] } })); await a.call('POST', `/api/stores/${s1}/orders/${o.id}/payment-events`, { token: TA, headers: { 'Idempotency-Key': 'rp1p' }, body: { kind: 'approved' } });
    const rs = J(await a.call('GET', `/api/stores/${s1}/reports/sales?groupBy=product`, { token: TA })); assert.equal(rs.orders, 1); assert.equal(rs.grossCents, 2000); assert.equal(rs.groups[0].units, 2); assert.equal(rs.avgTicketCents, 2000); assert.equal((await a.call('GET', `/api/stores/${s1}/reports/sales?groupBy=x`, { token: TA })).status, 400); assert.equal((await a.call('GET', `/api/stores/${s1}/reports/sales?from=2030-01-01&to=2020-01-01`, { token: TA })).status, 400);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/reports/customers`, { token: TA })).totalCustomers >= 0, true);
    for (const [m, p] of [['GET', `/api/stores/${s1}/analytics/funnel`], ['GET', `/api/stores/${s1}/analytics/live`], ['GET', `/api/stores/${s1}/feeds/google.xml`], ['GET', `/api/stores/${s1}/reports/sales`], ['GET', `/api/stores/${s1}/marketing/pixels/manifest`]]) assert.equal((await a.call(m, p, { token: TB })).status, 404);
  } finally { await a.close(); }
});

test('[API-01] chaves de API: so da propria loja, escopos explicitos, revogacao/expiracao, sem MFA/administrativo, e contrato OpenAPI consistente', async () => {
  const { a, TA, TB, s1, s2, M } = await seed();
  try {
    await a.mfa(TA, 'owner-x');
    const mk = (body) => a.call('POST', `/api/stores/${s1}/api-keys`, { token: TA, body });
    assert.equal((await mk({ name: 'x', scopes: ['catalog.hack'] })).status, 400); assert.equal((await mk({ name: 'x', scopes: ['staff.manage'] })).status, 400, 'escopo administrativo'); assert.equal((await mk({ name: 'x', scopes: [] })).status, 400);
    const k = J(await mk({ name: 'ERP', scopes: ['catalog.read', 'orders.read', 'customers.read'], expiresInDays: 7 })); assert.match(k.key, /^tck_/); const KEY = k.key;
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/api-keys`, { token: TA }))[0].key, undefined, 'chave nunca listada'); assert.equal((await a.call('POST', `/api/stores/${s1}/api-keys`, { token: TB, body: { name: 'z', scopes: ['catalog.read'] } })).status, 404);
    assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: KEY })).status, 200, 'leitura de catalogo com escopo');
    assert.equal((await a.call('POST', `/api/stores/${s1}/products`, { token: KEY, body: { sku: 'K', title: 'k', priceCents: 1 } })).status, 403, 'sem escopo catalog.write');
    assert.equal((await a.call('GET', `/api/stores/${s1}/customers`, { token: KEY })).status, 200); assert.equal((await a.call('GET', `/api/stores/${s1}/customers/export.csv`, { token: KEY })).status, 403, 'sem customers.export');
    assert.equal((await a.call('GET', `/api/stores/${s1}/promotions`, { token: KEY })).status, 403, 'sem marketing');
    assert.equal((await a.call('GET', `/api/stores/${s2}/products`, { token: KEY })).status, 403, 'outra loja da mesma org: barrado no portao'); assert.equal((await a.call('GET', '/api/stores', { token: KEY })).status, 403, 'rotas de org fora do escopo'); assert.equal((await a.call('GET', '/api/sessions', { token: KEY })).status, 403);
    assert.equal((await a.call('POST', `/api/stores/${s1}/api-keys`, { token: KEY, body: { name: 'filha', scopes: ['catalog.read'] } })).status, 403, 'chave nao cria chave');
    assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: 'tck_' + 'x'.repeat(43) })).status, 401);
    // revoga
    const id = J(await a.call('GET', `/api/stores/${s1}/api-keys`, { token: TA }))[0].id; assert.equal((await a.call('POST', `/api/stores/${s1}/api-keys/${id}/revoke`, { token: TA })).status, 201); assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: KEY })).status, 401);
    // expiracao
    const k2 = J(await mk({ name: 'curta', scopes: ['catalog.read'], expiresInDays: 1 })); assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: k2.key })).status, 200); a.db.prepare('UPDATE api_keys SET expires_ms=1 WHERE id=?').run(k2.id); assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: k2.key })).status, 401);
    // OpenAPI
    const spec = J(await a.call('GET', '/api/openapi.json', { token: TA })); assert.equal(spec.openapi, '3.1.0'); const ops = []; for (const [path, item] of Object.entries(spec.paths)) for (const [m, op] of Object.entries(item)) { ops.push(op.operationId); for (const pm of path.match(/\{(\w+)\}/g) ?? []) assert.ok(op.parameters.some((p) => `{${p.name}}` === pm), `${m} ${path} declara ${pm}`); }
    assert.equal(new Set(ops).size, ops.length, 'operationId unico'); assert.ok(ops.length > 100, `rotas documentadas: ${ops.length}`); assert.ok(spec.paths['/api/stores/{sid}/customers'].get); assert.ok(spec.webhooks['order.paid']); assert.deepEqual(spec.paths['/api/public/shop/{slug}'].get.security, []);
    assert.equal((await a.call('GET', '/api/openapi.json')).status, 401);
    // org suspensa derruba chaves
    const k3 = J(await mk({ name: 'susp', scopes: ['catalog.read'] })); assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: k3.key })).status, 200);
    assert.equal((await a.call('POST', '/api/master/orgs/org-x/status', { token: M, body: { status: 'suspended', reason: 'teste de chave' } })).status < 400, true); assert.equal((await a.call('GET', `/api/stores/${s1}/products`, { token: k3.key })).status, 401, 'org suspensa derruba chaves');
  } finally { await a.close(); }
});

test('[DRP-01] Tentacle Drop: conector real bloqueado, importacao idempotente em rascunho, margens, aprovacao separada, encaminhamento simulado, rastreio e conciliacao; sem pagamento', async () => {
  const { a, TA, TB, s1 } = await seed();
  try {
    await a.mfa(TA, 'owner-x'); const P = (p, body, m = 'POST') => a.call(m, `/api/stores/${s1}/${p}`, { token: TA, body });
    const live = J(await P('drop/suppliers', { name: 'CJ real', kind: 'cj_live' })); assert.equal(live.status, 'blocked_no_contract'); assert.equal((await a.call('GET', `/api/stores/${s1}/drop/suppliers/${live.id}/catalog`, { token: TA })).status, 409); assert.equal((await P('drop/import', { supplierId: live.id, extId: 'FX-1001' })).status, 409);
    const fx = J(await P('drop/suppliers', { name: 'CJ fixture', kind: 'cj_fixture' })); const cat = J(await a.call('GET', `/api/stores/${s1}/drop/suppliers/${fx.id}/catalog?q=garrafa`, { token: TA })); assert.match(cat.source, /fixture/); assert.equal(cat.products.length, 1);
    const imp = J(await P('drop/import', { supplierId: fx.id, extId: 'FX-1001', markupBps: 10000 })); assert.equal(imp.imported, true); assert.equal(imp.status, 'draft'); assert.equal(imp.variants[0].priceCents, 4800); assert.equal(imp.variants[0].marginCents, 4800 - 2400 - 1200);
    const again = J(await P('drop/import', { supplierId: fx.id, extId: 'FX-1001' })); assert.equal(again.imported, false); assert.equal(J(await a.call('GET', `/api/stores/${s1}/products?q=CJ-FX-1001`, { token: TA })).length, 1, 'nao duplica');
    await P('drop/import', { supplierId: fx.id, extId: 'FX-1004', markupBps: 500 }); await P('drop/policy', { minMarginBps: 2000 }, 'PUT'); const mg = J(await a.call('GET', `/api/stores/${s1}/drop/margins`, { token: TA })); assert.equal(mg.rows.find((r) => r.sku === 'CJ-FX-1004-1').belowMinimum, true); assert.equal(mg.rows.find((r) => r.sku === 'CJ-FX-1001-1').belowMinimum, false);
    // pedido pago com item mapeado e item local
    for (const sku of ['CJ-FX-1001', 'CJ-FX-1004']) { const p = J(await a.call('GET', `/api/stores/${s1}/products?q=${sku}`, { token: TA }))[0]; await a.call('PUT', `/api/stores/${s1}/products/${p.id}`, { token: TA, body: { ...p, status: 'active', editor: { ...p.editor, visibility: 'visible' } } }); for (const v of p.variants) await a.call('POST', `/api/stores/${s1}/stock`, { token: TA, body: { sku: v.sku, delta: 10, eventId: `st-${v.sku}` } }); }
    const mkOrder = async (k, items) => J(await a.call('POST', `/api/stores/${s1}/orders`, { token: TA, headers: { 'Idempotency-Key': k }, body: { items } })); const o = await mkOrder('dpo1', [{ sku: 'CJ-FX-1001-1', qty: 2 }, { sku: 'P1-A', qty: 1 }]); assert.ok(o.id); assert.equal((await P('drop/orders/propose', { orderId: o.id })).status, 409, 'pedido nao pago');
    await a.call('POST', `/api/stores/${s1}/orders/${o.id}/payment-events`, { token: TA, headers: { 'Idempotency-Key': 'dp1' }, body: { kind: 'approved' } });
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/drop/reconciliation`, { token: TA })).issues[0].kind, 'pedido_dropshipping_sem_encaminhamento');
    const pr = J(await P('drop/orders/propose', { orderId: o.id })); assert.deepEqual(pr.unmapped, ['P1-A']); assert.equal(pr.proposals.length, 1); const d = pr.proposals[0]; assert.equal(d.status, 'proposed'); assert.equal(d.costCents, 2 * 2400 + 1200); assert.equal(d.supplierPayment, 'nao realizado (bloqueado)');
    assert.equal(J(await P('drop/orders/propose', { orderId: o.id })).proposals[0].replayed, true, 'dedup');
    assert.equal((await P(`drop/orders/${d.id}/forward`, {})).status, 409, 'exige aprovacao'); assert.equal((await P(`drop/orders/${d.id}/approve`, {})).status, 403, 'quem propoe nao aprova (separacao de funcoes)'); assert.equal((await P(`drop/orders/${d.id}/approve`, { selfApprove: true })).status, 201);
    const fw = J(await P(`drop/orders/${d.id}/forward`, {})); assert.match(fw.extRef, /^cjfx_/); assert.match(fw.note, /SIMULADO/); assert.equal(J(await P(`drop/orders/${d.id}/forward`, {})).replayed, true);
    // rastreio sincroniza com o pedido
    await a.call('POST', `/api/stores/${s1}/orders/${o.id}/state`, { token: TA, body: { to: 'picking', note: 'x' } }); const tr = J(await P(`drop/orders/${d.id}/sync-tracking`, {})); assert.equal(tr.status, 'shipped'); assert.match(tr.tracking, /^CJFX/);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/orders/${o.id}`, { token: TA })).state, 'shipped'); assert.equal(J(await P(`drop/orders/${d.id}/sync-tracking`, {})).status, 'delivered');
    const rc = J(await a.call('GET', `/api/stores/${s1}/drop/reconciliation`, { token: TA })); assert.equal(rc.supplierPaymentsMadeCents, 0); assert.equal(rc.consistent, true);
    // baixa margem bloqueia
    const o2 = await mkOrder('dpo2', [{ sku: 'CJ-FX-1004-1', qty: 1 }]); await a.call('POST', `/api/stores/${s1}/orders/${o2.id}/payment-events`, { token: TA, headers: { 'Idempotency-Key': 'dp2' }, body: { kind: 'approved' } }); assert.match(J(await P('drop/orders/propose', { orderId: o2.id })).proposals[0].blocked, /margem/);
    for (const [m, p, body] of [['GET', `/api/stores/${s1}/drop/orders`], ['POST', `/api/stores/${s1}/drop/import`, { supplierId: fx.id, extId: 'FX-1002' }], ['GET', `/api/stores/${s1}/drop/margins`], ['POST', `/api/stores/${s1}/drop/orders/${d.id}/approve`, {}]]) assert.equal((await a.call(m, p, { token: TB, body })).status, 404);
  } finally { await a.close(); }
});
