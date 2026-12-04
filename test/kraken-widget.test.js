import { seedPlan } from './seed-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';

const K = (call) => (tool, input, conv) => call('POST', 'kraken/call', { tool, input, ...(conv ? { conversationId: conv } : {}) });
const confirm = async (call, r) => { assert.equal(r.json.status, "proposal", r.text); return call('POST', `kraken/proposals/${r.json.proposalId}/confirm`, {}); };

test('[KRA-11] widget do Kraken: abas Inicio/Mensagens/Noticias/Ajuda, estado de servicos, sem modelo nada e inventado, sugestoes contextuais com links diretos, anexos declarados nao suportados', async () => {
  const { a, call, P, buy } = await seed();
  try {
    await P('W1'); await buy([{ sku: 'W1-A', qty: 1 }]);
    const w = J(await call('GET', 'kraken/widget')); assert.equal(w.identity.name, 'Kraken'); assert.equal(w.model.available, false); assert.match(w.model.note, /Sem modelo/);
    assert.ok(w.tabs.home.suggestions.some((x) => x.tool === 'metrics.sales' && x.link.startsWith('/loja/'))); assert.ok(w.tabs.home.suggestions.every((x) => x.link.startsWith('/loja/'))); assert.equal(w.tabs.home.deterministic, true);
    assert.ok(w.tabs.news.length >= 3 && w.tabs.news.every((n) => n.route.startsWith('/loja/'))); assert.ok(w.tabs.help.docs.length >= 5 && w.tabs.help.docs.every((d) => d.route.startsWith('/loja/') && !d.route.includes('#')));
    assert.ok(w.services.some((x) => /Modelo de IA/.test(x.name) && /indispon/.test(x.status))); assert.equal(w.attachments.supported, false);
    // pergunta sem modelo: nada inventado; devolve atalhos e a mensagem do sistema fica no historico
    const cv = J(await call('POST', 'kraken/conversations', { title: 'Widget' })).id; const ask = J(await call('POST', `kraken/conversations/${cv}/ask`, { message: 'quanto vendi esta semana?' })); assert.equal(ask.answered, false); assert.equal(ask.reason, 'model_unavailable'); assert.ok(ask.suggestedTools.some((x) => x.tool === 'metrics.sales'));
    const hist = J(await call('GET', `kraken/conversations/${cv}`)); assert.ok(!hist.messages.some((m) => m.role === 'assistant')); assert.equal(J(await call('GET', 'kraken/widget')).tabs.messages.conversations.length, 1);
  } finally { await a.close(); }
});

test('[KRA-12] configuracao guiada: checklist com caminho exato, progresso real, proxima etapa, nao publica nem conecta; preparar alteracao por proposta com diff', async () => {
  const { a, call, P } = await seed();
  try {
    const k = K(call); const g0 = J(await call('GET', 'kraken/guided-setup')); const keys = g0.items.map((i) => i.key); for (const x of ['onboarding', 'identidade', 'catalogo', 'tema', 'checkout', 'pagamento', 'frete', 'dominio', 'seo', 'pixels', 'revisao']) assert.ok(keys.includes(x), x);
    assert.ok(g0.items.every((i) => i.route.startsWith('/loja/'))); assert.equal(g0.items.find((i) => i.key === 'catalogo').ok, false); assert.equal(g0.items.find((i) => i.key === 'dominio').blocked, true); assert.match(g0.note, /não publica/);
    await P('G1'); assert.equal(J(await call('GET', 'kraken/guided-setup')).items.find((i) => i.key === 'catalogo').ok, true);
    // preparar alteracao (identidade): proposta com diff, so grava apos confirmar; idempotente
    const pr = await k('site.update_basics', { title: 'Loja Guiada', description: 'Descricao da loja guiada' }); assert.equal(pr.json.status, 'proposal'); assert.equal(pr.json.preview.diff.title.after, 'Loja Guiada'); assert.equal(a.db.prepare("SELECT title FROM store_site").get().title, 'Loja P', 'nada gravado antes da confirmacao');
    const ok = await confirm(call, pr); assert.equal(ok.status < 300, true, ok.text); assert.equal(a.db.prepare('SELECT title FROM store_site').get().title, 'Loja Guiada'); assert.equal(J(await call('POST', `kraken/proposals/${pr.json.proposalId}/confirm`, {})).replayed, true);
    assert.equal(J(await call('GET', 'kraken/guided-setup')).items.find((i) => i.key === 'identidade').ok, true);
    assert.equal((await k('site.update_basics', { title: 'Loja Guiada' })).status, 409, 'sem alteracao');
  } finally { await a.close(); }
});

