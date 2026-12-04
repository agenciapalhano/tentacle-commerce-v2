// Q26/Q28 marketplace, LOJ-10 vitrines, LOJ-11 widgets, NUV-003 importacao por extensao. Tags MKT/SHW/WDG/EXT.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { world, J } from './world.js';
import { catalog } from '../src/themes-lib/index.js';

async function setup(plan = 'plus') {
  const w = await world(); const { a, M, org, store, prod } = w; const T = await org('org-m', 'own-m'); const U = await org('org-mu', 'own-mu'); const sid = await store(T, 'Loja M', plan); const sid2 = await store(U, 'Loja M2', plan); await prod(T, sid, 'SKU'); 
  a.db.prepare("INSERT OR REPLACE INTO store_site(store_id,slug,title,description,language,preview_enabled,preferences,updated_at) VALUES (?,?,?,?,?,1,'{}',?)").run(sid, 'loja-m', 'Loja', '', 'pt-BR', new Date().toISOString());
  const C = (m, p, b, t = T, id = sid, h) => a.call(m, `/api/stores/${id}/${p}`, { token: t, body: b, headers: h });
  const allow = async (ids, min = 0) => { for (const id of ids) { const d = J(await a.call('POST', '/api/master/commercial/params', { token: M, body: { source: 'features', kind: 'feature_min_plan', variant: id, value: min } })); assert.equal((await a.call('POST', `/api/master/commercial/params/${d.id}/approve`, { token: M, body: { ownerDecisionRef: 'decisao do proprietario (fixture de teste)' } })).status, 200); } };
  return { ...w, T, U, sid, sid2, C, allow };
}
const fam = catalog()[0]; const preset = fam.presets[0];

test('[MKT-01] tema avulso: recurso bloqueado ate decisao do proprietario; autoria -> revisao Master -> licenca -> aplicar; pago sem parametro nao e adquirivel', async () => {
  const { a, M, T, U, sid, sid2, C, allow } = await setup();
  try {
    const body = { kind: 'theme', slug: 'meu-tema', name: 'Meu Tema', pricing: 'paid', authorPriceCents: 9900, manifest: { family: fam.id, preset: preset.id } };
    assert.equal((await C('POST', 'market/listings', body)).status, 403, 'venda avulsa por terceiros nao confirmada no R03');
    assert.equal((await C('POST', 'market/listings', { ...body, slug: 'tema-gratis', pricing: 'free' })).status, 201, 'tema comunitario gratuito permitido em qualquer plano');
    await allow(['q26.standalone_sale']); const l = await C('POST', 'market/listings', body); assert.equal(l.status, 201); assert.equal(l.json.status, 'draft');
    assert.equal((await C('POST', 'market/listings', { ...body, manifest: { family: 'x', preset: 'y' } })).status, 400);
    assert.equal((await C('POST', `market/listings/${l.json.id}/submit`)).status, 201);
    assert.equal((await C('POST', `market/listings/${l.json.id}/acquire`, {}, U, sid2)).status, 404, 'nao aprovado ainda');
    assert.equal((await a.call('POST', `/api/master/market/listings/${l.json.id}/review`, { token: T, body: { decision: 'approve' } })).status, 403);
    assert.equal((await a.call('POST', `/api/master/market/listings/${l.json.id}/review`, { token: M, body: { decision: 'approve' } })).status, 201);
    const cat = J(await C('GET', 'market/catalog?kind=theme', undefined, U, sid2)); assert.equal(cat.items.find((x) => x.id === l.json.id).acquirable, false);
    const r1 = await C('POST', `market/listings/${l.json.id}/acquire`, {}, U, sid2); assert.equal(r1.status, 409); assert.match(JSON.stringify(r1.json), /PRICE_PENDING_OWNER|ainda nao aprovados/);
    // proprietario aprova parametros -> licenca pendente de pagamento (sem cobranca) e ledger simulado
    for (const [source, kind, value] of [['themes', 'unit_price', 5000], ['themes', 'commission', 2000]]) { const d = J(await a.call('POST', '/api/master/commercial/params', { token: M, body: { source, kind, value } })); assert.ok(d.id, JSON.stringify(d)); await a.call('POST', `/api/master/commercial/params/${d.id}/approve`, { token: M, body: { ownerDecisionRef: 'decisao do proprietario (fixture)' } }); }
    const r2 = await C('POST', `market/listings/${l.json.id}/acquire`, {}, U, sid2); assert.equal(r2.status, 201, JSON.stringify(r2.json)); assert.equal(r2.json.state, 'pending_payment'); assert.equal(r2.json.simulatedPlatformCents, 1980);
    assert.equal((await C('POST', `market/listings/${l.json.id}/apply-theme`, {}, U, sid2)).status, 409, 'sem pagamento nao aplica');
    assert.equal((await C('POST', `market/listings/${l.json.id}/acquire`, {}, U, sid2)).status, 409, 'duplicado');
    const fr = await C('POST', 'market/listings', { ...body, slug: 'tema-livre', pricing: 'free' }); await C('POST', `market/listings/${fr.json.id}/submit`); await a.call('POST', `/api/master/market/listings/${fr.json.id}/review`, { token: M, body: { decision: 'approve' } });
    assert.equal((await C('POST', `market/listings/${fr.json.id}/acquire`, {}, U, sid2)).status, 201); assert.equal((await C('POST', `market/listings/${fr.json.id}/apply-theme`, {}, U, sid2)).status, 201);
    assert.equal((await a.call('POST', `/api/master/market/listings/${fr.json.id}/review`, { token: M, body: { decision: 'suspend', note: 'teste' } })).status, 201); assert.equal((await C('POST', `market/listings/${fr.json.id}/apply-theme`, {}, U, sid2)).status, 404, 'suspenso');
  } finally { await a.close(); }
});

