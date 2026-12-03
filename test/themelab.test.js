import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { bootApi } from './api-helper.js';
import { analyzeHtml } from '../src/themelab.js';

const crc = (b) => zlib.crc32(b);
function zip(files) {
  const loc = []; const cd = []; let off = 0;
  for (const [n, d] of Object.entries(files)) { const name = Buffer.from(n); const data = Buffer.from(d); const comp = zlib.deflateRawSync(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc(data), 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc(data), 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    loc.push(h, name, comp); cd.push(c, name); off += 30 + name.length + comp.length; }
  const cdb = Buffer.concat(cd); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cd.length / 2, 8); e.writeUInt16LE(cd.length / 2, 10); e.writeUInt32LE(cdb.length, 12); e.writeUInt32LE(off, 16); return Buffer.concat([...loc, cdb, e]);
}
const sch = (o) => `<div>{{ section.settings.heading }}</div>{% for p in collection.products %}{{ p.title }}{% endfor %}\n{% schema %}${JSON.stringify(o)}{% endschema %}`;
const SHOP = {
  'LICENSE': 'MIT License\n\nCopyright (c) autor de teste',
  'layout/theme.liquid': '<html>{{ content_for_layout }}{% if settings.x %}a{% endif %}</html>',
  'sections/featured-collection.liquid': sch({ name: 'Colecao', settings: [{ id: 'heading', type: 'text', default: 'Mais vendidos' }, { id: 'products_to_show', type: 'range', default: 8 }] }),
  'sections/image-banner.liquid': sch({ name: 'Banner', settings: [] }), 'sections/footer.liquid': sch({ name: 'Rodape' }), 'sections/header.liquid': sch({ name: 'Cabecalho' }), 'sections/weird-widget.liquid': sch({ name: 'Raro' }),
  'templates/index.json': JSON.stringify({ sections: { banner: { type: 'image-banner', settings: { heading: '<b>Ola</b> mundo', subheading: 'Sub', button_label: 'Comprar', button_link: '/colecao' } }, feat: { type: 'featured-collection', settings: { heading: 'Destaques', products_to_show: 4, columns_desktop: 4 } }, odd: { type: 'weird-widget', settings: {} } }, order: ['banner', 'feat', 'odd'] }),
  'templates/product.json': JSON.stringify({ sections: { main: { type: 'main-product', settings: {} } }, order: ['main'] }),
  'config/settings_data.json': JSON.stringify({ current: { colors_background: '#fafafa', colors_text: '#222222', colors_accent: '#aa3300' } }),
};
const HTML = `<!doctype html><html><head><title>Loja Teste</title><meta name="viewport" content="width=device-width"><meta name="generator" content="Shopify"><style>body{font-family:'Inter',sans-serif;color:#111111;background:#ffffff}h1{font-size:2rem}.btn{background:#cc3300}@media (max-width:700px){h1{font-size:1.5rem}}</style></head>
<body><header class="site-header"><nav><a href="/">Inicio</a><a href="/p">Produtos</a></nav></header><main><section class="hero-banner"><h1>Titulo</h1><img src="a.png"></section><section class="product-grid"><h2>Produtos</h2><button>Comprar</button><p>R$ 10,00</p></section><section class="faq"><h2>FAQ</h2></section></main><footer>rodape</footer></body></html>`;

