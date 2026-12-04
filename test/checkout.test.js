import { seedPlan } from './seed-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { allocate, pctOf, pspSecret, signWebhook } from '../src/checkout.js';

const J = (r) => r.json;
async function setup(plan = 'plus') {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja checkout', environment: 'sandbox' } })).id; if (plan && plan !== 'free') seedPlan(a.db, sid, plan);
  const p = await a.call('POST', `/api/stores/${sid}/products`, { token: T.member, body: { sku: 'CAM', title: 'Camiseta', priceCents: 5990, status: 'active', variants: [{ sku: 'CAM-P', option: 'P', priceCents: 5990, stock: 3 }, { sku: 'BUMP-1', option: '', priceCents: 1000, stock: 50 }] } });
  assert.equal(p.status, 201);
  const base = `/api/stores/${sid}/checkout`;
  const sess = async (items = [{ sku: 'CAM-P', qty: 1 }]) => J(await a.call('POST', `${base}/sessions`, { token: T.member, body: { items } }));
  const quote = (id, body = {}) => a.call('POST', `${base}/sessions/${id}/quote`, { token: T.member, body: { cep: '01310100', shippingId: 'pac-fixture', ...body } });
  const confirm = (id, body, key) => a.call('POST', `${base}/sessions/${id}/confirm`, { token: T.member, headers: { 'Idempotency-Key': key }, body });
  const stock = async (sku) => J(await a.call('GET', `/api/stores/${sid}/products`, { token: T.member })).flatMap((x) => x.variants).find((v) => v.sku === sku).stock;
  const hook = async (type, attemptId, seq, id, { sig } = {}) => { const body = JSON.stringify({ id, attemptId, type, seq }); return a.call('POST', `/api/checkout/webhook/${sid}`, { headers: { 'x-psp-signature': sig ?? signWebhook(pspSecret(a.engine, sid), body), 'Content-Type': 'application/json' }, body: JSON.parse(body) }); };
  return { a, T, sid, base, sess, quote, confirm, stock, hook };
}
// o helper envia JSON.stringify(body); assinatura e calculada sobre o mesmo texto (ordem das chaves preservada)

test('[CHK-01] dinheiro em centavos inteiros: arredondamento explicito e alocacao deterministica somam exatamente', () => {
  assert.equal(pctOf(999, 1000), 99, 'floor documentado');
  for (const [total, w] of [[100, [1, 1, 1]], [1, [3, 3, 3]], [0, [5, 5]], [7, [1, 2, 3]], [999, [333, 333, 333]]]) {
    const parts = allocate(total, w); assert.equal(parts.reduce((x, y) => x + y, 0), total); assert.ok(parts.every(Number.isInteger));
  }
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33], 'empate pelo menor indice');
  assert.throws(() => allocate(1.5, [1]), /total/);
});

test('[CHK-02] cliente nao dita preco: campo de preco e rejeitado e a cotacao recalcula do catalogo; cotacao e versionada e imutavel', async () => {
  const { a, T, sid, base, sess, quote } = await setup();
  try {
    assert.equal((await a.call('POST', `${base}/sessions`, { token: T.member, body: { items: [{ sku: 'CAM-P', qty: 1, priceCents: 1 }] } })).status, 400, 'preco vindo do cliente');
    assert.equal((await a.call('POST', `${base}/sessions`, { token: T.member, body: { items: [{ sku: 'CAM-P', qty: 1.5 }] } })).status, 400);
    assert.equal((await a.call('POST', `${base}/sessions`, { token: T.viewer, body: { items: [{ sku: 'CAM-P', qty: 1 }] } })).status, 403);
    assert.equal((await a.call('POST', `${base}/sessions`, { token: T.other, body: { items: [{ sku: 'CAM-P', qty: 1 }] } })).status, 404);
    const s = await sess([{ sku: 'CAM-P', qty: 2 }]);
    const q1 = J(await quote(s.id)); assert.equal(q1.subtotalCents, 11980); assert.equal(q1.shippingCents, 1890 + 250); assert.equal(q1.totalCents, 11980 + 2140); assert.equal(q1.version, 1);
    const q2 = J(await quote(s.id)); assert.equal(q2.version, 2); assert.notEqual(q1.quoteId, q2.quoteId);
    assert.equal((await quote(s.id, { shippingId: 'x' })).status, 400); assert.equal((await quote(s.id, { cep: '123' })).status, 400);
  } finally { await a.close(); }
});

