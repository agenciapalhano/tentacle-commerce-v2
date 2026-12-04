// Q44 - estoque avancado e WMS. Tags STK-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';

async function setup(plan = 'enterprise') {
  const w = await world(); const { a, org, store, prod } = w; const T = await org('org-st', 'own-st'); const U = await org('org-su', 'own-su');
  const sid = await store(T, 'Loja Estoque', plan); await prod(T, sid, 'P1'); await prod(T, sid, 'P2');
  const C = (m, p, b, t = T, id = sid, h) => a.call(m, `/api/stores/${id}/${p}`, { token: t, body: b, headers: h });
  return { ...w, T, U, sid, C };
}
const loc = async (C, code, kind = 'warehouse') => J(await C('POST', 'stock/locations', { code, name: `Local ${code}`, kind }));

test('[STK-01] progressao por plano e limites oficiais: Free/Essential 1 local; Plus 3; Business 10; fornecedores >= Plus; lotes/transferencias >= Business; reposicao/CD >= Corporate; WMS so Enterprise', async () => {
  const w = await setup('free'); const { a, C, sid, store, T } = w;
  try {
    assert.equal((await C('POST', 'stock/locations', { code: 'dep', name: 'Deposito' })).status, 403, 'Free nao cria locais');
    assert.equal((await C('POST', 'stock/suppliers', { name: 'F' })).status, 403);
    const lim = async (plan, n) => { const id = await store(T, `L-${plan}`, plan); const R = (code) => C('POST', 'stock/locations', { code, name: code }, T, id); let made = 0; for (let i = 0; i < n + 1; i++) { const r = await R(`l${i}`); if (r.status === 201) made++; else { assert.equal(r.status, 422, `${plan} ${i}: ${r.status}`); assert.equal(r.json.error.code, 'QUOTA_EXCEEDED'); } } return made + 1; };
    assert.equal(await lim('plus', 3), 3, 'Plus: 3 locais (inclui o principal)'); assert.equal(await lim('business', 10), 10);
    const ess = await store(T, 'L-ess', 'essential'); assert.equal((await C('POST', 'stock/suppliers', { name: 'Forn' }, T, ess)).status, 403, 'R03: fornecedores a partir do Plus'); const pl0 = await store(T, 'L-plus0', 'plus'); assert.equal((await C('POST', 'stock/suppliers', { name: 'Forn' }, T, pl0)).status, 201, 'Plus cadastra fornecedores');
    assert.equal((await C('POST', 'stock/locations', { code: 'x', name: 'x' }, T, ess)).status, 403, 'Essential nao tem multiplos locais');
    const plus = await store(T, 'L-plus2', 'plus'); await w.prod(T, plus, 'P1'); assert.equal((await C('POST', 'stock/transfers', { from: 'a', to: 'b', items: [{ sku: 'x', qty: 1 }] }, T, plus)).status, 403);
    assert.equal((await C('PUT', 'stock/sku-config/P1-A', { trackLots: true }, T, plus)).status, 403);
    const biz = await store(T, 'L-biz2', 'business'); assert.equal((await C('GET', 'stock/replenishment', undefined, T, biz)).status, 403, 'reposicao exige Corporate');
    assert.equal((await C('POST', 'stock/locations', { code: 'cd', name: 'CD', kind: 'dc' }, T, biz)).status, 403, 'CD exige Corporate');
    assert.equal((await C('POST', 'stock/wms/bins', { locationId: 'x', code: 'A1' }, T, await store(T, 'L-corp', 'corporate'))).status, 403, 'WMS so Enterprise');
    assert.equal(J(await a.call('GET', `/api/stores/${sid}/entitlements`, { token: T })).limits.stockLocations, 1);
  } finally { await a.close(); }
});