test('[MKT-02] app de terceiros: manifesto declarativo, consentimento de escopos, config validada, fila (nunca envia) e remocao', async () => {
  const { a, M, T, U, sid, sid2, C, allow } = await setup();
  try {
    const man = { scopes: ['events.order_paid', 'orders.read'], config: { limite: { type: 'int', min: 1, max: 10, default: 3 }, nota: { type: 'text', max: 50 } }, privacyUrl: 'https://dev.example.com/privacidade', endpointUrl: 'https://dev.example.com/hook' };
    for (const bad of [{ ...man, scopes: ['admin.all'] }, { ...man, privacyUrl: 'http://x.com' }, { ...man, config: { 'x y': { type: 'int' } } }, { ...man, endpointUrl: 'https://localhost/x' }]) assert.equal((await C('POST', 'market/listings', { kind: 'app', slug: 'app-x', name: 'X', manifest: bad })).status, 400);
    const l = await C('POST', 'market/listings', { kind: 'app', slug: 'app-terceiro', name: 'App Terceiro', manifest: man }); assert.equal(l.status, 201); await C('POST', `market/listings/${l.json.id}/submit`);
    await a.call('POST', `/api/master/market/listings/${l.json.id}/review`, { token: M, body: { decision: 'approve' } });
    assert.equal((await C('POST', `market/listings/${l.json.id}/install`, { consentScopes: ['orders.read'] }, U, sid2)).status, 409, 'sem licenca');
    assert.equal((await C('POST', `market/listings/${l.json.id}/acquire`, {}, U, sid2)).status, 201);
    assert.equal((await C('POST', `market/listings/${l.json.id}/install`, { consentScopes: ['orders.read'] }, U, sid2)).status, 400, 'consentimento parcial');
    assert.equal((await C('POST', `market/listings/${l.json.id}/install`, { consentScopes: man.scopes, config: { limite: 99 } }, U, sid2)).status, 400);
    const ins = await C('POST', `market/listings/${l.json.id}/install`, { consentScopes: man.scopes, config: { nota: 'ok' } }, U, sid2); assert.equal(ins.status, 201); assert.equal(ins.json.config.limite, 3);
    // evento de pedido pago e apenas enfileirado
    const { enqueueMarketEvent } = await import('../src/market-core.js'); const st = a.db.prepare('SELECT * FROM stores WHERE id=?').get(sid2); assert.equal(enqueueMarketEvent({ db: a.db }, st, 'order.paid', { orderId: 'o1', totalCents: 100 }).length, 1); assert.equal(enqueueMarketEvent({ db: a.db }, st, 'order.refunded', { orderId: 'o1' }).length, 0, 'escopo nao consentido');
    const ob = J(await C('GET', 'market/outbox', undefined, U, sid2)); assert.equal(ob.items.length, 1); assert.equal(ob.items[0].state, 'queued');
    assert.equal(J(await C('GET', 'market/outbox', undefined, T)).items.length, 0, 'isolamento');
    assert.equal((await C('POST', `market/listings/${l.json.id}/uninstall`, {}, U, sid2)).status, 201);
  } finally { await a.close(); }
});

