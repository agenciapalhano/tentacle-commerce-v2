import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';

const J = (r) => r.json;
async function setup() {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a'); await a.mfa(T.other, 'owner-b');
  const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja sintetica', environment: 'sandbox' } })).id;
  return { a, T, sid };
}
const prod = (a, t, sid, body = {}) => a.call('POST', `/api/stores/${sid}/products`, { token: t, body: { sku: 'CAM-001', title: 'Camiseta', description: 'Algodao', seoTitle: 'Camiseta basica', category: 'Roupas', priceCents: 5990, variants: [{ sku: 'CAM-001-P', option: 'P', priceCents: 5990, stock: 5 }, { sku: 'CAM-001-M', option: 'M', priceCents: 5990, stock: 3 }], ...body } });
const order = (a, t, sid, key, items) => a.call('POST', `/api/stores/${sid}/orders`, { token: t, headers: { 'Idempotency-Key': key }, body: { items } });
const pay = (a, t, sid, oid, eventId, kind) => a.call('POST', `/api/stores/${sid}/orders/${oid}/payment-events`, { token: t, headers: { 'Idempotency-Key': eventId }, body: { kind } });
const stock = async (a, t, sid, sku) => J(await a.call('GET', `/api/stores/${sid}/products`, { token: t })).flatMap((p) => p.variants).find((v) => v.sku === sku).stock;

