// Biblioteca inicial: 4 familias proprias (Padrao, Essencia, Rise, Mono) x 5 variacoes = 20, inspiradas apenas na ORGANIZACAO funcional observada
// (nomes das variacoes sao rotulos de referencia; paletas, textos e CSS sao PROPRIOS; nenhum ativo/codigo proprietario importado).
import { SECTIONS, SNIPPETS, LAYOUT, SETTINGS_SCHEMA } from './sections.js';

export const FAMILIES = {
  padrao: { name: 'Padrão', blurb: 'Loja generalista equilibrada: cabeçalho à esquerda, grade de 4 colunas, cartões suaves.', header: 'left', columns: 4, radius: 10, container: 1200, heading: 'sans', body: 'sans', css: 'cards-soft' },
  essencia: { name: 'Essência', blurb: 'Visual editorial e delicado: cabeçalho centralizado, serifa nos títulos, muito espaço.', header: 'center', columns: 3, radius: 4, container: 1100, heading: 'serif', body: 'sans', css: 'editorial' },
  rise: { name: 'Rise', blurb: 'Alta energia para esporte e performance: títulos fortes, grade densa, destaque saturado.', header: 'left', columns: 4, radius: 2, container: 1320, heading: 'display', body: 'sans', css: 'bold' },
  mono: { name: 'Mono', blurb: 'Minimalista monocromático: bordas finas, tipografia monoespaçada nos detalhes.', header: 'left', columns: 3, radius: 0, container: 1240, heading: 'sans', body: 'mono', css: 'minimal' },
};
const P = (id, name, segment, bg, text, accent, muted, card) => ({ id, name, segment, palette: { color_bg: bg, color_text: text, color_accent: accent, color_muted: muted, color_card: card } });
export const PRESETS = {
  padrao: [P('quintal-pet', 'Quintal Pet', 'pet shop', '#ffffff', '#1f2a24', '#e0762b', '#66736b', '#f6f1ea'), P('casa-pratica', 'Casa Prática', 'casa e decoração', '#fbfaf7', '#26282b', '#2f6f8f', '#6c7075', '#eeeae2'), P('obra-forte', 'Obra Forte', 'construção e ferramentas', '#ffffff', '#1b1b1b', '#d9a400', '#5e5e5e', '#f1f1ef'), P('bambole', 'Bambolê', 'infantil e brinquedos', '#fffaf5', '#2b2340', '#e5487f', '#716a86', '#fdeee4'), P('evolution', 'Evolution Performance', 'suplementos e saúde', '#0f1411', '#f2f5f3', '#3ddc84', '#9aa7a0', '#18211c')],
  essencia: [P('rose', 'Rosé', 'beleza e cosméticos', '#fffafa', '#3a2a2e', '#b5546b', '#85737a', '#f8ecee'), P('salina', 'Salina', 'moda praia', '#fbfdfd', '#1d3a44', '#2a8da6', '#6a838b', '#e8f2f4'), P('aurea', 'Áurea', 'joias e acessórios', '#fffdf7', '#33291b', '#a8832d', '#7f7664', '#f6efdd'), P('nevoa', 'Névoa', 'moda minimalista', '#f7f7f8', '#2a2b30', '#5b5f7a', '#80828c', '#ececef'), P('mare', 'Maré', 'bem-estar', '#f8fbfa', '#20332f', '#3f8a78', '#6f8a84', '#e6f0ed')],
  rise: [P('folego', 'Fôlego', 'corrida', '#ffffff', '#101418', '#ff4b2b', '#59616a', '#f0f2f4'), P('varzea', 'Várzea', 'futebol', '#0d1b12', '#f0f6f1', '#f5d300', '#8fa797', '#16291c'), P('voltra', 'Voltra', 'eletrônicos esportivos', '#0b0f1a', '#eef1fa', '#4c7dff', '#8e97b3', '#151b2e'), P('circuito', 'Circuito', 'ciclismo', '#fafafa', '#111111', '#00a86b', '#606060', '#ececec'), P('torque', 'Torque', 'automotivo', '#141414', '#f4f4f4', '#e63946', '#9a9a9a', '#1f1f1f')],
  mono: [P('fardo', 'Fardo', 'streetwear', '#ffffff', '#000000', '#000000', '#6b6b6b', '#f2f2f2'), P('norte', 'Norte', 'outdoor', '#f6f6f3', '#1b1b18', '#3a4a2f', '#74746c', '#e9e9e3'), P('acervo', 'Acervo', 'livros e papelaria', '#fdfcf8', '#222018', '#7a1f1f', '#78746a', '#f1eee4'), P('alca', 'Alça', 'bolsas e acessórios', '#f9f9f9', '#161616', '#161616', '#707070', '#ebebeb'), P('pisada', 'Pisada', 'calçados', '#111111', '#f5f5f5', '#f5f5f5', '#a0a0a0', '#1c1c1c')],
};
export const LIBRARY_COUNT = Object.values(PRESETS).reduce((n, l) => n + l.length, 0); // 20

