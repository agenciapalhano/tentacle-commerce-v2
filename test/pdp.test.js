import { seedPlan } from './seed-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { COMPONENTS, CATEGORIES, componentRegistry, validateTheme, renderPage, skeletonTheme } from '../src/theme-schema.js';

const J = (r) => r.json;
async function setup(plan = 'essential') {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja PDP', environment: 'sandbox' } })).id; if (plan && plan !== 'free') seedPlan(a.db, sid, plan);
  const mk = (sku, title, cat, vs) => a.call('POST', `/api/stores/${sid}/products`, { token: T.member, body: { sku, title, priceCents: 5990, category: cat, status: 'active', description: 'Descricao real', variants: vs } });
  assert.equal((await mk('CAM', 'Camiseta', 'moda', [{ sku: 'CAM-P', option: 'P', priceCents: 5990, stock: 5 }, { sku: 'CAM-M', option: 'M', priceCents: 6490, stock: 0 }])).status, 201);
  assert.equal((await mk('BON', 'Bone', 'moda', [{ sku: 'BON-U', option: 'U', priceCents: 3990, stock: 9 }])).status, 201);
  assert.equal((await mk('TEN', 'Tenis', 'calcados', [{ sku: 'TEN-40', option: '40', priceCents: 29990, stock: 2 }])).status, 201);
  const pdp = (m, p, body, t = T.member) => a.call(m, `/api/stores/${sid}/pdp${p}`, { token: t, body });
  const mob = (m, p, body, t = T.member) => a.call(m, `/api/stores/${sid}/mobile${p}`, { token: t, body });
  return { a, T, sid, pdp, mob };
}

test('[LIB-01] Section Library: >=55 componentes, todos com versao, categoria, schema e render sem erro; propriedades invalidas rejeitadas', () => {
  const reg = componentRegistry(); assert.ok(reg.length >= 55, `componentes: ${reg.length}`);
  for (const c of reg) { assert.match(c.version, /^\d+\.\d+\.\d+$/); assert.ok(c.category, c.type); assert.ok(c.propsSchema && c.platforms.length, c.type); }
  const need = ['header', 'footer', 'mega-menu', 'hero', 'carousel', 'product-grid', 'category-grid', 'product-card', 'gallery', 'lookbook', 'search-filters', 'quick-view', 'quick-add', 'reviews', 'testimonials', 'promo-banner', 'trust-badges', 'faq', 'contact-form', 'cta-band', 'editorial', 'mini-cart', 'cart-summary', 'checkout-fields', 'b2b-quote-form', 'b2b-price-table'];
  for (const n of need) assert.ok(COMPONENTS[n], n);
  const keys = Object.keys(COMPONENTS); const page = { schemaVersion: '1', pages: [0, 1].map((k) => ({ route: `/x${k}`, type: 'content', sections: keys.filter((_, i) => i % 2 === k).map((t, i) => ({ id: `s${i}`, type: t, props: {} })) })) };
  const dat = { products: [{ title: 'P', sku: 'A', priceCents: 100, variants: [{ sku: 'A', option: 'U' }] }], currency: 'BRL' }; assert.ok(renderPage(page, '/x0', dat).html.length > 1000 && renderPage(page, '/x1', dat).html.length > 1000);
  assert.throws(() => validateTheme({ schemaVersion: '1', pages: [{ route: '/x', type: 'content', sections: [{ id: 'a', type: 'hero', props: { nope: 1 } }] }] }), /props\.nope/);
  assert.ok(CATEGORIES.includes('b2b') && CATEGORIES.includes('checkout'));
});
test('[LIB-02] depoimentos e selos so aparecem com verificacao/comprovacao; XSS escapado; formularios sao estrutura nao interativa', () => {
  const r = (type, props) => renderPage({ schemaVersion: '1', pages: [{ route: '/x', type: 'content', sections: [{ id: 'a', type, props }] }] }, '/x', {}).html;
  const t = r('testimonials', { items: [{ quote: 'inventado', author: 'X', verified: false }, { quote: '<script>alert(1)</script>ok', author: 'Y', verified: true }] }); assert.doesNotMatch(t, /inventado/); assert.doesNotMatch(t, /<script/); assert.match(t, /verificado/);
  assert.match(r('trust-badges', { items: [{ title: 'Selo sem prova', text: 't' }] }), /exigem comprovação/);
  assert.match(r('contact-form', { fields: [{ name: 'e', label: 'E-mail', kind: 'email', required: true }] }), /data-ts-interactive="false"/);
  assert.equal(componentRegistry().find((c) => c.type === 'contact-form').interactive, false);
});