test('[COM-01] lojas e catalogo: papeis, isolamento, SKU unico, variantes, produto reabre completo', async () => {
  const { a, T, sid } = await setup();
  try {
    assert.equal((await a.call('POST', '/api/stores', { token: T.viewer, body: { name: 'x' } })).status, 403);
    assert.equal((await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja sintetica' } })).status, 409, 'nome unico na organizacao');
    assert.equal((await a.call('POST', '/api/stores', { token: T.member, body: { name: 'prod', environment: 'producao' } })).status, 400);
    assert.equal((await prod(a, T.viewer, sid)).status, 403);
    const p = await prod(a, T.member, sid); assert.equal(p.status, 201); assert.equal(p.json.variants.length, 2);
    assert.equal((await prod(a, T.member, sid)).status, 409, 'SKU duplicado recusado');
    assert.equal((await prod(a, T.member, sid, { sku: 'OUTRO', variants: [{ sku: 'CAM-001-P', priceCents: 1 }] })).status, 409, 'SKU de variante duplicado em outro produto');
    for (const bad of [{ sku: 'x y', title: 'a' }, { sku: 'A1', title: '', priceCents: 1 }, { sku: 'A2', title: 't', priceCents: -5, variants: undefined }, { sku: 'A3', title: 't', priceCents: 1.5, variants: undefined }, { sku: 'A4', title: 't', priceCents: 1, variants: [{ sku: 'A4', stock: -1, priceCents: 1 }] }]) assert.equal((await prod(a, T.member, sid, bad)).status, 400, JSON.stringify(bad));
    const re = J(await a.call('GET', `/api/stores/${sid}/products/${p.json.id}`, { token: T.viewer })); assert.equal(re.title, 'Camiseta'); assert.deepEqual(re.variants.map((v) => [v.sku, v.stock]), [['CAM-001-P', 5], ['CAM-001-M', 3]]);
    const up = await a.call('PUT', `/api/stores/${sid}/products/${p.json.id}`, { token: T.member, body: { title: 'Camiseta Premium', priceCents: 6990, variants: [{ sku: 'CAM-001-P', option: 'P', priceCents: 6990 }, { sku: 'CAM-001-M', option: 'M', priceCents: 6990 }] } });
    assert.equal(up.json.title, 'Camiseta Premium'); assert.deepEqual(up.json.variants.map((v) => v.stock), [5, 3], 'reedicao nao zera estoque');
    assert.equal(J(await a.call('GET', `/api/stores/${sid}/products?q=premium`, { token: T.viewer })).length, 1); assert.equal(J(await a.call('GET', `/api/stores/${sid}/products?q=nada`, { token: T.viewer })).length, 0);
    assert.equal((await a.call('GET', `/api/stores/${sid}/products`, { token: T.other })).status, 404, 'outra organizacao'); assert.deepEqual(J(await a.call('GET', '/api/stores', { token: T.other })), []);
    assert.equal(J(await a.call('GET', '/api/stores', { token: T.viewer }))[0].products, 1);
  } finally { await a.close(); }
});

test('[COM-02] importacao: resultado por linha, linha ruim nao derruba as outras, reimportar nao duplica nem zera estoque', async () => {
  const { a, T, sid } = await setup();
  try {
    const rows = [{ sku: 'IMP-1', title: 'Item 1', priceCents: 1000, stock: 4 }, { sku: 'IMP-2', title: 'Item 2', priceCents: 2000, stock: 2 }, { sku: 'ruim sku', title: 'x', priceCents: 1 }, { sku: 'IMP-3', title: '', priceCents: 1 }];
    const imp = (r = rows, t = T.member) => a.call('POST', `/api/stores/${sid}/products/import`, { token: t, body: { rows: r } });
    const r1 = await imp(); assert.equal(r1.status, 200); assert.deepEqual(r1.json.tally, { created: 2, updated: 0, unchanged: 0, error: 2 });
    assert.deepEqual(r1.json.rows.map((x) => x.result), ['created', 'created', 'error', 'error']); assert.equal(r1.json.rows[2].line, 3);
    await a.call('POST', `/api/stores/${sid}/stock`, { token: T.member, headers: { 'Idempotency-Key': 'e1' }, body: { sku: 'IMP-1', delta: 10 } });
    const r2 = await imp(); assert.deepEqual(r2.json.tally, { created: 0, updated: 0, unchanged: 2, error: 2 }, 'reimportacao identica nao muda nada');
    const r3 = await imp([{ sku: 'IMP-1', title: 'Item 1 novo titulo', priceCents: 1000, stock: 0 }]); assert.equal(r3.json.rows[0].result, 'updated');
    assert.equal(await stock(a, T.viewer, sid, 'IMP-1'), 14, 'estoque preservado (4 + 10), a coluna stock da reimportacao nao sobrescreve');
    assert.equal(J(await a.call('GET', `/api/stores/${sid}/products`, { token: T.viewer })).length, 2, 'nenhum SKU duplicado');
    assert.equal((await imp([], T.member)).status, 400); assert.equal((await imp(rows, T.viewer)).status, 403);
  } finally { await a.close(); }
});

test('[COM-03] estoque e pedidos: movimento idempotente, sem saldo negativo, pedido idempotente, preco congelado', async () => {
  const { a, T, sid } = await setup(); await prod(a, T.member, sid);
  try {
    const adj = (delta, key) => a.call('POST', `/api/stores/${sid}/stock`, { token: T.member, headers: { 'Idempotency-Key': key }, body: { sku: 'CAM-001-P', delta } });
    assert.equal((await adj(3, 'k1')).status, 201); assert.equal((await adj(3, 'k1')).status, 200, 'mesmo evento'); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 8, 'aplicado uma vez');
    assert.equal((await adj(-99, 'k2')).status, 409, 'nao fica negativo'); assert.equal((await adj(0, 'k3')).status, 400);
    const o1 = await order(a, T.member, sid, 'ord-1', [{ sku: 'CAM-001-P', qty: 2 }]); assert.equal(o1.status, 201); assert.equal(o1.json.totalCents, 11980); assert.equal(o1.json.status, 'pending');
    assert.equal((await order(a, T.member, sid, 'ord-1', [{ sku: 'CAM-001-P', qty: 2 }])).json.id, o1.json.id, 'pedido repetido devolve o mesmo');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM orders').get().c, 1);
    assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 8, 'pedido pendente nao baixa estoque');
    await a.call('PUT', `/api/stores/${sid}/products/${J(await a.call('GET', `/api/stores/${sid}/products`, { token: T.viewer }))[0].id}`, { token: T.member, body: { title: 'Camiseta', priceCents: 9990, variants: [{ sku: 'CAM-001-P', option: 'P', priceCents: 9990 }, { sku: 'CAM-001-M', option: 'M', priceCents: 9990 }] } });
    assert.equal(J(await a.call('GET', `/api/stores/${sid}/orders`, { token: T.viewer }))[0].totalCents, 11980, 'preco do pedido nao muda quando o preco do produto muda');
    assert.equal((await order(a, T.member, sid, 'ord-2', [{ sku: 'NAO-EXISTE', qty: 1 }])).status, 404); assert.equal((await order(a, T.member, sid, 'ord-3', [{ sku: 'CAM-001-P', qty: 0 }])).status, 400);
    assert.equal((await order(a, T.viewer, sid, 'ord-4', [{ sku: 'CAM-001-P', qty: 1 }])).status, 403);
    assert.equal((await a.call('POST', `/api/stores/${sid}/orders`, { token: T.member, body: { items: [{ sku: 'CAM-001-P', qty: 1 }] } })).status, 400, 'sem Idempotency-Key');
  } finally { await a.close(); }
});