test('[ANA-01] analisador: estrutura, tipografia, paleta, responsividade, comercio, acessibilidade e tecnologia observavel', () => {
  const a = analyzeHtml(HTML);
  assert.equal(a.structure.title, 'Loja Teste'); assert.deepEqual(a.structure.landmarks.sort(), ['footer', 'header', 'main', 'nav']); assert.equal(a.structure.h1Count, 1);
  assert.deepEqual(a.structure.sections.map((s) => s.kind), ['hero', 'product-grid', 'faq']); assert.equal(a.typography.families[0].name, 'Inter'); assert.ok(a.typography.sizes.includes('2rem'));
  assert.ok(a.palette.colors.some((c) => c.hex === '#cc3300')); assert.deepEqual(a.responsiveness.mediaBreakpoints, [700]); assert.equal(a.responsiveness.viewportMeta, true);
  assert.equal(a.commerce.buyButtons, 1); assert.equal(a.commerce.priceMentions, 1); assert.equal(a.accessibility.imagesWithoutAlt, 1); assert.match(a.technologies[0], /generator: Shopify/);
});
test('[ANA-02] API do analisador: exige origem e base de direitos, registra evidencias/limites, nao copia material de terceiros, isola organizacoes', async () => {
  const a = await bootApi();
  try {
    const m = await a.login('member-a'); const v = await a.login('viewer-a'); const o = await a.login('owner-b');
    const body = { label: 'Demo autorizada', origin: 'https://demo.exemplo.test/loja', rights: { basis: 'authorized-demo', evidence: 'e-mail de autorizacao de 2026-01-10' }, html: HTML };
    assert.equal((await a.call('POST', '/api/theme-lab/analyses', { token: v, body })).status, 403);
    for (const bad of [{ ...body, rights: { basis: 'copiar', evidence: 'xxxxxxxx' } }, { ...body, rights: { basis: 'own', evidence: '' } }, { ...body, origin: 'ftp://x' }, { ...body, html: 'curto' }]) assert.equal((await a.call('POST', '/api/theme-lab/analyses', { token: m, body: bad })).status, 400);
    const r = await a.call('POST', '/api/theme-lab/analyses', { token: m, body }); assert.equal(r.status, 201);
    assert.equal(r.json.reuse.copyAssetsOrCode, false); assert.match(r.json.reuse.note, /NAO podem ser copiados/); assert.match(r.json.provenance.contentSha256, /^[0-9a-f]{64}$/); assert.ok(r.json.limitations.length >= 3);
    const own = await a.call('POST', '/api/theme-lab/analyses', { token: m, body: { ...body, label: 'Propria', rights: { basis: 'own', evidence: 'criado pela equipe' } } }); assert.equal(own.json.reuse.copyAssetsOrCode, true);
    assert.equal((await a.call('GET', `/api/theme-lab/analyses/${r.json.id}`, { token: o })).status, 404); assert.equal((await a.call('GET', '/api/theme-lab/analyses', { token: m })).json.items.length, 2);
  } finally { await a.close?.(); }
});
test('[GEN-01] gerador manual: tema valido e editavel, versoes, paleta com contraste corrigido, referencias so contribuem a ordem de secoes, IA bloqueada sem chave e nunca apresentada como IA', async () => {
  const a = await bootApi();
  try {
    const m = await a.login('member-a'); const g = (body) => a.call('POST', '/api/theme-lab/generate', { token: m, body });
    const ana = await a.call('POST', '/api/theme-lab/analyses', { token: m, body: { label: 'Ref', origin: 'local:fixture', rights: { basis: 'own', evidence: 'fixture propria' }, html: HTML } });
    const r = await g({ name: 'Tema Moda', segment: 'moda', briefing: 'Roupas casuais para jovens', audience: 'jovens 18-30', style: 'editorial', brand: { name: 'Fio', fg: '#cccccc', bg: '#ffffff', accent: '#ffee00' }, catalog: { categories: ['Camisetas', 'Calças'] }, components: ['lookbook', 'mega-menu'], references: [ana.json.id] });
    assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.generator.ai, false); assert.match(r.json.generator.note, /Nao e inteligencia artificial/); assert.ok(r.json.accessibilityFixes.length >= 2);
    assert.match(r.json.inputsUsed.referencesUsed[0].borrowed, /apenas ordem/);
    const t = await a.call('GET', `/api/studio/themes/${r.json.themeId}`, { token: m }); assert.equal(t.status, 200); assert.equal(t.json.theme.pages.length, 8); assert.equal(t.json.theme.tokens.colors.fg, '#111111');
    assert.ok(t.json.theme.pages.find((p) => p.type === 'product').sections.some((s) => s.type === 'size-table')); assert.ok(t.json.theme.pages[0].sections.some((s) => s.type === 'lookbook'));
    assert.deepEqual(t.json.theme.pages[0].sections.filter((s) => ['hero', 'product-grid', 'faq'].includes(s.type)).map((s) => s.type), ['hero', 'product-grid', 'faq']);
    const pv = await a.call('POST', `/api/studio/themes/${r.json.themeId}/preview`, { token: m, body: { route: '/produto' } }); assert.equal(pv.status, 200);
    const ai = await g({ name: 'Com IA', segment: 'moda', useAi: true }); assert.equal(ai.status, 503); assert.equal(ai.json.error?.code ?? ai.json.code, 'AI_UNAVAILABLE');
    for (const bad of [{ name: 'X', segment: 'nada' }, { name: 'X', segment: 'moda', style: 'zzz' }, { name: 'X', segment: 'moda', pages: ['home', 'hack'] }, { name: 'X', segment: 'moda', components: ['inexistente'] }]) assert.equal((await g(bad)).status, 400);
  } finally { await a.close?.(); }
});
test('[CNV-01] conversor Liquid: pacote ZIP licenciado -> tema Tentacle parcial com diagnosticos honestos; quarentena sem licenca bloqueia; rejeitado nunca converte', async () => {
  const a = await bootApi();
  try {
    const m = await a.login('member-a'); const o = await a.login('owner-a'); await a.mfa(o, 'owner-a');
    const imp = (name, files) => a.call('POST', '/api/theme-imports', { token: m, body: { name, dataBase64: zip(files).toString('base64') } });
    const noLic = Object.fromEntries(Object.entries(SHOP).filter(([k]) => k !== 'LICENSE')); const q = await imp('Sem licenca', noLic); assert.equal(q.json.verdict, 'quarantine');
    assert.equal((await a.call('POST', `/api/theme-imports/${q.json.id}/convert`, { token: m, body: { adapter: 'liquid' } })).status, 409);
    const ok = await imp('Shopify proprio', SHOP); assert.equal(ok.json.verdict, 'scanned'); assert.equal(ok.json.platform, 'shopify');
    const c = await a.call('POST', `/api/theme-imports/${ok.json.id}/convert`, { token: m, body: { adapter: 'liquid' } }); assert.equal(c.status, 201, JSON.stringify(c.json));
    assert.equal(c.json.status, 'converted_partial'); assert.match(c.json.statement, /PARCIAL/); assert.equal(c.json.stats.mapped, 3); assert.equal(c.json.stats.unmapped, 1); assert.equal(c.json.stats.liquid.loops >= 2, true);
    const codes = c.json.diagnostics.map((d) => d.code); for (const k of ['UNMAPPED_SECTION', 'LAYOUT_LIQUID_NOT_EXECUTED', 'ASSETS_NOT_COPIED']) assert.ok(codes.includes(k), k);
    const t = (await a.call('GET', `/api/studio/themes/${c.json.themeId}`, { token: m })).json.theme; const home = t.pages.find((p) => p.type === 'home');
    assert.equal(home.sections.find((s) => s.type === 'hero').props.title, 'Ola mundo'); assert.equal(home.sections.find((s) => s.type === 'product-grid').props.limit, 4); assert.equal(t.tokens.colors.accent, '#aa3300'); assert.ok(t.pages.some((p) => p.type === 'product' && p.sections.some((s) => s.type === 'product-detail')));
    assert.equal((await a.call('POST', `/api/studio/themes/${c.json.themeId}/preview`, { token: m, body: { route: '/' } })).status, 200);
    // twig / stencil: so inventario
    const tw = await imp('Twig', { LICENSE: 'MIT License', 'templates/home.twig': '{% extends "base.twig" %}{% for p in products %}{{ p }}{% endfor %}' }); const ct = await a.call('POST', `/api/theme-imports/${tw.json.id}/convert`, { token: m, body: { adapter: 'twig' } });
    assert.equal(ct.json.status, 'inventory_only'); assert.equal(ct.json.themeId, null); assert.equal(ct.json.stats.constructs.for, 1); assert.equal(ct.json.adapterState.state, 'inventory_only');
    // html estatico
    const ht = await imp('HTML', { LICENSE: 'MIT License', 'index.html': HTML }); const ch = await a.call('POST', `/api/theme-imports/${ht.json.id}/convert`, { token: m, body: { adapter: 'html' } }); assert.equal(ch.json.status, 'converted_partial'); assert.ok(ch.json.diagnostics.some((d) => d.code === 'HEURISTIC_MAPPING'));
    // rejeitado e adaptador invalido
    const rj = await imp('Ruim', { ...SHOP, '../x': '1' }); assert.equal(rj.json.verdict, 'rejected'); assert.equal((await a.call('POST', `/api/theme-imports/${rj.json.id}/convert`, { token: m, body: { adapter: 'liquid' } })).status, 409);
    assert.equal((await a.call('POST', `/api/theme-imports/${ok.json.id}/convert`, { token: m, body: { adapter: 'tentacle' } })).status, 400); assert.equal((await a.call('GET', `/api/theme-imports/${ok.json.id}/conversions`, { token: m })).json.items.length, 1);
    const sem = await imp('Sem templates', { LICENSE: 'MIT License', 'sections/a.liquid': 'x' }); assert.equal((await a.call('POST', `/api/theme-imports/${sem.json.id}/convert`, { token: m, body: { adapter: 'liquid' } })).status, 409);
  } finally { await a.close?.(); }
});