test('[PDP-01] salvar/ativar/rollback por escopo; precedencia produto > categoria > padrao; MFA para ativar; RBAC; isolamento', async () => {
  const { a, T, pdp, sid } = await setup();
  try {
    assert.equal((await pdp('POST', '', { config: { layout: 'moda' } }, T.viewer)).status, 403);
    const d1 = await pdp('POST', '', { config: { layout: 'moda' } }); assert.equal(d1.status, 201); assert.equal(J(d1).version, 1);
    assert.equal((await pdp('POST', '/activate', { version: 1 })).status, 403, 'ativar exige papel e MFA');
    assert.equal((await pdp('POST', '/activate', { version: 1 }, T.owner)).status, 200);
    const mod = J(await pdp('GET', '/render?sku=CAM')); assert.equal(mod.resolved.scope, 'default:*'); assert.match(mod.html, /Tabela de medidas/);
    const cat = await pdp('POST', '', { scopeType: 'category', scopeKey: 'calcados', config: { layout: 'eletronicos' } }); assert.equal(cat.status, 201);
    await pdp('POST', '/activate', { scopeType: 'category', scopeKey: 'calcados', version: 1 }, T.owner);
    assert.equal(J(await pdp('GET', '/render?sku=TEN')).resolved.scope, 'category:calcados'); assert.equal(J(await pdp('GET', '/render?sku=BON')).resolved.scope, 'default:*');
    await pdp('POST', '', { scopeType: 'product', scopeKey: 'TEN', config: { layout: 'b2b' } }); await pdp('POST', '/activate', { scopeType: 'product', scopeKey: 'TEN', version: 1 }, T.owner);
    assert.equal(J(await pdp('GET', '/render?sku=TEN')).resolved.scope, 'product:TEN');
    // nova versao do padrao + rollback
    const v2 = J(await pdp('POST', '', { config: { layout: 'casa' } })); assert.equal(v2.version, 2); await pdp('POST', '/activate', { version: 2 }, T.owner); assert.match(J(await pdp('GET', '/render?sku=CAM')).html, /Dimensões/);
    assert.equal((await pdp('POST', '/rollback', {}, T.owner)).status, 200); assert.match(J(await pdp('GET', '/render?sku=CAM')).html, /Tabela de medidas/); assert.equal((await pdp('POST', '/rollback', {}, T.owner)).status, 409);
    assert.equal(J(await pdp('GET', '')).versions.length, 4);
    assert.equal((await pdp('GET', '', null, T.other)).status, 404);
  } finally { await a.close?.(); }
});
test('[PDP-02] pagina usa dados REAIS: variantes, estoque, frete por CEP, JSON-LD com disponibilidade, SEO, avaliacoes aprovadas e recomendacoes da categoria', async () => {
  const { a, T, sid, pdp } = await setup();
  try {
    await pdp('POST', '', { config: { layout: 'cosmeticos', seo: { titleTemplate: '{title} — {store}' } } }); await pdp('POST', '/activate', { version: 1 }, T.owner);
    const r = J(await pdp('GET', '/render?sku=CAM&cep=01310100&qty=2'));
    assert.match(r.html, /Camiseta/); assert.match(r.html, />P</); assert.match(r.html, />M</); assert.equal(r.stock, 5); assert.equal(r.availability, 'Em estoque');
    assert.equal(r.meta.title, 'Camiseta — Loja PDP'); assert.deepEqual(r.recommendations, ['BON']);
    assert.equal(r.shipping.source, 'fixture'); assert.match(r.html, /Frete para 01310100/); assert.match(r.html, /fixture local/);
    const offers = r.structuredData.offers; assert.equal(offers.find((o) => o.sku === 'CAM-M').availability, 'https://schema.org/OutOfStock'); assert.equal(offers.find((o) => o.sku === 'CAM-P').availability, 'https://schema.org/InStock');
    assert.equal(r.structuredData.aggregateRating, undefined);
    // estoque muda no motor => pagina muda
    await a.call('POST', `/api/stores/${sid}/stock`, { token: T.member, body: { sku: 'CAM-M', delta: 4, eventId: 'e1' } });
    assert.equal(J(await pdp('GET', '/render?sku=CAM')).stock, 9);
    assert.equal((await pdp('GET', '/render?sku=CAM&cep=abc')).status, 400); assert.equal((await pdp('GET', '/render?sku=NAO')).status, 404); assert.equal((await pdp('GET', '/render?sku=CAM&device=tv')).status, 400);
    // draft nao persiste
    const dr = await pdp('POST', '/draft', { sku: 'CAM', config: { layout: 'alimentos' } }); assert.equal(dr.status, 200); assert.equal(J(dr).resolved.scope, 'rascunho'); assert.equal(J(await pdp('GET', '')).versions.length, 1);
  } finally { await a.close?.(); }
});
test('[PDP-03] permissoes por plano: Free so escolhe layout (visual.basic); secoes proprias exigem Essential+; JSON-LD pode ser desligado; configuracao malformada rejeitada', async () => {
  const { a, pdp } = await setup('free');
  try {
    assert.equal((await pdp('POST', '', { config: { layout: 'moda' } })).status, 201);
    const custom = await pdp('POST', '', { config: { sections: [{ id: 'a', type: 'hero', props: {} }] } }); assert.equal(custom.status, 403); assert.equal(J(custom).detail?.capability ?? 'visual.full', 'visual.full');
  } finally { await a.close?.(); }
  const b = await setup('essential');
  try {
    assert.equal((await b.pdp('POST', '', { config: { sections: [{ id: 'a', type: 'product-detail', props: {} }], seo: { jsonLd: false } } })).status, 201);
    assert.equal(J(await b.pdp('POST', '/draft', { sku: 'CAM', config: { sections: [{ id: 'a', type: 'product-detail', props: {} }], seo: { jsonLd: false } } })).structuredData, null);
    for (const bad of [{ layout: 'inexistente' }, { sections: [{ id: 'a', type: 'nope', props: {} }] }, { layout: 'moda', seo: { titleTemplate: '<b>x' } }]) assert.equal((await b.pdp('POST', '', { config: bad })).status, 400);
    assert.equal((await b.pdp('POST', '', { scopeType: 'category', scopeKey: '../x', config: { layout: 'moda' } })).status, 400);
  } finally { await b.a.close?.(); }
});

