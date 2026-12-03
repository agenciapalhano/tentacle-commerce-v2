// Product Page Studio + Mobile Experience Studio (R01 secoes 4-5). Configuracao versionada por loja e ESCOPO (produto > categoria > padrao),
// renderizada com dados REAIS do motor comercial local (produto, variantes, estoque, avaliacoes aprovadas, frete por CEP do checkout, recomendacoes).
// Mobile: configuracao propria e versionada que se aplica ao MESMO motor visual (tokens, ordem, visibilidade, propriedades por dispositivo).
import crypto from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { requireCap } from './entitlements.js';
import { validateTheme, renderPage, COMPONENTS, SCHEMA_VERSION } from './theme-schema.js';
import { listProducts } from './commerce.js';
import { listReviews } from './apps.js';
import { shippingQuote } from './checkout.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const store = (engine, principal, id, action) => { const s = engine.db.prepare('SELECT * FROM stores WHERE id=?').get(id); if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND'); engine._assert(principal, action, { orgId: s.org_id }); return s; };
const sec = (id, type, props = {}, extra = {}) => ({ id, type, props, ...extra });
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');

// ---------- biblioteca de layouts por segmento (autorais; sem aprovacao estetica do proprietario) ----------
const base = (pre) => [sec(`${pre}-bc`, 'breadcrumbs', { items: [{ label: 'Início', href: '/' }, { label: 'Produtos', href: '/colecao' }] }), sec(`${pre}-gal`, 'gallery', { zoom: true }), sec(`${pre}-pd`, 'product-detail', {}), sec(`${pre}-fb`, 'fast-buy', {}), sec(`${pre}-sh`, 'shipping-calc', {})];
const tail = (pre) => [sec(`${pre}-rv`, 'reviews', {}), sec(`${pre}-rc`, 'recommendations', {}), sec(`${pre}-st`, 'sticky-cta', {})];
export const PDP_LAYOUTS = Object.freeze({
  'moda': { name: 'Moda e vestuário', sections: () => [...base('m'), sec('m-sz', 'size-table', { columns: [{ name: 'P' }, { name: 'M' }, { name: 'G' }], rows: [{ label: 'Busto', values: '84|92|100' }, { label: 'Cintura', values: '66|74|82' }], unit: 'cm' }), sec('m-bt', 'buy-together', {}), ...tail('m')] },
  'cosmeticos': { name: 'Cosméticos e bem-estar', sections: () => [...base('c'), sec('c-sp', 'specs', { items: [{ name: 'Modo de uso', value: 'Conforme rótulo' }, { name: 'Composição', value: 'Veja a embalagem' }] }), sec('c-ts', 'testimonials', {}), sec('c-xs', 'cross-sell', {}), ...tail('c')] },
  'eletronicos': { name: 'Eletrônicos e tecnologia', sections: () => [...base('e'), sec('e-sp', 'specs', { title: 'Ficha técnica', items: [{ name: 'Garantia', value: '12 meses' }] }), sec('e-pt', 'promo-tiers', { tiers: [{ minQty: 2, discountBps: 300 }] }), ...tail('e')] },
  'alimentos': { name: 'Alimentos e bebidas', sections: () => [...base('a'), sec('a-sp', 'specs', { title: 'Informações nutricionais', items: [{ name: 'Porção', value: 'Conforme rótulo' }] }), sec('a-up', 'upsell-offer', {}), ...tail('a')] },
  'casa': { name: 'Casa e decoração', sections: () => [...base('h'), sec('h-sp', 'specs', { title: 'Dimensões e materiais', items: [{ name: 'Dimensões', value: 'Informe L x A x P' }] }), sec('h-lb', 'lookbook', {}), ...tail('h')] },
  'b2b': { name: 'Atacado e B2B', sections: () => [...base('b'), sec('b-pt', 'b2b-price-table', { tiers: [{ minQty: 10, priceCents: 0 }] }), sec('b-qf', 'b2b-quote-form', { fields: [{ name: 'cnpj', label: 'CNPJ', kind: 'cnpj', required: true }, { name: 'qtd', label: 'Quantidade', kind: 'text', required: true }] }), ...tail('b')] },
});
const SCOPES = ['default', 'category', 'product'];
const KEY = /^[\w .:-]{1,60}$/;