test('[STK-02] multiplos locais: saldo por local soma o total; movimento idempotente; sem saldo negativo; isolamento entre organizacoes', async () => {
  const { a, C, sid, T, U } = await setup();
  try {
    const dep = await loc(C, 'dep');
    const mv = (b, id = sid, t = T) => C('POST', 'stock/movements', b, t, id);
    const r1 = await mv({ eventId: 'e1', sku: 'P1-A', kind: 'receipt', delta: 10, locationId: dep.id }); assert.equal(r1.status, 201);
    assert.equal(r1.json.total, 15); assert.equal(r1.json.locations.find((l) => l.code === 'dep').qty, 10); assert.equal(r1.json.locations.find((l) => l.code === 'principal').qty, 5);
    const rep = await mv({ eventId: 'e1', sku: 'P1-A', kind: 'receipt', delta: 10, locationId: dep.id }); assert.equal(rep.status, 200); assert.equal(rep.json.replayed, true); assert.equal(rep.json.total, 15, 'replay nao duplica');
    const neg = await mv({ eventId: 'e2', sku: 'P1-A', kind: 'adjust', delta: -11, locationId: dep.id }); assert.equal(neg.status, 409);
    assert.equal(J(await C('GET', 'stock/skus/P1-A')).total, 15);
    // venda legada debita o local padrao (derivado) e preserva dep
    const o = J(await C('POST', 'orders', { items: [{ sku: 'P1-A', qty: 2 }] }, T, sid, { 'Idempotency-Key': 'o1' })); await C('POST', `orders/${o.id}/payment-events`, { kind: 'approved' }, T, sid, { 'Idempotency-Key': 'p1' });
    const v = J(await C('GET', 'stock/skus/P1-A')); assert.equal(v.total, 13); assert.equal(v.locations.find((l) => l.code === 'principal').qty, 3); assert.equal(v.locations.find((l) => l.code === 'dep').qty, 10);
    // isolamento
    assert.equal((await C('GET', 'stock/overview', undefined, U)).status, 404); assert.equal((await mv({ eventId: 'z', sku: 'P1-A', kind: 'receipt', delta: 1 }, sid, U)).status, 404);
    const sidU = (await C('GET', 'stock/locations', undefined, T)).status; assert.equal(sidU, 200);
    // desativar local com saldo e local padrao: negado
    assert.equal((await C('POST', `stock/locations/${dep.id}/deactivate`)).status, 409);
    const main = J(await C('GET', 'stock/locations')).locations.find((l) => l.isDefault); assert.equal((await C('POST', `stock/locations/${main.id}/deactivate`)).status, 409);
    assert.ok(J(await C('GET', 'stock/movements?sku=P1-A')).items.length >= 1);
  } finally { await a.close(); }
});

test('[STK-03] transferencias: rascunho, expedicao (em transito nao vendavel), recebimento, cancelamento e transferencia imediata; sem estoque insuficiente', async () => {
  const { a, C, sid } = await setup();
  try {
    const dep = await loc(C, 'dep'); const lj = await loc(C, 'loja', 'store');
    await C('POST', 'stock/movements', { eventId: 'in', sku: 'P1-A', kind: 'receipt', delta: 20, locationId: dep.id });
    const t = J(await C('POST', 'stock/transfers', { from: dep.id, to: lj.id, items: [{ sku: 'P1-A', qty: 8 }] })); assert.equal(t.status, 'draft');
    assert.equal(J(await C('POST', `stock/transfers/${t.id}/ship`)).status, 'in_transit'); let v = J(await C('GET', 'stock/skus/P1-A')); assert.equal(v.total, 17, 'em transito: fora do vendavel'); assert.equal(v.locations.find((l) => l.code === 'dep').qty, 12);
    assert.equal((await C('POST', `stock/transfers/${t.id}/ship`)).status, 409, 'nao expede duas vezes');
    assert.equal(J(await C('POST', `stock/transfers/${t.id}/receive`)).status, 'received'); v = J(await C('GET', 'stock/skus/P1-A')); assert.equal(v.total, 25); assert.equal(v.locations.find((l) => l.code === 'loja').qty, 8);
    assert.equal((await C('POST', `stock/transfers/${t.id}/receive`)).status, 409);
    const t2 = J(await C('POST', 'stock/transfers', { from: dep.id, to: lj.id, items: [{ sku: 'P1-A', qty: 4 }] })); await C('POST', `stock/transfers/${t2.id}/ship`); await C('POST', `stock/transfers/${t2.id}/cancel`); v = J(await C('GET', 'stock/skus/P1-A')); assert.equal(v.total, 25, 'cancelamento em transito devolve ao origem'); assert.equal(v.locations.find((l) => l.code === 'dep').qty, 12);
    const im = await C('POST', 'stock/transfers', { from: dep.id, to: lj.id, immediate: true, items: [{ sku: 'P1-A', qty: 2 }] }); assert.equal(im.status, 201); assert.equal(im.json.status, 'received');
    const big = J(await C('POST', 'stock/transfers', { from: dep.id, to: lj.id, items: [{ sku: 'P1-A', qty: 999 }] })); assert.equal((await C('POST', `stock/transfers/${big.id}/ship`)).status, 409);
    assert.equal((await C('POST', 'stock/transfers', { from: dep.id, to: dep.id, items: [{ sku: 'P1-A', qty: 1 }] })).status, 400);
  } finally { await a.close(); }
});

