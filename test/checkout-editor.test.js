import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';

test('[CHK-02] editor de checkout: modelo digital sem entrega, botao, aviso, entrega, pagamento (ordem/recusa), pos-pagamento; preco nunca vem do layout; versoes draft->approved->active', async () => {
  const { a, call } = await seed();
  try {
    const full = { model: 'digital', fields: ['email', 'name', 'payment'], button: { label: 'Comprar agora', color: '#112233' }, announcement: 'Entrega imediata por e-mail', paymentSection: { methodsOrder: ['pix', 'card'], declineMessage: 'Cartão recusado. Tente Pix.', showInstallments: false, pixNote: '5% off no Pix' }, postPayment: { thankYou: 'Obrigado!', nextSteps: 'Veja seu e-mail.' }, slots: { footer: 'Loja P' } };
    const r = await call('POST', 'checkout/layouts', { layout: full }); assert.equal(r.status, 201, r.text); assert.equal(r.json.layout.button.label, 'Comprar agora'); assert.deepEqual(r.json.layout.paymentSection.methodsOrder, ['pix', 'card']); assert.equal(r.json.layout.shippingSection.showEstimate, true);
    const bad = async (l, rx) => { const x = await call('POST', 'checkout/layouts', { layout: l }); assert.equal(x.status, 400, JSON.stringify(l)); };
    await bad({ model: 'onestep', fields: ['email', 'name', 'payment'] }, /REQUIRED_FIELD_REMOVED/); // fisico nao omite entrega
    await bad({ model: 'digital', fields: ['email', 'name', 'payment'], shippingSection: { title: 'x' } });
    await bad({ model: 'digital', fields: ['email', 'name'] }, /REQUIRED_FIELD_REMOVED payment/);
    await bad({ button: { label: '<b>x</b>' } }); await bad({ button: { color: 'red' } }); await bad({ button: { price: 1 } }, /FORBIDDEN/); await bad({ announcement: 'x'.repeat(121) });
    await bad({ paymentSection: { methodsOrder: ['pix', 'pix'] } }); await bad({ paymentSection: { methodsOrder: ['bitcoin'] } }); await bad({ paymentSection: { declineMessage: '<script>' } }); await bad({ paymentSection: { totalCents: 1 } }, /FORBIDDEN/); await bad({ postPayment: { foo: 'x' } });
    const m = J(await call('GET', 'checkout/layouts')); assert.ok(m.models.includes('digital') && m.models.includes('multistep')); assert.ok(m.payMethods.includes('boleto')); assert.equal(m.versions[0].data.model, 'digital');
    assert.equal((await call('POST', `checkout/layouts/${r.json.version}/activate`, {})).status, 409, 'so aprovada vai ao ar');
    assert.equal((await call('POST', `checkout/layouts/${r.json.version}/approve`, {})).status < 300, true); const act = await call('POST', `checkout/layouts/${r.json.version}/activate`, {}); assert.equal(act.status < 300, true, act.text);
    const pv = await call('GET', `checkout/layouts/${r.json.version}/preview?state=error`); assert.equal(pv.status, 200); const html = JSON.stringify(pv.json); assert.match(html, /Cartão recusado|Cart\\u00e3o recusado/); assert.match(html, /Comprar agora/); assert.doesNotMatch(html, /data-section=\\"shipping/);
  } finally { await a.close(); }
});