function normalize(cfg) {
  if (!cfg || typeof cfg !== 'object') throw bad('BAD_REQUEST', 'config');
  const sections = Array.isArray(cfg.sections) ? cfg.sections : PDP_LAYOUTS[cfg.layout]?.sections();
  if (!sections) throw bad('BAD_REQUEST', 'layout');
  const probe = validateTheme({ schemaVersion: SCHEMA_VERSION, themeId: 'pdp', tokens: cfg.tokens ?? {}, pages: [{ route: '/produto', type: 'product', sections }] });
  const b = cfg.buyButton ?? {}; const seo = cfg.seo ?? {};
  const tmpl = (v, d, max) => { if (v == null) return d; if (typeof v !== 'string' || v.length > max || /[<>]/.test(v)) throw bad('BAD_REQUEST', 'seo'); return v; };
  return { layout: PDP_LAYOUTS[cfg.layout] ? cfg.layout : null, tokens: probe.theme.tokens, sections: probe.theme.pages[0].sections,
    buyButton: { label: tmpl(b.label, 'Adicionar ao carrinho', 40), style: ['solid', 'outline'].includes(b.style) ? b.style : 'solid', stickyMobile: b.stickyMobile !== false },
    seo: { titleTemplate: tmpl(seo.titleTemplate, '{title} | {store}', 120), descriptionTemplate: tmpl(seo.descriptionTemplate, '{title} por {price}. {availability}.', 300), jsonLd: seo.jsonLd !== false } };
}
const cur = (db, sid, st, sk) => db.prepare('SELECT * FROM pdp_active WHERE store_id=? AND scope_type=? AND scope_key=?').get(sid, st, sk);
const vrow = (db, sid, st, sk, v) => db.prepare('SELECT * FROM pdp_versions WHERE store_id=? AND scope_type=? AND scope_key=? AND version=?').get(sid, st, sk, v);
const scopeCheck = (st, sk) => { if (!SCOPES.includes(st)) throw bad('BAD_REQUEST', 'scope'); if (st === 'default' ? sk !== '*' : !KEY.test(sk ?? '')) throw bad('BAD_REQUEST', 'scopeKey'); };

export function savePdp(engine, principal, storeId, { scopeType = 'default', scopeKey = '*', config }) {
  const s = store(engine, principal, storeId, 'commerce.write'); scopeCheck(scopeType, scopeKey);
  const layoutOnly = scopeType === 'default' && config && typeof config === 'object' && Object.keys(config).length === 1 && config.layout;
  requireCap(engine, principal, s, layoutOnly ? 'visual.basic' : 'visual.full');
  const data = normalize(config); const db = engine.db;
  const v = (db.prepare('SELECT MAX(version) m FROM pdp_versions WHERE store_id=? AND scope_type=? AND scope_key=?').get(s.id, scopeType, scopeKey).m ?? 0) + 1;
  db.prepare('INSERT INTO pdp_versions(store_id,scope_type,scope_key,version,data,hash,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(s.id, scopeType, scopeKey, v, JSON.stringify(data), sha(data), principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'pdp.save', resource: `${s.id}/${scopeType}:${scopeKey}@v${v}`, decision: 'allow', now: engine.now() });
  return { version: v, hash: sha(data), active: cur(db, s.id, scopeType, scopeKey)?.version ?? null };
}
export function activatePdp(engine, principal, storeId, { scopeType = 'default', scopeKey = '*', version }) {
  const s = store(engine, principal, storeId, 'commerce.write'); scopeCheck(scopeType, scopeKey); engine._assert(principal, 'build.publish', { orgId: s.org_id, critical: true });
  const db = engine.db; if (!vrow(db, s.id, scopeType, scopeKey, version)) throw bad('NOT_FOUND', 'versao'); const a = cur(db, s.id, scopeType, scopeKey);
  db.prepare('INSERT INTO pdp_active(store_id,scope_type,scope_key,version,previous) VALUES (?,?,?,?,?) ON CONFLICT(store_id,scope_type,scope_key) DO UPDATE SET version=excluded.version, previous=excluded.previous').run(s.id, scopeType, scopeKey, version, a?.version ?? null);
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'pdp.activate', resource: `${s.id}/${scopeType}:${scopeKey}@v${version}`, decision: 'allow', now: engine.now() });
  return { active: version, previous: a?.version ?? null };
}
export function rollbackPdp(engine, principal, storeId, { scopeType = 'default', scopeKey = '*' }) {
  const s = store(engine, principal, storeId, 'commerce.write'); scopeCheck(scopeType, scopeKey); engine._assert(principal, 'build.publish', { orgId: s.org_id, critical: true });
  const a = cur(engine.db, s.id, scopeType, scopeKey); if (!a?.previous) throw bad('CONFLICT', 'NOTHING_TO_ROLL_BACK');
  engine.db.prepare('UPDATE pdp_active SET version=?, previous=NULL WHERE store_id=? AND scope_type=? AND scope_key=?').run(a.previous, s.id, scopeType, scopeKey);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'pdp.rollback', resource: `${s.id}/${scopeType}:${scopeKey}`, decision: 'allow', reason: `v${a.version}->v${a.previous}`, now: engine.now() });
  return { active: a.previous };
}
export function pdpState(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read'); const db = engine.db;
  return { layouts: Object.entries(PDP_LAYOUTS).map(([id, l]) => ({ id, name: l.name, sections: l.sections().length })), components: Object.keys(COMPONENTS).length,
    versions: db.prepare('SELECT scope_type scopeType, scope_key scopeKey, version, hash, created_at createdAt FROM pdp_versions WHERE store_id=? ORDER BY scope_type, scope_key, version DESC').all(s.id),
    active: db.prepare('SELECT scope_type scopeType, scope_key scopeKey, version, previous FROM pdp_active WHERE store_id=?').all(s.id) };
}
export function getPdpVersion(engine, principal, storeId, { scopeType, scopeKey, version }) {
  const s = store(engine, principal, storeId, 'commerce.read'); scopeCheck(scopeType, scopeKey); const r = vrow(engine.db, s.id, scopeType, scopeKey, Number(version)); if (!r) throw bad('NOT_FOUND'); return { version: r.version, hash: r.hash, config: JSON.parse(r.data) };
}
// produto > categoria > padrao; sem configuracao ativa usa o preset "moda" apenas como visualizacao tecnica (nao ativo)
function resolve(db, sid, product) {
  for (const [st, sk] of [['product', product.sku], ['category', product.category], ['default', '*']]) { if (!sk) continue; const a = cur(db, sid, st, sk); if (a) return { scope: `${st}:${sk}`, version: a.version, config: JSON.parse(vrow(db, sid, st, sk, a.version).data) }; }
  return null;
}