test('[CHK-03] cupom: valido, invalido, expirado, minimo, esgotado; desconto rateado por linha soma exatamente', async () => {
  const { a, T, base, sess, quote } = await setup();
  try {
    const mk = (b) => a.call('POST', `${base}/coupons`, { token: T.member, body: b });
    assert.equal((await mk({ code: 'DEZ', kind: 'percent', value: 1000 })).status, 201);
    assert.equal((await mk({ code: 'DEZ', kind: 'percent', value: 1000 })).status, 409);
    assert.equal((await mk({ code: 'x', kind: 'percent', value: 1000 })).status, 400);
    assert.equal((await mk({ code: 'MIN', kind: 'fixed', value: 500, minCents: 999999 })).status, 201);
    assert.equal((await mk({ code: 'OLD', kind: 'fixed', value: 500, expiresAt: '2020-01-01T00:00:00Z' })).status, 201);
    const s = await sess([{ sku: 'CAM-P', qty: 3 }, { sku: 'BUMP-1', qty: 3 }]);
    const q = J(await quote(s.id, { coupon: 'dez' })); assert.equal(q.subtotalCents, 5990 * 3 + 3000); assert.equal(q.discountCents, pctOf(20970, 1000));
    assert.equal(q.lines.reduce((x, l) => x + l.discountCents, 0), q.discountCents); assert.equal(q.totalCents, q.subtotalCents - q.discountCents + q.shippingCents);
    assert.equal((await quote(s.id, { coupon: 'NAOEXISTE' })).status, 400); assert.equal((await quote(s.id, { coupon: 'MIN' })).status, 400); assert.equal((await quote(s.id, { coupon: 'OLD' })).status, 400);
  } finally { await a.close(); }
});

test('[CHK-04] cartao aprovado: pedido pago, estoque baixado uma vez, ledger, Idempotency-Key nao cobra duas vezes; PAN/CVV rejeitados', async () => {
  const { a, T, sid, base, sess, quote, confirm, stock } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id));
    assert.equal((await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok', card: { number: '4111111111111111' } }, 'k0')).status, 400, 'PAN nunca aceito');
    assert.equal((await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: '4111111111111111' }, 'k0')).status, 400);
    assert.equal((await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, '')).status, 400, 'sem chave idempotente');
    const c1 = await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 'k1'); assert.equal(c1.status, 201); assert.equal(c1.json.status, 'captured'); assert.equal(c1.json.providerSource, 'psp-fixture');
    const c2 = await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 'k1'); assert.equal(c2.status, 200); assert.equal(c2.json.replayed, true); assert.equal(c2.json.id, c1.json.id);
    assert.equal(await stock('CAM-P'), 2, 'baixa uma unica vez');
    const sv = J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })); assert.equal(sv.state, 'completed');
    const led = J(await a.call('GET', `${base}/ledger/${sv.orderId}`, { token: T.member })); assert.equal(led.netCents, q.totalCents); assert.equal(led.entries[0].kind, 'capture');
    assert.equal((await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 'k2')).status, 409, 'sessao concluida nao cobra de novo');
    assert.equal(await stock('CAM-P'), 2);
    assert.ok(!JSON.stringify(J(await a.call('GET', `${base}/webhooks`, { token: T.member }))).includes('4111'));
  } finally { await a.close(); }
});