const inst = (type, settings = {}, blocks) => { const o = { type, settings }; if (blocks) { o.blocks = {}; o.block_order = []; blocks.forEach((b, i) => { const id = `b${i + 1}`; o.blocks[id] = { type: b.type, settings: b.settings ?? {} }; o.block_order.push(id); }); } return o; };
function defaultTemplates(f, preset) {
  const fam = FAMILIES[f];
  const T = (secs) => JSON.stringify({ sections: Object.fromEntries(secs.map(([id, s]) => [id, s])), order: secs.map(([id]) => id) });
  const trust = SECTIONS['trust-badges'].schema.presets[0].blocks;
  const faq = SECTIONS.faq.schema.presets[0].blocks;
  return {
    'templates/index.json': T([['hero', inst('hero', { title: `Bem-vindo à ${'{loja}'.replace('{loja}', 'sua loja')}`, subtitle: `Variação ${preset.name} — ${preset.segment}. Edite este texto no editor.`, align: fam.header === 'center' ? 'center' : 'left' })], ['produtos', inst('featured-products', { title: 'Mais vendidos', columns: fam.columns, limit: fam.columns * 2 })], ['colecoes', inst('collection-list')], ['beneficios', inst('trust-badges', {}, trust)], ['duvidas', inst('faq', {}, faq)]]),
    'templates/product.json': T([['produto', inst('product-main')], ['relacionados', inst('featured-products', { title: 'Você também pode gostar', columns: fam.columns, limit: fam.columns })]]),
    'templates/collection.json': T([['colecao', inst('collection-main', { columns: fam.columns })]]),
    'templates/page.json': T([['pagina', inst('page-main')]]),
    'config/groups.json': JSON.stringify({ announcement: inst('announcement-bar', { text: 'Aviso importante da loja' }), header: inst('header', { layout: fam.header, sticky: true }), footer: inst('footer', { about: '', legal: '' }) }),
  };
}
const FAM_CSS = {
  'cards-soft': '.pc{background:var(--card);border-radius:var(--radius);padding:12px}.btn{border-radius:var(--radius)}',
  editorial: 'h1,h2,h3{font-weight:400;letter-spacing:.02em}.hd-center{flex-direction:column;gap:8px}.pc{background:transparent;text-align:center}.hero{padding:96px 0}',
  bold: 'h1,h2,h3{text-transform:uppercase;letter-spacing:.04em}.btn{text-transform:uppercase;font-weight:800}.grid{gap:10px}.pc{background:var(--card);padding:10px}',
  minimal: '.pc{border:1px solid var(--text);background:transparent}.btn{background:transparent;color:var(--text);border:1px solid var(--text)}body{letter-spacing:.01em}',
};
export const BASE_CSS = `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-body);line-height:1.5}img{max-width:100%;height:auto}a{color:var(--accent)}main,.hd,.ft,.ann{max-width:var(--container);margin:0 auto;padding:16px}.ann{text-align:center;font-size:.9rem;background:var(--card);max-width:none}.hd{display:flex;align-items:center;justify-content:space-between;gap:16px}.hd.sticky{position:sticky;top:0;background:var(--bg);z-index:5}.hd ul,.ft ul{display:flex;gap:16px;list-style:none;margin:0;padding:0;flex-wrap:wrap}.brand{font-family:var(--font-heading);font-weight:700;font-size:1.3rem;text-decoration:none;color:var(--text)}h1,h2,h3{font-family:var(--font-heading)}.hero{position:relative;padding:48px 0;text-align:left}.hero.al-center{text-align:center}.hero-img{width:100%;max-height:50vh;object-fit:cover}.btn{display:inline-block;background:var(--accent);color:var(--bg);padding:10px 20px;text-decoration:none}.grid{list-style:none;margin:0;padding:0;display:grid;gap:16px}.grid.c1{grid-template-columns:1fr}.grid.c2{grid-template-columns:repeat(2,1fr)}.grid.c3{grid-template-columns:repeat(3,1fr)}.grid.c4{grid-template-columns:repeat(4,1fr)}.grid.c5{grid-template-columns:repeat(5,1fr)}.grid.c6{grid-template-columns:repeat(6,1fr)}.pc a{color:var(--text);text-decoration:none}.ph{display:block;aspect-ratio:1;background:var(--card)}.price{font-weight:700}.price s,.sku,.empty{color:var(--muted)}.tb ul{display:flex;gap:24px;list-style:none;padding:0;flex-wrap:wrap}.tb li{display:flex;flex-direction:column}.pm{display:grid;grid-template-columns:1fr 1fr;gap:24px}.faq details{border-bottom:1px solid var(--card);padding:8px 0}.ft{border-top:1px solid var(--card);margin-top:32px;color:var(--muted)}@media(max-width:700px){.grid.c3,.grid.c4,.grid.c5,.grid.c6{grid-template-columns:repeat(2,1fr)}.pm{grid-template-columns:1fr}.hd{flex-wrap:wrap}}`;
export function buildPackage(family, presetId) {
  const fam = FAMILIES[family]; if (!fam) return null; const preset = PRESETS[family].find((p) => p.id === presetId); if (!preset) return null;
  const files = { 'layout/theme.liquid': LAYOUT, 'snippets/product-card.liquid': SNIPPETS['product-card'], 'config/settings_schema.json': JSON.stringify(SETTINGS_SCHEMA), 'assets/theme.css': `${BASE_CSS}\n${FAM_CSS[fam.css]}` };
  for (const [type, s] of Object.entries(SECTIONS)) files[`sections/${type}.liquid`] = `${s.liquid}\n{% schema %}${JSON.stringify(s.schema)}{% endschema %}`;
  Object.assign(files, defaultTemplates(family, preset));
  files['config/settings_data.json'] = JSON.stringify({ ...preset.palette, font_heading: fam.heading, font_body: fam.body, radius: fam.radius, container: fam.container });
  files['theme.json'] = JSON.stringify({ name: `${fam.name} — ${preset.name}`, family, preset: preset.id, segment: preset.segment, schema_version: 1, engine: 'tentacle-liquid-subset/1', author: 'Tentacle', license: 'propria' });
  return files;
}
export const catalog = () => Object.entries(FAMILIES).map(([id, f]) => ({ id, name: f.name, blurb: f.blurb, presets: PRESETS[id].map(({ id: pid, name, segment, palette }) => ({ id: pid, name, segment, palette })) }));
