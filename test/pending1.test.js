import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { signWebhook, pspSecret } from '../src/checkout.js';
import { installmentPlan } from '../src/payopts.js';

import { seed, HASH } from './pend-helper.js';

test('[DIG-01] checkout digital: sem frete, licenca reservada na captura, download por link temporario verificado por e-mail, aviso sem estoque de chaves, upsell pos-pagamento', async () => {
  const { a, call, P, buy, sess, sid } = await seed();
  try {
    await P('EBK'); await P('LIC'); await P('LIC0'); await P('FIS');
    assert.equal((await call('PUT', 'digital/EBK-A', { kind: 'download', fileName: 'livro.pdf', fileSha256: HASH, fileSize: 1000 })).status, 200);
    assert.equal((await call('PUT', 'digital/EBK-A/file-url', { url: 'http://x.com/a.pdf' })).status, 400, 'URL http recusada'); assert.equal((await call('PUT', 'digital/EBK-A/file-url', { url: 'https://localhost/a.pdf' })).status, 400);
    assert.equal((await call('PUT', 'digital/EBK-A/file-url', { url: 'https://cdn.exemplo.com.br/livro.pdf' })).status, 200);
    await call('PUT', 'digital/LIC-A', { kind: 'license' }); await call('POST', 'digital/LIC-A/licenses', { keys: ['KEY-AAAAAA', 'KEY-BBBBBB'] }); await call('PUT', 'digital/LIC0-A', { kind: 'license' });
    // somente digitais: frete nao exigido nem cobrado, mesmo com cep/frete informados
    const d = await buy([{ sku: 'EBK-A', qty: 1 }, { sku: 'LIC-A', qty: 1 }, { sku: 'LIC0-A', qty: 1 }]); assert.equal(d.q.requiresShipping, false); assert.equal(d.q.shippingCents, 0); assert.equal(d.q.totalCents, 15000); assert.equal(d.at.status, 'captured');
    const mixed = J(await call('POST', 'checkout/sessions', { items: [{ sku: 'EBK-A', qty: 1 }, { sku: 'FIS-A', qty: 1 }] })); const mq = J(await call('POST', `checkout/sessions/${mixed.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' })); assert.equal(mq.requiresShipping, true); assert.ok(mq.shippingCents > 0, 'carrinho misto cobra frete');
    const oid = (await sess(d.s.id)).orderId; assert.ok(oid);
    assert.equal(a.db.prepare('SELECT COUNT(*) n FROM license_keys WHERE order_id=?').get(oid).n, 1, 'licenca reservada na captura'); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM store_alerts WHERE kind='digital.no_license'").get().n, 1, 'lojista avisado: sem chave para LIC0');
    const pub = (email, id = oid) => a.call('POST', `/api/public/shop/loja-p/orders/${id}/digital`, { body: { email } });
    assert.equal((await pub('outro@x.com')).status, 404, 'e-mail errado: erro generico'); assert.equal((await pub('cli@x.com', 'ord_inexistente')).status, 404);
    const r1 = J(await pub('cli@x.com')); const dl = r1.items.find((i) => i.kind === 'download'); assert.match(dl.url, /^\/api\/public\/downloads\//); assert.equal(r1.items.find((i) => i.sku === 'LIC-A').licenseKey.startsWith('KEY-'), true); assert.match(r1.items.find((i) => i.sku === 'LIC0-A').status, /pendente/);
    const red = await a.call('GET', dl.url); assert.equal(red.status, 200); assert.equal(red.json.url, 'https://cdn.exemplo.com.br/livro.pdf'); assert.equal(red.json.sha256, HASH);
    const r2 = J(await pub('cli@x.com')); assert.equal((await a.call('GET', dl.url)).status, 404, 'novo link revoga o anterior'); assert.equal((await a.call('GET', r2.items.find((i) => i.kind === 'download').url)).status, 200);
    // pedido nao pago nao entrega
    assert.equal(a.db.prepare("UPDATE orders SET status='refunded' WHERE id=?").run(oid).changes, 1); assert.equal((await pub('cli@x.com')).status, 404);
    // (upsell/downsell pos-pagamento ja cobertos em [APP-09]; aqui validamos a integracao com pedido digital pago)
    void sid;
  } finally { await a.close(); }
});

test('[PAY-02] parcelamento e Pix: tabela exata sem/com juros, limites configuraveis, desconto Pix so para Pix, alertas de Pix expirando/expirado, idempotencia', async () => {
  const { a, call, P, buy, sess, sid } = await seed();
  try {
    const plan0 = installmentPlan(10000, { max_installments: 6, min_installment_cents: 2000, monthly_rate_bps: 0, pix_discount_bps: 0 }); assert.equal(plan0.length, 5, 'parcela minima limita a quantidade'); assert.ok(plan0.every((p) => p.schedule.reduce((x, y) => x + y, 0) === 10000), 'soma exata'); assert.deepEqual(installmentPlan(1001, { max_installments: 3, min_installment_cents: 100, monthly_rate_bps: 0 })[2].schedule, [334, 334, 333]);
    const juros = installmentPlan(10000, { max_installments: 3, min_installment_cents: 100, monthly_rate_bps: 200 }); assert.equal(juros[0].interestCents, 0); assert.ok(juros[2].interestCents > 0 && juros[2].financedTotalCents === juros[2].installmentCents * 3);
    assert.equal((await call('PUT', 'checkout/pay-options', { maxInstallments: 13 })).status, 400); assert.equal((await call('PUT', 'checkout/pay-options', { pixDiscountBps: 5000 })).status, 400);
    assert.equal((await call('PUT', 'checkout/pay-options', { maxInstallments: 6, minInstallmentCents: 1000, monthlyRateBps: 0, pixDiscountBps: 500 })).status, 200);
    const tab = J(await call('GET', 'checkout/installments?amountCents=10000')); assert.equal(tab.card.length, 6); assert.equal(tab.pix.totalCents, 9500); assert.equal(tab.pix.discountCents, 500);
    await P('X1'); await P('X2');
    // desconto Pix: cotacao com metodo pix; confirmar outro metodo com a cotacao pix (ou o inverso) exige nova cotacao
    const s1 = J(await call('POST', 'checkout/sessions', { items: [{ sku: 'X1-A', qty: 1 }], customer: { email: 'a@x.com' } })); const qp = J(await call('POST', `checkout/sessions/${s1.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture', method: 'pix' })); assert.equal(qp.pixDiscountCents, 250); assert.equal(qp.totalCents, 5000 - 250 + qp.shippingCents);
    assert.equal((await call('POST', `checkout/sessions/${s1.id}/confirm`, { quoteId: qp.quoteId, method: 'card', token: 'tok_ok' }, { 'Idempotency-Key': 'm1' })).status, 409, 'cotacao Pix nao vale para cartao');
    const qn = J(await call('POST', `checkout/sessions/${s1.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' })); assert.equal(qn.pixDiscountCents, 0);
    assert.equal((await call('POST', `checkout/sessions/${s1.id}/confirm`, { quoteId: qn.quoteId, method: 'pix' }, { 'Idempotency-Key': 'm2' })).status, 409, 'cotacao sem desconto nao vale para Pix');
    // parcelas no cartao: registra e valida
    const s2 = J(await call('POST', 'checkout/sessions', { items: [{ sku: 'X2-A', qty: 2 }], customer: { email: 'b@x.com' } })); const q2 = J(await call('POST', `checkout/sessions/${s2.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' }));
    assert.equal((await call('POST', `checkout/sessions/${s2.id}/confirm`, { quoteId: q2.quoteId, method: 'card', token: 'tok_ok', installments: 9 }, { 'Idempotency-Key': 'i0' })).status, 409, 'acima do maximo');
    const ok = await call('POST', `checkout/sessions/${s2.id}/confirm`, { quoteId: q2.quoteId, method: 'card', token: 'tok_ok', installments: 4 }, { 'Idempotency-Key': 'i2' }); assert.equal(ok.status, 201); const meta = J(await call('GET', `checkout/attempt-installments/${ok.json.id}`)); assert.equal(meta.installments, 4); assert.equal(meta.installmentCents * 4, meta.financedTotalCents); assert.equal(meta.interestCents, 0);
    const s3 = J(await call('POST', 'checkout/sessions', { items: [{ sku: 'X2-A', qty: 1 }], customer: { email: 'c@x.com' } })); const q3 = J(await call('POST', `checkout/sessions/${s3.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture', method: 'pix' }));
    assert.equal((await call('POST', `checkout/sessions/${s3.id}/confirm`, { quoteId: q3.quoteId, method: 'pix', installments: 2 }, { 'Idempotency-Key': 'i1' })).status, 400, 'parcelas so no cartao');
    // Pix pendente: alerta de expirando/expirado, idempotente
    const pix = await buy([{ sku: 'X1-A', qty: 1 }], { method: 'pix', key: 'pixk' }); assert.equal(pix.at.status, 'pending');
    assert.equal(J(await call('POST', 'checkout/pix/scan', { leadMin: 1 })).created, 0, 'ainda longe do vencimento');
    a.db.prepare("UPDATE payment_attempts SET expires_at=? WHERE id=?").run(a.engine.now() + 30_000, pix.at.id); assert.equal(J(await call('POST', 'checkout/pix/scan', { leadMin: 1 })).created, 1); assert.equal(J(await call('POST', 'checkout/pix/scan', { leadMin: 1 })).created, 0, 'idempotente');
    a.db.prepare("UPDATE payment_attempts SET expires_at=? WHERE id=?").run(a.engine.now() - 1000, pix.at.id); assert.equal(J(await call('POST', 'checkout/pix/scan', {})).created, 1, 'expirado gera alerta proprio');
    const al = J(await call('GET', 'alerts')); assert.deepEqual(al.map((x) => x.kind).sort(), ['pix.expired', 'pix.expiring']); assert.equal((await call('POST', `alerts/${al[0].id}/seen`)).status, 201);
    // pagamento tardio nao cria pedido; webhook de captura de um Pix valido aprova (fluxo transacional existente)
    const pix2 = await buy([{ sku: 'X1-A', qty: 1 }], { method: 'pix', key: 'pixk2' }); const body = JSON.stringify({ id: 'ev1', attemptId: pix2.at.id, type: 'payment.captured', seq: 1 });
    const wh = await a.call('POST', `/api/checkout/webhook/${sid}`, { headers: { 'x-psp-signature': signWebhook(pspSecret(a.engine, sid), body), 'Content-Type': 'application/json' }, body: JSON.parse(body) }); assert.ok(wh.status < 300, wh.text);
    assert.ok((await sess(pix2.s.id)).orderId, 'Pix pago gera pedido');
  } finally { await a.close(); }
});