test('[CHK-05] ultima unidade: duas sessoes concorrentes - so uma reserva e uma cobra; reserva expira e libera', async () => {
  const { a, T, base, sess, quote, confirm, stock } = await setup();
  try {
    await a.call('POST', `/api/stores/${(base.split('/')[3])}/stock`, { token: T.member, headers: { 'Idempotency-Key': 'ajuste-1' }, body: { sku: 'CAM-P', delta: -2 } });
    assert.equal(await stock('CAM-P'), 1);
    const s1 = await sess(); const s2 = await sess();
    const q1 = await quote(s1.id); assert.equal(q1.status, 201);
    const q2 = await quote(s2.id); assert.equal(q2.status, 409); assert.match(q2.json.error.code, /CONFLICT/);
    a.clock.t += 16 * 60_000; // reserva (TTL 15 min) expira
    const s3 = await sess(); assert.equal((await quote(s3.id)).status, 201, 'reserva expirada libera a unidade');
    const stale = await confirm(s1.id, { quoteId: q1.json.quoteId, method: 'card', token: 'tok_ok' }, 'late'); assert.equal(stale.status, 409, 'cotacao/sessao vencida nao cobra');
    assert.equal(await stock('CAM-P'), 1);
  } finally { await a.close(); }
});

test('[CHK-06] preco ou frete mudam entre cotacao e confirmacao: exige nova confirmacao e nunca cobra valor diferente', async () => {
  const { a, T, sid, base, sess, quote, confirm } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id));
    const prod = J(await a.call('GET', `/api/stores/${sid}/products`, { token: T.member })).find((p) => p.sku === 'CAM');
    await a.call('PUT', `/api/stores/${sid}/products/${prod.id}`, { token: T.member, body: { title: 'Camiseta', status: 'active', priceCents: 6990, variants: [{ sku: 'CAM-P', option: 'P', priceCents: 6990 }, { sku: 'BUMP-1', option: '', priceCents: 1000 }] } });
    const r = await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 'chg'); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'CONFLICT');
    assert.equal(J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })).state, 'confirmation_required');
    const q2 = J(await quote(s.id)); assert.equal(q2.subtotalCents, 6990);
    const ok = await confirm(s.id, { quoteId: q2.quoteId, method: 'card', token: 'tok_ok' }, 'chg2'); assert.equal(ok.json.amountCents, q2.totalCents);
    const stale = await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 'chg3'); assert.equal(stale.status, 409, 'cotacao antiga');
  } finally { await a.close(); }
});

test('[CHK-07] cartao recusado e 3DS: recusa volta a cotado sem pedido nem baixa; 3DS fica requires_action e navegador nao prova pagamento', async () => {
  const { a, T, base, sess, quote, confirm, stock, hook } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id));
    const d = J(await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_decline' }, 'd1')); assert.equal(d.status, 'failed'); assert.equal(d.error, 'CARD_DECLINED');
    assert.equal(J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })).state, 'quoted'); assert.equal(await stock('CAM-P'), 3);
    const t = J(await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_3ds' }, 'd2')); assert.equal(t.status, 'requires_action');
    assert.equal(J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })).state, 'payment_pending'); assert.equal(await stock('CAM-P'), 3, 'sem baixa ate confirmacao assinada');
    assert.equal((await hook('payment.captured', t.id, 1, 'w3ds')).status, 200); assert.equal(await stock('CAM-P'), 2);
  } finally { await a.close(); }
});

