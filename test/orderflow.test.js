import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';

const J = (r) => r.json;
async function setup() {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a'); await a.mfa(T.other, 'owner-b');
  const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja OF', environment: 'sandbox' } })).id;
  await a.call('POST', `/api/stores/${sid}/products`, { token: T.member, body: { sku: 'P1', title: 'Item', priceCents: 1000, variants: [{ sku: 'P1-A', option: 'A', priceCents: 1000, stock: 10 }] } });
  const mk = async (key, qty = 2) => J(await a.call('POST', `/api/stores/${sid}/orders`, { token: T.member, headers: { 'Idempotency-Key': key }, body: { items: [{ sku: 'P1-A', qty }] } })).id;
  const pay = (oid, ev, kind) => a.call('POST', `/api/stores/${sid}/orders/${oid}/payment-events`, { token: T.member, headers: { 'Idempotency-Key': ev }, body: { kind } });
  const st = (oid, to, note, t = T.member) => a.call('POST', `/api/stores/${sid}/orders/${oid}/state`, { token: t, body: { to, note } });
  const get = async (oid, t = T.viewer) => J(await a.call('GET', `/api/stores/${sid}/orders/${oid}`, { token: t }));
  const stock = async () => J(await a.call('GET', `/api/stores/${sid}/products`, { token: T.viewer })).flatMap((p) => p.variants)[0].stock;
  return { a, T, sid, mk, pay, st, get, stock };
}

test('[ORD-01] 10 estados: pagamento vem do gateway, operacao e manual com observacao, analise nao e selecionavel', async () => {
  const { a, T, sid, mk, pay, st, get } = await setup();
  try {
    assert.equal(J(await a.call('GET', `/api/stores/${sid}/orders/states`, { token: T.viewer })).length, 10);
    const o = await mk('k1'); assert.equal((await get(o)).state, 'awaiting_payment');
    assert.equal((await st(o, 'picking', 'x')).status, 409, 'nao pula aprovacao');
    assert.equal((await st(o, 'payment_review', 'x')).status, 409, 'analise nao e selecionavel manualmente');
    await pay(o, 'e1', 'approved'); assert.equal((await get(o)).state, 'approved');
    assert.equal((await st(o, 'picking', '')).status, 400, 'observacao obrigatoria');
    assert.equal((await st(o, 'picking', 'separando', T.viewer)).status, 403);
    assert.equal((await st(o, 'picking', 'separando')).status, 200);
    assert.equal((await st(o, 'shipped', 'manual')).status, 409, 'transporte so por rastreio');
    assert.equal((await st(o, 'invoiced', 'nf emitida')).status, 200);
    assert.equal((await st(o, 'delivered', 'entregue')).status, 200);
    const d = await get(o); assert.equal(d.state, 'delivered'); assert.deepEqual(d.timeline.map((t) => t.to), ['picking', 'invoiced', 'delivered']);
    assert.equal((await a.call('GET', `/api/stores/${sid}/orders/${o}`, { token: T.other })).status, 404, 'outra organizacao');
    const o2 = await mk('k2'); await pay(o2, 'e2', 'failed'); assert.equal((await get(o2)).state, 'declined');
  } finally { await a.close(); }
});

test('[ORD-02] cancelar/reembolsar: exige MFA, repoe estoque UMA vez, notifica uma vez (fila), marcar reembolso nao estorna dinheiro', async () => {
  const { a, T, sid, mk, pay, st, get, stock } = await setup();
  try {
    const o = await mk('k1', 3); await pay(o, 'e1', 'approved'); assert.equal(await stock(), 7);
    assert.equal((await st(o, 'cancelled', 'cliente desistiu', T.member)).status, 403, 'acao critica exige MFA/papel');
    const r = await st(o, 'cancelled', 'cliente desistiu', T.owner); assert.equal(r.status, 200); assert.equal(await stock(), 10);
    assert.equal((await st(o, 'cancelled', 'repetido', T.owner)).json.replayed, true); assert.equal(await stock(), 10, 'idempotente');
    assert.equal(J(await a.call('POST', `/api/stores/${sid}/orders/${o}/payment-events`, { token: T.owner, headers: { 'Idempotency-Key': 'e9' }, body: { kind: 'refunded' } })).note.startsWith('ignorado'), true, 'evento do gateway depois nao repoe de novo'); assert.equal(await stock(), 10);
    const n = a.db.prepare("SELECT COUNT(*) c FROM notify_outbox WHERE id=?").get(`ord:${o}:cancelled`).c; assert.equal(n, 1);
    const o2 = await mk('k2', 1); await pay(o2, 'e2', 'approved');
    const rf = await st(o2, 'refunded', 'reembolso fora do painel', T.owner); assert.equal(rf.status, 200);
    assert.match((await get(o2)).timeline.at(-1).note, /nenhum estorno financeiro/); assert.equal(await stock(), 10);
    const o3 = await mk('k3'); assert.equal((await st(o3, 'refunded', 'x', T.owner)).status, 409, 'so pedido pago');
  } finally { await a.close(); }
});