test('[SHW-01] vitrines: video (hosts/arquivo https), story, shoppable com SKU real; publicacao publica; sem script/HTML; recurso bloqueado sem decisao', async () => {
  const { a, T, U, sid, C, allow } = await setup();
  try {
    assert.equal((await C('POST', 'showcases', { kind: 'video', title: 'v', spec: { url: 'https://youtu.be/abc' } })).status, 403, 'LOJ-10 sem decisao documentada');
    await allow(['loj.showcases']);
    for (const spec of [{ url: 'http://youtu.be/a' }, { url: 'https://evil.example/pagina' }, { url: 'javascript:alert(1)' }]) assert.equal((await C('POST', 'showcases', { kind: 'video', title: 'v', spec })).status, 400);
    const v = await C('POST', 'showcases', { kind: 'video', title: 'Video', spec: { url: 'https://www.youtube.com/watch?v=abc', sku: 'SKU-A' } }); assert.equal(v.status, 201);
    assert.equal((await C('POST', 'showcases', { kind: 'story', title: 's', spec: { frames: [{ imageUrl: 'https://cdn.example.com/a.jpg', sku: 'NAO-EXISTE' }] } })).status, 400);
    assert.equal((await C('POST', 'showcases', { kind: 'story', title: '<b>x</b>', spec: { frames: [{ imageUrl: 'https://cdn.example.com/a.jpg' }] } })).status, 400);
    const st = await C('POST', 'showcases', { kind: 'story', title: 'Story', spec: { frames: [{ imageUrl: 'https://cdn.example.com/a.jpg', caption: 'Novo', sku: 'SKU-A', durationMs: 4000 }] } }); assert.equal(st.status, 201);
    const sh = await C('POST', 'showcases', { kind: 'shoppable', title: 'Look', spec: { imageUrl: 'https://cdn.example.com/look.jpg', hotspots: [{ x: 20, y: 30.5, sku: 'SKU-A', label: 'Item' }] } }); assert.equal(sh.status, 201);
    assert.equal((await C('POST', 'showcases', { kind: 'shoppable', title: 'Look', spec: { imageUrl: 'https://cdn.example.com/look.jpg', hotspots: [{ x: 120, y: 3, sku: 'SKU-A' }] } })).status, 400);
    assert.equal(J(await a.call('GET', '/api/public/shop/loja-m/showcases')).items.length, 0, 'nada publicado');
    for (const x of [v, st, sh]) assert.equal((await C('PUT', `showcases/${x.json.id}`, { published: true })).status, 200);
    const pub = J(await a.call('GET', '/api/public/shop/loja-m/showcases')); assert.equal(pub.items.length, 3); assert.ok(JSON.stringify(pub).includes('SKU-A'));
    assert.equal((await C('DELETE', `showcases/${v.json.id}`, undefined, U)).status, 404, 'isolamento'); assert.equal((await C('DELETE', `showcases/${v.json.id}`)).status, 200);
  } finally { await a.close(); }
});

test('[WDG-01] widgets: biblioteca tipada, validacao por tipo, render com escape, posicionamento e isolamento', async () => {
  const { a, U, sid, C, allow } = await setup();
  try {
    await allow(['loj.widgets']); const lib = J(await C('GET', 'widgets/library')); assert.equal(lib.types.length, 7);
    const mk = (type, props, placement = 'home_top', extra = {}) => C('POST', 'widgets', { type, props, placement, ...extra });
    assert.equal((await mk('announcement_bar', { text: '<script>x</script>' })).status, 400); assert.equal((await mk('html_livre', {})).status, 400); assert.equal((await mk('whatsapp_button', { phone: 'abc' })).status, 400); assert.equal((await mk('faq', { items: [] })).status, 400); assert.equal((await mk('product_carousel', { skus: ['NAO'] })).status, 400); assert.equal((await mk('announcement_bar', { text: 'ok' }, 'qualquer')).status, 400);
    assert.equal((await mk('announcement_bar', { text: 'Frete gratis', href: 'javascript:alert(1)' })).status, 400);
    const w1 = await mk('announcement_bar', { text: 'Frete "gratis" & rapido', tone: 'promo' }); assert.equal(w1.status, 201);
    assert.equal((await mk('whatsapp_button', { phone: '5511999998888', message: 'Ola & ola' }, 'footer')).status, 201);
    assert.equal((await mk('faq', { items: [{ q: 'Entrega?', a: 'Sim' }] }, 'home_bottom')).status, 201); assert.equal((await mk('trust_badges', { items: [{ icon: 'shield', label: 'Compra segura' }] }, 'footer', { position: 2 })).status, 201);
    assert.equal((await mk('testimonials', { items: [{ author: 'Ana', text: 'Otimo', rating: 5 }] }, 'product_below')).status, 201); assert.equal((await mk('countdown', { label: 'Oferta acaba em', endsAt: '2030-01-01T00:00:00Z' })).status, 201); assert.equal((await mk('product_carousel', { skus: ['SKU-A'] }, 'home_bottom')).status, 201);
    const pub = J(await a.call('GET', '/api/public/shop/loja-m/widgets?placement=home_top')); assert.equal(pub.items.length, 2); const bar = pub.items.find((x) => x.type === 'announcement_bar'); assert.ok(bar.html.includes('&quot;gratis&quot; &amp; rapido')); assert.ok(!/<script/i.test(JSON.stringify(pub)));
    const foot = J(await a.call('GET', '/api/public/shop/loja-m/widgets?placement=footer')); assert.match(foot.items.find((x) => x.type === 'whatsapp_button').html, /https:\/\/wa\.me\/5511999998888\?text=Ola%20%26%20ola/);
    assert.equal((await C('PUT', `widgets/${w1.json.id}`, { enabled: false })).status, 200); assert.equal(J(await a.call('GET', '/api/public/shop/loja-m/widgets?placement=home_top')).items.length, 1);
    assert.equal((await C('DELETE', `widgets/${w1.json.id}`, undefined, U)).status, 404);
  } finally { await a.close(); }
});

