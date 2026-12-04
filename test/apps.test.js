import { seedPlan } from './seed-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';

const J = (r) => r.json;
async function setup({ plan = 'business', master = false } = {}) {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja apps', environment: 'sandbox' } })).id; if (master) a.db.prepare('UPDATE stores SET master=1 WHERE id=?').run(sid); else if (plan !== 'free') seedPlan(a.db, sid, plan);
  const mk = (sku, price, stock) => ({ sku, title: sku, priceCents: price, status: 'active', variants: [{ sku: `${sku}-V`, option: '', priceCents: price, stock }] });
  for (const p of [mk('A', 10000, 20), mk('B', 5000, 20), mk('C', 2000, 20), mk('OFR', 3000, 20), mk('ZERO', 1000, 0)]) assert.equal((await a.call('POST', `/api/stores/${sid}/products`, { token: T.member, body: p })).status, 201);
  const api = (m, path, body, t = T.member, headers) => a.call(m, `/api/stores/${sid}/${path}`, { token: t, body, headers });
  const inst = (id, config) => api('POST', `apps/${id}`, { config });
  const quote = async (items, qb = {}) => { const s = J(await api('POST', 'checkout/sessions', { items, customer: qb.customer ?? {} })); const q = await api('POST', `checkout/sessions/${s.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture', ...qb.body }); return { s, q }; };
  const pay = async (items, customer, key) => { const { s, q } = await quote(items, { customer }); const c = await api('POST', `checkout/sessions/${s.id}/confirm`, { quoteId: q.json.quoteId, method: 'card', token: 'tok_ok' }, T.member, { 'Idempotency-Key': key }); assert.equal(c.json.status, 'captured'); return J(await api('GET', `checkout/sessions/${s.id}`)).orderId; };
  return { a, T, sid, api, inst, quote, pay };
}

test('[APP-01] catalogo tem os 15 apps com manifesto, escopos e versao; sem fonte Q37 o app e negado ao lojista e liberado ao Master', async () => {
  const f = await setup({ plan: 'free' }); const m = await setup({ master: true });
  try {
    const cat = J(await f.api('GET', 'apps')).catalog; assert.equal(cat.length, 15);
    assert.ok(cat.every((x) => x.scopes.length && x.latestVersion && x.slot)); assert.equal(new Set(cat.map((x) => x.id)).size, 15);
    assert.equal(cat.find((x) => x.id === 'compre-junto').available, false); assert.equal(cat.find((x) => x.id === 'compre-junto').unavailableReason, 'PENDING_OWNER_DECISION');
    const r = await f.inst('banners', { banners: [{ text: 'Ola' }] }); assert.equal(r.status, 403); assert.equal(r.json.error.code, 'PLAN_LIMIT');
    assert.equal((await m.inst('banners', { banners: [{ text: 'Ola' }] })).status, 201, 'Master instala');
    assert.equal(J(await m.api('GET', 'apps')).catalog.every((x) => x.available), true);
  } finally { await f.a.close(); await m.a.close(); }
});

test('[APP-02] planos: Essential recuperacao de carrinho; Plus avaliacoes e order bump; Business fidelidade/cashback/upsell/downsell (cumulativo)', async () => {
  const E = await setup({ plan: 'essential' }); const P = await setup({ plan: 'plus' }); const B = await setup({ plan: 'business' });
  try {
    const caps = { 'carrinho-recuperacao': { delayMinutes: 30 }, avaliacoes: {}, 'order-bump': { bumps: [{ id: 'b1', sku: 'C-V', label: 'x' }] }, cashback: { bps: 100 }, upsell: { sku: 'OFR-V', label: 'x' }, downsell: { sku: 'OFR-V', label: 'x' } };
    const exp = { E: ['carrinho-recuperacao'], P: ['carrinho-recuperacao', 'avaliacoes', 'order-bump'], B: Object.keys(caps) };
    for (const [k, c] of [['E', E], ['P', P], ['B', B]]) for (const [id, cfg] of Object.entries(caps)) assert.equal((await c.inst(id, cfg)).status, exp[k].includes(id) ? 201 : 403, `${k}:${id}`);
  } finally { await Promise.all([E, P, B].map((c) => c.a.close())); }
});

test('[APP-03] ciclo de vida: instalar, config validada, desativar, reativar, atualizar (migra), rollback, remover, revogar (MFA); logs; isolamento', async () => {
  const { a, T, sid, api, inst } = await setup({ master: true });
  try {
    assert.equal((await inst('desconto-progressivo', {})).status, 400, 'config obrigatoria');
    assert.equal((await inst('desconto-progressivo', { tiers: [{ minCents: 100, discountBps: 99999 }] })).status, 400);
    assert.equal((await inst('desconto-progressivo', { tiers: [{ minCents: 100, discountBps: 500 }], extra: 1 })).status, 400, 'campo desconhecido');
    assert.equal((await api('POST', 'apps/nao-existe', { config: {} })).status, 404);
    const viewer = await a.call('POST', `/api/stores/${sid}/apps/banners`, { token: T.viewer, body: { config: { banners: [{ text: 'x' }] } } }); assert.equal(viewer.status, 403);
    assert.equal((await a.call('GET', `/api/stores/${sid}/apps`, { token: T.other })).status, 404);
    // versao 1.0.0 e 1.1.0 existem no manifesto: instala na ultima; para provar migracao, forca instalacao antiga via SQL e atualiza
    const r = await inst('desconto-progressivo', { tiers: [{ minCents: 10000, discountBps: 1000 }] }); assert.equal(r.status, 201); assert.equal(r.json.version, '1.1.0'); assert.equal(r.json.config.stackWithCoupon, false);
    assert.equal((await inst('desconto-progressivo', { tiers: [{ minCents: 1, discountBps: 1 }] })).status, 409, 'ja instalado');
    a.db.prepare("UPDATE app_installs SET version='1.0.0', config=? WHERE app_id='desconto-progressivo'").run(JSON.stringify({ tiers: [{ minCents: 10000, discountBps: 1000 }] }));
    const up = J(await api('POST', 'apps/desconto-progressivo/upgrade')); assert.equal(up.version, '1.1.0'); assert.equal(up.config.stackWithCoupon, false); assert.equal(up.previousVersion, '1.0.0');
    assert.equal((await api('POST', 'apps/desconto-progressivo/upgrade')).status, 409, 'ja na ultima');
    assert.equal(J(await api('POST', 'apps/desconto-progressivo/rollback')).version, '1.0.0'); assert.equal((await api('POST', 'apps/desconto-progressivo/rollback')).status, 409);
    assert.equal(J(await api('POST', 'apps/desconto-progressivo/disable')).status, 'disabled'); assert.equal(J(await api('POST', 'apps/desconto-progressivo/enable')).status, 'enabled');
    assert.equal(J(await api('PUT', 'apps/desconto-progressivo/config', { config: { tiers: [{ minCents: 5000, discountBps: 200 }] } })).config.tiers[0].minCents, 5000);
    assert.equal((await api('POST', 'apps/desconto-progressivo/revoke', {}, T.member)).status, 403, 'revogar: so dono');
    assert.equal((await a.call('POST', `/api/stores/${sid}/apps/desconto-progressivo/revoke`, { token: await a.login('owner-a') })).status, 403, 'sem MFA recente');
    const rv = J(await api('POST', 'apps/desconto-progressivo/revoke', {}, T.owner)); assert.equal(rv.status, 'revoked'); assert.deepEqual(rv.scopes, []);
    assert.equal((await inst('desconto-progressivo', { tiers: [{ minCents: 1, discountBps: 1 }] })).status, 409, 'revogado nao reinstala direto');
    assert.equal((await api('POST', 'apps/desconto-progressivo/enable')).status, 409);
    assert.equal(J(await api('DELETE', 'apps/desconto-progressivo')).removed, true);
    assert.equal((await inst('desconto-progressivo', { tiers: [{ minCents: 1, discountBps: 1 }] })).status, 201, 'reinstala apos remover');
    const ev = J(await api('GET', 'apps/logs/desconto-progressivo')).items.map((x) => x.event); for (const e of ['install', 'upgrade', 'rollback', 'disable', 'enable', 'configure', 'revoke', 'uninstall']) assert.ok(ev.includes(e), e);
  } finally { await a.close(); }
});

test('[APP-04] regras de carrinho no backend: desconto progressivo, compre junto, compre e ganhe, frete gratis; revogado/desativado nao executa', async () => {
  const { a, T, sid, api, inst, quote } = await setup({ master: true });
  try {
    await inst('desconto-progressivo', { tiers: [{ minCents: 10000, discountBps: 500 }, { minCents: 30000, discountBps: 1000 }] });
    let { q } = await quote([{ sku: 'A-V', qty: 1 }]); assert.equal(q.json.appDiscounts[0].cents, 500); assert.equal(q.json.discountCents, 500);
    ({ q } = await quote([{ sku: 'C-V', qty: 1 }])); assert.equal(q.json.appDiscounts.length, 0); assert.equal(q.json.messages[0].missingCents, 8000);
    ({ q } = await quote([{ sku: 'A-V', qty: 3 }])); assert.equal(q.json.discountCents, 3000);
    await inst('compre-junto', { bundles: [{ skus: ['A-V', 'B-V'], discountBps: 1000 }] });
    ({ q } = await quote([{ sku: 'A-V', qty: 1 }, { sku: 'B-V', qty: 1 }])); assert.equal(q.json.appDiscounts.find((d) => d.app === 'compre-junto').cents, 1500);
    assert.equal(q.json.totalCents, q.json.subtotalCents - q.json.discountCents + q.json.shippingCents);
    await inst('compre-e-ganhe', { sku: 'C-V', buy: 2, get: 1 });
    ({ q } = await quote([{ sku: 'C-V', qty: 3 }])); assert.equal(q.json.appDiscounts.find((d) => d.app === 'compre-e-ganhe').cents, 2000, 'leve 3 pague 2');
    await inst('frete-gratis-progressivo', { thresholdCents: 20000 });
    ({ q } = await quote([{ sku: 'A-V', qty: 2 }])); assert.equal(q.json.shippingCents, 0); ({ q } = await quote([{ sku: 'C-V', qty: 1 }])); assert.ok(q.json.shippingCents > 0);
    await a.call('POST', `/api/stores/${sid}/coupons-none`, { token: T.member }); // rota inexistente nao quebra nada
    await api('POST', 'apps/frete-gratis-progressivo/disable'); ({ q } = await quote([{ sku: 'A-V', qty: 2 }])); assert.ok(q.json.shippingCents > 0, 'desativado nao executa');
    await api('POST', 'apps/desconto-progressivo/revoke', {}, T.owner); ({ q } = await quote([{ sku: 'A-V', qty: 3 }])); assert.equal(q.json.appDiscounts.some((d) => d.app === 'desconto-progressivo'), false, 'revogado nao executa');
  } finally { await a.close(); }
});

test('[APP-05] desconto progressivo exclusivo nao empilha com cupom; desconto total nunca passa do subtotal', async () => {
  const { a, api, inst, quote } = await setup({ master: true });
  try {
    await inst('desconto-progressivo', { tiers: [{ minCents: 1000, discountBps: 5000 }] });
    await api('POST', 'checkout/coupons', { code: 'CUPOM', kind: 'percent', value: 1000 });
    const { q } = await quote([{ sku: 'A-V', qty: 1 }], { body: { coupon: 'CUPOM' } }); assert.equal(q.json.discountCents, 1000, 'so o cupom'); assert.equal(q.json.appDiscounts.length, 0);
    await inst('compre-e-ganhe', { sku: 'C-V', buy: 1, get: 5 });
    const big = (await quote([{ sku: 'C-V', qty: 6 }], { body: { coupon: 'CUPOM' } })).q.json; assert.ok(big.discountCents <= big.subtotalCents); assert.ok(big.totalCents >= big.shippingCents);
  } finally { await a.close(); }
});

test('[APP-06] cashback e pontos: creditados so com pedido pago, estornados proporcionalmente no reembolso, nunca negativos', async () => {
  const { a, T, sid, api, inst, pay } = await setup({ master: true });
  try {
    await inst('cashback', { bps: 500 }); await inst('fidelidade', { pointsPerReal: 2, centsPerPoint: 5 });
    const oid = await pay([{ sku: 'A-V', qty: 1 }], { email: 'Cliente@Exemplo.Test' }, 'p1');
    const w = J(await api('GET', 'wallet/cliente%40exemplo.test')); const total = J(await api('GET', `checkout/ledger/${oid}`)).totalCents;
    assert.equal(w.cashbackCents, Math.floor((total * 500) / 10000)); assert.equal(w.points, Math.floor(total / 100) * 2);
    assert.equal((await api('POST', `checkout/refunds/${oid}`, { amountCents: Math.floor(total / 2) }, T.owner, { 'Idempotency-Key': 'r1' })).status, 200);
    const w2 = J(await api('GET', 'wallet/cliente@exemplo.test')); assert.ok(w2.cashbackCents < w.cashbackCents && w2.cashbackCents >= 0); assert.ok(w2.points >= 0 && w2.points < w.points);
    assert.equal((await api('POST', `checkout/refunds/${oid}`, { amountCents: total - Math.floor(total / 2) }, T.owner, { 'Idempotency-Key': 'r2' })).status, 200);
    assert.deepEqual(J(await api('GET', 'wallet/cliente@exemplo.test')), { customer: 'cliente@exemplo.test', cashbackCents: 0, points: 0 }, 'reembolso total zera recompensas');
    const sem = await pay([{ sku: 'B-V', qty: 1 }], {}, 'p2'); assert.ok(sem); assert.equal(a.db.prepare("SELECT COUNT(*) c FROM rewards_ledger WHERE order_id=?").get(sem).c, 0, 'sem e-mail nao credita');
  } finally { await a.close(); }
});

test('[APP-07] avaliacoes: so compra verificada, uma por item, moderacao antes de publicar, texto sem HTML', async () => {
  const { a, T, sid, api, inst, pay } = await setup({ plan: 'plus' });
  try {
    await inst('avaliacoes', {});
    const oid = await pay([{ sku: 'A-V', qty: 1 }], {}, 'v1');
    const rv = (b) => api('POST', 'reviews', b);
    assert.equal((await rv({ orderId: 'ord_x', sku: 'A-V', rating: 5, body: 'otimo' })).status, 400, 'sem compra');
    assert.equal((await rv({ orderId: oid, sku: 'B-V', rating: 5, body: 'otimo' })).status, 400, 'item nao comprado');
    assert.equal((await rv({ orderId: oid, sku: 'A-V', rating: 9, body: 'otimo' })).status, 400); assert.equal((await rv({ orderId: oid, sku: 'A-V', rating: 5, body: '<script>x</script>' })).status, 400);
    const ok = await rv({ orderId: oid, sku: 'A-V', rating: 4, body: 'Chegou bem', author: 'Ana' }); assert.equal(ok.status, 201); assert.equal(ok.json.status, 'pending');
    assert.equal((await rv({ orderId: oid, sku: 'A-V', rating: 4, body: 'de novo' })).status, 409);
    assert.equal(J(await api('GET', 'reviews?sku=A-V')).count, 0, 'pendente nao aparece');
    assert.equal((await api('POST', `reviews/${ok.json.id}/moderate`, { decision: 'approved' }, T.viewer)).status, 403);
    await api('POST', `reviews/${ok.json.id}/moderate`, { decision: 'approved' }); const pub = J(await api('GET', 'reviews?sku=A-V')); assert.equal(pub.count, 1); assert.equal(pub.average, 4);
  } finally { await a.close(); }
});

test('[APP-08] avise-me e recuperacao de carrinho: exigem consentimento; mensagens ficam na fila (nao enviadas); uma vez por carrinho', async () => {
  const { a, T, sid, api, inst } = await setup({ master: true });
  try {
    await inst('avise-me', {}); await inst('carrinho-recuperacao', { delayMinutes: 30 });
    assert.equal((await api('POST', 'restock', { sku: 'ZERO-V', email: 'a@b.test' })).status, 400, 'sem consentimento');
    assert.equal((await api('POST', 'restock', { sku: 'A-V', email: 'a@b.test', consent: true })).status, 409, 'em estoque');
    assert.equal((await api('POST', 'restock', { sku: 'ZERO-V', email: 'a@b.test', consent: true })).status, 201);
    await api('POST', 'stock', { sku: 'ZERO-V', delta: 5 }, T.member, { 'Idempotency-Key': 'rep1' });
    const ob = J(await api('GET', 'outbox')).items; assert.equal(ob.length, 1); assert.equal(ob[0].status, 'queued'); assert.equal(ob[0].kind, 'restock');
    await api('POST', 'checkout/sessions', { items: [{ sku: 'A-V', qty: 1 }], customer: { email: 'c@d.test', consent: true } }); await api('POST', 'checkout/sessions', { items: [{ sku: 'A-V', qty: 1 }], customer: { email: 'e@f.test' } });
    assert.deepEqual({ ...J(await api('POST', 'recovery/run')), delivery: 0 }, { queued: 0, skippedNoConsent: 0, delivery: 0 }, 'antes do atraso nada');
    a.clock.t += 31 * 60_000; const T2 = await a.login('member-a'); const r = J(await a.call('POST', `/api/stores/${sid}/recovery/run`, { token: T2 })); assert.equal(r.queued, 1); assert.equal(r.skippedNoConsent, 1); assert.match(r.delivery, /nao enviado/);
    assert.equal(J(await a.call('POST', `/api/stores/${sid}/recovery/run`, { token: T2 })).queued, 0, 'uma vez por carrinho');
  } finally { await a.close(); }
});

test('[APP-09] upsell/downsell pos-compra: consentimento explicito, downsell so apos recusar upsell, resposta unica; aceite vira sessao com desconto', async () => {
  const { a, api, inst, pay } = await setup({ plan: 'business' });
  try {
    await inst('upsell', { sku: 'OFR-V', label: 'Leve tambem', discountBps: 1000 }); await inst('downsell', { sku: 'C-V', label: 'Versao menor', discountBps: 0 });
    const oid = await pay([{ sku: 'A-V', qty: 1 }], {}, 'o1');
    const off = (kind, decision, consent) => api('POST', `offers/${oid}`, { kind, decision, consent });
    assert.equal((await off('downsell', 'accepted', true)).status, 409, 'downsell exige upsell recusado');
    assert.equal((await off('upsell', 'accepted')).status, 400, 'sem consentimento nao aceita');
    await off('upsell', 'declined'); assert.equal((await off('upsell', 'accepted', true)).status, 409, 'resposta unica');
    const d = J(await off('downsell', 'accepted', true)); assert.ok(d.sessionId);
    const oid2 = await pay([{ sku: 'B-V', qty: 1 }], {}, 'o2');
    const acc = J(await api('POST', `offers/${oid2}`, { kind: 'upsell', decision: 'accepted', consent: true })); assert.equal(acc.offer.discountBps, 1000);
    const q = J(await api('POST', `checkout/sessions/${acc.sessionId}/quote`, { cep: '01310100', shippingId: 'pickup-fixture' })); assert.equal(q.lines[0].unitCents, 2700); assert.equal(q.totalCents, 2700);
    const c = J(await api('POST', `checkout/sessions/${acc.sessionId}/confirm`, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, undefined, { 'Idempotency-Key': 'o3' })); assert.equal(c.status, 'captured');
  } finally { await a.close(); }
});

test('[APP-10] order bump via app: opt-in explicito, desconto, sugestoes/banners/cross-sell somente leitura sem item ja no carrinho', async () => {
  const { a, api, inst, quote } = await setup({ master: true });
  try {
    await inst('order-bump', { bumps: [{ id: 'b1', sku: 'C-V', label: 'Brinde', discountBps: 5000 }] });
    await inst('cross-sell', { items: [{ sku: 'B-V', label: 'Combina' }, { sku: 'A-V', label: 'Ja no carrinho' }] }); await inst('sugestoes', { items: [{ sku: 'C-V', label: 'Veja tambem' }] });
    await inst('banners', { banners: [{ text: 'Frete gratis acima de R$ 200', href: '/promo' }] });
    assert.equal((await inst('banners2', {})).status, 404); assert.equal((await api('PUT', 'apps/banners/config', { config: { banners: [{ text: 'x', href: 'javascript:alert(1)' }] } })).status, 400);
    const { q } = await quote([{ sku: 'A-V', qty: 1 }]); assert.equal(q.json.lines.length, 1, 'bump nunca entra sozinho'); assert.deepEqual(q.json.suggestions.map((x) => x.sku).sort(), ['B-V', 'C-V']);
    const { q: q2 } = await quote([{ sku: 'A-V', qty: 1 }], { body: { bumps: ['b1'] } }); assert.equal(q2.json.lines[1].unitCents, 1000);
  } finally { await a.close(); }
});
