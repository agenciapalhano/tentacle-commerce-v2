// Schema canonico de tema Tentacle (R03 secao 6), registro de componentes e renderizador.
// - Nenhum codigo executavel em props; URLs passam por allowlist; todo HTML gerado passa pelo mesmo higienizador do construtor.
// - Validacao feita no servidor (e reaplicada na renderizacao). Sem dependencias externas (Zod/AJV nao instalados: validador proprio).
import crypto from 'node:crypto';
import { cleanPage, safeUrl } from './builder.js';
import { EXTRA, CATEGORIES } from './sections.js';

export const SCHEMA_VERSION = '1';
export const PAGE_TYPES = Object.freeze(['home', 'collection', 'product', 'cart', 'checkout', 'search', 'content', 'account']);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (cents, cur = 'BRL') => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: cur }).format((cents ?? 0) / 100);
const url = (u) => (typeof u === 'string' && safeUrl(u, { image: true }) ? u : '#');

// ---------- componentes (type, propsSchema, capacidades exigidas, renderer) ----------
const S = (max = 200, def = '') => ({ type: 'string', max, def });
const N = (min, max, def) => ({ type: 'number', min, max, def });
const E = (values, def) => ({ type: 'enum', values, def });
const BOOL = (def = true) => ({ type: 'boolean', def });
const LIST = (item, max = 12) => ({ type: 'array', item, max, def: [] });
const productsOf = (data, props, limit) => (data.products ?? []).slice(0, limit ?? props.limit ?? 4);
const card = (p, cur) => `<article class="pc"><div class="pc-img" role="img" aria-label="${esc(p.title)}"></div><h3>${esc(p.title)}</h3><p class="pc-price">${money(p.priceCents, cur)}</p><button type="button">Comprar</button></article>`;

