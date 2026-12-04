// Prontidao de conectores de terceiros (dry-run real com dados da loja; chamada real bloqueada). Tags CON-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';
import { providers } from '../src/mod/connready.js';

test('[CON-01] todos os provedores do catalogo tem contrato; dry-run com dados reais; credencial ausente ou nao autorizada => 423; sem vazamento', async () => {
  const w = await world(); const { a, M, org, store, prod } = w; const T = await org('org-c', 'own-c'); const sid = await store(T, 'Loja C', 'pro'); await prod(T, sid, 'P1');
  try {
    assert.equal(providers().length, 98); assert.ok(providers().every((p) => p.slots.length && p.id));
    const C = (m, p, b, t = T) => a.call(m, `/api/stores/${sid}/${p}`, { token: t, body: b });
    const rd = J(await C('GET', 'integrations/readiness')); assert.equal(rd.items.length, 98); assert.ok(rd.items.every((x) => x.state === 'implementado' && x.liveCall.includes('423')));
    const mp = providers().find((p) => p.category === 'pagamentos'); const mk = providers().find((p) => p.category === 'marketplaces'); const ship = providers().find((p) => p.category === 'logistica');
    const ex = await C('POST', `integrations/${mk.id}/dry-run`, { capability: 'products.export' }); assert.equal(ex.status, 200); assert.equal(ex.json.request.body.count, 1); assert.equal(ex.json.request.body.items[0].id, 'P1-A'); assert.equal(ex.json.networkCall, false);
    assert.equal((await C('POST', `integrations/${mp.id}/dry-run`, { capability: 'payment.charge', orderId: 'nao-existe' })).status, 422);
    assert.equal((await C('POST', `integrations/${mp.id}/dry-run`, { capability: 'inexistente' })).status, 400);
    const sq = await C('POST', `integrations/${ship.id}/dry-run`, { capability: 'shipping.quote', destinationZip: '01310-100', items: [{ sku: 'P1-A', qty: 2 }] }); assert.equal(sq.status, 200); assert.equal(sq.json.request.body.destinationZip, '01310100');
    assert.equal((await C('POST', `integrations/${ship.id}/dry-run`, { capability: 'shipping.quote', destinationZip: '123', items: [{ sku: 'P1-A', qty: 1 }] })).status, 422);
    const live = await C('POST', `integrations/${mp.id}/live`, {}); assert.equal(live.status, 423); assert.equal(live.json.error.detail.reason, 'blocked_no_credentials');
    // com todas as credenciais presentes continua bloqueado ate autorizacao do proprietario; estado = configurado (nunca operacional)
    for (const sl of mp.slots) a.db.prepare("INSERT INTO credentials(org_id,name,version,iv,tag,ct,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)").run(a.db.prepare('SELECT org_id FROM stores WHERE id=?').get(sid).org_id, `conn.${mp.id}.${sl}`, 1, 'x', 'x', 'x', 'u', new Date().toISOString());
    const d = J(await C('GET', `integrations/${mp.id}`)); assert.equal(d.state, 'configurado'); const l2 = await C('POST', `integrations/${mp.id}/live`, {}); assert.equal(l2.status, 423); assert.equal(l2.json.error.detail.reason, 'blocked_pending_owner_authorization');
    assert.equal((await a.call('GET', `/api/stores/${sid}/integrations/readiness`, { token: M })).status, 404, 'isolamento entre organizacoes');
    assert.equal(J(await a.call('GET', '/api/master/integrations/readiness', { token: M })).total, 98);
    assert.ok(!JSON.stringify(d).includes('"ct"'));
    assert.equal(a.db.prepare('SELECT COUNT(*) n FROM integration_runs WHERE store_id=?').get(sid).n, 4);
  } finally { await a.close(); }
});
