import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J, PW } from './world.js';

test('[KRA-10] Kraken: ferramentas tipadas, RBAC, duas lojas, proposta->confirmacao idempotente, bloqueios, modelo indisponivel/falho, retencao e logs sem segredo', async () => {
  const w = await world(); const { a, org, store, prod, invite, accept, loginAs } = w;
  try {
    const TA = await org('org-k', 'owner-k'); const TB = await org('org-q', 'owner-q');
    const s1 = await store(TA, 'Loja K1', 'business'); const s2 = await store(TA, 'Loja K2'); const b1 = await store(TB, 'Loja Q');
    await prod(TA, s1, 'K1'); await prod(TA, s2, 'K2');
    await a.mfa(TA, 'owner-k'); const C = (sid, p, body, m = 'POST', T = TA) => a.call(m, `/api/stores/${sid}/kraken/${p}`, { token: T, body });
    // catalogo tipado
    const cat = J(await C(s1, 'tools', undefined, 'GET')); assert.ok(cat.tools.find((t) => t.name === 'orders.cancel').kind === 'blocked'); assert.ok(cat.tools.every((t) => t.kind === 'blocked' || t.schema));
    assert.ok(J(await C(s1, 'tools/mcp', undefined, 'GET')).tools.length > 5);
    // leitura grounded + isolamento entre lojas
    const r1 = J(await C(s1, 'call', { tool: 'catalog.search_products', input: { q: 'k' } })); assert.deepEqual(r1.data.map((x) => x.sku), ['K1']);
    const r2 = J(await C(s2, 'call', { tool: 'catalog.search_products', input: { q: 'k' } })); assert.deepEqual(r2.data.map((x) => x.sku), ['K2']);
    assert.equal((await C(b1, 'call', { tool: 'catalog.search_products', input: {} })).status, 404, 'outra organizacao');
    assert.equal((await C(s1, 'call', { tool: 'catalog.search_products', input: { zzz: 1 } })).status, 400, 'schema estrito');
    assert.equal((await C(s1, 'call', { tool: 'nao.existe', input: {} })).status, 404);
    // bloqueadas nunca executam
    const blk = J(await C(s1, 'call', { tool: 'orders.refund', input: {} })); assert.equal(blk.status, 'refused');
    // escrita = proposta; nada muda antes de confirmar
    const pr = J(await C(s1, 'call', { tool: 'catalog.create_product', input: { sku: 'KNEW', title: 'Novo via Kraken', priceCents: 1990 } })); assert.equal(pr.status, 'proposal'); assert.equal(pr.preview.after.status, 'draft'); assert.ok(pr.preview.unknownFields.includes('peso'));
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/products?q=KNEW`, { token: TA })).length, 0, 'sem efeito antes da confirmacao');
    const cf = J(await C(s1, `proposals/${pr.proposalId}/confirm`, {})); assert.equal(cf.status, 'executed');
    const cf2 = await C(s1, `proposals/${pr.proposalId}/confirm`, {}); assert.equal(cf2.status, 200); assert.equal(cf2.json.replayed, true);
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/products?q=KNEW`, { token: TA })).length, 1, 'executou uma unica vez');
    assert.equal(J(await a.call('GET', `/api/stores/${s2}/products?q=KNEW`, { token: TA })).length, 0);
    // proposta de uma loja nao confirma em outra
    const pr2 = J(await C(s1, 'call', { tool: 'promotions.create', input: { name: 'Promo', kind: 'percent', value: 10 } })); assert.equal((await C(s2, `proposals/${pr2.proposalId}/confirm`, {})).status, 404);
    assert.equal((await C(s1, `proposals/${pr2.proposalId}/reject`, {})).status, 201); assert.equal((await C(s1, `proposals/${pr2.proposalId}/confirm`, {})).status, 409);
    // dois papeis: catalogo (escreve) x atendimento (nao escreve catalogo)
    const inv = await invite(TA, [s1], 'support'); assert.equal((await accept(inv, 'sup-k')).status, 201); const TS = await loginAs('sup-k'); await a.mfa(TS, 'sup-k');
    const own = await C(s1, 'call', { tool: 'catalog.create_product', input: { sku: 'KX', title: 'x', priceCents: 1 } }, 'POST', TS); assert.equal(own.status, 403, 'ferramenta rejeitada sem escopo');
    // sem acesso a loja s2
    assert.equal((await C(s2, 'call', { tool: 'orders.list', input: {} }, 'POST', TS)).status, 404);
    // modelo indisponivel: nada inventado
    const cv = J(await C(s1, 'conversations', { title: 't' })); const ask = J(await C(s1, `conversations/${cv.id}/ask`, { message: 'como estao as vendas?' })); assert.equal(ask.answered, false); assert.equal(ask.reason, 'model_unavailable'); assert.ok(ask.suggestedTools.length);
    // conversa privada ao usuario
    assert.equal((await C(s1, `conversations/${cv.id}`, undefined, 'GET', TS)).status, 404);
    // modelo injetado: falha tratada; acoes passam pelo mesmo executor (RBAC) e segredos sao removidos
    a.engine.krakenModel = async () => { throw new Error('boom'); }; assert.equal(J(await C(s1, `conversations/${cv.id}/ask`, { message: 'oi' })).reason, 'model_failed');
    a.engine.krakenModel = async () => ({ text: 'ok', toolCalls: [{ tool: 'orders.cancel', input: {} }, { tool: 'catalog.create_product', input: { sku: 'KM', title: 'M', priceCents: 5 } }] });
    const ans = J(await C(s1, `conversations/${cv.id}/ask`, { message: 'senha: abc123 sk-ABCDEFGHIJKLMNOP' })); assert.equal(ans.toolResults[0].status, 'refused'); assert.equal(ans.toolResults[1].status, 'proposal');
    const hist = J(await C(s1, `conversations/${cv.id}`, undefined, 'GET')); assert.ok(!JSON.stringify(hist).includes('ABCDEFGHIJKLMNOP')); assert.ok(!JSON.stringify(hist).includes('abc123'));
    delete a.engine.krakenModel;
    // retencao
    assert.equal((await C(s1, 'settings', { retentionDays: 1 }, 'PUT')).status, 200); a.db.prepare('UPDATE kraken_messages SET at_ms=0').run(); assert.ok(J(await C(s1, 'purge', {})).purged > 0);
  } finally { await a.close(); }
});