// ---------- Mobile Experience Studio ----------
const MOB_DEFAULT = { breakpoint: 700, fontScale: 1, spacingScale: 1, header: 'sticky', menu: 'drawer', gallery: { layout: 'swipe', columns: 2 }, banners: { aspect: '16:9' }, buyButton: { sticky: true, label: '' }, cart: { mode: 'drawer' }, checkout: { model: 'one-step' }, components: {} };
function normMobile(c) {
  if (!c || typeof c !== 'object') throw bad('BAD_REQUEST', 'config'); const m = { ...MOB_DEFAULT, ...c };
  const num = (v, lo, hi, f) => { if (!Number.isFinite(v) || v < lo || v > hi) throw bad('BAD_REQUEST', f); return v; };
  const en = (v, list, f) => { if (!list.includes(v)) throw bad('BAD_REQUEST', f); return v; };
  const comps = {}; for (const [t, o] of Object.entries(m.components ?? {})) { if (!COMPONENTS[t]) throw bad('BAD_REQUEST', `components.${t}`); comps[t] = { hidden: o?.hidden === true, order: o?.order == null ? null : (Number.isInteger(o.order) && o.order >= 0 && o.order <= 99 ? o.order : (() => { throw bad('BAD_REQUEST', `components.${t}.order`); })()) }; }
  return { breakpoint: Math.round(num(m.breakpoint, 320, 1024, 'breakpoint')), fontScale: num(m.fontScale, 0.8, 1.4, 'fontScale'), spacingScale: num(m.spacingScale, 0.5, 1.5, 'spacingScale'), header: en(m.header, ['sticky', 'static'], 'header'), menu: en(m.menu, ['inline', 'drawer', 'bottom-bar'], 'menu'),
    gallery: { layout: en(m.gallery?.layout ?? 'swipe', ['swipe', 'grid', 'stack'], 'gallery.layout'), columns: Math.round(num(m.gallery?.columns ?? 2, 1, 3, 'gallery.columns')) }, banners: { aspect: en(m.banners?.aspect ?? '16:9', ['16:9', '4:3', '1:1', '3:4'], 'banners.aspect') },
    buyButton: { sticky: m.buyButton?.sticky !== false, label: typeof m.buyButton?.label === 'string' && m.buyButton.label.length <= 40 && !/[<>]/.test(m.buyButton.label) ? m.buyButton.label : '' },
    cart: { mode: en(m.cart?.mode ?? 'drawer', ['drawer', 'page'], 'cart.mode') }, checkout: { model: en(m.checkout?.model ?? 'one-step', ['one-step', 'one-page', 'multistep', 'express', 'minimal', 'custom'], 'checkout.model') }, components: comps };
}
export function saveMobile(engine, principal, storeId, config) {
  const s = store(engine, principal, storeId, 'commerce.write'); requireCap(engine, principal, s, 'visual.full'); const d = normMobile(config); const db = engine.db;
  const v = (db.prepare('SELECT MAX(version) m FROM mobile_versions WHERE store_id=?').get(s.id).m ?? 0) + 1;
  db.prepare('INSERT INTO mobile_versions(store_id,version,data,hash,created_by,created_at) VALUES (?,?,?,?,?,?)').run(s.id, v, JSON.stringify(d), sha(d), principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'mobile.save', resource: `${s.id}@v${v}`, decision: 'allow', now: engine.now() }); return { version: v, hash: sha(d) };
}
export function mobileState(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read'); const db = engine.db; const a = db.prepare('SELECT * FROM mobile_active WHERE store_id=?').get(s.id);
  return { defaults: MOB_DEFAULT, versions: db.prepare('SELECT version, hash, created_at createdAt FROM mobile_versions WHERE store_id=? ORDER BY version DESC').all(s.id), active: a?.version ?? null, previous: a?.previous ?? null,
    config: a ? JSON.parse(db.prepare('SELECT data FROM mobile_versions WHERE store_id=? AND version=?').get(s.id, a.version).data) : null };
}
export function activateMobile(engine, principal, storeId, version) {
  const s = store(engine, principal, storeId, 'commerce.write'); engine._assert(principal, 'build.publish', { orgId: s.org_id, critical: true }); const db = engine.db;
  if (!db.prepare('SELECT 1 FROM mobile_versions WHERE store_id=? AND version=?').get(s.id, version)) throw bad('NOT_FOUND', 'versao'); const a = db.prepare('SELECT * FROM mobile_active WHERE store_id=?').get(s.id);
  db.prepare('INSERT INTO mobile_active(store_id,version,previous) VALUES (?,?,?) ON CONFLICT(store_id) DO UPDATE SET version=excluded.version, previous=excluded.previous').run(s.id, version, a?.version ?? null);
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'mobile.activate', resource: `${s.id}@v${version}`, decision: 'allow', now: engine.now() }); return { active: version };
}
export function rollbackMobile(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.write'); engine._assert(principal, 'build.publish', { orgId: s.org_id, critical: true }); const a = engine.db.prepare('SELECT * FROM mobile_active WHERE store_id=?').get(s.id); if (!a?.previous) throw bad('CONFLICT', 'NOTHING_TO_ROLL_BACK');
  engine.db.prepare('UPDATE mobile_active SET version=?, previous=NULL WHERE store_id=?').run(a.previous, s.id); audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'mobile.rollback', resource: s.id, decision: 'allow', now: engine.now() }); return { active: a.previous };
}
// Aplica a configuracao mobile ao tema (mesmo motor): tokens, ordem/visibilidade por componente, galeria, botao e modelo de checkout.
export function applyMobile(themeIn, m) {
  const t = JSON.parse(JSON.stringify(themeIn)); t.tokens = { ...t.tokens, mobile: { breakpoint: m.breakpoint, fontScale: m.fontScale, spacingScale: m.spacingScale, menu: m.menu, header: m.header } };
  for (const pg of t.pages) {
    for (const s of pg.sections) {
      const o = m.components[s.type]; const r = (s.responsive ??= { mobile: { props: {}, order: null } }).mobile;
      if (o?.hidden) s.visibility = { ...s.visibility, mobile: false }; if (o?.order != null && r.order == null) r.order = o.order;
      if (s.type === 'product-grid' || s.type === 'category-grid') r.props.columns = Math.min(m.gallery.columns + (s.type === 'category-grid' ? 0 : 0), 6);
      if (s.type === 'checkout-summary') r.props.model = m.checkout.model;
      if (s.type === 'sticky-cta' && m.buyButton.label) r.props.label = m.buyButton.label;
      if (s.type === 'gallery') r.props.layout = m.gallery.layout === 'grid' ? 'grid' : 'thumbs-bottom';
    }
    if (pg.type === 'product' && m.buyButton.sticky && !pg.sections.some((x) => x.type === 'sticky-cta')) pg.sections.push({ id: 'mob-sticky', type: 'sticky-cta', props: { label: m.buyButton.label || 'Adicionar ao carrinho', showPrice: true, mobileOnly: true }, visibility: { desktop: false, mobile: true } });
    if (pg.type === 'product' && !m.buyButton.sticky) pg.sections = pg.sections.filter((x) => x.type !== 'sticky-cta' || x.visibility.desktop);
  }
  return t;
}