test('[COM-04] pagamento sandbox: recusado nao confirma, aprovado baixa estoque UMA vez, evento repetido nao repete, sem estoque bloqueia, reembolso exige MFA e devolve estoque uma vez', async () => {
  const { a, T, sid } = await setup(); await prod(a, T.member, sid);
  try {
    const o = (await order(a, T.member, sid, 'o1', [{ sku: 'CAM-001-P', qty: 2 }])).json;
    const f = await pay(a, T.member, sid, o.id, 'ev-fail', 'failed'); assert.equal(f.json.status, 'payment_failed'); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 5, 'falha de pagamento nao baixa estoque');
    const ok = await pay(a, T.member, sid, o.id, 'ev-ok', 'approved'); assert.equal(ok.json.status, 'paid'); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 3);
    const dup = await pay(a, T.member, sid, o.id, 'ev-ok', 'approved'); assert.equal(dup.status, 200); assert.equal(dup.json.replayed, true); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 3, 'evento repetido nao baixa de novo');
    const again = await pay(a, T.member, sid, o.id, 'ev-ok-2', 'approved'); assert.match(again.json.note, /ja esta paid/); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 3, 'outro evento de aprovacao no pedido pago nao repete o efeito');
    assert.equal((await pay(a, T.member, sid, o.id, 'ev-ok', 'failed')).status, 409, 'eventId reutilizado com outros dados');
    // sem estoque
    const big = (await order(a, T.member, sid, 'o2', [{ sku: 'CAM-001-M', qty: 4 }])).json; const bl = await pay(a, T.member, sid, big.id, 'ev-big', 'approved');
    assert.equal(bl.json.status, 'blocked_stock'); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-M'), 3, 'nada foi baixado');
    // reembolso: papel + MFA
    assert.equal((await pay(a, T.member, sid, o.id, 'ev-ref', 'refunded')).status, 403, 'membro nao reembolsa');
    const fresh = await a.login('owner-a'); const nm = await pay(a, fresh, sid, o.id, 'ev-ref', 'refunded'); assert.equal(nm.status, 403); assert.equal(nm.json.error.code, 'MFA_REQUIRED');
    const rf = await pay(a, T.owner, sid, o.id, 'ev-ref', 'refunded'); assert.equal(rf.json.status, 'refunded'); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 5, 'estoque devolvido');
    assert.equal((await pay(a, T.owner, sid, o.id, 'ev-ref', 'refunded')).json.replayed, true); assert.equal(await stock(a, T.viewer, sid, 'CAM-001-P'), 5, 'devolvido uma unica vez');
    assert.equal((await pay(a, T.member, sid, o.id, 'ev-x', 'chargeback')).status, 400);
    assert.equal((await pay(a, T.other, sid, o.id, 'ev-y', 'approved')).status, 404, 'outra organizacao');
    assert.equal(J(await a.call('GET', '/api/stores', { token: T.viewer }))[0].paidCents, 0, 'pedido reembolsado sai do faturamento');
    assert.equal(a.db.prepare("SELECT provider FROM orders").get().provider, 'sandbox-simulado', 'o provedor e rotulado como simulado');
  } finally { await a.close(); }
});