const BASE = {
  header: { props: { brand: S(60, 'Minha marca'), links: LIST({ label: S(40), href: S(200, '#') }, 8), sticky: BOOL(true), showSearch: BOOL(true), showCart: BOOL(true) }, caps: [],
    render: (p) => `<header class="sec hd${p.sticky ? ' sticky' : ''}"><strong class="brand">${esc(p.brand)}</strong><nav aria-label="Principal">${(p.links ?? []).map((l) => `<a href="${esc(url(l.href))}">${esc(l.label)}</a>`).join('')}</nav>${p.showSearch ? '<span class="ico" role="img" aria-label="Busca"></span>' : ''}${p.showCart ? '<span class="ico" role="img" aria-label="Carrinho"></span>' : ''}</header>` },
  'mega-menu': { props: { columns: LIST({ title: S(40), links: LIST({ label: S(40), href: S(200, '#') }, 8) }, 6), featureTitle: S(60) }, caps: [],
    render: (p) => `<nav class="sec mega" aria-label="Categorias">${(p.columns ?? []).map((c) => `<div><h3>${esc(c.title)}</h3><ul>${(c.links ?? []).map((l) => `<li><a href="${esc(url(l.href))}">${esc(l.label)}</a></li>`).join('')}</ul></div>`).join('')}${p.featureTitle ? `<div class="feat"><strong>${esc(p.featureTitle)}</strong></div>` : ''}</nav>` },
  hero: { props: { title: S(120, 'Título principal'), subtitle: S(240), ctaLabel: S(40, 'Ver produtos'), ctaHref: S(200, '#'), align: E(['left', 'center'], 'center'), image: S(300) }, caps: [],
    render: (p) => `<section class="sec hero ${p.align === 'left' ? 'al-l' : 'al-c'}"><h1>${esc(p.title)}</h1>${p.subtitle ? `<p>${esc(p.subtitle)}</p>` : ''}<a class="btn" href="${esc(url(p.ctaHref))}">${esc(p.ctaLabel)}</a></section>` },
  'promo-banner': { props: { text: S(200, 'Frete grátis acima de um valor definido por você'), href: S(200) }, caps: [],
    render: (p) => `<section class="sec promo"><p>${p.href ? `<a href="${esc(url(p.href))}">${esc(p.text)}</a>` : esc(p.text)}</p></section>` },
  'benefits-bar': { props: { items: LIST({ title: S(50), text: S(120) }, 5) }, caps: [],
    render: (p) => `<section class="sec benefits">${(p.items ?? []).map((i) => `<div><strong>${esc(i.title)}</strong><p>${esc(i.text)}</p></div>`).join('')}</section>` },
  'product-grid': { props: { title: S(80, 'Mais vendidos'), limit: N(1, 24, 4), columns: N(1, 6, 4) }, caps: ['catalogRead'],
    render: (p, d) => `<section class="sec pg"><h2>${esc(p.title)}</h2><div class="grid c${p.columns ?? 4}">${productsOf(d, p).map((x) => card(x, d.currency)).join('') || '<p class="empty">Cadastre produtos para preencher esta vitrine.</p>'}</div></section>` },
  'collection-list': { props: { title: S(80, 'Coleções'), items: LIST({ name: S(60), href: S(200, '#') }, 12) }, caps: ['catalogRead'],
    render: (p) => `<section class="sec cl"><h2>${esc(p.title)}</h2><ul>${(p.items ?? []).map((i) => `<li><a href="${esc(url(i.href))}">${esc(i.name)}</a></li>`).join('')}</ul></section>` },
  'product-detail': { props: { showSku: BOOL(true), showStock: BOOL(true), stickyCtaMobile: BOOL(true), buyLabel: S(40, 'Adicionar ao carrinho') }, caps: ['catalogRead', 'cart'],
    render: (p, d) => { const x = (d.products ?? [])[0]; if (!x) return '<section class="sec"><p class="empty">Sem produto para exibir.</p></section>'; return `<section class="sec pdp"><div class="gal" role="img" aria-label="${esc(x.title)}"></div><div><h1>${esc(x.title)}</h1><p class="pc-price">${money(x.priceCents, d.currency)}</p>${p.showSku ? `<p class="muted">SKU ${esc(x.sku)}</p>` : ''}${(x.variants ?? []).length > 1 ? `<div class="var" role="group" aria-label="Variantes">${x.variants.map((v) => `<button type="button">${esc(v.option || v.sku)}</button>`).join('')}</div>` : ''}<button type="button" class="btn${p.stickyCtaMobile ? ' sticky-m' : ''}">${esc(p.buyLabel)}</button></div></section>`; } },
  reviews: { props: { title: S(80, 'Avaliações'), note: S(160, 'Avaliações reais de clientes, com moderação.') }, caps: [],
    render: (p) => `<section class="sec rv"><h2>${esc(p.title)}</h2><p class="muted">${esc(p.note)}</p></section>` },
  richtext: { props: { title: S(120), body: S(4000) }, caps: [],
    render: (p) => `<section class="sec rt">${p.title ? `<h2>${esc(p.title)}</h2>` : ''}<p>${esc(p.body)}</p></section>` },
  faq: { props: { title: S(80, 'Perguntas frequentes'), items: LIST({ q: S(160), a: S(600) }, 12) }, caps: [],
    render: (p) => `<section class="sec faq"><h2>${esc(p.title)}</h2>${(p.items ?? []).map((i) => `<details><summary>${esc(i.q)}</summary><p>${esc(i.a)}</p></details>`).join('')}</section>` },
  newsletter: { props: { title: S(80, 'Receba novidades'), consentText: S(240, 'Concordo em receber e-mails e posso cancelar quando quiser.') }, caps: ['webhooks'],
    render: (p) => `<section class="sec nl"><h2>${esc(p.title)}</h2><p class="muted">${esc(p.consentText)}</p></section>` },
  'cart-summary': { props: { title: S(80, 'Seu carrinho'), emptyText: S(120, 'Seu carrinho está vazio.') }, caps: ['cart'],
    render: (p) => `<section class="sec cart"><h1>${esc(p.title)}</h1><p class="empty">${esc(p.emptyText)}</p></section>` },
  'checkout-summary': { props: { title: S(80, 'Resumo da compra'), model: E(['one-step', 'one-page', 'multistep', 'express', 'minimal', 'custom'], 'one-step') }, caps: ['checkout'],
    render: (p) => `<section class="sec chk" data-model="${esc(p.model)}"><h1>${esc(p.title)}</h1><p class="muted">Valores, frete, descontos e estoque são calculados e validados no servidor.</p></section>` },
  footer: { props: { brand: S(60, 'Minha marca'), text: S(200, 'Todos os direitos reservados.'), links: LIST({ label: S(40), href: S(200, '#') }, 10) }, caps: [],
    render: (p) => `<footer class="sec ft"><p><strong>${esc(p.brand)}</strong> — ${esc(p.text)}</p><nav aria-label="Rodapé">${(p.links ?? []).map((l) => `<a href="${esc(url(l.href))}">${esc(l.label)}</a>`).join('')}</nav></footer>` },
};
const CAT0 = { header: 'cabecalho', 'mega-menu': 'navegacao', hero: 'banner', 'promo-banner': 'banner', 'benefits-bar': 'confianca', 'product-grid': 'vitrine', 'collection-list': 'vitrine', 'product-detail': 'produto', reviews: 'prova-social', richtext: 'editorial', faq: 'faq', newsletter: 'formulario', 'cart-summary': 'carrinho', 'checkout-summary': 'checkout', footer: 'rodape' };
for (const [k, c] of Object.entries(BASE)) { c.category = CAT0[k]; c.version = '1.0.0'; c.platforms = ['tentacle', 'shopify', 'nuvemshop', 'bigcommerce', 'woocommerce']; }
export const COMPONENTS = Object.freeze({ ...BASE, ...EXTRA });
export const componentRegistry = () => Object.entries(COMPONENTS).map(([type, c]) => ({ type, version: c.version, category: c.category, propsSchema: c.props, requiredCapabilities: c.caps, permissions: ['theme.edit'], exporters: ['tentacle-json'], platforms: c.platforms, responsive: true, interactive: c.interactive !== false, readsData: c.caps.length > 0 }));
export { CATEGORIES };