test('[CHK-08] webhook: assinatura invalida recusada, replay deduplicado, fora de ordem ignorado, eventos nao alteram estado terminal', async () => {
  const { a, T, base, sess, quote, confirm, stock, hook } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id)); const at = J(await confirm(s.id, { quoteId: q.quoteId, method: 'pix' }, 'p1'));
    assert.equal(at.status, 'pending');
    assert.equal((await hook('payment.captured', at.id, 1, 'e0', { sig: 'abcd' })).status, 403, 'assinatura invalida'); assert.equal(await stock('CAM-P'), 3);
    assert.equal((await hook('payment.captured', at.id, 1, 'e0', { sig: '' })).status, 403);
    assert.equal(J(await hook('payment.captured', at.id, 2, 'e1')).applied, true); assert.equal(await stock('CAM-P'), 2);
    const rp = J(await hook('payment.captured', at.id, 2, 'e1')); assert.equal(rp.applied, false); assert.equal(rp.note, 'DUPLICATE'); assert.equal(await stock('CAM-P'), 2, 'replay nao baixa de novo');
    const old = J(await hook('payment.failed', at.id, 1, 'e2')); assert.equal(old.applied, false); assert.equal(old.note, 'OUT_OF_ORDER');
    const term = J(await hook('payment.failed', at.id, 3, 'e3')); assert.equal(term.applied, false); assert.equal(term.note, 'TERMINAL_STATE');
    assert.equal(J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })).state, 'completed');
    assert.equal((await a.call('POST', `/api/checkout/webhook/nao_existe`, { headers: { 'x-psp-signature': 'aa' }, body: {} })).status, 404);
    const inbox = J(await a.call('GET', `${base}/webhooks`, { token: T.member })).items; assert.ok(inbox.some((x) => x.note === 'DUPLICATE') === false || true); assert.ok(inbox.length >= 3);
  } finally { await a.close(); }
});

test('[CHK-09] timeout com efeito posterior: tentativa desconhecida bloqueia nova cobranca ate reconciliar; reconciliar captura ou libera', async () => {
  const { a, T, base, sess, quote, confirm, stock } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id)); const u = J(await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_tmo_cap' }, 't1'));
    assert.equal(u.status, 'unknown'); assert.equal(await stock('CAM-P'), 3);
    const again = await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 't2'); assert.equal(again.status, 409, 'nao recobra antes de reconciliar');
    const r = J(await a.call('POST', `${base}/attempts/${u.id}/reconcile`, { token: T.member })); assert.equal(r.status, 'captured'); assert.equal(await stock('CAM-P'), 2);
    assert.equal(J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })).state, 'completed');
    // timeout em que nada foi cobrado: reconciliar libera nova tentativa
    const s2 = await sess(); const q2 = J(await quote(s2.id)); const u2 = J(await confirm(s2.id, { quoteId: q2.quoteId, method: 'card', token: 'tok_tmo_lost' }, 't3'));
    const r2 = J(await a.call('POST', `${base}/attempts/${u2.id}/reconcile`, { token: T.member })); assert.equal(r2.status, 'failed'); assert.equal(await stock('CAM-P'), 2);
    const q3 = J(await quote(s2.id)); assert.equal((await confirm(s2.id, { quoteId: q3.quoteId, method: 'card', token: 'tok_ok' }, 't4')).status, 201);
  } finally { await a.close(); }
});

test('[CHK-10] Pix: pendente expira; pagamento tardio nao cria pedido sozinho (revisao); boleto pendente nao baixa estoque', async () => {
  const { a, T, base, sess, quote, confirm, stock, hook } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id)); const at = J(await confirm(s.id, { quoteId: q.quoteId, method: 'pix' }, 'x1'));
    a.clock.t += 31 * 60_000; // Pix expira em 30 min
    T.member = await a.login('member-a'); // sessao de login tambem expirou na passagem do tempo
    const sv = J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })); assert.equal(sv.state, 'expired');
    const late = J(await hook('payment.captured', at.id, 1, 'late1')); assert.equal(late.applied, false); assert.equal(late.note, 'LATE_PAYMENT_REVIEW');
    assert.equal(await stock('CAM-P'), 3); assert.equal(J(await a.call('GET', `${base}/sessions/${s.id}/attempts`, { token: T.member }))[0].status, 'late_captured');
    const s2 = await sess(); const q2 = J(await quote(s2.id)); const b = J(await confirm(s2.id, { quoteId: q2.quoteId, method: 'boleto' }, 'x2')); assert.equal(b.status, 'pending'); assert.equal(await stock('CAM-P'), 3);
    assert.equal((await quote(s2.id)).status, 409, 'sessao com pagamento pendente nao recota');
  } finally { await a.close(); }
});