test('[MOB-01] Mobile Studio: configuracao versionada/ativada/revertida; aplica-se ao mesmo motor (ordem, visibilidade, galeria, CTA fixo, modelo de checkout)', async () => {
  const { a, T, pdp, mob } = await setup();
  try {
    await pdp('POST', '', { config: { layout: 'moda' } }); await pdp('POST', '/activate', { version: 1 }, T.owner);
    const desk = J(await pdp('GET', '/render?sku=CAM&device=desktop')); assert.doesNotMatch(desk.html, /mob-sticky/); assert.equal(desk.viewport.width, 1280);
    assert.equal((await mob('POST', '', { config: { fontScale: 9 } })).status, 400); assert.equal((await mob('POST', '', { config: { components: { naoexiste: {} } } })).status, 400);
    const v1 = await mob('POST', '', { config: { fontScale: 1.125, spacingScale: 0.75, menu: 'bottom-bar', components: { 'size-table': { hidden: true }, 'buy-together': { hidden: true } }, buyButton: { sticky: true, label: 'Levar agora' } } }); assert.equal(v1.status, 201);
    assert.equal((await mob('POST', '/activate', { version: 1 })).status, 403); assert.equal((await mob('POST', '/activate', { version: 1 }, T.owner)).status, 200);
    const m1 = J(await pdp('GET', '/render?sku=CAM&device=mobile')); assert.equal(m1.viewport.width, 390); assert.doesNotMatch(m1.html, /Tabela de medidas/); assert.doesNotMatch(m1.html, /Compre junto/); assert.match(m1.css, /font-size:18px/); assert.match(m1.html, /Levar agora/);
    assert.match(J(await pdp('GET', '/render?sku=CAM&device=desktop')).html, /Tabela de medidas/, 'desktop intacto');
    await mob('POST', '', { config: { fontScale: 1, components: { reviews: { order: 0 } }, buyButton: { sticky: false } } }); await mob('POST', '/activate', { version: 2 }, T.owner);
    const m2 = J(await pdp('GET', '/render?sku=CAM&device=mobile')); assert.match(m2.html, /Tabela de medidas/); assert.ok(m2.html.indexOf('Avaliações') < m2.html.indexOf('Camiseta'));
    assert.doesNotMatch(m2.html, /mob-sticky/);
    assert.equal((await mob('POST', '/rollback', {}, T.owner)).status, 200); assert.equal(J(await mob('GET', '')).active, 1); assert.equal((await mob('POST', '/rollback', {}, T.owner)).status, 409);
    assert.equal(J(await mob('GET', '')).versions.length, 2);
  } finally { await a.close?.(); }
});
test('[MOB-02] tema completo em mobile: ordem por dispositivo, visibilidade, breakpoint e escala tipografica no CSS', () => {
  const t = skeletonTheme(); t.pages[0].sections.find((s) => s.id === 'h-ben').responsive = { mobile: { props: {}, order: 0 } }; t.pages[0].sections.find((s) => s.id === 'h-hero').visibility = { desktop: true, mobile: false }; t.tokens = { mobile: { breakpoint: 600, fontScale: 1.2 } };
  const m = renderPage(t, '/', { products: [] }, { device: 'mobile' }); const d = renderPage(t, '/', { products: [] }, { device: 'desktop' });
  assert.doesNotMatch(m.html, /Título da home/); assert.match(d.html, /Título da home/); assert.ok(m.html.indexOf('Compra segura') < m.html.indexOf('Início')); assert.match(m.css, /max-width:600px/); assert.match(m.css, /font-size:19\.2px/);
  assert.equal(validateTheme(t).theme.pages[0].sections.find((s) => s.id === 'h-ben').responsive.mobile.order, 0);
});