test('[KRA-13] promocoes pelo Kraken: criar, editar com diff, ativar/pausar com validacao e impacto, desempenho; ativar exige proposta confirmada; escopo e isolamento', async () => {
  const { a, call, org } = await seed();
  try {
    const k = K(call); const created = await confirm(call, await k('promotions.create', { name: 'Promo K', kind: 'percent', value: 1000, code: 'KRAKEN10' })); const id = created.json.result.promotionId; assert.ok(id);
    const up = await k('promotions.update', { id, value: 1500, maxUses: 50 }); assert.equal(up.json.preview.diff.value.before, 1000); assert.equal(up.json.preview.diff.value.after, 1500); assert.equal(a.db.prepare('SELECT value FROM store_promos WHERE id=?').get(id).value, 1000, 'nada gravado antes da confirmacao'); assert.equal((await confirm(call, up)).status < 300, true); assert.equal(a.db.prepare('SELECT value,max_uses FROM store_promos WHERE id=?').get(id).max_uses, 50);
    assert.equal((await k('promotions.update', { id, value: 20000 })).status, 400, 'percentual em bps'); assert.equal((await k('promotions.update', { id: 'nope', value: 1 })).status, 404);
    const act = await k('promotions.set_active', { id, to: 'active' }); assert.match(act.json.preview.action, /ATIVAR/); assert.equal(act.json.preview.promotion.code, 'KRAKEN10'); assert.equal(a.db.prepare('SELECT status FROM store_promos WHERE id=?').get(id).status, 'draft');
    assert.equal((await confirm(call, act)).status < 300, true); assert.equal(a.db.prepare('SELECT status FROM store_promos WHERE id=?').get(id).status, 'active');
    assert.equal((await k('promotions.update', { id, value: 100 })).status, 409, 'ativa: pause antes de editar'); assert.equal((await k('promotions.set_active', { id, to: 'active' })).status, 409, 'ja ativa');
    const perf = J(await k('promotions.performance', { id })).data; assert.equal(perf[0].uses, 0); assert.equal(perf[0].remaining, 50);
    assert.equal((await confirm(call, await k('promotions.set_active', { id, to: 'paused' }))).status < 300, true);
    // vigencia terminada nao ativa
    const old = await confirm(call, await k('promotions.create', { name: 'Velha', kind: 'fixed', value: 500 })); const oid = old.json.result.promotionId; a.db.prepare("UPDATE store_promos SET ends_at='2020-01-01T00:00:00Z' WHERE id=?").run(oid); assert.equal((await k('promotions.set_active', { id: oid, to: 'active' })).status, 409);
    // outra loja nao enxerga
    const T2 = await org('org-k2', 'owner-k2'); const sid2 = J(await a.call('POST', '/api/stores', { token: T2, body: { name: 'Loja K2', environment: 'sandbox' } })).id; seedPlan(a.db, sid2, 'business'); assert.equal((await a.call('POST', `/api/stores/${sid2}/kraken/call`, { token: T2, body: { tool: 'promotions.performance', input: { id } } })).status, 404);
  } finally { await a.close(); }
});

test('[KRA-14] rascunho de produto por texto: extracao por regras, campos incertos sinalizados, nada inventado; foto bloqueada; criacao so por proposta', async () => {
  const { a, call } = await seed();
  try {
    const k = K(call); const d = J(await k('catalog.draft_from_text', { text: 'Camiseta Africana\nSKU: CAM-01\nPreço: R$ 89,90\nEstoque: 12\nCategoria: Roupas\nAlgodão pima, gola redonda.' })).data;
    assert.equal(d.draft.sku, 'CAM-01'); assert.equal(d.draft.title, 'Camiseta Africana'); assert.equal(d.draft.priceCents, 8990); assert.equal(d.draft.stock, 12); assert.equal(d.draft.category, 'Roupas'); assert.match(d.draft.description, /Algodão pima/); assert.ok(d.unknownFields.includes('peso') && d.unknownFields.includes('seoTitle')); assert.equal(d.requiredMissing.length, 0); assert.match(d.method, /nao IA/);
    const d2 = J(await k('catalog.draft_from_text', { text: 'Caneca bonita' })).data; assert.deepEqual(d2.requiredMissing.sort(), ['priceCents', 'sku']); assert.equal(d2.draft.priceCents, undefined, 'preco nao inventado');
    const photo = J(await k('catalog.draft_from_photo', {})); assert.equal(photo.status, 'refused');
    const pr = await k('catalog.create_product', { sku: d.draft.sku, title: d.draft.title, priceCents: d.draft.priceCents, stock: d.draft.stock, description: d.draft.description }); assert.equal(pr.json.status, 'proposal'); assert.equal((await confirm(call, pr)).status < 300, true); assert.equal(a.db.prepare("SELECT status FROM products WHERE sku='CAM-01'").get().status, 'draft');
  } finally { await a.close(); }
});