test('[COM-05] tema: versoes, previa, ativar exige MFA, rollback, idempotente; rascunho de IA so entra com revisao humana', async () => {
  const { a, T, sid } = await setup(); const pid = J(await prod(a, T.member, sid)).id;
  try {
    const save = (name, types) => a.call('POST', `/api/stores/${sid}/theme`, { token: T.member, body: { name, sections: types.map((type) => ({ type })) } });
    assert.equal((await save('v-um', ['header', 'hero', 'footer'])).json.version, 1); assert.equal((await save('v-dois', ['header', 'grid'])).json.version, 2);
    assert.equal((await a.call('POST', `/api/stores/${sid}/theme`, { token: T.member, body: { name: 'x', sections: [{ type: '<script>' }] } })).status, 400);
    assert.deepEqual(J(await a.call('GET', `/api/stores/${sid}/theme/2`, { token: T.viewer })).sections.map((s) => s.type), ['header', 'grid']);
    assert.equal((await a.call('POST', `/api/stores/${sid}/theme/1/activate`, { token: T.member })).status, 403, 'membro nao publica');
    const fresh = await a.login('owner-a'); assert.equal((await a.call('POST', `/api/stores/${sid}/theme/1/activate`, { token: fresh })).json.error.code, 'MFA_REQUIRED');
    assert.equal(J(await a.call('POST', `/api/stores/${sid}/theme/1/activate`, { token: T.owner })).active, 1);
    assert.equal((await a.call('POST', `/api/stores/${sid}/theme/1/activate`, { token: T.owner })).json.replayed, true);
    assert.equal(J(await a.call('POST', `/api/stores/${sid}/theme/2/activate`, { token: T.owner })).previous, 1);
    const rb = J(await a.call('POST', `/api/stores/${sid}/theme/rollback`, { token: T.owner })); assert.equal(rb.active, 1); assert.equal(rb.rolledBackFrom, 2);
    assert.equal((await a.call('POST', `/api/stores/${sid}/theme/rollback`, { token: T.owner })).status, 409, 'so ha um nivel de rollback');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM products').get().c, 1, 'tema nao duplica catalogo');
    // IA: rascunho nao altera o produto ate a revisao
    const d = await a.call('POST', `/api/stores/${sid}/products/${pid}/ai-draft`, { token: T.member, body: { title: 'Camiseta Algodao Egipcio', description: 'Texto sugerido', seoTitle: 'Camiseta algodao' } });
    assert.equal(d.json.title, 'Camiseta'); assert.equal(d.json.aiDraft.review, 'pendente'); assert.equal(d.json.aiDraft.source, 'ia');
    assert.equal(J(await a.call('POST', `/api/stores/${sid}/products/${pid}/ai-draft/review`, { token: T.member, body: { decision: 'reject' } })).aiDraft, null);
    await a.call('POST', `/api/stores/${sid}/products/${pid}/ai-draft`, { token: T.member, body: { title: 'Titulo aprovado', description: 'd' } });
    const ap = J(await a.call('POST', `/api/stores/${sid}/products/${pid}/ai-draft/review`, { token: T.member, body: { decision: 'approve' } })); assert.equal(ap.title, 'Titulo aprovado'); assert.equal(ap.aiDraft, null);
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='commerce.ai_draft.approve'").get());
  } finally { await a.close(); }
});