// ---------- validacao ----------
const bad = (m) => Object.assign(new Error(m), { code: 'BAD_REQUEST' });
function checkProp(name, spec, v, path) {
  if (v == null) return spec.def;
  if (spec.type === 'string') { if (typeof v !== 'string' || v.length > spec.max) throw bad(`${path}.${name}`); return v; }
  if (spec.type === 'number') { if (typeof v !== 'number' || !Number.isFinite(v) || v < spec.min || v > spec.max) throw bad(`${path}.${name}`); return v; }
  if (spec.type === 'boolean') { if (typeof v !== 'boolean') throw bad(`${path}.${name}`); return v; }
  if (spec.type === 'enum') { if (!spec.values.includes(v)) throw bad(`${path}.${name}`); return v; }
  if (spec.type === 'array') { if (!Array.isArray(v) || v.length > spec.max) throw bad(`${path}.${name}`); return v.map((it, i) => Object.fromEntries(Object.entries(spec.item).map(([k, sp]) => [k, checkProp(k, sp, it?.[k], `${path}.${name}[${i}]`)]))); }
  throw bad(`${path}.${name}`);
}
const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
export function validateTheme(t) {
  if (!t || typeof t !== 'object' || t.schemaVersion !== SCHEMA_VERSION) throw bad('schemaVersion');
  if (!Array.isArray(t.pages) || !t.pages.length || t.pages.length > 30) throw bad('pages');
  const tokens = { colors: { bg: '#ffffff', fg: '#111111', accent: '#1f6feb', muted: '#6b7280', ...(t.tokens?.colors ?? {}) }, font: { body: 'system-ui', heading: 'system-ui', ...(t.tokens?.font ?? {}) }, radius: Number.isFinite(t.tokens?.radius) ? Math.max(0, Math.min(32, t.tokens.radius)) : 8, mobile: { breakpoint: Number.isInteger(t.tokens?.mobile?.breakpoint) ? Math.max(320, Math.min(1024, t.tokens.mobile.breakpoint)) : 700, fontScale: Number.isFinite(t.tokens?.mobile?.fontScale) ? Math.max(0.8, Math.min(1.4, t.tokens.mobile.fontScale)) : 1, spacingScale: Number.isFinite(t.tokens?.mobile?.spacingScale) ? Math.max(0.5, Math.min(1.5, t.tokens.mobile.spacingScale)) : 1, menu: ['inline', 'drawer', 'bottom-bar'].includes(t.tokens?.mobile?.menu) ? t.tokens.mobile.menu : 'drawer', header: ['sticky', 'static'].includes(t.tokens?.mobile?.header) ? t.tokens.mobile.header : 'sticky' } };
  for (const [k, v] of Object.entries(tokens.colors)) if (!COLOR.test(v)) throw bad(`tokens.colors.${k}`);
  for (const [k, v] of Object.entries(tokens.font)) if (typeof v !== 'string' || !/^[\w ,'-]{2,80}$/.test(v)) throw bad(`tokens.font.${k}`);
  const routes = new Set(); let total = 0;
  const pages = t.pages.map((pg, i) => {
    if (!PAGE_TYPES.includes(pg?.type)) throw bad(`pages[${i}].type`);
    if (typeof pg.route !== 'string' || !/^\/[a-z0-9\-/]{0,80}$/.test(pg.route) || routes.has(pg.route)) throw bad(`pages[${i}].route`);
    routes.add(pg.route);
    if (!Array.isArray(pg.sections) || pg.sections.length > 40) throw bad(`pages[${i}].sections`);
    const ids = new Set();
    const sections = pg.sections.map((s, j) => {
      const c = COMPONENTS[s?.type]; const at = `pages[${i}].sections[${j}]`;
      if (!c) throw bad(`${at}.type`);
      if (!ID.test(s.id ?? '') || ids.has(s.id)) throw bad(`${at}.id`);
      ids.add(s.id); total += 1;
      const props = Object.fromEntries(Object.entries(c.props).map(([k, sp]) => [k, checkProp(k, sp, s.props?.[k], `${at}.props`)]));
      for (const k of Object.keys(s.props ?? {})) if (!c.props[k]) throw bad(`${at}.props.${k}`);
      const vis = { desktop: s.visibility?.desktop !== false, mobile: s.visibility?.mobile !== false };
      const out = { id: s.id, type: s.type, props, visibility: vis };
      const rm = s.responsive?.mobile;
      if (rm != null) {
        if (typeof rm !== 'object') throw bad(`${at}.responsive`);
        const ov = {}; for (const [k, v] of Object.entries(rm.props ?? {})) { if (!c.props[k]) throw bad(`${at}.responsive.mobile.props.${k}`); ov[k] = checkProp(k, c.props[k], v, `${at}.responsive.mobile.props`); }
        if (rm.order != null && !(Number.isInteger(rm.order) && rm.order >= 0 && rm.order <= 99)) throw bad(`${at}.responsive.mobile.order`);
        out.responsive = { mobile: { props: ov, order: rm.order ?? null } };
      }
      return out;
    });
    return { route: pg.route, type: pg.type, sections };
  });
  if (total > 400) throw bad('secoes demais');
  const out = { schemaVersion: SCHEMA_VERSION, themeId: String(t.themeId ?? '').slice(0, 60), source: { provider: String(t.source?.provider ?? 'tentacle').slice(0, 40), format: String(t.source?.format ?? 'canonical-json').slice(0, 40), version: String(t.source?.version ?? '1').slice(0, 20), licenseRef: String(t.source?.licenseRef ?? 'autoral-tentacle').slice(0, 120) }, tokens, pages, diagnostics: Array.isArray(t.diagnostics) ? t.diagnostics.slice(0, 200) : [] };
  const json = JSON.stringify(out); if (json.length > 400_000) throw bad('tema grande demais');
  return { theme: out, hash: crypto.createHash('sha256').update(json).digest('hex') };
}

// ---------- renderizacao ----------
const BASE_CSS = `*{box-sizing:border-box}body{margin:0;font-family:var(--font-body);background:var(--bg);color:var(--fg)}h1,h2,h3{font-family:var(--font-heading);margin:.4em 0}
.sec{padding:32px 24px;max-width:1200px;margin:0 auto}.hd{display:flex;gap:20px;align-items:center;justify-content:space-between}.hd.sticky{position:sticky;top:0;background:var(--bg);z-index:2}.hd nav{display:flex;gap:16px;flex:1;justify-content:center;flex-wrap:wrap}
.ico{width:20px;height:20px;border:2px solid var(--fg);border-radius:50%;display:inline-block}a{color:inherit}.btn,.pc button,.var button{display:inline-block;padding:12px 22px;background:var(--accent);color:#fff;border:0;border-radius:var(--radius);text-decoration:none;cursor:pointer;font:inherit}
.hero{text-align:center}.hero.al-l{text-align:left}.hero h1{font-size:clamp(28px,5vw,56px)}.promo{background:var(--fg);color:var(--bg);text-align:center;max-width:none}.benefits{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}.grid.c2{grid-template-columns:repeat(2,1fr)}.grid.c3{grid-template-columns:repeat(3,1fr)}.grid.c4{grid-template-columns:repeat(4,1fr)}
.pc{border:1px solid color-mix(in srgb,var(--fg) 15%,transparent);border-radius:var(--radius);padding:14px}.pc-img,.gal{background:color-mix(in srgb,var(--fg) 8%,transparent);height:160px;border-radius:var(--radius)}.gal{height:360px}.pc-price{font-weight:600}.muted,.empty{color:var(--muted)}
.pdp{display:grid;grid-template-columns:1fr 1fr;gap:32px}.var{display:flex;gap:8px;margin:12px 0}.mega{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:16px}.ft{border-top:1px solid color-mix(in srgb,var(--fg) 15%,transparent)}.ft nav{display:flex;gap:16px;flex-wrap:wrap}
@media (max-width:700px){.grid.c3,.grid.c4{grid-template-columns:repeat(2,1fr)}.pdp{grid-template-columns:1fr}.hd nav{display:none}.sticky-m{position:fixed;left:12px;right:12px;bottom:12px;text-align:center;z-index:3}.hide-m{display:none!important}}
@media (min-width:701px){.hide-d{display:none!important}}@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;
const EXTRA_CSS = `.chips{list-style:none;display:flex;gap:8px;flex-wrap:wrap;padding:0}.chips li{border:1px solid color-mix(in srgb,var(--fg) 20%,transparent);border-radius:99px;padding:4px 12px}.fld{border:1px solid color-mix(in srgb,var(--fg) 25%,transparent);border-radius:var(--radius);padding:10px;margin:8px 0}.lbl{color:var(--muted)}.badge{background:var(--accent);color:#fff;border-radius:99px;padding:2px 10px;font-size:12px}.slide{padding:24px;border:1px solid color-mix(in srgb,var(--fg) 15%,transparent);border-radius:var(--radius);margin:8px 0}.cta{text-align:center}.cta.t-dark{background:var(--fg);color:var(--bg);max-width:none}.cta.t-accent{background:var(--accent);color:#fff;max-width:none}.ed{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:center}.ed.s-left img{order:-1}.ed img{max-width:100%}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid color-mix(in srgb,var(--fg) 15%,transparent);padding:8px;text-align:left}.sts{display:flex;gap:32px;flex-wrap:wrap}.thumbs{list-style:none;display:flex;gap:8px;padding:0}.thumbs img{width:64px;height:64px;object-fit:cover}.only-m{display:none}.bc a+a::before{content:' / '}@media (max-width:700px){.ed{grid-template-columns:1fr}.only-m{display:block}}`;
export function renderPage(theme, route, data = {}, { device = null } = {}) {
  const { theme: t } = validateTheme(theme); const pg = t.pages.find((p) => p.route === route); if (!pg) throw Object.assign(new Error('pagina'), { code: 'NOT_FOUND' });
  const mob = device === 'mobile'; const dev = device === 'mobile' || device === 'desktop';
  let list = pg.sections;
  if (dev) list = list.filter((s) => s.visibility[device]);
  if (mob) list = list.map((s, i) => ({ s, i })).sort((a, b) => (a.s.responsive?.mobile?.order ?? a.i) - (b.s.responsive?.mobile?.order ?? b.i) || (b.s.responsive?.mobile?.order != null) - (a.s.responsive?.mobile?.order != null) || a.i - b.i).map((x) => x.s);
  const body = list.map((s) => {
    const html = COMPONENTS[s.type].render(mob ? { ...s.props, ...(s.responsive?.mobile?.props ?? {}) } : s.props, data);
    const cls = [!s.visibility.desktop ? 'hide-d' : '', !s.visibility.mobile ? 'hide-m' : ''].filter(Boolean).join(' ');
    return cls && !dev ? `<div class="${cls}">${html}</div>` : html;
  }).join('');
  const vars = `:root{--bg:${t.tokens.colors.bg};--fg:${t.tokens.colors.fg};--accent:${t.tokens.colors.accent};--muted:${t.tokens.colors.muted};--font-body:${t.tokens.font.body};--font-heading:${t.tokens.font.heading};--radius:${t.tokens.radius}px}`;
  const m = t.tokens.mobile; const mq = `@media (max-width:${m.breakpoint}px){body{font-size:${Math.round(16 * m.fontScale * 100) / 100}px}.sec{padding:${Math.round(32 * m.spacingScale)}px ${Math.round(24 * m.spacingScale)}px}${m.header === 'static' ? '.hd.sticky{position:static}' : ''}}`;
  const page = cleanPage({ html: body, css: vars + BASE_CSS + EXTRA_CSS + mq });
  return { route, type: pg.type, html: page.html, css: page.css };
}

// Esqueleto tecnico de teste do motor. NAO e proposta visual e NAO tem aprovacao do proprietario (R04).
export function skeletonTheme(name = 'Esqueleto técnico') {
  const sec = (id, type, props = {}) => ({ id, type, props });
  const common = (pre) => [sec(`${pre}-hd`, 'header', { brand: name, links: [{ label: 'Início', href: '/' }, { label: 'Produtos', href: '/colecao' }] })];
  const ft = (pre) => sec(`${pre}-ft`, 'footer', { brand: name });
  return { schemaVersion: SCHEMA_VERSION, themeId: 'esqueleto-tecnico', source: { provider: 'tentacle', format: 'canonical-json', version: '1', licenseRef: 'autoral-tentacle' }, tokens: {},
    pages: [
      { route: '/', type: 'home', sections: [...common('h'), sec('h-hero', 'hero', { title: 'Título da home', subtitle: 'Substitua pelo conceito aprovado.' }), sec('h-grid', 'product-grid'), sec('h-ben', 'benefits-bar', { items: [{ title: 'Compra segura', text: 'Descreva sua política.' }] }), ft('h')] },
      { route: '/colecao', type: 'collection', sections: [...common('c'), sec('c-grid', 'product-grid', { title: 'Coleção', limit: 12, columns: 3 }), ft('c')] },
      { route: '/produto', type: 'product', sections: [...common('p'), sec('p-pdp', 'product-detail'), sec('p-rv', 'reviews'), ft('p')] },
      { route: '/carrinho', type: 'cart', sections: [...common('k'), sec('k-cart', 'cart-summary'), ft('k')] },
      { route: '/checkout', type: 'checkout', sections: [sec('x-chk', 'checkout-summary')] },
    ] };
}