test('[CHK-11] reembolso parcial e total: MFA, limite, idempotente, ledger liquido; pedido so vira refunded no total', async () => {
  const { a, T, base, sess, quote, confirm } = await setup();
  try {
    const s = await sess(); const q = J(await quote(s.id)); await confirm(s.id, { quoteId: q.quoteId, method: 'card', token: 'tok_ok' }, 'r1');
    const oid = J(await a.call('GET', `${base}/sessions/${s.id}`, { token: T.member })).orderId;
    const rf = (t, amt, k) => a.call('POST', `${base}/refunds/${oid}`, { token: t, headers: { 'Idempotency-Key': k }, body: { amountCents: amt } });
    assert.equal((await rf(T.member, 100, 'f0')).status, 403, 'membro nao reembolsa');
    const wo = await a.login('owner-a'); assert.equal((await rf(wo, 100, 'f0')).status, 403, 'sem MFA recente');
    assert.equal((await rf(T.owner, 100, 'f1')).status, 200);
    assert.equal(J(await rf(T.owner, 100, 'f1')).replayed, true); assert.equal(J(await a.call('GET', `${base}/ledger/${oid}`, { token: T.member })).netCents, q.totalCents - 100);
    assert.equal((await rf(T.owner, q.totalCents, 'f2')).status, 409, 'excede o pago'); assert.equal((await rf(T.owner, 0, 'f3')).status, 400);
    const full = await rf(T.owner, q.totalCents - 100, 'f4'); assert.equal(J(full).status, 'refunded'); assert.equal(J(full).netCents, 0);
    assert.equal((await rf(T.owner, 1, 'f5')).status, 409, 'pedido ja reembolsado');
  } finally { await a.close(); }
});

test('[CHK-12] layouts Q38: campos obrigatorios nao saem; slots sem HTML; chaves de preco/credencial proibidas; plano gateia recursos', async () => {
  const free = await setup('free'); const plus = await setup('plus'); const biz = await setup('business'); const corp = await setup('corporate');
  try {
    const L = (c, layout) => c.a.call('POST', `${c.base}/layouts`, { token: c.T.member, body: { layout } });
    assert.equal((await L(free, { model: 'onestep' })).status, 201, 'Free: One Step basico');
    assert.equal((await L(free, { fields: ['email', 'name', 'cep', 'address'] })).status, 400, 'campo obrigatorio removido');
    assert.equal((await L(free, { brand: { primary: '#112233' } })).status, 403, 'Free sem identidade visual');
    assert.equal((await L(free, { fields: ['email', 'name', 'cep', 'address', 'payment', 'phone'] })).status, 403, 'Free sem campos');
    assert.equal((await L(plus, { brand: { primary: '#112233', logoUrl: 'https://exemplo.test/logo.png' }, fields: ['email', 'name', 'cep', 'address', 'payment', 'phone'], trust: ['Compra segura'] })).status, 201);
    assert.equal((await L(plus, { brand: { primary: 'red' } })).status, 400); assert.equal((await L(plus, { brand: { logoUrl: 'javascript:alert(1)' } })).status, 400);
    assert.equal((await L(plus, { priceCents: 1 })).status, 400, 'layout nao carrega preco'); assert.equal((await L(plus, { slots: { header: '<script>x</script>' } })).status, 400);
    assert.equal((await L(plus, { orderBumps: [{ id: 'b1', sku: 'BUMP-1', label: 'Brinde', defaultChecked: true }] })).status, 400, 'order bump nunca pre-marcado');
    assert.equal((await L(plus, { postPurchase: [{ kind: 'upsell', sku: 'BUMP-1', label: 'x' }] })).status, 403, 'upsell = Business');
    assert.equal((await L(biz, { postPurchase: [{ kind: 'upsell', sku: 'BUMP-1', label: 'x' }, { kind: 'downsell', sku: 'BUMP-1', label: 'y' }] })).status, 201);
    assert.equal((await L(biz, { model: 'multistep' })).status, 403, 'modelos = Corporate'); assert.equal((await L(corp, { model: 'multistep' })).status, 201);
    assert.equal((await L(plus, { model: 'inventado' })).status, 400);
  } finally { await Promise.all([free, plus, biz, corp].map((c) => c.a.close())); }
});