test('[STK-04] lotes e validade: FEFO, venda reconciliada, lote vencido baixado, quarentena nao sai, validade obrigatoria', async () => {
  const { a, C, sid, T } = await setup();
  try {
    const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    assert.equal((await C('PUT', 'stock/sku-config/P1-A', { trackExpiry: true })).status, 400, 'validade exige lotes');
    const cf = await C('PUT', 'stock/sku-config/P1-A', { trackLots: true, trackExpiry: true, initialLot: { code: 'L0', expiresOn: day(100) } }); assert.equal(cf.status, 200);
    assert.equal((await C('POST', 'stock/movements', { eventId: 'l1', sku: 'P1-A', kind: 'receipt', delta: 5, lot: { code: 'L9' } })).status, 400, 'sem validade');
    await C('POST', 'stock/movements', { eventId: 'l2', sku: 'P1-A', kind: 'receipt', delta: 4, lot: { code: 'L1', expiresOn: day(10) } });
    await C('POST', 'stock/movements', { eventId: 'l3', sku: 'P1-A', kind: 'receipt', delta: 3, lot: { code: 'L2', expiresOn: day(30) } });
    let lots = J(await C('GET', 'stock/lots?sku=P1-A')).items; assert.deepEqual(lots.map((l) => l.lot), ['L1', 'L2', 'L0'], 'ordem FEFO'); assert.equal(lots.reduce((n, l) => n + l.qty, 0), 12);
    const sale = J(await C('POST', 'orders', { items: [{ sku: 'P1-A', qty: 6 }] }, T, sid, { 'Idempotency-Key': 'o9' })); await C('POST', `orders/${sale.id}/payment-events`, { kind: 'approved' }, T, sid, { 'Idempotency-Key': 'p9' });
    lots = J(await C('GET', 'stock/lots?sku=P1-A')).items; assert.equal(lots.reduce((n, l) => n + l.qty, 0), 6, 'lotes reconciliados com a venda'); assert.equal(lots.find((l) => l.lot === 'L1'), undefined, 'L1 (vence antes) consumido primeiro'); assert.equal(lots.find((l) => l.lot === 'L2').qty, 1);
    assert.equal(J(await C('GET', 'stock/lots?expiringInDays=40')).items.length, 1);
    const q = lots.find((l) => l.lot === 'L0'); await C('POST', `stock/lots/${q.id}/status`, { status: 'quarantine' });
    assert.equal((await C('POST', 'stock/movements', { eventId: 'o1', sku: 'P1-A', kind: 'adjust', delta: -3 })).status, 409, 'quarentena/insuficiente nao sai');
    // vencimento
    a.db.prepare("UPDATE stock_lots SET expires_on=? WHERE lot_code='L2'").run(day(-1));
    const sw = J(await C('POST', 'stock/expiry/sweep')); assert.equal(sw.units, 1); assert.equal(J(await C('POST', 'stock/expiry/sweep')).units, 0, 'idempotente'); assert.equal(J(await C('GET', 'stock/skus/P1-A')).total, 5);
    assert.ok(J(await C('GET', 'stock/movements?sku=P1-A')).items.some((m) => m.kind === 'expiry_writeoff'));
  } finally { await a.close(); }
});