test('[EXT-01] importacao por extensao: consentimento, token unico/temporario, validacao, staging, revisao, duplicados; pacote da extensao sem permissoes amplas', async () => {
  const { a, T, U, sid, C, allow } = await setup('business');
  try {
    
    assert.equal((await C('POST', 'import/extension/pairings', { ownerAuthorized: true })).status, 400, 'sem consentimento completo');
    const pr = await C('POST', 'import/extension/pairings', { ownerAuthorized: true, termsAccepted: true, sourceLabel: 'Minha loja antiga', ttlMinutes: 30 }); assert.equal(pr.status, 201); const hdr = { authorization: `Bearer ${pr.json.token}` };
    const sub = (items, h = hdr, body = {}) => a.call('POST', '/api/public/import/extension/submit', { headers: h, body: { schemaVersion: 1, consent: { ownerAuthorized: true }, items, ...body } });
    assert.equal((await sub([{}], {})).status, 404); assert.equal((await sub([{}], { authorization: 'Bearer ext_' + '0'.repeat(48) })).status, 404);
    assert.equal((await sub([{ sourceUrl: 'http://x.com/p', title: 't', price: '10' }])).status, 400); assert.equal((await sub([{ sourceUrl: 'https://old.example.com/p1', title: 'Tenis', price: '1x' }])).status, 400);
    assert.equal((await sub([{ sourceUrl: 'https://old.example.com/p1', title: 'Tenis' }], hdr, { consent: {} })).status, 400);
    const ok = await sub([{ sourceUrl: 'https://old.example.com/p1', title: '<b>Tenis</b> Azul', description: '<script>x</script>Confortavel', price: '199,90', sku: 'TEN-1', images: ['https://cdn.old.example.com/a.jpg'] }, { sourceUrl: 'https://old.example.com/p2', title: 'Bone', price: 4990, sku: 'SKU' }]); assert.equal(ok.status, 202); assert.equal(ok.json.staged, 2);
    const st = J(await C('GET', 'import/extension/staging')); const p1 = st.items.find((x) => x.product.sku === 'TEN-1').product; assert.equal(p1.title, 'Tenis Azul'); assert.equal(p1.priceCents, 19990); assert.ok(!p1.description.includes('<'));
    assert.equal(a.db.prepare('SELECT COUNT(*) n FROM products WHERE store_id=? AND sku=?').get(sid, 'TEN-1').n, 0, 'staging nao cria produto');
    const cm = J(await C('POST', 'import/extension/commit', {})); assert.deepEqual(cm, { imported: 1, duplicate: 1, rejected: 0 }); assert.equal(a.db.prepare("SELECT status, (SELECT stock FROM variants v WHERE v.product_id=p.id) stock FROM products p WHERE store_id=? AND sku='TEN-1'").get(sid).status, 'draft');
    assert.equal((await C('POST', `import/extension/pairings/${pr.json.id}/revoke`)).status, 201); assert.equal((await sub([{ sourceUrl: 'https://old.example.com/p3', title: 'x', price: '1' }])).status, 404);
    const pr2 = await C('POST', 'import/extension/pairings', { ownerAuthorized: true, termsAccepted: true, ttlMinutes: 5 }); a.clock.t += 6 * 60_000; assert.equal((await sub([{ sourceUrl: 'https://old.example.com/p3', title: 'x', price: '1' }], { authorization: `Bearer ${pr2.json.token}` })).status, 404, 'expirado');
    const m = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8')); assert.equal(m.manifest_version, 3); assert.deepEqual(m.host_permissions, []); assert.ok(!m.permissions.includes('tabs') && !m.permissions.includes('webRequest') && !m.permissions.includes('cookies'));
    const js = fs.readFileSync(new URL('../extension/popup.js', import.meta.url), 'utf8'); assert.ok(!/setInterval|MutationObserver|document\.cookie|localStorage/.test(js)); assert.match(js, /addEventListener\('click'/);
  } finally { await a.close(); }
});

test('[ADS-01] publicidade patrocinada interna: revisao, impressao/clique deduplicados, anunciante nao conta, cobranca so simulada e inativa sem parametro; exclusividade por plano (Q28)', async () => {
  const { a, M, T, U, sid, sid2, C } = await setup('plus');
  try {
    const man = { scopes: ['orders.read'], privacyUrl: 'https://dev.example.com/privacidade' };
    const mk = async (slug, extra = {}) => { const l = await C('POST', 'market/listings', { kind: 'app', slug, name: slug, manifest: { ...man, ...extra } }); assert.equal(l.status, 201, JSON.stringify(l.json)); await C('POST', `market/listings/${l.json.id}/submit`); await a.call('POST', `/api/master/market/listings/${l.json.id}/review`, { token: M, body: { decision: 'approve' } }); return l.json.id; };
    const id1 = await mk('app-patrocinado'); const id2 = await mk('app-normal'); const idEx = await mk('app-business', { minPlan: 'business' });
    assert.equal((await C('POST', `market/listings/${idEx}/acquire`, {}, U, sid2)).status, 403, 'plus < business (exclusividade por plano)');
    assert.equal((await C('POST', 'ads/campaigns', { listingId: id1, maxClicks: 2 }, U, sid2)).status, 400, 'so o dono anuncia');
    const camp = await C('POST', 'ads/campaigns', { listingId: id1, maxClicks: 2 }); assert.equal(camp.status, 201); assert.equal(camp.json.status, 'submitted');
    assert.equal(J(await C('GET', 'market/catalog?kind=app', undefined, U, sid2)).items.some((x) => x.sponsored), false, 'nao revisada nao aparece');
    assert.equal((await a.call('POST', `/api/master/ads/campaigns/${camp.json.id}/review`, { token: T, body: { decision: 'approve' } })).status, 403);
    assert.equal((await a.call('POST', `/api/master/ads/campaigns/${camp.json.id}/review`, { token: M, body: { decision: 'approve' } })).status, 201);
    const cat = J(await C('GET', 'market/catalog?kind=app', undefined, U, sid2)).items; assert.equal(cat[0].id, id1); assert.equal(cat[0].sponsored, true); J(await C('GET', 'market/catalog?kind=app', undefined, U, sid2));
    assert.equal(a.db.prepare('SELECT impressions FROM ad_campaigns WHERE id=?').get(camp.json.id).impressions, 1, 'impressao deduplicada por dia');
    assert.equal(J(await C('GET', 'market/catalog?kind=app')).items.some((x) => x.sponsored), false, 'anunciante nao ve o proprio anuncio');
    assert.equal(J(await C('POST', `market/listings/${id1}/click`, {}, T)).counted, false, 'clique do proprio anunciante');
    const c1 = J(await C('POST', `market/listings/${id1}/click`, {}, U, sid2)); assert.equal(c1.counted, true); assert.equal(c1.simulatedCents, null, 'sem parametro: nada cobrado');
    assert.equal(J(await C('POST', `market/listings/${id1}/click`, {}, U, sid2)).counted, false, 'duplicado no dia');
    const d = J(await a.call('POST', '/api/master/commercial/params', { token: M, body: { source: 'advertising', kind: 'unit_price', value: 75 } })); await a.call('POST', `/api/master/commercial/params/${d.id}/approve`, { token: M, body: { ownerDecisionRef: 'decisao do proprietario (teste)' } });
    a.db.prepare("UPDATE ad_events SET day='2000-01-01' WHERE kind='click'").run(); const c2 = J(await C('POST', `market/listings/${id1}/click`, {}, U, sid2)); assert.equal(c2.simulatedCents, 75);
    assert.equal(a.db.prepare("SELECT status FROM ad_campaigns WHERE id=?").get(camp.json.id).status, 'exhausted'); assert.equal(a.db.prepare("SELECT SUM(amount_cents) s FROM revenue_entries WHERE source='advertising' AND store_id=?").get(sid).s, 75);
    void id2;
  } finally { await a.close(); }
});