test('[FAM-01] familias premium autorais: 4 segmentos, composicoes distintas (nao so cores), contraste AA, 8 paginas, preview renderiza em desktop e mobile, aprovacao estetica pendente', async () => {
  const a = await bootApi();
  try {
    const m = await a.login('member-a'); const o = await a.login('owner-a'); await a.mfa(o, 'owner-a');
    const list = (await a.call('GET', '/api/theme-lab/families', { token: m })).json.items; assert.equal(list.length, 4); assert.ok(list.every((f) => f.ownerApproval === 'pendente' && f.status === 'proposta' && f.contrast.text >= 4.5 && f.contrast.button >= 4.5), JSON.stringify(list.map((f) => f.contrast)));
    assert.ok(list.every((f) => f.notReused.includes('Atelier Âmbar')));
    const homes = []; const seg = new Set();
    for (const f of list) {
      const r = await a.call('POST', `/api/theme-lab/families/${f.id}/instantiate`, { token: m, body: {} }); assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.pages.length, 8); assert.equal(r.json.brand.fictitious, true); seg.add(f.segment);
      const t = (await a.call('GET', `/api/studio/themes/${r.json.themeId}`, { token: m })).json; homes.push(t.theme.pages[0].sections.map((s) => s.type).join(','));
      for (const route of ['/', '/colecao', '/produto', '/busca', '/carrinho', '/checkout', '/sobre', '/conta']) { const pv = await a.call('POST', `/api/studio/themes/${r.json.themeId}/preview`, { token: m, body: { route } }); assert.equal(pv.status, 200, `${f.id} ${route}`); assert.ok(pv.json.html.length > 200); }
      assert.equal(t.visualStatus, 'proposta');
      assert.equal((await a.call('POST', `/api/studio/themes/${r.json.themeId}/visual`, { token: m, body: { status: 'aprovado' } })).status, 403, 'aprovacao estetica e do proprietario com MFA');
    }
    assert.equal(new Set(homes).size, 4, 'composicoes de home distintas'); assert.equal(seg.size, 4);
    assert.equal((await a.call('POST', '/api/theme-lab/families/inexistente/instantiate', { token: m, body: {} })).status, 404);
  } finally { await a.close?.(); }
});