test('[STK-05] fornecedores e reposicao: ponto de pedido, MOQ/multiplo, pedido de compra (envio nao real), recebimento parcial idempotente com lote', async () => {
  const { a, C } = await setup();
  try {
    assert.equal((await C('POST', 'stock/suppliers', { name: 'X', doc: '11111111111' })).status, 400, 'documento invalido');
    const sp = J(await C('POST', 'stock/suppliers', { name: 'Forn A', doc: '11144477735', leadTimeDays: 7 })); assert.equal((await C('POST', 'stock/suppliers', { name: 'Forn A' })).status, 409);
    await C('PUT', `stock/suppliers/${sp.id}/skus`, { sku: 'P1-A', costCents: 300, moq: 10, packSize: 5 });
    await C('PUT', 'stock/sku-config/P1-A', { reorderPoint: 8, reorderQty: 12, preferredSupplier: sp.id });
    let sg = J(await C('GET', 'stock/replenishment')).suggestions; assert.equal(sg.length, 1); assert.equal(sg[0].suggestedQty, 15, 'respeita multiplo 5 e MOQ 10'); assert.equal(sg[0].unitCostCents, 300);
    assert.equal((await C('POST', 'stock/purchase-orders', { supplierId: sp.id, items: [{ sku: 'P1-A', qty: 7 }] })).status, 400, 'fora do MOQ/multiplo');
    const gen = J(await C('POST', 'stock/replenishment/purchase-orders', {})); assert.equal(gen.purchaseOrders.length, 1); const po = gen.purchaseOrders[0]; assert.equal(po.totalCostCents, 4500);
    assert.equal(J(await C('GET', 'stock/replenishment')).suggestions.length, 0, 'pedido em aberto cobre a necessidade');
    assert.equal((await C('POST', `stock/purchase-orders/${po.id}/receive`, { receiptId: 'r0', items: [{ sku: 'P1-A', qty: 1 }] })).status, 409, 'envie antes');
    const sent = J(await C('POST', `stock/purchase-orders/${po.id}/send`)); assert.equal(sent.status, 'sent'); assert.match(sent.externalDelivery, /nao_enviado/);
    const r1 = await C('POST', `stock/purchase-orders/${po.id}/receive`, { receiptId: 'r1', items: [{ sku: 'P1-A', qty: 10 }] }); assert.equal(r1.json.status, 'partial'); assert.equal(J(await C('GET', 'stock/skus/P1-A')).total, 15);
    assert.equal(J(await C('POST', `stock/purchase-orders/${po.id}/receive`, { receiptId: 'r1', items: [{ sku: 'P1-A', qty: 10 }] })).replayed, true); assert.equal(J(await C('GET', 'stock/skus/P1-A')).total, 15);
    assert.equal((await C('POST', `stock/purchase-orders/${po.id}/receive`, { receiptId: 'r2', items: [{ sku: 'P1-A', qty: 9 }] })).status, 409, 'excede o pedido');
    assert.equal(J(await C('POST', `stock/purchase-orders/${po.id}/receive`, { receiptId: 'r3', items: [{ sku: 'P1-A', qty: 5 }] })).status, 'received');
    assert.equal((await C('POST', `stock/purchase-orders/${po.id}/cancel`)).status, 409);
  } finally { await a.close(); }
});

test('[STK-06] reposicao por CD: niveis min/max por local geram sugestao de transferencia do centro de distribuicao', async () => {
  const { a, C } = await setup();
  try {
    const cd = await loc(C, 'cd', 'dc'); const lj = await loc(C, 'loja', 'store');
    await C('POST', 'stock/movements', { eventId: 'cd1', sku: 'P2-A', kind: 'receipt', delta: 30, locationId: cd.id });
    await C('PUT', `stock/locations/${lj.id}/levels`, { sku: 'P2-A', min: 5, max: 12 }); assert.equal((await C('PUT', `stock/locations/${lj.id}/levels`, { sku: 'P2-A', min: 9, max: 2 })).status, 400);
    const sg = J(await C('GET', 'stock/replenishment/transfers')).suggestions; assert.equal(sg.length, 1); assert.deepEqual([sg[0].from, sg[0].to, sg[0].qty], ['cd', 'loja', 12]);
    const t = J(await C('POST', 'stock/transfers', { from: sg[0].fromLocationId, to: sg[0].toLocationId, immediate: true, items: [{ sku: 'P2-A', qty: sg[0].qty }] })); assert.equal(t.status, 'received');
    assert.equal(J(await C('GET', 'stock/replenishment/transfers')).suggestions.length, 0);
  } finally { await a.close(); }
});

