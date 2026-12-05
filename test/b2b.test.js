// Q45 B2B e Atacado - contas CPF/CNPJ, minimos, tabelas/grupos, orcamento e negociacao, catalogos exclusivos, representantes, aprovacao hierarquica, credito/contratos, portal. Tags B2B-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { xsetup, CNPJ, CPF } from './xworld.js';

const idem = (k) => ({ 'idempotency-key': k });
test('[ATA-01] progressao por plano: Free CPF/CNPJ; Essential atacado; Plus tabelas/orcamento; Business exclusivos/representantes/aprovacao; Corporate portal/credito/contratos; Enterprise ERP', async () => {
  const w = await xsetup('free', 11); const { C, T, mk } = w;
  assert.equal((await C('POST', 'b2b/accounts', { name: 'Pessoa', docKind: 'cpf', doc: '11111111111' })).status, 400, 'CPF invalido'); const ok = await C('POST', 'b2b/accounts', { name: 'Empresa A', docKind: 'cnpj', doc: CNPJ, email: 'a@empresa.test' }); assert.equal(ok.status, 201); assert.match(ok.json.doc, /\*\*\*/, 'documento mascarado'); assert.equal(ok.json.status, 'pending');
  assert.equal((await C('PUT', 'b2b/settings', { minOrderCents: 5000 })).status, 403, 'Free sem atacado'); assert.equal((await C('POST', 'b2b/price-lists', { name: 'L' })).status, 403);
  const ess = await mk('E', 'essential'); assert.equal((await C('PUT', 'b2b/settings', { minOrderCents: 5000, wholesaleMinQty: 2 }, T, ess)).status, 200); assert.equal((await C('POST', 'b2b/quotes', { accountId: 'x', items: [] }, T, ess)).status, 403);
  const plus = await mk('P', 'plus'); assert.equal((await C('POST', 'b2b/price-lists', { name: 'Atacado' }, T, plus)).status, 201); assert.equal((await C('POST', 'b2b/reps', { name: 'R', email: 'r@x.test' }, T, plus)).status, 403, 'representantes so Business');
  const biz = await mk('B', 'business'); assert.equal((await C('POST', 'b2b/reps', { name: 'R', email: 'r@x.test', commissionBps: 300 }, T, biz)).status, 201); assert.equal((await C('POST', 'b2b/contracts', {}, T, biz)).status, 403, 'contratos so Corporate');
  const corp = await mk('C', 'corporate'); const ent = await mk('N', 'enterprise'); assert.equal((await C('GET', 'b2b/contracts', undefined, T, corp)).status, 200); assert.equal((await C('GET', 'b2b/erp/export', undefined, T, corp)).status, 403); assert.equal((await C('GET', 'b2b/erp/export', undefined, T, ent)).status, 200);
});
test('[ATA-02] tabelas por grupo com degraus, minimos, catalogo exclusivo e pedido idempotente', async () => {
  const w = await xsetup('business', 12); const { C, J } = w;
  const acc = J(await C('POST', 'b2b/accounts', { name: 'Loja Parceira', docKind: 'cnpj', doc: CNPJ })); assert.equal((await C('POST', `b2b/accounts/${acc.id}/status`, { status: 'approved' })).status, 201);
  const list = J(await C('POST', 'b2b/price-lists', { name: 'Gold' })); await C('PUT', `b2b/price-lists/${list.id}/items`, { items: [{ sku: 'P1-A', minQty: 1, priceCents: 900 }, { sku: 'P1-A', minQty: 10, priceCents: 700 }] });
  const g = J(await C('POST', 'b2b/groups', { name: 'Gold', priceListId: list.id })); assert.equal((await C('PUT', `b2b/accounts/${acc.id}`, { groupId: g.id })).status, 200);
  await C('PUT', 'b2b/settings', { minOrderCents: 3000, wholesaleMinQty: 2 });
  assert.equal((await C('POST', 'b2b/orders', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 1 }] }, undefined, undefined, idem('k0'))).status, 409, 'abaixo do minimo por item');
  assert.equal((await C('POST', 'b2b/orders', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 2 }] }, undefined, undefined, idem('k1'))).status, 409, 'abaixo do pedido minimo (1800 < 3000)');
  const r = await C('POST', 'b2b/orders', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 5 }] }, undefined, undefined, idem('k2')); assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.order.totalCents, 4500, 'tabela 900 x 5');
  const rep = await C('POST', 'b2b/orders', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 5 }] }, undefined, undefined, idem('k2')); assert.equal(rep.json.replayed, true); assert.equal(rep.json.order.id, r.json.order.id);
  const q = J(await C('POST', 'b2b/quotes', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 10 }] })); assert.equal(q.totalCents, 7000, 'degrau 700 a partir de 10');
  await C('POST', 'b2b/catalogs', { name: 'Exclusivo Gold', groupIds: [g.id], skus: ['P1-A'] }); assert.equal((await C('POST', 'b2b/orders', { accountId: acc.id, items: [{ sku: 'P2-A', qty: 9 }] }, undefined, undefined, idem('k3'))).status, 409, 'fora do catalogo exclusivo');
  assert.equal(w.a.db.prepare("SELECT channel FROM order_meta WHERE order_id=?").get(r.json.order.id).channel, 'b2b'); assert.equal(w.a.db.prepare("SELECT COUNT(*) n FROM customer_orders WHERE order_id=?").get(r.json.order.id).n, 0, 'sem e-mail nao vincula cliente');
});
test('[ATA-03] orcamento: envio, negociacao, aceite e conversao em pedido; expirado e bloqueado; representante calcula comissao', async () => {
  const w = await xsetup('business', 13); const { C, J, a } = w; const rep = J(await C('POST', 'b2b/reps', { name: 'Rep', email: 'rep@x.test', commissionBps: 500 }));
  const acc = J(await C('POST', 'b2b/accounts', { name: 'Cliente B', docKind: 'cnpj', doc: CNPJ, email: 'b@cliente.test', repId: rep.id })); await C('POST', `b2b/accounts/${acc.id}/status`, { status: 'approved' });
  const q = J(await C('POST', 'b2b/quotes', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 4 }] })); assert.equal((await C('POST', `b2b/quotes/${q.id}/counter`, { items: [] })).status, 409, 'rascunho nao negocia');
  await C('POST', `b2b/quotes/${q.id}/send`, {}); const n1 = J(await C('POST', `b2b/quotes/${q.id}/counter`, { by: 'buyer', note: 'pedimos desconto', items: [{ sku: 'P1-A', unitCents: 800 }] })); assert.equal(n1.status, 'negotiating'); assert.equal(n1.totalCents, 3200); assert.equal(n1.history.length, 3);
  assert.equal((await C('POST', `b2b/quotes/${q.id}/order`, {})).status, 409, 'so aceito vira pedido'); await C('POST', `b2b/quotes/${q.id}/accept`, {}); const o = await C('POST', `b2b/quotes/${q.id}/order`, {}); assert.equal(o.status, 201, JSON.stringify(o.json)); assert.equal(o.json.order.totalCents, 3200); assert.equal(o.json.quote.status, 'ordered');
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM customer_orders WHERE order_id=?').get(o.json.order.id).n, 1, 'cliente unificado'); a.db.prepare("UPDATE orders SET status='paid' WHERE id=?").run(o.json.order.id);
  const reps = J(await C('GET', 'b2b/reps')); assert.equal(reps.items[0].commissionCents, 160, '5% de 3200');
  const q2 = J(await C('POST', 'b2b/quotes', { accountId: acc.id, items: [{ sku: 'P1-A', qty: 2 }] })); a.db.prepare("UPDATE b2b_quotes SET valid_until='2000-01-01' WHERE id=?").run(q2.id); assert.equal((await C('POST', `b2b/quotes/${q2.id}/send`, {})).status, 409); assert.equal(J(await C('GET', 'b2b/quotes')).items.find((x) => x.id === q2.id).status, 'expired');
});
test('[ATA-04] hierarquia e aprovacao, credito interno por contrato e portal corporativo por token', async () => {
  const w = await xsetup('corporate', 14); const { C, J, a } = w;
  const mother = J(await C('POST', 'b2b/accounts', { name: 'Matriz', docKind: 'cnpj', doc: CNPJ, role: 'admin', creditLimitCents: 10000 })); const kid = J(await C('POST', 'b2b/accounts', { name: 'Filial Compradora', docKind: 'cnpj', doc: '45723174000110', parentId: mother.id, role: 'buyer', approvalThresholdCents: 2000 }));
  assert.equal((await C('PUT', `b2b/accounts/${mother.id}`, { parentId: kid.id })).status, 409, 'hierarquia circular'); for (const x of [mother, kid]) await C('POST', `b2b/accounts/${x.id}/status`, { status: 'approved' });
  const o1 = await C('POST', 'b2b/orders', { accountId: kid.id, items: [{ sku: 'P1-A', qty: 1 }] }, undefined, undefined, idem('s1')); assert.equal(o1.status, 201, 'abaixo do limite de aprovacao');
  const o2 = await C('POST', 'b2b/orders', { accountId: kid.id, items: [{ sku: 'P1-A', qty: 5 }] }, undefined, undefined, idem('s2')); assert.equal(o2.status, 202); assert.equal(o2.json.approvalRequired, true);
  const tk = J(await C('POST', `b2b/accounts/${mother.id}/portal-token`, {})).token; assert.match(tk, /^tb_/); const PH = { authorization: `Bearer ${tk}` };
  assert.equal((await w.a.call('GET', '/api/b2b/portal/me', { headers: { authorization: 'Bearer tb_x.invalido' } })).status, 401); const me = await a.call('GET', '/api/b2b/portal/me', { headers: PH }); assert.equal(me.status, 200); assert.equal(me.json.role, 'admin');
  const pend = await a.call('GET', '/api/b2b/portal/approvals', { headers: PH }); assert.equal(pend.json.items.length, 1); const dec = await a.call('POST', `/api/b2b/portal/approvals/${o2.json.approvalId}/approve`, { headers: PH, body: {} }); assert.equal(dec.status, 200, JSON.stringify(dec.json)); assert.equal(dec.json.status, 'approved');
  assert.equal((await a.call('POST', `/api/b2b/portal/approvals/${o2.json.approvalId}/approve`, { headers: PH, body: {} })).status, 409, 'ja decidida');
  const pl = J(await C('POST', 'b2b/price-lists', { name: 'Contrato' })); await C('PUT', `b2b/price-lists/${pl.id}/items`, { items: [{ sku: 'P1-A', minQty: 1, priceCents: 500 }] });
  await C('POST', 'b2b/contracts', { accountId: mother.id, number: 'CT-1', priceListId: pl.id, paymentDays: 30, startsOn: '2020-01-01', endsOn: '2099-12-31' });
  const f1 = await a.call('POST', '/api/b2b/portal/orders', { headers: { ...PH, 'idempotency-key': 'm1' }, body: { items: [{ sku: 'P1-A', qty: 15 }] } }); assert.equal(f1.status, 201, JSON.stringify(f1.json)); assert.equal(f1.json.order.totalCents, 7500, 'preco do contrato'); assert.equal(f1.json.creditCents, 7500);
  const f2 = await a.call('POST', '/api/b2b/portal/orders', { headers: { ...PH, 'idempotency-key': 'm2' }, body: { items: [{ sku: 'P1-A', qty: 6 }] } }); assert.equal(f2.status, 409, 'credito interno excedido (7500+3000>10000)');
  const tk2 = J(await C('POST', `b2b/accounts/${mother.id}/portal-token`, {})).token; assert.equal((await a.call('GET', '/api/b2b/portal/me', { headers: PH })).status, 401, 'token reemitido revoga o anterior'); assert.equal((await a.call('GET', '/api/b2b/portal/me', { headers: { authorization: `Bearer ${tk2}` } })).status, 200);
  assert.equal((await C('GET', `b2b/accounts`, undefined, w.U)).status, 404, 'isolamento');
});
