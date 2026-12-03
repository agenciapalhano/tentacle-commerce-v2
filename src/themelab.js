// Theme Reference Analyzer, Theme Generator (manual/estruturado) e Theme Converter (adaptadores) — R01 secoes 7-9.
// Principios: (1) nada e buscado na rede pelo servidor (evita SSRF e burla de acesso): o analisador recebe HTML/CSS FORNECIDO sobre referencia
// propria, licenciada, demo autorizada ou observacao publica, e registra origem/direitos/limites; (2) o gerador e DETERMINISTICO e nunca e
// apresentado como IA; (3) so o adaptador Liquid (Shopify OS 2.0) e o HTML estatico produzem tema; Twig e Stencil geram inventario.
import crypto from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { createTheme } from './themes.js';
import { validateTheme, COMPONENTS, SCHEMA_VERSION } from './theme-schema.js';
import { PDP_LAYOUTS } from './pdp.js';
import { contrastRatio } from './design/scene.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const sha = (x) => crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// ---------- parser HTML tolerante (arvore) ----------
export function parseHtml(src) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' }; const st = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|[^<]+|</g; let m;
  const clean = String(src).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, (x) => x.replace(/>[\s\S]*</, '><'));
  while ((m = re.exec(clean))) {
    if (m[0].startsWith('<!--')) continue;
    if (!m[2]) { st.at(-1).text += m[0].replace(/\s+/g, ' '); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { const i = st.map((n) => n.tag).lastIndexOf(tag); if (i > 0) st.length = i; continue; }
    const attrs = {}; const ar = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g; let a; while ((a = ar.exec(m[3] ?? ''))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    const node = { tag, attrs, children: [], text: '' }; st.at(-1).children.push(node); if (!VOID.has(tag) && !m[4]) st.push(node);
    if (st.length > 200) st.length = 200;
  }
  return root;
}
const walk = (n, f) => { f(n); for (const c of n.children) walk(c, f); };
const textOf = (n) => (n.text + n.children.map(textOf).join(' ')).replace(/\s+/g, ' ').trim();
const clsOf = (n) => `${n.attrs.class ?? ''} ${n.attrs.id ?? ''}`.toLowerCase();

// ---------- Analyzer ----------
const BASIS = ['own', 'licensed', 'authorized-demo', 'public-observation'];
const CLASSIFY = [['header', /(^|[\s_-])(header|masthead|topbar|navbar)/], ['footer', /footer|rodape/], ['hero', /hero|banner|jumbotron|slideshow/], ['faq', /faq|accordion/], ['newsletter', /newsletter|subscribe/], ['product-grid', /product|collection|vitrine|grid|catalog/], ['reviews', /review|avalia|testimonial/], ['cart', /cart|carrinho|mini-cart/]];
const TECH = [[/cdn\.shopify\.com|shopify\.theme|Shopify\./i, 'Shopify (assinatura publica no HTML)'], [/nuvemshop|tiendanube|lojavirtualnuvem/i, 'Nuvemshop (assinatura publica no HTML)'], [/bigcommerce|cdn11\.bigcommerce/i, 'BigCommerce (assinatura publica no HTML)'], [/wp-content|woocommerce/i, 'WordPress/WooCommerce (assinatura publica no HTML)'], [/name=["']generator["'][^>]*content=["']([^"']+)/i, null]];
export function analyzeHtml(html, css = '') {
  const root = parseHtml(html); const head = {}; const heads = []; const links = []; const sections = []; let imgs = 0; let noAlt = 0; let buttons = 0; const landmarks = new Set(); const fonts = new Map(); const colors = new Map();
  walk(root, (n) => {
    if (n.tag === 'title') head.title = textOf(n); if (n.tag === 'meta' && n.attrs.name) head[`meta:${n.attrs.name.toLowerCase()}`] = n.attrs.content ?? '';
    if (/^h[1-6]$/.test(n.tag)) heads.push({ level: Number(n.tag[1]), text: textOf(n).slice(0, 100) }); if (n.tag === 'a' && n.attrs.href && links.length < 200) links.push({ text: textOf(n).slice(0, 50), href: n.attrs.href.slice(0, 160) });
    if (n.tag === 'img') { imgs++; if (n.attrs.alt == null) noAlt++; } if (n.tag === 'button' || n.attrs.role === 'button') buttons++;
    if (['header', 'nav', 'main', 'footer', 'aside'].includes(n.tag)) landmarks.add(n.tag);
  });
  const body = (function find(n) { if (n.tag === 'body') return n; for (const c of n.children) { const r = find(c); if (r) return r; } return null; })(root) ?? root;
  const main = body.children.find((c) => c.tag === 'main') ?? body; const tops = main === body ? body.children : main.children;
  for (const t of (tops.length ? tops : body.children).slice(0, 60)) { const cls = `${t.tag} ${clsOf(t)}`; const kind = CLASSIFY.find(([, re]) => re.test(cls))?.[0] ?? (t.tag === 'header' ? 'header' : t.tag === 'footer' ? 'footer' : 'content'); sections.push({ tag: t.tag, kind, text: textOf(t).slice(0, 80), headings: t.children.length }); }
  const cssAll = `${css}\n${[...String(html).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((x) => x[1]).join('\n')}`;
  for (const m of cssAll.matchAll(/font-family\s*:\s*([^;}]+)/gi)) { const f = m[1].split(',')[0].replace(/["']/g, '').trim(); fonts.set(f, (fonts.get(f) ?? 0) + 1); }
  for (const m of cssAll.matchAll(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) { let h = m[0].toLowerCase(); if (h.length === 4) h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`; colors.set(h, (colors.get(h) ?? 0) + 1); }
  const sizes = [...new Set([...cssAll.matchAll(/font-size\s*:\s*([\d.]+(?:px|rem|em))/gi)].map((m) => m[1]))].slice(0, 20);
  const media = [...cssAll.matchAll(/@media[^{]*\((?:max|min)-width\s*:\s*(\d+)px\)/gi)].map((m) => Number(m[1])); const palette = [...colors].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([hex, n]) => ({ hex, uses: n }));
  const tech = []; for (const [re, label] of TECH) { const m = re.exec(html); if (m) tech.push(label ?? `generator: ${m[1]}`); }
  const ld = [...String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => { try { return JSON.parse(m[1])['@type']; } catch { return 'invalido'; } });
  const dark = palette.find((c) => contrastRatio(c.hex, '#ffffff') >= 7)?.hex; const light = palette.find((c) => contrastRatio(c.hex, '#000000') >= 7)?.hex;
  return { structure: { title: head.title ?? null, description: head['meta:description'] ?? null, landmarks: [...landmarks], headingOutline: heads.slice(0, 40), h1Count: heads.filter((h) => h.level === 1).length, sections, navigation: links.slice(0, 30) },
    typography: { families: [...fonts].sort((a, b) => b[1] - a[1]).map(([name, uses]) => ({ name, uses })), sizes }, palette: { colors: palette, suggestedText: dark ?? null, suggestedBackground: light ?? null },
    responsiveness: { viewportMeta: /name=["']viewport["']/i.test(html), mediaBreakpoints: [...new Set(media)].sort((a, b) => a - b) }, commerce: { buyButtons: buttons, priceMentions: (String(html).match(/R\$\s?\d/g) ?? []).length, structuredData: ld, cartHints: /cart|carrinho/i.test(html) },
    accessibility: { images: imgs, imagesWithoutAlt: noAlt, hasMain: landmarks.has('main'), singleH1: heads.filter((h) => h.level === 1).length === 1 }, technologies: tech };
}
export function analyzeReference(engine, principal, { label, origin, rights, html, css }) {
  engine._assert(principal, 'build.write', { orgId: principal.orgId });
  if (typeof label !== 'string' || !label.trim() || label.length > 80) throw bad('BAD_REQUEST', 'label'); if (typeof origin !== 'string' || !/^(https?:\/\/[^\s]{3,200}|local:[\w .\/-]{1,120})$/.test(origin)) throw bad('BAD_REQUEST', 'origin');
  if (!rights || !BASIS.includes(rights.basis) || typeof rights.evidence !== 'string' || rights.evidence.trim().length < 5) throw bad('BAD_REQUEST', 'rights');
  if (typeof html !== 'string' || html.length < 20 || html.length > 1_500_000) throw bad('BAD_REQUEST', 'html'); if (css != null && (typeof css !== 'string' || css.length > 800_000)) throw bad('BAD_REQUEST', 'css');
  const a = analyzeHtml(html, css ?? ''); const copy = ['own', 'licensed'].includes(rights.basis);
  const report = { ...a, provenance: { origin, rights: { basis: rights.basis, evidence: rights.evidence.trim().slice(0, 300) }, contentSha256: sha(html + (css ?? '')), capturedBy: 'conteudo fornecido pelo usuario; o servidor nao acessa a rede' },
    reuse: { structureAndCompositionStudy: true, copyAssetsOrCode: copy, note: copy ? 'Direitos declarados permitem reutilizar o proprio material.' : 'Somente estudo de estrutura e composicao. Codigo, textos, imagens e marcas da referencia NAO podem ser copiados.' },
    limitations: ['Sem execucao de JavaScript nem captura renderizada: elementos montados no navegador nao aparecem.', 'Heuristica de classificacao por nomes de classe/tags; pode errar.', 'Pixelmatch/Lighthouse nao executados nesta analise (somente HTML/CSS estaticos).', 'Nao contorna login, paywall, robots ou limites de acesso: so analisa o que foi fornecido.'] };
  const id = newId('ana'); engine.db.prepare('INSERT INTO theme_analyses(id,org_id,label,origin,rights,report,hash,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, label.trim(), origin, JSON.stringify(report.provenance.rights), JSON.stringify(report), sha(report), principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'theme.analyze', resource: id, decision: 'allow', reason: rights.basis, now: engine.now() });
  return { id, label: label.trim(), ...report };
}
export function getAnalysis(engine, principal, id) { engine._assert(principal, 'build.read', { orgId: principal.orgId }); const r = engine.db.prepare('SELECT * FROM theme_analyses WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw bad('NOT_FOUND'); return { id: r.id, label: r.label, ...JSON.parse(r.report) }; }
export function listAnalyses(engine, principal) { engine._assert(principal, 'build.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT id,label,origin,rights,created_at createdAt FROM theme_analyses WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId).map((r) => ({ ...r, rights: JSON.parse(r.rights) })); }

// ---------- Generator (manual, deterministico; NAO e IA) ----------
const STYLES = { minimal: { radius: 2, font: { body: 'system-ui', heading: 'Georgia, serif' } }, bold: { radius: 0, font: { body: 'system-ui', heading: 'Impact, system-ui' } }, soft: { radius: 16, font: { body: 'system-ui', heading: 'system-ui' } }, editorial: { radius: 4, font: { body: 'Georgia, serif', heading: 'Georgia, serif' } } };
const SEGMENTS = { moda: 'moda', cosmeticos: 'cosmeticos', eletronicos: 'eletronicos', alimentos: 'alimentos', casa: 'casa', b2b: 'b2b' };
const HEX = /^#[0-9a-fA-F]{6}$/;
function pickColors(brand) {
  const accent = HEX.test(brand?.accent ?? '') ? brand.accent : '#1f6feb'; const bg = HEX.test(brand?.bg ?? '') ? brand.bg : '#ffffff'; let fg = HEX.test(brand?.fg ?? '') ? brand.fg : '#111111'; const fixes = [];
  if (contrastRatio(fg, bg) < 4.5) { const alt = contrastRatio('#111111', bg) >= contrastRatio('#ffffff', bg) ? '#111111' : '#ffffff'; fixes.push(`texto ${fg} sobre ${bg} tinha contraste ${contrastRatio(fg, bg)}; trocado por ${alt}`); fg = alt; }
  if (contrastRatio('#ffffff', accent) < 4.5) fixes.push(`botoes: texto branco sobre ${accent} tem contraste ${contrastRatio('#ffffff', accent)} (< 4.5); escolha um destaque mais escuro`);
  return { colors: { bg, fg, accent, muted: contrastRatio('#6b7280', bg) >= 4.5 ? '#6b7280' : fg }, fixes };
}
export function generateTheme(engine, principal, input) {
  const { name, segment, briefing = '', brand = {}, audience = '', platform = 'tentacle', style = 'soft', pages = ['home', 'collection', 'product', 'cart', 'checkout', 'search', 'content', 'account'], components = [], references = [], useAi = false, catalog = null } = input ?? {};
  engine._assert(principal, 'build.write', { orgId: principal.orgId });
  if (useAi) throw bad('AI_UNAVAILABLE', 'geracao por IA depende de chave OpenRouter no cofre, AI Orchestrator e Image Gateway; a geracao manual abaixo segue disponivel');
  if (!SEGMENTS[segment]) throw bad('BAD_REQUEST', 'segment'); if (!STYLES[style]) throw bad('BAD_REQUEST', 'style'); if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  for (const [k, v, mx] of [['briefing', briefing, 2000], ['audience', audience, 400]]) if (typeof v !== 'string' || v.length > mx) throw bad('BAD_REQUEST', k);
  if (!Array.isArray(pages) || !pages.length || pages.some((p) => !['home', 'collection', 'product', 'cart', 'checkout', 'search', 'content', 'account'].includes(p))) throw bad('BAD_REQUEST', 'pages');
  if (!Array.isArray(components) || components.some((c) => !COMPONENTS[c])) throw bad('BAD_REQUEST', 'components');
  const refs = (references ?? []).map((id) => getAnalysis(engine, principal, id)); const { colors, fixes } = pickColors(brand); const st = STYLES[style]; const bn = (typeof brand.name === 'string' && brand.name.trim() ? brand.name : name).trim().slice(0, 60);
  const cats = Array.isArray(catalog?.categories) ? catalog.categories.slice(0, 8).map((c) => String(c).slice(0, 40)) : [];
  const sec = (id, type, props = {}, extra = {}) => ({ id, type, props, ...extra });
  const hd = (p) => [sec(`${p}-an`, 'announcement-bar', { messages: [{ text: 'Frete e prazos calculados no checkout' }] }), sec(`${p}-hd`, 'header', { brand: bn, links: [{ label: 'Início', href: '/' }, { label: 'Produtos', href: '/colecao' }] }), ...(components.includes('mega-menu') ? [sec(`${p}-mm`, 'mega-menu', { columns: [{ title: 'Categorias', links: cats.map((c) => ({ label: c, href: '/colecao' })) }] })] : [])];
  const ft = (p) => sec(`${p}-ft`, 'footer-columns', { brand: bn, columns: [{ title: 'Loja', links: [{ label: 'Produtos', href: '/colecao' }] }, { title: 'Ajuda', links: [{ label: 'Contato', href: '/contato' }] }], legal: 'Todos os direitos reservados.' });
  const extra = (p) => components.filter((c) => !['mega-menu'].includes(c)).map((c, i) => sec(`${p}-x${i}`, c));
  const refOrder = refs.length ? refs[0].structure.sections.map((s) => s.kind).filter((k) => ['hero', 'product-grid', 'faq', 'newsletter', 'reviews'].includes(k)) : null;
  const map = { hero: () => sec('h-hero', 'hero', { title: bn, subtitle: briefing.slice(0, 200) }), 'product-grid': () => sec('h-grid', 'product-grid', { title: 'Destaques', limit: 8, columns: 4 }), faq: () => sec('h-faq', 'faq', {}), newsletter: () => sec('h-nl', 'newsletter', {}), reviews: () => sec('h-rv', 'reviews', {}) };
  const homeBody = refOrder?.length ? [...new Set(refOrder)].map((k) => map[k]()) : [map.hero(), cats.length ? sec('h-cat', 'category-grid', { items: cats.map((c) => ({ name: c, href: '/colecao' })) }) : sec('h-bn', 'benefits-bar', { items: [{ title: 'Compra segura', text: 'Pagamento validado no servidor.' }] }), map['product-grid'](), sec('h-ts', 'testimonials', {}), map.faq()];
  const sections = { home: [...hd('h'), ...homeBody, ...extra('h'), ft('h')], collection: [...hd('c'), sec('c-bc', 'breadcrumbs', { items: [{ label: 'Início', href: '/' }] }), sec('c-fl', 'search-filters', { facets: [{ name: 'Preço', kind: 'price' }, { name: 'Categoria', kind: 'category' }] }), sec('c-gr', 'product-grid', { title: 'Produtos', limit: 24, columns: 3 }), ft('c')],
    product: [...hd('p'), ...PDP_LAYOUTS[SEGMENTS[segment]].sections(), ft('p')], cart: [...hd('k'), sec('k-cart', 'cart-summary'), sec('k-xs', 'cross-sell'), ft('k')], checkout: [sec('x-ch', 'checkout-summary'), sec('x-pm', 'payment-methods', { methods: [{ kind: 'pix', label: 'Pix' }, { kind: 'card', label: 'Cartão' }] })],
    search: [...hd('s'), sec('s-bar', 'search-bar'), sec('s-res', 'search-results'), ft('s')], content: [...hd('a'), sec('a-bs', 'brand-story', { title: `Sobre ${bn}`, body: briefing.slice(0, 600) || 'Conte a história da marca.' }), ft('a')], account: [...hd('u'), sec('u-ac', 'account-area'), sec('u-ot', 'order-tracking'), ft('u')] };
  const routes = { home: '/', collection: '/colecao', product: '/produto', cart: '/carrinho', checkout: '/checkout', search: '/busca', content: '/sobre', account: '/conta' };
  const theme = { schemaVersion: SCHEMA_VERSION, themeId: name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'tema', source: { provider: 'tentacle', format: 'canonical-json', version: '1', licenseRef: 'autoral-tentacle' },
    tokens: { colors, font: { ...st.font, ...(brand.fonts ?? {}) }, radius: st.radius, mobile: { menu: 'drawer', header: 'sticky' } }, pages: pages.map((p) => ({ route: routes[p], type: p, sections: sections[p] })), diagnostics: [] };
  const { theme: clean } = validateTheme(theme); const created = createTheme(engine, principal, { name, platform, segment, theme: clean });
  return { themeId: created.id, version: created.version, hash: created.hash, generator: { kind: 'deterministic-rules', ai: false, note: 'Gerado por regras locais a partir do briefing estruturado. Nao e inteligencia artificial.', styleApplied: style, segmentLayout: SEGMENTS[segment] },
    inputsUsed: { briefing: Boolean(briefing), audience: Boolean(audience), brand: Object.keys(brand), catalogCategories: cats.length, referencesUsed: refs.map((r) => ({ id: r.id, borrowed: 'apenas ordem de tipos de secao; nenhum texto, codigo ou imagem' })), components }, accessibilityFixes: fixes,
    ai: { openrouter: 'AI_UNAVAILABLE sem chave no cofre', imageGateway: 'nao configurado', orchestrator: 'nao acionado' } };
}

// ---------- Converter ----------
const LIQUID_MAP = { header: 'header', 'main-header': 'header', 'announcement-bar': 'announcement-bar', footer: 'footer-columns', 'main-footer': 'footer-columns', 'image-banner': 'hero', hero: 'hero', slideshow: 'carousel', 'featured-collection': 'product-grid', 'collection-list': 'category-grid', 'main-product': 'product-detail', 'product-recommendations': 'recommendations', 'rich-text': 'richtext', 'image-with-text': 'editorial', newsletter: 'newsletter', multicolumn: 'benefits-bar', 'collapsible-content': 'faq', faq: 'faq', video: 'video-block', 'main-cart-items': 'cart-summary', 'main-cart': 'cart-summary', 'main-collection-product-grid': 'search-results', 'main-search': 'search-results', 'contact-form': 'contact-form', 'main-page': 'richtext', testimonials: 'testimonials', 'featured-product': 'product-card', 'main-list-collections': 'category-grid', 'main-blog': 'editorial', 'main-article': 'editorial' };
const PAGE_OF = [[/^index/, '/', 'home'], [/^collection/, '/colecao', 'collection'], [/^product/, '/produto', 'product'], [/^cart/, '/carrinho', 'cart'], [/^search/, '/busca', 'search'], [/^page|^blog|^article/, '/pagina', 'content'], [/^list-collections/, '/colecoes', 'collection']];
const shopifyProps = (type, s) => {
  const st = s ?? {}; const pick = (...k) => k.map((x) => st[x]).find((v) => typeof v === 'string' && v.trim()); const num = (...k) => k.map((x) => st[x]).find((v) => Number.isFinite(v));
  const strip = (v) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const o = {}; const t = type;
  if (['hero', 'carousel'].includes(t)) Object.assign(o, t === 'hero' ? { title: strip(pick('heading', 'title', 'text')).slice(0, 120), subtitle: strip(pick('subheading', 'text', 'description')).slice(0, 240), ctaLabel: strip(pick('button_label', 'button_label_1')).slice(0, 40), ctaHref: pick('button_link', 'button_link_1') ?? '#' } : {});
  if (t === 'product-grid') Object.assign(o, { title: strip(pick('heading', 'title')).slice(0, 80), limit: Math.min(24, num('products_to_show') ?? 4), columns: Math.min(6, Math.max(1, num('columns_desktop') ?? 4)) });
  if (t === 'richtext') Object.assign(o, { title: strip(pick('heading', 'title')).slice(0, 120), body: strip(pick('text', 'content', 'page_content')).slice(0, 4000) });
  if (t === 'editorial') Object.assign(o, { title: strip(pick('heading', 'title')).slice(0, 100), body: strip(pick('text', 'content')).slice(0, 2000) });
  if (t === 'newsletter' || t === 'faq' || t === 'contact-form' || t === 'testimonials') Object.assign(o, { title: strip(pick('heading', 'title')).slice(0, 80) });
  if (t === 'announcement-bar') Object.assign(o, { messages: [{ text: strip(pick('text', 'announcement_text')).slice(0, 140) }].filter((m) => m.text) });
  if (t === 'header') Object.assign(o, { brand: strip(pick('logo_text', 'title') ?? 'Loja').slice(0, 60) });
  for (const k of Object.keys(o)) if (o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  return o;
};
const liquidStats = (txt) => ({ tags: (txt.match(/\{%-?\s*\w+/g) ?? []).length, objects: (txt.match(/\{\{-?[^}]*\}\}/g) ?? []).length, loops: (txt.match(/\{%-?\s*for\b/g) ?? []).length, conditionals: (txt.match(/\{%-?\s*(if|unless|case)\b/g) ?? []).length });
function schemaOf(liquid) { const m = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/.exec(liquid ?? ''); if (!m) return null; try { return JSON.parse(m[1]); } catch { return { _invalid: true }; } }
function convertShopify(files) {
  const diag = []; const pages = []; let mapped = 0; let unmapped = 0; const sectionFiles = Object.keys(files).filter((f) => /^sections\/[^/]+\.liquid$/.test(f));
  const logic = { total: { tags: 0, objects: 0, loops: 0, conditionals: 0 } }; for (const f of Object.keys(files)) if (/\.liquid$/.test(f)) for (const [k, v] of Object.entries(liquidStats(files[f]))) logic.total[k] += v;
  const settingsDefaults = (type) => { const sc = schemaOf(files[`sections/${type}.liquid`]); if (!sc?.settings) return {}; return Object.fromEntries(sc.settings.filter((x) => x.id && x.default !== undefined).map((x) => [x.id, x.default])); };
  const templates = Object.keys(files).filter((f) => /^templates\/[^/]+\.json$/.test(f));
  for (const tf of templates) {
    const base = tf.replace(/^templates\/|\.json$/g, ''); const pm = PAGE_OF.find(([re]) => re.test(base)); if (!pm) { diag.push({ code: 'TEMPLATE_UNMAPPED', file: tf }); continue; }
    let tpl; try { tpl = JSON.parse(files[tf].replace(/^\/\*[\s\S]*?\*\/\s*/, '')); } catch { diag.push({ code: 'TEMPLATE_INVALID_JSON', file: tf }); continue; }
    const sections = []; const header = []; const order = tpl.order ?? Object.keys(tpl.sections ?? {});
    for (const key of order) { const s = tpl.sections?.[key]; if (!s) continue; const comp = LIQUID_MAP[s.type]; const id = `${base}-${key}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 39);
      if (!comp) { unmapped++; diag.push({ code: 'UNMAPPED_SECTION', section: s.type, template: base, detail: 'sem componente equivalente na biblioteca; nao convertido' }); continue; }
      const props = shopifyProps(comp, { ...settingsDefaults(s.type), ...(s.settings ?? {}) }); const dropped = Object.keys(s.settings ?? {}).filter((k) => !Object.keys(props).length || true).length;
      try { validateTheme({ schemaVersion: SCHEMA_VERSION, pages: [{ route: '/x', type: 'content', sections: [{ id: 'a', type: comp, props }] }] }); } catch { diag.push({ code: 'PROPS_INVALID_DROPPED', section: s.type, template: base }); sections.push({ id, type: comp, props: {} }); mapped++; continue; }
      sections.push({ id, type: comp, props }); mapped++; if (dropped > Object.keys(props).length) diag.push({ code: 'SETTINGS_PARTIALLY_MAPPED', section: s.type, template: base, detail: `${dropped} configuracao(oes) de origem, ${Object.keys(props).length} mapeada(s)` });
    }
    if (pm[2] !== 'checkout') { const hdr = files['sections/header-group.json'] ?? files['sections/header.liquid'] ? { id: `${base}-hd`, type: 'header', props: {} } : null; if (hdr) header.push(hdr); }
    pages.push({ route: pm[1], type: pm[2], sections: [...header, ...sections].slice(0, 40) });
  }
  const seen = new Set(); const uniq = pages.filter((p) => (seen.has(p.route) ? false : seen.add(p.route)));
  let tokens = {}; try { const sd = JSON.parse((files['config/settings_data.json'] ?? '{}').replace(/^\/\*[\s\S]*?\*\/\s*/, '')); const cur = sd.current ?? sd; const hexes = Object.entries(cur).filter(([, v]) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)); const get = (re) => hexes.find(([k]) => re.test(k))?.[1];
    tokens = { colors: Object.fromEntries([['bg', get(/background|bg/i)], ['fg', get(/text|foreground/i)], ['accent', get(/accent|button|primary/i)]].filter(([, v]) => v)) }; } catch { diag.push({ code: 'SETTINGS_DATA_UNREADABLE' }); }
  if (!uniq.length) throw bad('CONFLICT', 'NO_TEMPLATES_CONVERTIBLE: o pacote nao tem templates/*.json (tema Online Store 2.0)');
  if (files['layout/theme.liquid']) diag.push({ code: 'LAYOUT_LIQUID_NOT_EXECUTED', detail: 'layout/theme.liquid e logica Liquid (for/if/filtros) nao sao executados nem convertidos; a estrutura vem dos templates JSON' });
  diag.push({ code: 'ASSETS_NOT_COPIED', detail: 'imagens e fontes do pacote nao sao copiadas para o tema convertido' });
  return { theme: { schemaVersion: SCHEMA_VERSION, themeId: 'convertido-shopify', source: { provider: 'shopify', format: 'liquid-os2', version: '1', licenseRef: '' }, tokens, pages: uniq, diagnostics: [] }, diag, stats: { sectionFiles: sectionFiles.length, mapped, unmapped, pages: uniq.length, liquid: logic.total } };
}
function convertHtml(files) {
  const idx = Object.keys(files).find((f) => /(^|\/)index\.html?$/i.test(f)); if (!idx) throw bad('CONFLICT', 'NO_INDEX_HTML'); const a = analyzeHtml(files[idx], Object.entries(files).filter(([f]) => /\.css$/.test(f)).map(([, c]) => c).join('\n'));
  const kindMap = { header: 'header', footer: 'footer', hero: 'hero', faq: 'faq', newsletter: 'newsletter', 'product-grid': 'product-grid', reviews: 'reviews', cart: 'cart-summary', content: 'richtext' }; const diag = [];
  const sections = a.structure.sections.slice(0, 30).map((s, i) => { const t = kindMap[s.kind]; const id = `s${i}`; const props = t === 'richtext' ? { body: s.text } : t === 'hero' ? { title: s.text.slice(0, 120) } : {}; return { id, type: t, props }; });
  diag.push({ code: 'HEURISTIC_MAPPING', detail: 'secoes classificadas por nomes de classe/tags; revisar manualmente' }, { code: 'ASSETS_NOT_COPIED' }, { code: 'JS_NOT_CONVERTED' });
  const colors = a.palette.colors; return { theme: { schemaVersion: SCHEMA_VERSION, themeId: 'convertido-html', source: { provider: 'html', format: 'static', version: '1', licenseRef: '' }, tokens: { colors: Object.fromEntries([['bg', a.palette.suggestedBackground], ['fg', a.palette.suggestedText], ['accent', colors.find((c) => c.hex !== a.palette.suggestedText && c.hex !== a.palette.suggestedBackground)?.hex]].filter(([, v]) => v)) }, pages: [{ route: '/', type: 'home', sections }], diagnostics: [] }, diag, stats: { sections: sections.length, mapped: sections.length, unmapped: 0, pages: 1 } };
}
function inventory(files, kind) {
  const names = Object.keys(files); const re = kind === 'twig' ? /\{%-?\s*(\w+)/g : /\{\{#?(\w+)/g; const tags = {}; for (const f of names.filter((n) => /\.(twig|tpl|html|hbs)$/.test(n))) for (const m of files[f].matchAll(re)) tags[m[1]] = (tags[m[1]] ?? 0) + 1;
  return { theme: null, diag: [{ code: 'ADAPTER_NOT_IMPLEMENTED', detail: `Leitura/mapeamento ${kind === 'twig' ? 'Twig (Nuvemshop)' : 'Stencil/Handlebars (BigCommerce)'} ainda nao existe; apenas inventario de arquivos e construcoes. Nenhum tema gerado.` }], stats: { templateFiles: names.filter((n) => /\.(twig|tpl|html|hbs)$/.test(n)).length, constructs: tags }, inventoryOnly: true };
}
export const ADAPTER_STATUS = Object.freeze({ liquid: { platform: 'shopify', state: 'partial', note: 'Templates JSON (Online Store 2.0) + schema de secoes -> componentes; logica Liquid nao convertida.' }, html: { platform: 'html', state: 'partial', note: 'Estrutura por heuristica; sem JS/ativos.' }, twig: { platform: 'nuvemshop', state: 'inventory_only', note: 'Somente inventario.' }, stencil: { platform: 'bigcommerce', state: 'inventory_only', note: 'Somente inventario.' }, tentacle: { platform: 'tentacle', state: 'native', note: 'Schema canonico: exportacao direta.' } });
export function convertImport(engine, principal, importId, adapter) {
  engine._assert(principal, 'build.write', { orgId: principal.orgId }); if (!ADAPTER_STATUS[adapter] || adapter === 'tentacle') throw bad('BAD_REQUEST', 'adapter');
  const imp = engine.db.prepare('SELECT * FROM theme_imports WHERE id=? AND org_id=?').get(importId, principal.orgId); if (!imp) throw bad('NOT_FOUND');
  if (imp.verdict === 'rejected') throw bad('CONFLICT', 'pacote rejeitado'); if (imp.verdict === 'quarantine' || !imp.license_ref && imp.license_status === 'unknown') throw bad('CONFLICT', 'LICENSE_REQUIRED: resolva a licenca do pacote antes de converter');
  const files = Object.fromEntries(engine.db.prepare('SELECT path, content FROM theme_import_files WHERE import_id=?').all(importId).map((r) => [r.path, r.content]));
  const out = adapter === 'liquid' ? convertShopify(files) : adapter === 'html' ? convertHtml(files) : inventory(files, adapter);
  let themeId = null; let status = 'inventory_only';
  if (out.theme) { out.theme.source.licenseRef = imp.license_ref ?? `declarada:${imp.license_status}`; const name = `${imp.name} (convertido ${adapter})`.slice(0, 80); const t = createTheme(engine, principal, { name, platform: 'tentacle', segment: '', theme: out.theme, licenseRef: out.theme.source.licenseRef }); themeId = t.id; status = 'converted_partial'; }
  const report = { adapter, adapterState: ADAPTER_STATUS[adapter], importSha256: imp.sha256, status, themeId, stats: out.stats, diagnostics: out.diag, statement: status === 'converted_partial' ? 'Conversao PARCIAL: estrutura e conteudo declarativo. Logica Liquid/JS, ativos e comportamento de plataforma nao foram convertidos.' : 'Nenhum tema gerado: adaptador so produz inventario/relatorio.' };
  const id = newId('cv2'); engine.db.prepare('INSERT INTO theme_conversions2(id,org_id,import_id,adapter,status,theme_id,report,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, importId, adapter, status, themeId, JSON.stringify(report), principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'theme.convert.import', resource: `${importId}->${adapter}`, decision: 'allow', reason: status, now: engine.now() });
  return { id, ...report };
}
export function listConversions2(engine, principal, importId) { engine._assert(principal, 'build.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT id,adapter,status,theme_id themeId,created_at createdAt FROM theme_conversions2 WHERE org_id=? AND import_id=? ORDER BY created_at DESC').all(principal.orgId, importId); }