test('[STK-07] WMS: posicoes, guarda com capacidade, separacao por pedido/onda, falta sinalizada, embalagem e inventario ciclico com ajuste auditado', async () => {
  const { a, C, sid, T } = await setup();
  try {
    const main = J(await C('GET', 'stock/locations')).locations.find((l) => l.isDefault);
    const b1 = J(await C('POST', 'stock/wms/bins', { locationId: main.id, code: 'a-01', pickOrder: 1, capacity: 4 })); const b2 = J(await C('POST', 'stock/wms/bins', { locationId: main.id, code: 'a-02', pickOrder: 2 }));
    await C('POST', 'stock/movements', { eventId: 'w1', sku: 'P1-A', kind: 'receipt', delta: 5, locationId: main.id });
    assert.equal((await C('POST', 'stock/wms/putaway', { binId: b1.id, sku: 'P1-A', qty: 5 })).status, 409, 'capacidade');
    assert.equal((await C('POST', 'stock/wms/putaway', { binId: b1.id, sku: 'P1-A', qty: 4 })).status, 200); assert.equal((await C('POST', 'stock/wms/putaway', { binId: b2.id, sku: 'P1-A', qty: 99 })).status, 409, 'excede o saldo');
    await C('POST', 'stock/wms/putaway', { binId: b2.id, sku: 'P1-A', qty: 4 });
    const ord = async (k, qty) => { const o = J(await C('POST', 'orders', { items: [{ sku: 'P1-A', qty }] }, T, sid, { 'Idempotency-Key': k })); await C('POST', `orders/${o.id}/payment-events`, { kind: 'approved' }, T, sid, { 'Idempotency-Key': `p${k}` }); return o; };
    const o1 = await ord('w-o1', 6); const pk = J(await C('POST', 'stock/wms/picks', { orderId: o1.id })); assert.deepEqual(pk.lines.map((l) => [l.bin, l.qty]), [['A-01', 4], ['A-02', 2]], 'rota por ordem de posicao');
    assert.equal((await C('POST', 'stock/wms/picks', { orderId: o1.id })).json.replayed, true);
    const wave = J(await C('POST', 'stock/wms/waves', { locationId: main.id, pickIds: [pk.id] })); assert.deepEqual(wave.route.map((r) => r.bin), ['A-01', 'A-02']);
    assert.equal((await C('POST', `stock/wms/picks/${pk.id}/pack`)).status, 409, 'embalar so apos separar');
    assert.equal((await C('POST', `stock/wms/picks/${pk.id}/confirm`, { lines: [{ binId: b1.id, sku: 'P1-A', qty: 9 }] })).status, 409);
    await C('POST', `stock/wms/picks/${pk.id}/confirm`, { lines: [{ binId: b1.id, sku: 'P1-A', qty: 4 }, { binId: b2.id, sku: 'P1-A', qty: 2 }] }); assert.equal(J(await C('POST', `stock/wms/picks/${pk.id}/pack`)).status, 'packed');
    const bins = J(await C('GET', 'stock/wms/bins')).items; assert.equal(bins.find((b) => b.code === 'A-02').stock[0].qty, 2);
    // inventario ciclico
    const cn = J(await C('POST', 'stock/wms/counts', { locationId: main.id, skus: ['P1-A'] })); const before = J(await C('GET', 'stock/skus/P1-A')).total;
    assert.equal((await C('POST', `stock/wms/counts/${cn.id}/apply`, { counted: [{ sku: 'P1-A', qty: before - 1 }], reason: 'x' })).status, 400, 'justificativa');
    const ap = J(await C('POST', `stock/wms/counts/${cn.id}/apply`, { counted: [{ sku: 'P1-A', qty: before - 1 }], reason: 'quebra apurada na contagem' })); assert.deepEqual(ap.adjustments, [{ sku: 'P1-A', delta: -1 }]);
    assert.equal(J(await C('POST', `stock/wms/counts/${cn.id}/apply`, { counted: [{ sku: 'P1-A', qty: 0 }], reason: 'repeticao do mesmo' })).replayed, true); assert.equal(J(await C('GET', 'stock/skus/P1-A')).total, before - 1);
  } finally { await a.close(); }
});