test('[ORD-03] rastreio: promove a transporte no 1o codigo, troca preserva historico, valida formato, estado e organizacao', async () => {
  const { a, T, sid, mk, pay, get } = await setup();
  try {
    const trk = (oid, body, t = T.member) => a.call('POST', `/api/stores/${sid}/orders/${oid}/tracking`, { token: t, body });
    const o = await mk('k1'); assert.equal((await trk(o, { code: 'AB123456789BR' })).status, 409, 'pedido nao pago');
    await pay(o, 'e1', 'approved');
    assert.equal((await trk(o, { code: 'x' })).status, 400); assert.equal((await trk(o, { code: 'AB123456789BR', url: 'javascript:alert(1)' })).status, 400);
    assert.equal((await trk(o, { code: 'AB123456789BR', url: 'https://rastreio.exemplo/AB123456789BR', carrier: 'Correios' })).status, 200);
    assert.equal((await get(o)).state, 'shipped');
    assert.equal((await trk(o, { code: 'AB123456789BR' })).json.replayed, true);
    await trk(o, { code: 'ZZ999999999BR' }); const d = await get(o); assert.deepEqual(d.tracking.map((t) => t.code), ['ZZ999999999BR', 'AB123456789BR']);
    assert.equal(a.db.prepare("SELECT COUNT(*) c FROM notify_outbox WHERE kind='order_tracking'").get().c, 2);
    assert.equal((await trk(o, { code: 'ZZ111111111BR' }, T.other)).status, 404);
  } finally { await a.close(); }
});

test('[ORD-04] analise do PSP, notas e busca/filtros no servidor (estado, texto, periodo, paginacao, contagens)', async () => {
  const { a, T, sid, mk, pay, st } = await setup();
  try {
    const o1 = await mk('k1'); const o2 = await mk('k2'); const o3 = await mk('k3'); await pay(o1, 'e1', 'approved');
    const rev = await a.call('POST', `/api/stores/${sid}/orders/${o2}/review`, { token: T.member, body: { reason: 'antifraude' } }); assert.equal(rev.json.state, 'payment_review');
    await pay(o2, 'e2', 'approved'); assert.equal(J(await a.call('GET', `/api/stores/${sid}/orders/${o2}`, { token: T.viewer })).state, 'approved', 'aprovacao do gateway sobrepoe analise (sem estado obsoleto)');
    await st(o1, 'picking', 'ok');
    assert.equal((await a.call('POST', `/api/stores/${sid}/orders/${o3}/notes`, { token: T.member, body: { note: 'cliente ligou' } })).status, 201);
    const q = (s) => a.call('GET', `/api/stores/${sid}/orders?${s}`, { token: T.viewer }).then(J);
    assert.equal((await q('state=picking')).total, 1); assert.equal((await q('state=approved')).items[0].id, o2);
    assert.equal((await q(`q=${o3.slice(-6)}`)).total, 1); assert.equal((await q('q=P1-A')).total, 3);
    assert.deepEqual((await q('limit=1&offset=1')).items.length, 1); assert.deepEqual((await q('state=awaiting_payment')).counts, { picking: 1, approved: 1, awaiting_payment: 1 });
    assert.equal((await a.call('GET', `/api/stores/${sid}/orders?state=xx`, { token: T.viewer })).status, 400);
    assert.equal((await q('from=2999-01-01')).total, 0);
    assert.equal((await a.call('GET', `/api/stores/${sid}/orders?state=picking`, { token: T.other })).status, 404);
  } finally { await a.close(); }
});
