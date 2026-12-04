// Q10 - demonstracoes visuais autenticadas. Tags DEM-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.js';

test('[DEM-01] demo: so Master cria; acesso por token temporario somente leitura; revogacao, expiracao e limite de visualizacoes', async () => {
  const w = await world(); const { a, M } = w;
  try {
    const mk = await a.call('POST', '/api/master/demos', { token: M, body: { name: 'Demo Visual', visualPlan: 'enterprise' } }); assert.equal(mk.status, 201); assert.equal(mk.json.realm, 'demo');
    const T = await w.org('org-d', 'own-d'); assert.equal((await a.call('POST', '/api/master/demos', { token: T, body: { name: 'x' } })).status, 403);
    const id = mk.json.id; const acc = await a.call('POST', `/api/master/demos/${id}/access`, { token: M, body: { ttlDays: 1, maxViews: 2, label: 'cliente' } }); assert.equal(acc.status, 201); const tok = acc.json.token;
    assert.equal((await a.call('POST', `/api/master/demos/${id}/access`, { token: M, body: { ttlDays: 30 } })).status, 400);
    const hdr = { authorization: `Bearer ${tok}` };
    const v = await a.call('GET', '/api/public/demo/view', { headers: hdr }); assert.equal(v.status, 200); assert.equal(v.json.readOnly, true); assert.equal(v.json.products.length, 3); assert.match(v.json.banner, /DEMONSTRACAO/);
    assert.equal((await a.call('GET', '/api/public/demo/view', { headers: { authorization: 'Bearer dmo_' + '0'.repeat(48) } })).status, 404);
    assert.equal((await a.call('GET', '/api/public/demo/view')).status, 404);
    assert.equal((await a.call('GET', '/api/public/demo/view', { headers: hdr })).status, 200);
    assert.equal((await a.call('GET', '/api/public/demo/view', { headers: hdr })).status, 404, 'limite de visualizacoes');
    const l = await a.call('GET', `/api/master/demos/${id}/access`, { token: M }); assert.equal(l.json.items[0].status, 'exhausted'); assert.ok(!JSON.stringify(l.json).includes(tok));
    const acc2 = await a.call('POST', `/api/master/demos/${id}/access`, { token: M, body: {} }); const h2 = { authorization: `Bearer ${acc2.json.token}` };
    assert.equal((await a.call('POST', `/api/master/demos/${id}/access/${acc2.json.id}/revoke`, { token: M })).status, 201); assert.equal((await a.call('GET', '/api/public/demo/view', { headers: h2 })).status, 404);
    const acc3 = await a.call('POST', `/api/master/demos/${id}/access`, { token: M, body: { ttlDays: 1 } }); a.clock.t += 2 * 86_400_000; assert.equal((await a.call('GET', '/api/public/demo/view', { headers: { authorization: `Bearer ${acc3.json.token}` } })).status, 404, 'expirado');
  } finally { await a.close(); }
});

test('[DEM-02] loja de demonstracao nao aceita pedidos/checkout e o visual pago nao e direito comercial', async () => {
  const w = await world(); const { a, M } = w;
  try {
    const mk = await a.call('POST', '/api/master/demos', { token: M, body: { name: 'Demo 2', visualPlan: 'plus' } }); const id = mk.json.id;
    const o = await a.call('POST', `/api/stores/${id}/orders`, { token: M, headers: { 'idempotency-key': 'k1' }, body: { items: [{ sku: 'DEMO-CAM-01', qty: 1 }] } }); assert.equal(o.status, 409);
    const co = await a.call('POST', `/api/stores/${id}/checkout/sessions`, { token: M, body: { items: [{ sku: 'DEMO-CAM-01', qty: 1 }] } }); assert.equal(co.status, 409);
    const st = a.db.prepare('SELECT state, demo_plan FROM store_subscriptions WHERE store_id=?').get(id); assert.equal(st.state, 'trial'); assert.equal(st.demo_plan, 'plus');
    assert.equal(a.db.prepare('SELECT COUNT(*) n FROM revenue_entries WHERE store_id=?').get(id).n, 0);
    assert.equal((await a.call('POST', '/api/master/demos', { token: M, body: { name: 'Demo 3', visualPlan: 'ouro' } })).status, 400);
  } finally { await a.close(); }
});