// ---------- renderizacao com dados reais ----------
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
export function renderProduct(engine, principal, storeId, sku, { device = 'desktop', cep = null, qty = 1, draft = null } = {}) {
  const s = store(engine, principal, storeId, 'commerce.read'); const db = engine.db;
  if (!['desktop', 'mobile'].includes(device)) throw bad('BAD_REQUEST', 'device'); if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw bad('BAD_REQUEST', 'qty');
  const all = listProducts(engine, principal, storeId); const p = all.find((x) => x.sku === sku); if (!p) throw bad('NOT_FOUND', 'produto');
  const res = draft ? { scope: 'rascunho', version: null, config: normalize(draft) } : resolve(db, s.id, p) ?? { scope: 'preset:moda (sem configuracao ativa)', version: null, config: normalize({ layout: 'moda' }) };
  const stock = p.variants.reduce((a, v) => a + v.stock, 0); const availability = stock > 0 ? (stock <= 3 ? `Últimas ${stock} unidades` : 'Em estoque') : 'Indisponível';
  const rv = listReviews(engine, principal, storeId, { sku: p.sku }); const ship = cep ? shippingQuote(cep, qty) : null;
  const recs = all.filter((x) => x.sku !== p.sku && x.status === 'active' && (!p.category || x.category === p.category)).slice(0, 8);
  const data = { products: [p, ...recs], currency: s.currency, reviews: rv, shipping: ship };
  let theme = { schemaVersion: SCHEMA_VERSION, themeId: 'pdp', tokens: res.config.tokens, pages: [{ route: '/produto', type: 'product', sections: res.config.sections }] };
  if (device === 'mobile') { const a = db.prepare('SELECT * FROM mobile_active WHERE store_id=?').get(s.id); if (a) theme = applyMobile(validateTheme(theme).theme, JSON.parse(db.prepare('SELECT data FROM mobile_versions WHERE store_id=? AND version=?').get(s.id, a.version).data)); }
  const page = renderPage(theme, '/produto', data, { device });
  const price = `R$ ${(p.priceCents / 100).toFixed(2).replace('.', ',')}`; const vars = { title: p.seoTitle || p.title, store: s.name, price, availability };
  const meta = { title: fill(res.config.seo.titleTemplate, vars).slice(0, 70), description: fill(res.config.seo.descriptionTemplate, vars).slice(0, 160) };
  const ld = res.config.seo.jsonLd ? { '@context': 'https://schema.org', '@type': 'Product', name: p.title, sku: p.sku, description: p.description || undefined, category: p.category || undefined,
    offers: p.variants.map((v) => ({ '@type': 'Offer', sku: v.sku, price: (v.priceCents / 100).toFixed(2), priceCurrency: s.currency, availability: v.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' })),
    ...(rv.count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: rv.average, reviewCount: rv.count } } : {}) } : null;
  const reviewsHtml = rv.items.length ? `<section class="sec rv-real"><h2>Avaliações verificadas (${rv.count}) — média ${rv.average}</h2>${rv.items.slice(0, 5).map((r) => `<blockquote>${'★'.repeat(r.rating)} ${esc(r.body)}<footer>${esc(r.author)}</footer></blockquote>`).join('')}</section>` : '';
  const shipHtml = ship ? `<section class="sec ship-real"><h2>Frete para ${esc(cep)}</h2><ul>${ship.options.map((o) => `<li>${esc(o.name)} — ${o.days} dia(s) — R$ ${(o.cents / 100).toFixed(2).replace('.', ',')}</li>`).join('')}</ul><p class="muted">Cotação de fixture local: não é tabela de transportadora.</p></section>` : '';
  return { sku: p.sku, device, resolved: { scope: res.scope, version: res.version }, meta, structuredData: ld, availability, stock, shipping: ship, reviews: { count: rv.count, average: rv.average }, recommendations: recs.map((x) => x.sku), tokens: res.config.tokens, html: page.html + shipHtml + reviewsHtml, css: page.css, viewport: device === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 } };
}
