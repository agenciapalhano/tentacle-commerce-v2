import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';

test('[LNK-01] link de carrinho com varios itens: valida SKUs, resolve publicamente sem dados pessoais, conta acessos e pode ser revogado', async () => {
  const { a, call, P, org } = await seed();
  try {
    await P('LA'); await P('LB'); await P('DRAFT', { status: 'draft' });
    assert.equal((await call('POST', 'checkout/cart-links', { items: [{ sku: 'NOPE', qty: 1 }] })).status, 400); assert.equal((await call('POST', 'checkout/cart-links', { items: [{ sku: 'DRAFT-A', qty: 1 }] })).status, 400, 'produto inativo');
    assert.equal((await call('POST', 'checkout/cart-links', { items: [{ sku: 'LA-A', qty: 0 }] })).status, 400); assert.equal((await call('POST', 'checkout/cart-links', { items: [{ sku: 'LA-A', qty: 1 }, { sku: 'LA-A', qty: 1 }] })).status, 400, 'sku repetido'); assert.equal((await call('POST', 'checkout/cart-links', { items: [] })).status, 400);
    const l = J(await call('POST', 'checkout/cart-links', { items: [{ sku: 'LA-A', qty: 2 }, { sku: 'LB-A', qty: 1 }], coupon: 'PROMO' })); assert.match(l.url, /^\/api\/public\/shop\/loja-p\/cart\//);
    const pub = await a.call('GET', l.url); assert.equal(pub.status, 200, pub.text); assert.equal(pub.json.items.length, 2); assert.equal(pub.json.subtotalCents, 15000); assert.equal(pub.json.allAvailable, true); assert.ok(!JSON.stringify(pub.json).includes('createdBy'));
    assert.equal((await call('GET', 'checkout/cart-links')).json[0].hits, 1);
    assert.equal((await a.call('GET', '/api/public/shop/loja-p/cart/inexistente')).status, 404);
    const T2 = await org('org-q', 'owner-q'); const o2 = await a.call('GET', `/api/stores/${l.id}/checkout/cart-links`, { token: T2 }); assert.ok([403, 404].includes(o2.status));
    assert.equal((await call('POST', `checkout/cart-links/${l.id}/revoke`, {})).status, 201); assert.equal((await a.call('GET', l.url)).status, 404, 'revogado');
  } finally { await a.close(); }
});

test('[ORD-05] correcao de e-mail do pedido: motivo obrigatorio, auditada, recusa e-mail de outro cliente, mantem acesso digital coerente', async () => {
  const { a, call, P, buy } = await seed();
  try {
    await P('EM'); const v = await buy([{ sku: 'EM-A', qty: 1 }], { customer: { email: 'errado@x.com', name: 'Cli' } }); const oid = (await call('GET', `checkout/sessions/${v.s.id}`)).json.orderId; assert.ok(oid);
    assert.equal((await call('POST', 'order-email-corrections', { orderId: oid, email: 'certo@x.com' })).status, 400, 'motivo obrigatorio'); assert.equal((await call('POST', 'order-email-corrections', { orderId: oid, email: 'invalido', reason: 'digitacao errada' })).status, 400);
    await buy([{ sku: 'EM-A', qty: 1 }], { customer: { email: 'outro@x.com', name: 'Outro' } });
    assert.equal((await call('POST', 'order-email-corrections', { orderId: oid, email: 'outro@x.com', reason: 'digitacao errada' })).status, 409, 'pertence a outro cliente');
    assert.equal((await call('POST', 'order-email-corrections', { orderId: 'ord_x', email: 'certo@x.com', reason: 'digitacao errada' })).status, 404);
    const ok = await call('POST', 'order-email-corrections', { orderId: oid, email: 'certo@x.com', reason: 'cliente digitou errado' }); assert.equal(ok.status, 201, ok.text);
    assert.equal((await call('POST', 'order-email-corrections', { orderId: oid, email: 'certo@x.com', reason: 'repetido' })).status, 409, 'ja e o atual');
    const emails = a.db.prepare('SELECT email FROM customers WHERE store_id=(SELECT store_id FROM orders WHERE id=?)').all(oid).map((r) => r.email); assert.ok(emails.includes('certo@x.com')); assert.ok(!emails.includes('errado@x.com'), 'cadastro corrigido, sem duplicar o e-mail antigo');
    assert.equal(JSON.parse(a.db.prepare('SELECT customer FROM checkout_sessions WHERE order_id=?').get(oid).customer).email, 'certo@x.com');
    assert.equal(a.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='order.email_correction'").get().n, 1, 'auditado');
  } finally { await a.close(); }
});

test('[SIT-02] verificacao Google: token validado, exibido na vitrine legada e no tema; recusa valor invalido', async () => {
  const { a, call } = await seed();
  try {
    const tok = 'abcDEF123_-abcDEF123_-xyz'; assert.equal((await call('PUT', 'site/preferences', { preferences: { googleSiteVerification: '<script>x' } })).status, 400);
    assert.equal((await call('PUT', 'site/preferences', { preferences: { googleSiteVerification: tok } })).status, 200);
    const home = await a.call('GET', '/api/public/shop/loja-p'); assert.equal(home.status, 200); assert.ok(home.text.includes(`<meta name="google-site-verification" content="${tok}">`));
    assert.equal((await call('PUT', 'site/preferences', { preferences: { seoImageUrl: 'http://x.com/a.png' } })).status, 400, 'somente https'); assert.equal((await call('PUT', 'site/preferences', { preferences: { seoImageUrl: 'https://cdn.exemplo.com/og.png' } })).status, 200);
    assert.ok((await a.call('GET', '/api/public/shop/loja-p')).text.includes('<meta property="og:image" content="https://cdn.exemplo.com/og.png">'));
    assert.equal((await call('PUT', 'site/preferences', { preferences: { googleSiteVerification: '', seoImageUrl: '' } })).status, 200); assert.ok(!(await a.call('GET', '/api/public/shop/loja-p')).text.includes('google-site-verification'));
  } finally { await a.close(); }
});

test('[USG-01] consumo dos limites do plano com alertas 70/85/95/100, idempotentes, isolados por loja; armazenamento declarado como nao medido', async () => {
  const { a, call, P, org } = await seed('free');
  try {
    const r0 = J(await call('GET', 'usage')); assert.equal(r0.plan, 'free'); assert.deepEqual(r0.notMeasured, ['storageMb']); assert.equal(r0.items.find((i) => i.resource === 'products').limit, 100); assert.equal(r0.items.find((i) => i.resource === 'products').level, null);
    for (let i = 0; i < 72; i++) await P(`U${i}`); // 72 de 100 = 72%
    const r1 = J(await call('GET', 'usage')); const p1 = r1.items.find((i) => i.resource === 'products'); assert.equal(p1.percent, 72); assert.equal(p1.level, 70);
    const c1 = J(await call('POST', 'usage/check', {})); assert.ok(c1.created >= 1); assert.equal(J(await call('POST', 'usage/check', {})).created, 0, 'idempotente');
    const al = J(await call('GET', 'alerts')); assert.ok(al.some((x) => x.kind === 'plan.limit.70' && /products/.test(x.ref)));
    assert.equal(J(await call('GET', 'usage')).items.find((i) => i.resource === 'externalGateways').level, null, 'limite 0 sem uso nao alerta');
    const T2 = await org('org-z', 'owner-z'); const sid2 = J(await a.call('POST', '/api/stores', { token: T2, body: { name: 'Loja Z', environment: 'sandbox', plan: 'free' } })).id; assert.equal(J(await a.call('GET', `/api/stores/${sid2}/usage`, { token: T2 })).items.find((i) => i.resource === 'products').used, 0, 'isolamento');
  } finally { await a.close(); }
});