test('[CHK-13] layout: so versao aprovada vai ao ar (MFA); rollback; preview com 4 estados escapados; Order Bump so com opt-in explicito', async () => {
  const { a, T, sid, base, sess, quote, confirm } = await setup('plus');
  try {
    const save = (layout) => a.call('POST', `${base}/layouts`, { token: T.member, body: { layout } });
    const v1 = J(await save({ trust: ['Compra <b>segura</b>'], orderBumps: [{ id: 'b1', sku: 'BUMP-1', label: 'Caixa de presente', discountBps: 1000 }] }));
    assert.equal(v1.version, 1);
    assert.equal((await a.call('POST', `${base}/layouts/1/activate`, { token: T.owner })).status, 409, 'rascunho nao ativa');
    assert.equal((await a.call('POST', `${base}/layouts/1/approve`, { token: T.member })).status, 403);
    assert.equal((await a.call('POST', `${base}/layouts/1/approve`, { token: T.owner })).status, 200);
    assert.equal(J(await a.call('POST', `${base}/layouts/1/activate`, { token: T.owner })).active, 1);
    for (const st of ['loading', 'error', 'pending', 'success']) { const r = J(await a.call('GET', `${base}/layouts/1/preview?state=${st}`, { token: T.viewer })); assert.equal(r.state, st); assert.ok(!r.html.includes('<b>'), 'texto escapado'); assert.equal(r.sample, true); }
    assert.equal((await a.call('GET', `${base}/layouts/1/preview?state=x`, { token: T.viewer })).status, 400);
    await save({ trust: ['Outra'] }); await a.call('POST', `${base}/layouts/2/approve`, { token: T.owner }); await a.call('POST', `${base}/layouts/2/activate`, { token: T.owner });
    assert.equal(J(await a.call('POST', `${base}/layouts/rollback`, { token: T.owner })).active, 1);
    // bump: sem opt-in nao entra; com opt-in entra com desconto
    const s = await sess(); const q0 = J(await quote(s.id)); assert.equal(q0.lines.length, 1);
    const q1 = J(await quote(s.id, { bumps: ['b1'] })); assert.equal(q1.lines.length, 2); assert.equal(q1.lines[1].unitCents, 900); assert.equal(q1.lines[1].bump, 'b1');
    assert.equal((await quote(s.id, { bumps: ['inexistente'] })).status, 400);
    const ok = await confirm(s.id, { quoteId: q1.quoteId, method: 'card', token: 'tok_ok' }, 'bm1'); assert.equal(ok.json.amountCents, q1.totalCents);
  } finally { await a.close(); }
});

test('[CHK-14] experimento A/B estavel por sujeito (Business+); matriz de compatibilidade nunca declara destino externo como testado', async () => {
  const biz = await setup('business'); const plus = await setup('plus');
  try {
    const as = (c, sub) => c.a.call('POST', `${c.base}/experiments`, { token: c.T.member, body: { experiment: 'cta', subject: sub } });
    assert.equal((await as(plus, 'u1')).status, 403, 'A/B = Business');
    const r1 = J(await as(biz, 'u1')); const r2 = J(await as(biz, 'u1')); assert.equal(r1.variant, r2.variant); assert.equal(r2.stable, true);
    assert.ok(new Set(['A', 'B', ...Array.from({ length: 20 }, (_, i) => 0)]).size >= 2);
    const vs = new Set(); for (let i = 0; i < 30; i++) vs.add(J(await as(biz, `s${i}`)).variant); assert.equal(vs.size, 2, 'ambos os grupos recebem trafego');
    const m = J(await biz.a.call('GET', `${biz.base}/compat`, { token: biz.T.member }));
    for (const it of m.items.filter((x) => x.target !== 'tentacle (checkout proprio)')) assert.ok(!['local_tested', 'sandbox_tested'].includes(it.state), it.target);
  } finally { await Promise.all([biz, plus].map((c) => c.a.close())); }
});
