import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';

test('[NUV-035] manifesto de capacidades do importador e relatorio de perdas: campos descartados, secoes ignoradas, limitacoes permanentes; nada lido de terceiros', async () => {
  const { a, call } = await seed();
  try {
    const m = J(await call('GET', 'migration/manifest')); assert.equal(m.format, 'tentacle-migration/1'); assert.ok(m.carried.products.includes('seo') && m.carried.variants.includes('stock')); assert.ok(m.notCarried.some((x) => /Senhas/.test(x.item)) && m.notCarried.some((x) => /Consentimento/.test(x.item))); assert.match(m.disclaimer, /Não afirma/);
    const pkg = { format: 'tentacle-migration/1', platform: 'Origem X', giftCards: [{ code: 'x' }], products: [{ sku: 'A', title: 'A', priceCents: 100, status: 'active', metafields: { a: 1 }, weightClass: 'x', variants: [{ sku: 'A-1', priceCents: 100, barcode: '123' }], images: [{ url: 'https://x.io/a.png', alt: 'a', width: 10 }], seo: { title: 't', robots: 'x' } }, { sku: 'B', title: 'B', priceCents: 50, metafields: {} }], customers: [{ email: 'c@x.com', name: 'C', loyaltyPoints: 10 }], orders: [{ id: '1', email: 'c@x.com', totalCents: 100, shippingMethod: 'x' }] };
    const r = await call('POST', 'migration/loss-report', { package: pkg }); assert.equal(r.status, 200, r.text); const L = r.json.losses;
    const find = (e, f) => L.find((x) => x.entity === e && x.field === f);
    assert.equal(find('products', 'metafields').count, 2); assert.deepEqual(find('products', 'metafields').examples, ['A', 'B']); assert.ok(find('products', 'weightClass')); assert.ok(find('variants', 'barcode')); assert.ok(find('images', 'width')); assert.ok(find('seo', 'robots')); assert.ok(find('customers', 'loyaltyPoints')); assert.ok(find('orders', 'shippingMethod'));
    assert.equal(find('pacote', 'giftCards').severity, 'error'); assert.equal(L[0].severity, 'error', 'erros primeiro'); assert.ok(find('products', 'status')); assert.ok(find('customers', 'consentimento')); assert.ok(find('orders', 'efeitos')); assert.equal(find('images', 'arquivo').count, 1);
    assert.equal(r.json.platform, 'Origem X'); assert.ok(r.json.counts.error >= 1 && r.json.notCarried.length >= 8);
    assert.equal(J(await call('POST', 'migration/loss-report', { package: { ...pkg, products: [{ sku: 'A', title: 'A', priceCents: 1, status: 'active' }] }, preserveStatus: true })).losses.some((x) => x.field === 'status'), false);
    assert.equal((await call('POST', 'migration/loss-report', { package: { format: 'outro' } })).status, 400);
    const clean = J(await call('POST', 'migration/loss-report', { package: { format: 'tentacle-migration/1' } })); assert.match(clean.summary, /nenhuma perda/); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM products').get().n, 0, 'relatorio nao grava nada');
  } finally { await a.close(); }
});
